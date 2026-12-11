import json
import queue
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from .models import AppState, Sale, TableState, Ticket
from .realtime import publish as publish_realtime

DEFAULT_PRICES = {
    'sazan': 80000,
    'oq': 90000,
    'buxarski': 100000,
    'ilonbosh': 110000,
    'amur': 95000,
    'non': 3000,
    'sous': 5000,
    'fanta': 12000,
    'cola': 12000,
    'tabaka': 45000,
}

DEFAULT_COSTS = {
    'sazan': 0,
    'oq': 0,
    'buxarski': 0,
    'ilonbosh': 0,
    'amur': 0,
    'non': 0,
    'sous': 0,
    'fanta': 0,
    'cola': 0,
    'tabaka': 0,
}

FISH_KEYS = ('sazan', 'oq', 'buxarski', 'ilonbosh', 'amur')
OTHER_KEYS = ('non', 'sous', 'fanta', 'cola', 'tabaka')
# Faqat qoldig'i saqlanadigan mahsulotlar. Non ham tabaka kabi donalab kuzatiladi.
STOCK_KEYS = ('non', 'tabaka')
# Inventar hisobida kuzatiladigan barcha mahsulotlar.
INVENTORY_KEYS = FISH_KEYS + OTHER_KEYS
SALE_RETENTION_DAYS = 10

PRODUCT_LABELS = {
    'sazan': 'Sazan',
    'oq': 'Oq baliq',
    'buxarski': 'Buxarski',
    'ilonbosh': 'Ilonbosh',
    'amur': 'Amur',
    'non': 'Non',
    'sous': 'Sous',
    'fanta': 'Fanta',
    'cola': 'Cola',
    'tabaka': 'Tabaka',
}

EVENT_SUBSCRIBERS = []

# In-process holat keshi. Har bir so'rovda butun bazani qayta o'qish o'rniga
# `_rev` o'zgarmagan bo'lsa, avvalgi surat qaytariladi.
_STATE_CACHE = {'rev': None, 'date': None, 'state': None}


def clear_state_cache():
    _STATE_CACHE.update({'rev': None, 'date': None, 'state': None})


def _state_cache_enabled():
    return bool(getattr(settings, 'STATE_CACHE_ENABLED', True))


class EventSubscriber:
    def __init__(self):
        self.messages = queue.Queue()

    def write(self, data):
        self.messages.put(data)

    def flush(self):
        pass

    def get(self, timeout=1):
        try:
            return self.messages.get(timeout=timeout)
        except queue.Empty:
            return None


def as_int(value, default=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def as_bool(value):
    if isinstance(value, str):
        return value.lower() in ('1', 'true', 'yes', 'on')
    return bool(value)


def get_rev():
    return AppState.get_state()._rev


def sale_retention_cutoff_ms():
    return int((timezone.now() - timedelta(days=SALE_RETENTION_DAYS)).timestamp() * 1000)


def prune_old_sales():
    deleted, _ = Sale.objects.filter(time__lt=sale_retention_cutoff_ms()).delete()
    return deleted


def today_local_iso():
    return timezone.localtime().date().isoformat()


def close_current_day():
    app_state = AppState.get_state()
    closed = list(app_state.closed_dates or [])
    today = today_local_iso()
    if today not in closed:
        closed.append(today)
    min_date = (timezone.localtime().date() - timedelta(days=SALE_RETENTION_DAYS - 1)).isoformat()
    closed = sorted({d for d in closed if isinstance(d, str) and d >= min_date})[-SALE_RETENTION_DAYS:]
    app_state.closed_dates = closed
    app_state.save(update_fields=['closed_dates'])
    prune_old_sales()
    # Kun yopilganda sotilganlar hisobi yangi kunga o'tadi: eski cheklar
    # o'chib ketgan taqdirda ham inventar raqamlari to'g'ri turadi.
    roll_inventory_day(force=True)
    return closed


def _blank_sold():
    return {key: 0 for key in INVENTORY_KEYS}


def normalize_inventory(raw, date=None):
    """Eski/buzilgan ma'lumotlarni ham to'g'ri shaklga keltiradi."""
    raw = raw if isinstance(raw, dict) else {}
    sold_raw = raw.get('sold') if isinstance(raw.get('sold'), dict) else {}
    sold = _blank_sold()
    for key, value in sold_raw.items():
        if key not in sold:
            continue
        try:
            number = round(max(0.0, float(value or 0)), 2)
        except (TypeError, ValueError):
            number = 0
        sold[key] = number
    return {'date': date or today_local_iso(), 'sold': sold}


def get_inventory(app_state=None, reset=False):
    """Kunlik inventarni oladi; kutilmagan kun o'zgarganda o'zi yangilanadi."""
    app_state = app_state or AppState.get_state()
    today = today_local_iso()
    raw = app_state.inventory
    date = raw.get('date') if isinstance(raw, dict) else None
    data = normalize_inventory({} if reset or date != today else raw, today)
    if data != raw:
        app_state.inventory = data
        app_state.save(update_fields=['inventory'])
    return data


def roll_inventory_day(force=False):
    """Yangi kun boshlanishi: sotilganlar nolga tushadi, qoldiq saqlanadi."""
    return get_inventory(reset=force)


def _change_inventory(changes):
    """Sotilgan hisobini atomik tarzda o'zgartiradi."""
    changes = {key: round(float(value), 2) for key, value in (changes or {}).items()
               if key in INVENTORY_KEYS}
    if not changes:
        return False
    changed = False
    with transaction.atomic():
        app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
        data = get_inventory(app_state)
        sold = data['sold']
        for key, delta in changes.items():
            current = sold.get(key, 0)
            updated = round(max(0.0, current + delta), 2)
            if updated != current:
                sold[key] = updated
                changed = True
        if changed:
            app_state.inventory = data
            app_state.save(update_fields=['inventory'])
    # Revisionni chaqiruvchi oshiradi (ikki marta oshib ketmasligi uchun).
    return changed


def load_state_from_db(use_cache=True):
    app_state = AppState.get_state()
    today = today_local_iso()

    if use_cache and _state_cache_enabled():
        cached = _STATE_CACHE.get('state')
        if (
            cached is not None
            and _STATE_CACHE.get('rev') == app_state._rev
            and _STATE_CACHE.get('date') == today
        ):
            return cached

    inventory = get_inventory(app_state)

    prices = {**DEFAULT_PRICES, **(app_state.prices or {})}
    if prices != (app_state.prices or {}):
        app_state.prices = prices
        app_state.save(update_fields=['prices'])

    costs = {**DEFAULT_COSTS, **(app_state.costs or {})}
    if costs != (app_state.costs or {}):
        app_state.costs = costs
        app_state.save(update_fields=['costs'])

    if prune_old_sales():
        app_state._rev = (app_state._rev or 0) + 1
        app_state.save(update_fields=['_rev'])

    tables = {}
    for table_state in TableState.objects.all():
        tables[table_state.table_key] = table_state.to_dict()

    tickets = [ticket.to_dict() for ticket in Ticket.objects.order_by('id')]
    sales = [sale.to_dict() for sale in Sale.objects.order_by('id')]

    state = {
        'prices': app_state.prices,
        'tables': tables,
        'tickets': tickets,
        'sales': sales,
        'seq': app_state.seq,
        'seqS': app_state.seq_s,
        'service': app_state.service,
        'fishList': app_state.fish_list or [],
        'stock': app_state.stock or {},
        'inventory': inventory,
        'costs': app_state.costs,
        'closedDates': app_state.closed_dates or [],
        'retentionDays': SALE_RETENTION_DAYS,
        '_rev': app_state._rev,
    }
    _STATE_CACHE.update({
        'rev': app_state._rev,
        'date': today,
        'state': state,
    })
    return state


def save_state_to_db(state, app_state, rev):
    app_state.prices = state.get('prices') or {}
    app_state.service = as_int(state.get('service'), 10)
    app_state.seq = as_int(state.get('seq'), 1)
    app_state.seq_s = as_int(state.get('seqS'), 0)
    app_state.fish_list = state.get('fishList') or state.get('fish_list') or []
    app_state.stock = state.get('stock') or {}
    app_state.costs = state.get('costs') or {}
    app_state._rev = rev
    app_state.save(update_fields=['prices', 'service', 'seq', 'seq_s', 'fish_list', 'stock', 'costs', '_rev'])

    tables_data = state.get('tables') or {}
    existing_tables = {item.table_key: item for item in TableState.objects.select_for_update()}
    keep_tables = set()
    for key, data in tables_data.items():
        key = str(key)
        data = data or {}
        keep_tables.add(key)
        table_state = existing_tables.get(key) or TableState(table_key=key)
        table_state.items = data.get('items') or {}
        table_state.address = data.get('address')
        table_state.saboy = as_bool(data.get('saboy', False))
        table_state.delivery = as_bool(data.get('delivery', False))
        table_state.linked_table = str(data.get('linked_table', data.get('linkedTable')) or '').strip() or None
        table_state.save()
    TableState.objects.exclude(table_key__in=keep_tables).delete()

    tickets_data = state.get('tickets') or []
    existing_tickets = {item.id: item for item in Ticket.objects.select_for_update()}
    keep_tickets = []
    for data in tickets_data:
        ticket_id = as_int(data.get('id'), 0)
        if ticket_id <= 0:
            continue
        keep_tickets.append(ticket_id)
        ticket = existing_tickets.get(ticket_id) or Ticket(id=ticket_id)
        ticket.table_key = str(data.get('table', ''))
        ticket.items = data.get('items') or {}
        ticket.time = as_int(data.get('time'), 0)
        ticket.done = as_bool(data.get('done', False))
        ticket.acc = as_bool(data.get('acc', False))
        ticket.seen = as_bool(data.get('seen', False))
        ticket.done_at = as_int(data.get('doneAt'), 0) or None
        ticket.save()
    Ticket.objects.exclude(id__in=keep_tickets).delete()

    sales_data = state.get('sales') or []
    existing_sales = {item.id: item for item in Sale.objects.select_for_update()}
    keep_sales = []
    for data in sales_data:
        sale_id = as_int(data.get('id'), 0)
        if sale_id <= 0:
            continue
        keep_sales.append(sale_id)
        sale = existing_sales.get(sale_id) or Sale(id=sale_id)
        sale.time = as_int(data.get('time'), 0)
        sale.table_key = str(data.get('table', ''))
        sale.items = data.get('items') or {}
        sale.sub = data.get('sub') or 0
        sale.pct = as_int(data.get('pct'), 0)
        sale.fee = data.get('fee') or 0
        sale.total = data.get('total') or 0
        sale.address = data.get('address')
        sale.prices = data.get('prices') or {}
        sale.linked_table = str(data.get('linked_table', data.get('linkedTable')) or '').strip() or None
        sale.delivery = as_bool(data.get('delivery', False))
        sale.save()
    Sale.objects.exclude(id__in=keep_sales).delete()


def fish_details(items):
    """Baliq tafsilotlari: avval _fish, keyin eski formatdagi kg miqdorlari."""
    if not isinstance(items, dict):
        return []
    details = []
    covered = {}
    raw = items.get('_fish')
    if isinstance(raw, list):
        for entry in raw:
            if not isinstance(entry, dict) or entry.get('key') not in FISH_KEYS:
                continue
            try:
                kg = round(float(entry.get('kg') or 0), 2)
            except (TypeError, ValueError):
                continue
            if kg <= 0:
                continue
            # `taken` — baliq og'irlik ro'yxatidan tanlash paytida allaqachon
            # olingan (consume_fish_list uni yana o'chirmasligi kerak).
            details.append({
                'key': entry['key'],
                'kg': kg,
                'taken': bool(entry.get('taken') or entry.get('reserved')),
            })
            covered[entry['key']] = round(covered.get(entry['key'], 0) + kg, 2)
    # Eski cheklarda _fish bo'lmasligi mumkin — kg miqdoridan hisoblaymiz.
    for key in FISH_KEYS:
        try:
            qty = round(float(items.get(key) or 0), 2)
        except (TypeError, ValueError):
            continue
        rest = round(qty - covered.get(key, 0), 2)
        if rest > 0.001:
            details.append({'key': key, 'kg': rest, 'legacy': True})
    return details


def _fish_sold_changes(details, sign=1):
    changes = {}
    for detail in details:
        key, kg = detail['key'], detail['kg']
        changes[key] = round(changes.get(key, 0) + sign * kg, 2)
    return changes


def consume_fish_list(items):
    """Baliq oshpazga yuborilganda qoldiq ro'yxatidan o'chiradi.

    Faqat chek chiqarilganda hisobga qo'shish kerak, shuning uchun bu yerda
    sotilganlar hisobi o'zgartirilmaydi (aks holda baliq o'z-o'zidan qo'shiladi).
    """
    details = fish_details(items)
    if not details:
        return False
    app_state = AppState.get_state()
    fish_list = list(app_state.fish_list or [])
    changed = False
    for detail in details:
        # Tanlash paytida og'irlik ro'yxatidan allaqachon o'chirilgan baliqni
        # ikkinchi marta o'chirmaymiz (aks holda bir buyurtmaga ikki baliq ketadi).
        if detail.get('taken'):
            continue
        for index, entry in enumerate(fish_list):
            entry = entry or {}
            try:
                entry_kg = float(entry.get('kg') or 0)
            except (TypeError, ValueError):
                continue
            if entry.get('key') == detail['key'] and abs(entry_kg - detail['kg']) < 0.001:
                fish_list.pop(index)
                changed = True
                break
    if changed:
        app_state.fish_list = fish_list
        app_state.save(update_fields=['fish_list'])
    return changed


def restore_fish_list(items):
    """Ticket o'chirilganda baliqni qoldiq ro'yxatiga qaytaradi."""
    details = fish_details(items)
    if not details:
        return False
    app_state = AppState.get_state()
    fish_list = list(app_state.fish_list or [])
    now = int(timezone.now().timestamp() * 1000)
    for index, detail in enumerate(details):
        fish_list.append({'id': now + index, 'key': detail['key'], 'kg': detail['kg']})
    app_state.fish_list = fish_list
    app_state.save(update_fields=['fish_list'])
    return True


def count_fish_sold(items, sign=1):
    """Baliqni faqat chek chiqarilganda sotilganlar hisobiga qo'shadi.

    Chek qayta ochilsa (sign=-1) hisobdan ayiradi. Baliq qoldig'i ro'yxati
    oshpazga yuborilganda allaqachon kamaytirilgan, shu sabab bu yerda
    faqat kunlik sotilganlar hisobi yangilanadi.
    """
    return _change_inventory(_fish_sold_changes(fish_details(items), sign=sign))


def consume_stock(items):
    """Non/tabaka qoldig'ini kamaytiradi va kunlik sotilgan hisobini yuritadi."""
    sold = {}
    for key in OTHER_KEYS:
        try:
            qty = float((items or {}).get(key) or 0)
        except (TypeError, ValueError):
            qty = 0
        if qty > 0:
            sold[key] = round(qty, 2)
    if not sold:
        return False
    with transaction.atomic():
        app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
        stock = dict(app_state.stock or {})
        data = get_inventory(app_state)
        for key, qty in sold.items():
            data['sold'][key] = round(data['sold'].get(key, 0) + qty, 2)
            if key in STOCK_KEYS:
                try:
                    current = float(stock.get(key) or 0)
                except (TypeError, ValueError):
                    current = 0
                remaining = max(0.0, current - qty)
                stock[key] = int(remaining) if remaining == int(remaining) else remaining
        app_state.stock = stock
        app_state.inventory = data
        app_state.save(update_fields=['stock', 'inventory'])
    return True


def restore_stock(items):
    """Chek qayta ochilganda qoldiq va sotilgan hisobini tiklaydi."""
    sold = {}
    for key in OTHER_KEYS:
        try:
            qty = float((items or {}).get(key) or 0)
        except (TypeError, ValueError):
            qty = 0
        if qty > 0:
            sold[key] = round(qty, 2)
    if not sold:
        return False
    with transaction.atomic():
        app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
        stock = dict(app_state.stock or {})
        data = get_inventory(app_state)
        for key, qty in sold.items():
            data['sold'][key] = round(max(0.0, data['sold'].get(key, 0) - qty), 2)
            if key in STOCK_KEYS:
                try:
                    current = float(stock.get(key) or 0)
                except (TypeError, ValueError):
                    current = 0
                restored = round(current + qty, 2)
                stock[key] = int(restored) if restored == int(restored) else restored
        app_state.stock = stock
        app_state.inventory = data
        app_state.save(update_fields=['stock', 'inventory'])
    return True


def create_ticket_row(fields, ticket_id=0):
    """Ticketni atomik yaratadi.

    Bir nechta ofitsiant bir vaqtda yuborsa ham ID to'qnashmaydi: ID
    `AppState.seq` va mavjud eng katta ID asosida, tranzaksiya ichida
    tanlanadi. Band bo'lsa keyingi bo'sh raqamga o'tadi.
    """
    fields = dict(fields or {})
    fields.pop('id', None)
    with transaction.atomic():
        app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
        ticket_id = as_int(ticket_id, 0)
        if ticket_id <= 0:
            last_ticket = Ticket.objects.order_by('-id').first()
            ticket_id = max(
                app_state.seq or 1,
                (last_ticket.id if last_ticket else 0) + 1,
            )
        while Ticket.objects.filter(pk=ticket_id).exists():
            ticket_id += 1
        ticket = Ticket.objects.create(id=ticket_id, **fields)
        if ticket_id >= (app_state.seq or 1):
            app_state.seq = ticket_id + 1
            app_state.save(update_fields=['seq'])
    return ticket


def bump_revision(kind='', ticket=None, table=''):
    with transaction.atomic():
        app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
        app_state._rev = (app_state._rev or 0) + 1
        if not app_state.prices:
            app_state.prices = dict(DEFAULT_PRICES)
        app_state.save()
        rev = app_state._rev
    notify_subscribers(
        rev=rev,
        kind=kind,
        ticket_id=getattr(ticket, 'id', None),
        table=table or getattr(ticket, 'table_key', '') or '',
    )
    return rev


def notify_subscribers(rev=None, kind='', ticket_id=None, table=''):
    """Go real-time serverga xabar beradi; Django SSE obunachilari bo'lsa,
    ularga ham to'liq surat yuboradi.

    Muhim: avval har bir yozishda butun holat yig'ilardi. Endi obunachi
    bo'lmasa bu og'ir ish bajarilmaydi — faqat yengil rev xabari ketadi.
    """
    if rev is None:
        rev = get_rev()
    publish_realtime(rev, kind=kind, ticket_id=ticket_id, table=table)
    if not EVENT_SUBSCRIBERS:
        return
    state = load_state_from_db()
    payload = json.dumps({'rev': state['_rev'], 'state': state})
    for subscriber in EVENT_SUBSCRIBERS[:]:
        try:
            subscriber.write(f'data: {payload}\n\n')
            subscriber.flush()
        except Exception:
            if subscriber in EVENT_SUBSCRIBERS:
                EVENT_SUBSCRIBERS.remove(subscriber)

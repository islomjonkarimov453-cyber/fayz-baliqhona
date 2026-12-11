from django.db import transaction
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .api import _current_price, _sales_for_period, _sale_price, _sale_quantity
from .drf_serializers import (
    AppStateSerializer,
    CategorySerializer,
    OrderSerializer,
    ProductSerializer,
    SaleSerializer,
    TableSerializer,
    TableStateSerializer,
    TicketSerializer,
    _normalize_order_items,
    _recalculate_order_total,
    now_ms,
)
from .print_queue import TOKEN as PRINT_TOKEN
from .print_queue import ack as print_ack
from .print_queue import enqueue as print_enqueue
from .print_queue import pending as print_pending
from .models import (
    AppState,
    Category,
    Order,
    Product,
    Sale,
    Table,
    TableState,
    Ticket,
)
from .state import (
    DEFAULT_PRICES,
    FISH_KEYS,
    OTHER_KEYS,
    PRODUCT_LABELS,
    bump_revision,
    close_current_day,
    consume_fish_list,
    consume_stock,
    count_fish_sold,
    load_state_from_db,
    notify_subscribers,
    restore_fish_list,
    restore_stock,
)


class RevisionMixin:
    """Har bir yozish amalidan keyin umumiy revision'ni oshiradi."""

    def perform_create(self, serializer):
        serializer.save()
        bump_revision()

    def perform_update(self, serializer):
        serializer.save()
        bump_revision()

    def perform_destroy(self, instance):
        instance.delete()
        bump_revision()


class CategoryViewSet(RevisionMixin, viewsets.ModelViewSet):
    queryset = Category.objects.order_by('id')
    serializer_class = CategorySerializer


class ProductViewSet(RevisionMixin, viewsets.ModelViewSet):
    serializer_class = ProductSerializer

    def get_queryset(self):
        queryset = Product.objects.select_related('category').order_by('id')
        category_id = self.request.query_params.get('category')
        if category_id:
            queryset = queryset.filter(category_id=category_id)
        search = self.request.query_params.get('search')
        if search:
            queryset = queryset.filter(name__icontains=search)
        return queryset


class TableViewSet(RevisionMixin, viewsets.ModelViewSet):
    queryset = Table.objects.order_by('number')
    serializer_class = TableSerializer

    @action(detail=True, methods=['post'])
    def open(self, request, pk=None):
        table = self.get_object()
        table.is_busy = True
        table.save(update_fields=['is_busy'])
        bump_revision()
        return Response(self.get_serializer(table).data)

    @action(detail=True, methods=['post'])
    def close(self, request, pk=None):
        table = self.get_object()
        table.is_busy = False
        table.save(update_fields=['is_busy'])
        bump_revision()
        return Response(self.get_serializer(table).data)


class OrderViewSet(RevisionMixin, viewsets.ModelViewSet):
    serializer_class = OrderSerializer

    def get_queryset(self):
        queryset = (
            Order.objects
            .select_related('table')
            .prefetch_related('items__product')
            .order_by('-created_at')
        )
        status_value = self.request.query_params.get('status')
        if status_value:
            queryset = queryset.filter(status=status_value)
        order_type = self.request.query_params.get('order_type')
        if order_type:
            queryset = queryset.filter(order_type=order_type)
        table_id = self.request.query_params.get('table')
        if table_id:
            queryset = queryset.filter(table_id=table_id)
        return queryset

    @action(detail=True, methods=['post'])
    def complete(self, request, pk=None):
        order = self.get_object()
        order.status = str(request.data.get('status') or 'Tayyor').strip()
        order.save(update_fields=['status'])
        bump_revision()
        return Response(self.get_serializer(order).data)

    @action(detail=True, methods=['post'], url_path='items')
    def add_items(self, request, pk=None):
        order = self.get_object()
        rows = _normalize_order_items(request.data.get('items'))
        with transaction.atomic():
            for product, quantity in rows:
                order.items.create(product=product, quantity=quantity)
            _recalculate_order_total(order)
        bump_revision()
        return Response(self.get_serializer(order).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['delete'], url_path=r'items/(?P<item_id>\d+)')
    def remove_item(self, request, pk=None, item_id=None):
        order = self.get_object()
        item = order.items.filter(pk=item_id).first()
        if item is None:
            return Response({'detail': 'Not found'}, status=status.HTTP_404_NOT_FOUND)
        item.delete()
        _recalculate_order_total(order)
        bump_revision()
        return Response(self.get_serializer(order).data)


class TicketViewSet(RevisionMixin, viewsets.ModelViewSet):
    serializer_class = TicketSerializer

    def perform_create(self, serializer):
        ticket = serializer.save()
        # Baliq faqat qoldiq ro'yxatidan o'chiriladi; sotilganlar hisobiga
        # faqat chek chiqarilganda qo'shiladi (ikki marta hisoblanmasligi uchun).
        consume_fish_list(ticket.items)
        bump_revision(kind='ticket_new', ticket=ticket)

    def perform_destroy(self, instance):
        items = dict(instance.items or {})
        table_key = instance.table_key
        instance.delete()
        restore_fish_list(items)
        bump_revision(kind='ticket_delete', table=table_key)

    def get_queryset(self):
        queryset = Ticket.objects.order_by('id')
        for key in ('done', 'acc', 'seen'):
            value = self.request.query_params.get(key)
            if value is not None:
                queryset = queryset.filter(**{key: value.lower() in ('1', 'true', 'yes', 'on')})
        table_key = self.request.query_params.get('table')
        if table_key:
            queryset = queryset.filter(table_key=table_key)
        return queryset

    @action(detail=True, methods=['post'])
    def accept(self, request, pk=None):
        ticket = self.get_object()
        ticket.acc = True
        ticket.save(update_fields=['acc'])
        bump_revision(kind='ticket_accept', ticket=ticket)
        return Response(self.get_serializer(ticket).data)

    @action(detail=True, methods=['post'])
    def ready(self, request, pk=None):
        ticket = self.get_object()
        ticket.done = True
        ticket.seen = False
        ticket.done_at = now_ms()
        ticket.save(update_fields=['done', 'seen', 'done_at'])
        bump_revision(kind='ticket_ready', ticket=ticket)
        return Response(self.get_serializer(ticket).data)

    @action(detail=True, methods=['post'])
    def seen(self, request, pk=None):
        ticket = self.get_object()
        ticket.seen = True
        ticket.save(update_fields=['seen'])
        bump_revision(kind='ticket_seen', ticket=ticket)
        return Response(self.get_serializer(ticket).data)


class SaleViewSet(RevisionMixin, viewsets.ModelViewSet):
    serializer_class = SaleSerializer

    def perform_create(self, serializer):
        sale = serializer.save()
        # Baliq faqat chek chiqarilganda hisobga qo'shiladi. Oshpazga yuborish
        # (ticket) paytida qo'shilmaydi — ikki marta hisoblanib ketmasligi uchun.
        # Agar oshpazga yuborilmasdan to'g'ridan-to'g'ri yopilgan bo'lsa,
        # baliq hali ro'yxatda qolgan bo'lishi mumkin — shu yerda ham o'chiramiz.
        consume_fish_list(sale.items)
        count_fish_sold(sale.items)
        consume_stock(sale.items)
        bump_revision(kind='sale_new', table=sale.table_key)

    def get_queryset(self):
        queryset = Sale.objects.order_by('id')
        period = self.request.query_params.get('period')
        if period:
            try:
                queryset = _sales_for_period(period)
            except ValueError as exc:
                raise ValidationError({'period': str(exc)})
        start = self.request.query_params.get('from')
        if start:
            queryset = queryset.filter(time__gte=start)
        end = self.request.query_params.get('to')
        if end:
            queryset = queryset.filter(time__lte=end)
        return queryset

    @action(detail=True, methods=['post'])
    def reopen(self, request, pk=None):
        sale = self.get_object()
        items = dict(sale.items or {})
        table_key = sale.table_key
        with transaction.atomic():
            table_state, _ = TableState.objects.update_or_create(
                table_key=table_key,
                defaults={
                    'items': items,
                    'address': sale.address or '',
                    'saboy': str(table_key).startswith('S'),
                    'delivery': sale.delivery,
                    'linked_table': sale.linked_table or None,
                },
            )
            if table_key.isdigit():
                Table.objects.filter(number=int(table_key)).update(is_busy=True)
            sale.delete()
        # Chek bekor qilingani uchun sotilganlar hisobi va qoldiq tiklanadi.
        # Baliq qoldig'i ro'yxati oshpazga yuborilganda allaqachon kamaygan,
        # shuning uchun uni qayta qo'shmaymiz.
        restore_stock(items)
        count_fish_sold(items, sign=-1)
        bump_revision()
        return Response({
            'table_state': {
                'table_key': table_state.table_key,
                'items': table_state.items,
                'address': table_state.address or '',
                'saboy': table_state.saboy,
                'linked_table': table_state.linked_table or '',
            }
        })

    @action(detail=False, methods=['delete'])
    def clear(self, request):
        Sale.objects.all().delete()
        bump_revision()
        return Response({'deleted': True})


class TableStateViewSet(RevisionMixin, viewsets.ModelViewSet):
    queryset = TableState.objects.order_by('table_key')
    serializer_class = TableStateSerializer
    lookup_field = 'table_key'

    def perform_destroy(self, instance):
        table_key = str(instance.table_key)
        instance.delete()
        if table_key.isdigit():
            Table.objects.filter(number=int(table_key)).update(is_busy=False)
        bump_revision(kind='table_update', table=table_key)


class SettingsAPIView(APIView):
    def get(self, request):
        app_state = AppState.get_state()
        return Response(AppStateSerializer(app_state).data)

    def put(self, request):
        return self._save(request, partial=False)

    def patch(self, request):
        return self._save(request, partial=True)

    def _save(self, request, partial):
        app_state = AppState.get_state()
        serializer = AppStateSerializer(app_state, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        bump_revision()
        app_state.refresh_from_db()
        return Response(AppStateSerializer(app_state).data)


class FishWeightAPIView(APIView):
    def post(self, request):
        key = str(request.data.get('key') or '').strip()
        if key not in FISH_KEYS:
            raise ValidationError({'key': 'baliq turi noto‘g‘ri'})
        try:
            kg = round(float(request.data.get('kg')), 2)
        except (TypeError, ValueError):
            raise ValidationError({'kg': 'og‘irlik noto‘g‘ri'})
        if kg < 0:
            raise ValidationError({'kg': 'og‘irlik manfiy bo‘lmasligi kerak'})
        with transaction.atomic():
            app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
            fish_list = list(app_state.fish_list or [])
            fish_list.append({'id': now_ms(), 'key': key, 'kg': kg})
            app_state.fish_list = fish_list
            app_state.save(update_fields=['fish_list'])
        bump_revision()
        app_state.refresh_from_db()
        return Response(AppStateSerializer(app_state).data)

    def delete(self, request):
        raw_id = request.data.get('id', request.query_params.get('id'))
        try:
            fish_id = int(raw_id)
        except (TypeError, ValueError):
            raise ValidationError({'id': 'id noto‘g‘ri'})
        with transaction.atomic():
            app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
            fish_list = list(app_state.fish_list or [])
            remaining = [
                entry for entry in fish_list
                if int((entry or {}).get('id') or 0) != fish_id
            ]
            if len(remaining) == len(fish_list):
                # Allaqachon boshqa ofitsiant/oshpaz tanlab bo'lgan og'irlik.
                raise ValidationError({'id': 'Bu baliq allaqachon tanlangan'})
            app_state.fish_list = remaining
            app_state.save(update_fields=['fish_list'])
        bump_revision()
        app_state.refresh_from_db()
        return Response(AppStateSerializer(app_state).data)


class CloseDayAPIView(APIView):
    def post(self, request):
        close_current_day()
        bump_revision()
        app_state = AppState.get_state()
        return Response(AppStateSerializer(app_state).data)


class SettingsResetAPIView(APIView):
    def post(self, request):
        with transaction.atomic():
            Sale.objects.all().delete()
            Ticket.objects.all().delete()
            TableState.objects.all().delete()
            Table.objects.update(is_busy=False)
            app_state, _ = AppState.objects.select_for_update().get_or_create(pk=1)
            app_state.seq = 1
            app_state.seq_s = 0
            app_state._rev = (app_state._rev or 0) + 1
            if not app_state.prices:
                app_state.prices = dict(DEFAULT_PRICES)
            app_state.save()
        notify_subscribers()
        return Response(AppStateSerializer(app_state).data)


def _period(request):
    period = request.query_params.get('period', 'all')
    try:
        return period, _sales_for_period(period)
    except ValueError as exc:
        raise ValidationError({'period': str(exc)})


class StatsSummaryAPIView(APIView):
    def get(self, request):
        period, sales = _period(request)
        sales = list(sales)
        revenue = sum(float(sale.total or 0) for sale in sales)
        items_total = sum(float(sale.sub or 0) for sale in sales)
        service_fee = sum(float(sale.fee or 0) for sale in sales)
        fish_kg = sum(_sale_quantity(sale, key) for sale in sales for key in FISH_KEYS)
        busy_tables = sum(
            1
            for table_state in TableState.objects.all()
            if not str(table_state.table_key).startswith('S') and (table_state.items or {})
        )
        total_tables = Table.objects.count() or 7
        return Response({
            'period': period,
            'receipts': len(sales),
            'revenue': round(revenue, 2),
            'items_total': round(items_total, 2),
            'service_fee': round(service_fee, 2),
            'fish_kg': round(fish_kg, 2),
            'busy_tables': busy_tables,
            'total_tables': total_tables,
        })


class StatsFishAPIView(APIView):
    def get(self, request):
        period, sales = _period(request)
        sales = list(sales)
        total_kg = sum(_sale_quantity(sale, key) for sale in sales for key in FISH_KEYS)
        total_amount = sum(
            _sale_quantity(sale, key) * _sale_price(sale, key)
            for sale in sales
            for key in FISH_KEYS
        )
        results = []
        for key in FISH_KEYS:
            quantity = sum(_sale_quantity(sale, key) for sale in sales)
            amount = sum(_sale_quantity(sale, key) * _sale_price(sale, key) for sale in sales)
            results.append({
                'key': key,
                'name': PRODUCT_LABELS.get(key, key),
                'price': _current_price(key),
                'quantity': round(quantity, 2),
                'amount': round(amount, 2),
                'share': round((quantity / total_kg * 100) if total_kg else 0, 2),
            })
        return Response({
            'period': period,
            'results': results,
            'total_kg': round(total_kg, 2),
            'total_amount': round(total_amount, 2),
        })


class StatsOtherAPIView(APIView):
    def get(self, request):
        period, sales = _period(request)
        sales = list(sales)
        results = []
        total_amount = 0.0
        for key in OTHER_KEYS:
            quantity = sum(_sale_quantity(sale, key) for sale in sales)
            amount = sum(_sale_quantity(sale, key) * _sale_price(sale, key) for sale in sales)
            total_amount += amount
            results.append({
                'key': key,
                'name': PRODUCT_LABELS.get(key, key),
                'price': _current_price(key),
                'quantity': round(quantity, 2),
                'amount': round(amount, 2),
            })
        return Response({
            'period': period,
            'results': results,
            'total_amount': round(total_amount, 2),
        })


class StateAPIView(APIView):
    """Read-only snapshot (frontend polling uchun)."""

    def get(self, request):
        state = load_state_from_db()
        rev = state.get('_rev', 0)
        etag = f'"{rev}"'
        if request.headers.get('If-None-Match') == etag:
            return Response(status=status.HTTP_304_NOT_MODIFIED)
        response = Response({'rev': rev, 'state': state})
        response['ETag'] = etag
        response['Cache-Control'] = 'no-cache'
        return response


class RevAPIView(APIView):
    """Faqat revision raqami — tez-tez so'rash uchun juda yengil endpoint."""

    def get(self, request):
        row = AppState.objects.filter(pk=1).only('_rev').first()
        rev = (row._rev if row else 0) or 0
        return Response({'rev': rev, 'time': now_ms()})


class LoginAPIView(APIView):
    """Mobil ilova login: username + password -> rol."""

    ROLE_BY_USERNAME = {'admin': 'admin', 'admin2': 'cook', 'admin3': 'waiter'}

    def post(self, request):
        from django.contrib.auth import authenticate

        username = (request.data.get('username') or '').strip()
        password = request.data.get('password') or ''
        role = self.ROLE_BY_USERNAME.get(username)
        if role is None:
            return Response({'error': "Login yoki parol noto'g'ri"},
                            status=status.HTTP_401_UNAUTHORIZED)
        user = authenticate(request, username=username, password=password)
        if user is None:
            return Response({'error': "Login yoki parol noto'g'ri"},
                            status=status.HTTP_401_UNAUTHORIZED)
        return Response({'role': role, 'name': user.get_full_name() or username})


class PrintReceiptAPIView(APIView):
    """Chekni brauzer dialogisiz, to'g'ridan-to'g'ri termoprinterga yuboradi."""

    def post(self, request):
        from .print_service import print_any

        payload = request.data if isinstance(request.data, dict) else {}
        if payload.get('kind') == 'inventory':
            valid = bool(payload.get('fish') or payload.get('other'))
        elif payload.get('kind') == 'summary':
            valid = bool(payload.get('rows'))
        else:
            valid = bool(payload.get('items'))
        if not valid:
            return Response({'error': "Chek ma'lumotlari yuborilmadi"},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            result = print_any(payload)
        except Exception as exc:
            return Response({'error': str(exc)},
                            status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        # Serverda printer yo'q (telefon, boshqa shahar va h.k.) — chekni
        # navbatga qo'yamiz. Printer ulangan kompyuter uni olib chop etadi.
        if isinstance(result, dict) and result.get('fallback'):
            job_id = print_enqueue(payload)
            return Response({
                'printed': True,
                'queued': True,
                'id': job_id,
                'message': "Chek printerga yuborildi",
            })

        return Response(result)


class PrintPendingAPIView(APIView):
    """Printer kompyuteri navbatdagi cheklarni oladi."""

    def get(self, request):
        if request.headers.get('X-Print-Token', '') != PRINT_TOKEN:
            return Response({'error': 'not authorized'},
                            status=status.HTTP_403_FORBIDDEN)
        return Response({'jobs': print_pending()})


class PrintAckAPIView(APIView):
    """Chop etilgan cheklarni navbatdan o'chiradi."""

    def post(self, request):
        if request.headers.get('X-Print-Token', '') != PRINT_TOKEN:
            return Response({'error': 'not authorized'},
                            status=status.HTTP_403_FORBIDDEN)
        ids = request.data.get('ids') if isinstance(request.data, dict) else []
        print_ack(ids)
        return Response({'ok': True})


class HealthAPIView(APIView):
    def get(self, request):
        from django.utils import timezone

        return Response({
            'status': 'ok',
            'rev': AppState.get_state()._rev,
            'time': int(timezone.now().timestamp() * 1000),
        })

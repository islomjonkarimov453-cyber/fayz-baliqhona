"""Go real-time serveriga revision xabarlarini yuboradi.

Django so'rovi hech qachon Go server javobini kutmaydi: xabar navbatga
qo'yiladi va alohida fon ipi uni yuboradi. Go server o'chirilgan bo'lsa
xabarlar shunchaki tashlab yuboriladi — sayt baribir ishlayveradi.
"""

import json
import logging
import queue
import threading

from django.conf import settings

log = logging.getLogger(__name__)

_QUEUE = queue.Queue(maxsize=512)
_WORKER = None
_WORKER_LOCK = threading.Lock()


def enabled():
    return bool((getattr(settings, 'REALTIME_URL', '') or '').strip())


def publish(rev, kind='', ticket_id=None, table=''):
    """Revision o'zgarganini Go serverga xabar qiladi (non-blocking)."""
    if not enabled():
        return
    payload = {'rev': int(rev or 0), 'kind': kind or ''}
    if ticket_id:
        try:
            payload['ticketId'] = int(ticket_id)
        except (TypeError, ValueError):
            pass
    if table:
        payload['table'] = str(table)
    try:
        _QUEUE.put_nowait(payload)
    except queue.Full:
        # Eng eski xabarni tashlab, yangisini qo'shamiz — eng so'nggi rev muhim.
        try:
            _QUEUE.get_nowait()
        except queue.Empty:
            pass
        try:
            _QUEUE.put_nowait(payload)
        except queue.Full:
            pass
    _ensure_worker()


def _ensure_worker():
    global _WORKER
    if _WORKER is not None and _WORKER.is_alive():
        return
    with _WORKER_LOCK:
        if _WORKER is not None and _WORKER.is_alive():
            return
        _WORKER = threading.Thread(
            target=_run, name='fayz-realtime-publisher', daemon=True
        )
        _WORKER.start()


def _run():
    try:
        import requests
    except ImportError:  # pragma: no cover - requests odatda o'rnatilgan
        log.warning('requests topilmadi: real-time xabarlar o\'chirilgan')
        return

    url = (getattr(settings, 'REALTIME_URL', '') or '').rstrip('/') + '/publish'
    headers = {
        'Content-Type': 'application/json',
        'X-Realtime-Token': getattr(settings, 'REALTIME_TOKEN', '') or '',
    }
    session = requests.Session()
    while True:
        payload = _QUEUE.get()
        try:
            # Navbatda bir nechta rev bo'lsa, eng so'nggisini yuboramiz.
            for _ in range(64):
                try:
                    nxt = _QUEUE.get_nowait()
                except queue.Empty:
                    break
                if int(nxt.get('rev') or 0) >= int(payload.get('rev') or 0):
                    payload = nxt
            session.post(
                url,
                data=json.dumps(payload, ensure_ascii=False),
                headers=headers,
                timeout=0.6,
            )
        except Exception:
            # Go server vaqtincha ishlamayapti — keyingi xabarda qayta urinamiz.
            pass
        finally:
            _QUEUE.task_done()

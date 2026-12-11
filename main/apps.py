from django.apps import AppConfig
from django.conf import settings
from django.db.backends.signals import connection_created


def _sqlite_pragmas(sender, connection, **kwargs):
    """SQLite'ni ko'p qurilma uchun tezroq va barqarorroq qiladi.

    WAL rejimida o'qish yozishni bloklamaydi, `busy_timeout` esa bir vaqtda
    yozayotgan ofitsiant/oshpaz so'rovlarini kutib turadi.
    """
    if not getattr(settings, 'SQLITE_WAL', True):
        return
    if connection.vendor != 'sqlite':
        return
    try:
        with connection.cursor() as cursor:
            cursor.execute('PRAGMA journal_mode=WAL;')
            cursor.execute('PRAGMA synchronous=NORMAL;')
            cursor.execute('PRAGMA busy_timeout=20000;')
            cursor.execute('PRAGMA temp_store=MEMORY;')
    except Exception:
        # PRAGMA qo'llanmasa ham oddiy rejimda ishlashda davom etamiz.
        pass


class MainConfig(AppConfig):
    name = 'main'

    def ready(self):
        connection_created.connect(
            _sqlite_pragmas, dispatch_uid='main.sqlite_pragmas'
        )

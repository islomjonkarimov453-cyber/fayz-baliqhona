"""Serverdagi chek navbati.

Telefon kabi qurilmalarda mahalliy printer agenti bo'lmaydi: ular chekni
serverga yuboradi, server esa uni navbatga saqlaydi. Printer ulangan
kompyuter navbatdan olib, USB printerga chop etadi.

Fayllar atomik tarzda yoziladi — bir necha gunicorn ishchisi bir vaqtda
yozsa ham ziddiyat bo'lmaydi. Eski cheklar (15 daqiqadan kechikkan)
avtomatik o'chiriladi, shunda kompyuter uzoq vaqt o'chirilgan bo'lsa
keyin eski cheklar chiqib ketmaydi.
"""

import json
import os
import time
import uuid
from pathlib import Path

from django.conf import settings

TOKEN = os.environ.get(
    "PRINT_AGENT_TOKEN", "a6c893220581e4619fcf874cee0e0a724655ca402113181f"
)
MAX_AGE = 15 * 60
QUEUE_DIR = Path(settings.BASE_DIR) / "print_queue"


def _ensure_dir():
    QUEUE_DIR.mkdir(parents=True, exist_ok=True)


def enqueue(payload):
    """Chekni navbatga qo'shib, uning ID sini qaytaradi."""
    _ensure_dir()
    job_id = uuid.uuid4().hex
    data = {"id": job_id, "created": time.time(), "payload": payload}
    tmp = QUEUE_DIR / ("." + job_id + ".tmp")
    target = QUEUE_DIR / (job_id + ".json")
    tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, target)
    return job_id


def pending():
    """Navbatdagi cheklarni qaytaradi (eskilarini o'chiradi)."""
    _ensure_dir()
    now = time.time()
    jobs = []
    for path in sorted(QUEUE_DIR.glob("*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            try:
                path.unlink()
            except OSError:
                pass
            continue
        if now - float(data.get("created", 0)) > MAX_AGE:
            try:
                path.unlink()
            except OSError:
                pass
            continue
        jobs.append(data)
    return jobs


def ack(job_ids):
    """Chop etilgan cheklarni navbatdan o'chiradi."""
    _ensure_dir()
    for job_id in job_ids or []:
        if not isinstance(job_id, str) or not job_id.isalnum():
            continue
        try:
            (QUEUE_DIR / (job_id + ".json")).unlink()
        except OSError:
            pass

"""Mahalliy chop etish ko'prigi.

Jonli saytdan (https://fayz-baliqhona.uz) kelgan chek buyrug'ini qabul qilib,
printer ulangan kompyuterda to'g'ridan-to'g'ri ESC/POS orqali chop etadi.
Brauzerning chop etish oynasi ishlatilmaydi.

Faqat 127.0.0.1 da ishlaydi, tashqaridan ko'rinmaydi.
"""

import json
import os
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE_DIR))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

import django  # noqa: E402

django.setup()

from main.print_service import print_any  # noqa: E402

HOST = "127.0.0.1"
PORT = int(os.environ.get("PRINT_AGENT_PORT", "17777"))

# Telefon va boshqa qurilmalar chekni serverga yuboradi — bu xizmat ularni
# navbatdan olib, shu kompyuterdagi USB printerga chop etadi.
# PRINT_SERVER: server manzili (masalan https://islomjonkarimov.pythonanywhere.com/api/v1)
SERVER = os.environ.get(
    "PRINT_SERVER",
    "https://fayz-baliqhona.uz/api/v1",
).rstrip("/")
# PRINT_AGENT_TOKEN: serverdagi token bilan bir xil bo'lishi kerak
TOKEN = os.environ.get(
    "PRINT_AGENT_TOKEN",
    os.environ.get("PRINT_TOKEN", "a6c893220581e4619fcf874cee0e0a724655ca402113181f"),
)
POLL_INTERVAL = int(os.environ.get("PRINT_POLL_INTERVAL", "2"))
_printed_jobs = set()

_DEFAULT_ORIGINS = {
    "https://fayz-baliqhona.uz",
    "https://www.fayz-baliqhona.uz",
    "http://fayz-baliqhona.uz",
    "http://www.fayz-baliqhona.uz",
    "https://islomjonkarimov.pythonanywhere.com",
    "http://islomjonkarimov.pythonanywhere.com",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:8443",
    "https://localhost:8443",
    "http://127.0.0.1:8443",
    "https://127.0.0.1:8443",
}
_extra_origins = os.environ.get("PRINT_ALLOWED_ORIGINS", "")
ALLOWED_ORIGINS = _DEFAULT_ORIGINS | {
    o.strip() for o in _extra_origins.split(",") if o.strip()
}


def _api_request(method, path, data=None):
    url = SERVER + path
    body = json.dumps(data).encode("utf-8") if data is not None else None
    req = urllib.request.Request(
        url, data=body, method=method,
        headers={"X-Print-Token": TOKEN, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=12) as response:
        return json.loads(response.read().decode("utf-8"))


def poll_loop():
    """Serverdagi navbatdan cheklarni olib chop etadi (telefon uchun)."""
    while True:
        try:
            jobs = _api_request("GET", "/print/pending/").get("jobs", [])
        except Exception as exc:  # noqa: BLE001
            print(f"Navbat olish xatosi: {exc}", flush=True)
            time.sleep(POLL_INTERVAL)
            continue
        done = []
        for job in jobs:
            job_id = job.get("id")
            if not job_id:
                continue
            if job_id in _printed_jobs:
                done.append(job_id)  # chop etilgan, faqat tasdiqlash qolgan
                continue
            try:
                print_any(job.get("payload") or {})
            except Exception as exc:  # noqa: BLE001
                print(f"Chek {job_id} chop etilmadi: {exc}", flush=True)
                continue  # printer yoqilganda yana urinadi
            _printed_jobs.add(job_id)
            done.append(job_id)
        if done:
            try:
                _api_request("POST", "/print/ack/", {"ids": done})
            except Exception as exc:  # noqa: BLE001
                print(f"Tasdiqlash xatosi: {exc}", flush=True)
        time.sleep(POLL_INTERVAL)


class Handler(BaseHTTPRequestHandler):
    server_version = "FayzPrintAgent/1.0"

    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ALLOWED_ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "86400")

    def _json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.path.split("?")[0] in ("/health", "/"):
            self._json({"status": "ok", "service": "fayz-print-agent"})
        else:
            self._json({"error": "not found"}, 404)

    def do_POST(self):
        if self.path.split("?")[0] != "/print":
            self._json({"error": "not found"}, 404)
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(payload, dict):
                raise ValueError("Chek ma'lumotlari yuborilmadi")
            kind = payload.get("kind")
            if kind == "inventory":
                if not (payload.get("fish") or payload.get("other")):
                    raise ValueError("Inventar ma'lumotlari yuborilmadi")
            elif kind == "summary":
                if not payload.get("rows"):
                    raise ValueError("Hisobot ma'lumotlari yuborilmadi")
            elif not payload.get("items"):
                raise ValueError("Chek ma'lumotlari yuborilmadi")
            result = print_any(payload)
            self._json(result, 200 if result.get("printed") else 503)
        except Exception as exc:  # noqa: BLE001
            self._json({"error": str(exc)}, 500)

    def log_message(self, fmt, *args):
        pass


def main():
    threading.Thread(target=poll_loop, daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"Fayz print agent: http://{HOST}:{PORT}", flush=True)
    print(f"Server navbati: {SERVER}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

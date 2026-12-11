"""Termoprinterga ESC/POS buyruqlarini to'g'ridan-to'g'ri yuborish.

Brauzerning chop etish oynasi ishlatilmaydi: chek ma'lumotlari API orqali
keladi, server ularni ESC/POS baytlariga aylantirib CUPSning ``lp`` buyrug'i
bilan printerga yuboradi. Printer server bilan bir kompyuterda bo'lishi kerak.
"""

import os
import re
import subprocess

from .state import FISH_KEYS, PRODUCT_LABELS

ESC = b"\x1b"
GS = b"\x1d"


def _ascii(value):
    """ESC/POS faqat ASCII tushunadi — harflarni xavfsiz ASCIIga o'tkazamiz."""
    text = str(value if value is not None else "")
    for old, new in (
        ("“", '"'), ("”", '"'), ("‘", "'"), ("’", "'"),
        ("–", "-"), ("—", "-"), (" ", " "), (" ", " "),
    ):
        text = text.replace(old, new)
    return text.encode("ascii", "replace").decode("ascii")


def _money(value):
    try:
        amount = int(round(float(value or 0)))
    except (TypeError, ValueError):
        amount = 0
    return f"{amount:,}".replace(",", " ")


def _qty(value):
    try:
        number = round(float(value or 0), 2)
    except (TypeError, ValueError):
        number = 0.0
    return f"{number:g}"


def _row(left, right, width):
    """Ikki ustunli satr: chap matn + o'ng summa, kenglik bo'yicha tekislanadi."""
    left = _ascii(left)
    right = _ascii(right)
    room = max(1, width - len(right) - 1)
    if len(left) > room:
        left = left[:room]
    return left + " " * max(1, width - len(left) - len(right)) + right


def build_receipt(payload):
    """Chek ma'lumotlaridan ESC/POS baytlarini yaratadi."""
    try:
        paper = int(payload.get("width") or 58)
    except (TypeError, ValueError):
        paper = 58
    width = 32 if paper == 58 else 48

    out = bytearray()
    out.extend(ESC + b"@")
    out.extend(ESC + b"t\x00")   # ASCII / PC437 kod sahifasi
    # Printer uyg'onganida dastlabki baytlar yo'qoladi — ular shu bo'sh
    # satrlarga ketadi, sarlavhaga emas. Shuning uchun "FAYZ" qolmaydi.
    out.extend((b" " * width + b"\n") * 2)

    def line(text="", align=0, bold=False):
        out.extend(ESC + b"a\x00")
        out.extend(ESC + b"E" + bytes([1 if bold else 0]))
        out.extend(_ascii(text).encode("ascii", "replace") + b"\n")
        out.extend(ESC + b"E\x00")

    def center(text, bold=False):
        # Markazlashni bo'sh joy bilan qilamiz: ba'zi printerlar ESC a 1 ni
        # tushunmaydi va sarlavhani o'rtaga emas, tasodifiy joyga qo'yadi.
        text = _ascii(text)
        pad = max(0, (width - len(text)) // 2)
        line(" " * pad + text, bold=bold)

    center("FAYZ BALIQXONASI", bold=True)
    line("=" * width)

    line(_row("Chek No:", payload.get("id", ""), width))
    raw_time = payload.get("time")
    try:
        from datetime import datetime
        date_text = datetime.fromtimestamp(float(raw_time) / 1000).strftime("%Y-%m-%d %H:%M")
    except (TypeError, ValueError, OSError, OverflowError):
        date_text = str(raw_time or "")
    line(_row("Sana:", date_text, width))
    table_label = payload.get("table_label") or payload.get("table", "")
    line(_row("Hona:", table_label, width))

    address = _ascii(payload.get("address") or "")
    if address:
        for index in range(0, len(address), width):
            line(_row("Manzil:" if index == 0 else "", address[index:index + width], width))

    line("-" * width)

    items = payload.get("items") or {}
    prices = payload.get("prices") or {}
    for key, label in PRODUCT_LABELS.items():
        try:
            quantity = float(items.get(key) or 0)
        except (TypeError, ValueError):
            continue
        if quantity <= 0:
            continue
        unit = "kg" if key in FISH_KEYS else "dona"
        try:
            amount = quantity * float(prices.get(key) or 0)
        except (TypeError, ValueError):
            amount = 0
        line(_row(f"{label} {_qty(quantity)}{unit}", _money(amount), width))

    line("-" * width)
    line(_row("Taomlar:", _money(payload.get("sub")), width))
    if payload.get("pct"):
        line(_row(f"Xizmat ({payload.get('pct')}%):", _money(payload.get("fee")), width))
    if payload.get("delivery"):
        line(_row("Dastavka:", _money(5000), width))
    line("=" * width)
    line(_row("JAMI:", _money(payload.get("total")) + " so'm", width), bold=True)
    line("=" * width)

    center("Rahmat! Yana kutamiz", bold=True)
    center("Tel: +998 50 125 14 64")
    out.extend(b"\n\n")
    out.extend(GS + b"V\x42\x00")  # qog'ozni kesish
    return bytes(out)


def build_inventory(payload):
    """Inventar hisobotini termoprinter uchun ESC/POS baytlariga aylantiradi."""
    try:
        paper = int(payload.get("width") or 58)
    except (TypeError, ValueError):
        paper = 58
    width = 32 if paper == 58 else 48

    out = bytearray()
    out.extend(ESC + b"@")
    out.extend(ESC + b"t\x00")
    # Printer uyg'onganida dastlabki bir necha bayt yo'qoladi — ular shu
    # bo'sh satrga ketadi, sarlavhaga emas. Shuning uchun "FAYZ" qolmaydi.
    out.extend(b" " * width + b"\n")

    def line(text="", align=0, bold=False):
        out.extend(ESC + b"a\x00")
        out.extend(ESC + b"E" + bytes([1 if bold else 0]))
        out.extend(_ascii(text).encode("ascii", "replace") + b"\n")
        out.extend(ESC + b"E\x00")

    def center(text, bold=False):
        text = _ascii(text)
        pad = max(0, (width - len(text)) // 2)
        line(" " * pad + text, bold=bold)

    center("FAYZ BALIQXONASI", bold=True)
    center("INVENTAR HISOBOTI", bold=True)
    line("=" * width)
    line(_row("Sana:", payload.get("date") or "", width))
    line("-" * width)

    line("BALIQ INVENTARI", bold=True)
    for row in payload.get("fish") or []:
        line(_row(row.get("label", ""), _qty(row.get("sold")) + "kg", width))
        line(_row("  qolgan:", _qty(row.get("remaining")) + "kg", width))
        if row.get("count") is not None:
            line(_row("  soni:", str(row.get("count")) + " dona", width))
    totals = payload.get("totals") or {}
    line("-" * width)
    line(_row("Sotilgan jami:", _qty(totals.get("fishSold")) + "kg", width))
    line(_row("Qolgan jami:", _qty(totals.get("fishRemaining")) + "kg", width))

    line("-" * width)
    line("BOSHQA MAHSULOTLAR", bold=True)
    for row in payload.get("other") or []:
        line(_row(row.get("label", ""), str(row.get("sold", "")), width))
        line(_row("  qolgan:", str(row.get("remaining", "")), width))

    line("=" * width)
    center("Rahmat!", bold=True)
    out.extend(b"\n\n")
    out.extend(GS + b"V\x42\x00")
    return bytes(out)


def build_summary(payload):
    """Umumiy hisobotni termoprinter uchun ESC/POS baytlariga aylantiradi."""
    try:
        paper = int(payload.get("width") or 58)
    except (TypeError, ValueError):
        paper = 58
    width = 32 if paper == 58 else 48

    out = bytearray()
    out.extend(ESC + b"@")
    out.extend(ESC + b"t\x00")
    # Printer uyg'onganida dastlabki bir necha bayt yo'qoladi — ular shu
    # bo'sh satrga ketadi, sarlavhaga emas. Shuning uchun "FAYZ" qolmaydi.
    out.extend(b" " * width + b"\n")

    def line(text="", align=0, bold=False):
        out.extend(ESC + b"a\x00")
        out.extend(ESC + b"E" + bytes([1 if bold else 0]))
        out.extend(_ascii(text).encode("ascii", "replace") + b"\n")
        out.extend(ESC + b"E\x00")

    def center(text, bold=False):
        text = _ascii(text)
        pad = max(0, (width - len(text)) // 2)
        line(" " * pad + text, bold=bold)

    center("FAYZ BALIQXONASI", bold=True)
    center("UMUMIY HISOBOT", bold=True)
    line("=" * width)
    line(_row("Sana:", payload.get("date") or "", width))
    line("-" * width)

    for row in payload.get("rows") or []:
        line(_row(row.get("label", ""), row.get("value", ""), width))

    line("-" * width)
    line("BAND HONALAR", bold=True)
    rooms = payload.get("rooms") or []
    if rooms:
        for room in rooms:
            line(_row(room.get("label", ""), room.get("value", ""), width))
            if room.get("address"):
                line("  " + _ascii(room.get("address"))[:width - 2])
    else:
        line("Hamma hona bo'sh")

    line("-" * width)
    line("OXIRGI CHEKLAR", bold=True)
    sales = payload.get("sales") or []
    if sales:
        for sale in sales:
            line(_row("#" + str(sale.get("id", "")) + " " + str(sale.get("table", "")),
                      sale.get("value", ""), width))
    else:
        line("Chek yo'q")

    line("=" * width)
    center("Rahmat!", bold=True)
    out.extend(b"\n\n")
    out.extend(GS + b"V\x42\x00")
    return bytes(out)


def _offline_error(printer):
    """Printer o'chirilgan/ofline bo'lsa xato matni qaytaradi, aks holda None."""
    try:
        result = subprocess.run(
            ["lpstat", "-p"] + ([printer] if printer else []),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=8,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return None  # lpstat yo'q — tekshirib bo'lmaydi, lp yo'li hal qiladi
    text = (result.stdout or b"").decode("utf-8", "replace").lower()
    if "offline" in text or "disabled" in text:
        return "Printer o'chirilgan yoki ofline — uni yoqing va qaytadan bosing."
    return None


def _job_pending(job_id):
    """Chek navbatda qolib ketganligini tekshiradi."""
    if not job_id:
        return False
    try:
        result = subprocess.run(
            ["lpstat", "-W", "not-completed", "-o"],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=5,
        )
    except (FileNotFoundError, subprocess.TimeoutExpired):
        return False
    return job_id in (result.stdout or b"").decode("utf-8", "replace")


def _send(data):
    """ESC/POS baytlarini CUPS orqali printerga yuboradi."""
    printer = os.environ.get("THERMAL_PRINTER", "").strip()

    # Ofline printerga yuborish xato bermay, faqat navbatga tashlab qo'yadi —
    # shuning uchun oldindan tekshirib, foydalanuvchiga aniq xato beramiz.
    offline = _offline_error(printer)
    if offline:
        raise RuntimeError(offline)

    command = ["lp", "-o", "raw",
               "-o", "document-format=application/vnd.cups-raw"]
    if printer:
        command += ["-d", printer]
    command.append("-")

    try:
        result = subprocess.run(
            command,
            input=data,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=20,
        )
    except FileNotFoundError:
        # Serverda printer yo'q (masalan, bulut VPS) — frontend brauzer orqali chop etadi.
        return {
            "printed": False,
            "fallback": True,
            "reason": "Serverda CUPS 'lp' buyrug'i yo'q — brauzer orqali chop etiladi.",
        }
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("Printer javob bermadi (vaqt tugadi)") from exc

    if result.returncode != 0:
        detail = (result.stderr or result.stdout or b"").decode("utf-8", "replace").strip()
        raise RuntimeError("Printer xatosi: " + (detail or "noma'lum xato"))

    # Ish CUPSga qabul qilindi — printer uni o'zi chop etadi. Navbat tekshiruvi
    # ba'zan chop etilayotgan chekni xato deb belgilab qo'ygani uchun olib
    # tashlandi: tugma bosilganda chek bir marta yuboriladi va kutmaydi.
    match = re.search(r"request id is\s+(\S+)",
                      (result.stdout or b"").decode("utf-8", "replace"))
    job_id = match.group(1) if match else ""

    return {
        "printed": True,
        "printer": printer or "default",
        "bytes": len(data),
        "job": job_id,
    }


def print_receipt(payload):
    """Hisob chekini chop etadi."""
    return _send(build_receipt(payload))


def print_inventory(payload):
    """Inventar hisobotini chek ko'rinishida chop etadi."""
    return _send(build_inventory(payload))


def print_any(payload):
    """Chek turiga qarab to'g'ri generatorni tanlaydi."""
    if isinstance(payload, dict) and payload.get("kind") == "inventory":
        return print_inventory(payload)
    if isinstance(payload, dict) and payload.get("kind") == "summary":
        return _send(build_summary(payload))
    return print_receipt(payload)

#!/usr/bin/env bash
# Django serverni telefonlar ham ulana oladigan qilib ishga tushirish.
set -e
cd "$(dirname "$0")"

if [ -d .venv ]; then
  # shellcheck disable=SC1091
  source .venv/bin/activate
fi

IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo 127.0.0.1)"

echo "=============================================="
echo "  Fayz Baliqxonasi serveri ishga tushmoqda"
echo "  Telefon uchun manzil: http://$IP:8000"
echo "  Real-time (Go):        http://$IP:8787"
echo "  (telefon va kompyuter bir Wi-Fi tarmog'ida bo'lsin)"
echo "=============================================="

export REALTIME_URL="${REALTIME_URL:-http://127.0.0.1:8787}"
export REALTIME_TOKEN="${REALTIME_TOKEN:-fayz-realtime-local-token}"

# Go real-time xabar serveri (agar Go o'rnatilgan bo'lsa).
RT_PID=""
if command -v go >/dev/null 2>&1; then
  echo "Go real-time server yig'ilmoqda..."
  (cd realtime && go build -o ../.fayz-realtime .)
  REALTIME_ADDR="${REALTIME_ADDR:-:8787}" ./.fayz-realtime &
  RT_PID=$!
else
  echo "OGOHLANTIRISH: Go topilmadi — faqat Django (rev-polling) ishlaydi."
fi

python manage.py migrate --noinput
python manage.py runserver 0.0.0.0:8000 &
DJANGO_PID=$!

# PWA uchun HTTPS proxy (port 8443)
PROXY_PID=""
if [ -f ssl_proxy.py ]; then
  python ssl_proxy.py &
  PROXY_PID=$!
fi

cleanup() {
  kill "$DJANGO_PID" ${PROXY_PID:-} ${RT_PID:-} 2>/dev/null || true
}
trap cleanup EXIT

wait $DJANGO_PID

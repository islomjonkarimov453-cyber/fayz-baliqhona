#!/bin/bash
set -e

cd "$(dirname "$0")"

export PRINT_SERVER="${PRINT_SERVER:-https://islomjonkarimov.pythonanywhere.com/api/v1}"
export PRINT_AGENT_TOKEN="${PRINT_AGENT_TOKEN:-a6c893220581e4619fcf874cee0e0a724655ca402113181f}"
export PRINT_AGENT_PORT="${PRINT_AGENT_PORT:-17777}"

if [ -x ".venv/bin/python" ]; then
  PYTHON=".venv/bin/python"
else
  PYTHON="python3"
fi

echo "Fayz print agent ishga tushyapti..."
exec "$PYTHON" print_agent.py

#!/usr/bin/env bash
# Start the fintech-payments-sandbox (the system under test) locally for a perf run.
# Clones it into .sandbox/ if needed, installs into a venv, and serves on PORT (default 8000) with the rate limit raised.
set -euo pipefail
PORT="${PORT:-8000}"
ADMIN_KEY="${ADMIN_KEY:-admin-dev-key-change-me}"
SUT_REPO="${SUT_REPO:-https://github.com/GeekingDEVIL/fintech-payments-sandbox.git}"
SUT_REF="${SUT_REF:-main}"
WORKERS="${SANDBOX_WORKERS:-1}"
dir=".sandbox"
if [ ! -d "$dir/.git" ]; then
  git clone --depth 1 --branch "$SUT_REF" "$SUT_REPO" "$dir"
fi
if [ ! -x "$dir/.venv/bin/uvicorn" ]; then
  python3 -m venv "$dir/.venv"
  "$dir/.venv/bin/pip" install -q --upgrade pip
  "$dir/.venv/bin/pip" install -q "$dir"
fi
rm -f "$dir/perf.db"
cd "$dir"
# SQLite by default (zero setup, one writer); point SANDBOX_DATABASE_URL at PostgreSQL for multi-worker runs.
SANDBOX_ADMIN_API_KEY="$ADMIN_KEY" \
SANDBOX_RATE_LIMIT_PER_MINUTE="${SANDBOX_RATE_LIMIT_PER_MINUTE:-1000000}" \
SANDBOX_DATABASE_URL="${SANDBOX_DATABASE_URL:-sqlite:///./perf.db}" \
SANDBOX_WEBHOOK_RETRY_SCHEDULE="1" \
nohup .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port "$PORT" --workers "$WORKERS" --log-level warning > sandbox.log 2>&1 &
echo $! > sandbox.pid
for _ in $(seq 1 60); do
  curl -fs "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && { echo "sandbox up on :$PORT (pid $(cat sandbox.pid))"; exit 0; }
  sleep 1
done
echo "sandbox did not start; log:" >&2; cat sandbox.log >&2; exit 1

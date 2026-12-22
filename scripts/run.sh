#!/usr/bin/env bash
# Run one k6 test: scripts/run.sh <smoke|load|stress|spike|soak|breakpoint|idempotency> [ci|full]
# Env: BASE_URL, ADMIN_KEY, MERCHANTS, K6_BIN (default: k6 on PATH), K6_EXTRA_ARGS (e.g. "-o experimental-prometheus-rw").
set -euo pipefail
test="${1:?usage: $0 <test> [ci|full]}"
profile="${2:-${PROFILE:-ci}}"
script="src/tests/${test}.ts"
[ -f "$script" ] || { echo "unknown test '$test' (no $script)" >&2; exit 2; }
mkdir -p reports
k6="${K6_BIN:-k6}"
set +e
"$k6" run \
  -e BASE_URL="${BASE_URL:-http://127.0.0.1:8000}" \
  -e ADMIN_KEY="${ADMIN_KEY:-admin-dev-key-change-me}" \
  -e PROFILE="$profile" \
  -e MERCHANTS="${MERCHANTS:-5}" \
  -e TEST_NAME="$test" \
  ${K6_EXTRA_ARGS:-} \
  "$script"
code=$?
set -e
# A breakpoint test is supposed to stop on a threshold (exit 99): the capacity figure is the result, not a failure.
if [ "$test" = "breakpoint" ] && [ "$code" -eq 99 ]; then
  echo "breakpoint reached (thresholds aborted the ramp as designed)"; code=0
fi
exit "$code"

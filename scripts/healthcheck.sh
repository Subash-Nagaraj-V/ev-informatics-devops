#!/usr/bin/env bash
# Checks that the API and frontend respond. Exit code 1 if any check fails.
set -euo pipefail

API_URL="${API_URL:-http://localhost:5000}"
WEB_URL="${WEB_URL:-http://localhost:8090}"
failed=0

check() {
  local name="$1" url="$2"
  if curl -fsS --max-time 5 -o /dev/null "$url"; then
    echo "OK    $name"
  else
    echo "FAIL  $name ($url)"
    failed=1
  fi
}

check "api health" "$API_URL/api/health"
check "api ready"  "$API_URL/api/ready"
check "frontend"   "$WEB_URL/"
exit "$failed"

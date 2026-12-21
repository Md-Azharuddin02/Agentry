#!/usr/bin/env bash
# Wait until <base-url>/health reports status "ok" and version == <sha>.
# Usage: scripts/wait-for-version.sh https://agentry-api.onrender.com <git-sha> [timeout-seconds]
set -euo pipefail

base_url="${1:?base url required}"
want="${2:?expected git sha required}"
timeout="${3:-1200}"
deadline=$(( $(date +%s) + timeout ))

echo "Waiting for ${base_url}/health to report version ${want:0:7} (timeout ${timeout}s)"
while :; do
  body=$(curl -fsS --max-time 10 "${base_url}/health" 2>/dev/null || true)
  version=$(jq -r '.version // empty' <<<"$body" 2>/dev/null || true)
  status=$(jq -r '.status // empty' <<<"$body" 2>/dev/null || true)

  if [[ "$version" == "$want" && "$status" == "ok" ]]; then
    echo "✅ Live: version ${want:0:7}, status ok"
    exit 0
  fi
  if (( $(date +%s) >= deadline )); then
    echo "::error::Timed out. Last /health: ${body:-<no response>}"
    exit 1
  fi
  echo "… running ${version:-<none>} (${status:-no response}); retrying in 15s"
  sleep 15
done

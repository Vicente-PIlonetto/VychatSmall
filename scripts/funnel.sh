#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -f "$PROJECT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$PROJECT_DIR/.env"
  set +a
fi

APP_PORT="${PORT:-3000}"
FUNNEL_HTTPS_PORT="${FUNNEL_HTTPS_PORT:-443}"

exec tailscale funnel --https="$FUNNEL_HTTPS_PORT" "localhost:$APP_PORT"

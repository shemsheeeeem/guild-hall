#!/usr/bin/env bash
# Starts the Guild Hall server in the background (port 8787, all interfaces).
cd "$(dirname "$0")"
if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi
if [ -f server.pid ] && kill -0 "$(cat server.pid)" 2>/dev/null; then
  echo "Already running (PID $(cat server.pid))"; exit 0
fi
nohup node server.js >> guild-hall.log 2>&1 &
echo $! > server.pid
echo "Guild Hall running on http://0.0.0.0:${PORT:-8787} (PID $!)"

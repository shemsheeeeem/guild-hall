#!/usr/bin/env bash
# Guild Hall watchdog: keep Tailscale online (Self.Online) and the hall server
# reachable on the tailnet IPv4 address. Never prints secrets.
# Usage: watchdog.sh [--loop|--ensure|--once|--dry-run]
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$ROOT/watchdog.log"
LOCK="$ROOT/watchdog.lock"
PIDFILE="$ROOT/watchdog.pid"
TS_IP="100.120.155.37"
PEER_IP="100.106.183.9"
STATE_URL_LOCAL="http://127.0.0.1:8787/api/state"
STATE_URL_TS="http://${TS_IP}:8787/api/state"
INTERVAL=60
TS_COOLDOWN=180
SRV_COOLDOWN=120
LOG_MAX_BYTES=524288
STATE_DIR="$ROOT/data"
mkdir -p "$STATE_DIR"
LAST_TS_FILE="$STATE_DIR/watchdog-last-ts-restart"
LAST_SRV_FILE="$STATE_DIR/watchdog-last-srv-restart"

MODE=loop
case "${1:-}" in
  --loop) MODE=loop ;;
  --ensure) MODE=ensure ;;
  --once) MODE=once ;;
  --dry-run) MODE=dry ;;
  -h|--help) echo "Usage: $0 [--loop|--ensure|--once|--dry-run]"; exit 0 ;;
  "") MODE=loop ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac

log() {
  local ts
  ts="$(date '+%Y-%m-%d %H:%M:%S %z')"
  printf '%s %s\n' "$ts" "$*" >> "$LOG"
  # trim if oversized
  if [ -f "$LOG" ]; then
    local sz
    sz="$(wc -c < "$LOG" 2>/dev/null || echo 0)"
    if [ "${sz:-0}" -gt "$LOG_MAX_BYTES" ]; then
      tail -n 800 "$LOG" > "$LOG.trim" 2>/dev/null && mv "$LOG.trim" "$LOG"
    fi
  fi
}

now_epoch() { date +%s; }
file_epoch() { if [ -f "$1" ]; then stat -c %Y "$1" 2>/dev/null || echo 0; else echo 0; fi; }
cooled() {
  # cooled <file> <seconds> — true if enough time has passed (or never ran)
  local last now
  last="$(file_epoch "$1")"
  now="$(now_epoch)"
  [ $((now - last)) -ge "$2" ]
}

tailscaled_running() {
  pgrep -x tailscaled >/dev/null 2>&1 || pgrep -f '/usr/sbin/tailscaled' >/dev/null 2>&1
}

# Prints: BACKEND<TAB>ONLINE   (ONLINE is true/false). Never dumps the JSON.
ts_status_brief() {
  sudo -n tailscale status --json 2>/dev/null | python3 -c '
import json, sys
try:
    j = json.load(sys.stdin)
except Exception:
    print("UNKNOWN\tfalse")
    raise SystemExit(0)
s = j.get("Self") or {}
st = j.get("BackendState") or "UNKNOWN"
online = "true" if s.get("Online") is True else "false"
print(f"{st}\t{online}")
' 2>/dev/null || echo "UNKNOWN	false"
}

http_ok() {
  local url="$1" code
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$url" 2>/dev/null || echo 000)"
  [ "$code" = "200" ]
}

http_code() {
  curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$1" 2>/dev/null || echo 000
}

server_running() {
  if [ -f "$ROOT/server.pid" ] && kill -0 "$(cat "$ROOT/server.pid" 2>/dev/null)" 2>/dev/null; then
    return 0
  fi
  pgrep -f '[n]ode server.js' >/dev/null 2>&1
}

restart_tailscale() {
  log "restarting tailscale (pkill, relaunch, tailscale up)"
  sudo -n pkill tailscaled || true
  sleep 2
  nohup sudo -n /usr/sbin/tailscaled --state=/var/lib/tailscale/tailscaled.state --socket=/run/tailscale/tailscaled.sock >/tmp/tailscaled.log 2>&1 &
  sleep 5
  sudo -n tailscale up || log "tailscale up failed (sudo -n?)"
  sleep 1
  date +%s > "$LAST_TS_FILE"
}

restart_server() {
  log "restarting guild hall server"
  (
    cd "$ROOT" || exit 1
    if [ -f .env ]; then
      set -a
      # shellcheck disable=SC1091
      . ./.env
      set +a
    fi
    if [ -f stop.sh ]; then
      bash stop.sh >/dev/null 2>&1 || true
    elif [ -f server.pid ]; then
      kill "$(cat server.pid)" 2>/dev/null || true
      rm -f server.pid
    fi
    # if something is still bound, stop it
    if curl -sS -o /dev/null --max-time 1 http://127.0.0.1:8787/ >/dev/null 2>&1; then
      fuser -k 8787/tcp >/dev/null 2>&1 || true
      sleep 0.4
    fi
    bash run.sh >/dev/null
  )
  date +%s > "$LAST_SRV_FILE"
}

# Returns 0 if healthy. Sets globals for logging.
evaluate() {
  TS_PROC=no
  TS_BACKEND=UNKNOWN
  TS_ONLINE=false
  TS_OK=no
  LOCAL_CODE=000
  TS_CODE=000
  SRV_PROC=no
  LOCAL_OK=no
  TS_HTTP_OK=no
  SRV_OK=no

  if tailscaled_running; then TS_PROC=yes; fi
  local brief backend online
  brief="$(ts_status_brief)"
  backend="${brief%%	*}"
  online="${brief#*	}"
  TS_BACKEND="$backend"
  TS_ONLINE="$online"

  if [ "$TS_PROC" = yes ] && [ "$TS_BACKEND" = "Running" ] && [ "$TS_ONLINE" = "true" ]; then
    TS_OK=yes
  fi

  if server_running; then SRV_PROC=yes; fi
  LOCAL_CODE="$(http_code "$STATE_URL_LOCAL")"
  TS_CODE="$(http_code "$STATE_URL_TS")"
  [ "$LOCAL_CODE" = "200" ] && LOCAL_OK=yes
  [ "$TS_CODE" = "200" ] && TS_HTTP_OK=yes

  if [ "$SRV_PROC" = yes ] && [ "$LOCAL_OK" = yes ]; then
    SRV_OK=yes
  fi
}

act() {
  evaluate
  log "check ts_proc=$TS_PROC backend=$TS_BACKEND online=$TS_ONLINE ts_ok=$TS_OK srv_proc=$SRV_PROC local_http=$LOCAL_CODE ts_http=$TS_CODE"

  if [ "$MODE" = dry ]; then
    if [ "$TS_OK" != yes ]; then
      log "dry-run: would restart tailscale (unhealthy: proc=$TS_PROC backend=$TS_BACKEND online=$TS_ONLINE)"
    else
      log "dry-run: tailscale healthy, would not restart it"
    fi
    if [ "$SRV_OK" != yes ]; then
      log "dry-run: would restart server (proc=$SRV_PROC local_http=$LOCAL_CODE)"
    elif [ "$TS_OK" = yes ] && [ "$TS_HTTP_OK" != yes ]; then
      log "dry-run: would restart server (local ok but tailnet IP http=$TS_CODE)"
    else
      log "dry-run: server healthy, would not restart it"
    fi
    return 0
  fi

  if [ "$TS_OK" != yes ]; then
    if cooled "$LAST_TS_FILE" "$TS_COOLDOWN"; then
      restart_tailscale
      evaluate
      log "after ts restart: backend=$TS_BACKEND online=$TS_ONLINE ts_http=$TS_CODE"
    else
      log "tailscale unhealthy but cooldown active; skipping restart"
    fi
  fi

  # If Tailscale is down, a failed tailnet HTTP check is not a reason to bounce the server.
  if [ "$SRV_OK" != yes ]; then
    if cooled "$LAST_SRV_FILE" "$SRV_COOLDOWN"; then
      restart_server
      evaluate
      log "after server restart: srv_proc=$SRV_PROC local_http=$LOCAL_CODE ts_http=$TS_CODE"
    else
      log "server unhealthy but cooldown active; skipping restart"
    fi
  elif [ "$TS_OK" = yes ] && [ "$TS_HTTP_OK" != yes ]; then
    if cooled "$LAST_SRV_FILE" "$SRV_COOLDOWN"; then
      log "server answers on localhost but not on $TS_IP; restarting server"
      restart_server
      evaluate
      log "after server restart: local_http=$LOCAL_CODE ts_http=$TS_CODE"
    else
      log "tailnet HTTP failed but cooldown active; skipping server restart"
    fi
  fi
}

ensure_loop() {
  # Start a single long-running loop if one is not already running.
  if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE" 2>/dev/null)" 2>/dev/null; then
    local p
    p="$(cat "$PIDFILE")"
    if tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | grep -q 'watchdog.sh'; then
      exit 0
    fi
  fi
  nohup "$0" --loop >> "$LOG" 2>&1 &
  exit 0
}

run_loop() {
  exec 9>"$LOCK"
  if ! flock -n 9; then
    exit 0
  fi
  echo $$ > "$PIDFILE"
  trap 'rm -f "$PIDFILE"; exit 0' EXIT INT TERM
  log "watchdog loop started pid=$$ interval=${INTERVAL}s"
  while true; do
    act
    sleep "$INTERVAL"
  done
}

case "$MODE" in
  ensure) ensure_loop ;;
  loop) run_loop ;;
  once|dry) act ;;
esac

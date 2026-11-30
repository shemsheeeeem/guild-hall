#!/usr/bin/env bash
# Guild Hall watchdog: keep Tailscale online (Self.Online) and the hall server
# reachable on the tailnet IPv4 address. Never prints secrets.
# Usage: watchdog.sh [--loop|--ensure|--once|--dry-run|--self-test]
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$ROOT/watchdog.log"
LOCK="$ROOT/watchdog.lock"
PIDFILE="$ROOT/watchdog.pid"
TS_IP="100.120.155.37"
PEER_IP="100.106.183.9"
TS_LOG="/tmp/tailscaled.log"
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

# Timeouts so a hung sudo/tailscale/curl cannot block the 60s loop.
TIMEOUT_STATUS=10
TIMEOUT_CURL=8
TIMEOUT_PKILL=10
TIMEOUT_UP=20
TIMEOUT_PING=8
DAEMON_UP_WAIT=20
DAEMON_DOWN_WAIT=10

MODE=loop
case "${1:-}" in
  --loop) MODE=loop ;;
  --ensure) MODE=ensure ;;
  --once) MODE=once ;;
  --dry-run) MODE=dry ;;
  --self-test) MODE=selftest ;;
  -h|--help) echo "Usage: $0 [--loop|--ensure|--once|--dry-run|--self-test]"; exit 0 ;;
  "") MODE=loop ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac

log() {
  local ts
  ts="$(date '+%Y-%m-%d %H:%M:%S %z')"
  printf '%s %s\n' "$ts" "$*" >> "$LOG"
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
  local last now
  last="$(file_epoch "$1")"
  now="$(now_epoch)"
  [ $((now - last)) -ge "$2" ]
}

mark_ts_restart() { date +%s > "$LAST_TS_FILE"; }

# Run a command with timeout. Logs start and outcome. Never prints command output.
# Returns the command's rc, or 124/137 on timeout.
run_to() {
  local secs="$1"
  local desc="$2"
  shift 2
  log "step start: $desc (timeout=${secs}s)"
  if timeout -k 2 "$secs" "$@" >/dev/null 2>&1; then
    log "step ok: $desc"
    return 0
  else
    local rc=$?
    if [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
      log "step timeout: $desc rc=$rc"
    else
      log "step failed: $desc rc=$rc"
    fi
    return "$rc"
  fi
}

# Match the real daemon only, not a hung `sudo ... /usr/sbin/tailscaled` wrapper.
tailscaled_running() {
  pgrep -x tailscaled >/dev/null 2>&1
}

ts_status_brief() {
  timeout -k 2 "$TIMEOUT_STATUS" sudo -n tailscale status --json 2>/dev/null | python3 -c '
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

http_code() {
  local code
  code="$(timeout -k 2 "$TIMEOUT_CURL" curl -sS -o /dev/null -w '%{http_code}' --max-time 5 "$1" 2>/dev/null || true)"
  case "$code" in
    [0-9][0-9][0-9]) printf '%s' "$code" ;;
    *) printf '000' ;;
  esac
}

server_running() {
  if [ -f "$ROOT/server.pid" ] && kill -0 "$(cat "$ROOT/server.pid" 2>/dev/null)" 2>/dev/null; then
    return 0
  fi
  pgrep -f '[n]ode server.js' >/dev/null 2>&1
}

# One-line peer ping for the log. Never a restart reason by itself.
peer_ping_brief() {
  if [ "${TS_OK:-no}" != yes ]; then
    printf 'skipped'
    return 0
  fi
  local out rc=0
  # --until-direct=false: a DERP pong is success. Default until-direct exits 1
  # when the direct path is not established, which is common for this peer.
  out="$(timeout -k 2 "$TIMEOUT_PING" sudo -n tailscale ping --until-direct=false --c=1 "$PEER_IP" 2>/dev/null)" || rc=$?
  out="$(printf '%s' "$out" | tr '\n' ' ' | sed 's/  */ /g; s/^ //; s/ $//' | cut -c1-180)"
  if printf '%s' "$out" | grep -q 'pong from'; then
    printf '%s' "$out"
  elif [ "$rc" -eq 124 ] || [ "$rc" -eq 137 ]; then
    printf 'timeout'
  else
    printf 'fail'
  fi
}

wait_until_tailscaled_gone() {
  local i=0
  while [ "$i" -lt "$DAEMON_DOWN_WAIT" ]; do
    i=$((i + 1))
    if ! tailscaled_running; then
      log "tailscaled is gone (${i}s)"
      return 0
    fi
    sleep 1
  done
  return 1
}

wait_until_tailscaled_up() {
  local i=0
  while [ "$i" -lt "$DAEMON_UP_WAIT" ]; do
    i=$((i + 1))
    if tailscaled_running; then
      log "tailscaled process is up (${i}s)"
      return 0
    fi
    sleep 1
  done
  return 1
}

# Least-disruptive recover: ask a running daemon to come back online.
recover_tailscale_up() {
  log "recover: tailscale up (process is up but not online)"
  run_to "$TIMEOUT_UP" "tailscale up" sudo -n tailscale up || true
}

# Full pkill + relaunch + tailscale up. Must not block the loop.
relaunch_tailscaled() {
  log "full restart: pkill tailscaled"
  run_to "$TIMEOUT_PKILL" "pkill tailscaled" sudo -n pkill -x tailscaled || true
  if ! wait_until_tailscaled_gone; then
    log "tailscaled still present after TERM wait; sending KILL"
    run_to "$TIMEOUT_PKILL" "pkill -9 tailscaled" sudo -n pkill -9 -x tailscaled || true
    if ! wait_until_tailscaled_gone; then
      log "tailscaled still running after pkill -9; giving up this cycle"
      mark_ts_restart
      return 1
    fi
  fi

  log "starting tailscaled (append $TS_LOG)"
  # Close the flock fd so a long-lived sudo/tailscaled cannot pin the lock
  # after this watchdog process exits (that blocked --ensure today).
  setsid sudo -n /usr/sbin/tailscaled --state=/var/lib/tailscale/tailscaled.state --socket=/run/tailscale/tailscaled.sock >>"$TS_LOG" 2>&1 </dev/null 9>&- &
  disown $! 2>/dev/null || true

  if ! wait_until_tailscaled_up; then
    log "new tailscaled did not come up within ${DAEMON_UP_WAIT}s; will retry next loop"
    mark_ts_restart
    return 1
  fi

  run_to "$TIMEOUT_UP" "tailscale up after relaunch" sudo -n tailscale up || true
  mark_ts_restart
}

restart_server() {
  log "restarting guild hall server"
  (
    exec 9>&-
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
    if timeout -k 2 2 curl -sS -o /dev/null --max-time 1 http://127.0.0.1:8787/ >/dev/null 2>&1; then
      fuser -k 8787/tcp >/dev/null 2>&1 || true
      sleep 0.4
    fi
    bash run.sh >/dev/null
  )
  date +%s > "$LAST_SRV_FILE"
}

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
  PEER_PING="$(peer_ping_brief)"
  log "check ts_proc=$TS_PROC backend=$TS_BACKEND online=$TS_ONLINE ts_ok=$TS_OK srv_proc=$SRV_PROC local_http=$LOCAL_CODE ts_http=$TS_CODE peer_ping=$PEER_PING"

  if [ "$MODE" = dry ]; then
    if [ "$TS_OK" != yes ]; then
      if [ "$TS_PROC" = yes ]; then
        log "dry-run: would try tailscale up first (unhealthy: proc=$TS_PROC backend=$TS_BACKEND online=$TS_ONLINE)"
        if [ "$TS_HTTP_OK" = yes ] && [ "$TS_BACKEND" = "UNKNOWN" ]; then
          log "dry-run: would skip full relaunch (status unknown but ts_http=$TS_CODE)"
        else
          log "dry-run: would fully relaunch tailscaled only if still down after that"
        fi
      else
        log "dry-run: would relaunch tailscaled (process not running)"
      fi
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
      if [ "$TS_PROC" = yes ]; then
        recover_tailscale_up
        evaluate
        log "after tailscale up: backend=$TS_BACKEND online=$TS_ONLINE ts_http=$TS_CODE"
      fi
      if [ "$TS_OK" != yes ]; then
        # Don't kill a reachable hall just because status --json timed out.
        if [ "$TS_PROC" = yes ] && [ "$TS_HTTP_OK" = yes ] && [ "$TS_BACKEND" = "UNKNOWN" ]; then
          log "status unknown but process up and ts_http=$TS_CODE; skipping full relaunch"
          mark_ts_restart
        else
          if [ "$TS_PROC" = yes ]; then
            log "still unhealthy after tailscale up; doing full relaunch"
          fi
          relaunch_tailscaled || true
          evaluate
          log "after ts restart: backend=$TS_BACKEND online=$TS_ONLINE ts_http=$TS_CODE"
        fi
      else
        log "recovered with tailscale up; skipped full restart"
        mark_ts_restart
      fi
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
    log "another process holds the watchdog lock; exiting"
    exit 0
  fi
  echo $$ > "$PIDFILE"
  trap 'rm -f "$PIDFILE"; exit 0' EXIT INT TERM
  log "watchdog loop started pid=$$ interval=${INTERVAL}s timeouts=on"
  while true; do
    act
    # Close the lock fd on sleep so a killed loop cannot leave a sleeper pinning the lock.
    sleep "$INTERVAL" 9>&-
  done
}

self_test() {
  # Prove run_to cannot block on a hung command. Does not touch tailscaled.
  local start end elapsed rc=0
  echo "self-test: hung command must return within timeout"
  start="$(date +%s)"
  run_to 3 "hung sleep 30" sleep 30 || rc=$?
  end="$(date +%s)"
  elapsed=$((end - start))
  echo "self-test: hung sleep rc=$rc elapsed=${elapsed}s"
  if [ "$elapsed" -gt 8 ]; then
    echo "self-test FAIL: timeout wrapper blocked for ${elapsed}s" >&2
    exit 1
  fi
  if [ "$rc" -ne 124 ] && [ "$rc" -ne 137 ]; then
    echo "self-test FAIL: expected timeout rc 124 or 137, got $rc" >&2
    exit 1
  fi
  rc=0
  start="$(date +%s)"
  run_to 5 "quick true" true || rc=$?
  end="$(date +%s)"
  elapsed=$((end - start))
  echo "self-test: quick true rc=$rc elapsed=${elapsed}s"
  if [ "$rc" -ne 0 ]; then
    echo "self-test FAIL: true should succeed" >&2
    exit 1
  fi
  echo "self-test PASS"
}

case "$MODE" in
  ensure) ensure_loop ;;
  loop) run_loop ;;
  once|dry) act ;;
  selftest) self_test ;;
esac

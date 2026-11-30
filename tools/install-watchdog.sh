#!/usr/bin/env bash
# Install Guild Hall watchdog: systemd --user if possible, cron @reboot + every minute, start now.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
SERVICE="$UNIT_DIR/guild-hall-watchdog.service"

echo "Installing watchdog from $ROOT"

# systemd --user (often unavailable on this box)
if systemctl --user status >/dev/null 2>&1; then
  mkdir -p "$UNIT_DIR"
  cat > "$SERVICE" <<UNIT
[Unit]
Description=Guild Hall Tailscale and server watchdog
After=default.target

[Service]
Type=simple
ExecStart=$ROOT/tools/watchdog.sh --loop
Restart=always
RestartSec=10
WorkingDirectory=$ROOT

[Install]
WantedBy=default.target
UNIT
  systemctl --user daemon-reload
  systemctl --user enable --now guild-hall-watchdog.service
  echo "Installed systemd --user service guild-hall-watchdog"
else
  echo "systemd --user is not available; skipping user service"
fi

# cron: @reboot and every minute --ensure (starts the loop if it died)
CRON_LINE="* * * * * $ROOT/tools/watchdog.sh --ensure"
REBOOT_LINE="@reboot $ROOT/tools/watchdog.sh --ensure"
if command -v crontab >/dev/null 2>&1; then
  existing="$(crontab -l 2>/dev/null || true)"
  filtered="$(printf '%s\n' "$existing" | grep -v 'guild-hall/tools/watchdog.sh' || true)"
  printf '%s\n%s\n%s\n' "$filtered" "$REBOOT_LINE" "$CRON_LINE" | grep -v '^$' | crontab -
  echo "Installed user crontab @reboot and * * * * * --ensure"
else
  echo "crontab not found"
fi

# system cron.d as backup (survives user crontab issues)
if sudo -n true 2>/dev/null; then
  sudo -n tee /etc/cron.d/guild-hall-watchdog >/dev/null <<CRON
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
* * * * * box $ROOT/tools/watchdog.sh --ensure >/dev/null 2>&1
@reboot box $ROOT/tools/watchdog.sh --ensure >/dev/null 2>&1
CRON
  sudo -n chmod 644 /etc/cron.d/guild-hall-watchdog
  echo "Installed /etc/cron.d/guild-hall-watchdog"
  # make sure cron daemon is running (this box has no systemd)
  if ! pgrep -x cron >/dev/null 2>&1; then
    sudo -n /usr/sbin/cron && echo "Started cron daemon"
  fi
fi

# Start the loop now
"$ROOT/tools/watchdog.sh" --ensure
echo "Watchdog ensure issued"

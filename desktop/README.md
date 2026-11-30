# Guild Hall Desktop

Electron wrapper that opens the Guild Hall (Node server on the Grok Bot box) in its own window.

- Probes `http://100.120.155.37:8787` first (in parallel with the IPv6 address and MagicDNS hostname) and only treats a 2xx/3xx `/api/state` as reachable.
- If neither loads, shows a pixel-styled "Can't reach the Guild Hall - is Tailscale on?" page with a Retry button (also auto-retries every 15s).
- Remote page: contextIsolation on, nodeIntegration off, sandboxed; notification permission is allowed only for Guild Hall origins (needed for Windows toasts). Other permission prompts are denied. External links open in the default browser.
- Windows toasts use AppUserModelId `com.shemsheeeeem.guildhall`.
- Override targets with env var `GUILD_HALL_URLS` (comma-separated).

## Run / build
    npm install
    npm start                 # dev
    npm run pack:win          # needs wine64 on Linux to embed icon; output in pack-work/
    python3 assets/make_icon.py   # regenerate icon.png / icon.ico

Windows: unzip `GuildHall-win32-x64.zip` anywhere you can write (e.g. `C:\Users\shedo\GuildHall`) and run `GuildHall.exe`. Tailscale must be running.

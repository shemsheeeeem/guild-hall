# Guild Hall Desktop

Electron wrapper that opens the Guild Hall (Node server on the Grok Bot box) in its own window.

- Opens the Guild Hall address. `/api/state` counts as reachable on 2xx, on 401, and on a 302/303 to `/login` (the password gate). A 500 does not.
- The address comes from, in order: `GUILD_HALL_URL` or `GUILD_HALL_URLS`, `hall-url.txt` next to `GuildHall.exe`, the address saved from the Hall address screen, then the placeholder `https://guild-hall.example`.
- If it cannot connect, a pixel page lets you type the address (saved next to the exe when packaged) and retry. It also retries every 15s.
- Cookies live in the persistent partition `persist:guild-hall`, so a login survives restarts.
- Requests to the hall origin send `ngrok-skip-browser-warning: 1`, so ngrok's free-tier warning page does not replace the hall.
- Remote page: contextIsolation on, nodeIntegration off, sandboxed; notification permission is allowed only for Guild Hall origins (needed for Windows toasts). Other permission prompts are denied. External links open in the default browser.
- Windows toasts use AppUserModelId `com.shemsheeeeem.guildhall`.

## Run / build
    npm install
    npm start                 # dev
    npm run pack:win          # needs wine64 on Linux to embed icon; output in pack-work/
    python3 assets/make_icon.py   # regenerate icon.png / icon.ico

Windows: unzip `GuildHall-win32-x64.zip` anywhere you can write (e.g. `C:\Users\shedo\GuildHall`) and run `GuildHall.exe`. Copy `hall-url.txt.example` to `hall-url.txt` in that same folder and put the hall's HTTPS address in it, or set it from the Hall address screen. You sign in once; the window keeps the cookie.

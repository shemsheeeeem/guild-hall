# The Guild Hall — v1

A 2D pixel-art, isekai-style guild hall where each of Matthew's Grok Bots is an adventurer.
All art is drawn in code (`public/js/art.js`) with the ENDESGA 32 palette — no external sprites.

## Run
    ./run.sh          # background, port 8787 on 0.0.0.0, PID in server.pid, logs in guild-hall.log
    ./stop.sh
    node server.js    # foreground (PORT / HOST env vars override)

Keys come from the environment only. Copy `.env.example` to `.env` and fill in
`GUILD_HALL_WEBHOOK_URL`, `GUILD_HALL_WEBHOOK_KEY`, and `GEMINI_API_KEY`.
`./run.sh` sources `.env` if it exists. Never commit `.env`.

Open http://<box>:8787/  ·  `?still&t=3.3` freezes animation (screenshots)  ·  `?open=<botId>` opens a panel  ·  `?log` opens the quest board.

Set `GUILD_HALL_PASSWORD` to require a login before the hall is reachable on a public HTTPS address. Leave it unset and the hall stays open. The first value, of any length, is hashed into `data/auth.json`. After that file exists it wins over the env var. Change it from the header (current password, new password, confirm). A new password must be at least 6 characters. Other sessions are signed out. A request from this machine with no `X-Forwarded-For` or `CF-Connecting-IP` header skips the password, so the local routines keep working. A tunnel that connects from localhost still counts as remote when it sends either of those headers. Sessions last 30 days (`data/sessions.json`). Log out from the header.

## Files
- `server.js` — zero-dependency Node server. `GET /api/state`, `GET /api/quests?limit=&bot=`, `POST /api/quest {bot,task}`, `POST /api/status {bot,status,task?}`.
  The Grok Bot webhook goes at the `TODO(grok-bot-webhook)` block in `handleQuest`.
- `data/state.json` — per-bot status (Idle / Working / On Quest / Done). Mocked; edit freely.
- `data/quests.log` — JSON lines `{bot, task, ts}`.
- `public/js/art.js` — palette, 3×5 bitmap font, character generator, background + props.
- `public/js/roster.js` — the ten adventurers (class, role, look, position).
- `public/js/main.js` — animation loop, walking, particles, click-to-quest panel.
- `tools/screenshot.py` — writes preview.png, preview-panel.png, preview-mobile.png.

Fonts: Press Start 2P and Pixelify Sans (SIL Open Font License), bundled in `public/fonts`.

## v2 (app shell + Gemini)
- Single-page app: sidebar (Home, Quests, Inbox, Automations, Memory, Adventurers, Add adventurer stub), top status pills, bottom composer
  ("Send a quest to the Guild Master…", @adventurer picker). Views in `public/js/app.js`.
- 11th adventurer **Gemini** (Twin Star Oracle / Celestial Mage). Quests to Gemini skip the webhook: `server.js` calls the Gemini REST API
  (models tried in order: GEMINI_MODELS env or gemini-4-neon → gemini-4-hydrogen → gemini-3.5-flash), 5-min timeout,
  writes `data/results/<id>.md`, appends an update line to `data/quests.log`, sets status Done/Error.
- New routes: `GET /api/results/:id`, `GET /api/memory` (data/memory/*.md), `GET /api/automations`.
  `POST /api/status` (localhost only) also accepts `questId`, `questStatus` (Open|On Quest|Done|Error) and `result` (markdown) so a bot can report back to the Inbox.
- Env (read at start-up, never logged): GUILD_HALL_WEBHOOK_KEY, GEMINI_API_KEY.
- Screenshots: `python3 tools/screenshot.py [--gemini]`.

## Cursor (coding agent)
12th adventurer, class **Runesmith**. Looks: dark coat, cyan trim, a floating pointer-cursor hat and a rune chisel. The floor tag reads `CURSOR`; the panel and roster label is **Cursor (coding agent)**.

Quests go through the same Grok Bot webhook as the other non-Gemini adventurers, with `bot: "cursor"`. They are never sent to the Gemini API. `/api/status` (localhost only) can mark Cursor Working/Done and attach a markdown result the same way as any other Grok Bot adventurer.

## Screenshots
    python3 tools/screenshot.py            # app-home, preview, quests, mobile
    python3 tools/screenshot.py --cursor   # also preview-cursor.png (panel open on Cursor)
    python3 tools/screenshot.py --gemini   # also preview-gemini.png and inbox

## Recruiting adventurers

The sidebar's **＋ Add adventurer** opens the recruit form (name, engine, main role, and what they should do). Recruit does not ask for a class. The server rolls one entry from `CLASS_POOL` in `public/js/class-pool.js` — every game-and-class pair listed there, equal chance, including Pathfinder 2e Gunslinger and Inventor (labelled uncommon) and Exemplar (labelled rare). Diablo IV Amazon is not in the pool. The modal plays an original pixel seal-pull, then reveals the class, the game, and that class's sprite. A class sent on the request is ignored. The rolled class is stored on the recruit (`class`, `game`, `classId`) and included in the Grok Bot recruit webhook. It cannot be changed later. The eight Diablo IV classes keep their existing procedural sprites. Every other pool entry has its own outfit, hat, prop and colors in `public/js/art.js`. Recruits are saved in `data/recruits.json` (gitignored), get a title from their name and class (`public/js/recruit-gen.js`), and can be dismissed from their panel. The original twelve cannot be dismissed. Older recruits with no `game` keep the sprite they already had.

- **Gemini** recruits run through the Gemini quest path with a persona built from their name, class, main role, and what they should do. They are saved as ready, then the quests webhook is notified once (`engine: "gemini"`). A missed notify is logged and does not unseat them.
- **Claude** recruits work the same way, with `engine: "claude"`.
- **Cursor** recruits send quests to the webhook as `bot: "cursor"` (with `adventurer`, `persona`, `requestedBy`), so the existing Cursor routine handles them. Its status callbacks for `cursor` are mirrored onto the recruit. Joining also notifies the webhook once with `engine: "cursor"` and leaves them ready.
- **Grok Bot** recruits fire the webhook once with `{ action: "recruit", type: "recruit", id, name, class, game, classId, title, engine: "grok-bot", persona, mainRole, shouldDo, ts, callback }` and show *Being summoned* until `/api/status` (localhost only) gets `{ bot: <id>, status: "Idle", agentId: <id> }` (or `ready: true`). Later quests include `agentId` and `adventurer`. The persona includes the main role and duties when those were set.

API: `GET /api/recruits`, `POST /api/recruit {name, engine, mainRole, shouldDo}` (the class is rolled server-side), `DELETE /api/recruit/:id`. Main role is 2–48 characters. What they should do is 8–400 characters. Recruits saved before those fields existed keep working without them.

A bot can pause a quest with `POST /api/status` `{ bot, status: "Question", questId, question, options? }` from localhost. The hall shows the question on that quest's card. `POST /api/quest/:id/answer` `{ answer }` saves the answer, sets the quest back to Working, and POSTs `{ action: "answer", questId, bot, agentId?, question, answer, task }` to the quests webhook. A later Working or Done clears the open question; the answer remains on `questionHistory`.

Quest webhooks include `memory`, the adventurer's notes plus the guild notes, newest first, capped around 4,000 characters. From localhost, `POST /api/memory/:bot` `{ note, scope: "self" | "guild" }` appends one redacted note. `POST /api/handoff` `{ fromQuestId, to, task }` starts a child quest through the normal queue. Both refuse any caller that is not loopback.

Ask the Guild Master posts `{ action: "plan", campaignId, request, attachments, roster }`. The routine replies from localhost with `POST /api/campaign/:id/plan` `{ summary, steps: [{ key, to, task, dependsOn }] }` (at most 8 steps). When the campaign finishes, the hall posts `{ action: "campaign-done", campaignId, request, steps: [{ key, bot, name, status, result }] }` once.
Testing: `GUILD_HALL_WEBHOOK_DRYRUN=1` appends webhook bodies to `data/webhook-dryrun.log` instead of sending them; `GUILD_HALL_DATA` points the server at another data folder.

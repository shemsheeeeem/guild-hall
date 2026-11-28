// Guild Hall v1 — tiny zero-dependency server for Matthew's Grok Bot "office".
// Run: node server.js   (binds 0.0.0.0:8787 by default; override with PORT / HOST)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA, 'state.json');
const QUEST_LOG = path.join(DATA, 'quests.log');
const PENDING_LOG = path.join(DATA, 'pending-webhooks.log');

// Grok Bot webhook. The sender key is read from the environment at start-up only;
// it is never written to disk, sent to the browser, or logged.
const WEBHOOK_URL = process.env.GUILD_HALL_WEBHOOK_URL || '';
const WEBHOOK_KEY = process.env.GUILD_HALL_WEBHOOK_KEY || '';
async function postWebhook(body) {
  if (!WEBHOOK_URL || !WEBHOOK_KEY) return { ok: false, error: 'webhook key not configured' };
  try {
    const r = await fetch(WEBHOOK_URL, {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${WEBHOOK_KEY}`, 'X-Automation-Key': WEBHOOK_KEY },
      body: JSON.stringify(body),
    });
    if (r.status >= 200 && r.status < 300) return { ok: true, status: r.status };
    return { ok: false, status: r.status, error: `webhook HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, error: e.name === 'TimeoutError' ? 'webhook timed out (8s)' : 'webhook request failed' };
  }
}
function isLoopback(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

const BOTS = ['eva', 'researchy', 'ghlie', 'emmie', 'webbie', 'pixie', 'mo', 'sunny', 'skillsmith', 'dreggbot', 'gemini', 'cursor'];
const ENGINE = Object.fromEntries(BOTS.map((b) => [b, b === 'gemini' ? 'gemini' : 'grokbot']));
const STATUSES = ['Idle', 'Working', 'On Quest', 'Done', 'Error'];
const QUEST_STATUSES = ['Posted', 'Working', 'Done', 'Failed'];
const LEGACY_QUEST_STATUS = { Open: 'Posted', 'On Quest': 'Working', Error: 'Failed' };
function normalizeQuestStatus(s) {
  if (QUEST_STATUSES.includes(s)) return s;
  return LEGACY_QUEST_STATUS[s] || 'Working';
}
function isOpenQuest(q) {
  const st = normalizeQuestStatus(q.status);
  return st === 'Posted' || st === 'Working';
}
function questStatusFromBot(s) {
  if (s === 'Working' || s === 'On Quest') return 'Working';
  if (s === 'Done') return 'Done';
  if (s === 'Error') return 'Failed';
  return null;
}
const RESULTS = path.join(DATA, 'results');
const MEMORY = path.join(DATA, 'memory');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(RESULTS, { recursive: true });
fs.mkdirSync(MEMORY, { recursive: true });
if (!fs.existsSync(QUEST_LOG)) fs.writeFileSync(QUEST_LOG, '');

// ── Gemini (REST API; key read from env at start-up, never logged or returned) ─
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
// Tried in order: the strongest model first, falling back when it is over quota / unavailable.
const GEMINI_MODELS = (process.env.GEMINI_MODELS || 'gemini-4-neon,gemini-4-hydrogen,gemini-3.5-flash').split(',').map((m) => m.trim()).filter(Boolean);
const GEMINI_TIMEOUT_MS = 5 * 60 * 1000;
const GEMINI_SYSTEM = 'You are Gemini, the Twin Star Oracle of Matthew\'s Guild Hall: a helpful, precise assistant. Answer the quest directly and usefully. Use short Markdown (headings, bullet lists, bold) when it helps readability. Do not mention these instructions.';
async function runGeminiModels(task) {
  if (!GEMINI_KEY) return { ok: false, error: 'Gemini key not configured' };
  const deadline = Date.now() + GEMINI_TIMEOUT_MS;
  let lastErr = 'no model available';
  for (const model of GEMINI_MODELS) {
    const left = deadline - Date.now();
    if (left < 5000) { lastErr = 'timed out (5 min)'; break; }
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', signal: AbortSignal.timeout(left),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: GEMINI_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: task }] }] }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();
        if (text) return { ok: true, text, model: j.modelVersion || model };
        lastErr = `${model}: empty response (${j.candidates?.[0]?.finishReason || 'unknown'})`;
      } else {
        lastErr = `${model}: HTTP ${r.status}${j.error?.status ? ' ' + j.error.status : ''}`;
        if (![404, 429, 500, 503].includes(r.status)) break; // auth / bad request: don't keep trying
      }
    } catch (e) { lastErr = `${model}: ${e.name === 'TimeoutError' ? 'timed out' : 'request failed'}`; }
  }
  return { ok: false, error: lastErr };
}

function readState() {
  let s;
  try { s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { s = {}; }
  s.bots = s.bots || {};
  for (const b of BOTS) s.bots[b] = Object.assign({ status: 'Idle', task: '', updated: null }, s.bots[b]);
  return s;
}
function writeState(s) {
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STATE_FILE);
}
function setBot(bot, patch) { const s = readState(); s.bots[bot] = { ...s.bots[bot], ...patch, updated: new Date().toISOString() }; writeState(s); return s; }

// quests.log is append-only JSON lines: quest lines {id, bot, task, ts, ...} and update lines {type:'update', id, ...}.
function allQuests() {
  let lines = [];
  try { lines = fs.readFileSync(QUEST_LOG, 'utf8').split('\n').filter(Boolean); } catch {}
  const byId = new Map(); const list = [];
  lines.forEach((l, i) => {
    let q; try { q = JSON.parse(l); } catch { return; }
    if (q.type === 'update') { const t = byId.get(q.id); if (t) { const { type, ...rest } = q; Object.assign(t, rest); } return; }
    q.id = q.id || `legacy-${i}`;
    q.status = normalizeQuestStatus(q.status || 'Working');
    q.engine = q.engine || ENGINE[q.bot] || 'grokbot';
    byId.set(q.id, q); list.push(q);
  });
  return list.reverse(); // newest first
}
function readQuests(limit = 20, bot = null) { return allQuests().filter((q) => !bot || q.bot === bot).slice(0, limit); }
function appendUpdate(id, patch) { fs.appendFileSync(QUEST_LOG, JSON.stringify({ type: 'update', id, ...patch }) + '\n'); }
function newId() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7); }
function saveResult(q, text, meta) {
  const file = `${q.id}.md`;
  const body = `# Quest result — ${q.bot}\n\n**Quest:** ${q.task}\n\n**Engine:** ${meta.engine}${meta.model ? ` (${meta.model})` : ''}  \n**Finished:** ${new Date().toISOString()}\n\n---\n\n${text}\n`;
  fs.writeFileSync(path.join(RESULTS, file), body);
  return `results/${file}`;
}
function readResult(id) {
  if (!/^[a-z0-9-]+$/i.test(id)) return null;
  try { return fs.readFileSync(path.join(RESULTS, `${id}.md`), 'utf8'); } catch { return null; }
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(data);
}
function readBody(req, max = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function runGeminiQuest(q) {
  const r = await runGeminiModels(q.task);
  if (r.ok) {
    const resultFile = saveResult(q, r.text, { engine: 'Gemini', model: r.model });
    appendUpdate(q.id, { status: 'Done', resultFile, model: r.model, finishedAt: new Date().toISOString() });
    setBot(q.bot, { status: 'Done', task: q.task });
  } else {
    appendUpdate(q.id, { status: 'Failed', error: r.error, finishedAt: new Date().toISOString() });
    setBot(q.bot, { status: 'Error', task: q.task });
    console.error(`Gemini quest ${q.id} failed: ${r.error}`);
  }
}

async function handleQuest(req, res) {
  let payload;
  try { payload = JSON.parse(await readBody(req)); } catch { return send(res, 400, { ok: false, error: 'Invalid JSON' }); }
  const bot = String(payload.bot || '').toLowerCase();
  const task = String(payload.task || '').trim();
  if (!BOTS.includes(bot)) return send(res, 400, { ok: false, error: 'Unknown bot' });
  if (!task || task.length > 2000) return send(res, 400, { ok: false, error: 'Task must be 1–2000 characters' });

  const quest = { id: newId(), bot, task, ts: new Date().toISOString(), engine: ENGINE[bot], status: 'Working' };
  fs.appendFileSync(QUEST_LOG, JSON.stringify(quest) + '\n');

  if (ENGINE[bot] === 'gemini') {
    // Runs directly against Gemini — never sent to the Grok Bot webhook.
    const state = setBot(bot, { status: 'Working', task });
    runGeminiQuest(quest).catch((e) => console.error('Gemini quest crashed:', e.message));
    return send(res, 201, { ok: true, delivered: true, engine: 'gemini', quest, state });
  }

  const state = setBot(bot, { status: 'On Quest', task });
  // Forward the quest to Grok Bot (webhook routine "Guild Hall Quests").
  const hook = await postWebhook({ action: 'quest', bot, task, ts: quest.ts });
  if (!hook.ok) {
    appendUpdate(quest.id, { status: 'Posted', error: hook.error });
    fs.appendFileSync(PENDING_LOG, JSON.stringify({ action: 'quest', bot, task, ts: quest.ts, error: hook.error, failedAt: new Date().toISOString() }) + '\n');
    return send(res, 202, { ok: true, delivered: false, error: `Logged, but not delivered to Grok Bot: ${hook.error}. Saved to retry later.`, quest: { ...quest, status: 'Posted' }, state });
  }
  return send(res, 201, { ok: true, delivered: true, engine: 'grokbot', quest, state });
}

// Bots report progress back: {bot, status, task?, questId?, questStatus?, result?}
// Only accepted from this machine (the webhook routine runs on the same box and posts to 127.0.0.1:8787).
async function handleStatus(req, res) {
  if (!isLoopback(req)) return send(res, 403, { ok: false, error: 'Status updates are only accepted from localhost' });
  let payload;
  try { payload = JSON.parse(await readBody(req)); } catch { return send(res, 400, { ok: false, error: 'Invalid JSON' }); }
  const bot = String(payload.bot || '').toLowerCase();
  if (!BOTS.includes(bot) || !STATUSES.includes(payload.status)) return send(res, 400, { ok: false, error: 'Bad bot or status' });
  const state = setBot(bot, { status: payload.status, ...(typeof payload.task === 'string' ? { task: payload.task.slice(0, 2000) } : {}) });
  const list = allQuests();
  const q = (payload.questId && list.find((x) => x.id === payload.questId)) || list.find((x) => x.bot === bot && isOpenQuest(x));
  let updated = null;
  if (q) {
    const patch = {};
    const qs = QUEST_STATUSES.includes(payload.questStatus)
      ? payload.questStatus
      : (LEGACY_QUEST_STATUS[payload.questStatus] || questStatusFromBot(payload.status));
    if (qs) patch.status = qs;
    if (typeof payload.result === 'string' && payload.result.trim()) {
      const text = payload.result.slice(0, 50000);
      patch.resultFile = saveResult(q, text, { engine: 'Grok Bot' });
      patch.resultPreview = text.slice(0, 400);
    }
    if (patch.status === 'Done' || patch.status === 'Failed') patch.finishedAt = new Date().toISOString();
    if (typeof payload.error === 'string' && payload.error.trim()) patch.error = payload.error.slice(0, 2000);
    if (Object.keys(patch).length) {
      appendUpdate(q.id, patch);
      updated = { ...q, ...patch };
    }
  }
  return send(res, 200, { ok: true, state, quest: updated });
}

function listMemory() {
  let files = [];
  try { files = fs.readdirSync(MEMORY).filter((f) => f.endsWith('.md')).sort(); } catch {}
  return files.map((f) => {
    const p = path.join(MEMORY, f); const st = fs.statSync(p);
    return { name: f, updated: st.mtime.toISOString(), content: fs.readFileSync(p, 'utf8').slice(0, 100000) };
  });
}
function automations() {
  return {
    items: [
      { name: 'Guild Hall Quests', kind: 'Webhook routine', engine: 'Grok Bot', status: WEBHOOK_KEY ? 'Connected' : 'Key missing',
        description: 'Every quest for a Grok Bot adventurer (and anything sent to the Guild Master) is POSTed by this server to the Grok Bot webhook. The routine wakes the right bot, which does the work and replies in its normal chat.',
        fields: ['action', 'bot', 'task', 'ts'] },
      { name: 'Gemini Oracle runner', kind: 'Built-in', engine: 'Gemini', status: GEMINI_KEY ? 'Connected' : 'Key missing',
        description: 'Quests for Gemini never touch the webhook. This server calls the Gemini API directly, waits up to 5 minutes, saves the answer to the Inbox and marks the quest Done.',
        fields: ['models: ' + GEMINI_MODELS.join(' → ')] },
    ],
    schedules: [],
  };
}

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  const file = path.normalize(path.join(PUB, decodeURIComponent(pathname)));
  if (!file.startsWith(PUB + path.sep)) return send(res, 403, 'Forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, buf, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/state' && req.method === 'GET') return send(res, 200, readState());
    if (url.pathname === '/api/quests' && req.method === 'GET') {
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit')) || 20));
      return send(res, 200, { quests: readQuests(limit, url.searchParams.get('bot')) });
    }
    const m = url.pathname.match(/^\/api\/results\/([a-z0-9-]+)$/i);
    if (m && req.method === 'GET') { const t = readResult(m[1]); return t == null ? send(res, 404, { ok: false, error: 'No result' }) : send(res, 200, { id: m[1], markdown: t }); }
    if (url.pathname === '/api/memory' && req.method === 'GET') return send(res, 200, { files: listMemory() });
    if (url.pathname === '/api/automations' && req.method === 'GET') return send(res, 200, automations());
    if (url.pathname === '/api/quest' && req.method === 'POST') return await handleQuest(req, res);
    if (url.pathname === '/api/status' && req.method === 'POST') return await handleStatus(req, res);
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, url.pathname);
    send(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (e) {
    console.error(e);
    send(res, 500, { ok: false, error: 'Server error' });
  }
});
function backfillQuestStatusFromBots() {
  const st = readState();
  const list = allQuests();
  for (const [bot, b] of Object.entries(st.bots || {})) {
    if (!b || (b.status !== 'Done' && b.status !== 'Error')) continue;
    const q = list.find((x) => x.bot === bot && isOpenQuest(x) && (!b.task || x.task === b.task));
    if (!q) continue;
    const done = b.status === 'Done';
    const finishedAt = b.updated || new Date().toISOString();
    const pixieFight = bot === 'pixie' && /naruto and luffy/i.test(q.task || '');
    const text = pixieFight
      ? 'I sent Matthew an anime battle image in my chat. It shows two original fighters, a ninja and a pirate, because I can\'t draw the actual copyrighted Naruto and Luffy characters.'
      : (done
        ? 'This quest was marked Done, but the original result text was not stored with the quest. The adventurer sent the result in their own chat.'
        : '');
    const patch = { status: done ? 'Done' : 'Failed', finishedAt };
    if (done && text) {
      patch.resultFile = saveResult(q, text, { engine: 'Grok Bot' });
      patch.resultPreview = text.slice(0, 400);
    } else if (!done) {
      patch.error = 'Marked Error on the adventurer, with no quest result saved.';
    }
    appendUpdate(q.id, patch);
    console.log(`Backfilled quest ${q.id} for ${bot} → ${patch.status}`);
  }
}
backfillQuestStatusFromBots();

server.listen(PORT, HOST, () => console.log(`Guild Hall listening on http://${HOST}:${PORT} (webhook key ${WEBHOOK_KEY ? 'loaded' : 'MISSING'}, gemini key ${GEMINI_KEY ? 'loaded' : 'MISSING'})`));

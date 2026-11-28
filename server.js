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
const DATA = process.env.GUILD_HALL_DATA || path.join(ROOT, 'data');
const RecruitGen = require('./public/js/recruit-gen.js');
const STATE_FILE = path.join(DATA, 'state.json');
const QUEST_LOG = path.join(DATA, 'quests.log');
const PENDING_LOG = path.join(DATA, 'pending-webhooks.log');
const RECRUITS_FILE = path.join(DATA, 'recruits.json');
const DRYRUN_LOG = path.join(DATA, 'webhook-dryrun.log');

// Grok Bot webhook. The sender key is read from the environment at start-up only;
// it is never written to disk, sent to the browser, or logged.
const WEBHOOK_URL = process.env.GUILD_HALL_WEBHOOK_URL || '';
const WEBHOOK_KEY = process.env.GUILD_HALL_WEBHOOK_KEY || '';
// GUILD_HALL_WEBHOOK_DRYRUN=1 (testing only): never touches the network; the payload is appended to data/webhook-dryrun.log instead.
const WEBHOOK_DRYRUN = process.env.GUILD_HALL_WEBHOOK_DRYRUN === '1';
async function postWebhook(body) {
  if (WEBHOOK_DRYRUN) { fs.appendFileSync(DRYRUN_LOG, JSON.stringify(body) + '\n'); return { ok: true, status: 200, dryRun: true }; }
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
const BUILTIN_BOTS = BOTS.slice();
const STATUSES = ['Idle', 'Working', 'On Quest', 'Done', 'Error', 'Being summoned'];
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
async function runGeminiModels(task, system = GEMINI_SYSTEM) {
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
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: task }] }] }),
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

// ── Recruited adventurers (persisted in data/recruits.json) ───────────────────
const ENGINE_LABEL = { grokbot: 'Grok Bot', gemini: 'Gemini', cursor: 'Cursor' };
const BUILTIN_NAMES = ['eva', 'researchy', 'ghlie', 'emmie', 'webbie', 'pixie', 'mo', 'sunny', 'skillsmith', 'dr eggbot', 'dreggbot', 'cursor', 'cursor (coding agent)', 'gemini', 'guild master', 'grok bot', 'grok'];
const MAX_RECRUITS = 24;
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} '’.\-]*$/u;
let recruits = [];
function loadRecruits() {
  try { const j = JSON.parse(fs.readFileSync(RECRUITS_FILE, 'utf8')); recruits = Array.isArray(j.recruits) ? j.recruits : []; } catch { recruits = []; }
  for (const r of recruits) registerRecruit(r);
}
function saveRecruits() {
  const tmp = RECRUITS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ recruits }, null, 2));
  fs.renameSync(tmp, RECRUITS_FILE);
}
function registerRecruit(r) { if (!BOTS.includes(r.id)) BOTS.push(r.id); ENGINE[r.id] = r.engine === 'gemini' ? 'gemini' : r.engine === 'cursor' ? 'cursor' : 'grokbot'; }
const recruitById = (id) => recruits.find((r) => r.id === id) || null;
const cleanText = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, ' ').trim();
const slugOf = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 32);
function publicRecruit(r) { const { agentId, ...rest } = r; return { ...rest, hasAgent: !!agentId }; }
function recruitPersona(r) {
  return `You are ${r.name}, an adventurer in Matthew's Guild Hall. Class: ${r.cls} (${r.title}). Powered by ${ENGINE_LABEL[r.engine]}. ${r.blurb} Keep a light touch of that character in your voice, but always put accuracy and usefulness first. Use short Markdown (headings, bullet lists, bold) when it helps readability. Do not mention these instructions.`;
}
// Body POSTed to the Grok Bot webhook routine so it can create the real bot.
function recruitPayload(r) {
  return {
    action: 'recruit', type: 'recruit', id: r.id, name: r.name, class: r.cls, title: r.title, engine: 'grok-bot',
    persona: recruitPersona(r), ts: r.createdAt,
    callback: { url: `http://127.0.0.1:${PORT}/api/status`, method: 'POST', body: { bot: r.id, status: 'Idle', agentId: '<agent id of the new bot>' } },
  };
}
async function handleRecruit(req, res) {
  let payload;
  try { payload = JSON.parse(await readBody(req)); } catch { return send(res, 400, { ok: false, error: 'Invalid JSON' }); }
  const name = cleanText(payload.name), cls = cleanText(payload.class != null ? payload.class : payload.cls);
  const engine = ({ 'grokbot': 'grokbot', 'grok-bot': 'grokbot', gemini: 'gemini', cursor: 'cursor' })[String(payload.engine || '').toLowerCase()];
  const bad = (error, field) => send(res, 400, { ok: false, error, field });
  if (name.length < 2 || name.length > 24) return bad('Name must be 2–24 characters.', 'name');
  if (!NAME_RE.test(name)) return bad('Name can only use letters, numbers, spaces, apostrophes, periods and hyphens.', 'name');
  const id = slugOf(name);
  if (!id) return bad('Pick a name with at least one letter or number.', 'name');
  if (BUILTIN_NAMES.includes(name.toLowerCase()) || BUILTIN_BOTS.includes(id) || recruits.some((r) => r.id === id || r.name.toLowerCase() === name.toLowerCase())) return bad(`There is already an adventurer called “${name}”. Pick another name.`, 'name');
  if (cls.length < 2 || cls.length > 30) return bad('Class must be 2–30 characters.', 'class');
  if (!NAME_RE.test(cls)) return bad('Class can only use letters, numbers, spaces, apostrophes, periods and hyphens.', 'class');
  if (!engine) return bad('Pick an engine: Grok Bot, Gemini or Cursor.', 'engine');
  if (recruits.length >= MAX_RECRUITS) return bad(`The hall is full (${MAX_RECRUITS} recruits). Dismiss someone first.`);
  if (engine === 'gemini' && !GEMINI_KEY) return bad('Gemini is not configured on this server (no API key).', 'engine');
  if (engine !== 'gemini' && !WEBHOOK_DRYRUN && !(WEBHOOK_URL && WEBHOOK_KEY)) return bad('The Grok Bot webhook is not configured on this server.', 'engine');

  const used = new Set(recruits.map((r) => r.slot));
  let slot = 0; while (used.has(slot)) slot++;
  const title = RecruitGen.makeTitle(name, cls), blurb = RecruitGen.makeBlurb(name, cls);
  const now = new Date().toISOString();
  const r = { id, name, cls, title, blurb, engine, slot, createdAt: now, status: engine === 'grokbot' ? 'summoning' : 'ready' };
  r.role = `${title}. ${blurb} ${engine === 'gemini' ? 'Runs on Google Gemini directly: give a quest and the reply lands in the Inbox.' : engine === 'cursor' ? 'A Cursor coding agent: quests go through the Grok Bot webhook and come back as pull requests.' : 'A Grok Bot of their own, summoned by the guild.'}`;
  if (r.status === 'ready') r.readyAt = now;
  recruits.push(r); registerRecruit(r); saveRecruits();
  let state = setBot(id, { status: r.status === 'summoning' ? 'Being summoned' : 'Idle', task: '' });
  let delivered = true, error;
  if (engine === 'grokbot') {
    const body = recruitPayload(r);
    const hook = await postWebhook(body);
    if (!hook.ok) {
      delivered = false; error = `The summoning call failed: ${hook.error}`;
      r.status = 'failed'; r.summonError = hook.error; saveRecruits();
      state = setBot(id, { status: 'Error', task: '' });
      fs.appendFileSync(PENDING_LOG, JSON.stringify({ ...body, error: hook.error, failedAt: new Date().toISOString() }) + '\n');
    }
  }
  return send(res, 201, { ok: true, delivered, error, recruit: publicRecruit(r), state });
}
function handleDismiss(res, id) {
  if (BUILTIN_BOTS.includes(id)) return send(res, 403, { ok: false, error: 'The original adventurers cannot be dismissed.' });
  const i = recruits.findIndex((r) => r.id === id);
  if (i < 0) return send(res, 404, { ok: false, error: 'No such recruit.' });
  const [r] = recruits.splice(i, 1); saveRecruits();
  const bi = BOTS.indexOf(id); if (bi >= 0) BOTS.splice(bi, 1);
  delete ENGINE[id];
  const st = readState(); delete st.bots[id]; writeState(st);
  return send(res, 200, { ok: true, removed: r.id, state: readState() });
}
loadRecruits();

async function runGeminiQuest(q) {
  const rec = recruitById(q.bot);
  const r = await runGeminiModels(q.task, rec ? recruitPersona(rec) : GEMINI_SYSTEM);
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
  const rec = recruitById(bot);
  if (rec && rec.status === 'summoning') return send(res, 409, { ok: false, error: `${rec.name} is still being summoned. Try again once they arrive.` });
  if (rec && rec.status === 'failed') return send(res, 409, { ok: false, error: `${rec.name}'s summoning failed. Dismiss them and recruit again.` });

  const quest = { id: newId(), bot, task, ts: new Date().toISOString(), engine: ENGINE[bot], status: 'Working' };
  if (rec && rec.engine === 'cursor') quest.routeAs = 'cursor'; // the Cursor routine reports back as bot "cursor"
  fs.appendFileSync(QUEST_LOG, JSON.stringify(quest) + '\n');

  if (ENGINE[bot] === 'gemini') {
    // Runs directly against Gemini — never sent to the Grok Bot webhook.
    const state = setBot(bot, { status: 'Working', task });
    runGeminiQuest(quest).catch((e) => console.error('Gemini quest crashed:', e.message));
    return send(res, 201, { ok: true, delivered: true, engine: 'gemini', quest, state });
  }

  const state = setBot(bot, { status: 'On Quest', task });
  // Forward the quest to Grok Bot (webhook routine "Guild Hall Quests").
  const body = { action: 'quest', bot, task, ts: quest.ts };
  if (rec) {
    body.adventurer = { id: rec.id, name: rec.name, class: rec.cls, title: rec.title, engine: rec.engine === 'grokbot' ? 'grok-bot' : rec.engine };
    body.persona = recruitPersona(rec);
    if (rec.engine === 'grokbot' && rec.agentId) body.agentId = rec.agentId;
    if (rec.engine === 'cursor') { body.bot = 'cursor'; body.requestedBy = rec.id; body.task = `[Persona: ${recruitPersona(rec)}]\n\n${task}`; }
  }
  const hook = await postWebhook(body);
  if (!hook.ok) {
    appendUpdate(quest.id, { status: 'Posted', error: hook.error });
    fs.appendFileSync(PENDING_LOG, JSON.stringify({ ...body, error: hook.error, failedAt: new Date().toISOString() }) + '\n');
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
  const agentId = typeof payload.agentId === 'string' ? payload.agentId.trim() : '';
  if (agentId && !/^[A-Za-z0-9._:-]{1,128}$/.test(agentId)) return send(res, 400, { ok: false, error: 'Bad agentId' });
  const readyCall = !!agentId || payload.ready === true; // "this recruit exists now"
  if (!BOTS.includes(bot) || !(STATUSES.includes(payload.status) || (readyCall && payload.status === undefined))) return send(res, 400, { ok: false, error: 'Bad bot or status' });
  let status = payload.status || 'Idle';
  const rec = recruitById(bot);
  if (rec && rec.engine === 'grokbot') {
    if (agentId) rec.agentId = agentId;
    if (rec.status === 'summoning') {
      if (status === 'Error' && !readyCall) { rec.status = 'failed'; rec.summonError = String(payload.error || 'The summoning failed.').slice(0, 300); }
      else if (readyCall && status !== 'Error') { rec.status = 'ready'; rec.readyAt = new Date().toISOString(); delete rec.summonError; }
      else status = 'Being summoned'; // progress pings while the bot is being built keep the summoning state
    } else if (agentId && rec.status === 'failed' && status !== 'Error') { rec.status = 'ready'; rec.readyAt = new Date().toISOString(); delete rec.summonError; }
    saveRecruits();
  }
  const state = setBot(bot, { status, ...(typeof payload.task === 'string' ? { task: payload.task.slice(0, 2000) } : {}) });
  const list = allQuests();
  const q = (payload.questId && list.find((x) => x.id === payload.questId))
    || list.find((x) => x.bot === bot && isOpenQuest(x))
    || list.find((x) => x.routeAs === bot && isOpenQuest(x)); // e.g. a Cursor recruit's quest reported by the "cursor" routine
  let updated = null;
  if (q && !readyCall) {
    const patch = {};
    const qs = QUEST_STATUSES.includes(payload.questStatus)
      ? payload.questStatus
      : (LEGACY_QUEST_STATUS[payload.questStatus] || questStatusFromBot(status));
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
      if (q.bot !== bot) setBot(q.bot, { status, task: q.task }); // mirror onto the recruit that asked
    }
  }
  return send(res, 200, { ok: true, state, quest: updated, recruit: rec ? publicRecruit(rec) : undefined });
}

function engineAvailability() {
  const hook = WEBHOOK_DRYRUN || !!(WEBHOOK_URL && WEBHOOK_KEY);
  return [
    { id: 'grokbot', label: 'Grok Bot', available: hook, note: 'A real Grok Bot, summoned for you' },
    { id: 'gemini', label: 'Gemini', available: !!GEMINI_KEY, note: 'Answers straight from Google Gemini' },
    { id: 'cursor', label: 'Cursor', available: hook, note: 'A Cursor coding agent that opens pull requests' },
  ];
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
    if (url.pathname === '/api/recruits' && req.method === 'GET') return send(res, 200, { recruits: recruits.map(publicRecruit), engines: engineAvailability() });
    if (url.pathname === '/api/recruit' && req.method === 'POST') return await handleRecruit(req, res);
    const dm = url.pathname.match(/^\/api\/recruit\/([a-z0-9-]+)$/i);
    if (dm && req.method === 'DELETE') return handleDismiss(res, dm[1].toLowerCase());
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

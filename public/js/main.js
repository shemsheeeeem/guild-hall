// Guild Hall — scene loop, animation, UI wiring.
'use strict';
const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

const BG = buildBackground();
const PROPS = buildProps();
const BOARD_SPOT = { x: 422, y: 112 };
const TORCHES = [{ x: 70, y: 36 }, { x: 160, y: 36 }, { x: 250, y: 36 }, { x: 340, y: 36 }, { x: 490, y: 36 }];
const STATUS_INFO = { Idle: { c: 'idle', t: 'Idle' }, Working: { c: 'working', t: 'Working' }, 'On Quest': { c: 'quest', t: 'On Quest' }, Done: { c: 'done', t: 'Done' }, Error: { c: 'error', t: 'Error' }, 'Being summoned': { c: 'summon', t: 'Being summoned' }, Question: { c: 'ask', t: 'Needs your answer' } };

let state = { bots: {} };
let quests = [];
let selected = null, hovered = null, boardHover = false;
const params = new URLSearchParams(location.search);
const FROZEN = params.has('still'); // for deterministic screenshots

const chars = ROSTER.map((r, i) => ({
  ...r, px: r.x, py: r.y, phase: i * 1.37, blinkAt: 1 + i * 0.7, blinkUntil: 0,
  mode: 'home', wait: 0, flip: false, nextWalk: 5 + i * 7 + Math.random() * 5,
}));
const byId = Object.fromEntries(chars.map((c) => [c.id, c]));
const particles = [];
const motes = Array.from({ length: 22 }, (_, i) => ({ b: i % 2, u: Math.random(), v: Math.random(), s: 0.2 + Math.random() * 0.5 }));

// ── data ─────────────────────────────────────────────────────────────────────
function normQuestStatus(s) {
  return ({ Open: 'Posted', 'On Quest': 'Working', Error: 'Failed' }[s]) || s || 'Working';
}
function questBadge(status) {
  const st = normQuestStatus(status);
  const mark = st === 'Working' ? '<i class="spin"></i>' : (st === 'Done' || st === 'Failed' ? '<i class="check"></i>' : '');
  return `<span class="qbadge ${st.toLowerCase()}">${mark}${st}</span>`;
}
function questRank(q) {
  const st = normQuestStatus(q.status);
  return st === 'Working' ? 0 : st === 'Posted' ? 1 : 2;
}

// ── recruits: server-persisted adventurers join the roster live ──────────────
let recruitList = [];
function applyRecruits(list) {
  recruitList = list; let changed = false;
  const byRec = new Map(list.map((r) => [r.id, r]));
  for (let i = chars.length - 1; i >= 0; i--) {
    const c = chars[i], r = c.recruit && byRec.get(c.id);
    if (c.recruit && (!r || r.createdAt !== c.rec.createdAt || r.cls !== c.rec.cls)) {
      chars.splice(i, 1); const ri = ROSTER.findIndex((x) => x.id === c.id); if (ri >= 0) ROSTER.splice(ri, 1);
      delete byId[c.id]; if (selected === c.id) closePanel(); if (hovered === c.id) hovered = null; changed = true;
    }
  }
  for (const rec of list) {
    if (byId[rec.id]) {
      byId[rec.id].rec = rec;
      if (setCharName(byId[rec.id], rec.name)) changed = true;
      continue;
    }
    const e = recruitEntry(rec); ROSTER.push(e);
    const i = chars.length;
    const c = { ...e, rec, px: e.x, py: e.y, phase: i * 1.37, blinkAt: 1 + i * 0.7, blinkUntil: 0, mode: 'home', wait: 0, flip: false, nextWalk: 8 + i * 5 + Math.random() * 6 };
    chars.push(c); byId[c.id] = c; changed = true;
  }
  if (changed && window.onRosterChange) window.onRosterChange();
  if (window.onRecruitSync) window.onRecruitSync(list);
}

async function refresh() {
  try {
    const stateRes = await fetch('/api/state');
    if (stateRes.status === 401) { location.href = '/login'; return; }
    const s = await stateRes.json();
    const logoutLink = document.getElementById('logoutLink');
    if (logoutLink) logoutLink.hidden = !s.authRequired;
    const passBtn = document.getElementById('passBtn');
    if (passBtn) passBtn.hidden = !s.authRequired;
    const [q, rc, sch, usage, memory] = await Promise.all([
      fetch('/api/quests?limit=300').then((r) => r.json()),
      fetch('/api/recruits').then((r) => r.json()).catch(() => null),
      fetch('/api/schedules').then((r) => r.json()).catch(() => null),
      fetch('/api/usage').then((r) => r.json()).catch(() => null),
      fetch('/api/memory').then((r) => r.json()).catch(() => null),
    ]);
    if (sch && Array.isArray(sch.schedules)) window.scheduleList = sch.schedules;
    if (usage && usage.engines) window.usage = usage;
    if (memory && memory.guild) window.memoryBook = memory;
    if (rc && Array.isArray(rc.recruits)) applyRecruits(rc.recruits);
    state = s;
    if (s && s.names) applyNames(s.names);
    quests = (q.quests || []).map((item) => ({ ...item, status: normQuestStatus(item.status) }));
    if (selected) renderPanel(false);
    if (panel.classList.contains('open') && panel.dataset.mode === 'log') renderLog();
    if (window.onGuildData) window.onGuildData();
  } catch (e) { /* offline: keep last state */ }
}
window.guildRefresh = refresh;
function statusOf(id) { return (state.bots[id] && state.bots[id].status) || 'Idle'; }

function hallTag(name) {
  const ascii = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’]/g, "'");
  return ascii.length > 12 ? ascii.slice(0, 11) + '.' : ascii;
}
function setCharName(c, name) {
  if (!c || !name || c.name === name) return false;
  c.name = name;
  c.tag = hallTag(name);
  const r = ROSTER.find((x) => x.id === c.id);
  if (r) { r.name = name; r.tag = c.tag; }
  return true;
}
function applyNames(map) {
  if (!map) return;
  let changed = false;
  for (const c of chars) {
    if (map[c.id] && setCharName(c, map[c.id])) changed = true;
  }
  if (changed && window.onRosterChange) window.onRosterChange();
}

// ── simulation ───────────────────────────────────────────────────────────────
let last = performance.now(), T = 0, lastSwing = 0;
let hallChatter = localStorage.getItem('gh-chatter') !== '0';
let nextChatAt = 15;
const hallChats = [];
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let reducedMotion = motionQuery.matches;
if (motionQuery.addEventListener) motionQuery.addEventListener('change', () => { reducedMotion = motionQuery.matches; });
function propBoxes() {
  return PROPS.map((p) => ({ x: p.x, y: p.y + Math.max(0, p.spr.height - 14), w: p.spr.width, h: 14 }));
}
function floorBoxes(except) {
  const skip = new Set(except || []);
  const people = chars.filter((c) => !skip.has(c.id)).map((c) => ({ x: c.px - 16, y: c.py - 30, w: 32, h: 34 }));
  return propBoxes().concat(people);
}
function stepPath(c, dt) {
  if (!c.path || !c.path.length) return;
  const tgt = c.path[0];
  const dx = tgt.x - c.px, dy = tgt.y - c.py, d = Math.hypot(dx, dy), sp = 26 * dt;
  if (Math.abs(dx) > 0.5) c.flip = dx < 0;
  if (d <= sp) { c.px = tgt.x; c.py = tgt.y; c.path.shift(); }
  else { c.px += (dx / d) * sp; c.py += (dy / d) * sp; }
}
function faceEach(a, b) {
  if (!a || !b) return;
  a.flip = b.px < a.px;
  b.flip = a.px < b.px;
}
function sendHome(c) {
  if (!c) return;
  c.chatLine = null;
  if (reducedMotion || Math.hypot(c.px - c.x, c.py - c.y) < 3) {
    c.px = c.x; c.py = c.y; c.path = []; c.mode = 'home'; c.flip = false;
    return;
  }
  c.mode = 'chatBack';
  c.path = HallChatter.routeTo({ x: c.px, y: c.py }, { x: c.x, y: c.y }, floorBoxes([c.id]));
}
function showChatLine(chat) {
  const line = chat.lines[chat.index];
  const a = byId[chat.a], b = byId[chat.b];
  if (a) a.chatLine = null;
  if (b) b.chatLine = null;
  const who = line && byId[line.id];
  if (who) who.chatLine = line;
  if (line && line.emote === 'spark' && a && b) {
    for (let i = 0; i < 8; i++) particles.push({ k: 'sparkle', x: (a.px + b.px) / 2, y: (a.py + b.py) / 2 - 20, vx: (Math.random() - 0.5) * 16, vy: -12, life: 0.6 });
  }
}
function startChat(idA, idB) {
  const a = byId[idA], b = byId[idB];
  if (!a || !b) return;
  const blocks = floorBoxes([a.id, b.id]);
  const crowd = chars.filter((c) => c.id !== a.id && c.id !== b.id).map((c) => ({ x: c.px, y: c.py }));
  const tags = chars.filter((c) => c.id !== a.id).map(nameTagRect);
  const goal = HallChatter.meetPoint(a, b, blocks, crowd, tags);
  a.mode = 'chatGo';
  a.path = HallChatter.routeTo({ x: a.px, y: a.py }, goal, blocks);
  b.mode = 'chatWait';
  b.path = [];
  hallChats.push({ a: idA, b: idB, phase: 'go', lines: HallChatter.scriptFor(a, b, Math.random), index: 0, until: 0 });
}
function endChat(chat, home) {
  chat.done = true;
  const a = byId[chat.a], b = byId[chat.b];
  if (a) a.chatLine = null;
  if (b) b.chatLine = null;
  if (home) { sendHome(a); sendHome(b); }
}
function tickChatter(dt) {
  if (FROZEN) return;
  if (reducedMotion) {
    for (const c of chars) {
      if (c.mode === 'chatGo' || c.mode === 'chatBack' || c.mode === 'chatTalk' || c.mode === 'chatWait') sendHome(c);
    }
    hallChats.length = 0;
  } else {
  for (const chat of hallChats) {
    const a = byId[chat.a], b = byId[chat.b];
    const ok = a && b && statusOf(a.id) === 'Idle' && statusOf(b.id) === 'Idle';
    if (!hallChatter || !ok) endChat(chat, true);
  }
  for (let i = hallChats.length - 1; i >= 0; i--) if (hallChats[i].done) hallChats.splice(i, 1);
  for (const chat of hallChats) {
    if (chat.phase !== 'talk' || T < chat.until) continue;
    chat.index += 1;
    if (chat.index >= chat.lines.length) {
      chat.phase = 'back';
      endChat(chat, true);
    } else {
      showChatLine(chat);
      chat.until = T + 1.7;
    }
  }
  for (let i = hallChats.length - 1; i >= 0; i--) if (hallChats[i].done) hallChats.splice(i, 1);
  }
  if (!hallChatter || T < nextChatAt) return;
  nextChatAt = T + 15 + Math.random() * 25;
  if (reducedMotion) {
    const idle = chars.filter((c) => statusOf(c.id) === 'Idle' && c.mode === 'home');
    if (!idle.length) return;
    const c = idle[Math.floor(Math.random() * idle.length)];
    c.chatLine = { id: c.id, emote: HallChatter.EMOTES[Math.floor(Math.random() * HallChatter.EMOTES.length)] };
    c.emoteUntil = T + 1.6;
    return;
  }
  if (hallChats.length >= 2) return;
  const busy = new Set(hallChats.flatMap((chat) => [chat.a, chat.b]));
  const pair = HallChatter.pickPair(chars.map((c) => ({
    id: c.id,
    idle: statusOf(c.id) === 'Idle' && c.mode === 'home' && !busy.has(c.id),
  })), Math.random);
  if (pair) startChat(pair[0], pair[1]);
}
function update(dt) {
  T += dt;
  tickChatter(dt);
  for (const c of chars) {
    if (T > c.blinkAt) { c.blinkUntil = T + 0.13; c.blinkAt = T + 2.5 + Math.random() * 3.5; }
    if (c.emoteUntil && (T > c.emoteUntil || statusOf(c.id) !== 'Idle')) { c.emoteUntil = 0; if (c.mode === 'home') c.chatLine = null; }
    if (c.mode === 'chatGo' || c.mode === 'chatBack') {
      stepPath(c, dt);
      if (!c.path || !c.path.length) {
        if (c.mode === 'chatGo') {
          const chat = hallChats.find((row) => row.a === c.id && row.phase === 'go');
          if (chat) {
            chat.phase = 'talk';
            byId[chat.a].mode = 'chatTalk';
            byId[chat.b].mode = 'chatTalk';
            faceEach(byId[chat.a], byId[chat.b]);
            showChatLine(chat);
            chat.until = T + 1.7;
          } else c.mode = 'home';
        } else { c.mode = 'home'; c.flip = false; c.chatLine = null; }
      }
      continue;
    }
    if (c.mode === 'chatTalk' || c.mode === 'chatWait') {
      const chat = hallChats.find((row) => row.a === c.id || row.b === c.id);
      if (chat) faceEach(byId[chat.a], byId[chat.b]);
      continue;
    }
    if (c.id === 'eva' || FROZEN) continue;
    const LANE = 148, spot = { x: BOARD_SPOT.x + ((c.phase * 7) % 12) - 6, y: BOARD_SPOT.y };
    if (c.mode === 'home' && T > c.nextWalk && !chars.some((o) => o !== c && o.mode !== 'home')) {
      c.mode = 'toBoard'; c.path = [{ x: c.x, y: LANE }, { x: BOARD_SPOT.x, y: LANE }, spot];
    }
    if (c.mode === 'toBoard' || c.mode === 'toHome') {
      stepPath(c, dt);
      if (!c.path.length) {
        if (c.mode === 'toBoard') { c.mode = 'reading'; c.wait = 2.8; }
        else { c.mode = 'home'; c.flip = false; c.nextWalk = T + 20 + Math.random() * 25; }
      }
    } else if (c.mode === 'reading') {
      c.flip = false; c.wait -= dt;
      if (c.wait <= 0) { c.mode = 'toHome'; c.path = [{ x: BOARD_SPOT.x, y: LANE }, { x: c.x, y: LANE }, { x: c.x, y: c.y }]; }
    }
  }
  // skillsmith hammer + sparks
  const swing = Math.floor(T * 1.6) % 2;
  if (lastSwing === 1 && swing === 0 && byId.skillsmith.mode === 'home') for (let i = 0; i < 7; i++) particles.push({ k: 'spark', x: byId.skillsmith.x - 16, y: byId.skillsmith.y - 18, vx: (Math.random() - 0.6) * 40, vy: -20 - Math.random() * 30, life: 0.5 + Math.random() * 0.3 });
  lastSwing = swing;
  if (Math.random() < dt * 3) particles.push({ k: 'bubble', x: 468 + Math.random() * 18, y: 210, vx: 0, vy: -8 - Math.random() * 6, life: 1 + Math.random() });
  if (Math.random() < dt * 2.5) particles.push({ k: 'sparkle', x: 340 + Math.random() * 30, y: 150 + Math.random() * 24, vx: 0, vy: -4, life: 0.7 });
  if (Math.random() < dt * 1.2) particles.push({ k: 'steam', x: 40, y: 112, vx: 2, vy: -6, life: 1.6 });
  if (Math.random() < dt * 1.5) particles.push({ k: 'holy', x: byId.sunny.x - 8 + Math.random() * 16, y: byId.sunny.y - 34, vx: 0, vy: -6, life: 1.2 });
  for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; if (p.k === 'spark') p.vy += 90 * dt; p.life -= dt; }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
  for (const m of motes) { m.v += dt * 0.02 * m.s; m.u += Math.sin(T * 0.7 + m.v * 9) * dt * 0.01; if (m.v > 1) m.v -= 1; }
}

// ── drawing ──────────────────────────────────────────────────────────────────
function frameFor(c) {
  const walking = c.mode === 'toBoard' || c.mode === 'toHome' || c.mode === 'chatGo' || c.mode === 'chatBack';
  return {
    bob: walking ? (Math.floor(T * 8) % 2) : (Math.sin(T * 2.4 + c.phase) > 0.35 ? 1 : 0),
    blink: T < c.blinkUntil,
    step: walking ? Math.floor(T * 8) % 4 : 0,
    swing: c.id === 'skillsmith' && c.mode === 'home' ? Math.floor(T * 1.6) % 2 === 1 : false,
  };
}
function drawShadow(x, y, rx = 6) { ctx.globalAlpha = 0.28; ellipse(ctx, x, y, rx, 1, P.night); ctx.globalAlpha = 1; }

function drawTorches() {
  for (const [i, t] of TORCHES.entries()) {
    rect(ctx, t.x - 1, t.y - 2, 3, 9, P.woodD); rect(ctx, t.x - 2, t.y - 3, 5, 2, P.slate); rect(ctx, t.x - 2, t.y - 3, 5, 1, P.steel);
    rect(ctx, t.x - 1, t.y + 2, 3, 1, P.slate);
    flame(ctx, t.x, t.y - 3, T, i * 2.1, 0);
  }
}
function drawBoardNotes() {
  const x = BOARD.x, y = BOARD.y;
  const list = quests.slice(0, 3);
  if (!list.length) {
    rect(ctx, x + 6, y + 12, 56, 14, P.sand); rect(ctx, x + 6, y + 25, 56, 1, P.tan);
    drawText(ctx, 'NO QUESTS', x + 16, y + 14, P.woodD); drawText(ctx, 'YET!', x + 26, y + 20, P.crimson);
    rect(ctx, x + 33, y + 11, 2, 2, P.red); return;
  }
  list.forEach((q, i) => {
    const nx = x + 4 + (i % 2 ? 1 : -1), ny = y + 4 + i * 11;
    rect(ctx, nx, ny, 60, 10, i === 0 ? P.sand : P.tan); rect(ctx, nx, ny + 9, 60, 1, P.skinD);
    rect(ctx, nx + 1, ny + 1, 2, 2, [P.red, P.sky, P.green][i]);
    const nm = (byId[q.bot] ? byId[q.bot].name : q.bot).toUpperCase().replace('DR EGGBOT', 'EGGBOT');
    drawText(ctx, nm, nx + 5, ny + 3, P.crimson);
    const rest = 14 - nm.length;
    if (rest > 2) drawText(ctx, wrapText(q.task, rest - 1, 1)[0] || '', nx + 5 + textW(nm) + 4, ny + 3, P.plum);
  });
  if (boardHover) { ctx.globalAlpha = 0.25; rect(ctx, x, y, BOARD.w, BOARD.h, P.yellow); ctx.globalAlpha = 1; }
}
function drawRuneCircle() {
  const c = byId.mo, cx = c.x, cy = c.y;
  const pulse = (Math.sin(T * 2) + 1) / 2;
  ctx.globalAlpha = 0.35 + pulse * 0.25;
  for (let a = 0; a < 40; a++) {
    const ang = (a / 40) * Math.PI * 2 + T * 0.4;
    rect(ctx, Math.round(cx + Math.cos(ang) * 16), Math.round(cy + Math.sin(ang) * 5), 1, 1, a % 5 === 0 ? P.yellow : P.cyan);
  }
  for (let a = 0; a < 24; a++) { const ang = (a / 24) * Math.PI * 2 - T * 0.6; rect(ctx, Math.round(cx + Math.cos(ang) * 10), Math.round(cy + Math.sin(ang) * 3), 1, 1, P.mauve); }
  ctx.globalAlpha = 1;
}
const RUNES = [[1, 0, 1, 0, 1, 0, 1, 0, 1], [0, 1, 0, 1, 1, 1, 0, 1, 0], [1, 1, 1, 1, 0, 0, 1, 1, 1], [1, 0, 1, 1, 1, 1, 1, 0, 1], [0, 1, 0, 1, 0, 1, 1, 1, 1]];
function rune(x, y, k, col) { const r = RUNES[((k % RUNES.length) + RUNES.length) % RUNES.length]; for (let i = 0; i < 9; i++) if (r[i]) rect(ctx, x + (i % 3), y + ((i / 3) | 0), 1, 1, col); }

function drawPropFx(p) {
  switch (p.kind) {
    case 'researchDesk': {
      const bx = p.x + 29, by = p.y - 7, pulse = Math.sin(T * 2.2) > 0;
      glow(ctx, bx, by, 9, '44,232,245', 0.06);
      ellipse(ctx, bx, by, 4, 4, P.night); ellipse(ctx, bx, by, 3, 3, P.violet); ellipse(ctx, bx, by + 1, 2, 2, pulse ? P.cyan : P.sky);
      rect(ctx, bx - 2, by - 2, 1, 1, P.white); rect(ctx, bx + 1, by, 1, 1, P.cyan);
      flame(ctx, p.x + 34, p.y - 6, T, 5, -1); rect(ctx, p.x + 33, p.y - 6, 2, 4, P.sand); break;
    }
    case 'counter': rect(ctx, p.x + 2, p.y - 5, 2, 5, P.sand); flame(ctx, p.x + 2, p.y - 5, T, 9, -1); glow(ctx, p.x + 2, p.y - 8, 12, '254,174,52', 0.05); break;
    case 'workbench': {
      gear(ctx, p.x + 18, p.y - 8, 6, 8, T * 1.5, P.steel, P.slate);
      gear(ctx, p.x + 27, p.y - 4, 4, 6, -T * 2.25 + 0.3, P.amber, P.woodD);
      rect(ctx, p.x + 18, p.y - 2, 1, 2, P.slate); break;
    }
    case 'drafting': if (Math.sin(T * 3) > -0.2) { const yy = p.y - 8 + Math.round(Math.sin(T * 2) * 2); rune(p.x + 12, yy, Math.floor(T / 2), P.cyan); } break;
    case 'forge': {
      const f = Math.sin(T * 9) + Math.sin(T * 5.3);
      rect(ctx, p.x + 8, p.y + 30, 18, 2, f > 0 ? P.yellow : P.amber); flame(ctx, p.x + 12, p.y + 31, T, 1, 1); flame(ctx, p.x + 20, p.y + 31, T, 3, 1);
      glow(ctx, p.x + 17, p.y + 32, 24, '247,118,34', 0.05); break;
    }
    case 'cauldron': {
      for (const dx of [8, 14, 20]) flame(ctx, p.x + dx, p.y + 21, T, dx, 0);
      glow(ctx, p.x + 14, p.y + 5, 16, '99,199,77', 0.05);
      if (Math.sin(T * 4) > 0) { rect(ctx, p.x + 9, p.y + 4, 2, 1, P.yellow); rect(ctx, p.x + 18, p.y + 5, 1, 1, P.white); }
      else { rect(ctx, p.x + 14, p.y + 4, 2, 1, P.yellow); rect(ctx, p.x + 6, p.y + 5, 1, 1, P.white); }
      break;
    }
    case 'telescope': if (Math.sin(T * 2.5) > 0.3) { rect(ctx, p.x + 21, p.y - 2, 1, 1, P.white); rect(ctx, p.x + 20, p.y - 1, 3, 1, P.cyan); } break;
    case 'starchart': { const k = Math.floor(T * 2) % 4; const pts = [[3, 3], [9, 3], [12, 6], [6, 5]]; rect(ctx, p.x + 1 + pts[k][0], p.y + 1 + pts[k][1], 1, 1, P.white); break; }
    case 'font': if (Math.sin(T * 3) > 0.5) rect(ctx, p.x + 6 + (Math.floor(T * 3) % 10), p.y + 1, 1, 1, P.white); break;
  }
}
function drawCharFx(c) {
  const t = T + c.phase;
  if (c.id === 'mo') { for (let i = 0; i < 4; i++) { const a = t * 1.3 + (i * Math.PI) / 2; rune(Math.round(c.px + Math.cos(a) * 13) - 1, Math.round(c.py - 18 + Math.sin(a) * 4 + Math.sin(t * 3 + i) * 2), i, i % 2 ? P.cyan : P.yellow); } }
  if (c.id === 'dreggbot') { // egg familiar
    const ex = Math.round(c.px - 14 + Math.sin(t * 0.9) * 1.5), ey = Math.round(c.py - 17 + Math.sin(t * 2.2) * 2);
    ctx.globalAlpha = 0.25; ellipse(ctx, ex, c.py - 1, 3, 1, P.night); ctx.globalAlpha = 1;
    ellipse(ctx, ex, ey, 4, 5, P.night); ellipse(ctx, ex, ey, 3, 4, P.white); rect(ctx, ex + 1, ey - 2, 2, 5, P.silver); rect(ctx, ex - 3, ey + 1, 7, 1, P.steel);
    rect(ctx, ex - 1, ey - 1, 2, 1, Math.sin(t * 3) > -0.8 ? P.cyan : P.night); rect(ctx, ex, ey - 7, 1, 2, P.slate); rect(ctx, ex, ey - 8, 1, 1, P.hot);
  }
  if (c.id === 'gemini') {
    for (let i = 0; i < 2; i++) {
      const a = t * 1.6 + i * Math.PI, sx = Math.round(c.px + Math.cos(a) * 11), sy = Math.round(c.py - 26 + Math.sin(a) * 3);
      const col = i ? P.cyan : P.yellow; rect(ctx, sx, sy - 1, 1, 3, col); rect(ctx, sx - 1, sy, 3, 1, col); rect(ctx, sx, sy, 1, 1, P.white);
    }
  }
  if (c.id === 'cursor') {
    const on = Math.sin(t * 5) > 0;
    if (on) { const cx = Math.round(c.px + 10), cy = Math.round(c.py - 22); rect(ctx, cx, cy, 1, 5, P.cyan); rect(ctx, cx, cy, 1, 1, P.white); }
  }
  if (c.id === 'claude') {
    const x = Math.round(c.px + 9), y = Math.round(c.py - 16 + Math.sin(t * 2.4) * 2);
    if (Math.sin(t * 2.4) > 0) { rect(ctx, x, y, 1, 1, P.amber); rect(ctx, x + 2, y - 2, 1, 1, P.sand); }
  }
  if (c.id === 'sunny' && c.mode === 'home') glow(ctx, c.px + 2, c.py - 30, 7, '254,231,97', 0.08);
  if (c.id === 'emmie' && c.mode === 'home' && Math.sin(t * 2) > 0) { const k = Math.floor(t * 2) % 3; const nx = c.px + 9 + k * 3, ny = c.py - 22 - k * 3; rect(ctx, nx, ny, 2, 2, P.night); rect(ctx, nx + 1, ny - 4, 1, 4, P.night); rect(ctx, nx + 2, ny - 4, 1, 1, P.night); rect(ctx, nx, ny, 1, 1, P.yellow); }
}

function drawParticles() {
  for (const p of particles) {
    const x = Math.round(p.x), y = Math.round(p.y);
    if (p.k === 'spark') rect(ctx, x, y, 1, 1, p.life > 0.3 ? P.yellow : P.orange);
    else if (p.k === 'bubble') { ctx.globalAlpha = Math.min(1, p.life); rect(ctx, x, y, 2, 2, P.green); rect(ctx, x, y, 1, 1, P.yellow); ctx.globalAlpha = 1; }
    else if (p.k === 'sparkle') { const c = p.life > 0.4 ? P.white : P.pink; rect(ctx, x, y, 1, 1, c); if (p.life > 0.45) { rect(ctx, x - 1, y, 3, 1, c); rect(ctx, x, y - 1, 1, 3, c); } }
    else if (p.k === 'steam') { ctx.globalAlpha = Math.max(0, p.life / 1.6) * 0.7; rect(ctx, x, y, 3, 2, P.silver); ctx.globalAlpha = 1; }
    else if (p.k === 'holy') { ctx.globalAlpha = Math.min(1, p.life); rect(ctx, x, y, 1, 1, P.yellow); ctx.globalAlpha = 1; }
  }
}
function drawSunbeams() {
  ctx.fillStyle = 'rgba(254,231,97,0.10)';
  for (const wx of [35, 481]) for (let y = 20; y < 190; y++) { const sh = Math.round((y - 20) * -0.45); const w = 18 + Math.round((y - 20) * 0.08); ctx.fillRect(wx + sh, y, w, 1); }
  for (const m of motes) {
    const wx = m.b ? 481 : 35, y = 28 + m.v * 150, x = wx + (y - 20) * -0.45 + m.u * 20;
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin(T * 2 + m.u * 9); rect(ctx, Math.round(x), Math.round(y), 1, 1, P.yellow); ctx.globalAlpha = 1;
  }
}
function drawLighting() {
  for (const [i, t] of TORCHES.entries()) glow(ctx, t.x, t.y - 6, 26 + Math.round(Math.sin(T * 7 + i) * 1.5), '254,174,52', 0.045);
  ctx.fillStyle = 'rgba(247,118,34,0.05)'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(24,20,37,0.10)'; ctx.fillRect(0, 0, W, 3); ctx.fillRect(0, H - 3, W, 3); ctx.fillRect(0, 0, 3, H); ctx.fillRect(W - 3, 0, 3, H);
  ctx.fillStyle = 'rgba(24,20,37,0.06)'; ctx.fillRect(0, 0, W, 7); ctx.fillRect(0, H - 6, W, 6); ctx.fillRect(0, 0, 6, H); ctx.fillRect(W - 6, 0, 6, H);
}
function drawSummonCircle(c) {
  const pulse = (Math.sin(T * 4) + 1) / 2;
  ctx.globalAlpha = 0.45 + pulse * 0.3; ellipse(ctx, c.px, c.py, 12 + Math.round(pulse * 2), 4, P.violet);
  ctx.globalAlpha = 0.6; ellipse(ctx, c.px, c.py, 9, 3, P.mauve); ctx.globalAlpha = 1;
  for (let i = 0; i < 4; i++) { const a = T * 2.2 + i * 1.57, sx = Math.round(c.px + Math.cos(a) * 11), sy = Math.round(c.py - 2 + Math.sin(a) * 3.5 - ((T * 9 + i * 7) % 16)); rect(ctx, sx, sy, 1, 1, i % 2 ? P.pink : P.yellow); }
}
function doneCheckAlpha(id) {
  const b = state.bots && state.bots[id];
  if (!b || b.status !== 'Done') return 0;
  const at = Date.parse(b.updated || '');
  if (!Number.isFinite(at)) return 1;
  const age = Date.now() - at;
  if (age >= 5000) return 0;
  if (age > 4200) return (5000 - age) / 800;
  return 1;
}
function drawTagAndBubble(c) {
  const hatExtra = c.look.hat === 'wizard' ? 6 : 0;
  const nm = (c.tag || c.name).toUpperCase();
  const tw = textW(nm), tx = Math.round(c.px - tw / 2), ty = Math.round(c.py - 31 + (c.tagDy || 0));
  const isSel = selected === c.id, isHov = hovered === c.id;
  ctx.globalAlpha = 0.78; rect(ctx, tx - 2, ty - 2, tw + 4, 9, isSel ? P.crimson : P.night); ctx.globalAlpha = 1;
  drawText(ctx, nm, tx, ty, isSel || isHov ? P.yellow : P.sand);
  const st = statusOf(c.id), bob = Math.round(Math.sin(T * 4 + c.phase) * 1.2);
  const bx = Math.round(c.px - 4), by = ty - 13 + bob;
  if (st === 'On Quest') {
    rect(ctx, bx - 1, by, 11, 10, P.night); rect(ctx, bx, by + 1, 9, 8, P.amber); rect(ctx, bx, by + 1, 9, 1, P.yellow);
    rect(ctx, bx + 4, by + 2, 1, 4, P.crimson); rect(ctx, bx + 4, by + 7, 1, 1, P.crimson); rect(ctx, bx + 3, by + 10, 3, 1, P.night); rect(ctx, bx + 4, by + 11, 1, 1, P.night);
  } else if (st === 'Question') {
    rect(ctx, bx - 2, by, 13, 11, P.night); rect(ctx, bx - 1, by + 1, 11, 9, P.yellow); rect(ctx, bx - 1, by + 1, 11, 1, P.amber);
    drawText(ctx, '?', bx + 4, by + 3, P.night);
    rect(ctx, bx + 3, by + 10, 3, 1, P.night); rect(ctx, bx + 4, by + 11, 1, 1, P.night);
  } else if (st === 'Working') {
    // speech bubble with bouncing "…" dots
    rect(ctx, bx - 4, by + 1, 17, 10, P.night); rect(ctx, bx - 3, by + 2, 15, 8, P.white); rect(ctx, bx - 3, by + 9, 15, 1, P.silver);
    rect(ctx, bx + 1, by + 11, 3, 1, P.night); rect(ctx, bx + 2, by + 11, 1, 1, P.white); rect(ctx, bx + 2, by + 12, 1, 1, P.night);
    for (let i = 0; i < 3; i++) { const up = Math.floor(T * 6 + c.phase) % 3 === i ? 1 : 0; rect(ctx, bx - 1 + i * 4, by + 5 - up, 2, 2, P.navy); }
  } else if (st === 'Done') {
    const fade = doneCheckAlpha(c.id);
    if (fade > 0) {
      ctx.globalAlpha = fade;
      rect(ctx, bx - 1, by + 1, 11, 9, P.night); rect(ctx, bx, by + 2, 9, 7, P.green); rect(ctx, bx, by + 2, 9, 1, P.yellow);
      rect(ctx, bx + 2, by + 5, 1, 1, P.white); rect(ctx, bx + 3, by + 6, 1, 1, P.white); rect(ctx, bx + 4, by + 5, 1, 1, P.white); rect(ctx, bx + 5, by + 4, 1, 1, P.white); rect(ctx, bx + 6, by + 3, 1, 1, P.white);
      ctx.globalAlpha = 1;
    }
  }
  if (st === 'Being summoned') {
    rect(ctx, bx - 4, by + 1, 17, 10, P.night); rect(ctx, bx - 3, by + 2, 15, 8, P.violet); rect(ctx, bx - 3, by + 2, 15, 1, P.mauve);
    for (let i = 0; i < 3; i++) { const up = Math.floor(T * 6 + c.phase) % 3 === i ? 1 : 0; rect(ctx, bx - 1 + i * 4, by + 5 - up, 2, 2, P.yellow); }
  }
  if (st === 'Error') {
    rect(ctx, bx - 1, by + 1, 11, 9, P.night); rect(ctx, bx, by + 2, 9, 7, P.red);
    for (let i = 0; i < 5; i++) { rect(ctx, bx + 2 + i, by + 3 + i, 1, 1, P.white); rect(ctx, bx + 6 - i, by + 3 + i, 1, 1, P.white); }
  }
  if (isSel) { const ay = ty - 6 + (st !== 'Idle' ? -12 : 0) + Math.round(Math.sin(T * 6) * 1.5); rect(ctx, Math.round(c.px) - 2, ay, 5, 1, P.yellow); rect(ctx, Math.round(c.px) - 1, ay + 1, 3, 1, P.yellow); rect(ctx, Math.round(c.px), ay + 2, 1, 1, P.yellow); }
}

function render() {
  ctx.drawImage(BG, 0, 0);
  drawTorches();
  drawBoardNotes();
  drawRuneCircle();
  const cat = catFrames()[Math.sin(T * 1.5) > 0 ? 1 : 0]; blit(ctx, cat, 250, 236);
  const ents = [];
  for (const p of PROPS) ents.push({ y: p.sortY, draw: () => { blit(ctx, p.spr, p.x, p.y); drawPropFx(p); } });
  for (const c of chars) ents.push({ y: c.py, draw: () => {
    if (selected === c.id || hovered === c.id) { ctx.globalAlpha = 0.6; ellipse(ctx, c.px, c.py, 9, 2, selected === c.id ? P.yellow : P.sand); ctx.globalAlpha = 1; }
    drawShadow(c.px, c.py);
    const summoning = statusOf(c.id) === 'Being summoned';
    if (summoning) drawSummonCircle(c);
    if (summoning) ctx.globalAlpha = 0.55 + 0.2 * Math.sin(T * 5);
    ctx.drawImage(charSprite(c.look, frameFor(c), c.flip), Math.round(c.px - 12), Math.round(c.py - 31));
    ctx.globalAlpha = 1;
    drawCharFx(c);
  } });
  ents.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
  drawParticles();
  drawSunbeams();
  drawLighting();
  for (const c of [...chars].sort((a, b) => a.py - b.py)) drawTagAndBubble(c);
  const chatBoxes = chars.map(nameTagRect);
  for (const c of [...chars].sort((a, b) => a.py - b.py)) if (c.chatLine) drawChatMark(c, chatBoxes);
}
function rectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
function nameTagRect(c) {
  const nm = (c.tag || c.name || '').toUpperCase();
  const tw = textW(nm);
  return { x: Math.round(c.px - tw / 2) - 2, y: Math.round(c.py - 31 + (c.tagDy || 0)) - 2, w: tw + 6, h: 12 };
}
function liftClear(box, blocked) {
  const x0 = box.x;
  for (let n = 0; n < 8; n++) {
    const clear = box.y > 84 && !blocked.some((t) => rectsOverlap(box, t));
    if (clear) break;
    if (box.y - 12 > 84) box.y -= 12;
    else box.x = x0 + (n % 2 ? 16 : -16) * Math.ceil(n / 2);
  }
  blocked.push({ x: box.x, y: box.y, w: box.w, h: box.h });
  return box;
}
function drawChatMark(c, blocked) {
  const line = c.chatLine;
  if (!line) return;
  if (line.emote) { drawEmote(c, line.emote, blocked); return; }
  const text = String(line.text || '').toUpperCase();
  const tw = textW(text), w = tw + 8, h = 11;
  const box = liftClear({ x: Math.round(c.px - w / 2), y: Math.round(c.py - 54), w, h }, blocked);
  const x = box.x, y = box.y;
  rect(ctx, x - 1, y - 1, w + 2, h + 2, P.night);
  rect(ctx, x, y, w, h, P.sand);
  rect(ctx, x, y, w, 1, P.white);
  drawText(ctx, text, x + 4, y + 3, P.plum);
  rect(ctx, Math.round(c.px) - 1, y + h, 3, 1, P.night);
}
function drawEmote(c, kind, blocked) {
  const box = liftClear({ x: Math.round(c.px - 6), y: Math.round(c.py - 52), w: 14, h: 12 }, blocked);
  const x = box.x + 2, y = box.y + 2;
  if (kind === 'heart') {
    rect(ctx, x + 1, y, 2, 2, P.hot); rect(ctx, x + 4, y, 2, 2, P.hot);
    rect(ctx, x, y + 1, 7, 2, P.hot); rect(ctx, x + 1, y + 3, 5, 2, P.crimson); rect(ctx, x + 2, y + 5, 3, 1, P.crimson); rect(ctx, x + 3, y + 6, 1, 1, P.crimson);
  } else if (kind === 'bang') drawText(ctx, '!', x + 2, y, P.yellow);
  else if (kind === 'ask') drawText(ctx, '?', x + 1, y, P.cyan);
  else if (kind === 'note') {
    rect(ctx, x + 3, y, 1, 6, P.night); rect(ctx, x + 3, y, 5, 1, P.night); rect(ctx, x + 1, y + 5, 3, 2, P.amber); rect(ctx, x + 7, y, 1, 2, P.night);
  } else {
    rect(ctx, x + 3, y, 1, 7, P.yellow); rect(ctx, x, y + 3, 7, 1, P.yellow); rect(ctx, x + 3, y + 3, 1, 1, P.white);
  }
}
function loop(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
  update(FROZEN ? 0 : dt); if (FROZEN) T = Number(params.get('t') || 3.3);
  if (canvas.offsetParent !== null) render();
  requestAnimationFrame(loop);
}

// ── scaling (integer factors in device pixels) ───────────────────────────────
function resize() {
  const dpr = window.devicePixelRatio || 1;
  const wrap = document.getElementById('sceneWrap');
  if (!wrap || wrap.offsetParent === null) return;
  const availW = (wrap.clientWidth - 16) * dpr, availH = Math.max(160, wrap.clientHeight - 16) * dpr;
  const fit = Math.min(availW / W, availH / H), s = Math.floor(fit);
  // integer scaling on normal screens; on high-DPI phones the exact fit is still crisp to the eye
  const k = s >= 1 && (dpr < 2 || fit - s < 0.15) ? s : fit;
  canvas.style.width = (W * k) / dpr + 'px'; canvas.style.height = (H * k) / dpr + 'px';
}
window.guildResize = resize;
window.addEventListener('resize', resize);

// ── input ────────────────────────────────────────────────────────────────────
function toScene(e) { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; }
function hitChar(pt) {
  let best = null;
  for (const c of chars) {
    const hatExtra = c.look.hat === 'wizard' ? 6 : 0;
    if (pt.x >= c.px - 9 && pt.x <= c.px + 9 && pt.y >= c.py - 30 - hatExtra && pt.y <= c.py + 1) if (!best || c.py > best.py) best = c;
    const tw = textW(c.name) + 4, ty = c.py - 33 + (c.tagDy || 0);
    if (!best && pt.x >= c.px - tw / 2 && pt.x <= c.px + tw / 2 && pt.y >= ty && pt.y <= ty + 9) best = c;
  }
  return best;
}
function hitBoard(pt) { return pt.x >= BOARD.x && pt.x <= BOARD.x + BOARD.w && pt.y >= BOARD.y - 6 && pt.y <= BOARD.y + BOARD.h; }
canvas.addEventListener('pointermove', (e) => {
  const pt = toScene(e), c = hitChar(pt);
  hovered = c ? c.id : null; boardHover = !c && hitBoard(pt);
  canvas.style.cursor = c || boardHover ? 'pointer' : 'default';
});
canvas.addEventListener('pointerleave', () => { hovered = null; boardHover = false; });
canvas.addEventListener('click', (e) => {
  const pt = toScene(e), c = hitChar(pt);
  if (c) openPanel(c.id); else if (hitBoard(pt)) openLog(); else closePanel();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePanel(); });

// ── panel ────────────────────────────────────────────────────────────────────
const panel = document.getElementById('panel');
const $ = (id) => document.getElementById(id);
function esc(s) { return String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function ago(ts) { if (!ts) return ''; const s = (Date.now() - new Date(ts).getTime()) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago'; return new Date(ts).toLocaleDateString(); }

function renderMarkdown(md) {
  const inline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  const out = []; let list = null, para = [];
  const flush = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of String(md).split('\n')) {
    const line = raw.trimEnd(); let m;
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flush(); out.push(`<h${Math.min(6, m[1].length + 2)}>${inline(m[2])}</h${Math.min(6, m[1].length + 2)}>`); continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/)) || (m = line.match(/^\s*\d+[.)]\s+(.*)$/))) {
      const kind = /^\s*\d/.test(line) ? 'ol' : 'ul';
      if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; }
      if (list !== kind) { if (list) out.push(`</${list}>`); out.push(`<${kind}>`); list = kind; }
      out.push('<li>' + inline(m[1]) + '</li>'); continue;
    }
    if (/^---+$/.test(line.trim())) { flush(); out.push('<hr>'); continue; }
    if (list) { out.push(`</${list}>`); list = null; }
    para.push(line.trim());
  }
  flush();
  return out.join('');
}
function openPanel(id) { selected = id; panel.dataset.mode = 'bot'; renderPanel(true); panel.classList.add('open'); }
function openLog() { selected = null; panel.dataset.mode = 'log'; renderLog(); panel.classList.add('open'); }
function closePanel() { selected = null; panel.classList.remove('open'); }
$('closeBtn').addEventListener('click', closePanel);
if ($('logBtn')) $('logBtn').addEventListener('click', openLog);

function panelDuty(c) {
  if (!c || (!c.mainRole && !c.shouldDo)) return (c && c.role) || '';
  const duty = String(c.shouldDo || '').trim();
  const brief = duty.length > 180 ? duty.slice(0, 177).trimEnd() + '…' : duty;
  if (c.mainRole && brief) return `${c.mainRole}. ${brief}`;
  return c.mainRole || brief;
}
function renderPanel(fresh) {
  if (panel.dataset.mode !== 'bot' || !selected) return;
  const c = byId[selected], st = statusOf(c.id), info = STATUS_INFO[st] || STATUS_INFO.Idle, bs = state.bots[c.id] || {};
  $('botView').hidden = false; $('logView').hidden = true;
  $('pName').textContent = c.name; $('pClass').textContent = c.cls;
  $('pRole').textContent = panelDuty(c);
  const book = window.memoryBook;
  const remembered = book && (book.adventurers || []).find((a) => a.id === c.id);
  const mem = remembered && remembered.content ? remembered.content.trim() : '';
  $('pMemory').textContent = mem ? (mem.length > 180 ? mem.slice(0, 177).trimEnd() + '…' : mem) : 'No notes yet.';
  const receive = $('pReceive');
  if (receive && document.activeElement !== receive) receive.checked = !remembered || remembered.canReceiveHandoffs !== false;
  const eng = $('pEngine'); eng.textContent = 'Engine: ' + ({ gemini: 'Gemini', cursor: 'Cursor', claude: 'Claude' }[c.engine] || 'Grok Bot'); eng.className = 'engine ' + c.engine;
  $('dismissWrap').hidden = !c.recruit; $('dismissBtn').dataset.id = c.id;
  $('renameBtn').dataset.id = c.id;
  const latest = quests.find((q) => q.bot === c.id && (q.resultFile || q.status === 'Failed' || q.status === 'Error'));
  if (latest) {
    $('pResultWrap').hidden = false;
    $('pResultMeta').textContent = `${latest.task} · ${ago(latest.finishedAt || latest.ts)}${latest.model ? ' · ' + latest.model : ''}`;
    if (latest.status === 'Failed' || latest.status === 'Error') $('pResult').innerHTML = `<p class="err">This quest failed: ${esc(latest.error || 'unknown error')}</p>`;
    else if ($('pResult').dataset.id !== latest.id) { $('pResult').dataset.id = latest.id; $('pResult').innerHTML = '<p class="muted">Loading…</p>';
      fetch('/api/results/' + latest.id).then((r) => r.json()).then((j) => { if ($('pResult').dataset.id === latest.id) $('pResult').innerHTML = renderMarkdown(j.markdown ? j.markdown.split('\n---\n').slice(1).join('\n---\n') || j.markdown : ''); }); }
  } else { $('pResultWrap').hidden = true; $('pResult').dataset.id = ''; }
  const pill = $('pStatus'); pill.className = 'pill ' + info.c; pill.textContent = info.t;
  $('pTask').textContent = bs.task ? `“${bs.task}”` : 'No active quest.';
  const pc = $('portrait'), pg = pc.getContext('2d'); pg.imageSmoothingEnabled = false; pg.clearRect(0, 0, pc.width, pc.height);
  pg.drawImage(charSprite(c.look, { bob: 0, blink: false, step: 0, swing: false }, false), 0, -2);
  const mine = quests.filter((q) => q.bot === c.id).slice(0, 5);
  $('pQuests').innerHTML = mine.length ? mine.map((q) => `<li class="${normQuestStatus(q.status) === 'Done' || normQuestStatus(q.status) === 'Failed' ? 'finished' : ''}"><span>${questBadge(q.status)} ${esc(q.task)}</span><time>${esc(ago(q.finishedAt || q.ts))}</time>${window.QuestAttach ? QuestAttach.thumbsHtml(q.attachments) : ''}</li>`).join('') : '<li class="empty">No quests yet.</li>';
  if (fresh) { $('questInput').value = ''; $('questInput').placeholder = `What should ${c.name} do?`; $('questMsg').textContent = ''; }
}
function renderLog() {
  $('botView').hidden = true; $('logView').hidden = false;
  if (!quests.length) {
    $('logList').innerHTML = '<li class="empty">The board is empty. Click an adventurer to post the first quest.</li>';
    return;
  }
  const list = quests.slice().sort((a, b) => questRank(a) - questRank(b) || new Date(b.finishedAt || b.ts) - new Date(a.finishedAt || a.ts));
  $('logList').innerHTML = list.map((q) => {
    const name = byId[q.bot] ? byId[q.bot].name : q.bot;
    const st = normQuestStatus(q.status);
    const finished = st === 'Done' || st === 'Failed';
    const preview = finished ? (q.resultPreview || q.error || '') : '';
    const when = ago(q.finishedAt || q.ts);
    return `<li class="${finished ? 'finished' : ''} ${st === 'Failed' ? 'failed' : ''}" data-id="${esc(q.id)}">${questBadge(st)}<b>${esc(name)}</b><span class="qtask">${esc(q.task)}</span><time>${esc(when)}</time>${preview ? `<span class="qpreview">${esc(preview)}</span>` : ''}${window.QuestAttach ? QuestAttach.thumbsHtml(q.attachments) : ''}</li>`;
  }).join('');
  for (const li of $('logList').querySelectorAll('li[data-id]')) {
    li.onclick = () => {
      const q = quests.find((x) => x.id === li.dataset.id);
      if (q && window.openCompletedQuest) window.openCompletedQuest(q);
    };
  }
}
const panelAttach = window.QuestAttach && QuestAttach.create({
  textarea: $('questInput'),
  button: $('attachBtn'),
  input: $('attachInput'),
  tray: $('questAttaches'),
  dropRoot: $('questForm'),
  onError(msg) { $('questMsg').textContent = msg; $('questMsg').classList.add('err'); },
});
$('questForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const task = $('questInput').value.trim();
  const attachmentIds = panelAttach ? panelAttach.ids() : [];
  if ((!task && !attachmentIds.length) || !selected) return;
  const btn = $('questBtn'); btn.disabled = true; $('questMsg').classList.remove('err'); $('questMsg').textContent = 'Sending…';
  try {
    const r = await fetch('/api/quest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bot: selected, task, attachments: attachmentIds }) });
    const j = await r.json(); if (!r.ok || !j.ok) throw new Error(j.error || 'Failed');
    state = j.state; quests.unshift(j.quest);
    $('questInput').value = '';
    if (panelAttach) panelAttach.clear();
    if (j.held) { $('questMsg').textContent = (j.quest && j.quest.question && j.quest.question.text) || (j.quest && j.quest.holdReason) || 'Held.'; $('questMsg').classList.remove('err'); }
    else if (j.queued) { $('questMsg').textContent = 'Queued. It starts when they are free.'; $('questMsg').classList.remove('err'); }
    else if (j.delivered === false) { $('questMsg').textContent = j.error || 'Not delivered to Grok Bot.'; $('questMsg').classList.add('err'); }
    else { $('questMsg').textContent = j.engine === 'gemini' ? 'Gemini is reading the stars… the answer will appear below.' : j.engine === 'claude' ? 'Claude is opening the archives… the answer will appear below.' : 'Quest sent to ' + byId[selected].name + '!'; $('questMsg').classList.remove('err'); }
    if (window.onGuildData) window.onGuildData();
    const c = byId[selected]; for (let i = 0; i < 14; i++) particles.push({ k: 'sparkle', x: c.px + (Math.random() - 0.5) * 18, y: c.py - 10 - Math.random() * 20, vx: 0, vy: -10, life: 0.9 });
    renderPanel(false);
  } catch (err) { $('questMsg').textContent = 'Could not post: ' + err.message; $('questMsg').classList.add('err'); }
  finally { btn.disabled = false; }
});

resize();
refresh(); setInterval(refresh, 4000);
requestAnimationFrame(loop);
if ($('pReceive')) $('pReceive').addEventListener('change', async () => {
  if (!selected) return;
  await fetch('/api/limits', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ receive: { [selected]: $('pReceive').checked } }) });
  if (window.guildRefresh) await window.guildRefresh();
});
function syncChatterBtn() {
  const b = document.getElementById('chatterBtn');
  if (!b) return;
  b.setAttribute('aria-pressed', hallChatter ? 'true' : 'false');
  b.title = hallChatter ? 'Hall chatter is on' : 'Hall chatter is off';
}
const passBtn = document.getElementById('passBtn');
const passModal = document.getElementById('passModal');
const passForm = document.getElementById('passForm');
function closePass() {
  if (passModal) passModal.hidden = true;
  if (passForm) passForm.reset();
  const msg = document.getElementById('passMsg');
  if (msg) { msg.hidden = true; msg.textContent = ''; msg.classList.remove('err'); }
}
if (passBtn && passModal && passForm) {
  passBtn.addEventListener('click', () => { closePass(); passModal.hidden = false; const cur = document.getElementById('passCurrent'); if (cur) cur.focus(); });
  document.getElementById('passClose').addEventListener('click', closePass);
  passModal.addEventListener('click', (e) => { if (e.target === passModal) closePass(); });
  passForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('passMsg');
    msg.hidden = false; msg.classList.remove('err'); msg.textContent = 'Saving…';
    const body = {
      current: document.getElementById('passCurrent').value,
      next: document.getElementById('passNext').value,
      confirm: document.getElementById('passConfirm').value,
    };
    try {
      const r = await fetch('/api/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || 'Could not change the password.');
      passForm.reset();
      msg.classList.remove('err'); msg.textContent = 'Password changed.';
    } catch (err) { msg.classList.add('err'); msg.textContent = err.message; }
  });
}
const chatterBtn = document.getElementById('chatterBtn');
if (chatterBtn) {
  syncChatterBtn();
  chatterBtn.addEventListener('click', () => {
    hallChatter = !hallChatter;
    localStorage.setItem('gh-chatter', hallChatter ? '1' : '0');
    syncChatterBtn();
    if (!hallChatter) {
      for (const chat of hallChats) endChat(chat, true);
      for (let i = hallChats.length - 1; i >= 0; i--) if (hallChats[i].done) hallChats.splice(i, 1);
    }
  });
}
if (params.get('open')) setTimeout(() => openPanel(params.get('open')), 300);
if (params.has('log')) setTimeout(openLog, 300);

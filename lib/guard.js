// Memory notes, handoff checks, and spend limits for the Guild Hall.
// Asia/Shanghai is UTC+8, same clock as the schedules.
'use strict';
const OFFSET = 8 * 60 * 60 * 1000;

const MEMORY_CAP = 4000;
const NOTE_CAP = 300;
const NOTES_PER_QUEST = 5;
const HOP_CAP = 3;
const HANDOFFS_PER_PARENT = 3;
const LOOP_WINDOW_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const MEMORY_INSTRUCTIONS = [
  'You can save a learning by ending your reply with lines that start REMEMBER: (for yourself) or GUILD-REMEMBER: (for the whole guild).',
  'Each of those lines is one note, at most 300 characters, and at most 5 notes in one reply. Never put keys, tokens, or passwords in a note.',
  'You can hand work to another adventurer with a line HANDOFF: <their name or id> :: <task>.',
  'Do not hand off a task that would send, post, buy, or delete. Those wait for Matthew.',
].join(' ');

function shanghaiDay(date) {
  const s = new Date(date.getTime() + OFFSET);
  const y = s.getUTCFullYear();
  const m = String(s.getUTCMonth() + 1).padStart(2, '0');
  const d = String(s.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function redact(text) {
  let s = String(text == null ? '' : text);
  s = s.replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]');
  s = s.replace(/\b(?:password|passwd|pwd)\b\s*[:=]\s*\S+/gi, (m) => m.replace(/\s*[:=]\s*\S+/, ': [redacted]'));
  s = s.replace(/\b(?:api[_-]?key|token|secret)\b\s*[:=]\s*\S+/gi, (m) => m.replace(/\s*[:=]\s*\S+/, ': [redacted]'));
  s = s.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]');
  s = s.replace(/\bghp_[A-Za-z0-9]{8,}/g, '[redacted]');
  s = s.replace(/\bpit-[A-Za-z0-9_-]{8,}/g, '[redacted]');
  s = s.replace(/\b[a-fA-F0-9]{32,}\b/g, '[redacted]');
  s = s.replace(/\b(?=[A-Za-z0-9+/]{40,}={0,2}\b)(?=[A-Za-z0-9+/]*\d)[A-Za-z0-9+/]{40,}={0,2}/g, '[redacted]');
  return s;
}

function parseReply(text) {
  const notes = [];
  const handoffs = [];
  const kept = [];
  for (const line of String(text == null ? '' : text).split(/\r?\n/)) {
    const trimmed = line.trim();
    const mem = /^(REMEMBER|GUILD-REMEMBER):\s*(.*)$/.exec(trimmed);
    if (mem) {
      if (notes.length < NOTES_PER_QUEST) {
        const note = mem[2].trim().slice(0, NOTE_CAP);
        if (note) notes.push({ scope: mem[1] === 'GUILD-REMEMBER' ? 'guild' : 'self', note });
      }
      continue;
    }
    const hand = /^HANDOFF:\s*(.+?)\s*::\s*(.+)$/.exec(trimmed);
    if (hand) {
      handoffs.push({ to: hand[1].trim(), task: hand[2].trim() });
      continue;
    }
    kept.push(line);
  }
  return { visible: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(), notes, handoffs };
}

function memoryLines(text) {
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

function takeNewest(lines, cap, used) {
  const out = [];
  let n = used;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const extra = line.length + 1;
    if (n + extra > cap) break;
    out.push(line);
    n += extra;
  }
  return { lines: out, used: n };
}

function memoryWindow(adventurerText, guildText, cap = MEMORY_CAP) {
  const a = takeNewest(memoryLines(adventurerText), cap, 0);
  const g = takeNewest(memoryLines(guildText), cap, a.used);
  const parts = [];
  if (a.lines.length) parts.push('Adventurer memory (newest first):\n' + a.lines.join('\n'));
  if (g.lines.length) parts.push('Guild memory (newest first):\n' + g.lines.join('\n'));
  let block = parts.join('\n\n');
  if (block.length > cap) block = block.slice(0, cap);
  return block;
}

function resolveAdventurer(to, directory) {
  const raw = String(to || '').trim();
  if (!raw) return null;
  const key = raw.toLowerCase();
  const byId = directory.find((a) => a.id === key);
  if (byId) return byId;
  const byName = directory.filter((a) => String(a.name || '').toLowerCase() === key);
  if (byName.length === 1) return byName[0];
  return null;
}

function dangerousTask(task) {
  return /\b(send|post|buy|delete)\b/i.test(String(task || ''));
}

function handoffCheck({ allow, to, task, parentHop, chainBots, childCount, directory }) {
  if (allow === false) return { ok: false, error: 'Handoffs are turned off.' };
  const job = String(task || '').trim();
  if (!job || job.length > 2000) return { ok: false, error: 'Task must be 1–2000 characters.' };
  const who = resolveAdventurer(to, directory || []);
  if (!who) return { ok: false, error: 'Unknown adventurer. Handoffs need a real adventurer, not a role.' };
  if (who.canReceive === false) return { ok: false, error: `${who.name} does not receive handoffs.` };
  const chain = chainBots || [];
  if (chain.includes(who.id)) return { ok: false, error: 'That adventurer is already in this chain.' };
  const hop = (parentHop || 0) + 1;
  if (dangerousTask(job)) {
    return { ok: true, held: 'needs', to: who.id, hop, question: 'This handoff asks to send, post, buy, or delete. Start it anyway?' };
  }
  if (hop > HOP_CAP) {
    return { ok: true, held: 'needs', to: who.id, hop, question: 'This handoff chain is already 3 hops deep. Start it anyway?' };
  }
  if ((childCount || 0) >= HANDOFFS_PER_PARENT) {
    return { ok: true, held: 'needs', to: who.id, hop, question: 'This quest already handed work on 3 times. Start it anyway?' };
  }
  return { ok: true, to: who.id, hop };
}

function normTask(task) {
  return String(task || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

function limitDecision({ engine, bot, task, now, quests, usage, caps }) {
  const at = now instanceof Date ? now : new Date(now);
  const same = normTask(task);
  const list = quests || [];
  const repeats = list.filter((q) => q.bot === bot && q.status !== 'Cancelled' && normTask(q.task) === same && at.getTime() - new Date(q.ts).getTime() < LOOP_WINDOW_MS && at.getTime() - new Date(q.ts).getTime() >= 0);
  if (repeats.length >= 2) {
    return { hold: 'needs', reason: 'held: same task repeated', question: 'This looks like a loop: the same task has been given 3 times in 30 minutes. Run it anyway?' };
  }
  const perHour = caps && caps.perHour != null ? caps.perHour : 10;
  const hour = list.filter((q) => q.bot === bot && q.status !== 'Cancelled' && !q.holdReason && at.getTime() - new Date(q.ts).getTime() < HOUR_MS && at.getTime() - new Date(q.ts).getTime() >= 0);
  if (perHour >= 0 && hour.length >= perHour) return { hold: 'limit', reason: 'held: limit reached' };
  const day = shanghaiDay(at);
  const row = (usage && usage[day] && usage[day][engine]) || {};
  const daily = caps && caps.dailyQuests ? numberOrNull(caps.dailyQuests[engine]) : null;
  if (daily != null && (row.quests || 0) >= daily) return { hold: 'limit', reason: 'held: limit reached' };
  const tokens = caps ? numberOrNull(caps.geminiTokens) : null;
  if (engine === 'gemini' && tokens != null && (row.tokens || 0) >= tokens) return { hold: 'limit', reason: 'held: limit reached' };
  return null;
}

function validatePlan(payload, directory) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return { error: 'The plan must be an object.' };
  const summary = String(payload.summary == null ? '' : payload.summary).trim();
  if (!summary || summary.length > 500) return { error: 'Summary must be 1–500 characters.' };
  if (!Array.isArray(payload.steps)) return { error: 'Steps must be a list.' };
  if (!payload.steps.length) return { error: 'A plan needs at least one step.' };
  if (payload.steps.length > 8) return { error: 'A plan can have at most 8 steps.' };
  const steps = [];
  const seen = [];
  for (const raw of payload.steps) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Each step must be an object.' };
    const key = String(raw.key || '').trim();
    if (!/^[A-Za-z0-9_-]{1,24}$/.test(key)) return { error: 'Each step needs a short key.' };
    if (seen.includes(key)) return { error: 'Step keys must be unique.' };
    const who = resolveAdventurer(raw.to, directory || []);
    if (!who) return { error: 'Unknown adventurer. A plan needs a real adventurer, not a role.' };
    if (who.canReceive === false && who.id !== 'researchy') return { error: `${who.name} does not receive quests.` };
    const task = String(raw.task || '').trim();
    if (!task || task.length > 2000) return { error: 'Each step task must be 1–2000 characters.' };
    const dependsOn = [];
    if (raw.dependsOn != null) {
      if (!Array.isArray(raw.dependsOn)) return { error: 'dependsOn must be a list of earlier keys.' };
      for (const dep of raw.dependsOn) {
        const id = String(dep || '').trim();
        if (!seen.includes(id)) return { error: 'dependsOn may only reference earlier keys.' };
        if (!dependsOn.includes(id)) dependsOn.push(id);
      }
    }
    seen.push(key);
    steps.push({ key, to: who.id, task, dependsOn, flagged: dangerousTask(task), allow: raw.allow === true });
  }
  const deps = new Map(steps.map((s) => [s.key, s.dependsOn]));
  const color = {};
  const cycle = (key) => {
    if (color[key] === 1) return true;
    if (color[key] === 2) return false;
    color[key] = 1;
    for (const dep of deps.get(key) || []) if (cycle(dep)) return true;
    color[key] = 2;
    return false;
  };
  for (const step of steps) if (cycle(step.key)) return { error: 'The plan has a cycle.' };
  return { summary, steps };
}

function claudeResetIso(message) {
  const m = String(message || '').match(/until\s+(.+)$/i);
  if (!m) return '';
  const t = Date.parse(m[1].replace(/\b(\d+)\s*([AP])M\b/, '$1 $2M'));
  if (Number.isNaN(t)) return '';
  return new Date(t).toISOString();
}

module.exports = {
  MEMORY_CAP, NOTE_CAP, NOTES_PER_QUEST, HOP_CAP, HANDOFFS_PER_PARENT, LOOP_WINDOW_MS, HOUR_MS,
  MEMORY_INSTRUCTIONS,
  shanghaiDay, redact, parseReply, memoryWindow, resolveAdventurer, dangerousTask, handoffCheck,
  limitDecision, validatePlan, claudeResetIso, normTask, numberOrNull,
};

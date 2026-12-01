#!/usr/bin/env node
// Memory, handoffs, and limits against a stubbed hall. No real webhook, Gemini, or Claude.
//   node --test --test-concurrency=1 tools/test-hall-stage2.js
'use strict';
const assert = require('node:assert/strict');
const http = require('http');
const { spawn } = require('node:child_process');
const { after, before, describe, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-stage2-'));
let stub, hall, port;
const hooks = [];
const reply = [
  'The prices look steady.',
  'REMEMBER: PHP totals should include the store fee. sk-live-abcDEF123456',
  'GUILD-REMEMBER: Matthew wants prices in PHP.',
  'HANDOFF: Sunny :: Summarize the price note.',
  'That is the whole answer.',
].join('\n');

function req(method, pathname, body) {
  const data = body == null ? null : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const r = http.request({
      hostname: '127.0.0.1', port, path: pathname, method,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = {};
        try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
        resolve({ status: res.statusCode, json });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}
async function waitQuest(id, pred) {
  for (let i = 0; i < 40; i++) {
    const list = (await req('GET', '/api/quests?limit=50')).json.quests || [];
    const q = list.find((x) => x.id === id);
    if (q && pred(q)) return q;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('quest ' + id + ' did not reach the expected state');
}

describe('hall stage 2', { concurrency: 1 }, () => {
  before(async () => {
    fs.writeFileSync(path.join(dataDir, 'stub-reply.txt'), reply);
    stub = http.createServer((rq, rs) => {
      const chunks = [];
      rq.on('data', (c) => chunks.push(c));
      rq.on('end', () => {
        try { hooks.push(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { hooks.push({}); }
        rs.writeHead(200); rs.end('ok');
      });
    });
    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    port = 21000 + Math.floor(Math.random() * 2000);
    hall = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: {
        ...process.env, HOST: '127.0.0.1', PORT: String(port), GUILD_HALL_DATA: dataDir,
        GUILD_HALL_WEBHOOK_URL: `http://127.0.0.1:${stub.address().port}/hook`,
        GUILD_HALL_WEBHOOK_KEY: 'test-key', GUILD_HALL_WEBHOOK_DRYRUN: '',
        GUILD_HALL_STUB_ENGINES: '1', GEMINI_API_KEY: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 8000);
      hall.stdout.on('data', (buf) => { if (String(buf).includes('listening')) { clearTimeout(timer); resolve(); } });
      hall.stderr.on('data', () => {});
      hall.on('exit', (code) => reject(new Error('server exited ' + code)));
    });
  });
  after(() => { if (hall) hall.kill('SIGTERM'); if (stub) stub.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

  test('Gemini saves redacted memory, strips the lines, and hands the work on', async () => {
    hooks.length = 0;
    const made = await req('POST', '/api/quest', { bot: 'gemini', task: 'Compare the shop prices.' });
    assert.equal(made.status, 201);
    const done = await waitQuest(made.json.quest.id, (q) => q.status === 'Done');
    const result = await req('GET', '/api/results/' + done.id);
    assert.equal(result.json.markdown.includes('REMEMBER'), false);
    assert.equal(result.json.markdown.includes('HANDOFF'), false);
    assert.equal(result.json.markdown.includes('sk-live'), false);
    assert.match(result.json.markdown, /prices look steady/);
    const self = fs.readFileSync(path.join(dataDir, 'memory', 'adventurers', 'gemini.md'), 'utf8');
    const guild = fs.readFileSync(path.join(dataDir, 'memory', 'guild.md'), 'utf8');
    assert.match(self, /store fee/);
    assert.equal(self.includes('sk-live'), false);
    assert.match(self, /\[redacted\]/);
    assert.match(guild, /prices in PHP/);
    const kids = (await req('GET', '/api/quests?limit=20')).json.quests.filter((q) => q.parentId === done.id);
    assert.equal(kids.length, 1);
    assert.equal(kids[0].bot, 'sunny');
    assert.equal(kids[0].from, 'gemini');
    assert.equal(kids[0].hop, 1);
    assert.equal(kids[0].task, 'Summarize the price note.');
    const sunnyHook = hooks.find((h) => h.action === 'quest' && h.bot === 'sunny');
    assert.ok(sunnyHook);
    assert.equal(typeof sunnyHook.memory, 'string');
    assert.match(sunnyHook.memory, /prices in PHP/);
    const book = await req('GET', '/api/memory');
    assert.ok(book.json.adventurers.some((a) => a.id === 'gemini' && /store fee/.test(a.content)));
    assert.match(book.json.guild.content, /prices in PHP/);
  });

  test('loopback memory notes redact secrets, and a bad scope is refused', async () => {
    const saved = await req('POST', '/api/memory/eva', { note: 'password: hunter2secret', scope: 'self' });
    assert.equal(saved.status, 200);
    assert.equal(saved.json.scope, 'self');
    assert.equal(saved.json.note.includes('hunter2secret'), false);
    assert.match(saved.json.note, /\[redacted\]/);
    const guild = await req('POST', '/api/memory/eva', { note: 'The guild keeps PHP totals.', scope: 'guild' });
    assert.equal(guild.status, 200);
    assert.match(fs.readFileSync(path.join(dataDir, 'memory', 'guild.md'), 'utf8'), /PHP totals/);
    const bad = await req('POST', '/api/memory/eva', { note: 'nope', scope: 'world' });
    assert.equal(bad.status, 400);
    const missing = await req('POST', '/api/memory/not-a-bot', { note: 'hi', scope: 'self' });
    assert.equal(missing.status, 404);
  });

  test('handoff validation holds a send, and rejects Researchy-only and a closed door', async () => {
    const parent = (await req('GET', '/api/quests?limit=20')).json.quests.find((q) => q.bot === 'gemini' && q.status === 'Done');
    const danger = await req('POST', '/api/handoff', { fromQuestId: parent.id, to: 'mo', task: 'Please send the receipt to the shop.' });
    assert.equal(danger.status, 201);
    assert.equal(danger.json.held, true);
    assert.match(danger.json.quest.question.text, /send, post, buy, or delete/);
    assert.equal(hooks.some((h) => h.task === 'Please send the receipt to the shop.'), false);
    const unknown = await req('POST', '/api/handoff', { fromQuestId: parent.id, to: 'Researchy-only', task: 'Check the claim.' });
    assert.equal(unknown.status, 400);
    const closed = await req('POST', '/api/limits', { receive: { researchy: false } });
    assert.equal(closed.status, 200);
    const refused = await req('POST', '/api/handoff', { fromQuestId: parent.id, to: 'Researchy', task: 'Check one fact.' });
    assert.equal(refused.status, 400);
    await req('POST', '/api/limits', { receive: { researchy: true } });
  });

  test('a daily cap holds a quest until Matthew releases it', async () => {
    const set = await req('POST', '/api/limits', { dailyQuests: { gemini: 1 } });
    assert.equal(set.status, 200);
    const held = await req('POST', '/api/quest', { bot: 'gemini', task: 'Read one more chart.' });
    assert.equal(held.status, 201);
    assert.equal(held.json.held, true);
    assert.equal(held.json.quest.status, 'Queued');
    assert.equal(held.json.quest.holdReason, 'held: limit reached');
    const released = await req('POST', '/api/quest/' + held.json.quest.id + '/release', {});
    assert.equal(released.status, 201);
    const done = await waitQuest(held.json.quest.id, (q) => q.status === 'Done' || q.status === 'Working');
    assert.equal(done.holdReason || null, null);
    await req('POST', '/api/limits', { dailyQuests: { gemini: '' } });
  });

  test('the same task three times in a row is held as a question', async () => {
    const task = 'Check the lantern.';
    const first = await req('POST', '/api/quest', { bot: 'pixie', task });
    assert.equal(first.json.held, undefined);
    const second = await req('POST', '/api/quest', { bot: 'pixie', task });
    assert.equal(second.json.quest.status, 'Queued');
    assert.equal(second.json.held, undefined);
    const third = await req('POST', '/api/quest', { bot: 'pixie', task });
    assert.equal(third.json.held, true);
    assert.match(third.json.quest.question.text, /30 minutes/);
    assert.equal(hooks.filter((h) => h.action === 'quest' && h.task === task).length, 1);
  });

  test('a Claude limit message is stored without the raw reply', async () => {
    fs.writeFileSync(path.join(dataDir, 'stub-reply.txt'), "You've hit your weekly limit. It resets December 7, 2026 9:00 AM");
    const made = await req('POST', '/api/quest', { bot: 'claude', task: 'Open the archive.' });
    assert.equal(made.status, 201);
    const failed = await waitQuest(made.json.quest.id, (q) => q.status === 'Failed');
    assert.match(failed.error, /weekly limit/i);
    assert.equal(/session|sk-|account/i.test(failed.error), false);
    const usage = await req('GET', '/api/usage');
    assert.ok(usage.json.engines.claude.quests >= 1);
    assert.match(usage.json.engines.claude.limitMessage, /weekly limit/i);
    const resetDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(usage.json.engines.claude.resetAt));
    assert.equal(resetDay, '2026-12-07');
    assert.equal(JSON.stringify(usage.json).includes('sk-'), false);
  });
});

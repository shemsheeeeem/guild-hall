#!/usr/bin/env node
// Queue, needs-you dismiss, and schedules. Stub webhook. No real network.
//   node --test --test-concurrency=1 tools/test-hall-desk.js
'use strict';
const assert = require('node:assert/strict');
const http = require('http');
const { spawn } = require('node:child_process');
const { after, before, describe, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-desk-'));
let stub, hall, port;
const hooks = [];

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
const quests = async (bot) => (await req('GET', '/api/quests?limit=50' + (bot ? '&bot=' + bot : ''))).json.quests;

describe('hall desk', { concurrency: 1 }, () => {
  before(async () => {
    stub = http.createServer((rq, rs) => {
      const chunks = [];
      rq.on('data', (c) => chunks.push(c));
      rq.on('end', () => {
        try { hooks.push(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { hooks.push({}); }
        rs.writeHead(200); rs.end('ok');
      });
    });
    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    port = 19000 + Math.floor(Math.random() * 2000);
    hall = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: {
        ...process.env, HOST: '127.0.0.1', PORT: String(port), GUILD_HALL_DATA: dataDir,
        GUILD_HALL_WEBHOOK_URL: `http://127.0.0.1:${stub.address().port}/hook`,
        GUILD_HALL_WEBHOOK_KEY: 'test-key', GUILD_HALL_WEBHOOK_DRYRUN: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 8000);
      hall.stdout.on('data', (buf) => { if (String(buf).includes('listening')) { clearTimeout(timer); resolve(); } });
      hall.on('exit', (code) => reject(new Error('server exited ' + code)));
    });
  });
  after(() => { if (hall) hall.kill('SIGTERM'); if (stub) stub.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

  test('a busy adventurer queues the next quest, then Idle starts it', async () => {
    hooks.length = 0;
    const first = await req('POST', '/api/quest', { bot: 'eva', task: 'First errand.' });
    assert.equal(first.status, 201);
    assert.equal(first.json.queued, undefined);
    assert.equal(hooks.filter((h) => h.action === 'quest').length, 1);
    const second = await req('POST', '/api/quest', { bot: 'eva', task: 'Second errand.' });
    assert.equal(second.status, 201);
    assert.equal(second.json.queued, true);
    assert.equal(second.json.quest.status, 'Queued');
    assert.equal(second.json.quest.queuePos, 1);
    assert.equal(hooks.filter((h) => h.action === 'quest').length, 1);
    const third = await req('POST', '/api/quest', { bot: 'eva', task: 'Third errand.' });
    assert.equal(third.json.quest.queuePos, 2);
    const front = await req('POST', '/api/quest/' + third.json.quest.id + '/front', {});
    assert.equal(front.status, 200);
    const cancel = await req('POST', '/api/quest/' + second.json.quest.id + '/cancel', {});
    assert.equal(cancel.status, 200);
    assert.equal(cancel.json.quest.status, 'Cancelled');
    const before = hooks.filter((h) => h.action === 'quest').length;
    const idle = await req('POST', '/api/status', { bot: 'eva', status: 'Idle', questId: first.json.quest.id });
    assert.equal(idle.status, 200);
    assert.equal(hooks.filter((h) => h.action === 'quest').length, before + 1);
    const left = (await quests('eva')).filter((q) => q.status === 'Queued');
    assert.equal(left.length, 0);
    const started = (await quests('eva')).find((q) => q.task === 'Third errand.');
    assert.equal(started.status, 'Working');
  });

  test('Needs-you dismiss posts the dismissed answer and leaves the question closed', async () => {
    hooks.length = 0;
    const quest = (await req('POST', '/api/quest', { bot: 'sunny', task: 'Check a price.' })).json.quest;
    await req('POST', '/api/status', { bot: 'sunny', status: 'Idle' });
    const asked = await req('POST', '/api/status', {
      bot: 'sunny', status: 'Question', questId: quest.id,
      question: 'Which region?', options: ['US stores', 'Philippines'],
    });
    assert.equal(asked.status, 200);
    const board = (await quests(null)).filter((q) => q.question && q.question.text && !q.question.answer);
    assert.ok(board.some((q) => q.id === quest.id));
    const dismissed = await req('POST', '/api/quest/' + quest.id + '/dismiss', {});
    assert.equal(dismissed.status, 200, JSON.stringify(dismissed.json));
    const body = hooks.filter((h) => h.action === 'answer').pop();
    assert.equal(body.answer, '(dismissed by Matthew: no answer)');
    assert.equal(body.dismissed, true);
    assert.equal(body.question, 'Which region?');
    assert.equal(body.task, 'Check a price.');
    const after = (await quests('sunny')).find((q) => q.id === quest.id);
    assert.equal(after.question.dismissed, true);
    assert.equal(after.question.answer, '(dismissed by Matthew: no answer)');
    assert.equal((await quests(null)).filter((q) => q.id === quest.id && q.question && !q.question.answer).length, 0);
  });

  test('schedules persist, run through the queue, and refuse a second copy while queued', async () => {
    const created = await req('POST', '/api/schedules', { bot: 'mo', task: 'Monday research sweep.', freq: 'daily', time: '09:00' });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const id = created.json.schedule.id;
    assert.ok(created.json.schedule.nextRunAt);
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'schedules.json'), 'utf8'));
    assert.equal(saved.schedules[0].id, id);
    const ran = await req('POST', '/api/schedules/' + id + '/run', {});
    assert.equal(ran.status, 201, JSON.stringify(ran.json));
    assert.equal(ran.json.quest.scheduleId, id);
    const again = await req('POST', '/api/schedules/' + id + '/run', {});
    // The first run started immediately (Mo was idle), so a second run now is allowed
    // only if that quest is not still queued. It should start or queue, not 409, unless queued.
    if (ran.json.quest.status === 'Queued') assert.equal(again.status, 409);
    else assert.notEqual(again.status, 409);
    const off = await req('POST', '/api/schedules/' + id, { enabled: false });
    assert.equal(off.status, 200);
    assert.equal(off.json.schedule.enabled, false);
    const bad = await req('POST', '/api/schedules', { bot: 'mo', task: 'Too soon.', freq: 'interval', everyHours: 0 });
    assert.equal(bad.status, 400);
  });
});

#!/usr/bin/env node
// Quest clarifying questions. Stub webhook, temp data, no real network.
//   node --test tools/test-quest-questions.js
'use strict';
const assert = require('node:assert/strict');
const http = require('http');
const { spawn } = require('node:child_process');
const { after, before, describe, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-questions-'));
let stub, hall, port, failAnswers = false;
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

describe('quest questions', { concurrency: 1 }, () => {
before(async () => {
  stub = http.createServer((rq, rs) => {
    const chunks = [];
    rq.on('data', (c) => chunks.push(c));
    rq.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let body = {};
      try { body = JSON.parse(text || '{}'); } catch { body = { raw: text }; }
      hooks.push(body);
      if (failAnswers && body.action === 'answer') { rs.writeHead(500); rs.end('no'); return; }
      rs.writeHead(200); rs.end('ok');
    });
  });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const stubPort = stub.address().port;
  port = 18000 + Math.floor(Math.random() * 2000);
  hall = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      GUILD_HALL_DATA: dataDir,
      GUILD_HALL_WEBHOOK_URL: `http://127.0.0.1:${stubPort}/hook`,
      GUILD_HALL_WEBHOOK_KEY: 'test-key',
      GUILD_HALL_WEBHOOK_DRYRUN: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 8000);
    hall.stdout.on('data', (buf) => { if (String(buf).includes('listening')) { clearTimeout(timer); resolve(); } });
    hall.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
});

after(() => {
  if (hall) hall.kill('SIGTERM');
  if (stub) stub.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function makeQuest(bot, task) {
  const res = await req('POST', '/api/quest', { bot, task });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  return res.json.quest;
}

test('Question status stores the question and waits for an answer', async () => {
  const quest = await makeQuest('eva', 'Compare store prices for the new shipment.');
  const asked = await req('POST', '/api/status', {
    bot: 'eva', status: 'Question', questId: quest.id,
    question: 'Which region\'s stores should I check prices in?',
    options: ['US stores', 'Philippines', 'China', 'Something else'],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  assert.equal(asked.json.quest.question.text, 'Which region\'s stores should I check prices in?');
  assert.deepEqual(asked.json.quest.question.options, ['US stores', 'Philippines', 'China', 'Something else']);
  assert.equal(asked.json.state.bots.eva.status, 'Question');
  const listed = await req('GET', '/api/quests?limit=20&bot=eva');
  const found = listed.json.quests.find((q) => q.id === quest.id);
  assert.equal(found.question.text, 'Which region\'s stores should I check prices in?');
  assert.equal(found.status, 'Working');
});

test('question text is stored as text, including characters that would be HTML', async () => {
  const quest = await makeQuest('researchy', 'Read the note.');
  const nasty = '<script>alert(1)</script> & "quotes"';
  const asked = await req('POST', '/api/status', { bot: 'researchy', status: 'Question', questId: quest.id, question: nasty });
  assert.equal(asked.status, 200);
  assert.equal(asked.json.quest.question.text, nasty);
});

test('question validation', async () => {
  const quest = await makeQuest('ghlie', 'Check a form.');
  const cases = [
    [{ bot: 'ghlie', status: 'Question', questId: quest.id }, 400],
    [{ bot: 'ghlie', status: 'Question', questId: quest.id, question: '' }, 400],
    [{ bot: 'ghlie', status: 'Question', questId: quest.id, question: 'x'.repeat(501) }, 400],
    [{ bot: 'ghlie', status: 'Question', question: 'Where?' }, 400],
    [{ bot: 'ghlie', status: 'Question', questId: quest.id, question: 'Where?', options: 'US' }, 400],
    [{ bot: 'ghlie', status: 'Question', questId: quest.id, question: 'Where?', options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }, 400],
    [{ bot: 'ghlie', status: 'Question', questId: quest.id, question: 'Where?', options: ['x'.repeat(121)] }, 400],
    [{ bot: 'ghlie', status: 'Question', questId: quest.id, question: 'Where?', options: [1] }, 400],
    [{ bot: 'nobody', status: 'Question', questId: quest.id, question: 'Where?' }, 400],
    [{ bot: 'ghlie', status: 'Question', questId: 'missing-quest', question: 'Where?' }, 404],
  ];
  for (const [body, code] of cases) {
    const res = await req('POST', '/api/status', body);
    assert.equal(res.status, code, JSON.stringify(body) + ' -> ' + JSON.stringify(res.json));
  }
});

test('Working, Done, Idle, and Error still update, and Working or Done clears the question', async () => {
  const quest = await makeQuest('emmie', 'Write the note.');
  const asked = await req('POST', '/api/status', { bot: 'emmie', status: 'Question', questId: quest.id, question: 'Which tone?', options: ['Warm', 'Formal'] });
  assert.equal(asked.status, 200);
  const answered = await req('POST', '/api/quest/' + quest.id + '/answer', { answer: 'Warm' });
  assert.equal(answered.status, 200);
  assert.equal(answered.json.quest.question.answer, 'Warm');
  assert.equal(answered.json.quest.status, 'Working');
  assert.equal(answered.json.state.bots.emmie.status, 'Working');
  const again = await req('POST', '/api/status', { bot: 'emmie', status: 'Working', questId: quest.id });
  assert.equal(again.status, 200);
  assert.equal(again.json.quest.question, null);
  assert.equal(again.json.quest.questionHistory.length, 1);
  assert.equal(again.json.quest.questionHistory[0].answer, 'Warm');
  assert.equal(again.json.quest.questionHistory[0].text, 'Which tone?');
  const done = await req('POST', '/api/status', { bot: 'emmie', status: 'Done', questId: quest.id, result: 'Sent.' });
  assert.equal(done.status, 200);
  assert.equal(done.json.quest.status, 'Done');
  assert.equal(done.json.state.bots.emmie.status, 'Done');
  const idle = await req('POST', '/api/status', { bot: 'emmie', status: 'Idle' });
  assert.equal(idle.status, 200);
  assert.equal(idle.json.state.bots.emmie.status, 'Idle');
  const err = await req('POST', '/api/status', { bot: 'webbie', status: 'Error', task: 'broke' });
  assert.equal(err.status, 200);
  assert.equal(err.json.state.bots.webbie.status, 'Error');
});

test('answer endpoint validates and only accepts an open question', async () => {
  const quest = await makeQuest('webbie', 'Fix the page.');
  const early = await req('POST', '/api/quest/' + quest.id + '/answer', { answer: 'Now' });
  assert.equal(early.status, 409);
  await req('POST', '/api/status', { bot: 'webbie', status: 'Question', questId: quest.id, question: 'Which page?' });
  assert.equal((await req('POST', '/api/quest/' + quest.id + '/answer', { answer: '' })).status, 400);
  assert.equal((await req('POST', '/api/quest/' + quest.id + '/answer', { answer: 'x'.repeat(501) })).status, 400);
  assert.equal((await req('POST', '/api/quest/' + quest.id + '/answer', {})).status, 400);
  assert.equal((await req('POST', '/api/quest/does-not-exist/answer', { answer: 'Yes' })).status, 404);
  const ok = await req('POST', '/api/quest/' + quest.id + '/answer', { answer: 'The home page' });
  assert.equal(ok.status, 200);
  const twice = await req('POST', '/api/quest/' + quest.id + '/answer', { answer: 'Again' });
  assert.equal(twice.status, 409);
});

test('answer webhook payload, including agentId when the bot has one', async () => {
  hooks.length = 0;
  const recruited = await req('POST', '/api/recruit', {
    name: 'Tech Source', engine: 'grokbot', mainRole: 'Price checker', shouldDo: 'Compare store prices and ask when the region is unclear.',
  });
  assert.equal(recruited.status, 201, JSON.stringify(recruited.json));
  const id = recruited.json.recruit.id;
  const ready = await req('POST', '/api/status', { bot: id, status: 'Idle', agentId: 'agent-tech-1' });
  assert.equal(ready.status, 200, JSON.stringify(ready.json));
  const quest = await makeQuest(id, 'Compare store prices for the new shipment.');
  const asked = await req('POST', '/api/status', {
    bot: id, status: 'Question', questId: quest.id,
    question: 'Which region\'s stores should I check prices in?',
    options: ['US stores', 'Philippines', 'China', 'Something else'],
  });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  const answered = await req('POST', '/api/quest/' + quest.id + '/answer', { answer: 'US stores' });
  assert.equal(answered.status, 200, JSON.stringify(answered.json));
  assert.equal(answered.json.notified, true);
  const body = hooks.filter((h) => h.action === 'answer').pop();
  assert.ok(body, 'answer webhook was posted');
  assert.equal(body.questId, quest.id);
  assert.equal(body.bot, id);
  assert.equal(body.agentId, 'agent-tech-1');
  assert.equal(body.question, 'Which region\'s stores should I check prices in?');
  assert.equal(body.answer, 'US stores');
  assert.equal(body.task, 'Compare store prices for the new shipment.');
});

test('a failed answer webhook is saved and does not fail the answer', async () => {
  const quest = await makeQuest('sunny', 'Patch the notice.');
  await req('POST', '/api/status', { bot: 'sunny', status: 'Question', questId: quest.id, question: 'Send it today?' });
  failAnswers = true;
  const answered = await req('POST', '/api/quest/' + quest.id + '/answer', { answer: 'Yes, today' });
  failAnswers = false;
  assert.equal(answered.status, 200);
  assert.equal(answered.json.ok, true);
  assert.equal(answered.json.notified, false);
  assert.match(answered.json.answerNotifyError, /webhook/i);
  assert.equal(answered.json.quest.status, 'Working');
  assert.equal(answered.json.quest.question.answer, 'Yes, today');
  assert.match(answered.json.quest.question.answerNotifyError, /webhook/i);
  const pending = fs.readFileSync(path.join(dataDir, 'pending-webhooks.log'), 'utf8');
  assert.match(pending, /Yes, today/);
});
});

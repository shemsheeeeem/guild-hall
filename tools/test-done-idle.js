#!/usr/bin/env node
// A Done adventurer returns to Idle. Quest rows stay Done. Error stays Error.
//   node --test --test-concurrency=1 tools/test-done-idle.js
'use strict';
const assert = require('node:assert/strict');
const http = require('http');
const { spawn } = require('node:child_process');
const { after, before, describe, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function req(port, method, pathname, body) {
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
function startHall(dataDir, extraEnv) {
  const port = 23000 + Math.floor(Math.random() * 2000);
  const hall = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port), GUILD_HALL_DATA: dataDir,
      GUILD_HALL_WEBHOOK_DRYRUN: '1', GUILD_HALL_STUB_ENGINES: '1', GEMINI_API_KEY: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 8000);
    hall.stdout.on('data', (buf) => { if (String(buf).includes('listening')) { clearTimeout(timer); resolve(); } });
    hall.stderr.on('data', () => {});
    hall.on('exit', (code) => reject(new Error('server exited ' + code)));
  });
  return { port, hall, ready };
}
async function botState(port, id) {
  const state = await req(port, 'GET', '/api/state');
  return state.json.bots[id];
}
async function waitFor(fn, ms) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
}

describe('Done returns to Idle', { concurrency: 1 }, () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-idle-'));
  let hall, port;
  before(async () => {
    fs.writeFileSync(path.join(dataDir, 'stub-reply.txt'), 'The stars say yes.');
    const started = startHall(dataDir, { GUILD_HALL_DONE_IDLE_MS: '120' });
    hall = started.hall; port = started.port;
    await started.ready;
  });
  after(() => { if (hall) hall.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

  test('a status Done clears the adventurer after the delay and leaves the quest Done', async () => {
    const made = await req(port, 'POST', '/api/quest', { bot: 'eva', task: 'Ring the bell.' });
    assert.equal(made.status, 201);
    const id = made.json.quest.id;
    const done = await req(port, 'POST', '/api/status', { bot: 'eva', status: 'Done', questId: id, task: 'Ring the bell.', result: 'Rung.' });
    assert.equal(done.status, 200);
    assert.equal(done.json.state.bots.eva.status, 'Done');
    assert.equal(await waitFor(async () => (await botState(port, 'eva')).status === 'Idle', 1000), true);
    const after = await botState(port, 'eva');
    assert.equal(after.status, 'Idle');
    assert.equal(after.task, '');
    const quests = (await req(port, 'GET', '/api/quests?limit=10')).json.quests;
    assert.equal(quests.find((q) => q.id === id).status, 'Done');
  });

  test('a newer status cancels the Done timer', async () => {
    await req(port, 'POST', '/api/status', { bot: 'sunny', status: 'Done', task: 'Fold the map.' });
    await req(port, 'POST', '/api/status', { bot: 'sunny', status: 'Working', task: 'Still folding.' });
    await new Promise((r) => setTimeout(r, 250));
    const sunny = await botState(port, 'sunny');
    assert.equal(sunny.status, 'Working');
    assert.equal(sunny.task, 'Still folding.');
  });

  test('Error is left alone', async () => {
    await req(port, 'POST', '/api/status', { bot: 'mo', status: 'Error', task: 'The ink spilled.' });
    await new Promise((r) => setTimeout(r, 250));
    const mo = await botState(port, 'mo');
    assert.equal(mo.status, 'Error');
    assert.equal(mo.task, 'The ink spilled.');
  });

  test('a Gemini completion also returns to Idle', async () => {
    const made = await req(port, 'POST', '/api/quest', { bot: 'gemini', task: 'Read the stars.' });
    assert.equal(made.status, 201);
    assert.equal(await waitFor(async () => (await botState(port, 'gemini')).status === 'Done', 1000), true);
    assert.equal(await waitFor(async () => (await botState(port, 'gemini')).status === 'Idle', 1000), true);
    assert.equal((await botState(port, 'gemini')).task, '');
    const quests = (await req(port, 'GET', '/api/quests?limit=10')).json.quests;
    assert.equal(quests.find((q) => q.id === made.json.quest.id).status, 'Done');
  });
});

describe('a Done adventurer is Idle after a restart', { concurrency: 1 }, () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-idle-boot-'));
  let hall, port;
  before(async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify({
      bots: { sunny: { status: 'Done', task: 'Hold this', updated: '2026-06-01T00:00:00.000Z' } },
    }));
    fs.writeFileSync(path.join(dataDir, 'quests.log'), JSON.stringify({
      id: 'boot-quest', bot: 'sunny', task: 'Hold this', ts: '2026-06-01T00:00:00.000Z', status: 'Done', engine: 'grokbot',
    }) + '\n');
    const started = startHall(dataDir, { GUILD_HALL_DONE_IDLE_MS: '5000' });
    hall = started.hall; port = started.port;
    await started.ready;
  });
  after(() => { if (hall) hall.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

  test('startup sets a leftover Done adventurer to Idle without rewriting the quest', async () => {
    const sunny = await botState(port, 'sunny');
    assert.equal(sunny.status, 'Idle');
    assert.equal(sunny.task, '');
    const quests = (await req(port, 'GET', '/api/quests?limit=10')).json.quests;
    assert.equal(quests.find((q) => q.id === 'boot-quest').status, 'Done');
    assert.equal(quests.find((q) => q.id === 'boot-quest').task, 'Hold this');
  });
});

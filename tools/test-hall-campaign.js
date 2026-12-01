#!/usr/bin/env node
// Guild Master campaigns. Stub webhook and Gemini. No real network.
//   node --test --test-concurrency=1 tools/test-hall-campaign.js
'use strict';
const assert = require('node:assert/strict');
const http = require('http');
const { spawn } = require('node:child_process');
const { after, before, describe, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-camp-'));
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
const quests = async () => (await req('GET', '/api/quests?limit=80')).json.quests || [];
const kidsOf = async (id) => (await quests()).filter((q) => q.campaignId === id);

describe('guild master campaigns', { concurrency: 1 }, () => {
  before(async () => {
    fs.writeFileSync(path.join(dataDir, 'stub-reply.txt'), 'not used yet');
    stub = http.createServer((rq, rs) => {
      const chunks = [];
      rq.on('data', (c) => chunks.push(c));
      rq.on('end', () => {
        try { hooks.push(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { hooks.push({}); }
        rs.writeHead(200); rs.end('ok');
      });
    });
    await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
    port = 22000 + Math.floor(Math.random() * 2000);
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

  test('approval starts ready steps, holds the rest, then rolls the report up', async () => {
    hooks.length = 0;
    const made = await req('POST', '/api/campaign', { request: 'Compare the shop prices and write the note.' });
    assert.equal(made.status, 201);
    assert.equal(made.json.campaign.status, 'Planning');
    const planHook = hooks.find((h) => h.action === 'plan');
    assert.ok(planHook);
    assert.equal(planHook.campaignId, made.json.campaign.id);
    assert.equal(planHook.request, 'Compare the shop prices and write the note.');
    assert.ok(planHook.roster.some((a) => a.id === 'researchy' && a.mainRole === 'Research desk'));
    assert.ok(planHook.roster.every((a) => a.id && a.name && a.engine && 'queue' in a && a.status));
    const id = made.json.campaign.id;
    const planned = await req('POST', '/api/campaign/' + id + '/plan', {
      summary: 'Prices, then the note.',
      steps: [
        { key: 's0', to: 'Sunny', task: 'Compare the shop prices.', dependsOn: [] },
        { key: 's1', to: 'emmie', task: 'Write the price note.', dependsOn: ['s0'] },
      ],
    });
    assert.equal(planned.status, 200);
    assert.equal(planned.json.campaign.status, 'Planning');
    assert.equal((await kidsOf(id)).length, 0);
    const approved = await req('POST', '/api/campaign/' + id + '/approve', { summary: 'Prices, then the note.', steps: planned.json.campaign.plan.steps });
    assert.equal(approved.status, 200);
    let kids = await kidsOf(id);
    const first = kids.find((q) => q.stepKey === 's0');
    const second = kids.find((q) => q.stepKey === 's1');
    assert.equal(first.campaignId, id);
    assert.equal(first.parentId, id);
    assert.notEqual(first.status, 'Blocked');
    assert.equal(second.status, 'Blocked');
    assert.equal(hooks.filter((h) => h.action === 'quest' && h.task === 'Compare the shop prices.').length, 1);
    assert.equal(hooks.some((h) => h.action === 'quest' && h.task === 'Write the price note.'), false);
    const done = await req('POST', '/api/status', { bot: 'sunny', status: 'Done', questId: first.id, result: 'The total is PHP 1000. https://shop.example/board' });
    assert.equal(done.status, 200);
    kids = await kidsOf(id);
    const note = kids.find((q) => q.stepKey === 's1');
    assert.notEqual(note.status, 'Blocked');
    assert.match(note.task, /PHP 1000/);
    assert.match(note.task, /https:\/\/shop\.example\/board/);
    const emmie = kids.find((q) => q.stepKey === 's1');
    await req('POST', '/api/status', { bot: 'emmie', status: 'Done', questId: emmie.id, result: 'Note drafted.' });
    const campaign = (await quests()).find((q) => q.id === id);
    assert.equal(campaign.status, 'Done');
    assert.equal(campaign.report.length, 2);
    const finished = hooks.filter((h) => h.action === 'campaign-done' && h.campaignId === id);
    assert.equal(finished.length, 1);
    assert.equal(finished[0].request, 'Compare the shop prices and write the note.');
    assert.equal(finished[0].steps.length, 2);
    assert.equal(finished[0].steps[0].status, 'Done');
    assert.match(finished[0].steps[0].result, /https:\/\/shop\.example\/board/);
    assert.equal(finished[0].steps[1].name, 'Emmie');
  });

  test('cancel drops queued and blocked steps and leaves a running one', async () => {
    const made = await req('POST', '/api/campaign', { request: 'Two steps, then stop.' });
    const id = made.json.campaign.id;
    await req('POST', '/api/campaign/' + id + '/plan', {
      summary: 'Stop midway.',
      steps: [
        { key: 's0', to: 'webbie', task: 'Sketch the page.' },
        { key: 's1', to: 'mo', task: 'Animate the sketch.', dependsOn: ['s0'] },
      ],
    });
    await req('POST', '/api/campaign/' + id + '/approve', {});
    const before = await kidsOf(id);
    assert.equal(before.find((q) => q.stepKey === 's1').status, 'Blocked');
    assert.notEqual(before.find((q) => q.stepKey === 's0').status, 'Blocked');
    const cancelled = await req('POST', '/api/campaign/' + id + '/cancel');
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.campaign.status, 'Cancelled');
    const after = await kidsOf(id);
    assert.equal(after.find((q) => q.stepKey === 's1').status, 'Cancelled');
    assert.notEqual(after.find((q) => q.stepKey === 's0').status, 'Cancelled');
  });

  test('a failed step can be retried, and the campaign reports again', async () => {
    hooks.length = 0;
    const made = await req('POST', '/api/campaign', { request: 'One drawing.' });
    const id = made.json.campaign.id;
    await req('POST', '/api/campaign/' + id + '/plan', { summary: 'Draw it.', steps: [{ key: 's0', to: 'pixie', task: 'Draw the shop front.' }] });
    await req('POST', '/api/campaign/' + id + '/approve', {});
    const step = (await kidsOf(id))[0];
    await req('POST', '/api/status', { bot: 'pixie', status: 'Error', questId: step.id, error: 'The brush broke.' });
    let campaign = (await quests()).find((q) => q.id === id);
    assert.equal(campaign.status, 'Done');
    assert.equal(campaign.report[0].status, 'Error');
    const again = await req('POST', '/api/campaign/' + id + '/retry', { stepKey: 's0', to: 'Sunny' });
    assert.equal(again.status, 201);
    const moved = (await kidsOf(id)).find((q) => q.stepKey === 's0');
    assert.equal(moved.bot, 'sunny');
    assert.notEqual(moved.status, 'Failed');
    await req('POST', '/api/status', { bot: 'sunny', status: 'Done', questId: moved.id, result: 'Drawn.' });
    campaign = (await quests()).find((q) => q.id === id);
    assert.equal(campaign.status, 'Done');
    assert.equal(hooks.filter((h) => h.action === 'campaign-done' && h.campaignId === id).length, 2);
  });

  test('Gemini bad JSON is rejected and saves nothing', async () => {
    fs.writeFileSync(path.join(dataDir, 'stub-reply.txt'), 'I think we should just chat.');
    const made = await req('POST', '/api/campaign', { request: 'Plan this with Gemini.' });
    const id = made.json.campaign.id;
    const bad = await req('POST', '/api/campaign/' + id + '/gemini');
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /Nothing was saved/);
    assert.equal((await quests()).find((q) => q.id === id).plan, null);
    fs.writeFileSync(path.join(dataDir, 'stub-reply.txt'), JSON.stringify({
      summary: 'Ask Sunny.',
      steps: [{ key: 's0', to: 'Sunny', task: 'Count the crates.', dependsOn: [] }],
    }));
    const good = await req('POST', '/api/campaign/' + id + '/gemini');
    assert.equal(good.status, 200);
    assert.equal(good.json.campaign.plan.steps[0].to, 'sunny');
    await req('POST', '/api/campaign/' + id + '/cancel');
  });

  test('a flagged step needs a tick, and a child still counts toward a limit', async () => {
    const made = await req('POST', '/api/campaign', { request: 'Send something carefully.' });
    const id = made.json.campaign.id;
    const planned = await req('POST', '/api/campaign/' + id + '/plan', {
      summary: 'Careful send.',
      steps: [{ key: 's0', to: 'ghlie', task: 'Please send the receipt.' }],
    });
    assert.equal(planned.json.campaign.plan.steps[0].flagged, true);
    const blocked = await req('POST', '/api/campaign/' + id + '/approve', { steps: planned.json.campaign.plan.steps });
    assert.equal(blocked.status, 400);
    assert.equal((await kidsOf(id)).length, 0);
    const allowed = await req('POST', '/api/campaign/' + id + '/approve', { steps: [{ ...planned.json.campaign.plan.steps[0], allow: true }] });
    assert.equal(allowed.status, 200);
    assert.equal((await kidsOf(id)).length, 1);
    await req('POST', '/api/campaign/' + id + '/cancel');
    await req('POST', '/api/limits', { perHour: 0 });
    const heldCamp = await req('POST', '/api/campaign', { request: 'One more errand.' });
    const hid = heldCamp.json.campaign.id;
    await req('POST', '/api/campaign/' + hid + '/plan', { summary: 'Held.', steps: [{ key: 's0', to: 'mo', task: 'File the note.' }] });
    const ran = await req('POST', '/api/campaign/' + hid + '/approve', {});
    assert.equal(ran.status, 200);
    const child = (await kidsOf(hid))[0];
    assert.equal(child.holdReason, 'held: limit reached');
    assert.equal(child.status, 'Queued');
    await req('POST', '/api/limits', { perHour: 10 });
    await req('POST', '/api/campaign/' + hid + '/cancel');
  });

  test('a fourth campaign is refused', async () => {
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const made = await req('POST', '/api/campaign', { request: 'Campaign ' + i });
      assert.equal(made.status, 201);
      ids.push(made.json.campaign.id);
    }
    const extra = await req('POST', '/api/campaign', { request: 'Campaign too many' });
    assert.equal(extra.status, 409);
    for (const id of ids) await req('POST', '/api/campaign/' + id + '/cancel');
  });
});

#!/usr/bin/env node
// Password gate: off by default, on when GUILD_HALL_PASSWORD is set.
// A tunnel on localhost must not count as loopback. Login failures are throttled.
//   node --test --test-concurrency=1 tools/test-hall-auth.js
'use strict';
const assert = require('node:assert/strict');
const http = require('http');
const { spawn } = require('node:child_process');
const { after, describe, test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Auth = require('../lib/auth');
const Urls = require('../desktop/url-config');

function req(port, method, pathname, { body, headers, raw } = {}) {
  const data = raw != null ? raw : (body == null ? null : JSON.stringify(body));
  const hdrs = Object.assign({}, headers || {});
  if (data != null && !hdrs['Content-Type'] && !hdrs['content-type']) hdrs['Content-Type'] = 'application/json';
  if (data != null) hdrs['Content-Length'] = Buffer.byteLength(data);
  return new Promise((resolve, reject) => {
    const r = http.request({ hostname: '127.0.0.1', port, path: pathname, method, headers: hdrs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch { json = null; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    r.on('error', reject);
    if (data != null) r.write(data);
    r.end();
  });
}
function startHall(dataDir, extraEnv) {
  const port = 25000 + Math.floor(Math.random() * 2000);
  const hall = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env, HOST: '127.0.0.1', PORT: String(port), GUILD_HALL_DATA: dataDir,
      GUILD_HALL_WEBHOOK_DRYRUN: '1', GUILD_HALL_STUB_ENGINES: '1', GEMINI_API_KEY: '',
      GUILD_HALL_WEBHOOK_KEY: 'test-key',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  hall.stdout.on('data', (b) => { logs += b; });
  hall.stderr.on('data', (b) => { logs += b; });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start\n' + logs)), 8000);
    hall.stdout.on('data', (buf) => { if (String(buf).includes('listening')) { clearTimeout(timer); resolve(); } });
    hall.on('exit', (code) => reject(new Error('server exited ' + code + '\n' + logs)));
  });
  return { port, hall, ready, logs: () => logs };
}

describe('auth helpers', () => {
  test('proxy headers stop a loopback socket counting as local', () => {
    const local = { socket: { remoteAddress: '127.0.0.1' }, headers: {} };
    assert.equal(Auth.directLoopback(local), true);
    assert.equal(Auth.trustedClient(local), true);
    const tunnel = { socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '203.0.113.9', origin: 'http://127.0.0.1' } };
    assert.equal(Auth.directLoopback(tunnel), false);
    assert.equal(Auth.trustedClient(tunnel), false);
    const cf = { socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { 'cf-connecting-ip': '203.0.113.8' } };
    assert.equal(Auth.directLoopback(cf), false);
    assert.equal(Auth.clientIp(cf), '203.0.113.8');
    assert.equal(Auth.clientIp({ socket: { remoteAddress: '198.51.100.4' }, headers: { 'x-forwarded-for': '1.2.3.4' } }), '198.51.100.4');
    assert.equal(Auth.passwordsMatch('alpha', 'alpha'), true);
    assert.equal(Auth.passwordsMatch('alpha', 'Alpha'), false);
    assert.equal(Auth.passwordsMatch('short', 'a-much-longer-password'), false);
    const limit = Auth.makeThrottle(5, 15 * 60 * 1000);
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) limit.fail('203.0.113.9', t0 + i);
    assert.equal(limit.limited('203.0.113.9', t0 + 10), true);
    assert.equal(limit.limited('203.0.113.10', t0 + 10), false);
    assert.equal(limit.limited('203.0.113.9', t0 + 15 * 60 * 1000), false);
  });

  test('the desktop address falls through to the placeholder', () => {
    assert.deepEqual(Urls.resolveHallUrls({}), ['https://guild-hall.example']);
    assert.deepEqual(Urls.resolveHallUrls({
      env: 'https://from-env.example',
      exeText: 'https://beside-exe.example',
    }), ['https://from-env.example']);
    assert.deepEqual(Urls.resolveHallUrls({
      exeText: '# note\nhttps://beside-exe.example\n',
      savedText: 'https://saved.example',
    }), ['https://beside-exe.example']);
    assert.deepEqual(Urls.resolveHallUrls({ savedText: 'https://saved.example' }), ['https://saved.example']);
    assert.equal(Urls.hallProbeOk(200), true);
    assert.equal(Urls.hallProbeOk(401), true);
    assert.equal(Urls.hallProbeOk(302, '/login?next=%2F'), true);
    assert.equal(Urls.hallProbeOk(303, 'https://hall.example/login'), true);
    assert.equal(Urls.hallProbeOk(302, 'https://hall.example/elsewhere'), false);
    assert.equal(Urls.hallProbeOk(500), false);
    assert.equal(Urls.hallProbeOk(404), false);
    const rec = Auth.hashPassword('Sword1');
    assert.equal(Auth.verifyPassword('Sword1', rec), true);
    assert.equal(Auth.verifyPassword('sword1', rec), false);
    assert.equal(JSON.stringify(rec).includes('Sword1'), false);
    assert.equal(Auth.MIN_NEW_PASSWORD, 6);
    assert.equal(Auth.verifyPassword('hey', Auth.hashPassword('hey')), true);
  });
});

describe('password off', { concurrency: 1 }, () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-auth-off-'));
  let hall, port;
  after(() => { if (hall) hall.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  test('pages and APIs stay open, and a tunnel header is not loopback', async () => {
    const started = startHall(dataDir, { GUILD_HALL_PASSWORD: '' });
    hall = started.hall; port = started.port;
    await started.ready;
    assert.equal(started.logs().includes(process.env.GUILD_HALL_PASSWORD || '___no_password_to_leak___'), false);
    const home = await req(port, 'GET', '/');
    assert.equal(home.status, 200);
    assert.match(home.text, /Guild Hall/);
    const state = await req(port, 'GET', '/api/state');
    assert.equal(state.status, 200);
    assert.equal(state.json.authRequired, undefined);
    const status = await req(port, 'POST', '/api/status', { body: { bot: 'eva', status: 'Idle' } });
    assert.equal(status.status, 200);
    for (const pathName of ['/api/status', '/api/handoff', '/api/memory/eva', '/api/campaign/abc/plan']) {
      const spoof = await req(port, 'POST', pathName, { body: {}, headers: { 'x-forwarded-for': '203.0.113.50' } });
      assert.equal(spoof.status, 403, pathName);
    }
    const originSpoof = await req(port, 'POST', '/api/status', {
      body: { bot: 'eva', status: 'Idle' },
      headers: { 'x-forwarded-for': '203.0.113.51', origin: 'http://127.0.0.1' },
    });
    assert.equal(originSpoof.status, 403);
  });
});

describe('password on', { concurrency: 1 }, () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-auth-on-'));
  const password = 'test-hall-pass';
  let hall, port;
  after(() => { if (hall) hall.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

  test('remote requests need a session, loopback does not, and the cookie survives a restart', async () => {
    let started = startHall(dataDir, { GUILD_HALL_PASSWORD: password });
    hall = started.hall; port = started.port;
    await started.ready;
    assert.equal(started.logs().includes(password), false);
    const remote = { 'x-forwarded-for': '203.0.113.40' };
    const locked = await req(port, 'GET', '/api/state', { headers: remote });
    assert.equal(locked.status, 401);
    const page = await req(port, 'GET', '/', { headers: remote });
    assert.equal(page.status, 302);
    assert.match(page.headers.location, /^\/login/);
    const script = await req(port, 'GET', '/js/main.js', { headers: remote });
    assert.equal(script.status, 302);
    const login = await req(port, 'GET', '/login', { headers: remote });
    assert.equal(login.status, 200);
    assert.match(login.text, /name="password"/);
    assert.equal(login.text.includes(password), false);
    const font = await req(port, 'GET', '/fonts/PressStart2P-Regular.ttf', { headers: remote });
    assert.equal(font.status, 200);
    const wrong = await req(port, 'POST', '/login', {
      raw: 'password=nope',
      headers: { ...remote, 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers['set-cookie'], undefined);
    const open = await req(port, 'GET', '/api/state');
    assert.equal(open.status, 200);
    assert.equal(open.json.authRequired, true);
    const localStatus = await req(port, 'POST', '/api/status', { body: { bot: 'eva', status: 'Idle' } });
    assert.equal(localStatus.status, 200);
    const keyed = await req(port, 'GET', '/api/state', { headers: { ...remote, authorization: 'Bearer test-key' } });
    assert.equal(keyed.status, 401);
    const good = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(password) + '&next=/',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-forwarded-proto': 'https' },
    });
    assert.equal(good.status, 303);
    const cookie = String(good.headers['set-cookie'] || '');
    assert.match(cookie, /gh_session=[a-f0-9]{64}/);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Secure/i);
    const plain = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(password),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.77' },
    });
    assert.equal(plain.status, 303);
    assert.doesNotMatch(String(plain.headers['set-cookie']), /Secure/i);
    const token = /gh_session=([a-f0-9]{64})/.exec(cookie)[1];
    const authed = await req(port, 'GET', '/api/state', { headers: { ...remote, cookie: 'gh_session=' + token } });
    assert.equal(authed.status, 200);
    const stillLocal = await req(port, 'POST', '/api/campaign/abc/plan', {
      body: {},
      headers: { ...remote, cookie: 'gh_session=' + token },
    });
    assert.equal(stillLocal.status, 403);
    const exited = new Promise((resolve) => hall.once('exit', resolve));
    hall.kill('SIGTERM');
    await exited;
    started = startHall(dataDir, { GUILD_HALL_PASSWORD: password });
    hall = started.hall; port = started.port;
    await started.ready;
    const again = await req(port, 'GET', '/api/state', { headers: { ...remote, cookie: 'gh_session=' + token } });
    assert.equal(again.status, 200);
    const out = await req(port, 'GET', '/logout', { headers: { ...remote, cookie: 'gh_session=' + token } });
    assert.equal(out.status, 303);
    assert.match(String(out.headers['set-cookie']), /Max-Age=0/i);
    const after = await req(port, 'GET', '/api/state', { headers: { ...remote, cookie: 'gh_session=' + token } });
    assert.equal(after.status, 401);
  });

  test('five failures from one address block the next try', async () => {
    const ip = { 'x-forwarded-for': '203.0.113.60' };
    for (let i = 0; i < 5; i++) {
      const fail = await req(port, 'POST', '/login', {
        raw: 'password=wrong',
        headers: { ...ip, 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      assert.equal(fail.status, 401);
    }
    const blocked = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(password),
      headers: { ...ip, 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(blocked.status, 429);
    assert.match(blocked.text, /Too many tries/);
    const other = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(password),
      headers: { 'x-forwarded-for': '203.0.113.61', 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(other.status, 303);
  });
});

function sessionToken(res) {
  const raw = [].concat(res.headers['set-cookie'] || []).join(';');
  const m = /gh_session=([a-f0-9]{64})/.exec(raw);
  return m ? m[1] : '';
}

describe('change password', { concurrency: 1 }, () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-auth-change-'));
  const current = 'Sword1';
  const next = 'Shield';
  let hall, port;
  after(() => { if (hall) hall.kill('SIGTERM'); fs.rmSync(dataDir, { recursive: true, force: true }); });

  test('a short env password is hashed, the file wins later, and a change drops other sessions', async () => {
    let started = startHall(dataDir, { GUILD_HALL_PASSWORD: current });
    hall = started.hall; port = started.port;
    await started.ready;
    assert.equal(started.logs().includes(current), false);
    const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'auth.json'), 'utf8'));
    assert.equal(JSON.stringify(stored).includes(current), false);
    assert.ok(stored.salt && stored.hash);
    const tinyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-auth-tiny-'));
    const tiny = startHall(tinyDir, { GUILD_HALL_PASSWORD: 'hey' });
    await tiny.ready;
    const tinyLogin = await req(tiny.port, 'POST', '/login', {
      raw: 'password=hey',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    assert.equal(tinyLogin.status, 303);
    assert.equal(JSON.parse(fs.readFileSync(path.join(tinyDir, 'auth.json'), 'utf8')).hash.length > 16, true);
    assert.equal(fs.readFileSync(path.join(tinyDir, 'auth.json'), 'utf8').includes('hey'), false);
    tiny.hall.kill('SIGTERM');
    fs.rmSync(tinyDir, { recursive: true, force: true });

    const first = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(current),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    const second = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(current),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    const tokenA = sessionToken(first);
    const tokenB = sessionToken(second);
    assert.ok(tokenA && tokenB && tokenA !== tokenB);
    const remote = { 'x-forwarded-for': '203.0.113.80' };
    const bare = await req(port, 'POST', '/api/password', {
      body: { current, next, confirm: next },
      headers: remote,
    });
    assert.equal(bare.status, 401);
    const localBare = await req(port, 'POST', '/api/password', { body: { current, next, confirm: next } });
    assert.equal(localBare.status, 401);
    const wrong = await req(port, 'POST', '/api/password', {
      body: { current: 'nope', next, confirm: next },
      headers: { cookie: 'gh_session=' + tokenA, 'x-forwarded-for': '203.0.113.81' },
    });
    assert.equal(wrong.status, 401);
    const short = await req(port, 'POST', '/api/password', {
      body: { current, next: 'short', confirm: 'short' },
      headers: { cookie: 'gh_session=' + tokenA },
    });
    assert.equal(short.status, 400);
    const changed = await req(port, 'POST', '/api/password', {
      body: { current, next, confirm: next },
      headers: { cookie: 'gh_session=' + tokenA },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.json.ok, true);
    assert.equal(fs.readFileSync(path.join(dataDir, 'auth.json'), 'utf8').includes(next), false);
    const still = await req(port, 'GET', '/api/state', { headers: { ...remote, cookie: 'gh_session=' + tokenA } });
    assert.equal(still.status, 200);
    const dropped = await req(port, 'GET', '/api/state', { headers: { ...remote, cookie: 'gh_session=' + tokenB } });
    assert.equal(dropped.status, 401);
    const oldLogin = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(current),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.82' },
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(next),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.83' },
    });
    assert.equal(newLogin.status, 303);

    const exited = new Promise((resolve) => hall.once('exit', resolve));
    hall.kill('SIGTERM');
    await exited;
    started = startHall(dataDir, { GUILD_HALL_PASSWORD: 'zzzzzz' });
    hall = started.hall; port = started.port;
    await started.ready;
    assert.equal(started.logs().includes('zzzzzz'), false);
    const overridden = await req(port, 'POST', '/login', {
      raw: 'password=zzzzzz',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.84' },
    });
    assert.equal(overridden.status, 401);
    const kept = await req(port, 'POST', '/login', {
      raw: 'password=' + encodeURIComponent(next),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '203.0.113.85' },
    });
    assert.equal(kept.status, 303);
  });
});

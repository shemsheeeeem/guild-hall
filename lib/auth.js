// Password sessions for the Guild Hall. No I/O. The password is never logged.
'use strict';
const crypto = require('crypto');

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE = 'gh_session';
const THROTTLE_LIMIT = 5;
const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const MIN_NEW_PASSWORD = 6;
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 32;

function headerValue(req, name) {
  if (!req || !req.headers) return '';
  const raw = req.headers[name];
  if (raw == null) return '';
  return String(Array.isArray(raw) ? raw[0] : raw).trim();
}
function hasProxyHeaders(req) {
  return headerValue(req, 'x-forwarded-for') !== '' || headerValue(req, 'cf-connecting-ip') !== '';
}
function directLoopback(req) {
  if (hasProxyHeaders(req)) return false;
  const a = (req && req.socket && req.socket.remoteAddress) || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}
function isTailscaleAddr(addr) {
  const raw = String(addr || '');
  const ip = raw.replace(/^::ffff:/i, '');
  const m = ip.match(/^100\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) { const a = Number(m[1]); return a >= 64 && a <= 127; }
  return /^fd7a:115c:a1e0:/i.test(raw);
}
function trustedClient(req) {
  // A tunnel accepts the public connection and dials this process from localhost,
  // adding X-Forwarded-For or CF-Connecting-IP. That request is remote.
  if (hasProxyHeaders(req)) return false;
  const addr = req && req.socket && req.socket.remoteAddress;
  if (directLoopback(req) || isTailscaleAddr(addr)) return true;
  const probe = headerValue(req, 'origin') || headerValue(req, 'referer');
  if (!probe) return false;
  try {
    const h = new URL(probe, 'http://127.0.0.1').hostname;
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
    if (h.endsWith('.ts.net')) return true;
    return isTailscaleAddr(h);
  } catch { return false; }
}
function clientIp(req) {
  const raw = (req && req.socket && req.socket.remoteAddress) || '';
  const bare = String(raw).replace(/^::ffff:/i, '');
  const local = bare === '127.0.0.1' || raw === '::1' || bare === '::1';
  if (local) {
    const cf = headerValue(req, 'cf-connecting-ip');
    if (cf) return cf;
    const xf = headerValue(req, 'x-forwarded-for');
    if (xf) return xf.split(',')[0].trim();
  }
  return raw || 'unknown';
}
function passwordsMatch(given, expected) {
  const a = crypto.createHash('sha256').update(String(given == null ? '' : given).slice(0, 1024), 'utf8').digest();
  const b = crypto.createHash('sha256').update(String(expected == null ? '' : expected).slice(0, 1024), 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}
function passwordText(value) { return String(value == null ? '' : value).slice(0, 1024); }
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(passwordText(password), salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return { salt: salt.toString('hex'), hash: hash.toString('hex'), n: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, keylen: SCRYPT_KEYLEN };
}
function verifyPassword(password, record) {
  if (!record || typeof record.salt !== 'string' || typeof record.hash !== 'string') return false;
  let salt, expected;
  try { salt = Buffer.from(record.salt, 'hex'); expected = Buffer.from(record.hash, 'hex'); }
  catch { return false; }
  if (!salt.length || !expected.length || salt.length * 2 !== record.salt.length || expected.length * 2 !== record.hash.length) return false;
  const keylen = Number(record.keylen) || expected.length;
  const n = Number(record.n) || SCRYPT_N;
  const r = Number(record.r) || SCRYPT_R;
  const p = Number(record.p) || SCRYPT_P;
  let actual;
  try { actual = crypto.scryptSync(passwordText(password), salt, keylen, { N: n, r, p }); }
  catch { return false; }
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}
function newSessionToken() { return crypto.randomBytes(32).toString('hex'); }
function cookieSecure(req) {
  const proto = headerValue(req, 'x-forwarded-proto').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  return !!(req && req.socket && req.socket.encrypted);
}
function sessionCookie(token, secure) {
  const parts = [`${SESSION_COOKIE}=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${Math.floor(SESSION_MS / 1000)}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
function clearCookie(secure) {
  const parts = [`${SESSION_COOKIE}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
function readCookie(req, name) {
  const raw = headerValue(req, 'cookie');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return ''; }
    }
  }
  return '';
}
function makeThrottle(limit = THROTTLE_LIMIT, windowMs = THROTTLE_WINDOW_MS) {
  const hits = new Map();
  function prune(ip, now) {
    const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    if (list.length) hits.set(ip, list);
    else hits.delete(ip);
    return list;
  }
  return {
    limited(ip, now) { return prune(ip, now).length >= limit; },
    fail(ip, now) { const list = prune(ip, now); list.push(now); hits.set(ip, list); },
  };
}
function safeNext(raw) {
  const next = String(raw || '');
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || next.startsWith('/login')) return '/';
  if (/[\r\n]/.test(next)) return '/';
  return next;
}

module.exports = {
  SESSION_MS, SESSION_COOKIE, THROTTLE_LIMIT, THROTTLE_WINDOW_MS,
  hasProxyHeaders, directLoopback, isTailscaleAddr, trustedClient, clientIp,
  passwordsMatch, hashPassword, verifyPassword, MIN_NEW_PASSWORD, newSessionToken, cookieSecure, sessionCookie, clearCookie, readCookie,
  makeThrottle, safeNext,
};

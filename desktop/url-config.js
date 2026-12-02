// Where the desktop window looks for the Guild Hall. No Electron, so tests can load it.
'use strict';

const PLACEHOLDER_HALL_URL = 'https://guild-hall.example';

function urlsFromText(text) {
  if (!text) return [];
  return String(text).split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#') && /^https?:\/\//i.test(s));
}
function resolveHallUrls({ env, exeText, savedText, appText, placeholder } = {}) {
  if (env && String(env).trim()) {
    const parts = String(env).split(/[,\n]/).map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s));
    if (parts.length) return parts;
  }
  const exe = urlsFromText(exeText);
  if (exe.length) return exe;
  const saved = urlsFromText(savedText);
  if (saved.length) return saved;
  const app = urlsFromText(appText);
  if (app.length) return app;
  return [placeholder || PLACEHOLDER_HALL_URL];
}
function locationIsLogin(location) {
  const raw = Array.isArray(location) ? location[0] : location;
  if (!raw) return false;
  try {
    const path = new URL(String(raw), 'http://hall.local').pathname.replace(/\/+$/, '') || '/';
    return path === '/login';
  } catch { return false; }
}
// /api/state is 401 when the password gate is on, or 302/303 to /login. Either means the hall is up.
function hallProbeOk(status, location) {
  if (status === 401) return true;
  if ((status === 302 || status === 303) && locationIsLogin(location)) return true;
  if (status >= 200 && status < 300) return true;
  if (status >= 300 && status < 400 && status !== 302 && status !== 303) return true;
  return false;
}

module.exports = { PLACEHOLDER_HALL_URL, urlsFromText, resolveHallUrls, locationIsLogin, hallProbeOk };

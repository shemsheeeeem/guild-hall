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

module.exports = { PLACEHOLDER_HALL_URL, urlsFromText, resolveHallUrls };

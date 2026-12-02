'use strict';
const { app, BrowserWindow, Menu, shell, ipcMain, net, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { resolveHallUrls, PLACEHOLDER_HALL_URL, hallProbeOk } = require('./url-config');

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}
function hallFiles() {
  return {
    exeFile: path.join(path.dirname(app.getPath('exe')), 'hall-url.txt'),
    savedFile: path.join(app.getPath('userData'), 'hall-url.txt'),
    appFile: path.join(__dirname, 'hall-url.txt'),
  };
}
function loadTargets() {
  const files = hallFiles();
  return resolveHallUrls({
    env: process.env.GUILD_HALL_URL || process.env.GUILD_HALL_URLS || '',
    exeText: app.isPackaged ? readText(files.exeFile) : '',
    savedText: readText(files.savedFile),
    appText: app.isPackaged ? '' : readText(files.appFile),
    placeholder: PLACEHOLDER_HALL_URL,
  });
}
let TARGETS = [PLACEHOLDER_HALL_URL];
const HALL_PARTITION = 'persist:guild-hall';
const PROBE_TIMEOUT_MS = 6000;
const AUTO_RETRY_MS = 15000;
const BG = '#140e20';
const APP_ID = 'com.shemsheeeeem.guildhall';
app.setAppUserModelId(APP_ID);

let win = null;
let currentBase = null;
let loading = false;

const allowedOrigins = () => TARGETS.map(u => new URL(u).origin);

function stateFile() { return path.join(app.getPath('userData'), 'window-state.json'); }
function loadState() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; }
}
function saveState() {
  if (!win || win.isDestroyed()) return;
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, max: win.isMaximized() }));
  } catch { /* ignore */ }
}

function probe(url) {
  return new Promise((resolve) => {
    let settled = false;
    let req;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => { try { req && req.abort(); } catch { /* already finished */ } done(false); }, PROBE_TIMEOUT_MS);
    try {
      req = net.request({ method: 'GET', url: url + '/api/state', redirect: 'manual' });
    } catch { return done(false); }
    req.on('redirect', (statusCode, _method, redirectUrl) => {
      done(hallProbeOk(statusCode, redirectUrl));
      try { req.abort(); } catch { /* already finished */ }
    });
    req.on('response', (res) => {
      const location = res.headers && (res.headers.location || res.headers.Location);
      done(hallProbeOk(res.statusCode, location));
      res.on('data', () => {});
    });
    req.on('error', () => done(false));
    try { req.setHeader('ngrok-skip-browser-warning', '1'); } catch { /* header still set by the session hook */ }
    req.end();
  });
}

async function findReachable() {
  // Probe every target at once. Prefer the first TARGET that answers (IPv4, then IPv6, then hostname).
  const found = await Promise.all(TARGETS.map(async (u) => ({ u, ok: await probe(u) })));
  const hit = found.find((r) => r.ok);
  return hit ? hit.u : null;
}

function showOffline() {
  if (!win || win.isDestroyed()) return;
  currentBase = null;
  win.loadFile(path.join(__dirname, 'offline.html'), { query: { tried: TARGETS.join(' | ') } });
}

async function connect() {
  if (loading || !win || win.isDestroyed()) return;
  loading = true;
  try {
    const base = await findReachable();
    if (!base) return showOffline();
    currentBase = base;
    await win.loadURL(base + '/');
  } catch (e) {
    if (e && e.code !== 'ERR_ABORTED') showOffline();
  } finally { loading = false; }
}

function isHttp(u) { try { const p = new URL(u).protocol; return p === 'http:' || p === 'https:'; } catch { return false; } }

function createWindow() {
  const st = loadState();
  win = new BrowserWindow({
    width: st.width || 1400,
    height: st.height || 900,
    x: st.x, y: st.y,
    minWidth: 900, minHeight: 600,
    title: 'Guild Hall',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: BG,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      partition: HALL_PARTITION,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  if (st.max) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('page-title-updated', e => e.preventDefault());
  win.setTitle('Guild Hall');
  win.on('close', saveState);
  win.on('closed', () => { win = null; });

  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (isHttp(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (url.startsWith('file://')) { if (!url.includes('offline.html')) e.preventDefault(); return; }
    let origin; try { origin = new URL(url).origin; } catch { e.preventDefault(); return; }
    if (!allowedOrigins().includes(origin)) {
      e.preventDefault();
      if (isHttp(url)) shell.openExternal(url);
    }
  });
  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = aborted
    if (url.startsWith('file://')) return;
    showOffline();
  });
  wc.on('render-process-gone', () => showOffline());

  connect();
}

function fromOffline(e) {
  return !!(e.senderFrame && e.senderFrame.url.startsWith('file://'));
}
ipcMain.on('guild-hall:retry', (e) => {
  if (!fromOffline(e)) return;
  connect();
});
ipcMain.handle('guild-hall:current-url', (e) => fromOffline(e) ? (TARGETS[0] || '') : '');
ipcMain.handle('guild-hall:set-url', (e, raw) => {
  if (!fromOffline(e)) return { ok: false, error: 'Not allowed' };
  const url = String(raw || '').trim();
  let parsed;
  try { parsed = new URL(url); } catch { return { ok: false, error: 'Enter a full http or https address.' }; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'Enter a full http or https address.' };
  const saved = parsed.href.replace(/\/$/, '');
  const files = hallFiles();
  const body = saved + '\n';
  try {
    if (app.isPackaged) fs.writeFileSync(files.exeFile, body);
    else {
      fs.mkdirSync(path.dirname(files.savedFile), { recursive: true });
      fs.writeFileSync(files.savedFile, body);
    }
  } catch {
    try {
      fs.mkdirSync(path.dirname(files.savedFile), { recursive: true });
      fs.writeFileSync(files.savedFile, body);
    } catch (err) { return { ok: false, error: 'Could not save that address.' }; }
  }
  TARGETS = loadTargets();
  connect();
  return { ok: true, url: TARGETS[0] };
});

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Guild Hall', submenu: [
      { label: 'Reconnect', accelerator: 'F5', click: () => connect() },
      { label: 'Hall address', click: () => { if (win && !win.isDestroyed()) win.loadFile(path.join(__dirname, 'offline.html'), { query: { tried: TARGETS.join(' | ') } }); } },
      { label: 'Reload page', accelerator: 'CmdOrCtrl+R', click: () => {
          if (!win) return;
          currentBase ? win.webContents.reload() : connect();
        } },
      { type: 'separator' },
      { role: 'togglefullscreen' },
      { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
      { type: 'separator' },
      { role: 'quit' },
    ] },
  ]));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    TARGETS = loadTargets();
    const hallSession = session.fromPartition(HALL_PARTITION);
    const isAllowed = (url) => {
      try { return allowedOrigins().includes(new URL(url).origin); } catch { return false; }
    };
    hallSession.setPermissionRequestHandler((wc, perm, cb, details) => {
      if (perm === 'notifications') {
        const url = (details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()) || '';
        return cb(isAllowed(url));
      }
      cb(false);
    });
    hallSession.setPermissionCheckHandler((wc, perm, requestingOrigin) => {
      if (perm === 'notifications') {
        return isAllowed(requestingOrigin || (wc && wc.getURL && wc.getURL()) || '');
      }
      return false;
    });
    // ngrok's free tier answers with a browser warning unless this header is present.
    // The listener only adds it for the current hall origin, including after the address changes.
    hallSession.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      const headers = Object.assign({}, details.requestHeaders);
      try {
        if (allowedOrigins().includes(new URL(details.url).origin)) headers['ngrok-skip-browser-warning'] = '1';
      } catch { /* not a hall request */ }
      callback({ requestHeaders: headers });
    });
    buildMenu();
    createWindow();
    setInterval(() => { if (win && !currentBase && !loading) connect(); }, AUTO_RETRY_MS);
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}

'use strict';
const { app, BrowserWindow, Menu, shell, ipcMain, net, session } = require('electron');
const path = require('path');
const fs = require('fs');

const DEFAULT_URLS = [
  'http://100.120.155.37:8787',
  'http://[fd7a:115c:a1e0::f601:9be2]:8787',
  'http://guild-hall.tailed6c80.ts.net:8787',
];
const URLS = (process.env.GUILD_HALL_URLS || '')
  .split(',').map(s => s.trim()).filter(Boolean);
const TARGETS = URLS.length ? URLS : DEFAULT_URLS;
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

async function probe(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await net.fetch(url + '/api/state', { signal: ctl.signal, bypassCustomProtocolHandlers: true });
    // Only 2xx/3xx count as reachable. A MagicDNS 500 (wrong host) must not win.
    return res.status >= 200 && res.status < 400;
  } catch { return false; } finally { clearTimeout(t); }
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

ipcMain.on('guild-hall:retry', (e) => {
  // only the local offline page may trigger a retry
  if (!e.senderFrame || !e.senderFrame.url.startsWith('file://')) return;
  connect();
});

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Guild Hall', submenu: [
      { label: 'Reconnect', accelerator: 'F5', click: () => connect() },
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
    const isAllowed = (url) => {
      try { return allowedOrigins().includes(new URL(url).origin); } catch { return false; }
    };
    session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => {
      if (perm === 'notifications') {
        const url = (details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()) || '';
        return cb(isAllowed(url));
      }
      cb(false);
    });
    session.defaultSession.setPermissionCheckHandler((wc, perm, requestingOrigin) => {
      if (perm === 'notifications') {
        return isAllowed(requestingOrigin || (wc && wc.getURL && wc.getURL()) || '');
      }
      return false;
    });
    buildMenu();
    createWindow();
    setInterval(() => { if (win && !currentBase && !loading) connect(); }, AUTO_RETRY_MS);
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}

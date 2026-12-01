// Guild Hall — all pixel art is drawn here, programmatically, at native resolution.
// Palette: ENDESGA 32 (public, free-to-use 32-colour palette). Everything stays inside it.
'use strict';
const P = {
  rust: '#be4a2f', clay: '#d77643', sand: '#ead4aa', tan: '#e4a672', wood: '#b86f50', woodD: '#733e39', plum: '#3e2731',
  crimson: '#a22633', red: '#e43b44', orange: '#f77622', amber: '#feae34', yellow: '#fee761',
  green: '#63c74d', greenD: '#3e8948', forest: '#265c42', teal: '#193c3e', blue: '#124e89', sky: '#0099db', cyan: '#2ce8f5',
  white: '#ffffff', silver: '#c0cbdc', steel: '#8b9bb4', slate: '#5a6988', navy: '#3a4466', ink: '#262b44', night: '#181425',
  hot: '#ff0044', violet: '#68386c', mauve: '#b55088', pink: '#f6757a', skin: '#e8b796', skinD: '#c28569',
};
const W = 512, H = 288, WALL_H = 80;

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; return [c, g]; }
function rect(g, x, y, w, h, col) { g.fillStyle = col; g.fillRect(x | 0, y | 0, w, h); }
function hexRGB(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }

// 1px dark outline around every opaque pixel (classic sprite outline)
function outline(c, col = P.night) {
  const g = c.getContext('2d'), w = c.width, h = c.height;
  const d = g.getImageData(0, 0, w, h), a = d.data, src = new Uint8ClampedArray(a);
  const [r, gg, b] = hexRGB(col);
  const op = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (src[i + 3] === 0 && (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1))) { a[i] = r; a[i + 1] = gg; a[i + 2] = b; a[i + 3] = 255; }
  }
  g.putImageData(d, 0, 0);
}
// Build a prop sprite with a 1px margin for its outline. Draw at (x-1, y-1).
function sprite(w, h, fn, doOutline = true, pad = 3) {
  const [c, g] = mk(w + pad * 2, h + pad * 2 + 12);
  const R = (x, y, ww, hh, col) => rect(g, x + pad, y + pad + 12, ww, hh, col);
  fn(R, g);
  if (doOutline) outline(c);
  c.padTop = 12 + pad; c.padLeft = pad;
  return c;
}
function blit(g, s, x, y) { g.drawImage(s, Math.round(x - s.padLeft), Math.round(y - s.padTop)); }
function flipped(c) { const [f, g] = mk(c.width, c.height); g.translate(c.width, 0); g.scale(-1, 1); g.drawImage(c, 0, 0); return f; }

// Pixel ellipse (no anti-aliasing)
function ellipse(g, cx, cy, rx, ry, col) {
  g.fillStyle = col;
  for (let dy = -ry; dy <= ry; dy++) {
    const w = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (ry * ry))));
    g.fillRect(Math.round(cx - w), Math.round(cy + dy), 2 * w + 1, 1);
  }
}

// ── 3×5 bitmap font ──────────────────────────────────────────────────────────
const GLYPHS = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
  9: '111101111001110', ' ': '000000000000000', '!': '010010010000010', '?': '110001010000010', '.': '000000000000010',
  ',': '000000000010100', ':': '000010000010000', '-': '000000111000000', "'": '010010000000000', '/': '001001010100100',
  '&': '010101010101011', '+': '000010111010000', '(': '001010010010001', ')': '100010010010100', '#': '101111101111101',
  '"': '101101000000000', '*': '000101010101000',
};
function textW(s) { return Math.max(0, String(s).length * 4 - 1); }
function drawText(g, s, x, y, col) {
  g.fillStyle = col; s = String(s).toUpperCase();
  for (const ch of s) {
    const gl = GLYPHS[ch] || GLYPHS['?'];
    for (let i = 0; i < 15; i++) if (gl[i] === '1') g.fillRect(x + (i % 3), y + ((i / 3) | 0), 1, 1);
    x += 4;
  }
}
function wrapText(s, maxChars, maxLines) {
  const words = String(s).toUpperCase().replace(/[^A-Z0-9 !?.,:\-'/&+()#"*]/g, ' ').split(/\s+/).filter(Boolean);
  const lines = []; let cur = '', used = 0;
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (t.length <= maxChars) { cur = t; used++; continue; }
    if (cur) lines.push(cur);
    if (lines.length >= maxLines) { cur = ''; break; }
    cur = w.slice(0, maxChars); used++;
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (used < words.length && lines.length) {
    const l = lines[lines.length - 1]; lines[lines.length - 1] = (l.length > maxChars - 2 ? l.slice(0, maxChars - 2) : l) + '..';
  }
  return lines;
}

// ── Characters ───────────────────────────────────────────────────────────────
// Sprite canvas 24×32; character grid is 16×24 placed at (4,8); feet bottom-centre = (12,32).
const SPR_W = 24, SPR_H = 32;
function drawCharacter(g, L, f) {
  const ox = 4, oy = 8, b = f.bob || 0;
  const R = (x, y, w, h, c) => rect(g, ox + x, oy + y, w, h, c);
  const B = (x, y, w, h, c) => R(x, y + b, w, h, c); // breathes with the body
  const skin = L.skin || P.skin, skinD = L.skinD || P.skinD;
  const main = L.main, mainD = L.mainD, trim = L.trim;
  const pants = L.pants || mainD, boots = L.boots || P.plum;
  const longBody = ['robe', 'coat'].includes(L.outfit);
  const lb = 23 + (f.step === 1 ? -1 : 0), rb = 23 + (f.step === 3 ? -1 : 0);

  if (L.cape) { B(3, 13, 10, 8, L.cape); R(3, 21, 10, 1, L.cape); }
  if (L.hairStyle === 'long' && L.hat !== 'hood' && L.hat !== 'helmet') B(2, 6, 12, 10, L.hairD);
  if (L.hat === 'hood') B(2, 10, 12, 6, mainD);

  if (longBody) { R(5, lb, 2, 1, boots); R(9, rb, 2, 1, boots); }
  else {
    R(5, 19, 2, lb - 20, pants); R(5, lb - 1, 2, 2, boots);
    R(9, 19, 2, rb - 20, pants); R(9, rb - 1, 2, 2, boots);
  }

  const o = L.outfit;
  if (o === 'robe' || o === 'coat') {
    R(4, 13 + b, 8, 10 - b, main); R(3, 18, 10, 5, main);
    R(10, 14 + b, 2, 8, mainD); R(11, 18, 2, 4, mainD); R(3, 22, 10, 1, trim);
    if (o === 'robe') { R(7, 14 + b, 2, 8 - b, trim); B(4, 17, 8, 1, L.sash || trim); }
    else { B(7, 13, 2, 4, P.white); R(6, 13 + b, 1, 9 - b, trim); R(9, 13 + b, 1, 9 - b, trim); B(5, 17, 6, 1, P.woodD); B(7, 17, 2, 1, P.amber); }
  } else if (o === 'dress') {
    B(4, 13, 8, 5, main); B(10, 13, 2, 5, mainD); B(6, 13, 4, 1, trim);
    R(3, 18 + b, 10, 4 - b, main); R(10, 18 + b, 3, 4 - b, mainD); R(3, 21, 10, 1, trim);
  } else if (o === 'tunic' || o === 'rogue') {
    B(4, 13, 8, 7, main); B(10, 13, 2, 7, mainD); B(6, 13, 4, 1, trim);
    B(4, 18, 8, 1, P.woodD); B(7, 18, 2, 1, o === 'rogue' ? P.steel : P.amber);
    if (o === 'rogue') { B(4, 14, 1, 1, P.woodD); B(5, 15, 1, 1, P.woodD); B(6, 16, 1, 1, P.woodD); B(7, 17, 1, 1, P.woodD); B(2, 16, 1, 4, P.steel); B(2, 15, 1, 1, P.amber); }
  } else if (o === 'apron') {
    B(4, 13, 8, 7, main); B(10, 13, 2, 7, mainD);
    B(5, 15, 6, 6, P.wood); B(5, 13, 1, 2, P.wood); B(10, 13, 1, 2, P.wood); B(6, 17, 4, 2, P.woodD); B(7, 17, 1, 1, P.steel);
  } else if (o === 'armor') {
    B(4, 13, 8, 7, P.steel); B(5, 14, 2, 3, P.silver); B(10, 13, 2, 7, P.slate);
    B(6, 15, 4, 6, main); B(6, 15, 4, 1, trim); B(9, 16, 1, 5, mainD);
    B(2, 13, 3, 3, P.steel); B(11, 13, 3, 3, P.slate); B(2, 13, 2, 1, P.silver); B(11, 13, 2, 1, P.steel);
  }

  if (L.stars) { B(5, 15, 1, 1, P.white); B(10, 19, 1, 1, P.yellow); R(4, 21, 1, 1, P.white); R(11, 20, 1, 1, P.silver); B(9, 14, 1, 1, P.yellow); }
  const arm = L.arm || (o === 'armor' ? P.steel : main);
  if (longBody) { B(2, 14, 2, 5, arm); B(12, 14, 2, 5, mainD); B(2, 18, 2, 1, trim); B(12, 18, 2, 1, trim); B(2, 19, 2, 1, skin); B(12, 19, 2, 1, skin); }
  else { B(3, 14, 1, 5, arm); B(12, 14, 1, 5, o === 'armor' ? P.slate : mainD); B(3, 19, 1, 1, skin); B(12, 19, 1, 1, skin); }

  // head
  B(4, 5, 8, 7, skin); B(5, 12, 6, 1, skin); B(11, 7, 1, 4, skinD);
  const hair = L.hair, hairD = L.hairD;
  if (L.hat !== 'hood' && L.hat !== 'helmet' && L.hairStyle !== 'bald') {
    B(4, 3, 8, 1, hair); B(3, 4, 10, 2, hair); B(4, 6, 1, 1, hair); B(7, 6, 2, 1, hair); B(11, 6, 1, 1, hair); B(5, 4, 3, 1, L.hairL || hair);
    B(3, 5, 1, 1, hairD); B(12, 5, 1, 1, hairD);
    const hs = L.hairStyle;
    if (hs === 'long') { B(3, 6, 1, 9, hair); B(12, 6, 1, 9, hairD); }
    else if (hs === 'bob') { B(3, 6, 1, 6, hair); B(12, 6, 1, 6, hairD); B(2, 8, 1, 4, hair); B(13, 8, 1, 4, hairD); }
    else if (hs === 'short') { B(3, 6, 1, 3, hair); B(12, 6, 1, 3, hairD); }
    else if (hs === 'spiky') { B(3, 6, 1, 3, hair); B(12, 6, 1, 3, hairD); B(4, 2, 1, 1, hair); B(6, 1, 1, 2, hair); B(9, 1, 1, 2, hair); B(11, 2, 1, 1, hairD); B(2, 4, 1, 1, hair); B(13, 4, 1, 1, hairD); }
    else if (hs === 'pony') { B(3, 6, 1, 3, hair); B(12, 6, 1, 3, hairD); B(1, 6, 2, 7, hair); B(13, 6, 2, 7, hairD); B(1, 6, 2, 1, trim); B(13, 6, 2, 1, trim); B(0, 9, 1, 3, hair); B(15, 9, 1, 3, hairD); }
  }
  const eye = L.eye || P.night;
  if (f.blink) { B(5, 9, 2, 1, P.night); B(9, 9, 2, 1, P.night); }
  else { B(5, 8, 2, 2, P.night); B(9, 8, 2, 2, P.night); B(5, 9, 1, 1, eye); B(9, 9, 1, 1, eye); B(6, 8, 1, 1, P.white); B(10, 8, 1, 1, P.white); }
  if (!L.mask && !L.beard) { B(4, 10, 1, 1, P.pink); B(11, 10, 1, 1, P.pink); B(7, 11, 2, 1, skinD); }
  if (L.specs) { B(4, 7, 3, 1, P.amber); B(9, 7, 3, 1, P.amber); B(7, 8, 2, 1, P.amber); B(4, 8, 1, 2, P.amber); B(11, 8, 1, 2, P.amber); }
  if (L.beard) { B(4, 10, 8, 3, L.hairD); B(5, 13, 6, 1, L.hairD); B(7, 11, 2, 1, P.plum); B(4, 10, 1, 1, L.hair); }
  if (L.mask) { B(4, 10, 8, 3, L.mask); B(10, 10, 2, 3, P.crimson); B(4, 10, 8, 1, P.crimson); }

  const hc = L.hatC, hd = L.hatD;
  switch (L.hat) {
    case 'hood':
      B(5, 1, 6, 1, main); B(3, 2, 10, 4, main); B(2, 4, 1, 9, main); B(13, 4, 1, 9, mainD); B(3, 6, 1, 7, mainD); B(12, 6, 1, 7, mainD);
      B(4, 6, 8, 1, mainD); B(4, 3, 3, 1, L.hatL || P.slate); B(2, 12, 12, 2, main); B(11, 12, 3, 2, mainD); B(7, 13, 2, 1, trim);
      break;
    case 'helmet':
      B(4, 1, 8, 1, P.steel); B(3, 2, 10, 4, P.steel); B(5, 2, 3, 1, P.silver); B(4, 3, 1, 2, P.silver); B(11, 2, 2, 4, P.slate);
      B(3, 6, 10, 1, P.slate); B(7, 6, 2, 3, P.slate); B(1, 2, 2, 2, P.sand); B(0, 0, 1, 2, P.sand); B(13, 2, 2, 2, P.tan); B(15, 0, 1, 2, P.tan);
      B(3, 7, 1, 3, L.hair); B(12, 7, 1, 3, L.hairD);
      break;
    case 'circlet': B(3, 5, 10, 1, P.amber); B(7, 4, 2, 2, L.gem || P.cyan); B(7, 4, 1, 1, P.white); break;
    case 'goggles': B(3, 5, 10, 1, P.woodD); B(4, 4, 3, 2, P.amber); B(9, 4, 3, 2, P.amber); B(5, 4, 1, 1, P.cyan); B(10, 4, 1, 1, P.cyan); B(5, 5, 1, 1, P.sky); B(10, 5, 1, 1, P.sky); break;
    case 'beret': B(4, 1, 8, 1, hc); B(3, 2, 11, 2, hc); B(13, 3, 2, 1, hc); B(3, 3, 11, 1, hd); B(6, 1, 2, 1, P.pink); B(12, -2, 1, 3, P.yellow); B(13, -3, 1, 2, P.white); B(11, 0, 1, 1, P.amber); break;
    case 'wizard': {
      B(0, 4, 16, 2, hc); B(1, 5, 14, 1, hd);
      const rows = [[3, 3, 12], [2, 4, 11], [1, 5, 10], [0, 5, 9], [-1, 6, 9], [-2, 6, 8], [-3, 7, 9], [-4, 8, 10], [-5, 10, 11]];
      for (const [y, a, z] of rows) B(a, y, z - a + 1, 1, hc);
      B(9, 0, 1, 3, hd); B(8, -2, 1, 2, hd); B(3, 3, 10, 1, trim); B(6, 0, 1, 1, P.yellow); B(7, -3, 1, 1, P.yellow); B(11, -5, 1, 1, P.yellow);
      break;
    }
    case 'halo': B(5, -1, 6, 1, P.yellow); B(4, 0, 1, 1, P.amber); B(11, 0, 1, 1, P.amber); B(5, 1, 6, 1, P.amber); break;
    case 'twinstar':
      B(3, 5, 10, 1, P.silver); B(4, 1, 1, 3, P.yellow); B(3, 2, 3, 1, P.yellow); B(4, 2, 1, 1, P.white);
      B(11, 1, 1, 3, P.cyan); B(10, 2, 3, 1, P.cyan); B(11, 2, 1, 1, P.white); break;
    case 'bow': B(3, 1, 3, 3, hc); B(10, 1, 3, 3, hc); B(6, 2, 4, 2, hd); B(3, 1, 1, 1, P.white); B(10, 1, 1, 1, P.white); break;
    case 'pointer':
      // Floating mouse-cursor arrow — Cursor the Runesmith's tell.
      B(2, -3, 1, 1, P.cyan); B(2, -2, 2, 1, P.white); B(2, -1, 3, 1, P.white);
      B(2, 0, 4, 1, P.white); B(2, 1, 5, 1, P.white); B(2, 2, 3, 1, P.silver);
      B(5, 2, 1, 1, P.cyan); B(2, 3, 2, 1, P.silver); B(2, 4, 1, 1, P.steel);
      break;
    case 'antler':
      B(2, 3, 2, 1, P.wood); B(1, 2, 1, 1, P.tan); B(0, 1, 1, 1, P.woodD);
      B(12, 3, 2, 1, P.wood); B(14, 2, 1, 1, P.tan); B(15, 1, 1, 1, P.woodD);
      B(6, 4, 4, 1, P.woodD);
      break;
    case 'wide':
      B(1, 4, 14, 2, hc || P.woodD); B(3, 1, 10, 3, hd || P.wood); B(5, 0, 6, 1, P.amber); B(7, 2, 2, 1, P.yellow);
      break;
    case 'fedora':
      B(2, 4, 12, 1, hd || P.ink); B(4, 1, 8, 3, hc || P.navy); B(5, 0, 6, 1, P.slate); B(11, 2, 2, 1, P.silver);
      break;
    case 'headband':
      B(3, 5, 10, 1, hc || P.red); B(3, 6, 1, 2, hd || P.crimson); B(12, 6, 1, 1, hd || P.crimson); B(7, 5, 2, 1, P.yellow);
      break;
  }

  switch (L.prop) {
    case 'quill': B(13, 13, 1, 6, P.white); B(14, 11, 1, 3, P.silver); B(14, 14, 1, 1, P.silver); break;
    case 'dagger': B(11, 18, 3, 1, P.amber); B(12, 19, 1, 3, P.silver); B(13, 19, 1, 2, P.steel); B(12, 17, 1, 1, P.woodD); break;
    case 'wrench': B(13, 13, 1, 6, P.steel); B(12, 11, 3, 2, P.steel); B(13, 11, 1, 1, P.slate); B(12, 13, 1, 1, P.silver); break;
    case 'lute':
      B(5, 15, 5, 5, P.wood); B(6, 14, 3, 1, P.wood); B(6, 20, 3, 1, P.wood); B(5, 15, 1, 1, P.tan); B(9, 18, 1, 2, P.woodD);
      B(7, 17, 1, 1, P.plum); B(10, 14, 1, 1, P.woodD); B(11, 13, 1, 1, P.woodD); B(12, 12, 1, 1, P.woodD); B(13, 11, 2, 1, P.plum); B(6, 16, 1, 1, P.sand); break;
    case 'tablet': B(12, 14, 4, 6, P.ink); B(13, 15, 2, 1, P.cyan); B(14, 16, 1, 1, P.cyan); B(13, 17, 2, 1, P.cyan); B(13, 18, 1, 1, P.sky); break;
    case 'staff': case 'sunstaff': {
      const orb = L.prop === 'staff' ? (L.orb || P.cyan) : P.yellow;
      R(14, 2 + b, 1, 22 - b, P.woodD); B(13, -1, 3, 3, orb); B(13, -1, 1, 1, P.white);
      if (L.prop === 'sunstaff') { B(12, 0, 1, 1, P.amber); B(16, 0, 1, 1, P.amber); B(14, -2, 1, 1, P.amber); B(14, 2, 1, 1, P.amber); }
      else B(12, 1, 1, 2, P.amber);
      break;
    }
    case 'hammer':
      if (f.swing) { B(13, 6, 1, 13, P.woodD); B(11, 3, 5, 4, P.slate); B(12, 3, 3, 1, P.steel); }
      else { B(13, 13, 1, 7, P.woodD); B(11, 19, 5, 3, P.slate); B(12, 19, 3, 1, P.steel); }
      break;
    case 'twinorbs':
      B(12, 17, 3, 3, P.yellow); B(12, 17, 1, 1, P.white); B(1, 17, 3, 3, P.cyan); B(1, 17, 1, 1, P.white); break;
    case 'flask': B(12, 16, 3, 3, P.green); B(12, 16, 1, 1, P.yellow); B(13, 14, 1, 2, P.silver); B(13, 13, 1, 1, P.woodD); break;
    case 'brush':
      B(13, 13, 1, 6, P.woodD); B(13, 12, 1, 1, P.hot); B(0, 17, 4, 3, P.tan); B(0, 17, 1, 1, P.red); B(2, 17, 1, 1, P.sky); B(1, 19, 1, 1, P.yellow); B(3, 18, 1, 1, P.green); break;
    case 'chisel':
      B(13, 12, 1, 8, P.steel); B(12, 11, 3, 2, P.silver); B(13, 11, 1, 1, P.cyan);
      B(12, 19, 3, 1, P.cyan); B(13, 19, 1, 1, P.white);
      break;
    // Props for recruited adventurers
    case 'sword': B(13, 8, 1, 11, P.silver); B(13, 7, 1, 1, P.white); B(14, 9, 1, 9, P.steel); B(11, 19, 5, 1, P.amber); B(13, 20, 1, 3, P.woodD); B(13, 23, 1, 1, P.amber); break;
    case 'longbow': B(13, 8, 1, 1, P.wood); B(14, 9, 1, 10, P.wood); B(13, 19, 1, 1, P.wood); B(13, 9, 1, 10, P.silver); B(14, 13, 1, 2, P.woodD); break;
    case 'tome': B(11, 15, 4, 5, P.crimson); B(14, 15, 1, 5, P.sand); B(11, 15, 4, 1, P.woodD); B(12, 17, 2, 1, P.amber); B(11, 19, 4, 1, P.plum); break;
    case 'axe':
      B(13, 13, 1, 8, P.woodD); B(12, 11, 4, 3, P.steel); B(13, 11, 2, 1, P.silver); B(15, 12, 1, 2, P.slate); B(12, 12, 1, 1, P.amber);
      break;
    case 'spear':
      R(14, 0 + b, 1, 24 - b, P.woodD); B(13, -2, 3, 3, P.silver); B(14, -3, 1, 2, P.steel); B(14, -2, 1, 1, P.white);
      break;
    case 'skullstaff':
      R(14, 2 + b, 1, 22 - b, P.woodD); B(13, -2, 3, 4, P.sand); B(13, -1, 1, 1, P.white); B(15, -1, 1, 1, P.white); B(14, 0, 1, 1, P.plum); B(13, 2, 3, 1, P.skinD);
      break;
    case 'shield':
      B(0, 13, 4, 7, P.steel); B(0, 13, 4, 1, P.silver); B(1, 14, 2, 5, L.trim || P.blue); B(1, 15, 2, 1, P.yellow); B(1, 17, 2, 1, P.yellow);
      B(13, 8, 1, 11, P.silver); B(13, 7, 1, 1, P.white); B(14, 9, 1, 9, P.steel); B(11, 19, 5, 1, P.amber); B(13, 20, 1, 3, P.woodD);
      break;
    // Original recruit props. Simple hall pixels — not traced from any game.
    case 'javelin':
      R(14, 4 + b, 1, 16 - b, P.wood); B(13, 2, 3, 3, P.steel); B(14, 1, 1, 1, P.white); B(15, 8, 2, 3, P.greenD); break;
    case 'claws':
      B(12, 16, 1, 3, P.silver); B(14, 16, 1, 3, P.steel); B(16, 16, 1, 2, P.silver); B(12, 19, 5, 1, P.woodD); break;
    case 'greatsword':
      B(13, 6, 2, 14, P.silver); B(13, 5, 2, 1, P.white); B(14, 7, 1, 12, P.steel); B(10, 18, 7, 2, P.night); B(13, 20, 2, 3, P.woodD); break;
    case 'twinaxes':
      B(12, 14, 1, 6, P.woodD); B(11, 13, 3, 2, P.steel); B(15, 15, 1, 5, P.wood); B(14, 14, 3, 2, P.slate); break;
    case 'totem':
      R(14, 4 + b, 1, 18 - b, P.wood); B(13, 2, 3, 3, P.greenD); B(12, 3, 1, 1, P.amber); B(16, 3, 1, 1, P.amber); B(14, 6, 1, 2, P.woodD); break;
    case 'bones':
      B(12, 14, 4, 1, P.sand); B(13, 15, 1, 3, P.sand); B(15, 15, 1, 2, P.skinD); B(12, 13, 2, 2, P.sand); B(14, 12, 1, 1, P.white); B(12, 18, 3, 1, P.sand); break;
    case 'mace':
      B(13, 12, 1, 8, P.woodD); B(11, 10, 5, 3, P.steel); B(12, 10, 3, 1, P.silver); B(13, 9, 1, 1, P.amber); break;
    case 'wand':
      B(13, 12, 1, 8, P.wood); B(13, 11, 1, 1, L.orb || P.cyan); B(12, 10, 1, 1, P.white); B(14, 12, 1, 1, P.amber); break;
    case 'flail':
      B(13, 12, 1, 6, P.woodD); B(14, 10, 1, 1, P.silver); B(15, 8, 2, 2, P.slate); B(15, 8, 1, 1, P.white); break;
    case 'crossbow':
      B(11, 15, 6, 2, P.wood); B(12, 13, 1, 5, P.woodD); B(16, 14, 1, 4, P.steel); B(14, 15, 2, 1, P.silver); break;
    case 'fists':
      B(0, 16, 3, 2, P.sand); B(0, 18, 2, 1, P.tan); B(13, 16, 3, 2, P.sand); B(15, 18, 2, 1, P.woodD); break;
    case 'fetish':
      B(12, 14, 3, 4, P.woodD); B(13, 13, 1, 1, P.green); B(12, 15, 1, 1, P.sand); B(14, 16, 1, 1, P.red); B(13, 18, 1, 2, P.wood); break;
    case 'handorb':
      B(12, 15, 4, 4, L.orb || P.violet); B(13, 15, 1, 1, P.white); B(12, 18, 4, 1, P.silver); break;
    case 'greataxe':
      B(14, 8, 1, 14, P.woodD); B(11, 6, 5, 4, P.steel); B(12, 6, 3, 1, P.silver); B(16, 7, 2, 3, P.slate); B(10, 8, 1, 2, P.slate); break;
    case 'rifle':
      B(10, 14, 8, 2, P.woodD); B(16, 13, 3, 1, P.steel); B(12, 16, 1, 3, P.wood); B(14, 14, 2, 1, P.slate); break;
    case 'grimoire':
      B(11, 14, 5, 6, P.ink); B(15, 14, 1, 6, P.green); B(12, 15, 2, 1, P.violet); B(12, 17, 2, 1, P.green); B(11, 14, 5, 1, P.plum); break;
    case 'flamesword':
      B(13, 8, 1, 11, P.silver); B(14, 9, 1, 8, P.orange); B(15, 10, 1, 4, P.yellow); B(11, 18, 5, 1, P.crimson); B(13, 19, 1, 2, P.woodD); break;
    case 'sickle':
      B(13, 14, 1, 7, P.woodD); B(12, 12, 3, 1, P.silver); B(14, 11, 2, 2, P.steel); B(15, 10, 1, 1, P.white); break;
    case 'scythe':
      R(14, 2 + b, 1, 20 - b, P.woodD); B(10, 1, 4, 1, P.steel); B(9, 2, 2, 2, P.silver); B(8, 4, 2, 1, P.slate); break;
    case 'horn':
      B(12, 15, 5, 2, P.sand); B(16, 14, 2, 2, P.tan); B(12, 14, 2, 1, P.woodD); B(13, 16, 3, 1, P.amber); break;
    case 'banner':
      R(14, 2 + b, 1, 20 - b, P.woodD); B(15, 3, 4, 6, L.trim || P.crimson); B(15, 3, 4, 1, P.amber); B(18, 5, 1, 3, P.yellow); break;
    case 'shortsword':
      B(13, 12, 1, 8, P.silver); B(14, 13, 1, 6, P.steel); B(12, 18, 3, 1, P.amber); B(13, 19, 1, 2, P.woodD); break;
    case 'pactblade':
      B(13, 10, 1, 10, P.violet); B(14, 11, 1, 8, P.plum); B(13, 9, 1, 1, P.mauve); B(11, 18, 4, 1, P.night); B(13, 19, 1, 2, P.ink); break;
    case 'towershield':
      B(-1, 12, 5, 10, P.steel); B(-1, 12, 5, 1, P.silver); B(0, 14, 3, 6, L.trim || P.blue); B(1, 16, 1, 2, P.yellow); break;
    case 'pistol':
      B(12, 16, 4, 2, P.woodD); B(12, 15, 2, 1, P.steel); B(15, 16, 2, 1, P.slate); B(13, 17, 1, 2, P.wood); break;
    case 'gear':
      B(12, 14, 5, 5, P.steel); B(13, 15, 3, 3, P.slate); B(14, 16, 1, 1, P.amber); B(14, 13, 1, 1, P.silver); B(14, 19, 1, 1, P.silver); B(11, 16, 1, 1, P.silver); B(17, 16, 1, 1, P.silver); break;
    case 'spyglass':
      B(12, 15, 5, 2, P.woodD); B(16, 15, 2, 2, P.amber); B(12, 15, 1, 1, P.sky); B(11, 16, 1, 2, P.wood); break;
    case 'rapier':
      B(13, 8, 1, 12, P.silver); B(13, 7, 1, 1, P.white); B(12, 18, 3, 1, P.yellow); B(13, 19, 1, 3, P.night); break;
    case 'rune':
      B(12, 14, 4, 5, P.slate); B(13, 15, 2, 1, P.cyan); B(13, 17, 2, 1, P.cyan); B(14, 16, 1, 1, P.white); break;
    case 'wisp':
      B(14, 12, 3, 3, P.violet); B(15, 11, 1, 1, P.white); B(13, 13, 1, 1, P.mauve); B(17, 14, 1, 1, P.pink); break;
    case 'lantern':
      B(13, 14, 3, 4, P.amber); B(14, 15, 1, 2, P.yellow); B(14, 13, 1, 1, P.steel); B(13, 18, 3, 1, P.woodD); B(12, 15, 1, 2, P.orange); break;
    case 'broom':
      R(14, 2 + b, 1, 20 - b, P.wood); B(12, 0, 5, 3, P.sand); B(11, 1, 1, 2, P.tan); B(17, 1, 1, 2, P.woodD); break;
    case 'glaive':
      R(14, 2 + b, 1, 20 - b, P.woodD); B(12, 1, 5, 2, P.silver); B(13, 0, 3, 1, P.white); B(16, 3, 1, 2, P.steel); break;
    case 'lance':
      R(14, 0 + b, 1, 24 - b, P.woodD); B(13, -2, 3, 3, P.silver); B(15, 2, 3, 4, L.trim || P.sky); B(14, -2, 1, 1, P.white); break;
    case 'shuriken':
      B(13, 15, 3, 3, P.steel); B(14, 14, 1, 1, P.silver); B(14, 18, 1, 1, P.silver); B(12, 16, 1, 1, P.silver); B(16, 16, 1, 1, P.silver); B(14, 16, 1, 1, P.white); break;
    case 'katana':
      B(12, 8, 1, 12, P.silver); B(13, 9, 1, 8, P.steel); B(12, 7, 1, 1, P.white); B(11, 18, 3, 2, P.crimson); B(12, 20, 1, 2, P.night); break;
    case 'twinblades':
      B(12, 10, 1, 9, P.silver); B(15, 11, 1, 8, P.steel); B(12, 18, 1, 2, P.greenD); B(15, 18, 1, 2, P.woodD); break;
    case 'whip':
      B(13, 14, 1, 2, P.woodD); B(14, 15, 2, 1, P.tan); B(16, 14, 1, 1, P.wood); B(17, 12, 1, 2, P.tan); B(16, 11, 1, 1, P.amber); break;
    case 'chakram':
      B(12, 14, 5, 5, P.yellow); B(13, 15, 3, 3, P.night); B(14, 16, 1, 1, P.white); B(12, 16, 1, 1, P.orange); break;
    case 'crystals':
      B(12, 13, 2, 3, P.green); B(15, 14, 2, 4, P.cyan); B(13, 12, 1, 1, P.white); B(16, 13, 1, 1, P.white); break;
    case 'palette':
      B(11, 15, 5, 4, P.wood); B(12, 16, 1, 1, P.red); B(14, 16, 1, 1, P.sky); B(13, 17, 1, 1, P.yellow); B(15, 17, 1, 1, P.green); B(16, 14, 1, 3, P.woodD); break;
    case 'trident':
      R(14, 2 + b, 1, 20 - b, P.silver); B(12, 1, 1, 3, P.steel); B(16, 1, 1, 3, P.steel); B(14, 0, 1, 2, P.white); break;
    case 'cards':
      B(12, 14, 3, 4, P.sand); B(14, 15, 3, 4, P.night); B(13, 15, 1, 1, P.yellow); B(15, 16, 1, 1, P.violet); break;
    case 'greatbow':
      B(15, 6, 1, 14, P.wood); B(14, 7, 1, 2, P.woodD); B(14, 17, 1, 2, P.woodD); B(14, 8, 1, 10, P.silver); B(16, 12, 1, 2, P.amber); break;
    case 'mistblade':
      B(13, 6, 2, 14, P.violet); B(13, 5, 2, 1, P.cyan); B(14, 8, 1, 10, P.mauve); B(10, 18, 7, 2, P.ink); B(13, 20, 2, 2, P.night); break;
    case 'harp':
      B(11, 13, 1, 8, P.wood); B(15, 14, 1, 6, P.woodD); B(12, 13, 3, 1, P.amber); B(12, 20, 3, 1, P.amber); B(13, 15, 1, 4, P.silver); break;
    case 'kiteshield':
      B(-1, 11, 5, 11, P.white); B(-1, 11, 5, 1, P.yellow); B(0, 13, 3, 7, P.sky); B(1, 15, 1, 3, P.yellow); B(13, 10, 1, 9, P.silver); B(12, 18, 3, 1, P.amber); break;
    case 'dualdaggers':
      B(12, 14, 1, 5, P.silver); B(15, 15, 1, 4, P.steel); B(12, 13, 1, 1, P.green); B(15, 14, 1, 1, P.woodD); break;
    case 'blackstaff':
      R(13, 1 + b, 2, 22 - b, P.ink); B(12, -1, 4, 4, P.red); B(13, -1, 1, 1, P.yellow); B(11, 2, 1, 1, P.orange); break;
    case 'gunblade':
      B(13, 8, 1, 12, P.silver); B(14, 8, 1, 10, P.steel); B(12, 16, 3, 2, P.woodD); B(15, 15, 2, 1, P.slate); B(11, 18, 5, 1, P.amber); break;
  }
}

const charCache = new Map();
function charSprite(L, f, flip) {
  const key = `${L.id}|${f.bob | 0}|${f.blink ? 1 : 0}|${f.step | 0}|${f.swing ? 1 : 0}|${flip ? 1 : 0}`;
  let c = charCache.get(key);
  if (!c) {
    const [cv, g] = mk(SPR_W, SPR_H);
    drawCharacter(g, L, f); outline(cv);
    c = flip ? flipped(cv) : cv;
    charCache.set(key, c);
  }
  return c;
}

// ── Animated helpers ─────────────────────────────────────────────────────────
function gear(g, cx, cy, r, teeth, ang, col, dark) {
  g.fillStyle = col;
  for (let i = 0; i < teeth; i++) {
    const a = ang + (i * Math.PI * 2) / teeth;
    g.fillRect(Math.round(cx + Math.cos(a) * r) - 1, Math.round(cy + Math.sin(a) * r) - 1, 2, 2);
  }
  ellipse(g, cx, cy, r - 1, r - 1, col);
  ellipse(g, cx, cy, Math.max(1, Math.round(r / 3)), Math.max(1, Math.round(r / 3)), dark);
}
function flame(g, x, y, t, seed, big = 0) {
  const fl = Math.sin(t * 11 + seed) + Math.sin(t * 6.7 + seed * 2.3);
  const h = 4 + big + (fl > 0.2 ? 1 : 0) + (fl > 1.1 ? 1 : 0);
  const sway = fl > 0.6 ? 1 : fl < -0.9 ? -1 : 0;
  rect(g, x - 1 - big, y - 2, 3 + big * 2, 2, P.red);
  rect(g, x - 1, y - h + 1, 3, h - 2, P.orange);
  rect(g, x, y - h + 2, 1, h - 3, P.amber);
  rect(g, x, y - 3, 1, 1, P.yellow);
  rect(g, x + sway, y - h, 1, 2, P.orange);
  if (fl > 1.3) rect(g, x + sway, y - h - 2, 1, 1, P.amber);
}
function glow(g, x, y, r, rgb, a) {
  for (const [k, al] of [[1, a], [0.68, a], [0.4, a * 1.2]]) {
    g.fillStyle = `rgba(${rgb},${al})`;
    const rr = Math.round(r * k);
    for (let dy = -rr; dy <= rr; dy++) {
      const w = Math.floor(Math.sqrt(rr * rr - dy * dy));
      g.fillRect(Math.round(x - w), Math.round(y + dy), 2 * w + 1, 1);
    }
  }
}

// ── Static background ────────────────────────────────────────────────────────
function buildBackground() {
  const [c, g] = mk(W, H);
  const r = rng(1337);
  rect(g, 0, 0, W, WALL_H, P.navy);
  const beamY = WALL_H - 14;
  for (let row = 0; row * 8 < beamY; row++) {
    const off = row % 2 ? 8 : 0, y = row * 8;
    for (let x = -off; x < W; x += 16) {
      const v = r();
      const base = v < 0.14 ? P.slate : P.steel;
      rect(g, x + 1, y + 1, 14, 6, base);
      rect(g, x + 1, y + 1, 14, 1, base === P.slate ? P.steel : v > 0.75 ? P.silver : P.steel);
      rect(g, x + 1, y + 6, 14, 1, P.slate);
      if (base === P.steel) rect(g, x + 13, y + 2, 2, 4, P.slate);
      if (r() < 0.25) rect(g, x + 3 + ((r() * 9) | 0), y + 3 + ((r() * 2) | 0), 2, 1, P.slate);
      if (r() < 0.06) { rect(g, x + 2, y + 6, 4, 1, P.greenD); rect(g, x + 3, y + 5, 2, 1, P.forest); }
    }
  }
  rect(g, 0, 0, W, 5, P.woodD); rect(g, 0, 0, W, 1, P.wood); rect(g, 0, 5, W, 1, P.plum);
  for (let x = 6; x < W; x += 48) { rect(g, x, 2, 1, 1, P.plum); rect(g, x + 40, 3, 1, 1, P.plum); }
  rect(g, 0, beamY, W, 14, P.wood); rect(g, 0, beamY, W, 1, P.tan); rect(g, 0, beamY + 1, W, 1, P.woodD);
  for (let x = 3; x < W; x += 7) rect(g, x, beamY + 3, 1, 9, P.woodD);
  rect(g, 0, WALL_H - 2, W, 2, P.plum);
  for (let row = 0; row * 8 < H - WALL_H; row++) {
    const y = WALL_H + row * 8; let x = -((r() * 40) | 0);
    while (x < W) {
      const len = 22 + ((r() * 36) | 0), col = r() < 0.5 ? P.skinD : P.wood;
      rect(g, x, y, len, 8, col); rect(g, x, y, len, 1, col === P.wood ? P.skinD : P.tan);
      rect(g, x, y + 7, len, 1, P.woodD); rect(g, x + len - 1, y, 1, 8, P.woodD);
      rect(g, x + 2, y + 3, 1, 1, P.woodD); rect(g, x + len - 4, y + 3, 1, 1, P.woodD);
      if (r() < 0.3) rect(g, x + 6 + ((r() * (len - 12)) | 0), y + 4, 4, 1, col === P.wood ? P.woodD : P.wood);
      x += len;
    }
  }
  g.fillStyle = 'rgba(24,20,37,0.35)'; g.fillRect(0, WALL_H, W, 2); g.fillStyle = 'rgba(24,20,37,0.15)'; g.fillRect(0, WALL_H + 2, W, 3);

  const rx = 168, ry = 148, rw = 176, rh = 72;
  for (let i = 0; i < rh; i += 2) { rect(g, rx - 2, ry + i, 2, 1, P.sand); rect(g, rx + rw, ry + i, 2, 1, P.sand); }
  rect(g, rx, ry, rw, rh, P.crimson); rect(g, rx + 2, ry + 2, rw - 4, rh - 4, P.amber); rect(g, rx + 3, ry + 3, rw - 6, rh - 6, P.red);
  rect(g, rx + 6, ry + 6, rw - 12, rh - 12, P.crimson); rect(g, rx + 7, ry + 7, rw - 14, rh - 14, P.red);
  for (let i = 0; i < 7; i++) { const cx = rx + 18 + i * 22, cy = ry + (rh >> 1); for (let d = 0; d < 5; d++) { rect(g, cx - d, cy - 4 + d, 1, 1, P.amber); rect(g, cx + d, cy - 4 + d, 1, 1, P.amber); rect(g, cx - d, cy + 4 - d, 1, 1, P.amber); rect(g, cx + d, cy + 4 - d, 1, 1, P.amber); } rect(g, cx, cy, 1, 1, P.yellow); }
  for (let i = 10; i < rw - 10; i += 6) { rect(g, rx + i, ry + 4, 2, 1, P.yellow); rect(g, rx + i, ry + rh - 5, 2, 1, P.yellow); }

  for (const wx of [24, 470]) drawWindow(g, wx, 16);
  drawBanner(g, 72, 14, P.red, P.crimson, 'sword');
  drawBanner(g, 124, 14, P.blue, P.ink, 'star');
  drawBanner(g, 280, 14, P.blue, P.ink, 'star');
  drawBanner(g, 332, 14, P.greenD, P.forest, 'sword');
  drawCrest(g, 196, 12);
  drawBoardFrame(g, 388, 18);
  return c;
}
function drawWindow(g, x, y) {
  const w = 22, h = 34;
  blit(g, sprite(w, h, (R) => {
    R(0, 4, w, h - 4, P.woodD); R(2, 1, w - 4, 3, P.woodD); R(4, 0, w - 8, 1, P.woodD);
    R(2, 5, w - 4, h - 8, P.sky); R(4, 2, w - 8, 3, P.sky); R(2, 18, w - 4, h - 21, P.cyan);
    R(4, 9, 5, 1, P.white); R(3, 10, 8, 1, P.white); R(12, 22, 6, 1, P.white); R(11, 23, 8, 1, P.silver);
    R(2, 26, w - 4, 5, P.green); R(2, 28, w - 4, 3, P.greenD); R(5, 25, 4, 1, P.green); R(14, 24, 3, 2, P.forest);
    R(10, 2, 2, h - 5, P.woodD); R(2, 16, w - 4, 2, P.woodD);
    R(3, 5, 1, 10, P.white); R(13, 5, 1, 4, P.white);
    R(-1, h - 3, w + 2, 3, P.tan); R(-1, h - 1, w + 2, 1, P.wood);
  }), x, y);
}
function drawBanner(g, x, y, col, dark, sym) {
  blit(g, sprite(14, 34, (R) => {
    R(-1, 0, 16, 2, P.woodD); R(-1, 0, 1, 2, P.amber); R(14, 0, 1, 2, P.amber);
    R(0, 2, 14, 26, col); R(11, 2, 3, 26, dark); R(0, 2, 1, 26, P.amber); R(13, 2, 1, 26, P.amber);
    for (let i = 0; i < 6; i++) { R(i, 28 + i, 7 - i, 1, i < 5 ? col : P.amber); R(7, 28 + i, 7 - i, 1, i < 5 ? dark : P.amber); }
    if (sym === 'sword') { R(6, 6, 2, 13, P.silver); R(6, 6, 1, 13, P.white); R(3, 17, 8, 2, P.amber); R(6, 19, 2, 4, P.woodD); R(6, 23, 2, 2, P.amber); }
    else { R(6, 6, 2, 12, P.yellow); R(2, 11, 10, 2, P.yellow); R(4, 8, 6, 7, P.amber); R(5, 9, 4, 5, P.yellow); R(6, 10, 2, 3, P.white); R(6, 20, 2, 2, P.amber); }
  }), x, y);
}
function drawCrest(g, x, y) {
  blit(g, sprite(30, 40, (R) => {
    R(-2, 0, 34, 9, P.woodD); R(-1, 1, 32, 7, P.wood); R(-1, 1, 32, 1, P.tan);
    R(3, 11, 24, 16, P.amber); R(4, 12, 22, 14, P.crimson); R(15, 12, 11, 14, P.rust);
    for (let i = 0; i < 9; i++) { R(4 + i, 26 + i, 22 - i * 2, 1, P.amber); if (i < 8) R(5 + i, 26 + i, 20 - i * 2, 1, i < 4 ? P.crimson : P.rust); }
    for (let i = 0; i < 16; i++) { R(7 + i, 13 + i, 1, 1, P.silver); R(22 - i, 13 + i, 1, 1, P.woodD); }
    R(6, 12, 3, 3, P.cyan); R(6, 12, 1, 1, P.white); R(20, 26, 4, 1, P.amber); R(13, 18, 4, 4, P.yellow); R(14, 19, 2, 2, P.white);
  }), x, y);
  drawText(g, 'GUILD', x + 5, y + 3, P.plum); drawText(g, 'GUILD', x + 5, y + 2, P.yellow);
}
const BOARD = { x: 388, y: 18, w: 68, h: 40 };
function drawBoardFrame(g, x, y) {
  blit(g, sprite(BOARD.w, BOARD.h, (R) => {
    R(0, 0, BOARD.w, BOARD.h, P.woodD); R(2, 2, BOARD.w - 4, BOARD.h - 4, P.wood);
    const rr = rng(99); for (let i = 0; i < 90; i++) R(3 + ((rr() * (BOARD.w - 6)) | 0), 3 + ((rr() * (BOARD.h - 6)) | 0), 1, 1, rr() < 0.5 ? P.clay : P.tan);
    R(0, 0, BOARD.w, 1, P.wood); R(0, BOARD.h - 1, BOARD.w, 1, P.plum);
    R(20, -5, 28, 7, P.plum); R(21, -4, 26, 5, P.woodD);
  }), x, y);
  drawText(g, 'QUESTS', x + 23, y - 3, P.yellow);
}

// ── Furniture & props (y-sorted with characters) ─────────────────────────────
function buildProps() {
  const props = [];
  const add = (spr, x, y, sortY, extra = {}) => props.push({ spr, x, y, sortY, ...extra });
  const rr = rng(5);
  add(sprite(38, 56, (R) => {
    R(0, 0, 38, 56, P.woodD); R(2, 2, 34, 52, P.plum); R(0, 0, 38, 2, P.wood); R(0, 0, 2, 56, P.wood);
    for (let s = 0; s < 4; s++) {
      const sy = 2 + s * 13; R(2, sy + 11, 34, 2, P.wood);
      let bx = 3;
      while (bx < 34) {
        const bw = 2 + ((rr() * 2) | 0), bh = 7 + ((rr() * 4) | 0);
        const cols = [P.red, P.blue, P.greenD, P.violet, P.amber, P.crimson, P.sky, P.mauve, P.forest, P.sand];
        const col = cols[(rr() * cols.length) | 0];
        if (rr() < 0.08 && bx < 29) { R(bx, sy + 8, 6, 3, col); R(bx, sy + 9, 6, 1, P.amber); bx += 7; continue; }
        const w2 = Math.min(bw, 35 - bx); R(bx, sy + 11 - bh, w2, bh, col); R(bx, sy + 13 - bh, w2, 1, P.amber);
        bx += bw + (rr() < 0.15 ? 2 : 0);
      }
    }
    R(26, 41, 5, 4, P.sand); R(27, 40, 3, 1, P.white); R(27, 42, 1, 1, P.night); R(29, 42, 1, 1, P.night);
  }), 8, 26, 84);

  add(sprite(84, 22, (R) => {
    R(0, 0, 84, 5, P.tan); R(0, 0, 84, 1, P.sand); R(0, 4, 84, 1, P.skinD);
    R(1, 5, 82, 16, P.wood); R(1, 5, 82, 1, P.woodD);
    for (let i = 0; i < 5; i++) { R(4 + i * 16, 8, 12, 10, P.woodD); R(5 + i * 16, 9, 10, 8, P.clay); R(5 + i * 16, 9, 10, 1, P.tan); R(9 + i * 16, 12, 2, 2, P.amber); }
    R(1, 20, 82, 2, P.plum);
    R(6, -3, 10, 3, P.sand); R(11, -3, 1, 3, P.skinD); R(7, -2, 3, 1, P.slate); R(13, -2, 2, 1, P.slate);
    R(66, -3, 5, 3, P.amber); R(67, -4, 3, 1, P.amber); R(68, -5, 1, 1, P.yellow); R(65, -1, 7, 1, P.woodD);
    R(56, -6, 3, 6, P.green); R(56, -6, 1, 2, P.white); R(57, -7, 1, 1, P.woodD);
    R(22, -2, 8, 2, P.white); R(23, -3, 6, 1, P.silver);
  }), 188, 90, 114, { kind: 'counter' });

  add(sprite(36, 16, (R) => {
    R(0, 0, 36, 4, P.wood); R(0, 0, 36, 1, P.tan); R(1, 4, 34, 2, P.woodD); R(2, 6, 3, 10, P.woodD); R(31, 6, 3, 10, P.woodD);
    R(2, -3, 10, 3, P.red); R(3, -6, 9, 3, P.blue); R(2, -8, 10, 2, P.greenD); R(2, -2, 10, 1, P.amber); R(3, -5, 9, 1, P.sand); R(11, -6, 1, 3, P.ink);
    R(14, -2, 10, 2, P.sand); R(18, -2, 1, 2, P.skinD); R(15, -1, 2, 1, P.slate); R(20, -1, 3, 1, P.slate);
    R(26, -2, 6, 2, P.amber); R(27, -3, 4, 1, P.woodD);
  }), 8, 100, 118, { kind: 'researchDesk' });

  add(sprite(30, 24, (R) => {
    R(2, 12, 2, 12, P.woodD); R(26, 12, 2, 12, P.woodD); R(4, 20, 22, 1, P.woodD);
    R(0, 0, 30, 12, P.woodD); R(1, 1, 28, 10, P.blue); R(1, 1, 28, 1, P.sky);
    R(4, 3, 10, 1, P.cyan); R(4, 3, 1, 6, P.cyan); R(4, 8, 10, 1, P.cyan); R(13, 3, 1, 6, P.cyan); R(7, 5, 4, 2, P.sky);
    R(17, 3, 8, 1, P.silver); R(17, 5, 6, 1, P.silver); R(17, 7, 8, 1, P.silver); R(20, 9, 4, 1, P.cyan);
  }), 118, 102, 128, { kind: 'drafting' });

  add(sprite(42, 18, (R) => {
    R(0, 0, 42, 5, P.wood); R(0, 0, 42, 1, P.tan); R(0, 5, 42, 2, P.woodD); R(2, 7, 3, 11, P.woodD); R(37, 7, 3, 11, P.woodD); R(5, 14, 32, 2, P.woodD);
    R(30, -10, 2, 10, P.slate); R(30, -10, 8, 2, P.slate); R(36, -10, 2, 4, P.slate); R(34, -6, 6, 6, P.navy); R(35, -5, 4, 3, P.amber); R(35, -5, 1, 1, P.yellow);
    R(3, -2, 6, 2, P.steel); R(4, -3, 1, 1, P.steel); R(11, -1, 8, 1, P.woodD); R(11, -2, 2, 1, P.steel);
    R(8, 10, 6, 4, P.slate); R(9, 9, 4, 1, P.slate);
  }), 72, 176, 196, { kind: 'workbench' });

  add(sprite(10, 8, (R) => { R(0, 0, 10, 2, P.woodD); R(0, 0, 10, 1, P.wood); R(1, 2, 1, 6, P.woodD); R(8, 2, 1, 6, P.woodD); R(2, 5, 6, 1, P.woodD); }), 300, 126, 138);

  add(sprite(24, 34, (R) => {
    R(3, 8, 2, 26, P.woodD); R(19, 8, 2, 26, P.woodD); R(11, 4, 2, 26, P.woodD); R(1, 22, 22, 2, P.woodD);
    R(0, 0, 24, 20, P.woodD); R(1, 1, 22, 18, P.sand);
    R(2, 2, 20, 9, P.sky); R(2, 8, 20, 3, P.cyan); R(15, 3, 4, 4, P.yellow); R(16, 4, 2, 2, P.white);
    R(2, 11, 20, 7, P.green); R(5, 9, 8, 3, P.greenD); R(7, 8, 4, 1, P.greenD); R(2, 15, 20, 3, P.forest);
    R(8, 12, 3, 5, P.mauve); R(9, 11, 1, 1, P.pink); R(14, 13, 2, 2, P.red);
  }), 452, 132, 168, { kind: 'easel' });

  add(sprite(22, 18, (R) => {
    R(7, 6, 8, 10, P.steel); R(7, 6, 2, 10, P.silver); R(13, 6, 2, 10, P.slate); R(4, 15, 14, 3, P.slate); R(4, 15, 14, 1, P.steel);
    R(0, 0, 22, 6, P.steel); R(1, 0, 20, 1, P.silver); R(2, 1, 18, 2, P.cyan); R(2, 1, 18, 1, P.sky); R(0, 5, 22, 1, P.slate);
    R(9, 9, 4, 1, P.amber); R(10, 8, 2, 3, P.amber);
  }), 468, 104, 124, { kind: 'font' });

  add(sprite(34, 40, (R) => {
    R(8, 0, 18, 14, P.slate); R(8, 0, 18, 1, P.steel); R(12, 2, 10, 1, P.navy);
    R(0, 14, 34, 26, P.navy);
    for (let yy = 0; yy < 26; yy += 4) for (let xx = (yy / 4) % 2 ? -4 : 0; xx < 34; xx += 8) { const x0 = Math.max(0, xx + 1), x1 = Math.min(34, xx + 7); if (x1 > x0) { R(x0, 14 + yy + 1, x1 - x0, 2, P.slate); R(x0, 14 + yy + 1, x1 - x0, 1, P.steel); } }
    R(6, 24, 22, 12, P.night); R(8, 22, 18, 2, P.night); R(7, 30, 20, 6, P.orange); R(8, 32, 18, 4, P.amber); R(10, 33, 4, 2, P.yellow); R(18, 34, 5, 1, P.yellow);
    R(0, 14, 34, 1, P.steel); R(0, 36, 34, 4, P.ink);
  }), 6, 168, 210, { kind: 'forge' });
  add(sprite(18, 14, (R) => {
    R(5, 8, 8, 6, P.woodD); R(5, 8, 8, 1, P.wood); R(6, 10, 1, 3, P.plum);
    R(0, 0, 16, 3, P.slate); R(0, 0, 16, 1, P.steel); R(-2, 1, 3, 1, P.slate); R(4, 3, 8, 2, P.navy); R(2, 5, 12, 3, P.slate);
    R(3, -1, 7, 1, P.orange); R(4, -1, 4, 1, P.yellow);
  }), 46, 214, 230, { kind: 'anvil' });
  add(sprite(16, 22, (R) => {
    R(0, 18, 16, 4, P.woodD); R(0, 8, 16, 2, P.woodD); R(1, 8, 2, 14, P.woodD); R(13, 8, 2, 14, P.woodD);
    R(4, 0, 2, 18, P.silver); R(4, 0, 1, 18, P.white); R(3, 12, 4, 1, P.amber);
    R(9, 3, 2, 15, P.woodD); R(8, 1, 4, 3, P.slate); R(9, 0, 2, 1, P.steel);
  }), 8, 238, 260);

  add(sprite(28, 22, (R) => {
    R(3, 6, 22, 12, P.ink); R(1, 8, 26, 8, P.ink); R(5, 18, 18, 2, P.ink); R(4, 8, 3, 5, P.navy); R(4, 9, 1, 3, P.slate);
    R(0, 4, 28, 3, P.navy); R(1, 4, 26, 1, P.slate); R(2, 5, 24, 2, P.green); R(4, 5, 8, 1, P.yellow);
    R(4, 20, 2, 2, P.ink); R(22, 20, 2, 2, P.ink);
  }), 458, 198, 222, { kind: 'cauldron' });
  add(sprite(22, 14, (R) => {
    R(0, 4, 22, 3, P.wood); R(0, 4, 22, 1, P.tan); R(1, 7, 2, 7, P.woodD); R(19, 7, 2, 7, P.woodD);
    R(2, 0, 3, 4, P.mauve); R(3, -1, 1, 1, P.silver); R(7, -2, 4, 6, P.cyan); R(8, -3, 2, 1, P.silver); R(8, -1, 1, 2, P.white);
    R(13, 1, 3, 3, P.amber); R(14, 0, 1, 1, P.silver); R(17, 0, 3, 4, P.green);
  }), 424, 206, 222);

  add(sprite(10, 18, (R) => {
    R(4, 6, 2, 10, P.woodD); R(1, 16, 8, 2, P.woodD); R(0, 2, 10, 5, P.woodD); R(1, 1, 8, 3, P.sand); R(5, 1, 1, 3, P.skinD); R(2, 2, 2, 1, P.violet); R(6, 2, 2, 1, P.violet);
  }), 360, 104, 124);

  add(sprite(40, 14, (R) => {
    R(0, 0, 40, 5, P.wood); R(0, 0, 40, 1, P.tan); R(0, 5, 40, 2, P.woodD); R(3, 7, 3, 7, P.woodD); R(34, 7, 3, 7, P.woodD);
    R(5, -5, 4, 5, P.amber); R(5, -6, 4, 2, P.white); R(9, -4, 1, 3, P.amber); R(30, -5, 4, 5, P.amber); R(30, -6, 4, 2, P.white); R(34, -4, 1, 3, P.amber);
    R(15, -3, 10, 3, P.clay); R(16, -4, 8, 1, P.tan); R(17, -3, 1, 1, P.tan); R(21, -3, 1, 1, P.tan);
  }), 196, 246, 262);
  // Gemini's observatory corner: brass telescope on a tripod + star-chart stand
  add(sprite(24, 26, (R) => {
    R(6, 14, 1, 12, P.woodD); R(11, 14, 1, 12, P.woodD); R(16, 14, 1, 12, P.woodD); R(5, 25, 3, 1, P.woodD); R(15, 25, 3, 1, P.woodD);
    R(9, 12, 5, 3, P.amber); R(10, 12, 3, 1, P.yellow);
    R(2, 8, 4, 4, P.amber); R(5, 6, 4, 4, P.amber); R(8, 4, 4, 4, P.amber); R(11, 2, 4, 4, P.amber); R(14, 0, 5, 4, P.amber);
    R(3, 8, 2, 1, P.yellow); R(6, 6, 2, 1, P.yellow); R(9, 4, 2, 1, P.yellow); R(12, 2, 2, 1, P.yellow); R(15, 0, 3, 1, P.yellow);
    R(18, 0, 2, 4, P.woodD); R(19, 1, 1, 2, P.cyan); R(10, 9, 3, 3, P.woodD);
  }), 332, 160, 188, { kind: 'telescope' });
  add(sprite(16, 22, (R) => {
    R(7, 12, 2, 10, P.woodD); R(3, 21, 10, 1, P.woodD);
    R(0, 0, 16, 13, P.woodD); R(1, 1, 14, 11, P.ink);
    R(3, 3, 1, 1, P.yellow); R(6, 5, 1, 1, P.white); R(9, 3, 1, 1, P.cyan); R(12, 6, 1, 1, P.yellow); R(4, 8, 1, 1, P.white); R(10, 9, 1, 1, P.white);
    R(4, 4, 2, 1, P.slate); R(7, 4, 2, 1, P.slate); R(10, 4, 1, 1, P.slate); R(5, 7, 1, 1, P.slate); R(11, 7, 1, 2, P.slate);
    R(1, 1, 14, 1, P.navy);
  }), 376, 154, 178, { kind: 'starchart' });
  const barrel = sprite(14, 16, (R) => { R(1, 0, 12, 16, P.wood); R(0, 2, 14, 12, P.wood); R(10, 1, 3, 14, P.woodD); R(0, 3, 14, 1, P.slate); R(0, 12, 14, 1, P.slate); R(2, 0, 10, 2, P.clay); R(3, 1, 8, 1, P.tan); R(3, 4, 1, 7, P.clay); });
  add(barrel, 132, 250, 266); add(barrel, 146, 256, 272);
  add(sprite(14, 12, (R) => { R(0, 0, 14, 12, P.wood); R(0, 0, 14, 1, P.tan); R(0, 5, 14, 1, P.woodD); R(1, 1, 1, 10, P.clay); R(12, 1, 1, 10, P.woodD); R(2, 2, 10, 2, P.clay); }), 116, 254, 268);
  const plant = sprite(12, 18, (R) => {
    R(2, 11, 8, 7, P.rust); R(2, 11, 8, 2, P.clay); R(3, 13, 1, 4, P.clay);
    R(5, 1, 2, 10, P.greenD); R(1, 3, 4, 3, P.green); R(7, 0, 4, 3, P.green); R(0, 6, 5, 3, P.greenD); R(7, 5, 5, 3, P.green); R(3, 8, 3, 3, P.green); R(8, 2, 1, 1, P.yellow);
  });
  add(plant, 64, 64, 84); add(plant, 330, 64, 84); add(plant, 492, 248, 268); add(plant, 78, 256, 274);
  add(sprite(20, 12, (R) => {
    R(0, 4, 20, 8, P.wood); R(1, 0, 18, 4, P.woodD); R(2, 1, 16, 2, P.wood); R(0, 4, 20, 1, P.amber); R(0, 4, 1, 8, P.amber); R(19, 4, 1, 8, P.amber); R(9, 4, 2, 3, P.yellow); R(9, 6, 2, 1, P.woodD);
  }), 470, 62, 80);
  add(sprite(22, 14, (R) => {
    R(0, 4, 22, 10, P.woodD); R(1, 5, 20, 8, P.wood); R(1, 5, 20, 1, P.tan); R(1, 12, 20, 1, P.plum);
    R(3, 7, 6, 4, P.amber); R(4, 8, 4, 2, P.yellow); R(12, 7, 6, 3, P.steel); R(13, 8, 4, 1, P.silver);
    R(8, 2, 6, 2, P.amber);
  }), 168, 252, 266);
  add(sprite(26, 16, (R) => {
    R(2, 6, 22, 8, P.wood); R(2, 6, 22, 1, P.tan); R(0, 8, 26, 6, P.woodD); R(0, 13, 26, 1, P.plum);
    R(4, 0, 2, 6, P.woodD); R(20, 0, 2, 6, P.woodD); R(6, 2, 14, 2, P.woodD);
    R(8, 9, 4, 2, P.red); R(14, 9, 4, 2, P.steel);
  }), 300, 248, 264);
  return props;
}

let CAT = null;
function catFrames() {
  if (!CAT) CAT = [0, 1].map((k) => sprite(12, 7, (R) => {
    R(1, 2 - k, 9, 5 + k, P.orange); R(0, 4, 2, 3, P.orange); R(8, 1 - k, 4, 4, P.orange); R(8, 0 - k, 1, 1, P.orange); R(11, 0 - k, 1, 1, P.orange);
    R(3, 3, 1, 1, P.clay); R(5, 3, 1, 1, P.clay); R(9, 3 - k, 2, 1, P.woodD); R(0, 6, 8, 1, P.clay); R(10, 4 - k, 1, 1, P.pink);
  }));
  return CAT;
}

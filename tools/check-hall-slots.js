#!/usr/bin/env node
// Standing spots in the hall stay far enough apart that name tags do not overlap.
//   node tools/check-hall-slots.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'roster.js'), 'utf8');
const art = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'art.js'), 'utf8');
const size = art.match(/const W = (\d+), H = (\d+)/);
const W = Number(size[1]), H = Number(size[2]);
assert.ok(W * H >= 384 * 216 * 1.5, 'the room should be at least 1.5× the old 384×216 canvas');

function half(label) {
  const text = String(label).length > 12 ? String(label).slice(0, 11) + '.' : String(label);
  return (Math.max(0, text.length * 4 - 1) + 4) / 2;
}
const people = [];
const re = /id: '([^']+)', name: '([^']+)'(?:, tag: '([^']+)')?[\s\S]*?x: (\d+), y: (\d+), tagDy: (-?\d+)/g;
let m;
while ((m = re.exec(src))) people.push({ id: m[1], label: m[3] || m[2], x: Number(m[4]), y: Number(m[5]), tagDy: Number(m[6]) });
assert.equal(people.length, 13, 'expected the built-in party');
const slots = JSON.parse(src.match(/const RECRUIT_SLOTS = (\[[\s\S]*?\]);/)[1]);
slots.forEach((pair, i) => people.push({ id: 'recruit-' + i, label: 'Recruitname', x: pair[0], y: pair[1], tagDy: 0 }));

function tagTop(p) { return p.y - 31 + p.tagDy; }
for (const p of people) {
  assert.ok(p.x > 20 && p.x < W - 16, p.id + ' x inside the room');
  assert.ok(p.y > 90 && p.y < H - 8, p.id + ' y on the floor');
}
for (let i = 0; i < people.length; i++) {
  for (let j = i + 1; j < people.length; j++) {
    const a = people[i], b = people[j];
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    const tagsOverlap = tagTop(a) < tagTop(b) + 9 && tagTop(b) < tagTop(a) + 9;
    if (tagsOverlap) assert.ok(dx >= half(a.label) + half(b.label) + 2, `${a.id} and ${b.id} name tags overlap`);
    assert.ok(Math.hypot(dx, dy) >= 36, `${a.id} and ${b.id} stand on top of each other`);
  }
}
console.log(`hall slots ok: ${people.length} spots in a ${W}×${H} room`);

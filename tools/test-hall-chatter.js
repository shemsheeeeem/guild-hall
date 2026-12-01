#!/usr/bin/env node
// Pair picker for hall chatter: only Idle, and never the same adventurer twice.
//   node --test tools/test-hall-chatter.js
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const HallChatter = require('../public/js/chatter.js');

const party = [
  { id: 'eva', idle: true },
  { id: 'pixie', idle: false },
  { id: 'ghlie', idle: true },
  { id: 'researchy', idle: true },
  { id: 'cursor', idle: false },
];

test('pickPair only chooses idle adventurers, and never the same one twice', () => {
  const pair = HallChatter.pickPair(party, () => 0);
  assert.deepEqual(pair, ['eva', 'ghlie']);
  assert.notEqual(pair[0], pair[1]);
  for (let k = 0; k < 40; k++) {
    const again = HallChatter.pickPair(party, () => ((k * 17) % 97) / 97);
    assert.ok(again);
    assert.notEqual(again[0], again[1]);
    assert.ok(['eva', 'ghlie', 'researchy'].includes(again[0]));
    assert.ok(['eva', 'ghlie', 'researchy'].includes(again[1]));
    assert.equal(again.includes('pixie'), false);
    assert.equal(again.includes('cursor'), false);
  }
  const busy = party.map((p) => ({ ...p, idle: p.idle && p.id !== 'eva' && p.id !== 'ghlie' }));
  const next = HallChatter.pickPair(busy, () => 0);
  assert.equal(next, null);
  assert.equal(HallChatter.pickPair([{ id: 'sunny', idle: true }], () => 0.4), null);
});

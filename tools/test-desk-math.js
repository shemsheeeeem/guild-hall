#!/usr/bin/env node
'use strict';
const assert = require('node:assert/strict');
const test = require('node:test').test;
const Sched = require('../lib/schedule');
const presets = require('../public/js/role-presets');

test('role presets fit the recruit limits', () => {
  const names = presets.map((p) => p.name);
  for (const want of ['Researcher / fact-checker', 'PC Price Checker', 'Email & SMS copywriter', 'GoHighLevel automation helper', 'Website builder', 'Image maker', 'Code / repo helper', 'General errand runner']) {
    assert.ok(names.includes(want), want);
  }
  assert.equal(presets.length, 8);
  for (const p of presets) {
    assert.ok(p.role.length >= 2 && p.role.length <= 48, p.role);
    assert.ok(p.duty.length >= 8 && p.duty.length <= 400, p.duty);
    assert.match(p.duty, /Philippine|PHP|email|GoHighLevel|website|picture|pull request|odd job|cite/i);
  }
  const prices = presets.find((p) => p.id === 'prices');
  assert.match(prices.duty, /Philippine/);
  assert.match(prices.duty, /PHP/);
});

test('daily schedule uses Asia/Shanghai and does not catch up', () => {
  const late = new Date('2026-06-15T02:00:00Z'); // 10:00 in Shanghai
  const nextLate = Sched.nextDaily('09:00', late);
  assert.equal(nextLate.toISOString(), '2026-06-16T01:00:00.000Z'); // next day 09:00, not a list of missed mornings
  const early = new Date('2026-06-15T00:30:00Z'); // 08:30 in Shanghai
  assert.equal(Sched.nextDaily('09:00', early).toISOString(), '2026-06-15T01:00:00.000Z');
  const parts = Sched.shanghaiParts(nextLate);
  assert.equal(parts.hh, 9);
  assert.equal(parts.mm, 0);
});

test('weekly schedule lands on the chosen Shanghai weekday', () => {
  const wednesday = new Date('2026-06-17T02:00:00Z'); // Wednesday 10:00 Shanghai
  assert.equal(Sched.shanghaiParts(wednesday).iso, 3);
  const next = Sched.nextWeekly(1, '09:00', wednesday); // Monday
  assert.equal(next.toISOString(), '2026-06-22T01:00:00.000Z');
  assert.equal(Sched.shanghaiParts(next).iso, 1);
  const mondayMorning = new Date('2026-06-15T00:30:00Z'); // Monday 08:30
  assert.equal(Sched.nextWeekly(1, '09:00', mondayMorning).toISOString(), '2026-06-15T01:00:00.000Z');
});

test('interval schedule skips missed slots and returns one future time', () => {
  const created = '2026-01-01T00:00:00.000Z';
  const now = new Date(Date.parse(created) + 10.5 * 3600000);
  const next = Sched.nextInterval(1, created, now);
  assert.equal(next.toISOString(), new Date(Date.parse(created) + 11 * 3600000).toISOString());
  assert.ok(next.getTime() - now.getTime() <= 3600000);
  assert.equal(Sched.nextInterval(0.5, created, now), null);
});

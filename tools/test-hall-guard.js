#!/usr/bin/env node
// Memory redaction, handoff rules, and spend limits. No network.
//   node --test tools/test-hall-guard.js
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Guard = require('../lib/guard');

const directory = [
  { id: 'eva', name: 'Eva', canReceive: true },
  { id: 'researchy', name: 'Researchy', canReceive: true },
  { id: 'sunny', name: 'Sunny', canReceive: true },
  { id: 'pixie', name: 'Pixie', canReceive: false },
];

test('redact hides keys, tokens, and long secrets', () => {
  const raw = 'sk-live-abcDEF123456 ghp_abcdefghijklmnopqrstuvwxyz pit-1234567890abcdef password: hunter2 token: abc.def.ghi ' + 'a'.repeat(16) + 'b'.repeat(16) + ' deadbeef'.repeat(8);
  const out = Guard.redact(raw);
  assert.equal(out.includes('sk-live'), false);
  assert.equal(out.includes('ghp_'), false);
  assert.equal(out.includes('pit-'), false);
  assert.equal(out.includes('hunter2'), false);
  assert.equal(out.includes('abc.def.ghi'), false);
  assert.match(out, /\[redacted\]/);
  assert.equal(Guard.redact('Compare the PHP prices.'), 'Compare the PHP prices.');
});

test('reply notes are stripped, capped, and handoffs are separate', () => {
  const lines = ['The short answer.', 'REMEMBER: ' + 'n'.repeat(400)];
  for (let i = 0; i < 6; i++) lines.push(`GUILD-REMEMBER: note ${i}`);
  lines.push('HANDOFF: Sunny :: Write the summary.');
  lines.push('Done.');
  const parsed = Guard.parseReply(lines.join('\n'));
  assert.equal(parsed.notes.length, 5);
  assert.equal(parsed.notes[0].scope, 'self');
  assert.equal(parsed.notes[0].note.length, 300);
  assert.equal(parsed.notes.filter((n) => n.scope === 'guild').length, 4);
  assert.equal(parsed.handoffs.length, 1);
  assert.equal(parsed.handoffs[0].to, 'Sunny');
  assert.equal(parsed.visible.includes('REMEMBER'), false);
  assert.equal(parsed.visible.includes('HANDOFF'), false);
  assert.match(parsed.visible, /The short answer/);
  assert.match(parsed.visible, /Done/);
});

test('memory window is newest first and stays near 4k characters', () => {
  const lines = [];
  for (let i = 0; i < 80; i++) lines.push(`- 2026-06-01: note ${i} ` + 'x'.repeat(80));
  const block = Guard.memoryWindow(lines.join('\n'), '- 2026-06-02: guild oldest\n- 2026-06-03: guild newest', 4000);
  assert.ok(block.length <= 4000);
  assert.match(block, /Adventurer memory \(newest first\)/);
  const first = block.split('\n')[1];
  assert.match(first, /note 79/);
  assert.equal(block.includes('note 0 '), false);
});

test('handoffs reject unknown targets, Researchy-only, closed doors, and ping-pong', () => {
  const base = { allow: true, parentHop: 0, chainBots: ['eva'], childCount: 0, directory };
  assert.equal(Guard.handoffCheck({ ...base, to: 'Researchy-only', task: 'Check the claim.' }).ok, false);
  assert.equal(Guard.handoffCheck({ ...base, to: 'nobody', task: 'Check the claim.' }).ok, false);
  assert.equal(Guard.handoffCheck({ ...base, to: 'Pixie', task: 'Draw the shop.' }).ok, false);
  assert.equal(Guard.handoffCheck({ ...base, to: 'Eva', task: 'Look again.' }).ok, false);
  assert.equal(Guard.handoffCheck({ ...base, allow: false, to: 'Sunny', task: 'Look again.' }).ok, false);
  const ok = Guard.handoffCheck({ ...base, to: 'sunny', task: 'Summarize the note.' });
  assert.equal(ok.ok, true);
  assert.equal(ok.to, 'sunny');
  assert.equal(ok.hop, 1);
  assert.equal(ok.held, undefined);
});

test('handoff caps and send, post, buy, or delete become questions', () => {
  const base = { allow: true, to: 'Sunny', task: 'Summarize the note.', chainBots: ['eva'], childCount: 0, directory };
  const deep = Guard.handoffCheck({ ...base, parentHop: 3 });
  assert.equal(deep.held, 'needs');
  assert.match(deep.question, /3 hops/);
  const many = Guard.handoffCheck({ ...base, parentHop: 1, childCount: 3 });
  assert.equal(many.held, 'needs');
  assert.match(many.question, /3 times/);
  for (const word of ['send', 'post', 'buy', 'delete']) {
    const held = Guard.handoffCheck({ ...base, task: `Please ${word} the receipt.` });
    assert.equal(held.held, 'needs', word);
    assert.match(held.question, /send, post, buy, or delete/);
  }
  const allowed = Guard.handoffCheck({ ...base, parentHop: 2, childCount: 2, task: 'Compare the two prices.' });
  assert.equal(allowed.held, undefined);
  assert.equal(allowed.hop, 3);
});

test('limits hold a quest, and the third repeat in 30 minutes is a loop', () => {
  const now = new Date('2026-06-15T04:00:00Z');
  const quests = [
    { id: 'a', bot: 'eva', task: 'Check the lantern.', status: 'Working', ts: '2026-06-15T03:50:00Z' },
    { id: 'b', bot: 'eva', task: 'check   the lantern.', status: 'Queued', ts: '2026-06-15T03:55:00Z' },
  ];
  const loop = Guard.limitDecision({ engine: 'grokbot', bot: 'eva', task: 'Check the lantern.', now, quests, usage: {}, caps: { perHour: 10, dailyQuests: {}, geminiTokens: null } });
  assert.equal(loop.hold, 'needs');
  assert.match(loop.question, /30 minutes/);
  const hour = [];
  for (let i = 0; i < 10; i++) hour.push({ id: 'h' + i, bot: 'mo', task: 'Errand ' + i, status: 'Done', ts: '2026-06-15T03:30:00Z' });
  const capped = Guard.limitDecision({ engine: 'grokbot', bot: 'mo', task: 'One more.', now, quests: hour, usage: {}, caps: { perHour: 10, dailyQuests: {}, geminiTokens: null } });
  assert.equal(capped.hold, 'limit');
  assert.equal(capped.reason, 'held: limit reached');
  const day = Guard.shanghaiDay(now);
  const usage = { [day]: { gemini: { quests: 2, tokens: 5000, requests: 2 } } };
  const tokens = Guard.limitDecision({ engine: 'gemini', bot: 'gemini', task: 'Read the stars.', now, quests: [], usage, caps: { perHour: 10, dailyQuests: { gemini: null }, geminiTokens: 4000 } });
  assert.equal(tokens.reason, 'held: limit reached');
  const daily = Guard.limitDecision({ engine: 'claude', bot: 'claude', task: 'Read the archive.', now, quests: [], usage: { [day]: { claude: { quests: 1 } } }, caps: { perHour: 10, dailyQuests: { claude: 1 }, geminiTokens: null } });
  assert.equal(daily.reason, 'held: limit reached');
  const open = Guard.limitDecision({ engine: 'grokbot', bot: 'sunny', task: 'A fresh errand.', now, quests: [], usage: {}, caps: { perHour: 10, dailyQuests: {}, geminiTokens: null } });
  assert.equal(open, null);
});

test('a campaign plan checks targets, order, the 8-step cap, and flagged steps', () => {
  const directory = [
    { id: 'eva', name: 'Eva', canReceive: true },
    { id: 'researchy', name: 'Researchy', canReceive: true },
    { id: 'sunny', name: 'Sunny', canReceive: true },
    { id: 'pixie', name: 'Pixie', canReceive: false },
  ];
  const step = (key, to, task, dependsOn) => ({ key, to, task, dependsOn });
  const ok = Guard.validatePlan({
    summary: 'Split the shop work.',
    steps: [step('s0', 'Sunny', 'Compare the prices.', []), step('s1', 'researchy', 'Check the claim.', ['s0'])],
  }, directory);
  assert.equal(ok.error, undefined);
  assert.equal(ok.steps[0].to, 'sunny');
  assert.equal(ok.steps[1].flagged, false);
  assert.deepEqual(ok.steps[1].dependsOn, ['s0']);
  const flagged = Guard.validatePlan({ summary: 'Careful.', steps: [step('s0', 'eva', 'Please send the receipt.', [])] }, directory);
  assert.equal(flagged.steps[0].flagged, true);
  assert.equal(Guard.validatePlan({ summary: 'Nope.', steps: [step('s0', 'Researchy-only', 'Check it.', [])] }, directory).error.includes('real adventurer'), true);
  assert.equal(Guard.validatePlan({ summary: 'Nope.', steps: [step('s0', 'Pixie', 'Draw it.', [])] }, directory).error.includes('does not receive'), true);
  assert.match(Guard.validatePlan({ summary: 'Loop.', steps: [step('s0', 'eva', 'First.', ['s1']), step('s1', 'sunny', 'Second.', ['s0'])] }, directory).error, /earlier keys|cycle/);
  assert.match(Guard.validatePlan({ summary: 'Self.', steps: [step('s0', 'eva', 'Again.', ['s0'])] }, directory).error, /earlier keys|cycle/);
  const eight = [];
  for (let i = 0; i < 8; i++) eight.push(step('s' + i, 'eva', 'Step ' + i, i ? ['s' + (i - 1)] : []));
  assert.equal(Guard.validatePlan({ summary: 'Full.', steps: eight }, directory).error, undefined);
  eight.push(step('s8', 'eva', 'One too many.', []));
  assert.match(Guard.validatePlan({ summary: 'Too many.', steps: eight }, directory).error, /8 steps/);
});

test('a Shanghai day rolls at midnight, and a Claude reset is kept only when it parses', () => {
  assert.equal(Guard.shanghaiDay(new Date('2026-06-15T16:30:00Z')), '2026-06-16');
  assert.equal(Guard.shanghaiDay(new Date('2026-06-15T15:30:00Z')), '2026-06-15');
  const iso = Guard.claudeResetIso("Claude's weekly limit hits until December 7, 2026 9:00 AM");
  const resetDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
  assert.equal(resetDay, '2026-12-07');
  assert.equal(Guard.claudeResetIso('until sometime next week'), '');
});

#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { CLASS_POOL } = require('../public/js/class-pool.js');
const art = fs.readFileSync(path.join(__dirname, '../public/js/art.js'), 'utf8');
const props = new Set([...art.matchAll(/case '([a-z]+)'/g)].map((m) => m[1]));
const hats = new Set(['none', 'hood', 'helmet', 'circlet', 'goggles', 'beret', 'wizard', 'halo', 'twinstar', 'bow', 'pointer', 'antler', 'wide', 'fedora', 'headband']);
const colors = new Set(['rust', 'clay', 'sand', 'tan', 'wood', 'woodD', 'plum', 'crimson', 'red', 'orange', 'amber', 'yellow', 'green', 'greenD', 'forest', 'teal', 'blue', 'sky', 'cyan', 'white', 'silver', 'steel', 'slate', 'navy', 'ink', 'night', 'hot', 'violet', 'mauve', 'pink', 'skin', 'skinD']);
const expect = {
  d4: ['Barbarian', 'Druid', 'Necromancer', 'Rogue', 'Sorcerer', 'Spiritborn', 'Paladin', 'Warlock'],
  d2: ['Amazon', 'Assassin', 'Barbarian', 'Druid', 'Necromancer', 'Paladin', 'Sorceress'],
  d3: ['Barbarian', 'Crusader', 'Demon Hunter', 'Monk', 'Necromancer', 'Witch Doctor', 'Wizard'],
  wow: ['Death Knight', 'Demon Hunter', 'Druid', 'Evoker', 'Hunter', 'Mage', 'Monk', 'Paladin', 'Priest', 'Rogue', 'Shaman', 'Warlock', 'Warrior'],
  eso: ['Arcanist', 'Dragonknight', 'Necromancer', 'Nightblade', 'Sorcerer', 'Templar', 'Warden'],
  dnd: ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'],
  pf2: ['Alchemist', 'Animist', 'Barbarian', 'Bard', 'Champion', 'Cleric', 'Commander', 'Druid', 'Exemplar', 'Fighter', 'Guardian', 'Gunslinger', 'Inventor', 'Investigator', 'Kineticist', 'Magus', 'Monk', 'Necromancer', 'Oracle', 'Psychic', 'Ranger', 'Rogue', 'Runesmith', 'Sorcerer', 'Summoner', 'Swashbuckler', 'Thaumaturge', 'Witch', 'Wizard'],
  ffxiv: ['Paladin', 'Warrior', 'Dark Knight', 'Gunbreaker', 'White Mage', 'Scholar', 'Astrologian', 'Sage', 'Monk', 'Dragoon', 'Ninja', 'Samurai', 'Reaper', 'Viper', 'Beastmaster', 'Bard', 'Machinist', 'Dancer', 'Black Mage', 'Summoner', 'Red Mage', 'Pictomancer', 'Blue Mage'],
  gw2: ['Elementalist', 'Engineer', 'Guardian', 'Mesmer', 'Necromancer', 'Ranger', 'Thief', 'Warrior', 'Revenant'],
};
const problems = [];
const byGame = {};
for (const e of CLASS_POOL) (byGame[e.gameId] || (byGame[e.gameId] = [])).push(e.name);
for (const [game, names] of Object.entries(expect)) {
  const got = byGame[game] || [];
  if (got.join('|') !== names.join('|')) problems.push(game + ' list mismatch\n  expected ' + names.join(', ') + '\n  got      ' + got.join(', '));
}
const extraGames = Object.keys(byGame).filter((g) => !expect[g]);
if (extraGames.length) problems.push('extra games ' + extraGames.join(','));
if (CLASS_POOL.some((e) => e.gameId === 'd4' && e.name === 'Amazon')) problems.push('Diablo IV Amazon is in the pool');
if (!CLASS_POOL.some((e) => e.id === 'd2:amazon')) problems.push('Diablo II Amazon missing');
const ids = new Set();
const keys = new Map();
for (const e of CLASS_POOL) {
  if (ids.has(e.id)) problems.push('duplicate id ' + e.id);
  ids.add(e.id);
  if (e.legacy) {
    if (e.look) problems.push(e.id + ' legacy should not have a look override');
    continue;
  }
  const L = e.look;
  if (!L) { problems.push(e.id + ' missing look'); continue; }
  if (!props.has(L.prop)) problems.push(e.id + ' unknown prop ' + L.prop);
  if (!hats.has(L.hat)) problems.push(e.id + ' unknown hat ' + L.hat);
  for (const k of ['main', 'mainD', 'trim', 'cape', 'sash', 'pants', 'boots', 'mask', 'hatC', 'hatD', 'hatL', 'gem', 'orb', 'skin', 'skinD', 'hair', 'hairD', 'hairL', 'eye', 'arm']) {
    if (L[k] && !colors.has(L[k])) problems.push(e.id + ' bad color ' + k + '=' + L[k]);
  }
  const key = [L.outfit, L.hat, L.prop, L.main, L.mainD, L.trim].join('|');
  if (keys.has(key)) problems.push('same look key ' + e.id + ' and ' + keys.get(key) + ' (' + key + ')');
  keys.set(key, e.id);
  if (!e.blurb) problems.push(e.id + ' missing blurb');
}
const rarity = Object.fromEntries(CLASS_POOL.filter((e) => e.rarity).map((e) => [e.id, e.rarity]));
const wantRarity = { 'pf2:gunslinger': 'uncommon', 'pf2:inventor': 'uncommon', 'pf2:exemplar': 'rare' };
const sameRarity = Object.keys(wantRarity).length === Object.keys(rarity).length && Object.entries(wantRarity).every(([k, v]) => rarity[k] === v);
if (!sameRarity) problems.push('rarity mismatch ' + JSON.stringify(rarity));
const limited = CLASS_POOL.filter((e) => e.limited).map((e) => e.id);
if (limited.join(',') !== 'ffxiv:beastmaster,ffxiv:bluemage') problems.push('limited mismatch ' + limited.join(','));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('pool ok', CLASS_POOL.length, 'entries');

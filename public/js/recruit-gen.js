// Deterministic look + title generator for recruited adventurers.
// Works in the browser (global RecruitGen, uses the palette P from art.js) and in Node (server.js requires it for titles).
(function (root) {
  'use strict';
  const Pool = (typeof module !== 'undefined' && module.exports && typeof require === 'function') ? require('./class-pool.js') : root.ClassPool;
  const CLASS_POOL = (Pool && Pool.CLASS_POOL) || [];
  const GAMES = (Pool && Pool.GAMES) || {};
  function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }
  function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // Official Diablo IV playable classes as of 2026-11-28. Amazon is announced for H1 2027 and is excluded.
  const DIABLO_CLASSES = [
    { id: 'barbarian', name: 'Barbarian', diablo: true, outfit: 'tunic', hat: 'none', prop: 'axe',
      epithets: ['Wrathcaller', 'Bloodhowl', 'Helltamer', 'Ironrage'],
      blurb: 'Unparalleled strength. Wades in with an arsenal and a war cry.',
      sets: [['rust', 'crimson', 'amber'], ['wood', 'woodD', 'tan'], ['clay', 'rust', 'yellow'], ['orange', 'woodD', 'amber']] },
    { id: 'druid', name: 'Druid', diablo: true, outfit: 'robe', hat: 'none', prop: 'staff', orb: 'green',
      epithets: ['Stormshaper', 'Earthwarden', 'Wildheart', 'Oakspeaker'],
      blurb: 'A shapeshifter who commands earth, wind and storm.',
      sets: [['greenD', 'forest', 'amber'], ['forest', 'teal', 'yellow'], ['wood', 'woodD', 'green'], ['teal', 'night', 'green']] },
    { id: 'necromancer', name: 'Necromancer', diablo: true, outfit: 'robe', hat: 'hood', prop: 'skullstaff',
      epithets: ['Bonecaller', 'Shadeweaver', 'Gravecrown', 'Bloodscribe'],
      blurb: 'Conjures a vengeful horde and weaves bone, blood and shadow.',
      sets: [['ink', 'night', 'sand'], ['plum', 'night', 'silver'], ['navy', 'ink', 'crimson'], ['teal', 'night', 'steel']] },
    { id: 'rogue', name: 'Rogue', diablo: true, outfit: 'rogue', hat: 'hood', prop: 'dagger',
      epithets: ['Shadowstep', 'Imbuer', 'Quickblade', 'Nightveil'],
      blurb: 'An agile fighter who mixes blades, poisons and shadow magic.',
      sets: [['navy', 'ink', 'crimson'], ['plum', 'night', 'amber'], ['slate', 'ink', 'cyan'], ['forest', 'teal', 'green']] },
    { id: 'sorcerer', name: 'Sorcerer', diablo: true, outfit: 'robe', hat: 'wizard', prop: 'staff',
      epithets: ['Frostweaver', 'Stormcaller', 'Cinderwright', 'Spellfire'],
      blurb: 'Shapes lightning, ice and fire into whatever the fight needs.',
      sets: [['blue', 'ink', 'cyan'], ['violet', 'plum', 'yellow'], ['sky', 'blue', 'white'], ['crimson', 'plum', 'amber']] },
    { id: 'spiritborn', name: 'Spiritborn', diablo: true, outfit: 'tunic', hat: 'none', prop: 'spear',
      epithets: ['Spiritwalker', 'Jaguar Fang', 'Eagle Eye', 'Guardiankin'],
      blurb: 'A jungle predator who fights with glaives and the four Spirit Guardians.',
      sets: [['forest', 'teal', 'amber'], ['teal', 'night', 'yellow'], ['orange', 'woodD', 'green'], ['greenD', 'forest', 'yellow']] },
    { id: 'paladin', name: 'Paladin', diablo: true, outfit: 'armor', hat: 'helmet', prop: 'shield',
      epithets: ['Oathkeeper', 'Lightwarden', 'Shield of Faith', 'Dawnhammer'],
      blurb: 'A heavily armoured fighter who wields the Light, a hammer and a shield.',
      sets: [['blue', 'ink', 'amber'], ['steel', 'navy', 'yellow'], ['white', 'silver', 'amber'], ['sky', 'blue', 'white']] },
    { id: 'warlock', name: 'Warlock', diablo: true, outfit: 'robe', hat: 'hood', prop: 'tome',
      epithets: ['Hellbinder', 'Veilripper', 'Wrathborn', 'Ashscribe'],
      blurb: 'Bends demons and hellfire to their will, walking a razor’s edge.',
      sets: [['crimson', 'night', 'orange'], ['plum', 'ink', 'hot'], ['ink', 'night', 'red'], ['rust', 'plum', 'amber']] },
  ];
  const CLASS_NAMES = DIABLO_CLASSES.map((d) => d.name);
  function canonicalClass(cls) {
    const c = String(cls || '').trim().toLowerCase();
    return DIABLO_CLASSES.find((d) => d.name.toLowerCase() === c) || null;
  }

  // Archetypes for older custom-class recruits that are not a Diablo IV class.
  const ARCH = [
    { id: 'knight', kw: ['paladin', 'knight', 'warrior', 'fighter', 'guard', 'templar', 'crusader', 'champion', 'soldier', 'barbarian', 'berserker', 'samurai', 'lancer'],
      outfit: 'armor', hat: 'helmet', prop: 'sword', epithets: ['Oathkeeper', 'Shieldbearer', 'Vanguard', 'Ironwall'], blurb: 'Holds the line and takes on the heavy lifting.',
      sets: [['red', 'crimson', 'amber'], ['blue', 'ink', 'silver'], ['sky', 'blue', 'yellow'], ['greenD', 'forest', 'amber']] },
    { id: 'mage', kw: ['mage', 'wizard', 'sorcer', 'warlock', 'witch', 'enchant', 'magus', 'conjur', 'illusion', 'summoner', 'necromancer', 'druid', 'shaman', 'arcan'],
      outfit: 'robe', hat: 'wizard', prop: 'staff', epithets: ['Spellweaver', 'Runecaller', 'Starcaster', 'Hexbinder'], blurb: 'Bends difficult problems with a little magic.',
      sets: [['violet', 'plum', 'yellow'], ['blue', 'ink', 'cyan'], ['teal', 'night', 'green'], ['mauve', 'violet', 'amber']] },
    { id: 'cleric', kw: ['cleric', 'priest', 'healer', 'monk', 'saint', 'oracle', 'acolyte', 'bishop', 'medic', 'nurse', 'angel'],
      outfit: 'robe', hat: 'halo', prop: 'sunstaff', epithets: ['Lifebinder', 'Lightbringer', 'Mender', 'Hearthkeeper'], blurb: 'Patches things up and keeps morale high.',
      sets: [['white', 'silver', 'amber'], ['sand', 'tan', 'red'], ['white', 'steel', 'sky'], ['cyan', 'sky', 'white']] },
    { id: 'rogue', kw: ['rogue', 'assassin', 'thief', 'ninja', 'shadow', 'spy', 'scout', 'bandit', 'pirate', 'hacker', 'stealth'],
      outfit: 'rogue', hat: 'hood', prop: 'dagger', epithets: ['Shadowblade', 'Nightstep', 'Quickfinger', 'Silentedge'], blurb: 'Quiet, quick and good at finding what others miss.',
      sets: [['navy', 'ink', 'crimson'], ['plum', 'night', 'amber'], ['slate', 'ink', 'cyan'], ['forest', 'teal', 'green']] },
    { id: 'ranger', kw: ['ranger', 'hunter', 'archer', 'huntress', 'tracker', 'forager', 'explorer', 'scavenger', 'pathfinder', 'survival'],
      outfit: 'tunic', hat: 'hood', prop: 'longbow', epithets: ['Trailwarden', 'Pathfinder', 'Hawkeye', 'Wildstep'], blurb: 'Scouts ahead and tracks down answers.',
      sets: [['greenD', 'forest', 'amber'], ['wood', 'woodD', 'green'], ['forest', 'teal', 'yellow']] },
    { id: 'bard', kw: ['bard', 'minstrel', 'singer', 'musician', 'poet', 'jester', 'performer', 'skald', 'dancer', 'writer', 'storyteller'],
      outfit: 'dress', hat: 'beret', prop: 'lute', epithets: ['Songspinner', 'Tale-teller', 'Silvertongue', 'Balladeer'], blurb: 'Turns plain words into something people remember.',
      sets: [['mauve', 'violet', 'yellow'], ['red', 'crimson', 'white'], ['sky', 'blue', 'pink'], ['orange', 'rust', 'yellow']] },
    { id: 'smith', kw: ['alchemist', 'artificer', 'engineer', 'smith', 'mechanic', 'inventor', 'tinker', 'builder', 'dwarf', 'crafter', 'architect', 'coder', 'developer', 'programmer', 'technomancer'],
      outfit: 'apron', hat: 'goggles', prop: 'wrench', epithets: ['Gearwright', 'Forgehand', 'Tinkerlord', 'Rivetmaster'], blurb: 'Builds things that work, then makes them work better.',
      sets: [['greenD', 'forest', 'wood'], ['orange', 'rust', 'wood'], ['steel', 'slate', 'amber'], ['sky', 'blue', 'cyan']] },
    { id: 'sage', kw: ['sage', 'scholar', 'librarian', 'scribe', 'researcher', 'analyst', 'lorekeeper', 'philosopher', 'professor', 'historian', 'monarch', 'strategist', 'advisor', 'wise', 'detective'],
      outfit: 'coat', hat: 'circlet', prop: 'tome', epithets: ['Loremaster', 'Truthseeker', 'Inkwise', 'Archivist'], blurb: 'Reads everything twice and remembers it.',
      sets: [['blue', 'ink', 'amber'], ['violet', 'plum', 'cyan'], ['teal', 'night', 'yellow'], ['navy', 'ink', 'silver']] },
  ];
  const GENERIC = { id: 'wanderer', epithets: ['Wayfarer', 'Delver', 'Hearthguard', 'Starborn', 'Trailblazer'], blurb: 'A capable all-rounder with a mind of their own.' };
  const GENERIC_PICKS = ['knight', 'mage', 'rogue', 'ranger', 'bard', 'smith', 'sage', 'cleric'];

  function archetype(cls, name) {
    const exact = canonicalClass(cls);
    if (exact) return exact;
    const c = String(cls || '').toLowerCase();
    for (const a of ARCH) if (a.kw.some((k) => c.includes(k))) return { ...a, matched: true };
    const pick = ARCH.find((a) => a.id === GENERIC_PICKS[hash(String(name || '') + '|' + c) % GENERIC_PICKS.length]);
    return { ...pick, epithets: GENERIC.epithets, blurb: GENERIC.blurb, matched: false };
  }
  const titleCase = (s) => String(s).trim().replace(/\s+/g, ' ').replace(/(^|[\s\-'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  const EPITHETS = ['Oathkeeper', 'Pathfinder', 'Nightstep', 'Dawnblade', 'Hearthward', 'Stormlantern', 'Quickfinger', 'Ironvow', 'Starweaver', 'Mosscloak', 'Brightshield', 'Ashwalker', 'Silverquill', 'Wildmark', 'Cinderhand', 'Glassorb', 'Runehand', 'Trailwhistle', 'Goldmantle', 'Shadowcup', 'Oakbinder', 'Frostnib', 'Bannerhand', 'Emberstep', 'Larkspine', 'Voidlatch', 'Sunmantle', 'Briarhook', 'Mistcrown', 'Keepsake'];
  function poolEntry(cls, game) {
    if (!game) return null;
    const c = String(cls || '').trim().toLowerCase();
    const g = String(game || '').trim().toLowerCase();
    return CLASS_POOL.find((e) => e.name.toLowerCase() === c && (e.game.toLowerCase() === g || e.gameId === g || e.short.toLowerCase() === g)) || null;
  }
  function epithetsFor(id) {
    const h = hash(id);
    return [0, 1, 2].map((i) => EPITHETS[(h + i * 13) % EPITHETS.length]);
  }
  function makeTitle(name, cls, game) {
    const entry = poolEntry(cls, game);
    if (entry && !entry.legacy) {
      const list = epithetsFor(entry.id);
      const r = mulberry(hash(name + '|' + entry.id));
      return `${titleCase(cls)} · ${list[Math.floor(r() * list.length)]}`;
    }
    const a = archetype(cls, name), r = mulberry(hash(name + '|' + cls));
    return `${titleCase(cls)} · ${a.epithets[Math.floor(r() * a.epithets.length)]}`;
  }
  function makeBlurb(name, cls, game) {
    const entry = poolEntry(cls, game);
    if (entry && !entry.legacy && entry.blurb) return entry.blurb;
    return archetype(cls, name).blurb;
  }

  function lookFromPool(name, cls, game, P, id) {
    const entry = poolEntry(cls, game);
    if (!entry || !entry.look || !P) return null;
    const S = entry.look;
    const r = mulberry(hash(String(name).toLowerCase() + '|' + entry.id));
    const col = (k) => P[k];
    const hairs = [['rust', 'crimson', 'clay'], ['yellow', 'amber', 'white'], ['woodD', 'plum', 'wood'], ['silver', 'steel', 'white'], ['night', 'ink', 'navy'], ['pink', 'mauve', 'white'], ['orange', 'rust', 'amber'], ['plum', 'night', 'violet'], ['white', 'silver', 'white'], ['green', 'greenD', 'yellow'], ['cyan', 'sky', 'white']];
    const [h, hd, hl] = S.hair ? [S.hair, S.hairD || S.hair, S.hairL || S.hair] : hairs[Math.floor(r() * hairs.length)];
    const styles = ['short', 'long', 'bob', 'spiky', 'pony'];
    const eyes = ['cyan', 'sky', 'violet', 'greenD', 'amber', 'red', 'blue'];
    const L = {
      id: id || entry.id,
      hair: col(h), hairD: col(hd), hairL: col(hl),
      hairStyle: S.hairStyle || styles[Math.floor(r() * styles.length)],
      eye: col(S.eye || eyes[Math.floor(r() * eyes.length)]),
      outfit: S.outfit, main: col(S.main), mainD: col(S.mainD), trim: col(S.trim),
      hat: S.hat || 'none', prop: S.prop,
    };
    for (const k of ['cape', 'sash', 'pants', 'boots', 'mask', 'hatC', 'hatD', 'hatL', 'gem', 'orb', 'skin', 'skinD', 'arm']) {
      if (S[k]) L[k] = col(S[k]);
    }
    if (S.beard) L.beard = true;
    if (S.specs) L.specs = true;
    if (S.stars) L.stars = true;
    for (const k of Object.keys(L)) if (L[k] == null || L[k] === false) delete L[k];
    return L;
  }
  function makeLook(name, cls, P, id, game) {
    if (game && game !== 'Diablo IV') {
      const pooled = lookFromPool(name, cls, game, P, id);
      if (pooled) return pooled;
    }
    const a = archetype(cls, name), r = mulberry(hash(String(name).toLowerCase() + '|' + String(cls).toLowerCase()));
    const pick = (arr) => arr[Math.floor(r() * arr.length)];
    const col = (k) => P[k];
    const [m, md, tr] = pick(a.sets);
    const hairs = [['rust', 'crimson', 'clay'], ['yellow', 'amber', 'white'], ['woodD', 'plum', 'wood'], ['silver', 'steel', 'white'], ['night', 'ink', 'navy'], ['pink', 'mauve', 'white'], ['orange', 'rust', 'amber'], ['plum', 'night', 'violet'], ['white', 'silver', 'white'], ['green', 'greenD', 'yellow'], ['cyan', 'sky', 'white']];
    const [h, hd, hl] = pick(hairs);
    const styles = ['short', 'long', 'bob', 'spiky', 'pony'];
    const eyes = ['cyan', 'sky', 'violet', 'greenD', 'amber', 'red', 'blue'];
    const skins = [null, null, null, ['skinD', 'wood'], ['tan', 'skinD']];
    const sk = pick(skins);
    const L = {
      id: id || String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      hair: col(h), hairD: col(hd), hairL: col(hl), hairStyle: pick(styles), eye: col(pick(eyes)),
      outfit: a.outfit, main: col(m), mainD: col(md), trim: col(tr), hat: a.hat, prop: a.prop,
    };
    if (sk) { L.skin = col(sk[0]); L.skinD = col(sk[1]); }
    if (a.orb) L.orb = col(a.orb);
    if (a.diablo) {
      if (a.id === 'barbarian') { L.beard = r() < 0.75; L.hairStyle = pick(['short', 'spiky', 'short']); L.pants = col('woodD'); L.boots = col('plum'); L.cape = col(md); }
      else if (a.id === 'druid') { L.sash = col(tr); L.orb = col(pick(['green', 'yellow', 'cyan'])); L.hairStyle = pick(['long', 'spiky', 'short']); if (r() < 0.35) L.beard = true; }
      else if (a.id === 'necromancer') { L.hatL = col('slate'); L.cape = col('ink'); L.sash = col('sand'); if (!L.skin) { L.skin = col('silver'); L.skinD = col('steel'); } }
      else if (a.id === 'rogue') { L.hatL = col('slate'); L.pants = col('ink'); L.boots = col('night'); L.cape = col('ink'); if (r() < 0.45) L.mask = col(pick(['red', 'crimson', 'violet'])); }
      else if (a.id === 'sorcerer') { L.hatC = col(m); L.hatD = col(md); L.orb = col(pick(['cyan', 'yellow', 'pink', 'sky'])); if (r() < 0.45) L.cape = col(md); if (r() < 0.25) L.specs = true; }
      else if (a.id === 'spiritborn') { L.sash = col(tr); L.pants = col('woodD'); L.boots = col('plum'); L.hairStyle = pick(['short', 'spiky', 'pony']); }
      else if (a.id === 'paladin') { L.pants = col('slate'); L.boots = col('plum'); if (r() < 0.5) L.cape = col(md); }
      else if (a.id === 'warlock') { L.hatL = col('crimson'); L.cape = col('ink'); L.sash = col(tr); if (r() < 0.4) { L.hat = 'none'; L.hairStyle = pick(['long', 'short']); } if (!L.skin && r() < 0.4) { L.skin = col('skinD'); L.skinD = col('wood'); } }
    } else {
      if (a.id === 'knight') { L.hairStyle = pick(['short', 'short', 'spiky']); L.beard = r() < 0.3; L.pants = col('slate'); L.boots = col('plum'); if (r() < 0.5) L.cape = col(md); }
      else if (a.id === 'mage') { L.hatC = col(m); L.hatD = col(md); L.orb = col(pick(['cyan', 'pink', 'yellow', 'green'])); if (r() < 0.4) L.specs = true; if (r() < 0.4) L.cape = col(md); }
      else if (a.id === 'cleric') { L.sash = col(tr); }
      else if (a.id === 'rogue') { L.hatL = col('slate'); L.mask = col(pick(['red', 'crimson', 'violet'])); L.pants = col('ink'); L.boots = col('night'); L.cape = col('ink'); }
      else if (a.id === 'ranger') { L.hatL = col('greenD'); L.pants = col('woodD'); L.boots = col('plum'); L.cape = col(md); L.mask = null; L.hat = r() < 0.5 ? 'hood' : 'none'; if (L.hat === 'none') L.hairStyle = pick(['short', 'pony', 'bob']); }
      else if (a.id === 'bard') { L.hatC = col(pick(['red', 'mauve', 'sky', 'hot'])); L.hatD = col('crimson'); L.pants = col('sand'); L.boots = col('woodD'); L.hat = r() < 0.7 ? 'beret' : 'none'; }
      else if (a.id === 'smith') { L.pants = col('woodD'); if (r() < 0.4) L.specs = true; if (r() < 0.3) L.hat = 'none'; }
      else if (a.id === 'sage') { L.hat = r() < 0.5 ? 'circlet' : 'none'; L.gem = col(pick(['cyan', 'pink', 'yellow'])); L.specs = r() < 0.5; L.cape = r() < 0.4 ? col('navy') : undefined; }
      if (!a.matched) { L.hat = pick([L.hat, 'none']); }
    }
    for (const k of Object.keys(L)) if (L[k] == null || L[k] === false) delete L[k];
    return L;
  }

  function recruitLook(rec, P) {
    const stamp = (rec.id || 'recruit') + '~' + hash(String(rec.cls || '') + '|' + String(rec.createdAt || '') + '|' + String(rec.game || ''));
    return makeLook(rec.name, rec.cls, P, stamp, rec.game);
  }
  function describeLook(entry) {
    if (!entry || entry.legacy || !entry.look) {
      const d4 = canonicalClass(entry && entry.name);
      return d4 ? { legacy: true, outfit: d4.outfit, hat: d4.hat, prop: d4.prop, colors: 'procedural Diablo IV sets' } : { legacy: true };
    }
    const S = entry.look;
    return { legacy: false, outfit: S.outfit, hat: S.hat, prop: S.prop, main: S.main, mainD: S.mainD, trim: S.trim, cape: S.cape || '', mask: S.mask || '', hairStyle: S.hairStyle || '', beard: !!S.beard, specs: !!S.specs, stars: !!S.stars };
  }
  const API = { hash, archetype, makeTitle, makeBlurb, makeLook, recruitLook, lookFromPool, poolEntry, describeLook, titleCase, CLASSES: CLASS_NAMES, CLASS_POOL, GAMES, canonicalClass, officialName: (c) => (canonicalClass(c) || {}).name };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.RecruitGen = API;
})(typeof window !== 'undefined' ? window : globalThis);

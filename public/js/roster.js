// The adventurers — one per Grok Bot. x/y = feet position in the 512×288 scene.
'use strict';
const ROSTER = [
  { id: 'eva', name: 'Eva', cls: 'Guild Master', x: 228, y: 126, tagDy: 0,
    role: 'Runs the front desk. Every request lands with Eva first, and she routes it to the right adventurer.',
    look: { hair: P.rust, hairD: P.crimson, hairL: P.clay, hairStyle: 'long', eye: P.greenD, outfit: 'coat', main: P.blue, mainD: P.ink, trim: P.amber, hat: 'circlet', gem: P.cyan, prop: 'quill' } },
  { id: 'researchy', name: 'Researchy', cls: 'Shadow Sage / Assassin', x: 100, y: 126, tagDy: 0,
    role: 'Research and fact-check desk. Live-search hunts, script fact-checks, SEO research and site sourcing. Strikes from the shadows with citations.',
    look: { outfit: 'rogue', main: P.navy, mainD: P.ink, trim: P.crimson, hat: 'hood', hatL: P.slate, mask: P.red, eye: P.cyan, pants: P.ink, boots: P.night, prop: 'dagger', cape: P.ink } },
  { id: 'ghlie', name: 'Ghlie', cls: 'Artificer', x: 100, y: 170, tagDy: 0,
    role: 'GoHighLevel automations: workflows, pipelines, funnels and forms, built like clockwork.',
    look: { hair: P.orange, hairD: P.rust, hairL: P.amber, hairStyle: 'spiky', eye: P.blue, outfit: 'apron', main: P.greenD, mainD: P.forest, trim: P.wood, hat: 'goggles', prop: 'wrench', pants: P.woodD } },
  { id: 'emmie', name: 'Emmie', cls: 'Bard', x: 228, y: 170, tagDy: -2,
    role: 'Wordsmith for email, SMS and LinkedIn copy. Sings your message so people actually read it.',
    look: { hair: P.yellow, hairD: P.amber, hairL: P.white, hairStyle: 'long', eye: P.violet, outfit: 'dress', main: P.mauve, mainD: P.violet, trim: P.yellow, hat: 'beret', hatC: P.red, hatD: P.crimson, prop: 'lute', pants: P.sand, boots: P.woodD } },
  { id: 'webbie', name: 'Webbie', cls: 'Rune Architect', x: 164, y: 126, tagDy: 0,
    role: 'Designs and builds websites, rune by rune: pages, layouts and fixes.',
    look: { hair: P.silver, hairD: P.steel, hairL: P.white, hairStyle: 'bob', eye: P.sky, outfit: 'tunic', main: P.sky, mainD: P.blue, trim: P.cyan, hat: 'none', prop: 'tablet', pants: P.ink } },
  { id: 'pixie', name: 'Pixie', cls: 'Illusionist', x: 420, y: 170, tagDy: 0,
    role: 'Conjures human-looking images: photo-real, documentary and illustrated scenes.',
    look: { hair: P.pink, hairD: P.mauve, hairL: P.white, hairStyle: 'pony', eye: P.violet, outfit: 'robe', main: P.cyan, mainD: P.sky, trim: P.white, sash: P.hot, hat: 'bow', hatC: P.hot, hatD: P.crimson, prop: 'brush' } },
  { id: 'mo', name: 'Mo', cls: 'Enchanter / Mage', x: 292, y: 170, tagDy: -4,
    role: 'Motion graphics and animation. Enchants still things until they move.',
    look: { hair: P.slate, hairD: P.navy, hairStyle: 'short', eye: P.cyan, outfit: 'robe', main: P.violet, mainD: P.plum, trim: P.yellow, hat: 'wizard', hatC: P.violet, hatD: P.plum, prop: 'staff', orb: P.cyan } },
  { id: 'sunny', name: 'Sunny', cls: 'Cleric', x: 420, y: 126, tagDy: -1,
    role: 'General helper. Patches up anything that does not fit another desk.',
    look: { hair: P.amber, hairD: P.orange, hairL: P.yellow, hairStyle: 'bob', eye: P.sky, outfit: 'robe', main: P.white, mainD: P.silver, trim: P.amber, sash: P.sky, hat: 'halo', prop: 'sunstaff' } },
  { id: 'skillsmith', name: 'Skillsmith', cls: 'Blacksmith / Warrior', x: 100, y: 214, tagDy: 0,
    role: 'Forges new skills for the other bots and keeps the old ones sharp.',
    look: { hair: P.woodD, hairD: P.rust, hairStyle: 'short', eye: P.night, outfit: 'armor', main: P.red, mainD: P.crimson, trim: P.amber, hat: 'helmet', beard: true, prop: 'hammer', pants: P.slate, boots: P.plum, skin: P.skinD, skinD: P.wood } },
  { id: 'dreggbot', name: 'dr eggbot', cls: 'Alchemist / Summoner', x: 484, y: 214, tagDy: 0,
    role: 'Designs and hatches new bots. Mixes the brew, then summons them into the guild.',
    look: { hair: P.white, hairD: P.silver, hairStyle: 'spiky', eye: P.greenD, outfit: 'robe', main: P.greenD, mainD: P.forest, trim: P.green, sash: P.amber, hat: 'none', specs: true, prop: 'flask' } },
  { id: 'cursor', name: 'Cursor (coding agent)', tag: 'Cursor', cls: 'Runesmith', x: 164, y: 214, tagDy: -2,
    role: 'Codes and edits the Guild Hall itself, and takes other coding quests. Runs as a Cursor agent through the Grok Bot webhook.',
    look: { hair: P.silver, hairD: P.slate, hairL: P.white, hairStyle: 'short', eye: P.cyan, outfit: 'coat', main: P.ink, mainD: P.night, trim: P.cyan, hat: 'pointer', prop: 'chisel', cape: P.navy, pants: P.night, boots: P.plum } },
  { id: 'gemini', name: 'Gemini', cls: 'Twin Star Oracle / Celestial Mage', engine: 'gemini', x: 356, y: 214, tagDy: -2,
    role: 'Reads the stars for answers. Runs on Google Gemini directly (not Grok Bot): give a quest and the reply lands in the Inbox.',
    look: { hair: P.silver, hairD: P.steel, hairL: P.white, hairStyle: 'pony', eye: P.cyan, outfit: 'robe', main: P.blue, mainD: P.ink, trim: P.silver, sash: P.yellow, hat: 'twinstar', stars: true, prop: 'twinorbs', cape: P.navy } },
  { id: 'claude', name: 'Claude', cls: 'Lorekeeper / Archivist Sage', engine: 'claude', x: 228, y: 214, tagDy: -2,
    role: 'Keeps the guild library and writes careful answers. Runs on Claude (your Pro subscription) directly: give a quest and the reply lands in the Inbox. Weekly limits apply.',
    look: { hair: P.wood, hairD: P.woodD, hairL: P.tan, hairStyle: 'long', eye: P.amber, outfit: 'robe', main: P.clay, mainD: P.rust, trim: P.sand, sash: P.amber, hat: 'circlet', gem: P.amber, prop: 'tome', cape: P.woodD, specs: true } },
];
ROSTER.forEach((r) => { r.engine = r.engine || 'grokbot'; });
ROSTER.forEach((r) => (r.look.id = r.id));

// ── Recruited adventurers ────────────────────────────────────────────────────
// Home spots (feet) on the 512×288 floor, clear of the built-in party.
const RECRUIT_SLOTS = [[292, 126], [356, 126], [484, 126], [164, 170], [356, 170], [484, 170], [292, 214], [420, 214], [100, 258], [164, 258], [228, 258], [292, 258], [356, 258], [420, 258], [484, 258]];
function recruitSpot(slot) {
  if (slot < RECRUIT_SLOTS.length) return RECRUIT_SLOTS[slot];
  const k = slot - RECRUIT_SLOTS.length;
  return [100 + (k % 7) * 64, 126 + ((Math.floor(k / 7) + 1) % 4) * 44];
}
function recruitEntry(rec) {
  const [x, y] = recruitSpot(rec.slot | 0);
  const ascii = String(rec.name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’]/g, "'");
  return {
    id: rec.id, name: rec.name, tag: ascii.length > 12 ? ascii.slice(0, 11) + '.' : ascii, cls: rec.game ? `${rec.cls} · ${rec.game}` : (rec.title || rec.cls), x, y, tagDy: 0,
    engine: rec.engine, role: rec.role || '', mainRole: rec.mainRole || '', shouldDo: rec.shouldDo || '', recruit: true,
    look: RecruitGen.recruitLook(rec, P),
  };
}

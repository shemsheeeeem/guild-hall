// Guild seal pool. Each row is one pull: a game plus a class.
// Looks are original hall pixels (outfit, hat, prop, palette keys). Diablo IV rows
// are legacy: true and keep the existing procedural sprites in recruit-gen.js.
// Do not add Diablo IV Amazon. Rarity is a label only; every row can drop.
(function (root) {
  'use strict';
  const GAMES = {
    d4: { id: 'd4', name: 'Diablo IV', short: 'D4' },
    d2: { id: 'd2', name: 'Diablo II: Resurrected', short: 'D2' },
    d3: { id: 'd3', name: 'Diablo III', short: 'D3' },
    wow: { id: 'wow', name: 'World of Warcraft', short: 'WoW' },
    eso: { id: 'eso', name: 'The Elder Scrolls Online', short: 'ESO' },
    dnd: { id: 'dnd', name: 'Dungeons & Dragons', short: 'D&D' },
    pf2: { id: 'pf2', name: 'Pathfinder 2e', short: 'PF2' },
    ffxiv: { id: 'ffxiv', name: 'Final Fantasy XIV', short: 'FFXIV' },
    gw2: { id: 'gw2', name: 'Guild Wars 2', short: 'GW2' },
  };
  const VISUAL = ['cape', 'sash', 'pants', 'boots', 'mask', 'hatC', 'hatD', 'hatL', 'gem', 'orb', 'skin', 'skinD', 'hair', 'hairD', 'hairL', 'hairStyle', 'eye', 'beard', 'specs', 'stars', 'arm'];
  function slug(name) { return String(name).toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  function row(gameId, name, outfit, hat, prop, main, mainD, trim, blurb, extra) {
    const g = GAMES[gameId];
    const look = { outfit, hat, prop, main, mainD, trim };
    extra = extra || {};
    for (const k of VISUAL) if (extra[k] != null) look[k] = extra[k];
    return {
      id: gameId + ':' + slug(name), name, game: g.name, gameId, short: g.short,
      blurb, look, legacy: false,
      rarity: extra.rarity || null, limited: !!extra.limited,
    };
  }
  function legacy(name) {
    const g = GAMES.d4;
    return { id: 'd4:' + slug(name), name, game: g.name, gameId: 'd4', short: g.short, blurb: null, look: null, legacy: true, rarity: null, limited: false };
  }

  const CLASS_POOL = [
    legacy('Barbarian'), legacy('Druid'), legacy('Necromancer'), legacy('Rogue'),
    legacy('Sorcerer'), legacy('Spiritborn'), legacy('Paladin'), legacy('Warlock'),

    row('d2', 'Amazon', 'tunic', 'none', 'javelin', 'greenD', 'forest', 'amber', 'A spear-thrower who fights in the open.', { cape: 'greenD', hairStyle: 'pony' }),
    row('d2', 'Assassin', 'rogue', 'hood', 'claws', 'plum', 'night', 'violet', 'Claws and shadow, in and out before the mark turns.', { mask: 'violet', pants: 'ink', boots: 'night' }),
    row('d2', 'Barbarian', 'tunic', 'none', 'greatsword', 'clay', 'rust', 'amber', 'A roaring fighter with a sword as tall as the door.', { beard: true, cape: 'rust' }),
    row('d2', 'Druid', 'robe', 'antler', 'totem', 'forest', 'greenD', 'yellow', 'Antlers, oak, and a carved totem that still whispers.', { sash: 'amber' }),
    row('d2', 'Necromancer', 'robe', 'hood', 'bones', 'ink', 'night', 'sand', 'Bone charms rattle under a bone-pale hood.', { cape: 'ink' }),
    row('d2', 'Paladin', 'armor', 'helmet', 'mace', 'blue', 'navy', 'silver', 'Plate and a consecrated mace, held in an old oath.', { cape: 'blue' }),
    row('d2', 'Sorceress', 'robe', 'wizard', 'wand', 'sky', 'blue', 'white', 'A slim wand and a storm caught in the hat brim.', { orb: 'cyan', hatC: 'sky', hatD: 'blue' }),

    row('d3', 'Barbarian', 'tunic', 'none', 'twinaxes', 'orange', 'rust', 'yellow', 'Two axes and no interest in standing still.', { beard: true }),
    row('d3', 'Crusader', 'armor', 'helmet', 'flail', 'silver', 'slate', 'amber', 'A flail, a shield-wall stance, and a crusader’s helm.', { cape: 'crimson' }),
    row('d3', 'Demon Hunter', 'rogue', 'hood', 'crossbow', 'navy', 'ink', 'green', 'A hooded hunter with a crossbow and a green sight-line.', { cape: 'ink', mask: 'greenD' }),
    row('d3', 'Monk', 'tunic', 'none', 'fists', 'clay', 'wood', 'amber', 'Bare fists, wrapped wrists, and a clay tunic.', { hairStyle: 'bald', sash: 'orange', pants: 'woodD' }),
    row('d3', 'Necromancer', 'robe', 'hood', 'scythe', 'violet', 'plum', 'sand', 'A scythe taller than the caster, and a violet shroud.', { cape: 'ink' }),
    row('d3', 'Witch Doctor', 'robe', 'none', 'fetish', 'green', 'teal', 'orange', 'A mask, a jar of charms, and a laugh from the swamp.', { mask: 'greenD' }),
    row('d3', 'Wizard', 'robe', 'wizard', 'handorb', 'violet', 'plum', 'cyan', 'An orb of raw magic, no staff required.', { orb: 'cyan', hatC: 'violet', hatD: 'plum' }),

    row('wow', 'Death Knight', 'armor', 'helmet', 'greatsword', 'sky', 'navy', 'cyan', 'Frost on the plate and a rune-marked greatsword.', { cape: 'ink' }),
    row('wow', 'Demon Hunter', 'tunic', 'none', 'glaive', 'violet', 'night', 'green', 'A glaive and a blindfold cut from fel cloth.', { mask: 'violet', hairStyle: 'bald' }),
    row('wow', 'Druid', 'tunic', 'antler', 'staff', 'green', 'forest', 'amber', 'Antlers and a living staff, still half in the wild.', { orb: 'green', sash: 'green' }),
    row('wow', 'Evoker', 'coat', 'none', 'staff', 'crimson', 'night', 'amber', 'Dragonfire coiled around a red-and-gold staff.', { orb: 'orange', cape: 'crimson', hairStyle: 'long' }),
    row('wow', 'Hunter', 'tunic', 'hood', 'rifle', 'wood', 'forest', 'amber', 'A long rifle, a trail cloak, and mud on the boots.', { cape: 'forest' }),
    row('wow', 'Mage', 'coat', 'wizard', 'staff', 'blue', 'silver', 'cyan', 'A frost-blue coat and a staff capped with winter.', { orb: 'cyan', hatC: 'blue', hatD: 'ink', cape: 'navy' }),
    row('wow', 'Monk', 'tunic', 'headband', 'staff', 'orange', 'red', 'amber', 'A red headband and a staff carried like a brew-kettle.', { hatC: 'red', hatD: 'crimson', sash: 'red', orb: 'amber' }),
    row('wow', 'Paladin', 'armor', 'helmet', 'hammer', 'silver', 'steel', 'yellow', 'A warhammer and plate washed in gold light.', { cape: 'white' }),
    row('wow', 'Priest', 'robe', 'halo', 'sunstaff', 'white', 'silver', 'amber', 'White robes and a sun-disc staff.', { sash: 'yellow' }),
    row('wow', 'Rogue', 'rogue', 'hood', 'dualdaggers', 'forest', 'ink', 'green', 'Two poisoned daggers and a hood the color of leaves.', { mask: 'greenD', pants: 'ink' }),
    row('wow', 'Shaman', 'armor', 'none', 'totem', 'teal', 'navy', 'cyan', 'Mail and a totem that hums with weather.', { sash: 'cyan' }),
    row('wow', 'Warlock', 'robe', 'hood', 'grimoire', 'greenD', 'ink', 'green', 'A fel-green grimoire chained to the wrist.', { cape: 'ink' }),
    row('wow', 'Warrior', 'armor', 'helmet', 'axe', 'crimson', 'rust', 'amber', 'Red plate and a single heavy axe.', { cape: 'crimson' }),

    row('eso', 'Arcanist', 'robe', 'circlet', 'grimoire', 'green', 'teal', 'sand', 'A rune-book and a circlet of green ink.', { gem: 'green' }),
    row('eso', 'Dragonknight', 'armor', 'helmet', 'flamesword', 'crimson', 'orange', 'amber', 'A sword that burns along the edge.', { cape: 'orange' }),
    row('eso', 'Necromancer', 'coat', 'hood', 'scythe', 'plum', 'ink', 'green', 'A long coat and a scythe borrowed from the grave.', { cape: 'night' }),
    row('eso', 'Nightblade', 'rogue', 'hood', 'sickle', 'crimson', 'night', 'red', 'A sickle, a red sash, and no footsteps.', { mask: 'red', cape: 'ink' }),
    row('eso', 'Sorcerer', 'robe', 'none', 'handorb', 'blue', 'navy', 'yellow', 'Lightning packed into a hand-held orb.', { orb: 'yellow', cape: 'navy', hairStyle: 'long' }),
    row('eso', 'Templar', 'armor', 'helmet', 'sunstaff', 'white', 'silver', 'amber', 'Plate and a staff of plain sunlight.', { cape: 'white' }),
    row('eso', 'Warden', 'tunic', 'hood', 'horn', 'forest', 'teal', 'cyan', 'A hunting horn and a cloak the color of pine.', { cape: 'green', sash: 'cyan' }),

    row('dnd', 'Barbarian', 'tunic', 'none', 'greataxe', 'wood', 'woodD', 'rust', 'A greataxe and a temper with no sheath.', { beard: true, cape: 'woodD' }),
    row('dnd', 'Bard', 'dress', 'beret', 'lute', 'mauve', 'violet', 'yellow', 'A lute, a bright beret, and a story for the room.', { hatC: 'red', hatD: 'crimson' }),
    row('dnd', 'Cleric', 'robe', 'circlet', 'mace', 'white', 'silver', 'amber', 'A mace blessed at dawn and a quiet circlet.', { sash: 'amber', gem: 'yellow' }),
    row('dnd', 'Druid', 'tunic', 'hood', 'sickle', 'greenD', 'forest', 'yellow', 'A harvest sickle and a hood full of leaves.', { cape: 'forest' }),
    row('dnd', 'Fighter', 'armor', 'helmet', 'sword', 'steel', 'slate', 'silver', 'Straight sword, closed helm, no speeches.', {}),
    row('dnd', 'Monk', 'tunic', 'none', 'staff', 'wood', 'tan', 'amber', 'A wooden staff and a shaved head.', { hairStyle: 'bald', sash: 'tan', orb: 'amber' }),
    row('dnd', 'Paladin', 'armor', 'helmet', 'banner', 'silver', 'white', 'amber', 'Plate under a white banner of oath.', { cape: 'white' }),
    row('dnd', 'Ranger', 'tunic', 'hood', 'longbow', 'forest', 'greenD', 'amber', 'A longbow and a green trail cloak.', { cape: 'greenD' }),
    row('dnd', 'Rogue', 'rogue', 'hood', 'shortsword', 'slate', 'ink', 'steel', 'A short sword and pockets that were empty a minute ago.', { pants: 'ink', boots: 'night' }),
    row('dnd', 'Sorcerer', 'robe', 'circlet', 'handorb', 'pink', 'violet', 'hot', 'Magic that arrives without a book.', { orb: 'pink', gem: 'hot', hairStyle: 'long' }),
    row('dnd', 'Warlock', 'robe', 'hood', 'pactblade', 'plum', 'ink', 'violet', 'A violet pact-blade and a debt that is not written down.', { cape: 'night' }),
    row('dnd', 'Wizard', 'robe', 'wizard', 'tome', 'navy', 'blue', 'amber', 'A spellbook, spectacles, and a hat that means business.', { hatC: 'navy', hatD: 'ink', specs: true }),

    row('pf2', 'Alchemist', 'apron', 'goggles', 'flask', 'green', 'teal', 'yellow', 'Goggles, an apron, and a flask that should not be shaken.', {}),
    row('pf2', 'Animist', 'robe', 'circlet', 'totem', 'sand', 'teal', 'green', 'A totem of small spirits and a sand-colored robe.', { gem: 'green', sash: 'teal' }),
    row('pf2', 'Barbarian', 'tunic', 'antler', 'greataxe', 'crimson', 'woodD', 'amber', 'Antlers, a greataxe, and a rage with a name.', { beard: true }),
    row('pf2', 'Bard', 'tunic', 'beret', 'harp', 'sky', 'blue', 'pink', 'A hand harp and a beret the color of open sky.', { hatC: 'sky', hatD: 'blue' }),
    row('pf2', 'Champion', 'armor', 'circlet', 'towershield', 'white', 'silver', 'yellow', 'A tower shield and a circlet instead of a closed helm.', { gem: 'yellow', cape: 'white' }),
    row('pf2', 'Cleric', 'robe', 'circlet', 'tome', 'sand', 'white', 'yellow', 'A holy book worn shut with a gold clasp.', { gem: 'amber', sash: 'yellow' }),
    row('pf2', 'Commander', 'coat', 'helmet', 'banner', 'navy', 'crimson', 'silver', 'A navy banner and orders that arrive before the charge.', { cape: 'navy' }),
    row('pf2', 'Druid', 'robe', 'antler', 'sickle', 'green', 'forest', 'amber', 'Antlers over a robe, and a sickle for the briar.', { sash: 'yellow' }),
    row('pf2', 'Exemplar', 'armor', 'circlet', 'spear', 'amber', 'yellow', 'white', 'A golden spear and a circlet that does not belong in a shop.', { cape: 'amber', gem: 'yellow', rarity: 'rare' }),
    row('pf2', 'Fighter', 'armor', 'helmet', 'glaive', 'steel', 'crimson', 'silver', 'A glaive and the patience to use the whole length.', {}),
    row('pf2', 'Guardian', 'armor', 'helmet', 'towershield', 'slate', 'navy', 'blue', 'A blue tower shield that covers the person behind it.', { cape: 'navy' }),
    row('pf2', 'Gunslinger', 'tunic', 'wide', 'pistol', 'wood', 'rust', 'amber', 'A wide hat and a pistol with one careful shot.', { hatC: 'woodD', hatD: 'wood', rarity: 'uncommon' }),
    row('pf2', 'Inventor', 'apron', 'goggles', 'gear', 'orange', 'steel', 'cyan', 'Goggles, a gear the size of a plate, and oil on the cuffs.', { rarity: 'uncommon' }),
    row('pf2', 'Investigator', 'coat', 'fedora', 'spyglass', 'slate', 'navy', 'amber', 'A spyglass, a fedora, and a notebook that is not for you.', { hatC: 'ink', hatD: 'navy', specs: true }),
    row('pf2', 'Kineticist', 'tunic', 'none', 'handorb', 'orange', 'red', 'yellow', 'A bare hand holding a knot of fire.', { orb: 'orange', sash: 'yellow' }),
    row('pf2', 'Magus', 'coat', 'circlet', 'rapier', 'violet', 'ink', 'silver', 'A rapier with a spell still cooling on the blade.', { gem: 'cyan', cape: 'navy' }),
    row('pf2', 'Monk', 'tunic', 'circlet', 'fists', 'white', 'red', 'sand', 'A white tunic, open hands, and a small jade circlet.', { gem: 'green', sash: 'red' }),
    row('pf2', 'Necromancer', 'coat', 'circlet', 'bones', 'sand', 'plum', 'green', 'Bone tokens on a coat, and a circlet of old paper.', { gem: 'green' }),
    row('pf2', 'Oracle', 'robe', 'circlet', 'staff', 'white', 'violet', 'cyan', 'A staff and a circlet for a vision that will not leave.', { orb: 'pink', gem: 'violet' }),
    row('pf2', 'Psychic', 'coat', 'none', 'handorb', 'mauve', 'violet', 'cyan', 'A thought given weight, held like a glass orb.', { orb: 'mauve', specs: true, hairStyle: 'bob' }),
    row('pf2', 'Ranger', 'tunic', 'none', 'crossbow', 'forest', 'tan', 'green', 'A crossbow across the chest and no hood to snag a branch.', { cape: 'forest' }),
    row('pf2', 'Rogue', 'rogue', 'hood', 'rapier', 'plum', 'night', 'red', 'A rapier under a plum hood. The smile is optional.', { cape: 'ink' }),
    row('pf2', 'Runesmith', 'apron', 'goggles', 'rune', 'cyan', 'ink', 'steel', 'A glowing rune-stone and a smith’s apron.', {}),
    row('pf2', 'Sorcerer', 'robe', 'none', 'wand', 'red', 'orange', 'yellow', 'Fire in the blood and a wand that agrees.', { orb: 'orange', hairStyle: 'long' }),
    row('pf2', 'Summoner', 'robe', 'circlet', 'wisp', 'violet', 'plum', 'sand', 'A small wisp that answers when called.', { gem: 'violet' }),
    row('pf2', 'Swashbuckler', 'tunic', 'beret', 'rapier', 'crimson', 'white', 'yellow', 'A red beret, a rapier, and one boot on the table.', { hatC: 'crimson', hatD: 'red', cape: 'crimson' }),
    row('pf2', 'Thaumaturge', 'coat', 'fedora', 'lantern', 'wood', 'amber', 'red', 'A lantern for things that prefer the dark.', { hatC: 'woodD', hatD: 'plum' }),
    row('pf2', 'Witch', 'robe', 'wizard', 'broom', 'greenD', 'ink', 'violet', 'A broom, a green hat, and a familiar that is late.', { hatC: 'greenD', hatD: 'ink' }),
    row('pf2', 'Wizard', 'robe', 'wizard', 'grimoire', 'navy', 'sky', 'white', 'A clasped grimoire and a hat full of stars.', { hatC: 'navy', hatD: 'blue', specs: true }),

    row('ffxiv', 'Paladin', 'armor', 'helmet', 'kiteshield', 'sky', 'white', 'yellow', 'A white kite shield and a sword kept for the oath.', { cape: 'sky' }),
    row('ffxiv', 'Warrior', 'armor', 'none', 'greataxe', 'crimson', 'steel', 'orange', 'Heavy plate and an axe swung from the shoulder.', { beard: true }),
    row('ffxiv', 'Dark Knight', 'armor', 'none', 'greatsword', 'ink', 'night', 'red', 'Black plate, an open helm, and a greatsword that drinks the light.', { cape: 'night', hairStyle: 'long' }),
    row('ffxiv', 'Gunbreaker', 'coat', 'none', 'gunblade', 'white', 'orange', 'steel', 'A gunblade: sword first, shot second.', { cape: 'orange' }),
    row('ffxiv', 'White Mage', 'robe', 'halo', 'staff', 'white', 'silver', 'green', 'White robes, a halo, and a staff tipped in living green.', { orb: 'green', sash: 'green' }),
    row('ffxiv', 'Scholar', 'robe', 'none', 'tome', 'sky', 'white', 'navy', 'A field tome and spectacles over a healer’s robe.', { specs: true, sash: 'blue' }),
    row('ffxiv', 'Astrologian', 'robe', 'wizard', 'cards', 'night', 'violet', 'yellow', 'Star cards and a hat the color of the night sky.', { hatC: 'night', hatD: 'violet', stars: true }),
    row('ffxiv', 'Sage', 'coat', 'none', 'crystals', 'white', 'green', 'cyan', 'A white coat and floating crystals instead of a staff.', { specs: true }),
    row('ffxiv', 'Monk', 'tunic', 'headband', 'fists', 'orange', 'yellow', 'red', 'An orange headband and fists that lead the step.', { hatC: 'orange', hatD: 'red' }),
    row('ffxiv', 'Dragoon', 'armor', 'helmet', 'lance', 'blue', 'sky', 'white', 'A lance with a sky-blue pennant.', { cape: 'blue' }),
    row('ffxiv', 'Ninja', 'rogue', 'hood', 'shuriken', 'ink', 'violet', 'red', 'A hood and a throwing star still spinning.', { mask: 'red' }),
    row('ffxiv', 'Samurai', 'tunic', 'none', 'katana', 'crimson', 'white', 'night', 'A katana, a red sash, and a very straight back.', { sash: 'red' }),
    row('ffxiv', 'Reaper', 'coat', 'none', 'scythe', 'ink', 'hot', 'night', 'A black coat and a scythe with a red edge.', { cape: 'night', mask: 'hot', hairStyle: 'long' }),
    row('ffxiv', 'Viper', 'tunic', 'none', 'twinblades', 'green', 'teal', 'silver', 'Two long blades and a green sash.', { sash: 'green' }),
    row('ffxiv', 'Beastmaster', 'tunic', 'hood', 'whip', 'forest', 'tan', 'amber', 'A whip and a hood for walking beside animals.', { cape: 'wood', limited: true }),
    row('ffxiv', 'Bard', 'tunic', 'beret', 'longbow', 'green', 'yellow', 'white', 'A bow first, a song second, a beret always.', { hatC: 'greenD', hatD: 'forest' }),
    row('ffxiv', 'Machinist', 'coat', 'goggles', 'rifle', 'steel', 'orange', 'cyan', 'Goggles up, rifle down, coat full of tools.', { cape: 'navy' }),
    row('ffxiv', 'Dancer', 'dress', 'bow', 'chakram', 'pink', 'sky', 'white', 'A throwing ring and a ribbon in the hair.', { hatC: 'pink', hatD: 'hot' }),
    row('ffxiv', 'Black Mage', 'robe', 'wizard', 'blackstaff', 'ink', 'night', 'red', 'A black hat, a black robe, and a red coal on the staff.', { orb: 'red', hatC: 'ink', hatD: 'night', cape: 'night' }),
    row('ffxiv', 'Summoner', 'robe', 'none', 'grimoire', 'orange', 'sand', 'amber', 'An orange grimoire with something answering inside it.', { hairStyle: 'long' }),
    row('ffxiv', 'Red Mage', 'coat', 'beret', 'rapier', 'crimson', 'white', 'ink', 'A red coat, a white cuff, and a rapier.', { hatC: 'crimson', hatD: 'night', cape: 'crimson' }),
    row('ffxiv', 'Pictomancer', 'coat', 'beret', 'palette', 'white', 'pink', 'sky', 'A paint palette and a beret dabbed with sky.', { hatC: 'white', hatD: 'sky' }),
    row('ffxiv', 'Blue Mage', 'robe', 'none', 'trident', 'sky', 'blue', 'cyan', 'All-blue robes, a trident, and a mask for the show.', { mask: 'blue', cape: 'blue', limited: true }),

    row('gw2', 'Elementalist', 'robe', 'circlet', 'wand', 'sky', 'white', 'orange', 'A wand that cannot pick a single element.', { orb: 'cyan', stars: true, gem: 'orange' }),
    row('gw2', 'Engineer', 'apron', 'goggles', 'wrench', 'orange', 'steel', 'green', 'A wrench, goggles, and a kit that clicks.', {}),
    row('gw2', 'Guardian', 'armor', 'circlet', 'mace', 'sky', 'white', 'amber', 'Blue-white plate, a circlet, and a mace held like a torch.', { cape: 'white', gem: 'yellow' }),
    row('gw2', 'Mesmer', 'coat', 'fedora', 'rapier', 'mauve', 'violet', 'pink', 'A pink-violet coat and a rapier that might be a copy.', { hatC: 'mauve', hatD: 'violet', cape: 'violet' }),
    row('gw2', 'Necromancer', 'robe', 'hood', 'staff', 'green', 'ink', 'sand', 'A death-green staff and a hood full of sand.', { orb: 'green', cape: 'ink' }),
    row('gw2', 'Ranger', 'tunic', 'none', 'greatbow', 'teal', 'wood', 'green', 'A greatbow and a teal cloak, hood left down.', { cape: 'forest', hairStyle: 'long' }),
    row('gw2', 'Thief', 'rogue', 'hood', 'pistol', 'ink', 'night', 'red', 'A hood and a pistol kept for the second step.', { mask: 'night' }),
    row('gw2', 'Warrior', 'armor', 'helmet', 'twinaxes', 'rust', 'steel', 'yellow', 'Plate and a pair of axes, one for each hand.', { cape: 'rust' }),
    row('gw2', 'Revenant', 'armor', 'helmet', 'mistblade', 'violet', 'night', 'cyan', 'Violet plate and a blade edged in mist.', { cape: 'violet' }),
  ];

  const API = { GAMES, CLASS_POOL };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.ClassPool = API;
})(typeof window !== 'undefined' ? window : globalThis);

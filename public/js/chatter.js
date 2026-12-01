// Idle hall chatter. Pure helpers: who may talk, what they say, and a floor path.
// No network. Loaded as a classic script and as a Node module for tests.
'use strict';
var HallChatter = (function () {
  var BY_ID = {
    eva: ['WHO IS FREE?', 'QUIET DESK.', 'I CAN ROUTE IT.'],
    researchy: ['CITE THE SOURCE.', 'CHECKED TWICE.', 'READ THE NOTE.'],
    ghlie: ['ONE MORE STEP.', 'THE FORM SENDS.', 'PIPELINE HUMS.'],
    emmie: ['SHORTER SUBJECT.', 'THAT LINE SINGS.', 'SOFTEN THE ASK.'],
    webbie: ['MIND THE MARGIN.', 'ONE RUNE OFF.', 'PAGE IS LIVE.'],
    pixie: ['MORE PINK.', 'HOLD STILL.', 'LOVELY LIGHT.'],
    mo: ['MAKE IT MOVE.', 'EIGHT FRAMES.', 'SMOOTH LOOP.'],
    sunny: ['NEED A HAND?', 'ALL MENDED.', 'I CAN PATCH IT.'],
    skillsmith: ['HOLD THE TONGS.', 'SHARP ENOUGH.', 'ONE MORE STRIKE.'],
    dreggbot: ['DO NOT SHAKE IT.', 'BREW IS READY.', 'NEW BOT?'],
    cursor: ['SMALL CHANGE.', 'NO MERGE.', 'RUNE COMPILES.'],
    gemini: ['THE STARS AGREE.', 'I READ THE SKY.', 'TWO ANSWERS.'],
    claude: ['CHECK ARCHIVE.', 'CAREFUL WORDING.', 'CITATION KEPT.'],
  };
  var HINTS = [
    [/research|sage|fact|scholar/, 'researchy'],
    [/bard|copy|word|email|sms/, 'emmie'],
    [/web|page|site|architect/, 'webbie'],
    [/art|image|paint|illusion|pixie/, 'pixie'],
    [/motion|anim/, 'mo'],
    [/gohigh|automat|workflow|pipeline/, 'ghlie'],
    [/code|repo|runesmith|cursor/, 'cursor'],
    [/oracle|star|gemini|celestial/, 'gemini'],
    [/lore|archiv|claude/, 'claude'],
    [/smith|forge|hammer|warrior/, 'skillsmith'],
    [/alchem|brew|summon|egg/, 'dreggbot'],
    [/cleric|heal|helper/, 'sunny'],
    [/guild|master|desk/, 'eva'],
  ];
  var GENERIC = ['WELL MET.', 'AFTER YOU.', 'QUIET HALL.', 'NICE WORK.'];
  var EMOTES = ['heart', 'bang', 'ask', 'note', 'spark'];

  function pick(list, rng) {
    return list[Math.floor(rng() * list.length) % list.length];
  }
  function lineFor(person, rng) {
    var roll = rng || Math.random;
    var id = person && person.id;
    var pool = BY_ID[id];
    if (!pool) {
      var blob = ((person && person.cls) || '') + ' ' + ((person && person.mainRole) || '') + ' ' + ((person && person.role) || '');
      blob = blob.toLowerCase();
      for (var i = 0; i < HINTS.length; i++) if (HINTS[i][0].test(blob)) { pool = BY_ID[HINTS[i][1]]; break; }
    }
    return pick(pool || GENERIC, roll).slice(0, 16);
  }
  function pickPair(people, rng) {
    var roll = rng || Math.random;
    var pool = [];
    for (var i = 0; i < (people || []).length; i++) if (people[i] && people[i].idle) pool.push(people[i]);
    if (pool.length < 2) return null;
    var a = Math.floor(roll() * pool.length);
    var b = Math.floor(roll() * (pool.length - 1));
    if (b >= a) b += 1;
    if (!pool[a] || !pool[b] || pool[a].id === pool[b].id) return null;
    return [pool[a].id, pool[b].id];
  }
  function feetClear(x, y, boxes) {
    if (x < 24 || x > 496 || y < 104 || y > 276) return false;
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return false;
    }
    return true;
  }
  function segmentClear(a, b, boxes) {
    var steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 8));
    for (var i = 0; i <= steps; i++) {
      var x = a.x + (b.x - a.x) * (i / steps);
      var y = a.y + (b.y - a.y) * (i / steps);
      if (!feetClear(x, y, boxes)) return false;
    }
    return true;
  }
  function bubbleHits(x, y, tags) {
    var bubble = { x: x - 38, y: y - 56, w: 76, h: 14 };
    for (var i = 0; i < tags.length; i++) {
      var t = tags[i];
      if (bubble.x < t.x + t.w && t.x < bubble.x + bubble.w && bubble.y < t.y + t.h && t.y < bubble.y + bubble.h) return true;
    }
    return false;
  }
  function meetPoint(from, to, boxes, others, tags) {
    var blocks = boxes || [];
    var crowd = others || [];
    var prefer = from.x <= to.x ? -1 : 1;
    function search(avoidTags) {
      var best = null;
      var bestScore = 1e9;
      for (var side = 36; side <= 108; side += 8) {
        for (var dir = 0; dir < 2; dir++) {
          var sx = (dir ? -prefer : prefer) * side;
          for (var dy = -48; dy <= 80; dy += 8) {
            var x = Math.max(48, Math.min(468, to.x + sx));
            var y = Math.max(118, Math.min(260, to.y + dy));
            var dist = Math.hypot(x - to.x, y - to.y);
            if (dist < 44 || dist > 130) continue;
            if (!feetClear(x, y, blocks)) continue;
            var cramped = false;
            for (var i = 0; i < crowd.length; i++) {
              if (Math.hypot(x - crowd[i].x, y - crowd[i].y) < 36) { cramped = true; break; }
            }
            if (cramped) continue;
            if (avoidTags && bubbleHits(x, y, tags || [])) continue;
            var score = Math.abs(dist - 58) + Math.abs(dy) * 0.2 + (dir ? 6 : 0);
            if (score < bestScore) { bestScore = score; best = { x: x, y: y }; }
          }
        }
      }
      return best;
    }
    return search(true) || search(false) || { x: Math.max(48, Math.min(468, to.x + prefer * 58)), y: Math.max(118, Math.min(260, to.y)) };
  }
  function routeTo(from, goal, boxes) {
    var start = { x: from.x, y: from.y };
    var blocks = boxes || [];
    if (segmentClear(start, goal, blocks)) return [goal];
    var lanes = [140, 188, 236];
    for (var i = 0; i < lanes.length; i++) {
      var p1 = { x: start.x, y: lanes[i] };
      var p2 = { x: goal.x, y: lanes[i] };
      if (segmentClear(start, p1, blocks) && segmentClear(p1, p2, blocks) && segmentClear(p2, goal, blocks)) return [p1, p2, goal];
    }
    return [goal];
  }
  function scriptFor(a, b, rng) {
    var roll = rng || Math.random;
    var n = 2 + (roll() < 0.55 ? 1 : 0);
    var lines = [];
    for (var i = 0; i < n; i++) {
      var who = i % 2 ? b : a;
      if (roll() < 0.3) lines.push({ id: who.id, emote: pick(EMOTES, roll) });
      else lines.push({ id: who.id, text: lineFor(who, roll) });
    }
    return lines;
  }
  return { pickPair: pickPair, lineFor: lineFor, routeTo: routeTo, meetPoint: meetPoint, scriptFor: scriptFor, EMOTES: EMOTES };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = HallChatter;

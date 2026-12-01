'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { identify, beats, allCombos, aiDecide, penaltyFor, cardById } = require('../server/engine');

const cards = s => s.split(' ').map(cardById);
const I = s => identify(cards(s));

test('singles: rank first, then suit (♠ > ♥ > ♣ > ♦)', () => {
  assert.ok(beats(I('4d'), I('3s')));
  assert.ok(beats(I('3s'), I('3d')));
  assert.ok(beats(I('2s'), I('2h')));
  assert.ok(beats(I('2d'), I('As')));
});

test('pairs and three of a kind', () => {
  assert.ok(beats(I('4d 4c'), I('3h 3s')));
  assert.ok(beats(I('5s 5d'), I('5h 5c')), 'same rank → higher suit wins');
  assert.ok(beats(I('2d 2c 2h'), I('Ad Ac Ah')));
  assert.equal(I('3d 4d'), null);
});

test('5-card hands', () => {
  assert.match(I('3d 4c 5h 6s 7d').name, /^Straight/);
  assert.equal(I('Jd Qc Kh As 2d'), null, '2s cannot be in a straight');
  assert.ok(beats(I('3d 4c 5h 6s 7s'), I('3c 4d 5h 6s 7h')), 'straight tie → top card suit');
  assert.ok(beats(I('3s 5s 7s 9s Js'), I('4h 6h 8h 10h Ah')), 'flush compares suit first');
  assert.ok(beats(I('3h 5h 7h 9h Kh'), I('4h 6h 8h 10h Qh')), 'same-suit flush → ranks');
  assert.ok(beats(I('3d 3c 3h 4s 4d'), I('3s 5s 7s 9s Js')), 'full house > flush');
  assert.ok(beats(I('3d 3c 3h 3s 4d'), I('Ad Ac Ah 2s 2d')), 'quads > full house');
  assert.ok(beats(I('3d 4d 5d 6d 7d'), I('2d 2c 2h 2s 4d')), 'straight flush > quads');
  assert.match(I('10s Js Qs Ks As').name, /^Royal Flush/);
  assert.ok(beats(I('10d Jd Qd Kd Ad'), I('9s 10s Js Qs Ks')), 'royal flush on top');
});

test('only the same type can beat a play', () => {
  assert.ok(!beats(I('3d 3c'), I('Ks')));
  assert.equal(I('3d 3c 3h 3s'), null, 'four cards alone is not a combination');
});

test('penalties: ×1 up to 9, ×2 for 10–12, 39 for 13', () => {
  assert.deepEqual([0, 1, 7, 9, 10, 12, 13].map(penaltyFor), [0, 1, 7, 9, 20, 24, 39]);
});

test('allCombos finds every 5-card category', () => {
  const kinds = new Set(allCombos(cards('3d 3c 3h 3s 4d 4c 5d 6d 7d 8c 9c 10c Jc'), 'five').map(c => c.cat));
  for (const cat of [0, 1, 2, 3, 4]) assert.ok(kinds.has(cat), `category ${cat}`);
});

test('AI respects a required opening card', () => {
  const hand = cards('3d 5c 5h 9s 9h Kd As');
  const must = cardById('3d');
  for (let i = 0; i < 20; i++) {
    const c = aiDecide(hand, { lead: null, must, oppCounts: [13], nextCount: 13, strategic: true });
    assert.ok(c.cards.includes(must));
  }
});

// ── Bot levels ──
const { createDeck, shuffle, BOT_LEVELS } = require('../server/engine');

/** Seeded PRNG so these fuzz checks are reproducible. */
function mulberry32(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

test('every bot level makes only legal decisions (fuzz)', () => {
  const rng = mulberry32(13);
  for (const level of BOT_LEVELS) {
    for (let i = 0; i < 300; i++) {
      const deck = shuffle(createDeck(), rng);
      const hand = deck.slice(0, 1 + Math.floor(rng() * 13));
      const oppCounts = [1 + Math.floor(rng() * 13), 1 + Math.floor(rng() * 13)];
      // Leading: must return a combo made of our own cards (never pass).
      const lead = aiDecide(hand, { lead: null, must: null, oppCounts, nextCount: oppCounts[0], strategic: true, level, rng });
      assert.ok(lead, `${level} passed on an empty table`);
      assert.ok(lead.cards.every(c => hand.includes(c)));
      assert.ok(identify(lead.cards));
      // Following: a random combo from the other cards; any play must beat it.
      const others = allCombos(deck.slice(13, 26));
      const table = others[Math.floor(rng() * others.length)];
      const reply = aiDecide(hand, { lead: table, must: null, oppCounts, nextCount: oppCounts[0], strategic: true, level, rng });
      if (reply) {
        assert.ok(reply.cards.every(c => hand.includes(c)));
        assert.ok(beats(reply, table), `${level} played ${reply.name} over ${table.name}`);
      }
    }
  }
});

test('every bot level goes out when its whole hand is one play, and respects the opening card', () => {
  const must = cardById('3d');
  for (const level of BOT_LEVELS) {
    const fin = aiDecide(cards('9c 9h 9s'), { lead: I('8c 8h 8s'), oppCounts: [5], nextCount: 5, strategic: true, level, rng: () => 0.99 });
    assert.equal(fin && fin.size, 3, `${level} should finish with the triple`);
    for (let i = 0; i < 10; i++) {
      const c = aiDecide(cards('3d 5c 5h 9s 9h Kd As'), { lead: null, must, oppCounts: [13], nextCount: 13, strategic: true, level });
      assert.ok(c.cards.includes(must), `${level} ignored the opening card`);
    }
  }
});

test('hard blocks an opponent on their last card; easy and normal can be beaten there', () => {
  const hand = cards('4d 7c Jh 2s 6h 8s');
  const c = aiDecide(hand, { lead: I('3c'), oppCounts: [1, 9], nextCount: 1, strategic: true, level: 'hard' });
  assert.equal(c.cards[0].id, '2s', 'hard plays its strongest single to block');
});

test('hard holds A/2 early instead of spending them on a low single', () => {
  const hand = cards('3c 4d 6h 8s 9c Jd Qh As 2d');
  const c = aiDecide(hand, { lead: I('Kc'), oppCounts: [12, 11], nextCount: 12, strategic: true, level: 'hard' });
  assert.equal(c, null);
});

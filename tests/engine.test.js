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

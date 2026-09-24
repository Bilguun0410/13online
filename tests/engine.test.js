'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { identify, beats, allCombos, aiDecide, penaltyFor, createDeck, shuffle } = require('../public/js/engine.js');

const DECK = createDeck();
const cards = s => s.split(' ').map(id => DECK.find(c => c.id === id));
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

test('penalties', () => {
  assert.deepEqual([0, 1, 7, 9, 10, 12, 13].map(penaltyFor), [0, 1, 7, 9, 20, 24, 39]);
});

test('allCombos finds straights, flushes, full houses, quads', () => {
  const kinds = new Set(allCombos(cards('3d 3c 3h 3s 4d 4c 5d 6d 7d 8c 9c 10c Jc'), 'five').map(c => c.cat));
  for (const cat of [0, 1, 2, 3, 4]) assert.ok(kinds.has(cat), `category ${cat}`);
});

test('simulated AI matches always follow the rules', () => {
  for (let m = 0; m < 150; m++) {
    const n = 2 + (m % 3);
    const P = Array.from({ length: n }, () => ({ score: 0, out: false, hand: [] }));
    let lastWinner = null;
    for (let round = 0; P.filter(p => !p.out).length > 1; round++) {
      assert.ok(round < 200, 'match should end');
      const act = P.map((_, i) => i).filter(i => !P[i].out);
      const deck = shuffle(createDeck());
      act.forEach((pi, k) => (P[pi].hand = deck.slice(k * 13, k * 13 + 13)));
      const next = i => { for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!P[j].out) return j; } };
      let turn = lastWinner;
      if (turn == null) {
        let low = null;
        for (const pi of act) for (const c of P[pi].hand) if (!low || c.p < low.p) { low = c; turn = pi; }
        if (n === 4) assert.equal(low.id, '3d');
      }
      let lead = null, passes = 0, winner = null;
      for (let steps = 0; winner == null; steps++) {
        assert.ok(steps < 2000, 'round should not stall');
        const hand = P[turn].hand;
        const c = aiDecide(hand, {
          lead: lead && lead.combo, strategic: true,
          oppCounts: act.filter(i => i !== turn).map(i => P[i].hand.length),
          nextCount: P[next(turn)].hand.length,
        });
        if (!lead) assert.ok(c, 'the leader must play');
        if (c) {
          assert.ok(identify(c.cards));
          assert.ok(beats(c, lead && lead.combo));
          assert.ok(c.cards.every(x => hand.includes(x)));
          P[turn].hand = hand.filter(x => !c.cards.includes(x));
          lead = { pi: turn, combo: c }; passes = 0;
          if (!P[turn].hand.length) winner = turn; else turn = next(turn);
        } else if (++passes >= act.length - 1) { turn = lead.pi; lead = null; passes = 0; }
        else turn = next(turn);
      }
      for (const pi of act) { P[pi].score += penaltyFor(P[pi].hand.length); if (P[pi].score >= 30) P[pi].out = true; }
      assert.ok(!P[winner].out);
      lastWinner = winner;
    }
  }
});

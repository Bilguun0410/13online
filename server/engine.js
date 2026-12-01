/**
 * Монгол 13 — rules engine (server-side only; pure, no I/O).
 * Card: r = rank index (0 = 3 … 12 = 2), s = suit index (0 = ♦ … 3 = ♠), p = power 0..51, id e.g. "10s".
 */
'use strict';

const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
const RANK_PL = ['3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', 'Jacks', 'Queens', 'Kings', 'Aces', '2s'];
const SUITS = ['d', 'c', 'h', 's'];                 // index = suit strength (♦ < ♣ < ♥ < ♠)
const SUIT_SYM = { d: '♦', c: '♣', h: '♥', s: '♠' };
const SUIT_NAME = { d: 'Diamond', c: 'Club', h: 'Heart', s: 'Spade' };
const TYPE_LABEL = { single: 'single', pair: 'pair', triple: 'three of a kind', five: '5-card hand' };
/** Wire names used in the room state (trick.type / trick.subType). */
const WIRE_TYPE = { single: 'SINGLE', pair: 'PAIR', triple: 'TRIPLE', five: 'FIVE_CARD' };
const WIRE_SUBTYPE = ['STRAIGHT', 'FLUSH', 'FULL_HOUSE', 'FOUR_OF_A_KIND', 'STRAIGHT_FLUSH'];

/** Card: r = rank index (0 = 3 … 12 = 2), s = suit index (0 = ♦ … 3 = ♠), p = power 0..51 */
function createDeck() {
  const d = [];
  for (let r = 0; r < 13; r++) for (let s = 0; s < 4; s++) d.push({ r, s, p: r * 4 + s, id: RANKS[r] + SUITS[s] });
  return d;
}
const cardLabel = c => RANKS[c.r] + SUIT_SYM[SUITS[c.s]];

function rand() {
  if (globalThis.crypto && crypto.getRandomValues) { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] / 4294967296; }
  return Math.random();
}
function shuffle(arr, rng = rand) { // Fisher–Yates
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function mk(type, cat, key, cards, name) {
  return { type, cat, key, cards, name, size: cards.length, maxP: cards[cards.length - 1].p };
}

/** Identify a set of cards as a legal combination, or null. */
function identify(cards) {
  const n = cards.length;
  if (!n) return null;
  const cs = cards.slice().sort((a, b) => a.p - b.p);
  const hi = cs[n - 1];
  const same = cs.every(c => c.r === cs[0].r);
  if (n === 1) return mk('single', 0, [hi.p], cs, `Single ${cardLabel(hi)}`);
  if (n === 2) return same ? mk('pair', 0, [hi.p], cs, `Pair of ${RANK_PL[hi.r]}`) : null;
  if (n === 3) return same ? mk('triple', 0, [hi.r], cs, `Three ${RANK_PL[hi.r]}`) : null;
  if (n !== 5) return null;

  const cnt = new Map();
  for (const c of cs) cnt.set(c.r, (cnt.get(c.r) || 0) + 1);
  const g = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]); // [rank, count]
  const flush = cs.every(c => c.s === cs[0].s);
  const rs = cs.map(c => c.r);
  const straight = g.length === 5 && rs[4] - rs[0] === 4 && rs[4] <= 11; // 2s can't sit in a straight; 10-J-Q-K-A is top

  if (flush && straight) return mk('five', 4, [hi.p], cs, hi.r === 11 ? `Royal Flush ${SUIT_SYM[SUITS[hi.s]]}` : `Straight Flush to ${cardLabel(hi)}`);
  if (g[0][1] === 4) return mk('five', 3, [g[0][0]], cs, `Four ${RANK_PL[g[0][0]]}`);
  if (g[0][1] === 3 && g[1][1] === 2) return mk('five', 2, [g[0][0]], cs, `Full House, ${RANK_PL[g[0][0]]} over ${RANK_PL[g[1][0]]}`);
  if (flush) return mk('five', 1, [hi.s, ...rs.slice().reverse()], cs, `${SUIT_NAME[SUITS[hi.s]]} Flush, ${RANKS[hi.r]}-high`);
  if (straight) return mk('five', 0, [hi.p], cs, `Straight to ${cardLabel(hi)}`);
  return null;
}

function cmpKey(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -1) - (b[i] ?? -1); if (d) return Math.sign(d); }
  return 0;
}
/** Does combo a beat combo b? (b null = empty table) */
function beats(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.type !== b.type) return false;
  if (a.type === 'five' && a.cat !== b.cat) return a.cat > b.cat;
  return cmpKey(a.key, b.key) > 0;
}

function kCombos(arr, k) {
  const out = [], cur = [];
  (function rec(i) {
    if (cur.length === k) { out.push(cur.slice()); return; }
    for (let j = i; j <= arr.length - (k - cur.length); j++) { cur.push(arr[j]); rec(j + 1); cur.pop(); }
  })(0);
  return out;
}

/** Every legal combination in a hand (optionally just one type). */
function allCombos(hand, onlyType = null) {
  const out = [], seen = new Set();
  const push = cards => {
    const c = identify(cards); if (!c) return;
    const k = c.cards.map(x => x.id).join();
    if (seen.has(k)) return; seen.add(k); out.push(c);
  };
  const want = t => !onlyType || onlyType === t;
  const byR = Array.from({ length: 13 }, () => []);
  const byS = Array.from({ length: 4 }, () => []);
  for (const c of hand) { byR[c.r].push(c); byS[c.s].push(c); }

  if (want('single')) hand.forEach(c => push([c]));
  if (want('pair')) byR.forEach(g => g.length >= 2 && kCombos(g, 2).forEach(push));
  if (want('triple')) byR.forEach(g => g.length >= 3 && kCombos(g, 3).forEach(push));
  if (want('five')) {
    for (let r0 = 0; r0 <= 7; r0++) {                                   // straights (3-7 … 10-A)
      const cols = byR.slice(r0, r0 + 5);
      if (cols.some(c => !c.length)) continue;
      (function prod(i, acc) { if (i === 5) return push(acc); for (const c of cols[i]) prod(i + 1, [...acc, c]); })(0, []);
    }
    byS.forEach(g => g.length >= 5 && kCombos(g, 5).forEach(push));    // flushes
    const trips = [], pairs = [];
    byR.forEach(g => { if (g.length >= 3) trips.push(...kCombos(g, 3)); if (g.length >= 2) pairs.push(...kCombos(g, 2)); });
    for (const t of trips) for (const p of pairs) if (t[0].r !== p[0].r) push([...t, ...p]); // full houses
    byR.forEach(g => { if (g.length === 4) hand.forEach(k => { if (k.r !== g[0].r) push([...g, k]); }); }); // quads + kicker
  }
  return out;
}

function penaltyFor(n) {
  if (n <= 0) return 0;
  if (n === 13) return 39;
  if (n >= 10) return n * 2;
  return n;
}

const BOT_LEVELS = ['easy', 'normal', 'hard'];

/**
 * AI decision (pure). ctx: { lead: combo|null, must: card|null (a card the play has to include), oppCounts: number[], nextCount,
 * strategic, level: 'easy'|'normal'|'hard' (default normal), rng }
 * Returns a combo to play, or null to pass. Never passes on an empty table.
 */
function aiDecide(hand, ctx) {
  if (ctx.level === 'easy') return aiEasy(hand, ctx);
  if (ctx.level === 'hard') return aiHard(hand, ctx);
  return aiNormal(hand, ctx);
}

/** Lowest-first ordering cost of a combo for this hand (breaking pairs/triples and spending 2s costs extra). */
function costFn(hand) {
  const size = r => hand.filter(c => c.r === r).length;
  return c => {
    switch (c.type) {
      case 'single': { const x = c.cards[0]; return x.p + (size(x.r) >= 2 ? 30 : 0) + (x.r === 12 ? 25 : 0); }
      case 'pair': return c.maxP + (size(c.cards[0].r) >= 3 ? 20 : 0) + (c.cards[0].r === 12 ? 30 : 0);
      case 'triple': return c.cards[0].r * 4 + (c.cards[0].r === 12 ? 30 : 0);
      default: return c.cat * 60 + c.maxP;
    }
  };
}

/** Easy: finishes when it can, otherwise picks loosely among cheap plays and sometimes passes for no reason. */
function aiEasy(hand, ctx) {
  const rng = ctx.rng || Math.random;
  const cost = costFn(hand);
  const pickLoose = list => { list.sort((a, b) => cost(a) - cost(b)); return list[Math.floor(rng() * Math.min(3, list.length))]; };
  if (!ctx.lead) {
    let all = allCombos(hand);
    if (ctx.must) all = all.filter(c => c.cards.includes(ctx.must));
    return all.find(c => c.size === hand.length) || pickLoose(all.filter(c => c.size <= 3).length ? all.filter(c => c.size <= 3) : all);
  }
  const opts = allCombos(hand, ctx.lead.type).filter(c => beats(c, ctx.lead));
  if (!opts.length) return null;
  const fin = opts.find(c => c.size === hand.length);
  if (fin) return fin;
  if (rng() < 0.3) return null;
  return pickLoose(opts);
}

/**
 * Hard: deterministic and greedier about tempo —
 * dumps big low combos early, blocks anyone on ≤ 2 cards, holds A/2 while nobody is close,
 * and sets up a one-play finish when the rest of the hand is a single combination.
 */
function aiHard(hand, ctx) {
  const minOpp = Math.min(...ctx.oppCounts);
  const cost = costFn(hand);
  const byCost = (a, b) => cost(a) - cost(b);
  const topRank = c => Math.max(...c.cards.map(x => x.r));
  const rest = c => hand.filter(x => !c.cards.includes(x));
  // After this play, could the remainder go out in one go?
  const setsUpFinish = c => { const r = rest(c); return r.length > 0 && r.length <= 5 && !!identify(r); };
  const danger = minOpp <= 2;

  if (!ctx.lead) {
    let all = allCombos(hand);
    if (ctx.must) all = all.filter(c => c.cards.includes(ctx.must));
    const fin = all.find(c => c.size === hand.length);
    if (fin) return fin;
    const setup = all.filter(setsUpFinish).sort(byCost)[0];
    if (setup) return setup;
    if (danger) {
      // Lead something an almost-empty hand can't follow: multi-card first, else our highest single.
      const multi = all.filter(c => c.size > 1).sort((a, b) => b.size - a.size || byCost(a, b));
      if (multi.length) return multi[0];
      return all.sort((a, b) => b.maxP - a.maxP)[0];
    }
    // Shed the most cards per play while keeping A/2 back: big low combos first.
    const low = all.filter(c => topRank(c) <= 10 || hand.length <= 5);
    const pool = low.length ? low : all;
    return pool.sort((a, b) => b.size - a.size || byCost(a, b))[0];
  }

  const opts = allCombos(hand, ctx.lead.type).filter(c => beats(c, ctx.lead));
  if (!opts.length) return null;
  const fin = opts.find(c => c.size === hand.length);
  if (fin) return fin;
  if (danger) return opts.sort((a, b) => b.maxP - a.maxP || byCost(a, b))[0]; // block with our strongest
  const setup = opts.filter(setsUpFinish).sort(byCost)[0];
  if (setup) return setup;
  opts.sort(byCost);
  const choice = opts[0];
  const size = r => hand.filter(c => c.r === r).length;
  if (minOpp > 3 && hand.length > 5 && topRank(choice) >= 11) return null;                          // hold A/2
  if (choice.type === 'single' && size(choice.cards[0].r) >= 2 && hand.length > 7 && minOpp > 4) return null; // don't break sets early
  return choice;
}

/** Normal: the original AI (with a little randomness in when it holds power cards). */
function aiNormal(hand, ctx) {
  const rng = ctx.rng || Math.random;
  const minOpp = Math.min(...ctx.oppCounts);
  const size = r => hand.filter(c => c.r === r).length;
  const cost = c => {
    switch (c.type) {
      case 'single': { const x = c.cards[0]; return x.p + (size(x.r) >= 2 ? 30 : 0) + (x.r === 12 ? 25 : 0); }
      case 'pair': return c.maxP + (size(c.cards[0].r) >= 3 ? 20 : 0) + (c.cards[0].r === 12 ? 30 : 0);
      case 'triple': return c.cards[0].r * 4 + (c.cards[0].r === 12 ? 30 : 0);
      default: return c.cat * 60 + c.maxP;
    }
  };
  const byCost = (a, b) => cost(a) - cost(b);

  if (!ctx.lead) {
    let all = allCombos(hand);
    if (ctx.must) all = all.filter(c => c.cards.includes(ctx.must));
    const fin = all.find(c => c.size === hand.length);
    if (fin) return fin;
    // Opponent about to go out: avoid handing them a cheap single
    if (ctx.nextCount === 1 || minOpp === 1) {
      const multi = all.filter(c => c.size > 1).sort(byCost);
      if (multi.length) return multi[0];
      if (!ctx.must) return all.filter(c => c.type === 'single').sort((a, b) => b.maxP - a.maxP)[0];
    }
    const low = ctx.must || hand.reduce((m, c) => (c.p < m.p ? c : m), hand[0]);
    const withLow = all.filter(c => c.cards.includes(low));
    const pick = t => withLow.filter(c => c.type === t).sort(byCost)[0];
    const five = pick('five');
    if (five && (Math.max(...five.cards.map(c => c.r)) <= 9 || hand.length <= 8)) return five;
    return pick('triple') || pick('pair') || pick('single') || all.sort(byCost)[0];
  }

  const opts = allCombos(hand, ctx.lead.type).filter(c => beats(c, ctx.lead));
  if (!opts.length) return null;
  const fin = opts.find(c => c.size === hand.length);
  if (fin) return fin;
  if (minOpp <= 1 && ctx.lead.type === 'single') return opts.sort((a, b) => b.maxP - a.maxP)[0]; // block
  opts.sort(byCost);
  const choice = opts[0];
  if (ctx.strategic) {
    const topRank = Math.max(...choice.cards.map(c => c.r));
    // Hold A/2 power early on when nobody is close to going out
    if (minOpp > 3 && hand.length > 6 && topRank >= 11 && rng() < 0.55) return null;
    // Don't break a strong hand to beat a single early
    if (choice.type === 'single' && size(choice.cards[0].r) >= 3 && hand.length > 8 && minOpp > 4) return null;
  }
  return choice;
}

const DECK = createDeck();
const CARD_BY_ID = new Map(DECK.map(c => [c.id, c]));
const cardById = id => CARD_BY_ID.get(id) || null;
const THREE_OF_DIAMONDS = '3d';

module.exports = {
  RANKS, SUITS, SUIT_SYM, TYPE_LABEL, WIRE_TYPE, WIRE_SUBTYPE, THREE_OF_DIAMONDS,
  createDeck, cardById, cardLabel, rand, shuffle,
  identify, beats, allCombos, penaltyFor, aiDecide, BOT_LEVELS,
};

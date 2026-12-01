/** Display helpers (presentation only — no rules are decided on the client). */

export const RANK_ORDER = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
export const SUIT_ORDER = ['d', 'c', 'h', 's'];
export const SUIT_SYM = { d: '♦', c: '♣', h: '♥', s: '♠' };
export const SEATS = { 2: ['bottom', 'top'], 3: ['bottom', 'left', 'right'], 4: ['bottom', 'left', 'top', 'right'] };
export const FLY_FROM = { bottom: ['0px', '150px', '-6deg'], top: ['0px', '-150px', '6deg'], left: ['-220px', '0px', '-10deg'], right: ['220px', '0px', '10deg'] };
/** Avatar colours per seat (anime pastels, light → deep): yellow, lavender, pink, mint. */
export const PALETTE = [
  ['var(--color-sun)', 'var(--color-sun-2)'],
  ['var(--color-soft)', 'var(--color-pri)'],
  ['var(--color-acc-soft)', 'var(--color-acc)'],
  ['var(--color-mint-soft)', 'var(--color-mint)'],
];

export const parse = id => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });
export const rankIdx = id => RANK_ORDER.indexOf(id.slice(0, -1));
export const suitIdx = id => SUIT_ORDER.indexOf(id.slice(-1));
export const label = id => id.slice(0, -1) + SUIT_SYM[id.slice(-1)];
export const byRank = (a, b) => rankIdx(a) - rankIdx(b) || suitIdx(a) - suitIdx(b);
export const bySuit = (a, b) => suitIdx(a) - suitIdx(b) || rankIdx(a) - rankIdx(b);

export function colorsFor(order, playerId) {
  const i = (order || []).findIndex(p => p.id === playerId);
  return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
}

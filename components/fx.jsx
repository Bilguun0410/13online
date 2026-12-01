/**
 * Drawn manga effects: impact starbursts and sound-effect (SFX) lettering.
 * Pure SVG/CSS — they animate once on mount, so key them by the event they illustrate.
 */
import { cx } from '@/lib/cx';

/** Deterministic spiky starburst polygon (alternating outer/inner radius with a little wobble). */
function starPoints(spikes, outer, inner, wobble) {
  const pts = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (Math.PI * i) / spikes - Math.PI / 2;
    const r = (i % 2 ? inner : outer) * (1 + Math.sin(i * 2.7) * wobble);
    pts.push(`${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`);
  }
  return pts.join(' ');
}
const OUTER = starPoints(16, 52, 32, 0.12);
const INNER = starPoints(16, 34, 22, 0.1);

export function Burst({ className = '', fill = 'var(--color-sun)', core = 'white' }) {
  return (
    <svg viewBox="-60 -60 120 120" className={className} aria-hidden="true">
      <polygon points={OUTER} fill={fill} stroke="var(--color-ink)" strokeWidth="3" strokeLinejoin="round" />
      <polygon points={INNER} fill={core} />
    </svg>
  );
}

/**
 * Impact = starburst behind the action + SFX lettering slammed on top.
 * Sits inside a `relative` box and never takes pointer events.
 */
export function Impact({ text, tilt = -10, fill, className = '' }) {
  return (
    <div aria-hidden="true" className={cx('pointer-events-none absolute inset-0 z-0', className)}>
      <Burst
        fill={fill}
        className="absolute top-1/2 left-1/2 size-[calc(var(--pw)*3.4)] -translate-1/2 animate-burst"
      />
      <span
        className="absolute -top-4 -right-6 z-20 animate-sfx font-display text-[clamp(22px,4vw,34px)] leading-none whitespace-nowrap text-acc text-outline"
        style={{ '--r': `${tilt}deg` }}
      >
        {text}
      </span>
    </div>
  );
}

/** SFX for a play, by how many cards hit the table. */
export const PLAY_SFX = { 1: 'パシッ!', 2: 'バン!', 3: 'ドン!', 4: 'ドドン!', 5: 'ドドドン!!' };

const FLAME = 'M10 30C3 30 0 24 2 17C4 12 5 8 7 2C8 8 11 10 12 4C16 9 20 15 18 22C17 27 14 30 10 30Z';

/**
 * Cel-shaded flames licking up from the top edge of a `relative` box — a player on a winning streak.
 * Each tongue flickers on its own phase so the row never pulses in sync.
 */
export function Flames({ count = 5, className = '' }) {
  return (
    <div aria-hidden="true" className={cx('pointer-events-none absolute inset-x-3 bottom-[calc(100%-1px)] flex h-7 items-end justify-around', className)}>
      {Array.from({ length: count }, (_, i) => (
        <svg
          key={i} viewBox="0 0 20 30"
          className="h-full w-auto flex-none origin-bottom animate-flicker"
          style={{ '--s': 0.7 + ((i * 7) % 4) / 10, animationDelay: `-${(i * 173) % 600}ms` }}
        >
          <path d={FLAME} fill="var(--color-danger)" stroke="var(--color-ink)" strokeWidth="1.6" strokeLinejoin="round" />
          <path d={FLAME} fill="var(--color-sun-2)" transform="translate(4.5 10) scale(.55)" />
          <path d={FLAME} fill="var(--color-sun)" transform="translate(7 18) scale(.3)" />
        </svg>
      ))}
    </div>
  );
}

import { cx } from '@/lib/cx';
import { SPRITES } from '@/lib/sprites';
import { PixelSprite } from './PixelSprite';

/**
 * Shared UI primitives — manga ink outlines, hard cel shadows, springy presses.
 * Variants pick *one* utility per CSS property (never two competing ones),
 * so callers' extra classes in `className` should only touch properties not set here.
 */

// Press = squash into the shadow (translate onto it, flatten, lose the shadow), release = spring back with overshoot.
const BTN_BASE = 'relative inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap border-ink font-display '
  + 'transition-[translate,scale,box-shadow,background-color] duration-200 ease-spring '
  + 'enabled:hover:-translate-y-0.5 enabled:active:translate-x-1 enabled:active:translate-y-1 enabled:active:scale-x-105 enabled:active:scale-y-90 '
  + 'enabled:active:shadow-none enabled:active:duration-75 '
  + 'disabled:cursor-not-allowed disabled:border-dim disabled:bg-paper-2 disabled:text-dim disabled:shadow-none';
const BTN_SIZE = {
  md: 'rounded-xl border-[3px] px-4 py-2 text-sm',
  sm: 'rounded-lg border-2 px-2.5 py-1 text-xs',
};
const BTN_VARIANT = {
  default: 'bg-white enabled:shadow-ink-sm',
  plain: 'bg-white/70 enabled:shadow-ink-xs enabled:hover:bg-white',
  danger: 'bg-white enabled:shadow-pink-sm',
  primary: 'bg-acc enabled:text-outline-thin enabled:shadow-ink-sm enabled:hover:bg-acc-soft',
};

export function Button({ variant = 'default', size = 'md', muted = false, className = '', type = 'button', ...rest }) {
  const tone = variant === 'primary' ? 'text-white' : muted ? 'text-ink-2' : 'text-ink';
  return <button type={type} className={cx(BTN_BASE, BTN_SIZE[size], BTN_VARIANT[variant], tone, className)} {...rest} />;
}

/** Keyboard hint, drawn as a little pixel keycap. */
export function Kbd({ children }) {
  return (
    <kbd className="rounded border border-b-2 border-current px-1 py-0.5 font-pixel text-[10px] leading-none opacity-70 [@media(hover:none)]:hidden">
      {children}
    </kbd>
  );
}

/** A manga panel: thick ink frame and a hard drop shadow. */
export function Panel({ as: As = 'section', pad = 'px-4 py-3.5', className = '', ...rest }) {
  return <As className={cx('relative rounded-2xl border-[3px] border-ink bg-white shadow-ink', pad, className)} {...rest} />;
}

/** Slanted ink label (left) with optional pixel-font detail (right). */
export function PanelTitle({ title, right }) {
  return (
    <h2 className="mb-3 flex items-center justify-between gap-2">
      <span className="-skew-x-12 bg-ink px-2.5 py-0.5 font-pixel text-sm tracking-wider text-paper uppercase">
        <span className="inline-block skew-x-12">{title}</span>
      </span>
      {right && <span className="font-pixel text-xs text-ink-2">{right}</span>}
    </h2>
  );
}

/** Small corner badge stuck onto a panel, like a manga chapter tab ("1P", "STAGE"). */
export function Badge({ children, tone = 'acc', className = '' }) {
  return (
    <span
      className={cx(
        'absolute -top-4 left-4 z-10 -rotate-3 border-2 border-ink px-2.5 py-0.5 font-pixel text-xs tracking-wider shadow-ink-xs',
        tone === 'acc' ? 'bg-acc text-white' : 'bg-sun text-ink',
        className,
      )}
    >
      {children}
    </span>
  );
}

export const STREAK_MIN = 2; // keep in sync with server/rooms.js
export const onFire = p => !!p && !p.isEliminated && p.streak >= STREAK_MIN;

const TAG_TONE = {
  default: 'bg-white text-ink',
  you: 'bg-sun text-ink',
  lead: 'bg-acc-soft text-ink',
  bot: 'bg-soft text-ink',
  elim: 'bg-danger text-white',
  fire: 'bg-linear-to-b from-sun to-danger text-ink',
};

/** "🔥×3" — shown while a player is on a winning streak (2+ round wins in a row). */
export function StreakTag({ streak }) {
  if (!(streak >= STREAK_MIN)) return null;
  return <span title={`${streak} round wins in a row`}><Tag tone="fire">🔥×{streak}</Tag></span>;
}

export function Tag({ tone = 'default', children }) {
  return (
    <span className={cx('ml-1 inline-block -skew-x-6 border-[1.5px] border-ink px-1.5 align-[1px] font-pixel text-[10px] leading-normal uppercase', TAG_TONE[tone])}>
      {children}
    </span>
  );
}

/**
 * Fighting-game HP bar: penalty points are damage, 30 knocks you out.
 * Segmented, and turns yellow then red as it drains.
 */
export function HpBar({ score, limit, className = '' }) {
  const left = Math.max(0, limit - score) / limit;
  const color = left > 0.5 ? 'bg-mint' : left > 0.25 ? 'bg-sun' : 'bg-danger';
  return (
    <div
      className={cx('relative h-2.5 overflow-hidden rounded-sm border-2 border-ink bg-paper-2', className)}
      role="meter" aria-label="HP" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.max(0, limit - score)}
    >
      <i className={cx('block h-full transition-[width,background-color] duration-700 ease-snap', color)} style={{ width: `${left * 100}%` }} />
      <i className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(90deg,transparent_0_7px,var(--color-ink)_7px_8px)] opacity-20" />
    </div>
  );
}

const AVATAR_SIZE = {
  md: 'size-9 text-base max-table:size-8 max-table:text-sm',
  sm: 'size-7 text-xs',
  lg: 'size-16 text-2xl',
};

/** Player tile: their pixel character on the seat colour (falls back to an initial). */
export function Avatar({ player, colors, size = 'md', className = '' }) {
  const [c1, c2] = colors;
  return (
    <div
      className={cx(
        'grid flex-none place-items-center overflow-hidden rounded-lg border-2 border-ink bg-linear-to-b from-(--c1) from-55% to-(--c2) font-display text-ink',
        AVATAR_SIZE[size], className,
      )}
      style={{ '--c1': c1, '--c2': c2 }}
    >
      {player.character && SPRITES[player.character]
        ? <PixelSprite id={player.character} className="size-[86%] translate-y-[7%]" />
        : (player.isBot ? '🤖' : ([...player.name][0] || '?').toUpperCase())}
    </div>
  );
}

const LEVEL_TONE = { easy: 'bg-mint text-ink', normal: 'bg-sun text-ink', hard: 'bg-danger text-white' };

/** Small read-only CPU difficulty badge. */
export function LevelTag({ level }) {
  if (!level) return null;
  return (
    <span className={cx('ml-1 inline-block -skew-x-6 border-[1.5px] border-ink px-1.5 align-[1px] font-pixel text-[10px] leading-normal uppercase', LEVEL_TONE[level])}>
      {level}
    </span>
  );
}

import { parse, label, SUIT_SYM } from '@/lib/cards';
import { cx } from '@/lib/cx';

// Every card dimension scales from --cw (card width); sizes just rebind it.
const SIZE = {
  hand: 'border-2',                         // --cw from :root
  pile: 'border-2 [--cw:var(--pw)]',
  mini: 'border-[1.5px] [--cw:20px]',       // round-result "cards left" strip: corner only
};

export function Card({ id, size = 'hand', selected = false, className = '', ...rest }) {
  const { rank, suit } = parse(id);
  const sym = SUIT_SYM[suit];
  const red = suit === 'd' || suit === 'h';
  const mini = size === 'mini';
  const face = ['J', 'Q', 'K'].includes(rank);

  return (
    <div
      aria-label={label(id)}
      className={cx(
        'relative h-[calc(var(--cw)*1.4)] w-(--cw) flex-none rounded-[calc(var(--cw)*0.12)] border-ink bg-card-face select-none',
        'transition-[translate,box-shadow] duration-300 ease-spring',
        red ? 'text-card-red' : 'text-card-black',
        mini ? 'shadow-card-mini' : selected ? 'shadow-card-sel' : 'shadow-card',
        SIZE[size],
        className,
      )}
      {...rest}
    >
      <Corner rank={rank} sym={sym} mini={mini} />
      {!mini && (face
        ? (
          // Court cards: big manga-lettered rank inside a pink frame
          <div className="pointer-events-none absolute inset-0 grid place-items-center font-display text-[calc(var(--cw)*0.44)] leading-none after:absolute after:inset-x-[calc(var(--cw)*0.2)] after:inset-y-[calc(var(--cw)*0.28)] after:rounded after:border-2 after:border-acc after:opacity-60">
            {rank}
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-[calc(var(--cw)*0.56)] leading-none">{sym}</div>
        ))}
      {!mini && <Corner rank={rank} sym={sym} bottom />}
    </div>
  );
}

function Corner({ rank, sym, mini = false, bottom = false }) {
  return (
    <div
      className={cx(
        'absolute flex flex-col items-center leading-[.92] font-extrabold tracking-[-.03em]',
        mini ? 'text-[9.5px]' : 'text-[calc(var(--cw)*0.27)]',
        bottom
          ? 'right-[calc(var(--cw)*0.07)] bottom-[calc(var(--cw)*0.06)] rotate-180'
          : 'top-[calc(var(--cw)*0.06)] left-[calc(var(--cw)*0.07)]',
      )}
    >
      <span>{rank}</span>
      <span className={mini ? 'text-[8.5px]' : 'text-[calc(var(--cw)*0.22)]'}>{sym}</span>
    </div>
  );
}

'use client';
import { useEffect, useState } from 'react';
import { cx } from '@/lib/cx';

/** Show a player's latest voice line for a few seconds after it arrives (keyed by its seq). */
export function useFreshQuote(quote, ms = 3200) {
  const [shown, setShown] = useState(null);
  const seq = quote?.seq;
  useEffect(() => {
    if (!seq) return;
    setShown(quote);
    const t = setTimeout(() => setShown(null), ms);
    return () => clearTimeout(t);
    // keyed by seq on purpose: every broadcast sends a new quote object, but only a new seq is a new line
  }, [seq, ms]);
  return shown;
}

const TONE_BG = {
  win_round: 'bg-sun', champion: 'bg-sun', streak: 'bg-sun', boast: 'bg-sun', trick_won: 'bg-sun-pale', bomb: 'bg-sun-pale', power: 'bg-sun-pale', last_card: 'bg-acc-soft',
  lose_round: 'bg-white', big_loss: 'bg-acc-soft', ko: 'bg-acc-soft', // opaque: the tail inherits this colour
};

/**
 * Manga speech balloon that grows upward from its anchor, with a tail at the bottom.
 * Position it with `className` (e.g. "right-2 bottom-[calc(100%-6px)]").
 */
export function SpeechBubble({ quote, className = '', tail = 'left-4' }) {
  if (!quote) return null;
  return (
    <div
      key={quote.seq}
      role="status"
      className={cx(
        'pointer-events-none absolute z-20 w-max max-w-44 animate-pop rounded-2xl border-2 border-ink px-2.5 py-1 text-center font-display text-[11px] leading-snug text-ink shadow-ink-xs',
        'after:absolute after:-bottom-1.75 after:size-3 after:rotate-45 after:border-r-2 after:border-b-2 after:border-ink after:bg-inherit',
        TONE_BG[quote.event] || 'bg-white',
        tail === 'right-4' ? 'after:right-4' : 'after:left-4',
        className,
      )}
    >
      {quote.emote && <span className="mr-1 inline-block animate-bob">{quote.emote}</span>}
      {quote.text}
    </div>
  );
}

/** Static quote line for result lists: “text” emote */
export function QuoteLine({ quote, className = '' }) {
  if (!quote) return null;
  return (
    <div className={cx('mt-1 inline-block -skew-x-6 rounded-md border-[1.5px] border-ink bg-white px-2 py-0.5 text-xs font-bold text-ink-2', className)}>
      <span className="inline-block skew-x-6">“{quote.text}” {quote.emote}</span>
    </div>
  );
}

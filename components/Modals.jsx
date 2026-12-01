'use client';
import { useEffect, useState } from 'react';
import { Card } from './Card';
import { Burst } from './fx';
import { Avatar, Button, Tag } from './ui';
import { QuoteLine } from './Quote';
import { cx } from '@/lib/cx';
import { colorsFor } from '@/lib/cards';

const KICKER = 'font-pixel text-xs tracking-[.3em] text-acc uppercase';
const TITLE = 'mt-1 -skew-x-6 font-display text-2xl leading-tight';
const SUB = 'mt-1.5 text-sm text-ink-2'; // may contain player names → body font (see Log in Table.jsx)
const ACTIONS = 'mt-5 flex flex-wrap justify-end gap-3';
const ROW = 'grid animate-row-in grid-cols-[36px_1fr_auto] items-center gap-3 rounded-xl border-[3px] border-ink px-3 py-2.5 [animation-delay:var(--d)]';
const ROW_TONE = {
  winner: 'bg-sun-pale shadow-sun',
  elim: 'bg-danger/10 shadow-pink-sm',
  '': 'bg-white shadow-ink-xs',
};
const WHY = 'mt-0.5 font-pixel text-[11px] text-ink-2';
const TOT = 'font-pixel text-[11px] text-ink-2';
const RULE_H = 'mt-5 mb-2 inline-block -skew-x-12 bg-ink px-2.5 py-0.5 font-pixel text-xs tracking-widest text-paper uppercase';

/** A stamped word next to a name: WIN! / K.O. */
function Stamp({ children, tone = 'acc' }) {
  return (
    <span className={cx('ml-2 inline-block -rotate-6 font-display text-sm text-outline-thin', tone === 'acc' ? 'text-acc' : 'text-danger')}>
      {children}
    </span>
  );
}

function Overlay({ children, className = '', onBackdrop }) {
  return (
    <div
      className="fixed inset-0 z-100 grid animate-fade place-items-center bg-ink/45 p-4"
      onClick={e => { if (onBackdrop && e.target === e.currentTarget) onBackdrop(); }}
    >
      <div
        role="dialog" aria-modal="true"
        className={cx(
          'halftone max-h-[calc(100vh-32px)] w-[min(680px,100%)] animate-slam overflow-auto rounded-2xl border-4 border-ink bg-paper p-6 shadow-ink-lg',
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

function Countdown({ at, skewRef }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [at]);
  const s = Math.max(0, Math.ceil((at - (now + skewRef.current)) / 1000));
  return (
    <span className="mr-auto self-center font-pixel text-sm text-ink-2">
      {s ? <>NEXT ROUND IN <b className="font-display font-normal text-acc">{s}</b></> : <span className="animate-blink">DEALING…</span>}
    </span>
  );
}

export function RoundResultModal({ result: r, game, you, order, skewRef, onClose }) {
  const nameOf = id => (game.players.find(p => p.id === id) || {}).name || '?';
  const elim = r.results.filter(x => x.eliminated).map(x => x.name);
  const rows = r.results.slice().sort((a, b) => a.penalty - b.penalty || a.before - b.before);
  return (
    <Overlay>
      <div className={KICKER}>Round {r.round} · Clear!</div>
      <h2 className={TITLE}>{r.winnerId === you ? 'You went out!' : `${nameOf(r.winnerId)} went out!`}</h2>
      <div className={SUB}>{elim.length ? `K.O.: ${elim.join(', ')}.` : 'Penalty: 1 per card · ×2 for 10–12 cards · 39 for all 13.'}</div>
      <div className="mt-5 flex flex-col gap-3">
        {rows.map((x, i) => {
          const why = x.cardsLeft === 0 ? 'Out of cards — no damage'
            : x.multiplier === 3 ? '13 cards left · triple damage 13 × 3'
            : x.multiplier === 2 ? `${x.cardsLeft} cards left · double damage ${x.cardsLeft} × 2`
            : `${x.cardsLeft} card${x.cardsLeft > 1 ? 's' : ''} left · 1 point each`;
          const tone = x.id === r.winnerId ? 'winner' : x.eliminated ? 'elim' : '';
          return (
            <div key={x.id} className={cx(ROW, ROW_TONE[tone])} style={{ '--d': `${0.1 + i * 0.12}s` }}>
              <Avatar player={x} colors={colorsFor(order, x.id)} />
              <div>
                <div className="font-display text-sm">
                  {x.name}{x.id === you ? ' (you)' : ''}
                  {tone === 'winner' && <Stamp>{x.streak >= 2 ? `🔥${x.streak} IN A ROW!` : 'WIN!'}</Stamp>}
                  {x.eliminated && <Stamp tone="danger">K.O.</Stamp>}
                </div>
                <div className={WHY}>{why}</div>
                <QuoteLine quote={x.quote} />
                {x.remaining.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-0.5">{x.remaining.map(id => <Card key={id} id={id} size="mini" />)}</div>
                )}
              </div>
              <div className="text-right">
                <div className={cx('font-display text-xl', x.penalty ? 'text-danger' : 'text-ink')}>{x.penalty ? `+${x.penalty}` : '0'}</div>
                <div className={TOT}>{x.before} → <b className="font-normal text-ink">{x.after}</b> / {game.eliminationScore}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div className={ACTIONS}>
        <Countdown at={r.nextRoundAt} skewRef={skewRef} />
        <Button onClick={onClose}>View table</Button>
      </div>
    </Overlay>
  );
}

export function GameOverModal({ over: g, you, order, isHost, onPlayAgain, onLeave }) {
  const champ = g.standings.find(s => s.id === g.winnerId) || g.standings[0];
  const youWon = champ.id === you;
  return (
    <Overlay>
      <div className="text-center">
        <div className="relative mx-auto grid size-32 place-items-center">
          <Burst className="absolute inset-0 animate-pop" fill={youWon ? 'var(--color-sun)' : 'var(--color-soft)'} />
          <span className="relative -rotate-8 animate-pop font-display text-3xl text-acc text-outline [animation-delay:.15s]">
            {youWon ? 'WIN!!' : 'FIN'}
          </span>
        </div>
        <div className={cx(KICKER, 'mt-2 animate-blink')}>{youWon ? '★ Congratulations ★' : 'Game over'}</div>
        <h2 className={TITLE}>{youWon ? 'You win the match!' : `${champ.name} wins the match`}</h2>
        <div className={SUB}>
          Last fighter standing after {g.rounds} round{g.rounds > 1 ? 's' : ''}.
          {!isHost && ' Waiting for the host to start another game…'}
        </div>
      </div>
      <div className="mt-5 flex flex-col gap-3">
        {g.standings.map((s, i) => {
          const won = s.id === g.winnerId;
          return (
            <div key={s.id} className={cx(ROW, ROW_TONE[won ? 'winner' : 'elim'])} style={{ '--d': `${0.1 + i * 0.12}s` }}>
              <Avatar player={s} colors={colorsFor(order, s.id)} />
              <div>
                <div className="font-display text-sm">
                  <span className="font-pixel text-ink-2">{s.place}.</span> {s.name}{s.id === you ? ' (you)' : ''}
                  {won ? <Stamp>CHAMP!</Stamp> : <Tag tone="elim">K.O.</Tag>}
                </div>
                <div className={WHY}>{s.isEliminated ? 'Knocked out' : 'Champion'}</div>
                <QuoteLine quote={s.quote} />
              </div>
              <div className="text-right">
                <div className="font-display text-xl">{s.score}</div>
                <div className={TOT}>PTS</div>
              </div>
            </div>
          );
        })}
      </div>
      <div className={ACTIONS}>
        <Button onClick={onLeave}>Leave room</Button>
        {isHost && <Button variant="primary" onClick={onPlayAgain}>Continue? ▶</Button>}
      </div>
    </Overlay>
  );
}

export function RulesModal({ onClose }) {
  return (
    <Overlay className="text-sm leading-relaxed" onBackdrop={onClose}>
      <div className={KICKER}>Instruction manual</div>
      <h2 className={TITLE}>How to play Монгол 13</h2>
      <h3 className={RULE_H}>Ranks &amp; suits</h3>
      <ul className="list-disc pl-5 marker:text-acc">
        <li>Rank: 3 &lt; 4 &lt; … &lt; K &lt; A &lt; <b>2</b>. Suit: ♦ &lt; ♣ &lt; ♥ &lt; ♠. Weakest card 3♦, strongest 2♠.</li>
      </ul>
      <h3 className={RULE_H}>Combinations</h3>
      <ul className="list-disc pl-5 marker:text-acc">
        <li><b>Single</b>: rank, then suit. <b>Pair</b>: rank; same rank → pair with the higher suit. <b>Three of a kind</b>: rank.</li>
        <li><b>5 cards</b>: Straight &lt; Flush &lt; Full House &lt; Four of a Kind (+ kicker) &lt; Straight Flush (Royal Flush on top).</li>
        <li>2s can&apos;t be in a straight. You can only beat a play with the same type and number of cards.</li>
      </ul>
      <h3 className={RULE_H}>Turns</h3>
      <ul className="list-disc pl-5 marker:text-acc">
        <li>Round 1: whoever holds the weakest card opens (usually 3♦; the host decides whether that card must be in the opening play). Later rounds: the previous winner leads.</li>
        <li>Play goes clockwise. Beat the table or pass; when everyone else passes, the last player to play leads anything.</li>
      </ul>
      <h3 className={RULE_H}>Damage</h3>
      <ul className="list-disc pl-5 marker:text-acc">
        <li>1–9 cards left: 1 point each · 10–12: ×2 · all 13: 39 points. 30+ points and you&apos;re K.O. Last player standing wins.</li>
      </ul>
      <h3 className={RULE_H}>Controls</h3>
      <ul className="list-disc pl-5 marker:text-acc">
        <li><b>Enter</b> play · <b>P</b> pass · <b>H</b> hint · <b>S</b> toggle sort · <b>Esc</b> clear</li>
      </ul>
      <div className={ACTIONS}><Button variant="primary" onClick={onClose}>Got it!</Button></div>
    </Overlay>
  );
}

export function ConfirmModal({ kicker = 'Confirm', title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', onConfirm, onCancel }) {
  return (
    <Overlay className="w-[min(420px,100%)]" onBackdrop={onCancel}>
      <div className={KICKER}>{kicker}</div>
      <h2 className={TITLE}>{title}</h2>
      {message && <div className={SUB}>{message}</div>}
      <div className={ACTIONS}>
        <Button autoFocus onClick={onCancel}>{cancelLabel}</Button>
        <Button variant="danger" onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Overlay>
  );
}

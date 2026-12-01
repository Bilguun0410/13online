'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Card } from './Card';
import { Flames, Impact, PLAY_SFX } from './fx';
import { SpeechBubble, useFreshQuote } from './Quote';
import { Avatar, Button, HpBar, Kbd, LevelTag, Panel, PanelTitle, StreakTag, Tag, onFire } from './ui';
import { SEATS, FLY_FROM, label, byRank, bySuit, colorsFor } from '@/lib/cards';
import { cx } from '@/lib/cx';

// Arena layout: 3 columns × 2 rows on desktop (top seat over the center).
// Phones: all opponents in one row (left · top · right, clockwise), the pile below.
const ARENA = cx(
  'relative m-2.5 grid min-h-95 grid-cols-[minmax(0,1fr)_minmax(0,2.3fr)_minmax(0,1fr)] grid-rows-[auto_minmax(230px,1fr)] gap-2.5 p-3.5',
  'rounded-3xl border-4 border-ink bg-paper shadow-ink-lg',
  'max-table:m-0 max-table:mt-2 max-table:min-h-0 max-table:grid-cols-3 max-table:grid-rows-[auto_minmax(150px,auto)] max-table:gap-2 max-table:rounded-2xl max-table:p-2.5 max-table:pt-1',
);
const SLOT = {
  top: 'col-start-2 row-start-1 flex justify-center pt-3 max-table:pt-5',
  left: 'col-start-1 row-start-2 flex items-center justify-start pt-3 max-table:row-start-1 max-table:items-start max-table:pt-5',
  right: 'col-start-3 row-start-2 flex items-center justify-end pt-3 max-table:row-start-1 max-table:items-start max-table:pt-5',
};

export default function Table({ state, selErr, onToggle, onPlay, onPass, onHint, onClear, onSort }) {
  const { game: g, you, order, selected, sortMode, dealSeq } = state;
  const limit = g.eliminationScore;
  const colors = id => colorsFor(order, id);

  const n = g.players.length;
  const me = Math.max(0, g.players.findIndex(p => p.id === you));
  const seatOf = id => SEATS[n][(g.players.findIndex(p => p.id === id) - me + n) % n];
  const opponents = g.players.filter(p => p.id !== you);
  const mePlayer = g.players.find(p => p.id === you) || { id: you, name: 'You', score: 0, cardCount: 0 };
  const myQuote = useFreshQuote(mePlayer.quote);

  return (
    <>
      <div className="flex min-w-0 flex-col gap-5 max-table:gap-4">
        <div className={ARENA}>
          {/* concentration lines; they twitch like anime speed lines while it's your turn */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
            <div className={cx('speed-lines absolute -inset-12', g.isYourTurn && g.status === 'PLAYING' && 'animate-jitter')} />
          </div>
          {['top', 'left', 'right'].map(pos => (
            <div key={pos} className={SLOT[pos]}>
              {opponents.filter(p => seatOf(p.id) === pos).map(p => (
                <Opponent key={p.id} p={p} g={g} limit={limit} colors={colors(p.id)} />
              ))}
            </div>
          ))}
          <div className="relative col-start-2 row-start-2 flex min-w-0 flex-col items-center justify-center gap-3 max-table:col-span-full max-table:col-start-1 max-table:gap-2">
            <Banner g={g} you={you} />
            <Pile g={g} seatOf={seatOf} you={you} />
          </div>
        </div>

        <section
          className={cx(
            'relative rounded-2xl border-[3px] border-ink bg-white px-4 pt-4 pb-4 max-table:px-3 max-table:pt-3.5 max-table:pb-3 transition-[translate,box-shadow] duration-300 ease-spring',
            g.isYourTurn ? '-translate-y-0.5 shadow-pink' : 'shadow-ink',
            onFire(mePlayer) && 'animate-burn',
          )}
        >
          {onFire(mePlayer) && <Flames count={9} className="inset-x-24 max-table:inset-x-16 max-table:h-6" />}
          <SpeechBubble quote={myQuote} tail="right-4" className="right-8 bottom-[calc(100%-6px)]" />
          {g.isYourTurn && (
            <>
              <span key={`turn-${g.lastEvent?.seq}`} className="absolute -top-4 left-4 z-10 -rotate-3 animate-pop border-2 border-ink bg-acc px-2.5 py-0.5 font-pixel text-xs tracking-wider text-white shadow-ink-xs">
                YOUR TURN!
              </span>
              {/* menacing manga rumble */}
              <span aria-hidden="true" className="pointer-events-none absolute -top-6 left-36 animate-float max-table:hidden font-display text-[26px] leading-none text-pri text-outline-thin [--r:-6deg]">
                ゴゴゴ
              </span>
            </>
          )}
          <div className="flex flex-wrap items-center gap-3 max-table:gap-2">
            <div className="flex min-w-50 flex-1 items-center gap-2.5 max-table:basis-full">
              <Avatar player={mePlayer} colors={colors(mePlayer.id)} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-display text-sm">
                  {mePlayer.name} <Tag tone="you">You</Tag><StreakTag streak={mePlayer.streak} />
                  {mePlayer.isEliminated && <> <Tag tone="elim">K.O.</Tag></>}
                  {mePlayer.passed && g.trick.lastPlayerId && <> <Tag>Passed</Tag></>}
                </div>
                <div className="mt-0.5 font-pixel text-[11px] whitespace-nowrap text-ink-2">
                  <b className="font-normal text-ink">{mePlayer.score}</b> / {limit} PTS · {g.hand.length} CARDS
                </div>
                <HpBar score={mePlayer.score} limit={limit} className="mt-1.5" />
              </div>
            </div>
            <SelInfo g={g} selected={selected} selErr={selErr} />
            <div className="inline-flex overflow-hidden rounded-lg border-2 border-ink shadow-ink-xs" role="group" aria-label="Sort hand">
              {[['rank', 'Sort by Rank'], ['suit', 'Sort by Suit']].map(([mode, text]) => (
                <button
                  key={mode} type="button" onClick={() => onSort(mode)} aria-pressed={sortMode === mode}
                  className={cx('cursor-pointer px-2.5 py-1 font-pixel text-xs', sortMode === mode ? 'bg-ink text-paper' : 'bg-white text-ink-2 hover:bg-paper')}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
          <Hand g={g} me={mePlayer} selected={selected} sortMode={sortMode} dealSeq={dealSeq} onToggle={onToggle} />
          <div className="mt-3 flex flex-wrap justify-center gap-3 max-table:mt-1 max-xs:gap-2">
            <Button className={CONTROL} disabled={!g.isYourTurn} onClick={onHint}>💡 Hint <Kbd>H</Kbd></Button>
            <Button className={CONTROL} disabled={!selected.length} onClick={onClear}>Clear <Kbd>Esc</Kbd></Button>
            <Button
              variant="danger" className={CONTROL} disabled={!g.canPass} onClick={onPass}
              title={g.isYourTurn && !g.canPass ? "You're leading — you can't pass" : ''}
            >Pass <Kbd>P</Kbd></Button>
            <Button variant="primary" className={CONTROL} disabled={!(g.isYourTurn && selected.length > 0)} onClick={onPlay}>Play! <Kbd>↵</Kbd></Button>
          </div>
        </section>
      </div>

      <aside className="flex min-w-0 flex-col gap-5">
        <Panel as="div">
          <PanelTitle title="Fighters" right={`ROOM ${g.roomId}`} />
          <Scoreboard g={g} you={you} colors={colors} />
        </Panel>
        <Panel as="div">
          <PanelTitle title="Battle log" />
          <Log g={g} colors={colors} />
        </Panel>
      </aside>
    </>
  );
}

const CONTROL = 'min-w-27.5 max-xs:min-w-0 max-xs:flex-[1_1_22%] max-xs:px-1.5';

const BUBBLE_TONE = {
  win: 'bg-sun text-ink',
  elim: 'bg-danger text-white',
  '': 'bg-white text-ink',
};

function Opponent({ p, g, limit, colors }) {
  const isTurn = g.turnPlayerId === p.id && g.status === 'PLAYING';
  let txt = '', tone = '';
  if (p.isEliminated) { txt = ''; }
  else if (g.lastResult && g.lastResult.winnerId === p.id) { txt = 'Winner!'; tone = 'win'; }
  else if (!p.connected) { txt = p.left ? 'Left · autopilot' : 'Offline'; tone = 'elim'; }
  else if (p.passed && g.trick.lastPlayerId) txt = 'Pass…';
  else if (isTurn) txt = p.isBot ? 'Hmm…' : 'Thinking…';
  const low = !p.isEliminated && p.cardCount > 0 && p.cardCount <= 2 && g.status === 'PLAYING';
  const quote = useFreshQuote(p.quote);

  return (
    <div
      className={cx(
        'relative w-[min(100%,230px)] min-w-0 rounded-xl border-[3px] border-ink px-3 py-2.5 transition-[translate,box-shadow,background-color] duration-300 ease-spring',
        'max-table:w-full max-table:px-2 max-table:pt-2.5 max-table:pb-1.5',
        isTurn ? '-translate-y-1 bg-sun-pale shadow-sun' : 'bg-white shadow-ink-sm',
        onFire(p) && 'animate-burn',
      )}
    >
      {onFire(p) && <Flames count={4} className="max-table:inset-x-1 max-table:h-5" />}
      {/* retro "whose turn" cursor */}
      {isTurn && <span aria-hidden="true" className="absolute -top-7 left-1/2 animate-cursor font-pixel text-lg text-acc">▼</span>}

      {/* manga speech balloon: their latest voice line while it's fresh, otherwise a status */}
      {quote
        ? <SpeechBubble quote={quote} tail="right-4" className="right-1 bottom-[calc(100%-8px)] max-table:-inset-x-1 max-table:w-auto max-table:max-w-none max-table:px-1.5 max-table:text-[10px]" />
        : (
          <div
            className={cx(
              'pointer-events-none absolute -top-4 right-2 z-10 rounded-full border-2 border-ink px-2.5 py-0.5 font-display text-[11px] transition-[opacity,scale] duration-300 ease-spring',
              'after:absolute after:-bottom-1.75 after:left-4 after:size-3 after:rotate-45 after:border-r-2 after:border-b-2 after:border-ink after:bg-inherit',
              BUBBLE_TONE[tone],
              txt ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
            )}
          >
            <span className={cx('inline-block', isTurn && 'animate-bob')}>{txt}</span>
          </div>
        )}

      <div className={cx(p.isEliminated && 'opacity-50 grayscale')}>
        <div className="flex items-center gap-2.5 max-table:gap-1.5">
          {/* seats are narrow on phones: drop the avatar so the name fits */}
          <Avatar player={p} colors={colors} className="max-table:hidden" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-sm max-table:text-xs">{p.name}{onFire(p) && <span className="max-table:hidden"><StreakTag streak={p.streak} /></span>}</div>
            <div className="mt-0.5 font-pixel text-[11px] whitespace-nowrap text-ink-2 max-table:text-[10px]">
              <b className="font-normal text-ink">{p.score}</b>{p.isEliminated ? ' PTS' : ` / ${limit}`}<span className="max-table:hidden">{p.isEliminated ? '' : ' PTS'}</span>
              {p.isBot && <span className="max-table:hidden"><LevelTag level={p.level} /></span>}
            </div>
          </div>
          <div
            className={cx(
              'grid h-8 min-w-8 flex-none place-items-center rounded-lg border-2 border-ink px-1.5 font-display text-sm max-table:absolute max-table:-top-3 max-table:-right-2 max-table:z-10 max-table:h-6 max-table:min-w-6 max-table:rounded-md max-table:px-1 max-table:text-xs max-table:shadow-ink-xs',
              low ? 'animate-danger bg-sun' : 'bg-paper',
            )}
            title={`${p.cardCount} cards`}
          >
            {p.isEliminated ? '✕' : p.cardCount}
          </div>
        </div>
        <HpBar score={p.score} limit={limit} className="mt-2 max-table:mt-1.5" />
        <div className="mt-2.5 flex h-[calc(var(--bw)*1.4)] justify-center max-table:hidden">
          {!p.isEliminated && Array.from({ length: p.cardCount }, (_, i) => (
            // card back: lavender with a white screentone
            <div
              key={i}
              className="ml-[calc(-0.62*var(--bw))] h-[calc(var(--bw)*1.4)] w-(--bw) flex-none rounded-[3px] border-[1.5px] border-ink bg-pri bg-[radial-gradient(oklch(100%_0_0/.5)_1px,transparent_1.3px)] bg-size-[4px_4px] first:ml-0"
            />
          ))}
        </div>
      </div>

      {p.isEliminated && (
        <span aria-label="Knocked out" className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="-rotate-12 animate-pop font-display text-4xl text-danger text-outline">K.O.</span>
        </span>
      )}
    </div>
  );
}

function Banner({ g, you }) {
  const ev = g.lastEvent || {};
  let text, mine = false, flash = false;
  const cur = g.players.find(p => p.id === g.turnPlayerId);
  const winner = ev.kind === 'trick_won' && !g.trick.cards.length && g.players.find(p => p.id === ev.playerId);
  if (g.status === 'ROUND_END') text = 'Round over!';
  else if (g.status === 'GAME_OVER') text = 'Match over!';
  else if (winner) {
    mine = winner.id === you; flash = true;
    text = mine ? 'You take the trick — your lead!' : `${winner.name} takes the trick!`;
  } else if (!cur) text = 'Waiting…';
  else if (g.isYourTurn) {
    mine = true;
    if (g.openingCard) text = `Your turn — open with ${label(g.openingCard)}`;
    else if (g.trick.cards.length) text = `Your turn — beat ${g.trick.name} or pass`;
    else text = 'Your lead — play any combination!';
  } else text = `${cur.name}'s turn…`;
  // Keyed by event seq so the shake replays on each trick win.
  return (
    <div
      key={flash ? ev.seq : 'banner'}
      className={cx(
        'max-w-full -skew-x-8 border-[3px] border-ink px-4 py-1.5 text-center shadow-ink-sm',
        mine ? 'bg-sun' : 'bg-white',
        flash && 'animate-shake',
      )}
    >
      <span className="inline-block skew-x-8 font-display text-sm">{text}</span>
    </div>
  );
}

const PILE = 'relative isolate flex min-h-[calc(var(--pw)*1.4+8px)] min-w-[calc(var(--pw)*3)] items-center justify-center gap-1 p-1';
const CAPTION = 'z-10 min-h-4.5 text-center font-pixel text-xs text-ink-2';

function Pile({ g, seatOf, you }) {
  const ev = g.lastEvent || {};
  if (!g.trick.cards.length) {
    const swept = ev.kind === 'trick_won';
    return (
      <>
        <div className={PILE}>
          {swept && <Impact key={ev.seq} text="ズバッ!" tilt={8} fill="var(--color-soft)" />}
          <div className="relative grid h-[calc(var(--pw)*1.5)] w-[calc(var(--pw)*1.1)] place-items-center rounded-xl border-[3px] border-dashed border-dim bg-white/70 p-1.5 text-center font-pixel text-[11px] text-dim">
            {g.status === 'PLAYING' ? 'OPEN LEAD' : 'EMPTY'}
          </div>
        </div>
        <div className={CAPTION}>
          {g.openingCard && g.status === 'PLAYING' && <>Opening play must include <b className="font-display font-normal text-acc">{label(g.openingCard)}</b></>}
        </div>
      </>
    );
  }
  const who = g.players.find(p => p.id === g.trick.lastPlayerId);
  const [fx, fy, fr] = FLY_FROM[seatOf(g.trick.lastPlayerId)] || FLY_FROM.top;
  const count = g.trick.cards.length;
  const five = count === 5;
  const mine = g.trick.lastPlayerId === you;
  return (
    <>
      {/* Keyed by the cards on the table: a new play remounts the pile, so the fly-in and impact run once. */}
      <div key={g.trick.cards.join()} className={PILE}>
        <Impact
          text={PLAY_SFX[count] || 'ドン!'}
          tilt={count % 2 ? -10 : 9}
          fill={five ? 'var(--color-acc-soft)' : mine ? 'var(--color-sun)' : 'var(--color-soft)'}
        />
        {g.trick.cards.map((id, i) => (
          <Card
            key={id} id={id} size="pile"
            className={cx('z-10 animate-fly [animation-delay:var(--d)]', five && 'ml-[calc(-0.18*var(--pw))] first:ml-0')}
            style={{ '--fx': fx, '--fy': fy, '--fr': fr, '--d': `${i * 45}ms` }}
          />
        ))}
      </div>
      <div className={CAPTION}><b className="font-display font-normal text-acc">{who ? who.name : ''}</b> · {g.trick.name}</div>
    </>
  );
}

function SelInfo({ g, selected, selErr }) {
  let text;
  if (selErr) text = selErr;
  else if (!g.isYourTurn) text = g.status === 'PLAYING' ? 'Waiting for your turn…' : '';
  else if (!selected.length) text = g.trick.cards.length ? `Beat ${g.trick.name} or pass` : 'Your lead — play any combination';
  else text = `${selected.length} card${selected.length > 1 ? 's' : ''} selected: ${[...selected].sort(byRank).map(label).join(' ')}`;
  return (
    <div
      key={selErr || 'info'}
      className={cx(
        'flex min-h-8 items-center rounded-lg border-2 px-3 py-1 font-pixel text-xs',
        selErr ? 'animate-shake border-danger bg-danger/15 text-ink' : 'border-ink bg-paper text-ink-2',
      )}
    >
      {text}
    </div>
  );
}

// pixel "OPEN" label under the card the opening play must include
const MUST = "after:absolute after:-bottom-4.5 after:left-1/2 after:-translate-x-1/2 after:font-pixel after:text-[10px] after:tracking-wider after:text-acc after:content-['OPEN']";

function Hand({ g, me, selected, sortMode, dealSeq, onToggle }) {
  const ref = useRef(null);
  const [dealing, setDealing] = useState(false);

  // Run the deal animation for ~1s after each new deal.
  useEffect(() => {
    if (!dealSeq) return;
    setDealing(true);
    const t = setTimeout(() => setDealing(false), 1200);
    return () => clearTimeout(t);
  }, [dealSeq]);

  // Overlap cards (via --step) so the whole hand fits the available width.
  useLayoutEffect(() => {
    const fit = () => {
      const h = ref.current; if (!h) return;
      const cards = h.children;
      if (!cards.length || !cards[0].dataset.id) return;
      const W = h.clientWidth - 8, cw = cards[0].offsetWidth, n = cards.length;
      h.style.setProperty('--step', (n > 1 ? Math.min(8, (W - n * cw) / (n - 1)) : 0) + 'px');
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [g.hand.length, me.isEliminated]);

  const live = g.status === 'PLAYING';
  let content;
  if (me.isEliminated) content = <div className="self-center font-display text-lg text-danger">K.O.! <span className="font-sans text-sm text-ink-2">Watching the rest of the match.</span></div>;
  else if (!g.hand.length) content = <div className="self-center font-pixel text-sm text-ink-2">{live ? '' : 'NO CARDS'}</div>;
  else {
    const sel = new Set(selected);
    content = g.hand.slice().sort(sortMode === 'suit' ? bySuit : byRank).map((id, i) => {
      const isSel = sel.has(id);
      return (
        <Card
          key={id} id={id} data-id={id} selected={isSel} style={{ '--d': `${i * 40}ms` }}
          className={cx(
            'ml-(--step) cursor-pointer first:ml-0',
            isSel ? '-translate-y-5' : live && 'hover:-translate-y-2',
            g.openingCard === id && g.isYourTurn && MUST,
            dealing && 'animate-deal [animation-delay:var(--d)]',
          )}
          onClick={() => onToggle(id)}
        />
      );
    });
  }
  return (
    <div ref={ref} className="flex min-h-[calc(var(--cw)*1.4+34px)] justify-center px-1 pt-6.5 pb-2 [--step:6px] max-table:min-h-[calc(var(--cw)*1.4+28px)] max-table:pt-6 max-table:pb-1">
      {content}
    </div>
  );
}

function Scoreboard({ g, you, colors }) {
  return (
    <div>
      {g.players.map(p => {
        const turn = g.turnPlayerId === p.id && g.status === 'PLAYING';
        return (
          <div
            key={p.id}
            className={cx(
              'relative grid grid-cols-[28px_1fr_auto_auto] items-center gap-2.5 border-t-2 border-dashed border-track py-2 text-[13px] first:border-t-0',
              p.isEliminated && 'opacity-50',
            )}
          >
            {turn && <span aria-hidden="true" className="absolute -left-3.5 animate-blink font-pixel text-xs text-acc">▶</span>}
            <Avatar player={p} colors={colors(p.id)} size="sm" />
            <div className="min-w-0">
              <div className={cx('truncate font-display text-xs', turn && 'text-acc')}>
                {p.name}{p.id === you ? ' (you)' : ''}
                {p.isEliminated && <Tag tone="elim">K.O.</Tag>}
                {!p.isEliminated && <StreakTag streak={p.streak} />}
                {p.isBot && <Tag tone="bot">CPU</Tag>}
                {p.isBot && <LevelTag level={p.level} />}
                {!p.connected && <Tag tone="elim">Offline</Tag>}
                {g.trick.lastPlayerId === p.id && <Tag tone="lead">On table</Tag>}
              </div>
              <HpBar score={p.score} limit={g.eliminationScore} className="mt-1.5" />
            </div>
            <div className="min-w-13 text-right font-pixel text-[11px] text-ink-2">{p.isEliminated ? '—' : `${p.cardCount} CARDS`}</div>
            <div className="text-right font-display text-base">{p.score}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Highlights red-suit cards in a play's text, e.g. "Pair 7♥ 7♠". */
function CardText({ text }) {
  return text.split(/([0-9JQKA]+[♥♦])/).map((part, i) => (i % 2 ? <span key={i} className="text-card-red">{part}</span> : part));
}

function Log({ g, colors }) {
  return (
    // body font, not the pixel font: DotGothic16 draws Cyrillic names as wide full-width glyphs
    <ul className="flex max-h-75 flex-col gap-1 overflow-auto text-[13px] leading-snug font-bold max-wide:max-h-37.5">
      {g.log.slice().reverse().map((e, i) => {
        const key = e.id ?? `${e.t}-${i}`;
        const row = 'flex animate-log-in items-baseline gap-1.5';
        if (!e.playerId) return <li key={key} className={row}><span className="font-medium text-ink-2">＊ {e.text}</span></li>;
        const p = g.players.find(x => x.id === e.playerId);
        const isPlay = e.text !== 'passes' && e.text !== 'goes out!';
        return (
          <li key={key} className={row}>
            <i aria-hidden="true" className="inline-block size-2.5 flex-none translate-y-px border-[1.5px] border-ink" style={{ background: colors(e.playerId)[0] }} />
            <span className="flex-none text-ink">{p ? p.name : '?'}</span>
            {isPlay ? <span className="text-ink"><CardText text={e.text} /></span> : <span className="font-medium text-dim">{e.text}</span>}
          </li>
        );
      })}
    </ul>
  );
}

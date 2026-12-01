'use client';
import { Avatar, Badge, Button, LevelTag, Panel, PanelTitle, Tag } from './ui';
import { PixelSprite } from './PixelSprite';
import VOICES from '@/shared/voices.json';
import { PALETTE } from '@/lib/cards';
import { cx } from '@/lib/cx';

const LEVEL_ON = { easy: 'bg-mint text-ink', normal: 'bg-sun text-ink', hard: 'bg-danger text-white' };

export default function WaitingRoom({ lobby: st, request, toast }) {
  const isHost = st.hostId === st.you;
  const act = async (event, payload = {}) => {
    const r = await request(event, { roomId: st.roomId, ...payload });
    if (!r.success) toast(r.error);
  };

  const copyLink = async () => {
    const link = `${window.location.origin}${window.location.pathname}?room=${st.roomId}`;
    try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
    catch { window.prompt('Copy this invite link:', link); }
  };

  const seatOf = id => st.players.findIndex(p => p.id === id);
  const me = st.players.find(p => p.id === st.you);
  const myChar = st.characters.find(c => c.id === me?.character);

  const slot = 'relative flex min-h-15 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border-[3px] px-3 py-2';
  const slotNo = (i, filled) => (
    <span
      className={cx('-skew-x-6 border-2 px-1.5 font-pixel text-sm', filled ? 'border-ink text-ink' : 'border-dim text-dim')}
      style={filled ? { background: PALETTE[i % PALETTE.length][0] } : undefined}
    >
      P{i + 1}
    </span>
  );

  const slots = [];
  for (let i = 0; i < st.maxPlayers; i++) {
    const p = st.players[i];
    if (!p) {
      slots.push(
        <li key={`empty-${i}`} className={cx(slot, 'border-dashed border-dim')}>
          {slotNo(i, false)}
          <span className="animate-blink font-pixel text-sm tracking-widest text-dim">INSERT COIN…</span>
        </li>,
      );
      continue;
    }
    slots.push(
      <li key={p.id} className={cx(slot, 'animate-pop border-ink bg-white shadow-ink-xs')}>
        {slotNo(i, true)}
        <Avatar player={p} colors={PALETTE[i % PALETTE.length]} />
        <div className="min-w-0 flex-1">
          <span className="mr-1 truncate font-display text-sm">{p.name}</span>
          {p.isHost && <Tag tone="lead">Host</Tag>}
          {p.isBot ? <Tag tone="bot">CPU</Tag> : <Tag>Player</Tag>}
          {p.id === st.you && <Tag tone="you">You</Tag>}
          <MoodEmote moods={st.moods} mood={p.mood} />
          {!p.isBot && !p.connected && <Tag tone="elim">Offline</Tag>}
          {p.isBot && !isHost && <LevelTag level={p.level} />}
        </div>
        {p.isBot && isHost && (
          <LevelPicker levels={st.botLevels} value={p.level} onChange={level => act('set_bot_level', { playerId: p.id, level })} />
        )}
        {isHost && p.id !== st.you && (
          <Button size="sm" variant="plain" muted title="Remove" onClick={() => act('kick_player', { playerId: p.id })}>✕</Button>
        )}
      </li>,
    );
  }

  return (
    <div className="mx-auto mt-8 grid max-w-225 grid-cols-1 gap-7 room:grid-cols-[280px_1fr]">
      <Panel pad="p-5.5 pt-7" className="flex flex-col items-center gap-3 self-start text-center">
        <Badge tone="sun">STAGE</Badge>
        <div className="font-pixel text-xs tracking-[.3em] text-ink-2">ROOM CODE</div>
        <div className="font-display text-[56px] leading-none tracking-[.12em] text-sun text-outline [text-shadow:5px_6px_0_var(--color-soft)]">
          {st.roomId}
        </div>
        <Button className="mt-2" onClick={copyLink}>🔗 Copy Invite Link</Button>
        <p className="font-pixel text-xs text-ink-2">Share the code or link. 2–4 players.</p>
      </Panel>

      <Panel pad="px-4 py-4">
        <PanelTitle title="Player Select" right={`${st.players.length} / ${st.maxPlayers}`} />
        <ol className="flex flex-col gap-2.5">{slots}</ol>
        <label
          className={cx(
            'mt-4 flex items-start gap-3 rounded-xl border-2 border-dashed border-ink bg-paper p-3 text-sm',
            isHost ? 'cursor-pointer' : 'cursor-default opacity-70',
          )}
        >
          <input
            type="checkbox" className="mt-0.5 size-5 flex-none accent-acc"
            checked={!!st.settings.mustOpenWith3D} disabled={!isHost}
            onChange={e => act('update_settings', { mustOpenWith3D: e.target.checked })}
          />
          <span>
            <b className="font-display font-normal">Opening play must include the weakest card</b>
            <small className="mt-0.5 block text-xs text-ink-2">Off: whoever holds the weakest card opens but may lead any combination.</small>
          </span>
        </label>
        {isHost && (
          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <Button className="min-w-35" disabled={st.players.length >= st.maxPlayers} onClick={() => act('add_bot')}>🤖 Add CPU</Button>
            <Button variant="primary" className="min-w-35" disabled={st.players.length < st.minPlayers} onClick={() => act('start_game')}>Start Game ▶</Button>
          </div>
        )}
        <p className="mt-4 text-center font-pixel text-xs text-ink-2">
          {isHost
            ? (st.players.length < st.minPlayers ? 'Add a CPU or invite a friend — you need at least 2 players.' : 'READY? Press Start!')
            : <>Waiting for the host to start<span className="animate-blink">…</span></>}
        </p>
      </Panel>

      {/* ── Character select (several players may pick the same character) ── */}
      <Panel pad="px-4 py-4" className="room:col-span-2">
        <PanelTitle title="Character Select" right={myChar ? `YOU: ${myChar.title.toUpperCase()}` : ''} />
        <ul className="grid grid-cols-4 gap-3 max-xs:gap-2">
          {st.characters.map(c => {
            const owners = st.players.filter(p => p.character === c.id);
            const mine = owners.some(p => p.id === st.you);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  aria-pressed={mine}
                  aria-label={`${c.name} — ${c.title}${owners.length ? ` (picked by ${owners.map(o => o.name).join(', ')})` : ''}`}
                  onClick={() => !mine && act('choose_character', { characterId: c.id })}
                  className={cx(
                    'group relative flex w-full flex-col items-center gap-1 rounded-xl border-[3px] px-1 pt-2 pb-1.5 transition-[translate,box-shadow,background-color] duration-200 ease-spring',
                    mine
                      ? '-translate-y-1 border-acc bg-sun-pale shadow-pink-sm'
                      : 'cursor-pointer border-ink bg-white shadow-ink-xs hover:-translate-y-1 hover:shadow-ink-sm active:translate-y-0.5 active:shadow-none',
                  )}
                >
                  {owners.length > 0 && (
                    <span className="absolute -top-2.5 -left-2 z-10 flex -rotate-6 gap-0.5">
                      {owners.map(o => (
                        <span
                          key={o.id}
                          className="border-2 border-ink px-1 font-pixel text-[10px] text-ink"
                          style={{ background: PALETTE[seatOf(o.id) % PALETTE.length][0] }}
                        >
                          {o.id === st.you ? 'YOU' : o.isBot ? 'CPU' : `P${seatOf(o.id) + 1}`}
                        </span>
                      ))}
                    </span>
                  )}
                  <PixelSprite id={c.id} className={cx('size-14 max-xs:size-11', mine && 'animate-bob')} />
                  <span className="max-w-full truncate font-display text-xs">{c.name}</span>
                  <span className="max-w-full truncate font-pixel text-[10px] text-ink-2 uppercase max-xs:hidden">{c.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Panel>

      {/* ── Mood select: how your character reacts ── */}
      {me && <MoodSelect st={st} me={me} myChar={myChar} onPick={mood => act('choose_mood', { mood })} />}
    </div>
  );
}

/** Host-only EASY / NORMAL / HARD switch for a CPU seat. */
function LevelPicker({ levels, value, onChange }) {
  return (
    <div className="inline-flex overflow-hidden rounded-lg border-2 border-ink shadow-ink-xs" role="radiogroup" aria-label="CPU level">
      {levels.map(level => (
        <button
          key={level} type="button" role="radio" aria-checked={value === level}
          onClick={() => value !== level && onChange(level)}
          className={cx(
            'cursor-pointer border-l-2 border-ink px-1.5 py-0.5 font-pixel text-[10px] uppercase first:border-l-0',
            value === level ? LEVEL_ON[level] : 'bg-white text-ink-2 hover:bg-paper',
          )}
        >
          {level === 'normal' ? 'NORM' : level}
        </button>
      ))}
    </div>
  );
}

function MoodEmote({ moods, mood }) {
  const m = moods.find(x => x.id === mood);
  return m ? <span className="ml-1.5 align-[-1px] text-sm" title={`Mood: ${m.name}`}>{m.emote}</span> : null;
}

/** A sample of what this character says in this mood: a signature play line, then mood reactions. */
function sampleLines(charId, moodId) {
  const mood = VOICES.moods.find(m => m.id === moodId);
  const sig = VOICES.characters[charId] || {};
  const pick = ev => (sig[ev] && sig[ev][0]) || mood.lines[ev][0];
  return [
    ['Plays a card', pick('single'), mood.emotes.play],
    ['Passes', mood.lines.pass[0], mood.emotes.pass],
    ['Wins a round', mood.lines.win_round[0], mood.emotes.good],
    ['Takes a big loss', mood.lines.big_loss[0], mood.emotes.bad],
  ];
}

function MoodSelect({ st, me, myChar, onPick }) {
  const current = st.moods.find(m => m.id === me.mood);
  return (
    <Panel pad="px-4 py-4" className="room:col-span-2">
      <PanelTitle title="Mood Select" right={current ? `${current.emote} ${current.name.toUpperCase()}` : ''} />
      <div className="grid gap-5 room:grid-cols-[1fr_300px]">
        <ul className="grid grid-cols-2 gap-3 self-start xs:grid-cols-4" role="radiogroup" aria-label="Mood">
          {st.moods.map(m => {
            const on = m.id === me.mood;
            return (
              <li key={m.id}>
                <button
                  type="button" role="radio" aria-checked={on}
                  onClick={() => !on && onPick(m.id)}
                  className={cx(
                    'relative flex h-full w-full flex-col items-center gap-1 rounded-xl border-[3px] px-2 pt-2.5 pb-2 text-center transition-[translate,box-shadow,background-color] duration-200 ease-spring',
                    on
                      ? '-translate-y-1 border-acc bg-sun-pale shadow-pink-sm'
                      : 'cursor-pointer border-ink bg-white shadow-ink-xs hover:-translate-y-1 hover:shadow-ink-sm active:translate-y-0.5 active:shadow-none',
                  )}
                >
                  {myChar?.mood === m.id && (
                    <span className="absolute -top-2.5 -right-2 -rotate-6 border-2 border-ink bg-white px-1 font-pixel text-[9px] text-ink-2">DEFAULT</span>
                  )}
                  <span className={cx('text-3xl leading-none', on && 'animate-bob')}>{m.emote}</span>
                  <span className="font-display text-sm">{m.name}</span>
                  <span className="text-[11px] leading-tight text-ink-2">{m.blurb}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {/* live preview: your character saying a few lines in this mood */}
        {current && myChar && (
          <div className="rounded-xl border-2 border-dashed border-ink bg-paper p-3">
            <div className="mb-2 flex items-center gap-2">
              <PixelSprite id={myChar.id} className="size-10 animate-bob" />
              <div>
                <div className="font-display text-sm">{myChar.name}</div>
                <div className="font-pixel text-[10px] text-ink-2 uppercase">{myChar.title} · {current.name}</div>
              </div>
            </div>
            <ul className="flex flex-col gap-1.5">
              {sampleLines(myChar.id, current.id).map(([when, text, emote]) => (
                <li key={when} className="flex items-baseline gap-2 text-xs">
                  <span className="w-24 flex-none font-pixel text-[10px] text-ink-2 uppercase">{when}</span>
                  <span className="rounded-lg border-[1.5px] border-ink bg-white px-2 py-0.5 font-display text-[11px]">{emote} {text}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  );
}

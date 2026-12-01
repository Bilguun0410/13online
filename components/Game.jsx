'use client';
/**
 * Монгол 13 — online client.
 * Render-only: sends intents (create/join/play/pass…) and draws whatever the server broadcasts.
 * No rules or game state are decided here.
 */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import Lobby from './Lobby';
import WaitingRoom from './WaitingRoom';
import Table from './Table';
import { RoundResultModal, GameOverModal, RulesModal, ConfirmModal } from './Modals';
import { Button } from './ui';
import { cx } from '@/lib/cx';

// Same origin by default (one service serves page + socket). To host the page elsewhere,
// build with NEXT_PUBLIC_SERVER_URL=https://your-server.onrender.com.
const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || undefined;

export const session = {
  get() { try { return JSON.parse(sessionStorage.getItem('m13.session')); } catch { return null; } },
  set(v) { try { sessionStorage.setItem('m13.session', JSON.stringify(v)); } catch {} },
  clear() { try { sessionStorage.removeItem('m13.session'); } catch {} },
};

// ───────────── Client state (mirrors the server; never authoritative) ─────────────
const initialState = {
  view: 'lobby',
  roomId: null,
  you: null,
  lobby: null,      // last room_state
  game: null,       // last state_update
  order: null,      // seat layout from game_init
  selected: [],
  sortMode: 'rank',
  round: null,      // last round_result
  roundOpen: false,
  over: null,       // game_over payload while its modal is open
  rulesOpen: false,
  confirmLeave: false, // in-game "leave the match?" dialog
  dealSeq: 0,       // seq of the last deal event (drives the deal animation)
};

/** Leaving the table closes the result modals. */
const withView = (s, view) => (view === 'game' ? { ...s, view } : { ...s, view, roundOpen: false, over: null });

function reducer(s, a) {
  switch (a.type) {
    case 'enter': return withView({ ...s, roomId: a.roomId, you: a.playerId }, 'room');
    case 'leave': return { ...initialState, sortMode: s.sortMode };
    case 'resumed': {
      const n = { ...s, roomId: a.roomId, you: a.playerId };
      return a.status === 'LOBBY' ? withView(n, 'room') : n;
    }
    case 'room_state':
      return withView({ ...s, lobby: a.st, roomId: a.st.roomId, you: a.st.you, game: null }, 'room');
    case 'game_init':
      return withView({ ...s, order: a.init.order, you: a.init.you, roomId: a.init.roomId, selected: [], over: null }, 'game');
    case 'state_update': {
      const st = a.st, prev = s.game, ev = st.lastEvent;
      let n = { ...s, game: st, you: st.you, view: 'game' };
      if (!s.order) n.order = st.players.map(p => ({ id: p.id, name: p.name, isBot: p.isBot }));
      if (ev && ev.kind === 'deal' && ev.seq !== prev?.lastEvent?.seq) {
        n.dealSeq = ev.seq; n.selected = []; n.roundOpen = false;
      } else {
        const inHand = new Set(st.hand);
        n.selected = s.selected.filter(id => inHand.has(id));
      }
      // Reconnected mid-results: re-open the summary
      if (!prev && st.lastResult) {
        if (st.status === 'GAME_OVER' && st.lastResult.standings) {
          n.over = { winnerId: st.lastResult.championId, standings: st.lastResult.standings, rounds: st.lastResult.round };
        } else {
          n.round = st.lastResult; n.roundOpen = !st.lastResult.gameOver;
        }
      }
      return n;
    }
    case 'round_result': return s.game ? { ...s, round: a.r, roundOpen: !a.r.gameOver } : s;
    case 'game_over': return { ...s, roundOpen: false, over: a.g };
    case 'toggle': {
      if (!s.game || s.game.status !== 'PLAYING') return s;
      const has = s.selected.includes(a.id);
      return { ...s, selected: has ? s.selected.filter(x => x !== a.id) : [...s.selected, a.id] };
    }
    case 'select': return { ...s, selected: a.ids };
    case 'clear': return { ...s, selected: [] };
    case 'sort': return { ...s, sortMode: a.mode ?? (s.sortMode === 'rank' ? 'suit' : 'rank') };
    case 'rules': return { ...s, rulesOpen: a.open };
    case 'confirm_leave': return { ...s, confirmLeave: a.open };
    case 'round_close': return { ...s, roundOpen: false };
    default: return s;
  }
}

export default function Game() {
  const [s, dispatch] = useReducer(reducer, initialState);
  const [connLost, setConnLost] = useState(false);
  const [toastMsg, setToastMsg] = useState({ text: '', show: false });
  const [selErr, setSelErr] = useState('');
  const [prefill, setPrefill] = useState(null);

  const socketRef = useRef(null);
  const skewRef = useRef(0);
  const stateRef = useRef(s);
  const toastTimer = useRef(null);
  const errTimer = useRef(null);
  useLayoutEffect(() => { stateRef.current = s; });

  const toast = useCallback(text => {
    setToastMsg({ text, show: true });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(t => ({ ...t, show: false })), 2600);
  }, []);

  const request = useCallback((event, payload = {}) => new Promise(resolve => {
    const socket = socketRef.current;
    if (!socket) return resolve({ success: false, error: 'Not connected' });
    socket.timeout(8000).emit(event, payload, (err, res) => resolve(err ? { success: false, error: 'Server did not respond' } : res));
  }), []);

  const enterRoom = useCallback(({ roomId, playerId, token }) => {
    if (token) session.set({ roomId, token });
    window.history.replaceState(null, '', `?room=${roomId}`);
    dispatch({ type: 'enter', roomId, playerId });
  }, []);

  const leaveToLobby = useCallback(message => {
    session.clear();
    window.history.replaceState(null, '', window.location.pathname);
    dispatch({ type: 'leave' });
    if (message) toast(message);
  }, [toast]);

  // ───────────── Socket ─────────────
  useEffect(() => {
    const socket = io(SERVER_URL, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('connect', async () => {
      setConnLost(false);
      const saved = session.get();
      if (!saved) return;
      const res = await request('resume', saved);
      if (!res.success) {
        session.clear();
        if (stateRef.current.view !== 'lobby') leaveToLobby(res.error);
        else setPrefill({ code: saved.roomId });
        return;
      }
      dispatch({ type: 'resumed', roomId: res.roomId, playerId: res.playerId, status: res.status });
    });
    socket.on('disconnect', () => setConnLost(true));
    socket.on('room_state', st => dispatch({ type: 'room_state', st }));
    socket.on('game_init', init => dispatch({ type: 'game_init', init }));
    socket.on('state_update', st => {
      skewRef.current = st.serverTime - Date.now();
      dispatch({ type: 'state_update', st });
    });
    socket.on('round_result', r => dispatch({ type: 'round_result', r }));
    socket.on('game_over', g => dispatch({ type: 'game_over', g }));
    socket.on('error_alert', ({ message }) => {
      toast(message);
      setSelErr(message);
      clearTimeout(errTimer.current);
      errTimer.current = setTimeout(() => setSelErr(''), 2600);
    });
    socket.on('kicked', () => leaveToLobby('The host removed you from the room'));

    // Invite link (?room=ABCD) prefills the join form unless we're resuming a session.
    const urlRoom = new URLSearchParams(window.location.search).get('room');
    if (urlRoom && !session.get()) setPrefill({ code: urlRoom });

    return () => { socket.disconnect(); socketRef.current = null; };
  }, [request, leaveToLobby, toast]);

  // ───────────── Table actions ─────────────
  const play = () => {
    const { game, selected, roomId } = stateRef.current;
    if (!game || !game.isYourTurn || !selected.length) return;
    socketRef.current?.emit('play_cards', { roomId, cards: selected });
  };
  const pass = () => {
    const { game, roomId } = stateRef.current;
    if (!game || !game.canPass) return;
    dispatch({ type: 'clear' });
    socketRef.current?.emit('pass_turn', { roomId });
  };
  const hint = async () => {
    const { game, roomId } = stateRef.current;
    if (!game || !game.isYourTurn) return;
    const r = await request('request_hint', { roomId });
    if (!r.success) return toast(r.error);
    if (!r.cards.length) { dispatch({ type: 'clear' }); toast(r.canBeat ? 'Hold your power — pass this one' : 'Nothing beats that — pass'); }
    else dispatch({ type: 'select', ids: r.cards });
  };
  const toggleCard = id => { setSelErr(''); dispatch({ type: 'toggle', id }); };

  const leave = async (confirmed = false) => {
    const { view, game } = stateRef.current;
    if (!confirmed && view === 'game' && game && game.status !== 'GAME_OVER') return dispatch({ type: 'confirm_leave', open: true });
    dispatch({ type: 'confirm_leave', open: false });
    await request('leave_room');
    leaveToLobby('You left the room');
  };

  // ───────────── Keyboard ─────────────
  const keyActions = useRef({});
  keyActions.current = { play, pass, hint };
  useEffect(() => {
    const onKey = e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea')) return;
      const st = stateRef.current, k = e.key.toLowerCase();
      if (st.confirmLeave) { if (k === 'escape') dispatch({ type: 'confirm_leave', open: false }); return; }
      if (st.rulesOpen) { if (k === 'escape' || k === 'enter') dispatch({ type: 'rules', open: false }); return; }
      if (st.roundOpen && k === 'escape') return dispatch({ type: 'round_close' });
      if (st.view !== 'game' || st.over) return;
      if (k === 'enter') { e.preventDefault(); keyActions.current.play(); }
      else if (k === 'p') keyActions.current.pass();
      else if (k === 'h') keyActions.current.hint();
      else if (k === 's') dispatch({ type: 'sort' });
      else if (k === 'escape') dispatch({ type: 'clear' });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const g = s.game;
  const isHost = g ? g.hostId === s.you : false;

  const showIf = (view, display = 'block') => (s.view === view ? display : 'hidden');

  return (
    <>
      {connLost && (
        // caution tape
        <div className="fixed inset-x-0 top-0 z-200 border-b-[3px] border-ink bg-[repeating-linear-gradient(-45deg,var(--color-sun)_0_14px,var(--color-ink)_14px_28px)] py-1.5 text-center">
          <span className="border-2 border-ink bg-sun px-3 py-0.5 font-pixel text-sm tracking-wider text-ink">
            CONNECTION LOST — RECONNECTING<span className="animate-blink">…</span>
          </span>
        </div>
      )}

      <div className="mx-auto flex max-w-350 flex-col gap-3.5 px-4 pt-3.5 pb-4">
        <header className="flex flex-wrap items-center justify-between gap-3 max-xs:gap-2">
          <div className="flex items-center gap-3">
            <div className="grid size-11 -rotate-6 place-items-center rounded-xl border-[3px] border-ink bg-sun font-display text-lg text-ink shadow-ink-sm max-xs:size-9 max-xs:text-base">13</div>
            <div>
              <h1 className="-skew-x-6 font-display text-[22px] leading-none max-xs:text-lg">Монгол 13</h1>
              <small className="mt-1 block font-pixel text-[11px] tracking-widest text-ink-2 uppercase max-xs:hidden">Big Two · Thirteen · Online</small>
            </div>
          </div>
          {s.view === 'game' && (
            // arcade HUD readout
            <div className="flex items-center gap-2 rounded-lg border-2 border-ink bg-white px-3 py-1 font-pixel text-xs tracking-wider shadow-ink-xs max-table:order-last">
              ROUND <b className="font-display text-base leading-none font-normal text-acc">{g ? g.round : '–'}</b>
              {g && <><span className="text-dim">|</span>{g.players.filter(p => !p.isEliminated).length} PLAYERS</>}
            </div>
          )}
          <div className="flex gap-1.5">
            <Button size="sm" variant="plain" onClick={() => dispatch({ type: 'rules', open: true })}>Rules</Button>
            {s.view !== 'lobby' && <Button size="sm" variant="plain" onClick={() => leave()}>Leave</Button>}
          </div>
        </header>

        <main className={showIf('lobby')}>
          <Lobby request={request} toast={toast} onEnter={enterRoom} prefill={prefill} />
        </main>

        <main className={showIf('room')}>
          {s.lobby && <WaitingRoom lobby={s.lobby} request={request} toast={toast} />}
        </main>

        <div className={cx('grid-cols-1 gap-3.5 wide:grid-cols-[minmax(0,1fr)_300px]', showIf('game', 'grid'))}>
          {g && (
            <Table
              state={s}
              selErr={selErr}
              onToggle={toggleCard}
              onPlay={play}
              onPass={pass}
              onHint={hint}
              onClear={() => dispatch({ type: 'clear' })}
              onSort={mode => dispatch({ type: 'sort', mode })}
            />
          )}
        </div>
      </div>

      <div
        className={cx(
          // RPG dialogue box
          'pointer-events-none fixed bottom-6 left-1/2 z-60 max-w-[90vw] -translate-x-1/2 rounded-lg border-[3px] border-ink bg-white py-2.5 pr-8 pl-4 font-pixel text-sm shadow-ink transition-[opacity,translate,scale] duration-300 ease-spring',
          toastMsg.show ? 'translate-y-0 scale-100 opacity-100' : 'translate-y-5 scale-90 opacity-0',
        )}
        role="status"
      >
        {toastMsg.text}
        <span aria-hidden="true" className="absolute right-2.5 bottom-1 animate-blink text-xs text-acc">▼</span>
      </div>

      {g && s.roundOpen && s.round && (
        <RoundResultModal
          result={s.round} game={g} you={s.you} order={s.order} skewRef={skewRef}
          onClose={() => dispatch({ type: 'round_close' })}
        />
      )}
      {s.over && (
        <GameOverModal
          over={s.over} game={g} you={s.you} order={s.order} isHost={isHost}
          onPlayAgain={async () => { const r = await request('play_again', { roomId: s.roomId }); if (!r.success) toast(r.error); }}
          onLeave={async () => { await request('leave_room'); leaveToLobby(); }}
        />
      )}
      {s.rulesOpen && <RulesModal onClose={() => dispatch({ type: 'rules', open: false })} />}
      {s.confirmLeave && (
        <ConfirmModal
          kicker="Leave match"
          title="Leave the match?"
          message="Autopilot will play your seat."
          confirmLabel="Leave"
          onConfirm={() => leave(true)}
          onCancel={() => dispatch({ type: 'confirm_leave', open: false })}
        />
      )}
    </>
  );
}

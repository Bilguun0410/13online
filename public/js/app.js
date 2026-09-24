/**
 * Монгол 13 — online client.
 * Render-only: sends intents (create/join/play/pass…) and draws whatever the server broadcasts.
 * No rules or game state are decided here.
 */
(function () {
  'use strict';

  // Same origin by default (one service serves page + socket). To host the page elsewhere,
  // set window.M13_SERVER_URL = 'https://your-server.onrender.com' before this script.
  const SERVER_URL = window.M13_SERVER_URL || undefined;
  const socket = io(SERVER_URL, { transports: ['websocket', 'polling'] });

  // ───────────── Display helpers (presentation only) ─────────────
  const RANK_ORDER = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
  const SUIT_ORDER = ['d', 'c', 'h', 's'];
  const SUIT_SYM = { d: '♦', c: '♣', h: '♥', s: '♠' };
  const SEATS = { 2: ['bottom', 'top'], 3: ['bottom', 'left', 'right'], 4: ['bottom', 'left', 'top', 'right'] };
  const FLY_FROM = { bottom: ['0px', '150px', '-6deg'], top: ['0px', '-150px', '6deg'], left: ['-220px', '0px', '-10deg'], right: ['220px', '0px', '10deg'] };
  const PALETTE = [['#f3d27f', '#c4953a'], ['#8fd3fe', '#3b8fc4'], ['#f9a8d4', '#c0508f'], ['#a7f3d0', '#2f9e76']];

  const parse = id => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) });
  const rankIdx = id => RANK_ORDER.indexOf(id.slice(0, -1));
  const suitIdx = id => SUIT_ORDER.indexOf(id.slice(-1));
  const label = id => id.slice(0, -1) + SUIT_SYM[id.slice(-1)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const $ = s => document.querySelector(s);

  function cardHTML(id, cls = '', attrs = '') {
    const { rank, suit } = parse(id);
    const s = SUIT_SYM[suit];
    const red = suit === 'd' || suit === 'h';
    const center = ['J', 'Q', 'K'].includes(rank) ? `<div class="pip fc">${rank}</div>` : `<div class="pip">${s}</div>`;
    return `<div class="card ${red ? 'red' : ''} ${cls}" ${attrs} aria-label="${label(id)}">` +
      `<div class="corner tl"><span>${rank}</span><span class="s">${s}</span></div>${center}` +
      `<div class="corner br"><span>${rank}</span><span class="s">${s}</span></div></div>`;
  }
  function colorsFor(playerId) {
    const i = (S.order || []).findIndex(p => p.id === playerId);
    return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
  }
  function avatarHTML(p) {
    const [c1, c2] = colorsFor(p.id);
    const initial = p.isBot ? '🤖' : esc([...p.name][0] || '?').toUpperCase();
    return `<div class="avatar" style="--c1:${c1};--c2:${c2}">${initial}</div>`;
  }

  // ───────────── Client state (mirrors the server; never authoritative) ─────────────
  const S = {
    view: 'lobby',
    roomId: null,
    you: null,
    lobby: null,        // last room_state
    game: null,         // last state_update
    order: null,        // seat layout from game_init
    selected: new Set(),
    sortMode: 'rank',
    lastEventSeq: 0,
    seatKey: '',
    result: null,
    countdownTimer: null,
    clockSkew: 0,
  };

  const session = {
    get() { try { return JSON.parse(sessionStorage.getItem('m13.session')); } catch { return null; } },
    set(v) { try { sessionStorage.setItem('m13.session', JSON.stringify(v)); } catch {} },
    clear() { try { sessionStorage.removeItem('m13.session'); } catch {} },
  };
  const savedName = {
    get() { try { return localStorage.getItem('m13.name') || ''; } catch { return ''; } },
    set(v) { try { localStorage.setItem('m13.name', v); } catch {} },
  };

  function setView(v) {
    S.view = v;
    document.body.dataset.view = v;
    if (v !== 'game') { closeModal('#roundOverlay'); closeModal('#overOverlay'); }
  }

  const request = (event, payload = {}) => new Promise(resolve => {
    socket.timeout(8000).emit(event, payload, (err, res) => resolve(err ? { success: false, error: 'Server did not respond' } : res));
  });

  // ───────────── Lobby ─────────────
  $('#hostForm').addEventListener('submit', async e => {
    e.preventDefault();
    const playerName = $('#hostName').value.trim();
    savedName.set(playerName);
    const res = await request('create_room', { playerName });
    if (!res.success) return toast(res.error);
    enterRoom(res);
  });

  $('#joinForm').addEventListener('submit', async e => {
    e.preventDefault();
    const playerName = $('#joinName').value.trim();
    const roomId = $('#joinCode').value.trim().toUpperCase();
    savedName.set(playerName);
    const res = await request('join_room', { roomId, playerName });
    if (!res.success) return toast(res.error);
    enterRoom(res);
  });
  $('#joinCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  function enterRoom({ roomId, playerId, token }) {
    S.roomId = roomId; S.you = playerId;
    if (token) session.set({ roomId, token });
    history.replaceState(null, '', `?room=${roomId}`);
    setView('room');
  }

  function leaveToLobby(message) {
    session.clear();
    S.roomId = null; S.you = null; S.game = null; S.lobby = null; S.order = null; S.seatKey = '';
    S.selected.clear();
    history.replaceState(null, '', location.pathname);
    setView('lobby');
    if (message) toast(message);
  }

  // ───────────── Waiting room ─────────────
  function renderRoom() {
    const st = S.lobby; if (!st) return;
    const isHost = st.hostId === st.you;
    $('#roomCode').textContent = st.roomId;
    $('#seatCount').textContent = `${st.players.length} / ${st.maxPlayers}`;
    const slots = [];
    for (let i = 0; i < st.maxPlayers; i++) {
      const p = st.players[i];
      if (!p) {
        slots.push(`<li class="slot-item empty"><span class="slot-no">${i + 1}</span><span class="muted">Waiting for a player…</span></li>`);
        continue;
      }
      const badges = [p.isHost ? '<span class="tag lead">Host</span>' : '', p.isBot ? '<span class="tag bot">Bot</span>' : '<span class="tag">Player</span>',
        p.id === st.you ? '<span class="tag you">You</span>' : '', !p.isBot && !p.connected ? '<span class="tag elim">Offline</span>' : ''].join('');
      const kick = isHost && p.id !== st.you ? `<button class="btn sm plain kick" data-kick="${esc(p.id)}" title="Remove">✕</button>` : '';
      slots.push(`<li class="slot-item"><span class="slot-no">${i + 1}</span>${avatarHTMLLobby(p, i)}<span class="slot-name">${esc(p.name)}</span>${badges}${kick}</li>`);
    }
    $('#slots').innerHTML = slots.join('');
    $('#optMust3D').checked = !!st.settings.mustOpenWith3D;
    $('#optMust3D').disabled = !isHost;
    $('#ruleToggle').classList.toggle('readonly', !isHost);
    $('#btnAddBot').hidden = !isHost;
    $('#btnStart').hidden = !isHost;
    $('#btnAddBot').disabled = st.players.length >= st.maxPlayers;
    $('#btnStart').disabled = st.players.length < st.minPlayers;
    $('#waitNote').textContent = isHost
      ? (st.players.length < st.minPlayers ? 'Add a bot or invite a friend — you need at least 2 players.' : 'Ready when you are.')
      : 'Waiting for the host to start the game…';
  }
  function avatarHTMLLobby(p, i) {
    const [c1, c2] = PALETTE[i % PALETTE.length];
    return `<div class="avatar" style="--c1:${c1};--c2:${c2}">${p.isBot ? '🤖' : esc([...p.name][0] || '?').toUpperCase()}</div>`;
  }

  $('#slots').addEventListener('click', async e => {
    const b = e.target.closest('[data-kick]'); if (!b) return;
    const res = await request('kick_player', { roomId: S.roomId, playerId: b.dataset.kick });
    if (!res.success) toast(res.error);
  });
  $('#btnAddBot').addEventListener('click', async () => { const r = await request('add_bot', { roomId: S.roomId }); if (!r.success) toast(r.error); });
  $('#btnStart').addEventListener('click', async () => { const r = await request('start_game', { roomId: S.roomId }); if (!r.success) toast(r.error); });
  $('#optMust3D').addEventListener('change', async e => {
    const r = await request('update_settings', { roomId: S.roomId, mustOpenWith3D: e.target.checked });
    if (!r.success) toast(r.error);
  });
  $('#btnCopy').addEventListener('click', async () => {
    const link = `${location.origin}${location.pathname}?room=${S.roomId}`;
    try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
    catch { prompt('Copy this invite link:', link); }
  });
  $('#btnLeave').addEventListener('click', async () => {
    if (S.view === 'game' && S.game && S.game.status !== 'GAME_OVER' && !confirm('Leave the match? Autopilot will play your seat.')) return;
    await request('leave_room');
    leaveToLobby('You left the room');
  });

  // ───────────── Table ─────────────
  function viewerIndex(players) { return Math.max(0, players.findIndex(p => p.id === S.you)); }
  function seatOf(playerId) {
    const ps = S.game.players, n = ps.length, me = viewerIndex(ps);
    const i = ps.findIndex(p => p.id === playerId);
    return SEATS[n][(i - me + n) % n];
  }

  function buildSeats() {
    const ps = S.game.players;
    const key = ps.map(p => p.id).join();
    if (key === S.seatKey) return;
    S.seatKey = key;
    for (const pos of ['top', 'left', 'right']) $(`#slot-${pos}`).innerHTML = '';
    for (const p of ps) {
      if (p.id === S.you) continue;
      const el = document.createElement('div');
      el.className = 'seat'; el.dataset.pid = p.id;
      el.innerHTML = `<div class="bubble"></div>
        <div class="seat-row">${avatarHTML(p)}<div class="seat-info"><div class="seat-name">${esc(p.name)}</div><div class="seat-meta"></div></div><div class="count"></div></div>
        <div class="pts-bar"><i></i></div><div class="fan"></div><div class="think"><i></i></div>`;
      $(`#slot-${seatOf(p.id)}`).appendChild(el);
    }
  }

  function renderGame() {
    const g = S.game; if (!g) return;
    buildSeats();
    const limit = g.eliminationScore;
    const pct = s => Math.min(100, (s / limit) * 100) + '%';

    // Opponent seats
    for (const p of g.players) {
      if (p.id === S.you) continue;
      const el = document.querySelector(`.seat[data-pid="${CSS.escape(p.id)}"]`); if (!el) continue;
      const isTurn = g.turnPlayerId === p.id;
      el.classList.toggle('turn', isTurn);
      el.classList.toggle('out', p.isEliminated);
      el.querySelector('.seat-meta').innerHTML = p.isEliminated ? `<b>${p.score}</b> pts · eliminated` : `<b>${p.score}</b> / ${limit} pts`;
      const cnt = el.querySelector('.count');
      cnt.textContent = p.isEliminated ? '✕' : p.cardCount;
      cnt.classList.toggle('low', !p.isEliminated && p.cardCount > 0 && p.cardCount <= 2 && g.status === 'PLAYING');
      el.querySelector('.pts-bar i').style.setProperty('--w', pct(p.score));
      el.querySelector('.fan').innerHTML = p.isEliminated ? '' : '<div class="mini-back"></div>'.repeat(p.cardCount);
      const b = el.querySelector('.bubble');
      let txt = '', cls = '';
      if (p.isEliminated) { txt = 'Out'; cls = 'elim'; }
      else if (g.lastResult && g.lastResult.winnerId === p.id) { txt = 'Winner'; cls = 'win'; }
      else if (!p.connected) { txt = p.left ? 'Left · autopilot' : 'Offline'; cls = 'elim'; }
      else if (p.passed && g.trick.lastPlayerId) txt = 'Pass';
      else if (isTurn) txt = p.isBot ? 'Thinking…' : 'Their turn';
      b.textContent = txt; b.className = 'bubble ' + cls + (txt ? ' show' : '');
    }

    // Me
    const me = g.players.find(p => p.id === S.you) || { name: 'You', score: 0, cardCount: 0 };
    $('#meInfo').innerHTML = `${avatarHTML(me)}<div class="seat-info"><div class="seat-name">${esc(me.name)} <span class="tag you">You</span>${me.isEliminated ? ' <span class="tag elim">Eliminated</span>' : ''}${me.passed && g.trick.lastPlayerId ? ' <span class="tag">Passed</span>' : ''}</div>
      <div class="seat-meta"><b>${me.score}</b> / ${limit} pts · ${g.hand.length} cards</div><div class="pts-bar"><i style="--w:${pct(me.score)}"></i></div></div>`;
    $('#me').classList.toggle('turn', g.isYourTurn);

    renderHand();
    renderPile();
    renderBanner();
    renderControls();
    renderScoreboard();
    renderLog();
    $('#roundPill').innerHTML = `Round <b>${g.round}</b> · ${g.players.filter(p => !p.isEliminated).length} players`;
    $('#roomTag').textContent = `Room ${g.roomId}`;
  }

  function renderHand() {
    const g = S.game, h = $('#hand');
    const inHand = new Set(g.hand);
    for (const id of [...S.selected]) if (!inHand.has(id)) S.selected.delete(id);
    const me = g.players.find(p => p.id === S.you);
    if (me && me.isEliminated) { h.innerHTML = `<div class="hand-empty">You're eliminated — watching the rest of the match.</div>`; return; }
    if (!g.hand.length) { h.innerHTML = `<div class="hand-empty">${g.status === 'PLAYING' ? '' : 'No cards'}</div>`; return; }
    const ids = g.hand.slice().sort(S.sortMode === 'suit'
      ? (a, b) => suitIdx(a) - suitIdx(b) || rankIdx(a) - rankIdx(b)
      : (a, b) => rankIdx(a) - rankIdx(b) || suitIdx(a) - suitIdx(b));
    const dealt = S.dealAnim; S.dealAnim = false;
    h.innerHTML = ids.map((id, i) => {
      const cls = [S.selected.has(id) ? 'sel' : '', g.openingCard === id && g.isYourTurn ? 'must' : '', dealt ? 'deal' : ''].join(' ');
      return cardHTML(id, cls, `data-id="${id}" style="--d:${i * 40}ms"`);
    }).join('');
    h.classList.toggle('live', g.status === 'PLAYING');
    fitHand();
  }
  function fitHand() {
    const h = $('#hand'), cards = h.querySelectorAll('.card');
    if (!cards.length) return;
    const W = h.clientWidth - 8, cw = cards[0].offsetWidth, n = cards.length;
    h.style.setProperty('--step', (n > 1 ? Math.min(8, (W - n * cw) / (n - 1)) : 0) + 'px');
  }

  function renderPile() {
    const g = S.game, pile = $('#pile');
    const ev = g.lastEvent || {};
    const fresh = ev.seq && ev.seq !== S.lastEventSeq;
    if (fresh) S.lastEventSeq = ev.seq;
    if (!g.trick.cards.length) {
      pile.className = 'pile';
      pile.innerHTML = `<div class="pile-empty">${g.status === 'PLAYING' ? 'Open lead' : 'Table is empty'}</div>`;
      $('#caption').innerHTML = g.openingCard && g.status === 'PLAYING' ? `Opening play must include <b>${label(g.openingCard)}</b>` : '';
      return;
    }
    const who = g.players.find(p => p.id === g.trick.lastPlayerId);
    const [fx, fy, fr] = FLY_FROM[seatOf(g.trick.lastPlayerId)] || FLY_FROM.top;
    const animate = fresh && ev.kind === 'play';
    pile.className = 'pile' + (g.trick.cards.length === 5 ? ' five' : '');
    pile.innerHTML = g.trick.cards.map((id, i) => cardHTML(id, animate ? 'fly' : '', `style="--fx:${fx};--fy:${fy};--fr:${fr};--d:${i * 45}ms"`)).join('');
    $('#caption').innerHTML = `<b>${esc(who ? who.name : '')}</b> · ${esc(g.trick.name)}`;
  }

  function setBanner(text, you = false, flash = false) {
    const b = $('#banner');
    b.textContent = text;
    b.className = 'banner' + (you ? ' you' : '') + (flash ? ' flash' : '');
  }
  function renderBanner() {
    const g = S.game;
    const ev = g.lastEvent || {};
    if (g.status === 'ROUND_END') return setBanner('Round over');
    if (g.status === 'GAME_OVER') return setBanner('Match over');
    if (ev.kind === 'trick_won' && ev.seq === S.lastEventSeq && !g.trick.cards.length) {
      const w = g.players.find(p => p.id === ev.playerId);
      if (w) return setBanner(w.id === S.you ? 'You take the trick — your lead' : `${w.name} takes the trick`, w.id === S.you, true);
    }
    const cur = g.players.find(p => p.id === g.turnPlayerId);
    if (!cur) return setBanner('Waiting…');
    if (g.isYourTurn) {
      if (g.openingCard) setBanner(`Your turn — open with ${label(g.openingCard)}`, true);
      else if (g.trick.cards.length) setBanner(`Your turn — beat ${g.trick.name} or pass`, true);
      else setBanner('Your lead — play any combination', true);
    } else setBanner(`${cur.name}'s turn…`);
  }

  function renderControls() {
    const g = S.game;
    const n = S.selected.size;
    const si = $('#selInfo');
    if (!g.isYourTurn) si.textContent = g.status === 'PLAYING' ? 'Waiting for your turn…' : '';
    else if (!n) si.textContent = g.trick.cards.length ? `Beat ${g.trick.name} or pass` : 'Your lead — play any combination';
    else si.textContent = `${n} card${n > 1 ? 's' : ''} selected: ${[...S.selected].sort((a, b) => rankIdx(a) - rankIdx(b) || suitIdx(a) - suitIdx(b)).map(label).join(' ')}`;
    si.className = 'sel-info' + (si.dataset.err ? ' bad' : '');
    $('#btnPlay').disabled = !(g.isYourTurn && n > 0);
    $('#btnPass').disabled = !g.canPass;
    $('#btnPass').title = g.isYourTurn && !g.canPass ? "You're leading — you can't pass" : '';
    $('#btnHint').disabled = !g.isYourTurn;
    $('#btnClear').disabled = !n;
    $('#sortRank').classList.toggle('on', S.sortMode === 'rank');
    $('#sortSuit').classList.toggle('on', S.sortMode === 'suit');
  }

  function renderScoreboard() {
    const g = S.game;
    $('#scoreboard').innerHTML = g.players.map(p => {
      const tags = (p.isEliminated ? '<span class="tag elim">Out</span>' : '') +
        (p.isBot ? '<span class="tag bot">Bot</span>' : '') +
        (!p.connected ? '<span class="tag elim">Offline</span>' : '') +
        (g.trick.lastPlayerId === p.id ? '<span class="tag lead">On table</span>' : '');
      return `<div class="sb-row ${p.isEliminated ? 'out' : ''} ${g.turnPlayerId === p.id ? 'turn' : ''}">
        ${avatarHTML(p)}
        <div class="sb-main"><div class="sb-name">${esc(p.name)}${p.id === S.you ? ' (you)' : ''}${tags}</div><div class="pts-bar"><i style="--w:${Math.min(100, p.score / g.eliminationScore * 100)}%"></i></div></div>
        <div class="sb-cards">${p.isEliminated ? '—' : p.cardCount + ' cards'}</div>
        <div class="sb-pts">${p.score}</div>
      </div>`;
    }).join('');
  }

  function renderLog() {
    const g = S.game;
    $('#log').innerHTML = g.log.slice().reverse().map(e => {
      if (!e.playerId) return `<li><span class="sys">${esc(e.text)}</span></li>`;
      const p = g.players.find(x => x.id === e.playerId);
      const [c1] = colorsFor(e.playerId);
      const isPlay = e.text !== 'passes' && e.text !== 'goes out!';
      const body = isPlay ? `<span class="cardtxt">${esc(e.text).replace(/([0-9JQKA]+)([♥♦])/g, '<span class="r">$1$2</span>')}</span>` : `<span class="sys">${esc(e.text)}</span>`;
      return `<li><span class="who" style="color:${c1}">${esc(p ? p.name : '?')}</span>${body}</li>`;
    }).join('');
  }

  // ───────────── Round / match results ─────────────
  function showRoundResult(r) {
    if (!S.game) return;
    S.result = r;
    const nameOf = id => (S.game.players.find(p => p.id === id) || {}).name || '?';
    const winnerIsYou = r.winnerId === S.you;
    $('#roundTitle').textContent = `Round ${r.round}: ${winnerIsYou ? 'you went out!' : `${nameOf(r.winnerId)} went out`}`;
    const elim = r.results.filter(x => x.eliminated).map(x => x.name);
    $('#roundSub').textContent = elim.length ? `Eliminated: ${elim.join(', ')}.` : 'Penalty: 1 per card · ×2 for 10–12 cards · 39 for all 13.';
    $('#roundList').innerHTML = resultRows(r);
    if (r.gameOver) return; // game_over modal takes over
    openModal('#roundOverlay');
    startCountdown(r.nextRoundAt);
  }

  function resultRows(r) {
    return r.results.slice().sort((a, b) => a.penalty - b.penalty || a.before - b.before).map((x, i) => {
      const why = x.cardsLeft === 0 ? 'Out of cards — no penalty'
        : x.multiplier === 3 ? '13 cards left · triple penalty 13 × 3'
        : x.multiplier === 2 ? `${x.cardsLeft} cards left · double penalty ${x.cardsLeft} × 2`
        : `${x.cardsLeft} card${x.cardsLeft > 1 ? 's' : ''} left · 1 point each`;
      const cls = x.id === r.winnerId ? 'winner' : x.eliminated ? 'elim' : '';
      const left = x.remaining.length ? `<div class="left">${x.remaining.map(id => cardHTML(id)).join('')}</div>` : '';
      return `<div class="res-item ${cls}" style="--d:${0.1 + i * 0.12}s">
        ${avatarHTML(x)}
        <div><div class="name">${esc(x.name)}${x.id === S.you ? ' (you)' : ''}${x.eliminated ? ' <span class="tag elim">Eliminated</span>' : ''}</div><div class="why">${why}</div>${left}</div>
        <div class="pts"><div class="pen">${x.penalty ? '+' + x.penalty : '0'}</div><div class="tot">${x.before} → <b>${x.after}</b> / ${S.game.eliminationScore}</div></div>
      </div>`;
    }).join('');
  }

  function startCountdown(at) {
    clearInterval(S.countdownTimer);
    const el = $('#roundCountdown');
    const tick = () => {
      const s = Math.max(0, Math.ceil((at - (Date.now() + S.clockSkew)) / 1000));
      el.textContent = s ? `Next round in ${s}…` : 'Dealing…';
      if (!s) clearInterval(S.countdownTimer);
    };
    tick(); S.countdownTimer = setInterval(tick, 250);
  }

  function showGameOver(g) {
    closeModal('#roundOverlay');
    const champ = g.standings.find(s => s.id === g.winnerId) || g.standings[0];
    $('#overTitle').textContent = champ.id === S.you ? 'You win the match!' : `${champ.name} wins the match`;
    $('#overSub').textContent = `Last player standing after ${g.rounds} round${g.rounds > 1 ? 's' : ''}.`;
    $('#overList').innerHTML = g.standings.map((s, i) => `
      <div class="res-item ${s.id === g.winnerId ? 'winner' : 'elim'}" style="--d:${0.1 + i * 0.12}s">
        ${avatarHTML(s)}
        <div><div class="name">${s.place}. ${esc(s.name)}${s.id === S.you ? ' (you)' : ''}</div><div class="why">${s.isEliminated ? 'Eliminated' : 'Champion'}</div></div>
        <div class="pts"><div class="pen">${s.score}</div><div class="tot">points</div></div>
      </div>`).join('');
    const isHost = S.game && S.game.hostId === S.you;
    $('#btnPlayAgain').hidden = !isHost;
    $('#overSub').textContent += isHost ? '' : ' Waiting for the host to start another game…';
    openModal('#overOverlay');
  }

  $('#btnRoundClose').addEventListener('click', () => closeModal('#roundOverlay'));
  $('#btnPlayAgain').addEventListener('click', async () => { const r = await request('play_again', { roomId: S.roomId }); if (!r.success) toast(r.error); });
  $('#btnOverLeave').addEventListener('click', async () => { await request('leave_room'); leaveToLobby(); });

  // ───────────── Hand input ─────────────
  $('#hand').addEventListener('click', e => {
    const c = e.target.closest('.card[data-id]');
    if (!c || !S.game || S.game.status !== 'PLAYING') return;
    const id = c.dataset.id;
    if (S.selected.has(id)) S.selected.delete(id); else S.selected.add(id);
    delete $('#selInfo').dataset.err;
    renderHand(); renderControls();
  });

  function play() {
    if (!S.game || !S.game.isYourTurn || !S.selected.size) return;
    socket.emit('play_cards', { roomId: S.roomId, cards: [...S.selected] });
  }
  function pass() {
    if (!S.game || !S.game.canPass) return;
    S.selected.clear();
    socket.emit('pass_turn', { roomId: S.roomId });
  }
  async function hint() {
    if (!S.game || !S.game.isYourTurn) return;
    const r = await request('request_hint', { roomId: S.roomId });
    if (!r.success) return toast(r.error);
    if (!r.cards.length) { S.selected.clear(); toast('Nothing beats that — pass'); }
    else S.selected = new Set(r.cards);
    renderHand(); renderControls();
  }
  const clearSel = () => { S.selected.clear(); if (S.game) { renderHand(); renderControls(); } };
  const setSort = m => { S.sortMode = m; if (S.game) { renderHand(); renderControls(); } };

  $('#btnPlay').addEventListener('click', play);
  $('#btnPass').addEventListener('click', pass);
  $('#btnHint').addEventListener('click', hint);
  $('#btnClear').addEventListener('click', clearSel);
  $('#sortRank').addEventListener('click', () => setSort('rank'));
  $('#sortSuit').addEventListener('click', () => setSort('suit'));
  window.addEventListener('resize', () => { if (S.view === 'game') fitHand(); });

  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (!$('#rulesOverlay').hidden) { if (k === 'escape' || k === 'enter') closeModal('#rulesOverlay'); return; }
    if (!$('#roundOverlay').hidden && k === 'escape') return closeModal('#roundOverlay');
    if (S.view !== 'game' || !$('#overOverlay').hidden) return;
    if (k === 'enter') { e.preventDefault(); play(); }
    else if (k === 'p') pass();
    else if (k === 'h') hint();
    else if (k === 's') setSort(S.sortMode === 'rank' ? 'suit' : 'rank');
    else if (k === 'escape') clearSel();
  });

  // ───────────── Modals / toast ─────────────
  function openModal(sel) { $(sel).hidden = false; }
  function closeModal(sel) { $(sel).hidden = true; }
  let toastT = null;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600);
  }
  $('#btnRules').addEventListener('click', () => openModal('#rulesOverlay'));
  $('#btnRulesClose').addEventListener('click', () => closeModal('#rulesOverlay'));
  $('#rulesOverlay').addEventListener('click', e => { if (e.target === e.currentTarget) closeModal('#rulesOverlay'); });

  // ───────────── Socket events ─────────────
  socket.on('connect', async () => {
    $('#connBanner').hidden = true;
    const saved = session.get();
    if (!saved) return;
    const res = await request('resume', saved);
    if (!res.success) { session.clear(); if (S.view !== 'lobby') leaveToLobby(res.error); else prefillJoin(saved.roomId); return; }
    S.roomId = res.roomId; S.you = res.playerId;
    if (res.status === 'LOBBY') setView('room');
  });
  socket.on('disconnect', () => { $('#connBanner').hidden = false; });

  socket.on('room_state', st => {
    S.lobby = st; S.roomId = st.roomId; S.you = st.you;
    S.game = null; S.seatKey = '';
    if (S.view !== 'room') setView('room');
    renderRoom();
  });

  socket.on('game_init', init => {
    S.order = init.order; S.you = init.you; S.roomId = init.roomId;
    S.seatKey = ''; S.selected.clear(); S.lastEventSeq = 0;
    setView('game');
  });

  socket.on('state_update', st => {
    const prev = S.game;
    S.clockSkew = st.serverTime - Date.now();
    if (!S.order) S.order = st.players.map(p => ({ id: p.id, name: p.name, isBot: p.isBot }));
    if (st.lastEvent && st.lastEvent.kind === 'deal' && st.lastEvent.seq !== S.lastEventSeq) { S.dealAnim = true; S.selected.clear(); closeModal('#roundOverlay'); }
    S.game = st; S.you = st.you;
    if (S.view !== 'game') setView('game');
    renderGame();
    // Reconnected mid-results: re-open the summary
    if (!prev && st.lastResult) { if (st.status === 'GAME_OVER' && st.lastResult.standings) showGameOver({ winnerId: st.lastResult.championId, standings: st.lastResult.standings, rounds: st.lastResult.round }); else showRoundResult(st.lastResult); }
  });

  socket.on('round_result', r => showRoundResult(r));
  socket.on('game_over', g => showGameOver(g));
  socket.on('error_alert', ({ message }) => {
    toast(message);
    const si = $('#selInfo'); si.dataset.err = '1'; si.textContent = message; si.className = 'sel-info bad';
    setTimeout(() => { delete si.dataset.err; if (S.game) renderControls(); }, 2600);
  });
  socket.on('kicked', () => leaveToLobby('The host removed you from the room'));

  // ───────────── Boot ─────────────
  function prefillJoin(code) {
    if (!code) return;
    $('#joinCode').value = String(code).toUpperCase().slice(0, 4);
    ($('#joinName').value ? $('#joinForm button') : $('#joinName')).focus();
  }
  const name = savedName.get();
  $('#hostName').value = name; $('#joinName').value = name;
  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom && !session.get()) prefillJoin(urlRoom);
})();

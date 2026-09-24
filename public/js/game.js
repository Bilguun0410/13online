/**
 * Монгол 13 — game flow, rendering and input.
 * Depends on js/engine.js (globalThis.M13).
 */
(function () {
  'use strict';

  const {
    RANKS, SUITS, SUIT_SYM, TYPE_LABEL,
    createDeck, cardLabel, rand, shuffle,
    identify, beats, aiDecide, penaltyFor,
  } = globalThis.M13;

  const $ = s => document.querySelector(s);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ELIM_AT = 30;
  const AI_PROFILES = [
    { name: 'Бат', c1: '#8fd3fe', c2: '#3b8fc4' },
    { name: 'Сараа', c1: '#f9a8d4', c2: '#c0508f' },
    { name: 'Тэмүүлэн', c1: '#a7f3d0', c2: '#2f9e76' },
  ];
  const SEATS = { 2: ['bottom', 'top'], 3: ['bottom', 'left', 'right'], 4: ['bottom', 'left', 'top', 'right'] };
  const FLY_FROM = { bottom: ['0px', '150px', '-6deg'], top: ['0px', '-150px', '6deg'], left: ['-220px', '0px', '-10deg'], right: ['220px', '0px', '10deg'] };

  const G = {
    gen: 0, n: 4, phase: 'setup', players: [], round: 0, turn: 0,
    lead: null,          // { pi, combo }
    passes: 0, lastWinner: null, selected: new Set(), sortMode: 'rank', log: [],
    busy: false, animPile: false, dealAnim: false,
  };
  const active = () => G.players.map((p, i) => i).filter(i => !G.players[i].out);
  function nextActive(i) { const n = G.players.length; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!G.players[j].out) return j; } return i; }
  const human = () => G.players[0];
  const isHumanTurn = () => G.phase === 'play' && G.turn === 0 && !human().out && !G.busy;
  const spectating = () => human() && human().out;

  function sortHand(hand) {
    return G.sortMode === 'suit' ? hand.sort((a, b) => a.s - b.s || a.r - b.r) : hand.sort((a, b) => a.p - b.p);
  }

  // ---------- Match / round flow ----------
  function newMatch(n) {
    G.gen++;
    G.n = n;
    G.players = [{ name: 'You', human: true, c1: '#f3d27f', c2: '#c4953a' }, ...AI_PROFILES.slice(0, n - 1)]
      .map((p, i) => ({ ...p, seat: SEATS[n][i], score: 0, out: false, hand: [], passed: false, finished: false }));
    G.round = 0; G.lastWinner = null; G.log = [];
    buildSeats();
    startRound();
  }

  function startRound() {
    G.round++;
    const deck = shuffle(createDeck());
    const act = active();
    act.forEach((pi, k) => { G.players[pi].hand = sortHand(deck.slice(k * 13, k * 13 + 13)); G.players[pi].passed = false; });
    G.players.forEach(p => { if (p.out) p.hand = []; });
    G.lead = null; G.passes = 0; G.selected.clear(); G.phase = 'play'; G.busy = false;

    if (G.round === 1 || G.lastWinner == null || G.players[G.lastWinner].out) {
      // Round 1: the lowest dealt card (3♦ whenever it's in play) opens; any combination may be led
      let best = null, bestPi = act[0];
      for (const pi of act) for (const c of G.players[pi].hand) if (!best || c.p < best.p) { best = c; bestPi = pi; }
      G.turn = bestPi;
      addLog(null, `Round ${G.round}: ${G.players[bestPi].name} ${bestPi === 0 ? 'hold' : 'holds'} ${cardLabel(best)} and ${bestPi === 0 ? 'open' : 'opens'}.`);
    } else {
      G.turn = G.lastWinner; // later rounds: previous winner leads
      addLog(null, `Round ${G.round}: ${G.players[G.turn].name} ${G.turn === 0 ? 'lead' : 'leads'} as last round's winner.`);
    }
    G.dealAnim = true;
    renderAll();
    runTurn();
  }

  function runTurn() {
    renderAll();
    if (G.phase !== 'play') return;
    const pi = G.turn, gen = G.gen;
    if (pi === 0 && !human().out) return; // wait for human input
    const delay = spectating() ? 350 + rand() * 250 : 600 + rand() * 400;
    const bar = document.querySelector(`.seat[data-pi="${pi}"] .think i`);
    if (bar) { bar.classList.remove('run'); void bar.offsetWidth; bar.style.setProperty('--t', delay + 'ms'); bar.classList.add('run'); }
    setTimeout(() => { if (gen === G.gen && G.phase === 'play' && G.turn === pi) aiAct(pi); }, delay);
  }

  function ctxFor(pi, strategic) {
    const others = active().filter(i => i !== pi);
    return {
      lead: G.lead ? G.lead.combo : null, strategic,
      oppCounts: others.map(i => G.players[i].hand.length),
      nextCount: G.players[nextActive(pi)].hand.length,
    };
  }

  function aiAct(pi) {
    const choice = aiDecide(G.players[pi].hand, ctxFor(pi, true));
    if (choice) doPlay(pi, choice); else doPass(pi);
  }

  function doPlay(pi, combo) {
    const p = G.players[pi];
    const ids = new Set(combo.cards.map(c => c.id));
    p.hand = p.hand.filter(c => !ids.has(c.id));
    G.lead = { pi, combo };
    G.passes = 0;
    G.players.forEach(q => (q.passed = false));
    if (pi === 0) G.selected.clear();
    addLog(pi, combo.name, true);
    G.animPile = true;
    if (!p.hand.length) return endRound(pi);
    G.turn = nextActive(pi);
    runTurn();
  }

  async function doPass(pi) {
    const p = G.players[pi];
    p.passed = true; G.passes++;
    addLog(pi, 'passes');
    if (G.passes >= active().length - 1) {
      const w = G.lead.pi, gen = G.gen;
      G.busy = true;
      G.turn = w;
      renderAll();
      setBanner(`${G.players[w].name} ${w === 0 ? 'take' : 'takes'} the trick — ${w === 0 ? 'your' : 'their'} lead`, w === 0, true);
      await sleep(spectating() ? 500 : 900);
      if (gen !== G.gen) return;
      $('#pile').classList.add('clear');
      await sleep(320);
      if (gen !== G.gen) return;
      G.lead = null; G.passes = 0; G.busy = false;
      G.players.forEach(q => (q.passed = false));
      addLog(null, `${G.players[w].name} ${w === 0 ? 'control' : 'controls'} the table.`);
      runTurn();
    } else {
      G.turn = nextActive(pi);
      runTurn();
    }
  }

  async function endRound(winner) {
    G.phase = 'roundEnd';
    G.lastWinner = winner;
    const gen = G.gen;
    const results = [];
    for (const pi of active()) {
      const p = G.players[pi];
      const left = p.hand.length, pen = penaltyFor(left);
      const before = p.score;
      p.score += pen;
      const elim = p.score >= ELIM_AT;
      results.push({ pi, left, pen, before, cards: p.hand.slice().sort((a, b) => a.p - b.p), elim });
    }
    results.forEach(r => { if (r.elim) G.players[r.pi].out = true; });
    addLog(winner, winner === 0 ? 'go out! 🎉' : 'goes out! 🎉');
    results.filter(r => r.elim).forEach(r => addLog(null, `${G.players[r.pi].name} ${r.pi === 0 ? 'are' : 'is'} eliminated (${G.players[r.pi].score} pts).`));
    renderAll();
    setBanner(`${G.players[winner].name} ${winner === 0 ? 'shed' : 'shed'} every card!`, winner === 0, true);
    await sleep(1100);
    if (gen !== G.gen) return;
    showRoundResults(winner, results);
  }

  function showRoundResults(winner, results) {
    const survivors = active();
    const matchOver = survivors.length <= 1;
    if (matchOver) G.phase = 'matchEnd';
    const w = G.players[winner];
    const champ = matchOver ? G.players[survivors[0]] : null;

    $('#roundTitle').innerHTML = matchOver
      ? `<div class="trophy">🏆</div>${champ.human ? 'You win the match!' : `${champ.name} wins the match`}`
      : `Round ${G.round}: ${w.human ? 'you went out!' : `${w.name} went out`}`;
    const elimNames = results.filter(r => r.elim).map(r => G.players[r.pi].name);
    $('#roundSub').textContent = matchOver
      ? `Last player standing after ${G.round} round${G.round > 1 ? 's' : ''}.`
      : elimNames.length ? `Eliminated: ${elimNames.join(', ')}. ${survivors.length} players remain.` : `Penalty: 1 per card · ×2 for 10–12 cards · 39 for all 13.`;

    const order = results.slice().sort((a, b) => a.pen - b.pen || a.before - b.before);
    $('#roundList').innerHTML = order.map((r, i) => {
      const p = G.players[r.pi];
      const why = r.left === 0 ? 'Out of cards — no penalty'
        : r.left === 13 ? '13 cards left · triple penalty 13 × 3'
        : r.left >= 10 ? `${r.left} cards left · double penalty ${r.left} × 2`
        : `${r.left} card${r.left > 1 ? 's' : ''} left · 1 point each`;
      const cls = r.pi === winner ? 'winner' : r.elim ? 'elim' : '';
      const leftCards = r.cards.length ? `<div class="left">${r.cards.map(c => cardHTML(c)).join('')}</div>` : '';
      return `<div class="res-item ${cls}" style="--d:${0.1 + i * 0.12}s">
        ${avatarHTML(p)}
        <div><div class="name">${p.name}${r.elim ? ' <span class="tag elim">Eliminated</span>' : ''}</div><div class="why">${why}</div>${leftCards}</div>
        <div class="pts"><div class="pen">${r.pen ? '+' + r.pen : '0'}</div><div class="tot">${r.before} → <b>${p.score}</b> / ${ELIM_AT}</div></div>
      </div>`;
    }).join('');
    $('#btnNextRound').textContent = matchOver ? 'New match' : spectating() ? 'Next round (spectate)' : 'Next round';
    openM('#roundOverlay');
    $('#btnNextRound').focus();
  }

  // ---------- Human actions ----------
  function selectedCards() { return human() ? human().hand.filter(c => G.selected.has(c.id)) : []; }

  function evalSelection() {
    const cards = selectedCards();
    if (!cards.length) {
      if (!isHumanTurn()) return { ok: false, msg: G.phase === 'play' && !spectating() ? 'Waiting for your turn…' : '', neutral: true };
      return { ok: false, msg: G.lead ? `Beat ${G.lead.combo.name} or pass` : 'Your lead — play any combination', neutral: true };
    }
    const combo = identify(cards);
    if (!combo) return { ok: false, msg: `${cards.length} card${cards.length > 1 ? 's' : ''} — not a valid combination` };
    if (G.lead) {
      const L = G.lead.combo;
      if (combo.type !== L.type) return { ok: false, msg: `${combo.name} — you need a ${TYPE_LABEL[L.type]}` };
      if (!beats(combo, L)) return { ok: false, msg: `${combo.name} doesn't beat ${L.name}` };
      return { ok: isHumanTurn(), combo, msg: `${combo.name} beats ${L.name}` };
    }
    return { ok: isHumanTurn(), combo, msg: combo.name };
  }

  function humanPlay() {
    if (!isHumanTurn()) return;
    const ev = evalSelection();
    if (!ev.ok) { toast(ev.msg || 'Select a valid combination'); return; }
    doPlay(0, ev.combo);
  }
  function humanPass() {
    if (!isHumanTurn() || !G.lead) return;
    G.selected.clear();
    doPass(0);
  }
  function humanHint() {
    if (!isHumanTurn()) return;
    const c = aiDecide(human().hand, ctxFor(0, false));
    if (!c) { G.selected.clear(); renderHand(); renderControls(); toast('Nothing in your hand beats that — pass'); return; }
    G.selected = new Set(c.cards.map(x => x.id));
    renderHand(); renderControls();
  }
  function toggleCard(id) {
    if (G.phase !== 'play' || spectating()) return;
    if (G.selected.has(id)) G.selected.delete(id); else G.selected.add(id);
    renderHand(); renderControls();
  }

  // ---------- Rendering ----------
  function faceHTML(c) {
    const r = RANKS[c.r], s = SUIT_SYM[SUITS[c.s]];
    const center = c.r >= 8 && c.r <= 10 ? `<div class="pip fc">${r}</div>` : `<div class="pip">${s}</div>`;
    return `<div class="corner tl"><span>${r}</span><span class="s">${s}</span></div>${center}<div class="corner br"><span>${r}</span><span class="s">${s}</span></div>`;
  }
  function cardHTML(c, cls = '', attrs = '') {
    const red = c.s === 0 || c.s === 2;
    return `<div class="card ${red ? 'red' : ''} ${cls}" ${attrs} aria-label="${cardLabel(c)}">${faceHTML(c)}</div>`;
  }
  function avatarHTML(p) { return `<div class="avatar" style="--c1:${p.c1};--c2:${p.c2}">${p.human ? 'Я' : p.name[0]}</div>`; }

  function buildSeats() {
    for (const pos of ['top', 'left', 'right']) $(`#slot-${pos}`).innerHTML = '';
    G.players.forEach((p, i) => {
      if (i === 0) return;
      const el = document.createElement('div');
      el.className = 'seat'; el.dataset.pi = i;
      el.innerHTML = `<div class="bubble"></div>
        <div class="seat-row">${avatarHTML(p)}<div class="seat-info"><div class="seat-name">${p.name}</div><div class="seat-meta"></div></div><div class="count"></div></div>
        <div class="pts-bar"><i></i></div><div class="fan"></div><div class="think"><i></i></div>`;
      $(`#slot-${p.seat}`).appendChild(el);
    });
  }

  function renderSeats() {
    G.players.forEach((p, i) => {
      if (i === 0) return;
      const el = document.querySelector(`.seat[data-pi="${i}"]`);
      if (!el) return;
      const n = p.hand.length;
      el.classList.toggle('turn', G.phase === 'play' && G.turn === i && !p.out);
      el.classList.toggle('out', p.out);
      el.querySelector('.seat-meta').innerHTML = p.out ? `<b>${p.score}</b> pts · eliminated` : `<b>${p.score}</b> / ${ELIM_AT} pts`;
      const cnt = el.querySelector('.count');
      cnt.textContent = p.out ? '✕' : n;
      cnt.classList.toggle('low', !p.out && n > 0 && n <= 2 && G.phase === 'play');
      el.querySelector('.pts-bar i').style.setProperty('--w', Math.min(100, (p.score / ELIM_AT) * 100) + '%');
      el.querySelector('.fan').innerHTML = p.out ? '' : '<div class="mini-back"></div>'.repeat(n);
      const b = el.querySelector('.bubble');
      let txt = '', cls = '';
      if (p.out) { txt = 'Out'; cls = 'elim'; }
      else if (G.phase !== 'play' && G.lastWinner === i && n === 0) { txt = 'Winner'; cls = 'win'; }
      else if (p.passed && G.lead) txt = 'Pass';
      else if (G.phase === 'play' && G.turn === i && !G.busy) txt = 'Thinking…';
      b.textContent = txt; b.className = 'bubble ' + cls + (txt ? ' show' : '');
    });
  }

  function renderMe() {
    const p = human(); if (!p) return;
    $('#meInfo').innerHTML = `${avatarHTML(p)}<div class="seat-info"><div class="seat-name">You${p.out ? ' <span class="tag elim">Eliminated</span>' : ''}${p.passed && G.lead ? ' <span class="tag">Passed</span>' : ''}</div>
      <div class="seat-meta"><b>${p.score}</b> / ${ELIM_AT} pts · ${p.hand.length} cards</div><div class="pts-bar"><i style="--w:${Math.min(100, p.score / ELIM_AT * 100)}%"></i></div></div>`;
    $('#me').classList.toggle('turn', isHumanTurn());
  }

  function renderHand() {
    const p = human(); const h = $('#hand');
    if (!p) return;
    sortHand(p.hand);
    if (p.out) { h.innerHTML = `<div class="hand-empty">You're eliminated — spectating the rest of the match.</div>`; h.classList.remove('live'); return; }
    if (!p.hand.length) { h.innerHTML = `<div class="hand-empty">${G.phase === 'setup' ? '' : 'No cards left'}</div>`; return; }
    h.innerHTML = p.hand.map((c, i) => {
      const cls = [G.selected.has(c.id) ? 'sel' : '', G.dealAnim ? 'deal' : ''].join(' ');
      return cardHTML(c, cls, `data-id="${c.id}" style="--d:${i * 40}ms"`);
    }).join('');
    h.classList.toggle('live', G.phase === 'play');
    G.dealAnim = false;
    fitHand();
  }
  function fitHand() {
    const h = $('#hand'), cards = h.querySelectorAll('.card');
    if (!cards.length) return;
    const W = h.clientWidth - 8, cw = cards[0].offsetWidth, n = cards.length;
    const step = n > 1 ? Math.min(8, (W - n * cw) / (n - 1)) : 0;
    h.style.setProperty('--step', step + 'px');
  }

  function renderPile() {
    const pile = $('#pile');
    pile.classList.remove('clear');
    if (!G.lead) {
      pile.className = 'pile';
      pile.innerHTML = `<div class="pile-empty">${G.phase === 'play' ? 'Open lead' : 'Table is empty'}</div>`;
      $('#caption').innerHTML = '';
      return;
    }
    const { pi, combo } = G.lead;
    const [fx, fy, fr] = FLY_FROM[G.players[pi].seat];
    pile.className = 'pile' + (combo.size === 5 ? ' five' : '');
    pile.innerHTML = combo.cards.map((c, i) => cardHTML(c, G.animPile ? 'fly' : '', `style="--fx:${fx};--fy:${fy};--fr:${fr};--d:${i * 45}ms"`)).join('');
    $('#caption').innerHTML = `<b>${G.players[pi].name}</b> · ${combo.name}`;
    G.animPile = false;
  }

  function setBanner(text, you = false, flash = false) {
    const b = $('#banner');
    b.textContent = text;
    b.className = 'banner' + (you ? ' you' : '') + (flash ? ' flash' : '');
  }
  function renderBanner() {
    if (G.busy) return;
    if (G.phase === 'setup') return setBanner('Choose players to start');
    if (G.phase !== 'play') return;
    const p = G.players[G.turn];
    if (G.turn === 0 && !p.out) {
      if (G.lead) setBanner(`Your turn — beat ${G.lead.combo.name} or pass`, true);
      else setBanner('Your lead — play any combination', true);
    } else setBanner(`${p.name}'s turn…`);
  }

  function renderControls() {
    const ev = evalSelection();
    const si = $('#selInfo');
    si.textContent = ev.msg || (spectating() ? 'Spectating' : 'Select cards to play');
    si.className = 'sel-info' + (ev.neutral || !G.selected.size ? '' : ev.combo ? ' ok' : ' bad');
    const my = isHumanTurn();
    $('#btnPlay').disabled = !(my && ev.ok);
    $('#btnPass').disabled = !(my && G.lead);
    $('#btnPass').title = my && !G.lead ? "You're leading — you can't pass" : '';
    $('#btnHint').disabled = !my;
    $('#btnClear').disabled = !G.selected.size;
    $('#sortRank').classList.toggle('on', G.sortMode === 'rank');
    $('#sortSuit').classList.toggle('on', G.sortMode === 'suit');
  }

  function renderScoreboard() {
    $('#scoreboard').innerHTML = G.players.map((p, i) => {
      const tags = (p.out ? '<span class="tag elim">Out</span>' : '') + (G.lead && G.lead.pi === i && !p.out ? '<span class="tag lead">On table</span>' : '');
      return `<div class="sb-row ${p.out ? 'out' : ''} ${G.phase === 'play' && G.turn === i ? 'turn' : ''}">
        ${avatarHTML(p)}
        <div class="sb-main"><div class="sb-name">${p.name}${tags}</div><div class="pts-bar"><i style="--w:${Math.min(100, p.score / ELIM_AT * 100)}%"></i></div></div>
        <div class="sb-cards">${p.out ? '—' : p.hand.length + ' cards'}</div>
        <div class="sb-pts">${p.score}</div>
      </div>`;
    }).join('') || '<div class="sb-sub">No match yet</div>';
    $('#roundPill').innerHTML = G.round ? `Round <b>${G.round}</b> · ${active().length} players` : 'Round <b>–</b>';
  }

  function addLog(pi, text, isPlay = false) {
    G.log.unshift({ pi, text, isPlay });
    G.log = G.log.slice(0, 40);
  }
  function renderLog() {
    $('#log').innerHTML = G.log.map(e => {
      if (e.pi == null) return `<li><span class="sys">${e.text}</span></li>`;
      const p = G.players[e.pi];
      const body = e.isPlay ? `<span class="cardtxt">${e.text.replace(/([0-9JQKA]+)([♥♦])/g, '<span class="r">$1$2</span>')}</span>` : `<span class="sys">${e.text}</span>`;
      return `<li><span class="who" style="color:${p.c1}">${p.name}</span>${body}</li>`;
    }).join('');
  }

  function renderAll() {
    renderSeats(); renderMe(); renderHand(); renderPile(); renderBanner(); renderControls(); renderScoreboard(); renderLog();
  }

  // ---------- Modals / toast ----------
  function openM(sel) { $(sel).hidden = false; }
  function closeM(sel) { $(sel).hidden = true; }
  const anyModal = () => ['#setupOverlay', '#roundOverlay', '#rulesOverlay'].some(s => !$(s).hidden);
  let toastT = null;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

  // ---------- Events ----------
  $('#hand').addEventListener('click', e => { const c = e.target.closest('.card[data-id]'); if (c) toggleCard(c.dataset.id); });
  $('#btnPlay').addEventListener('click', humanPlay);
  $('#btnPass').addEventListener('click', humanPass);
  $('#btnHint').addEventListener('click', humanHint);
  $('#btnClear').addEventListener('click', () => { G.selected.clear(); renderHand(); renderControls(); });
  $('#sortRank').addEventListener('click', () => { G.sortMode = 'rank'; renderHand(); renderControls(); });
  $('#sortSuit').addEventListener('click', () => { G.sortMode = 'suit'; renderHand(); renderControls(); });
  $('#btnRules').addEventListener('click', () => openM('#rulesOverlay'));
  $('#btnSetupRules').addEventListener('click', () => openM('#rulesOverlay'));
  $('#btnRulesClose').addEventListener('click', () => closeM('#rulesOverlay'));
  $('#btnNew').addEventListener('click', () => { closeM('#roundOverlay'); openM('#setupOverlay'); });
  $('#countSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    $('#countSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  });
  $('#btnStart').addEventListener('click', () => {
    const n = +$('#countSeg .on').dataset.n;
    closeM('#setupOverlay');
    newMatch(n);
  });
  $('#btnNextRound').addEventListener('click', () => {
    closeM('#roundOverlay');
    if (G.phase === 'matchEnd') openM('#setupOverlay'); else startRound();
  });
  $('#rulesOverlay').addEventListener('click', e => { if (e.target === e.currentTarget) closeM('#rulesOverlay'); });
  window.addEventListener('resize', fitHand);

  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (!$('#rulesOverlay').hidden) { if (k === 'escape' || k === 'enter') closeM('#rulesOverlay'); return; }
    if (anyModal()) return;
    if (k === 'enter') { e.preventDefault(); humanPlay(); }
    else if (k === 'p') humanPass();
    else if (k === 'h') humanHint();
    else if (k === 's') { G.sortMode = G.sortMode === 'rank' ? 'suit' : 'rank'; renderHand(); renderControls(); }
    else if (k === 'escape') { G.selected.clear(); renderHand(); renderControls(); }
  });

  renderAll();
})();

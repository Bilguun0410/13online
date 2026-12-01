'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { RoomManager, GameError, CHARACTER_IDS } = require('../server/rooms');
const E = require('../server/engine');
const VOICE = require('../server/voices');

/** Minimal Socket.io stand-in that records emits per socket id. */
function fakeIo() {
  const sent = [];
  const listeners = [];
  return {
    sent,
    onEmit(fn) { listeners.push(fn); },
    to(id) { return { emit: (event, data) => { sent.push({ id, event, data }); listeners.forEach(f => f(id, event, data)); } }; },
    last(id, event) { for (let i = sent.length - 1; i >= 0; i--) if (sent[i].id === id && sent[i].event === event) return sent[i].data; return null; },
  };
}
const sock = id => ({ id, join() {}, leave() {} });
const hand = s => s.split(' ').map(E.cardById);
const FAST = { botDelay: [1, 2], nextRoundDelay: 5, disconnectGrace: 5, lobbyGrace: 5 };

function setup(nBots = 1, opts = FAST) {
  const io = fakeIo();
  const m = new RoomManager(io, opts);
  const host = sock('s-host');
  const { roomId } = m.createRoom(host, { playerName: 'Host' });
  for (let i = 0; i < nBots; i++) m.addBot(host, { roomId });
  return { io, m, host, roomId, room: m.rooms.get(roomId) };
}

test('lobby: codes, joining, host-only actions, seat limits', () => {
  const { m, host, roomId, room } = setup(0);
  assert.match(roomId, /^[A-Z0-9]{4}$/);
  assert.throws(() => m.joinRoom(sock('x'), { roomId: 'ZZZZ', playerName: 'A' }), GameError);
  assert.throws(() => m.startGame(host, { roomId }), /at least 2/);
  const guest = sock('s-guest');
  m.joinRoom(guest, { roomId: roomId.toLowerCase(), playerName: 'Guest' });
  assert.throws(() => m.addBot(guest, { roomId }), /Only the host/);
  assert.throws(() => m.startGame(guest, { roomId }), /Only the host/);
  m.addBot(host, { roomId }); m.addBot(host, { roomId });
  assert.equal(room.players.length, 4);
  assert.throws(() => m.addBot(host, { roomId }), /full/);
  assert.throws(() => m.joinRoom(sock('late'), { roomId, playerName: 'Late' }), /full/);
  const bot = room.players.find(p => p.isBot);
  m.kickPlayer(host, { roomId, playerId: bot.id });
  assert.equal(room.players.length, 3);
  assert.ok(room.players.every(p => p.id !== bot.id));
  m.startGame(host, { roomId });
  assert.throws(() => m.joinRoom(sock('late2'), { roomId, playerName: 'Late' }), /already started/);
  assert.ok(room.players.every(p => p.hand.length === 13));
});

test('round 1 opener is the 3♦ holder', () => {
  const { m, host, roomId, room } = setup(3);
  m.startGame(host, { roomId });
  const opener = room.players[room.turnIndex];
  assert.ok(opener.hand.some(c => c.id === '3d'));
});

test('host rule: opening play must include 3♦ (when enabled)', () => {
  const { m, host, roomId, room } = setup(1, { ...FAST, botDelay: [1e6, 1e6] });
  m.updateSettings(host, { roomId, mustOpenWith3D: true });
  m.startGame(host, { roomId });
  const me = room.players[0];
  me.hand = hand('3d 4c 4h 9s Kd').sort((a, b) => a.p - b.p);
  room.turnIndex = 0; room.openingCardId = '3d';
  assert.throws(() => m.playCards(host, { roomId, cards: ['4c', '4h'] }), /must include 3♦/);
  m.playCards(host, { roomId, cards: ['3d'] });
  assert.equal(room.trick.highestCard, '3d');
  assert.equal(room.openingCardId, null);
});

test('host rule off: 3♦ holder may lead anything', () => {
  const { m, host, roomId, room } = setup(1, { ...FAST, botDelay: [1e6, 1e6] });
  m.startGame(host, { roomId });
  assert.equal(room.openingCardId, null);
  const me = room.players[0];
  me.hand = hand('3d 4c 4h 9s Kd');
  room.turnIndex = 0;
  m.playCards(host, { roomId, cards: ['4c', '4h'] });
  assert.equal(room.trick.type, 'PAIR');
});

test('play validation: turn, ownership, combo type, beating', () => {
  const { m, host, roomId, room } = setup(1, { ...FAST, botDelay: [1e6, 1e6] });
  m.startGame(host, { roomId });
  const [me, bot] = room.players;
  me.hand = hand('5c 5h 7d 9s Kd 2s');
  bot.hand = hand('4c 4h 8d 8s');
  room.turnIndex = 1;
  assert.throws(() => m.playCards(host, { roomId, cards: ['5c'] }), /not your turn/);
  room.turnIndex = 0;
  assert.throws(() => m.playCards(host, { roomId, cards: ['Ah'] }), /don't hold/);
  assert.throws(() => m.playCards(host, { roomId, cards: ['5c', '7d'] }), /not a valid/);
  assert.throws(() => m.passTurn(host, { roomId }), /leading/);
  m.playCards(host, { roomId, cards: ['5c', '5h'] });
  assert.deepEqual([room.trick.type, room.trick.lastPlayerId, room.turnIndex], ['PAIR', me.id, 1]);
  room.turnIndex = 0; // pretend it came back around
  assert.throws(() => m.playCards(host, { roomId, cards: ['9s'] }), /Must play a pair/);
});

test('trick resets after everyone else passes; winner leads', () => {
  const { m, host, roomId, room } = setup(0, { ...FAST, botDelay: [1e6, 1e6] });
  const g1 = sock('g1'), g2 = sock('g2');
  m.joinRoom(g1, { roomId, playerName: 'A' });
  m.joinRoom(g2, { roomId, playerName: 'B' });
  m.startGame(host, { roomId });
  const [h] = room.players;
  h.hand = hand('Kd 3c 4c'); room.turnIndex = 0;
  m.playCards(host, { roomId, cards: ['Kd'] });
  m.passTurn(g1, { roomId });
  assert.equal(room.trick.cards.length, 1);
  m.passTurn(g2, { roomId });
  assert.equal(room.trick.lastPlayerId, null);
  assert.equal(room.turnIndex, 0);
  assert.equal(room.consecutivePasses, 0);
});

test('scoring: ×1, ×2 for 10–12 cards, ×3 (39) for 13 cards, elimination at 30', () => {
  const { io, m, host, roomId, room } = setup(3, { ...FAST, botDelay: [1e6, 1e6], nextRoundDelay: 1e6 });
  m.startGame(host, { roomId });
  const [me, b1, b2, b3] = room.players;
  const deck = E.createDeck().map(c => E.cardById(c.id)).filter(c => c.id !== '2s');
  me.hand = [E.cardById('2s')];
  b1.hand = deck.slice(0, 5);
  b2.hand = deck.slice(5, 15);   // 10 cards
  b3.hand = deck.slice(15, 28);  // 13 cards
  room.turnIndex = 0; room.openingCardId = null;
  m.playCards(host, { roomId, cards: ['2s'] });
  const r = io.last('s-host', 'round_result');
  const by = id => r.results.find(x => x.id === id);
  assert.deepEqual([by(me.id).penalty, by(b1.id).penalty, by(b2.id).penalty, by(b3.id).penalty], [0, 5, 20, 39]);
  assert.deepEqual([by(b2.id).multiplier, by(b3.id).multiplier], [2, 3]);
  assert.equal(b3.isEliminated, true);
  assert.equal(by(b3.id).eliminated, true);
  assert.equal(room.status, 'ROUND_END');
  assert.equal(room.lastRoundWinnerId, me.id);
});

test('information hiding: a player never receives other hands', () => {
  const { m, host, roomId, room } = setup(0, { ...FAST, botDelay: [1e6, 1e6] });
  const guest = sock('g');
  m.joinRoom(guest, { roomId, playerName: 'Guest' });
  m.startGame(host, { roomId });
  const [h, g] = room.players;
  const view = m.gameState(room, h);
  const json = JSON.stringify(view);
  assert.equal(view.hand.length, 13);
  for (const c of g.hand) assert.ok(!json.includes(`"${c.id}"`), `leaked ${c.id}`);
  assert.ok(!('token' in view.players[0]) && !json.includes(g.token) && !json.includes(h.token));
  assert.equal(view.players.find(p => p.id === g.id).cardCount, 13);
});

test('bots play automatically and a full match reaches GAME_OVER', async () => {
  const { io, m, host, roomId, room } = setup(3);
  // Drive the human with the hint AI whenever it's their turn.
  io.onEmit((id, event, data) => {
    if (id !== 's-host' || event !== 'state_update' || !data.isYourTurn) return;
    setImmediate(() => {
      if (room.status !== 'PLAYING' || room.players[room.turnIndex].id !== data.you) return;
      const { cards } = m.hint(host, { roomId });
      cards.length ? m.playCards(host, { roomId, cards }) : m.passTurn(host, { roomId });
    });
  });
  m.startGame(host, { roomId });
  const over = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('match did not finish')), 20000);
    io.onEmit((id, event, data) => { if (event === 'game_over') { clearTimeout(t); resolve(data); } });
  });
  assert.equal(room.status, 'GAME_OVER');
  assert.equal(over.standings.length, 4);
  assert.equal(room.players.filter(p => !p.isEliminated).length, 1);
  assert.ok(io.sent.some(e => e.event === 'round_result'));

  // Winning streaks: the winner's streak counts consecutive round wins; everyone else's resets.
  let prev = null, run = 0;
  for (const { data: r } of io.sent.filter(e => e.event === 'round_result' && e.id === 's-host')) {
    run = r.winnerId === prev ? run + 1 : 1; prev = r.winnerId;
    for (const x of r.results) assert.equal(x.streak, x.id === r.winnerId ? run : 0);
    const w = r.results.find(x => x.id === r.winnerId);
    if (run >= 2) assert.equal(w.quote.event, 'streak');
  }
});

test('characters: varied by default, duplicates allowed, lobby only; picking one resets mood to its default', () => {
  const { m, host, roomId, room } = setup(1);
  const guest = sock('s-guest');
  m.joinRoom(guest, { roomId, playerName: 'Guest' });
  const ids = room.players.map(p => p.character);
  assert.equal(new Set(ids).size, 3, 'new seats start on different characters');
  assert.ok(ids.every(id => CHARACTER_IDS.includes(id)));

  // Guest copies the host's character — allowed now.
  const hostChar = room.players[0].character;
  m.chooseCharacter(guest, { roomId, characterId: hostChar });
  const g = room.players.find(p => p.name === 'Guest');
  assert.equal(g.character, hostChar);
  assert.throws(() => m.chooseCharacter(host, { roomId, characterId: 'pikachu' }), /Unknown character/);

  // Picking a character sets its signature mood; you can change it afterwards.
  m.chooseCharacter(guest, { roomId, characterId: 'robo' });
  assert.equal(g.mood, 'calm');
  m.chooseMood(guest, { roomId, mood: 'fiery' });
  assert.equal(g.mood, 'fiery');
  assert.throws(() => m.chooseMood(guest, { roomId, mood: 'hangry' }), /Unknown mood/);

  const lobby = m.lobbyState(room, room.players[0]);
  assert.deepEqual(lobby.characters.map(c => c.id), CHARACTER_IDS);
  assert.deepEqual(lobby.moods.map(x => x.id), ['calm', 'fiery', 'cheerful', 'gloomy']);
  assert.ok(lobby.players.every(p => p.character && p.mood));

  m.startGame(host, { roomId });
  assert.throws(() => m.chooseCharacter(host, { roomId, characterId: 'neko' }), /lobby/);
  assert.throws(() => m.chooseMood(host, { roomId, mood: 'calm' }), /lobby/);
  assert.ok(m.gameState(room, room.players[0]).players.every(p => p.character && p.mood));
});

test('more players than unused characters: seats reuse characters instead of failing', () => {
  const { m, host, roomId, room } = setup(0);
  for (const p of [...room.players]) m.chooseCharacter(host, { roomId, characterId: 'ninja' });
  m.addBot(host, { roomId }); m.addBot(host, { roomId }); m.addBot(host, { roomId });
  assert.ok(room.players.every(p => CHARACTER_IDS.includes(p.character)));
});

test('voice lines: plays, passes and round results make characters speak in their mood', () => {
  const { m, host, roomId, room } = setup(1);
  m.chooseMood(host, { roomId, mood: 'gloomy' });
  m.startGame(host, { roomId });
  const hostP = room.players[0];
  // Let the hint AI drive the human until somebody has spoken a few times.
  for (let i = 0; i < 6 && room.status === 'PLAYING'; i++) {
    const cur = room.players[room.turnIndex];
    if (cur !== hostP) { m._autoAct(room, cur); continue; }
    const { cards } = m.hint(host, { roomId });
    cards.length ? m.playCards(host, { roomId, cards }) : m.passTurn(host, { roomId });
  }
  const spoken = room.players.filter(p => p.quote);
  assert.ok(spoken.length >= 1, 'someone said something');
  for (const p of spoken) {
    assert.ok(p.quote.text && p.quote.seq > 0);
    assert.ok(VOICE.EVENTS.includes(p.quote.event));
  }
  if (hostP.quote) assert.equal(hostP.quote.mood, 'gloomy');
  const view = m.gameState(room, hostP);
  assert.ok(view.players.some(p => p.quote && p.quote.text), 'quotes are sent to clients');
});

test('voice lines: every character × mood has a line for every event, and the play → event mapping is right', () => {
  for (const c of CHARACTER_IDS) for (const mood of VOICE.MOOD_IDS) for (const ev of VOICE.EVENTS) {
    const line = VOICE.speak(c, mood, ev, Math.random);
    assert.ok(line.text && line.text !== '…', `${c}/${mood}/${ev} has no line`);
    assert.equal(line.mood, mood);
  }
  const I = s => E.identify(hand(s));
  assert.equal(VOICE.eventForPlay(I('5c'), 7), 'single');
  assert.equal(VOICE.eventForPlay(I('5c 5d'), 7), 'pair');
  assert.equal(VOICE.eventForPlay(I('2c'), 7), 'power');
  assert.equal(VOICE.eventForPlay(I('9c 9d 9h 9s 3d'), 7), 'bomb');
  assert.equal(VOICE.eventForPlay(I('5c'), 1), 'last_card');
  assert.equal(VOICE.eventForResult({ eliminated: true, multiplier: 1 }), 'ko');
  assert.equal(VOICE.eventForResult({ eliminated: false, multiplier: 2 }), 'big_loss');
  // No immediate repeats when there's an alternative.
  const a = VOICE.speak('robo', 'fiery', 'pass', () => 0.9);
  for (let i = 0; i < 20; i++) assert.notEqual(VOICE.speak('robo', 'fiery', 'pass', Math.random, a.text).text, a.text);
});

test('round results carry each player\'s reaction', async () => {
  const { io, m, host, roomId, room } = setup(1);
  io.onEmit((id, event, data) => {
    if (id !== 's-host' || event !== 'state_update' || !data.isYourTurn) return;
    setImmediate(() => {
      if (room.status !== 'PLAYING' || room.players[room.turnIndex].id !== data.you) return;
      const { cards } = m.hint(host, { roomId });
      cards.length ? m.playCards(host, { roomId, cards }) : m.passTurn(host, { roomId });
    });
  });
  m.startGame(host, { roomId });
  const result = await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('no round result')), 10000);
    io.onEmit((id, event, data) => { if (event === 'round_result') { clearTimeout(t); resolve(data); } });
  });
  const winnerRow = result.results.find(r => r.id === result.winnerId);
  assert.equal(winnerRow.quote.event, 'win_round');
  for (const r of result.results.filter(x => x.id !== result.winnerId)) {
    assert.ok(['lose_round', 'big_loss', 'ko'].includes(r.quote.event));
  }
});

test('bot levels: default normal, host-only, validated, sent to clients, used by the AI', () => {
  const { m, host, roomId, room } = setup(0);
  m.addBot(host, { roomId });
  m.addBot(host, { roomId, level: 'hard' });
  assert.throws(() => m.addBot(host, { roomId, level: 'godlike' }), /Unknown bot level/);
  const [normal, hard] = room.players.filter(p => p.isBot);
  assert.equal(normal.level, 'normal');
  assert.equal(hard.level, 'hard');

  m.setBotLevel(host, { roomId, playerId: normal.id, level: 'easy' });
  assert.equal(normal.level, 'easy');
  const guest = sock('s-guest');
  m.joinRoom(guest, { roomId, playerName: 'Guest' });
  assert.throws(() => m.setBotLevel(guest, { roomId, playerId: normal.id, level: 'hard' }), /Only the host/);
  assert.throws(() => m.setBotLevel(host, { roomId, playerId: room.players[0].id, level: 'hard' }), /Bot not found/);
  assert.throws(() => m.setBotLevel(host, { roomId, playerId: normal.id, level: 'max' }), /Unknown bot level/);

  const view = m.lobbyState(room, room.players[0]);
  assert.equal(view.players.find(p => p.id === normal.id).level, 'easy');
  assert.equal(view.players[0].level, undefined, 'humans have no level');
});

for (const level of ['easy', 'hard']) {
  test(`a full match with ${level} bots reaches GAME_OVER`, async () => {
    const { io, m, host, roomId, room } = setup(0);
    for (let i = 0; i < 3; i++) m.addBot(host, { roomId, level });
    io.onEmit((id, event, data) => {
      if (id !== 's-host' || event !== 'state_update' || !data.isYourTurn) return;
      setImmediate(() => {
        if (room.status !== 'PLAYING' || room.players[room.turnIndex].id !== data.you) return;
        const { cards } = m.hint(host, { roomId });
        cards.length ? m.playCards(host, { roomId, cards }) : m.passTurn(host, { roomId });
      });
    });
    m.startGame(host, { roomId });
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('match did not finish')), 20000);
      io.onEmit((id, event) => { if (event === 'game_over') { clearTimeout(t); resolve(); } });
    });
    assert.equal(room.status, 'GAME_OVER');
  });
}

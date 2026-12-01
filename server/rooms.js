/**
 * Монгол 13 — authoritative room + game state machine.
 *
 * The client only sends intent (play these card ids / pass). Everything else — dealing,
 * validation, turn order, trick resolution, bots, scoring and elimination — happens here.
 * Each human socket receives a sanitized view: their own hand in full, only counts for others.
 */
'use strict';

const E = require('./engine');
const CHARACTERS = require('../shared/characters.json');
const CHARACTER_IDS = CHARACTERS.map(c => c.id);
const DEFAULT_MOOD = new Map(CHARACTERS.map(c => [c.id, c.mood]));
const VOICE = require('./voices');

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 4;
const ELIMINATION_SCORE = 30;
const STREAK_MIN = 2;        // consecutive round wins before a player is "on fire"
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I confusion
const BOT_NAMES = ['Бат', 'Сараа', 'Тэмүүлэн', 'Болд', 'Номин', 'Ганаа', 'Оюун', 'Тэмүүжин'];
const LOG_LIMIT = 40;

const DEFAULT_OPTIONS = {
  botDelay: [800, 1200],        // ms before a bot acts
  disconnectGrace: 15000,       // ms before autopilot plays for a disconnected human
  lobbyGrace: 8000,             // ms a disconnected lobby player keeps their seat (page reloads)
  nextRoundDelay: 5000,         // ms between round end and next deal
  abandonedRoomTtl: 10 * 60e3,  // ms to keep a room with no connected humans
};

class GameError extends Error {}
const fail = msg => { throw new GameError(msg); };

const uid = (n = 10) => Array.from({ length: n }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(E.rand() * 36)]).join('');
const cleanName = name => String(name ?? '').replace(/[<>&"'`\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const emptyTrick = () => ({ cards: [], type: null, subType: null, highestCard: null, lastPlayerId: null, name: null });
const byPower = (a, b) => a.p - b.p;
/** Game timers never keep the process alive on their own (the HTTP server does). */
const later = (fn, ms) => { const t = setTimeout(fn, ms); if (t && t.unref) t.unref(); return t; };

class RoomManager {
  /**
   * @param {{ to(id: string): { emit(event: string, data: any): void } }} io  Socket.io server (or a test double)
   * @param {Partial<typeof DEFAULT_OPTIONS>} options
   */
  constructor(io, options = {}) {
    this.io = io;
    this.opts = { ...DEFAULT_OPTIONS, ...options };
    this.rooms = new Map();     // roomId -> room
    this.sockets = new Map();   // socketId -> { roomId, playerId }
  }

  // ───────────────────────── Lobby ─────────────────────────

  createRoom(socket, { playerName } = {}) {
    const name = cleanName(playerName) || fail('Enter your name first');
    this.leave(socket, { silent: true });
    let roomId;
    do { roomId = Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(E.rand() * CODE_ALPHABET.length)]).join(''); }
    while (this.rooms.has(roomId));

    const room = {
      roomId,
      hostId: null,
      hostSocketId: socket.id,
      status: 'LOBBY',          // LOBBY | PLAYING | ROUND_END | GAME_OVER
      settings: { mustOpenWith3D: false },
      deck: [],
      trick: emptyTrick(),
      trickCombo: null,         // internal evaluated combo (never sent)
      consecutivePasses: 0,
      turnIndex: 0,
      round: 0,
      openingCardId: null,      // set when the first play of round 1 must include this card
      lastRoundWinnerId: null,
      lastResult: null,
      nextRoundAt: null,
      log: [],
      players: [],
      timer: null,
      turnSeq: 0,
      eventSeq: 0,
      lastEvent: null,
      abandonTimer: null,
    };
    this.rooms.set(roomId, room);
    const player = this._addHuman(room, socket, name);
    room.hostId = player.id;
    this._broadcast(room);
    return { roomId, playerId: player.id, token: player.token };
  }

  joinRoom(socket, { roomId, playerName } = {}) {
    const name = cleanName(playerName) || fail('Enter your name first');
    const room = this.rooms.get(String(roomId || '').trim().toUpperCase()) || fail('Room not found — check the code');
    if (this.sockets.get(socket.id)?.roomId === room.roomId) fail("You're already in this room");
    if (room.status !== 'LOBBY') fail('That game has already started');
    if (room.players.length >= MAX_PLAYERS) fail('Room is full (4 players max)');
    this.leave(socket, { silent: true });
    const player = this._addHuman(room, socket, name);
    this._log(room, `${player.name} joined.`);
    this._broadcast(room);
    return { roomId: room.roomId, playerId: player.id, token: player.token };
  }

  /** Re-attach a reconnecting browser tab to its seat. */
  resume(socket, { roomId, token } = {}) {
    const room = this.rooms.get(String(roomId || '').toUpperCase()) || fail('That room no longer exists');
    const player = room.players.find(p => !p.isBot && p.token && p.token === token) || fail('Seat not found in that room');
    if (player.left) fail('You left that game');
    if (player.socketId && player.socketId !== socket.id) this.sockets.delete(player.socketId);
    player.socketId = socket.id;
    player.connected = true;
    clearTimeout(player.dropTimer);
    this.sockets.set(socket.id, { roomId: room.roomId, playerId: player.id });
    socket.join(room.roomId);
    if (room.hostId === player.id) room.hostSocketId = socket.id;
    clearTimeout(room.abandonTimer); room.abandonTimer = null;
    if (room.status !== 'LOBBY') this._emit(player, 'game_init', this._seatLayout(room, player));
    this._broadcast(room);
    if (room.status === 'PLAYING') this._scheduleAuto(room);
    return { roomId: room.roomId, playerId: player.id, status: room.status };
  }

  addBot(socket, { roomId, level = 'normal' } = {}) {
    const { room } = this._host(socket, roomId);
    if (room.status !== 'LOBBY') fail('Bots can only be added in the lobby');
    if (room.players.length >= MAX_PLAYERS) fail('The table is full');
    if (!E.BOT_LEVELS.includes(level)) fail('Unknown bot level');
    const used = new Set(room.players.map(p => p.name));
    const base = BOT_NAMES.find(n => !used.has(`Bot ${n}`)) || `#${room.players.length + 1}`;
    const free = this._freeCharacters(room);
    const pool = free.length ? free : CHARACTER_IDS;
    const character = pool[Math.floor(E.rand() * pool.length)];
    const bot = {
      id: 'bot_' + uid(8), name: `Bot ${base}`, isBot: true, level, character, mood: DEFAULT_MOOD.get(character),
      hand: [], score: 0, isEliminated: false, connected: true, passed: false,
    };
    room.players.push(bot);
    this._log(room, `${bot.name} took a seat.`);
    this._broadcast(room);
    return { playerId: bot.id };
  }

  kickPlayer(socket, { roomId, playerId } = {}) {
    const { room, player: host } = this._host(socket, roomId);
    if (room.status !== 'LOBBY') fail('Players can only be removed in the lobby');
    if (playerId === host.id) fail("You can't remove yourself — use Leave instead");
    const target = room.players.find(p => p.id === playerId) || fail('Player not found');
    room.players = room.players.filter(p => p !== target);
    if (!target.isBot && target.socketId) {
      this.sockets.delete(target.socketId);
      this.io.to(target.socketId).emit('kicked', { roomId: room.roomId });
      this._leaveSocketRoom(target.socketId, room.roomId);
    }
    this._log(room, `${target.name} was removed by the host.`);
    this._broadcast(room);
    return {};
  }

  updateSettings(socket, { roomId, mustOpenWith3D } = {}) {
    const { room } = this._host(socket, roomId);
    if (room.status !== 'LOBBY') fail('Rules can only be changed in the lobby');
    room.settings.mustOpenWith3D = !!mustOpenWith3D;
    this._broadcast(room);
    return { settings: room.settings };
  }

  /** Pick your pixel character (lobby only). Several players may pick the same one. Resets your mood to its default. */
  chooseCharacter(socket, { roomId, characterId } = {}) {
    const { room, player } = this._member(socket, roomId);
    if (room.status !== 'LOBBY') fail('Characters can only be chosen in the lobby');
    if (!CHARACTER_IDS.includes(characterId)) fail('Unknown character');
    player.character = characterId;
    player.mood = DEFAULT_MOOD.get(characterId);
    this._broadcast(room);
    return { character: characterId, mood: player.mood };
  }

  /** Pick how your character reacts: calm, fiery, cheerful or gloomy (lobby only). */
  chooseMood(socket, { roomId, mood } = {}) {
    const { room, player } = this._member(socket, roomId);
    if (room.status !== 'LOBBY') fail('Moods can only be chosen in the lobby');
    if (!VOICE.MOOD_IDS.includes(mood)) fail('Unknown mood');
    player.mood = mood;
    this._broadcast(room);
    return { mood };
  }

  /** Host sets a bot's difficulty (lobby only). */
  setBotLevel(socket, { roomId, playerId, level } = {}) {
    const { room } = this._host(socket, roomId);
    if (room.status !== 'LOBBY') fail('Bot levels can only be changed in the lobby');
    if (!E.BOT_LEVELS.includes(level)) fail('Unknown bot level');
    const bot = room.players.find(p => p.id === playerId && p.isBot) || fail('Bot not found');
    bot.level = level;
    this._broadcast(room);
    return { level };
  }

  startGame(socket, { roomId } = {}) {
    const { room } = this._host(socket, roomId);
    if (room.status !== 'LOBBY') fail('The game has already started');
    room.players = room.players.filter(p => p.isBot || p.connected);
    if (room.players.length < MIN_PLAYERS) fail('Need at least 2 players — add a bot or invite a friend');
    if (room.players.length > MAX_PLAYERS) fail('Too many players');
    for (const p of room.players) Object.assign(p, { score: 0, isEliminated: false, hand: [], passed: false, streak: 0 });
    room.round = 0; room.lastRoundWinnerId = null; room.lastResult = null; room.log = [];
    for (const p of room.players) if (!p.isBot) this._emit(p, 'game_init', this._seatLayout(room, p));
    this._startRound(room);
    return {};
  }

  playAgain(socket, { roomId } = {}) {
    const { room } = this._host(socket, roomId);
    if (room.status !== 'GAME_OVER') fail('The match is still running');
    clearTimeout(room.timer);
    room.players = room.players.filter(p => p.isBot || (p.connected && !p.left));
    for (const p of room.players) Object.assign(p, { score: 0, isEliminated: false, hand: [], passed: false, streak: 0 });
    Object.assign(room, { status: 'LOBBY', round: 0, trick: emptyTrick(), trickCombo: null, lastResult: null, nextRoundAt: null, openingCardId: null });
    this._log(room, 'Back in the lobby.');
    this._broadcast(room);
    return {};
  }

  /** Voluntary leave (or implicit when creating/joining another room). */
  leave(socket, { silent = false } = {}) {
    const ref = this.sockets.get(socket.id);
    if (!ref) return {};
    this.sockets.delete(socket.id);
    this._leaveSocketRoom(socket.id, ref.roomId);
    const room = this.rooms.get(ref.roomId);
    const player = room && room.players.find(p => p.id === ref.playerId);
    if (!room || !player) return {};
    if (room.status === 'LOBBY') {
      room.players = room.players.filter(p => p !== player);
      this._log(room, `${player.name} left.`);
    } else {
      Object.assign(player, { connected: false, left: true, socketId: null });
      this._log(room, `${player.name} left — autopilot takes over.`);
    }
    this._afterHumanGone(room, player);
    if (!silent && this.rooms.has(room.roomId)) this._broadcast(room);
    return {};
  }

  disconnect(socketId) {
    const ref = this.sockets.get(socketId);
    if (!ref) return;
    this.sockets.delete(socketId);
    const room = this.rooms.get(ref.roomId);
    const player = room && room.players.find(p => p.id === ref.playerId);
    if (!room || !player || player.socketId !== socketId) return;
    Object.assign(player, { connected: false, socketId: null });
    if (room.status === 'LOBBY') {
      // Keep the seat briefly so a page reload can resume it.
      clearTimeout(player.dropTimer);
      player.dropTimer = later(() => {
        if (player.connected || !room.players.includes(player)) return;
        room.players = room.players.filter(p => p !== player);
        this._log(room, `${player.name} left.`);
        this._afterHumanGone(room, player);
        if (this.rooms.has(room.roomId)) this._broadcast(room);
      }, this.opts.lobbyGrace);
      this._broadcast(room);
      return;
    }
    this._log(room, `${player.name} disconnected.`);
    this._afterHumanGone(room, player);
    if (this.rooms.has(room.roomId)) this._broadcast(room);
  }

  // ───────────────────────── Turns ─────────────────────────

  playCards(socket, { roomId, cards } = {}) {
    const { room, player } = this._member(socket, roomId);
    this._applyPlay(room, player, cards);
    return {};
  }

  passTurn(socket, { roomId } = {}) {
    const { room, player } = this._member(socket, roomId);
    this._applyPass(room, player);
    return {};
  }

  /**
   * Suggest a play for the requesting player — thinks like a hard bot.
   * `canBeat` tells an empty hint apart: nothing beats the table vs. a deliberate pass (e.g. holding A/2).
   */
  hint(socket, { roomId } = {}) {
    const { room, player } = this._member(socket, roomId);
    if (room.status !== 'PLAYING' || this._current(room) !== player) fail("It's not your turn");
    const c = E.aiDecide(player.hand, { ...this._aiContext(room, player, false), level: 'hard' });
    const lead = room.trickCombo;
    const canBeat = !!c || !lead || E.allCombos(player.hand, lead.type).some(x => E.beats(x, lead));
    return { cards: c ? c.cards.map(x => x.id) : [], canBeat };
  }

  _applyPlay(room, player, cardIds) {
    if (room.status !== 'PLAYING') fail('No round in progress');
    if (this._current(room) !== player) fail("It's not your turn");
    if (!Array.isArray(cardIds) || !cardIds.length || cardIds.length > 5) fail('Select 1, 2, 3 or 5 cards');
    const ids = [...new Set(cardIds.map(String))];
    if (ids.length !== cardIds.length) fail('Duplicate cards in selection');
    const inHand = new Map(player.hand.map(c => [c.id, c]));
    const cards = ids.map(id => inHand.get(id));
    if (cards.some(c => !c)) fail("You don't hold those cards");

    const combo = E.identify(cards) || fail(`${cards.length} cards — not a valid combination`);
    if (room.openingCardId && !ids.includes(room.openingCardId)) {
      fail(`Opening play must include ${E.cardLabel(E.cardById(room.openingCardId))}`);
    }
    const lead = room.trickCombo;
    if (lead) {
      if (combo.type !== lead.type || combo.size !== lead.size) fail(`Must play a ${E.TYPE_LABEL[lead.type]} to beat ${lead.name}`);
      if (!E.beats(combo, lead)) fail(`${combo.name} doesn't beat ${lead.name}`);
    }

    const played = new Set(ids);
    player.hand = player.hand.filter(c => !played.has(c.id));
    room.trickCombo = combo;
    room.trick = {
      cards: combo.cards.map(c => c.id),
      type: E.WIRE_TYPE[combo.type],
      subType: combo.type === 'five' ? E.WIRE_SUBTYPE[combo.cat] : null,
      highestCard: combo.cards[combo.cards.length - 1].id,
      lastPlayerId: player.id,
      name: combo.name,
    };
    room.consecutivePasses = 0;
    room.openingCardId = null;
    room.players.forEach(p => (p.passed = false));
    this._log(room, combo.name, player.id);
    this._event(room, { kind: 'play', playerId: player.id });
    this._say(room, player, VOICE.eventForPlay(combo, player.hand.length));

    if (!player.hand.length) return this._handleRoundEnd(room, player);
    room.turnIndex = this._nextActiveIndex(room, room.turnIndex);
    this._broadcast(room);
    this._scheduleAuto(room);
  }

  _applyPass(room, player) {
    if (room.status !== 'PLAYING') fail('No round in progress');
    if (this._current(room) !== player) fail("It's not your turn");
    if (!room.trick.lastPlayerId || room.trick.lastPlayerId === player.id) fail("You're leading — you can't pass");
    player.passed = true;
    room.consecutivePasses++;
    this._log(room, 'passes', player.id);

    if (room.consecutivePasses >= this._active(room).length - 1) {
      const winner = room.players.find(p => p.id === room.trick.lastPlayerId);
      room.turnIndex = room.players.indexOf(winner);
      room.trick = emptyTrick(); room.trickCombo = null; room.consecutivePasses = 0;
      room.players.forEach(p => (p.passed = false));
      this._log(room, `${winner.name} takes the trick and leads.`);
      this._event(room, { kind: 'trick_won', playerId: winner.id });
      this._say(room, player, 'pass');
      this._say(room, winner, 'trick_won');
    } else {
      room.turnIndex = this._nextActiveIndex(room, room.turnIndex);
      this._event(room, { kind: 'pass', playerId: player.id });
      this._say(room, player, 'pass');
    }
    this._broadcast(room);
    this._scheduleAuto(room);
  }

  /** Bots and disconnected/left humans act automatically after a delay. */
  _scheduleAuto(room) {
    clearTimeout(room.timer);
    const seq = ++room.turnSeq;
    if (room.status !== 'PLAYING') return;
    const p = this._current(room);
    if (!p || (!p.isBot && p.connected)) return;
    if (!room.players.some(q => !q.isBot && q.connected)) return; // nobody watching: pause
    const [lo, hi] = this.opts.botDelay;
    const delay = p.isBot || p.left ? lo + E.rand() * (hi - lo) : this.opts.disconnectGrace;
    room.timer = later(() => {
      if (seq !== room.turnSeq || !this.rooms.has(room.roomId)) return;
      this._autoAct(room, p);
    }, delay);
  }

  _autoAct(room, p) {
    if (room.status !== 'PLAYING' || this._current(room) !== p) return;
    // Bots play at their level; autopilot for a disconnected human plays at normal.
    const choice = E.aiDecide(p.hand, { ...this._aiContext(room, p, true), level: p.isBot ? p.level : 'normal' });
    try {
      if (choice) this._applyPlay(room, p, choice.cards.map(c => c.id));
      else this._applyPass(room, p);
    } catch (err) {
      // Should never happen; fall back to something legal so the table can't stall.
      if (!(err instanceof GameError)) throw err;
      if (room.trick.lastPlayerId) this._applyPass(room, p);
      else this._applyPlay(room, p, [(room.openingCardId && E.cardById(room.openingCardId)) ? room.openingCardId : p.hand[0].id]);
    }
  }

  _aiContext(room, p, strategic) {
    const others = this._active(room).filter(q => q !== p);
    return {
      lead: room.trickCombo,
      must: room.openingCardId ? E.cardById(room.openingCardId) : null,
      strategic,
      oppCounts: others.map(q => q.hand.length),
      nextCount: room.players[this._nextActiveIndex(room, room.players.indexOf(p))].hand.length,
    };
  }

  // ───────────────────────── Rounds ─────────────────────────

  _startRound(room) {
    clearTimeout(room.timer);
    room.round++;
    const active = this._active(room);
    const deck = E.shuffle(E.createDeck()).map(c => E.cardById(c.id));
    active.forEach((p, k) => { p.hand = deck.slice(k * 13, k * 13 + 13).sort(byPower); p.passed = false; });
    room.players.filter(p => p.isEliminated).forEach(p => (p.hand = []));
    room.deck = deck.slice(active.length * 13).map(c => c.id); // undealt cards (2–3 player games)
    Object.assign(room, { status: 'PLAYING', trick: emptyTrick(), trickCombo: null, consecutivePasses: 0, nextRoundAt: null, lastResult: null });

    const lastWinner = room.players.find(p => p.id === room.lastRoundWinnerId && !p.isEliminated);
    if (room.round === 1 || !lastWinner) {
      // Round 1: whoever holds 3♦ (or the lowest dealt card if 3♦ sits in the undealt pile) opens.
      let low = null, opener = active[0];
      for (const p of active) for (const c of p.hand) if (!low || c.p < low.p) { low = c; opener = p; }
      room.turnIndex = room.players.indexOf(opener);
      room.openingCardId = room.settings.mustOpenWith3D ? low.id : null;
      this._log(room, `Round ${room.round}: ${opener.name} holds ${E.cardLabel(low)} and opens${room.openingCardId ? ` (must include ${E.cardLabel(low)})` : ''}.`);
    } else {
      room.turnIndex = room.players.indexOf(lastWinner);
      room.openingCardId = null;
      this._log(room, `Round ${room.round}: ${lastWinner.name} leads as last round's winner.`);
    }
    this._event(room, { kind: 'deal' });
    this._broadcast(room);
    this._scheduleAuto(room);
  }

  _handleRoundEnd(room, winner) {
    clearTimeout(room.timer);
    room.turnSeq++;
    room.status = 'ROUND_END';
    room.lastRoundWinnerId = winner.id;
    // Winning streak: consecutive round wins. Anyone else who won before loses theirs.
    for (const p of room.players) p.streak = p === winner ? (p.streak || 0) + 1 : 0;
    const results = this._active(room).map(p => {
      const left = p.hand.length;
      const penalty = E.penaltyFor(left);
      const before = p.score;
      p.score += penalty;
      return {
        id: p.id, name: p.name, isBot: p.isBot, character: p.character, cardsLeft: left,
        multiplier: left === 13 ? 3 : left >= 10 ? 2 : left ? 1 : 0,
        penalty, before, after: p.score, remaining: p.hand.map(c => c.id),
        eliminated: p.score >= ELIMINATION_SCORE,
        streak: p.streak || 0,
      };
    });
    results.forEach(r => { if (r.eliminated) room.players.find(p => p.id === r.id).isEliminated = true; });
    // Everyone reacts: the winner cheers, the rest grumble / cry / shrug according to their mood.
    for (const r of results) {
      const p = room.players.find(q => q.id === r.id);
      r.quote = this._say(room, p, p === winner ? (p.streak >= STREAK_MIN ? 'streak' : 'win_round') : VOICE.eventForResult(r));
    }
    this._log(room, 'goes out!', winner.id);
    results.filter(r => r.eliminated).forEach(r => this._log(room, `${r.name} is eliminated (${r.after} pts).`));

    const survivors = this._active(room);
    const gameOver = survivors.length <= 1;
    room.status = gameOver ? 'GAME_OVER' : 'ROUND_END';
    room.nextRoundAt = gameOver ? null : Date.now() + this.opts.nextRoundDelay;
    room.lastResult = { round: room.round, winnerId: winner.id, results, gameOver, nextRoundAt: room.nextRoundAt };

    this._broadcast(room);
    this._emitRoom(room, 'round_result', room.lastResult);
    if (gameOver) {
      const champion = survivors[0] || winner;
      this._say(room, champion, 'champion');
      const standings = room.players.slice().sort((a, b) => a.isEliminated - b.isEliminated || a.score - b.score)
        .map((p, i) => ({
          place: i + 1, id: p.id, name: p.name, isBot: p.isBot, character: p.character, mood: p.mood,
          score: p.score, isEliminated: p.isEliminated, quote: p.quote || null,
        }));
      this._log(room, `${champion.name} wins the match!`);
      room.lastResult.standings = standings;
      room.lastResult.championId = champion.id;
      this._emitRoom(room, 'game_over', { winnerId: champion.id, standings, rounds: room.round });
      this._broadcast(room);
    } else {
      room.timer = later(() => { if (this.rooms.has(room.roomId) && room.status === 'ROUND_END') this._startRound(room); }, this.opts.nextRoundDelay);
    }
  }

  // ───────────────────────── State out ─────────────────────────

  _broadcast(room) {
    for (const p of room.players) {
      if (p.isBot || !p.connected || !p.socketId) continue;
      if (room.status === 'LOBBY') this._emit(p, 'room_state', this.lobbyState(room, p));
      else this._emit(p, 'state_update', this.gameState(room, p));
    }
  }

  lobbyState(room, viewer) {
    return {
      roomId: room.roomId, status: room.status, hostId: room.hostId, you: viewer.id,
      settings: { ...room.settings }, maxPlayers: MAX_PLAYERS, minPlayers: MIN_PLAYERS,
      characters: CHARACTERS,
      moods: VOICE.MOOD_INFO,
      botLevels: E.BOT_LEVELS,
      players: room.players.map(p => ({
        id: p.id, name: p.name, isBot: p.isBot, isHost: p.id === room.hostId, connected: p.connected,
        character: p.character, mood: p.mood, level: p.isBot ? p.level : undefined,
      })),
    };
  }

  /** Sanitized game view: full hand for the viewer only, counts for everyone else. */
  gameState(room, viewer) {
    const current = room.status === 'PLAYING' ? this._current(room) : null;
    const yourTurn = current === viewer;
    return {
      roomId: room.roomId, status: room.status, round: room.round, hostId: room.hostId, you: viewer.id,
      settings: { ...room.settings },
      players: room.players.map(p => ({
        id: p.id, name: p.name, isBot: p.isBot, isHost: p.id === room.hostId,
        character: p.character, mood: p.mood, level: p.isBot ? p.level : undefined,
        quote: p.quote || null,
        connected: p.isBot || p.connected, left: !!p.left,
        score: p.score, isEliminated: p.isEliminated, cardCount: p.hand.length, passed: !!p.passed,
        streak: p.streak || 0,
      })),
      hand: viewer.hand.map(c => c.id),
      turnPlayerId: current ? current.id : null,
      isYourTurn: yourTurn,
      canPass: yourTurn && !!room.trick.lastPlayerId,
      trick: { ...room.trick },
      consecutivePasses: room.consecutivePasses,
      openingCard: room.openingCardId,
      lastEvent: room.lastEvent,
      lastResult: room.status === 'ROUND_END' || room.status === 'GAME_OVER' ? room.lastResult : null,
      nextRoundAt: room.nextRoundAt,
      serverTime: Date.now(),
      eliminationScore: ELIMINATION_SCORE,
      log: room.log.slice(-LOG_LIMIT),
    };
  }

  _seatLayout(room, viewer) {
    return { roomId: room.roomId, you: viewer.id, order: room.players.map(p => ({ id: p.id, name: p.name, isBot: p.isBot, character: p.character })) };
  }

  // ───────────────────────── Helpers ─────────────────────────

  _addHuman(room, socket, name) {
    const taken = new Set(room.players.map(p => p.name.toLowerCase()));
    let finalName = name, k = 2;
    while (taken.has(finalName.toLowerCase())) finalName = `${name.slice(0, 13)} ${k++}`;
    const character = this._freeCharacters(room)[0] || CHARACTER_IDS[0];
    const player = {
      id: 'p_' + uid(8), token: uid(24), socketId: socket.id, name: finalName, isBot: false,
      character, mood: DEFAULT_MOOD.get(character),
      hand: [], score: 0, isEliminated: false, connected: true, passed: false,
    };
    room.players.push(player);
    this.sockets.set(socket.id, { roomId: room.roomId, playerId: player.id });
    socket.join(room.roomId);
    return player;
  }

  /** Give a player a voice line for an event; every client sees the same quote (seq makes repeats re-show). */
  _say(room, player, event) {
    // On a winning streak every mood gets boastful: plays and trick wins sometimes become a brag.
    if (player.streak >= STREAK_MIN && VOICE.BOASTABLE.has(event) && E.rand() < 0.5) event = 'boast';
    const line = VOICE.speak(player.character, player.mood, event, E.rand, player.quote && player.quote.text);
    room.quoteSeq = (room.quoteSeq || 0) + 1;
    player.quote = { ...line, seq: room.quoteSeq };
    return player.quote;
  }

  /** Characters nobody holds yet — new seats prefer these so a table starts varied (duplicates are still allowed). */
  _freeCharacters(room) {
    const taken = new Set(room.players.map(p => p.character));
    return CHARACTER_IDS.filter(id => !taken.has(id));
  }

  _afterHumanGone(room, player) {
    const humans = room.players.filter(p => !p.isBot && p.connected);
    if (room.hostId === player.id && humans.length) {
      room.hostId = humans[0].id; room.hostSocketId = humans[0].socketId;
      this._log(room, `${humans[0].name} is now the host.`);
    }
    const anyHuman = room.players.some(p => !p.isBot && !p.left && (room.status !== 'LOBBY' || p.connected));
    if (!anyHuman || (room.status === 'LOBBY' && !humans.length)) return this._deleteRoom(room);
    if (!humans.length) {
      clearTimeout(room.timer);
      clearTimeout(room.abandonTimer);
      room.abandonTimer = later(() => this._deleteRoom(room), this.opts.abandonedRoomTtl);
      return;
    }
    if (room.status === 'PLAYING' && this._current(room) === player) this._scheduleAuto(room);
  }

  _deleteRoom(room) {
    clearTimeout(room.timer); clearTimeout(room.abandonTimer);
    for (const p of room.players) { clearTimeout(p.dropTimer); if (p.socketId) this.sockets.delete(p.socketId); }
    this.rooms.delete(room.roomId);
  }

  _leaveSocketRoom(socketId, roomId) {
    const s = this.io.sockets && this.io.sockets.sockets && this.io.sockets.sockets.get(socketId);
    if (s) s.leave(roomId);
  }

  _member(socket, roomId) {
    const ref = this.sockets.get(socket.id) || fail('You are not in a room');
    if (roomId && String(roomId).toUpperCase() !== ref.roomId) fail('You are not in that room');
    const room = this.rooms.get(ref.roomId) || fail('Room no longer exists');
    const player = room.players.find(p => p.id === ref.playerId) || fail('You are not seated in this room');
    return { room, player };
  }

  _host(socket, roomId) {
    const m = this._member(socket, roomId);
    if (m.room.hostId !== m.player.id) fail('Only the host can do that');
    return m;
  }

  _active(room) { return room.players.filter(p => !p.isEliminated); }
  _current(room) { return room.players[room.turnIndex]; }
  _nextActiveIndex(room, i) {
    const n = room.players.length;
    for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!room.players[j].isEliminated) return j; }
    return i;
  }
  _log(room, text, playerId = null) {
    room.logSeq = (room.logSeq || 0) + 1;
    room.log.push({ id: room.logSeq, t: Date.now(), playerId, text });
    if (room.log.length > LOG_LIMIT * 2) room.log.splice(0, room.log.length - LOG_LIMIT);
  }
  _event(room, ev) { room.lastEvent = { seq: ++room.eventSeq, ...ev }; }
  _emit(player, event, data) { if (player.socketId) this.io.to(player.socketId).emit(event, data); }
  _emitRoom(room, event, data) { for (const p of room.players) if (!p.isBot && p.connected) this._emit(p, event, data); }
}

module.exports = { RoomManager, GameError, MIN_PLAYERS, MAX_PLAYERS, ELIMINATION_SCORE, CHARACTER_IDS };

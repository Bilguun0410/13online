'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { createServer } = require('../server/index');

function client(url) {
  const s = connect(url, { transports: ['websocket'], forceNew: true });
  s.req = (event, payload) => new Promise(r => s.emit(event, payload, r));
  s.next = event => new Promise(r => s.once(event, r));
  return s;
}

test('two real clients: create, join by code, add bot, start, hidden hands, bot turns', async t => {
  const { server, io } = createServer({ botDelay: [20, 40], nextRoundDelay: 50 });
  await new Promise(r => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const host = client(url), guest = client(url);
  t.after(() => { host.close(); guest.close(); io.close(); server.close(); });

  const created = await host.req('create_room', { playerName: 'Host' });
  assert.equal(created.success, true);
  assert.match(created.roomId, /^[A-Z0-9]{4}$/);

  const bad = await guest.req('join_room', { roomId: 'ZZZZ', playerName: 'Guest' });
  assert.equal(bad.success, false);

  const lobbySeen = host.next('room_state');
  const joined = await guest.req('join_room', { roomId: created.roomId, playerName: 'Guest' });
  assert.equal(joined.success, true);
  const lobby = await lobbySeen;
  assert.deepEqual(lobby.players.map(p => p.name), ['Host', 'Guest']);

  assert.equal((await guest.req('add_bot', { roomId: created.roomId })).success, false, 'guest cannot add bots');
  assert.equal((await host.req('add_bot', { roomId: created.roomId })).success, true);

  const hostInit = host.next('game_init'), guestState = guest.next('state_update');
  assert.equal((await host.req('start_game', { roomId: created.roomId })).success, true);
  const init = await hostInit;
  assert.equal(init.order.length, 3);

  const gs = await guestState;
  assert.equal(gs.hand.length, 13);
  assert.ok(!('hand' in gs.players[0]), 'no hands inside player list');
  assert.ok(gs.players.every(p => p.cardCount === 13));

  // Invalid intent from the wrong player surfaces as error_alert
  const notTurn = gs.isYourTurn ? host : guest;
  const alert = notTurn.next('error_alert');
  notTurn.emit('play_cards', { roomId: created.roomId, cards: ['3d'] });
  assert.match((await alert).message, /not your turn|don't hold/);

  // Drive both humans with hints; the bot plays by itself. Wait for 3 distinct bot actions.
  const botSeqs = new Set();
  const drive = s => s.on('state_update', async st => {
    const ev = st.lastEvent;
    if (ev && ev.playerId && ev.playerId.startsWith('bot_') && (ev.kind === 'play' || ev.kind === 'pass')) botSeqs.add(ev.seq);
    if (!st.isYourTurn || s.busy) return;
    s.busy = true;
    const h = await s.req('request_hint', { roomId: created.roomId });
    if (h.success) await (h.cards.length ? s.req('play_cards', { roomId: created.roomId, cards: h.cards }) : s.req('pass_turn', { roomId: created.roomId }));
    s.busy = false;
  });
  drive(host); drive(guest);
  // Kick things off if a human is first to act
  const hint = await (gs.isYourTurn ? guest : host).req('request_hint', { roomId: created.roomId });
  if (hint.success && hint.cards.length) await (gs.isYourTurn ? guest : host).req('play_cards', { roomId: created.roomId, cards: hint.cards });
  await new Promise((resolve, reject) => {
    const started = Date.now();
    const iv = setInterval(() => { if (botSeqs.size >= 3) { clearInterval(iv); resolve(); } else if (Date.now() - started > 10000) { clearInterval(iv); reject(new Error('bot did not act')); } }, 25);
  });
  assert.ok(botSeqs.size >= 3, 'bot took at least 3 turns on its own');
});

/**
 * Монгол 13 — custom Next.js server with the Socket.io game server on the same port.
 * Next renders the client (app/); Socket.io runs every game authoritatively in memory.
 *
 *   npm run dev               → http://localhost:3000 (Next dev mode + HMR)
 *   npm run build && npm start
 *   PORT=8080 npm start
 *   CORS_ORIGIN=https://a.com,https://b.com npm start   (only needed if the client is hosted elsewhere)
 */
'use strict';

const http = require('node:http');
const path = require('node:path');
const { Server } = require('socket.io');
const { RoomManager, GameError } = require('./rooms');

const PORT = Number(process.env.PORT) || 3000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const corsOrigin = CORS_ORIGIN === '*' ? true : CORS_ORIGIN.split(',').map(s => s.trim());

/**
 * @param {object} options  RoomManager options (timings, mostly for tests)
 * @param {(req: http.IncomingMessage, res: http.ServerResponse) => void} [handle]  Next request handler;
 *        without one (tests), non-socket requests other than /healthz get a 404.
 */
function createServer(options = {}, handle) {
  let manager;
  const server = http.createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: manager.rooms.size, uptime: Math.round(process.uptime()) }));
      return;
    }
    if (handle) return handle(req, res);
    res.writeHead(404).end();
  });

  // destroyUpgrade:false leaves non-Socket.io upgrades (Next's dev HMR websocket) alone.
  const io = new Server(server, { cors: { origin: corsOrigin }, pingInterval: 20000, pingTimeout: 20000, destroyUpgrade: false });
  manager = new RoomManager(io, options);

  io.on('connection', socket => {
    // Wrap every intent: validate in the manager, reply via ack, surface errors as error_alert.
    const on = (event, handler) => socket.on(event, (payload, ack) => {
      if (typeof payload === 'function') { ack = payload; payload = {}; }
      try {
        const result = handler(payload && typeof payload === 'object' ? payload : {}) || {};
        if (typeof ack === 'function') ack({ success: true, ...result });
      } catch (err) {
        const message = err instanceof GameError ? err.message : 'Something went wrong on the server';
        if (!(err instanceof GameError)) console.error(`[${event}]`, err);
        if (typeof ack === 'function') ack({ success: false, error: message });
        else socket.emit('error_alert', { message });
      }
    });

    on('create_room', p => manager.createRoom(socket, p));
    on('join_room', p => manager.joinRoom(socket, p));
    on('resume', p => manager.resume(socket, p));
    on('leave_room', () => manager.leave(socket));
    on('add_bot', p => manager.addBot(socket, p));
    on('kick_player', p => manager.kickPlayer(socket, p));
    on('update_settings', p => manager.updateSettings(socket, p));
    on('choose_character', p => manager.chooseCharacter(socket, p));
    on('choose_mood', p => manager.chooseMood(socket, p));
    on('set_bot_level', p => manager.setBotLevel(socket, p));
    on('start_game', p => manager.startGame(socket, p));
    on('play_cards', p => manager.playCards(socket, p));
    on('pass_turn', p => manager.passTurn(socket, p));
    on('request_hint', p => manager.hint(socket, p));
    on('play_again', p => manager.playAgain(socket, p));
    socket.on('disconnect', () => manager.disconnect(socket.id));
  });

  return { server, io, manager };
}

async function main() {
  const dev = process.argv.includes('--dev');
  process.env.NODE_ENV ??= dev ? 'development' : 'production';
  const next = require('next');
  const nextApp = next({ dev, dir: path.join(__dirname, '..') });
  await nextApp.prepare();

  const { server, io } = createServer({}, nextApp.getRequestHandler());
  server.listen(PORT, () => console.log(`Монгол 13 ${dev ? '(dev) ' : ''}listening on http://localhost:${PORT}`));
  const shutdown = () => { io.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) main().catch(err => { console.error(err); process.exit(1); });

module.exports = { createServer };

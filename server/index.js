/**
 * Монгол 13 — multiplayer server (Express + Socket.io).
 * Serves the client from /public and runs every game authoritatively in memory.
 *
 *   npm start                 → http://localhost:3000
 *   PORT=8080 npm start
 *   CORS_ORIGIN=https://a.com,https://b.com npm start   (only needed if the client is hosted elsewhere)
 */
'use strict';

const path = require('node:path');
const http = require('node:http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const { RoomManager, GameError } = require('./rooms');

const PORT = Number(process.env.PORT) || 3000;
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const corsOrigin = CORS_ORIGIN === '*' ? true : CORS_ORIGIN.split(',').map(s => s.trim());

function createServer(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: corsOrigin }));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'SAMEORIGIN' });
    next();
  });

  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: corsOrigin }, pingInterval: 20000, pingTimeout: 20000 });
  const manager = new RoomManager(io, options);

  app.get('/healthz', (req, res) => res.json({ ok: true, rooms: manager.rooms.size, uptime: Math.round(process.uptime()) }));
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    extensions: ['html'],
    setHeaders(res, file) {
      res.set('Cache-Control', file.endsWith('.html') ? 'no-cache' : 'public, max-age=3600, must-revalidate');
    },
  }));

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
    on('start_game', p => manager.startGame(socket, p));
    on('play_cards', p => manager.playCards(socket, p));
    on('pass_turn', p => manager.passTurn(socket, p));
    on('request_hint', p => manager.hint(socket, p));
    on('play_again', p => manager.playAgain(socket, p));
    socket.on('disconnect', () => manager.disconnect(socket.id));
  });

  return { app, server, io, manager };
}

if (require.main === module) {
  const { server, io } = createServer();
  server.listen(PORT, () => console.log(`Монгол 13 server listening on http://localhost:${PORT}`));
  const shutdown = () => { io.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createServer };

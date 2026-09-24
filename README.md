# Монгол 13 — online

Multiplayer Монгол 13 (Big Two / Thirteen) for 2–4 players. You can host a room, share the 4-letter code, and fill empty seats with server-side bots.

The server is authoritative. It deals, validates every play, runs the bots, scores rounds and eliminates players. Each browser only receives its own cards; opponents appear as card counts.

## Run locally

```bash
npm install
npm start            # http://localhost:3000
npm run dev          # restarts on server changes
npm test             # engine rules, room logic, real socket clients
```

To play against yourself, open http://localhost:3000 in two windows (one incognito), create a room in one and join it from the other.

## Deploy (Render, one service)

1. Push this folder to GitHub.
2. In Render, choose **New → Blueprint** and pick the repo. `render.yaml` sets up everything.
   Or choose **New → Web Service** with build `npm ci --omit=dev`, start `npm start` and health check `/healthz`.
3. Open the service URL and share room links like `https://<app>.onrender.com/?room=ABCD`.

Notes:
- Rooms live in memory. Keep the service at **one instance**, and expect a restart or redeploy to end any running games.
- Render's free plan sleeps after about 15 minutes idle, so the first visit takes around 30 seconds to wake it.
- Vercel can't host this server because it needs long-lived WebSocket connections. If you still want the page on another host, set `window.M13_SERVER_URL = 'https://<app>.onrender.com'` before `js/app.js` loads, load `https://<app>.onrender.com/socket.io/socket.io.js`, and set `CORS_ORIGIN` on the server.

## Structure

```
server/
  index.js     Express + Socket.io wiring, static files, /healthz
  rooms.js     RoomManager: lobby, turns, bots, scoring, elimination, sanitized state
  engine.js    Pure rules: combos, comparisons, penalties, bot AI
public/
  index.html   Lobby, waiting room and table views
  css/styles.css
  js/app.js    Render-only client (sends intents, draws server state)
tests/
  engine.test.js  rooms.test.js  socket.e2e.test.js
render.yaml
```

## Socket events

| Client → server | Server → client |
|---|---|
| `create_room {playerName}` → ack `{roomId, playerId, token}` | `room_state` (lobby) |
| `join_room {roomId, playerName}` | `game_init` (seat order) |
| `resume {roomId, token}` (page reload) | `state_update` (sanitized per player) |
| `add_bot`, `kick_player {playerId}`, `update_settings {mustOpenWith3D}` (host) | `round_result` |
| `start_game`, `play_again` (host) | `game_over` |
| `play_cards {cards: ["3d","4d",…]}`, `pass_turn`, `request_hint` | `error_alert {message}` |
| `leave_room` | `kicked` |

## House rules

- Round 1 is opened by whoever holds 3♦. The host decides whether that opening play must include the 3♦; by default it doesn't have to.
- From round 2 on, the previous round's winner leads.
- 2s can't be in straights, so 10-J-Q-K-A is the top straight.
- Penalties: 1 point per card left, ×2 for 10–12 cards, 39 for all 13. A player is out at 30 points.
- A player who disconnects mid-game has 15 seconds to come back before autopilot plays their turn.

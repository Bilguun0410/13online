# Монгол 13 — online

Multiplayer Монгол 13 (Big Two / Thirteen) for 2–4 players. You can host a room, share the 4-letter code, and fill empty seats with server-side bots.

The server is authoritative. It deals, validates every play, runs the bots, scores rounds and eliminates players. Each browser only receives its own cards; opponents appear as card counts.

## Run locally

```bash
npm install
npm run dev          # http://localhost:3000 — Next.js dev mode with hot reload
npm run build        # production build of the Next.js client
npm start            # serve the production build + game server
npm test             # engine rules, room logic, real socket clients
```

To play against yourself, open http://localhost:3000 in two windows (one incognito), create a room in one and join it from the other.

## Deploy (Render, one service)

1. Push this folder to GitHub.
2. In Render, choose **New → Blueprint** and pick the repo. `render.yaml` sets up everything.
   Or choose **New → Web Service** with build `npm ci && npm run build`, start `npm start` and health check `/healthz`.
3. Open the service URL and share room links like `https://<app>.onrender.com/?room=ABCD`.

Notes:
- Rooms live in memory. Keep the service at **one instance**, and expect a restart or redeploy to end any running games.
- Render's free plan sleeps after about 15 minutes idle, so the first visit takes around 30 seconds to wake it.
- Vercel can't host this server because it needs long-lived WebSocket connections. If you still want the page on another host, build it with `NEXT_PUBLIC_SERVER_URL=https://<app>.onrender.com` and set `CORS_ORIGIN` on the server.

## Structure

```
server/
  index.js     Custom Next.js server: HTTP + Socket.io on one port, /healthz
  rooms.js     RoomManager: lobby, turns, bots, scoring, elimination, sanitized state
  engine.js    Pure rules: combos, comparisons, penalties, bot AI
app/
  layout.jsx   Metadata, viewport, global CSS
  page.jsx     Renders <Game />
  globals.css  Tailwind CSS v4 theme (oklch colors, shadows, keyframes)
components/
  Game.jsx     Socket connection + client state reducer (render-only, never authoritative)
  Lobby.jsx  WaitingRoom.jsx  Table.jsx  Modals.jsx  Card.jsx
lib/
  cards.js     Display helpers (card labels, sorting, seat layout, colors)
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
| `add_bot {level?}`, `set_bot_level {playerId, level}`, `kick_player {playerId}`, `update_settings {mustOpenWith3D}` (host) | `round_result` |
| `choose_character {characterId}`, `choose_mood {mood}` (lobby) | |
| `start_game`, `play_again` (host) | `game_over` |
| `play_cards {cards: ["3d","4d",…]}`, `pass_turn`, `request_hint` | `error_alert {message}` |
| `leave_room` | `kicked` |

## Characters and CPU levels

- Each player picks one of 8 pixel characters in the lobby (`shared/characters.json` lists them, `lib/sprites.js` draws them). Several players may pick the same character; new seats start on an unused one so a table begins varied.
- After picking a character, choose a **mood**: 😌 calm, 🔥 fiery, ✨ cheerful or 💧 gloomy. Each character starts on its own default mood (e.g. Бөх is fiery, Бөө calm).
- Characters speak in speech bubbles when they play (single, pair, triple, 5-card, bomb, a 2, last card), pass, take a trick, win or lose a round, get K.O.'d or win the match. Lines mix the character's signature phrases with the mood's reactions; round results show everyone's reaction. All text is in `shared/voices.json`; `server/voices.js` picks the line so every player sees the same one.
- The host sets each CPU to **easy**, **normal** or **hard** (`aiDecide` in `server/engine.js`):
  - easy: picks loosely among cheap plays and sometimes passes when it could beat.
  - normal: the original AI.
  - hard: blocks anyone on ≤ 2 cards, dumps big low combos early, holds A/2 while nobody is close, and sets up a one-play finish.
- The hint button and autopilot for disconnected players use the normal AI.

## House rules

- Round 1 is opened by whoever holds the weakest card (3♦, or the lowest dealt card if 3♦ wasn't dealt). The host decides whether that opening play must include it; by default it doesn't have to.
- From round 2 on, the previous round's winner leads.
- 2s can't be in straights, so 10-J-Q-K-A is the top straight.
- Penalties: 1 point per card left, ×2 for 10–12 cards, 39 for all 13. A player is out at 30 points.
- A player who disconnects mid-game has 15 seconds to come back before autopilot plays their turn.

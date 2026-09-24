# Монгол 13

The Mongolian Big Two / Thirteen shedding game for 2–4 players (you vs up to 3 AI), in plain HTML, CSS and JavaScript. It has no dependencies and no build step.

## Run locally

```bash
npm start          # http://localhost:3000  (PORT=8080 npm start for another port)
npm run dev        # same, restarts on server changes
npm test           # rules engine + 150 simulated AI matches
```

## Deploy

- **Vercel:** import the repo, or run `vercel --prod`. `vercel.json` serves `public/` as a static site, with no build or install step.
- **Any Node host** (Render, Railway, Fly, a VPS): the start command is `npm start`. The server reads `PORT` and exposes a health check at `/healthz`.

## Structure

```
public/
  index.html        markup only
  css/styles.css    all styles
  js/engine.js      pure rules: combos, comparison, penalties, AI (no DOM; also require()-able in Node)
  js/game.js        game flow, rendering, input
tests/engine.test.js
server.js           zero-dependency static server
vercel.json
legacy/             earlier single-file builds (not deployed)
```

## House rules

- The holder of 3♦ opens round 1 and may lead any combination. From round 2 on, the previous round's winner leads.
- 2s can't be in straights, so 10-J-Q-K-A is the top straight and Royal Flush is the highest hand.
- Penalties: 1 per card left, ×2 for 10–12 cards, 39 for all 13. A player is out at 30 points.

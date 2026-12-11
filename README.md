# Lantern Chess

A room-code chess table built with Next.js (Pages Router), designed for Vercel and
backed by Upstash Redis. Open a table, send the code to a friend, and play from any
screen. No accounts, no clocks, no installs.

## Screenshots

![The light lobby: warm paper, a live-tables list, and a historic diagram](docs/screenshots/lobby.png)

![The same lobby in dark mode](docs/screenshots/lobby-dark.png)

![A game in progress in light mode](docs/screenshots/game.png)

![A draw offer waiting to be accepted or declined](docs/screenshots/game-draw-offer.png)

![A game in progress in dark mode](docs/screenshots/game-dark.png)

A phone-sized game view is in [`docs/screenshots/game-phone.png`](docs/screenshots/game-phone.png).

The knight was redrawn from this reference silhouette and fitted to the set's base:

![Reference knight, white knight, and black knight](docs/screenshots/knight-comparison.png)

## What it does

- **Play a friend.** The first player takes White. Moves are validated and stored on
  the server, so a refresh or a device change does not lose the game.
- **Spectate.** Any table can be watched. The lobby lists live tables; anyone with a
  room code can also open `/?room=CODE&watch=1` to watch that game instead of taking a
  seat. Spectators see the board, turn, material, and move list live, and can flip the
  board without disturbing the players.
- **Premove.** While your opponent is thinking, click one of your pieces and a target
  square. The move is queued and played automatically if it is legal when your turn
  arrives. Click the queued origin/destination again, press Escape, or right-click the
  board to cancel. Promotion uses the piece selected under the board panel.
- **Resign or agree to a draw.** Two buttons sit under the game status while a game is
  live. Resigning ends the game immediately (with a confirmation step). A draw offer can
  be accepted, declined, or withdrawn; a move also implicitly declines a pending offer.
  The result and status appear for both players and spectators, and a rematch is
  available afterwards.
- **Leaving forfeits.** Pressing **Leave** ends a live game in the opponent's favour
  immediately. Closing or navigating away sends a `pagehide` beacon; the opponent wins
  after a short grace period. A presence heartbeat covers crashes and lost beacons, and
  a quick refresh or back/forward restore keeps the seat instead of forfeiting.
- **Rematch.** When the game ends, both seated players can agree to a rematch.
- **The small things.** Board flip, a quiet sound option, material advantage, clickable
  invite links, recent tables, keyboard board navigation, and a responsive layout that
  fits desktop, laptop, Chromebook, tablet, and phone screens.
- **Light and dark themes.** The toggle in the top-left corner switches immediately and
  saves the choice in a one-year cookie (`lantern-theme`), so it survives closing the
  browser. With no saved choice, the site follows `prefers-color-scheme`. The theme is
  applied by a tiny inline script in `pages/_document.js` before the first paint, so
  there is no flash of the wrong theme.

## Run locally

1. Use Node.js 20.19+ (or 22.13+).
2. Install dependencies: `npm install`.
3. Start the app: `npm run dev`, then open <http://localhost:3000>.

Redis is optional for local development. If `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` are absent and the app is not running on Vercel, the API uses
an in-process memory store. That is enough to try the app, but rooms disappear on
restart and are not shared between server instances.

For durable multiplayer, create an Upstash Redis database and put these values in
`.env.local`:

```text
UPSTASH_REDIS_REST_URL=your-database-rest-url
UPSTASH_REDIS_REST_TOKEN=your-database-rest-token
```

## Deploy to Vercel

Import this folder as a Vercel project, connect an Upstash Redis database, and add
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` to the project environment
variables. Redeploy after adding them.

Rooms expire after six hours without activity. Polling a game keeps it alive.

## Project layout

```text
pages/index.js          screen state: lobby, game, polling, premoves, theme toggle
pages/api/game.js       POST /api/game — lobby, join, state, move, rematch
pages/_document.js      html lang, icons, pre-paint theme loader
components/Board.js     board, piece movement, keyboard navigation, premove visuals
components/Piece.js     hand-drawn inline SVG piece set
components/Lobby.js     create/join/watch form, live tables, recent tables
components/GamePanel.js status, tools, premove banner, move list
lib/rooms.js            room model, game state, redis index/lock helpers
lib/redis.js            Upstash client + local in-memory fallback
lib/gameClient.js       fetch helpers, FEN/material helpers, local storage
lib/theme.js            theme cookie helpers
lib/sound.js            tiny WebAudio move sounds
styles/                 the paper-and-ink themes and responsive layout
```

## API

`POST /api/game` with a JSON body. `action` is one of:

- `lobby` — `{ rooms, server_time }`; no room code required.
- `join` — `{ room, name, token, mode }`; `mode` is `play` (default) or `watch`.
  A `play` join takes an open seat when possible; if both seats are taken it returns a
  spectator session (`mode: "watch"`, `color: null`) rather than an error.
- `state` — `{ room, token }`; safe to call without a token, in which case the response
  has `color: null` and no legal moves. Reading a room does not take the write lock. A
  seated player's poll also refreshes their presence and detects an opponent who has
  gone away.
- `move` — `{ room, token, move }`; `move` is UCI (`e2e4`, `e7e8q`). Only the player to
  move can move. A successful move implicitly declines any pending draw offer.
- `resign` — `{ room, token }`; ends the game in the opponent's favour.
- `offer_draw` — `{ room, token }`; puts a draw offer on the table.
- `respond_draw` — `{ room, token, accept }`; the opponent accepts or declines an offer.
- `cancel_draw` — `{ room, token }`; the offering player withdraws their own offer.
- `leave` — `{ room, token }`; ends a live game in the opponent's favour. Sent by the
  Leave button through a beacon.
- `disconnect` — `{ room, token }`; internal beacon sent on `pagehide`. It marks the
  player away with a short grace; the opponent's next poll applies the forfeit.
- `rematch` — `{ room, token }`; records one vote, and starts a fresh game when both
  seated players have voted.

Room codes are 3–20 characters of `A-Z`, `0-9`, `_`, or `-`. New tables use a six
character code from an unambiguous alphabet.

## Scripts

```bash
npm run dev     # development server
npm run lint    # eslint
npm run build   # production build
npm run start   # serve the production build
```

## Notes

- The UI polls game state about once per second, and faster while a premove is queued.
  This avoids websocket infrastructure on serverless hosting while keeping premove
  latency low.
- Next.js 16 currently prints a deprecation warning for React 18. The app builds and
  runs on React 18.2; moving to React 19 is a sensible follow-up (see `ROADMAP.md`).
- The research and improvement notes live in [`ROADMAP.md`](./ROADMAP.md).

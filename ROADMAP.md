# Roadmap and feature ideas

This file records what was added in the latest design pass and a realistic order for
the next round of work.

## Added in this pass

- Paper-and-ink redesign with a custom inline SVG piece set, serif display type, and a
  single oxblood accent. The old dark gradient template is gone.
- Light and dark themes, toggled from the top-left header button. The choice is stored
  in a one-year cookie and applied before first paint; with no saved choice the site
  follows the operating system preference.
- A knight redrawn from the supplied reference: left-facing profile with an ear notch,
  almond eye, open-mouth silhouette, and a soft mane line, fitted to the set's base.
- Resign and draw offers: a confirmation step before resigning, accept/decline/withdraw
  draw offers, implicit decline when a move is played, and result/rematch handling.
- Leave-forfeit: the Leave button ends a live game immediately, and closing/navigating
  away sends a `pagehide` beacon that forfeits after a grace period. Presence heartbeats
  cover crashes, while refreshes and bfcache restores keep the seat.
- Fully responsive board and panel: desktop, laptop, Chromebook, tablet, phone, and
  short landscape windows. The board fits the viewport without horizontal scrolling.
- Spectating: live-tables lobby, `?room=CODE&watch=1`, spectator sessions that never
  take a seat, spectator-safe UI, and a "take the open seat" action.
- Premoves: queue while the opponent is thinking, ghost piece, dashed origin and
  destination, automatic play when the turn arrives, and cancellation with a click,
  Escape, or right-click.
- Quality of life: material advantage, sound toggle, board flip, keyboard board
  navigation, move-list auto-scroll, recent tables, resumable invite links, custom room
  codes, and a favicon.
- Local development without Redis, plus a one-request (MGET) lobby load.

## Recommended next features

Ordered by player impact against effort. `S` is an afternoon, `M` a day or two, `L`
needs a design and a few days.

1. **Clocks and time controls — L.** The biggest missing piece for a real chess app.
   Offer `5|0`, `10|0`, `10|5`, `∞`. Store `startedAt`, increment, and the last move's
   timestamp on the server; compute remaining time in state so both clients agree.
   Add flag detection and a timeout result. This also makes resign/draw worthwhile.
2. **Abort and seat release — M.** Resignation, draw offers, and leave-forfeits are now
   in place. Add `abort` before the second move, and free/reassign a seat after a player
   leaves so a new opponent can sit down without opening a new table.
3. **PGN export and move review — M.** Replay the game from the move list on the client
   with chess.js: click a move to see that position, arrow keys to step, a "live" button
   to return. Add copy/download PGN with player names and result. Very high value for a
   shared chess table.
4. **Drag to move — S/M.** Click-click works today; pointer-based dragging (with a
   ghost piece and touch support) would make it feel like the big chess sites. The same
   drag gesture can create a premove when it is not your turn.
5. **Spectator polish — S/M.** Show a watcher count, a "featured table" in the lobby,
   a dedicated `/watch` page, and a separate "copy watch link" action next to the invite
   link. Optionally let spectators step through the move list without moving pieces.
6. **Chat and quick reactions — M.** A small message feed with a few canned reactions
   ("good game", "nice move") is enough for a private room; full chat needs moderation
   and rate limits. Persist at most the last 50 messages with the room.
7. **Rematch with colour swap — S.** Offer "same colours" or "swap"; track which player
   voted for which. A small addition that makes repeated games much nicer.
8. **Real-time transport — M.** Replace polling with SSE or a hosted pub/sub channel
   (Ably, Pusher, Upstash QStash/websockets) for near-instant moves, presence, and chat.
   Keep polling as a fallback for restricted networks. This also removes the 1s visible
   latency for non-premove moves.
9. **PWA and notifications — M.** Service worker, install prompt, and an optional
   notification when it becomes your turn or when a challenge arrives. Useful on phones.
10. **Board and piece options — S.** A few tasteful board palettes (paper, walnut,
    slate), colour-blind-friendly piece patterns, and an optional high-contrast mode.
    The light/dark page themes already respect `prefers-reduced-motion` for piece
    movement; board themes are the remaining piece of that work.
11. **Accounts, ratings, and history — L.** Optional sign-in with a short game archive,
    Elo-style ratings, and a leaderboard among friends. Keep anonymous play as the
    default; forced accounts would hurt the current "send a code" flow.
12. **Post-game analysis — M/L.** A Stockfish WASM review with blunder/mistake markers
    and an evaluation graph. Keep it post-game and opt-in so casual tables stay casual.

## Technical follow-ups

- Upgrade React 18 → 19 (Next 16 already warns; Next 17 will require it).
- Add automated tests: API contract tests for `join/move/rematch/state`, plus a
  Playwright flow for the invite → play → spectator → premove path.
- Add per-IP rate limiting to `/api/game` (especially `join` and `state`).
- Add a background cleanup for old lobby-index members instead of relying on room TTLs.
- Store only the PGN/SAN history instead of replaying UCI moves on every state read, or
  cache the replayed chess.js position per room version if rooms grow long.
- Consider whether `state` should return the full move history on every poll; an
  incremental `sinceVersion` response would reduce payloads for long games.
- Accessibility audit: announce turn changes and game end through a polite live region,
  and add a text alternative for the board (FEN or piece list) for screen readers.

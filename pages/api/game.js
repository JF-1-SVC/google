import { makeRedis } from "../../lib/redis";
import {
  colorForToken,
  DISCONNECT_GRACE_MS,
  DISCONNECT_TTL_SECONDS,
  disconnectKey,
  isRoomFinished,
  listRooms,
  loadRoom,
  markRoomChanged,
  newToken,
  normalizeRoomCode,
  PRESENCE_TTL_SECONDS,
  presenceKey,
  replay,
  roomKey,
  ROOM_TTL_SECONDS,
  sanitizeName,
  saveRoom,
  stateFor,
  touchIndex,
  withRoomLock,
} from "../../lib/rooms";

function badRequest(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function forbidden(message) {
  const error = new Error(message);
  error.statusCode = 403;
  return error;
}

function conflict(message) {
  const error = new Error(message);
  error.statusCode = 409;
  return error;
}

function notFound(message) {
  const error = new Error(message);
  error.statusCode = 404;
  return error;
}

function sendError(res, error) {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  if (status === 500) console.error("Chess API error:", error);
  return res.status(status).json({
    error: status === 500 ? "The chess server could not complete that request." : error.message,
  });
}

async function markPlayerPresent(redis, code, color) {
  await redis.set(presenceKey(code, color), Date.now(), { ex: PRESENCE_TTL_SECONDS }).catch(() => {});
}

async function markPlayerGone(redis, code, color) {
  await redis.del(presenceKey(code, color)).catch(() => {});
  await redis.set(disconnectKey(code, color), Date.now(), { ex: DISCONNECT_TTL_SECONDS }).catch(() => {});
}

/**
 * Called from a seated player's state poll when their opponent's presence is
 * missing. Re-checks under the room lock before awarding the game.
 */
async function forfeitAbsentOpponent(redis, code, winnerColor, token) {
  return withRoomLock(redis, code, async () => {
    const room = await loadRoom(redis, code);
    if (!room) return null;
    if (colorForToken(room, token) !== winnerColor) return null;

    const game = replay(room);
    if (isRoomFinished(room, game)) return stateFor(room, token);

    const loserColor = winnerColor === "white" ? "black" : "white";
    if (!room.players?.[winnerColor] || !room.players?.[loserColor]) return null;

    let opponentPresent = true;
    let departedAt = null;
    try {
      [opponentPresent, departedAt] = await redis.mget([
        presenceKey(code, loserColor),
        disconnectKey(code, loserColor),
      ]);
    } catch {
      return null;
    }

    if (departedAt) {
      if (Date.now() - Number(departedAt) < DISCONNECT_GRACE_MS) return null;
      // An explicit departure signal wins over a stale presence write.
    } else if (opponentPresent) {
      return null;
    }

    const winnerName = winnerColor === "white" ? "White" : "Black";
    const loserName = loserColor === "white" ? "White" : "Black";
    room.endState = {
      result: winnerColor === "white" ? "1-0" : "0-1",
      status: `${winnerName} wins — ${loserName} left`,
    };
    room.drawOffer = null;
    room.rematchVotes = [];
    markRoomChanged(room);
    await saveRoom(redis, code, room);
    await touchIndex(redis, code, room.updatedAt);
    await redis.del(presenceKey(code, loserColor)).catch(() => {});
    await redis.del(disconnectKey(code, loserColor)).catch(() => {});
    return stateFor(room, token);
  });
}

function joinRoom(redis, code, body) {
  return withRoomLock(redis, code, async () => {
    const wantsToWatch = body.mode === "watch";
    const token = typeof body.token === "string" ? body.token : "";
    const room = await loadRoom(redis, code, !wantsToWatch);
    if (!room) throw notFound("No room with that code is open right now.");

    if (wantsToWatch) {
      // Watching never takes a seat and never changes the game.
      await redis.expire(roomKey(code), ROOM_TTL_SECONDS).catch(() => {});
      return {
        room: code,
        token: newToken(),
        color: null,
        mode: "watch",
        seated: false,
        state: stateFor(room, null),
      };
    }

    const name = sanitizeName(body.name);
    let color = colorForToken(room, token);
    let assignedToken = token;

    if (color) {
      room.players[color].name = name;
    } else {
      const openSeat = ["white", "black"].find((side) => !room.players[side]);
      if (openSeat) {
        assignedToken = newToken();
        room.players[openSeat] = { token: assignedToken, name };
        color = openSeat;
      }
    }

    if (!color) {
      // Both seats are taken: join the gallery instead of turning people away.
      return {
        room: code,
        token: newToken(),
        color: null,
        mode: "watch",
        seated: false,
        state: stateFor(room, null),
      };
    }

    markRoomChanged(room);
    await saveRoom(redis, code, room);
    await touchIndex(redis, code, room.updatedAt);
    await markPlayerPresent(redis, code, color);
    await redis.del(disconnectKey(code, color)).catch(() => {});

    return {
      room: code,
      token: assignedToken,
      color,
      mode: "play",
      seated: true,
      state: stateFor(room, assignedToken),
    };
  });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST for chess actions." });
  }

  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    return res.status(400).json({ error: "Send a JSON object." });
  }

  const redis = makeRedis();
  if (!redis) {
    return res.status(503).json({
      error:
        "Multiplayer storage is not configured. Add the Upstash Redis environment variables to this project.",
    });
  }

  const action = typeof req.body.action === "string" ? req.body.action : "";
  const body = req.body;

  try {
    if (action === "lobby") {
      const rooms = await listRooms(redis);
      return res.status(200).json({ rooms, server_time: Date.now() });
    }

    const code = normalizeRoomCode(body.room);
    if (!code) {
      return res.status(400).json({
        error: "Room codes are 3–20 letters, numbers, dashes, or underscores.",
      });
    }

    if (action === "state") {
      // Reads do not need the write lock: a single key read is atomic, and this
      // keeps polling cheap and responsive for players and spectators alike.
      const room = await loadRoom(redis, code);
      if (!room) throw notFound("That room has closed. Head back to the lobby to start a new one.");

      const token = typeof body.token === "string" ? body.token : "";
      const color = colorForToken(room, token);
      const state = stateFor(room, token);

      if (color) await markPlayerPresent(redis, code, color);

      // A seated player's poll is what detects that the opponent has gone away.
      if (color && !state.game_over && room.players?.white && room.players?.black) {
        const opponentColor = color === "white" ? "black" : "white";
        let opponentPresent = true;
        let departedAt = null;

        try {
          [opponentPresent, departedAt] = await redis.mget([
            presenceKey(code, opponentColor),
            disconnectKey(code, opponentColor),
          ]);
        } catch {
          opponentPresent = true;
        }

        if (departedAt) {
          if (Date.now() - Number(departedAt) >= DISCONNECT_GRACE_MS) {
            const forfeitedState = await forfeitAbsentOpponent(redis, code, color, token);
            if (forfeitedState) {
              await redis.expire(roomKey(code), ROOM_TTL_SECONDS).catch(() => {});
              return res.status(200).json({ room: code, state: forfeitedState });
            }
          }
        } else if (!opponentPresent) {
          const forfeitedState = await forfeitAbsentOpponent(redis, code, color, token);
          if (forfeitedState) {
            await redis.expire(roomKey(code), ROOM_TTL_SECONDS).catch(() => {});
            return res.status(200).json({ room: code, state: forfeitedState });
          }
        }
      }

      await redis.expire(roomKey(code), ROOM_TTL_SECONDS).catch(() => {});
      return res.status(200).json({ room: code, state });
    }

    if (action === "join") {
      return res.status(200).json(await joinRoom(redis, code, body));
    }

    const playerActions = [
      "move",
      "rematch",
      "resign",
      "offer_draw",
      "respond_draw",
      "cancel_draw",
      "leave",
      "disconnect",
    ];
    if (!playerActions.includes(action)) {
      throw badRequest("Unknown chess action.");
    }

    const result = await withRoomLock(redis, code, async () => {
      const room = await loadRoom(redis, code);
      if (!room) throw notFound("That room has closed.");

      const token = typeof body.token === "string" ? body.token : "";
      const color = colorForToken(room, token);
      if (!color) throw forbidden("Only the two seated players can do that.");

      const game = replay(room);
      const finished = isRoomFinished(room, game);
      const sideName = color === "white" ? "White" : "Black";
      const bothSeated = Boolean(room.players?.white && room.players?.black);

      if (action === "disconnect") {
        if (!bothSeated || finished) {
          await redis.del(presenceKey(code, color)).catch(() => {});
          await redis.del(disconnectKey(code, color)).catch(() => {});
        } else {
          await markPlayerGone(redis, code, color);
        }
        return { state: stateFor(room, token) };
      }

      if (action === "leave") {
        if (bothSeated && !finished) {
          const winner = color === "white" ? "Black" : "White";
          room.endState = {
            result: color === "white" ? "0-1" : "1-0",
            status: `${winner} wins — ${sideName} left`,
          };
          room.drawOffer = null;
          room.rematchVotes = [];
          markRoomChanged(room);
          await saveRoom(redis, code, room);
          await touchIndex(redis, code, room.updatedAt);
        }
        await redis.del(presenceKey(code, color)).catch(() => {});
        await redis.del(disconnectKey(code, color)).catch(() => {});
        return { state: stateFor(room, token), left: true };
      }

      if (
        !bothSeated &&
        ["resign", "offer_draw", "respond_draw", "cancel_draw"].includes(action)
      ) {
        throw conflict("You need an opponent at the table for that.");
      }

      if (action === "resign") {
        if (finished) throw conflict("The game is already over.");
        room.endState = {
          result: color === "white" ? "0-1" : "1-0",
          status: `${sideName} resigned`,
        };
        room.drawOffer = null;
        room.rematchVotes = [];
        markRoomChanged(room);
        await saveRoom(redis, code, room);
        await touchIndex(redis, code, room.updatedAt);
        return { state: stateFor(room, token) };
      }

      if (action === "offer_draw") {
        if (finished) throw conflict("The game is already over.");
        if (room.drawOffer) {
          if (room.drawOffer.by === color) throw conflict("You have already offered a draw.");
          throw conflict("Your opponent has already offered a draw.");
        }
        room.drawOffer = { by: color, at: Date.now() };
        markRoomChanged(room);
        await saveRoom(redis, code, room);
        await touchIndex(redis, code, room.updatedAt);
        return { state: stateFor(room, token) };
      }

      if (action === "respond_draw") {
        if (typeof body.accept !== "boolean") {
          throw badRequest("Say whether you accept or decline the draw.");
        }
        const offer = room.drawOffer;
        if (!offer) throw conflict("There is no draw offer to answer.");
        if (offer.by === color) throw conflict("You cannot answer your own draw offer.");
        if (finished) throw conflict("The game is already over.");

        if (body.accept) {
          room.endState = { result: "1/2-1/2", status: "Draw agreed" };
          room.rematchVotes = [];
        }
        room.drawOffer = null;
        markRoomChanged(room);
        await saveRoom(redis, code, room);
        await touchIndex(redis, code, room.updatedAt);
        return { state: stateFor(room, token) };
      }

      if (action === "cancel_draw") {
        const offer = room.drawOffer;
        if (!offer) throw conflict("There is no draw offer to withdraw.");
        if (offer.by !== color) throw forbidden("Only the player who offered the draw can withdraw it.");
        room.drawOffer = null;
        markRoomChanged(room);
        await saveRoom(redis, code, room);
        await touchIndex(redis, code, room.updatedAt);
        return { state: stateFor(room, token) };
      }

      if (action === "move") {
        if (finished) throw conflict("The game is already over.");
        if (color !== (game.turn() === "w" ? "white" : "black")) throw conflict("It is not your turn.");

        const match = typeof body.move === "string" && /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(body.move);
        if (!match) throw badRequest("That move is not valid.");

        let move;
        try {
          move = game.move({ from: match[1], to: match[2], promotion: match[3] });
        } catch {
          move = null;
        }
        if (!move) throw badRequest("That move is not legal.");

        room.moves.push(`${move.from}${move.to}${move.promotion || ""}`);
        room.lastMove = room.moves[room.moves.length - 1];
        room.rematchVotes = [];
        // Moving implicitly declines any draw offer on the table.
        room.drawOffer = null;
        markRoomChanged(room);
        await saveRoom(redis, code, room);
        await touchIndex(redis, code, room.updatedAt);
        return { state: stateFor(room, token) };
      }

      if (!finished) throw conflict("A rematch can be requested once the game is over.");
      if (!room.rematchVotes.includes(token)) room.rematchVotes.push(token);
      if (room.rematchVotes.length >= 2) {
        room.moves = [];
        room.lastMove = null;
        room.rematchVotes = [];
        room.endState = null;
        room.drawOffer = null;
      }
      markRoomChanged(room);
      await saveRoom(redis, code, room);
      await touchIndex(redis, code, room.updatedAt);
      return { state: stateFor(room, token) };
    });

    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
}

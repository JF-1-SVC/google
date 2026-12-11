import { makeRedis } from "../../lib/redis";
import {
  colorForToken,
  listRooms,
  loadRoom,
  markRoomChanged,
  newToken,
  normalizeRoomCode,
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
      await redis.expire(roomKey(code), ROOM_TTL_SECONDS).catch(() => {});
      const token = typeof body.token === "string" ? body.token : "";
      return res.status(200).json({ room: code, state: stateFor(room, token) });
    }

    if (action === "join") {
      return res.status(200).json(await joinRoom(redis, code, body));
    }

    if (action !== "move" && action !== "rematch") {
      throw badRequest("Unknown chess action.");
    }

    const result = await withRoomLock(redis, code, async () => {
      const room = await loadRoom(redis, code);
      if (!room) throw notFound("That room has closed.");

      const token = typeof body.token === "string" ? body.token : "";
      const color = colorForToken(room, token);
      if (!color) throw forbidden("Only the two seated players can do that.");

      if (action === "move") {
        const game = replay(room);
        if (game.isGameOver()) throw conflict("The game is already over.");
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
        markRoomChanged(room);
        await saveRoom(redis, code, room);
        await touchIndex(redis, code, room.updatedAt);
        return { state: stateFor(room, token) };
      }

      const game = replay(room);
      if (!game.isGameOver()) throw conflict("A rematch can be requested once the game is over.");
      if (!room.rematchVotes.includes(token)) room.rematchVotes.push(token);
      if (room.rematchVotes.length >= 2) {
        room.moves = [];
        room.lastMove = null;
        room.rematchVotes = [];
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

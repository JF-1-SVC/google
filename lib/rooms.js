import { randomBytes, randomUUID } from "node:crypto";
import { Chess } from "chess.js";

export const ROOM_PATTERN = /^[A-Z0-9_-]{3,20}$/;
export const ROOM_TTL_SECONDS = 6 * 60 * 60;
export const LOCK_TTL_SECONDS = 15;
export const PRESENCE_TTL_SECONDS = 90;
export const DISCONNECT_TTL_SECONDS = 60;
export const DISCONNECT_GRACE_MS = 5000;
export const INDEX_KEY = "lantern-chess:index";
export const MAX_LOBBY_ROOMS = 24;

const INDEX_TTL_SECONDS = 24 * 60 * 60;
const INDEX_LIMIT = 60;

export function normalizeRoomCode(value) {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return ROOM_PATTERN.test(code) ? code : null;
}

export function roomKey(code) {
  return `lantern-chess:room:${code}`;
}

export function presenceKey(code, color) {
  return `${roomKey(code)}:presence:${color}`;
}

export function disconnectKey(code, color) {
  return `${roomKey(code)}:disconnected:${color}`;
}

export function newToken() {
  return randomBytes(32).toString("base64url");
}

export function sanitizeName(value) {
  if (typeof value !== "string") return "Guest";
  const cleaned = value.replace(/\s+/g, " ").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 20);
  return cleaned || "Guest";
}

export function newRoom() {
  const now = Date.now();
  return {
    players: {},
    moves: [],
    lastMove: null,
    rematchVotes: [],
    drawOffer: null,
    endState: null,
    version: 0,
    createdAt: now,
    updatedAt: now,
  };
}

function touch(room) {
  room.version = (room.version || 0) + 1;
  room.updatedAt = Date.now();
}

export function replay(room) {
  const game = new Chess();
  for (const uci of room.moves || []) {
    const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
    if (!match) throw new Error("Stored game data is invalid.");
    game.move({ from: match[1], to: match[2], promotion: match[3] });
  }
  return game;
}

export function colorForToken(room, token) {
  if (typeof token !== "string" || !token || token.length > 100) return null;
  for (const color of ["white", "black"]) {
    const savedToken = room.players?.[color]?.token;
    if (savedToken && savedToken === token) return color;
  }
  return null;
}

function describeGame(game) {
  if (game.isCheckmate()) {
    return {
      status: `${game.turn() === "w" ? "Black" : "White"} wins by checkmate`,
      result: game.turn() === "w" ? "0-1" : "1-0",
    };
  }
  if (game.isStalemate()) return { status: "Draw by stalemate", result: "1/2-1/2" };
  if (game.isInsufficientMaterial()) return { status: "Draw by insufficient material", result: "1/2-1/2" };
  if (game.isThreefoldRepetition()) return { status: "Draw by repetition", result: "1/2-1/2" };
  if (game.isDrawByFiftyMoves()) return { status: "Draw by the fifty-move rule", result: "1/2-1/2" };
  if (game.isDraw()) return { status: "Draw", result: "1/2-1/2" };

  const turn = game.turn() === "w" ? "White" : "Black";
  return {
    status: game.inCheck() ? `${turn} is in check` : `${turn} to move`,
    result: null,
  };
}

function findKing(game) {
  const [square] = game.findPiece({ type: "k", color: game.turn() });
  return square || null;
}

export function stateFor(room, token) {
  const game = replay(room);
  const color = colorForToken(room, token);
  const ended = room.endState || null;
  const gameOver = Boolean(ended) || game.isGameOver();
  const details = ended
    ? { status: ended.status, result: ended.result }
    : describeGame(game);
  const legalMoves = !ended && color && color === (game.turn() === "w" ? "white" : "black") && !gameOver
    ? game.moves({ verbose: true }).map((move) => `${move.from}${move.to}${move.promotion || ""}`)
    : [];

  return {
    fen: game.fen(),
    turn: game.turn() === "w" ? "white" : "black",
    color,
    players: {
      white: room.players?.white?.name || null,
      black: room.players?.black?.name || null,
    },
    legal_moves: legalMoves,
    move_history: game.history(),
    last_move: room.lastMove || null,
    check: !gameOver && game.inCheck() ? findKing(game) : null,
    status: details.status,
    game_over: gameOver,
    result: details.result,
    rematch_votes: (room.rematchVotes || []).length,
    rematch_voted: Boolean(color) && (room.rematchVotes || []).includes(token),
    draw_offer: room.drawOffer ? { by: room.drawOffer.by, at: room.drawOffer.at } : null,
    version: room.version || 0,
    updated_at: room.updatedAt || 0,
  };
}

function summarizeRoom(room, code) {
  const game = replay(room);
  const ended = room.endState || null;
  const gameOver = Boolean(ended) || game.isGameOver();
  const details = ended
    ? { status: ended.status, result: ended.result }
    : describeGame(game);
  const players = {
    white: room.players?.white?.name || null,
    black: room.players?.black?.name || null,
  };
  const bothSeated = Boolean(players.white && players.black);
  return {
    room: code,
    players,
    open_seats: ["white", "black"].filter((side) => !players[side]),
    moves: (room.moves || []).length,
    turn: game.turn() === "w" ? "white" : "black",
    status: bothSeated ? details.status : "Waiting for an opponent",
    result: details.result,
    game_over: gameOver,
    updated_at: room.updatedAt || room.createdAt || 0,
    created_at: room.createdAt || 0,
  };
}

export function isRoomFinished(room, game) {
  return Boolean(room.endState) || game.isGameOver();
}

export async function withRoomLock(redis, code, callback) {
  const key = `${roomKey(code)}:lock`;
  const lockToken = randomUUID();
  const deadline = Date.now() + 2500;

  while (Date.now() < deadline) {
    const acquired = await redis.set(key, lockToken, { nx: true, ex: LOCK_TTL_SECONDS });
    if (acquired === "OK") {
      try {
        return await callback();
      } finally {
        await redis
          .eval(
            'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end',
            [key],
            [lockToken]
          )
          .catch(() => {});
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 40 + Math.random() * 40));
  }

  const error = new Error("This room is busy. Please try again in a moment.");
  error.statusCode = 503;
  throw error;
}

export async function loadRoom(redis, code, create = false) {
  const saved = await redis.get(roomKey(code));
  if (!saved && !create) return null;
  return saved || newRoom();
}

export async function saveRoom(redis, code, room) {
  room.updatedAt = Date.now();
  await redis.set(roomKey(code), room, { ex: ROOM_TTL_SECONDS });
}

export async function touchIndex(redis, code, updatedAt = Date.now()) {
  try {
    await redis.zadd(INDEX_KEY, { score: updatedAt, member: code });
    await redis.expire(INDEX_KEY, INDEX_TTL_SECONDS);
  } catch {
    // The lobby index is a convenience; never fail a move because of it.
  }
}

export async function listRooms(redis) {
  const codes = await redis.zrange(INDEX_KEY, 0, INDEX_LIMIT - 1, { rev: true });
  if (!Array.isArray(codes) || !codes.length) return [];

  // One MGET for the whole lobby keeps this cheap on Upstash's REST API.
  const saved = await redis.mget(codes.map(roomKey));
  const loaded = codes.map((code, index) => ({
    code,
    room: Array.isArray(saved) ? saved[index] || null : null,
  }));

  const stale = loaded.filter((item) => !item.room).map((item) => item.code);
  if (stale.length) await redis.zrem(INDEX_KEY, ...stale).catch(() => {});

  const now = Date.now();
  const oldest = now - ROOM_TTL_SECONDS * 1000;
  const idleCutoff = now - 30 * 60 * 1000;
  return loaded
    .filter((item) => {
      if (!item.room) return false;
      const updatedAt = item.room.updatedAt || item.room.createdAt || 0;
      if (updatedAt <= oldest) return false;
      // Hide tables that were opened and then abandoned without a single move.
      if (!(item.room.moves || []).length && updatedAt < idleCutoff) return false;
      return true;
    })
    .map((item) => {
      try {
        return summarizeRoom(item.room, item.code);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.updated_at - a.updated_at)
    .slice(0, MAX_LOBBY_ROOMS);
}

export function markRoomChanged(room) {
  touch(room);
}

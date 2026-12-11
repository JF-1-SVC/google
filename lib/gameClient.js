export const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const RECENT_KEY = "lantern-chess:recent";
const NAME_KEY = "lantern-chess:name";
const MAX_RECENT = 6;

export function parseFen(fen) {
  const board = {};
  const rows = String(fen || START_FEN).split(" ")[0].split("/");
  rows.forEach((row, rowIndex) => {
    let file = 0;
    for (const character of row) {
      if (/\d/.test(character)) file += Number(character);
      else {
        board[`${String.fromCharCode(97 + file)}${8 - rowIndex}`] = character;
        file += 1;
      }
    }
  });
  return board;
}

export function createRoomCode() {
  let code = "";
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(6);
    window.crypto.getRandomValues(bytes);
    for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  } else {
    for (let index = 0; index < 6; index += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  }
  return code;
}

const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export function materialBalance(fen) {
  const board = parseFen(fen);
  let white = 0;
  let black = 0;
  for (const piece of Object.values(board)) {
    const value = PIECE_VALUES[piece.toLowerCase()] || 0;
    if (piece === piece.toUpperCase()) white += value;
    else black += value;
  }
  return { white, black, diff: white - black };
}

export async function postGame(payload) {
  const response = await fetch("/api/game", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const error = new Error(data?.error || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

/**
 * Best-effort POST that survives a page unload. Used for tab close/navigation
 * and for the explicit Leave button.
 */
export function postGameBeacon(payload) {
  if (typeof window === "undefined") return;
  const body = JSON.stringify(payload);
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/game", blob)) return;
    }
    fetch("/api/game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Leaving is best-effort; the presence timeout is the fallback.
  }
}

export function readStoredToken(code) {
  if (typeof window === "undefined" || !code) return "";
  try {
    return window.localStorage.getItem(`lantern-chess:${code}`) || "";
  } catch {
    return "";
  }
}

export function storeToken(code, token) {
  if (typeof window === "undefined" || !code || !token) return;
  try {
    window.localStorage.setItem(`lantern-chess:${code}`, token);
  } catch {
    // Private browsing can throw; the session still works until refresh.
  }
}

export function readPlayerName() {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(NAME_KEY) || "";
  } catch {
    return "";
  }
}

export function storePlayerName(name) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(NAME_KEY, name);
  } catch {
    // Ignore storage failures.
  }
}

export function loadRecentRooms() {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry.room === "string")
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function rememberRoom(entry) {
  if (typeof window === "undefined" || !entry?.room) return;
  try {
    const existing = loadRecentRooms().filter((item) => item.room !== entry.room);
    const next = [{ ...entry, at: Date.now() }, ...existing].slice(0, MAX_RECENT);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    return next;
  } catch {
    return undefined;
  }
}

export function forgetRoom(code) {
  if (typeof window === "undefined" || !code) return;
  try {
    const next = loadRecentRooms().filter((item) => item.room !== code);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    return next;
  } catch {
    return undefined;
  }
}

export function timeAgo(timestamp) {
  if (!timestamp) return "";
  const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (seconds < 15) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return "today";
}

export async function copyText(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand("copy");
  document.body.removeChild(area);
  if (!copied) throw new Error("Copy was blocked by the browser.");
}

export function origin() {
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

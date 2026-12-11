import { useEffect, useMemo, useRef, useState } from "react";
import Piece from "./Piece";
import { parseFen } from "../lib/gameClient";
import styles from "../styles/chess.module.css";

const FILES = "abcdefgh";
const PIECE_NAMES = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };

function displaySquare(square, flipped) {
  if (!square) return null;
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]);
  return {
    column: flipped ? 7 - file : file,
    row: flipped ? rank - 1 : 8 - rank,
  };
}

function squareAt(column, row, flipped) {
  const file = flipped ? 7 - column : column;
  const rank = flipped ? row + 1 : 8 - row;
  return `${FILES[file]}${rank}`;
}

function originOffset(from, to, flipped) {
  const fromFile = FILES.indexOf(from[0]);
  const toFile = FILES.indexOf(to[0]);
  const fromRank = Number(from[1]);
  const toRank = Number(to[1]);
  let x = fromFile - toFile;
  let y = toRank - fromRank;
  if (flipped) {
    x = -x;
    y = -y;
  }
  return { x, y };
}

export default function Board({
  fen,
  orientation = "white",
  viewerColor = null,
  turn,
  legalMoves = [],
  selected = null,
  onSquareClick,
  onClear,
  lastMove = null,
  premove = null,
  gameOver = false,
  check = null,
}) {
  const board = useMemo(() => parseFen(fen), [fen]);
  const flipped = orientation === "black";
  const boardRef = useRef(null);
  const [cursor, setCursor] = useState(() => (flipped ? "e7" : "e2"));
  const focusOnCursor = useRef(false);
  const canInteract = Boolean(viewerColor) && !gameOver;

  useEffect(() => {
    if (!focusOnCursor.current) return;
    focusOnCursor.current = false;
    const node = boardRef.current?.querySelector(`[data-square="${cursor}"]`);
    if (node && document.activeElement !== node) node.focus({ preventScroll: true });
  }, [cursor]);

  const destinations = useMemo(() => {
    if (!selected || turn !== viewerColor) return new Map();
    const map = new Map();
    for (const move of legalMoves) {
      if (move.slice(0, 2) === selected) map.set(move.slice(2, 4), move.length === 5);
    }
    return map;
  }, [legalMoves, selected, turn, viewerColor]);

  const animated = useMemo(() => {
    if (!lastMove || lastMove.length < 4) return {};
    const from = lastMove.slice(0, 2);
    const to = lastMove.slice(2, 4);
    const result = { [to]: originOffset(from, to, flipped) };
    const piece = board[to];
    if (piece && piece.toLowerCase() === "k" && Math.abs(FILES.indexOf(to[0]) - FILES.indexOf(from[0])) === 2) {
      const rank = to[1];
      if (to[0] === "g") result[`f${rank}`] = originOffset(`h${rank}`, `f${rank}`, flipped);
      if (to[0] === "c") result[`d${rank}`] = originOffset(`a${rank}`, `d${rank}`, flipped);
    }
    return result;
  }, [board, flipped, lastMove]);

  function moveCursor(event) {
    const deltas = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    const current = displaySquare(cursor, flipped);
    if (!current) return;
    const column = Math.min(7, Math.max(0, current.column + delta[0]));
    const row = Math.min(7, Math.max(0, current.row + delta[1]));
    focusOnCursor.current = true;
    setCursor(squareAt(column, row, flipped));
  }

  const squares = [];
  const premovePiece = premove ? board[premove.from] : null;
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      const square = squareAt(column, row, flipped);
      const piece = board[square];
      const isLight = (column + row) % 2 === 0;
      const target = destinations.get(square);
      const isLastFrom = lastMove && lastMove.slice(0, 2) === square;
      const isLastTo = lastMove && lastMove.slice(2, 4) === square;
      const isPremoveFrom = premove?.from === square;
      const isPremoveTo = premove?.to === square;
      const animation = animated[square];
      const classes = [styles.square, isLight ? styles.light : styles.dark];

      if (selected === square) classes.push(styles.selected);
      if (isLastFrom) classes.push(styles.lastFrom);
      if (isLastTo) classes.push(styles.lastTo);
      if (isPremoveFrom) classes.push(styles.premoveFrom);
      if (isPremoveTo) classes.push(styles.premoveTo);
      if (target !== undefined) classes.push(piece ? styles.captureTarget : styles.target);
      if (check === square) classes.push(styles.inCheck);

      const labelParts = [
        square,
        piece
          ? `${piece === piece.toUpperCase() ? "white" : "black"} ${PIECE_NAMES[piece.toLowerCase()]}`
          : "empty",
      ];
      if (selected === square) labelParts.push("selected");
      if (target !== undefined) labelParts.push(piece ? "legal capture" : "legal move");
      if (isPremoveFrom) labelParts.push("premove from");
      if (isPremoveTo) labelParts.push("premove to");
      const label = labelParts.join(", ");

      squares.push(
        <button
          aria-label={label}
          className={classes.join(" ")}
          data-square={square}
          disabled={!canInteract}
          key={square}
          onClick={() => {
            setCursor(square);
            onSquareClick?.(square);
          }}
          onFocus={() => setCursor(square)}
          onKeyDown={moveCursor}
          tabIndex={cursor === square ? 0 : -1}
          type="button"
        >
          {piece && (
            <span
              className={`${styles.pieceWrap} ${animation ? styles.moved : ""} ${isPremoveFrom ? styles.pieceLifted : ""}`}
              key={`${square}:${animation ? lastMove : ""}`}
              style={animation ? { "--gx": `${animation.x * 100}%`, "--gy": `${animation.y * 100}%` } : undefined}
            >
              <Piece color={piece === piece.toUpperCase() ? "w" : "b"} type={piece.toLowerCase()} />
            </span>
          )}
          {isPremoveTo && premovePiece && (
            <span className={`${styles.pieceWrap} ${styles.premoveGhost}`}>
              <Piece color={premovePiece === premovePiece.toUpperCase() ? "w" : "b"} type={premovePiece.toLowerCase()} />
            </span>
          )}
          {column === 0 && <span className={styles.rankLabel}>{square[1]}</span>}
          {row === 7 && <span className={styles.fileLabel}>{square[0]}</span>}
        </button>
      );
    }
  }

  return (
    <div
      aria-label="Chess board"
      className={styles.board}
      onContextMenu={(event) => {
        event.preventDefault();
        onClear?.();
      }}
      ref={boardRef}
      role="group"
    >
      {squares}
    </div>
  );
}

import Head from "next/head";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Board from "../components/Board";
import GamePanel from "../components/GamePanel";
import Lobby from "../components/Lobby";
import {
  copyText,
  createRoomCode,
  loadRecentRooms,
  materialBalance,
  origin,
  parseFen,
  postGame,
  postGameBeacon,
  readPlayerName,
  readStoredToken,
  rememberRoom,
  START_FEN,
  storePlayerName,
  storeToken,
} from "../lib/gameClient";
import { playSound } from "../lib/sound";
import { applyTheme, documentTheme, THEME_COLORS } from "../lib/theme";
import styles from "../styles/chess.module.css";

const SOUND_KEY = "lantern-chess:sound";

function LanternMark({ className = "" }) {
  return (
    <svg aria-hidden="true" className={`${styles.lantern} ${className}`} focusable="false" viewBox="0 0 24 32">
      <path className={styles.lanternLine} d="M12 1.5v3.2" />
      <path className={styles.lanternLine} d="M7.2 4.7h9.6" />
      <path className={styles.lanternLine} d="M8.6 7.4 6.8 12v11.4l2.2 4.4h6l2.2-4.4V12l-1.8-4.6z" />
      <path className={styles.lanternLine} d="M8.4 24.2h7.2" />
      <path className={styles.lanternFlame} d="M12 12.6c2.1 2.3 2.1 6 0 8.2-2.1-2.2-2.1-5.9 0-8.2z" />
    </svg>
  );
}

function PlayerRow({ side, name, isTurn, isYou, advantage }) {
  return (
    <div className={`${styles.playerRow} ${isTurn ? styles.playerActive : ""}`}>
      <span
        className={`${styles.avatar} ${side === "white" ? styles.avatarWhite : styles.avatarBlack} ${name ? "" : styles.avatarOpen}`}
        aria-hidden="true"
      >
        {name ? name.trim().charAt(0).toUpperCase() : "·"}
      </span>
      <span className={styles.playerText}>
        <span className={styles.playerName}>
          {name || "Open seat"}
          {isYou && <em className={styles.youTag}>you</em>}
          {isTurn && (
            <span className={styles.turnPip}>
              <span className={styles.srOnly}>To move</span>
            </span>
          )}
        </span>
        <span className={styles.playerMeta}>
          {side === "white" ? "White" : "Black"}
          {advantage > 0 ? ` · +${advantage}` : ""}
        </span>
      </span>
    </div>
  );
}

export default function Home() {
  const router = useRouter();

  const [session, setSession] = useState(null);
  const [state, setState] = useState(null);
  const [selected, setSelected] = useState(null);
  const [premove, setPremove] = useState(null);
  const [promotion, setPromotion] = useState("q");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [lobbyRooms, setLobbyRooms] = useState(null);
  const [lobbyError, setLobbyError] = useState("");
  const [recent, setRecent] = useState([]);
  const [lobbyName, setLobbyName] = useState("");
  const [orientation, setOrientation] = useState("white");
  const [theme, setTheme] = useState("light");
  const [soundOn, setSoundOn] = useState(true);
  const [copied, setCopied] = useState(false);
  const [roomClosed, setRoomClosed] = useState(false);
  const [opening, setOpening] = useState(false);

  const sessionRef = useRef(null);
  const stateRef = useRef(null);
  const premoveRef = useRef(null);
  const soundRef = useRef(true);
  const sendingRef = useRef(false);
  const autoJoinRef = useRef("");
  const departingRef = useRef(false);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    premoveRef.current = premove;
  }, [premove]);
  useEffect(() => {
    soundRef.current = soundOn;
  }, [soundOn]);

  useEffect(() => {
    // Browser-only preferences are hydrated after mount so the server HTML stays stable.
    /* eslint-disable react-hooks/set-state-in-effect */
    setRecent(loadRecentRooms());
    setLobbyName(readPlayerName());
    setTheme(documentTheme());
    try {
      if (window.localStorage.getItem(SOUND_KEY) === "off") setSoundOn(false);
    } catch {
      // Storage can be unavailable in private mode.
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", THEME_COLORS[theme]);
  }, [theme]);

  const acceptState = useCallback((next) => {
    if (!next) return false;
    const previous = stateRef.current;
    if (previous && next.version < previous.version) return false;

    if (previous && next.version !== previous.version) {
      if (previous.game_over && !next.game_over) {
        playSound("start", soundRef.current);
        setMessage("");
      } else if (!previous.game_over && next.game_over) {
        playSound("end", soundRef.current);
      } else if (next.last_move && next.last_move !== previous.last_move) {
        const san = next.move_history?.[next.move_history.length - 1] || "";
        if (next.check && !previous.check) playSound("check", soundRef.current);
        else if (san.includes("x")) playSound("capture", soundRef.current);
        else playSound("move", soundRef.current);
      }
    }

    stateRef.current = next;
    setState(next);
    return true;
  }, []);

  const sendMove = useCallback(
    async (move, fromPremove = false) => {
      const current = sessionRef.current;
      if (!current || sendingRef.current) return;
      sendingRef.current = true;
      setBusy(true);
      try {
        const data = await postGame({ action: "move", room: current.room, token: current.token, move });
        if (data.state) acceptState(data.state);
        setMessage("");
      } catch (error) {
        setMessage(error.message);
      } finally {
        sendingRef.current = false;
        setBusy(false);
        if (fromPremove) setPremove(null);
      }
    },
    [acceptState]
  );

  const sendAction = useCallback(
    async (action, payload = {}) => {
      const current = sessionRef.current;
      if (!current) return null;
      setBusy(true);
      try {
        const data = await postGame({
          action,
          room: current.room,
          token: current.token,
          ...payload,
        });
        if (data.state) acceptState(data.state);
        return data;
      } catch (error) {
        setMessage(error.message);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [acceptState]
  );

  const resignGame = useCallback(async () => {
    const data = await sendAction("resign");
    if (data) setMessage("");
  }, [sendAction]);

  const offerDraw = useCallback(async () => {
    const data = await sendAction("offer_draw");
    if (data) setMessage("");
  }, [sendAction]);

  const respondDraw = useCallback(
    async (accept) => {
      const data = await sendAction("respond_draw", { accept });
      if (data) setMessage(accept ? "" : "Draw offer declined.");
    },
    [sendAction]
  );

  const cancelDraw = useCallback(async () => {
    const data = await sendAction("cancel_draw");
    if (data) setMessage("Draw offer withdrawn.");
  }, [sendAction]);

  const maybeRunPremove = useCallback(
    (next) => {
      const queued = premoveRef.current;
      const current = sessionRef.current;
      if (!queued || !current?.color || !next) return;
      if (next.game_over) {
        setPremove(null);
        return;
      }
      if (next.turn !== current.color || sendingRef.current) return;

      const matches = (next.legal_moves || []).filter(
        (move) => move.slice(0, 2) === queued.from && move.slice(2, 4) === queued.to
      );
      if (!matches.length) {
        setPremove(null);
        setMessage("That premove was no longer legal, so it was cancelled.");
        return;
      }

      const chosen = matches.find((move) => move.length === 5 && move[4] === queued.promotion) || matches[0];
      sendMove(chosen, true);
    },
    [sendMove]
  );

  const fetchLobby = useCallback(async () => {
    try {
      const data = await postGame({ action: "lobby" });
      setLobbyRooms(Array.isArray(data.rooms) ? data.rooms : []);
      setLobbyError("");
    } catch (error) {
      setLobbyError(error.message);
      setLobbyRooms((current) => current ?? []);
    }
  }, []);

  const joinRoom = useCallback(async ({ code: rawCode, name: rawName, mode: rawMode, token: explicitToken }) => {
    const mode = rawMode === "watch" ? "watch" : "play";
    const code = (rawCode || "").trim().toUpperCase() || (mode === "play" ? createRoomCode() : "");
    if (!code) {
      setMessage("Enter a room code to watch a table.");
      return;
    }

    setBusy(true);
    setMessage("");
    setRoomClosed(false);
    const name = (rawName || "").trim().slice(0, 20) || "Guest";

    try {
      const data = await postGame({
        action: "join",
        room: code,
        name,
        token: explicitToken ?? readStoredToken(code),
        mode,
      });

      const nextSession = {
        room: code,
        token: data.token,
        color: data.color || null,
        mode: data.mode || "watch",
        name,
      };

      if (data.seated) {
        storeToken(code, data.token);
        storePlayerName(name);
        setLobbyName(name);
      }

      sessionRef.current = nextSession;
      stateRef.current = data.state;
      departingRef.current = false;
      setSession(nextSession);
      setState(data.state);
      setSelected(null);
      setPremove(null);
      setOrientation(data.color === "black" ? "black" : "white");
      setMessage(
        mode === "play" && data.mode === "watch"
          ? "Both seats are already taken, so you are watching this table."
          : ""
      );

      const nextRecent = rememberRoom({
        room: code,
        mode: nextSession.mode,
        color: nextSession.color,
        name,
      });
      if (nextRecent) setRecent(nextRecent);

      window.history.replaceState(
        null,
        "",
        `/?room=${encodeURIComponent(code)}${nextSession.mode === "watch" ? "&watch=1" : ""}`
      );
      playSound("start", soundRef.current);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }, []);

  const leaveRoom = useCallback(() => {
    const current = sessionRef.current;
    if (current?.color) {
      departingRef.current = true;
      // Use beacons so the requests survive the page changing state/navigating.
      // The disconnect is a fallback if the explicit leave request loses a race.
      postGameBeacon({ action: "leave", room: current.room, token: current.token });
      postGameBeacon({ action: "disconnect", room: current.room, token: current.token });
    }
    sessionRef.current = null;
    stateRef.current = null;
    setSession(null);
    setState(null);
    setSelected(null);
    setPremove(null);
    setMessage("");
    setCopied(false);
    setRoomClosed(false);
    window.history.replaceState(null, "", "/");
  }, []);

  const copyInvite = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    try {
      await copyText(`${origin()}/?room=${encodeURIComponent(current.room)}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      setMessage(error.message);
    }
  }, []);

  const requestRematch = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    setBusy(true);
    try {
      const data = await postGame({ action: "rematch", room: current.room, token: current.token });
      if (data.state) acceptState(data.state);
      setMessage("");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }, [acceptState]);

  const takeSeat = useCallback(() => {
    const current = sessionRef.current;
    if (!current) return;
    joinRoom({ code: current.room, name: current.name, mode: "play" });
  }, [joinRoom]);

  const handleSquareClick = useCallback(
    (square) => {
      const currentState = stateRef.current;
      const currentSession = sessionRef.current;
      if (!currentState || !currentSession?.color || currentState.game_over) return;

      const board = parseFen(currentState.fen);
      const piece = board[square];
      const myTurn = currentState.turn === currentSession.color;
      const isOwn =
        Boolean(piece) &&
        (currentSession.color === "white" ? piece === piece.toUpperCase() : piece === piece.toLowerCase());
      const legalMoves = currentState.legal_moves || [];

      if (myTurn) {
        if (premoveRef.current) setPremove(null);
        if (selected) {
          const matches = legalMoves.filter(
            (move) => move.slice(0, 2) === selected && move.slice(2, 4) === square
          );
          if (matches.length) {
            const chosen = matches.find((move) => move.length === 5 && move[4] === promotion) || matches[0];
            setSelected(null);
            sendMove(chosen);
            return;
          }
        }
        setSelected(isOwn && legalMoves.some((move) => move.slice(0, 2) === square) ? square : null);
        return;
      }

      const queued = premoveRef.current;
      if (queued && (square === queued.from || square === queued.to)) {
        setPremove(null);
        setSelected(null);
        return;
      }

      if (isOwn) {
        if (selected === square) {
          setSelected(null);
          setPremove(null);
          return;
        }
        setSelected(square);
        setPremove(null);
        return;
      }

      if (selected && board[selected]) {
        const originPiece = board[selected];
        const ownOrigin =
          currentSession.color === "white"
            ? originPiece === originPiece.toUpperCase()
            : originPiece === originPiece.toLowerCase();
        if (ownOrigin) {
          setPremove({ from: selected, to: square, promotion });
          setSelected(null);
        }
      }
    },
    [promotion, selected, sendMove]
  );

  useEffect(() => {
    if (!router.isReady || session) return;
    const code = typeof router.query.room === "string" ? router.query.room.trim().toUpperCase() : "";
    if (!code) return;
    const watching = router.query.watch === "1";
    const key = `${code}:${watching ? "watch" : "play"}`;
    if (autoJoinRef.current === key) return;
    autoJoinRef.current = key;
    setOpening(true);
    joinRoom({ code, name: readPlayerName() || "Guest", mode: watching ? "watch" : "play" }).finally(() =>
      setOpening(false)
    );
  }, [joinRoom, router.isReady, router.query.room, router.query.watch, session]);

  useEffect(() => {
    if (session) return undefined;
    // First load and the slow refresh of the lobby list are external data fetches.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchLobby();
    const timer = window.setInterval(fetchLobby, 12000);
    return () => window.clearInterval(timer);
  }, [fetchLobby, session]);

  const hasPremove = Boolean(premove);

  useEffect(() => {
    if (!session) return undefined;
    let stopped = false;
    let timer = null;
    let failures = 0;

    const tick = async () => {
      try {
        const data = await postGame({ action: "state", room: session.room, token: session.token });
        if (stopped) return;
        const wasFailing = failures >= 3;
        failures = 0;
        if (wasFailing) setMessage("");
        if (data.state && acceptState(data.state)) maybeRunPremove(data.state);
      } catch (error) {
        if (stopped) return;
        if (error.status === 404) {
          stopped = true;
          setRoomClosed(true);
          return;
        }
        failures += 1;
        if (failures >= 3) setMessage("Reconnecting to the table…");
      } finally {
        if (!stopped) {
          timer = window.setTimeout(tick, premoveRef.current ? 320 : 900);
        }
      }
    };

    tick();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [acceptState, hasPremove, maybeRunPremove, session]);

  useEffect(() => {
    if (!session?.color) return undefined;
    const handlePageHide = () => {
      if (departingRef.current) return;
      postGameBeacon({ action: "disconnect", room: session.room, token: session.token });
    };
    const handlePageShow = (event) => {
      if (!event.persisted) return;
      // Restored from the back/forward cache: re-establish presence and clear
      // the disconnect marker written by pagehide.
      postGame({
        action: "join",
        room: session.room,
        name: session.name,
        token: session.token,
      }).catch(() => {});
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [session]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setSelected(null);
        setPremove(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!state) {
      document.title = "Lantern Chess";
      return;
    }
    if (state.game_over) document.title = `${state.result} · Lantern Chess`;
    else if (state.color && state.turn === state.color) document.title = "Your move · Lantern Chess";
    else document.title = `${state.turn === "white" ? "White" : "Black"} to move · Lantern Chess`;
  }, [state]);

  const material = useMemo(() => materialBalance(state?.fen || START_FEN), [state?.fen]);
  const bottomSide = orientation;
  const topSide = orientation === "white" ? "black" : "white";

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    applyTheme(next);
    setTheme(next);
  }

  function playerProps(side) {
    const name = state?.players?.[side] || null;
    const advantage = side === "white" ? Math.max(0, material.diff) : Math.max(0, -material.diff);
    return {
      side,
      name,
      isTurn: Boolean(name && state && state.turn === side && !state.game_over),
      isYou: state?.color === side,
      advantage,
    };
  }

  const spectator = Boolean(session) && !state?.color;

  return (
    <>
      <Head>
        <title>Lantern Chess — a table for two</title>
        <meta
          content="A room-code chess table. Create a game, share the code, play together, or watch a game already in progress."
          name="description"
        />
        <meta content="width=device-width, initial-scale=1" name="viewport" />
        <meta content="#f2ecdf" name="theme-color" />
        <meta content="Lantern Chess — a table for two" property="og:title" />
        <meta
          content="Open a room, share the code, and play chess on any screen. No account needed; watch any game in progress."
          property="og:description"
        />
        <meta content="website" property="og:type" />
        <meta content="summary" name="twitter:card" />
      </Head>

      <div className={styles.page}>
        <header className={styles.topbar}>
          <button
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className={styles.themeToggle}
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            type="button"
          >
            <svg aria-hidden="true" className={styles.themeSun} focusable="false" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M19.1 4.9l-1.6 1.6M6.5 17.5l-1.6 1.6" />
            </svg>
            <svg aria-hidden="true" className={styles.themeMoon} focusable="false" viewBox="0 0 24 24">
              <path d="M20.4 14.6A8.6 8.6 0 0 1 9.4 3.6a8.6 8.6 0 1 0 11 11z" />
            </svg>
          </button>

          <button
            aria-label="Lantern Chess home"
            className={styles.brand}
            onClick={session ? leaveRoom : undefined}
            type="button"
          >
            <LanternMark />
            <span className={styles.brandName}>Lantern Chess</span>
          </button>

          <div className={styles.topbarRight}>
            {session ? (
              <>
                <button className={styles.codeChip} onClick={copyInvite} title="Copy the invite link" type="button">
                  <span>{session.room}</span>
                  <em>{copied ? "copied" : "copy"}</em>
                </button>
                <button className={styles.leaveButton} onClick={leaveRoom} type="button">
                  Leave
                </button>
              </>
            ) : (
              <span className={styles.topbarNote}>A table for two, or a chair to watch</span>
            )}
          </div>
        </header>

        <main className={styles.main}>
          {!session ? (
            opening ? (
              <div className={styles.opening}>
                <LanternMark />
                <p>Opening the table…</p>
              </div>
            ) : (
              <Lobby
                busy={busy}
                initialName={lobbyName}
                key={lobbyName}
                message={message}
                onJoin={joinRoom}
                onRefresh={fetchLobby}
                onResume={(entry) =>
                  joinRoom({ code: entry.room, name: entry.name || readPlayerName(), mode: entry.mode || "play" })
                }
                recent={recent}
                rooms={lobbyRooms}
                roomsError={lobbyError}
              />
            )
          ) : roomClosed ? (
            <div className={styles.closed}>
              <h1>That table has closed.</h1>
              <p>Rooms disappear after six quiet hours. Open a new one and send the code around.</p>
              <button className={styles.primaryButton} onClick={leaveRoom} type="button">
                Back to the lobby
              </button>
            </div>
          ) : (
            <div className={styles.gameLayout}>
              <section aria-label="Chess board and players" className={styles.boardColumn}>
                <div className={styles.boardStack}>
                  <PlayerRow {...playerProps(topSide)} />
                  <div className={styles.boardFrame}>
                    <Board
                      check={state?.check || null}
                      fen={state?.fen || START_FEN}
                      gameOver={Boolean(state?.game_over)}
                      lastMove={state?.last_move || null}
                      legalMoves={state?.legal_moves || []}
                      onClear={() => {
                        setSelected(null);
                        setPremove(null);
                      }}
                      onSquareClick={handleSquareClick}
                      orientation={orientation}
                      premove={premove}
                      selected={selected}
                      turn={state?.turn}
                      viewerColor={state?.color || null}
                    />
                  </div>
                  <PlayerRow {...playerProps(bottomSide)} />
                </div>
              </section>

              <GamePanel
                busy={busy}
                copied={copied}
                message={message}
                onCancelDraw={cancelDraw}
                onCancelPremove={() => setPremove(null)}
                onCopy={copyInvite}
                onFlip={() => setOrientation((current) => (current === "white" ? "black" : "white"))}
                onOfferDraw={offerDraw}
                onPromotionChange={setPromotion}
                onRematch={requestRematch}
                onResign={resignGame}
                onRespondDraw={respondDraw}
                onTakeSeat={takeSeat}
                onToggleSound={() => {
                  const next = !soundOn;
                  setSoundOn(next);
                  soundRef.current = next;
                  try {
                    window.localStorage.setItem(SOUND_KEY, next ? "on" : "off");
                  } catch {
                    // Ignore storage failures.
                  }
                  if (next) playSound("move", true);
                }}
                premove={spectator ? null : premove}
                promotion={promotion}
                room={session.room}
                soundOn={soundOn}
                spectator={spectator}
                state={state}
              />
            </div>
          )}
        </main>

        {!(session && !roomClosed) && (
          <footer className={styles.footer}>
            <span className={styles.footerBrand}>Lantern Chess</span>
            <span className={styles.footerNote}>No accounts, no clocks. Just the board.</span>
          </footer>
        )}
      </div>
    </>
  );
}

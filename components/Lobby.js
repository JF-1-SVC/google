import { useState } from "react";
import Board from "./Board";
import { timeAgo } from "../lib/gameClient";
import styles from "../styles/chess.module.css";

const OPERA_FEN = "1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17";

function initial(name) {
  return name ? name.trim().charAt(0).toUpperCase() : "·";
}

export default function Lobby({
  initialName = "",
  rooms = null,
  roomsError = "",
  busy = false,
  message = "",
  recent = [],
  onJoin,
  onRefresh,
  onResume,
}) {
  const [name, setName] = useState(initialName);
  const [code, setCode] = useState("");
  const [mode, setMode] = useState("play");

  function submit(event) {
    event.preventDefault();
    onJoin({ code: code.trim().toUpperCase(), name, mode });
  }

  return (
    <div className={styles.lobby}>
      <section className={styles.intro}>
        <h1 className={styles.headline}>
          Pull up
          <br />a chair.
        </h1>
        <p className={styles.lede}>
          A shared chess board, a room code, and nothing else to sign up for. Start a
          table, send the code, and play from whatever screen is nearest.
        </p>

        <form className={styles.entryForm} onSubmit={submit}>
          <div aria-label="Join to play or watch" className={styles.modeSwitch} role="radiogroup">
            <label className={styles.modeOption}>
              <input
                checked={mode === "play"}
                name="join-mode"
                onChange={() => setMode("play")}
                type="radio"
                value="play"
              />
              <span>Play</span>
            </label>
            <label className={styles.modeOption}>
              <input
                checked={mode === "watch"}
                name="join-mode"
                onChange={() => setMode("watch")}
                type="radio"
                value="watch"
              />
              <span>Watch</span>
            </label>
          </div>

          <div className={styles.formFields}>
            {mode === "play" && (
              <label className={styles.field}>
                <span>Your name</span>
                <input
                  autoComplete="nickname"
                  maxLength={20}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Guest"
                  value={name}
                />
              </label>
            )}
            <label className={styles.field}>
              <span>Room code</span>
              <input
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={20}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder={mode === "watch" ? "e.g. K7P2Q9" : "Leave blank to start one"}
                spellCheck={false}
                value={code}
              />
            </label>
          </div>

          <button className={styles.primaryButton} disabled={busy} type="submit">
            {busy
              ? "Opening…"
              : mode === "watch"
                ? "Watch this table"
                : code
                  ? "Take a seat"
                  : "Open a new table"}
            <span aria-hidden="true">→</span>
          </button>

          <p className={styles.formNote}>
            {mode === "play"
              ? "Leave the code blank and a fresh table opens for you. The first player takes White."
              : "Enter a code to watch a game already in progress. You will not take a seat."}
          </p>
          {message && (
            <p className={styles.formMessage} role="status">
              {message}
            </p>
          )}
        </form>

        {recent.length > 0 && (
          <div className={styles.recent}>
            <h2 className={styles.subheading}>Your recent tables</h2>
            <ul className={styles.recentList}>
              {recent.map((entry) => (
                <li key={entry.room}>
                  <button onClick={() => onResume(entry)} type="button">
                    <strong>{entry.room}</strong>
                    <span>
                      {entry.mode === "watch"
                        ? "watching"
                        : entry.color
                          ? `${entry.color} · ${entry.name || "Guest"}`
                          : "played"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <aside className={styles.live}>
        <div className={styles.liveHead}>
          <h2 className={styles.subheading}>Live tables</h2>
          <button className={styles.textButton} onClick={onRefresh} type="button">
            Refresh
          </button>
        </div>

        {rooms === null && !roomsError && <p className={styles.liveEmpty}>Looking for open tables…</p>}
        {roomsError && <p className={styles.liveEmpty}>{roomsError}</p>}
        {rooms && rooms.length === 0 && !roomsError && (
          <p className={styles.liveEmpty}>
            Nobody is playing right now. Open a table and send the code to a friend.
          </p>
        )}

        {rooms && rooms.length > 0 && (
          <ol className={styles.liveList}>
            {rooms.map((room) => {
              const seatOpen = room.open_seats?.length > 0;
              const white = room.players?.white;
              const black = room.players?.black;
              return (
                <li key={room.room}>
                  <button
                    className={styles.liveRow}
                    onClick={() => onJoin({ code: room.room, name, mode: seatOpen ? "play" : "watch" })}
                    type="button"
                  >
                    <span className={styles.liveAvatars} aria-hidden="true">
                      <span className={styles.liveAvatar}>{initial(white)}</span>
                      <span className={`${styles.liveAvatar} ${styles.liveAvatarDark}`}>{initial(black)}</span>
                    </span>
                    <span className={styles.liveBody}>
                      <strong>
                        {white || "Open seat"} <em>vs</em> {black || "Open seat"}
                      </strong>
                      <small>
                        {room.status} · {(room.moves || 0) === 1 ? "1 move" : `${room.moves || 0} moves`} ·{" "}
                        {timeAgo(room.updated_at)}
                      </small>
                    </span>
                    <span className={styles.liveAction}>{seatOpen ? "Sit" : "Watch"} →</span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}

        <p className={styles.liveNote}>
          Everyone with a room code can watch. Tables close after six quiet hours.
        </p>

        <div className={styles.study}>
          <div aria-hidden="true" className={styles.studyBoard}>
            <div className={styles.studyFrame}>
              <Board
                check="e8"
                fen={OPERA_FEN}
                gameOver
                orientation="white"
                turn="black"
                viewerColor={null}
              />
            </div>
          </div>
          <p className={styles.studyCaption}>
            <strong>The Opera Game, Paris 1858.</strong> Morphy gives up his queen and mates with
            17.Rd8#.
          </p>
        </div>
      </aside>
    </div>
  );
}

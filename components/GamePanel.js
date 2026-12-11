import { useEffect, useRef, useState } from "react";
import styles from "../styles/chess.module.css";

function resultLine(state) {
  if (state.game_over) return `Result ${state.result}`;
  if (!state.players.white || !state.players.black) {
    return state.color
      ? "Share the room code to invite someone to the other seat."
      : "The game begins when both seats are taken.";
  }
  if (state.color) return `You are ${state.color === "white" ? "White" : "Black"}.`;
  return "Watching live. Moves appear as they are played.";
}

export default function GamePanel({
  state,
  room,
  spectator,
  onFlip,
  soundOn,
  onToggleSound,
  onCopy,
  copied,
  onRematch,
  onCancelPremove,
  onTakeSeat,
  onResign,
  onOfferDraw,
  onRespondDraw,
  onCancelDraw,
  premove,
  promotion,
  onPromotionChange,
  busy,
  message,
}) {
  const listRef = useRef(null);
  const [confirmingResign, setConfirmingResign] = useState(false);
  const history = state?.move_history || [];
  const openSeat = state && (!state.players.white || !state.players.black);
  const heading = openSeat && !state?.game_over ? "Waiting for an opponent" : state?.status;
  const drawOffer = state?.draw_offer || null;
  const offerFromOpponent = Boolean(
    drawOffer && !spectator && state?.color && drawOffer.by !== state.color
  );

  useEffect(() => {
    const node = listRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [history.length]);

  useEffect(() => {
    if (!state?.game_over) return;
    // The confirmation belongs to the active game; clear it when the game ends.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setConfirmingResign(false);
  }, [state?.game_over]);

  if (!state) return null;

  return (
    <aside className={styles.gameAside}>
      <section className={styles.statusCard}>
        <div className={styles.statusTop}>
          <p className={styles.roomLine}>
            Table <strong>{room}</strong>
          </p>
          {spectator ? (
            <span className={styles.watchPill}>
              <span className={styles.watchDot} aria-hidden="true" />
              Watching
            </span>
          ) : (
            <span className={styles.seatPill}>{state.color === "black" ? "Black" : "White"}</span>
          )}
        </div>

        <h2 aria-atomic="true" aria-live="polite" className={styles.statusTitle}>
          {heading}
        </h2>
        <p className={styles.statusSub}>{resultLine(state)}</p>

        {spectator && drawOffer && (
          <p className={styles.offerNote}>A draw offer is on the table.</p>
        )}

        {!spectator && !state.game_over && !openSeat && (
          <div className={styles.gameActions}>
            {confirmingResign ? (
              <div aria-live="assertive" className={styles.resignConfirm} role="alert">
                <p>Resign this game? Your opponent will be awarded the win.</p>
                <div className={styles.actionRow}>
                  <button
                    className={styles.confirmResignButton}
                    disabled={busy}
                    onClick={() => {
                      setConfirmingResign(false);
                      onResign();
                    }}
                    type="button"
                  >
                    Yes, resign
                  </button>
                  <button disabled={busy} onClick={() => setConfirmingResign(false)} type="button">
                    Keep playing
                  </button>
                </div>
              </div>
            ) : drawOffer ? (
              <div className={styles.drawOfferBox}>
                {offerFromOpponent ? (
                  <>
                    <p>
                      <strong>{state.players?.[drawOffer.by] || "Your opponent"}</strong> offers a draw.
                    </p>
                    <div className={styles.actionRow}>
                      <button
                        className={styles.acceptButton}
                        disabled={busy}
                        onClick={() => onRespondDraw(true)}
                        type="button"
                      >
                        Accept draw
                      </button>
                      <button disabled={busy} onClick={() => onRespondDraw(false)} type="button">
                        Decline
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p>Draw offered. Waiting for your opponent.</p>
                    <div className={styles.actionRow}>
                      <button disabled={busy} onClick={onCancelDraw} type="button">
                        Withdraw offer
                      </button>
                      <button
                        className={styles.resignButton}
                        disabled={busy}
                        onClick={() => setConfirmingResign(true)}
                        type="button"
                      >
                        Resign
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className={styles.actionRow}>
                <button disabled={busy} onClick={onOfferDraw} type="button">
                  Offer draw
                </button>
                <button
                  className={styles.resignButton}
                  disabled={busy}
                  onClick={() => setConfirmingResign(true)}
                  type="button"
                >
                  Resign
                </button>
              </div>
            )}
          </div>
        )}

        {(message || state.game_over) && (
          <div className={styles.statusFoot}>
            {message && (
              <p className={styles.statusMessage} role="status">
                {message}
              </p>
            )}
            {state.game_over && !spectator && (
              <button className={styles.rematchButton} disabled={busy || state.rematch_voted} onClick={onRematch} type="button">
                {state.rematch_voted
                  ? `Waiting for your opponent · ${state.rematch_votes}/2`
                  : state.rematch_votes > 0
                    ? `Accept rematch · ${state.rematch_votes}/2`
                    : "Request a rematch"}
              </button>
            )}
            {state.game_over && spectator && (
              <p className={styles.statusHint}>The two players can start a rematch from their seats.</p>
            )}
          </div>
        )}

        {spectator && openSeat && (
          <button className={styles.secondaryButton} onClick={onTakeSeat} type="button">
            Take the open seat
          </button>
        )}
      </section>

      {premove && (
        <div className={styles.premoveBanner}>
          <span>
            <strong>Premove set</strong> {premove.from}–{premove.to}. It plays the moment it is your turn.
          </span>
          <button onClick={onCancelPremove} type="button">
            Cancel
          </button>
        </div>
      )}

      <section className={styles.toolCard}>
        <div className={styles.toolRow}>
          <button onClick={onCopy} type="button">
            {copied ? "Invite copied" : "Copy invite"}
          </button>
          <button onClick={onFlip} type="button">
            Flip board
          </button>
          <button aria-pressed={soundOn} onClick={onToggleSound} type="button">
            Sound {soundOn ? "on" : "off"}
          </button>
        </div>
        {!spectator && !state.game_over && !openSeat && (
          <p className={styles.toolHint}>
            Premove: pick up a piece while your opponent is thinking. Right-click the board to cancel.
          </p>
        )}
      </section>

      {!spectator && (
        <label className={styles.promotionField}>
          <span>Pawn promotion</span>
          <select onChange={(event) => onPromotionChange(event.target.value)} value={promotion}>
            <option value="q">Queen</option>
            <option value="r">Rook</option>
            <option value="b">Bishop</option>
            <option value="n">Knight</option>
          </select>
        </label>
      )}

      <section className={styles.movesCard}>
        <div className={styles.movesHead}>
          <h2>Moves</h2>
          <span>{history.length === 1 ? "1 ply" : `${history.length} plies`}</span>
        </div>
        {history.length ? (
          <ol className={styles.moveList} ref={listRef}>
            {Array.from({ length: Math.ceil(history.length / 2) }, (_, index) => {
              const white = history[index * 2];
              const black = history[index * 2 + 1];
              const isLastRow = index === Math.ceil(history.length / 2) - 1;
              return (
                <li className={isLastRow ? styles.lastMoveRow : undefined} key={index}>
                  <span className={styles.moveNumber}>{index + 1}.</span>
                  <span className={white ? styles.movePlayed : styles.moveBlank}>{white || ""}</span>
                  <span className={black ? styles.movePlayed : styles.moveBlank}>{black || ""}</span>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={styles.movesEmpty}>No moves yet. The board is still untouched.</p>
        )}
      </section>
    </aside>
  );
}

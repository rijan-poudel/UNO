// A player token joins the character, name and real remaining-card count.
"use client";
import { memo, type CSSProperties } from "react";
import type { Player } from "../types/game";
import type { PlayerExpression } from "../lib/playerExpression";
import PlayerAvatar from "./PlayerAvatar";
import UnoCard from "./UnoCard";
import { NoMercyIcon } from "./icons/NoMercyIcons";
import styles from "./OpponentSeat.module.css";

function OpponentSeat({
  player,
  active,
  expression,
  position,
  offline,
  canCatch,
  onCatch,
  mercyLimit = 0,
  emote,
  onTarget,
  targetAction,
}: {
  player: Player;
  active: boolean;
  expression: PlayerExpression;
  position: string;
  offline: boolean;
  canCatch: boolean;
  onCatch: () => void;
  mercyLimit?: number;
  emote?: { id: string; label: string };
  onTarget?: () => void;
  targetAction?: string;
}) {
  const selectable = !!onTarget || canCatch;
  const SeatLabel = selectable ? "button" : "div";
  const count = player.hand.length;
  const isDanger =
    mercyLimit > 0 && count >= mercyLimit - 5 && !player.eliminated;
  const isWarning =
    mercyLimit > 0 &&
    count >= mercyLimit - 10 &&
    !isDanger &&
    !player.eliminated;
  const status = player.eliminated
    ? "Knocked out"
    : canCatch
      ? "Catch!"
      : offline
        ? "Offline"
        : player.saidUno && count === 1
          ? "UNO!"
          : null;
  return (
    <div
      className={`${styles.seat} ${player.eliminated ? "eliminated-seat" : ""} opponent ${position} ${active ? "active-seat" : ""} ${count === 1 ? "last-card-seat" : ""} ${isDanger ? "seat-mercy-danger" : ""}`}
      data-seat={player.id}
    >
      {emote && (
        <span
          key={emote.id}
          className={styles.emoteBubble}
          role="status"
          aria-label={`${player.name} reacted ${emote.label}`}
        >
          {emote.label}
        </span>
      )}
      <div className="opponent-hand" aria-hidden="true">
        {Array.from({ length: Math.min(5, count) }, (_, i) => (
          <span
            key={i}
            style={
              {
                "--back-i": i,
                "--back-count": Math.min(5, count),
              } as CSSProperties
            }
          >
            <UnoCard
              card={{ id: "back", color: "wild", value: "wild" }}
              faceDown
              sizeMultiplier={0.55}
            />
          </span>
        ))}
      </div>
      <SeatLabel
        className={`${styles.label} opponent-label ${onTarget ? "target-seat" : canCatch ? "catch-seat" : ""}`}
        type={selectable ? "button" : undefined}
        onClick={onTarget ?? (canCatch ? onCatch : undefined)}
        data-target={onTarget ? player.id : undefined}
        aria-label={
          onTarget
            ? `${targetAction} ${player.name}, ${count} cards`
            : canCatch
              ? `Catch ${player.name}’s missed UNO`
              : undefined
        }
      >
        <PlayerAvatar
          seed={player.id}
          avatarId={player.avatarId}
          isBot={player.isBot}
          expression={offline ? "neutral" : expression}
        />
        <span className={styles.name}>
          <strong title={player.name}>{player.name}</strong>
          <span className={styles.details}>
            <span
              className={`${styles.count} ${isDanger ? "mercy-count-danger" : isWarning ? "mercy-count-warning" : ""}`}
              role="img"
              aria-label={`${count} ${count === 1 ? "card" : "cards"}${isDanger ? " (Mercy Danger)" : ""}`}
              data-count={count}
            >
              <span aria-hidden="true" className="mercy-count-inner">
                {isDanger && (
                  <NoMercyIcon size={12} className="mercy-seat-flame" />
                )}
                {count}
                <span className={styles.countUnit}>
                  {count === 1 ? " card" : " cards"}
                </span>
              </span>
            </span>
            {status && (
              <small aria-label={offline ? "Reconnecting" : undefined}>
                {status}
              </small>
            )}
          </span>
        </span>
        {active && <span className="sr-only">Current turn</span>}
      </SeatLabel>
    </div>
  );
}

export default memo(OpponentSeat);

// A player token joins the character, name and live UNO status with a distinct player color.
"use client";
import { memo, type CSSProperties } from "react";
import type { Player } from "../types/game";
import type { QuickEmoteId } from "../types/multiplayer";
import type { PlayerExpression } from "../lib/playerExpression";
import { getQuickEmoteMeta } from "../lib/emotes";
import { getPlayerColor } from "../lib/playerColors";
import PlayerAvatar from "./PlayerAvatar";
import ReactionEmblem from "./ReactionEmblem";
import UnoCard from "./UnoCard";
import { NoMercyIcon } from "./icons/NoMercyIcons";
import styles from "./OpponentSeat.module.css";

function OpponentSeat({
  player,
  playerIndex = 0,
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
  isTeammate = false,
}: {
  player: Player;
  playerIndex?: number;
  active: boolean;
  expression: PlayerExpression;
  position: string;
  offline: boolean;
  canCatch: boolean;
  onCatch: () => void;
  mercyLimit?: number;
  emote?: { id: string; label: string; emote?: QuickEmoteId };
  onTarget?: () => void;
  targetAction?: string;
  isTeammate?: boolean;
}) {
  const selectable = !!onTarget || canCatch;
  const SeatLabel = selectable ? "button" : "div";
  const count = player.hand.length;
  const theme = getPlayerColor(playerIndex);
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
          : isTeammate
            ? "Partner"
            : null;
  const showDetails = Boolean(status || isDanger || onTarget);
  return (
    <div
      className={`${styles.seat} ${player.eliminated ? "eliminated-seat" : ""} ${isTeammate ? "teammate-seat" : ""} opponent ${position} ${active ? "active-seat" : ""} ${count === 1 ? "last-card-seat" : ""} ${isDanger ? "seat-mercy-danger" : ""}`}
      data-seat={player.id}
      style={
        {
          "--seat-bg": theme.bg,
          "--seat-accent": theme.accent,
          "--seat-text": theme.text,
          "--seat-muted": theme.muted,
        } as CSSProperties
      }
    >
      {emote &&
        (() => {
          const meta = getQuickEmoteMeta(emote.emote ?? "nice");
          return (
            <span
              key={emote.id}
              className={styles.emoteBubble}
              data-emote={meta.id}
              role="status"
              aria-label={`${player.name} reacted ${emote.label}`}
              style={
                {
                  "--emote-bg": meta.bg,
                  "--emote-fg": meta.fg,
                } as CSSProperties
              }
            >
              <ReactionEmblem kind={meta.id} size={14} />
              <span>{emote.label}</span>
            </span>
          );
        })()}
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
        title={`${player.name} · ${count} ${count === 1 ? "card" : "cards"}`}
        aria-label={
          onTarget
            ? `${targetAction} ${player.name}, ${count} cards`
            : canCatch
              ? `Catch ${player.name}’s missed UNO`
              : `${player.name}, ${count} ${count === 1 ? "card" : "cards"}${status ? `, ${status}` : ""}`
        }
      >
        <PlayerAvatar
          seed={player.id}
          avatarId={player.avatarId}
          name={player.name}
          bgColor={theme.bg}
          isBot={player.isBot}
          expression={offline ? "neutral" : expression}
        />
        <span className={styles.name}>
          <strong title={player.name}>{player.name}</strong>
          <span
            className={`${styles.details} ${showDetails ? "" : "sr-only"}`}
            data-count={count}
          >
            {(isDanger || onTarget) && (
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
            )}
            {status && (
              <small
                className={
                  status === "UNO!"
                    ? styles.unoBadge
                    : status === "Catch!"
                      ? styles.catchBadge
                      : undefined
                }
                aria-label={offline ? "Reconnecting" : undefined}
              >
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

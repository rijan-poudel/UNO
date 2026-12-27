// Top-left Twitch-style transparent live chat overlay with colored player names and card tags.
"use client";
import { useEffect, useRef } from "react";
import { MessagesSquare } from "lucide-react";
import type { GameState } from "../types/game";
import { parseActivitySegments } from "../lib/gameActivity";
import { getPlayerColor } from "../lib/playerColors";

interface ActivityFeedProps {
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  log: string[];
  game: GameState;
  localPlayerId: string;
  hasUnread: boolean;
}

export default function ActivityFeed({
  open,
  onToggle,
  onClose,
  log,
  game,
  hasUnread,
}: ActivityFeedProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  const completedRounds = game.tableScore?.completedRounds ?? 0;
  const tableScore = completedRounds > 0 ? game.tableScore : undefined;

  return (
    <div className="activity-corner" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`activity-corner-btn ${open ? "is-open" : ""}`}
        aria-label="Table activity"
        aria-expanded={open}
        title="Table activity"
        onClick={onToggle}
      >
        <MessagesSquare size={17} aria-hidden="true" />
        {hasUnread && !open && (
          <span className="activity-unread-dot" aria-hidden="true" />
        )}
      </button>
      {open && (
        <div
          className="activity-stream"
          role="region"
          aria-label="Table activity"
        >
          {tableScore && (
            <div className="activity-score-strip">
              {game.players.map((p, idx) => {
                const c = getPlayerColor(idx);
                // A points match is led on points; round wins stay in the summary.
                const score = tableScore.points
                  ? (tableScore.points[p.id] ?? 0)
                  : (tableScore.wins[p.id] ?? 0);
                return (
                  <span
                    key={p.id}
                    className="activity-score-inline"
                    style={{ color: c.bg }}
                  >
                    {p.name} <b>{score}</b>
                  </span>
                );
              })}
            </div>
          )}
          <ol className="activity-feed-list">
            {log.map((entry, i) => {
              const segments = parseActivitySegments(entry, game.players);
              return (
                <li key={`${i}:${entry}`} className="activity-feed-item">
                  {segments.map((seg, idx) => {
                    if (seg.kind === "player") {
                      const color = getPlayerColor(seg.playerIndex);
                      return (
                        <strong
                          key={idx}
                          className="activity-player-name"
                          style={{ color: color.bg }}
                        >
                          {seg.text}
                        </strong>
                      );
                    }
                    if (seg.kind === "cardColor") {
                      return (
                        <span
                          key={idx}
                          className={`activity-card-tag card-tag-${seg.color}`}
                        >
                          {seg.text}
                        </span>
                      );
                    }
                    if (seg.kind === "uno") {
                      return (
                        <span key={idx} className="activity-uno-tag">
                          {seg.text}
                        </span>
                      );
                    }
                    return <span key={idx}>{seg.text}</span>;
                  })}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}

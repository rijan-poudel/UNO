// Animated comic-GIF style reaction burst overlay (pure GPU CSS, zero assets).
"use client";

import type { CSSProperties } from "react";
import { getQuickEmoteMeta } from "../lib/emotes";
import type { QuickEmoteId } from "../types/multiplayer";
import ReactionEmblem from "./ReactionEmblem";

export interface BurstEvent {
  id: string;
  emote: QuickEmoteId;
  playerName: string;
}

const PARTICLES = Array.from({ length: 12 }, (_, index) => {
  const angle = (index / 12) * Math.PI * 2;
  const dist = index % 2 === 0 ? 118 : 88;
  return {
    tx: `${Math.round(Math.cos(angle) * dist)}px`,
    ty: `${Math.round(Math.sin(angle) * dist)}px`,
    delay: `${(index % 4) * 35}ms`,
    rot: `${index * 45}deg`,
    isGold: index % 2 === 0,
  };
});

export default function ReactionBurst({ burst }: { burst: BurstEvent | null }) {
  if (!burst) return null;
  const meta = getQuickEmoteMeta(burst.emote);

  return (
    <div
      key={burst.id}
      className={`reaction-burst reaction-burst--${meta.id}`}
      role="status"
      aria-live="polite"
      aria-label={`${burst.playerName} reacted ${meta.label}`}
      style={
        {
          "--burst-bg": meta.bg,
          "--burst-fg": meta.fg,
          "--burst-accent": meta.accent,
          "--burst-glow": meta.glow,
        } as CSSProperties
      }
    >
      <div className="reaction-burst-stage" aria-hidden="true">
        <span className="reaction-burst-rays" />
        <span className="reaction-burst-ring" />
        {PARTICLES.map((particle, idx) => (
          <i
            key={idx}
            className={`reaction-burst-particle${particle.isGold ? " is-accent" : ""}`}
            style={
              {
                "--tx": particle.tx,
                "--ty": particle.ty,
                "--p-delay": particle.delay,
                "--p-rot": particle.rot,
              } as CSSProperties
            }
          />
        ))}
        <div className="reaction-burst-sticker">
          <span className="reaction-burst-emblem">
            <ReactionEmblem kind={meta.id} size={40} />
          </span>
          <strong className="reaction-burst-title">{meta.burstTitle}</strong>
          {meta.burstSubtitle && (
            <span className="reaction-burst-sub">{meta.burstSubtitle}</span>
          )}
          <span className="reaction-burst-sender">{burst.playerName}</span>
        </div>
      </div>
    </div>
  );
}

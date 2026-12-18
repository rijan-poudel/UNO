// Original illustrated portrait sheet shared by seats, setup and round results.
import type { CSSProperties } from "react";
import { UserRound } from "lucide-react";
import CustomAvatar from "./CustomAvatar";
import ReactionEmblem from "./ReactionEmblem";
import { parseCustomAvatar } from "../lib/avatarCustomization";
import { isAvatarId } from "../lib/playerAvatars";
import type { PlayerExpression } from "../lib/playerExpression";
import styles from "./PlayerAvatar.module.css";
export default function PlayerAvatar({
  seed,
  avatarId,
  name,
  bgColor,
  isBot = false,
  large = false,
  expression = "neutral",
}: {
  seed: string;
  avatarId?: string;
  name?: string;
  bgColor?: string;
  isBot?: boolean;
  large?: boolean;
  expression?: PlayerExpression;
}) {
  const hash = Array.from(seed).reduce((n, char) => n + char.charCodeAt(0), 0);
  const chosen = isAvatarId(avatarId)
    ? avatarId
    : isBot
      ? `portrait-${hash % 6}`
      : "initials";
  const custom = parseCustomAvatar(chosen);
  const index =
    chosen === "initials" || custom
      ? null
      : Number(chosen.slice("portrait-".length));
  const cell = index === null ? 0 : index % 6;
  const fallbackBg =
    bgColor ??
    ["#FF5A36", "#29A8FF", "#18C97E", "#FFD02C", "#FF4D6D", "#00C2C7"][
      hash % 6
    ];
  const initialChar = name?.trim().charAt(0).toUpperCase();
  return (
    <span
      key={expression}
      className={`${styles.portrait} player-avatar ${large ? "large" : ""}`}
      data-expression={expression}
      aria-hidden="true"
      style={
        {
          ...(index !== null
            ? {
                backgroundColor: fallbackBg,
                backgroundImage: `url("/artwork/${index >= 6 ? "player-portraits-extended" : "player-portraits"}.webp")`,
                backgroundPosition: `${(cell % 3) * 50}% ${Math.floor(cell / 3) * 100}%`,
              }
            : {
                backgroundColor: fallbackBg,
                color: "#1B0B06",
              }),
        } as CSSProperties
      }
    >
      {custom && <CustomAvatar config={custom} />}
      {index === null &&
        !custom &&
        (initialChar ? (
          <span className={styles.initialGlyph}>{initialChar}</span>
        ) : (
          <UserRound size="58%" strokeWidth={2} />
        ))}
      {(expression === "uno" ||
        expression === "surprised" ||
        expression === "celebrate" ||
        expression === "happy") && (
        <span className={styles.reaction} data-kind={expression}>
          {expression === "uno" ? (
            "UNO!"
          ) : expression === "surprised" ? (
            <ReactionEmblem kind="surprised" size={13} />
          ) : expression === "celebrate" ? (
            <ReactionEmblem kind="celebrate" size={13} />
          ) : (
            <ReactionEmblem kind="happy" size={13} />
          )}
        </span>
      )}
    </span>
  );
}

// Geometric cut-paper reaction shapes paired with vivid UNO colors.
import type { QuickEmoteId } from "../types/multiplayer";

export type ReactionShapeId =
  QuickEmoteId | "celebrate" | "happy" | "surprised";

export default function ReactionEmblem({
  kind,
  size = 16,
}: {
  kind: ReactionShapeId;
  size?: number;
}) {
  switch (kind) {
    case "nice":
    case "happy":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 2.2 14.9 9.1 21.8 12 14.9 14.9 12 21.8 9.1 14.9 2.2 12 9.1 9.1Z"
            fill="currentColor"
          />
          <circle cx="18.6" cy="5.4" r="1.9" fill="#FFD45A" />
        </svg>
      );
    case "uno":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="4"
            y="4.5"
            width="10.5"
            height="14.5"
            rx="2.6"
            transform="rotate(-12 4 4.5)"
            fill="#FFD45A"
          />
          <rect
            x="9.2"
            y="4.5"
            width="10.5"
            height="14.5"
            rx="2.6"
            transform="rotate(9 9.2 4.5)"
            fill="currentColor"
          />
          <circle cx="14.2" cy="12" r="2.2" fill="#DF254B" />
        </svg>
      );
    case "oof":
    case "surprised":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 1.8 14.6 6.8 20.1 4.9 17.8 10.2 22.4 13.3 16.9 15.2 17.6 20.9 12.2 18.2 7.5 21.4 7.7 15.6 2.2 13.9 6.6 10.3 4.3 5 9.8 6.8Z"
            fill="currentColor"
          />
          <circle cx="12" cy="12" r="2.4" fill="#FFD45A" />
        </svg>
      );
    case "hurry":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M13.5 2.5 5.2 13.1h6l-1.3 8.4 8.9-10.9h-6.1l.8-8.1Z"
            fill="currentColor"
          />
        </svg>
      );
    case "oops":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="5"
            y="5"
            width="14"
            height="14"
            rx="4.2"
            transform="rotate(45 12 12)"
            fill="currentColor"
          />
          <rect
            x="10.9"
            y="7.2"
            width="2.2"
            height="5.8"
            rx="1.1"
            fill="#8B5CF6"
          />
          <circle cx="12" cy="15.5" r="1.4" fill="#FFD45A" />
        </svg>
      );
    case "gg":
    case "celebrate":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M3.5 17.5 5 7.2l4.8 4.2L12 5l2.2 6.4L19 7.2l1.5 10.3a1.5 1.5 0 0 1-1.5 1.7H5a1.5 1.5 0 0 1-1.5-1.7Z"
            fill="currentColor"
          />
          <circle cx="12" cy="14" r="1.8" fill="#FFD45A" />
        </svg>
      );
  }
}

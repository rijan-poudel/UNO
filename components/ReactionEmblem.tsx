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
    case "sevenCrore":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" fill="#DF254B" />
          <circle cx="12" cy="12" r="7.4" fill="currentColor" />
          <text
            x="12"
            y="16.2"
            textAnchor="middle"
            fill="#DF254B"
            fontSize="12.5"
            fontWeight="900"
            fontFamily="system-ui, sans-serif"
          >
            7
          </text>
        </svg>
      );
    case "emotional":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 21.2 4.5 13.7a5 5 0 0 1 7.1-7.1l.4.4.4-.4a5 5 0 1 1 7.1 7.1L12 21.2Z"
            fill="currentColor"
          />
          <path
            d="M12.3 7.2 10.6 11l2.8 1.5-2.1 4.2"
            stroke="#2B1400"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "unoReverse":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6.5 9.2h9.2l-2.4-2.4 2-2L21 10.5l-5.7 5.7-2-2 2.4-2.4H6.5V9.2Z"
            fill="currentColor"
          />
          <path
            d="M17.5 14.8H8.3l2.4 2.4-2 2L3 13.5l5.7-5.7 2 2-2.4 2.4h9.2v2.6Z"
            fill="#FDE047"
          />
        </svg>
      );
    case "rip":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path d="M6 20V11a6 6 0 1 1 12 0v9h2v2H4v-2h2Z" fill="currentColor" />
          <path
            d="M9 12.2h6M12 9.2v6"
            stroke="#1E1B2E"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case "fire":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12.7 2.2c.8 3.2-.6 5-2.1 6.7-.9-1.2-1.5-2.6-1.5-4.1-2.8 2.3-4.6 5.6-4.6 9.1A7.5 7.5 0 0 0 12 21.4a7.5 7.5 0 0 0 7.5-7.5c0-5-3-9.2-6.8-11.7Z"
            fill="currentColor"
          />
          <path
            d="M12 19.3a3.6 3.6 0 0 0 3.6-3.6c0-2-1.1-3.5-2.6-4.6-.2 1.4-1 2.2-1.8 2.8-.6-.7-.9-1.5-.9-2.2A4.5 4.5 0 0 0 8.4 15.7 3.6 3.6 0 0 0 12 19.3Z"
            fill="#FEF08A"
          />
        </svg>
      );
    case "clown":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.4" fill="currentColor" />
          <circle cx="8.6" cy="9.8" r="1.4" fill="#3B0764" />
          <circle cx="15.4" cy="9.8" r="1.4" fill="#3B0764" />
          <path
            d="M7.6 15.4c1.3 1.5 2.8 2.1 4.4 2.1s3.1-.6 4.4-2.1"
            stroke="#FFD45A"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

"use client";

import { useId, type ReactNode, type CSSProperties } from "react";
import { getCardDrawPenalty, type Card, type CardValue } from "../types/card";
import { UnoActionSymbol } from "./icons/UnoActionSymbol";
import styles from "./UnoCard.module.css";

const PAPER = "#FFF0CE";
const DARK = "#211E25";
const COLORS = ["#D72B41", "#EDB22E", "#2459BB", "#237C50"];
const PRINT = {
  red: { ground: COLORS[0], ink: PAPER, patch: "M13 42 29 28 64 33 70 88 52 104 15 98Z", mark: "circle" },
  yellow: { ground: COLORS[1], ink: "#3A280F", patch: "M12 38 30 28 66 34 71 90 50 104 18 100Z", mark: "triangle" },
  blue: { ground: COLORS[2], ink: PAPER, patch: "M10 36 26 26 60 30 69 52 66 96 30 104 12 82Z", mark: "diamond" },
  green: { ground: COLORS[3], ink: PAPER, patch: "M16 30 56 27 70 40 64 100 24 106 10 84Z", mark: "square" },
} as const;

const INDEX: Record<CardValue, string> = {
  "0": "0", "1": "1", "2": "2", "3": "3", "4": "4",
  "5": "5", "6": "6", "7": "7", "8": "8", "9": "9",
  skip: "S", reverse: "R", draw2: "+2", draw4: "+4",
  skipEveryone: "ALL S", discardAll: "DROP", wild: "WILD", wild4: "+4",
  wildReverseDraw4: "R+4", wildDraw6: "+6", wildDraw10: "+10",
  wildColorRoulette: "ROLL", wildSkip2: "S2", wildTargetDraw2: "T+2",
  wildForcedSwap: "SWAP", shuffle: "SHUF",
};

function Mark({ mark, ink }: { mark: string; ink: string }) {
  if (mark === "circle") return <circle cx="66" cy="14" r="4" fill={ink} />;
  if (mark === "diamond") return <path d="M66 9L71 14L66 19L61 14Z" fill={ink} />;
  if (mark === "square") return <rect x="62" y="10" width="8" height="8" fill={ink} />;
  return <path d="M66 9L71 18H61Z" fill={ink} />;
}

function InkText({ children, x, y, size, fill, centered = false }: {
  children: ReactNode; x: number; y: number; size: number; fill: string; centered?: boolean;
}) {
  return <text x={x} y={y} fontSize={size} fill={fill} textAnchor={centered ? "middle" : "start"}>{children}</text>;
}

// The supplied reference's original cut-paper paths are shared by every card.
export default function CutPaperArt({ card, faceDown }: { card: Card; faceDown: boolean }) {
  const id = useId().replace(/:/g, "");
  const wild = card.color === "wild";
  const printed = PRINT[card.color === "wild" ? "red" : card.color];
  const ground = wild ? DARK : printed.ground;
  const ink = wild ? PAPER : printed.ink;
  const value = card.value;
  const index = INDEX[value];
  const penalty = getCardDrawPenalty(value);
  const number = /^[0-9]$/.test(value);
  const simpleWildDraw = value === "wild4" || value === "wildDraw6" || value === "wildDraw10";
  const corners = (
    <>
      {wild && <rect x="6" y="7" width={index.length > 2 ? 37 : 24} height="16" rx="3" fill={DARK} />}
      <InkText x={9} y={19} size={wild ? (index.length > 2 ? 9 : 10) : (index.length > 2 ? 9 : 14)} fill={ink}>{index}</InkText>
      {!wild && <Mark mark={printed.mark} ink={ink} />}
      {(value === "6" || value === "9") && <path d="M9 21H17" stroke={ink} strokeWidth="1.2" />}
    </>
  );
  let center: ReactNode;
  if (number) center = (
    <g transform="rotate(-9 40 65)">
      <InkText x={40} y={91} size={76} fill={ground} centered>{value}</InkText>
      {(value === "6" || value === "9") && <path d="M29 96H51" stroke={ground} strokeWidth="2" />}
    </g>
  );
  else if (value === "skip") center = <><circle cx="40" cy="66" r="21" fill="none" stroke={ground} strokeWidth="8" /><path d="M26 81 54 51" stroke={ground} strokeWidth="8" /></>;
  else if (value === "reverse") center = <g fill="none" stroke={ground} strokeWidth="7"><path d="M20 55H58M48 44L59 55L48 66" /><path d="M60 77H22M32 66L21 77L32 88" /></g>;
  else if (value === "draw2" || value === "draw4") center = <><rect x="22" y="40" width="26" height="38" rx="4" fill="none" stroke={ground} strokeWidth="4" opacity=".6" /><rect x="34" y="50" width="28" height="40" rx="4" fill={ground} /><InkText x={48} y={78} size={19} fill={ink} centered>+{penalty}</InkText></>;
  else if (value === "wild") center = <g transform="rotate(-9 40 65)">{[COLORS[0], COLORS[1], COLORS[3], COLORS[2]].map((color,i) => <path key={color} d="M40 65 L40 43 A22 22 0 0 1 62 65Z" fill={color} transform={`rotate(${i * 90} 40 65)`} />)}</g>;
  else if (simpleWildDraw) center = <g transform="rotate(-9 40 65)"><InkText x={40} y={82} size={penalty === 10 ? 29 : 38} fill={DARK} centered>+{penalty}</InkText></g>;
  else center = (
    <g transform="translate(15 40) scale(.78125)" style={{ color: ground, "--card-ground": ink, "--print-paper": ink } as CSSProperties}>
      <UnoActionSymbol value={value} color={card.color} />
    </g>
  );
  return (
    <svg className={styles.cutArt} viewBox="0 0 80 130" aria-hidden="true" preserveAspectRatio="none">
      <defs>
        <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r=".5" fill="#fff" opacity=".3" /></pattern>
        <clipPath id={`${id}-clip`}><rect width="80" height="130" rx="9" /></clipPath>
      </defs>
      <g clipPath={`url(#${id}-clip)`}>
        <rect width="80" height="130" rx="9" fill={wild || faceDown ? PAPER : ground} />
        {wild || faceDown ? <>
          <rect x="3" y="3" width="74" height="124" rx="6" fill={DARK} />
          {COLORS.map((color,i) => <path key={color} d="M40 65 L10 30 L8 12 L26 14Z" fill={color} transform={`rotate(${(faceDown ? -30 : 14) + i * 90} 40 65)`} />)}
          {faceDown ? <><path d="M24 44 44 38 58 54 54 84 32 92 22 68Z" fill={PAPER} stroke={DARK} strokeWidth="2" transform="rotate(8 40 65)" /><circle cx="40" cy="65" r="4" fill={DARK} /></> : <path d="M12 40 28 30 62 33 69 56 66 92 30 100 14 84Z" fill={PAPER} stroke={DARK} strokeWidth="2" />}
        </> : <>
          <path d="M0 94 80 34V121Q80 130 70 130H10Q0 130 0 120Z" fill="#000" opacity=".13" />
          <path d="M0 105 80 45V130H0Z" fill={`url(#${id})`} />
          <path d={printed.patch} fill={ink} />
        </>}
        {!faceDown && <>{center}{corners}<g transform="rotate(180 40 65)">{corners}</g></>}
      </g>
    </svg>
  );
}

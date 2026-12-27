// One read-only explanation of the actual table settings, shared by help and guests.
import { defaultRules, type GameRules } from "../types/rules";
import { getBotDifficultyLabel } from "../lib/botSupport";
import { getRuleSetLabel } from "../lib/customRuleProfiles";

export default function RulesSummary({
  rules,
  includeBots = false,
}: {
  rules: Partial<GameRules>;
  includeBots?: boolean;
}) {
  const active = {
    ...defaultRules,
    ...Object.fromEntries(
      Object.entries(rules).filter(([, value]) => value !== undefined),
    ),
  };

  const stacking = [
    active.stackDraw2 && "+2 on +2",
    active.stackWild4 && "+4 on +4",
    active.allowWild4OnDraw2 && "+4 on +2",
  ]
    .filter(Boolean)
    .join(" · ");
  const extras = [
    active.allowJumpIn && "Jump-in",
    active.allowShuffleCard && "Shuffle hands",
    active.sevenZero && "7 swaps · 0 passes hands",
  ]
    .filter(Boolean)
    .join(" · ");
  const rows = [
    ["Cards dealt", `${active.startingHandSize} each`],
    ...(includeBots
      ? [["Bot challenge", getBotDifficultyLabel(active.botDifficulty)]]
      : []),
    [
      "Drawing",
      active.drawUntilPlayable ? "Until you can play" : "One card per draw",
    ],
    [
      "Draw stacking",
      active.gameMode === "no_mercy" && active.stackDraw2 && active.stackWild4
        ? "Equal or higher draw cards"
        : stacking || "Off",
    ],
    ...(active.gameMode !== "all_wild"
      ? [
          [
            "Wild +4 challenge",
            active.challengeWild4 ? "On (caught: 4 · wrong: 6)" : "Off",
          ],
        ]
      : []),
    [
      "Matching-number pairs",
      !active.allowDoublePlaySameNumber
        ? "Off — play one card"
        : active.allowDoublePlayExactMatchOnly
          ? "Same number and color"
          : "Same number; either color",
    ],
    [
      "Discard All",
      active.allowDiscardAll
        ? "Clear this card’s color together"
        : "Not in this deck",
    ],
    [
      "UNO call",
      active.mustDeclareUno ? "Call with one card left" : "Not required",
    ],
    [
      "Last card",
      active.canFinishWithActionCard
        ? "Any card can win"
        : "Finish with a number",
    ],
    ["Missed UNO", `${active.missedUnoDrawPenalty} cards`],
    ...(active.eliminationHandLimit
      ? [["Mercy rule", `Out at ${active.eliminationHandLimit} cards`]]
      : []),
    ["Extra rules", extras || "None"],
    [
      "Two-player reverse",
      active.reverseActsAsSkipInTwoPlayer
        ? "Skips your opponent"
        : "Changes direction",
    ],
    [
      "Opening card",
      active.gameMode === "all_wild"
        ? "Any card; opening action ignored"
        : active.allowStartingActionCard
          ? "Numbers or actions"
          : "Numbers only",
    ],
    [
      "False call-out",
      active.penalizeFalseCallOut ? "Draw two cards" : "No penalty",
    ],
    [
      "Winner",
      active.scoring === "points"
        ? `Points match to ${active.pointsTarget.toLocaleString("en-US")}`
        : "Most rounds won",
    ],
    ...(active.teamMode
      ? [["Teams", "Alternating seats (Team A vs Team B, 4 or 6 players)"]]
      : []),
  ];
  return (
    <>
      <p className="rules-preset-name">
        <strong>{getRuleSetLabel(rules)}</strong>
      </p>
      <dl className="rules-summary">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {(active.allowDoublePlaySameNumber || active.allowDiscardAll) && (
        <p className="rules-combined-uno">
          {active.mustDeclareUno
            ? "If a pair or Discard All leaves one card, you can combine Call UNO with the play. An empty hand wins automatically."
            : "An empty hand wins automatically, including a legal pair or Discard All."}
        </p>
      )}
      {active.scoring === "points" && (
        <p className="rules-combined-uno">
          {active.gameMode === "all_wild"
            ? "Each Wild left in a hand is worth 20 and every action Wild 50."
            : active.gameMode === "flip"
              ? "Numbers score face value, Draw One is 10, Reverse/Skip/Flip/Draw Five are 20, Skip Everyone is 30, Wild is 40, Wild Draw Two is 50, and Wild Draw Color is 60."
              : active.gameMode === "no_mercy"
                ? "Numbers score their face value, coloured actions 20, Wilds 50, and each knocked-out player adds 250."
                : "Numbers score their face value, Skip, Reverse and Draw Two are 20, and Wilds are 50."}{" "}
          The winner of a round adds up every other hand.
        </p>
      )}
    </>
  );
}

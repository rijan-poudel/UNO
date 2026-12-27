import { describe, expect, it } from "vitest";
import {
  getCardPoints,
  getHandPoints,
  getPointsTargetOptions,
  KNOCKOUT_BONUS_POINTS,
} from "../../lib/cardPoints";
import {
  getRoundPoints,
  parseTableScore,
  recordTableWin,
  startTableRound,
} from "../../lib/tableScore";
import { initializeGame } from "../../lib/gameSetup";
import { validateGameRules } from "../../lib/validateGameRules";
import { matchesPreset } from "../../lib/rulePresets";
import {
  ALL_WILD_RULES,
  CLASSIC_RULES,
  NO_MERCY_RULES,
} from "../../types/rules";
import type { Card } from "../../types/card";
import type { GameState } from "../../types/game";

const card = (color: Card["color"], value: Card["value"]): Card => ({
  id: `${color}-${value}`,
  color,
  value,
});

function table(rules = CLASSIC_RULES): GameState {
  return startTableRound(
    initializeGame(["You", "Cleo", "Jules"], rules, [false, true, true]),
    "round-1",
  );
}

describe("official card values", () => {
  it("scores Classic by Mattel: face value, 20, 40 and 50", () => {
    expect(getCardPoints(card("red", "7"), "classic")).toBe(7);
    expect(getCardPoints(card("blue", "0"), "classic")).toBe(0);
    for (const value of ["skip", "reverse", "draw2", "discardAll"] as const)
      expect(getCardPoints(card("green", value), "classic")).toBe(20);
    expect(getCardPoints(card("wild", "shuffle"), "classic")).toBe(40);
    expect(getCardPoints(card("wild", "wild4"), "classic")).toBe(50);
    expect(
      getHandPoints([card("red", "7"), card("wild", "wild")], "classic"),
    ).toBe(57);
  });

  it("scores All Wild with plain wilds at 20 and actions at 50", () => {
    expect(getCardPoints(card("wild", "wild"), "all_wild")).toBe(20);
    expect(getCardPoints(card("wild", "skipEveryone"), "all_wild")).toBe(50);
  });

  it("offers targets that match how much a round pays per edition", () => {
    expect(getPointsTargetOptions("classic", 500)).toEqual([
      100, 200, 300, 500,
    ]);
    expect(getPointsTargetOptions("no_mercy", 500)[0]).toBe(500);
    expect(getPointsTargetOptions("no_mercy", 750)).toContain(750);
    expect(getPointsTargetOptions("all_wild", 12)).not.toContain(12);
  });
});

describe("points match rules", () => {
  it("defaults to round wins and validates the format", () => {
    expect(validateGameRules({}).scoring).toBe("wins");
    expect(
      validateGameRules({ scoring: "points", pointsTarget: 200 }).pointsTarget,
    ).toBe(200);
    for (const bad of [
      { scoring: "coins" },
      { pointsTarget: 0 },
      { pointsTarget: 49 },
      { pointsTarget: 2001 },
      { pointsTarget: 100.5 },
    ])
      expect(() => validateGameRules(bad)).toThrow();
  });

  it("keeps an edition official whichever match format is chosen", () => {
    for (const preset of [CLASSIC_RULES, NO_MERCY_RULES, ALL_WILD_RULES])
      expect(
        matchesPreset(
          { ...preset, scoring: "points", pointsTarget: 1000 },
          preset,
        ),
      ).toBe(true);
  });
});

describe("points match scoring", () => {
  const rules = { ...CLASSIC_RULES, scoring: "points" as const };

  it("credits the winner with every other active hand, once per round", () => {
    const dealt = table(rules);
    const won: GameState = {
      ...dealt,
      winnerId: "player_0",
      players: dealt.players.map((player, index) =>
        index === 0
          ? { ...player, hand: [] }
          : { ...player, hand: [card("red", "7"), card("blue", "skip")] },
      ),
    };
    const scored = recordTableWin(won);
    expect(getRoundPoints(won)).toBe(2 * 27);
    expect(scored.tableScore).toMatchObject({
      completedRounds: 1,
      wins: { player_0: 1, player_1: 0, player_2: 0 },
      points: { player_0: 54, player_1: 0, player_2: 0 },
      lastRoundPoints: { player_0: 54 },
    });
    expect(scored.tableScore?.matchWinnerId).toBeUndefined();
    expect(recordTableWin(scored)).toBe(scored);
  });

  it("ends the match at the target and restarts the next deal", () => {
    const short = { ...rules, pointsTarget: 50 };
    const dealt = table(short);
    const won: GameState = {
      ...dealt,
      winnerId: "player_1",
      players: dealt.players.map((player, index) =>
        index === 1
          ? { ...player, hand: [] }
          : { ...player, hand: [card("red", "9"), card("wild", "wild")] },
      ),
    };
    const decided = recordTableWin(won);
    expect(decided.tableScore?.matchWinnerId).toBe("player_1");
    const next = startTableRound(table(short), "round-2", decided.tableScore);
    expect(next.tableScore).toEqual({
      completedRounds: 1,
      wins: decided.tableScore?.wins,
      lastRoundId: "round-1",
      points: { player_0: 0, player_1: 0, player_2: 0 },
      lastRoundPoints: {},
    });
  });

  it("pays the knockout bonus in No Mercy without counting knocked-out hands", () => {
    const dealt = table({ ...NO_MERCY_RULES, scoring: "points" });
    const won: GameState = {
      ...dealt,
      winnerId: "player_0",
      players: dealt.players.map((player, index) =>
        index === 0
          ? { ...player, hand: [] }
          : index === 1
            ? {
                ...player,
                hand: [card("blue", "skip")],
                eliminated: true,
              }
            : { ...player, hand: [card("wild", "wildDraw10")] },
      ),
    };
    expect(getRoundPoints(won)).toBe(50 + KNOCKOUT_BONUS_POINTS);
  });

  it("awards a deadlocked table as a completed round", () => {
    const dealt = table(rules);
    const deadlocked: GameState = {
      ...dealt,
      winnerId: "player_2",
      lastAction: { type: "deadlock", playerId: "player_2" },
      players: dealt.players.map((player, index) =>
        index === 0 ? { ...player, hand: [card("red", "5")] } : player,
      ),
    };
    expect(deadlocked.tableScore?.completedRounds).toBe(0);
    const scored = recordTableWin(deadlocked);
    expect(scored.tableScore?.completedRounds).toBe(1);
    expect(scored.tableScore?.points?.player_2).toBe(
      getRoundPoints(deadlocked),
    );
    expect(getRoundPoints(deadlocked)).toBeGreaterThan(0);
  });

  it("drops a stale match when the table switches back to round wins", () => {
    const won: GameState = {
      ...table(rules),
      winnerId: "player_0",
      players: table(rules).players.map((player, index) =>
        index === 0 ? { ...player, hand: [] } : player,
      ),
    };
    const decided = recordTableWin(won);
    const switched = startTableRound(
      table(CLASSIC_RULES),
      "round-2",
      decided.tableScore,
    );
    expect(switched.tableScore?.points).toBeUndefined();
    expect(switched.tableScore?.completedRounds).toBe(1);
  });

  it("keeps the win tally when match state arrives damaged", () => {
    const players = table().players;
    const base = {
      completedRounds: 1,
      wins: { player_0: 1, player_1: 0, player_2: 0 },
      lastRoundId: "round-1",
    };
    const parsed = parseTableScore(
      { ...base, points: { player_0: 9 } },
      players,
    );
    expect(parsed?.completedRounds).toBe(1);
    expect(parsed?.points).toBeUndefined();
    expect(
      parseTableScore({ ...base, matchWinnerId: "ghost" }, players)
        ?.matchWinnerId,
    ).toBeUndefined();
  });
});

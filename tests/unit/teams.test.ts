import { describe, expect, it } from "vitest";
import {
  areTeammates,
  getPlayerTeam,
  getTeamTotal,
  isTeamGame,
} from "../../lib/teams";
import {
  getRoundPoints,
  recordTableWin,
  startTableRound,
} from "../../lib/tableScore";
import { getBotMove, playBotStep } from "../../lib/botSupport";
import { initializeGame } from "../../lib/gameSetup";
import { matchesPreset, RULE_PRESETS } from "../../lib/rulePresets";
import { validateGameRules } from "../../lib/validateGameRules";
import { ALL_WILD_RULES, CLASSIC_RULES } from "../../types/rules";
import type { GameState } from "../../types/game";

describe("2v2 Teams mode", () => {
  it("pairs alternating seats on even tables of 4+ and ignores odd/small tables", () => {
    const four = initializeGame(["A1", "B1", "A2", "B2"], {
      ...CLASSIC_RULES,
      teamMode: true,
    });
    expect(isTeamGame(four)).toBe(true);
    expect(
      areTeammates(four.players, four.players[0].id, four.players[2].id),
    ).toBe(true);
    expect(
      areTeammates(four.players, four.players[1].id, four.players[3].id),
    ).toBe(true);
    expect(
      areTeammates(four.players, four.players[0].id, four.players[1].id),
    ).toBe(false);
    expect(getPlayerTeam(four.players, four.players[0].id)).toBe("A");
    expect(getPlayerTeam(four.players, four.players[3].id)).toBe("B");

    const three = initializeGame(["A1", "B1", "C1"], {
      ...CLASSIC_RULES,
      teamMode: true,
    });
    expect(isTeamGame(three)).toBe(false);

    // Table format does not rename the edition preset.
    expect(
      matchesPreset(
        { ...CLASSIC_RULES, teamMode: true },
        RULE_PRESETS[0].rules,
      ),
    ).toBe(true);
    expect(validateGameRules({ teamMode: true }).teamMode).toBe(true);
  });

  it("scores only opposing team hands and decides matches on team total", () => {
    const base = initializeGame(["A1", "B1", "A2", "B2"], {
      ...CLASSIC_RULES,
      teamMode: true,
      scoring: "points",
      pointsTarget: 60,
    });
    const round1: GameState = {
      ...startTableRound(base, "r1"),
      winnerId: base.players[0].id,
      players: [
        { ...base.players[0], hand: [] },
        // Opponent B1 holds 20 pts
        {
          ...base.players[1],
          hand: [{ id: "b1-s", color: "red", value: "skip" }],
        },
        // Teammate A2 holds 50 pts — MUST NOT count for or against Team A
        {
          ...base.players[2],
          hand: [{ id: "a2-w", color: "wild", value: "wild" }],
        },
        // Opponent B2 holds 9 pts
        {
          ...base.players[3],
          hand: [{ id: "b2-9", color: "blue", value: "9" }],
        },
      ],
    };
    expect(getRoundPoints(round1)).toBe(29);
    const scored1 = recordTableWin(round1);
    expect(scored1.tableScore?.points?.[base.players[0].id]).toBe(29);
    expect(scored1.tableScore?.matchWinnerId).toBeUndefined();

    // Round 2: teammate A2 wins 40 pts -> Team A hits 69 >= 60 -> match won!
    const round2: GameState = {
      ...startTableRound(scored1, "r2", scored1.tableScore),
      winnerId: base.players[2].id,
      players: [
        {
          ...base.players[0],
          hand: [{ id: "a1-w", color: "wild", value: "wild" }],
        },
        {
          ...base.players[1],
          hand: [{ id: "b1-s2", color: "red", value: "skip" }],
        },
        { ...base.players[2], hand: [] },
        {
          ...base.players[3],
          hand: [{ id: "b2-r", color: "green", value: "reverse" }],
        },
      ],
    };
    const scored2 = recordTableWin(round2);
    expect(getTeamTotal(scored2.tableScore?.points, scored2.players, "A")).toBe(
      69,
    );
    expect(scored2.tableScore?.matchWinnerId).toBe(base.players[2].id);
  });

  it("prevents bots from targeting or calling out their own partner", () => {
    const base = initializeGame(
      ["Bot A1", "Bot B1", "Bot A2", "Bot B2"],
      { ...ALL_WILD_RULES, teamMode: true },
      [true, true, true, true],
    );
    const targeting: GameState = {
      ...base,
      currentPlayerIndex: 0,
      players: [
        {
          ...base.players[0],
          hand: [{ id: "t2", color: "wild", value: "wildTargetDraw2" }],
        },
        {
          ...base.players[1],
          hand: [
            { id: "b1-1", color: "wild", value: "wild" },
            { id: "b1-2", color: "wild", value: "wild" },
          ],
        },
        // Partner has the smallest hand (1 card) — bot must NOT shoot them!
        {
          ...base.players[2],
          hand: [{ id: "a2-1", color: "wild", value: "wild" }],
          saidUno: false,
        },
        {
          ...base.players[3],
          hand: [
            { id: "b2-1", color: "wild", value: "wild" },
            { id: "b2-2", color: "wild", value: "wild" },
          ],
        },
      ],
    };
    const move = getBotMove(targeting, 0);
    expect(move.action).toBe("play");
    if (move.action === "play") {
      expect(move.targetPlayerId).not.toBe(targeting.players[2].id);
    }

    // Bot must not call out its own partner for missed UNO either.
    const next = playBotStep(targeting);
    expect(next.players[2].hand).toHaveLength(1);
  });
});

import { describe, expect, it } from "vitest";
import {
  challengeWild4,
  drawRequiredCards,
  playCard,
} from "../../lib/gameActions";
import {
  canChallengeWild4,
  canPlayCard,
  isChallengeableWild4Play,
} from "../../lib/gameRules";
import { initializeGame } from "../../lib/gameSetup";
import { hasForcedPenalty } from "../../lib/turnFlow";
import { parseSavedRound } from "../../lib/savedRound";
import { toGameView } from "../../lib/gameView";
import { validateGameRules } from "../../lib/validateGameRules";
import { ALL_WILD_RULES, CLASSIC_RULES } from "../../types/rules";
import type { Card } from "../../types/card";
import type { GameState } from "../../types/game";

function card(id: string, color: Card["color"], value: Card["value"]): Card {
  return { id, color, value };
}

function makeTable(
  p0Hand: Card[],
  p1Hand: Card[],
  overrides: Partial<GameState["rules"]> = {},
): GameState {
  const base = initializeGame(["Alice", "Bob", "Cleo"], {
    ...CLASSIC_RULES,
    allowStartingActionCard: false,
    challengeWild4: true,
    ...overrides,
  });
  return {
    ...base,
    currentPlayerIndex: 0,
    activeColor: "red",
    discardPile: [card("top-r5", "red", "5")],
    players: [
      { ...base.players[0], hand: p0Hand, saidUno: false },
      { ...base.players[1], hand: p1Hand, saidUno: false },
      base.players[2],
    ],
  };
}

describe("Wild Draw Four challenge", () => {
  it("allows bluffing only when challengeWild4 is enabled", () => {
    const w4 = card("w4", "wild", "wild4");
    const red3 = card("r3", "red", "3");
    const restricted = makeTable([w4, red3], [card("b1", "blue", "1")], {
      challengeWild4: false,
    });
    expect(canPlayCard(w4, restricted, 0)).toBe(false);

    const open = makeTable([w4, red3], [card("b1", "blue", "1")], {
      challengeWild4: true,
    });
    expect(canPlayCard(w4, open, 0)).toBe(true);
    expect(isChallengeableWild4Play(open)).toBe(true);
  });

  it("catches a bluff: offender draws 4 and challenger loses turn", () => {
    const w4 = card("w4", "wild", "wild4");
    const red3 = card("r3", "red", "3");
    const state = makeTable([w4, red3], [card("b1", "blue", "1")]);
    const afterPlay = playCard(state, 0, w4.id, "green");

    expect(afterPlay.activeColor).toBe("green");
    expect(afterPlay.pendingDraw).toBe(4);
    expect(afterPlay.pendingChallenge).toEqual({
      playerId: afterPlay.players[1].id,
      offenderId: afterPlay.players[0].id,
      color: "red",
    });
    expect(canChallengeWild4(afterPlay, 1)).toBe(true);
    expect(canChallengeWild4(afterPlay, 2)).toBe(false);
    // Auto-draw must never fire while a challenge is available.
    expect(hasForcedPenalty(afterPlay)).toBe(false);

    // Public game view includes challenge metadata without leaking offender hand.
    const view = toGameView(afterPlay, afterPlay.players[1].id);
    expect(view.pendingChallenge).toEqual(afterPlay.pendingChallenge);
    expect(view.players[0].hand).toBeUndefined();
    expect(view.players[0].handCount).toBe(1);

    const resolved = challengeWild4(afterPlay, 1);
    expect(resolved.pendingChallenge).toBeUndefined();
    expect(resolved.pendingDraw).toBe(0);
    expect(resolved.pendingDrawType).toBeNull();
    expect(resolved.players[0].hand).toHaveLength(5);
    expect(resolved.players[1].hand).toHaveLength(1);
    // Challenger loses their turn either way -> seat 2 plays next.
    expect(resolved.currentPlayerIndex).toBe(2);
    expect(resolved.lastAction).toEqual({
      type: "challenge",
      challengerId: afterPlay.players[1].id,
      offenderId: afterPlay.players[0].id,
      guilty: true,
      penalty: 4,
    });
  });

  it("penalizes a wrong challenge: challenger draws 6 and loses turn", () => {
    const w4 = card("w4", "wild", "wild4");
    const blue7 = card("b7", "blue", "7");
    const state = makeTable([w4, blue7], [card("g2", "green", "2")]);
    const afterPlay = playCard(state, 0, w4.id, "yellow");

    const resolved = challengeWild4(afterPlay, 1);
    expect(resolved.pendingChallenge).toBeUndefined();
    expect(resolved.pendingDraw).toBe(0);
    expect(resolved.players[0].hand).toHaveLength(1);
    expect(resolved.players[1].hand).toHaveLength(7);
    expect(resolved.currentPlayerIndex).toBe(2);
    expect(resolved.lastAction).toEqual({
      type: "challenge",
      challengerId: afterPlay.players[1].id,
      offenderId: afterPlay.players[0].id,
      guilty: false,
      penalty: 6,
    });
  });

  it("keeps a last-card Wild Draw Four win provisional until resolved", () => {
    const w4 = card("w4", "wild", "wild4");
    const state = makeTable([w4], [card("g2", "green", "2")]);
    const provisional = playCard(state, 0, w4.id, "blue");

    expect(provisional.winnerId).toBeNull();
    expect(provisional.pendingChallenge?.offenderId).toBe(
      provisional.players[0].id,
    );
    expect(canChallengeWild4(provisional, 1)).toBe(true);
    expect(hasForcedPenalty(provisional)).toBe(false);

    // Accepting lets the offender win after drawing 4.
    const accepted = drawRequiredCards(provisional, 1);
    expect(accepted.pendingChallenge).toBeUndefined();
    expect(accepted.players[1].hand).toHaveLength(5);
    expect(accepted.winnerId).toBe(provisional.players[0].id);

    // Challenging a final Wild Draw Four is always honest -> draws 6, offender wins.
    const challenged = challengeWild4(provisional, 1);
    expect(challenged.pendingChallenge).toBeUndefined();
    expect(challenged.players[1].hand).toHaveLength(7);
    expect(challenged.winnerId).toBe(provisional.players[0].id);
  });

  it("clears pendingChallenge when stacked and never allows it in All Wild", () => {
    expect(
      validateGameRules({ ...ALL_WILD_RULES, challengeWild4: true })
        .challengeWild4,
    ).toBe(false);

    const w4a = card("w4a", "wild", "wild4");
    const w4b = card("w4b", "wild", "wild4");
    const state = makeTable(
      [w4a, card("r3", "red", "3")],
      [w4b, card("g2", "green", "2")],
      {
        stackWild4: true,
      },
    );
    const first = playCard(state, 0, w4a.id, "green");
    expect(first.pendingChallenge).toBeDefined();
    expect(isChallengeableWild4Play(first)).toBe(false);

    const stacked = playCard(first, 1, w4b.id, "blue");
    expect(stacked.pendingChallenge).toBeUndefined();
    expect(stacked.pendingDraw).toBe(8);
  });

  it("round-trips a valid pendingChallenge through saved rounds and rejects bad ones", () => {
    const base = initializeGame(["Alice", "Bob"], {
      ...CLASSIC_RULES,
      challengeWild4: true,
      allowStartingActionCard: false,
    });
    const w4 = base.drawPile.find((entry) => entry.value === "wild4");
    expect(w4).toBeDefined();
    const rest = base.drawPile.filter((entry) => entry.id !== w4!.id);
    const activeColor = base.discardPile.at(-1)!.color;
    const ready: GameState = {
      ...base,
      currentPlayerIndex: 0,
      players: [
        { ...base.players[0], hand: [w4!, ...base.players[0].hand] },
        { ...base.players[1], isBot: true },
      ],
      drawPile: rest,
      activeColor: activeColor === "wild" ? "red" : activeColor,
    };
    const pending = playCard(ready, 0, w4!.id, "blue");
    expect(pending.pendingChallenge).toBeDefined();

    const parsed = parseSavedRound(
      JSON.stringify({ version: 1, game: pending }),
    );
    expect(parsed?.pendingChallenge).toEqual(pending.pendingChallenge);

    // Provisional last-card Wild Draw Four challenge also recovers cleanly.
    const provisional: GameState = {
      ...ready,
      players: [{ ...ready.players[0], hand: [w4!] }, ready.players[1]],
      drawPile: [...ready.drawPile, ...base.players[0].hand],
    };
    const provisionalPending = playCard(provisional, 0, w4!.id, "blue");
    expect(provisionalPending.winnerId).toBeNull();
    expect(
      parseSavedRound(JSON.stringify({ version: 1, game: provisionalPending }))
        ?.pendingChallenge,
    ).toEqual(provisionalPending.pendingChallenge);

    const broken = {
      ...pending,
      pendingChallenge: {
        ...pending.pendingChallenge!,
        playerId: pending.players[0].id,
      },
    };
    expect(
      parseSavedRound(JSON.stringify({ version: 1, game: broken })),
    ).toBeNull();
  });
});

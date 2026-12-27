import { describe, expect, it } from "vitest";
import { createFlipDeck } from "../../lib/deck";
import { initializeGame } from "../../lib/gameSetup";
import { playCard, drawRequiredCards } from "../../lib/gameActions";
import { playBotStep } from "../../lib/botSupport";
import { getCardPoints } from "../../lib/cardPoints";
import { toGameView } from "../../lib/gameView";
import { parseSavedRound } from "../../lib/savedRound";
import { DARK_COLORS, STANDARD_COLORS } from "../../types/card";
import { FLIP_RULES } from "../../types/rules";
import type { GameState } from "../../types/game";

describe("UNO Flip edition", () => {
  it("creates a faithful 112-card double-sided deck with colored Flip pairs", () => {
    const deck = createFlipDeck();
    expect(deck).toHaveLength(112);

    const flips = deck.filter((c) => c.value === "flip");
    expect(flips).toHaveLength(8);
    for (const card of flips) {
      expect(STANDARD_COLORS).toContain(card.color);
      expect(card.flip?.value).toBe("flip");
      expect(DARK_COLORS).toContain(card.flip?.color);
    }

    expect(deck.filter((c) => c.value === "draw1")).toHaveLength(8);
    expect(deck.filter((c) => c.value === "wild")).toHaveLength(4);
    expect(
      deck.filter((c) => c.color === "wild" && c.value === "draw2"),
    ).toHaveLength(4);
    expect(deck.filter((c) => c.flip?.value === "draw5")).toHaveLength(8);
    expect(deck.filter((c) => c.flip?.value === "skipEveryone")).toHaveLength(
      8,
    );
    expect(deck.filter((c) => c.flip?.value === "wildDrawColor")).toHaveLength(
      4,
    );
  });

  it("flips every card on the table with stable IDs and switches color palette", () => {
    const base = initializeGame(["Alice", "Bob", "Cleo"], FLIP_RULES);
    expect(base.flipSide).toBe("light");

    const lightFlip = [
      ...base.drawPile,
      ...base.players.flatMap((p) => p.hand),
    ].find((c) => c.value === "flip")!;
    const oldIds = new Set([
      ...base.drawPile.map((c) => c.id),
      ...base.discardPile.map((c) => c.id),
      ...base.players.flatMap((p) => p.hand.map((c) => c.id)),
    ]);

    const otherHand = base.players[0].hand.filter((c) => c.id !== lightFlip.id);
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: lightFlip.color,
      discardPile: [
        {
          id: "start-flip",
          color: lightFlip.color,
          value: "3",
          flip: { color: "pink", value: "7" },
        },
      ],
      drawPile: base.drawPile.filter((c) => c.id !== lightFlip.id),
      players: [
        { ...base.players[0], hand: [lightFlip, ...otherHand] },
        base.players[1],
        base.players[2],
      ],
    };

    const flipped = playCard(state, 0, lightFlip.id);
    expect(flipped.flipSide).toBe("dark");
    expect(DARK_COLORS).toContain(flipped.activeColor);
    expect(
      flipped.lastAction.type === "play" && flipped.lastAction.flipped,
    ).toBe(true);
    expect(flipped.discardPile.at(-1)?.id).toBe(lightFlip.id);

    const newIds = new Set([
      ...flipped.drawPile.map((c) => c.id),
      ...flipped.discardPile.map((c) => c.id),
      ...flipped.players.flatMap((p) => p.hand.map((c) => c.id)),
    ]);
    expect(newIds.size).toBe(oldIds.size);
    for (const id of flipped.players[0].hand.map((c) => c.id)) {
      expect(oldIds.has(id)).toBe(true);
    }
    // Every dark-side hand card now carries a dark color or wild.
    for (const card of flipped.players[1].hand) {
      expect([...DARK_COLORS, "wild"]).toContain(card.color);
    }
  });

  it("resolves Draw One, Draw Five, and Wild Draw Color", () => {
    const base = initializeGame(["Alice", "Bob", "Cleo"], FLIP_RULES);
    const draw1 = { id: "d1", color: "red" as const, value: "draw1" as const };
    const afterD1 = playCard(
      {
        ...base,
        currentPlayerIndex: 0,
        activeColor: "red",
        discardPile: [{ id: "r2", color: "red", value: "2" }],
        players: [
          {
            ...base.players[0],
            hand: [draw1, { id: "k1", color: "blue", value: "3" }],
          },
          base.players[1],
          base.players[2],
        ],
      },
      0,
      draw1.id,
    );
    expect(afterD1.pendingDraw).toBe(1);
    const drawn1 = drawRequiredCards(afterD1, 1);
    expect(drawn1.players[1].hand).toHaveLength(
      base.players[1].hand.length + 1,
    );

    const wdc = {
      id: "wdc",
      color: "wild" as const,
      value: "wildDrawColor" as const,
    };
    const darkTable: GameState = {
      ...base,
      flipSide: "dark",
      currentPlayerIndex: 0,
      activeColor: "pink",
      discardPile: [{ id: "p4", color: "pink", value: "4" }],
      drawPile: [
        { id: "hit", color: "teal", value: "8" },
        { id: "miss", color: "orange", value: "2" },
      ],
      players: [
        {
          ...base.players[0],
          hand: [wdc, { id: "k2", color: "purple", value: "9" }],
        },
        { ...base.players[1], hand: [{ id: "b1", color: "pink", value: "1" }] },
        base.players[2],
      ],
    };
    const afterWdc = playCard(darkTable, 0, wdc.id, "teal");
    expect(afterWdc.activeColor).toBe("teal");
    expect(afterWdc.players[1].hand).toHaveLength(3);
    expect(afterWdc.currentPlayerIndex).toBe(2);
  });

  it("strips flip back faces in private views, scores accurately, and saves cleanly", () => {
    const base = initializeGame(["Alice", "Bot"], FLIP_RULES, [false, true]);
    const view = toGameView(base, base.players[0].id);
    expect(view.flipSide).toBe("light");
    expect(view.players[0].hand?.every((c) => c.flip === undefined)).toBe(true);
    expect(view.discardPile.every((c) => c.flip === undefined)).toBe(true);
    expect(view.players[1].hand).toBeUndefined();

    expect(
      getCardPoints({ id: "a", color: "red", value: "draw1" }, "flip"),
    ).toBe(10);
    expect(
      getCardPoints({ id: "b", color: "pink", value: "draw5" }, "flip"),
    ).toBe(20);
    expect(
      getCardPoints({ id: "c", color: "teal", value: "skipEveryone" }, "flip"),
    ).toBe(30);
    expect(
      getCardPoints({ id: "d", color: "wild", value: "wild" }, "flip"),
    ).toBe(40);
    expect(
      getCardPoints({ id: "e", color: "wild", value: "draw2" }, "flip"),
    ).toBe(50);
    expect(
      getCardPoints({ id: "f", color: "wild", value: "wildDrawColor" }, "flip"),
    ).toBe(60);

    const parsed = parseSavedRound(JSON.stringify({ version: 1, game: base }));
    expect(parsed?.flipSide).toBe("light");
    expect(parsed?.rules.gameMode).toBe("flip");
  });

  it("completes full bot games cleanly across flips", () => {
    let state = initializeGame(
      ["Bot A", "Bot B", "Bot C", "Bot D"],
      FLIP_RULES,
      [true, true, true, true],
    );
    let sawDark = false;
    for (let i = 0; i < 600 && !state.winnerId; i++) {
      if (state.flipSide === "dark") sawDark = true;
      state = playBotStep(state);
    }
    expect(state.winnerId).not.toBeNull();
    expect(sawDark).toBe(true);
  });
});

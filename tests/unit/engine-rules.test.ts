import { describe, expect, it } from 'vitest';
import {
  callOutUno,
  chooseRouletteColor,
  declareUno,
  drawOneCard,
  drawRequiredCards,
  passTurn,
  playCard,
} from '../../lib/gameActions';
import {
  canDeclareUno,
  canPlayCard,
  getCardPlayChoices,
  getPlayableCards,
  getStackResponseLabel,
} from '../../lib/gameRules';
import { createGameDeck, initializeGame } from '../../lib/gameSetup';
import { validateGameRules } from '../../lib/validateGameRules';
import {
  ALL_WILD_RULES,
  CLASSIC_RULES,
  NO_MERCY_RULES,
} from '../../types/rules';
import type { Card } from '../../types/card';
import type { GameState } from '../../types/game';

function card(id: string, color: Card['color'], value: Card['value']): Card {
  return { id, color, value };
}

describe('UNO engine setup & rules validation', () => {
  it('deals 7 cards per player and conserves full classic deck', () => {
    const state = initializeGame(['Alice', 'Bob', 'Cleo'], {
      allowStartingActionCard: false,
    });
    expect(state.players).toHaveLength(3);
    for (const p of state.players) {
      expect(p.hand).toHaveLength(7);
    }
    const expectedDeck = createGameDeck(validateGameRules(CLASSIC_RULES));
    const totalInGame =
      state.drawPile.length +
      state.discardPile.length +
      state.players.reduce((sum, p) => sum + p.hand.length, 0);
    expect(totalInGame).toBe(expectedDeck.length);
  });

  it('rejects out-of-range starting hand sizes and invalid modes cleanly', () => {
    expect(() => validateGameRules({ startingHandSize: 0 })).toThrow();
    expect(() => validateGameRules({ startingHandSize: 25 })).toThrow();
    expect(() =>
      validateGameRules({ gameMode: 'no_mercy', eliminationHandLimit: 0 }),
    ).not.toThrow();
  });

  it('leaves input GameState unmutated across actions', () => {
    const base = initializeGame(['Alice', 'Bob'], {
      allowStartingActionCard: false,
    });
    const top = base.discardPile.at(-1)!;
    const match = card('m-1', top.color, '3');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      players: [
        { ...base.players[0], hand: [match, card('x-1', 'blue', '9')] },
        base.players[1],
      ],
    };
    const snapshot = JSON.stringify(state);
    const next = playCard(state, 0, match.id);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(next.players[0].hand).toHaveLength(1);
    expect(next.discardPile.at(-1)?.id).toBe(match.id);
  });
});

describe('Color matching, stacking, No Mercy & All Wild', () => {
  it('stacks Draw 2 and Wild +4 only when enabled by rules', () => {
    const base = initializeGame(['Alice', 'Bob', 'Cleo'], {
      allowStartingActionCard: false,
      stackDraw2: true,
      stackWild4: true,
      allowWild4OnDraw2: true,
    });
    const p0d2 = card('p0-d2', 'red', 'draw2');
    const p1d2 = card('p1-d2', 'blue', 'draw2');
    const p2w4 = card('p2-w4', 'wild', 'wild4');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '4')],
      players: [
        { ...base.players[0], hand: [p0d2, card('a2', 'red', '1')] },
        { ...base.players[1], hand: [p1d2, card('b2', 'green', '6')] },
        { ...base.players[2], hand: [p2w4, card('c2', 'yellow', '7')] },
      ],
    };
    const s1 = playCard(state, 0, p0d2.id);
    expect(s1.pendingDraw).toBe(2);
    expect(s1.pendingDrawType).toBe('draw2');
    expect(getStackResponseLabel(s1)).toContain('+2');
    expect(canPlayCard(p1d2, s1, 1)).toBe(true);

    const s2 = playCard(s1, 1, p1d2.id);
    expect(s2.pendingDraw).toBe(4);
    expect(canPlayCard(p2w4, s2, 2)).toBe(true);

    const s3 = playCard(s2, 2, p2w4.id, 'green');
    expect(s3.pendingDraw).toBe(8);
    expect(s3.activeColor).toBe('green');

    const drawn = drawRequiredCards(s3, 0);
    expect(drawn.pendingDraw).toBe(0);
    expect(drawn.players[0].hand).toHaveLength(9);
  });

  it('enforces No Mercy elimination when a hand hits the hand limit', () => {
    const base = initializeGame(['Alice', 'Bob'], NO_MERCY_RULES);
    const draw4Card = card('p0-d4', 'red', 'draw4');
    const bobFiller = Array.from({ length: 22 }, (_, i) =>
      card(`bob-${i}`, 'blue', '5'),
    );
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '2')],
      players: [
        { ...base.players[0], hand: [draw4Card, card('p0-keep', 'red', '8')] },
        { ...base.players[1], hand: bobFiller },
      ],
    };
    const s1 = playCard(state, 0, draw4Card.id);
    const s2 = drawRequiredCards(s1, 1);
    expect(s2.players[1].eliminated).toBe(true);
    expect(s2.players[1].hand).toHaveLength(0);
    expect(s2.winnerId).toBe(s2.players[0].id);
  });

  it('routes Wild Color Roulette choice to the target player', () => {
    const base = initializeGame(['Alice', 'Bob'], NO_MERCY_RULES);
    const roulette = card('p0-r', 'wild', 'wildColorRoulette');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '5')],
      players: [
        { ...base.players[0], hand: [roulette, card('p0-9', 'blue', '9')] },
        { ...base.players[1], hand: [card('p1-7', 'green', '7')] },
      ],
    };
    const waiting = playCard(state, 0, roulette.id);
    expect(waiting.pendingRoulette?.playerId).toBe(waiting.players[1].id);
    expect(waiting.currentPlayerIndex).toBe(1);

    const resolved = chooseRouletteColor(waiting, 1, 'blue');
    expect(resolved.pendingRoulette).toBeUndefined();
    expect(resolved.activeColor).toBe('blue');
    expect(resolved.players[1].hand.length).toBeGreaterThan(1);
    expect(resolved.currentPlayerIndex).toBe(0);
  });

  it('treats every card as playable in All Wild mode', () => {
    const base = initializeGame(['Alice', 'Bob', 'Cleo'], ALL_WILD_RULES);
    const wildSkip2 = card('ws2', 'wild', 'wildSkip2');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      players: [
        { ...base.players[0], hand: [wildSkip2, card('w1', 'wild', 'wild')] },
        base.players[1],
        base.players[2],
      ],
    };
    expect(getPlayableCards(state.players[0].hand, state, 0)).toHaveLength(2);
    const next = playCard(state, 0, wildSkip2.id);
    expect(next.currentPlayerIndex).toBe(0);
  });
});

describe('Pair play, UNO penalties, finish restrictions, and draw/pass', () => {
  it('supports pair play from either card and enforces exact-match option', () => {
    const red8 = card('red-8', 'red', '8');
    const blue8 = card('blue-8', 'blue', '8');
    const red8copy = card('red-8b', 'red', '8');
    const base = initializeGame(['Alice', 'Bob'], {
      allowDoublePlaySameNumber: true,
      allowDoublePlayExactMatchOnly: false,
      allowStartingActionCard: false,
    });
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '4')],
      players: [
        {
          ...base.players[0],
          hand: [red8, blue8, card('keep', 'green', '3')],
        },
        base.players[1],
      ],
    };
    const blueChoices = getCardPlayChoices(state, 0, blue8);
    expect(blueChoices).toHaveLength(1);
    expect(blueChoices[0].cards.map((c) => c.id)).toEqual([red8.id, blue8.id]);

    const afterPair = playCard(state, 0, red8.id, undefined, {
      secondCardId: blue8.id,
      declareUno: true,
    });
    expect(afterPair.players[0].hand).toHaveLength(1);
    expect(afterPair.players[0].saidUno).toBe(true);
    expect(afterPair.activeColor).toBe('blue');

    const exactOnly: GameState = {
      ...state,
      rules: { ...state.rules, allowDoublePlayExactMatchOnly: true },
      players: [
        {
          ...state.players[0],
          hand: [red8, blue8, red8copy, card('keep', 'green', '3')],
        },
        state.players[1],
      ],
    };
    const exactChoices = getCardPlayChoices(exactOnly, 0, red8);
    const pairChoice = exactChoices.find((c) => c.secondCardId);
    expect(pairChoice?.secondCardId).toBe(red8copy.id);
  });

  it('prevents winning on an action card when canFinishWithActionCard is false', () => {
    const base = initializeGame(['Alice', 'Bob'], {
      canFinishWithActionCard: false,
    });
    const finalSkip = card('s-1', 'red', 'skip');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '5')],
      players: [
        { ...base.players[0], hand: [finalSkip] },
        base.players[1],
      ],
    };
    expect(canPlayCard(finalSkip, state, 0)).toBe(false);
    expect(() => playCard(state, 0, finalSkip.id)).toThrow();
  });

  it('draws, passes when drawn card is skipped, and applies UNO catch-out', () => {
    const base = initializeGame(['Alice', 'Bob'], {
      mustDeclareUno: true,
      allowStartingActionCard: false,
    });
    const p1Card = card('b-single', 'green', '2');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '5')],
      drawPile: [card('drawn-blue', 'blue', '9'), ...base.drawPile],
      players: [
        {
          ...base.players[0],
          hand: [card('a1', 'yellow', '1'), card('a2', 'green', '3')],
        },
        { ...base.players[1], hand: [p1Card], saidUno: false },
      ],
    };
    const caught = callOutUno(state, 0, 1);
    expect(caught.players[1].hand).toHaveLength(3);

    const afterDraw = drawOneCard(caught, 0);
    expect(afterDraw.drawnThisTurn).toBe(true);
    const passed = passTurn(afterDraw, 0);
    expect(passed.drawnThisTurn).toBe(false);
    expect(passed.currentPlayerIndex).toBe(1);

    expect(
      canDeclareUno(
        {
          ...base,
          currentPlayerIndex: 0,
          activeColor: 'red',
          discardPile: [card('top2', 'red', '4')],
          players: [
            {
              ...base.players[0],
              hand: [card('r1', 'red', '1'), card('b2', 'blue', '2')],
            },
            base.players[1],
          ],
        },
        0,
      ),
    ).toBe(true);

    const declared = declareUno(
      {
        ...base,
        currentPlayerIndex: 0,
        players: [
          { ...base.players[0], hand: [card('last', 'red', '4')] },
          base.players[1],
        ],
      },
      0,
    );
    expect(declared.players[0].saidUno).toBe(true);
  });
});

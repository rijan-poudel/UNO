import { describe, expect, it } from 'vitest';
import { getBotMove, playBotStep } from '../../lib/botSupport';
import { initializeGame } from '../../lib/gameSetup';
import { NO_MERCY_RULES, ALL_WILD_RULES } from '../../types/rules';
import type { Card } from '../../types/card';
import type { GameState } from '../../types/game';

function card(id: string, color: Card['color'], value: Card['value']): Card {
  return { id, color, value };
}

describe('Bot decision logic & pair play', () => {
  it('saves wilds when tactical and selects highest-count non-wild color', () => {
    const base = initializeGame(['Bot', 'Alice'], {
      botDifficulty: 'tactical',
      allowStartingActionCard: false,
    });
    const wild = card('w1', 'wild', 'wild');
    const red7 = card('r7', 'red', '7');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '2')],
      players: [
        {
          ...base.players[0],
          isBot: true,
          hand: [wild, red7, card('g1', 'green', '1'), card('g3', 'green', '3')],
        },
        base.players[1],
      ],
    };
    const move = getBotMove(state, 0);
    expect(move).toEqual({ action: 'play', cardId: red7.id, chosenColor: undefined });
  });

  it('plays matching-number pairs when Double Play is active and favors remaining color', () => {
    const base = initializeGame(['Bot', 'Alice'], {
      botDifficulty: 'tactical',
      allowDoublePlaySameNumber: true,
      allowStartingActionCard: false,
    });
    const red8 = card('r8', 'red', '8');
    const blue8 = card('b8', 'blue', '8');
    const green8 = card('g8', 'green', '8');
    const state: GameState = {
      ...base,
      currentPlayerIndex: 0,
      activeColor: 'red',
      discardPile: [card('top', 'red', '4')],
      players: [
        {
          ...base.players[0],
          isBot: true,
          hand: [
            red8,
            blue8,
            green8,
            card('g2', 'green', '2'),
            card('g5', 'green', '5'),
          ],
        },
        base.players[1],
      ],
    };
    const move = getBotMove(state, 0);
    expect(move.action).toBe('play');
    if (move.action === 'play') {
      expect(move.cardId).toBe(red8.id);
      expect(move.secondCardId).toBe(green8.id);
    }
    const next = playBotStep(state);
    expect(next.players[0].hand).toHaveLength(3);
    expect(next.activeColor).toBe('green');
  });

  it('completes full bot-vs-bot rounds cleanly in Classic, No Mercy, and All Wild', () => {
    for (const rules of [
      { botDifficulty: 'standard' as const },
      NO_MERCY_RULES,
      ALL_WILD_RULES,
    ]) {
      let state = initializeGame(['Bot 1', 'Bot 2', 'Bot 3', 'Bot 4'], rules);
      state = {
        ...state,
        players: state.players.map((p) => ({ ...p, isBot: true })),
      };
      let steps = 0;
      while (!state.winnerId && steps < 500) {
        state = playBotStep(state);
        steps += 1;
      }
      expect(state.winnerId).toBeTruthy();
      expect(steps).toBeLessThan(500);
    }
  });
});

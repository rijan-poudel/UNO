// ============================================================
// lib/botSupport.ts
// Simple deterministic bot strategy layer.
//
// Strategy returns recommendations; playBotStep applies one through
// the immutable engine for local, online and unattended human seats.
// ============================================================

import type { Card, CardColor } from '../types/card';
import type { GameState } from '../types/game';
import { getSideColors } from '../types/card';
import { areTeammates, isTeamGame } from './teams';
import { getCardPlayChoices, getPlayableCards } from './gameRules';
import { getNextPlayerIndex } from './turns';
import {
  callOutUno,
  challengeWild4,
  chooseRouletteColor,
  declareUno,
  drawOneCard,
  drawRequiredCards,
  passTurn,
  playCard,
} from './gameActions';
import { canChallengeWild4 } from './gameRules';
import type { BotDifficulty } from '../types/rules';

export const BOT_DIFFICULTY_OPTIONS = [
  {
    value: 'casual',
    label: 'Casual',
    description: 'Plays the first matching card.',
  },
  {
    value: 'standard',
    label: 'Standard',
    description: 'Favors action cards and high numbers.',
  },
  {
    value: 'tactical',
    label: 'Tactical',
    description: 'Saves wilds, builds color runs and watches hand counts.',
  },
] satisfies Array<{ value: BotDifficulty; label: string; description: string }>;

export function getBotDifficultyLabel(
  value: BotDifficulty = 'standard',
): string {
  return (
    BOT_DIFFICULTY_OPTIONS.find((option) => option.value === value)?.label ??
    'Standard'
  );
}

// ── Bot action descriptor ─────────────────────────────────────────────────────

/**
 * A serializable recommendation returned by getBotMove().
 *
 * action 'play'  → call playCard(state, playerIndex, cardId, chosenColor)
 * action 'draw'  → call drawOneCard(state, playerIndex), then passTurn()
 * action 'drawRequired' → call drawRequiredCards(state, playerIndex)
 */
export type BotAction =
  | {
      action: 'play';
      cardId: string;
      chosenColor?: CardColor;
      secondCardId?: string;
      targetPlayerId?: string;
    }
  | { action: 'draw' }
  | { action: 'pass' }
  | { action: 'drawRequired' };

// ── Color preference helper ───────────────────────────────────────────────────

/**
 * Returns the non-wild color the bot holds the most of.
 * Ties are broken in color-array order (red > yellow > green > blue).
 * Falls back to 'red' when the hand contains only wild cards.
 */
export function getBotPreferredColor(
  hand: Card[],
  side: 'light' | 'dark' = 'light',
): CardColor {
  const palette = getSideColors(side);
  const counts: Record<string, number> = {};
  for (const color of palette) counts[color] = 0;

  for (const card of hand) {
    if (card.color !== 'wild' && counts[card.color] !== undefined) {
      counts[card.color] += 1;
    }
  }

  let best: CardColor = palette[0];
  let bestCount = -1;

  for (const color of palette) {
    if (counts[color] > bestCount) {
      bestCount = counts[color];
      best = color;
    }
  }

  return best;
}

// ── Card scoring heuristics ───────────────────────────────────────────────────

/**
 * A simple scoring function to rank cards by desirability.
 * Higher score = play this card sooner.
 *
 * Priority order:
 *   draw4 > draw2 > skip > reverse > wild > numbered cards (higher number = better)
 *
 * A more sophisticated bot can replace this with utility-based scoring.
 */
function scoreCard(card: Card): number {
  switch (card.value) {
    case 'wildDrawColor':
      return 115;
    case 'wildDraw10':
      return 120;
    case 'wildDraw6':
      return 110;
    case 'wildReverseDraw4':
      return 105;
    case 'draw5':
      return 102;
    case 'wild4':
      return 100;
    case 'draw1':
      return 70;
    case 'flip':
      return 62;
    case 'draw4':
      return 95;
    case 'shuffle':
      return 92;
    case 'skipEveryone':
      return 90;
    case 'wildColorRoulette':
      return 88;
    case 'wildTargetDraw2':
      return 85;
    case 'wildForcedSwap':
      return 84;
    case 'draw2':
      return 80;
    case 'discardAll':
      return 76;
    case 'wildSkip2':
      return 75;
    case 'skip':
      return 70;
    case 'reverse':
      return 60;
    case 'wild':
      return 50;
    default: {
      // Number cards: prefer higher numbers (more points removed from hand)
      const n = parseInt(card.value, 10);
      return isNaN(n) ? 0 : n;
    }
  }
}

// Tactical strategy uses only this hand and public counts, never opponents'
// faces or the draw pile. No simulation through the authoritative hidden deck.
function scoreTacticalCard(card: Card, hand: Card[], state: GameState): number {
  const remaining = hand.filter(
    (entry) =>
      entry.id !== card.id &&
      !(card.value === 'discardAll' && entry.color === card.color),
  );
  if (remaining.length === 0) return 10_000;
  if (card.value === 'shuffle') {
    const total =
      state.players.reduce((sum, player) => sum + player.hand.length, 0) - 1;
    return 45 * (hand.length - Math.ceil(total / state.players.length));
  }
  const color =
    card.color === 'wild' ? getBotPreferredColor(remaining) : card.color;
  let score = (hand.length - remaining.length) * 50;
  score += remaining.filter((entry) => entry.color === color).length * 6;
  if (card.value === 'wild') score -= 25;
  else if (card.value === 'wild4') score -= 12;
  else if (['draw2', 'skip', 'reverse'].includes(card.value)) score += 8;
  else if (/^\d$/.test(card.value)) score += Number(card.value);

  const nextCount = state.players[getNextPlayerIndex(state)].hand.length;
  const previousCount =
    state.players[getNextPlayerIndex(state, -1)].hand.length;
  if (nextCount <= 2) {
    if (card.value === 'draw2' || card.value === 'wild4') score += 65;
    if (card.value === 'skip') score += 60;
    if (
      card.value === 'reverse' &&
      (state.players.length === 2
        ? state.rules.reverseActsAsSkipInTwoPlayer
        : previousCount > 2)
    )
      score += 60;
  } else if (
    card.value === 'reverse' &&
    state.players.length > 2 &&
    previousCount <= 2
  ) {
    score -= 30;
  }
  return score;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns the bot's recommended action for `playerIndex` in the given state.
 *
 * Standard strategy (greedy):
 *   1. If there is a pending forced draw — recommend drawing required cards.
 *   2. Find all playable cards in the bot's hand.
 *   3. If at least one exists, play the highest-scoring playable card.
 *      - If it is a wild, choose the color the bot holds the most of.
 *   4. If no card is playable, recommend drawing one card.
 *
 * The bot's recommendation is pure data — it does not mutate state.
 */
export function getBotMove(state: GameState, playerIndex: number): BotAction {
  if (playerIndex !== state.currentPlayerIndex) {
    throw new Error(`It is not player ${playerIndex}'s turn.`);
  }

  const player = state.players[playerIndex];

  // ── Forced draw takes priority ────────────────────────────────────────────
  if (state.pendingDraw > 0) {
    const playable = getPlayableCards(player.hand, state, playerIndex);
    if (playable.length === 0) {
      // No valid stack card — must draw.
      return { action: 'drawRequired' };
    }
    // Has a valid stack card — fall through to the play-card logic below.
  }

  // ── Find best playable card ───────────────────────────────────────────────
  const playable = getPlayableCards(player.hand, state, playerIndex);

  if (playable.length === 0) {
    return { action: state.drawnThisTurn ? 'pass' : 'draw' };
  }

  const difficulty = state.rules.botDifficulty ?? 'standard';
  const rivals = state.players.filter(
    (entry, i) => i !== playerIndex && !entry.eliminated,
  );
  const smallestRivalHand = Math.min(
    ...rivals.map((entry) => entry.hand.length),
  );
  // Cards this seat keeps when the candidate leaves the hand.
  const kept = player.hand.length - 1;
  /** Harm a greedy score cannot see: swaps that grow this hand, self-draws. */
  const selfHarm = (card: Card): number => {
    // With two survivors the Wild Reverse Draw Four skips the rival and
    // makes this seat draw four.
    if (
      card.value === 'wildReverseDraw4' &&
      rivals.length === 1 &&
      player.hand.length > 1
    )
      return 500;
    if (
      (state.rules.sevenZero && card.value === '7') ||
      card.value === 'wildForcedSwap'
    )
      return smallestRivalHand > kept ? 500 : 0;
    return 0;
  };
  const baseScore = (card: Card) =>
    difficulty === 'tactical'
      ? scoreTacticalCard(card, player.hand, state)
      : scoreCard(card);
  /**
   * A Draw Four played against the color is a bluff the next player may call.
   * From public information it is only worth the risk against a rival about
   * to go out; casual seats never weigh it.
   */
  const bluffCost = (card: Card): number => {
    if (
      card.value !== 'wild4' ||
      !state.rules.challengeWild4 ||
      state.rules.gameMode === 'all_wild' ||
      state.pendingDraw > 0 ||
      !player.hand.some((entry) => entry.color === state.activeColor)
    )
      return 0;
    const nextCount = state.players[getNextPlayerIndex(state)].hand.length;
    return nextCount <= 2 ? 0 : difficulty === 'tactical' ? 60 : 100;
  };
  const best =
    difficulty === 'casual'
      ? playable[0]
      : playable
          .map((card) => ({
            card,
            value: baseScore(card) - selfHarm(card) - bluffCost(card),
          }))
          .sort((a, b) => b.value - a.value)[0].card;

  // Every legal play would hurt this seat: take the cards instead of throwing.
  if (difficulty !== 'casual' && playable.every((card) => selfHarm(card) > 0)) {
    if (state.pendingDraw > 0) return { action: 'drawRequired' };
    // Draw-until-playable tables forbid passing a playable drawn card.
    if (state.drawnThisTurn) {
      if (!state.rules.drawUntilPlayable) return { action: 'pass' };
    } else {
      return { action: 'draw' };
    }
  }

  const chosenColor =
    best.color === 'wild' && state.rules.gameMode !== 'all_wild'
      ? getBotPreferredColor(player.hand, state.flipSide)
      : undefined;

  let targetPlayerId: string | undefined;
  if (
    (state.rules.sevenZero && best.value === '7') ||
    best.value === 'wildForcedSwap' ||
    best.value === 'wildTargetDraw2'
  ) {
    let minCards = Infinity;
    for (let i = 0; i < state.players.length; i++) {
      if (i === playerIndex || state.players[i].eliminated) continue;
      // Never target a teammate with a forced draw or hand swap.
      if (
        isTeamGame(state) &&
        areTeammates(state.players, player.id, state.players[i].id)
      )
        continue;
      if (state.players[i].hand.length < minCards) {
        minCards = state.players[i].hand.length;
        targetPlayerId = state.players[i].id;
      }
    }
  }

  let secondCardId: string | undefined;
  if (
    difficulty !== 'casual' &&
    state.rules.allowDoublePlaySameNumber &&
    !state.drawnThisTurn &&
    state.pendingDraw === 0
  ) {
    const pairChoices = getCardPlayChoices(state, playerIndex, best).filter(
      (choice) =>
        Boolean(choice.secondCardId) &&
        choice.cards.length === 2 &&
        choice.cards[0].id === best.id,
    );
    if (pairChoices.length > 0) {
      const preferredColor = getBotPreferredColor(
        player.hand.filter((card) => card.id !== best.id),
      );
      const ranked = [...pairChoices].sort((a, b) => {
        const aMatches = a.cards[1].color === preferredColor ? 1 : 0;
        const bMatches = b.cards[1].color === preferredColor ? 1 : 0;
        return bMatches - aMatches;
      });
      secondCardId = ranked[0].secondCardId;
    }
  }

  return {
    action: 'play',
    cardId: best.id,
    chosenColor,
    ...(secondCardId ? { secondCardId } : {}),
    ...(targetPlayerId ? { targetPlayerId } : {}),
  };
}

// Public round/seat data keeps the decision deterministic across controllers.
function botRemembersUno(game: GameState, index: number): boolean {
  const player = game.players[index];
  if (!player.isBot) return true; // Unattended human seats keep the existing safety net.
  let hash = 2166136261;
  for (const character of `${game.roundId ?? ''}:${game.turnCount}:${player.id}`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  const missPercent = { casual: 35, standard: 15, tactical: 5 }[
    game.rules.botDifficulty ?? 'standard'
  ];
  return (hash >>> 0) % 100 >= missPercent;
}

/**
 * Whether a bot tests the Draw Four aimed at it. The decision uses only public
 * information — a seat about to go out is the bluff worth catching — and stays
 * deterministic for a given turn. Unattended human seats take the cards.
 */
function botChallenges(game: GameState, index: number): boolean {
  const player = game.players[index];
  const offender = game.players.find(
    (entry) => entry.id === game.pendingChallenge?.offenderId,
  );
  if (!player.isBot || !offender) return false;
  if (isTeamGame(game) && areTeammates(game.players, player.id, offender.id))
    return false;
  const base = { casual: 25, standard: 40, tactical: 55 }[
    game.rules.botDifficulty ?? 'standard'
  ];
  const chance = Math.min(85, base + (offender.hand.length <= 1 ? 30 : 0));
  let hash = 2166136261;
  for (const character of `${game.roundId ?? ''}:${game.turnCount}:${player.id}:challenge`) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return (hash >>> 0) % 100 < chance;
}

function applyMove(
  state: GameState,
  index: number,
  move: BotAction,
): GameState {
  if (move.action === 'drawRequired') return drawRequiredCards(state, index);
  if (move.action === 'pass') return passTurn(state, index);
  if (move.action === 'draw') return drawOneCard(state, index);
  return playCard(state, index, move.cardId, move.chosenColor, {
    secondCardId: move.secondCardId,
    targetPlayerId: move.targetPlayerId,
  });
}

/** The most conservative legal step from any reachable position. */
function safestMove(state: GameState, index: number): GameState {
  if (state.pendingDraw > 0) return drawRequiredCards(state, index);
  if (state.drawnThisTurn) return passTurn(state, index);
  try {
    return drawOneCard(state, index);
  } catch {
    return passTurn(state, index);
  }
}

/** Execute one recommendation, publishing draws before any follow-up play. */
export function playBotStep(game: GameState): GameState {
  if (game.winnerId) return game;
  const index = game.currentPlayerIndex;
  if (game.pendingRoulette)
    return chooseRouletteColor(
      game,
      index,
      getBotPreferredColor(game.players[index].hand, game.flipSide),
    );
  if (canChallengeWild4(game, index) && botChallenges(game, index))
    return challengeWild4(game, index);
  // A knocked-out seat can never be caught out; accusing one throws.
  const target = game.players.findIndex(
    (player, seat) =>
      seat !== index &&
      !player.eliminated &&
      !(
        isTeamGame(game) &&
        areTeammates(game.players, game.players[index].id, player.id)
      ) &&
      player.hand.length === 1 &&
      !player.saidUno,
  );
  const state = target < 0 ? game : callOutUno(game, index, target);
  if (state.winnerId) return state;
  let next: GameState;
  try {
    next = applyMove(state, index, getBotMove(state, index));
  } catch (error) {
    // A rejected recommendation must never freeze the table.
    if (process.env.NODE_ENV !== 'production')
      console.error(
        '[bot] move rejected; playing the safest legal move',
        error,
      );
    next = safestMove(state, index);
  }

  if (
    !next.winnerId &&
    next.rules.mustDeclareUno &&
    next.players[index].hand.length === 1 &&
    !next.players[index].saidUno &&
    botRemembersUno(game, index)
  ) {
    const declared = declareUno(next, index);
    return next.lastAction.type === 'play'
      ? { ...declared, lastAction: { ...next.lastAction, declaredUno: true } }
      : declared;
  }
  return next;
}

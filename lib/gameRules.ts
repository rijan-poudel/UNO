// ============================================================
// lib/gameRules.ts
// Play-validation logic and double-play combo detection.
// Pure functions — no state mutation.
// ============================================================

import type { Card, CardColor } from '../types/card';
import type { GameState, Player } from '../types/game';
import type { GameRules } from '../types/rules';
import {
  isWildCard,
  isActionCard,
  isDrawCard,
  NUMBER_VALUES,
  getCardDrawPenalty,
} from '../types/card';

/** A card the deck rules keep out of play, whatever the turn order. */
function isDisabledDeckCard(card: Card, rules: GameRules): boolean {
  return (
    (card.value === 'discardAll' && !rules.allowDiscardAll) ||
    (card.value === 'shuffle' && !rules.allowShuffleCard)
  );
}

/** Finishing on an action card when the table forbids it. */
function isBlockedFinish(
  card: Card,
  state: GameState,
  player: Player,
): boolean {
  return (
    !state.rules.canFinishWithActionCard &&
    isActionCard(card) &&
    (player.hand.length === 1 ||
      (card.value === 'discardAll' &&
        player.hand.every((entry) => entry.color === card.color)))
  );
}

/**
 * Classic keeps the official Wild Draw Four restriction: the card is only
 * legal while holding nothing of the active color. A regular Wild stays legal.
 * With the challenge rule on, the restriction becomes a promise the next
 * player may test instead of a block.
 */
function isRestrictedWild4(
  card: Card,
  state: GameState,
  player: Player,
): boolean {
  return (
    state.rules.gameMode === 'classic' &&
    !state.rules.challengeWild4 &&
    card.value === 'wild4' &&
    state.activeColor !== null &&
    player.hand.some((entry) => entry.color === state.activeColor)
  );
}

/**
 * A Wild Draw Four opened on a free turn may be challenged. One played to
 * stack on a draw is an escape, not a claim about the hand, and All Wild has
 * no colors to bluff about.
 */
export function isChallengeableWild4Play(state: GameState): boolean {
  return (
    state.rules.challengeWild4 &&
    state.rules.gameMode !== 'all_wild' &&
    state.pendingDraw === 0 &&
    state.activeColor !== null
  );
}

/** Only the player the Draw Four is aimed at may challenge, before responding. */
export function canChallengeWild4(
  state: GameState,
  playerIndex: number,
): boolean {
  const player = state.players[playerIndex];
  return (
    !!player &&
    !player.eliminated &&
    !state.winnerId &&
    !!state.pendingChallenge &&
    state.pendingChallenge.playerId === player.id &&
    state.currentPlayerIndex === playerIndex &&
    state.pendingDrawType === 'wild4' &&
    state.pendingDraw > 0
  );
}

/** No Mercy stacks any draw card of equal or higher value than the one incoming. */
function incomingDrawPenalty(state: GameState): number {
  const topDiscard = state.discardPile[state.discardPile.length - 1];
  return topDiscard
    ? getCardDrawPenalty(topDiscard.value)
    : state.pendingDrawType === 'wild4'
      ? 4
      : 2;
}

/**
 * Out-of-turn play: an exact match to the top discard while no draw is pending.
 * `playerIndex` adds the seat's own restrictions, so the hand, the engine and
 * the server agree on every jump-in.
 */
export function canJumpInPlay(
  card: Card,
  state: GameState,
  playerIndex?: number,
): boolean {
  const { rules, discardPile } = state;
  if (
    !rules.allowJumpIn ||
    state.pendingRoulette ||
    state.winnerId ||
    state.pendingDraw > 0
  )
    return false;
  const topDiscard = discardPile[discardPile.length - 1];
  if (!topDiscard) return false;
  if (card.color !== topDiscard.color || card.value !== topDiscard.value)
    return false;
  if (isDisabledDeckCard(card, rules)) return false;
  if (playerIndex === undefined) return true;
  const player = state.players[playerIndex];
  if (!player || player.eliminated || playerIndex === state.currentPlayerIndex)
    return false;
  return (
    !isBlockedFinish(card, state, player) &&
    !isRestrictedWild4(card, state, player)
  );
}

// ── Single-card play validation ───────────────────────────────────────────────

/**
 * Determines whether `card` is legally playable by `playerIndex` given the
 * current game state.
 *
 * Rule branches:
 *   1. If it's not the player's turn → false (jump-in is checked separately).
 *   2. If there is a pending draw pile:
 *      - Only draw-stacking cards or forced draw are allowed.
 *   3. Otherwise standard playability:
 *      - Wilds are always playable.
 *      - Cards matching the active color are playable.
 *      - Cards matching the top discard's value are playable.
 */
export function canPlayCard(
  card: Card,
  state: GameState,
  playerIndex: number,
): boolean {
  const player = state.players[playerIndex];
  if (!player || player.eliminated || state.winnerId || state.pendingRoulette)
    return false;
  const { activeColor, pendingDraw, rules, discardPile } = state;
  const topDiscard = discardPile[discardPile.length - 1];
  if (!topDiscard) return false;
  if (playerIndex !== state.currentPlayerIndex)
    return canJumpInPlay(card, state, playerIndex);
  if (isDisabledDeckCard(card, rules)) return false;
  // These restrictions apply equally to normal plays and stacks.
  if (isBlockedFinish(card, state, player)) return false;

  if (state.drawnThisTurn && card.id !== player.hand.at(-1)?.id) return false;
  if (rules.gameMode === 'all_wild') {
    return pendingDraw > 0 ? isValidStackCard(card, state) : true;
  }

  if (pendingDraw > 0) {
    return isValidStackCard(card, state);
  }

  if (isRestrictedWild4(card, state, player)) return false;
  // A regular Wild remains legal even while holding a matching color.
  if (isWildCard(card)) return true;

  // Same active color (may differ from top card's printed color after a wild play)
  if (activeColor !== null && card.color === activeColor) return true;

  // Same value as the top discard (cross-color plays)
  if (card.value === topDiscard.value) return true;

  return false;
}

/**
 * Whether `card` qualifies as a legal stack response to an incoming pending draw.
 */
function isValidStackCard(card: Card, state: GameState): boolean {
  const { rules, pendingDrawType } = state;
  if (!isDrawCard(card)) return false;
  const cardPenalty = getCardDrawPenalty(card.value);
  if (cardPenalty === 0) return false;

  if (rules.gameMode === 'no_mercy') {
    const incoming = incomingDrawPenalty(state);
    // In No Mercy, any draw card of equal or higher penalty stacks!
    if (incoming === 2 && cardPenalty >= 4 && !rules.allowWild4OnDraw2)
      return false;
    const enabled = cardPenalty === 2 ? rules.stackDraw2 : rules.stackWild4;
    return enabled && cardPenalty >= incoming;
  }

  if (pendingDrawType === 'draw1') {
    if (rules.stackDraw2 && cardPenalty === 1) return true;
    return false;
  }

  if (pendingDrawType === 'draw5') {
    if (rules.stackDraw2 && cardPenalty === 5) return true;
    return false;
  }

  if (pendingDrawType === 'draw2') {
    // Player may play their own draw2 if stackDraw2 is enabled.
    if (rules.stackDraw2 && cardPenalty === 2) return true;
    // Player may also escape a draw2 with a wild4 if allowWild4OnDraw2 is enabled.
    if (rules.allowWild4OnDraw2 && cardPenalty >= 4) return true;
    return false;
  }

  if (pendingDrawType === 'wild4') {
    // Player may play their own wild4 if stackWild4 is enabled.
    if (rules.stackWild4 && cardPenalty >= 4) return true;
    return false;
  }

  return false;
}

/** Written responses come from the same predicate as engine stack validation. */
export function getStackResponseLabel(state: GameState): string | null {
  if (state.pendingDraw <= 0) return null;
  const values =
    state.rules.gameMode === 'no_mercy'
      ? (['draw2', 'draw4', 'wildDraw6', 'wildDraw10'] as const)
      : (['draw2', 'wild4'] as const);
  const amounts = values
    .filter((value) =>
      isValidStackCard({ id: 'stack-reference', color: 'wild', value }, state),
    )
    .map(getCardDrawPenalty);
  if (!amounts.length) return null;
  return state.rules.gameMode === 'no_mercy' && amounts.length > 1
    ? `+${amounts[0]} or higher`
    : amounts.map((amount) => `+${amount}`).join(' or ');
}

/**
 * Convenience: filters a player's hand to cards playable right now.
 */
export function getPlayableCards(
  hand: Card[],
  state: GameState,
  playerIndex: number,
): Card[] {
  return hand.filter((card) => canPlayCard(card, state, playerIndex));
}

// ── Double-play combo detection ────────────────────────────────────────────────

/**
 * Returns all valid pairs of cards from `hand` that can be played together in
 * one turn under the active double-play rules.
 *
 * Rules applied:
 *   - allowDoublePlaySameNumber must be true (otherwise returns []).
 *   - Both cards must be number cards with the same face value.
 *   - At least one of the two cards must be individually playable
 *     (matches activeColor or matches topCard.value).
 *   - If allowDoublePlayExactMatchOnly is also true, both cards must share
 *     the same color in addition to the same value ("exact match").
 *
 * @returns An array of [Card, Card] pairs, each representing a valid double-play.
 */
export function getPlayableMultiCardCombos(
  hand: Card[],
  topCard: Card,
  activeColor: CardColor | null,
  rules: GameRules,
): [Card, Card][] {
  if (!rules.allowDoublePlaySameNumber) return [];

  // Restrict to number cards only (action / wild double-plays are not supported).
  const numberCards = hand.filter((c) => NUMBER_VALUES.includes(c.value));

  // Group cards by their face value.
  const byValue = new Map<string, Card[]>();
  for (const card of numberCards) {
    const group = byValue.get(card.value) ?? [];
    byValue.set(card.value, [...group, card]);
  }

  const combos: [Card, Card][] = [];

  for (const group of byValue.values()) {
    if (group.length < 2) continue;

    // Generate all pairs within the value group.
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i];
        const b = group[j];

        // At least one card in the pair must be playable as the "lead" card.
        const eitherPlayable =
          (activeColor !== null &&
            (a.color === activeColor || b.color === activeColor)) ||
          a.value === topCard.value; // value always matches within the group

        if (!eitherPlayable) continue;

        // Exact-match mode: both cards must also share the same color.
        if (rules.allowDoublePlayExactMatchOnly && a.color !== b.color)
          continue;

        combos.push([a, b]);
      }
    }
  }

  return combos;
}

export interface CardPlayChoice {
  cards: Card[];
  remaining: number;
  secondCardId?: string;
}

/** A compact, truthful cue for special moves available on this card now. */
export function getCardPlayHint(
  state: GameState,
  playerIndex: number,
  card: Card,
): { badge: string; description: string } | undefined {
  const choices = getCardPlayChoices(state, playerIndex, card);
  if (choices.some((choice) => choice.secondCardId))
    return {
      badge: '×2',
      description: choices.some((choice) => !choice.secondCardId)
        ? 'Matching pair · play one or both'
        : 'Matching pair · play both together',
    };
  const choice = choices[0];
  if (card.value !== 'discardAll' || !choice || choice.cards.length < 2)
    return undefined;
  return {
    badge: `−${choice.cards.length}`,
    description: `${choice.cards.length} out · ${choice.remaining === 0 ? 'empty hand — you win' : `${choice.remaining} left${choice.remaining === 1 && state.rules.mustDeclareUno && !state.players[playerIndex].saidUno ? ' · call UNO' : ''}`}`,
  };
}

/** Legal outcomes for one activated card, including optional number pairs. */
export function getCardPlayChoices(
  state: GameState,
  playerIndex: number,
  card: Card,
): CardPlayChoice[] {
  const player = state.players[playerIndex];
  if (
    !player ||
    !player.hand.some((entry) => entry.id === card.id) ||
    state.winnerId
  )
    return [];
  const removed =
    card.value === 'discardAll' && state.rules.allowDiscardAll
      ? player.hand.filter((entry) => entry.color === card.color)
      : [card];
  const singlePlayable = canPlayCard(card, state, playerIndex);
  const choices: CardPlayChoice[] = singlePlayable
    ? [{ cards: removed, remaining: player.hand.length - removed.length }]
    : [];
  const top = state.discardPile.at(-1);
  if (
    playerIndex !== state.currentPlayerIndex ||
    state.drawnThisTurn ||
    state.pendingDraw > 0 ||
    !top
  )
    return choices;
  for (const pair of getPlayableMultiCardCombos(
    player.hand,
    top,
    state.activeColor,
    state.rules,
  )) {
    if (!pair.some((entry) => entry.id === card.id)) continue;
    const second = pair.find((entry) => entry.id !== card.id);
    if (second)
      choices.push({
        cards: singlePlayable ? [card, second] : [second, card],
        remaining: player.hand.length - 2,
        secondCardId: singlePlayable ? second.id : card.id,
      });
  }
  return choices;
}

/** Rule-specific guidance for inspection; legal plays never need an extra tap. */
export function getCardPlayBlockReason(
  state: GameState,
  playerIndex: number,
  card: Card,
): string | undefined {
  if (getCardPlayChoices(state, playerIndex, card).length > 0) return undefined;
  const player = state.players[playerIndex];
  if (!player || !player.hand.some((entry) => entry.id === card.id))
    return 'That card is no longer in your hand.';
  if (state.winnerId) return 'This round is over. Deal again to play.';
  if (card.value === 'discardAll' && !state.rules.allowDiscardAll)
    return 'Discard All is off at this table.';
  if (card.value === 'shuffle' && !state.rules.allowShuffleCard)
    return 'Shuffle Hands is off at this table.';
  if (isBlockedFinish(card, state, player)) return 'Finish with a number card.';
  if (playerIndex !== state.currentPlayerIndex) {
    if (!state.rules.allowJumpIn) return 'Jump-ins are off here.';
    if (state.pendingDraw > 0)
      return `Jump-in blocked by +${state.pendingDraw}.`;
    const top = state.discardPile.at(-1);
    if (card.color !== top?.color || card.value !== top.value)
      return 'Jump-in needs an exact match.';
    if (isRestrictedWild4(card, state, player))
      return 'Play your matching color before a Wild Draw Four.';
    return undefined;
  }
  if (state.pendingDraw > 0) {
    const stackingAllowed =
      state.pendingDrawType === 'draw1' || state.pendingDrawType === 'draw5'
        ? state.rules.stackDraw2
        : state.pendingDrawType === 'draw2'
          ? state.rules.stackDraw2 || state.rules.allowWild4OnDraw2
          : state.rules.stackWild4;
    if (!stackingAllowed) return `Stacking is off. Draw ${state.pendingDraw}.`;
    if (state.rules.gameMode === 'no_mercy') {
      const incoming = incomingDrawPenalty(state);
      const cardPenalty = getCardDrawPenalty(card.value);
      if (cardPenalty > 0 && cardPenalty < incoming) {
        return `In No Mercy, draw cards must be +${incoming} or higher to stack.`;
      }
    }
    return getPlayableCards(player.hand, state, playerIndex).length > 0
      ? 'Only draw cards can stack.'
      : `No stack. Draw ${state.pendingDraw}.`;
  }
  if (state.drawnThisTurn && card.id !== player.hand.at(-1)?.id)
    return 'After drawing, only the card you just drew can be played.';
  if (isRestrictedWild4(card, state, player))
    return 'Play your matching color before a Wild Draw Four.';
  if (
    NUMBER_VALUES.includes(card.value) &&
    player.hand.some(
      (entry) =>
        entry.id !== card.id &&
        entry.value === card.value &&
        canPlayCard(entry, state, playerIndex),
    )
  ) {
    if (!state.rules.allowDoublePlaySameNumber)
      return 'Pairs are off. Play a match or draw.';
    if (state.rules.allowDoublePlayExactMatchOnly)
      return 'Pairs need the same color.';
  }
  return undefined;
}

/** Pre-calls also cover pairs and Discard All plays that leave one card. */
export function canDeclareUno(state: GameState, playerIndex: number): boolean {
  const player = state.players[playerIndex];
  if (
    !player ||
    state.winnerId ||
    !state.rules.mustDeclareUno ||
    player.saidUno
  )
    return false;
  return (
    (player.hand.length >= 1 && player.hand.length <= 2) ||
    player.hand.some((card) =>
      getCardPlayChoices(state, playerIndex, card).some(
        (choice) => choice.remaining === 1,
      ),
    )
  );
}

// ============================================================
// lib/cardPoints.ts
// Official card values for scoring a round, by edition.
// ============================================================

import type { Card } from '../types/card';
import { NUMBER_VALUES } from '../types/card';
import type { GameMode } from '../types/rules';

const COLOUR_ACTION_POINTS = 20;
const SHUFFLE_POINTS = 40;
const WILD_POINTS = 50;
const ALL_WILD_POINTS = 20;
const ALL_WILD_ACTION_POINTS = 50;

/** Mattel's bonus for every player knocked out by the Mercy Rule. */
export const KNOCKOUT_BONUS_POINTS = 250;

export const MIN_POINTS_TARGET = 50;
export const MAX_POINTS_TARGET = 2000;

/**
 * Race lengths that make a match of it in each edition: a Classic round pays
 * tens of points, a No Mercy or All Wild round hundreds.
 */
export const POINTS_TARGETS: Record<GameMode, readonly number[]> = {
  classic: [100, 200, 300, 500],
  no_mercy: [500, 1000, 1500, 2000],
  all_wild: [200, 500, 1000, 1500],
  flip: [100, 200, 300, 500],
};

/** What one card is worth in the hand of a player who lost the round. */
export function getCardPoints(card: Card, gameMode: GameMode): number {
  if (NUMBER_VALUES.includes(card.value)) return Number(card.value);
  if (gameMode === 'all_wild') {
    return card.value === 'wild' ? ALL_WILD_POINTS : ALL_WILD_ACTION_POINTS;
  }
  if (gameMode === 'flip') {
    if (card.value === 'draw1') return 10;
    if (card.value === 'skipEveryone') return 30;
    if (card.value === 'wild') return 40;
    if (card.value === 'draw2' && card.color === 'wild') return 50;
    if (card.value === 'wildDrawColor') return 60;
    return COLOUR_ACTION_POINTS;
  }
  // Wild Shuffle Hands (Classic deck extra) is worth 40.
  if (card.value === 'shuffle') return SHUFFLE_POINTS;
  if (card.color === 'wild') return WILD_POINTS;
  return COLOUR_ACTION_POINTS;
}

export function getHandPoints(
  hand: ReadonlyArray<Card>,
  gameMode: GameMode,
): number {
  return hand.reduce((sum, card) => sum + getCardPoints(card, gameMode), 0);
}

/** The edition's targets, keeping a value that came from elsewhere selectable. */
export function getPointsTargetOptions(
  gameMode: GameMode,
  current: number,
): number[] {
  const options = new Set<number>(POINTS_TARGETS[gameMode]);
  if (
    Number.isSafeInteger(current) &&
    current >= MIN_POINTS_TARGET &&
    current <= MAX_POINTS_TARGET
  )
    options.add(current);
  return [...options].sort((a, b) => a - b);
}

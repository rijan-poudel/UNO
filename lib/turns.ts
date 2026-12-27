// ============================================================
// lib/turns.ts
// Turn-order management helpers.
// These are kept separate so both game actions and the UI can
// query turn information without pulling in action side-effects.
// ============================================================

import type { GameState } from '../types/game';

/**
 * Returns the player index that is `steps` turns away from the current player,
 * respecting the current direction of play and wrapping around the player array.
 *
 * @param state   Current game state.
 * @param steps   How many seats to advance. Default is 1 (the very next player).
 *                Pass 2 to skip one seat (e.g., after a Skip or 2-player Reverse).
 */
export function getNextPlayerIndex(state: GameState, steps = 1): number {
  const { players, currentPlayerIndex, direction } = state;
  const n = players.length;
  if (steps === 0) return currentPlayerIndex;

  if (!players.some((p) => p.eliminated)) {
    return (((currentPlayerIndex + direction * steps) % n) + n) % n;
  }

  const activeCount = players.filter((p) => !p.eliminated).length;
  if (activeCount === 0) return currentPlayerIndex;

  let current = currentPlayerIndex;
  let remainingSteps = Math.abs(steps);
  const stepDirection = direction * Math.sign(steps);
  while (remainingSteps > 0) {
    current = (((current + stepDirection) % n) + n) % n;
    if (!players[current].eliminated) remainingSteps--;
  }
  return current;
}

/**
 * Returns a new GameState with `currentPlayerIndex` advanced by `steps` seats
 * and `turnCount` incremented by 1.
 *
 * Does NOT apply any card effects — that is the responsibility of the callers
 * in gameActions.ts.
 */
export function advanceTurn(state: GameState, steps = 1): GameState {
  return guardRepetition({
    ...state,
    currentPlayerIndex: getNextPlayerIndex(state, steps),
    turnCount: state.turnCount + 1,
    drawnThisTurn: false,
  });
}

// ── Repetition guard ─────────────────────────────────────────────────────────

const REMEMBERED_POSITIONS = 96;
const REPEATED_POSITION_LIMIT = 4;

/** Everything that decides the next move: seat, direction, piles and hands. */
function positionKey(state: GameState): string {
  let hash = 2166136261;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++)
      hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  };
  // Faces, not ids: swapping two identical cards is not a different position.
  const face = (card: { color: string; value: string }) =>
    `${card.color}:${card.value}`;
  const top = state.discardPile.at(-1);
  feed(
    `${state.currentPlayerIndex}|${state.direction}|${state.pendingDraw}|${state.activeColor}|${state.drawPile.map(face).join(',')}|${top ? face(top) : ''}`,
  );
  for (const player of state.players)
    feed(
      `|${player.eliminated ? 1 : 0}${player.saidUno ? 1 : 0}:` +
        player.hand.map(face).sort().join(','),
    );
  return (hash >>> 0).toString(36);
}

/**
 * An identical position seen again means the table has come full circle. Four
 * visits can only happen when unpaid penalties keep recycling the same wilds,
 * so the round ends with the lightest hand instead of looping forever.
 */
function guardRepetition(state: GameState): GameState {
  const key = positionKey(state);
  const recent = state.recentPositions ?? [];
  if (
    recent.filter((entry) => entry === key).length + 1 <
    REPEATED_POSITION_LIMIT
  )
    return {
      ...state,
      recentPositions: [...recent.slice(-(REMEMBERED_POSITIONS - 1)), key],
    };
  const active = state.players
    .map((player, index) => ({ player, index }))
    .filter(({ player }) => !player.eliminated);
  const fewest = Math.min(...active.map(({ player }) => player.hand.length));
  const taker =
    active.find(
      ({ player, index }) =>
        player.hand.length === fewest && index === state.currentPlayerIndex,
    ) ?? active.find(({ player }) => player.hand.length === fewest);
  if (!taker) return state;
  return {
    ...state,
    winnerId: taker.player.id,
    pendingDraw: 0,
    pendingDrawType: null,
    pendingRoulette: undefined,
    pendingChallenge: undefined,
    lastAction: { type: 'deadlock', playerId: taker.player.id },
  };
}

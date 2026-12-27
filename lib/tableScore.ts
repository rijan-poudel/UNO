// Honest per-table wins, plus an optional official points match.
// Controllers publish results; the engine owns the winner.
import type { GameState, TableScore } from '../types/game';
import { getHandPoints, KNOCKOUT_BONUS_POINTS } from './cardPoints';
import { areTeammates, getPlayerTeam, getTeamTotal, isTeamGame } from './teams';

type Identified = ReadonlyArray<{ id: string }>;

/** A points map may name any subset of the crew, or exactly the whole crew. */
function parsePoints(
  value: unknown,
  players: Identified,
  complete: boolean,
): Record<string, number> | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Match points must be an object.');
  const ids = new Set(players.map((player) => player.id));
  const entries = Object.entries(value as Record<string, unknown>);
  if (
    (complete && entries.length !== players.length) ||
    entries.some(
      ([id, entry]) =>
        !ids.has(id) || !Number.isSafeInteger(entry) || (entry as number) < 0,
    )
  )
    throw new Error(
      'Match points must be zero or more for players at the table.',
    );
  return Object.fromEntries(entries) as Record<string, number>;
}

export function parseTableScore(
  value: unknown,
  players: Identified,
): TableScore | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const score = value as Partial<TableScore>;
  if (
    !Number.isSafeInteger(score.completedRounds) ||
    (score.completedRounds ?? -1) < 0 ||
    !score.wins ||
    typeof score.wins !== 'object' ||
    Array.isArray(score.wins) ||
    Object.keys(score.wins).length !== players.length ||
    players.some(
      (player) =>
        !Object.hasOwn(score.wins ?? {}, player.id) ||
        !Number.isSafeInteger(score.wins?.[player.id]) ||
        (score.wins?.[player.id] ?? -1) < 0,
    ) ||
    (score.completedRounds === 0
      ? score.lastRoundId !== null
      : typeof score.lastRoundId !== 'string' ||
        !score.lastRoundId ||
        score.lastRoundId.length > 100)
  )
    return undefined;
  const wins = Object.fromEntries(
    players.map((player) => [player.id, score.wins?.[player.id] ?? 0]),
  );
  const total = Object.values(wins).reduce((sum, count) => sum + count, 0);
  if (total !== score.completedRounds || !Number.isSafeInteger(total))
    return undefined;
  // Optional match state: damaged values drop the match rather than the tally.
  let points: Record<string, number> | undefined;
  let lastRoundPoints: Record<string, number> | undefined;
  let matchWinnerId: string | undefined;
  try {
    points = parsePoints(score.points, players, true);
    if (points && score.lastRoundPoints !== undefined)
      lastRoundPoints = parsePoints(score.lastRoundPoints, players, false);
    if (score.matchWinnerId !== undefined && score.matchWinnerId !== null) {
      if (
        !points ||
        !players.some((player) => player.id === score.matchWinnerId)
      )
        throw new Error('Unknown match winner.');
      matchWinnerId = score.matchWinnerId;
    }
  } catch {
    points = undefined;
    lastRoundPoints = undefined;
    matchWinnerId = undefined;
  }
  return {
    completedRounds: total,
    wins,
    lastRoundId: score.lastRoundId ?? null,
    ...(points ? { points } : {}),
    ...(lastRoundPoints ? { lastRoundPoints } : {}),
    ...(matchWinnerId !== undefined ? { matchWinnerId } : {}),
  };
}

const zeroPoints = (players: Identified): Record<string, number> =>
  Object.fromEntries(players.map((player) => [player.id, 0]));

export function startTableRound(
  game: GameState,
  roundId: string,
  previous?: TableScore,
): GameState {
  if (!roundId || roundId.length > 100)
    throw new Error('A valid round identity is required.');
  const carried = parseTableScore(previous, game.players);
  // A finished match starts over with the same crew; the win tally stays.
  const tally = carried ?? {
    completedRounds: 0,
    wins: zeroPoints(game.players),
    lastRoundId: null,
  };
  const freshMatch = !carried?.points || !!carried.matchWinnerId;
  return {
    ...game,
    roundId,
    tableScore: {
      completedRounds: tally.completedRounds,
      wins: tally.wins,
      lastRoundId: tally.lastRoundId,
      // The deal settles the format, so a rule edit can never leave a stale match.
      ...(game.rules.scoring === 'points'
        ? {
            points: freshMatch ? zeroPoints(game.players) : carried?.points,
            lastRoundPoints: freshMatch ? {} : carried?.lastRoundPoints,
          }
        : {}),
    },
  };
}

/** Both per-table wins and device history use the same completed-result boundary. */
export function hasCompletedRound(game: GameState): boolean {
  const winner = game.players.find((player) => player.id === game.winnerId);
  if (!winner || winner.eliminated) return false;
  // A deadlocked table is awarded to the lightest hand, cards still held.
  if (game.lastAction.type === 'deadlock') return true;
  return (
    winner.hand.length === 0 ||
    game.players.every((other) => other.id === winner.id || other.eliminated)
  );
}

/**
 * What a finished round is worth to its winner in a points match: the cards
 * left in every other active hand, plus Mattel's bonus per knocked-out player.
 */
export function getRoundPoints(game: GameState): number {
  if (!game.winnerId || game.rules.scoring !== 'points') return 0;
  const teamed = isTeamGame(game);
  const winnerId = game.winnerId;
  const isAllied = (id: string) =>
    id === winnerId || (teamed && areTeammates(game.players, winnerId, id));
  const inHands = game.players.reduce(
    (sum, player) =>
      isAllied(player.id) || player.eliminated
        ? sum
        : sum + getHandPoints(player.hand, game.rules.gameMode),
    0,
  );
  const knockedOut = game.players.filter(
    (player) => player.eliminated && !isAllied(player.id),
  ).length;
  const bonus =
    game.rules.gameMode === 'no_mercy' ? knockedOut * KNOCKOUT_BONUS_POINTS : 0;
  return inHands + bonus;
}

export function recordTableWin(game: GameState): GameState {
  const score = game.tableScore;
  if (
    !score ||
    !game.roundId ||
    !game.winnerId ||
    score.lastRoundId === game.roundId ||
    !hasCompletedRound(game) ||
    !Object.hasOwn(score.wins, game.winnerId) ||
    !Number.isSafeInteger(score.completedRounds + 1)
  )
    return game;
  const base: TableScore = {
    completedRounds: score.completedRounds + 1,
    wins: { ...score.wins, [game.winnerId]: score.wins[game.winnerId] + 1 },
    lastRoundId: game.roundId,
  };
  if (game.rules.scoring !== 'points') return { ...game, tableScore: base };
  const gained = getRoundPoints(game);
  const points = {
    ...zeroPoints(game.players),
    ...score.points,
    [game.winnerId]: (score.points?.[game.winnerId] ?? 0) + gained,
  };
  const team = isTeamGame(game)
    ? getPlayerTeam(game.players, game.winnerId)
    : null;
  const totalForCheck = team
    ? getTeamTotal(points, game.players, team)
    : points[game.winnerId];
  return {
    ...game,
    tableScore: {
      ...base,
      points,
      lastRoundPoints: { [game.winnerId]: gained },
      // Present only once the match is decided; the next deal starts a new one.
      ...(totalForCheck >= game.rules.pointsTarget
        ? { matchWinnerId: game.winnerId }
        : {}),
    },
  };
}

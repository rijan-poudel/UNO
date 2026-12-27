// ============================================================
// lib/teams.ts
// Pure helpers for 2v2 / alternating-seat team play.
// Partners sit across the table (even seats = Team A, odd seats = Team B).
// ============================================================

import type { GameState, Player } from '../types/game';

export type TeamId = 'A' | 'B';

type Seated = ReadonlyArray<Pick<Player, 'id'>>;

/** Teams activate on even tables of 4+ players (2v2, or 3v3 at six seats). */
export function isTeamGame(
  game: Pick<GameState, 'rules'> & { players: Seated },
): boolean {
  return (
    Boolean(game.rules.teamMode) &&
    game.players.length >= 4 &&
    game.players.length % 2 === 0
  );
}

export function getTeamId(playerIndex: number): TeamId {
  return playerIndex % 2 === 0 ? 'A' : 'B';
}

export function getTeamLabel(teamId: TeamId): string {
  return teamId === 'A' ? 'Team A' : 'Team B';
}

export function getPlayerTeam(
  players: Seated,
  playerId: string,
): TeamId | null {
  const index = players.findIndex((player) => player.id === playerId);
  return index < 0 ? null : getTeamId(index);
}

export function areTeammates(
  players: Seated,
  firstId: string,
  secondId: string,
): boolean {
  if (firstId === secondId) return false;
  const a = players.findIndex((player) => player.id === firstId);
  const b = players.findIndex((player) => player.id === secondId);
  return a >= 0 && b >= 0 && getTeamId(a) === getTeamId(b);
}

export function getTeamMembers(players: Seated, teamId: TeamId): string[] {
  return players
    .filter((_, index) => getTeamId(index) === teamId)
    .map((player) => player.id);
}

export function getTeamTotal(
  map: Record<string, number> | undefined,
  players: Seated,
  teamId: TeamId,
): number {
  if (!map) return 0;
  return getTeamMembers(players, teamId).reduce(
    (sum, id) => sum + (map[id] ?? 0),
    0,
  );
}

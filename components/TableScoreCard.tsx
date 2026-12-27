// Actual completed-round results for the current crew: wins, or an official points match.
import { Trophy } from "lucide-react";
import type { TableScore } from "../types/game";
import { getPlayerColor } from "../lib/playerColors";
import { getTeamTotal } from "../lib/teams";
import PlayerAvatar from "./PlayerAvatar";

export default function TableScoreCard({
  score,
  players,
  localPlayerId,
  pointsTarget = 500,
  teamMode = false,
}: {
  score?: TableScore;
  players: ReadonlyArray<{
    id: string;
    name: string;
    avatarId?: string;
    isBot?: boolean;
  }>;
  localPlayerId?: string | null;
  /** Points needed to win the match; only read while a points match is scored. */
  pointsTarget?: number;
  teamMode?: boolean;
}) {
  if (!score?.completedRounds) return null;
  const teamSummary = teamMode ? (
    <div className="team-score-strip" aria-label="Team totals">
      {(["A", "B"] as const).map((team) => {
        const value = score.points
          ? getTeamTotal(score.points, players, team)
          : getTeamTotal(score.wins, players, team);
        return (
          <div key={team} className={`team-score-pill team-${team}`}>
            <span>Team {team}</span>
            <strong>
              {value}
              {score.points ? ` pts` : value === 1 ? " win" : " wins"}
            </strong>
          </div>
        );
      })}
    </div>
  ) : null;
  if (score.points) {
    const target = Math.max(1, pointsTarget);
    const standings = players
      .map((player, index) => ({
        player,
        index,
        points: score.points?.[player.id] ?? 0,
        gained: score.lastRoundPoints?.[player.id] ?? 0,
        wins: score.wins[player.id] ?? 0,
      }))
      .sort(
        (a, b) =>
          b.points - a.points ||
          b.wins - a.wins ||
          players.indexOf(a.player) - players.indexOf(b.player),
      );
    return (
      <section className="round-scorecard" aria-label="Match standings">
        <div className="scorecard-heading">
          <h3>Points match</h3>
          <span>First to {target}</span>
        </div>
        {teamSummary}
        <p className="muted table-score-caption">
          {score.matchWinnerId
            ? "Match won. The next deal starts a new one."
            : `Each round’s winner takes the points left in every other hand · ${score.completedRounds} ${score.completedRounds === 1 ? "round" : "rounds"} played`}
        </p>
        <ul>
          {standings.map(({ player, index, points, gained, wins }) => {
            const label =
              player.id === score.matchWinnerId
                ? `${points} points, match won`
                : `${points} of ${target} points, ${wins} ${wins === 1 ? "round" : "rounds"} won`;
            return (
              <li
                key={player.id}
                className={
                  player.id === score.matchWinnerId ? "round-winner-row" : ""
                }
              >
                <PlayerAvatar
                  seed={player.id}
                  avatarId={player.avatarId}
                  isBot={player.isBot}
                />
                <span className="result-player-name">
                  {player.name}
                  {player.id === localPlayerId && player.name !== "You" && (
                    <small>You</small>
                  )}
                </span>
                {gained > 0 && (
                  <span className="match-points-gained" aria-hidden="true">
                    +{gained}
                  </span>
                )}
                <span
                  className="result-card-count"
                  role="img"
                  aria-label={label}
                >
                  {player.id === score.matchWinnerId && (
                    <Trophy size={16} aria-hidden="true" />
                  )}
                  <strong>{points}</strong>
                </span>
                <span
                  className="match-progress"
                  style={{ color: getPlayerColor(index).bg }}
                  aria-hidden="true"
                >
                  <i
                    style={{
                      width: `${Math.min(100, (points / target) * 100)}%`,
                    }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    );
  }
  const ordered = [...players].sort(
    (a, b) => (score.wins[b.id] ?? 0) - (score.wins[a.id] ?? 0),
  );
  return (
    <section className="round-scorecard" aria-label="Wins at this table">
      <div className="scorecard-heading">
        <h3>At this table</h3>
        <span>Wins</span>
      </div>
      {teamSummary}
      <p className="muted table-score-caption">
        {score.completedRounds} completed{" "}
        {score.completedRounds === 1 ? "round" : "rounds"} · Resets with a new
        crew
      </p>
      <ul>
        {ordered.map((player) => {
          const wins = score.wins[player.id] ?? 0;
          return (
            <li key={player.id}>
              <PlayerAvatar
                seed={player.id}
                avatarId={player.avatarId}
                isBot={player.isBot}
              />
              <span className="result-player-name">
                {player.name}
                {player.id === localPlayerId && player.name !== "You" && (
                  <small>You</small>
                )}
              </span>
              <span
                className="result-card-count"
                role="img"
                aria-label={`${wins} ${wins === 1 ? "win" : "wins"}`}
              >
                <Trophy size={16} aria-hidden="true" />
                <strong>{wins}</strong>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

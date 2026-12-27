// An official points match: Mattel card values, a running race, and a clean restart.
import assert from 'node:assert/strict';
import {
  ALL_WILD_RULES,
  CLASSIC_RULES,
  NO_MERCY_RULES,
  type GameRules,
} from '../types/rules';
import { initializeGame } from '../lib/gameSetup';
import {
  getCardPoints,
  getHandPoints,
  KNOCKOUT_BONUS_POINTS,
} from '../lib/cardPoints';
import {
  getRoundPoints,
  parseTableScore,
  recordTableWin,
  startTableRound,
} from '../lib/tableScore';
import { parseSavedRound } from '../lib/savedRound';
import { validateGameRules } from '../lib/validateGameRules';
import { matchesPreset } from '../lib/rulePresets';
import { playBotStep } from '../lib/botSupport';
import type { Card, CardValue } from '../types/card';
import type { GameState, TableScore } from '../types/game';

const card = (color: Card['color'], value: CardValue): Card => ({
  id: `${color}-${value}`,
  color,
  value,
});

// ── Card values ──────────────────────────────────────────────────────────────
assert.equal(getCardPoints(card('red', '9'), 'classic'), 9);
assert.equal(getCardPoints(card('blue', '0'), 'classic'), 0);
for (const value of ['skip', 'reverse', 'draw2', 'discardAll'] as const)
  assert.equal(getCardPoints(card('green', value), 'classic'), 20, value);
assert.equal(getCardPoints(card('wild', 'shuffle'), 'classic'), 40);
for (const value of [
  'wild',
  'wild4',
  'wildReverseDraw4',
  'wildDraw6',
  'wildDraw10',
  'wildColorRoulette',
] as const)
  assert.equal(
    getCardPoints(card('wild', value), 'no_mercy'),
    50,
    `${value} is a wild`,
  );
assert.equal(getCardPoints(card('green', 'skipEveryone'), 'classic'), 20);
assert.equal(getCardPoints(card('wild', 'wild'), 'all_wild'), 20);
assert.equal(getCardPoints(card('wild', 'wild4'), 'all_wild'), 50);
assert.equal(getCardPoints(card('wild', 'skipEveryone'), 'all_wild'), 50);
assert.equal(
  getHandPoints([card('red', '7'), card('wild', 'wild4')], 'classic'),
  57,
);

// ── Rule validation ──────────────────────────────────────────────────────────
assert.equal(validateGameRules({}).scoring, 'wins');
assert.equal(validateGameRules({}).pointsTarget, 500);
assert.equal(
  validateGameRules({ scoring: 'points', pointsTarget: 200 }).pointsTarget,
  200,
);
for (const bad of [
  { scoring: 'tokens' },
  { scoring: true },
  { pointsTarget: 0 },
  { pointsTarget: 49 },
  { pointsTarget: 2001 },
  { pointsTarget: 250.5 },
  { pointsTarget: '500' },
])
  assert.throws(() => validateGameRules(bad), JSON.stringify(bad));
assert.equal(validateGameRules({ pointsTarget: 50 }).pointsTarget, 50);
assert.equal(validateGameRules({ pointsTarget: 2000 }).pointsTarget, 2000);
for (const preset of [CLASSIC_RULES, NO_MERCY_RULES, ALL_WILD_RULES])
  assert.equal(
    matchesPreset({ ...preset, scoring: 'points', pointsTarget: 200 }, preset),
    true,
    'The match format never turns an edition into custom rules',
  );

// ── A full match per edition ─────────────────────────────────────────────────
let dealCount = 0;
const deal = (rules: GameRules, previous?: TableScore): GameState =>
  startTableRound(
    initializeGame(['You', 'Cleo', 'Jules'], rules, [false, true, true]),
    `round-${++dealCount}`,
    previous,
  );

function finish(initial: GameState): GameState {
  let game = initial;
  for (let step = 0; step < 6000 && !game.winnerId; step++) {
    const old = game;
    const before = JSON.stringify(old);
    game = recordTableWin(playBotStep(old));
    assert.equal(JSON.stringify(old), before, 'Actions never mutate input');
  }
  assert.ok(game.winnerId, 'Every round reaches a result');
  return game;
}

const ZERO = { player_0: 0, player_1: 0, player_2: 0 };
for (const base of [CLASSIC_RULES, NO_MERCY_RULES, ALL_WILD_RULES]) {
  const rules: GameRules = {
    ...base,
    botDifficulty: 'standard',
    scoring: 'points',
    pointsTarget: 100,
  };
  let game = deal(rules);
  assert.deepEqual(
    game.tableScore?.points,
    ZERO,
    `${rules.gameMode}: a match opens at zero`,
  );
  assert.equal(game.tableScore?.matchWinnerId, undefined);
  let rounds = 0;
  let matchWon = false;
  while (!matchWon && rounds < 40) {
    rounds += 1;
    const previous = game;
    game = finish(game);
    const score = game.tableScore;
    assert.ok(score?.points);
    const winner = game.winnerId ?? '';
    const gained = getRoundPoints(game);
    assert.equal(score.lastRoundPoints?.[winner], gained);
    assert.equal(
      score.points[winner],
      (previous.tableScore?.points?.[winner] ?? 0) + gained,
      'Only the winner moves',
    );
    for (const player of game.players)
      if (player.id !== winner)
        assert.equal(
          score.points[player.id],
          previous.tableScore?.points?.[player.id] ?? 0,
        );
    assert.equal(
      score.matchWinnerId,
      score.points[winner] >= 100 ? winner : undefined,
      'Reaching the target ends the match',
    );
    matchWon = !!score.matchWinnerId;
    game = deal(game.rules, score);
    if (!matchWon) {
      assert.deepEqual(
        game.tableScore?.points,
        score.points,
        'A live match carries its points',
      );
      assert.equal(game.tableScore?.matchWinnerId, undefined);
    } else {
      assert.deepEqual(
        game.tableScore?.points,
        ZERO,
        'A finished match restarts at zero',
      );
      assert.equal(game.tableScore?.matchWinnerId, undefined);
      assert.deepEqual(game.tableScore?.lastRoundPoints, {});
      assert.equal(
        game.tableScore?.completedRounds,
        score.completedRounds,
        'The round tally survives the new match',
      );
      assert.deepEqual(game.tableScore?.wins, score.wins);
    }
  }
  assert.ok(matchWon, `${rules.gameMode}: a match to 100 finishes`);
  assert.equal(
    game.tableScore?.completedRounds,
    rounds,
    'Every round is counted exactly once',
  );
}

// ── Knockouts and deadlocks ──────────────────────────────────────────────────
const mercy = deal({ ...NO_MERCY_RULES, scoring: 'points', pointsTarget: 500 });
const mercyWon: GameState = {
  ...mercy,
  winnerId: 'player_0',
  players: mercy.players.map((player, index) =>
    index === 0
      ? { ...player, hand: [] }
      : index === 1
        ? {
            ...player,
            hand: [card('blue', 'skip'), card('yellow', 'reverse')],
            eliminated: true,
          }
        : { ...player, hand: [card('wild', 'wildDraw6')] },
  ),
};
assert.equal(
  getRoundPoints(mercyWon),
  50 + KNOCKOUT_BONUS_POINTS,
  'Knocked-out hands are not counted; each knockout pays the bonus',
);
const mercyResult = recordTableWin(mercyWon);
assert.equal(
  mercyResult.tableScore?.points?.player_0,
  50 + KNOCKOUT_BONUS_POINTS,
);

const classic = deal({
  ...CLASSIC_RULES,
  scoring: 'points',
  pointsTarget: 500,
});
const deadlocked: GameState = {
  ...classic,
  winnerId: 'player_2',
  lastAction: { type: 'deadlock', playerId: 'player_2' },
  players: classic.players.map((player, index) =>
    index === 0
      ? { ...player, hand: [card('red', '5')] }
      : index === 1
        ? { ...player, hand: [card('blue', 'skip')] }
        : { ...player, hand: [card('green', '1'), card('yellow', '1')] },
  ),
};
const deadlockResult = recordTableWin(deadlocked);
assert.equal(
  deadlockResult.tableScore?.completedRounds,
  1,
  'A deadlocked table is a completed round',
);
assert.equal(deadlockResult.tableScore?.points?.player_2, 5 + 20);

// ── Format changes and damaged state ─────────────────────────────────────────
const switched = startTableRound(
  deal({ ...CLASSIC_RULES, scoring: 'wins' }),
  'wins-after-points',
  mercyResult.tableScore,
);
assert.equal(switched.tableScore?.points, undefined);
assert.equal(switched.tableScore?.matchWinnerId, undefined);
assert.equal(switched.tableScore?.completedRounds, 1);
const upgraded = startTableRound(
  deal({ ...CLASSIC_RULES, scoring: 'points' }),
  'points-after-wins',
  {
    completedRounds: 2,
    wins: { player_0: 1, player_1: 1, player_2: 0 },
    lastRoundId: 'older',
  },
);
assert.deepEqual(upgraded.tableScore?.points, ZERO);
assert.equal(upgraded.tableScore?.completedRounds, 2);

const live = mercyResult.tableScore;
assert.ok(live?.points);
const players = mercy.players;
assert.deepEqual(parseTableScore(live, players), live);
for (const damaged of [
  { ...live, points: { player_0: 1 } },
  { ...live, points: { ...ZERO, player_0: 1, ghost: 3 } },
  { ...live, points: { player_0: -1, player_1: 0, player_2: 0 } },
  { ...live, points: 'lots' },
  { ...live, lastRoundPoints: { ghost: 3 } },
]) {
  const parsed = parseTableScore(damaged, players);
  assert.equal(
    parsed?.completedRounds,
    live.completedRounds,
    'The tally survives',
  );
  assert.equal(parsed?.points, undefined, 'Damaged match state is dropped');
}
assert.equal(
  parseTableScore({ ...live, matchWinnerId: 'nobody' }, players)?.matchWinnerId,
  undefined,
  'An unknown match winner is not trusted',
);
assert.equal(
  parseTableScore({ ...live, matchWinnerId: 'player_1' }, players)
    ?.matchWinnerId,
  'player_1',
);

const saved = parseSavedRound(
  JSON.stringify({ version: 1, game: deal(mercy.rules, live) }),
);
assert.ok(saved, 'A points match survives a reload');
assert.deepEqual(saved.tableScore?.points, live.points);

console.log(
  'Points matches passed: card values per edition, a full race in all three editions, knockout bonus, deadlock results, format changes and damaged state.',
);

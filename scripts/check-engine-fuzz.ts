// Seeded bot games through the pure engine: no freezes, no mutation, no
// rejected jump-ins, and every round ends. Run with npm run check:game.
import assert from 'node:assert/strict';
import { initializeGame, createGameDeck } from '../lib/gameSetup';
import { validateGameRules } from '../lib/validateGameRules';
import { getBotMove, playBotStep } from '../lib/botSupport';
import { canJumpInPlay, canPlayCard } from '../lib/gameRules';
import { drawOneCard, passTurn, playCard } from '../lib/gameActions';
import { advanceTurn } from '../lib/turns';
import {
  ALL_WILD_RULES,
  CLASSIC_RULES,
  NO_MERCY_RULES,
  type GameRules,
} from '../types/rules';
import type { Card } from '../types/card';
import type { GameState } from '../types/game';

// ── Directed regressions ─────────────────────────────────────────────────────

const card = (
  id: string,
  color: Card['color'],
  value: Card['value'],
): Card => ({
  id,
  color,
  value,
});

/** A dealt table with every random opening effect neutralised. */
function calm(dealt: GameState): GameState {
  return {
    ...dealt,
    currentPlayerIndex: 0,
    direction: 1,
    pendingDraw: 0,
    pendingDrawType: null,
    drawnThisTurn: false,
    winnerId: null,
    activeColor: 'red',
    turnCount: 0,
    lastAction: { type: 'init' },
  };
}

// A table that keeps returning to the same position can never finish; the
// fourth visit ends the round with the lightest hand instead of looping.
{
  const dealt = initializeGame(['You', 'Bot'], { ...CLASSIC_RULES }, [
    false,
    true,
  ]);
  let looped: GameState = {
    ...calm(dealt),
    players: dealt.players.map((player, index) =>
      index === 0
        ? { ...player, hand: [card('r1', 'red', '1'), card('r2', 'red', '2')] }
        : { ...player, hand: [card('g3', 'green', '3')] },
    ),
  };
  for (let visit = 0; visit < 7; visit += 1) looped = advanceTurn(looped);
  assert.equal(looped.lastAction.type, 'deadlock');
  assert.equal(
    looped.winnerId,
    dealt.players[1].id,
    'Fewest cards wins a loop',
  );
  assert.equal(looped.pendingDraw, 0);
  // Ordinary play keeps a short memory and never trips the guard.
  const fresh = initializeGame(['A', 'B', 'C'], { ...CLASSIC_RULES }, [
    true,
    true,
    true,
  ]);
  let played = fresh;
  for (let step = 0; step < 60 && !played.winnerId; step += 1)
    played = playBotStep(played);
  assert.notEqual(
    played.lastAction.type,
    'deadlock',
    'A normal round is not a loop',
  );
  assert.ok((played.recentPositions?.length ?? 0) <= 96, 'Bounded memory');
}

// Shuffle Hands never deals to a knocked-out seat, which used to leave the
// next bot step throwing and the table frozen for good.
{
  const dealt = initializeGame(
    ['You', 'Gone', 'Next'],
    { ...NO_MERCY_RULES, allowShuffleCard: true, botDifficulty: 'standard' },
    [false, true, true],
  );
  const goneHand = dealt.players[1].hand;
  const shuffleCard = card('the-shuffle', 'wild', 'shuffle');
  const base: GameState = {
    ...calm(dealt),
    currentPlayerIndex: 0,
    players: dealt.players.map((player, index) =>
      index === 0
        ? { ...player, hand: [shuffleCard, ...player.hand] }
        : index === 1
          ? { ...player, hand: [], eliminated: true }
          : player,
    ),
    outOfPlayPile: goneHand,
  };
  const after = playCard(base, 0, 'the-shuffle', 'red');
  assert.equal(after.players[1].hand.length, 0, 'Knocked-out seat stays out');
  assert.ok(
    after.players[0].hand.length > 0 && after.players[2].hand.length > 0,
  );
  assert.equal(after.lastAction.type, 'play');
  if (after.lastAction.type === 'play')
    assert.equal(after.lastAction.shuffledHands, true);
  // The following bot steps must not throw.
  let next = after;
  for (let step = 0; step < 12 && !next.winnerId; step += 1)
    next = playBotStep(next);
  assert.ok(
    next.players.every(
      (player) => !player.eliminated || player.hand.length === 0,
    ),
  );
}

// A deadlocked table (nothing to draw, nothing playable anywhere) ends with
// the lightest hand instead of passing forever.
{
  const dealt = initializeGame(['You', 'Bot'], { ...CLASSIC_RULES }, [
    false,
    true,
  ]);
  const deadlocked: GameState = {
    ...calm(dealt),
    currentPlayerIndex: 0,
    activeColor: 'blue',
    direction: 1,
    discardPile: [card('top', 'blue', '5')],
    drawPile: [],
    players: dealt.players.map((player, index) => ({
      ...player,
      hand:
        index === 0
          ? [card('r1', 'red', '1'), card('r2', 'red', '2')]
          : [card('g3', 'green', '3'), card('y4', 'yellow', '4')],
    })),
  };
  const after = drawOneCard(deadlocked, 0);
  assert.equal(after.lastAction.type, 'deadlock');
  assert.equal(
    after.winnerId,
    deadlocked.players[0].id,
    'Fewest cards, current seat first',
  );
}

// Jump-ins use one predicate: a card the hand marks legal is accepted.
{
  const dealt = initializeGame(
    ['You', 'Jumper', 'Bot'],
    { ...CLASSIC_RULES, allowJumpIn: true },
    [false, false, true],
  );
  const top = card('top', 'red', '4');
  const matching = card('jump', 'red', '4');
  const state: GameState = {
    ...calm(dealt),
    currentPlayerIndex: 0,
    direction: 1,
    activeColor: 'red',
    drawnThisTurn: true,
    discardPile: [top],
    players: dealt.players.map((player, index) =>
      index === 0
        ? { ...player, hand: [card('b7', 'blue', '7')] }
        : index === 1
          ? { ...player, hand: [matching, card('b9', 'blue', '9')] }
          : player,
    ),
  };
  assert.equal(canPlayCard(matching, state, 1), true, 'Shown as legal');
  assert.equal(canJumpInPlay(matching, state, 1), true);
  const after = playCard(state, 1, 'jump');
  assert.equal(after.discardPile.at(-1)?.id, 'jump');
  assert.equal(after.currentPlayerIndex, 2, 'Play continues from the jumper');
  // The jumper's own restrictions still apply.
  assert.equal(canJumpInPlay(card('b9', 'blue', '9'), state, 1), false);
  const strict: GameState = {
    ...state,
    rules: { ...state.rules, canFinishWithActionCard: false },
    discardPile: [card('skip-top', 'red', 'skip')],
    players: state.players.map((player, index) =>
      index === 1 ? { ...player, hand: [card('skip', 'red', 'skip')] } : player,
    ),
  };
  assert.equal(canPlayCard(card('skip', 'red', 'skip'), strict, 1), false);
  assert.throws(() => playCard(strict, 1, 'skip'), /Jump-in|cannot be played/);
}

// "Play the card you drew" follows the draw rule, not the edition.
{
  const dealt = initializeGame(
    ['You', 'Bot'],
    { ...CLASSIC_RULES, drawUntilPlayable: true },
    [false, true],
  );
  const drawn = card('drawn', 'red', '3');
  const state: GameState = {
    ...calm(dealt),
    currentPlayerIndex: 0,
    pendingDraw: 0,
    pendingDrawType: null,
    activeColor: 'red',
    drawnThisTurn: true,
    discardPile: [card('top', 'blue', '8')],
    players: dealt.players.map((player, index) =>
      index === 0 ? { ...player, hand: [drawn] } : player,
    ),
  };
  assert.throws(() => passTurn(state, 0), /Play the card you just drew/);
}

// Bots decline swaps that grow their own hand and the two-player Reverse +4.
{
  const dealt = initializeGame(
    ['You', 'Bot'],
    { ...CLASSIC_RULES, sevenZero: true, botDifficulty: 'standard' },
    [false, true],
  );
  const seven = card('seven', 'red', '7');
  const three = card('three', 'red', '3');
  const state: GameState = {
    ...calm(dealt),
    currentPlayerIndex: 1,
    activeColor: 'red',
    discardPile: [card('top', 'red', '9')],
    players: dealt.players.map((player, index) =>
      index === 0
        ? {
            ...player,
            hand: (['1', '2', '3', '4'] as const).map((n) =>
              card(`y${n}`, 'yellow', n),
            ),
          }
        : { ...player, hand: [seven, three] },
    ),
  };
  assert.equal(getBotMove(state, 1).action, 'play');
  assert.equal((getBotMove(state, 1) as { cardId: string }).cardId, 'three');
  const forced: GameState = {
    ...state,
    players: state.players.map((player, index) =>
      index === 1 ? { ...player, hand: [seven] } : player,
    ),
  };
  assert.equal(
    getBotMove(forced, 1).action,
    'draw',
    'Drawing beats a harmful swap',
  );

  const reverseFour = card('rev4', 'wild', 'wildReverseDraw4');
  const twoPlayer: GameState = {
    ...state,
    rules: { ...state.rules, sevenZero: false },
    activeColor: 'blue',
    players: dealt.players.map((player, index) =>
      index === 0
        ? {
            ...player,
            hand: (['1', '2', '3', '4', '5'] as const).map((n) =>
              card(`g${n}`, 'green', n),
            ),
          }
        : { ...player, hand: [reverseFour, card('blue2', 'blue', '2')] },
    ),
  };
  assert.equal(
    (getBotMove(twoPlayer, 1) as { cardId: string }).cardId,
    'blue2',
  );
  const casual: GameState = {
    ...twoPlayer,
    rules: { ...twoPlayer.rules, botDifficulty: 'casual' },
  };
  assert.equal(
    (getBotMove(casual, 1) as { cardId: string }).cardId,
    'rev4',
    'Casual stays greedy',
  );
}

// ── Seeded games ──────────────────────────────────────────────────────────────

// mulberry32 — deterministic PRNG that stands in for Math.random per game.
function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const nativeRandom = Math.random;

// Deep-freeze every object reachable from the state so mutation throws.
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object))
      deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}
const isMutationError = (error: unknown) =>
  /read only|not extensible/i.test(String((error as Error)?.message));

const PROFILES: Record<string, GameRules> = {
  classic: { ...CLASSIC_RULES },
  no_mercy: { ...NO_MERCY_RULES },
  all_wild: { ...ALL_WILD_RULES },
  // Stacked house rules on the Classic deck.
  stacked: {
    ...CLASSIC_RULES,
    stackDraw2: true,
    stackWild4: true,
    allowWild4OnDraw2: true,
    allowDoublePlaySameNumber: true,
    sevenZero: true,
    penalizeFalseCallOut: true,
    eliminationHandLimit: 25,
    drawUntilPlayable: true,
  },
  // Extra deck cards, stricter UNO finish and jump-ins.
  extras: {
    ...CLASSIC_RULES,
    allowDiscardAll: true,
    allowShuffleCard: true,
    canFinishWithActionCard: false,
    missedUnoDrawPenalty: 4,
    startingHandSize: 10,
    allowJumpIn: true,
  },
  // No Mercy with Shuffle Hands, pairs and a strict finish.
  nm_custom: {
    ...NO_MERCY_RULES,
    allowShuffleCard: true,
    allowDoublePlaySameNumber: true,
    canFinishWithActionCard: false,
  },
  // All Wild with stacking, a mercy cap and jump-ins.
  aw_stack: {
    ...ALL_WILD_RULES,
    stackDraw2: true,
    stackWild4: true,
    eliminationHandLimit: 20,
    allowJumpIn: true,
    penalizeFalseCallOut: true,
  },
  classic_pairs: {
    ...CLASSIC_RULES,
    sevenZero: true,
    allowDoublePlaySameNumber: true,
    allowDoublePlayExactMatchOnly: true,
  },
};

const MAX_STEPS = Number(process.env.UNO_FUZZ_MAX_STEPS ?? 3000);
const SEEDS = (process.env.UNO_FUZZ_SEEDS ?? '1,2,3').split(',').map(Number);
const PLAYER_COUNTS = (process.env.UNO_FUZZ_PLAYERS ?? '2,3,4,6')
  .split(',')
  .map(Number);
const DIFFICULTIES = ['casual', 'standard', 'tactical'] as const;
const JUMP_IN_PROBABILITY = 0.35;

interface Failure {
  game: string;
  step: number;
  kind: string;
  detail: string;
}
const failures: Failure[] = [];
const stats = {
  games: 0,
  turns: 0,
  steps: 0,
  jumpIns: 0,
  swaps7: 0,
  harmfulSwaps7: 0,
  selfReverseFours: 0,
  maxVoluntaryDraw: 0,
  deadlocks: 0,
};

function allCards(state: GameState): Card[] {
  return [
    ...state.drawPile,
    ...state.discardPile,
    ...state.players.flatMap((player) => player.hand),
    ...(state.outOfPlayPile ?? []),
  ];
}

function handsSignature(state: GameState): string {
  return state.players
    .map((player) =>
      player.hand
        .map((entry) => entry.id)
        .sort()
        .join(','),
    )
    .join('|');
}

function checkInvariants(
  state: GameState,
  expectedCards: number,
  context: string,
  step: number,
): void {
  const fail = (kind: string, detail: string) =>
    failures.push({ game: context, step, kind, detail });
  const count = state.players.length;
  if (
    !Number.isInteger(state.currentPlayerIndex) ||
    state.currentPlayerIndex < 0 ||
    state.currentPlayerIndex >= count
  )
    fail(
      'index-out-of-range',
      `currentPlayerIndex=${state.currentPlayerIndex}`,
    );
  else if (state.players[state.currentPlayerIndex].eliminated)
    fail('current-player-eliminated', `idx=${state.currentPlayerIndex}`);
  const cards = allCards(state);
  if (cards.length !== expectedCards)
    fail(
      'card-conservation',
      `total=${cards.length} expected=${expectedCards}`,
    );
  const ids = new Set(cards.map((entry) => entry.id));
  if (ids.size !== cards.length)
    fail('duplicate-card-ids', `unique=${ids.size}`);
  if (state.pendingDraw < 0)
    fail('pending-draw-invalid', `pendingDraw=${state.pendingDraw}`);
  if ((state.pendingDraw === 0) !== (state.pendingDrawType === null))
    fail('pending-draw-type-mismatch', `pendingDraw=${state.pendingDraw}`);
  for (const player of state.players) {
    if (player.eliminated && player.hand.length > 0)
      fail('eliminated-with-cards', `${player.id} holds ${player.hand.length}`);
    if (!player.eliminated && player.hand.length === 0 && !state.winnerId)
      fail(
        'empty-hand-no-winner',
        `${player.id} has an empty hand but no winner`,
      );
  }
  if (state.rules.gameMode !== 'all_wild') {
    const top = state.discardPile[state.discardPile.length - 1];
    if (!top) fail('empty-discard', 'discardPile is empty');
    else if (top.color !== 'wild' && top.color !== state.activeColor)
      fail(
        'top-color-vs-active',
        `top=${top.color} active=${state.activeColor}`,
      );
    if (
      !['red', 'yellow', 'green', 'blue'].includes(state.activeColor as string)
    )
      fail('active-color-invalid', `activeColor=${state.activeColor}`);
  }
  if (state.winnerId) {
    const winner = state.players.find((player) => player.id === state.winnerId);
    if (!winner) fail('winner-unknown', state.winnerId);
    else if (winner.eliminated) fail('winner-eliminated', state.winnerId);
    else if (
      winner.hand.length !== 0 &&
      state.lastAction.type !== 'deadlock' &&
      !state.players.every(
        (other) => other.id === winner.id || other.eliminated,
      )
    )
      fail('winner-has-cards', `${winner.id} holds ${winner.hand.length}`);
  }
}

function runGame(
  profile: string,
  players: number,
  difficulty: string,
  seed: number,
): boolean {
  Math.random = mulberry32(seed);
  const rules: GameRules = {
    ...PROFILES[profile],
    botDifficulty: difficulty as GameRules['botDifficulty'],
  };
  const names = Array.from({ length: players }, (_, index) => `P${index}`);
  const expectedCards = createGameDeck(validateGameRules(rules)).length;
  let state = initializeGame(
    names,
    rules,
    names.map(() => true),
  );
  const context = `${profile}/${players}p/${difficulty}#${seed}`;
  stats.games += 1;
  const seen = new Map<string, number>();
  let steps = 0;

  while (!state.winnerId && steps < MAX_STEPS) {
    state = deepFreeze(state);
    const before = state;
    const pendingBefore = before.pendingDraw;
    let jumped = false;

    // Engine bots never jump in; the check drives jump-ins to exercise the path.
    if (rules.allowJumpIn && Math.random() < JUMP_IN_PROBABILITY) {
      for (let seat = 0; seat < players && !jumped; seat += 1) {
        if (
          seat === before.currentPlayerIndex ||
          before.players[seat].eliminated
        )
          continue;
        const candidate = before.players[seat].hand.find((entry) =>
          canJumpInPlay(entry, before, seat),
        );
        if (!candidate) continue;
        try {
          const needsTarget =
            candidate.value === 'wildTargetDraw2' ||
            candidate.value === 'wildForcedSwap' ||
            (candidate.value === '7' && before.rules.sevenZero);
          const target = needsTarget
            ? before.players.find(
                (player, index) => index !== seat && !player.eliminated,
              )?.id
            : undefined;
          state = playCard(
            before,
            seat,
            candidate.id,
            candidate.color === 'wild' ? 'red' : undefined,
            { targetPlayerId: target },
          );
          jumped = true;
          stats.jumpIns += 1;
        } catch (error) {
          failures.push({
            game: context,
            step: steps,
            kind: isMutationError(error) ? 'mutation' : 'jump-in-rejected',
            detail: `${(error as Error).message} | ${candidate.color} ${candidate.value} | drawnThisTurn=${before.drawnThisTurn}`,
          });
        }
      }
    }
    if (!jumped) {
      try {
        state = playBotStep(before);
      } catch (error) {
        failures.push({
          game: context,
          step: steps,
          kind: isMutationError(error) ? 'mutation' : 'thrown-error',
          detail: `${(error as Error).message} | lastAction=${JSON.stringify(before.lastAction)} | hands=${before.players.map((player) => player.hand.length).join('/')}`,
        });
        return false;
      }
    }

    steps += 1;
    checkInvariants(state, expectedCards, context, steps);
    const action = state.lastAction;
    if (action.type === 'deadlock') stats.deadlocks += 1;
    // Color Roulette reveals are their own rule; only voluntary draws are capped.
    if (
      action.type === 'draw' &&
      pendingBefore === 0 &&
      !before.pendingRoulette &&
      action.count > stats.maxVoluntaryDraw
    )
      stats.maxVoluntaryDraw = action.count;
    if (action.type === 'play' && action.playerId) {
      const actor = before.players.findIndex(
        (player) => player.id === action.playerId,
      );
      const activeCount = before.players.filter(
        (player) => !player.eliminated,
      ).length;
      if (action.card.value === '7' && rules.sevenZero && action.targetId) {
        stats.swaps7 += 1;
        const kept = before.players[actor].hand.length - 1;
        const target = before.players.find(
          (player) => player.id === action.targetId,
        );
        if (target && target.hand.length > kept) stats.harmfulSwaps7 += 1;
      }
      // A free choice only: after a draw-until-playable the drawn card must go.
      if (
        action.card.value === 'wildReverseDraw4' &&
        activeCount === 2 &&
        before.players[actor].hand.length > 1 &&
        !before.drawnThisTurn &&
        pendingBefore === 0 &&
        rules.botDifficulty !== 'casual'
      )
        stats.selfReverseFours += 1;
    }

    const signature = `${state.currentPlayerIndex}#${handsSignature(state)}#${state.pendingDraw}`;
    const repeats = (seen.get(signature) ?? 0) + 1;
    seen.set(signature, repeats);
    if (repeats > players * 3) {
      failures.push({
        game: context,
        step: steps,
        kind: 'stall-loop',
        detail: `signature repeated ${repeats}x; drawPile=${state.drawPile.length} hands=${state.players.map((player) => player.hand.length).join('/')}`,
      });
      return false;
    }
  }
  stats.steps += steps;
  stats.turns += state.turnCount;
  if (!state.winnerId) {
    failures.push({
      game: context,
      step: steps,
      kind: 'unfinished',
      detail: `turns=${state.turnCount}`,
    });
    return false;
  }
  return true;
}

const deckSizes = Object.fromEntries(
  Object.entries(PROFILES).map(([name, rules]) => [
    name,
    createGameDeck(validateGameRules(rules)).length,
  ]),
);
assert.ok(
  deckSizes.classic === 108 &&
    deckSizes.no_mercy === 168 &&
    deckSizes.all_wild === 112,
);

const started = Date.now();
for (const profile of Object.keys(PROFILES))
  for (const players of PLAYER_COUNTS)
    for (const difficulty of DIFFICULTIES)
      for (const seedBase of SEEDS) {
        const seed =
          (seedBase * 1000003) ^
          (players * 7919) ^
          (profile.length * 131) ^
          (DIFFICULTIES.indexOf(difficulty) * 31);
        runGame(profile, players, difficulty, seed);
      }
Math.random = nativeRandom;

assert.deepEqual(
  failures.slice(0, 5),
  [],
  `${failures.length} fuzz failures; first: ${JSON.stringify(failures[0] ?? null)}`,
);
assert.equal(failures.length, 0, 'Every seeded game completes cleanly');
assert.ok(stats.games >= 200, `Only ${stats.games} games ran`);
assert.ok(
  stats.jumpIns >= 50,
  `Jump-ins were not exercised (${stats.jumpIns})`,
);
assert.ok(
  stats.harmfulSwaps7 / Math.max(1, stats.swaps7) < 0.25,
  `${stats.harmfulSwaps7} of ${stats.swaps7} bot 7-swaps grew the bot's own hand`,
);
assert.equal(
  stats.selfReverseFours,
  0,
  'Considered bots self-drew on a two-player Reverse +4',
);
assert.ok(
  stats.maxVoluntaryDraw <= 10,
  `A voluntary draw took ${stats.maxVoluntaryDraw} cards`,
);

console.log(
  `Engine fuzz passed: ${stats.games} seeded games, ${stats.turns} turns, ${stats.jumpIns} jump-ins, ` +
    `${stats.swaps7} 7-swaps (${stats.harmfulSwaps7} harmful), ${stats.deadlocks} deadlocks, ` +
    `longest voluntary draw ${stats.maxVoluntaryDraw}, ${Date.now() - started}ms.`,
);

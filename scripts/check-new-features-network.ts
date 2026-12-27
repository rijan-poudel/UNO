// Live Socket.IO protocol checks for WP6-WP10 features:
// challengeWild4 schema guard, 2v2 teamMode pass-through, and between-round joins.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { io, type Socket } from 'socket.io-client';
import type {
  Ack,
  MultiplayerAction,
  RoomSnapshot,
} from '../types/multiplayer';
import { CLASSIC_RULES } from '../types/rules';
import { toPresentationGame } from '../lib/gameView';
import { getBotMove } from '../lib/botSupport';
import { getCardPlayChoices } from '../lib/gameRules';
import { isTeamGame } from '../lib/teams';

const url = process.env.UNO_CHECK_SOCKET_URL ?? 'http://localhost:3001';
const clients: Socket[] = [];

async function connect(): Promise<Socket> {
  const socket = io(url, {
    transports: ['websocket'],
    forceNew: true,
    auth: { protocolVersion: 2 },
  });
  clients.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

async function request(socket: Socket, event: string, payload: unknown) {
  const ack = (await socket.timeout(5000).emitWithAck(event, payload)) as Ack<{
    room: RoomSnapshot;
    playerId: string;
  }>;
  assert.equal(ack.ok, true, ack.ok ? '' : ack.error);
  return ack.data;
}

async function main() {
  try {
    const sockets = await Promise.all([
      connect(),
      connect(),
      connect(),
      connect(),
      connect(),
    ]);
    const [host, p1, p2, p3, newcomer] = sockets;
    const seated = [host, p1, p2, p3];

    // 1. Create a 4-seat Classic room with 2v2 Teams + Points Match + challengeWild4.
    const created = await request(host, 'room:create', {
      playerName: 'Team A1',
      deviceId: randomBytes(12).toString('hex'),
      rules: {
        ...CLASSIC_RULES,
        teamMode: true,
        challengeWild4: true,
        scoring: 'points',
        pointsTarget: 500,
        startingHandSize: 2,
      },
    });
    const roomId = created.room.roomId;
    assert.equal(
      created.room.rules?.teamMode,
      true,
      'teamMode persists on create',
    );
    assert.equal(
      created.room.rules?.challengeWild4,
      true,
      'challengeWild4 persists on create',
    );

    const ids = [created.playerId];
    for (let i = 1; i < seated.length; i++) {
      ids.push(
        (
          await request(seated[i], 'room:join', {
            roomId,
            playerName: `Seat ${i}`,
            deviceId: randomBytes(12).toString('hex'),
          })
        ).playerId,
      );
    }

    let room = (await request(host, 'room:start', { roomId })).room;
    assert.ok(room.game);
    assert.equal(
      isTeamGame({ rules: room.game.rules, players: room.game.players }),
      true,
      '4-seat room with teamMode runs as a team game',
    );

    // 2. Outsider cannot join mid-round.
    const midRoundJoin = (await newcomer
      .timeout(5000)
      .emitWithAck('room:join', {
        roomId,
        playerName: 'Latecomer',
        deviceId: randomBytes(12).toString('hex'),
      })) as Ack<unknown>;
    assert.equal(
      midRoundJoin.ok,
      false,
      'Newcomers blocked during active round',
    );

    // 3. challengeWild4 schema is accepted and authoritatively rejected when no challenge is open.
    const actorIndex = room.game.currentPlayerIndex;
    const actorSocket = seated[ids.indexOf(room.game.players[actorIndex].id)];
    const badChallenge = (await actorSocket
      .timeout(5000)
      .emitWithAck('game:action', {
        roomId,
        action: { type: 'challengeWild4' },
      })) as Ack<unknown>;
    assert.equal(badChallenge.ok, false);
    assert.match(
      badChallenge.ok ? '' : badChallenge.error,
      /challenge/i,
      'Rejected challenge explains the missing pending challenge',
    );

    // 4. Play the round to completion.
    for (let step = 0; step < 500 && !room.game?.winnerId; step++) {
      assert.ok(room.game);
      const actorId = room.game.players[room.game.currentPlayerIndex].id;
      const socket = seated[ids.indexOf(actorId)];
      room = (
        await request(socket, 'game:action', {
          roomId,
          action: { type: 'resumeControl' },
        })
      ).room;
      const game = toPresentationGame(room.game)!;
      const move = getBotMove(game, game.currentPlayerIndex);
      let action: MultiplayerAction;
      if (move.action === 'play') {
        const card = game.players[game.currentPlayerIndex].hand.find(
          (c) => c.id === move.cardId,
        )!;
        const remaining = getCardPlayChoices(
          game,
          game.currentPlayerIndex,
          card,
        )[0]?.remaining;
        action = {
          type: 'play',
          cardId: move.cardId,
          chosenColor: move.chosenColor,
          targetPlayerId: move.targetPlayerId,
          declareUno: remaining === 1,
        };
      } else {
        action = {
          type: move.action === 'drawRequired' ? 'draw' : move.action,
        };
      }
      room = (await request(socket, 'game:action', { roomId, action })).room;
    }
    assert.ok(room.game?.winnerId, 'Team round completes online');

    // 5. Newcomer CAN join cleanly between rounds -> room resets to lobby for 5 players.
    const joined = await request(newcomer, 'room:join', {
      roomId,
      playerName: 'Latecomer',
      deviceId: randomBytes(12).toString('hex'),
    });
    assert.equal(
      joined.room.started,
      false,
      'Room returns to lobby for newcomer',
    );
    assert.equal(joined.room.game, null);
    assert.equal(joined.room.players.length, 5);
    assert.equal(
      joined.room.tableScore,
      undefined,
      'Crew score resets when a newcomer joins',
    );

    console.log(
      'New features network checks passed: challengeWild4 validation, 2v2 teamMode online, and between-round join.',
    );
    for (const socket of sockets)
      await request(socket, 'room:leave', { roomId });
  } finally {
    clients.forEach((socket) => socket.disconnect());
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

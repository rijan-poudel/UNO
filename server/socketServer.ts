import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { Server, type Socket } from 'socket.io';
import { FriendStore } from './friendStore';
import { SocketRateLimiter } from './rateLimiter';
import { isOriginAllowed, parseConfiguredOrigins } from './originPolicy';
import {
  RoomSnapshotStore,
  type PersistedRoom,
  type PersistedRoomPlayer,
} from './roomSnapshotStore';
import {
  friendInviteAcceptSchema,
  friendInviteDeclineSchema,
  friendInviteSchema,
  gameActionSchema,
  parseSocketPayload,
  presenceUpdateSchema,
  profileAvatarSchema,
  roomCreateSchema,
  roomEmoteSchema,
  roomIdOnlySchema,
  roomJoinSchema,
  roomKickSchema,
  roomSetRulesSchema,
  roomStartSchema,
  socialRemoveSchema,
  socialRequestSchema,
  socialRespondSchema,
  socialSyncSchema,
} from './socketSchemas';
import { initializeGame } from '../lib/gameSetup';
import { isAvatarId } from '../lib/playerAvatars';
import { validateGameRules } from '../lib/validateGameRules';
import { isRoomCode } from '../lib/roomCodes';
import { toGameView, toPresentationGame } from '../lib/gameView';
import { recordTableWin, startTableRound } from '../lib/tableScore';
import {
  defaultRules,
  CLASSIC_RULES,
  NO_MERCY_RULES,
  ALL_WILD_RULES,
  FLIP_RULES,
  type GameRules,
} from '../types/rules';
import {
  playCard,
  challengeWild4,
  chooseRouletteColor,
  drawOneCard,
  drawRequiredCards,
  passTurn,
  declareUno,
  callOutUno,
} from '../lib/gameActions';
import { playBotStep } from '../lib/botSupport';
import { canJumpInPlay, canPlayCard } from '../lib/gameRules';
import {
  BOT_TURN_MS,
  FORCED_DRAW_DELAY_MS,
  expireTurn,
  hasForcedPenalty,
  resumePlayerControl,
  withTurnDeadline,
} from '../lib/turnFlow';
import type { GameState } from '../types/game';
import type {
  Ack,
  FriendPresenceState,
  FriendInvite,
  PresencePayload,
  QuickEmoteId,
  RoomActionPayload,
  RoomEmoteEvent,
  RoomSnapshot as PrivateRoomSnapshot,
  SocialSnapshot,
} from '../types/multiplayer';

const PORT = Number(process.env.PORT ?? process.env.UNO_SOCKET_PORT ?? 3001);
const MAX_ROOM_PLAYERS = 6;
const MAX_ROOMS = Math.max(10, Number(process.env.UNO_MAX_ROOMS ?? 1000));
const IDLE_LOBBY_TTL_MS = 30 * 60_000;
const IDLE_GAME_TTL_MS = 2 * 60 * 60_000;
const ALLOW_LOCAL_CORS =
  process.env.NODE_ENV !== 'production' ||
  process.env.UNO_ALLOW_LOCAL_CORS === 'true';

// Legacy browsers receive anonymous backs in the old shape, never secret faces.
type RoomSnapshot = Omit<PrivateRoomSnapshot, 'game'> & {
  game: PrivateRoomSnapshot['game'] | GameState;
};

const configuredCorsOrigins = parseConfiguredOrigins(
  process.env.UNO_CORS_ORIGINS,
);
const originPolicy = {
  configuredOrigins: configuredCorsOrigins,
  allowLocal: ALLOW_LOCAL_CORS,
};

function isAllowedOrigin(origin: string): boolean {
  return isOriginAllowed(origin, originPolicy);
}

type ServerRoomPlayer = PersistedRoomPlayer;
type ServerRoom = PersistedRoom;

function resolveImmutableRules(
  rules?: Partial<GameRules>,
  profileId?: string,
): GameRules {
  const validated = validateGameRules(rules);
  // The match format travels with the table, not the edition.
  const matchFormat = {
    scoring: validated.scoring,
    pointsTarget: validated.pointsTarget,
    teamMode: validated.teamMode,
  };
  if (profileId === 'classic') {
    return {
      ...CLASSIC_RULES,
      ...matchFormat,
      botDifficulty: validated.botDifficulty,
      maxPlayers: validated.maxPlayers,
    };
  }
  if (profileId === 'no_mercy') {
    return {
      ...NO_MERCY_RULES,
      ...matchFormat,
      botDifficulty: validated.botDifficulty,
      maxPlayers: Math.min(6, validated.maxPlayers),
    };
  }
  if (profileId === 'all_wild') {
    return {
      ...ALL_WILD_RULES,
      ...matchFormat,
      botDifficulty: validated.botDifficulty,
      maxPlayers: validated.maxPlayers,
    };
  }
  if (profileId === 'flip') {
    return {
      ...FLIP_RULES,
      ...matchFormat,
      botDifficulty: validated.botDifficulty,
      maxPlayers: validated.maxPlayers,
    };
  }
  return validateGameRules({
    ...(validated.gameMode === 'no_mercy'
      ? NO_MERCY_RULES
      : validated.gameMode === 'all_wild'
        ? ALL_WILD_RULES
        : validated.gameMode === 'flip'
          ? FLIP_RULES
          : defaultRules),
    ...validated,
  });
}

interface PresenceRecord {
  socketId: string;
  deviceId: string;
  friendCode: string;
  playerName: string;
  lastSeenAt: number;
}

interface PendingInviteRecord extends FriendInvite {
  toFriendCode: string;
}

const rooms = new Map<string, ServerRoom>();
const turnClocks = new Map<
  string,
  {
    game: GameState;
    signature: string;
    timer: ReturnType<typeof setTimeout> | null;
  }
>();
const orphanedRoomTimers = new Map<string, ReturnType<typeof setTimeout>>();
const wildChoiceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const playerBySocket = new Map<string, { roomId: string; playerId: string }>();
const presenceBySocket = new Map<string, PresenceRecord>();
const presenceByFriendCode = new Map<string, PresenceRecord>();
const pendingInvites = new Map<string, PendingInviteRecord>();
const friends = new FriendStore(
  process.env.UNO_SOCIAL_FILE ?? resolve('.data/friends.json'),
);
const roomSnapshots = new RoomSnapshotStore(process.env.UNO_ROOM_SNAPSHOT_FILE);
const rateLimiter = new SocketRateLimiter();
const lastSocialStatuses = new Map<string, FriendPresenceState>();

function persistRooms(): void {
  roomSnapshots.scheduleSave(rooms.values());
}

function touchRoom(room: ServerRoom): void {
  room.lastActivityAt = Date.now();
  persistRooms();
}

function clearWildChoiceTimer(roomId: string): void {
  const timer = wildChoiceTimers.get(roomId);
  if (timer) clearTimeout(timer);
  wildChoiceTimers.delete(roomId);
}

function clearRoomTimers(roomId: string): void {
  const clock = turnClocks.get(roomId);
  if (clock?.timer) clearTimeout(clock.timer);
  turnClocks.delete(roomId);
  const botTimer = botTimers.get(roomId);
  if (botTimer) clearTimeout(botTimer);
  botTimers.delete(roomId);
  const orphanTimer = orphanedRoomTimers.get(roomId);
  if (orphanTimer) clearTimeout(orphanTimer);
  orphanedRoomTimers.delete(roomId);
  for (const key of lobbySeatTimers.keys())
    if (key.startsWith(`${roomId}:`)) clearLobbySeatTimer(key);
  clearWildChoiceTimer(roomId);
}

/** Nobody connected: keep the table briefly so a refresh can find it again. */
function scheduleOrphanCleanup(
  room: ServerRoom,
  ioServer: Server,
  delayMs = ORPHAN_GAME_GRACE_MS,
): void {
  if (orphanedRoomTimers.has(room.roomId)) return;
  orphanedRoomTimers.set(
    room.roomId,
    setTimeout(() => {
      orphanedRoomTimers.delete(room.roomId);
      if (
        rooms.get(room.roomId) !== room ||
        room.players.some((p) => p.connected)
      )
        return;
      removeInvitesForRoom(room.roomId, ioServer);
      clearRoomTimers(room.roomId);
      rooms.delete(room.roomId);
      persistRooms();
    }, delayMs),
  );
}

// A lobby refresh takes a few seconds. Keep the disconnected seat so the host
// returns as host, then drop it if nobody comes back.
const ORPHAN_GAME_GRACE_MS = 45_000;
const ORPHAN_LOBBY_GRACE_MS = 15_000;
const LOBBY_SEAT_GRACE_MS = 20_000;
const lobbySeatTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearLobbySeatTimer(key: string): void {
  const timer = lobbySeatTimers.get(key);
  if (timer) clearTimeout(timer);
  lobbySeatTimers.delete(key);
}

function scheduleLobbySeatExpiry(
  room: ServerRoom,
  playerId: string,
  ioServer: Server,
): void {
  const key = `${room.roomId}:${playerId}`;
  clearLobbySeatTimer(key);
  lobbySeatTimers.set(
    key,
    setTimeout(() => {
      lobbySeatTimers.delete(key);
      const live = rooms.get(room.roomId);
      if (live !== room || live.started) return;
      const index = live.players.findIndex((p) => p.playerId === playerId);
      if (index === -1 || live.players[index].connected) return;
      live.players.splice(index, 1);
      live.tableScore = undefined;
      ensureHumanHost(live);
      touchRoom(live);
      broadcastRoom(ioServer, live);
      if (!live.players.some((p) => p.connected))
        scheduleOrphanCleanup(live, ioServer, ORPHAN_LOBBY_GRACE_MS);
    }, LOBBY_SEAT_GRACE_MS),
  );
}

/** The peer address, honouring a proxy only when the deployment trusts one. */
function clientKey(socket: Socket): string {
  if (process.env.UNO_TRUST_PROXY === 'true') {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
      ?.split(',')[0]
      .trim();
    if (first) return `ip:${first}`;
  }
  return `ip:${socket.conn.remoteAddress ?? 'unknown'}`;
}

function tokensMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

function makeReconnectToken(): string {
  return randomBytes(16).toString('hex');
}

function socketSupportsReconnectToken(socketId: string): boolean {
  return (
    io.sockets.sockets.get(socketId)?.handshake.auth?.supportsReconnectToken ===
    true
  );
}

function socialStatus(code: string): FriendPresenceState {
  const presence = presenceByFriendCode.get(code);
  if (!presence || !io.sockets.sockets.has(presence.socketId)) return 'offline';
  return playerBySocket.has(presence.socketId) ? 'playing' : 'online';
}
function publishSocial(codes: string[]): void {
  for (const code of new Set(codes)) {
    const presence = presenceByFriendCode.get(code);
    if (presence)
      io.to(presence.socketId).emit(
        'social:update',
        friends.snapshot(code, socialStatus),
      );
  }
}
function requireFriendCode(socketId: string): string {
  const presence = presenceBySocket.get(socketId);
  if (!presence) throw new Error('Reconnect before updating friends.');
  return presence.friendCode;
}
function updateSocialStatus(socketId: string): void {
  const presence = presenceBySocket.get(socketId);
  if (!presence) return;
  const status = socialStatus(presence.friendCode);
  if (lastSocialStatuses.get(presence.friendCode) === status) return;
  lastSocialStatuses.set(presence.friendCode, status);
  publishSocial([
    presence.friendCode,
    ...friends.friendCodes(presence.friendCode),
  ]);
}

function makeRoomId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(
    randomBytes(6),
    (byte) => alphabet[byte % alphabet.length],
  ).join('');
}

function makePlayerId(existingCount: number): string {
  return `player_${existingCount}`;
}

function makeInviteId(): string {
  return `invite_${randomBytes(12).toString('hex')}`;
}

function normalizeFriendCode(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function makeNextPlayerId(players: ServerRoomPlayer[]): string {
  const existingIds = new Set(players.map((player) => player.playerId));
  let cursor = 0;
  while (existingIds.has(`player_${cursor}`)) {
    cursor += 1;
  }
  return `player_${cursor}`;
}

function toSnapshot(
  room: ServerRoom,
  viewerId: string,
  socketId: string,
): RoomSnapshot {
  if (room.game) {
    room.game = recordTableWin(room.game);
    room.tableScore = room.game.tableScore;
  }
  synchronizeRoomTurn(room);
  const view = room.game ? toGameView(room.game, viewerId) : null;
  const privateFormat =
    io.sockets.sockets.get(socketId)?.handshake.auth.protocolVersion === 2;
  return {
    tableScore: room.tableScore,
    roomId: room.roomId,
    hostPlayerId: room.hostPlayerId,
    players: room.players.map((p) => {
      const presence = p.socketId
        ? presenceBySocket.get(p.socketId)
        : undefined;
      return {
        playerId: p.playerId,
        name: p.name,
        avatarId: p.avatarId,
        connected: p.connected,
        isBot: p.isBot,
        friendCode: presence?.friendCode,
        ready: p.ready,
      };
    }),
    started: room.started,
    game: privateFormat ? view : toPresentationGame(view),
    pendingColorChoice: room.pendingColorChoice
      ? room.pendingColorChoice.playerId === viewerId
        ? room.pendingColorChoice
        : { playerId: room.pendingColorChoice.playerId }
      : null,
    rules: room.rules ?? defaultRules,
    profileId: room.profileId,
  };
}

function snapshotForSocket(room: ServerRoom, socketId: string): RoomSnapshot {
  const member = playerBySocket.get(socketId);
  if (
    !member ||
    member.roomId !== room.roomId ||
    !room.players.some(
      (player) =>
        player.playerId === member.playerId && player.socketId === socketId,
    )
  )
    throw new Error('You are not in this room.');
  return toSnapshot(room, member.playerId, socketId);
}

// One authoritative deadline per turn, shared by all clients and reconnects.
function synchronizeRoomTurn(room: ServerRoom): void {
  const previous = turnClocks.get(room.roomId);
  if (
    !room.started ||
    !room.game ||
    room.game.winnerId ||
    !room.players.some((player) => player.connected)
  ) {
    if (previous?.timer) clearTimeout(previous.timer);
    turnClocks.delete(room.roomId);
    return;
  }
  room.game = withTurnDeadline(previous?.game ?? null, room.game);
  const game = room.game;
  const current = game.players[game.currentPlayerIndex];
  const humanConnected = room.players.some(
    (player) =>
      player.playerId === current.id && player.connected && !player.isBot,
  );
  const forced =
    humanConnected && !room.pendingColorChoice && hasForcedPenalty(game);
  const signature = `${game.turnCount}:${current.id}:${game.turnDeadlineAt}:${forced}:${humanConnected}`;
  if (previous?.signature === signature) {
    previous.game = game;
    return;
  }
  if (previous?.timer) clearTimeout(previous.timer);
  const record: {
    game: GameState;
    signature: string;
    timer: ReturnType<typeof setTimeout> | null;
  } = { game, signature, timer: null };
  turnClocks.set(room.roomId, record);
  if (!humanConnected || !game.turnDeadlineAt) return;
  const delay = forced
    ? Math.min(
        FORCED_DRAW_DELAY_MS,
        Math.max(0, game.turnDeadlineAt - Date.now()),
      )
    : Math.max(0, game.turnDeadlineAt - Date.now());
  record.timer = setTimeout(() => {
    if (
      rooms.get(room.roomId) !== room ||
      turnClocks.get(room.roomId) !== record ||
      !room.game ||
      room.game.winnerId
    )
      return;
    const live = room.game;
    if (
      live.currentPlayerIndex !== game.currentPlayerIndex ||
      live.turnCount !== game.turnCount
    )
      return;
    try {
      if (forced && (room.pendingColorChoice || !hasForcedPenalty(live))) {
        turnClocks.delete(room.roomId);
        synchronizeRoomTurn(room);
        return;
      }
      room.pendingColorChoice = null;
      clearWildChoiceTimer(room.roomId);
      room.game = forced
        ? drawRequiredCards(live, live.currentPlayerIndex)
        : expireTurn(live);
      touchRoom(room);
      broadcastRoom(io, room);
      runOfflineBotTurns(room);
    } catch (error) {
      console.error('Could not resolve automatic turn:', error);
    }
  }, delay);
}

function socketAvatar(socketId: string): string {
  const avatarId = io.sockets.sockets.get(socketId)?.handshake.auth.avatarId;
  return isAvatarId(avatarId) ? avatarId : 'initials';
}

function createRoomForPlayer(
  socketId: string,
  playerName: string,
  deviceId: string,
  rules?: Partial<GameRules>,
  profileId?: string,
): { room: ServerRoom; playerId: string; reconnectToken: string } {
  if (rooms.size >= MAX_ROOMS) {
    throw new Error('Server is at room capacity. Please try again shortly.');
  }
  let roomId = makeRoomId();
  while (rooms.has(roomId)) {
    roomId = makeRoomId();
  }

  const playerId = makePlayerId(0);
  const reconnectToken = makeReconnectToken();
  const effectiveProfileId = profileId ?? (rules ? undefined : 'classic');
  const room: ServerRoom = {
    roomId,
    hostPlayerId: playerId,
    players: [
      {
        playerId,
        socketId,
        name: playerName.slice(0, 18),
        avatarId: socketAvatar(socketId),
        connected: true,
        deviceId,
        reconnectToken,
        requiresReconnectToken: socketSupportsReconnectToken(socketId),
        isBot: false,
        ready: false,
      },
    ],
    started: false,
    game: null,
    pendingColorChoice: null,
    rules: resolveImmutableRules(rules, effectiveProfileId),
    profileId: effectiveProfileId,
    lastActivityAt: Date.now(),
    removedDeviceIds: [],
  };

  rooms.set(roomId, room);
  playerBySocket.set(socketId, { roomId, playerId });
  persistRooms();
  return { room, playerId, reconnectToken };
}

// Keep a connected human in control. During an empty room's reconnect window,
// retain a human seat so bots can never strand the table's host-only controls.
function ensureHumanHost(room: ServerRoom): void {
  const host = room.players.find(
    (player) => player.playerId === room.hostPlayerId && !player.isBot,
  );
  if (host?.connected) return;
  const nextHost =
    room.players.find((player) => !player.isBot && player.connected) ??
    host ??
    room.players.find((player) => !player.isBot);
  if (nextHost) room.hostPlayerId = nextHost.playerId;
}

function joinRoomAsPlayer(
  room: ServerRoom,
  socketId: string,
  playerName: string,
  deviceId: string,
  io: Server,
  reconnectToken?: string,
): { playerId: string; reconnectToken: string } {
  const safeName = playerName.slice(0, 18);
  const existingPlayerForDevice = room.players.find(
    (player) => player.deviceId === deviceId,
  );
  if (existingPlayerForDevice) {
    if (
      existingPlayerForDevice.reconnectToken &&
      ((reconnectToken &&
        !tokensMatch(existingPlayerForDevice.reconnectToken, reconnectToken)) ||
        (existingPlayerForDevice.requiresReconnectToken && !reconnectToken))
    ) {
      throw new Error(
        'Could not verify your seat token. Join as a new session.',
      );
    }
    // A refresh may connect before the old transport closes. Move the known
    // device's seat atomically, revoking the stale socket before notifying it.
    const previousSocketId = existingPlayerForDevice.socketId;
    if (previousSocketId && previousSocketId !== socketId) {
      playerBySocket.delete(previousSocketId);
      io.sockets.sockets.get(previousSocketId)?.leave(room.roomId);
      io.to(previousSocketId).emit('room:kicked', {
        roomId: room.roomId,
        message: 'Your seat moved to another tab. You can keep playing there.',
      });
    }

    const cleanup = orphanedRoomTimers.get(room.roomId);
    if (cleanup) clearTimeout(cleanup);
    orphanedRoomTimers.delete(room.roomId);
    clearLobbySeatTimer(`${room.roomId}:${existingPlayerForDevice.playerId}`);
    existingPlayerForDevice.socketId = socketId;
    existingPlayerForDevice.connected = true;
    existingPlayerForDevice.ready = false;
    existingPlayerForDevice.name = safeName;
    existingPlayerForDevice.avatarId = socketAvatar(socketId);
    if (!existingPlayerForDevice.reconnectToken) {
      existingPlayerForDevice.reconnectToken = makeReconnectToken();
    }
    if (socketSupportsReconnectToken(socketId)) {
      existingPlayerForDevice.requiresReconnectToken = true;
    }
    if (room.game)
      room.game = {
        ...room.game,
        players: room.game.players.map((player) =>
          player.id === existingPlayerForDevice.playerId
            ? {
                ...player,
                name: safeName,
                avatarId: existingPlayerForDevice.avatarId,
              }
            : player,
        ),
      };
    playerBySocket.set(socketId, {
      roomId: room.roomId,
      playerId: existingPlayerForDevice.playerId,
    });
    if (room.game)
      room.game = resumePlayerControl(
        room.game,
        existingPlayerForDevice.playerId,
      );
    ensureHumanHost(room);
    touchRoom(room);
    runOfflineBotTurns(room);
    return {
      playerId: existingPlayerForDevice.playerId,
      reconnectToken: existingPlayerForDevice.reconnectToken,
    };
  }

  if (room.players.length >= MAX_ROOM_PLAYERS) {
    throw new Error('Room is full.');
  }

  const playerId = makeNextPlayerId(room.players);
  const nextReconnectToken = makeReconnectToken();
  room.tableScore = undefined;
  room.players.push({
    playerId,
    socketId,
    name: safeName,
    avatarId: socketAvatar(socketId),
    connected: true,
    deviceId,
    reconnectToken: nextReconnectToken,
    requiresReconnectToken: socketSupportsReconnectToken(socketId),
    isBot: false,
    ready: false,
  });
  playerBySocket.set(socketId, { roomId: room.roomId, playerId });
  ensureHumanHost(room);
  touchRoom(room);
  runOfflineBotTurns(room);
  return { playerId, reconnectToken: nextReconnectToken };
}

function nextBotName(room: ServerRoom): string {
  const botCount = room.players.filter((player) => player.isBot).length;
  return `Bot ${botCount + 1}`;
}

function addBotSeat(room: ServerRoom): void {
  room.tableScore = undefined;
  const playerId = makeNextPlayerId(room.players);
  room.players.push({
    playerId,
    socketId: '',
    deviceId: `bot:${room.roomId}:${playerId}`,
    name: nextBotName(room),
    connected: false,
    isBot: true,
    ready: true,
  });
}

function upsertPresence(socketId: string, payload: PresencePayload): string {
  const playerName = payload.playerName?.trim();
  const deviceId = payload.deviceId?.trim();
  const friendCode = normalizeFriendCode(payload.friendCode ?? '');
  if (!playerName || !deviceId || friendCode.length < 4) {
    throw new Error('Player name, device id and friend code are required.');
  }
  const member = playerBySocket.get(socketId);
  const actor = member
    ? rooms.get(member.roomId)?.players.find((p) => p.socketId === socketId)
    : undefined;
  if (actor && actor.deviceId !== deviceId)
    throw new Error('This profile belongs to a different device.');
  const socketAvatar =
    io.sockets.sockets.get(socketId)?.handshake.auth.avatarId;
  friends.register({
    friendCode,
    deviceId,
    name: playerName,
    avatarId: isAvatarId(socketAvatar) ? socketAvatar : undefined,
  });

  const existing = presenceByFriendCode.get(friendCode);
  if (
    existing &&
    existing.socketId !== socketId &&
    existing.deviceId !== deviceId
  ) {
    throw new Error('Friend code already in use.');
  }

  const previous = presenceBySocket.get(socketId);
  if (previous && previous.friendCode !== friendCode) {
    presenceByFriendCode.delete(previous.friendCode);
  }

  const record: PresenceRecord = {
    socketId,
    deviceId,
    friendCode,
    playerName,
    lastSeenAt: Date.now(),
  };
  presenceBySocket.set(socketId, record);
  presenceByFriendCode.set(friendCode, record);
  lastSocialStatuses.set(friendCode, socialStatus(friendCode));
  publishSocial([friendCode, ...friends.friendCodes(friendCode)]);
  for (const invite of pendingInvites.values()) {
    if (
      invite.toFriendCode === friendCode &&
      Date.now() - invite.createdAt < INVITE_TTL_MS
    )
      io.to(socketId).emit('friend:invite', invite);
  }
  return friendCode;
}

function removePresence(socketId: string): void {
  const previous = presenceBySocket.get(socketId);
  if (!previous) return;
  presenceBySocket.delete(socketId);
  const existing = presenceByFriendCode.get(previous.friendCode);
  if (existing?.socketId === socketId) {
    presenceByFriendCode.delete(previous.friendCode);
    lastSocialStatuses.delete(previous.friendCode);
  }
  publishSocial(friends.friendCodes(previous.friendCode));
}

function removeInvite(inviteId: string, ioServer: Server): void {
  const invite = pendingInvites.get(inviteId);
  if (!invite) return;
  pendingInvites.delete(inviteId);

  const targetPresence = presenceByFriendCode.get(invite.toFriendCode);
  if (targetPresence) {
    ioServer
      .to(targetPresence.socketId)
      .emit('friend:invite:removed', { inviteId });
  }

  const senderMembership = Array.from(playerBySocket.entries()).find(
    ([, membership]) =>
      membership.playerId === invite.fromPlayerId &&
      membership.roomId === invite.roomId,
  );
  if (senderMembership) {
    ioServer
      .to(senderMembership[0])
      .emit('friend:invite:removed', { inviteId });
  }
}

function findSenderSocketIdForInvite(
  invite: PendingInviteRecord,
): string | null {
  const senderMembership = Array.from(playerBySocket.entries()).find(
    ([, membership]) =>
      membership.playerId === invite.fromPlayerId &&
      membership.roomId === invite.roomId,
  );
  return senderMembership ? senderMembership[0] : null;
}

function removeInvitesForRoom(roomId: string, ioServer: Server): void {
  for (const invite of pendingInvites.values()) {
    if (invite.roomId === roomId) {
      removeInvite(invite.inviteId, ioServer);
    }
  }
}

function leaveRoomForSocket(
  socketId: string,
  ioServer: Server,
  explicit = false,
): void {
  const membership = playerBySocket.get(socketId);
  if (!membership) return;

  playerBySocket.delete(socketId);
  updateSocialStatus(socketId);
  const room = rooms.get(membership.roomId);
  if (!room) return;

  const playerIndex = room.players.findIndex(
    (player) => player.playerId === membership.playerId,
  );
  if (playerIndex === -1) return;

  const player = room.players[playerIndex];
  if (room.started) {
    player.connected = false;
    player.socketId = '';
    player.ready = true;

    ensureHumanHost(room);
    runOfflineBotTurns(room);
  } else if (explicit) {
    room.players.splice(playerIndex, 1);
    room.tableScore = undefined;
    ensureHumanHost(room);
  } else {
    // A dropped lobby connection keeps its seat for a moment: a refresh must
    // not hand the table to somebody else or make the host a newcomer.
    player.connected = false;
    player.socketId = '';
    scheduleLobbySeatExpiry(room, player.playerId, ioServer);
  }

  const hasConnectedPlayers = room.players.some((p) => p.connected);
  if (!hasConnectedPlayers) {
    const clock = turnClocks.get(room.roomId);
    if (clock?.timer) clearTimeout(clock.timer);
    turnClocks.delete(room.roomId);
    const timer = botTimers.get(room.roomId);
    if (timer) clearTimeout(timer);
    botTimers.delete(room.roomId);
    // Keep a short reconnect window when the final human refreshes their page.
    touchRoom(room);
    scheduleOrphanCleanup(
      room,
      ioServer,
      room.started ? ORPHAN_GAME_GRACE_MS : ORPHAN_LOBBY_GRACE_MS,
    );
    return;
  }

  touchRoom(room);
  broadcastRoom(ioServer, room);
}

function broadcastRoom(io: Server, room: ServerRoom): void {
  for (const player of room.players) {
    if (player.connected && !player.isBot && player.socketId) {
      updateSocialStatus(player.socketId);
      io.to(player.socketId).emit(
        'room:update',
        toSnapshot(room, player.playerId, player.socketId),
      );
    }
  }
}

function ackError<T>(message: string): Ack<T> {
  return { ok: false, error: message };
}

function ensureActor(
  room: ServerRoom,
  socketId: string,
): { actorIndex: number; actorPlayerId: string } {
  if (!room.game) {
    throw new Error('Game is not started yet.');
  }

  const actor = room.players.find((p) => p.socketId === socketId);
  if (!actor) {
    throw new Error('Player is not part of this room.');
  }

  const actorIndex = room.game.players.findIndex(
    (p) => p.id === actor.playerId,
  );
  if (actorIndex === -1) {
    throw new Error('Player not found in active game state.');
  }

  return { actorIndex, actorPlayerId: actor.playerId };
}

function handleGameAction(
  room: ServerRoom,
  socketId: string,
  payload: RoomActionPayload,
  ioServer: Server,
): boolean {
  if (!room.started || !room.game) {
    throw new Error('Game has not started.');
  }

  const { actorIndex } = ensureActor(room, socketId);
  const state = room.game;
  const activeChoice = room.pendingColorChoice;
  const actorPlayerId = state.players[actorIndex]?.id;
  const isActorTurn = state.currentPlayerIndex === actorIndex;
  const requireTurn = () => {
    if (!isActorTurn) {
      throw new Error('It is not your turn.');
    }
  };

  const action = payload.action;

  if (action.type === 'resumeControl') {
    room.game = resumePlayerControl(state, actorPlayerId);
    if (room.game !== state) touchRoom(room);
    return room.game !== state;
  }

  if (
    activeChoice &&
    activeChoice.playerId !== actorPlayerId &&
    action.type !== 'callOut'
  ) {
    throw new Error('Waiting for active player to choose a color.');
  }

  if (
    activeChoice &&
    action.type !== 'play' &&
    action.type !== 'cancelWildChoice' &&
    (action.type !== 'callOut' || activeChoice.playerId === actorPlayerId)
  ) {
    throw new Error('Choose a color for the selected wild card first.');
  }

  switch (action.type) {
    case 'chooseRouletteColor': {
      requireTurn();
      room.game = chooseRouletteColor(state, actorIndex, action.color);
      break;
    }
    case 'prepareWild': {
      const card = state.players[actorIndex]?.hand.find(
        (entry) => entry.id === action.cardId,
      );
      if (!card) {
        throw new Error('Selected card is not in your hand.');
      }
      if (
        card.color !== 'wild' ||
        state.rules.gameMode === 'all_wild' ||
        card.value === 'wildColorRoulette'
      ) {
        throw new Error('Only wild-style cards can open color picker.');
      }
      if (!canPlayCard(card, state, actorIndex)) {
        throw new Error('That card cannot be played right now.');
      }

      room.pendingColorChoice = {
        playerId: state.players[actorIndex].id,
        cardId: card.id,
        cardValue: card.value,
      };

      // Auto-cancel if no color chosen within 30 seconds
      clearWildChoiceTimer(room.roomId);
      const pendingChoice = room.pendingColorChoice;
      wildChoiceTimers.set(
        room.roomId,
        setTimeout(() => {
          wildChoiceTimers.delete(room.roomId);
          if (
            rooms.get(room.roomId) === room &&
            room.pendingColorChoice === pendingChoice
          ) {
            room.pendingColorChoice = null;
            touchRoom(room);
            broadcastRoom(ioServer, room);
            runOfflineBotTurns(room);
          }
        }, 30_000),
      );

      break;
    }
    case 'cancelWildChoice': {
      if (!activeChoice) {
        break;
      }
      if (activeChoice.playerId !== actorPlayerId) {
        throw new Error('Only the active player can cancel color selection.');
      }
      clearWildChoiceTimer(room.roomId);
      room.pendingColorChoice = null;
      break;
    }
    case 'play': {
      if (!isActorTurn) {
        const jumpInCard = state.players[actorIndex]?.hand.find(
          (entry) => entry.id === action.cardId,
        );
        if (!jumpInCard || !canJumpInPlay(jumpInCard, state)) {
          throw new Error(
            'Only exact-match jump-in plays are allowed out of turn.',
          );
        }
      }
      if (activeChoice) {
        if (action.cardId !== activeChoice.cardId) {
          throw new Error('You must finish the selected wild card first.');
        }
        if (!action.chosenColor || action.chosenColor === 'wild') {
          throw new Error('Choose a color before playing this card.');
        }
      }
      room.game = playCard(
        state,
        actorIndex,
        action.cardId,
        action.chosenColor,
        {
          secondCardId: action.secondCardId,
          declareUno: action.declareUno,
          targetPlayerId: action.targetPlayerId,
        },
      );
      clearWildChoiceTimer(room.roomId);
      room.pendingColorChoice = null;
      break;
    }
    case 'challengeWild4': {
      requireTurn();
      room.game = challengeWild4(state, actorIndex);
      clearWildChoiceTimer(room.roomId);
      room.pendingColorChoice = null;
      break;
    }
    case 'draw': {
      requireTurn();
      if (state.pendingDraw > 0) {
        room.game = drawRequiredCards(state, actorIndex);
      } else {
        room.game = drawOneCard(state, actorIndex);
      }
      clearWildChoiceTimer(room.roomId);
      room.pendingColorChoice = null;
      break;
    }
    case 'pass': {
      requireTurn();
      room.game = passTurn(state, actorIndex);
      clearWildChoiceTimer(room.roomId);
      room.pendingColorChoice = null;
      break;
    }
    case 'sayUno': {
      room.game = declareUno(state, actorIndex);
      break;
    }
    case 'callOut': {
      const targetIndex = state.players.findIndex(
        (p) => p.id === action.targetPlayerId,
      );
      if (targetIndex === -1) {
        throw new Error('Target player not found.');
      }
      room.game = callOutUno(state, actorIndex, targetIndex);
      break;
    }
    default: {
      const unreachable: never = action;
      throw new Error(
        `Unsupported action ${(unreachable as { type?: string }).type ?? 'unknown'}.`,
      );
    }
  }
  // Any deliberate action hands an auto-played seat back to its human. A no-op
  // (an ignored UNO call, a cancelled choice that was not open) must not
  // rebroadcast every hand or rewrite the room snapshot.
  room.game = resumePlayerControl(room.game, actorPlayerId);
  const changed =
    room.game !== state || room.pendingColorChoice !== activeChoice;
  if (changed) touchRoom(room);
  return changed;
}

const botTimers = new Map<string, ReturnType<typeof setTimeout>>();
const BOT_TURN_DELAY_MS = BOT_TURN_MS;

function runOfflineBotTurns(room: ServerRoom): void {
  if (
    botTimers.has(room.roomId) ||
    !room.started ||
    !room.game ||
    room.game.winnerId ||
    room.pendingColorChoice
  )
    return;
  if (!room.players.some((player) => player.connected)) return;
  const expectedGame = room.game;
  const current = expectedGame.players[expectedGame.currentPlayerIndex];
  if (room.players.find((player) => player.playerId === current.id)?.connected)
    return;
  botTimers.set(
    room.roomId,
    setTimeout(() => {
      botTimers.delete(room.roomId);
      if (rooms.get(room.roomId) !== room || !room.game || room.game.winnerId)
        return;
      if (room.game !== expectedGame) {
        runOfflineBotTurns(room);
        return;
      }
      const state = room.game;
      if (room.pendingColorChoice) return;
      if (
        room.players.find(
          (player) =>
            player.playerId === state.players[state.currentPlayerIndex].id,
        )?.connected
      )
        return;
      try {
        room.pendingColorChoice = null;
        clearWildChoiceTimer(room.roomId);

        room.game = playBotStep(state);
        touchRoom(room);

        broadcastRoom(io, room);
        runOfflineBotTurns(room);
      } catch (error) {
        console.error('Could not advance bot turn:', error);
      }
    }, BOT_TURN_DELAY_MS),
  );
}

const httpServer = createServer((req, res) => {
  const origin = req.headers.origin;
  const healthHeaders: Record<string, string> = {
    'content-type': 'application/json',
    'cache-control': 'no-store',
  };
  if (origin && isAllowedOrigin(origin)) {
    healthHeaders['access-control-allow-origin'] = origin;
    healthHeaders['vary'] = 'Origin';
  }

  if (req.url === '/health') {
    res.writeHead(200, healthHeaders);
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        uptimeSeconds: Math.floor(process.uptime()),
      }),
    );
    return;
  }

  res.writeHead(200, { 'content-type': 'text/plain' });
  res.end('UNO socket server running');
});
const io = new Server(httpServer, {
  // `cors` only shapes response headers; it never refuses a WebSocket
  // upgrade. allowRequest is the gate that actually rejects a page the
  // deployment has not listed. With no origins configured, behaviour is
  // unchanged (any browser page may connect).
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    if (
      configuredCorsOrigins.length > 0 &&
      typeof origin === 'string' &&
      !isAllowedOrigin(origin)
    ) {
      callback('Origin not allowed.', false);
      return;
    }
    callback(null, true);
  },
  cors: {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      callback(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST'],
  },
});

// ── Periodic cleanup ──────────────────────────────────────────────────────
const CLEANUP_INTERVAL_MS = 60_000;
const PRESENCE_TTL_MS = 5 * 60_000;
const INVITE_TTL_MS = 2 * 60_000;

for (const restored of roomSnapshots.load(IDLE_GAME_TTL_MS)) {
  rooms.set(restored.roomId, restored);
  scheduleOrphanCleanup(restored, io);
}

const cleanupInterval = setInterval(() => {
  const now = Date.now();

  // Prune stale presence records
  for (const [socketId, record] of presenceBySocket) {
    if (now - record.lastSeenAt > PRESENCE_TTL_MS) {
      removePresence(socketId);
    }
  }

  // Prune expired invites
  for (const [inviteId, invite] of pendingInvites) {
    if (now - invite.createdAt > INVITE_TTL_MS) {
      removeInvite(inviteId, io);
    }
  }

  // Prune orphaned playerBySocket entries
  for (const [socketId] of playerBySocket) {
    if (!io.sockets.sockets.has(socketId)) {
      playerBySocket.delete(socketId);
    }
  }

  // Evict idle lobbies, finished rooms, and stale games
  let evicted = false;
  for (const [roomId, room] of rooms) {
    const ttl =
      room.started && !room.game?.winnerId
        ? IDLE_GAME_TTL_MS
        : IDLE_LOBBY_TTL_MS;
    if (now - room.lastActivityAt > ttl) {
      evicted = true;
      for (const player of room.players) {
        if (player.socketId) {
          playerBySocket.delete(player.socketId);
          const s = io.sockets.sockets.get(player.socketId);
          s?.leave(roomId);
          s?.emit('room:kicked', {
            roomId,
            message: 'Room closed after inactivity.',
          });
        }
      }
      removeInvitesForRoom(roomId, io);
      clearRoomTimers(roomId);
      rooms.delete(roomId);
    }
  }
  if (evicted) persistRooms();

  rateLimiter.prune(now);
}, CLEANUP_INTERVAL_MS);

io.on('connection', (socket) => {
  socket.on(
    'social:sync',
    (payload: unknown, reply?: (ack: Ack<SocialSnapshot>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'social');
        parseSocketPayload(socialSyncSchema, payload);
        reply?.({
          ok: true,
          data: friends.snapshot(requireFriendCode(socket.id), socialStatus),
        });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );
  socket.on(
    'social:request',
    (payload: unknown, reply?: (ack: Ack<{ requestId: string }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'social');
        const parsed = parseSocketPayload(
          socialRequestSchema,
          payload,
          'Enter a valid friend code.',
        );
        const from = requireFriendCode(socket.id);
        const to = normalizeFriendCode(parsed.targetFriendCode);
        const request = friends.request(from, to);
        publishSocial([from, to]);
        reply?.({ ok: true, data: { requestId: request.requestId } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );
  socket.on(
    'social:respond',
    (payload: unknown, reply?: (ack: Ack<{ updated: true }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'social');
        const parsed = parseSocketPayload(
          socialRespondSchema,
          payload,
          'Choose a valid friend request.',
        );
        const codes = friends.respond(
          requireFriendCode(socket.id),
          parsed.requestId,
          parsed.accept,
        );
        publishSocial(codes);
        reply?.({ ok: true, data: { updated: true } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );
  socket.on(
    'social:remove',
    (payload: unknown, reply?: (ack: Ack<{ updated: true }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'social');
        const parsed = parseSocketPayload(
          socialRemoveSchema,
          payload,
          'Choose a friend to remove.',
        );
        const code = requireFriendCode(socket.id);
        const target = normalizeFriendCode(parsed.friendCode);
        friends.remove(code, target);
        for (const invite of pendingInvites.values()) {
          if (
            (invite.fromFriendCode === code &&
              invite.toFriendCode === target) ||
            (invite.fromFriendCode === target && invite.toFriendCode === code)
          )
            removeInvite(invite.inviteId, io);
        }
        publishSocial([code, target]);
        reply?.({ ok: true, data: { updated: true } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );
  socket.on(
    'profile:avatar',
    (payload: unknown, reply?: (ack: Ack<{ updated: true }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'default');
        const { avatarId } = parseSocketPayload(
          profileAvatarSchema,
          payload,
          'Choose one of the available avatars.',
        );
        if (!isAvatarId(avatarId))
          throw new Error('Choose one of the available avatars.');
        socket.handshake.auth.avatarId = avatarId;
        const presence = presenceBySocket.get(socket.id);
        if (presence) {
          friends.register({
            friendCode: presence.friendCode,
            deviceId: presence.deviceId,
            name: presence.playerName,
            avatarId,
          });
          publishSocial([
            presence.friendCode,
            ...friends.friendCodes(presence.friendCode),
          ]);
        }
        const membership = playerBySocket.get(socket.id);
        const room = membership ? rooms.get(membership.roomId) : undefined;
        const actor = room?.players.find(
          (player) => player.socketId === socket.id,
        );
        if (room && actor) {
          actor.avatarId = avatarId;
          if (room.game)
            room.game = {
              ...room.game,
              players: room.game.players.map((player) =>
                player.id === actor.playerId ? { ...player, avatarId } : player,
              ),
            };
          touchRoom(room);
          broadcastRoom(io, room);
        }
        reply?.({ ok: true, data: { updated: true } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );
  socket.on(
    'presence:update',
    (payload: unknown, reply?: (ack: Ack<{ friendCode: string }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'default');
        const parsed = parseSocketPayload(presenceUpdateSchema, payload);
        const friendCode = upsertPresence(socket.id, parsed);
        const membership = playerBySocket.get(socket.id);
        const room = membership ? rooms.get(membership.roomId) : undefined;
        const actor = room?.players.find(
          (player) => player.socketId === socket.id,
        );
        const name = parsed.playerName;
        if (room && actor) {
          if (actor.name !== name && room.game)
            room.game = {
              ...room.game,
              players: room.game.players.map((player) =>
                player.id === actor.playerId ? { ...player, name } : player,
              ),
            };
          actor.name = name;
          touchRoom(room);
          broadcastRoom(io, room);
        }
        reply?.({ ok: true, data: { friendCode } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:create',
    (
      payload: unknown,
      reply?: (
        ack: Ack<{
          room: RoomSnapshot;
          playerId: string;
          reconnectToken: string;
        }>,
      ) => void,
    ) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        // Reconnecting must not reset the budget, so count the peer as well.
        rateLimiter.consumeShared(clientKey(socket), 'ip');
        const parsed = parseSocketPayload(
          roomCreateSchema,
          payload,
          'Player name and device id are required.',
        );

        if (playerBySocket.has(socket.id)) {
          reply?.(ackError('You are already in a room.'));
          return;
        }

        const { room, playerId, reconnectToken } = createRoomForPlayer(
          socket.id,
          parsed.playerName,
          parsed.deviceId,
          parsed.rules as Partial<GameRules> | undefined,
          parsed.profileId,
        );
        socket.join(room.roomId);

        reply?.({
          ok: true,
          data: {
            room: snapshotForSocket(room, socket.id),
            playerId,
            reconnectToken,
          },
        });
        broadcastRoom(io, room);
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:join',
    (
      payload: unknown,
      reply?: (
        ack: Ack<{
          room: RoomSnapshot;
          playerId: string;
          reconnectToken: string;
        }>,
      ) => void,
    ) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        rateLimiter.consumeShared(clientKey(socket), 'ip');
        const parsed = parseSocketPayload(
          roomJoinSchema,
          payload,
          'Room code, player name and device id are required.',
        );

        if (!isRoomCode(parsed.roomId)) {
          reply?.(ackError('Room not found.'));
          return;
        }

        if (playerBySocket.has(socket.id)) {
          reply?.(ackError('You are already in a room.'));
          return;
        }

        const room = rooms.get(parsed.roomId);
        if (!room) {
          reply?.(ackError('Room not found.'));
          return;
        }
        if (room.removedDeviceIds?.includes(parsed.deviceId)) {
          reply?.(ackError('The host removed you from this room.'));
          return;
        }
        const isReturning = room.players.some(
          (player) => player.deviceId === parsed.deviceId,
        );
        const betweenRounds = room.started && Boolean(room.game?.winnerId);
        if (room.started && !isReturning && !betweenRounds) {
          reply?.(ackError('Game already started for this room.'));
          return;
        }
        // Allow newcomers to join once a round finishes by returning everyone cleanly to the lobby.
        if (betweenRounds && !isReturning) {
          const timer = botTimers.get(room.roomId);
          if (timer) clearTimeout(timer);
          botTimers.delete(room.roomId);
          clearWildChoiceTimer(room.roomId);
          room.started = false;
          room.game = null;
          room.pendingColorChoice = null;
          for (const player of room.players) player.ready = player.isBot;
        }

        const { playerId, reconnectToken } = joinRoomAsPlayer(
          room,
          socket.id,
          parsed.playerName,
          parsed.deviceId,
          io,
          parsed.reconnectToken,
        );
        socket.join(parsed.roomId);

        reply?.({
          ok: true,
          data: {
            room: snapshotForSocket(room, socket.id),
            playerId,
            reconnectToken,
          },
        });
        broadcastRoom(io, room);
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'friend:invite',
    (
      payload: unknown,
      reply?: (
        ack: Ack<{
          room: RoomSnapshot;
          playerId: string;
          invite: FriendInvite;
          reconnectToken?: string;
        }>,
      ) => void,
    ) => {
      try {
        rateLimiter.consume(socket.id, 'social');
        const parsed = parseSocketPayload(
          friendInviteSchema,
          payload,
          'Friend code, player name and device id are required.',
        );
        const targetFriendCode = normalizeFriendCode(parsed.targetFriendCode);
        if (targetFriendCode.length < 4) {
          reply?.(
            ackError('Friend code, player name and device id are required.'),
          );
          return;
        }

        const senderFriendCode = upsertPresence(socket.id, {
          playerName: parsed.playerName,
          deviceId: parsed.deviceId,
          friendCode: parsed.friendCode,
        });

        if (senderFriendCode === targetFriendCode) {
          reply?.(ackError('You cannot invite yourself.'));
          return;
        }
        if (!friends.isFriend(senderFriendCode, targetFriendCode)) {
          reply?.(
            ackError('Only accepted friends can receive a room invitation.'),
          );
          return;
        }

        const targetPresence = presenceByFriendCode.get(targetFriendCode);
        if (!targetPresence) {
          reply?.(ackError('That friend is not online right now.'));
          return;
        }

        const membership = playerBySocket.get(socket.id);
        let room: ServerRoom;
        let playerId: string;
        let reconnectToken: string | undefined;

        if (!membership) {
          const created = createRoomForPlayer(
            socket.id,
            parsed.playerName,
            parsed.deviceId,
          );
          room = created.room;
          playerId = created.playerId;
          reconnectToken = created.reconnectToken;
          socket.join(room.roomId);
        } else {
          const existingRoom = rooms.get(membership.roomId);
          if (!existingRoom) {
            reply?.(ackError('Current room was not found.'));
            return;
          }
          room = existingRoom;
          if (room.started) {
            reply?.(ackError('Cannot send invites after the game starts.'));
            return;
          }
          playerId = membership.playerId;
          reconnectToken = room.players.find(
            (p) => p.playerId === playerId,
          )?.reconnectToken;
        }

        if (
          room.players.some(
            (player) => player.deviceId === targetPresence.deviceId,
          )
        ) {
          reply?.(ackError('That friend is already in this room.'));
          return;
        }

        if (room.players.length >= MAX_ROOM_PLAYERS) {
          reply?.(ackError('Room is full.'));
          return;
        }

        const now = Date.now();
        const existingInvite = Array.from(pendingInvites.values()).find(
          (invite) =>
            invite.roomId === room.roomId &&
            invite.toFriendCode === targetFriendCode,
        );

        if (existingInvite && now - existingInvite.createdAt >= INVITE_TTL_MS) {
          removeInvite(existingInvite.inviteId, io);
        } else if (existingInvite) {
          reply?.(
            ackError('An invitation has already been sent to this friend.'),
          );
          return;
        }

        const inviteRecord: PendingInviteRecord = {
          inviteId: makeInviteId(),
          roomId: room.roomId,
          fromPlayerId: playerId,
          fromName: parsed.playerName,
          fromFriendCode: senderFriendCode,
          toFriendCode: targetFriendCode,
          createdAt: now,
        };

        pendingInvites.set(inviteRecord.inviteId, inviteRecord);
        io.to(targetPresence.socketId).emit('friend:invite', inviteRecord);

        if (!membership) {
          broadcastRoom(io, room);
        }

        reply?.({
          ok: true,
          data: {
            room: snapshotForSocket(room, socket.id),
            playerId,
            invite: inviteRecord,
            ...(reconnectToken ? { reconnectToken } : {}),
          },
        });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'friend:invite:accept',
    (
      payload: unknown,
      reply?: (
        ack: Ack<{
          room: RoomSnapshot;
          playerId: string;
          reconnectToken?: string;
        }>,
      ) => void,
    ) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        const parsed = parseSocketPayload(friendInviteAcceptSchema, payload);
        const invite = pendingInvites.get(parsed.inviteId);
        if (!invite || Date.now() - invite.createdAt >= INVITE_TTL_MS) {
          if (invite) removeInvite(invite.inviteId, io);
          reply?.(ackError('Invite no longer exists.'));
          return;
        }

        const friendCode = upsertPresence(socket.id, {
          playerName: parsed.playerName,
          deviceId: parsed.deviceId,
          friendCode: parsed.friendCode,
        });
        if (invite.toFriendCode !== friendCode) {
          reply?.(ackError('This invite was not sent to your friend code.'));
          return;
        }
        if (!friends.isFriend(invite.fromFriendCode, friendCode)) {
          removeInvite(invite.inviteId, io);
          reply?.(ackError('This invitation is no longer available.'));
          return;
        }

        const membership = playerBySocket.get(socket.id);
        const room = rooms.get(invite.roomId);
        if (!room || room.started) {
          removeInvite(invite.inviteId, io);
          reply?.(ackError('That room is no longer available.'));
          return;
        }
        if (
          room.players.length >= MAX_ROOM_PLAYERS &&
          !room.players.some((player) => player.deviceId === parsed.deviceId)
        ) {
          reply?.(ackError('Room is full.'));
          return;
        }

        // Validate the destination before giving up a live seat. This switch
        // is synchronous, so a failed invitation leaves the current round intact.
        if (membership && membership.roomId !== room.roomId) {
          socket.leave(membership.roomId);
          leaveRoomForSocket(socket.id, io);
        }

        let playerId: string;
        let reconnectToken: string | undefined;
        if (membership?.roomId === invite.roomId) {
          playerId = membership.playerId;
          reconnectToken = room.players.find(
            (p) => p.playerId === playerId,
          )?.reconnectToken;
        } else {
          const joined = joinRoomAsPlayer(
            room,
            socket.id,
            parsed.playerName,
            parsed.deviceId,
            io,
          );
          playerId = joined.playerId;
          reconnectToken = joined.reconnectToken;
        }
        socket.join(room.roomId);

        const senderSocketId = findSenderSocketIdForInvite(invite);
        removeInvite(invite.inviteId, io);
        if (senderSocketId) {
          io.to(senderSocketId).emit('friend:invite:accepted', {
            inviteId: invite.inviteId,
            roomId: invite.roomId,
            targetFriendCode: invite.toFriendCode,
            targetName: parsed.playerName,
          });
        }
        const snapshot = snapshotForSocket(room, socket.id);
        broadcastRoom(io, room);
        reply?.({
          ok: true,
          data: {
            room: snapshot,
            playerId,
            ...(reconnectToken ? { reconnectToken } : {}),
          },
        });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'friend:invite:decline',
    (payload: unknown, reply?: (ack: Ack<{ inviteId: string }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'social');
        const parsed = parseSocketPayload(friendInviteDeclineSchema, payload);
        const invite = pendingInvites.get(parsed.inviteId);
        if (!invite || Date.now() - invite.createdAt >= INVITE_TTL_MS) {
          if (invite) removeInvite(parsed.inviteId, io);
          reply?.(ackError('Invite no longer exists.'));
          return;
        }

        const presence = presenceBySocket.get(socket.id);
        if (!presence || presence.friendCode !== invite.toFriendCode) {
          reply?.(
            ackError('Only the invited friend can decline this request.'),
          );
          return;
        }

        const senderSocketId = findSenderSocketIdForInvite(invite);
        removeInvite(parsed.inviteId, io);
        if (senderSocketId) {
          io.to(senderSocketId).emit('friend:invite:declined', {
            inviteId: invite.inviteId,
            roomId: invite.roomId,
            targetFriendCode: invite.toFriendCode,
          });
        }
        reply?.({ ok: true, data: { inviteId: parsed.inviteId } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:start',
    (payload: unknown, reply?: (ack: Ack<{ room: RoomSnapshot }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        const parsed = parseSocketPayload(
          roomStartSchema,
          payload,
          'Room code is required.',
        );
        const roomId = parsed.roomId;

        const room = rooms.get(roomId);
        if (!room) {
          reply?.(ackError('Room not found.'));
          return;
        }

        const actor = room.players.find((p) => p.socketId === socket.id);
        if (!actor || actor.playerId !== room.hostPlayerId) {
          reply?.(ackError('Only the host can start the game.'));
          return;
        }

        if (room.started && !room.game?.winnerId) {
          reply?.(ackError('Finish the current round before dealing again.'));
          return;
        }

        if (room.players.length < 2) {
          reply?.(ackError('At least 2 players are required to start.'));
          return;
        }

        // Validate and deal before changing the live room. A rejected configuration
        // must leave its lobby or current round intact.
        const effectiveProfileId =
          parsed.profileId !== undefined
            ? parsed.profileId
            : parsed.rules
              ? undefined
              : room.profileId;
        const mergedRules = parsed.rules
          ? { ...(room.rules ?? defaultRules), ...parsed.rules }
          : (room.rules ?? defaultRules);
        const effectiveRules = resolveImmutableRules(
          mergedRules as Partial<GameRules>,
          effectiveProfileId,
        );
        const newGame = initializeGame(
          room.players.map((p) => p.name),
          effectiveRules,
          room.players.map((p) => p.isBot),
        );
        room.rules = effectiveRules;
        room.profileId = effectiveProfileId;
        // Preserve room identities when a lobby seat has been removed or replaced.
        room.game = startTableRound(
          {
            ...newGame,
            players: newGame.players.map((player, index) => ({
              ...player,
              id: room.players[index].playerId,
              avatarId: room.players[index].avatarId,
            })),
          },
          randomBytes(16).toString('hex'),
          room.tableScore,
        );
        room.started = true;
        room.pendingColorChoice = null;
        clearWildChoiceTimer(room.roomId);
        const timer = botTimers.get(room.roomId);
        if (timer) clearTimeout(timer);
        botTimers.delete(room.roomId);
        removeInvitesForRoom(room.roomId, io);

        // Reset ready status for all players
        for (const p of room.players) {
          p.ready = false;
        }

        touchRoom(room);
        runOfflineBotTurns(room);

        const snapshot = snapshotForSocket(room, socket.id);
        broadcastRoom(io, room);
        reply?.({ ok: true, data: { room: snapshot } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:set-rules',
    (payload: unknown, reply?: (ack: Ack<{ room: RoomSnapshot }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        const parsed = parseSocketPayload(
          roomSetRulesSchema,
          payload,
          'Room code is required.',
        );
        const room = rooms.get(parsed.roomId);
        if (!room) {
          reply?.(ackError('Room not found.'));
          return;
        }

        const actor = room.players.find((p) => p.socketId === socket.id);
        if (!actor || actor.playerId !== room.hostPlayerId) {
          reply?.(ackError('Only the host can change table rules.'));
          return;
        }

        if (room.started)
          throw new Error('Return to the lobby before changing rules.');

        const effectiveProfileId =
          parsed.profileId !== undefined
            ? parsed.profileId
            : parsed.rules
              ? undefined
              : room.profileId;
        const mergedRules = parsed.rules
          ? { ...(room.rules ?? defaultRules), ...parsed.rules }
          : (room.rules ?? defaultRules);
        const merged = resolveImmutableRules(
          mergedRules as Partial<GameRules>,
          effectiveProfileId,
        );
        room.rules = merged;
        room.profileId = effectiveProfileId;
        touchRoom(room);

        const snapshot = snapshotForSocket(room, socket.id);
        broadcastRoom(io, room);
        reply?.({ ok: true, data: { room: snapshot } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:add-bot',
    (payload: unknown, reply?: (ack: Ack<{ room: RoomSnapshot }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        const { roomId } = parseSocketPayload(
          roomIdOnlySchema,
          payload,
          'Room code is required.',
        );
        const room = rooms.get(roomId);
        if (!room) {
          reply?.(ackError('Room not found.'));
          return;
        }

        const actor = room.players.find((p) => p.socketId === socket.id);
        if (!actor || actor.playerId !== room.hostPlayerId) {
          reply?.(ackError('Only the host can add bots.'));
          return;
        }

        if (room.started) {
          reply?.(ackError('Cannot add bots after the game starts.'));
          return;
        }

        if (room.players.length >= MAX_ROOM_PLAYERS) {
          reply?.(ackError('Room is full.'));
          return;
        }

        addBotSeat(room);
        touchRoom(room);
        const snapshot = snapshotForSocket(room, socket.id);
        broadcastRoom(io, room);
        reply?.({ ok: true, data: { room: snapshot } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:kick',
    (payload: unknown, reply?: (ack: Ack<{ room: RoomSnapshot }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        const { roomId, targetPlayerId } = parseSocketPayload(
          roomKickSchema,
          payload,
          'Room code and target player are required.',
        );

        const room = rooms.get(roomId);
        if (!room) {
          reply?.(ackError('Room not found.'));
          return;
        }

        const actor = room.players.find((p) => p.socketId === socket.id);
        if (!actor || actor.playerId !== room.hostPlayerId) {
          reply?.(ackError('Only the host can remove players.'));
          return;
        }

        if (room.started) {
          reply?.(ackError('Cannot remove players after the game starts.'));
          return;
        }

        if (targetPlayerId === room.hostPlayerId) {
          reply?.(ackError('Host cannot remove themselves.'));
          return;
        }

        const targetIndex = room.players.findIndex(
          (p) => p.playerId === targetPlayerId,
        );
        if (targetIndex === -1) {
          reply?.(ackError('Target player not found.'));
          return;
        }

        const [removed] = room.players.splice(targetIndex, 1);
        room.tableScore = undefined;
        // A removed guest cannot walk straight back in while the table stands.
        room.removedDeviceIds = [
          ...(room.removedDeviceIds ?? []),
          removed.deviceId,
        ];
        if (removed.socketId) {
          const kickedSocket = io.sockets.sockets.get(removed.socketId);
          if (kickedSocket) {
            kickedSocket.leave(roomId);
            kickedSocket.emit('room:kicked', {
              roomId,
              message: 'You were removed by the host.',
            });
          }
          playerBySocket.delete(removed.socketId);
          updateSocialStatus(removed.socketId);
        }

        touchRoom(room);
        const snapshot = snapshotForSocket(room, socket.id);
        broadcastRoom(io, room);
        reply?.({ ok: true, data: { room: snapshot } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:leave',
    (payload: unknown, reply?: (ack: Ack<{ left: true }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        const { roomId } = parseSocketPayload(
          roomIdOnlySchema,
          payload,
          'You are not in that room.',
        );
        const membership = playerBySocket.get(socket.id);
        if (!membership || membership.roomId !== roomId) {
          reply?.(ackError('You are not in that room.'));
          return;
        }

        socket.leave(roomId);
        leaveRoomForSocket(socket.id, io, true);
        reply?.({ ok: true, data: { left: true } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:ready',
    (payload: unknown, reply?: (ack: Ack<{ room: RoomSnapshot }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'default');
        const { roomId } = parseSocketPayload(
          roomIdOnlySchema,
          payload,
          'Room code is required.',
        );
        const room = rooms.get(roomId);
        if (!room) {
          reply?.(ackError('Room not found.'));
          return;
        }

        const player = room.players.find((p) => p.socketId === socket.id);
        if (!player) {
          reply?.(ackError('You are not in this room.'));
          return;
        }

        if (room.started && !room.game?.winnerId) {
          reply?.({
            ok: true,
            data: { room: snapshotForSocket(room, socket.id) },
          });
          return;
        }

        // Toggle ready status (but bots are always ready)
        if (!player.isBot) {
          player.ready = !player.ready;
        }

        touchRoom(room);
        const snapshot = snapshotForSocket(room, socket.id);
        broadcastRoom(io, room);
        reply?.({ ok: true, data: { room: snapshot } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:return-to-lobby',
    (payload: unknown, reply?: (ack: Ack<{ room: RoomSnapshot }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'room');
        const { roomId } = parseSocketPayload(roomIdOnlySchema, payload);
        const room = rooms.get(roomId);
        if (!room) throw new Error('Room not found.');
        const member = playerBySocket.get(socket.id);
        if (
          member?.roomId !== room.roomId ||
          member.playerId !== room.hostPlayerId
        ) {
          throw new Error('Only the host can return everyone to the room.');
        }
        if (room.started && !room.game?.winnerId) {
          throw new Error(
            'Finish the current round before changing the table.',
          );
        }
        const timer = botTimers.get(room.roomId);
        if (timer) clearTimeout(timer);
        botTimers.delete(room.roomId);
        clearWildChoiceTimer(room.roomId);
        room.started = false;
        room.game = null;
        room.pendingColorChoice = null;
        for (const player of room.players) player.ready = player.isBot;
        touchRoom(room);
        const snapshot = snapshotForSocket(room, socket.id);
        broadcastRoom(io, room);
        reply?.({ ok: true, data: { room: snapshot } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'room:emote',
    (payload: unknown, reply?: (ack: Ack<{ sentAt: number }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'emote');
        const parsed = parseSocketPayload(
          roomEmoteSchema,
          payload,
          'Invalid reaction.',
        );
        const room = rooms.get(parsed.roomId);
        if (!room) throw new Error('Room not found.');
        const member = playerBySocket.get(socket.id);
        if (!member || member.roomId !== room.roomId) {
          throw new Error('You are not in this room.');
        }
        const player = room.players.find((p) => p.playerId === member.playerId);
        if (!player) throw new Error('You are not in this room.');
        touchRoom(room);
        const event: RoomEmoteEvent = {
          roomId: room.roomId,
          playerId: player.playerId,
          playerName: player.name,
          emote: parsed.emote as QuickEmoteId,
          sentAt: Date.now(),
        };
        io.to(room.roomId).emit('room:emote', event);
        reply?.({ ok: true, data: { sentAt: event.sentAt } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on(
    'game:action',
    (payload: unknown, reply?: (ack: Ack<{ room: RoomSnapshot }>) => void) => {
      try {
        rateLimiter.consume(socket.id, 'action');
        const parsed = parseSocketPayload(gameActionSchema, payload);
        const room = rooms.get(parsed.roomId);
        if (!room) {
          reply?.(ackError('Room not found.'));
          return;
        }

        if (
          handleGameAction(room, socket.id, parsed as RoomActionPayload, io)
        ) {
          runOfflineBotTurns(room);
          broadcastRoom(io, room);
        }
        const snapshot = snapshotForSocket(room, socket.id);
        reply?.({ ok: true, data: { room: snapshot } });
      } catch (error) {
        reply?.(ackError((error as Error).message));
      }
    },
  );

  socket.on('disconnect', () => {
    // A refresh is not a rejection. Unanswered invitations keep their short TTL.
    rateLimiter.clearSocket(socket.id);
    removePresence(socket.id);

    leaveRoomForSocket(socket.id, io);
  });
});

let shuttingDown = false;
function gracefulShutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; shutting down UNO socket server...`);
  clearInterval(cleanupInterval);
  io.emit('server:shutdown', {
    message: 'The table server is restarting. Reconnecting shortly…',
  });
  for (const roomId of rooms.keys()) {
    clearRoomTimers(roomId);
  }
  roomSnapshots.flush(rooms.values());

  const forceExit = setTimeout(() => process.exit(0), 3000);
  forceExit.unref();
  void io.close(() => {
    httpServer.close(() => process.exit(0));
  });
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`UNO multiplayer socket server running on port ${PORT}`);
  if (configuredCorsOrigins.length > 0) {
    console.log(`Allowed CORS origins: ${configuredCorsOrigins.join(', ')}`);
  }
  if (roomSnapshots.enabled) {
    console.log('Room snapshot persistence enabled.');
  }
});

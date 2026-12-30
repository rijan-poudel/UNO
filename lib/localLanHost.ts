// Pure, immutable authoritative room engine that runs inside the host phone's
// WebView JS thread for offline Wi-Fi / hotspot multiplayer.
// Reuses the exact game rules, deck, bots, scoring, and hand-redaction logic.
import type { GameState, TableScore } from '../types/game';
import type { GameRules } from '../types/rules';
import type {
  MultiplayerAction,
  PendingColorChoice,
  QuickEmoteId,
  RoomEmoteEvent,
  RoomPlayer,
  RoomSnapshot,
} from '../types/multiplayer';
import { isWildCard } from '../types/card';
import { initializeGame } from './gameSetup';
import {
  callOutUno,
  challengeWild4,
  chooseRouletteColor,
  declareUno,
  drawOneCard,
  drawRequiredCards,
  passTurn,
  playCard,
} from './gameActions';
import { playBotStep } from './botSupport';
import { canChallengeWild4 } from './gameRules';
import { toGameView } from './gameView';
import { validateGameRules } from './validateGameRules';
import { getProfileIdForRules } from './customRuleProfiles';
import { recordTableWin, startTableRound } from './tableScore';
import {
  expireTurn,
  hasForcedPenalty,
  resumePlayerControl,
  withTurnDeadline,
} from './turnFlow';
import {
  LOCAL_LAN_MAX_PLAYERS,
  generateLocalRoomCode,
  sanitizeLanAvatarId,
  sanitizeLanDeviceId,
  sanitizeLanPlayerName,
} from './localLanProtocol';

export interface LocalLanSeat {
  playerId: string;
  deviceId: string | null;
  reconnectToken: string | null;
  clientId: string | null;
  name: string;
  avatarId?: string;
  connected: boolean;
  isBot: boolean;
  ready: boolean;
}

export interface LocalLanRoomState {
  roomId: string;
  hostPlayerId: string;
  players: LocalLanSeat[];
  started: boolean;
  rules: GameRules;
  profileId?: string;
  game: GameState | null;
  tableScore?: TableScore;
  pendingColorChoice: PendingColorChoice | null;
  roundCounter: number;
  revision: number;
}

const BOT_NAMES = [
  'Atlas',
  'Mina',
  'Rafi',
  'Kira',
  'Sora',
  'Taro',
  'Noor',
  'Zed',
  'Juno',
];

function defaultRandomBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < size; i += 1) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

function makeToken(
  prefix: string,
  randomBytes: (size: number) => Uint8Array = defaultRandomBytes,
): string {
  const hex = Array.from(randomBytes(8), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
  return `${prefix}_${hex}`;
}

function toPublicPlayer(seat: LocalLanSeat): RoomPlayer {
  return {
    playerId: seat.playerId,
    name: seat.name,
    ...(seat.avatarId ? { avatarId: seat.avatarId } : {}),
    connected: seat.connected,
    isBot: seat.isBot,
    ready: seat.ready,
  };
}

function finalizeGameUpdate(
  room: LocalLanRoomState,
  nextGame: GameState,
  now: number,
  clearPendingWild = false,
): LocalLanRoomState {
  const scored = nextGame.winnerId ? recordTableWin(nextGame) : nextGame;
  const timed = withTurnDeadline(room.game, scored, now);
  return {
    ...room,
    game: timed,
    tableScore: timed.tableScore ?? room.tableScore,
    pendingColorChoice: clearPendingWild ? null : room.pendingColorChoice,
    revision: room.revision + 1,
  };
}

/**
 * Creates a fresh local LAN room owned by the host player.
 */
export function createLocalLanRoom(params: {
  hostName: string;
  hostDeviceId: string;
  hostAvatarId?: string;
  rules?: Partial<GameRules>;
  profileId?: string;
  roomId?: string;
  randomBytes?: (size: number) => Uint8Array;
}): LocalLanRoomState {
  const rng = params.randomBytes ?? defaultRandomBytes;
  const rules = validateGameRules(params.rules ?? {});
  const hostPlayerId = makeToken('host', rng);
  const hostSeat: LocalLanSeat = {
    playerId: hostPlayerId,
    deviceId: sanitizeLanDeviceId(params.hostDeviceId) || 'host-device',
    reconnectToken: makeToken('rt', rng),
    clientId: 'LOCAL_HOST',
    name: sanitizeLanPlayerName(params.hostName),
    avatarId: sanitizeLanAvatarId(params.hostAvatarId),
    connected: true,
    isBot: false,
    ready: true,
  };

  return {
    roomId: params.roomId?.toUpperCase() || generateLocalRoomCode(rng),
    hostPlayerId,
    players: [hostSeat],
    started: false,
    rules,
    profileId: params.profileId ?? getProfileIdForRules(rules),
    game: null,
    pendingColorChoice: null,
    roundCounter: 0,
    revision: 1,
  };
}

/**
 * Projects a room snapshot strictly for one viewer so opponent hands never leave the host.
 */
export function toLocalRoomSnapshot(
  room: LocalLanRoomState,
  viewerPlayerId: string,
): RoomSnapshot {
  const pending = room.pendingColorChoice;
  const pendingView = pending
    ? pending.playerId === viewerPlayerId
      ? pending
      : { playerId: pending.playerId }
    : null;

  return {
    roomId: room.roomId,
    hostPlayerId: room.hostPlayerId,
    players: room.players.map(toPublicPlayer),
    started: room.started,
    game: room.game ? toGameView(room.game, viewerPlayerId) : null,
    pendingColorChoice: pendingView,
    rules: room.rules,
    ...(room.profileId ? { profileId: room.profileId } : {}),
    ...(room.tableScore ? { tableScore: room.tableScore } : {}),
  };
}

export function joinLocalLanRoom(
  room: LocalLanRoomState,
  params: {
    clientId: string;
    playerName: string;
    deviceId: string;
    avatarId?: string;
    roomId?: string;
    reconnectToken?: string;
  },
  randomBytes: (size: number) => Uint8Array = defaultRandomBytes,
): { room: LocalLanRoomState; playerId: string; reconnectToken: string } {
  if (
    params.roomId &&
    params.roomId.trim().toUpperCase() !== room.roomId.toUpperCase()
  ) {
    throw new Error('Room code does not match this local table.');
  }

  const deviceId = sanitizeLanDeviceId(params.deviceId);
  const name = sanitizeLanPlayerName(params.playerName);
  const avatarId = sanitizeLanAvatarId(params.avatarId);

  // Check if this device/token already owns a remote seat (reconnect).
  // Remote peers can never reclaim the host's local seat.
  const existingIndex = room.players.findIndex(
    (p) =>
      !p.isBot &&
      p.playerId !== room.hostPlayerId &&
      ((params.reconnectToken &&
        p.reconnectToken &&
        p.reconnectToken === params.reconnectToken) ||
        (deviceId && p.deviceId === deviceId)),
  );
  if (existingIndex !== -1) {
    const existing = room.players[existingIndex];
    const token = existing.reconnectToken ?? makeToken('rt', randomBytes);
    const updatedSeat: LocalLanSeat = {
      ...existing,
      clientId: params.clientId,
      name,
      ...(avatarId ? { avatarId } : {}),
      connected: true,
      reconnectToken: token,
    };
    const players = room.players.map((seat, idx) =>
      idx === existingIndex ? updatedSeat : seat,
    );
    return {
      room: { ...room, players, revision: room.revision + 1 },
      playerId: updatedSeat.playerId,
      reconnectToken: token,
    };
  }

  if (room.started && room.game && !room.game.winnerId) {
    throw new Error('This round already started. Wait for the next deal.');
  }
  const maxPlayers = Math.min(
    room.rules.maxPlayers || LOCAL_LAN_MAX_PLAYERS,
    LOCAL_LAN_MAX_PLAYERS,
  );
  if (room.players.length >= maxPlayers) {
    throw new Error(`This table is full (${maxPlayers} players max).`);
  }

  const playerId = makeToken('p', randomBytes);
  const reconnectToken = makeToken('rt', randomBytes);
  const nextSeat: LocalLanSeat = {
    playerId,
    deviceId: deviceId || null,
    reconnectToken,
    clientId: params.clientId,
    name,
    avatarId,
    connected: true,
    isBot: false,
    ready: true,
  };

  return {
    room: {
      ...room,
      players: [...room.players, nextSeat],
      revision: room.revision + 1,
    },
    playerId,
    reconnectToken,
  };
}

export function disconnectLocalLanClient(
  room: LocalLanRoomState,
  clientId: string,
): LocalLanRoomState {
  const idx = room.players.findIndex((p) => p.clientId === clientId);
  if (idx === -1) return room;
  const seat = room.players[idx];
  if (seat.playerId === room.hostPlayerId) return room;

  // Before the game starts, remove cleanly so the lobby stays tidy.
  if (!room.started || !room.game) {
    return {
      ...room,
      players: room.players.filter((_, i) => i !== idx),
      revision: room.revision + 1,
    };
  }

  // Mid-round: keep seat so the phone can reconnect seamlessly.
  const players = room.players.map((s, i) =>
    i === idx ? { ...s, connected: false, clientId: null } : s,
  );
  return { ...room, players, revision: room.revision + 1 };
}

export function leaveLocalLanRoom(
  room: LocalLanRoomState,
  playerId: string,
): LocalLanRoomState {
  const idx = room.players.findIndex((p) => p.playerId === playerId);
  if (idx === -1) return room;
  if (!room.started || !room.game) {
    return {
      ...room,
      players: room.players.filter((_, i) => i !== idx),
      revision: room.revision + 1,
    };
  }
  // During an active round, convert the departed seat to a bot or mark offline.
  const players = room.players.map((s, i) =>
    i === idx
      ? { ...s, connected: false, clientId: null, isBot: true, ready: true }
      : s,
  );
  const gamePlayers = room.game.players.map((p) =>
    p.id === playerId ? { ...p, isBot: true } : p,
  );
  return {
    ...room,
    players,
    game: { ...room.game, players: gamePlayers },
    revision: room.revision + 1,
  };
}

export function kickLocalLanPlayer(
  room: LocalLanRoomState,
  actorPlayerId: string,
  targetPlayerId: string,
): { room: LocalLanRoomState; kickedClientId: string | null } {
  if (actorPlayerId !== room.hostPlayerId) {
    throw new Error('Only the host can remove players.');
  }
  if (targetPlayerId === room.hostPlayerId) {
    throw new Error('The host cannot remove themselves.');
  }
  const target = room.players.find((p) => p.playerId === targetPlayerId);
  if (!target) {
    throw new Error('Player not found.');
  }
  if (room.started && room.game && !room.game.winnerId) {
    throw new Error('Finish the current round before removing players.');
  }
  return {
    room: {
      ...room,
      players: room.players.filter((p) => p.playerId !== targetPlayerId),
      revision: room.revision + 1,
    },
    kickedClientId: target.clientId,
  };
}

export function addBotToLocalLanRoom(
  room: LocalLanRoomState,
  actorPlayerId: string,
  randomBytes: (size: number) => Uint8Array = defaultRandomBytes,
): LocalLanRoomState {
  if (actorPlayerId !== room.hostPlayerId) {
    throw new Error('Only the host can add bots.');
  }
  if (room.started && room.game && !room.game.winnerId) {
    throw new Error('Bots can only be added between rounds.');
  }
  const maxPlayers = Math.min(
    room.rules.maxPlayers || LOCAL_LAN_MAX_PLAYERS,
    LOCAL_LAN_MAX_PLAYERS,
  );
  if (room.players.length >= maxPlayers) {
    throw new Error(`This table is full (${maxPlayers} players max).`);
  }
  const used = new Set(room.players.map((p) => p.name));
  const botName =
    BOT_NAMES.find((candidate) => !used.has(candidate)) ??
    `Bot ${room.players.length}`;
  const botSeat: LocalLanSeat = {
    playerId: makeToken('bot', randomBytes),
    deviceId: null,
    reconnectToken: null,
    clientId: null,
    name: botName,
    connected: true,
    isBot: true,
    ready: true,
  };
  return {
    ...room,
    players: [...room.players, botSeat],
    revision: room.revision + 1,
  };
}

export function updateLocalLanRules(
  room: LocalLanRoomState,
  actorPlayerId: string,
  rules: Partial<GameRules>,
  profileId?: string,
): LocalLanRoomState {
  if (actorPlayerId !== room.hostPlayerId) {
    throw new Error('Only the host can change table rules.');
  }
  if (room.started && room.game && !room.game.winnerId) {
    throw new Error('Rules cannot be changed during an active round.');
  }
  const validated = validateGameRules({ ...room.rules, ...rules });
  if (room.players.length > validated.maxPlayers) {
    throw new Error(
      `Remove a player first — this rule set allows at most ${validated.maxPlayers}.`,
    );
  }
  return {
    ...room,
    rules: validated,
    profileId: profileId ?? getProfileIdForRules(validated),
    revision: room.revision + 1,
  };
}

export function toggleLocalLanReady(
  room: LocalLanRoomState,
  playerId: string,
): LocalLanRoomState {
  const players = room.players.map((seat) =>
    seat.playerId === playerId && !seat.isBot
      ? { ...seat, ready: !seat.ready }
      : seat,
  );
  return { ...room, players, revision: room.revision + 1 };
}

export function startLocalLanGame(
  room: LocalLanRoomState,
  actorPlayerId: string,
  overrideRules?: Partial<GameRules>,
  now = Date.now(),
): LocalLanRoomState {
  if (actorPlayerId !== room.hostPlayerId) {
    throw new Error('Only the host can deal the round.');
  }
  if (room.players.length < 2) {
    throw new Error('Need at least 2 players (or add a bot) to deal.');
  }
  const rules = validateGameRules(overrideRules ?? room.rules);
  if (room.players.length > rules.maxPlayers) {
    throw new Error(
      `Too many players (${room.players.length}) for max ${rules.maxPlayers}.`,
    );
  }

  const fresh = initializeGame(
    room.players.map((p) => p.name),
    rules,
    room.players.map((p) => p.isBot),
  );
  // Align authoritative player IDs and avatars with the lobby seats.
  const aligned: GameState = {
    ...fresh,
    players: fresh.players.map((player, idx) => ({
      ...player,
      id: room.players[idx].playerId,
      name: room.players[idx].name,
      avatarId: room.players[idx].avatarId,
      isBot: room.players[idx].isBot,
    })),
  };

  const nextRound = room.roundCounter + 1;
  const roundId = `${room.roomId}-r${nextRound}`;
  const withScore = startTableRound(aligned, roundId, room.tableScore);
  const timed = withTurnDeadline(null, withScore, now);

  return {
    ...room,
    rules,
    started: true,
    game: timed,
    tableScore: timed.tableScore ?? room.tableScore,
    pendingColorChoice: null,
    roundCounter: nextRound,
    revision: room.revision + 1,
  };
}

export function returnLocalLanToLobby(
  room: LocalLanRoomState,
  actorPlayerId: string,
): LocalLanRoomState {
  if (actorPlayerId !== room.hostPlayerId) {
    throw new Error('Only the host can return the table to the lobby.');
  }
  return {
    ...room,
    started: false,
    game: null,
    pendingColorChoice: null,
    revision: room.revision + 1,
  };
}

export function applyLocalLanAction(
  room: LocalLanRoomState,
  actorPlayerId: string,
  action: MultiplayerAction,
  now = Date.now(),
): LocalLanRoomState {
  if (!room.game) {
    throw new Error('No active game right now.');
  }
  const game = room.game;
  const playerIndex = game.players.findIndex((p) => p.id === actorPlayerId);
  if (playerIndex === -1) {
    throw new Error('You are not seated at this table.');
  }

  switch (action.type) {
    case 'resumeControl': {
      const resumed = resumePlayerControl(game, actorPlayerId, now);
      return {
        ...room,
        game: resumed,
        revision: room.revision + 1,
      };
    }
    case 'prepareWild': {
      if (game.currentPlayerIndex !== playerIndex) {
        throw new Error('It is not your turn.');
      }
      const card = game.players[playerIndex].hand.find(
        (c) => c.id === action.cardId,
      );
      if (!card || !isWildCard(card)) {
        throw new Error('Select a wild card to pick a color.');
      }
      return {
        ...room,
        pendingColorChoice: {
          playerId: actorPlayerId,
          cardId: card.id,
          cardValue: card.value,
        },
        revision: room.revision + 1,
      };
    }
    case 'cancelWildChoice': {
      if (room.pendingColorChoice?.playerId !== actorPlayerId) return room;
      return {
        ...room,
        pendingColorChoice: null,
        revision: room.revision + 1,
      };
    }
    case 'chooseRouletteColor': {
      const next = chooseRouletteColor(game, playerIndex, action.color);
      return finalizeGameUpdate(room, next, now, true);
    }
    case 'challengeWild4': {
      if (!canChallengeWild4(game, playerIndex)) {
        throw new Error('There is no Wild Draw Four to challenge right now.');
      }
      const next = challengeWild4(game, playerIndex);
      return finalizeGameUpdate(room, next, now, true);
    }
    case 'play': {
      const next = playCard(
        game,
        playerIndex,
        action.cardId,
        action.chosenColor,
        {
          secondCardId: action.secondCardId,
          declareUno: action.declareUno,
          targetPlayerId: action.targetPlayerId,
        },
      );
      return finalizeGameUpdate(room, next, now, true);
    }
    case 'draw': {
      const next =
        game.pendingDraw > 0
          ? drawRequiredCards(game, playerIndex)
          : drawOneCard(game, playerIndex);
      return finalizeGameUpdate(room, next, now, true);
    }
    case 'pass': {
      const next = passTurn(game, playerIndex);
      return finalizeGameUpdate(room, next, now, true);
    }
    case 'sayUno': {
      const next = declareUno(game, playerIndex);
      return {
        ...room,
        game: next,
        revision: room.revision + 1,
      };
    }
    case 'callOut': {
      const targetIndex = game.players.findIndex(
        (p) => p.id === action.targetPlayerId,
      );
      if (targetIndex === -1) {
        throw new Error('Target player not found.');
      }
      const next = callOutUno(game, playerIndex, targetIndex);
      return finalizeGameUpdate(room, next, now, false);
    }
    default:
      throw new Error('Unknown game action.');
  }
}

export function stepLocalLanBot(
  room: LocalLanRoomState,
  now = Date.now(),
): LocalLanRoomState {
  if (!room.game || room.game.winnerId) return room;
  const current = room.game.players[room.game.currentPlayerIndex];
  if (!current) return room;
  const isAuto =
    current.isBot || Boolean(room.game.autoPlayPlayerIds?.includes(current.id));
  if (!isAuto) return room;

  const next = playBotStep(room.game);
  if (next === room.game) return room;
  return finalizeGameUpdate(room, next, now, true);
}

export function tickLocalLanTurnDeadline(
  room: LocalLanRoomState,
  now = Date.now(),
): LocalLanRoomState {
  if (!room.game || room.game.winnerId) return room;
  const next = expireTurn(room.game, now);
  if (next === room.game) return room;
  return finalizeGameUpdate(room, next, now, true);
}

export function shouldScheduleLocalBotStep(room: LocalLanRoomState): boolean {
  if (!room.game || room.game.winnerId) return false;
  const current = room.game.players[room.game.currentPlayerIndex];
  if (!current) return false;
  return (
    current.isBot ||
    Boolean(room.game.autoPlayPlayerIds?.includes(current.id)) ||
    hasForcedPenalty(room.game)
  );
}

export function createLocalEmoteEvent(
  room: LocalLanRoomState,
  senderPlayerId: string,
  emote: QuickEmoteId,
  now = Date.now(),
): RoomEmoteEvent {
  const sender = room.players.find((p) => p.playerId === senderPlayerId);
  if (!sender) {
    throw new Error('Player not found at this table.');
  }
  return {
    roomId: room.roomId,
    playerId: sender.playerId,
    playerName: sender.name,
    emote,
    sentAt: now,
  };
}

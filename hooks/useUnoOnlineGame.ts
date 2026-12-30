'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import type { GameState } from '../types/game';
import type { Card, CardColor } from '../types/card';
import type { GameRules } from '../types/rules';
import type { PlayOptions } from '../lib/gameActions';
import type {
  Ack,
  FriendInvite,
  QuickEmoteId,
  RoomEmoteEvent,
  SocialSnapshot,
  MultiplayerAction,
  RoomSnapshot,
} from '../types/multiplayer';
import {
  getEmotesMuted,
  getQuickEmoteLabel,
  getQuickEmoteMeta,
  getServerEmotesMuted,
  isHypeEmote,
  setEmotesMuted,
  subscribeEmotesMuted,
} from '../lib/emotes';
import { playReactionFeedback } from '../lib/reactionSound';
import type { BurstEvent } from '../components/ReactionBurst';
import { toast } from 'sonner';
import { getProfileIdForRules } from '../lib/customRuleProfiles';
import { canChallengeWild4, getPlayableCards } from '../lib/gameRules';
import { describeGameAction } from '../lib/gameActivity';
import { toPresentationGame } from '../lib/gameView';
import { getPlayerName, subscribePlayerName } from '../lib/playerNames';
import { getPlayerAvatar, subscribePlayerAvatar } from '../lib/playerAvatars';
import { usePlayerActivity } from './usePlayerActivity';
import {
  ONLINE_UNAVAILABLE_MESSAGE,
  ROOM_SESSION_AUTO_REJOIN_MS,
  ROOM_SESSION_MAX_AGE_MS,
  readRoomSession,
  resolveSocketEndpoint,
  type RoomSession,
} from '../lib/socketConnection';

const AUTO_PASS_AFTER_DRAW_MS = 650;
const ACTIVE_ROOM_KEY = 'uno.online.activeRoom';
const ONLINE_DEVICE_ID_KEY = 'uno.online.deviceId';
const ONLINE_FRIEND_CODE_KEY = 'uno.online.friendCode';

interface OutgoingInvitePending {
  inviteId: string;
  createdAt: number;
  targetFriendCode: string;
  targetName?: string;
}

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server-device';

  try {
    const existing = window.localStorage.getItem(ONLINE_DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();

    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `device-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(ONLINE_DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return `device-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getOrCreateFriendCode(): string {
  if (typeof window === 'undefined') return 'UNO0001';

  try {
    const existing = window.localStorage.getItem(ONLINE_FRIEND_CODE_KEY);
    if (existing && existing.trim()) {
      return existing
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 8);
    }

    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let nextCode = '';
    if (
      typeof crypto !== 'undefined' &&
      typeof crypto.getRandomValues === 'function'
    ) {
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      nextCode = Array.from(
        bytes,
        (byte) => alphabet[byte % alphabet.length],
      ).join('');
    } else {
      for (let i = 0; i < 8; i += 1) {
        nextCode += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
    }
    window.localStorage.setItem(ONLINE_FRIEND_CODE_KEY, nextCode);
    return nextCode;
  } catch {
    return `UNO${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }
}

export interface SeatEmote {
  id: string;
  emote: QuickEmoteId;
  label: string;
  playerName: string;
}

export type ServerConnectionStatus =
  'idle' | 'waking' | 'ready' | 'unavailable';

interface FeedState {
  room: RoomSnapshot | null;
  game: GameState | null;
  playerId: string | null;
  friendCode: string;
  incomingInvites: FriendInvite[];
  outgoingInvites: OutgoingInvitePending[];
  drawnThisTurn: boolean;
  log: string[];
  error: string | null;
  connected: boolean;
  serverStatus: ServerConnectionStatus;
  wakeAttempt: number;
}

import {
  isNewerRoomSnapshot,
  reconcileRoomUpdate,
  reconcileAcquisitionAck,
  shouldDiscardStaleMembership,
} from '../lib/roomMembership';

export {
  isNewerRoomSnapshot,
  reconcileRoomUpdate,
  reconcileAcquisitionAck,
  shouldDiscardStaleMembership,
};

export function useUnoOnlineGame() {
  const socketRef = useRef<Socket | null>(null);
  const roomSession = useRef<RoomSession | null | undefined>(undefined);
  const reconnectTokenRef = useRef<string | undefined>(undefined);
  const pendingWildPlay = useRef<{
    cardId: string;
    options: PlayOptions;
  } | null>(null);
  const membershipRevision = useRef(0);
  const pendingOps = useRef<Set<string>>(new Set());
  const retryConnectionRef = useRef<(() => void) | null>(null);
  const restoreSessionRef = useRef<
    ((saved: RoomSession) => Promise<string | null>) | null
  >(null);
  // A table dropped within the rejoin window waits on Home as an offer.
  const [savedRoom, setSavedRoom] = useState<RoomSession | null>(() =>
    readRoomSession(
      () => window.localStorage.getItem(ACTIVE_ROOM_KEY),
      undefined,
      { maxAgeMs: ROOM_SESSION_MAX_AGE_MS },
    ),
  );
  const emotesMuted = useSyncExternalStore(
    subscribeEmotesMuted,
    getEmotesMuted,
    getServerEmotesMuted,
  );
  const emotesMutedRef = useRef(emotesMuted);
  useEffect(() => {
    emotesMutedRef.current = emotesMuted;
  }, [emotesMuted]);
  const [activeEmotes, setActiveEmotes] = useState<Record<string, SeatEmote>>(
    {},
  );
  const [latestBurst, setLatestBurst] = useState<BurstEvent | null>(null);
  const burstTimerRef = useRef<number | null>(null);
  const emoteTimersRef = useRef<Map<string, number>>(new Map());
  const autoPassTimerRef = useRef<number | null>(null);
  const discardStaleMembership = useCallback(
    (revision: number, room?: RoomSnapshot) => {
      return shouldDiscardStaleMembership(
        revision,
        membershipRevision.current,
        room,
        (roomId) => socketRef.current?.emit('room:leave', { roomId }),
      );
    },
    [],
  );
  const [deviceId] = useState<string>(getOrCreateDeviceId);
  const [friendCode, setFriendCode] = useState<string>(getOrCreateFriendCode);
  const [social, setSocial] = useState<SocialSnapshot>({
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
  });
  const [state, setState] = useState<FeedState>({
    room: null,
    game: null,
    playerId: null,
    friendCode,
    incomingInvites: [],
    outgoingInvites: [],
    drawnThisTurn: false,
    log: [],
    error: null,
    connected: false,
    serverStatus: 'waking',
    wakeAttempt: 1,
  });

  useEffect(() => {
    const socketUrl = resolveSocketEndpoint(
      process.env.NEXT_PUBLIC_SOCKET_URL,
      window.location,
      process.env.NODE_ENV === 'development',
    );
    if (!socketUrl) {
      const timeout = window.setTimeout(
        () =>
          setState((prev) => ({
            ...prev,
            connected: false,
            serverStatus: 'unavailable',
            wakeAttempt: 0,
            error: ONLINE_UNAVAILABLE_MESSAGE,
          })),
        0,
      );
      return () => window.clearTimeout(timeout);
    }

    const socket = io(socketUrl, {
      transports: ['websocket'],
      auth: {
        protocolVersion: 2,
        supportsReconnectToken: true,
        avatarId: getPlayerAvatar(),
      },
    });

    socketRef.current = socket;

    // Pre-warm sleeping socket servers (e.g. Render cold start) via /health on landing
    // with exponential backoff before surfacing an unavailable state.
    const healthUrl = `${socketUrl.replace(/\/+$/, '')}/health`;
    const wakeBackoffMs = [0, 1500, 3000, 5000, 8000, 10000];
    let disposed = false;
    let wakingActive = true;
    let wakeTimer: number | null = null;
    let wakeAbort: AbortController | null = null;

    const stopWakeProbe = () => {
      wakingActive = false;
      if (wakeTimer !== null) {
        window.clearTimeout(wakeTimer);
        wakeTimer = null;
      }
      wakeAbort?.abort();
      wakeAbort = null;
    };

    const runWakeAttempt = (attemptIndex: number) => {
      if (disposed || socket.connected) {
        stopWakeProbe();
        return;
      }
      wakingActive = true;
      const delay = wakeBackoffMs[attemptIndex];
      wakeTimer = window.setTimeout(async () => {
        if (disposed || socket.connected || !wakingActive) return;
        setState((prev) =>
          prev.connected
            ? prev
            : {
                ...prev,
                serverStatus: 'waking',
                wakeAttempt: attemptIndex + 1,
                error: null,
              },
        );
        const controller = new AbortController();
        wakeAbort = controller;
        const timeoutId = window.setTimeout(() => controller.abort(), 4500);
        try {
          if (typeof fetch === 'function') {
            const response = await fetch(healthUrl, {
              mode: 'cors',
              cache: 'no-store',
              signal: controller.signal,
            });
            window.clearTimeout(timeoutId);
            if (disposed) return;
            if (response.ok) {
              stopWakeProbe();
              if (!socket.connected) socket.connect();
              return;
            }
          } else {
            window.clearTimeout(timeoutId);
          }
        } catch {
          window.clearTimeout(timeoutId);
          if (disposed) return;
        }
        const nextAttempt = attemptIndex + 1;
        if (nextAttempt < wakeBackoffMs.length) {
          runWakeAttempt(nextAttempt);
        } else {
          stopWakeProbe();
          if (!socket.connected) {
            setState((prev) =>
              prev.connected
                ? prev
                : {
                    ...prev,
                    serverStatus: 'unavailable',
                    error: prev.room ? null : ONLINE_UNAVAILABLE_MESSAGE,
                  },
            );
          }
        }
      }, delay);
    };

    retryConnectionRef.current = () => {
      if (disposed || socket.connected) return;
      stopWakeProbe();
      setState((prev) => ({
        ...prev,
        serverStatus: 'waking',
        wakeAttempt: 1,
        error: null,
      }));
      socket.connect();
      runWakeAttempt(0);
    };

    runWakeAttempt(0);

    // A reconnect, a fresh page and Home's explicit rejoin share one path. It
    // resolves with the reason a rejoin was refused, or null once seated.
    const restoreSession = (saved: RoomSession): Promise<string | null> => {
      roomSession.current = saved;
      reconnectTokenRef.current = saved.reconnectToken;
      const revision = ++membershipRevision.current;
      return new Promise<string | null>((resolve) => {
        socket.timeout(6000).emit(
          'room:join',
          {
            roomId: saved.roomId,
            playerName: getPlayerName(
              saved.playerName && saved.playerName !== 'You'
                ? saved.playerName
                : undefined,
            ),
            deviceId,
            ...(saved.reconnectToken
              ? { reconnectToken: saved.reconnectToken }
              : {}),
          },
          (
            error: Error | null,
            ack?: Ack<{
              room: RoomSnapshot;
              playerId: string;
              reconnectToken?: string;
            }>,
          ) => {
            if (
              discardStaleMembership(
                revision,
                ack?.ok ? ack.data.room : undefined,
              )
            ) {
              resolve(null);
              return;
            }
            if (error || !ack?.ok) {
              // A vanished server/room ends this session; don't send actions with stale membership.
              membershipRevision.current++;
              roomSession.current = null;
              reconnectTokenRef.current = undefined;
              pendingWildPlay.current = null;
              try {
                window.localStorage.removeItem(ACTIVE_ROOM_KEY);
              } catch {}
              setSavedRoom(null);
              const message = error
                ? 'Could not reconnect. Join the room again.'
                : ack && !ack.ok
                  ? ack.error
                  : 'Could not restore your table.';
              setState((prev) => ({
                ...prev,
                room: null,
                game: null,
                playerId: null,
                outgoingInvites: [],
                drawnThisTurn: false,
                log: [],
                error: message,
              }));
              resolve(message);
              return;
            }
            if (ack.data.reconnectToken) {
              reconnectTokenRef.current = ack.data.reconnectToken;
            }
            setState((prev) => {
              const nextRoom = reconcileAcquisitionAck(
                revision,
                membershipRevision.current,
                ack.data.room,
                prev.room,
              );
              if (!nextRoom) return prev;
              return {
                ...prev,
                room: nextRoom,
                game: toPresentationGame(nextRoom.game),
                playerId: ack.data.playerId,
                drawnThisTurn: Boolean(
                  nextRoom.game?.drawnThisTurn &&
                  nextRoom.game.players[nextRoom.game.currentPlayerIndex]
                    ?.id === ack.data.playerId,
                ),
                error: null,
              };
            });
            resolve(null);
          },
        );
      });
    };
    restoreSessionRef.current = restoreSession;

    socket.on('connect', () => {
      stopWakeProbe();
      setState((prev) => ({
        ...prev,
        connected: true,
        serverStatus: 'ready',
        wakeAttempt: 0,
        error: null,
      }));
      // A fresh page restores a session by itself only when it just dropped
      // (closed tab, crash, reload); an older one waits for an explicit rejoin.
      const saved = readRoomSession(
        () => window.localStorage.getItem(ACTIVE_ROOM_KEY),
        roomSession.current,
        roomSession.current === undefined
          ? { maxAgeMs: ROOM_SESSION_AUTO_REJOIN_MS }
          : {},
      );
      if (saved) void restoreSession(saved);
    });

    socket.on('connect_error', () => {
      setState((prev) => ({
        ...prev,
        connected: false,
        serverStatus: wakingActive ? 'waking' : 'unavailable',
        error: prev.room || wakingActive ? null : ONLINE_UNAVAILABLE_MESSAGE,
      }));
    });

    socket.on('disconnect', () => {
      setState((prev) => ({
        ...prev,
        connected: false,
        serverStatus: 'waking',
      }));
    });

    socket.on('server:shutdown', (payload?: { message?: string }) => {
      setState((prev) => ({
        ...prev,
        connected: false,
        serverStatus: 'waking',
        error:
          payload?.message ??
          'The table server is restarting. Reconnecting shortly…',
      }));
    });

    socket.on('room:update', (room: RoomSnapshot) => {
      setState((prev) => {
        // Late bot/action broadcasts cannot re-open a table after leaving.
        const nextRoom = reconcileRoomUpdate(prev.room, room);
        if (!nextRoom) return prev;
        let nextLog = nextRoom.started ? prev.log : [];
        if (nextRoom.game) {
          const actionLine = describeGameAction(nextRoom.game);
          nextLog = [
            actionLine,
            ...prev.log.filter((entry) => entry !== actionLine),
          ].slice(0, 30);
        }

        const drawnThisTurn = Boolean(
          nextRoom.game?.drawnThisTurn &&
          nextRoom.game.players[nextRoom.game.currentPlayerIndex]?.id ===
            prev.playerId,
        );

        return {
          ...prev,
          room: nextRoom,
          game: toPresentationGame(nextRoom.game),
          log: nextLog,
          drawnThisTurn,
          error: null,
        };
      });
    });

    socket.on('room:kicked', (payload?: { message?: string }) => {
      membershipRevision.current++;
      roomSession.current = null;
      reconnectTokenRef.current = undefined;
      pendingWildPlay.current = null;
      try {
        window.localStorage.removeItem(ACTIVE_ROOM_KEY);
      } catch {}
      setSavedRoom(null);
      setState((prev) => ({
        ...prev,
        room: null,
        game: null,
        playerId: null,
        outgoingInvites: [],
        drawnThisTurn: false,
        log: [],
        error: payload?.message ?? 'You were removed from the room.',
      }));
    });

    socket.on('social:update', (snapshot: SocialSnapshot) =>
      setSocial(snapshot),
    );

    socket.on('friend:invite', (invite: FriendInvite) => {
      setState((prev) => ({
        ...prev,
        incomingInvites: [
          invite,
          ...prev.incomingInvites.filter(
            (entry) => entry.inviteId !== invite.inviteId,
          ),
        ]
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 10),
      }));
    });

    socket.on('friend:invite:removed', (payload?: { inviteId?: string }) => {
      if (!payload?.inviteId) return;
      setState((prev) => ({
        ...prev,
        incomingInvites: prev.incomingInvites.filter(
          (invite) => invite.inviteId !== payload.inviteId,
        ),
        outgoingInvites: prev.outgoingInvites.filter(
          (invite) => invite.inviteId !== payload.inviteId,
        ),
      }));
    });

    socket.on(
      'friend:invite:accepted',
      (payload?: {
        inviteId?: string;
        targetFriendCode?: string;
        targetName?: string;
      }) => {
        if (!payload?.inviteId || !payload?.targetFriendCode) return;
        setState((prev) => ({
          ...prev,
          outgoingInvites: prev.outgoingInvites.filter(
            (invite) => invite.inviteId !== payload.inviteId,
          ),
          log: [
            `${payload.targetName ?? payload.targetFriendCode} accepted your invite`,
            ...prev.log,
          ].slice(0, 30),
        }));
      },
    );

    socket.on(
      'friend:invite:declined',
      (payload?: { inviteId?: string; targetFriendCode?: string }) => {
        if (!payload?.inviteId) return;
        setState((prev) => ({
          ...prev,
          outgoingInvites: prev.outgoingInvites.filter(
            (invite) => invite.inviteId !== payload.inviteId,
          ),
          log: [
            `${payload.targetFriendCode ?? 'Friend'} declined invite`,
            ...prev.log,
          ].slice(0, 30),
        }));
      },
    );

    const emoteTimers = emoteTimersRef.current;

    socket.on('room:emote', (payload?: RoomEmoteEvent) => {
      if (!payload || emotesMutedRef.current) return;
      const meta = getQuickEmoteMeta(payload.emote);
      const emoteKey = `${payload.playerId}:${payload.sentAt}`;
      playReactionFeedback(payload.emote);
      const existingTimer = emoteTimers.get(payload.playerId);
      if (existingTimer !== undefined) window.clearTimeout(existingTimer);
      setActiveEmotes((prev) => ({
        ...prev,
        [payload.playerId]: {
          id: emoteKey,
          emote: payload.emote,
          label: getQuickEmoteLabel(payload.emote),
          playerName: payload.playerName,
        },
      }));
      const timer = window.setTimeout(() => {
        emoteTimers.delete(payload.playerId);
        setActiveEmotes((prev) => {
          if (prev[payload.playerId]?.id !== emoteKey) return prev;
          const next = { ...prev };
          delete next[payload.playerId];
          return next;
        });
      }, meta.durationMs + 500);
      emoteTimers.set(payload.playerId, timer);

      if (isHypeEmote(payload.emote)) {
        if (burstTimerRef.current !== null) {
          window.clearTimeout(burstTimerRef.current);
        }
        setLatestBurst({
          id: emoteKey,
          emote: payload.emote,
          playerName: payload.playerName,
        });
        burstTimerRef.current = window.setTimeout(() => {
          burstTimerRef.current = null;
          setLatestBurst((current) =>
            current?.id === emoteKey ? null : current,
          );
        }, meta.durationMs);
      }
    });

    return () => {
      disposed = true;
      retryConnectionRef.current = null;
      stopWakeProbe();
      for (const timer of emoteTimers.values()) {
        window.clearTimeout(timer);
      }
      emoteTimers.clear();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [deviceId, discardStaleMembership]);

  useEffect(
    () =>
      subscribePlayerAvatar(() => {
        const socket = socketRef.current;
        if (!socket) return;
        const avatarId = getPlayerAvatar();
        socket.auth = { ...socket.auth, avatarId };
        if (socket.connected)
          socket
            .timeout(6000)
            .emit(
              'profile:avatar',
              { avatarId },
              (error: Error | null, ack?: Ack<{ updated: true }>) => {
                if (error || !ack?.ok)
                  setState((prev) => ({
                    ...prev,
                    error: error
                      ? 'Could not update your avatar. Reconnect to try again.'
                      : ack && !ack.ok
                        ? ack.error
                        : 'Could not update your avatar.',
                  }));
              },
            );
      }),
    [],
  );

  useEffect(() => {
    if (!state.room || !state.playerId) {
      if (state.room === null && roomSession.current !== undefined) {
        roomSession.current = null;
        reconnectTokenRef.current = undefined;
      }
      return;
    }
    roomSession.current = {
      roomId: state.room.roomId,
      playerName:
        state.room.players.find((p) => p.playerId === state.playerId)?.name ??
        getPlayerName(),
      ...(reconnectTokenRef.current
        ? { reconnectToken: reconnectTokenRef.current }
        : {}),
    };
    try {
      window.localStorage.setItem(
        ACTIVE_ROOM_KEY,
        JSON.stringify({ ...roomSession.current, savedAt: Date.now() }),
      );
    } catch {}
  }, [state.room, state.playerId]);

  const callAck = useCallback(
    <T>(event: string, payload: object): Promise<Ack<T>> => {
      const socket = socketRef.current;
      if (!socket?.connected)
        return Promise.resolve({
          ok: false,
          error: ONLINE_UNAVAILABLE_MESSAGE,
        });

      return new Promise((resolve) => {
        socket
          .timeout(6000)
          .emit(event, payload, (error: Error | null, ack?: Ack<T>) =>
            resolve(
              error
                ? { ok: false, error: 'That took too long. Please try again.' }
                : (ack ?? { ok: false, error: 'No response from the table.' }),
            ),
          );
      });
    },
    [],
  );

  const syncPresence = useCallback(
    async (playerName: string) => {
      const trimmedName = playerName.trim();
      if (!trimmedName) return false;

      const ack = await callAck<{ friendCode: string }>('presence:update', {
        playerName: trimmedName,
        deviceId,
        friendCode,
      });
      if (!ack.ok) {
        setState((prev) => ({ ...prev, error: ack.error }));
        return false;
      }

      if (ack.data.friendCode !== friendCode) {
        setFriendCode(ack.data.friendCode);
        try {
          window.localStorage.setItem(
            ONLINE_FRIEND_CODE_KEY,
            ack.data.friendCode,
          );
        } catch {
          // Ignore storage errors.
        }
      }

      setState((prev) => ({
        ...prev,
        error: null,
        friendCode: ack.data.friendCode,
      }));
      return true;
    },
    [callAck, deviceId, friendCode],
  );

  useEffect(() => {
    if (!state.connected) return;
    const sync = () => void syncPresence(getPlayerName());
    sync();
    const unsubscribe = subscribePlayerName(sync);
    const timer = window.setInterval(sync, 60_000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [state.connected, syncPresence]);

  const socialAction = useCallback(
    async (event: string, payload: object) => {
      const ack = await callAck(event, payload);
      if (!ack.ok) {
        toast.error(ack.error);
        return false;
      }
      return true;
    },
    [callAck],
  );
  const sendFriendRequest = useCallback(
    (targetFriendCode: string) =>
      socialAction('social:request', { targetFriendCode }),
    [socialAction],
  );
  const respondToFriendRequest = useCallback(
    (requestId: string, accept: boolean) =>
      socialAction('social:respond', { requestId, accept }),
    [socialAction],
  );
  const removeFriend = useCallback(
    (friendCode: string) => socialAction('social:remove', { friendCode }),
    [socialAction],
  );

  useEffect(() => {
    const timer = window.setInterval(
      () =>
        setState((prev) => {
          const fresh = prev.incomingInvites.filter(
            (invite) => Date.now() - invite.createdAt < 120_000,
          );
          const outgoing = prev.outgoingInvites.filter(
            (invite) => Date.now() - invite.createdAt < 120_000,
          );
          return fresh.length === prev.incomingInvites.length &&
            outgoing.length === prev.outgoingInvites.length
            ? prev
            : { ...prev, incomingInvites: fresh, outgoingInvites: outgoing };
        }),
      15_000,
    );
    return () => window.clearInterval(timer);
  }, []);

  const createRoom = useCallback(
    async (playerName: string, rules?: Partial<GameRules>) => {
      if (pendingOps.current.has('room:acquisition')) return false;
      pendingOps.current.add('room:acquisition');
      try {
        const revision = ++membershipRevision.current;
        const ack = await callAck<{
          room: RoomSnapshot;
          playerId: string;
          reconnectToken?: string;
        }>('room:create', {
          playerName,
          deviceId,
          rules,
          profileId: getProfileIdForRules(rules),
        });
        if (
          discardStaleMembership(revision, ack.ok ? ack.data.room : undefined)
        )
          return false;
        if (!ack.ok) {
          setState((prev) => ({ ...prev, error: ack.error }));
          return false;
        }
        if (ack.data.reconnectToken) {
          reconnectTokenRef.current = ack.data.reconnectToken;
        }

        setState((prev) => {
          const nextRoom = reconcileAcquisitionAck(
            revision,
            membershipRevision.current,
            ack.data.room,
            prev.room,
          );
          if (!nextRoom) return prev;
          return {
            ...prev,
            room: nextRoom,
            game: toPresentationGame(nextRoom.game),
            playerId: ack.data.playerId,
            error: null,
            log: ['Room created'],
          };
        });
        return true;
      } finally {
        pendingOps.current.delete('room:acquisition');
      }
    },
    [callAck, discardStaleMembership, deviceId],
  );

  const updateRoomRules = useCallback(
    async (rules: Partial<GameRules>) => {
      if (!state.room || pendingOps.current.has('room:rules')) return false;
      pendingOps.current.add('room:rules');
      try {
        const revision = membershipRevision.current;
        const ack = await callAck<{ room: RoomSnapshot }>('room:set-rules', {
          roomId: state.room.roomId,
          rules,
          profileId: getProfileIdForRules(rules),
        });
        if (discardStaleMembership(revision)) return false;
        if (!ack.ok) {
          setState((prev) => ({ ...prev, error: ack.error }));
          return false;
        }

        setState((prev) => {
          const nextRoom = reconcileRoomUpdate(prev.room, ack.data.room);
          if (!nextRoom) return prev;
          return {
            ...prev,
            room: nextRoom,
            game: toPresentationGame(nextRoom.game),
            error: null,
          };
        });
        return true;
      } finally {
        pendingOps.current.delete('room:rules');
      }
    },
    [callAck, discardStaleMembership, state.room],
  );

  const joinRoom = useCallback(
    async (roomId: string, playerName: string) => {
      if (pendingOps.current.has('room:acquisition')) return false;
      pendingOps.current.add('room:acquisition');
      try {
        const revision = ++membershipRevision.current;
        const ack = await callAck<{
          room: RoomSnapshot;
          playerId: string;
          reconnectToken?: string;
        }>('room:join', {
          roomId,
          playerName,
          deviceId,
          ...(reconnectTokenRef.current
            ? { reconnectToken: reconnectTokenRef.current }
            : {}),
        });
        if (
          discardStaleMembership(revision, ack.ok ? ack.data.room : undefined)
        )
          return false;
        if (!ack.ok) {
          setState((prev) => ({ ...prev, error: ack.error }));
          return false;
        }
        if (ack.data.reconnectToken) {
          reconnectTokenRef.current = ack.data.reconnectToken;
        }

        setState((prev) => {
          const nextRoom = reconcileAcquisitionAck(
            revision,
            membershipRevision.current,
            ack.data.room,
            prev.room,
          );
          if (!nextRoom) return prev;
          return {
            ...prev,
            room: nextRoom,
            game: toPresentationGame(nextRoom.game),
            playerId: ack.data.playerId,
            error: null,
            log: [`Joined room ${nextRoom.roomId}`],
          };
        });
        return true;
      } finally {
        pendingOps.current.delete('room:acquisition');
      }
    },
    [callAck, discardStaleMembership, deviceId],
  );

  const startOnlineGame = useCallback(
    async (rules: Partial<GameRules>) => {
      if (!state.room || pendingOps.current.has('room:start')) return false;
      pendingOps.current.add('room:start');
      try {
        const revision = membershipRevision.current;
        const ack = await callAck<{ room: RoomSnapshot }>('room:start', {
          roomId: state.room.roomId,
          rules,
          profileId: state.room.profileId,
        });
        if (discardStaleMembership(revision)) return false;
        if (!ack.ok) {
          setState((prev) => ({ ...prev, error: ack.error }));
          return false;
        }

        setState((prev) => {
          const nextRoom = reconcileRoomUpdate(prev.room, ack.data.room);
          if (!nextRoom) return prev;
          return {
            ...prev,
            room: nextRoom,
            game: toPresentationGame(nextRoom.game),
            error: null,
            log: ['Game started', ...prev.log].slice(0, 30),
          };
        });
        return true;
      } finally {
        pendingOps.current.delete('room:start');
      }
    },
    [callAck, discardStaleMembership, state.room],
  );

  const kickPlayer = useCallback(
    async (targetPlayerId: string) => {
      const opKey = `kick:${targetPlayerId}`;
      if (!state.room || pendingOps.current.has(opKey)) return false;
      pendingOps.current.add(opKey);
      try {
        const revision = membershipRevision.current;
        const ack = await callAck<{ room: RoomSnapshot }>('room:kick', {
          roomId: state.room.roomId,
          targetPlayerId,
        });
        if (discardStaleMembership(revision)) return false;
        if (!ack.ok) {
          setState((prev) => ({ ...prev, error: ack.error }));
          return false;
        }

        setState((prev) => {
          const nextRoom = reconcileRoomUpdate(prev.room, ack.data.room);
          if (!nextRoom) return prev;
          return {
            ...prev,
            room: nextRoom,
            game: toPresentationGame(nextRoom.game),
            error: null,
            log: ['Player removed by host', ...prev.log].slice(0, 30),
          };
        });
        return true;
      } finally {
        pendingOps.current.delete(opKey);
      }
    },
    [callAck, discardStaleMembership, state.room],
  );

  const addBotToRoom = useCallback(async () => {
    if (!state.room || pendingOps.current.has('room:add-bot')) return false;
    pendingOps.current.add('room:add-bot');
    try {
      const revision = membershipRevision.current;
      const ack = await callAck<{ room: RoomSnapshot }>('room:add-bot', {
        roomId: state.room.roomId,
      });
      if (discardStaleMembership(revision)) return false;
      if (!ack.ok) {
        setState((prev) => ({ ...prev, error: ack.error }));
        return false;
      }

      setState((prev) => {
        const nextRoom = reconcileRoomUpdate(prev.room, ack.data.room);
        if (!nextRoom) return prev;
        return {
          ...prev,
          room: nextRoom,
          game: toPresentationGame(nextRoom.game),
          error: null,
          log: ['Bot seat added', ...prev.log].slice(0, 30),
        };
      });
      return true;
    } finally {
      pendingOps.current.delete('room:add-bot');
    }
  }, [callAck, discardStaleMembership, state.room]);

  const toggleReady = useCallback(async () => {
    if (!state.room || pendingOps.current.has('room:ready')) return false;
    pendingOps.current.add('room:ready');
    try {
      const revision = membershipRevision.current;
      const ack = await callAck<{ room: RoomSnapshot }>('room:ready', {
        roomId: state.room.roomId,
      });
      if (discardStaleMembership(revision)) return false;
      if (!ack.ok) {
        setState((prev) => ({ ...prev, error: ack.error }));
        return false;
      }

      setState((prev) => {
        const nextRoom = reconcileRoomUpdate(prev.room, ack.data.room);
        if (!nextRoom) return prev;
        return {
          ...prev,
          room: nextRoom,
          game: toPresentationGame(nextRoom.game),
          error: null,
        };
      });
      return true;
    } finally {
      pendingOps.current.delete('room:ready');
    }
  }, [callAck, discardStaleMembership, state.room]);

  const returnToLobby = useCallback(async () => {
    if (!state.room || pendingOps.current.has('room:return-to-lobby'))
      return false;
    pendingOps.current.add('room:return-to-lobby');
    try {
      const revision = membershipRevision.current;
      const ack = await callAck<{ room: RoomSnapshot }>(
        'room:return-to-lobby',
        {
          roomId: state.room.roomId,
        },
      );
      if (discardStaleMembership(revision)) return false;
      if (!ack.ok) {
        setState((prev) => ({ ...prev, error: ack.error }));
        return false;
      }
      setState((prev) => {
        const nextRoom = reconcileRoomUpdate(prev.room, ack.data.room);
        if (!nextRoom) return prev;
        return {
          ...prev,
          room: nextRoom,
          game: toPresentationGame(nextRoom.game),
          error: null,
        };
      });
      return true;
    } finally {
      pendingOps.current.delete('room:return-to-lobby');
    }
  }, [callAck, discardStaleMembership, state.room]);

  const sendFriendInvite = useCallback(
    async (targetFriendCode: string, playerName: string) => {
      const code = targetFriendCode.trim().toUpperCase();
      if (!code) return false;
      const opKey = `invite:${code}`;
      if (
        pendingOps.current.has(opKey) ||
        state.outgoingInvites.some(
          (invite) =>
            invite.targetFriendCode === code &&
            Date.now() - invite.createdAt < 120_000,
        )
      ) {
        return false;
      }
      pendingOps.current.add(opKey);
      try {
        const revision = ++membershipRevision.current;
        const ack = await callAck<{
          room: RoomSnapshot;
          playerId: string;
          invite: FriendInvite;
          reconnectToken?: string;
        }>('friend:invite', {
          targetFriendCode: code,
          playerName,
          deviceId,
          friendCode,
        });
        if (
          discardStaleMembership(revision, ack.ok ? ack.data.room : undefined)
        )
          return false;
        if (!ack.ok) {
          setState((prev) => ({ ...prev, error: ack.error }));
          return false;
        }
        if (ack.data.reconnectToken) {
          reconnectTokenRef.current = ack.data.reconnectToken;
        }

        setState((prev) => {
          const nextRoom = reconcileRoomUpdate(prev.room, ack.data.room);
          return {
            ...prev,
            room: nextRoom ?? prev.room,
            game: nextRoom ? toPresentationGame(nextRoom.game) : prev.game,
            playerId: ack.data.playerId,
            outgoingInvites: [
              {
                inviteId: ack.data.invite.inviteId,
                createdAt: ack.data.invite.createdAt,
                targetFriendCode: code,
                targetName: undefined,
              },
              ...prev.outgoingInvites.filter(
                (invite) => invite.inviteId !== ack.data.invite.inviteId,
              ),
            ].slice(0, 10),
            error: null,
            log: [`Invite sent to ${code}`, ...prev.log].slice(0, 30),
          };
        });
        return true;
      } finally {
        pendingOps.current.delete(opKey);
      }
    },
    [
      callAck,
      discardStaleMembership,
      deviceId,
      friendCode,
      state.outgoingInvites,
    ],
  );

  const acceptFriendInvite = useCallback(
    async (inviteId: string, playerName: string) => {
      const opKey = `accept:${inviteId}`;
      if (
        pendingOps.current.has(opKey) ||
        pendingOps.current.has('room:acquisition')
      )
        return false;
      pendingOps.current.add(opKey);
      pendingOps.current.add('room:acquisition');
      try {
        const revision = ++membershipRevision.current;
        const ack = await callAck<{
          room: RoomSnapshot;
          playerId: string;
          reconnectToken?: string;
        }>('friend:invite:accept', {
          inviteId,
          playerName,
          deviceId,
          friendCode,
        });
        if (
          discardStaleMembership(revision, ack.ok ? ack.data.room : undefined)
        )
          return false;
        if (!ack.ok) {
          // If the invite is expired or room unavailable, remove it from incomingInvites.
          setState((prev) => ({
            ...prev,
            incomingInvites: prev.incomingInvites.filter(
              (invite) => invite.inviteId !== inviteId,
            ),
            error: ack.error,
          }));
          return false;
        }
        if (ack.data.reconnectToken) {
          reconnectTokenRef.current = ack.data.reconnectToken;
        }

        setState((prev) => {
          const nextRoom = reconcileAcquisitionAck(
            revision,
            membershipRevision.current,
            ack.data.room,
            prev.room,
          );
          if (!nextRoom) return prev;
          return {
            ...prev,
            room: nextRoom,
            game: toPresentationGame(nextRoom.game),
            playerId: ack.data.playerId,
            incomingInvites: prev.incomingInvites.filter(
              (invite) => invite.inviteId !== inviteId,
            ),
            error: null,
            log: [`Joined ${nextRoom.roomId} from invite`, ...prev.log].slice(
              0,
              30,
            ),
          };
        });

        return true;
      } finally {
        pendingOps.current.delete(opKey);
        pendingOps.current.delete('room:acquisition');
      }
    },
    [callAck, discardStaleMembership, deviceId, friendCode],
  );

  const declineFriendInvite = useCallback(
    async (inviteId: string) => {
      const opKey = `decline:${inviteId}`;
      if (pendingOps.current.has(opKey)) return false;
      pendingOps.current.add(opKey);
      try {
        const ack = await callAck<{ inviteId: string }>(
          'friend:invite:decline',
          {
            inviteId,
          },
        );
        setState((prev) => ({
          ...prev,
          incomingInvites: prev.incomingInvites.filter(
            (invite) => invite.inviteId !== inviteId,
          ),
          error: ack.ok ? null : ack.error,
        }));
        return ack.ok;
      } finally {
        pendingOps.current.delete(opKey);
      }
    },
    [callAck],
  );

  const leaveRoom = useCallback(async () => {
    membershipRevision.current++;
    roomSession.current = null;
    reconnectTokenRef.current = undefined;
    pendingWildPlay.current = null;
    pendingOps.current.clear();
    if (autoPassTimerRef.current !== null) {
      window.clearTimeout(autoPassTimerRef.current);
      autoPassTimerRef.current = null;
    }
    const roomId = state.room?.roomId;
    try {
      window.localStorage.removeItem(ACTIVE_ROOM_KEY);
    } catch {}
    setSavedRoom(null);
    setState((prev) => ({
      ...prev,
      room: null,
      game: null,
      playerId: null,
      outgoingInvites: [],
      drawnThisTurn: false,
      log: [],
      error: null,
    }));
    // Leaving must always work locally, including after a server restart.
    if (roomId && socketRef.current?.connected)
      await callAck<{ left: true }>('room:leave', { roomId });
    return true;
  }, [callAck, state.room]);

  const clearError = useCallback(() => {
    setState((prev) => (prev.error ? { ...prev, error: null } : prev));
  }, []);

  // Home offers a table dropped within the rejoin window.
  // Home offers a table dropped within the rejoin window.
  const rejoinSavedRoom = useCallback((): Promise<string | null> => {
    const saved = readRoomSession(
      () => window.localStorage.getItem(ACTIVE_ROOM_KEY),
      undefined,
      { maxAgeMs: ROOM_SESSION_MAX_AGE_MS },
    );
    const restore = restoreSessionRef.current;
    setSavedRoom(null);
    if (!saved || !restore) return Promise.resolve('That table has closed.');
    return restore(saved);
  }, []);

  const sendAction = useCallback(
    async (action: MultiplayerAction) => {
      if (!state.room) return;
      const actionKey =
        action.type === 'play'
          ? `action:play:${action.cardId}`
          : `action:${action.type}`;
      if (pendingOps.current.has(actionKey)) return;
      pendingOps.current.add(actionKey);
      setState((prev) => (prev.error ? { ...prev, error: null } : prev));
      try {
        const revision = membershipRevision.current;
        const ack = await callAck<{ room: RoomSnapshot }>('game:action', {
          roomId: state.room.roomId,
          action,
        });
        if (discardStaleMembership(revision)) return;
        if (!ack.ok) {
          setState((prev) => ({ ...prev, error: ack.error }));
        }
      } finally {
        pendingOps.current.delete(actionKey);
      }
    },
    [callAck, discardStaleMembership, state.room],
  );

  const game = state.game;
  const localPlayerIndex = useMemo(() => {
    if (!game || !state.playerId) return 0;
    const idx = game.players.findIndex((p) => p.id === state.playerId);
    return idx >= 0 ? idx : 0;
  }, [game, state.playerId]);

  const currentPlayer = game?.players[game.currentPlayerIndex] ?? null;
  const localPlayer = game?.players[localPlayerIndex] ?? null;
  const isLocalTurn = !!game && game.currentPlayerIndex === localPlayerIndex;

  const resumeControl = useCallback(() => {
    void sendAction({ type: 'resumeControl' });
  }, [sendAction]);
  usePlayerActivity(
    state.connected &&
      !!state.playerId &&
      !!game?.autoPlayPlayerIds?.includes(state.playerId),
    resumeControl,
  );

  const playableCardIds = useMemo(
    () =>
      new Set(
        game && localPlayer
          ? getPlayableCards(localPlayer.hand, game, localPlayerIndex).map(
              (c) => c.id,
            )
          : [],
      ),
    [game, localPlayer, localPlayerIndex],
  );

  const canPass =
    isLocalTurn &&
    state.drawnThisTurn &&
    !game?.pendingRoulette &&
    (game?.pendingDraw ?? 0) === 0 &&
    playableCardIds.size > 0 &&
    !game?.rules.drawUntilPlayable;
  const pendingColorChoice = state.room?.pendingColorChoice ?? null;
  const pendingWild = useMemo(() => {
    if (game?.pendingRoulette?.playerId === state.playerId)
      return game?.discardPile.at(-1) ?? null;
    if (!pendingColorChoice || !game || !state.playerId) return null;
    if (pendingColorChoice.playerId !== state.playerId) return null;
    const localSeat = game.players.findIndex(
      (player) => player.id === state.playerId,
    );
    if (localSeat < 0) return null;
    return (
      game.players[localSeat].hand.find(
        (card) => card.id === pendingColorChoice.cardId,
      ) ?? null
    );
  }, [pendingColorChoice, game, state.playerId]);

  const wildPickerPlayerName = useMemo(() => {
    if (!pendingColorChoice || !state.room) return null;
    return (
      state.room.players.find(
        (player) => player.playerId === pendingColorChoice.playerId,
      )?.name ?? null
    );
  }, [pendingColorChoice, state.room]);
  const hasPendingStackOption = !!(
    game &&
    localPlayer &&
    isLocalTurn &&
    game.pendingDraw > 0 &&
    playableCardIds.size > 0
  );

  useEffect(() => {
    if (!state.connected || !state.room || !state.game || !state.error) return;
    const timer = window.setTimeout(() => {
      setState((prev) => (prev.error ? { ...prev, error: null } : prev));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [state.connected, state.room, state.game, state.error]);

  useEffect(() => {
    if (!state.connected || !game || !localPlayer || !isLocalTurn) return;
    if (game.autoPlayPlayerIds?.includes(localPlayer.id)) return;
    if (!state.drawnThisTurn) return;
    if ((game.pendingDraw ?? 0) > 0) return;
    if (playableCardIds.size > 0) return;

    const timer = window.setTimeout(() => {
      autoPassTimerRef.current = null;
      void sendAction({ type: 'pass' });
    }, AUTO_PASS_AFTER_DRAW_MS);
    autoPassTimerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (autoPassTimerRef.current === timer) autoPassTimerRef.current = null;
    };
  }, [
    state.connected,
    state.drawnThisTurn,
    game,
    localPlayer,
    isLocalTurn,
    playableCardIds,
    sendAction,
  ]);

  const selectCard = useCallback(
    (card: Card, options: PlayOptions = {}) => {
      if (!game) return;
      if (autoPassTimerRef.current !== null) {
        window.clearTimeout(autoPassTimerRef.current);
        autoPassTimerRef.current = null;
      }
      if (
        card.color === 'wild' &&
        game.rules.gameMode !== 'all_wild' &&
        card.value !== 'wildColorRoulette'
      ) {
        pendingWildPlay.current = { cardId: card.id, options: { ...options } };
        void sendAction({ type: 'prepareWild', cardId: card.id });
        return;
      }
      void sendAction({ type: 'play', cardId: card.id, ...options });
    },
    [game, sendAction],
  );

  const confirmWildColor = useCallback(
    (color: CardColor) => {
      if (game?.pendingRoulette) {
        void sendAction({ type: 'chooseRouletteColor', color });
        return;
      }
      if (!pendingWild) return;
      void sendAction({
        type: 'play',
        cardId: pendingWild.id,
        chosenColor: color,
        ...(pendingWildPlay.current?.cardId === pendingWild.id
          ? pendingWildPlay.current.options
          : {}),
      });
    },
    [pendingWild, game, sendAction],
  );

  const cancelWild = useCallback(() => {
    pendingWildPlay.current = null;
    void sendAction({ type: 'cancelWildChoice' });
  }, [sendAction]);

  const drawCard = useCallback(() => {
    void sendAction({ type: 'draw' });
  }, [sendAction]);

  const challengeWild4 = useCallback(() => {
    if (!game || !canChallengeWild4(game, localPlayerIndex)) return;
    void sendAction({ type: 'challengeWild4' });
  }, [game, localPlayerIndex, sendAction]);

  const pass = useCallback(() => {
    if (
      !isLocalTurn ||
      !state.drawnThisTurn ||
      !game ||
      game.pendingDraw > 0 ||
      game.pendingRoulette
    )
      return;
    if (autoPassTimerRef.current !== null) {
      window.clearTimeout(autoPassTimerRef.current);
      autoPassTimerRef.current = null;
    }
    void sendAction({ type: 'pass' });
  }, [game, isLocalTurn, sendAction, state.drawnThisTurn]);

  const sayUno = useCallback(() => {
    void sendAction({ type: 'sayUno' });
  }, [sendAction]);

  const callOut = useCallback(
    (_callerIndex: number, targetIndex: number) => {
      if (!game) return;
      const target = game.players[targetIndex];
      if (!target) return;
      void sendAction({ type: 'callOut', targetPlayerId: target.id });
    },
    [game, sendAction],
  );

  const retryConnection = useCallback(() => {
    retryConnectionRef.current?.();
  }, []);

  const toggleEmotesMuted = useCallback(() => {
    const nextMuted = !emotesMuted;
    setEmotesMuted(nextMuted);
    if (nextMuted) {
      for (const timer of emoteTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      emoteTimersRef.current.clear();
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
        burstTimerRef.current = null;
      }
      setActiveEmotes({});
      setLatestBurst(null);
    }
  }, [emotesMuted]);

  const sendEmote = useCallback(
    async (emote: QuickEmoteId): Promise<boolean> => {
      if (!state.room) return false;
      const ack = await callAck<{ sentAt: number }>('room:emote', {
        roomId: state.room.roomId,
        emote,
      });
      if (!ack.ok) {
        toast.error(ack.error);
        return false;
      }
      return true;
    },
    [callAck, state.room],
  );

  const resetGame = useCallback(() => {
    void (async () => {
      await leaveRoom();
    })();
  }, [leaveRoom]);

  return {
    game,
    localPlayerIndex,
    pendingWild,
    wildPickerPlayerName,
    drawnThisTurn: state.drawnThisTurn,
    botThinking: false,
    log: state.log,
    currentPlayer,
    localPlayer,
    isLocalTurn,
    playableCardIds,
    canPass,
    hasPendingStackOption,
    canChallenge:
      !!game && !!localPlayer && !localPlayer.isBot
        ? canChallengeWild4(game, localPlayerIndex)
        : false,
    isAway: !!(
      game &&
      localPlayer &&
      game.autoPlayPlayerIds?.includes(localPlayer.id)
    ),
    selectCard,
    confirmWildColor,
    cancelWild,
    challengeWild4,
    resumeControl,
    drawCard,
    pass,
    sayUno,
    callOut,
    resetGame,
    connected: state.connected,
    serverStatus: state.serverStatus,
    wakeAttempt: state.wakeAttempt,
    retryConnection,
    activeEmotes,
    latestBurst,
    emotesMuted,
    toggleEmotesMuted,
    sendEmote,
    room: state.room,
    playerId: state.playerId,
    error: state.error,
    clearError,
    savedRoom,
    rejoinSavedRoom,
    friendCode,
    social,
    sendFriendRequest,
    respondToFriendRequest,
    removeFriend,
    incomingInvites: state.incomingInvites,
    outgoingInvites: state.outgoingInvites,
    createRoom,
    updateRoomRules,
    joinRoom,
    startOnlineGame,
    kickPlayer,
    addBotToRoom,
    toggleReady,
    returnToLobby,
    sendFriendInvite,
    acceptFriendInvite,
    declineFriendInvite,
    leaveRoom,
  };
}

// Offline Wi-Fi / hotspot multiplayer hook powered by the native LocalLan plugin.
// Exposes the same table contract as useUnoOnlineGame so GameBoard works unchanged.
'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { toast } from 'sonner';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import type { Card, CardColor } from '../types/card';
import type { GameState } from '../types/game';
import type { GameRules } from '../types/rules';
import type {
  MultiplayerAction,
  QuickEmoteId,
  RoomEmoteEvent,
  RoomSnapshot,
} from '../types/multiplayer';
import type { PlayOptions } from '../lib/gameActions';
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
import { describeGameAction } from '../lib/gameActivity';
import { getPlayerAvatar } from '../lib/playerAvatars';
import { getPlayerName } from '../lib/playerNames';
import { canChallengeWild4, getPlayableCards } from '../lib/gameRules';
import { toPresentationGame } from '../lib/gameView';
import { BOT_TURN_MS, FORCED_DRAW_DELAY_MS } from '../lib/turnFlow';
import { getLocalLanPlugin, isLocalLanSupported } from '../lib/localLanBridge';
import {
  LOCAL_LAN_DEFAULT_PORT,
  formatLocalLanJoinUrl,
  parseLocalLanClientMessage,
  parseLocalLanJoinTarget,
  parseLocalLanServerMessage,
  type LocalLanHostInfo,
  type LocalLanPeer,
  type LocalLanServerMessage,
} from '../lib/localLanProtocol';
import {
  addBotToLocalLanRoom,
  applyLocalLanAction,
  createLocalEmoteEvent,
  createLocalLanRoom,
  disconnectLocalLanClient,
  joinLocalLanRoom,
  kickLocalLanPlayer,
  leaveLocalLanRoom,
  returnLocalLanToLobby,
  shouldScheduleLocalBotStep,
  startLocalLanGame,
  stepLocalLanBot,
  tickLocalLanTurnDeadline,
  toLocalRoomSnapshot,
  toggleLocalLanReady,
  updateLocalLanRules,
  type LocalLanRoomState,
} from '../lib/localLanHost';
import type { SeatEmote } from './useUnoOnlineGame';

const LAN_DEVICE_ID_KEY = 'uno.lan.deviceId';
const AUTO_PASS_AFTER_DRAW_MS = 650;
const ACK_TIMEOUT_MS = 5000;

function getOrCreateLanDeviceId(): string {
  if (typeof window === 'undefined') return 'lan-server';
  try {
    const existing = window.localStorage.getItem(LAN_DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `lan-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(LAN_DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return `lan-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function makeRequestId(): string {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export type LocalLanRole = 'idle' | 'host' | 'client';

interface PendingAck {
  resolve: (msg: Extract<LocalLanServerMessage, { type: 'lan:ack' }>) => void;
  timer: number;
}

export function useUnoLocalLanGame() {
  const supported = useMemo(() => isLocalLanSupported(), []);
  const plugin = useMemo(() => getLocalLanPlugin(), []);
  const [deviceId] = useState<string>(getOrCreateLanDeviceId);

  const hostRoomRef = useRef<LocalLanRoomState | null>(null);
  const roleRef = useRef<LocalLanRole>('idle');
  const roomRef = useRef<RoomSnapshot | null>(null);
  const reconnectTokenRef = useRef<string | undefined>(undefined);
  const pendingWildPlay = useRef<{
    cardId: string;
    options: PlayOptions;
  } | null>(null);
  const pendingAcksRef = useRef<Map<string, PendingAck>>(new Map());
  const botTimerRef = useRef<number | null>(null);
  const deadlineTimerRef = useRef<number | null>(null);
  const autoPassTimerRef = useRef<number | null>(null);
  const emoteTimersRef = useRef<Map<string, number>>(new Map());

  const emotesMuted = useSyncExternalStore(
    subscribeEmotesMuted,
    getEmotesMuted,
    getServerEmotesMuted,
  );
  const emotesMutedRef = useRef(emotesMuted);
  useEffect(() => {
    emotesMutedRef.current = emotesMuted;
  }, [emotesMuted]);

  const [role, setRole] = useState<LocalLanRole>('idle');
  const [hostInfo, setHostInfo] = useState<LocalLanHostInfo | null>(null);
  const [discoveredPeers, setDiscoveredPeers] = useState<LocalLanPeer[]>([]);
  const [discovering, setDiscovering] = useState(false);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawnThisTurn, setDrawnThisTurn] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [activeEmotes, setActiveEmotes] = useState<Record<string, SeatEmote>>(
    {},
  );
  const [latestBurst, setLatestBurst] = useState<BurstEvent | null>(null);
  const burstTimerRef = useRef<number | null>(null);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  const showEmote = useCallback((event: RoomEmoteEvent) => {
    if (emotesMutedRef.current) return;
    const meta = getQuickEmoteMeta(event.emote);
    const key = `${event.playerId}-${event.sentAt}`;
    const seatEmote: SeatEmote = {
      id: key,
      emote: event.emote,
      label: getQuickEmoteLabel(event.emote),
      playerName: event.playerName,
    };
    playReactionFeedback(event.emote);
    setActiveEmotes((prev) => ({ ...prev, [event.playerId]: seatEmote }));
    const existingTimer = emoteTimersRef.current.get(event.playerId);
    if (existingTimer) window.clearTimeout(existingTimer);
    const timer = window.setTimeout(() => {
      emoteTimersRef.current.delete(event.playerId);
      setActiveEmotes((prev) => {
        if (!prev[event.playerId]) return prev;
        const next = { ...prev };
        delete next[event.playerId];
        return next;
      });
    }, meta.durationMs + 400);
    emoteTimersRef.current.set(event.playerId, timer);

    if (isHypeEmote(event.emote)) {
      if (burstTimerRef.current !== null) {
        window.clearTimeout(burstTimerRef.current);
      }
      setLatestBurst({
        id: key,
        emote: event.emote,
        playerName: event.playerName,
      });
      burstTimerRef.current = window.setTimeout(() => {
        burstTimerRef.current = null;
        setLatestBurst((current) => (current?.id === key ? null : current));
      }, meta.durationMs);
    }
  }, []);

  const appendLogFromSnapshot = useCallback((nextRoom: RoomSnapshot) => {
    const nextGame = nextRoom.game;
    if (!nextGame?.lastAction) return;
    const presentation = toPresentationGame(nextGame);
    if (!presentation) return;
    const description = describeGameAction(presentation);
    if (!description) return;
    setLog((prev) =>
      prev[prev.length - 1] === description
        ? prev
        : [...prev.slice(-19), description],
    );
  }, []);

  const clearTimers = useCallback(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (deadlineTimerRef.current !== null) {
      window.clearTimeout(deadlineTimerRef.current);
      deadlineTimerRef.current = null;
    }
    if (autoPassTimerRef.current !== null) {
      window.clearTimeout(autoPassTimerRef.current);
      autoPassTimerRef.current = null;
    }
  }, []);

  const rejectAllPendingAcks = useCallback((reason: string) => {
    for (const [id, pending] of pendingAcksRef.current.entries()) {
      window.clearTimeout(pending.timer);
      pending.resolve({
        type: 'lan:ack',
        requestId: id,
        ok: false,
        error: reason,
      });
    }
    pendingAcksRef.current.clear();
  }, []);

  // Forward declarations via ref for mutual scheduling inside callbacks.
  const publishHostRoomRef = useRef<(nextRoom: LocalLanRoomState) => void>(
    () => {},
  );

  const scheduleHostAutomation = useCallback((nextRoom: LocalLanRoomState) => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (deadlineTimerRef.current !== null) {
      window.clearTimeout(deadlineTimerRef.current);
      deadlineTimerRef.current = null;
    }
    if (!nextRoom.game || nextRoom.game.winnerId) return;

    if (shouldScheduleLocalBotStep(nextRoom)) {
      const delay =
        nextRoom.game.pendingDraw > 0 ? FORCED_DRAW_DELAY_MS : BOT_TURN_MS;
      botTimerRef.current = window.setTimeout(() => {
        botTimerRef.current = null;
        const current = hostRoomRef.current;
        if (!current || roleRef.current !== 'host') return;
        const stepped = stepLocalLanBot(current, Date.now());
        if (stepped !== current) {
          publishHostRoomRef.current(stepped);
        }
      }, delay);
    }

    const deadline = nextRoom.game.turnDeadlineAt;
    if (typeof deadline === 'number') {
      const wait = Math.max(250, deadline - Date.now() + 80);
      deadlineTimerRef.current = window.setTimeout(() => {
        deadlineTimerRef.current = null;
        const current = hostRoomRef.current;
        if (!current || roleRef.current !== 'host') return;
        const expired = tickLocalLanTurnDeadline(current, Date.now());
        if (expired !== current) {
          publishHostRoomRef.current(expired);
        }
      }, wait);
    }
  }, []);

  const publishHostRoom = useCallback(
    (nextRoom: LocalLanRoomState) => {
      hostRoomRef.current = nextRoom;
      const hostSnap = toLocalRoomSnapshot(nextRoom, nextRoom.hostPlayerId);
      setRoom(hostSnap);
      setDrawnThisTurn(Boolean(hostSnap.game?.drawnThisTurn));
      appendLogFromSnapshot(hostSnap);

      if (plugin) {
        for (const seat of nextRoom.players) {
          if (!seat.clientId || seat.clientId === 'LOCAL_HOST' || seat.isBot) {
            continue;
          }
          const view = toLocalRoomSnapshot(nextRoom, seat.playerId);
          const payload: LocalLanServerMessage = {
            type: 'lan:room',
            room: view,
          };
          void plugin
            .sendToClient({
              clientId: seat.clientId,
              message: JSON.stringify(payload),
            })
            .catch(() => {});
        }
      }
      scheduleHostAutomation(nextRoom);
    },
    [appendLogFromSnapshot, plugin, scheduleHostAutomation],
  );

  useEffect(() => {
    publishHostRoomRef.current = publishHostRoom;
  }, [publishHostRoom]);

  const sendToPeer = useCallback(
    (clientId: string, msg: LocalLanServerMessage) => {
      if (!plugin) return;
      void plugin
        .sendToClient({ clientId, message: JSON.stringify(msg) })
        .catch(() => {});
    },
    [plugin],
  );

  const handlePeerMessage = useCallback(
    (clientId: string, raw: string) => {
      const current = hostRoomRef.current;
      if (!current || roleRef.current !== 'host') return;
      const msg = parseLocalLanClientMessage(raw);
      if (!msg) return;

      if (msg.type === 'lan:ping') {
        sendToPeer(clientId, { type: 'lan:pong', sentAt: msg.sentAt });
        return;
      }

      const seat = current.players.find((p) => p.clientId === clientId);
      try {
        switch (msg.type) {
          case 'lan:join': {
            const joined = joinLocalLanRoom(current, {
              clientId,
              playerName: msg.playerName,
              deviceId: msg.deviceId,
              avatarId: msg.avatarId,
              roomId: msg.roomId,
              reconnectToken: msg.reconnectToken,
            });
            sendToPeer(clientId, {
              type: 'lan:ack',
              requestId: msg.requestId,
              ok: true,
              data: {
                playerId: joined.playerId,
                reconnectToken: joined.reconnectToken,
                roomId: joined.room.roomId,
              },
            });
            publishHostRoom(joined.room);
            return;
          }
          case 'lan:action': {
            if (!seat) throw new Error('Join the table first.');
            const next = applyLocalLanAction(
              current,
              seat.playerId,
              msg.action,
              Date.now(),
            );
            sendToPeer(clientId, {
              type: 'lan:ack',
              requestId: msg.requestId,
              ok: true,
            });
            publishHostRoom(next);
            return;
          }
          case 'lan:ready': {
            if (!seat) throw new Error('Join the table first.');
            const next = toggleLocalLanReady(current, seat.playerId);
            sendToPeer(clientId, {
              type: 'lan:ack',
              requestId: msg.requestId,
              ok: true,
            });
            publishHostRoom(next);
            return;
          }
          case 'lan:emote': {
            if (!seat) throw new Error('Join the table first.');
            const event = createLocalEmoteEvent(
              current,
              seat.playerId,
              msg.emote,
              Date.now(),
            );
            sendToPeer(clientId, {
              type: 'lan:ack',
              requestId: msg.requestId,
              ok: true,
            });
            showEmote(event);
            const broadcastMsg: LocalLanServerMessage = {
              type: 'lan:emote',
              event,
            };
            void plugin
              ?.broadcast({ message: JSON.stringify(broadcastMsg) })
              .catch(() => {});
            return;
          }
          case 'lan:leave': {
            if (seat) {
              const next = leaveLocalLanRoom(current, seat.playerId);
              publishHostRoom(next);
            }
            sendToPeer(clientId, {
              type: 'lan:ack',
              requestId: msg.requestId,
              ok: true,
            });
            return;
          }
        }
      } catch (err) {
        sendToPeer(clientId, {
          type: 'lan:ack',
          requestId: msg.requestId,
          ok: false,
          error:
            err instanceof Error ? err.message : 'Could not apply local move.',
        });
      }
    },
    [plugin, publishHostRoom, sendToPeer, showEmote],
  );

  // Subscribe to native plugin events once.
  useEffect(() => {
    if (!plugin) return;
    let disposed = false;
    const handles: PluginListenerHandle[] = [];

    const register = async () => {
      const subs = await Promise.all([
        plugin.addListener('peerDisconnected', ({ clientId }) => {
          const current = hostRoomRef.current;
          if (!current || roleRef.current !== 'host') return;
          const next = disconnectLocalLanClient(current, clientId);
          if (next !== current) publishHostRoomRef.current(next);
        }),
        plugin.addListener('peerMessage', ({ clientId, message }) => {
          handlePeerMessage(clientId, message);
        }),
        plugin.addListener('peerFound', (peer) => {
          setDiscoveredPeers((prev) => {
            const filtered = prev.filter((item) => item.id !== peer.id);
            return [...filtered, peer].sort((a, b) =>
              a.name.localeCompare(b.name),
            );
          });
        }),
        plugin.addListener('peerLost', ({ id }) => {
          setDiscoveredPeers((prev) => prev.filter((item) => item.id !== id));
        }),
        plugin.addListener('clientMessage', ({ message }) => {
          const parsed = parseLocalLanServerMessage(message);
          if (!parsed) return;
          if (parsed.type === 'lan:ack') {
            const pending = pendingAcksRef.current.get(parsed.requestId);
            if (pending) {
              window.clearTimeout(pending.timer);
              pendingAcksRef.current.delete(parsed.requestId);
              pending.resolve(parsed);
            }
            return;
          }
          if (parsed.type === 'lan:room') {
            setRoom(parsed.room);
            setDrawnThisTurn(Boolean(parsed.room.game?.drawnThisTurn));
            appendLogFromSnapshot(parsed.room);
            setError(null);
            return;
          }
          if (parsed.type === 'lan:emote') {
            showEmote(parsed.event);
            return;
          }
          if (parsed.type === 'lan:kicked') {
            toast.error(parsed.reason || 'Removed from local table.');
            rejectAllPendingAcks('Removed from local table.');
            setConnected(false);
            setRoom(null);
            setPlayerId(null);
            setRole('idle');
            setError(parsed.reason || 'Removed from local table.');
            return;
          }
          if (parsed.type === 'lan:closed') {
            toast.error(parsed.reason || 'The host closed the local table.');
            rejectAllPendingAcks(parsed.reason || 'Host closed the table.');
            setConnected(false);
            setRoom(null);
            setPlayerId(null);
            setRole('idle');
            setError(parsed.reason || 'The host closed the local table.');
          }
        }),
        plugin.addListener('clientDisconnected', ({ reason }) => {
          if (roleRef.current !== 'client') return;
          rejectAllPendingAcks(reason || 'Disconnected from local table.');
          setConnected(false);
          setError(reason || 'Lost connection to the host phone.');
        }),
        plugin.addListener('clientError', ({ message }) => {
          if (roleRef.current !== 'client') return;
          setError(message);
        }),
      ]);
      if (disposed) {
        subs.forEach((h) => void h.remove());
      } else {
        handles.push(...subs);
      }
    };

    void register();

    return () => {
      disposed = true;
      handles.forEach((h) => void h.remove());
    };
  }, [
    appendLogFromSnapshot,
    handlePeerMessage,
    plugin,
    rejectAllPendingAcks,
    showEmote,
  ]);

  // Keep the host screen awake so mobile OS power saving does not drop the hotspot mid-round.
  useEffect(() => {
    if (!plugin) return;
    void plugin.setKeepAwake({ enabled: role === 'host' }).catch(() => {});
    return () => {
      if (role === 'host') {
        void plugin.setKeepAwake({ enabled: false }).catch(() => {});
      }
    };
  }, [plugin, role]);

  // Clean up sockets and timers on full unmount.
  useEffect(() => {
    const emoteTimers = emoteTimersRef.current;
    return () => {
      clearTimers();
      for (const timer of emoteTimers.values()) {
        window.clearTimeout(timer);
      }
      emoteTimers.clear();
      if (plugin) {
        void plugin.stopDiscovery().catch(() => {});
        if (roleRef.current === 'host') {
          void plugin.stopHost().catch(() => {});
        } else if (roleRef.current === 'client') {
          void plugin.disconnectClientSocket().catch(() => {});
        }
      }
    };
  }, [clearTimers, plugin]);

  const sendClientRequest = useCallback(
    async (
      payload: Record<string, unknown>,
    ): Promise<Extract<LocalLanServerMessage, { type: 'lan:ack' }>> => {
      const requestId = makeRequestId();
      if (!plugin) {
        return {
          type: 'lan:ack',
          requestId,
          ok: false,
          error:
            'Offline hotspot play is only available in the UNO mobile app.',
        };
      }
      return new Promise((resolve) => {
        const timer = window.setTimeout(() => {
          pendingAcksRef.current.delete(requestId);
          resolve({
            type: 'lan:ack',
            requestId,
            ok: false,
            error: 'Host phone did not respond. Check Wi-Fi / hotspot.',
          });
        }, ACK_TIMEOUT_MS);
        pendingAcksRef.current.set(requestId, { resolve, timer });
        void plugin
          .sendFromClient({
            message: JSON.stringify({ ...payload, requestId }),
          })
          .catch((err: unknown) => {
            const pending = pendingAcksRef.current.get(requestId);
            if (!pending) return;
            window.clearTimeout(pending.timer);
            pendingAcksRef.current.delete(requestId);
            pending.resolve({
              type: 'lan:ack',
              requestId,
              ok: false,
              error:
                err instanceof Error
                  ? err.message
                  : 'Lost connection to the host phone.',
            });
          });
      });
    },
    [plugin],
  );

  // ── Discovery Controls ──────────────────────────────────────────────────────

  const startDiscovery = useCallback(async () => {
    if (!plugin) return;
    setDiscovering(true);
    try {
      await plugin.startDiscovery();
    } catch {
      // Discovery is optional; manual IP and QR always work.
    }
  }, [plugin]);

  const stopDiscovery = useCallback(async () => {
    setDiscovering(false);
    if (!plugin) return;
    try {
      await plugin.stopDiscovery();
    } catch {}
  }, [plugin]);

  // ── Host / Join / Leave ─────────────────────────────────────────────────────

  const hostTable = useCallback(
    async (rules?: Partial<GameRules>): Promise<boolean> => {
      if (!plugin) {
        setError(
          'Offline hotspot play is only available in the UNO mobile app.',
        );
        return false;
      }
      setBusy(true);
      setError(null);
      try {
        await plugin.stopDiscovery().catch(() => {});
        setDiscovering(false);
        const name = getPlayerName();
        const freshRoom = createLocalLanRoom({
          hostName: name,
          hostDeviceId: deviceId || 'host-device',
          hostAvatarId: getPlayerAvatar(),
          rules,
        });
        const started = await plugin.startHost({
          port: LOCAL_LAN_DEFAULT_PORT,
          roomName: name,
          roomId: freshRoom.roomId,
        });
        const info: LocalLanHostInfo = {
          host: started.host,
          port: started.port,
          roomId: freshRoom.roomId,
          addresses: started.addresses,
          joinUrl: formatLocalLanJoinUrl(
            started.host,
            started.port,
            freshRoom.roomId,
          ),
        };
        setHostInfo(info);
        setRole('host');
        roleRef.current = 'host';
        setPlayerId(freshRoom.hostPlayerId);
        setConnected(true);
        setLog([]);
        publishHostRoom(freshRoom);
        return true;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Could not start the local hotspot table.';
        setError(message);
        toast.error(message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [deviceId, plugin, publishHostRoom],
  );

  const joinTable = useCallback(
    async (addressOrTarget: string): Promise<boolean> => {
      if (!plugin) {
        setError(
          'Offline hotspot play is only available in the UNO mobile app.',
        );
        return false;
      }
      const target = parseLocalLanJoinTarget(addressOrTarget);
      if (!target) {
        setError('Enter a valid host address like 192.168.43.1:8787.');
        return false;
      }
      setBusy(true);
      setError(null);
      try {
        await plugin.stopDiscovery().catch(() => {});
        setDiscovering(false);
        await plugin.connectClient({ host: target.host, port: target.port });
        setRole('client');
        roleRef.current = 'client';
        setConnected(true);

        const ack = await sendClientRequest({
          type: 'lan:join',
          roomId: target.roomId,
          playerName: getPlayerName(),
          deviceId: deviceId || 'lan-guest',
          avatarId: getPlayerAvatar(),
          reconnectToken: reconnectTokenRef.current,
        });
        if (!ack.ok) {
          await plugin.disconnectClientSocket().catch(() => {});
          setRole('idle');
          roleRef.current = 'idle';
          setConnected(false);
          setError(ack.error);
          toast.error(ack.error);
          return false;
        }
        const assignedPlayerId =
          typeof ack.data?.playerId === 'string' ? ack.data.playerId : null;
        if (typeof ack.data?.reconnectToken === 'string') {
          reconnectTokenRef.current = ack.data.reconnectToken;
        }
        setPlayerId(assignedPlayerId);
        setLog([]);
        return true;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Could not reach that local table. Make sure both phones are on the same hotspot or Wi-Fi.';
        setRole('idle');
        roleRef.current = 'idle';
        setConnected(false);
        setError(message);
        toast.error(message);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [deviceId, plugin, sendClientRequest],
  );

  // Support opening a camera-scanned `uno-lan://ip:port/ROOM` link directly.
  const joinTableRef = useRef<(addressOrTarget: string) => Promise<boolean>>(
    async () => false,
  );
  useEffect(() => {
    if (!supported) return;
    let disposed = false;
    const handleUrl = (url: string | undefined) => {
      if (!url || !url.toLowerCase().startsWith('uno-lan://')) return;
      if (roleRef.current !== 'idle') return;
      void joinTableRef.current(url);
    };
    void App.getLaunchUrl()
      .then((launch) => {
        if (!disposed) handleUrl(launch?.url);
      })
      .catch(() => {});
    let removeUrlListener: (() => Promise<void>) | undefined;
    void App.addListener('appUrlOpen', ({ url }) => {
      handleUrl(url);
    }).then((handle) => {
      if (disposed) void handle.remove();
      else removeUrlListener = () => handle.remove();
    });
    return () => {
      disposed = true;
      void removeUrlListener?.();
    };
  }, [supported]);

  const leaveRoom = useCallback(async (): Promise<boolean> => {
    clearTimers();
    pendingWildPlay.current = null;
    if (roleRef.current === 'host') {
      const closed: LocalLanServerMessage = {
        type: 'lan:closed',
        reason: 'The host closed the local table.',
      };
      void plugin
        ?.broadcast({ message: JSON.stringify(closed) })
        .catch(() => {});
      await plugin?.stopHost().catch(() => {});
      hostRoomRef.current = null;
      setHostInfo(null);
    } else if (roleRef.current === 'client') {
      if (roomRef.current) {
        await sendClientRequest({
          type: 'lan:leave',
          roomId: roomRef.current.roomId,
        }).catch(() => {});
      }
      rejectAllPendingAcks('Left local table.');
      await plugin?.disconnectClientSocket().catch(() => {});
      reconnectTokenRef.current = undefined;
    }
    setRole('idle');
    roleRef.current = 'idle';
    setRoom(null);
    setPlayerId(null);
    setConnected(false);
    setDrawnThisTurn(false);
    setLog([]);
    setActiveEmotes({});
    setError(null);
    return true;
  }, [clearTimers, plugin, rejectAllPendingAcks, sendClientRequest]);

  // ── Host Lobby Controls ─────────────────────────────────────────────────────

  const updateRoomRules = useCallback(
    async (rules: Partial<GameRules>): Promise<boolean> => {
      if (roleRef.current !== 'host' || !hostRoomRef.current) return false;
      try {
        const next = updateLocalLanRules(
          hostRoomRef.current,
          hostRoomRef.current.hostPlayerId,
          rules,
        );
        publishHostRoom(next);
        return true;
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Could not update rules.',
        );
        return false;
      }
    },
    [publishHostRoom],
  );

  const addBotToRoom = useCallback(async (): Promise<boolean> => {
    if (roleRef.current !== 'host' || !hostRoomRef.current) return false;
    try {
      const next = addBotToLocalLanRoom(
        hostRoomRef.current,
        hostRoomRef.current.hostPlayerId,
      );
      publishHostRoom(next);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not add bot.');
      return false;
    }
  }, [publishHostRoom]);

  const kickPlayer = useCallback(
    async (targetPlayerId: string): Promise<boolean> => {
      if (roleRef.current !== 'host' || !hostRoomRef.current) return false;
      try {
        const result = kickLocalLanPlayer(
          hostRoomRef.current,
          hostRoomRef.current.hostPlayerId,
          targetPlayerId,
        );
        if (result.kickedClientId) {
          sendToPeer(result.kickedClientId, {
            type: 'lan:kicked',
            roomId: result.room.roomId,
            reason: 'The host removed you from the local table.',
          });
          void plugin
            ?.disconnectClient({ clientId: result.kickedClientId })
            .catch(() => {});
        }
        publishHostRoom(result.room);
        return true;
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'Could not remove player.',
        );
        return false;
      }
    },
    [plugin, publishHostRoom, sendToPeer],
  );

  const startLocalTableGame = useCallback(
    async (overrideRules?: Partial<GameRules>): Promise<boolean> => {
      if (roleRef.current !== 'host' || !hostRoomRef.current) return false;
      try {
        const next = startLocalLanGame(
          hostRoomRef.current,
          hostRoomRef.current.hostPlayerId,
          overrideRules,
          Date.now(),
        );
        publishHostRoom(next);
        return true;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Could not deal the round.';
        setError(message);
        toast.error(message);
        return false;
      }
    },
    [publishHostRoom],
  );

  const toggleReady = useCallback(async (): Promise<boolean> => {
    if (!roomRef.current) return false;
    if (roleRef.current === 'host' && hostRoomRef.current) {
      publishHostRoom(
        toggleLocalLanReady(
          hostRoomRef.current,
          hostRoomRef.current.hostPlayerId,
        ),
      );
      return true;
    }
    const ack = await sendClientRequest({
      type: 'lan:ready',
      roomId: roomRef.current.roomId,
    });
    if (!ack.ok) toast.error(ack.error);
    return ack.ok;
  }, [publishHostRoom, sendClientRequest]);

  const returnToLobby = useCallback(async (): Promise<boolean> => {
    if (roleRef.current !== 'host' || !hostRoomRef.current) return false;
    try {
      clearTimers();
      publishHostRoom(
        returnLocalLanToLobby(
          hostRoomRef.current,
          hostRoomRef.current.hostPlayerId,
        ),
      );
      return true;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Could not return to lobby.',
      );
      return false;
    }
  }, [clearTimers, publishHostRoom]);

  // ── Game Actions ────────────────────────────────────────────────────────────

  const sendAction = useCallback(
    async (action: MultiplayerAction): Promise<boolean> => {
      if (roleRef.current === 'host' && hostRoomRef.current) {
        try {
          const next = applyLocalLanAction(
            hostRoomRef.current,
            hostRoomRef.current.hostPlayerId,
            action,
            Date.now(),
          );
          publishHostRoom(next);
          setError(null);
          return true;
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'That move is not allowed.';
          setError(message);
          return false;
        }
      }
      if (!roomRef.current) return false;
      const ack = await sendClientRequest({
        type: 'lan:action',
        roomId: roomRef.current.roomId,
        action,
      });
      if (!ack.ok) {
        setError(ack.error);
        return false;
      }
      return true;
    },
    [publishHostRoom, sendClientRequest],
  );

  // Derived table state (matches useUnoOnlineGame).
  const game: GameState | null = useMemo(
    () => toPresentationGame(room?.game ?? null),
    [room?.game],
  );

  const localPlayerIndex = useMemo(() => {
    if (!game || !playerId) return -1;
    return game.players.findIndex((p) => p.id === playerId);
  }, [game, playerId]);

  const currentPlayer = game ? game.players[game.currentPlayerIndex] : null;
  const localPlayer =
    game && localPlayerIndex >= 0 ? game.players[localPlayerIndex] : null;
  const isLocalTurn =
    Boolean(game) &&
    !game?.winnerId &&
    localPlayerIndex >= 0 &&
    game?.currentPlayerIndex === localPlayerIndex;

  const playableCardIds = useMemo(() => {
    if (!game || !localPlayer || game.winnerId) return new Set<string>();
    return new Set(
      getPlayableCards(localPlayer.hand, game, localPlayerIndex).map(
        (card) => card.id,
      ),
    );
  }, [game, localPlayer, localPlayerIndex]);

  const hasPendingStackOption = Boolean(
    game && game.pendingDraw > 0 && isLocalTurn && playableCardIds.size > 0,
  );
  const canPass = Boolean(
    game &&
    isLocalTurn &&
    drawnThisTurn &&
    game.pendingDraw === 0 &&
    !game.winnerId &&
    (!game.rules.drawUntilPlayable || playableCardIds.size === 0),
  );

  // Auto-pass when a player draws an unplayable card.
  useEffect(() => {
    if (autoPassTimerRef.current !== null) {
      window.clearTimeout(autoPassTimerRef.current);
      autoPassTimerRef.current = null;
    }
    if (canPass && playableCardIds.size === 0) {
      autoPassTimerRef.current = window.setTimeout(() => {
        autoPassTimerRef.current = null;
        void sendAction({ type: 'pass' });
      }, AUTO_PASS_AFTER_DRAW_MS);
    }
  }, [canPass, playableCardIds.size, sendAction]);

  const pendingWild: Card | null = useMemo(() => {
    const choice = room?.pendingColorChoice;
    if (!choice || choice.playerId !== playerId || !choice.cardId) return null;
    return localPlayer?.hand.find((card) => card.id === choice.cardId) ?? null;
  }, [localPlayer?.hand, playerId, room?.pendingColorChoice]);

  const wildPickerPlayerName: string | null = useMemo(() => {
    const pickerId = room?.pendingColorChoice?.playerId;
    if (!pickerId || !game) return null;
    return game.players.find((p) => p.id === pickerId)?.name ?? null;
  }, [game, room?.pendingColorChoice?.playerId]);

  const selectCard = useCallback(
    (card: Card, options: PlayOptions = {}) => {
      if (!game || !localPlayer) return;
      if (card.color === 'wild') {
        pendingWildPlay.current = { cardId: card.id, options };
        void sendAction({ type: 'prepareWild', cardId: card.id });
        return;
      }
      void sendAction({
        type: 'play',
        cardId: card.id,
        secondCardId: options.secondCardId,
        declareUno: options.declareUno,
        targetPlayerId: options.targetPlayerId,
      });
    },
    [game, localPlayer, sendAction],
  );

  const confirmWildColor = useCallback(
    (color: CardColor) => {
      if (game?.pendingRoulette?.playerId === playerId) {
        void sendAction({ type: 'chooseRouletteColor', color });
        return;
      }
      const pending = pendingWildPlay.current;
      const cardId = pending?.cardId ?? room?.pendingColorChoice?.cardId;
      if (!cardId) return;
      pendingWildPlay.current = null;
      void sendAction({
        type: 'play',
        cardId,
        chosenColor: color,
        secondCardId: pending?.options.secondCardId,
        declareUno: pending?.options.declareUno,
        targetPlayerId: pending?.options.targetPlayerId,
      });
    },
    [
      game?.pendingRoulette?.playerId,
      playerId,
      room?.pendingColorChoice?.cardId,
      sendAction,
    ],
  );

  const cancelWild = useCallback(() => {
    pendingWildPlay.current = null;
    void sendAction({ type: 'cancelWildChoice' });
  }, [sendAction]);

  const challengeWild4 = useCallback(() => {
    void sendAction({ type: 'challengeWild4' });
  }, [sendAction]);

  const resumeControl = useCallback(() => {
    void sendAction({ type: 'resumeControl' });
  }, [sendAction]);

  const drawCard = useCallback(() => {
    void sendAction({ type: 'draw' });
  }, [sendAction]);

  const pass = useCallback(() => {
    void sendAction({ type: 'pass' });
  }, [sendAction]);

  const sayUno = useCallback(() => {
    void sendAction({ type: 'sayUno' });
  }, [sendAction]);

  const callOut = useCallback(
    (_callerIndex: number, targetIndex: number) => {
      const target = game?.players[targetIndex];
      if (!target) return;
      void sendAction({ type: 'callOut', targetPlayerId: target.id });
    },
    [game, sendAction],
  );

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
      if (!roomRef.current) return false;
      if (roleRef.current === 'host' && hostRoomRef.current) {
        const event = createLocalEmoteEvent(
          hostRoomRef.current,
          hostRoomRef.current.hostPlayerId,
          emote,
          Date.now(),
        );
        showEmote(event);
        const msg: LocalLanServerMessage = { type: 'lan:emote', event };
        void plugin
          ?.broadcast({ message: JSON.stringify(msg) })
          .catch(() => {});
        return true;
      }
      const ack = await sendClientRequest({
        type: 'lan:emote',
        roomId: roomRef.current.roomId,
        emote,
      });
      if (!ack.ok) {
        toast.error(ack.error);
        return false;
      }
      return true;
    },
    [plugin, sendClientRequest, showEmote],
  );

  const resetGame = useCallback(() => {
    void leaveRoom();
  }, [leaveRoom]);

  useEffect(() => {
    joinTableRef.current = joinTable;
  }, [joinTable]);

  const clearError = useCallback(() => setError(null), []);

  return {
    // GameApi contract shared with GameBoard
    game,
    localPlayerIndex,
    pendingWild,
    wildPickerPlayerName,
    drawnThisTurn,
    botThinking: false,
    log,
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
    connected,
    serverStatus: connected ? ('ready' as const) : ('idle' as const),
    activeEmotes,
    latestBurst,
    emotesMuted,
    toggleEmotesMuted,
    sendEmote,
    room,
    playerId,
    error,
    clearError,
    toggleReady,
    returnToLobby,
    // Local LAN specific
    supported,
    role,
    hostInfo,
    discoveredPeers,
    discovering,
    busy,
    startDiscovery,
    stopDiscovery,
    hostTable,
    joinTable,
    leaveRoom,
    updateRoomRules,
    addBotToRoom,
    kickPlayer,
    startLocalTableGame,
  };
}

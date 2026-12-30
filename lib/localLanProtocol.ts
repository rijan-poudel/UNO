// Shared wire protocol and join-link helpers for offline local Wi-Fi / hotspot games.
import type { GameRules } from '../types/rules';
import type {
  MultiplayerAction,
  QuickEmoteId,
  RoomEmoteEvent,
  RoomSnapshot,
} from '../types/multiplayer';
import { isRoomCode } from './roomCodes';
import { QUICK_EMOTES } from './emotes';

export const LOCAL_LAN_DEFAULT_PORT = 8787;
export const LOCAL_LAN_SERVICE_TYPE = '_uno-local._tcp.';
export const LOCAL_LAN_MAX_MESSAGE_BYTES = 128 * 1024;
export const LOCAL_LAN_MAX_PLAYERS = 10;

export interface LocalLanAddress {
  address: string;
  interfaceName: string;
  isHotspot: boolean;
}

export interface LocalLanHostInfo {
  host: string;
  port: number;
  roomId: string;
  addresses: LocalLanAddress[];
  joinUrl: string;
}

export interface LocalLanPeer {
  id: string;
  name: string;
  host: string;
  port: number;
  roomId?: string;
}

export interface LocalLanJoinTarget {
  host: string;
  port: number;
  roomId?: string;
}

/**
 * Messages sent from a joining phone (or host UI) to the host room engine.
 */
export type LocalLanClientMessage =
  | {
      type: 'lan:join';
      requestId: string;
      roomId?: string;
      playerName: string;
      deviceId: string;
      avatarId?: string;
      reconnectToken?: string;
    }
  | {
      type: 'lan:action';
      requestId: string;
      roomId: string;
      action: MultiplayerAction;
    }
  | {
      type: 'lan:ready';
      requestId: string;
      roomId: string;
    }
  | {
      type: 'lan:emote';
      requestId: string;
      roomId: string;
      emote: QuickEmoteId;
    }
  | {
      type: 'lan:leave';
      requestId: string;
      roomId: string;
    }
  | {
      type: 'lan:ping';
      sentAt: number;
    };

/**
 * Messages sent from the host phone back to a joining phone.
 */
export type LocalLanServerMessage =
  | {
      type: 'lan:ack';
      requestId: string;
      ok: true;
      data?: Record<string, unknown>;
    }
  | {
      type: 'lan:ack';
      requestId: string;
      ok: false;
      error: string;
    }
  | {
      type: 'lan:room';
      room: RoomSnapshot;
    }
  | {
      type: 'lan:emote';
      event: RoomEmoteEvent;
    }
  | {
      type: 'lan:kicked';
      roomId: string;
      reason: string;
    }
  | {
      type: 'lan:closed';
      reason: string;
    }
  | {
      type: 'lan:pong';
      sentAt: number;
    };

export const LOCAL_LAN_VALID_EMOTES = new Set<QuickEmoteId>(
  QUICK_EMOTES.map((item) => item.id),
);

export function sanitizeLanPlayerName(raw: unknown): string {
  const cleaned =
    typeof raw === 'string'
      ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim()
      : '';
  return cleaned.slice(0, 18) || 'Player';
}

export function sanitizeLanDeviceId(raw: unknown): string {
  const cleaned =
    typeof raw === 'string' ? raw.replace(/[^a-zA-Z0-9_-]/g, '').trim() : '';
  return cleaned.slice(0, 80);
}

export function sanitizeLanAvatarId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().slice(0, 64);
  return cleaned || undefined;
}

export function isValidLanHost(raw: string): boolean {
  const host = raw.trim();
  if (!host || host.length > 253) return false;
  // IPv4 address check (strict octets 0..255).
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    return ipv4.slice(1).every((part) => {
      const n = Number(part);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  // mDNS / local hostname.
  return /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(
    host,
  );
}

export function isValidLanPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

export function formatLocalLanJoinUrl(
  host: string,
  port: number,
  roomId: string,
): string {
  const cleanHost = host.trim();
  const cleanRoom = roomId.trim().toUpperCase();
  return `uno-lan://${cleanHost}:${port}/${cleanRoom}`;
}

/**
 * Parses a QR link (`uno-lan://192.168.43.1:8787/ABCD23`), a WebSocket URL
 * (`ws://192.168.43.1:8787`), or plain `192.168.43.1:8787` / `192.168.43.1`.
 */
export function parseLocalLanJoinTarget(
  raw: string,
): LocalLanJoinTarget | null {
  const input = raw.trim();
  if (!input) return null;

  let candidate = input;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    candidate = `uno-lan://${candidate}`;
  }

  try {
    const url = new URL(candidate);
    if (
      !['uno-lan:', 'ws:', 'wss:', 'http:', 'https:'].includes(url.protocol)
    ) {
      return null;
    }
    const host = url.hostname.trim();
    if (!isValidLanHost(host)) return null;
    const port = url.port ? Number(url.port) : LOCAL_LAN_DEFAULT_PORT;
    if (!isValidLanPort(port)) return null;
    const rawRoom = url.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
    const roomFromQuery = url.searchParams.get('room') ?? '';
    const normalizedRoom = (rawRoom || roomFromQuery)
      .trim()
      .toUpperCase()
      .replace(/[\s-]/g, '');
    return {
      host,
      port,
      ...(isRoomCode(normalizedRoom) ? { roomId: normalizedRoom } : {}),
    };
  } catch {
    return null;
  }
}

export function generateLocalRoomCode(
  randomBytes: (size: number) => Uint8Array,
): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export function parseLocalLanClientMessage(
  raw: string,
): LocalLanClientMessage | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  if (raw.length > LOCAL_LAN_MAX_MESSAGE_BYTES) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const msg = parsed as Record<string, unknown>;
    if (msg.type === 'lan:ping' && typeof msg.sentAt === 'number') {
      return { type: 'lan:ping', sentAt: msg.sentAt };
    }
    if (typeof msg.requestId !== 'string' || !msg.requestId.trim()) {
      return null;
    }
    const requestId = msg.requestId.slice(0, 80);

    switch (msg.type) {
      case 'lan:join': {
        const deviceId = sanitizeLanDeviceId(msg.deviceId);
        if (!deviceId) return null;
        return {
          type: 'lan:join',
          requestId,
          roomId:
            typeof msg.roomId === 'string'
              ? msg.roomId.trim().toUpperCase()
              : undefined,
          playerName: sanitizeLanPlayerName(msg.playerName),
          deviceId,
          avatarId: sanitizeLanAvatarId(msg.avatarId),
          reconnectToken:
            typeof msg.reconnectToken === 'string'
              ? msg.reconnectToken.trim().slice(0, 128)
              : undefined,
        };
      }
      case 'lan:action': {
        if (
          typeof msg.roomId !== 'string' ||
          !msg.action ||
          typeof msg.action !== 'object'
        ) {
          return null;
        }
        return {
          type: 'lan:action',
          requestId,
          roomId: msg.roomId.trim().toUpperCase(),
          action: msg.action as MultiplayerAction,
        };
      }
      case 'lan:ready': {
        if (typeof msg.roomId !== 'string') return null;
        return {
          type: 'lan:ready',
          requestId,
          roomId: msg.roomId.trim().toUpperCase(),
        };
      }
      case 'lan:emote': {
        if (
          typeof msg.roomId !== 'string' ||
          typeof msg.emote !== 'string' ||
          !LOCAL_LAN_VALID_EMOTES.has(msg.emote as QuickEmoteId)
        ) {
          return null;
        }
        return {
          type: 'lan:emote',
          requestId,
          roomId: msg.roomId.trim().toUpperCase(),
          emote: msg.emote as QuickEmoteId,
        };
      }
      case 'lan:leave': {
        if (typeof msg.roomId !== 'string') return null;
        return {
          type: 'lan:leave',
          requestId,
          roomId: msg.roomId.trim().toUpperCase(),
        };
      }
      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function parseLocalLanServerMessage(
  raw: string,
): LocalLanServerMessage | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    const msg = parsed as Record<string, unknown>;
    if (
      msg.type === 'lan:ack' &&
      typeof msg.requestId === 'string' &&
      typeof msg.ok === 'boolean'
    ) {
      return msg as LocalLanServerMessage;
    }
    if (msg.type === 'lan:room' && msg.room && typeof msg.room === 'object') {
      return msg as LocalLanServerMessage;
    }
    if (
      msg.type === 'lan:emote' &&
      msg.event &&
      typeof msg.event === 'object'
    ) {
      return msg as LocalLanServerMessage;
    }
    if (msg.type === 'lan:kicked' && typeof msg.roomId === 'string') {
      return msg as LocalLanServerMessage;
    }
    if (msg.type === 'lan:closed' && typeof msg.reason === 'string') {
      return msg as LocalLanServerMessage;
    }
    if (msg.type === 'lan:pong' && typeof msg.sentAt === 'number') {
      return msg as LocalLanServerMessage;
    }
    return null;
  } catch {
    return null;
  }
}

export interface LocalLanRuleUpdate {
  rules: Partial<GameRules>;
  profileId?: string;
}

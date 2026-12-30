// Public visitors need a reachable host; local addresses belong only to previews.
import { isRoomCode } from './roomCodes';

export const ONLINE_UNAVAILABLE_MESSAGE =
  'Online tables are unavailable right now. You can still play with bots.';

// Baked-in production socket for native app bundles (Capacitor). Can be overridden
// with NEXT_PUBLIC_SOCKET_URL at build time.
const DEFAULT_NATIVE_SOCKET_URL = 'https://uno-411x.onrender.com';

function isLocalHost(hostname: string): boolean {
  return (
    ['localhost', '[::1]', '0.0.0.0'].includes(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname)
  );
}

function isNativeRuntime(location: {
  protocol: string;
  hostname: string;
}): boolean {
  return (
    location.protocol === 'capacitor:' ||
    location.protocol === 'ionic:' ||
    location.protocol === 'file:' ||
    // Capacitor Android uses https://localhost by default in some configs,
    // but our production bundle serves from http://localhost.
    (location.hostname === 'localhost' &&
      typeof (globalThis as { Capacitor?: unknown }).Capacitor !== 'undefined')
  );
}

export function resolveSocketEndpoint(
  configured: string | undefined,
  location: { protocol: string; hostname: string; port: string },
  development = false,
): string | null {
  const nativeRuntime = isNativeRuntime(location);
  const localPreview =
    (development || isLocalHost(location.hostname)) && !nativeRuntime;
  const endpoint =
    configured?.trim() ||
    (nativeRuntime ? DEFAULT_NATIVE_SOCKET_URL : undefined);
  if (endpoint) {
    try {
      const url = new URL(endpoint);
      return ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) &&
        (location.protocol !== 'https:' ||
          ['https:', 'wss:'].includes(url.protocol)) &&
        (localPreview || nativeRuntime || !isLocalHost(url.hostname))
        ? url.toString()
        : null;
    } catch {
      return null;
    }
  }
  return localPreview
    ? `${location.protocol}//${location.hostname}:3001`
    : null;
}

export interface RoomSession {
  roomId: string;
  playerName?: string;
  reconnectToken?: string;
}

/** A closed tab or a crash can still be undone within this window. */
export const ROOM_SESSION_MAX_AGE_MS = 30 * 60_000;
/** A fresh page restores a session by itself only when it just dropped. */
export const ROOM_SESSION_AUTO_REJOIN_MS = 3 * 60_000;

/**
 * A live session survives blocked storage; null explicitly suppresses recovery
 * after leaving. `maxAgeMs` applies to a stored session by its `savedAt`.
 */
export function readRoomSession(
  readStored: () => string | null,
  current: RoomSession | null | undefined = undefined,
  options: { maxAgeMs?: number; now?: number } = {},
): RoomSession | null {
  if (current !== undefined) return current;
  try {
    const saved = JSON.parse(readStored() ?? 'null');
    if (!saved || typeof saved.roomId !== 'string' || !isRoomCode(saved.roomId))
      return null;
    if (options.maxAgeMs !== undefined) {
      const now = options.now ?? Date.now();
      if (
        typeof saved.savedAt !== 'number' ||
        saved.savedAt > now + 60_000 ||
        now - saved.savedAt > options.maxAgeMs
      )
        return null;
    }
    return {
      roomId: saved.roomId,
      ...(typeof saved.playerName === 'string'
        ? { playerName: saved.playerName.trim().slice(0, 18) }
        : {}),
      ...(typeof saved.reconnectToken === 'string' &&
      saved.reconnectToken.trim()
        ? { reconnectToken: saved.reconnectToken.trim().slice(0, 128) }
        : {}),
    };
  } catch {
    return null;
  }
}

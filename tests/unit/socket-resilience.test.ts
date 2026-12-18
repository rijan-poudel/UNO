import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SocketRateLimiter } from '../../server/rateLimiter';
import {
  RoomSnapshotStore,
  type PersistedRoom,
} from '../../server/roomSnapshotStore';
import {
  gameActionSchema,
  parseSocketPayload,
  roomCreateSchema,
  roomEmoteSchema,
  roomJoinSchema,
} from '../../server/socketSchemas';

describe('Socket payload Zod schemas', () => {
  it('normalizes room codes and trims player names safely', () => {
    const create = parseSocketPayload(roomCreateSchema, {
      playerName: '  Alice Wonderland Extra Long Name  ',
      deviceId: 'dev-123',
    });
    expect(create.playerName).toBe('Alice Wonderland E');

    const join = parseSocketPayload(roomJoinSchema, {
      roomId: ' abc123 ',
      playerName: 'Bob',
      deviceId: 'dev-456',
      reconnectToken: 'tok-999',
    });
    expect(join.roomId).toBe('ABC123');
    expect(join.reconnectToken).toBe('tok-999');
  });

  it('rejects malformed payloads with readable errors', () => {
    expect(() =>
      parseSocketPayload(roomCreateSchema, { playerName: '   ', deviceId: 'd' }),
    ).toThrow(/Player name/);
    expect(() =>
      parseSocketPayload(roomEmoteSchema, { roomId: 'ROOM1', emote: 'invalid' }),
    ).toThrow();
    expect(() =>
      parseSocketPayload(gameActionSchema, {
        roomId: 'ROOM1',
        action: { type: 'cheat' },
      }),
    ).toThrow();
  });
});

describe('SocketRateLimiter', () => {
  it('throttles bursts per socket & bucket cleanly without leaking across sockets', () => {
    const limiter = new SocketRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      expect(() => limiter.consume('sock-a', 'emote', 10_000)).not.toThrow();
    }
    expect(() => limiter.consume('sock-a', 'emote', 10_000)).toThrow(
      /Too many requests/,
    );
    expect(() => limiter.consume('sock-b', 'emote', 10_000)).not.toThrow();
    expect(() => limiter.consume('sock-a', 'emote', 20_000)).not.toThrow();
  });
});

describe('RoomSnapshotStore', () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists rooms atomically and marks reloaded human sockets disconnected', () => {
    const dir = mkdtempSync(join(tmpdir(), 'uno-snap-vitest-'));
    tempDirs.push(dir);
    const file = join(dir, 'rooms.json');
    const store = new RoomSnapshotStore(file);
    expect(store.enabled).toBe(true);

    const now = Date.now();
    const rooms: PersistedRoom[] = [
      {
        roomId: 'ROOM42',
        hostPlayerId: 'p-1',
        players: [
          {
            playerId: 'p-1',
            name: 'Alice',
            connected: true,
            socketId: 'sock-1',
            deviceId: 'dev-1',
            isBot: false,
            ready: false,
            reconnectToken: 'secret-token',
          },
        ],
        started: false,
        game: null,
        pendingColorChoice: null,
        lastActivityAt: now,
      },
      {
        roomId: 'STALE1',
        hostPlayerId: 'p-2',
        players: [],
        started: false,
        game: null,
        pendingColorChoice: null,
        lastActivityAt: now - 10_000_000,
      },
    ];

    store.flush(rooms);
    const loaded = store.load(3_600_000, now);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].roomId).toBe('ROOM42');
    expect(loaded[0].players[0].connected).toBe(false);
    expect(loaded[0].players[0].socketId).toBe('');
    expect(loaded[0].players[0].reconnectToken).toBe('secret-token');
  });
});

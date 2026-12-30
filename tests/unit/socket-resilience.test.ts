import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  isOriginAllowed,
  parseConfiguredOrigins,
} from "../../server/originPolicy";
import { SocketRateLimiter } from "../../server/rateLimiter";
import {
  RoomSnapshotStore,
  type PersistedRoom,
} from "../../server/roomSnapshotStore";
import {
  gameActionSchema,
  parseSocketPayload,
  roomCreateSchema,
  roomEmoteSchema,
  roomJoinSchema,
} from "../../server/socketSchemas";

describe("Socket payload Zod schemas", () => {
  it("normalizes room codes and trims player names safely", () => {
    const create = parseSocketPayload(roomCreateSchema, {
      playerName: "  Alice Wonderland Extra Long Name  ",
      deviceId: "dev-123",
    });
    expect(create.playerName).toBe("Alice Wonderland E");

    const join = parseSocketPayload(roomJoinSchema, {
      roomId: " abc123 ",
      playerName: "Bob",
      deviceId: "dev-456",
      reconnectToken: "tok-999",
    });
    expect(join.roomId).toBe("ABC123");
    expect(join.reconnectToken).toBe("tok-999");
  });

  it("rejects malformed payloads with readable errors", () => {
    expect(() =>
      parseSocketPayload(roomCreateSchema, {
        playerName: "   ",
        deviceId: "d",
      }),
    ).toThrow(/Player name/);
    expect(() =>
      parseSocketPayload(roomEmoteSchema, {
        roomId: "ROOM1",
        emote: "invalid",
      }),
    ).toThrow();
    expect(() =>
      parseSocketPayload(gameActionSchema, {
        roomId: "ROOM1",
        action: { type: "cheat" },
      }),
    ).toThrow();
  });
});

describe("SocketRateLimiter", () => {
  it("throttles bursts per socket & bucket cleanly without leaking across sockets", () => {
    const limiter = new SocketRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      expect(() => limiter.consume("sock-a", "emote", 10_000)).not.toThrow();
    }
    expect(() => limiter.consume("sock-a", "emote", 10_000)).toThrow(
      /Too many requests/,
    );
    expect(() => limiter.consume("sock-b", "emote", 10_000)).not.toThrow();
    expect(() => limiter.consume("sock-a", "emote", 20_000)).not.toThrow();
  });

  it("keeps a shared budget across reconnects and forgets expired hits", () => {
    const limiter = new SocketRateLimiter();
    for (let i = 0; i < 20; i += 1) {
      limiter.consumeShared("ip:203.0.113.9", "emote", 1_000);
    }
    // A new socket id is a fresh per-socket budget, but the peer's is spent.
    limiter.clearSocket("sock-a");
    expect(() =>
      limiter.consumeShared("ip:203.0.113.9", "emote", 1_000),
    ).toThrow(/Too many requests/);
    expect(() =>
      limiter.consumeShared("ip:198.51.100.4", "emote", 1_000),
    ).not.toThrow();
    expect(() =>
      limiter.consumeShared("ip:203.0.113.9", "emote", 30_000),
    ).not.toThrow();
  });
});

describe("Origin policy", () => {
  const site = {
    configuredOrigins: ["https://uno.example.com"],
    allowLocal: false,
  };

  it("admits listed origins only, so the WebSocket gate can refuse other pages", () => {
    expect(isOriginAllowed("https://uno.example.com", site)).toBe(true);
    expect(isOriginAllowed("https://uno.example.com/", site)).toBe(true);
    expect(isOriginAllowed("https://evil.example.net", site)).toBe(false);
    expect(isOriginAllowed("http://localhost:3004", site)).toBe(false);
  });

  it("always admits Capacitor native WebView origins", () => {
    for (const origin of [
      "capacitor://localhost",
      "ionic://localhost",
      "http://localhost",
      "https://localhost",
    ]) {
      expect(isOriginAllowed(origin, site)).toBe(true);
      expect(
        isOriginAllowed(origin, { configuredOrigins: [], allowLocal: false }),
      ).toBe(true);
    }
    expect(isOriginAllowed("capacitor://evil.example", site)).toBe(false);
    expect(isOriginAllowed("http://localhost:9999", site)).toBe(false);
  });

  it("admits localhost and private LAN addresses only when local access is on", () => {
    const local = { configuredOrigins: [] as string[], allowLocal: true };
    expect(isOriginAllowed("http://localhost:3004", local)).toBe(true);
    expect(isOriginAllowed("http://127.0.0.1:3001", local)).toBe(true);
    expect(isOriginAllowed("http://192.168.1.20:3004", local)).toBe(true);
    expect(isOriginAllowed("http://172.16.0.5", local)).toBe(true);
    expect(isOriginAllowed("http://172.32.0.5", local)).toBe(false);
    expect(isOriginAllowed("https://uno.example.com", local)).toBe(false);
  });

  it("parses a comma-separated list and tolerates stray slashes and blanks", () => {
    expect(
      parseConfiguredOrigins(
        " https://a.example.com/ , ,https://b.example.com ,",
      ),
    ).toEqual(["https://a.example.com", "https://b.example.com"]);
    expect(parseConfiguredOrigins(undefined)).toEqual([]);
  });
});

describe("RoomSnapshotStore", () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("persists rooms atomically and marks reloaded human sockets disconnected", () => {
    const dir = mkdtempSync(join(tmpdir(), "uno-snap-vitest-"));
    tempDirs.push(dir);
    const file = join(dir, "rooms.json");
    const store = new RoomSnapshotStore(file);
    expect(store.enabled).toBe(true);

    const now = Date.now();
    const rooms: PersistedRoom[] = [
      {
        roomId: "ROOM42",
        hostPlayerId: "p-1",
        players: [
          {
            playerId: "p-1",
            name: "Alice",
            connected: true,
            socketId: "sock-1",
            deviceId: "dev-1",
            isBot: false,
            ready: false,
            reconnectToken: "secret-token",
          },
        ],
        started: false,
        game: null,
        pendingColorChoice: null,
        lastActivityAt: now,
      },
      {
        roomId: "STALE1",
        hostPlayerId: "p-2",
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
    expect(loaded[0].roomId).toBe("ROOM42");
    expect(loaded[0].players[0].connected).toBe(false);
    expect(loaded[0].players[0].socketId).toBe("");
    expect(loaded[0].players[0].reconnectToken).toBe("secret-token");
  });
});

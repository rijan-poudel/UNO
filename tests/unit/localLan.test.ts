import { describe, expect, it } from "vitest";
import {
  formatLocalLanJoinUrl,
  parseLocalLanClientMessage,
  parseLocalLanJoinTarget,
  parseLocalLanServerMessage,
} from "../../lib/localLanProtocol";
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
  startLocalLanGame,
  stepLocalLanBot,
  toLocalRoomSnapshot,
  toggleLocalLanReady,
  updateLocalLanRules,
} from "../../lib/localLanHost";

function seededBytes(seedStart = 1) {
  let state = seedStart >>> 0;
  return (size: number) =>
    Uint8Array.from({ length: size }, () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state >>> 24) & 0xff;
    });
}

describe("localLanProtocol", () => {
  it("formats and parses uno-lan join URLs", () => {
    const url = formatLocalLanJoinUrl("192.168.43.1", 8787, "ABCD23");
    expect(url).toBe("uno-lan://192.168.43.1:8787/ABCD23");
    expect(parseLocalLanJoinTarget(url)).toEqual({
      host: "192.168.43.1",
      port: 8787,
      roomId: "ABCD23",
    });
  });

  it("parses bare IP, IP:port, and ws URLs", () => {
    expect(parseLocalLanJoinTarget("192.168.43.1")).toEqual({
      host: "192.168.43.1",
      port: 8787,
    });
    expect(parseLocalLanJoinTarget("172.20.10.1:9001")).toEqual({
      host: "172.20.10.1",
      port: 9001,
    });
    expect(parseLocalLanJoinTarget("ws://10.0.0.5:8787?room=KLMN23")).toEqual({
      host: "10.0.0.5",
      port: 8787,
      roomId: "KLMN23",
    });
  });

  it("rejects invalid hosts and ports", () => {
    expect(parseLocalLanJoinTarget("")).toBeNull();
    expect(parseLocalLanJoinTarget("999.999.1.1:8787")).toBeNull();
    expect(parseLocalLanJoinTarget("192.168.1.1:80")).toBeNull();
    expect(parseLocalLanJoinTarget("ftp://192.168.1.1:8787")).toBeNull();
  });

  it("validates client and server JSON messages", () => {
    const raw = JSON.stringify({
      type: "lan:join",
      requestId: "r1",
      playerName: "  Asha\n ",
      deviceId: "dev_123",
    });
    expect(parseLocalLanClientMessage(raw)).toEqual({
      type: "lan:join",
      requestId: "r1",
      roomId: undefined,
      playerName: "Asha",
      deviceId: "dev_123",
      avatarId: undefined,
      reconnectToken: undefined,
    });
    expect(parseLocalLanClientMessage("{bad json")).toBeNull();
    expect(
      parseLocalLanServerMessage(
        JSON.stringify({ type: "lan:pong", sentAt: 5 }),
      ),
    ).toEqual({ type: "lan:pong", sentAt: 5 });
    expect(
      parseLocalLanClientMessage(
        JSON.stringify({
          type: "lan:emote",
          requestId: "r2",
          roomId: "ABC234",
          emote: "sevenCrore",
        }),
      ),
    ).toEqual({
      type: "lan:emote",
      requestId: "r2",
      roomId: "ABC234",
      emote: "sevenCrore",
    });
  });
});

describe("localLanHost", () => {
  it("runs a full lobby lifecycle with join, reconnect, kick, and bot seats", () => {
    const rng = seededBytes(7);
    let room = createLocalLanRoom({
      hostName: "Rijan",
      hostDeviceId: "host-dev",
      roomId: "ABC234",
      randomBytes: rng,
    });

    const joined = joinLocalLanRoom(
      room,
      {
        clientId: "c1",
        playerName: "Maya",
        deviceId: "maya-dev",
        roomId: "ABC234",
      },
      rng,
    );
    room = joined.room;
    expect(room.players).toHaveLength(2);

    // Reconnecting with same device updates the existing seat rather than duplicating.
    const rejoined = joinLocalLanRoom(
      room,
      {
        clientId: "c2",
        playerName: "Maya2",
        deviceId: "maya-dev",
        reconnectToken: joined.reconnectToken,
      },
      rng,
    );
    room = rejoined.room;
    expect(room.players).toHaveLength(2);
    expect(rejoined.playerId).toBe(joined.playerId);
    expect(room.players[1].name).toBe("Maya2");

    // Toggle ready & update rules.
    room = toggleLocalLanReady(room, joined.playerId);
    expect(room.players[1].ready).toBe(false);
    room = updateLocalLanRules(room, room.hostPlayerId, {
      startingHandSize: 5,
    });
    expect(room.rules.startingHandSize).toBe(5);

    // Add bot and kick guest.
    room = addBotToLocalLanRoom(room, room.hostPlayerId, rng);
    expect(room.players).toHaveLength(3);
    const kicked = kickLocalLanPlayer(room, room.hostPlayerId, joined.playerId);
    room = kicked.room;
    expect(kicked.kickedClientId).toBe("c2");
    expect(room.players).toHaveLength(2);
  });

  it("redacts opponent hands in projected snapshots and allows drawing/stepping", () => {
    const rng = seededBytes(11);
    let room = createLocalLanRoom({
      hostName: "Host",
      hostDeviceId: "d-host",
      randomBytes: rng,
    });
    const guest = joinLocalLanRoom(
      room,
      {
        clientId: "c1",
        playerName: "Guest",
        deviceId: "d-guest",
      },
      rng,
    );
    room = guest.room;
    room = addBotToLocalLanRoom(room, room.hostPlayerId, rng);
    room = startLocalLanGame(room, room.hostPlayerId, undefined, 1000);

    const hostSnap = toLocalRoomSnapshot(room, room.hostPlayerId);
    const guestSnap = toLocalRoomSnapshot(room, guest.playerId);
    expect(hostSnap.game?.players[0].hand).toBeDefined();
    expect(hostSnap.game?.players[1].hand).toBeUndefined();
    expect(hostSnap.game?.players[1].handCount).toBe(7);
    expect(guestSnap.game?.players[1].hand).toBeDefined();
    expect(guestSnap.game?.players[0].hand).toBeUndefined();

    // Active player can draw or step bot cleanly.
    const active = room.game!.players[room.game!.currentPlayerIndex];
    if (active.isBot) {
      room = stepLocalLanBot(room, 2000);
    } else {
      room = applyLocalLanAction(room, active.id, { type: "draw" }, 2000);
    }
    expect(room.revision).toBeGreaterThan(3);

    // Emotes resolve against lobby seats.
    const emote = createLocalEmoteEvent(room, guest.playerId, "nice", 2500);
    expect(emote.playerName).toBe("Guest");

    // Disconnect mid-game keeps seat for reconnect.
    room = disconnectLocalLanClient(room, "c1");
    expect(
      room.players.find((p) => p.playerId === guest.playerId)?.connected,
    ).toBe(false);

    // Leaving mid-game converts seat to bot.
    room = leaveLocalLanRoom(room, guest.playerId);
    expect(room.players.find((p) => p.playerId === guest.playerId)?.isBot).toBe(
      true,
    );

    // Host can return table to lobby.
    room = returnLocalLanToLobby(room, room.hostPlayerId);
    expect(room.started).toBe(false);
    expect(room.game).toBeNull();
  });
});

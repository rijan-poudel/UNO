// Optional atomic file snapshot persistence for rooms (disabled unless UNO_ROOM_SNAPSHOT_FILE is set).
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { GameState, TableScore } from '../types/game';
import type { GameRules } from '../types/rules';
import type { PendingColorChoice, RoomPlayer } from '../types/multiplayer';

export interface PersistedRoomPlayer extends RoomPlayer {
  socketId: string;
  deviceId: string;
  reconnectToken?: string;
  requiresReconnectToken?: boolean;
}

export interface PersistedRoom {
  tableScore?: TableScore;
  roomId: string;
  hostPlayerId: string;
  players: PersistedRoomPlayer[];
  started: boolean;
  game: GameState | null;
  pendingColorChoice: PendingColorChoice | null;
  rules?: Partial<GameRules>;
  profileId?: string;
  lastActivityAt: number;
  /** Devices the host removed; they cannot rejoin while the table stands. */
  removedDeviceIds?: string[];
}

interface SnapshotEnvelope {
  version: 1;
  savedAt: number;
  rooms: PersistedRoom[];
}

export class RoomSnapshotStore {
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly filePath?: string) {}

  get enabled(): boolean {
    return Boolean(this.filePath?.trim());
  }

  load(maxAgeMs: number, now = Date.now()): PersistedRoom[] {
    if (!this.filePath || !existsSync(this.filePath)) return [];
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown;
      if (
        !raw ||
        typeof raw !== 'object' ||
        (raw as SnapshotEnvelope).version !== 1 ||
        !Array.isArray((raw as SnapshotEnvelope).rooms)
      ) {
        return [];
      }
      const envelope = raw as SnapshotEnvelope;
      return envelope.rooms
        .filter(
          (room) =>
            room &&
            typeof room.roomId === 'string' &&
            typeof room.hostPlayerId === 'string' &&
            Array.isArray(room.players) &&
            typeof room.lastActivityAt === 'number' &&
            now - room.lastActivityAt < maxAgeMs,
        )
        .map((room) => ({
          ...room,
          removedDeviceIds: Array.isArray(room.removedDeviceIds)
            ? room.removedDeviceIds.filter(
                (device) => typeof device === 'string',
              )
            : [],
          // After a server restart, all human sockets must reconnect cleanly.
          players: room.players.map((player) => ({
            ...player,
            socketId: '',
            connected: false,
          })),
        }));
    } catch (error) {
      console.error('Could not load room snapshots:', error);
      return [];
    }
  }

  scheduleSave(rooms: Iterable<PersistedRoom>): void {
    if (!this.filePath || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flush(rooms);
    }, 500);
  }

  flush(rooms: Iterable<PersistedRoom>): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.filePath) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const payload: SnapshotEnvelope = {
        version: 1,
        savedAt: Date.now(),
        rooms: Array.from(rooms),
      };
      const temp = `${this.filePath}.tmp`;
      writeFileSync(temp, JSON.stringify(payload), { mode: 0o600 });
      renameSync(temp, this.filePath);
    } catch (error) {
      console.error('Could not persist room snapshots:', error);
    }
  }
}

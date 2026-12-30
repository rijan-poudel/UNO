import type { GameState, Player, TableScore } from "./game";
import type { GameRules } from "./rules";
import type { CardColor, CardValue } from "./card";
import type { Card } from "./card";

/** A private hand is absent, rather than populated with fake card faces. */
export interface PlayerView extends Omit<Player, "hand"> {
  handCount: number;
  hand?: Card[];
}

export interface GameView extends Omit<GameState, "players" | "drawPile"> {
  players: PlayerView[];
  drawPileCount: number;
}

export interface PendingColorChoice {
  playerId: string;
  cardId: string;
  cardValue: CardValue;
}

export interface RoomPlayer {
  playerId: string;
  name: string;
  avatarId?: string;
  connected: boolean;
  isBot: boolean;
  friendCode?: string;
  ready: boolean;
}

export interface RoomSnapshot {
  tableScore?: TableScore;
  roomId: string;
  hostPlayerId: string;
  players: RoomPlayer[];
  started: boolean;
  game: GameView | null;
  pendingColorChoice:
    | (Pick<PendingColorChoice, "playerId"> &
        Partial<Omit<PendingColorChoice, "playerId">>)
    | null;
  rules?: Partial<GameRules>;
  profileId?: string;
}

export interface FriendInvite {
  inviteId: string;
  roomId: string;
  fromPlayerId: string;
  fromName: string;
  fromFriendCode: string;
  createdAt: number;
}

export interface FriendProfile {
  friendCode: string;
  name: string;
  avatarId?: string;
  status: FriendPresenceState;
}

export interface FriendRequest {
  requestId: string;
  from: FriendProfile;
  to: FriendProfile;
  createdAt: number;
}

export interface SocialSnapshot {
  friends: FriendProfile[];
  incomingRequests: FriendRequest[];
  outgoingRequests: FriendRequest[];
}

export type MultiplayerAction =
  | { type: "resumeControl" }
  | { type: "chooseRouletteColor"; color: CardColor }
  | { type: "challengeWild4" }
  | { type: "prepareWild"; cardId: string }
  | { type: "cancelWildChoice" }
  | {
      type: "play";
      cardId: string;
      chosenColor?: CardColor;
      secondCardId?: string;
      declareUno?: boolean;
      targetPlayerId?: string;
    }
  | { type: "draw" }
  | { type: "pass" }
  | { type: "sayUno" }
  | { type: "callOut"; targetPlayerId: string };

export interface CreateRoomPayload {
  playerName: string;
  deviceId: string;
  rules?: Partial<GameRules>;
  profileId?: string;
}

export interface UpdateRulesPayload {
  roomId: string;
  rules: Partial<GameRules>;
  profileId?: string;
}

export interface PresencePayload {
  playerName: string;
  deviceId: string;
  friendCode: string;
}

export interface JoinRoomPayload {
  roomId: string;
  playerName: string;
  deviceId: string;
  reconnectToken?: string;
}

export interface ServerShutdownPayload {
  message: string;
}

export interface StartRoomPayload {
  roomId: string;
  rules?: Partial<GameRules>;
  profileId?: string;
}

export interface KickPlayerPayload {
  roomId: string;
  targetPlayerId: string;
}

export interface AddBotPayload {
  roomId: string;
}

export interface LeaveRoomPayload {
  roomId: string;
}

export interface ReadyPayload {
  roomId: string;
}

export interface ReturnToLobbyPayload {
  roomId: string;
}

export interface RoomActionPayload {
  roomId: string;
  action: MultiplayerAction;
}

export interface SendFriendInvitePayload {
  targetFriendCode: string;
  playerName: string;
  deviceId: string;
  friendCode: string;
}

export interface RespondFriendInvitePayload {
  inviteId: string;
  playerName: string;
  deviceId: string;
  friendCode: string;
}

export interface DismissFriendInvitePayload {
  inviteId: string;
}

export type QuickEmoteId =
  | "nice"
  | "uno"
  | "oof"
  | "hurry"
  | "oops"
  | "gg"
  | "sevenCrore"
  | "emotional"
  | "unoReverse"
  | "rip"
  | "fire"
  | "clown";

export interface RoomEmoteEvent {
  roomId: string;
  playerId: string;
  playerName: string;
  emote: QuickEmoteId;
  sentAt: number;
}

export type FriendPresenceState = "offline" | "online" | "playing";

export interface AckSuccess<T> {
  ok: true;
  data: T;
}

export interface AckError {
  ok: false;
  error: string;
}

export type Ack<T> = AckSuccess<T> | AckError;

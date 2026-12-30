// Zod payload schemas for every incoming Socket.IO event.
import { z } from 'zod';

const trimmedName = z
  .string()
  .trim()
  .min(1, 'Player name is required.')
  .max(64, 'Player name is too long.')
  .transform((value) => value.slice(0, 18));

const deviceIdSchema = z
  .string()
  .trim()
  .min(1, 'Device id is required.')
  .max(128, 'Device id is invalid.');

const roomIdSchema = z
  .string()
  .trim()
  .min(1, 'Room code is required.')
  .max(16, 'Room code is invalid.')
  .transform((value) => value.toUpperCase());

const friendCodeSchema = z
  .string()
  .trim()
  .min(4, 'Friend code is invalid.')
  .max(16, 'Friend code is invalid.');

const optionalRulesSchema = z.record(z.string(), z.unknown()).optional();
const optionalProfileIdSchema = z.string().trim().min(1).max(40).optional();
const cardColorSchema = z.enum([
  'red',
  'yellow',
  'green',
  'blue',
  'pink',
  'teal',
  'orange',
  'purple',
  'wild',
]);

export const socialSyncSchema = z.unknown().optional();

export const socialRequestSchema = z.object({
  targetFriendCode: z
    .string()
    .trim()
    .min(1, 'Enter a valid friend code.')
    .max(16),
});

export const socialRespondSchema = z.object({
  requestId: z.string().trim().min(1, 'Choose a valid friend request.').max(80),
  accept: z.boolean(),
});

export const socialRemoveSchema = z.object({
  friendCode: z.string().trim().min(1, 'Choose a friend to remove.').max(16),
});

export const profileAvatarSchema = z.object({
  avatarId: z
    .string()
    .trim()
    .min(1, 'Choose one of the available avatars.')
    .max(200),
});

export const presenceUpdateSchema = z.object({
  playerName: trimmedName,
  deviceId: deviceIdSchema,
  friendCode: friendCodeSchema,
});

export const roomCreateSchema = z.object({
  playerName: trimmedName,
  deviceId: deviceIdSchema,
  rules: optionalRulesSchema,
  profileId: optionalProfileIdSchema,
});

export const roomJoinSchema = z.object({
  roomId: roomIdSchema,
  playerName: trimmedName,
  deviceId: deviceIdSchema,
  reconnectToken: z.string().trim().min(1).max(128).optional(),
});

export const friendInviteSchema = z.object({
  targetFriendCode: friendCodeSchema,
  playerName: trimmedName,
  deviceId: deviceIdSchema,
  friendCode: friendCodeSchema,
});

export const friendInviteAcceptSchema = z.object({
  inviteId: z.string().trim().min(1).max(80),
  playerName: trimmedName,
  deviceId: deviceIdSchema,
  friendCode: friendCodeSchema,
});

export const friendInviteDeclineSchema = z.object({
  inviteId: z.string().trim().min(1).max(80),
});

export const roomStartSchema = z.object({
  roomId: roomIdSchema,
  rules: optionalRulesSchema,
  profileId: optionalProfileIdSchema,
});

export const roomSetRulesSchema = z.object({
  roomId: roomIdSchema,
  rules: z.record(z.string(), z.unknown()),
  profileId: optionalProfileIdSchema,
});

export const roomIdOnlySchema = z.object({
  roomId: roomIdSchema,
});

export const quickEmoteSchema = z.enum([
  'nice',
  'uno',
  'oof',
  'hurry',
  'oops',
  'gg',
  'sevenCrore',
  'emotional',
  'unoReverse',
  'rip',
  'fire',
  'clown',
]);

export const roomEmoteSchema = z.object({
  roomId: roomIdSchema,
  emote: quickEmoteSchema,
});

export const roomKickSchema = z.object({
  roomId: roomIdSchema,
  targetPlayerId: z.string().trim().min(1).max(40),
});

const multiplayerActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('resumeControl') }),
  z.object({ type: z.literal('chooseRouletteColor'), color: cardColorSchema }),
  z.object({
    type: z.literal('prepareWild'),
    cardId: z.string().min(1).max(64),
  }),
  z.object({ type: z.literal('cancelWildChoice') }),
  z.object({
    type: z.literal('play'),
    cardId: z.string().min(1).max(64),
    chosenColor: cardColorSchema.optional(),
    secondCardId: z.string().min(1).max(64).optional(),
    declareUno: z.boolean().optional(),
    targetPlayerId: z.string().min(1).max(40).optional(),
  }),
  z.object({ type: z.literal('challengeWild4') }),
  z.object({ type: z.literal('draw') }),
  z.object({ type: z.literal('pass') }),
  z.object({ type: z.literal('sayUno') }),
  z.object({
    type: z.literal('callOut'),
    targetPlayerId: z.string().min(1).max(40),
  }),
]);

export const gameActionSchema = z.object({
  roomId: roomIdSchema,
  action: multiplayerActionSchema,
});

export function parseSocketPayload<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  fallbackMessage = 'Invalid request payload.',
): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new Error(first?.message || fallbackMessage);
  }
  return result.data;
}

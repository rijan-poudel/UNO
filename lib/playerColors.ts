// Shared bright, flat, non-pastel player colors inspired by #FF5A36 and modern UNO color blocks.
// Used consistently across opponent seats, active turn cues, and the activity log.

export interface PlayerColorTheme {
  id: string;
  bg: string;
  accent: string;
  text: string;
  muted: string;
}

export const PLAYER_COLOR_PALETTE: readonly PlayerColorTheme[] = [
  {
    id: 'coral',
    bg: '#FF5A36',
    accent: '#FF5A36',
    text: '#1D0702',
    muted: '#4A1508',
  },
  {
    id: 'sky',
    bg: '#29A8FF',
    accent: '#29A8FF',
    text: '#051E38',
    muted: '#0E3A66',
  },
  {
    id: 'mint',
    bg: '#18C97E',
    accent: '#18C97E',
    text: '#042417',
    muted: '#0B472E',
  },
  {
    id: 'sunny',
    bg: '#FFD02C',
    accent: '#FFD02C',
    text: '#261800',
    muted: '#523600',
  },
  {
    id: 'berry',
    bg: '#FF4D6D',
    accent: '#FF4D6D',
    text: '#24030A',
    muted: '#570A19',
  },
  {
    id: 'lagoon',
    bg: '#00C2C7',
    accent: '#00C2C7',
    text: '#032324',
    muted: '#094547',
  },
] as const;

export function getPlayerColor(index: number): PlayerColorTheme {
  const safeIndex =
    Number.isFinite(index) && index >= 0
      ? Math.floor(index) % PLAYER_COLOR_PALETTE.length
      : 0;
  return PLAYER_COLOR_PALETTE[safeIndex];
}

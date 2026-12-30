// Quick and hype table reaction catalog plus local mute preference.
import type { QuickEmoteId } from '../types/multiplayer';

const EMOTES_MUTED_KEY = 'uno.emotes.muted';
const muteListeners = new Set<() => void>();

export type ReactionTier = 'quick' | 'hype';

export interface QuickEmoteOption {
  id: QuickEmoteId;
  label: string;
  burstTitle: string;
  burstSubtitle?: string;
  tier: ReactionTier;
  bg: string;
  fg: string;
  accent: string;
  glow: string;
  durationMs: number;
  haptic: 'light' | 'medium' | 'heavy';
}

export const QUICK_EMOTES: readonly QuickEmoteOption[] = [
  {
    id: 'nice',
    label: 'Nice!',
    burstTitle: 'NICE!',
    tier: 'quick',
    bg: '#00a86b',
    fg: '#ffffff',
    accent: '#ffd45a',
    glow: 'rgba(0, 168, 107, 0.45)',
    durationMs: 2200,
    haptic: 'light',
  },
  {
    id: 'uno',
    label: 'UNO?',
    burstTitle: 'UNO?!',
    tier: 'quick',
    bg: '#df254b',
    fg: '#ffffff',
    accent: '#ffd45a',
    glow: 'rgba(223, 37, 75, 0.45)',
    durationMs: 2200,
    haptic: 'medium',
  },
  {
    id: 'oof',
    label: 'Oof',
    burstTitle: 'OOF!',
    tier: 'quick',
    bg: '#ff5a36',
    fg: '#ffffff',
    accent: '#fff7e7',
    glow: 'rgba(255, 90, 54, 0.45)',
    durationMs: 2200,
    haptic: 'light',
  },
  {
    id: 'hurry',
    label: 'Your move',
    burstTitle: 'YOUR MOVE!',
    tier: 'quick',
    bg: '#ffd45a',
    fg: '#261800',
    accent: '#ff5a36',
    glow: 'rgba(255, 212, 90, 0.45)',
    durationMs: 2200,
    haptic: 'light',
  },
  {
    id: 'oops',
    label: 'Oops',
    burstTitle: 'OOPS!',
    tier: 'quick',
    bg: '#8b5cf6',
    fg: '#ffffff',
    accent: '#ffd45a',
    glow: 'rgba(139, 92, 246, 0.45)',
    durationMs: 2200,
    haptic: 'light',
  },
  {
    id: 'gg',
    label: 'GG',
    burstTitle: 'GG!',
    tier: 'quick',
    bg: '#0ea5e9',
    fg: '#ffffff',
    accent: '#ffd45a',
    glow: 'rgba(14, 165, 233, 0.45)',
    durationMs: 2200,
    haptic: 'medium',
  },
  // ── Hype / Meme animated sticker bursts ────────────────────────────────────
  {
    id: 'sevenCrore',
    label: '7 CRORE!',
    burstTitle: '₹7 CRORE!',
    burstSubtitle: 'SAAT CRORE!!',
    tier: 'hype',
    bg: '#ffb703',
    fg: '#2b1400',
    accent: '#df254b',
    glow: 'rgba(255, 200, 30, 0.72)',
    durationMs: 2500,
    haptic: 'heavy',
  },
  {
    id: 'emotional',
    label: 'Emotional!',
    burstTitle: 'EMOTIONAL',
    burstSubtitle: 'DAMAGE!!',
    tier: 'hype',
    bg: '#b91c1c',
    fg: '#fff7e7',
    accent: '#ffd45a',
    glow: 'rgba(220, 38, 38, 0.68)',
    durationMs: 2300,
    haptic: 'heavy',
  },
  {
    id: 'unoReverse',
    label: 'NO U!',
    burstTitle: 'NO U!',
    burstSubtitle: 'REVERSED!',
    tier: 'hype',
    bg: '#0284c7',
    fg: '#ffffff',
    accent: '#fde047',
    glow: 'rgba(14, 165, 233, 0.65)',
    durationMs: 2100,
    haptic: 'medium',
  },
  {
    id: 'rip',
    label: 'RIP +4',
    burstTitle: 'RIP +4',
    burstSubtitle: 'GOODBYE!',
    tier: 'hype',
    bg: '#1e1b2e',
    fg: '#ffd45a',
    accent: '#ff4d6d',
    glow: 'rgba(255, 77, 109, 0.62)',
    durationMs: 2200,
    haptic: 'heavy',
  },
  {
    id: 'fire',
    label: 'SHEESH!',
    burstTitle: 'SHEESH!',
    burstSubtitle: 'ON FIRE!',
    tier: 'hype',
    bg: '#ea580c',
    fg: '#ffffff',
    accent: '#fef08a',
    glow: 'rgba(249, 115, 22, 0.7)',
    durationMs: 2100,
    haptic: 'medium',
  },
  {
    id: 'clown',
    label: 'Bruh',
    burstTitle: 'BRUH...',
    burstSubtitle: 'REALLY?!',
    tier: 'hype',
    bg: '#7c3aed',
    fg: '#ffffff',
    accent: '#ffd45a',
    glow: 'rgba(167, 139, 250, 0.62)',
    durationMs: 2100,
    haptic: 'medium',
  },
];

export const STANDARD_EMOTES = QUICK_EMOTES.filter(
  (item) => item.tier === 'quick',
);
export const HYPE_EMOTES = QUICK_EMOTES.filter((item) => item.tier === 'hype');

export function isHypeEmote(emote: QuickEmoteId): boolean {
  return getQuickEmoteMeta(emote).tier === 'hype';
}

export function getQuickEmoteMeta(emote: QuickEmoteId): QuickEmoteOption {
  return QUICK_EMOTES.find((item) => item.id === emote) ?? QUICK_EMOTES[0];
}

export function getQuickEmoteLabel(emote: QuickEmoteId): string {
  return getQuickEmoteMeta(emote).label;
}

export function getEmotesMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(EMOTES_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function getServerEmotesMuted(): boolean {
  return false;
}

export function setEmotesMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (muted) window.localStorage.setItem(EMOTES_MUTED_KEY, '1');
    else window.localStorage.removeItem(EMOTES_MUTED_KEY);
  } catch {}
  for (const listener of muteListeners) listener();
}

export function subscribeEmotesMuted(listener: () => void): () => void {
  muteListeners.add(listener);
  return () => muteListeners.delete(listener);
}

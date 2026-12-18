// Quick table reaction catalog and local mute preference for online rooms.
import type { QuickEmoteId } from '../types/multiplayer';

const EMOTES_MUTED_KEY = 'uno.emotes.muted';
const muteListeners = new Set<() => void>();

export interface QuickEmoteOption {
  id: QuickEmoteId;
  label: string;
  bg: string;
  fg: string;
  accent: string;
}

export const QUICK_EMOTES: readonly QuickEmoteOption[] = [
  {
    id: 'nice',
    label: 'Nice!',
    bg: '#00a86b',
    fg: '#ffffff',
    accent: '#ffd45a',
  },
  { id: 'uno', label: 'UNO?', bg: '#df254b', fg: '#ffffff', accent: '#ffd45a' },
  { id: 'oof', label: 'Oof', bg: '#ff5a36', fg: '#ffffff', accent: '#fff7e7' },
  {
    id: 'hurry',
    label: 'Your move',
    bg: '#ffd45a',
    fg: '#261800',
    accent: '#ff5a36',
  },
  {
    id: 'oops',
    label: 'Oops',
    bg: '#8b5cf6',
    fg: '#ffffff',
    accent: '#ffd45a',
  },
  { id: 'gg', label: 'GG', bg: '#0ea5e9', fg: '#ffffff', accent: '#ffd45a' },
];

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

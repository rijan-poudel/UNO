// Quick table reaction catalog and local mute preference for online rooms.
import type { QuickEmoteId } from '../types/multiplayer';

const EMOTES_MUTED_KEY = 'uno.emotes.muted';
const muteListeners = new Set<() => void>();

export interface QuickEmoteOption {
  id: QuickEmoteId;
  label: string;
}

export const QUICK_EMOTES: readonly QuickEmoteOption[] = [
  { id: 'nice', label: 'Nice!' },
  { id: 'uno', label: 'UNO?' },
  { id: 'oof', label: 'Oof' },
  { id: 'hurry', label: 'Your move' },
  { id: 'oops', label: 'Oops' },
  { id: 'gg', label: 'GG' },
];

export function getQuickEmoteLabel(emote: QuickEmoteId): string {
  return QUICK_EMOTES.find((item) => item.id === emote)?.label ?? 'Nice!';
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

// ============================================================
// lib/haptics.ts
// Subtle tactile feedback for supported mobile devices.
// Never gates turns, never throws, and respects reduced motion.
// ============================================================

import { isReducedMotion } from './displaySettings';

export type HapticKind = 'play' | 'impact' | 'uno' | 'win';

const PATTERNS: Record<HapticKind, number | number[]> = {
  play: 10,
  impact: 18,
  uno: [16, 40, 24],
  win: [20, 45, 30, 45, 40],
};

export function triggerHaptic(kind: HapticKind): void {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  if (isReducedMotion()) return;
  try {
    navigator.vibrate(PATTERNS[kind]);
  } catch {
    // Vibration can be blocked by browser policy; silently ignore.
  }
}

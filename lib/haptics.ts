// ============================================================
// lib/haptics.ts
// Subtle tactile feedback for supported mobile devices.
// Uses @capacitor/haptics on native (iOS/Android) and falls back to
// navigator.vibrate on web. Never gates turns, never throws, and respects
// reduced motion.
// ============================================================

import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isReducedMotion } from './displaySettings';

export type HapticKind = 'light' | 'play' | 'heavy' | 'uno' | 'win' | 'lose';

const WEB_PATTERNS: Record<HapticKind, number | number[]> = {
  light: 6,
  play: 10,
  heavy: 22,
  uno: [16, 40, 24],
  win: [20, 45, 30, 45, 40],
  lose: [30, 40, 30],
};

function nativeFeedback(kind: HapticKind): Promise<void> {
  switch (kind) {
    case 'light':
      return Haptics.selectionChanged();
    case 'play':
      return Haptics.impact({ style: ImpactStyle.Medium });
    case 'heavy':
    case 'uno':
      return Haptics.impact({ style: ImpactStyle.Heavy });
    case 'win':
      return Haptics.notification({ type: NotificationType.Success });
    case 'lose':
      return Haptics.notification({ type: NotificationType.Error });
  }
}

function vibrateWeb(kind: HapticKind): void {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.vibrate !== 'function'
  )
    return;
  try {
    navigator.vibrate(WEB_PATTERNS[kind]);
  } catch {
    // Vibration can be blocked by browser policy; silently ignore.
  }
}

export function triggerHaptic(kind: HapticKind): void {
  if (isReducedMotion()) return;
  if (!Capacitor.isNativePlatform()) {
    vibrateWeb(kind);
    return;
  }
  // Fire-and-forget: never block the turn.
  void nativeFeedback(kind).catch(() => {
    vibrateWeb(kind);
  });
}

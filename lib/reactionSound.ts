// Zero-latency synthesized Web Audio stings for table reactions (100% offline).
// Respects the app's master mute, sfxVolume, and reaction mute preferences.
import type { QuickEmoteId } from '../types/multiplayer';
import { getAudioSettings } from './audioSettings';
import { getEmotesMuted, getQuickEmoteMeta } from './emotes';
import { triggerHaptic } from './haptics';

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Constructor =
    window.AudioContext ||
    (window as typeof window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Constructor) return null;
  try {
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new Constructor({ latencyHint: 'interactive' });
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  options: {
    freq: number;
    endFreq?: number;
    type?: OscillatorType;
    start: number;
    duration: number;
    gain: number;
  },
) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = options.type ?? 'triangle';
  osc.frequency.setValueAtTime(options.freq, options.start);
  if (options.endFreq && options.endFreq > 0) {
    osc.frequency.exponentialRampToValueAtTime(
      options.endFreq,
      options.start + options.duration,
    );
  }
  amp.gain.setValueAtTime(0.0001, options.start);
  amp.gain.linearRampToValueAtTime(options.gain, options.start + 0.014);
  amp.gain.exponentialRampToValueAtTime(
    0.0001,
    options.start + options.duration,
  );
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(options.start);
  osc.stop(options.start + options.duration + 0.02);
}

/**
 * Plays a short reaction sound sting + native haptic matching the emote tier.
 * Never throws and never gates game turns.
 */
export function playReactionFeedback(emote: QuickEmoteId): void {
  const meta = getQuickEmoteMeta(emote);
  triggerHaptic(
    emote === 'sevenCrore'
      ? 'win'
      : meta.haptic === 'medium'
        ? 'play'
        : meta.haptic,
  );

  if (getEmotesMuted()) return;
  const audio = getAudioSettings();
  if (audio.muted || !audio.chimesEnabled || audio.sfxVolume <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + 0.005;
  const vol = Math.min(0.28, Math.max(0.04, audio.sfxVolume * 0.28));

  try {
    switch (emote) {
      case 'sevenCrore': {
        // Brassy KBC-inspired ascending game-show fanfare!
        playTone(ctx, {
          freq: 587.33,
          type: 'sawtooth',
          start: now,
          duration: 0.14,
          gain: vol * 0.55,
        });
        playTone(ctx, {
          freq: 739.99,
          type: 'sawtooth',
          start: now + 0.11,
          duration: 0.14,
          gain: vol * 0.6,
        });
        playTone(ctx, {
          freq: 880.0,
          type: 'sawtooth',
          start: now + 0.22,
          duration: 0.16,
          gain: vol * 0.65,
        });
        playTone(ctx, {
          freq: 1174.66,
          type: 'triangle',
          start: now + 0.34,
          duration: 0.52,
          gain: vol * 0.95,
        });
        playTone(ctx, {
          freq: 587.33,
          type: 'triangle',
          start: now + 0.34,
          duration: 0.48,
          gain: vol * 0.55,
        });
        playTone(ctx, {
          freq: 880.0,
          type: 'sine',
          start: now + 0.34,
          duration: 0.46,
          gain: vol * 0.45,
        });
        break;
      }
      case 'emotional': {
        // Dramatic bass drop + descending sting.
        playTone(ctx, {
          freq: 240,
          endFreq: 72,
          type: 'sawtooth',
          start: now,
          duration: 0.36,
          gain: vol * 0.85,
        });
        playTone(ctx, {
          freq: 311.13,
          endFreq: 207.65,
          type: 'triangle',
          start: now + 0.08,
          duration: 0.34,
          gain: vol * 0.7,
        });
        break;
      }
      case 'unoReverse': {
        // Crisp whip-reverse sweep.
        playTone(ctx, {
          freq: 280,
          endFreq: 980,
          type: 'triangle',
          start: now,
          duration: 0.14,
          gain: vol * 0.75,
        });
        playTone(ctx, {
          freq: 980,
          endFreq: 520,
          type: 'sine',
          start: now + 0.13,
          duration: 0.14,
          gain: vol * 0.65,
        });
        break;
      }
      case 'rip': {
        // Heavy comedic boom.
        playTone(ctx, {
          freq: 196,
          endFreq: 62,
          type: 'triangle',
          start: now,
          duration: 0.34,
          gain: vol * 0.95,
        });
        playTone(ctx, {
          freq: 293.66,
          endFreq: 196,
          type: 'sine',
          start: now + 0.12,
          duration: 0.28,
          gain: vol * 0.5,
        });
        break;
      }
      case 'fire': {
        // Rising hype chord!
        playTone(ctx, {
          freq: 440,
          endFreq: 659.25,
          type: 'triangle',
          start: now,
          duration: 0.18,
          gain: vol * 0.65,
        });
        playTone(ctx, {
          freq: 554.37,
          endFreq: 880,
          type: 'triangle',
          start: now + 0.08,
          duration: 0.26,
          gain: vol * 0.75,
        });
        playTone(ctx, {
          freq: 1108.73,
          type: 'sine',
          start: now + 0.16,
          duration: 0.24,
          gain: vol * 0.45,
        });
        break;
      }
      case 'clown': {
        // Quirky springy "bruh" wobble.
        playTone(ctx, {
          freq: 340,
          endFreq: 165,
          type: 'square',
          start: now,
          duration: 0.16,
          gain: vol * 0.32,
        });
        playTone(ctx, {
          freq: 260,
          endFreq: 140,
          type: 'triangle',
          start: now + 0.14,
          duration: 0.22,
          gain: vol * 0.62,
        });
        break;
      }
      default: {
        // Snappy pop for classic quick reactions.
        playTone(ctx, {
          freq: 520,
          endFreq: 760,
          type: 'sine',
          start: now,
          duration: 0.09,
          gain: vol * 0.45,
        });
        break;
      }
    }
  } catch {
    // Audio feedback is strictly best-effort.
  }
}

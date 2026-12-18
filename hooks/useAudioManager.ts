// Background music is optional; immediate card feedback uses the shared Web Audio context.
"use client";
import { useEffect } from "react";
import {
  getAudioSettings,
  isMusicEnabledForContext,
  type MusicContext,
} from "../lib/audioSettings";
import { primeTableAudioFromUserGesture } from "../lib/tableChimes";
import { preloadBoardVoiceovers } from "../lib/voiceAnnouncer";
let music: HTMLAudioElement | null = null;
let activeContext: MusicContext = "lobby";
let users = 0;
let musicPlayEpoch = 0;
let musicFadeRaf: number | null = null;

function cancelMusicFade(): void {
  if (musicFadeRaf !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(musicFadeRaf);
  }
  musicFadeRaf = null;
}

function shouldPlayMusic(): boolean {
  const settings = getAudioSettings();
  return (
    !settings.muted &&
    !document.hidden &&
    isMusicEnabledForContext(activeContext) &&
    settings.musicVolume > 0
  );
}

function fadeMusicTo(targetVolume: number): void {
  if (!music) return;
  cancelMusicFade();
  if (
    typeof requestAnimationFrame !== "function" ||
    typeof performance === "undefined"
  ) {
    music.volume = targetVolume;
    return;
  }
  const el = music;
  const startVolume = el.volume;
  const startAt = performance.now();
  const duration = 260;
  const step = (now: number) => {
    if (music !== el || !shouldPlayMusic()) {
      musicFadeRaf = null;
      return;
    }
    const progress = Math.max(0, Math.min(1, (now - startAt) / duration));
    el.volume = Math.max(
      0,
      Math.min(1, startVolume + (targetVolume - startVolume) * progress),
    );
    if (progress < 1) {
      musicFadeRaf = requestAnimationFrame(step);
    } else {
      musicFadeRaf = null;
    }
  };
  musicFadeRaf = requestAnimationFrame(step);
}

function getMusicElement(): HTMLAudioElement {
  if (!music) {
    music = Object.assign(new Audio("/audio/music.mp3"), {
      loop: true,
      preload: "auto",
    });
    music.addEventListener("playing", () => {
      if (!shouldPlayMusic()) {
        music?.pause();
        return;
      }
      const target = getAudioSettings().musicVolume * 0.5;
      fadeMusicTo(target);
    });
  }
  return music;
}

function syncMusic(): void {
  if (typeof window === "undefined") return;
  const settings = getAudioSettings();
  if (!shouldPlayMusic()) {
    musicPlayEpoch++;
    cancelMusicFade();
    music?.pause();
    return;
  }
  const el = getMusicElement();
  const target = settings.musicVolume * 0.5;
  if (el.paused) {
    const epoch = ++musicPlayEpoch;
    el.volume = 0;
    void el
      .play()
      .then(() => {
        if (epoch !== musicPlayEpoch || !shouldPlayMusic()) {
          el.pause();
          return;
        }
        fadeMusicTo(getAudioSettings().musicVolume * 0.5);
      })
      .catch(() => {});
  } else {
    el.volume = target;
  }
}
function unlock() {
  primeTableAudioFromUserGesture();
  const settings = getAudioSettings();
  if (
    !settings.muted &&
    settings.musicVolume > 0 &&
    typeof Audio !== "undefined"
  ) {
    const el = getMusicElement();
    if (el.readyState === 0) el.load?.();
  }
  syncMusic();
}
function applySettings() {
  syncMusic();
  preloadBoardVoiceovers();
}
export function useAudioManager(context: MusicContext) {
  useEffect(() => {
    activeContext = context;
    syncMusic();
  }, [context]);
  useEffect(() => {
    users++;
    preloadBoardVoiceovers();
    if (users === 1) {
      window.addEventListener("uno:audio-settings", applySettings);
      window.addEventListener("storage", applySettings);
      window.addEventListener("pointerdown", unlock, { passive: true });
      window.addEventListener("keydown", unlock);
      document.addEventListener("visibilitychange", syncMusic);
    }
    return () => {
      users--;
      if (users === 0) {
        window.removeEventListener("uno:audio-settings", applySettings);
        window.removeEventListener("storage", applySettings);
        window.removeEventListener("pointerdown", unlock);
        window.removeEventListener("keydown", unlock);
        document.removeEventListener("visibilitychange", syncMusic);
        music?.pause();
      }
    };
  }, []);
}

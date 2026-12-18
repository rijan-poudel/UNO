import type { Player } from '../types/game';

export const QUIRKY_PLAYER_NAMES = [
  'WildPickle',
  'UnoGoblin',
  'ReverseCat',
  'DrawFourDan',
  'SkippyToast',
  'ChaosNoodle',
  'BluffMuffin',
  'ShuffleDuck',
  'StackAttack',
  'LuckyTaco',
  'TurboPanda',
  'SnackBandit',
  'DizzySloth',
  'WaffleKing',
  'PlotTwist',
  'SpicyMango',
  'FizzWizard',
  'ZeroChill',
  'CardShark',
  'Bamboozle',
  'SillyGoose',
  'VelvetFox',
  'PixelNinja',
  'ToastWizard',
  'DiscoFrog',
  'NoodleBoss',
  'CrispyBean',
  'JollyLlama',
] as const;

export function generateQuirkyPlayerName(): string {
  const pick =
    QUIRKY_PLAYER_NAMES[Math.floor(Math.random() * QUIRKY_PLAYER_NAMES.length)];
  return pick.slice(0, 18);
}

export function resolvePlayerName(
  players: ReadonlyArray<Pick<Player, 'id' | 'name'>>,
  playerId: string,
): string {
  return players.find((player) => player.id === playerId)?.name ?? playerId;
}

// Profile name is shared by setup, quick play, and online rooms.
const PLAYER_NAME_KEY = 'uno.online.playerName';
const PLAYER_NAME_EVENT = 'uno:player-name-updated';
let fallbackPlayerName: string | null = null;
let sessionGeneratedName: string | null = null;

function getOrGenerateDefaultName(): string {
  if (!sessionGeneratedName) {
    sessionGeneratedName = generateQuirkyPlayerName();
  }
  return sessionGeneratedName;
}

export function getPlayerName(fallback?: string): string {
  if (fallbackPlayerName !== null) return fallbackPlayerName;
  try {
    const stored = localStorage.getItem(PLAYER_NAME_KEY)?.trim().slice(0, 18);
    if (stored && stored !== 'You') return stored;
    if (fallback && fallback.trim() && fallback.trim() !== 'You') {
      return fallback.trim().slice(0, 18);
    }
    const generated = getOrGenerateDefaultName();
    try {
      localStorage.setItem(PLAYER_NAME_KEY, generated);
    } catch {
      /* Ignore storage write errors on read. */
    }
    return generated;
  } catch {
    if (fallback && fallback.trim() && fallback.trim() !== 'You') {
      return fallback.trim().slice(0, 18);
    }
    return getOrGenerateDefaultName();
  }
}

export function savePlayerName(value: string): string {
  const trimmed = value.trim().slice(0, 18);
  const name = trimmed || generateQuirkyPlayerName();
  sessionGeneratedName = name;
  try {
    localStorage.setItem(PLAYER_NAME_KEY, name);
    fallbackPlayerName = null;
  } catch {
    fallbackPlayerName = name;
  }
  if (typeof window !== 'undefined')
    window.dispatchEvent(new Event(PLAYER_NAME_EVENT));
  return name;
}

export function subscribePlayerName(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(PLAYER_NAME_EVENT, onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === PLAYER_NAME_KEY || event.key === null) {
      fallbackPlayerName = null;
      onChange();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PLAYER_NAME_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

// Shared saved crew for quick play and the setup editor.
export const DEFAULT_PLAYER_NAMES = [
  'WildPickle',
  'Cleo',
  'Jules',
  'Robin',
  'Frankie',
  'Lou',
];

export function getSavedPlayerNames(): string[] {
  let names = DEFAULT_PLAYER_NAMES.slice(0, 3);
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem('uno.local.playerNames') ?? 'null',
    );
    if (Array.isArray(stored)) {
      const valid = stored
        .filter((name): name is string => typeof name === 'string')
        .slice(0, 6);
      if (valid.length >= 2) names = valid;
    }
  } catch {
    /* Use the default crew if saved data is unavailable. */
  }
  names[0] = getPlayerName(names[0] === 'You' ? undefined : names[0]);
  return names.map(
    (name, i) => name.trim().slice(0, 18) || DEFAULT_PLAYER_NAMES[i],
  );
}

// One readable action history for local tables, online tables and live announcements.
import { getCardLabel } from '../types/card';
import type { GameState, Player } from '../types/game';

export function describeGameAction(
  game: Pick<GameState, 'lastAction'> & {
    players: ReadonlyArray<Pick<Player, 'id' | 'name'>>;
  },
): string {
  const action = game.lastAction;
  const name = (id: string) =>
    game.players.find((player) => player.id === id)?.name ?? 'A player';
  switch (action.type) {
    case 'init':
      return 'Cards dealt. Let’s play.';
    case 'play': {
      let text = `${name(action.playerId)} ${action.declaredUno ? 'called UNO and ' : ''}played ${(action.playedCards ?? [action.card]).map(getCardLabel).join(' and ')}`;
      if (action.discardAllCount)
        text += `, clearing ${action.discardAllCount + 1} cards`;
      if (action.flipped) text += ' · flipped the table!';
      if (action.shuffledHands) text += ' · shuffled all hands';
      if (action.targetId)
        text +=
          action.card.value === 'wildTargetDraw2'
            ? ` · ${name(action.targetId)} draws two`
            : ` · swapped with ${name(action.targetId)}`;
      if (action.chosenColor) text += ` · ${action.chosenColor} is up`;
      return text;
    }
    case 'draw':
      return `${name(action.playerId)} drew ${action.count} ${action.count === 1 ? 'card' : 'cards'}`;
    case 'pass':
      return `${name(action.playerId)} passed`;
    case 'declareUno':
      return `${name(action.playerId)} called UNO!`;
    case 'callOut':
      return `${name(action.callerId)} caught ${name(action.targetId)} · +${action.penalty} ${action.penalty === 1 ? 'card' : 'cards'}`;
    case 'mercyElimination':
      return `${name(action.playerId)} was knocked out by the Mercy Rule.`;
    case 'deadlock':
      return `Nobody could play or draw · ${name(action.playerId)} holds the fewest cards`;
    case 'challenge':
      return `${name(action.challengerId)} challenged ${name(action.offenderId)}’s Draw Four · ${
        action.guilty
          ? `caught bluffing · ${name(action.offenderId)} draws ${action.penalty}`
          : `honest play · ${name(action.challengerId)} draws ${action.penalty}`
      }`;
  }
}

export type ActivitySegment =
  | { kind: 'text'; text: string }
  | { kind: 'player'; text: string; playerIndex: number }
  | {
      kind: 'cardColor';
      text: string;
      color:
        | 'red'
        | 'blue'
        | 'green'
        | 'yellow'
        | 'pink'
        | 'teal'
        | 'orange'
        | 'purple'
        | 'wild';
    }
  | { kind: 'uno'; text: string };

const COLOR_CARD_PATTERN =
  /\b(red|blue|green|yellow|pink|teal|orange|purple)\s+(?:Skip everyone|Skip two|Skip|Reverse|Discard all|Draw one|Draw two|Draw four|Draw five|Flip|\+1|\+2|\+4|\+5|[0-9])\b|\b(Wild(?:\s+reverse\s+draw\s+four|\s+targeted\s+draw\s+two|\s+forced\s+swap|\s+color\s+roulette|\s+draw\s+(?:color|four|six|ten)|\s+skip\s+two|\s+reverse\s+\+4|\s+\+[0-9]+)?|Shuffle hands|Skip everyone|Skip|Reverse|Discard all|Draw one|Draw two|Draw four|Draw five|Flip)\b|\b(red|blue|green|yellow|pink|teal|orange|purple)\b(?=\s+is\s+up)|\b(UNO!|UNO)\b/gi;

function splitColorTokens(chunk: string): ActivitySegment[] {
  const out: ActivitySegment[] = [];
  let lastIndex = 0;
  for (const match of chunk.matchAll(COLOR_CARD_PATTERN)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out.push({ kind: 'text', text: chunk.slice(lastIndex, idx) });
    }
    const raw = match[0];
    if (match[4]) {
      out.push({ kind: 'uno', text: raw });
    } else if (match[1] || match[3]) {
      const colorWord = (match[1] ?? match[3]).toLowerCase() as
        | 'red'
        | 'blue'
        | 'green'
        | 'yellow'
        | 'pink'
        | 'teal'
        | 'orange'
        | 'purple';
      out.push({ kind: 'cardColor', text: raw, color: colorWord });
    } else {
      out.push({ kind: 'cardColor', text: raw, color: 'wild' });
    }
    lastIndex = idx + raw.length;
  }
  if (lastIndex < chunk.length) {
    out.push({ kind: 'text', text: chunk.slice(lastIndex) });
  }
  return out;
}

export function parseActivitySegments(
  entry: string,
  players: ReadonlyArray<Pick<Player, 'id' | 'name'>>,
): ActivitySegment[] {
  if (!players.length) return splitColorTokens(entry);
  // Match longest names first so substrings don't shadow full names.
  const indexed = players
    .map((p, i) => ({ name: p.name, index: i }))
    .filter((p) => p.name.trim().length > 0)
    .sort((a, b) => b.name.length - a.name.length);
  if (!indexed.length) return splitColorTokens(entry);

  const escaped = indexed.map((p) =>
    p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
  );
  const nameRegex = new RegExp(`(?<!\\w)(${escaped.join('|')})(?!\\w)`, 'g');
  const out: ActivitySegment[] = [];
  let lastIndex = 0;

  for (const match of entry.matchAll(nameRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      out.push(...splitColorTokens(entry.slice(lastIndex, idx)));
    }
    const found = indexed.find((p) => p.name === match[0]);
    if (found) {
      out.push({ kind: 'player', text: match[0], playerIndex: found.index });
    } else {
      out.push({ kind: 'text', text: match[0] });
    }
    lastIndex = idx + match[0].length;
  }
  if (lastIndex < entry.length) {
    out.push(...splitColorTokens(entry.slice(lastIndex)));
  }
  return out;
}

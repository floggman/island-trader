import type { DevCardType } from '../core/game/types';

export const DEV_CARD_INFO: Record<DevCardType, { icon: string; name: string }> = {
  knight: { icon: '⚔️', name: 'Ritter' },
  victoryPoint: { icon: '🏆', name: 'Siegpunkt' },
  monopoly: { icon: '💰', name: 'Monopol' },
  roadBuilding: { icon: '🛠️', name: 'Straßenbau' },
  yearOfPlenty: { icon: '✨', name: 'Erfindung' },
};

export const DEV_CARD_ORDER: DevCardType[] = [
  'knight',
  'victoryPoint',
  'roadBuilding',
  'yearOfPlenty',
  'monopoly',
];

export function countCards(cards: readonly DevCardType[]): Record<DevCardType, number> {
  const out: Record<DevCardType, number> = {
    knight: 0,
    victoryPoint: 0,
    monopoly: 0,
    roadBuilding: 0,
    yearOfPlenty: 0,
  };
  for (const c of cards) out[c] += 1;
  return out;
}

/** Returns the card consumed between two hands, if exactly one was played. */
export function removedDevCard(before: readonly DevCardType[], after: readonly DevCardType[]): DevCardType | null {
  const beforeCounts = countCards(before);
  const afterCounts = countCards(after);
  return DEV_CARD_ORDER.find((type) => afterCounts[type] < beforeCounts[type]) ?? null;
}

/** Short effect text shown on the card face */
export const DEV_CARD_SUB: Record<DevCardType, string> = {
  knight: 'Räuber verschieben',
  roadBuilding: '2 kostenlose Straßen',
  yearOfPlenty: '2 freie Rohstoffe',
  monopoly: 'Alle Karten eines Typs',
  victoryPoint: '+1 Siegpunkt',
};

/**
 * Illustrated card markup (styles in ./cards/cards.css).
 * `cls`: 'mini' (hand panel) or 'thumb' (status list) hide title/text.
 */
export function devCardHTML(type: DevCardType, opts: { cls?: 'mini' | 'thumb'; w?: string } = {}): string {
  const info = DEV_CARD_INFO[type];
  if (!info) return '';
  const cls = opts.cls ? ` ${opts.cls}` : '';
  const style = opts.w ? ` style="--w:${opts.w}"` : '';
  const gem = opts.cls ? '' : `<span class="dcard-gem">${info.icon}</span>`;
  return `<div class="dcard${cls}" data-kind="${type}"${style} role="img" aria-label="${info.name}"><div class="dcard-inner"><div class="dcard-title">${info.name}</div><div class="dcard-art">${gem}</div><div class="dcard-text">${DEV_CARD_SUB[type]}<small>Entwicklung</small></div></div></div>`;
}

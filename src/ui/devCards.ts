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

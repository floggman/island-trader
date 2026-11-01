import type { Board } from '../types';

const PIPS: Record<number, number> = {
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  8: 5,
  9: 4,
  10: 3,
  11: 2,
  12: 1,
};

export function pipValue(token: number | null): number {
  if (token === null) return 0;
  return PIPS[token] ?? 0;
}

/** Summe der Wahrscheinlichkeits-Pips aller Landfelder an einer Ecke. */
export function vertexPipSum(board: Board, vertexId: string): number {
  const hexes = board.vertexLand[vertexId] ?? [];
  let sum = 0;
  for (const hk of hexes) sum += pipValue(board.hexes[hk]?.numberToken ?? null);
  return sum;
}

export interface PickTarget {
  hit(x: number, y: number): boolean;
  /** Smaller means closer. Overlapping hits snap to the nearest target. */
  proximity?: (x: number, y: number) => number;
}

/** The hit with the smallest proximity. Later targets win exact ties. */
export function pickClosest<T extends PickTarget>(targets: readonly T[], x: number, y: number): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i];
    if (!target.hit(x, y)) continue;
    const distance = target.proximity?.(x, y) ?? 0;
    if (distance < bestD) {
      best = target;
      bestD = distance;
    }
  }
  return best;
}

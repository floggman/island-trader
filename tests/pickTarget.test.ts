import { describe, expect, it } from 'vitest';
import { pickClosest, type PickTarget } from '../src/render/pickTarget';

function edge(id: string, ax: number, ay: number, bx: number, by: number, radius: number): PickTarget & { id: string } {
  const proximity = (x: number, y: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
  };
  return {
    id,
    proximity,
    hit: (x, y) => proximity(x, y) <= radius,
  };
}

describe('road snap', () => {
  const targets = [
    edge('horizontal', 0, 0, 1, 0, 0.45),
    edge('vertical', 0, 0, 0, 1, 0.45),
  ];

  it('picks the edge the pointer is actually closer to, not the last overlapping hit', () => {
    const hit = pickClosest(targets, 0.7, 0.15);
    expect(hit && 'id' in hit && hit.id).toBe('horizontal');
  });

  it('picks the other edge when the pointer moves toward it', () => {
    const hit = pickClosest(targets, 0.12, 0.7);
    expect(hit && 'id' in hit && hit.id).toBe('vertical');
  });

  it('returns nothing outside every hit radius', () => {
    expect(pickClosest(targets, 2, 2)).toBeNull();
  });
});

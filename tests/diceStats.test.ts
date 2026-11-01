import { describe, expect, it } from 'vitest';
import { summarizeDiceRolls, summarizeResourceProduction } from '../src/core/game/diceStats';
import type { DiceRollRecord } from '../src/core/game/types';

describe('dice stats', () => {
  it('summarizes counts and shares per sum', () => {
    const history: DiceRollRecord[] = [
      { player: 0, dice: [3, 3], sum: 6 },
      { player: 1, dice: [3, 4], sum: 7 },
      { player: 2, dice: [4, 4], sum: 8 },
      { player: 0, dice: [1, 1], sum: 2 },
    ];
    const summary = summarizeDiceRolls(history);
    expect(summary.total).toBe(4);
    expect(summary.bySum.find((s) => s.sum === 6)?.count).toBe(1);
    expect(summary.bySum.find((s) => s.sum === 7)?.count).toBe(1);
    expect(summary.bySum.find((s) => s.sum === 5)?.count).toBe(0);
    expect(summary.bySum.find((s) => s.sum === 6)?.share).toBeCloseTo(0.25);
    expect(summary.bySum.find((s) => s.sum === 7)?.expectedShare).toBeCloseTo(6 / 36);
  });

  it('returns empty summary for no rolls', () => {
    const summary = summarizeDiceRolls([]);
    expect(summary.total).toBe(0);
    expect(summary.bySum.every((s) => s.count === 0)).toBe(true);
  });
});

describe('resource production stats', () => {
  it('sums produced shares and blocked totals', () => {
    const summary = summarizeResourceProduction(
      { wood: 4, brick: 1, sheep: 0, wheat: 3, ore: 2 },
      { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 1 },
    );
    expect(summary.total).toBe(10);
    expect(summary.blockedTotal).toBe(3);
    expect(summary.byResource.find((s) => s.resource === 'wood')?.share).toBeCloseTo(0.4);
    expect(summary.byResource.find((s) => s.resource === 'sheep')?.produced).toBe(0);
  });
});

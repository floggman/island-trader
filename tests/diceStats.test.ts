import { describe, expect, it } from 'vitest';
import { DICE_SUM_WEIGHTS, diceBarHeights, summarizeDiceRolls, summarizeResourceProduction } from '../src/core/game/diceStats';
import type { DiceRollRecord } from '../src/core/game/types';
import { diceBarsHTML } from '../src/ui/diceStats';

function rolls(spec: Array<[sum: number, count: number]>): DiceRollRecord[] {
  const out: DiceRollRecord[] = [];
  for (const [sum, count] of spec) for (let i = 0; i < count; i++) out.push({ player: 0, dice: [1, 1], sum });
  return out;
}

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

describe('dice histogram heights', () => {
  it('projiziert Ist-Werte und Erwartung auf dieselbe Achse', () => {
    // Exakt die theoretische Verteilung (36 Würfe, Häufigkeit == Gewicht): beide Reihen
    // müssen sich decken, sonst liegt die Erwartungsmarkierung auf einer anderen Skala.
    const history = rolls(Object.entries(DICE_SUM_WEIGHTS).map(([sum, w]) => [Number(sum), w] as [number, number]));
    const bars = diceBarHeights(summarizeDiceRolls(history));
    expect(bars).toHaveLength(11);
    for (const b of bars) expect(b.expectedPct).toBe(b.actualPct);
    expect(bars.find((b) => b.sum === 7)?.actualPct).toBe(100);
    expect(bars.find((b) => b.sum === 2)?.actualPct).toBe(17);
  });

  it('lässt keine Markierung über die Achse hinauslaufen, wenn die Erwartung höher liegt als der höchste Ist-Wert', () => {
    // 24 Würfe, gleichmäßig gestreut: höchster Ist-Wert 3, Erwartung für die 7 = 24*6/36 = 4
    const history = rolls([
      [2, 2], [3, 2], [4, 2], [5, 2], [6, 2], [7, 3], [8, 3], [9, 2], [10, 2], [11, 2], [12, 2],
    ]);
    const bars = diceBarHeights(summarizeDiceRolls(history));
    for (const b of bars) {
      expect(b.expectedPct).toBeLessThanOrEqual(100);
      expect(b.actualPct).toBeLessThanOrEqual(100);
    }
    expect(bars.find((b) => b.sum === 7)?.expectedPct).toBe(100);
    expect(bars.find((b) => b.sum === 7)?.actualPct).toBe(75);
  });

  it('liefert ohne Würfe nur Nullen', () => {
    const bars = diceBarHeights(summarizeDiceRolls([]));
    expect(bars.every((b) => b.actualPct === 0 && b.expectedPct === 0)).toBe(true);
  });
});

describe('dice bar markup', () => {
  it('setzt die Erwartung als Linie auf derselben Achse (bottom:), nicht als eigene Höhe', () => {
    const history = rolls(Object.entries(DICE_SUM_WEIGHTS).map(([sum, w]) => [Number(sum), w] as [number, number]));
    const html = diceBarsHTML(history);
    expect(html.match(/dice-bar-expected/g)).toHaveLength(11);
    // Höhe der Linie steckt im CSS (2px); inline wird nur die Position auf der Achse gesetzt.
    expect(html).toContain('class="dice-bar-expected" style="bottom:100%"');
    expect(html).toContain('class="dice-bar-actual" style="height:100%"');
    expect(html).not.toMatch(/dice-bar-expected" style="height:/);
    expect(html).toContain('title="17% erwartet"');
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

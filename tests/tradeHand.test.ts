import { describe, expect, it } from 'vitest';
import { highlightSet, resourceChoiceLabel, tradeHandItems } from '../src/ui/tradeHand';

const bag = { wood: 3, brick: 0, sheep: 1, wheat: 4, ore: 2 };

describe('trade hand strip', () => {
  it('marks empty, selected and short resources', () => {
    const items = tradeHandItems(bag, 'wood', { wood: 4, ore: 1 });
    const byRes = Object.fromEntries(items.map((item) => [item.resource, item]));
    expect(byRes.wood).toMatchObject({ count: 3, selected: true, short: true, empty: false });
    expect(byRes.brick).toMatchObject({ count: 0, empty: true, selected: false, short: false });
    expect(byRes.ore).toMatchObject({ selected: false, short: false, count: 2 });
  });

  it('highlights every resource in a trade bundle', () => {
    const selected = highlightSet({ wood: 2, ore: 1, sheep: 0 });
    expect([...selected]).toEqual(['wood', 'ore']);
  });

  it('includes owned counts in give-option labels', () => {
    expect(resourceChoiceLabel('wheat', 4)).toBe('🌾 Getreide · 4');
    expect(resourceChoiceLabel('ore')).toBe('⛰️ Erz');
  });
});

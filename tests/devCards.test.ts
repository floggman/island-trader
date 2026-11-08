import { describe, expect, it } from 'vitest';
import { removedDevCard } from '../src/ui/devCards';

describe('removedDevCard', () => {
  it('identifies the development card an opponent played', () => {
    expect(removedDevCard(['knight', 'monopoly'], ['monopoly'])).toBe('knight');
  });

  it('does not report a purchase or an unchanged hand as a play', () => {
    expect(removedDevCard(['knight'], ['knight', 'roadBuilding'])).toBeNull();
    expect(removedDevCard(['knight'], ['knight'])).toBeNull();
  });
});
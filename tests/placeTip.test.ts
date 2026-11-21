import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { RES_LABEL } from '../src/core/types';
import { placeTipText } from '../src/ui/placeTip';

describe('place tip', () => {
  const board = generateBoard({ seed: 42 });

  it('names the resources of a settlement spot', () => {
    const id = Object.keys(board.vertexLand).find((vk) => board.vertexLand[vk].length >= 2)!;
    const text = placeTipText(board, id);
    expect(text).not.toBe('');
    expect(text).not.toBe('Küste');
    expect(text.split(' · ').length).toBeGreaterThanOrEqual(2);
  });

  it('names the fields a road touches instead of falling back to Küste', () => {
    const coastal = Object.entries(board.edgeLand).find(([, hexes]) => hexes.length === 1)!;
    const inland = Object.entries(board.edgeLand).find(([, hexes]) => hexes.length === 2)!;
    for (const [id, hexes] of [coastal, inland]) {
      const text = placeTipText(board, id);
      expect(text).not.toBe('Küste');
      for (const hk of hexes) {
        const hex = board.hexes[hk];
        if (hex.terrain === 'desert') expect(text).toContain('Wüste');
        else expect(text).toContain(RES_LABEL[hex.terrain === 'forest' ? 'wood'
          : hex.terrain === 'hills' ? 'brick'
          : hex.terrain === 'pasture' ? 'sheep'
          : hex.terrain === 'fields' ? 'wheat'
          : 'ore']);
      }
    }
  });

  it('returns nothing for an unknown spot', () => {
    expect(placeTipText(board, 'nope')).toBe('');
  });
});

import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { BoardLoadError, loadBoard, saveBoard } from '../src/core/serialize';
import { RESOURCES, hexKey, parseHexKey } from '../src/core/types';

const DIRS = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
] as const;

describe('board generation', () => {
  const board = generateBoard({ seed: 42 });

  it('has exactly 19 land hexes', () => {
    expect(Object.keys(board.hexes)).toHaveLength(19);
  });

  it('uses the official terrain distribution', () => {
    const counts: Record<string, number> = {};
    for (const hex of Object.values(board.hexes)) counts[hex.terrain] = (counts[hex.terrain] ?? 0) + 1;
    expect(counts).toEqual({ forest: 4, pasture: 4, fields: 4, hills: 3, mountains: 3, desert: 1 });
  });

  it('places all 18 number tokens on non-desert hexes', () => {
    const tokens = Object.values(board.hexes)
      .filter((h) => h.numberToken !== null)
      .map((h) => h.numberToken)
      .sort((a, b) => a! - b!);
    expect(tokens).toEqual([2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]);
    const desert = Object.values(board.hexes).find((h) => h.terrain === 'desert')!;
    expect(desert.numberToken).toBeNull();
    for (const h of Object.values(board.hexes)) {
      if (h.numberToken !== null) expect(h.terrain).not.toBe('desert');
    }
  });

  it('never places two red tokens (6/8) on adjacent hexes', () => {
    for (const hex of Object.values(board.hexes)) {
      if (!hex.numberToken || ![6, 8].includes(hex.numberToken)) continue;
      for (const [dq, dr] of DIRS) {
        const neighbor = board.hexes[hexKey({ q: hex.coord.q + dq, r: hex.coord.r + dr })];
        if (neighbor?.numberToken) {
          expect([6, 8]).not.toContain(neighbor.numberToken);
        }
      }
    }
  });

  it('is deterministic for the same seed', () => {
    const a = generateBoard({ seed: 12345 });
    const b = generateBoard({ seed: 12345 });
    expect(a).toEqual(b);
  });

  it('differs between seeds', () => {
    const a = JSON.stringify(generateBoard({ seed: 1 }));
    const b = JSON.stringify(generateBoard({ seed: 2 }));
    expect(a).not.toBe(b);
  });

  it('has exactly 9 ports with correct types and distinct vertices', () => {
    expect(board.ports).toHaveLength(9);
    const generic = board.ports.filter((p) => p.resource === null && p.ratio === 3);
    expect(generic).toHaveLength(4);
    for (const res of RESOURCES) {
      expect(board.ports.filter((p) => p.resource === res && p.ratio === 2)).toHaveLength(1);
    }
    const seen = new Set<string>();
    for (const port of board.ports) {
      for (const v of port.vertices) {
        expect(seen.has(v)).toBe(false);
        seen.add(v);
      }
      expect(board.vertices).toContain(port.vertices[0]);
      expect(board.vertices).toContain(port.vertices[1]);
    }
  });

  it('builds the official graph: 54 vertices, 72 edges, consistent incidence', () => {
    expect(board.vertices).toHaveLength(54);
    expect(Object.keys(board.edges)).toHaveLength(72);
    // Euler for a disk: V - E + F = 1 (F = 19 hex faces)
    expect(board.vertices.length - Object.keys(board.edges).length + 19).toBe(1);
    // Every hex corner incidence must be accounted for: 19 hexes x 6 corners = 114
    const vertexIncidence = Object.values(board.vertexLand).reduce((sum, h) => sum + h.length, 0);
    expect(vertexIncidence).toBe(114);
    const edgeIncidence = Object.values(board.edgeLand).reduce((sum, h) => sum + h.length, 0);
    expect(edgeIncidence).toBe(114);
    // Every edge endpoint must exist and edges must be bidirectionally consistent
    for (const [id, [a, b]] of Object.entries(board.edges)) {
      expect(id).toBe([a, b].sort().join('|'));
      expect(board.vertices).toContain(a);
      expect(board.vertices).toContain(b);
      expect(board.edgeLand[id].length).toBeGreaterThanOrEqual(1);
      expect(board.edgeLand[id].length).toBeLessThanOrEqual(2);
    }
    // Coastal edges touch exactly 1 land hex
    const coastalCount = Object.values(board.edgeLand).filter((h) => h.length === 1).length;
    expect(coastalCount).toBe(30);
  });
});

describe('number tokens', () => {
  const boards = Array.from({ length: 200 }, (_, seed) => generateBoard({ seed: seed + 1 }));

  it('never puts 6/8 or two equal numbers on neighbouring hexes', () => {
    for (const b of boards) {
      for (const hex of Object.values(b.hexes)) {
        if (hex.numberToken === null) continue;
        for (const [dq, dr] of DIRS) {
          const n = b.hexes[hexKey({ q: hex.coord.q + dq, r: hex.coord.r + dr })]?.numberToken ?? null;
          if (n === null) continue;
          expect(n).not.toBe(hex.numberToken);
          if ([6, 8].includes(hex.numberToken)) expect([6, 8]).not.toContain(n);
        }
      }
    }
  });

  it('shuffles the numbers instead of following a fixed order', () => {
    // With a fixed spiral the centre hex always got the last token (11)
    const centre = new Set(boards.map((b) => b.hexes['0,0'].numberToken).filter((n) => n !== null));
    expect(centre.size).toBeGreaterThanOrEqual(8);
    // Boards with the desert on the same hex still get different number layouts
    const layouts = new Set(
      boards
        .filter((b) => b.hexes['0,0'].terrain === 'desert')
        .map((b) => JSON.stringify(Object.keys(b.hexes).sort().map((k) => b.hexes[k].numberToken))),
    );
    const sameDesert = boards.filter((b) => b.hexes['0,0'].terrain === 'desert').length;
    expect(sameDesert).toBeGreaterThan(3);
    expect(layouts.size).toBe(sameDesert);
  });
});

describe('serialization', () => {
  it('round-trips save -> load losslessly', () => {
    const board = generateBoard({ seed: 777 });
    const restored = loadBoard(saveBoard(board));
    expect(restored).toEqual(board);
  });

  it('rejects garbage input', () => {
    expect(() => loadBoard('not json')).toThrow(BoardLoadError);
    expect(() => loadBoard('{}')).toThrow(BoardLoadError);
    expect(() => loadBoard(JSON.stringify({ version: 99 }))).toThrow(BoardLoadError);
  });

  it('rejects invalid number tokens', () => {
    const board = generateBoard({ seed: 1 });
    const json = saveBoard(board);
    const data = JSON.parse(json);
    const someKey = Object.keys(data.hexes)[0];
    data.hexes[someKey].numberToken = 7;
    expect(() => loadBoard(JSON.stringify(data))).toThrow(BoardLoadError);
  });
});

describe('hex keys', () => {
  it('round-trips coordinates', () => {
    const c = { q: -3, r: 12 };
    expect(parseHexKey(hexKey(c))).toEqual(c);
  });
});

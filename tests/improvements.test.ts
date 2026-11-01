import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { GameEngine } from '../src/core/game/engine';
import { vertexPipSum, pipValue } from '../src/core/game/pips';
import { parseSave } from '../src/ui/gameSave';
import { computeFit } from '../2d/src/render/fitCamera';

describe('pips', () => {
  it('kennt die Catan-Pips', () => {
    expect(pipValue(6)).toBe(5);
    expect(pipValue(8)).toBe(5);
    expect(pipValue(2)).toBe(1);
    expect(pipValue(null)).toBe(0);
    expect(pipValue(7)).toBe(0);
  });

  it('summiert die angrenzenden Felder einer Ecke', () => {
    const board = generateBoard({ seed: 7 });
    const id = board.vertices[0];
    const manual = (board.vertexLand[id] ?? []).reduce(
      (sum, hk) => sum + pipValue(board.hexes[hk]?.numberToken ?? null),
      0,
    );
    expect(vertexPipSum(board, id)).toBe(manual);
  });
});

describe('fit', () => {
  it('nutzt die sichere Fläche und zentriert das Brett', () => {
    const fit = computeFit(
      412,
      915,
      { minX: -6, minY: -5, maxX: 6, maxY: 5 },
      { top: 180, right: 12, bottom: 160, left: 12 },
      10,
    );
    const safeW = 412 - 12 - 12 - 20;
    expect(fit.scale).toBeCloseTo(safeW / 12, 5);
    expect(fit.scale * 12).toBeGreaterThan(412 * 0.85);
  });
});

describe('spielstand', () => {
  it('stellt RNG, Stapel und Zustand wieder her', () => {
    const board = generateBoard({ seed: 3 });
    const engine = new GameEngine(board, [{ name: 'A' }, { name: 'B' }], 3, { calmFirstRound: true });
    const before = engine.takeSnapshot();
    const next = engine.takeSnapshot();
    expect(next.rng).toBe(before.rng);
    engine.loadSnapshot(before);
    expect(engine.state.phase).toBe('setup');
    expect(engine.takeSnapshot().devDeck).toEqual(before.devDeck);
    const raw = JSON.stringify({
      version: 1,
      difficulty: 'easy',
      snapshot: before,
    });
    expect(parseSave(raw)?.difficulty).toBe('easy');
    const over = structuredClone(before);
    over.state.phase = 'gameOver';
    over.state.winner = 0;
    expect(parseSave(JSON.stringify({ version: 1, difficulty: 'normal', snapshot: over }))).toBeNull();
    expect(parseSave('nicht json')).toBeNull();
  });
});

describe('kamera-box', () => {
  it('hält den Maßstab innerhalb der sicheren Höhe, wenn sie knapper ist', () => {
    const fit = computeFit(
      1280,
      860,
      { minX: -7, minY: -6, maxX: 7, maxY: 6 },
      { top: 140, right: 16, bottom: 40, left: 16 },
      10,
    );
    const safeH = 860 - 140 - 40 - 20;
    expect(fit.scale).toBeCloseTo(Math.min((1280 - 32 - 20) / 14, safeH / 12), 5);
  });
});

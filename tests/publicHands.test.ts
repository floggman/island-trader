import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { GameEngine, type EngineSnapshot } from '../src/core/game/engine';
import { botSetupPlace, botTurnStep } from '../src/core/game/bot';
import { RESOURCES, type ResourceType } from '../src/core/types';
import { DICE_TUMBLE_MS, DICE_TUMBLE_REDUCED_MS, diceSettleMs } from '../src/ui/resourceAnim';
import { resolveDiscards } from './helpers';

function setupGame(seed: number): GameEngine {
  const board = generateBoard({ seed });
  const engine = new GameEngine(board, [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed);
  let guard = 0;
  while (engine.isSetupTurn() && guard++ < 100) botSetupPlace(engine, 'hard');
  return engine;
}

function bag(values: Partial<Record<ResourceType, number>>): Record<ResourceType, number> {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, ...values };
}

function expectConsistent(engine: GameEngine): void {
  for (const p of engine.state.players) {
    const view = engine.state.publicHands[p.id];
    const sum = RESOURCES.reduce((total, r) => total + view[r], 0);
    const size = RESOURCES.reduce((total, r) => total + p.resources[r], 0);
    expect(sum).toBeCloseTo(size, 6);
    for (const r of RESOURCES) expect(view[r]).toBeGreaterThanOrEqual(0);
  }
}

describe('public hand view', () => {
  it('matches the real hands after setup, because every gain was public', () => {
    const engine = setupGame(11);
    for (const p of engine.state.players) {
      for (const r of RESOURCES) expect(engine.state.publicHands[p.id][r]).toBeCloseTo(p.resources[r], 9);
    }
  });

  it('stays consistent with every hand size through whole bot games', () => {
    for (const seed of [3, 17, 42]) {
      const engine = setupGame(seed);
      let guard = 0;
      while (engine.state.winner === null && guard++ < 6000) {
        resolveDiscards(engine);
        const acted = botTurnStep(engine, 'hard');
        if (!acted && engine.state.phase === 'main') engine.endTurn();
        expectConsistent(engine);
      }
      expect(engine.state.winner).not.toBeNull();
    }
  });

  it('does not reveal which card a steal moved', () => {
    const engine = setupGame(7);
    const s = engine.state;
    s.current = 0;
    s.phase = 'robber';
    s.dice = [3, 4];
    s.stealCandidates = [1];
    s.players[0].resources = bag({});
    s.publicHands[0] = bag({});
    s.players[1].resources = bag({ wood: 1, ore: 1 });
    s.publicHands[1] = bag({ wood: 1, ore: 1 });
    engine.steal(1);
    expect(s.publicHands[0].wood).toBeCloseTo(0.5, 9);
    expect(s.publicHands[0].ore).toBeCloseTo(0.5, 9);
    expect(s.publicHands[1].wood).toBeCloseTo(0.5, 9);
    expect(s.publicHands[1].ore).toBeCloseTo(0.5, 9);
  });

  it('lets a monopoly bot choose by what the table saw, not by hidden cards', () => {
    const engine = setupGame(5);
    const s = engine.state;
    s.phase = 'main';
    s.current = 1;
    s.dice = [3, 4];
    s.playedDevThisTurn = false;
    s.players[1].devCards = ['monopoly'];
    // Hidden truth: player 0 hoards ore. The table believes it is wheat.
    s.players[0].resources = bag({ ore: 5 });
    s.publicHands[0] = bag({ wheat: 5 });
    s.players[2].resources = bag({});
    s.publicHands[2] = bag({});
    botTurnStep(engine, 'hard');
    expect(s.lastMonopoly?.resource).toBe('wheat');
  });

  it('loads saves from before the public view and the removed calm-first-round option', () => {
    const engine = setupGame(9);
    const snap = structuredClone(engine.takeSnapshot()) as EngineSnapshot & { calmFirstRound?: boolean };
    delete (snap.state as { publicHands?: unknown }).publicHands;
    snap.calmFirstRound = true;
    const restored = new GameEngine(snap.state.board, snap.state.players.map((p) => ({ name: p.name })), 1);
    restored.loadSnapshot(snap);
    expectConsistent(restored);
  });
});

describe('dice settle wait', () => {
  it('waits for the tumble, and only briefly with reduced motion', () => {
    expect(diceSettleMs(false)).toBeGreaterThan(DICE_TUMBLE_MS);
    expect(diceSettleMs(true)).toBeGreaterThan(DICE_TUMBLE_REDUCED_MS);
    expect(diceSettleMs(true)).toBeLessThan(500);
  });
});

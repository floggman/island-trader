import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { GameEngine } from '../src/core/game/engine';
import { botSetupPlace, botTurnStep } from '../src/core/game/bot';
import { RESOURCES } from '../src/core/types';
import { summarizeGame } from '../src/ui/gameOverStats';
import { resolveDiscards } from './helpers';

function playBotGame(seed: number): GameEngine {
  const engine = new GameEngine(generateBoard({ seed }), [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed);
  let guard = 0;
  while (engine.isSetupTurn() && guard++ < 300) botSetupPlace(engine, 'hard');
  let guard2 = 0;
  while (engine.state.winner === null && guard2++ < 3000) {
    if (engine.state.phase === 'discard') {
      resolveDiscards(engine);
      continue;
    }
    if (engine.state.pendingTradeOffer) {
      engine.resolvePendingTrade(true);
      continue;
    }
    if (!botTurnStep(engine, 'hard')) {
      if (engine.state.phase === 'main') engine.endTurn();
      else if (engine.state.phase !== 'gameOver') break;
    }
  }
  return engine;
}

const sumRes = (r: Record<string, number>) => RESOURCES.reduce((a, k) => a + r[k], 0);

describe('end-of-game statistics', () => {
  it('per-player counters add up to the global totals', () => {
    for (const seed of [3, 11, 27]) {
      const engine = playBotGame(seed);
      const s = engine.state;
      expect(s.winner).not.toBeNull();
      for (const r of RESOURCES) {
        expect(s.playerStats.reduce((a, p) => a + p.produced[r], 0)).toBe(s.productionTotals[r]);
        expect(s.playerStats.reduce((a, p) => a + p.blocked[r], 0)).toBe(s.blockedProduction[r]);
      }
      const made = s.playerStats.reduce((a, p) => a + p.stealsMade, 0);
      const suffered = s.playerStats.reduce((a, p) => a + p.stealsSuffered, 0);
      expect(made).toBe(suffered);
      // Every player trade is counted for both partners
      expect(s.playerStats.reduce((a, p) => a + p.playerTrades, 0) % 2).toBe(0);
    }
  });

  it('summary ranks the winner first and explains every victory point', () => {
    const engine = playBotGame(11);
    const g = summarizeGame(engine);
    expect(g.players[0].id).toBe(engine.state.winner);
    expect(g.players[0].winner).toBe(true);
    expect(g.players[0].vp).toBeGreaterThanOrEqual(g.goal);
    for (const p of g.players) {
      expect(p.vpParts.reduce((a, v) => a + v.points, 0)).toBe(p.vp);
      expect(p.producedTotal).toBe(sumRes(engine.state.playerStats[p.id].produced));
    }
    expect(g.turns).toBe(engine.state.rollHistory.length);
    expect(g.topSum?.count).toBeGreaterThan(0);
  });

  it('counts bank trades, player trades and steals', () => {
    const engine = new GameEngine(generateBoard({ seed: 5 }), [{ name: 'A' }, { name: 'B' }], 5);
    while (engine.isSetupTurn()) botSetupPlace(engine, 'hard');
    engine.state.phase = 'main';
    engine.state.current = 0;
    const p0 = engine.state.players[0].resources;
    const p1 = engine.state.players[1].resources;
    Object.assign(p0, { wood: 8, brick: 0, sheep: 0, wheat: 0, ore: 0 });
    Object.assign(p1, { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 3 });
    engine.tradeBank(0, 'wood', 'wheat');
    engine.tradePlayers(0, 1, { wood: 1 }, { ore: 1 });
    expect(engine.state.playerStats[0]).toMatchObject({ bankTrades: 1, playerTrades: 1 });
    expect(engine.state.playerStats[1]).toMatchObject({ bankTrades: 0, playerTrades: 1 });

    engine.state.phase = 'robber';
    engine.state.stealCandidates = [1];
    engine.steal(1);
    expect(engine.state.playerStats[0].stealsMade).toBe(1);
    expect(engine.state.playerStats[1].stealsSuffered).toBe(1);
  });

  it('old saves without statistics load with empty counters', () => {
    const engine = new GameEngine(generateBoard({ seed: 2 }), [{ name: 'A' }, { name: 'B' }], 2);
    const snap = engine.takeSnapshot();
    delete (snap.state as Partial<typeof snap.state>).playerStats;
    const restored = new GameEngine(generateBoard({ seed: 2 }), [{ name: 'A' }, { name: 'B' }], 2);
    restored.loadSnapshot(snap);
    expect(restored.state.playerStats).toHaveLength(2);
    expect(sumRes(restored.state.playerStats[0].produced)).toBe(0);
    expect(() => summarizeGame(restored)).not.toThrow();
  });
});

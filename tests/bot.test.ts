import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { GameEngine } from '../src/core/game/engine';
import { botSetupPlace, botTurnStep, humanAcceptsTrade, vertexScore, botCounterOffer } from '../src/core/game/bot';
import type { BotDifficulty } from '../src/core/game/difficulty';
import { RESOURCES } from '../src/core/types';
import { resolveDiscards, revealHands } from './helpers';

function playBotGame(seed: number, difficulty: BotDifficulty = 'hard'): GameEngine {
  const board = generateBoard({ seed });
  const engine = new GameEngine(board, [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed);

  let guard = 0;
  while (engine.isSetupTurn() && guard++ < 300) {
    botSetupPlace(engine, difficulty);
  }
  expect(engine.isSetupTurn()).toBe(false);

  let guard2 = 0;
  while (engine.state.winner === null && guard2++ < 3000) {
    if (engine.state.phase === 'discard') {
      resolveDiscards(engine);
      continue;
    }
    const acted = botTurnStep(engine, difficulty);
    if (!acted) {
      if (engine.state.phase === 'main') engine.endTurn();
      else if (engine.state.phase !== 'gameOver') break; // stuck - would hang the UI too
    }
  }
  return engine;
}

function playSetup(seed: number): GameEngine {
  const board = generateBoard({ seed });
  const engine = new GameEngine(board, [{ name: 'A' }, { name: 'B' }, { name: 'C' }], seed);
  let guard = 0;
  while (engine.isSetupTurn() && guard++ < 300) {
    botSetupPlace(engine, 'hard');
  }
  expect(engine.isSetupTurn()).toBe(false);
  return engine;
}

describe('bot AI', () => {
  it('bots finish a full game with a winner', () => {
    const engine = playBotGame(42);
    expect(engine.state.winner).not.toBeNull();
    expect(engine.totalVP(engine.state.winner!)).toBeGreaterThanOrEqual(10);
  });

  it('multiple seeds all finish', () => {
    for (const seed of [1, 7, 123, 98765]) {
      const engine = playBotGame(seed);
      expect(engine.state.winner, `seed ${seed}`).not.toBeNull();
    }
  });

  it('easy bots still finish a game', () => {
    const engine = playBotGame(42, 'easy');
    expect(engine.state.winner).not.toBeNull();
  });

  it('bots place all setup buildings', () => {
    const engine = playBotGame(5);
    expect(Object.keys(engine.state.vertexBuildings).length).toBeGreaterThanOrEqual(6); // at least setup: 3 players x 2
  });

  it('bots use development cards and trading (state evolves beyond dice)', () => {
    const engine = playBotGame(42);
    const totalDev = engine.state.players.reduce(
      (sum, p) => sum + p.devCards.length + p.playedKnights,
      0
    );
    expect(totalDev).toBeGreaterThan(0);
  });

  it('values harbors when scoring vertices', () => {
    const board = generateBoard({ seed: 1 });
    const engine = new GameEngine(board, [{ name: 'A' }, { name: 'B' }], 1);
    const portV = board.ports[0].vertices[0];
    const withPort = vertexScore(engine, portV);
    engine.state.board.ports = [];
    const withoutPort = vertexScore(engine, portV);
    expect(withPort).toBeGreaterThan(withoutPort);
  });

  it('hard bot expands with a road when it cannot settle yet', () => {
    let found = false;
    for (let seed = 1; seed <= 80 && !found; seed++) {
      const engine = playSetup(seed);
      for (const me of [0, 1, 2]) {
        if (engine.validSettlementSpots(me).length > 0) continue;
        if (engine.validRoadSpots(me).length === 0) continue;
        for (const r of RESOURCES) engine.state.players[me].resources[r] = 0;
        engine.state.players[me].resources.wood = 1;
        engine.state.players[me].resources.brick = 1;
        engine.state.phase = 'main';
        engine.state.current = me;
        engine.state.playedDevThisTurn = true;
        const roadsBefore = Object.keys(engine.state.roadOwners).length;
        const acted = botTurnStep(engine, 'hard');
        expect(acted).toBe(true);
        expect(Object.keys(engine.state.roadOwners).length).toBe(roadsBefore + 1);
        found = true;
        break;
      }
    }
    expect(found).toBe(true);
  });

  it('hard bot plays the road-building card', () => {
    const engine = playSetup(11);
    const me = 1;
    engine.state.phase = 'main';
    engine.state.current = me;
    engine.state.playedDevThisTurn = false;
    engine.state.dice = [2, 3];
    engine.state.freeRoads = 0;
    for (const r of RESOURCES) engine.state.players[me].resources[r] = 0;
    engine.state.players[me].devCards = ['roadBuilding'];
    engine.state.players[me].newDevCards = [];
    expect(engine.validRoadSpots(me).length).toBeGreaterThan(0);
    const acted = botTurnStep(engine, 'hard');
    expect(acted).toBe(true);
    expect(engine.state.freeRoads).toBe(2);
    expect(engine.state.players[me].devCards).not.toContain('roadBuilding');
  });

  it('bot trades with the human when both sides benefit', () => {
    const engine = playSetup(5);
    const bot = 1;
    engine.state.phase = 'main';
    engine.state.current = bot;
    engine.state.dice = [3, 4];
    engine.state.playedDevThisTurn = true;
    engine.state.players[bot].settlementsLeft = 0;
    engine.state.players[bot].citiesLeft = 0;
    engine.state.players[bot].roadsLeft = 0;
    engine.state.players[bot].devCards = [];
    engine.state.players[bot].newDevCards = [];
    for (const r of RESOURCES) {
      engine.state.players[bot].resources[r] = 0;
      engine.state.players[0].resources[r] = 0;
    }
    engine.state.players[bot].resources.wood = 4;
    engine.state.players[bot].resources.brick = 1;
    engine.state.players[bot].resources.sheep = 1;
    engine.state.players[bot].resources.wheat = 1;
    engine.state.players[0].resources.ore = 2;
    engine.state.players[0].resources.wheat = 2;
    engine.state.players[0].resources.sheep = 1;
    revealHands(engine);

    expect(humanAcceptsTrade(engine, { wood: 2 }, { ore: 1 }, 'normal')).toBe(true);
    const acted = botTurnStep(engine, 'normal');
    expect(acted).toBe(true);
    expect(engine.state.players[bot].resources.ore).toBeGreaterThan(0);
    expect(engine.state.players[0].resources.wood).toBeGreaterThan(0);
  });

  it('pauses for the human instead of auto-trading when asked', () => {
    const engine = playSetup(5);
    const bot = 1;
    engine.state.phase = 'main';
    engine.state.current = bot;
    engine.state.dice = [3, 4];
    engine.state.playedDevThisTurn = true;
    engine.state.players[bot].settlementsLeft = 0;
    engine.state.players[bot].citiesLeft = 0;
    engine.state.players[bot].roadsLeft = 0;
    engine.state.players[bot].devCards = [];
    engine.state.players[bot].newDevCards = [];
    for (const r of RESOURCES) {
      engine.state.players[bot].resources[r] = 0;
      engine.state.players[0].resources[r] = 0;
    }
    engine.state.players[bot].resources.wood = 4;
    engine.state.players[bot].resources.brick = 1;
    engine.state.players[bot].resources.sheep = 1;
    engine.state.players[bot].resources.wheat = 1;
    engine.state.players[0].resources.ore = 2;
    engine.state.players[0].resources.wheat = 2;
    engine.state.players[0].resources.sheep = 1;
    revealHands(engine);

    const woodBefore = engine.state.players[0].resources.wood;
    const acted = botTurnStep(engine, 'normal', { pauseHumanTrades: true });
    expect(acted).toBe(true);
    expect(engine.state.pendingTradeOffer).not.toBeNull();
    expect(engine.state.players[0].resources.wood).toBe(woodBefore);

    engine.resolvePendingTrade(false);
    expect(engine.state.pendingTradeOffer).toBeNull();
    expect(engine.state.players[0].resources.wood).toBe(woodBefore);
    expect(engine.state.playerTradeResolvedThisTurn).toBe(true);

    const again = botTurnStep(engine, 'normal', { pauseHumanTrades: true });
    expect(engine.state.pendingTradeOffer).toBeNull();
    expect(again).toBe(false);
  });

  it('botCounterOffer names a price for what the human wants', () => {
    const engine = playSetup(5);
    const bot = 1;
    for (const r of RESOURCES) {
      engine.state.players[bot].resources[r] = 0;
      engine.state.players[0].resources[r] = 0;
    }
    engine.state.players[bot].resources.ore = 2;
    engine.state.players[bot].resources.brick = 1;
    engine.state.players[bot].resources.sheep = 1;
    engine.state.players[bot].resources.wheat = 1;
    engine.state.players[0].resources.wood = 3;
    revealHands(engine);

    const offer = botCounterOffer(engine, bot, { ore: 1 }, 'normal');
    expect(offer).not.toBeNull();
    expect(offer!.receive.ore).toBe(1);
    expect(offer!.give.wood).toBeGreaterThanOrEqual(1);
  });

  it('botCounterOffer declines when the bot lacks the resource', () => {
    const engine = playSetup(5);
    const bot = 1;
    for (const r of RESOURCES) {
      engine.state.players[bot].resources[r] = 0;
      engine.state.players[0].resources[r] = 0;
    }
    engine.state.players[0].resources.wood = 3;
    revealHands(engine);
    expect(botCounterOffer(engine, bot, { ore: 1 }, 'normal')).toBeNull();
  });
});

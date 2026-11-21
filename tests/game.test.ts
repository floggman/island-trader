import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { GameEngine, IllegalMoveError } from '../src/core/game/engine';
import { longestRoadLength } from '../src/core/game/longestRoad';
import { RESOURCES, ResourceType } from '../src/core/types';
import { resolveDiscards } from './helpers';

const NAMES = ['Rot', 'Blau', 'Gelb'];

function newGame(seed = 42) {
  const board = generateBoard({ seed });
  return { engine: new GameEngine(board, NAMES.map((name) => ({ name })), seed), board };
}

function parseV(id: string): [number, number] {
  const [x, y] = id.split('_').map(Number);
  return [x, y];
}

/** Picks the valid spot with maximum distance to every existing building */
function spreadSpot(engine: GameEngine, spots: string[]): string {
  const buildings = Object.keys(engine.state.vertexBuildings).map(parseV);
  let best = spots[0];
  let bestScore = -1;
  for (const s of spots) {
    const [x, y] = parseV(s);
    let minD = Infinity;
    for (const [bx, by] of buildings) minD = Math.min(minD, Math.hypot(x - bx, y - by));
    if (minD > bestScore) {
      bestScore = minD;
      best = s;
    }
  }
  return best;
}

function playSetup(engine: GameEngine) {
  let guard = 0;
  while (engine.isSetupTurn() && guard++ < 100) {
    const p = engine.currentPlayer();
    engine.placeSettlement(spreadSpot(engine, engine.validSettlementSpots(p.id)));
    const roads = engine.currentValidRoadSpots();
    expect(roads.length).toBeGreaterThan(0);
    engine.placeSetupRoad(roads[0]);
  }
}

/** Setup road that points AWAY from existing buildings (far endpoint) */
function outwardRoad(engine: GameEngine, roads: string[]): string {
  const buildings = Object.keys(engine.state.vertexBuildings).map(parseV);
  let best = roads[0];
  let bestScore = -1;
  for (const r of roads) {
    const [a, b] = engine.state.board.edges[r];
    for (const v of [a, b]) {
      if (engine.state.vertexBuildings[v]) continue;
      const [x, y] = parseV(v);
      let minD = Infinity;
      for (const [bx, by] of buildings) minD = Math.min(minD, Math.hypot(x - bx, y - by));
      if (minD > bestScore) {
        bestScore = minD;
        best = r;
      }
    }
  }
  return best;
}

function playSetupSpread(engine: GameEngine): boolean {
  let guard = 0;
  while (engine.isSetupTurn() && guard++ < 100) {
    const p = engine.currentPlayer();
    const spots = engine.validSettlementSpots(p.id);
    if (spots.length === 0) return false;
    engine.placeSettlement(spreadSpot(engine, spots));
    const roads = engine.currentValidRoadSpots();
    if (roads.length === 0) return false;
    engine.placeSetupRoad(outwardRoad(engine, roads));
  }
  return true;
}

function setResources(engine: GameEngine, id: number, res: Partial<Record<ResourceType, number>>) {
  const p = engine.state.players[id];
  for (const r of RESOURCES) p.resources[r] = res[r] ?? 0;
}

const totalCards = (engine: GameEngine, id: number) =>
  Object.values(engine.state.players[id].resources).reduce((a, b) => a + b, 0);

function resolveRoll(engine: GameEngine) {
  engine.roll();
  if (engine.state.phase === 'discard') resolveDiscards(engine);
  if (engine.state.phase === 'robber') {
    engine.moveRobber(Object.keys(engine.state.board.hexes).find((h) => h !== engine.state.robberHex)!);
    if (engine.state.stealCandidates.length > 0) engine.steal(engine.state.stealCandidates[0]);
  }
}

describe('setup phase', () => {
  it('follows snake order and ends in roll phase', () => {
    const { engine } = newGame();
    expect(engine.setupPlayer()).toBe(0);
    engine.placeSettlement(engine.validSettlementSpots(0)[0]);
    engine.placeSetupRoad(engine.validRoadSpots(0)[0]);
    expect(engine.currentPlayer().id).toBe(1);
    playSetup(engine);
    expect(engine.isSetupTurn()).toBe(false);
    expect(engine.state.phase).toBe('roll');
    expect(Object.keys(engine.state.vertexBuildings)).toHaveLength(6);
    expect(Object.keys(engine.state.roadOwners)).toHaveLength(6);
  });

  it('grants starting resources on second-round settlements', () => {
    const { engine } = newGame();
    const n = engine.state.players.length;
    let step = 0;
    while (engine.isSetupTurn()) {
      const p = engine.currentPlayer();
      engine.placeSettlement(spreadSpot(engine, engine.validSettlementSpots(p.id)));
      if (step >= n) expect(totalCards(engine, p.id)).toBeGreaterThanOrEqual(1); // desert possible
      engine.placeSetupRoad(engine.currentValidRoadSpots()[0]);
      step++;
    }
  });

  it('enforces distance rule between settlements', () => {
    const { engine } = newGame();
    engine.placeSettlement(engine.validSettlementSpots(0)[0]);
    const first = Object.keys(engine.state.vertexBuildings)[0];
    const neighborsOfFirst = Object.entries(engine.state.board.edges)
      .filter(([, [a, b]]) => a === first || b === first)
      .flatMap(([, [a, b]]) => [a, b]);
    for (const nv of neighborsOfFirst) {
      expect(engine.validSettlementSpots(1)).not.toContain(nv);
    }
  });

  it('cannot place another setup settlement before the road', () => {
    const { engine } = newGame();
    const first = engine.validSettlementSpots(0)[0];
    engine.placeSettlement(first);
    expect(engine.state.pendingSetupVertex).toBe(first);
    const second = engine.validSettlementSpots(0).find((v) => v !== first);
    expect(second).toBeDefined();
    expect(() => engine.placeSettlement(second!)).toThrow(/Straße/);
  });
});

describe('rolling & resources', () => {
  it('records each roll in rollHistory', () => {
    const { engine } = newGame();
    playSetup(engine);
    resolveRoll(engine);
    expect(engine.state.rollHistory).toHaveLength(1);
    const roll = engine.state.rollHistory[0];
    expect(roll.player).toBe(0);
    expect(roll.dice[0] + roll.dice[1]).toBe(roll.sum);
    expect(engine.state.dice).toEqual(roll.dice);
  });

  it('distributes resources matching dice sum (delta check)', () => {
    const { engine } = newGame();
    playSetup(engine);
    for (const p of engine.state.players) setResources(engine, p.id, {});
    resolveRoll(engine);
    const dice = engine.state.dice!;
    if (dice[0] + dice[1] === 7) {
      expect(engine.state.phase).toBe('robber');
      return;
    }
    expect(engine.state.phase).toBe('main');
    const sum = dice[0] + dice[1];
    const expected = [0, 0, 0];
    const resMap: Record<string, ResourceType> = {
      forest: 'wood', hills: 'brick', pasture: 'sheep', fields: 'wheat', mountains: 'ore',
    };
    for (const [hk, hex] of Object.entries(engine.state.board.hexes)) {
      if (hex.numberToken !== sum || hk === engine.state.robberHex) continue;
      const res = resMap[hex.terrain];
      if (!res) continue;
      for (const [vk, b] of Object.entries(engine.state.vertexBuildings)) {
        if (engine.state.board.vertexLand[vk]?.includes(hk)) {
          expected[b.player] += b.city ? 2 : 1;
        }
      }
    }
    expected.forEach((amount, pid) => expect(totalCards(engine, pid)).toBe(amount));
    const produced = RESOURCES.reduce((sum, r) => sum + engine.state.productionTotals[r], 0);
    expect(produced).toBe(expected.reduce((a, b) => a + b, 0));
  });

  it('on a 7-roll: discard phase then robber', () => {
    const { engine } = newGame(3);
    playSetup(engine);
    setResources(engine, 1, { wood: 9 });
    let hitSeven = false;
    let guard = 0;
    while (guard++ < 500 && engine.state.phase !== 'gameOver') {
      if (engine.state.phase === 'roll') {
        setResources(engine, 1, { wood: 9 });
        engine.roll();
        const d = engine.state.dice!;
        if (d[0] + d[1] === 7) {
          hitSeven = true;
          break;
        }
        void d;
      } else if (engine.state.phase === 'main') {
        engine.endTurn();
      }
    }
    if (!hitSeven) return;
    expect(engine.state.phase).toBe('discard');
    resolveDiscards(engine);
    expect(engine.state.phase).toBe('robber');
    const kept = totalCards(engine, 1);
    expect(kept).toBe(5);
    for (let id = 0; id < engine.state.players.length; id++) {
      if (id === 1) continue;
      expect(totalCards(engine, id)).toBeLessThanOrEqual(7);
    }
    const target = Object.keys(engine.state.board.hexes).find((h) => h !== engine.state.robberHex)!;
    engine.moveRobber(target);
    expect(engine.state.robberHex).toBe(target);
  });

  it('human can choose which resources to discard', () => {
    const { engine } = newGame();
    playSetup(engine);
    setResources(engine, 0, { wood: 6, brick: 4 });
    engine.state.phase = 'discard';
    engine.state.discardQueue = [{ player: 0, count: 5 }];
    engine.discardResources(0, { wood: 2, brick: 3 });
    expect(engine.state.phase).toBe('robber');
    expect(engine.state.players[0].resources).toEqual({
      wood: 4,
      brick: 1,
      sheep: 0,
      wheat: 0,
      ore: 0,
    });
  });
});

describe('building', () => {
  function readyToBuild() {
    const engine = newGame(1).engine;
    expect(playSetupSpread(engine)).toBe(true);
    resolveRoll(engine);
    setResources(engine, 0, { wood: 10, brick: 10, sheep: 10, wheat: 10, ore: 10 });
    // Extend roads into open space until a settlement spot opens up
    let guard = 0;
    while (!engine.validSettlementSpots(0).length && guard++ < 8) {
      const roads = engine.validRoadSpots(0);
      if (!roads.length) throw new Error('no road spots left');
      engine.buildRoad(outwardRoad(engine, roads));
    }
    return engine;
  }

  it('builds road, settlement and city with correct costs', () => {
    const engine = readyToBuild();
    const p = engine.state.players[0];
    const roadsBefore = p.roadsLeft;
    engine.buildRoad(engine.validRoadSpots(0)[0]);
    expect(p.roadsLeft).toBe(roadsBefore - 1);
    const woodAfterRoad = p.resources.wood;
    expect(woodAfterRoad).toBeLessThanOrEqual(9); // 10 - 1 road cost

    const spot = engine.validSettlementSpots(0)[0];
    engine.buildSettlement(spot);
    expect(engine.state.vertexBuildings[spot].player).toBe(0);

    engine.buildCity(spot);
    expect(engine.state.vertexBuildings[spot].city).toBe(true);
    expect(p.citiesLeft).toBe(3);
    expect(p.settlementsLeft).toBe(3); // returned one
  });

  it('rejects illegal placement', () => {
    const engine = readyToBuild();
    const occupied = Object.keys(engine.state.vertexBuildings)[0];
    expect(() => engine.buildSettlement(occupied)).toThrow(IllegalMoveError);
    const freeFarEdge = Object.keys(engine.state.board.edges).find(
      (e) => !engine.validRoadSpots(0).includes(e) && engine.state.roadOwners[e] === undefined
    );
    if (freeFarEdge) expect(() => engine.buildRoad(freeFarEdge)).toThrow(IllegalMoveError);
    if (!engine.canUpgradeCity(occupied, 0)) {
      expect(() => engine.buildCity(occupied)).toThrow(IllegalMoveError);
    }
  });

  it('bank trade respects port ratios', () => {
    const engine = readyToBuild();
    const p = engine.state.players[0];
    const beforeWood = p.resources.wood;
    engine.tradeBank(0, 'wood', 'ore');
    const ratio = engine.bestBankRatio(0, 'wood');
    expect(ratio).toBeGreaterThanOrEqual(3);
    expect(ratio).toBeLessThanOrEqual(4);
    expect(p.resources.wood).toBe(beforeWood - ratio);
    expect(p.resources.ore).toBeGreaterThan(0);
    setResources(engine, 0, { ore: 1 });
    expect(() => engine.tradeBank(0, 'ore', 'wood')).toThrow();
  });

  it('player trade exchanges resources between players', () => {
    const engine = readyToBuild();
    setResources(engine, 0, { wood: 4, ore: 0 });
    setResources(engine, 1, { wood: 0, ore: 3 });
    engine.tradePlayers(0, 1, { wood: 2 }, { ore: 1 });
    expect(engine.state.players[0].resources).toMatchObject({ wood: 2, ore: 1 });
    expect(engine.state.players[1].resources).toMatchObject({ wood: 2, ore: 2 });
    expect(engine.state.lastPlayerTrade).toEqual({
      from: 0,
      to: 1,
      give: { wood: 2 },
      receive: { ore: 1 },
    });
    expect(engine.state.playerTradeResolvedThisTurn).toBe(true);
  });

  it('rejects player trade when partner lacks resources', () => {
    const engine = readyToBuild();
    setResources(engine, 0, { wood: 3 });
    setResources(engine, 1, { ore: 0 });
    expect(() => engine.tradePlayers(0, 1, { wood: 1 }, { ore: 2 })).toThrow();
  });

  it('player trade offer waits for accept', () => {
    const engine = readyToBuild();
    setResources(engine, 0, { wood: 4, ore: 0 });
    setResources(engine, 1, { wood: 0, ore: 3 });
    engine.state.current = 1;
    engine.offerPlayerTrade(1, 0, { ore: 1 }, { wood: 2 });
    expect(engine.state.players[0].resources.wood).toBe(4);
    expect(engine.state.pendingTradeOffer?.from).toBe(1);
    engine.resolvePendingTrade(true);
    expect(engine.state.pendingTradeOffer).toBeNull();
    expect(engine.state.players[0].resources).toMatchObject({ wood: 2, ore: 1 });
    expect(engine.state.players[1].resources).toMatchObject({ wood: 2, ore: 2 });
  });
});

describe('dev cards & victory', () => {
  function gameWithCards() {
    const engine = newGame(11).engine;
    playSetup(engine);
    setResources(engine, 0, { sheep: 40, wheat: 40, ore: 40, wood: 10, brick: 10 });
    return engine;
  }

  it('buys dev cards from a 25-card deck; new cards unplayable this turn', () => {
    const engine = gameWithCards();
    resolveRoll(engine);
    const bought = [];
    for (let i = 0; i < 25; i++) bought.push(engine.buyDevCard());
    expect(bought).toHaveLength(25);
    expect(bought.filter((c) => c === 'knight')).toHaveLength(14);
    expect(() => engine.buyDevCard()).toThrow();
    if (bought.includes('knight')) expect(() => engine.playKnight()).toThrow();
  });

  it('largest army goes to first player reaching 3+ played knights', () => {
    const engine = gameWithCards();
    resolveRoll(engine);
    engine.state.players[0].devCards.push('knight', 'knight', 'knight');
    const otherHex = () => Object.keys(engine.state.board.hexes).find((h) => h !== engine.state.robberHex)!;
    for (let i = 0; i < 3; i++) {
      engine.playKnight();
      engine.moveRobber(otherHex());
      if (engine.state.stealCandidates.length > 0) engine.steal(engine.state.stealCandidates[0]);
      if (i < 2) {
        // Full round of turns brings it back to player 0
        for (let t = 0; t < engine.state.players.length; t++) {
          engine.endTurn();
          if (engine.state.phase === 'roll') resolveRoll(engine);
        }
      }
    }
    expect(engine.state.largestArmyOwner).toBe(0);
    expect(engine.totalVP(0)).toBeGreaterThanOrEqual(3);
  });

  it('uses configurable victory point goal', () => {
    const board = generateBoard({ seed: 99 });
    const engine = new GameEngine(board, [{ name: 'A' }], 99, { victoryPoints: 8 });
    expect(engine.state.victoryPoints).toBe(8);
    expect(engine.state.log[0]).toContain('8 Siegpunkte');
    const fallback = new GameEngine(board, [{ name: 'B' }], 99, { victoryPoints: 99 });
    expect(fallback.state.victoryPoints).toBe(10);
  });

  it('breaks down victory points by source', () => {
    const engine = gameWithCards();
    const br = engine.vpBreakdown(0);
    expect(br.settlements + br.cities).toBe(2);
    expect(br.settlementVp + br.cityVp + br.vpCards + (br.longestRoad ? 2 : 0) + (br.largestArmy ? 2 : 0)).toBe(
      br.total
    );
    expect(br.total).toBe(engine.totalVP(0));
    expect(br.goal).toBe(10);
    engine.state.players[0].devCards.push('victoryPoint');
    const after = engine.vpBreakdown(0);
    expect(after.vpCards).toBe(1);
    expect(after.total).toBe(br.total + 1);
    expect(after.publicTotal).toBe(br.publicTotal);
  });

  it('monopoly takes all of one resource from others', () => {
    const engine = gameWithCards();
    resolveRoll(engine);
    engine.state.players[0].devCards.push('monopoly');
    setResources(engine, 0, {});
    setResources(engine, 1, { wheat: 3 });
    setResources(engine, 2, { wheat: 2 });
    engine.playMonopoly('wheat');
    expect(engine.state.players[0].resources.wheat).toBe(5);
    expect(engine.state.players[1].resources.wheat).toBe(0);
    expect(engine.state.lastMonopoly).toEqual({
      player: 0,
      resource: 'wheat',
      from: [
        { player: 1, count: 3 },
        { player: 2, count: 2 },
      ],
    });
  });

  it('road building grants two free roads', () => {
    const engine = gameWithCards();
    resolveRoll(engine);
    engine.state.players[0].devCards.push('roadBuilding');
    engine.playRoadBuilding();
    expect(engine.state.freeRoads).toBe(2);
    const woodBefore = engine.state.players[0].resources.wood;
    engine.buildRoad(engine.validRoadSpots(0)[0]);
    expect(engine.state.freeRoads).toBe(1);
    expect(engine.state.players[0].resources.wood).toBe(woodBefore);
    engine.buildRoad(engine.validRoadSpots(0)[0]);
    expect(engine.state.freeRoads).toBe(0);
    const nextSpot = engine.validRoadSpots(0)[0];
    if (nextSpot) {
      const woodPaid = engine.state.players[0].resources.wood;
      engine.buildRoad(nextSpot);
      expect(engine.state.players[0].resources.wood).toBe(woodPaid - 1);
    }
  });
});

describe('longest road algorithm', () => {
  function chainOf(board: ReturnType<typeof generateBoard>, length: number) {
    const graph = new Map<string, Array<{ vertex: string; edge: string }>>();
    for (const [edgeId, [a, b]] of Object.entries(board.edges)) {
      if (!graph.has(a)) graph.set(a, []);
      if (!graph.has(b)) graph.set(b, []);
      graph.get(a)!.push({ vertex: b, edge: edgeId });
      graph.get(b)!.push({ vertex: a, edge: edgeId });
    }
    const owners: Record<string, number> = {};
    const pathVertices: string[] = [];
    const visited = new Set<string>();
    // Start at a corner vertex (degree 2/3) and always walk to unvisited vertices
    let current = board.vertices[0];
    pathVertices.push(current);
    visited.add(current);
    for (let i = 0; i < length; i++) {
      const next =
        graph.get(current)!.find(({ vertex, edge }) => !visited.has(vertex) && !owners[edge]) ?? null;
      if (!next) throw new Error('chain stuck');
      owners[next.edge] = 0;
      current = next.vertex;
      visited.add(current);
      pathVertices.push(current);
    }
    return { owners, pathVertices };
  }

  it('counts full path ending at foreign settlement', () => {
    const board = generateBoard({ seed: 42 });
    const { owners, pathVertices } = chainOf(board, 4);
    const buildings: Record<string, { player: number; city: boolean }> = {};
    buildings[pathVertices[4]] = { player: 1, city: false };
    expect(longestRoadLength(board, owners, 0, buildings)).toBe(4);
  });

  it('does not count through a foreign settlement mid-path', () => {
    const board = generateBoard({ seed: 42 });
    const { owners, pathVertices } = chainOf(board, 4);
    const buildings: Record<string, { player: number; city: boolean }> = {};
    buildings[pathVertices[2]] = { player: 1, city: false };
    expect(longestRoadLength(board, owners, 0, buildings)).toBeLessThan(4);
  });
});

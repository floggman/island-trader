import { COSTS } from './types';
import type { DevCardType } from './types';
import type { GameEngine } from './engine';
import { longestRoadLength } from './longestRoad';
import type { BotDifficulty } from './difficulty';
import { RESOURCES } from '../types';
import type { ResourceType, TerrainType } from '../types';

/** Dice probability weight (pips): 6/8 = 5 ... 2/12 = 1 */
const PIPS: Record<number, number> = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };

const attempt = (fn: () => void): boolean => {
  try {
    fn();
    return true;
  } catch {
    return false;
  }
};

function hexResource(terrain: TerrainType): ResourceType | null {
  switch (terrain) {
    case 'forest': return 'wood';
    case 'hills': return 'brick';
    case 'pasture': return 'sheep';
    case 'fields': return 'wheat';
    case 'mountains': return 'ore';
    default: return null;
  }
}

function salt(engine: GameEngine): number {
  const s = engine.state;
  return (
    s.log.length * 13 +
    s.setupStep * 7 +
    s.current * 3 +
    Object.keys(s.roadOwners).length * 11 +
    Object.keys(s.vertexBuildings).length * 17
  );
}

function pickTop<T>(
  items: readonly T[],
  scoreOf: (item: T) => number,
  difficulty: BotDifficulty,
  noise: number
): T | null {
  if (!items.length) return null;
  const ranked = items
    .map((item, i) => ({ item, s: scoreOf(item), i }))
    .sort((a, b) => b.s - a.s || a.i - b.i);
  if (difficulty !== 'easy' || ranked.length === 1) return ranked[0].item;
  const n = Math.min(3, ranked.length);
  return ranked[Math.abs(noise) % n].item;
}

function vertexNeighbors(engine: GameEngine, v: string): string[] {
  const out: string[] = [];
  for (const [a, b] of Object.values(engine.state.board.edges)) {
    if (a === v) out.push(b);
    else if (b === v) out.push(a);
  }
  return out;
}

function respectsDistance(engine: GameEngine, v: string): boolean {
  if (engine.state.vertexBuildings[v]) return false;
  for (const n of vertexNeighbors(engine, v)) {
    if (engine.state.vertexBuildings[n]) return false;
  }
  return true;
}

function ownedResources(engine: GameEngine, player: number): Set<ResourceType> {
  const have = new Set<ResourceType>();
  for (const [vk, b] of Object.entries(engine.state.vertexBuildings)) {
    if (b.player !== player) continue;
    for (const hk of engine.state.board.vertexLand[vk] ?? []) {
      const res = hexResource(engine.state.board.hexes[hk].terrain);
      if (res) have.add(res);
    }
  }
  return have;
}

function pipProduction(engine: GameEngine, player: number): Record<ResourceType, number> {
  const out: Record<ResourceType, number> = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  for (const [vk, b] of Object.entries(engine.state.vertexBuildings)) {
    if (b.player !== player) continue;
    const mult = b.city ? 2 : 1;
    for (const hk of engine.state.board.vertexLand[vk] ?? []) {
      if (hk === engine.state.robberHex) continue;
      const hex = engine.state.board.hexes[hk];
      const res = hexResource(hex.terrain);
      if (!res || !hex.numberToken) continue;
      out[res] += (PIPS[hex.numberToken] ?? 0) * mult;
    }
  }
  return out;
}

function portBonus(engine: GameEngine, v: string, player?: number): number {
  for (const port of engine.state.board.ports) {
    if (!port.vertices.includes(v)) continue;
    if (port.resource === null) return 2.5;
    let extra = 1.7;
    if (player !== undefined) {
      extra += Math.min(2.2, pipProduction(engine, player)[port.resource] * 0.28);
    }
    return extra;
  }
  return 0;
}

/** Attractiveness of a settlement spot: production, diversity, harbors, missing resources */
export function vertexScore(engine: GameEngine, v: string, player?: number): number {
  const s = engine.state;
  let score = 0;
  const terrains = new Set<string>();
  const newRes = new Set<ResourceType>();
  for (const hk of s.board.vertexLand[v] ?? []) {
    const hex = s.board.hexes[hk];
    if (hex.numberToken) score += PIPS[hex.numberToken] ?? 0;
    if (hex.terrain !== 'desert' && hex.terrain !== 'sea') terrains.add(hex.terrain);
    const res = hexResource(hex.terrain);
    if (res) newRes.add(res);
  }
  score += terrains.size * 2.5;
  score += portBonus(engine, v, player);
  if (player !== undefined) {
    const have = ownedResources(engine, player);
    if (have.size > 0) {
      for (const r of newRes) {
        if (!have.has(r)) score += 3.4;
      }
      if (!have.has('wheat') && newRes.has('wheat')) score += 1.6;
      if (!have.has('ore') && newRes.has('ore')) score += 1.4;
      if (!have.has('wood') && newRes.has('wood')) score += 1.1;
      if (!have.has('brick') && newRes.has('brick')) score += 1.1;
    }
  }
  return score;
}

export function bestSetupVertex(
  engine: GameEngine,
  player: number,
  difficulty: BotDifficulty = 'hard'
): string | null {
  const spots = engine.validSettlementSpots(player);
  if (!spots.length) return null;
  return pickTop(spots, (v) => vertexScore(engine, v, player), difficulty, salt(engine));
}

function playerNetwork(engine: GameEngine, player: number): Set<string> {
  const verts = new Set<string>();
  for (const [e, owner] of Object.entries(engine.state.roadOwners)) {
    if (owner !== player) continue;
    for (const v of engine.state.board.edges[e]) verts.add(v);
  }
  for (const [v, b] of Object.entries(engine.state.vertexBuildings)) {
    if (b.player === player) verts.add(v);
  }
  return verts;
}

function adjacency(engine: GameEngine): Map<string, Array<{ v: string; e: string }>> {
  const m = new Map<string, Array<{ v: string; e: string }>>();
  for (const [e, [a, b]] of Object.entries(engine.state.board.edges)) {
    if (!m.has(a)) m.set(a, []);
    if (!m.has(b)) m.set(b, []);
    m.get(a)!.push({ v: b, e });
    m.get(b)!.push({ v: a, e });
  }
  return m;
}

/** Next buildable road on a cheapest path toward `target` */
function nextEdgeToward(
  engine: GameEngine,
  player: number,
  target: string,
  validRoads: ReadonlySet<string>
): string | null {
  const adj = adjacency(engine);
  const start = playerNetwork(engine, player);
  if (start.has(target)) return null;
  const blocked = (v: string): boolean => {
    const b = engine.state.vertexBuildings[v];
    return !!b && b.player !== player;
  };
  const dist = new Map<string, number>();
  const prevEdge = new Map<string, string>();
  const prevVert = new Map<string, string>();
  const dq: string[] = [];
  for (const v of start) {
    dist.set(v, 0);
    dq.push(v);
  }
  while (dq.length) {
    const v = dq.shift()!;
    if (blocked(v) && !start.has(v)) continue;
    for (const { v: u, e } of adj.get(v) ?? []) {
      const owner = engine.state.roadOwners[e];
      if (owner !== undefined && owner !== player) continue;
      if (blocked(u) && u !== target) continue;
      const step = owner === player ? 0 : 1;
      const nd = (dist.get(v) ?? 0) + step;
      if (nd < (dist.get(u) ?? Infinity)) {
        dist.set(u, nd);
        prevEdge.set(u, e);
        prevVert.set(u, v);
        if (step === 0) dq.unshift(u);
        else dq.push(u);
      }
    }
  }
  if (!dist.has(target)) return null;
  let v = target;
  let lastValid: string | null = null;
  while (prevEdge.has(v)) {
    const e = prevEdge.get(v)!;
    if (validRoads.has(e)) lastValid = e;
    v = prevVert.get(v)!;
  }
  return lastValid;
}

function expansionTargets(engine: GameEngine, player: number): string[] {
  return engine.state.board.vertices
    .filter((v) => respectsDistance(engine, v))
    .sort((a, b) => vertexScore(engine, b, player) - vertexScore(engine, a, player))
    .slice(0, 6);
}

function longestIfRoad(engine: GameEngine, player: number, edge: string): number {
  const prev = engine.state.roadOwners[edge];
  engine.state.roadOwners[edge] = player;
  const len = longestRoadLength(
    engine.state.board,
    engine.state.roadOwners,
    player,
    engine.state.vertexBuildings
  );
  if (prev === undefined) delete engine.state.roadOwners[edge];
  else engine.state.roadOwners[edge] = prev;
  return len;
}

function scoreRoad(engine: GameEngine, player: number, road: string, difficulty: BotDifficulty): number {
  const s = engine.state;
  const network = playerNetwork(engine, player);
  const valid = new Set(engine.validRoadSpots(player));
  let score = 0;
  for (const v of s.board.edges[road]) {
    if (s.vertexBuildings[v]) continue;
    score += vertexScore(engine, v, player) * 0.35;
    if (respectsDistance(engine, v)) {
      score += 10 + vertexScore(engine, v, player) * 0.45;
      if (!network.has(v)) score += 6;
    }
  }
  if (difficulty !== 'easy') {
    for (const t of expansionTargets(engine, player)) {
      if (nextEdgeToward(engine, player, t, valid) === road) {
        score += 8 + vertexScore(engine, t, player) * 0.4;
        break;
      }
    }
  }
  if (difficulty === 'hard') {
    const now = longestRoadLength(s.board, s.roadOwners, player, s.vertexBuildings);
    const next = longestIfRoad(engine, player, road);
    if (next > now) score += 3 + (next >= 5 ? 6 : next >= 4 ? 3 : 0);
    if (s.longestRoadOwner !== null && s.longestRoadOwner !== player && next >= 5) score += 5;
  }
  return score;
}

export function pickRoad(
  engine: GameEngine,
  player: number,
  roads: string[],
  difficulty: BotDifficulty = 'hard'
): string | null {
  if (!roads.length) return null;
  return pickTop(roads, (r) => scoreRoad(engine, player, r, difficulty), difficulty, salt(engine) + 41);
}

function bestRoad(engine: GameEngine, player: number, roads: string[], difficulty: BotDifficulty): string | null {
  return pickRoad(engine, player, roads, difficulty);
}

/** One setup action for the current bot; no-op when input is invalid */
export function botSetupPlace(engine: GameEngine, difficulty: BotDifficulty = 'hard'): void {
  const p = engine.currentPlayer();
  if (engine.state.pendingSetupVertex === null) {
    const v = bestSetupVertex(engine, p.id, difficulty);
    if (v) attempt(() => engine.placeSettlement(v));
  } else {
    const r = bestRoad(engine, p.id, engine.currentValidRoadSpots(), difficulty);
    if (r) attempt(() => engine.placeSetupRoad(r));
  }
}

// ---------- main turn ----------

function handTotal(p: { resources: Record<ResourceType, number> }): number {
  return RESOURCES.reduce((sum, r) => sum + p.resources[r], 0);
}

function missingFor(
  p: { resources: Record<ResourceType, number> },
  cost: Partial<Record<ResourceType, number>>
): number {
  return Object.entries(cost).reduce(
    (sum, [r, n]) => sum + Math.max(0, (n ?? 0) - p.resources[r as ResourceType]),
    0
  );
}

function canPay(p: { resources: Record<ResourceType, number> }, cost: Partial<Record<ResourceType, number>>): boolean {
  return missingFor(p, cost) === 0;
}

function mostNeededFor(
  p: { resources: Record<ResourceType, number> },
  cost: Partial<Record<ResourceType, number>>
): ResourceType | null {
  let worst: ResourceType | null = null;
  let worstGap = 0;
  for (const [r, n] of Object.entries(cost)) {
    const gap = (n ?? 0) - p.resources[r as ResourceType];
    if (gap > worstGap) {
      worstGap = gap;
      worst = r as ResourceType;
    }
  }
  return worst;
}

function hasCard(p: { devCards: DevCardType[] }, card: DevCardType): boolean {
  return p.devCards.includes(card);
}

function cityTargetsOf(engine: GameEngine, me: number): string[] {
  return Object.keys(engine.state.vertexBuildings)
    .filter((v) => engine.canUpgradeCity(v, me))
    .sort((a, b) => vertexScore(engine, b, me) - vertexScore(engine, a, me));
}

function robberOnOurs(engine: GameEngine, me: number): boolean {
  const s = engine.state;
  return Object.entries(s.vertexBuildings).some(
    ([vk, b]) => b.player === me && s.board.vertexLand[vk]?.includes(s.robberHex)
  );
}

function tryBankTrade(engine: GameEngine, me: number, difficulty: BotDifficulty): boolean {
  const p = engine.state.players[me];
  const bestGoal = pickBuildGoal(engine, me, difficulty);
  if (!bestGoal) return false;
  const need = mostNeededFor(p, bestGoal);
  if (!need) return false;

  let give: ResourceType | null = null;
  let giveScore = -Infinity;
  for (const r of RESOURCES) {
    if (r === need) continue;
    const ratio = engine.bestBankRatio(me, r);
    const keep = bestGoal[r] ?? 0;
    if (p.resources[r] < ratio) continue;
    if (p.resources[r] - ratio < keep) continue;
    const surplus = p.resources[r] - keep;
    const score = surplus + (4 - ratio) * 0.6;
    if (score > giveScore) {
      giveScore = score;
      give = r;
    }
  }
  if (!give) return false;
  return attempt(() => engine.tradeBank(me, give!, need));
}

function robberHexScore(engine: GameEngine, me: number, hk: string, difficulty: BotDifficulty): number {
  const s = engine.state;
  if (hk === s.robberHex) return -Infinity;
  const hex = s.board.hexes[hk];
  if (!hex || hex.terrain === 'sea') return -Infinity;
  const pips = hex.numberToken ? (PIPS[hex.numberToken] ?? 0) : 0;
  let myProd = 0;
  let theirProd = 0;
  let stealable = 0;
  let leaderHit = 0;
  for (const [vk, b] of Object.entries(s.vertexBuildings)) {
    if (!s.board.vertexLand[vk]?.includes(hk)) continue;
    const w = pips * (b.city ? 2 : 1);
    if (b.player === me) myProd += w;
    else {
      theirProd += w;
      if (handTotal(s.players[b.player]) > 0) stealable += 1;
      if (difficulty === 'hard') leaderHit += engine.publicVP(b.player) * 0.4;
    }
  }
  if (hex.terrain === 'desert') return theirProd > 0 ? 0.1 : -2;
  if (difficulty === 'easy') return theirProd - myProd * 2;
  return theirProd * 1.25 - myProd * 3.2 + stealable * 1.6 + leaderHit;
}

function botRobberMove(engine: GameEngine, difficulty: BotDifficulty): void {
  const keys = Object.keys(engine.state.board.hexes);
  const best = pickTop(
    keys,
    (hk) => robberHexScore(engine, engine.state.current, hk, difficulty),
    difficulty,
    salt(engine) + 3
  );
  if (best) attempt(() => engine.moveRobber(best));
}

function botSteal(engine: GameEngine, difficulty: BotDifficulty): void {
  const s = engine.state;
  const ranked = [...s.stealCandidates].sort((a, b) => {
    if (difficulty === 'hard') {
      const vp = engine.publicVP(b) - engine.publicVP(a);
      if (vp) return vp;
    }
    return handTotal(s.players[b]) - handTotal(s.players[a]);
  });
  if (ranked[0] !== undefined) attempt(() => engine.steal(ranked[0]));
}

function wantKnight(engine: GameEngine, me: number, difficulty: BotDifficulty): boolean {
  const s = engine.state;
  const p = s.players[me];
  if (s.playedDevThisTurn || !hasCard(p, 'knight')) return false;
  if (robberOnOurs(engine, me)) return true;
  const holder = s.largestArmyOwner;
  const holderK = holder !== null ? s.players[holder].playedKnights : 2;
  const nextK = p.playedKnights + 1;
  const takesArmy = nextK >= 3 && nextK > holderK;
  if (difficulty === 'easy') return false;
  if (takesArmy) return true;
  if (difficulty === 'hard') {
    const threat = s.players.some((pl) => pl.id !== me && engine.publicVP(pl.id) >= s.victoryPoints - 3);
    if (threat) return true;
  }
  return difficulty === 'normal' && p.playedKnights >= 2 && holder !== me;
}

function monopolyTarget(engine: GameEngine, me: number, difficulty: BotDifficulty): ResourceType | null {
  const s = engine.state;
  const p = s.players[me];
  const min = difficulty === 'easy' ? 4 : difficulty === 'normal' ? 3 : 2;
  let best: ResourceType | null = null;
  let bestScore = min - 0.01;
  for (const r of RESOURCES) {
    // Opponents' hands are hidden: estimate from what the table has seen
    const held = s.players.reduce((sum, pl) => (pl.id === me ? sum : sum + s.publicHands[pl.id][r]), 0);
    let score = held;
    if (difficulty === 'hard' && held >= 1) {
      const withIt = { ...p.resources, [r]: p.resources[r] + Math.floor(held) };
      if (canPay({ resources: withIt }, COSTS.city) && cityTargetsOf(engine, me).length) score += 3;
      if (canPay({ resources: withIt }, COSTS.settlement) && engine.validSettlementSpots(me).length) {
        score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

function wantRoadBuilding(engine: GameEngine, me: number, difficulty: BotDifficulty): boolean {
  const s = engine.state;
  const p = s.players[me];
  if (s.playedDevThisTurn || !hasCard(p, 'roadBuilding') || p.roadsLeft <= 0) return false;
  if (engine.validRoadSpots(me).length === 0) return false;
  if (difficulty === 'easy') return engine.validSettlementSpots(me).length === 0;
  return true;
}

function yearPicks(
  engine: GameEngine,
  me: number
): [ResourceType, ResourceType] | null {
  const p = engine.state.players[me];
  const goals: Array<Partial<Record<ResourceType, number>>> = [];
  if (cityTargetsOf(engine, me).length) goals.push(COSTS.city);
  if (p.settlementsLeft > 0) goals.push(COSTS.settlement);
  let bestGoal: Partial<Record<ResourceType, number>> | null = null;
  let bestMissing = Infinity;
  for (const g of goals) {
    const m = missingFor(p, g);
    if (m > 0 && m < bestMissing) {
      bestMissing = m;
      bestGoal = g;
    }
  }
  if (!bestGoal) return ['wheat', 'ore'];
  const gaps: ResourceType[] = [];
  for (const r of RESOURCES) {
    const n = Math.max(0, (bestGoal[r] ?? 0) - p.resources[r]);
    for (let i = 0; i < n; i++) gaps.push(r);
  }
  if (!gaps.length) return ['wheat', 'ore'];
  const a = gaps[0];
  let b = gaps[1];
  if (!b) {
    const cityCost: Partial<Record<ResourceType, number>> = COSTS.city;
    b =
      RESOURCES.find((r) => r !== a && missingFor(p, cityCost) > 0 && (cityCost[r] ?? 0) > p.resources[r]) ??
      (a === 'wheat' ? 'ore' : 'wheat');
  }
  return [a, b];
}

function shouldBuyDev(engine: GameEngine, me: number, difficulty: BotDifficulty): boolean {
  const p = engine.state.players[me];
  if (!canPay(p, COSTS.devCard)) return false;
  if (p.devCards.length + p.newDevCards.length >= 4) return false;
  const cities = cityTargetsOf(engine, me);
  const spots = engine.validSettlementSpots(me);
  if (cities.length && canPay(p, COSTS.city)) return false;
  if (spots.length && canPay(p, COSTS.settlement)) return false;
  if (difficulty === 'easy') return p.devCards.length + p.newDevCards.length < 2;
  if (difficulty === 'hard' && cities.length && missingFor(p, COSTS.city) <= 2) {
    const after = { ...p.resources, sheep: p.resources.sheep - 1, wheat: p.resources.wheat - 1, ore: p.resources.ore - 1 };
    if (missingFor({ resources: after }, COSTS.city) > missingFor(p, COSTS.city) && engine.totalVP(me) < engine.state.victoryPoints - 2) {
      return false;
    }
  }
  if (difficulty === 'hard' && engine.totalVP(me) >= engine.state.victoryPoints - 3) return true;
  return true;
}

function preferSettlementOverCity(engine: GameEngine, me: number, spots: string[], cities: string[]): boolean {
  if (!spots.length || !cities.length) return false;
  const bestSpot = vertexScore(engine, spots[0], me);
  const bestCity = vertexScore(engine, cities[0], me);
  return bestSpot >= bestCity + 4.5 && bestSpot >= 10;
}

function tryWinBuilds(engine: GameEngine, me: number): boolean {
  const goal = engine.state.victoryPoints;
  const vp = engine.totalVP(me);
  if (vp < goal - 1) return false;
  const p = engine.state.players[me];
  const cities = cityTargetsOf(engine, me);
  const spots = engine.validSettlementSpots(me);
  if (cities.length && p.citiesLeft > 0 && canPay(p, COSTS.city)) {
    if (attempt(() => engine.buildCity(cities[0]))) return true;
  }
  if (spots.length && p.settlementsLeft > 0 && canPay(p, COSTS.settlement)) {
    const best = spots.sort((a, b) => vertexScore(engine, b, me) - vertexScore(engine, a, me))[0];
    if (attempt(() => engine.buildSettlement(best))) return true;
  }
  return false;
}

/** Performs ONE main-phase action; returns true if the bot should act again */
export function botTurnStep(
  engine: GameEngine,
  difficulty: BotDifficulty = 'hard',
  opts?: { pauseHumanTrades?: boolean }
): boolean {
  const s = engine.state;
  const me = s.current;
  const p = s.players[me];

  if (s.phase === 'roll') {
    if (s.freeRoads > 0) {
      const road = bestRoad(engine, me, engine.validRoadSpots(me), difficulty);
      if (road && attempt(() => engine.buildRoad(road))) return true;
    }
    if (wantKnight(engine, me, difficulty) && attempt(() => engine.playKnight())) return true;
    attempt(() => engine.roll());
    return true;
  }
  if (s.phase === 'robber') {
    if (s.stealCandidates.length > 0) botSteal(engine, difficulty);
    else botRobberMove(engine, difficulty);
    if (s.phase === 'robber' && s.stealCandidates.length === 0) {
      const fallback = Object.keys(s.board.hexes).find((hk) => {
        const hex = s.board.hexes[hk];
        return hk !== s.robberHex && hex && hex.terrain !== 'sea';
      });
      if (fallback) attempt(() => engine.moveRobber(fallback));
    }
    return s.phase !== 'robber' || s.stealCandidates.length > 0;
  }
  if (s.phase !== 'main') return false;

  if (s.freeRoads > 0) {
    const road = bestRoad(engine, me, engine.validRoadSpots(me), difficulty);
    if (road && attempt(() => engine.buildRoad(road))) return true;
  }

  if (!s.playedDevThisTurn && hasCard(p, 'monopoly')) {
    const target = monopolyTarget(engine, me, difficulty);
    if (target && attempt(() => engine.playMonopoly(target))) return true;
  }

  if (wantKnight(engine, me, difficulty) && attempt(() => engine.playKnight())) return true;

  if (wantRoadBuilding(engine, me, difficulty) && attempt(() => engine.playRoadBuilding())) return true;

  if (tryWinBuilds(engine, me)) return true;

  const cities = cityTargetsOf(engine, me);
  const spots = engine.validSettlementSpots(me).sort(
    (a, b) => vertexScore(engine, b, me) - vertexScore(engine, a, me)
  );
  const takeSettlementFirst =
    difficulty === 'hard' && preferSettlementOverCity(engine, me, spots, cities);

  if (!takeSettlementFirst && cities.length && p.citiesLeft > 0 && canPay(p, COSTS.city)) {
    if (attempt(() => engine.buildCity(cities[0]))) return true;
  }
  if (spots.length && p.settlementsLeft > 0 && canPay(p, COSTS.settlement)) {
    if (attempt(() => engine.buildSettlement(spots[0]))) return true;
  }
  if (takeSettlementFirst && cities.length && p.citiesLeft > 0 && canPay(p, COSTS.city)) {
    if (attempt(() => engine.buildCity(cities[0]))) return true;
  }

  const roadSpots = engine.validRoadSpots(me);
  if (roadSpots.length && p.roadsLeft > 0 && canPay(p, COSTS.road)) {
    const road = bestRoad(engine, me, roadSpots, difficulty);
    const keepForSettlement = spots.length > 0 && p.settlementsLeft > 0;
    const spareRoad =
      p.resources.wood >= (keepForSettlement ? 2 : 1) &&
      p.resources.brick >= (keepForSettlement ? 2 : 1);
    const surplus = p.resources.wood >= 3 && p.resources.brick >= 3;
    if (road && spareRoad && (difficulty !== 'easy' || !keepForSettlement || surplus)) {
      if (attempt(() => engine.buildRoad(road))) return true;
    }
  }

  if (!s.playedDevThisTurn && hasCard(p, 'yearOfPlenty') && difficulty !== 'easy') {
    const needCity = cities.length > 0 && missingFor(p, COSTS.city) > 0;
    const needSet = p.settlementsLeft > 0 && missingFor(p, COSTS.settlement) > 0;
    const picks = yearPicks(engine, me);
    if (picks && (needCity || needSet) && attempt(() => engine.playYearOfPlenty(picks[0], picks[1]))) {
      return true;
    }
  }

  if (tryPlayerTrade(engine, me, difficulty, opts?.pauseHumanTrades === true)) return true;

  if (tryBankTrade(engine, me, difficulty)) return true;

  if (shouldBuyDev(engine, me, difficulty) && attempt(() => engine.buyDevCard())) return true;

  return false;
}

function resourceNeedScore(
  p: { resources: Record<ResourceType, number> },
  cost: Partial<Record<ResourceType, number>>
): number {
  let score = 0;
  for (const [r, n] of Object.entries(cost)) {
    const gap = (n ?? 0) - p.resources[r as ResourceType];
    if (gap > 0) score += gap * 2;
    else score -= Math.min(p.resources[r as ResourceType], 2) * 0.35;
  }
  return score;
}

function tradeNeedTotal(resources: Record<ResourceType, number>): number {
  const goals = [COSTS.city, COSTS.settlement, COSTS.devCard];
  return goals.reduce((sum, g) => sum + resourceNeedScore({ resources }, g), 0);
}

function playerAcceptsTrade(
  holder: { resources: Record<ResourceType, number> },
  gives: Partial<Record<ResourceType, number>>,
  wants: Partial<Record<ResourceType, number>>,
  difficulty: BotDifficulty,
  leniency = 0
): boolean {
  const giveTotal = RESOURCES.reduce((s, r) => s + (gives[r] ?? 0), 0);
  const wantTotal = RESOURCES.reduce((s, r) => s + (wants[r] ?? 0), 0);
  if (giveTotal === 0 || wantTotal === 0) return false;
  for (const r of RESOURCES) {
    if ((gives[r] ?? 0) > holder.resources[r]) return false;
  }

  const beforeNeed = tradeNeedTotal(holder.resources);
  const afterRes = { ...holder.resources };
  for (const r of RESOURCES) {
    afterRes[r] += (wants[r] ?? 0) - (gives[r] ?? 0);
  }
  const afterNeed = tradeNeedTotal(afterRes);
  const baseValue = beforeNeed - afterNeed;

  if (difficulty === 'easy') {
    return baseValue >= -0.5 + leniency || (baseValue >= -1.5 + leniency && Math.random() < 0.25);
  }
  if (difficulty === 'normal') return baseValue >= -0.25 + leniency;
  return baseValue >= 0.35 + leniency;
}

/** Whether a bot accepts a trade offer from the human (player 0). */
export function botAcceptsTrade(
  engine: GameEngine,
  botId: number,
  humanGives: Partial<Record<ResourceType, number>>,
  humanWants: Partial<Record<ResourceType, number>>,
  difficulty: BotDifficulty
): boolean {
  const bot = engine.state.players[botId];
  return playerAcceptsTrade(bot, humanWants, humanGives, difficulty);
}

/**
 * The cards a player is believed to hold, from public events only (see GameState.publicHands).
 * Bots must use this, never `players[id].resources`, for anybody but themselves.
 */
export function believedHand(engine: GameEngine, player: number): { resources: Record<ResourceType, number> } {
  const view = engine.state.publicHands[player];
  const resources = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
  for (const r of RESOURCES) resources[r] = Math.round(view?.[r] ?? 0);
  return { resources };
}

/** Whether the bot expects the human to accept its offer (judged from the public view of their hand). */
export function humanAcceptsTrade(
  engine: GameEngine,
  botGives: Partial<Record<ResourceType, number>>,
  botWants: Partial<Record<ResourceType, number>>,
  difficulty: BotDifficulty
): boolean {
  const human = believedHand(engine, 0);
  // Bots offer deals the human is likely to consider — the player still accepts or rejects.
  return playerAcceptsTrade(human, botWants, botGives, difficulty, 0.35);
}

function pickBuildGoal(
  engine: GameEngine,
  me: number,
  difficulty: BotDifficulty
): Partial<Record<ResourceType, number>> | null {
  const p = engine.state.players[me];
  const spots = engine.validSettlementSpots(me);
  const canCity = p.citiesLeft > 0 && cityTargetsOf(engine, me).length > 0;
  type Goal = { cost: Partial<Record<ResourceType, number>>; weight: number };
  const goals: Goal[] = [];
  if (canCity) goals.push({ cost: COSTS.city, weight: 3 });
  if (p.settlementsLeft > 0 && (spots.length > 0 || difficulty !== 'easy')) {
    goals.push({ cost: COSTS.settlement, weight: spots.length > 0 ? 2.6 : 1.6 });
  }
  if (p.roadsLeft > 0 && spots.length === 0) goals.push({ cost: COSTS.road, weight: 2.2 });
  if (difficulty === 'hard') goals.push({ cost: COSTS.devCard, weight: 1 });

  let bestGoal: Partial<Record<ResourceType, number>> | null = null;
  let bestMissing = Infinity;
  let bestWeight = -1;
  for (const g of goals) {
    const missing = missingFor(p, g.cost);
    if (missing <= 0) continue;
    if (missing < bestMissing || (missing === bestMissing && g.weight > bestWeight)) {
      bestMissing = missing;
      bestWeight = g.weight;
      bestGoal = g.cost;
    }
  }
  return bestGoal;
}

function tryPlayerTrade(
  engine: GameEngine,
  me: number,
  difficulty: BotDifficulty,
  pauseHumanTrades: boolean
): boolean {
  const human = 0;
  if (me === human) return false;
  if (engine.state.playerTradeResolvedThisTurn || engine.state.pendingTradeOffer) return false;
  const bot = engine.state.players[me];
  const humanP = believedHand(engine, human);
  const goal = pickBuildGoal(engine, me, difficulty);

  const minGain = difficulty === 'easy' ? 1.2 : difficulty === 'normal' ? 0.6 : 0.2;
  let best:
    | { give: Partial<Record<ResourceType, number>>; receive: Partial<Record<ResourceType, number>>; score: number }
    | null = null;

  for (const giveRes of RESOURCES) {
    for (const recvRes of RESOURCES) {
      if (giveRes === recvRes) continue;
      for (const giveAmt of [1, 2, 3]) {
        for (const recvAmt of [1, 2]) {
          if (bot.resources[giveRes] < giveAmt) continue;
          if (humanP.resources[recvRes] < recvAmt) continue;
          if (goal) {
            const keep = goal[giveRes] ?? 0;
            if (bot.resources[giveRes] - giveAmt < keep) continue;
          }

          const give: Partial<Record<ResourceType, number>> = { [giveRes]: giveAmt };
          const receive: Partial<Record<ResourceType, number>> = { [recvRes]: recvAmt };
          if (!humanAcceptsTrade(engine, give, receive, difficulty)) continue;

          const afterBot = { ...bot.resources };
          afterBot[giveRes] -= giveAmt;
          afterBot[recvRes] += recvAmt;
          const botGain = tradeNeedTotal(bot.resources) - tradeNeedTotal(afterBot);
          if (botGain < minGain) continue;

          // Prefer trades that help the bot most without being wildly unfair.
          const ratioPenalty = Math.abs(giveAmt / recvAmt - 1) * 0.15;
          const score = botGain - ratioPenalty;
          if (!best || score > best.score) {
            best = { give, receive, score };
          }
        }
      }
    }
  }

  if (!best) return false;
  // The engine refuses offers the human cannot pay; to the bot that is just a "no"
  if (pauseHumanTrades) {
    return attempt(() => engine.offerPlayerTrade(me, human, best.give, best.receive));
  }
  return attempt(() => engine.tradePlayers(me, human, best.give, best.receive));
}

/**
 * Human names only what they need. The bot answers with a counter-offer:
 * `{ give, receive }` is from the human's perspective (what they pay / what they get),
 * or `null` if the bot cannot or will not trade.
 */
export function botCounterOffer(
  engine: GameEngine,
  botId: number,
  humanWants: Partial<Record<ResourceType, number>>,
  difficulty: BotDifficulty
): { give: Partial<Record<ResourceType, number>>; receive: Partial<Record<ResourceType, number>> } | null {
  const human = 0;
  if (botId === human) return null;
  const bot = engine.state.players[botId];
  // Ask only for what the human is believed to hold; the UI blocks offers they cannot pay
  const humanP = believedHand(engine, human);
  const wantTotal = RESOURCES.reduce((sum, r) => sum + (humanWants[r] ?? 0), 0);
  if (wantTotal <= 0) return null;
  for (const r of RESOURCES) {
    if ((humanWants[r] ?? 0) > bot.resources[r]) return null;
  }

  const goal = pickBuildGoal(engine, botId, difficulty);
  const minGain = difficulty === 'easy' ? -0.35 : difficulty === 'normal' ? 0.2 : 0.55;
  const maxAsk = difficulty === 'easy' ? 2 : difficulty === 'normal' ? 3 : 4;

  let best:
    | { give: Partial<Record<ResourceType, number>>; receive: Partial<Record<ResourceType, number>>; score: number }
    | null = null;

  for (const giveRes of RESOURCES) {
    if ((humanWants[giveRes] ?? 0) > 0) continue;
    const have = humanP.resources[giveRes];
    if (have < 1) continue;
    const cap = Math.min(have, maxAsk);
    for (let giveAmt = 1; giveAmt <= cap; giveAmt++) {
      const afterBot = { ...bot.resources };
      for (const r of RESOURCES) {
        afterBot[r] += giveAmt * (r === giveRes ? 1 : 0) - (humanWants[r] ?? 0);
      }
      if (goal) {
        const missingBefore = missingFor(bot, goal);
        const missingAfter = missingFor({ resources: afterBot }, goal);
        if (missingAfter > missingBefore) continue;
      }

      const needGain = tradeNeedTotal(bot.resources) - tradeNeedTotal(afterBot);
      const goalGain = goal
        ? missingFor(bot, goal) - missingFor({ resources: afterBot }, goal)
        : 0;
      const botGain = needGain + goalGain * 2.2;
      if (botGain < minGain) continue;

      const ratio = giveAmt / wantTotal;
      const ratioScore =
        difficulty === 'hard'
          ? botGain + ratio * 0.35
          : difficulty === 'easy'
            ? botGain - Math.abs(ratio - 1) * 0.55
            : botGain - Math.abs(ratio - 1) * 0.18;
      if (!best || ratioScore > best.score) {
        best = {
          give: { [giveRes]: giveAmt },
          receive: { ...humanWants },
          score: ratioScore,
        };
      }
    }
  }

  return best ? { give: best.give, receive: best.receive } : null;
}

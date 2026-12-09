import { Rng } from '../rng';
import {
  Board,
  RESOURCES,
  RES_LABEL,
  ResourceType,
  hexKey,
} from '../types';
import {
  COSTS,
  DEV_DECK,
  DEFAULT_VP_TO_WIN,
  DevCardType,
  GameState,
  PIECE_STOCK,
  PlayerState,
  PlayerStats,
  VP_TO_WIN_OPTIONS,
} from './types';
import { buildVertexGraph, longestRoadLength } from './longestRoad';

export class IllegalMoveError extends Error {}

export interface PlayerConfig {
  name: string;
  color?: string;
}

const PLAYER_COLORS = ['#e63946', '#457b9d', '#f4a261', '#8338ec'];

function formatResBundle(bundle: Partial<Record<ResourceType, number>>): string {
  return RESOURCES.filter((r) => (bundle[r] ?? 0) > 0)
    .map((r) => `${bundle[r]}× ${RES_LABEL[r]}`)
    .join(', ');
}

function emptyResources(): Record<ResourceType, number> {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
}

export function emptyPlayerStats(): PlayerStats {
  return {
    produced: emptyResources(),
    blocked: emptyResources(),
    bankTrades: 0,
    playerTrades: 0,
    stealsMade: 0,
    stealsSuffered: 0,
  };
}

function makePlayer(id: number, cfg?: PlayerConfig): PlayerState {
  return {
    id,
    name: cfg?.name ?? `Spieler ${id + 1}`,
    color: cfg?.color ?? PLAYER_COLORS[id % PLAYER_COLORS.length],
    resources: emptyResources(),
    devCards: [],
    newDevCards: [],
    playedKnights: 0,
    roadsLeft: PIECE_STOCK.roads,
    settlementsLeft: PIECE_STOCK.settlements,
    citiesLeft: PIECE_STOCK.cities,
  };
}

export interface GameOptions {
  victoryPoints?: number;
}

export interface EngineSnapshot {
  version: 1;
  state: GameState;
  rng: number;
  devDeck: DevCardType[];
}

const RES_ICON: Record<ResourceType, string> = {
  wood: '🌲',
  brick: '🧱',
  sheep: '🐑',
  wheat: '🌾',
  ore: '⛰️',
};

export class GameEngine {
  readonly state: GameState;
  private rng: Rng;
  private vertexGraph = new Map<string, Array<{ vertex: string; edge: string }>>();
  private devDeck: DevCardType[] = [];

  constructor(board: Board, players: PlayerConfig[], seed = Date.now() >>> 0, options: GameOptions = {}) {
    this.rng = new Rng(seed);
    this.devDeck = this.rng.shuffle([...DEV_DECK]);
    const desertEntry = Object.entries(board.hexes).find(([, h]) => h.terrain === 'desert');
    const robberHex = desertEntry ? desertEntry[0] : Object.keys(board.hexes)[0];
    const victoryPoints = normalizeVictoryPoints(options.victoryPoints);

    this.state = {
      board,
      players: players.map((p, i) => makePlayer(i, p)),
      current: 0,
      phase: 'setup',
      setupStep: 0,
      dice: null,
      rollHistory: [],
      vpHistory: [{ turn: 0, points: players.map(() => 0) }],
      vertexBuildings: {},
      roadOwners: {},
      robberHex,
      longestRoadOwner: null,
      largestArmyOwner: null,
      freeRoads: 0,
      playedDevThisTurn: false,
      pendingSetupVertex: null,
      stealCandidates: [],
      discardQueue: [],
      lastProduction: [],
      productionTotals: emptyResources(),
      blockedProduction: emptyResources(),
      playerStats: players.map(() => emptyPlayerStats()),
      publicHands: players.map(() => emptyResources()),
      lastTrade: null,
      lastPlayerTrade: null,
      pendingTradeOffer: null,
      playerTradeResolvedThisTurn: false,
      lastSteal: null,
      lastMonopoly: null,
      winner: null,
      victoryPoints,
      log: [`Spiel gestartet – Ziel: ${victoryPoints} Siegpunkte`],
    };
    this.vertexGraph = buildVertexGraph(board);
  }

  takeSnapshot(): EngineSnapshot {
    return {
      version: 1,
      state: structuredClone(this.state),
      rng: this.rng.getState(),
      devDeck: this.devDeck.slice(),
    };
  }

  loadSnapshot(snap: EngineSnapshot): void {
    if (snap.version !== 1) throw new Error('Unbekannte Spielstand-Version');
    (this as { state: GameState }).state = structuredClone(snap.state);
    // Saves from before per-player statistics existed
    if (!Array.isArray(this.state.playerStats)) {
      this.state.playerStats = this.state.players.map(() => emptyPlayerStats());
    }
    // Saves from before public hand tracking: nothing is known about the cards yet
    if (!Array.isArray(this.state.publicHands)) {
      this.state.publicHands = this.state.players.map((p) => {
        const size = this.handCount(p.id) / RESOURCES.length;
        return { wood: size, brick: size, sheep: size, wheat: size, ore: size };
      });
    }
    // Saves from before score progression existed start their chart at the saved score.
    if (!Array.isArray(this.state.vpHistory)) {
      this.state.vpHistory = [{
        turn: this.state.rollHistory.length,
        points: this.state.players.map((player) => this.totalVP(player.id)),
      }];
    }
    this.rng.setState(snap.rng);
    this.devDeck = snap.devDeck.slice();
    this.vertexGraph = buildVertexGraph(this.state.board);
  }

  // ---------- helpers ----------

  private get s(): GameState {
    return this.state;
  }

  private require(cond: unknown, msg: string): asserts cond {
    if (!cond) throw new IllegalMoveError(msg);
  }

  private log(msg: string): void {
    this.s.log.push(msg);
    if (this.s.log.length > 200) this.s.log.shift();
  }

  /** Add a chart point only when the score actually changed. */
  private recordVpHistory(): void {
    const points = this.s.players.map((player) => this.totalVP(player.id));
    const last = this.s.vpHistory.at(-1);
    if (last && last.points.every((point, i) => point === points[i])) return;
    this.s.vpHistory.push({ turn: this.s.rollHistory.length, points });
  }

  /** Public view: everybody saw `player` gain (+) or lose (-) these cards. */
  private observe(player: number, delta: Partial<Record<ResourceType, number>>): void {
    const view = this.s.publicHands[player];
    for (const r of RESOURCES) view[r] += delta[r] ?? 0;
    this.rebalancePublicHand(player);
  }

  /**
   * Keeps the public view consistent with the real hand size, which is public.
   * Cards lost face down (steals, discards) shrink every resource proportionally.
   */
  private rebalancePublicHand(player: number): void {
    const view = this.s.publicHands[player];
    const size = this.handCount(player);
    for (const r of RESOURCES) if (view[r] < 0) view[r] = 0;
    const sum = RESOURCES.reduce((total, r) => total + view[r], 0);
    for (const r of RESOURCES) {
      view[r] = size === 0 ? 0 : sum > 0 ? (view[r] * size) / sum : size / RESOURCES.length;
    }
  }

  /** Setup snake order: 0..N-1 then N-1..0 */
  setupPlayer(): number {
    const n = this.s.players.length;
    return this.s.setupStep < n ? this.s.setupStep : 2 * n - 1 - this.s.setupStep;
  }

  isSetupTurn(): boolean {
    return this.s.phase === 'setup';
  }

  currentPlayer(): PlayerState {
    return this.isSetupTurn()
      ? this.s.players[this.setupPlayer()]
      : this.s.players[this.s.current];
  }

  totalVP(playerId: number): number {
    let vp = 0;
    for (const b of Object.values(this.s.vertexBuildings)) {
      if (b.player === playerId) vp += b.city ? 2 : 1;
    }
    const p = this.s.players[playerId];
    // VP cards count immediately (even if bought this turn); they are never "played"
    vp += p.devCards.filter((c) => c === 'victoryPoint').length;
    vp += p.newDevCards.filter((c) => c === 'victoryPoint').length;
    if (this.s.longestRoadOwner === playerId) vp += 2;
    if (this.s.largestArmyOwner === playerId) vp += 2;
    return vp;
  }

  /** Visible VP excluding secret victory-point development cards */
  publicVP(playerId: number): number {
    const p = this.s.players[playerId];
    const secret =
      p.devCards.filter((c) => c === 'victoryPoint').length +
      p.newDevCards.filter((c) => c === 'victoryPoint').length;
    return this.totalVP(playerId) - secret;
  }

  vpBreakdown(playerId: number): {
    settlements: number;
    cities: number;
    settlementVp: number;
    cityVp: number;
    longestRoad: boolean;
    largestArmy: boolean;
    vpCards: number;
    total: number;
    publicTotal: number;
    goal: number;
  } {
    let settlements = 0;
    let cities = 0;
    for (const b of Object.values(this.s.vertexBuildings)) {
      if (b.player !== playerId) continue;
      if (b.city) cities++;
      else settlements++;
    }
    const p = this.s.players[playerId];
    const vpCards =
      p.devCards.filter((c) => c === 'victoryPoint').length +
      p.newDevCards.filter((c) => c === 'victoryPoint').length;
    return {
      settlements,
      cities,
      settlementVp: settlements,
      cityVp: cities * 2,
      longestRoad: this.s.longestRoadOwner === playerId,
      largestArmy: this.s.largestArmyOwner === playerId,
      vpCards,
      total: this.totalVP(playerId),
      publicTotal: this.publicVP(playerId),
      goal: this.s.victoryPoints,
    };
  }

  // ---------- placement queries ----------

  private neighborsOf(vertex: string): string[] {
    return (this.vertexGraph.get(vertex) ?? []).map((n) => n.vertex);
  }

  canPlaceSettlement(vertex: string, player: number): boolean {
    if (this.s.vertexBuildings[vertex]) return false;
    for (const nv of this.neighborsOf(vertex)) {
      if (this.s.vertexBuildings[nv]) return false;
    }
    if (this.isSetupTurn()) return true;
    return this.vertexGraph
      .get(vertex)!
      .some(({ edge }) => this.s.roadOwners[edge] === player);
  }

  validSettlementSpots(player: number): string[] {
    return this.s.board.vertices.filter((v) => this.canPlaceSettlement(v, player));
  }

  canPlaceRoad(edge: string, player: number): boolean {
    if (this.s.roadOwners[edge] !== undefined || this.s.players[player].roadsLeft <= 0) return false;
    const [a, b] = this.s.board.edges[edge];
    const connects = (v: string): boolean => {
      if (!this.isSetupTurn()) {
        const owner = this.s.vertexBuildings[v];
        if (owner?.player === player) return true;
        if (owner) return false; // foreign settlement blocks passage
      } else if (this.s.vertexBuildings[v]?.player === player) {
        return true;
      }
      if (this.s.vertexBuildings[v]) return false;
      return this.vertexGraph
        .get(v)!
        .some(({ edge: e2 }) => e2 !== edge && this.s.roadOwners[e2] === player);
    };
    return connects(a) || connects(b);
  }

  validRoadSpots(player: number): string[] {
    return Object.keys(this.s.board.edges).filter((e) => this.canPlaceRoad(e, player));
  }

  /** Road spots for the current situation (setup: must touch pending settlement) */
  currentValidRoadSpots(): string[] {
    const player = this.currentPlayer();
    if (this.isSetupTurn() && this.s.pendingSetupVertex !== null) {
      const pending = this.s.pendingSetupVertex;
      return Object.keys(this.s.board.edges).filter(
        (e) =>
          this.s.board.edges[e].includes(pending) &&
          this.s.roadOwners[e] === undefined &&
          this.canPlaceRoad(e, player.id)
      );
    }
    return this.validRoadSpots(player.id);
  }

  canUpgradeCity(vertex: string, player: number): boolean {
    const b = this.s.vertexBuildings[vertex];
    return !!b && !b.city && b.player === player && !this.isSetupTurn();
  }

  // ---------- ports & trading ----------

  bestBankRatio(player: number, resource: ResourceType): number {
    let ratio = 4; // bank default without a harbor
    for (const port of this.s.board.ports) {
      const serves = port.vertices.some((v) => this.s.vertexBuildings[v]?.player === player);
      if (!serves) continue;
      if (port.resource === resource || port.resource === null) {
        ratio = Math.min(ratio, port.ratio);
      }
    }
    return ratio;
  }

  tradeBank(player: number, give: ResourceType, receive: ResourceType): void {
    this.require(this.s.phase === 'main', 'Handeln nur nach dem Würfeln');
    this.require(player === this.s.current, 'Nur der aktive Spieler darf handeln');
    this.require(give !== receive, 'Gib und nimm müssen verschieden sein');
    const ratio = this.bestBankRatio(player, give);
    this.require(ratio > 0, 'Kein Handelsplatz verfügbar');
    const p = this.s.players[player];
    this.require(p.resources[give] >= ratio, `Nicht genug ${RES_LABEL[give]}`);
    p.resources[give] -= ratio;
    p.resources[receive] += 1;
    this.observe(player, { [give]: -ratio, [receive]: 1 });
    this.s.lastTrade = { player, give, receive, ratio };
    this.s.playerStats[player].bankTrades++;
    this.log(`${p.name} tauscht ${ratio}× ${RES_LABEL[give]} gegen 1× ${RES_LABEL[receive]}`);
  }

  private assertPlayerTrade(
    from: number,
    to: number,
    give: Partial<Record<ResourceType, number>>,
    receive: Partial<Record<ResourceType, number>>
  ): void {
    this.require(this.s.phase === 'main', 'Handeln nur nach dem Würfeln');
    this.require(from === this.s.current, 'Nur der aktive Spieler darf handeln');
    this.require(from !== to, 'Nicht mit dir selbst handeln');
    this.require(!this.s.pendingTradeOffer, 'Zuerst das offene Handelsangebot klären');
    const giveTotal = RESOURCES.reduce((sum, r) => sum + (give[r] ?? 0), 0);
    const recvTotal = RESOURCES.reduce((sum, r) => sum + (receive[r] ?? 0), 0);
    this.require(giveTotal > 0 && recvTotal > 0, 'Beide Seiten müssen Rohstoffe tauschen');
    const fp = this.s.players[from];
    const tp = this.s.players[to];
    for (const r of RESOURCES) {
      const g = give[r] ?? 0;
      const rc = receive[r] ?? 0;
      this.require(g >= 0 && rc >= 0, 'Ungültige Menge');
      this.require(fp.resources[r] >= g, `Nicht genug ${RES_LABEL[r]}`);
      this.require(tp.resources[r] >= rc, `${tp.name} hat nicht genug ${RES_LABEL[r]}`);
    }
  }

  /** Free trade between two players (any amounts / rates). Initiator is the active player. */
  tradePlayers(
    from: number,
    to: number,
    give: Partial<Record<ResourceType, number>>,
    receive: Partial<Record<ResourceType, number>>
  ): void {
    this.assertPlayerTrade(from, to, give, receive);
    const fp = this.s.players[from];
    const tp = this.s.players[to];
    const fromDelta: Partial<Record<ResourceType, number>> = {};
    const toDelta: Partial<Record<ResourceType, number>> = {};
    for (const r of RESOURCES) {
      const g = give[r] ?? 0;
      const rc = receive[r] ?? 0;
      fp.resources[r] -= g;
      fp.resources[r] += rc;
      tp.resources[r] -= rc;
      tp.resources[r] += g;
      fromDelta[r] = rc - g;
      toDelta[r] = g - rc;
    }
    this.observe(from, fromDelta);
    this.observe(to, toDelta);
    this.s.playerTradeResolvedThisTurn = true;
    this.s.playerStats[from].playerTrades++;
    this.s.playerStats[to].playerTrades++;
    this.s.lastPlayerTrade = { from, to, give: { ...give }, receive: { ...receive } };
    this.log(
      `${fp.name} handelt mit ${tp.name}: ${formatResBundle(give)} ↔ ${formatResBundle(receive)}`
    );
  }

  /** Bot (or player) proposes a trade; partner must accept before resources move. */
  offerPlayerTrade(
    from: number,
    to: number,
    give: Partial<Record<ResourceType, number>>,
    receive: Partial<Record<ResourceType, number>>
  ): void {
    this.assertPlayerTrade(from, to, give, receive);
    this.s.pendingTradeOffer = { from, to, give: { ...give }, receive: { ...receive } };
    const fp = this.s.players[from];
    const tp = this.s.players[to];
    this.log(
      `${fp.name} bietet ${tp.name} einen Handel an: ${formatResBundle(give)} ↔ ${formatResBundle(receive)}`
    );
  }

  resolvePendingTrade(accept: boolean): void {
    const offer = this.s.pendingTradeOffer;
    this.require(offer, 'Kein offenes Handelsangebot');
    this.s.pendingTradeOffer = null;
    if (!accept) {
      this.s.playerTradeResolvedThisTurn = true;
      this.log(`${this.s.players[offer.to].name} lehnt den Handel ab`);
      return;
    }
    this.tradePlayers(offer.from, offer.to, offer.give, offer.receive);
  }

  remainingDevCards(): number {
    return this.devDeck.length;
  }

  // ---------- actions ----------

  placeSettlement(vertex: string): void {
    const player = this.currentPlayer();
    this.require(this.canPlaceSettlement(vertex, player.id), 'Siedlung hier nicht erlaubt');
    if (!this.isSetupTurn()) {
      this.require(player.settlementsLeft > 0, 'Keine Siedlungen mehr übrig');
      this.pay(player.id, COSTS.settlement);
      player.settlementsLeft--;
    } else {
      this.require(this.s.pendingSetupVertex === null, 'Zuerst die Straße an die letzte Siedlung anschließen');
      player.settlementsLeft--;
      if (this.s.setupStep >= this.s.players.length) {
        this.grantSetupResources(vertex, player);
      }
    }
    this.s.vertexBuildings[vertex] = { player: player.id, city: false };
    if (this.isSetupTurn()) {
      this.s.pendingSetupVertex = vertex;
    }
    this.log(`${player.name} baut eine Siedlung`);
    this.recordVpHistory();
  }

  placeSetupRoad(edge: string): void {
    this.require(this.isSetupTurn(), 'Nur in der Aufbauphase');
    const player = this.currentPlayer();
    const pending = this.s.pendingSetupVertex;
    this.require(pending !== null, 'Zuerst eine Siedlung platzieren');
    this.require(this.s.board.edges[edge].includes(pending), 'Straße muss an der neuen Siedlung anschließen');
    this.require(this.canPlaceRoad(edge, player.id), 'Straße hier nicht erlaubt');
    this.s.roadOwners[edge] = player.id;
    player.roadsLeft--;
    this.s.pendingSetupVertex = null;
    this.log(`${player.name} baut eine Straße`);
    this.advanceSetup();
  }

  private grantSetupResources(vertex: string, player: PlayerState): void {
    const gained: Partial<Record<ResourceType, number>> = {};
    for (const hk of this.s.board.vertexLand[vertex]) {
      const hex = this.s.board.hexes[hk];
      if (hex.numberToken !== null) {
        const res = this.terrainResource(hex.terrain);
        if (res) {
          player.resources[res]++;
          gained[res] = (gained[res] ?? 0) + 1;
        }
      }
    }
    this.observe(player.id, gained);
  }

  private advanceSetup(): void {
    this.s.setupStep++;
    const n = this.s.players.length;
    if (this.s.setupStep >= 2 * n) {
      this.s.phase = 'roll';
      this.s.current = 0;
      this.log(`Aufbau beendet – ${this.s.players[0].name} beginnt`);
    }
  }

  private handCount(playerId: number): number {
    return Object.values(this.s.players[playerId].resources).reduce((a, b) => a + b, 0);
  }

  /** Cards to return when rolling a 7 with more than 7 resource cards */
  requiredDiscardCount(playerId: number): number {
    const count = this.handCount(playerId);
    return count > 7 ? Math.floor(count / 2) : 0;
  }

  private chooseDiscard(player: number, count: number): Partial<Record<ResourceType, number>> {
    const p = this.s.players[player];
    const picks: Partial<Record<ResourceType, number>> = {};
    let left = count;
    while (left > 0) {
      let best: ResourceType | null = null;
      let bestHave = -1;
      for (const r of RESOURCES) {
        const have = p.resources[r] - (picks[r] ?? 0);
        if (have > bestHave) {
          bestHave = have;
          best = r;
        }
      }
      this.require(best !== null, 'Nicht genug Karten zum Abgeben');
      picks[best] = (picks[best] ?? 0) + 1;
      left--;
    }
    return picks;
  }

  private applyDiscard(player: number, amounts: Partial<Record<ResourceType, number>>): void {
    const p = this.s.players[player];
    for (const r of RESOURCES) {
      const n = amounts[r] ?? 0;
      if (n > 0) p.resources[r] -= n;
    }
    // Discarded cards are not shown to the table
    this.rebalancePublicHand(player);
  }

  private advanceDiscard(): void {
    while (this.s.discardQueue.length > 0) {
      const head = this.s.discardQueue[0]!;
      if (head.player === 0) break;
      const picks = this.chooseDiscard(head.player, head.count);
      this.applyDiscard(head.player, picks);
      this.log(`${this.s.players[head.player].name} gibt ${head.count} Karten ab`);
      this.s.discardQueue.shift();
    }
    if (this.s.discardQueue.length === 0) {
      this.s.phase = 'robber';
    }
  }

  /** Return half the hand (rounded down) after a 7; human player 0 chooses via UI */
  discardResources(player: number, amounts: Partial<Record<ResourceType, number>>): void {
    this.require(this.s.phase === 'discard', 'Jetzt keine Karten abzugeben');
    const head = this.s.discardQueue[0];
    this.require(head && head.player === player, 'Du bist nicht an der Reihe');
    const total = RESOURCES.reduce((sum, r) => sum + (amounts[r] ?? 0), 0);
    this.require(total === head.count, `Genau ${head.count} Karten abgeben`);
    const p = this.s.players[player];
    for (const r of RESOURCES) {
      const n = amounts[r] ?? 0;
      this.require(n >= 0 && p.resources[r] >= n, `Nicht genug ${RES_LABEL[r]}`);
    }
    this.applyDiscard(player, amounts);
    this.log(`${p.name} gibt ${total} Karten ab`);
    this.s.discardQueue.shift();
    this.advanceDiscard();
  }

  roll(): [number, number] {
    this.require(this.s.phase === 'roll' && !this.isSetupTurn(), 'Jetzt ist nicht würfeln dran');
    const dice: [number, number] = [1 + this.rng.int(6), 1 + this.rng.int(6)];
    this.s.dice = dice;
    const sum = dice[0] + dice[1];
    this.s.rollHistory.push({ player: this.s.current, dice, sum });
    this.log(`Würfel: ${dice[0]} + ${dice[1]} = ${sum}`);

    if (sum === 7) {
      this.sevenRolled();
    } else {
      this.distributeResources(sum);
      this.s.phase = 'main';
    }
    return dice;
  }

  private sevenRolled(): void {
    this.s.lastProduction = [];
    this.s.discardQueue = [];
    for (const p of this.s.players) {
      const need = this.requiredDiscardCount(p.id);
      if (need > 0) this.s.discardQueue.push({ player: p.id, count: need });
    }
    if (this.s.discardQueue.length === 0) {
      this.s.phase = 'robber';
    } else {
      this.s.phase = 'discard';
      this.advanceDiscard();
    }
  }

  private distributeResources(sum: number): void {
    this.s.lastProduction = [];
    for (const [hk, hex] of Object.entries(this.s.board.hexes)) {
      if (hex.numberToken !== sum) continue;
      const res = this.terrainResource(hex.terrain);
      if (!res) continue;
      const blocked = hexKey(hex.coord) === this.s.robberHex;
      for (const [vk, building] of Object.entries(this.s.vertexBuildings)) {
        if (!this.s.board.vertexLand[vk]?.includes(hk)) continue;
        const amount = building.city ? 2 : 1;
        if (blocked) {
          this.s.blockedProduction[res] += amount;
          this.s.playerStats[building.player].blocked[res] += amount;
          continue;
        }
        this.s.players[building.player].resources[res] += amount;
        this.observe(building.player, { [res]: amount });
        this.s.productionTotals[res] += amount;
        this.s.playerStats[building.player].produced[res] += amount;
        const existing = this.s.lastProduction.find(
          (p) => p.hex === hk && p.player === building.player && p.resource === res
        );
        if (existing) existing.amount += amount;
        else this.s.lastProduction.push({ hex: hk, player: building.player, resource: res, amount });
      }
    }
  }

  private terrainResource(terrain: string): ResourceType | null {
    switch (terrain) {
      case 'forest': return 'wood';
      case 'hills': return 'brick';
      case 'pasture': return 'sheep';
      case 'fields': return 'wheat';
      case 'mountains': return 'ore';
      default: return null;
    }
  }

  private robberLog(toHexKey: string): string {
    const hex = this.s.board.hexes[toHexKey];
    const res = hex ? this.terrainResource(hex.terrain) : null;
    const humanOn = Object.entries(this.s.vertexBuildings).some(
      ([vk, b]) => b.player === 0 && this.s.board.vertexLand[vk]?.includes(toHexKey)
    );
    const botMoved = this.currentPlayer().id !== 0;
    if (!res || !hex || hex.numberToken === null) {
      return botMoved && humanOn ? '🦹 Räuber blockiert dein Wüstenfeld' : '🦹 Räuber zieht auf die Wüste';
    }
    const field = `${RES_LABEL[res]} (${hex.numberToken})`;
    if (botMoved && humanOn) return `🦹 Räuber blockiert dein ${RES_LABEL[res]}-Feld (${hex.numberToken})`;
    return `🦹 Räuber zieht auf ${field}`;
  }

  moveRobber(toHexKey: string): void {
    this.require(this.s.phase === 'robber', 'Räuber jetzt nicht verschiebbar');
    this.require(toHexKey !== this.s.robberHex, 'Räuber muss sich bewegen');
    const hex = this.s.board.hexes[toHexKey];
    this.require(!!hex, 'Unbekanntes Feld');
    this.require(hex.terrain !== 'sea', 'Räuber nur auf Land');
    this.s.robberHex = toHexKey;
    const victimIds = new Set<number>();
    for (const [vk, b] of Object.entries(this.s.vertexBuildings)) {
      if (b.player === this.currentPlayer().id) continue;
      if (this.s.board.vertexLand[vk]?.includes(toHexKey)) victimIds.add(b.player);
    }
    this.s.stealCandidates = [...victimIds].filter((id) =>
      Object.values(this.s.players[id].resources).reduce((a, b) => a + b, 0) > 0
    );
    this.log(this.robberLog(toHexKey));
    if (this.s.stealCandidates.length === 0) this.finishRobber();
  }

  steal(victim: number): void {
    this.require(this.s.phase === 'robber', 'Nichts zu stehlen');
    this.require(this.s.stealCandidates.includes(victim), 'Opfer nicht wählbar');
    const thief = this.currentPlayer();
    const v = this.s.players[victim];
    const pool: ResourceType[] = [];
    for (const r of RESOURCES) for (let i = 0; i < v.resources[r]; i++) pool.push(r);
    const res = pool[this.rng.int(pool.length)];
    this.require(res !== undefined, 'Nichts zu stehlen');
    // Onlookers only see a face-down card change hands: the thief gains what the
    // victim was expected to hold, the victim shrinks evenly.
    const victimView = this.s.publicHands[victim];
    const victimSum = RESOURCES.reduce((total, r) => total + victimView[r], 0);
    const thiefView = this.s.publicHands[thief.id];
    for (const r of RESOURCES) {
      thiefView[r] += victimSum > 0 ? victimView[r] / victimSum : 1 / RESOURCES.length;
    }
    v.resources[res]--;
    thief.resources[res]++;
    this.rebalancePublicHand(thief.id);
    this.rebalancePublicHand(victim);
    this.s.lastSteal = { thief: thief.id, victim, resource: res };
    this.s.playerStats[thief.id].stealsMade++;
    this.s.playerStats[victim].stealsSuffered++;
    const icon = RES_ICON[res];
    if (thief.id === 0) this.log(`Du klaust ${v.name} 1× ${icon} ${RES_LABEL[res]}`);
    else if (victim === 0) this.log(`${thief.name} klaut dir 1× ${icon} ${RES_LABEL[res]}`);
    else this.log(`${thief.name} klaut 1× ${icon} ${RES_LABEL[res]} von ${v.name}`);
    this.s.stealCandidates = [];
    this.finishRobber();
  }

  /** After robber + optional steal: resume roll if dice not yet cast, else main */
  private finishRobber(): void {
    this.s.phase = this.s.dice === null ? 'roll' : 'main';
  }

  buildRoad(edge: string): void {
    const free = this.s.freeRoads > 0;
    this.require(
      this.s.phase === 'main' || (free && this.s.phase === 'roll'),
      'Nur im Hauptzug baubar'
    );
    const player = this.currentPlayer();
    this.require(this.canPlaceRoad(edge, player.id), 'Straße hier nicht erlaubt');
    if (!free) this.pay(player.id, COSTS.road);
    else this.s.freeRoads--;
    this.s.roadOwners[edge] = player.id;
    player.roadsLeft--;
    this.log(`${player.name} baut eine Straße${free ? ' (kostenlos)' : ''}`);
    this.updateLongestRoad();
  }

  buildSettlement(vertex: string): void {
    this.require(this.s.phase === 'main', 'Nur im Hauptzug baubar');
    const player = this.currentPlayer();
    this.require(this.canPlaceSettlement(vertex, player.id), 'Siedlung hier nicht erlaubt');
    this.require(player.settlementsLeft > 0, 'Keine Siedlungen mehr übrig');
    this.pay(player.id, COSTS.settlement);
    player.settlementsLeft--;
    this.s.vertexBuildings[vertex] = { player: player.id, city: false };
    this.log(`${player.name} baut eine Siedlung`);
    this.updateLongestRoad();
    this.recordVpHistory();
  }

  buildCity(vertex: string): void {
    this.require(this.s.phase === 'main', 'Nur im Hauptzug baubar');
    const player = this.currentPlayer();
    this.require(this.canUpgradeCity(vertex, player.id), 'Stadt hier nicht möglich');
    this.require(player.citiesLeft > 0, 'Keine Städte mehr übrig');
    this.pay(player.id, COSTS.city);
    player.citiesLeft--;
    player.settlementsLeft++;
    this.s.vertexBuildings[vertex].city = true;
    this.log(`${player.name} baut eine Stadt`);
    this.recordVpHistory();
  }

  buyDevCard(): import('./types').DevCardType {
    const player = this.currentPlayer();
    this.require(this.s.phase === 'main', 'Nur im Hauptzug kaufbar');
    this.require(this.devDeck.length > 0, 'Entwicklungskarten aufgebraucht');
    this.pay(player.id, COSTS.devCard);
    const card = this.devDeck.pop()!;
    player.newDevCards.push(card);
    this.log(`${player.name} kauft eine Entwicklungskarte`);
    this.recordVpHistory();
    return card;
  }

  private consumeDevPlay(): void {
    this.require(!this.s.playedDevThisTurn, 'Nur eine Entwicklungskarte pro Zug');
    this.require(
      this.s.phase === 'main' || this.s.phase === 'roll',
      'Entwicklungskarte jetzt nicht spielbar'
    );
  }

  playKnight(): void {
    const player = this.currentPlayer();
    this.consumeDevPlay();
    const idx = player.devCards.indexOf('knight');
    this.require(idx >= 0, 'Kein spielbarer Ritter');
    this.s.playedDevThisTurn = true;
    player.devCards.splice(idx, 1);
    player.playedKnights++;
    this.log(`${player.name} spielt einen Ritter`);
    this.updateLargestArmy();
    this.s.phase = 'robber';
    this.s.stealCandidates = [];
  }

  playRoadBuilding(): void {
    const player = this.currentPlayer();
    this.consumeDevPlay();
    const idx = player.devCards.indexOf('roadBuilding');
    this.require(idx >= 0, 'Karte nicht verfügbar');
    this.s.playedDevThisTurn = true;
    player.devCards.splice(idx, 1);
    this.s.freeRoads += 2;
    this.log(`${player.name} spielt Straßenbau (2 kostenlose Straßen)`);
  }

  playYearOfPlenty(res1: ResourceType, res2: ResourceType): void {
    const player = this.currentPlayer();
    this.consumeDevPlay();
    const idx = player.devCards.indexOf('yearOfPlenty');
    this.require(idx >= 0, 'Karte nicht verfügbar');
    this.s.playedDevThisTurn = true;
    player.devCards.splice(idx, 1);
    player.resources[res1]++;
    player.resources[res2]++;
    this.observe(player.id, res1 === res2 ? { [res1]: 2 } : { [res1]: 1, [res2]: 1 });
    this.log(`${player.name} spielt Erfindung (+${RES_LABEL[res1]}, +${RES_LABEL[res2]})`);
  }

  playMonopoly(resource: ResourceType): void {
    const player = this.currentPlayer();
    this.consumeDevPlay();
    const idx = player.devCards.indexOf('monopoly');
    this.require(idx >= 0, 'Karte nicht verfügbar');
    this.s.playedDevThisTurn = true;
    player.devCards.splice(idx, 1);
    const from: Array<{ player: number; count: number }> = [];
    let taken = 0;
    for (const other of this.s.players) {
      if (other.id === player.id) continue;
      const count = other.resources[resource];
      if (count > 0) from.push({ player: other.id, count });
      taken += count;
      other.resources[resource] = 0;
      // Everybody now knows this player holds none of it
      this.s.publicHands[other.id][resource] = 0;
      this.rebalancePublicHand(other.id);
    }
    player.resources[resource] += taken;
    this.observe(player.id, { [resource]: taken });
    this.s.lastMonopoly = { player: player.id, resource, from };
    this.log(`${player.name} spielt Monopol (${taken}× ${RES_LABEL[resource]})`);
  }

  endTurn(): void {
    this.require(this.s.phase === 'main', 'Zug kann jetzt nicht beendet werden');
    const player = this.currentPlayer();
    player.devCards.push(...player.newDevCards);
    player.newDevCards = [];
    this.s.pendingTradeOffer = null;
    this.s.playerTradeResolvedThisTurn = false;
    this.checkWin();
    if (this.s.winner !== null) return;
    this.s.current = (this.s.current + 1) % this.s.players.length;
    this.s.phase = 'roll';
    this.s.dice = null;
    this.s.playedDevThisTurn = false;
    this.s.freeRoads = 0; // unused Road Building roads are forfeited
    this.log(`${this.currentPlayer().name} ist am Zug`);
  }

  // ---------- internals ----------

  private pay(playerId: number, cost: Partial<Record<ResourceType, number>>): void {
    const p = this.s.players[playerId];
    for (const [res, amount] of Object.entries(cost)) {
      this.require(p.resources[res as ResourceType] >= (amount ?? 0), `Nicht genug ${RES_LABEL[res as ResourceType]}`);
    }
    const paid: Partial<Record<ResourceType, number>> = {};
    for (const [res, amount] of Object.entries(cost)) {
      p.resources[res as ResourceType] -= amount ?? 0;
      paid[res as ResourceType] = -(amount ?? 0);
    }
    this.observe(playerId, paid);
  }

  private updateLongestRoad(): void {
    // Official: need ≥5 continuous roads; ties keep current holder if still tied, else card aside
    const lengths = this.s.players.map((p) =>
      longestRoadLength(this.s.board, this.s.roadOwners, p.id, this.s.vertexBuildings)
    );
    const max = Math.max(0, ...lengths);
    const prev = this.s.longestRoadOwner;
    let next: number | null = null;
    if (max >= 5) {
      const leaders = lengths
        .map((len, id) => (len === max ? id : -1))
        .filter((id) => id >= 0);
      if (leaders.length === 1) next = leaders[0];
      else if (prev !== null && leaders.includes(prev)) next = prev;
      // else: tied without current holder → set aside (null)
    }
    if (next !== prev) {
      if (next !== null) {
        this.log(`${this.s.players[next].name} hat die längste Handelsstraße!`);
      }
      this.s.longestRoadOwner = next;
      this.recordVpHistory();
    }
  }

  private updateLargestArmy(): void {
    const holder = this.s.largestArmyOwner;
    const player = this.currentPlayer();
    if (player.id === holder) return;
    const holderKnights = holder !== null ? this.s.players[holder].playedKnights : 2;
    if (player.playedKnights > holderKnights && player.playedKnights >= 3) {
      this.s.largestArmyOwner = player.id;
      this.log(`${player.name} hat die größte Rittermacht!`);
      this.recordVpHistory();
    }
  }

  private checkWin(): void {
    if (this.isSetupTurn() || this.s.phase === 'gameOver') return;
    const p = this.currentPlayer();
    if (this.totalVP(p.id) >= this.s.victoryPoints) {
      this.s.winner = p.id;
      this.s.phase = 'gameOver';
      this.log(`${p.name} gewinnt mit ${this.totalVP(p.id)} Siegpunkten!`);
    }
  }
}

function normalizeVictoryPoints(value: number | undefined): number {
  if (value === undefined) return DEFAULT_VP_TO_WIN;
  const n = Math.round(value);
  return (VP_TO_WIN_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_VP_TO_WIN;
}

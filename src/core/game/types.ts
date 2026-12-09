import { Board, ResourceType } from '../types';

export type DevCardType = 'knight' | 'victoryPoint' | 'monopoly' | 'roadBuilding' | 'yearOfPlenty';

export type Phase =
  | 'setup'
  | 'roll'
  | 'discard'
  | 'main'
  | 'robber'
  | 'gameOver';

export interface PlayerState {
  id: number;
  name: string;
  color: string;
  resources: Record<ResourceType, number>;
  /** Playable dev cards (bought in earlier turns) */
  devCards: DevCardType[];
  /** Dev cards bought this turn - not playable yet */
  newDevCards: DevCardType[];
  playedKnights: number;
  roadsLeft: number;
  settlementsLeft: number;
  citiesLeft: number;
}

/** Per-player counters for the end-of-game statistics */
export interface PlayerStats {
  /** Resources received from dice rolls (not setup, trades or cards) */
  produced: Record<ResourceType, number>;
  /** Dice production that the robber blocked for this player */
  blocked: Record<ResourceType, number>;
  /** Bank and harbor trades */
  bankTrades: number;
  /** Completed trades with other players (counted for both sides) */
  playerTrades: number;
  /** Robber steals this player made */
  stealsMade: number;
  /** Times this player was robbed */
  stealsSuffered: number;
}

export interface Building {
  player: number;
  city: boolean;
}

export interface DiceRollRecord {
  player: number;
  dice: [number, number];
  sum: number;
}

/** A score snapshot taken whenever one or more players' victory points change. */
export interface VpHistoryEntry {
  /** Number of dice rolls completed when this score was reached. */
  turn: number;
  /** Victory points indexed by player id. */
  points: number[];
}

export interface GameState {
  board: Board;
  players: PlayerState[];
  current: number;
  phase: Phase;
  /** Progress within setup phase (snake order) */
  setupStep: number;
  dice: [number, number] | null;
  /** Every completed dice roll this game, in chronological order */
  rollHistory: DiceRollRecord[];
  /** Score progression for the end-of-game chart. */
  vpHistory: VpHistoryEntry[];
  vertexBuildings: Record<string, Building>;
  roadOwners: Record<string, number>;
  robberHex: string;
  longestRoadOwner: number | null;
  largestArmyOwner: number | null;
  freeRoads: number;
  /** Official rule: at most one development card may be played per turn */
  playedDevThisTurn: boolean;
  /** Vertex of the settlement just placed in setup - its road must connect here */
  pendingSetupVertex: string | null;
  /** Pending robber steal: candidates to rob */
  stealCandidates: number[];
  /** Players who must discard after a 7, in order (player 0 chooses in the UI) */
  discardQueue: Array<{ player: number; count: number }>;
  /** What the last dice roll produced (for animations) */
  lastProduction: Array<{ hex: string; player: number; resource: ResourceType; amount: number }>;
  /** Cumulative dice production this game (not trades / cards / setup) */
  productionTotals: Record<ResourceType, number>;
  /** Production that dice would have given, but the robber blocked */
  blockedProduction: Record<ResourceType, number>;
  /** Per-player statistics, indexed by player id */
  playerStats: PlayerStats[];
  /**
   * What anyone at the table can know about each hand, indexed by player id: the expected
   * count per resource from public events (production, trades, builds, cards). It always
   * sums to the (public) hand size. Bots read opponents only through this.
   */
  publicHands: Record<ResourceType, number>[];
  /** Last bank trade (for animations); cleared by UI after playing */
  lastTrade: { player: number; give: ResourceType; receive: ResourceType; ratio: number } | null;
  /** Last player trade (for animations); cleared by UI after playing */
  lastPlayerTrade: {
    from: number;
    to: number;
    give: Partial<Record<ResourceType, number>>;
    receive: Partial<Record<ResourceType, number>>;
  } | null;
  /** Open player-trade offer waiting for the partner to accept or reject */
  pendingTradeOffer: {
    from: number;
    to: number;
    give: Partial<Record<ResourceType, number>>;
    receive: Partial<Record<ResourceType, number>>;
  } | null;
  /** After a player trade (or rejected offer) this turn, skip further bot-to-human offers */
  playerTradeResolvedThisTurn: boolean;
  /** Last robber steal (for animations); cleared by UI after playing */
  lastSteal: { thief: number; victim: number; resource: ResourceType } | null;
  /** Last monopoly (for animations); cleared by UI after playing */
  lastMonopoly: {
    player: number;
    resource: ResourceType;
    from: Array<{ player: number; count: number }>;
  } | null;
  winner: number | null;
  /** Points needed to win (classic Catan: 10) */
  victoryPoints: number;
  log: string[];
}

export const DEFAULT_VP_TO_WIN = 10;
export const VP_TO_WIN_OPTIONS = [8, 10, 12, 15] as const;

/** Total dev cards in the base game deck */
export const DEV_DECK: DevCardType[] = [
  ...Array(14).fill('knight'),
  ...Array(5).fill('victoryPoint'),
  ...Array(2).fill('monopoly'),
  ...Array(2).fill('roadBuilding'),
  ...Array(2).fill('yearOfPlenty'),
] as DevCardType[];

export const COSTS = {
  road: { wood: 1, brick: 1 } as Partial<Record<ResourceType, number>>,
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { ore: 3, wheat: 2 },
  devCard: { sheep: 1, wheat: 1, ore: 1 },
} satisfies Record<string, Partial<Record<ResourceType, number>>>;

export const PIECE_STOCK = { roads: 15, settlements: 5, cities: 4 };

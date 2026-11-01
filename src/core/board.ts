import { Rng } from './rng';
import {
  Board,
  Hex,
  HexCoord,
  Port,
  ResourceType,
  TerrainType,
  hexKey,
} from './types';

const BOARD_VERSION = 1;

/** Base game terrain pool: 19 land hexes */
const TERRAIN_POOL: TerrainType[] = [
  ...Array(4).fill('forest'),
  ...Array(4).fill('pasture'),
  ...Array(4).fill('fields'),
  ...Array(3).fill('hills'),
  ...Array(3).fill('mountains'),
  'desert',
] as TerrainType[];

/** Number tokens in official distribution (no 7) */
export const NUMBER_TOKENS = [5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11];

/** The 6 axial neighbor directions */
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

/** All hex coords within radius 2 of origin (the 19 land hexes) */
export function landCoords(): HexCoord[] {
  const coords: HexCoord[] = [];
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      if (Math.abs(q + r) <= 2) coords.push({ q, r });
    }
  }
  return coords;
}

/**
 * Vertex identity = quantized centroid of the 3 surrounding hex positions.
 * All 3 lattice positions (land OR sea) are included so that the two outer
 * corners of a coastal hex get distinct ids - this yields the official
 * 54 settlement spots / 72 road segments of the base game.
 */
function vertexId(triple: string[]): string {
  const sorted = [...triple].sort();
  let x = 0;
  let y = 0;
  for (const hk of sorted) {
    const [q, r] = hk.split(',').map(Number);
    const p = hexToPixel({ q, r });
    x += p.x;
    y += p.y;
  }
  return `${(x / sorted.length).toFixed(4)}_${(y / sorted.length).toFixed(4)}`;
}

interface BoardTopology {
  vertices: string[];
  edges: Record<string, [string, string]>;
  vertexLand: Record<string, string[]>;
  edgeLand: Record<string, string[]>;
}

/** Builds shared vertex/edge graph for the radius-2 hex map */
export function buildTopology(coords: HexCoord[]): BoardTopology {
  const vertices = new Set<string>();
  const edges: Record<string, [string, string]> = {};
  const vertexLand: Record<string, Set<string>> = {};
  const edgeLand: Record<string, Set<string>> = {};

  for (const c of coords) {
    const key = hexKey(c);
    // Corner i of the hex is surrounded by positions (hex, dir i, dir i+1)
    const cornerTriples: string[][] = [];
    for (let i = 0; i < 6; i++) {
      const d1 = DIRS[i];
      const d2 = DIRS[(i + 1) % 6];
      cornerTriples.push([key, hexKey({ q: c.q + d1[0], r: c.r + d1[1] }), hexKey({ q: c.q + d2[0], r: c.r + d2[1] })]);
    }
    for (let i = 0; i < 6; i++) {
      const vk = vertexId(cornerTriples[i]);
      const vkNext = vertexId(cornerTriples[(i + 1) % 6]);
      vertices.add(vk);
      vertices.add(vkNext);
      (vertexLand[vk] ??= new Set()).add(key);
      (vertexLand[vkNext] ??= new Set()).add(key);
      const edgeId = [vk, vkNext].sort().join('|');
      edges[edgeId] = [vk, vkNext];
      (edgeLand[edgeId] ??= new Set()).add(key);
    }
  }

  const toArrays = (m: Record<string, Set<string>>) =>
    Object.fromEntries([...Object.entries(m)].map(([k, v]) => [k, [...v]]));
  return { vertices: [...vertices], edges, vertexLand: toArrays(vertexLand), edgeLand: toArrays(edgeLand) };
}

/** Pixel position of a hex center (pointy-top layout, used for port ordering & later rendering) */
export function hexToPixel(c: HexCoord): { x: number; y: number } {
  return { x: Math.sqrt(3) * (c.q + c.r / 2), y: 1.5 * c.r };
}

/** Port types: 4x generic 3:1 + five 2:1 resource harbors */
const PORT_COUNT = 9;
const PORT_TYPES: Array<{ resource: ResourceType | null; ratio: number }> = [
  { resource: null, ratio: 3 },
  { resource: null, ratio: 3 },
  { resource: null, ratio: 3 },
  { resource: null, ratio: 3 },
  { resource: 'wood', ratio: 2 },
  { resource: 'brick', ratio: 2 },
  { resource: 'sheep', ratio: 2 },
  { resource: 'wheat', ratio: 2 },
  { resource: 'ore', ratio: 2 },
];

/** Picks the 9 harbor slots: evenly spread, non-adjacent coastal edges */
function pickHarborSlots(topology: BoardTopology): [string, string][] {
  const coastalEdges = Object.keys(topology.edges)
    .filter((id) => topology.edgeLand[id].length === 1)
    .map((id) => {
      const [a, b] = topology.edges[id];
      const pa = parseVertexPos(a);
      const pb = parseVertexPos(b);
      return { id, e: topology.edges[id], angle: Math.atan2((pa.y + pb.y) / 2, (pa.x + pb.x) / 2) };
    });
  coastalEdges.sort((a, b) => a.angle - b.angle);

  // Stride sampling guarantees non-adjacent, roughly evenly spaced harbors
  const stride = Math.floor(coastalEdges.length / PORT_COUNT);
  if (coastalEdges.length < PORT_COUNT) throw new Error('Not enough coastal edges for harbors');
  const slots: [string, string][] = [];
  for (let i = 0; i < PORT_COUNT; i++) {
    slots.push(coastalEdges[(i * stride) % coastalEdges.length].e);
  }
  return slots;
}

/** Parses a quantized "x_y" vertex id back into pixel coordinates */
function parseVertexPos(id: string): { x: number; y: number } {
  const [x, y] = id.split('_').map(Number);
  return { x, y };
}

/**
 * Token placement order: outer ring -> middle ring -> center,
 * each ring walked clockwise by pixel angle.
 */
export function spiralOrder(): HexCoord[] {
  const coords = landCoords().filter((c) => !(c.q === 0 && c.r === 0));
  coords.sort((a, b) => {
    const ringA = Math.max(Math.abs(a.q), Math.abs(a.r), Math.abs(a.q + a.r));
    const ringB = Math.max(Math.abs(b.q), Math.abs(b.r), Math.abs(b.q + b.r));
    if (ringA !== ringB) return ringB - ringA;
    const angleA = Math.atan2(hexToPixel(a).y, hexToPixel(a).x);
    const angleB = Math.atan2(hexToPixel(b).y, hexToPixel(b).x);
    return angleB - angleA;
  });
  coords.push({ q: 0, r: 0 });
  return coords;
}

function hasAdjacentRedTokens(hexes: Record<string, Hex>): boolean {
  const isRed = (h?: Hex) => !!h?.numberToken && (h.numberToken === 6 || h.numberToken === 8);
  for (const hex of Object.values(hexes)) {
    if (!isRed(hex)) continue;
    for (const [dq, dr] of DIRS) {
      if (isRed(hexes[hexKey({ q: hex.coord.q + dq, r: hex.coord.r + dr })])) return true;
    }
  }
  return false;
}

export interface GenerateOptions {
  seed: number;
  name?: string;
}

/**
 * Generates a base-game board:
 * - Shuffles terrain onto the 19 hexes
 * - Places number tokens spirally from outside inward (skipping desert)
 * - Retries until no two 6/8 tokens are adjacent
 * - Assigns the 9 harbors to alternating coastal edges
 */
export function generateBoard(opts: GenerateOptions): Board {
  const rng = new Rng(opts.seed);
  const coords = landCoords();
  const topology = buildTopology(coords);
  const spiral = spiralOrder();

  let hexes: Record<string, Hex> | null = null;
  for (let attempt = 0; attempt < 1000; attempt++) {
    const terrains = rng.shuffle([...TERRAIN_POOL]);
    hexes = {};
    for (const c of coords) {
      hexes[hexKey(c)] = { coord: c, terrain: terrains.pop()!, numberToken: null };
    }
    let tokenIdx = 0;
    for (const c of spiral) {
      const hex = hexes[hexKey(c)];
      if (hex.terrain === 'desert') continue;
      hex.numberToken = NUMBER_TOKENS[tokenIdx++];
    }
    if (!hasAdjacentRedTokens(hexes)) break;
    hexes = null;
  }
  if (!hexes) throw new Error('Failed to generate valid board after 1000 attempts');

  const slots = pickHarborSlots(topology);
  const types = rng.shuffle([...PORT_TYPES]);
  const ports: Port[] = slots.map((vertices, i) => ({
    id: i,
    resource: types[i].resource,
    ratio: types[i].ratio,
    vertices,
  }));

  return {
    version: BOARD_VERSION,
    name: opts.name ?? `Island ${opts.seed}`,
    seed: opts.seed,
    hexes,
    ports,
    vertices: topology.vertices,
    edges: topology.edges,
    vertexLand: topology.vertexLand,
    edgeLand: topology.edgeLand,
  };
}

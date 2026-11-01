export type ResourceType = 'wood' | 'brick' | 'sheep' | 'wheat' | 'ore';

export type TerrainType = 'forest' | 'hills' | 'pasture' | 'fields' | 'mountains' | 'desert' | 'sea';

export interface HexCoord {
  q: number;
  r: number;
}

export interface Hex {
  coord: HexCoord;
  terrain: TerrainType;
  /** Number token (2-12, never 7), null for desert */
  numberToken: number | null;
}

/** Ratio for port trading: trade N of any/this resource for 1 of choice */
export interface Port {
  id: number;
  /** null resource = generic harbor (any resource) */
  resource: ResourceType | null;
  ratio: number;
  /** The two coastal vertices this harbor serves */
  vertices: [string, string];
}

export interface BoardGeometry {
  /** All land vertex ids */
  vertices: string[];
  /** edge id "v1|v2" -> the two connected vertex ids */
  edges: Record<string, [string, string]>;
  /** vertex id -> adjacent land hex keys ("q,r") */
  vertexLand: Record<string, string[]>;
  /** edge id -> adjacent land hex keys (1 = coastal edge) */
  edgeLand: Record<string, string[]>;
}

export interface Board extends BoardGeometry {
  version: number;
  name: string;
  seed: number;
  /** key "q,r" -> hex */
  hexes: Record<string, Hex>;
  ports: Port[];
}

export const hexKey = (c: HexCoord): string => `${c.q},${c.r}`;

export const parseHexKey = (key: string): HexCoord => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
};

export const RESOURCES: readonly ResourceType[] = ['wood', 'brick', 'sheep', 'wheat', 'ore'];

/** German display names for resources (logs, UI, errors) */
export const RES_LABEL: Record<ResourceType, string> = {
  wood: 'Holz',
  brick: 'Lehm',
  sheep: 'Wolle',
  wheat: 'Getreide',
  ore: 'Erz',
};

/** Terrain that produces a given resource */
export const RESOURCE_TERRAIN: Record<ResourceType, Exclude<TerrainType, 'desert' | 'sea'>> = {
  wood: 'forest',
  brick: 'hills',
  sheep: 'pasture',
  wheat: 'fields',
  ore: 'mountains',
};

const TERRAIN_SET: ReadonlySet<string> = new Set([
  'forest',
  'hills',
  'pasture',
  'fields',
  'mountains',
  'desert',
  'sea',
]);

export function isTerrain(v: unknown): v is TerrainType {
  return typeof v === 'string' && TERRAIN_SET.has(v);
}

const RESOURCE_SET: ReadonlySet<string> = new Set(RESOURCES);

export function isResource(v: unknown): v is ResourceType {
  return typeof v === 'string' && RESOURCE_SET.has(v);
}

import { Board, Port, Hex, parseHexKey, isResource, isTerrain } from './types';

/**
 * Save format: plain JSON of the full board.
 * The seed is stored so a board can always be reproduced/regenerated.
 */
export function saveBoard(board: Board): string {
  return JSON.stringify(board, null, 2);
}

export class BoardLoadError extends Error {}

/** Parses and validates a saved board JSON. Throws BoardLoadError on invalid input. */
export function loadBoard(json: string): Board {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new BoardLoadError('Invalid JSON');
  }
  assertObject(data);

  if (data.version !== 1) throw new BoardLoadError(`Unsupported board version: ${data.version}`);
  if (typeof data.seed !== 'number') throw new BoardLoadError('Missing seed');
  if (typeof data.name !== 'string') throw new BoardLoadError('Missing name');

  const hexes: Record<string, Hex> = {};
  assertObject(data.hexes);
  for (const [key, value] of Object.entries(data.hexes)) {
    assertObject(value);
    const { q, r } = parseHexKey(key);
    if (!isTerrain(value.terrain)) throw new BoardLoadError(`Invalid terrain: ${value.terrain}`);
    if (
      value.numberToken !== null &&
      (typeof value.numberToken !== 'number' || value.numberToken < 2 || value.numberToken > 12 || value.numberToken === 7)
    ) {
      throw new BoardLoadError(`Invalid number token: ${value.numberToken}`);
    }
    hexes[key] = { coord: { q, r }, terrain: value.terrain, numberToken: value.numberToken };
  }

  if (!Array.isArray(data.ports)) throw new BoardLoadError('Missing ports');
  const ports: Port[] = data.ports.map((p: unknown) => {
    assertObject(p);
    if (typeof p.id !== 'number') throw new BoardLoadError('Port missing id');
    if (typeof p.ratio !== 'number') throw new BoardLoadError('Port missing ratio');
    if (p.resource !== null && p.resource !== undefined && !isResource(p.resource)) {
      throw new BoardLoadError(`Invalid port resource: ${String(p.resource)}`);
    }
    if (!Array.isArray(p.vertices) || p.vertices.length !== 2) throw new BoardLoadError('Port needs 2 vertices');
    return {
      id: p.id,
      resource: p.resource === undefined ? null : p.resource,
      ratio: p.ratio,
      vertices: [p.vertices[0], p.vertices[1]],
    };
  });

  if (!Array.isArray(data.vertices)) throw new BoardLoadError('Missing vertices');
  for (const key of ['edges', 'vertexLand', 'edgeLand'] as const) {
    assertObject(data[key]);
  }

  return {
    version: 1,
    name: data.name,
    seed: data.seed,
    hexes,
    ports,
    vertices: data.vertices as string[],
    edges: data.edges as Record<string, [string, string]>,
    vertexLand: data.vertexLand as Record<string, string[]>,
    edgeLand: data.edgeLand as Record<string, string[]>,
  };
}

function assertObject(v: unknown): asserts v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new BoardLoadError('Expected object');
}

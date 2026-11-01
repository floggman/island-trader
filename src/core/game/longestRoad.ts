import { Board } from '../types';

/** Adjacency: vertex id -> connected vertex ids via edge id */
export function buildVertexGraph(board: Board): Map<string, Array<{ vertex: string; edge: string }>> {
  const graph = new Map<string, Array<{ vertex: string; edge: string }>>();
  for (const [edgeId, [a, b]] of Object.entries(board.edges)) {
    if (!graph.has(a)) graph.set(a, []);
    if (!graph.has(b)) graph.set(b, []);
    graph.get(a)!.push({ vertex: b, edge: edgeId });
    graph.get(b)!.push({ vertex: a, edge: edgeId });
  }
  return graph;
}

/**
 * Longest uninterrupted road for one player.
 * Paths may end at, but not pass through, vertices occupied by other players.
 */
export function longestRoadLength(
  board: Board,
  roadOwners: Record<string, number>,
  player: number,
  vertexBuildings: Record<string, { player: number; city: boolean }>
): number {
  const graph = buildVertexGraph(board);
  const playerEdges = new Set(Object.keys(roadOwners).filter((e) => roadOwners[e] === player));
  if (playerEdges.size === 0) return 0;

  const blocked = (v: string) => {
    const b = vertexBuildings[v];
    return !!b && b.player !== player;
  };

  let best = 0;
  const used = new Set<string>();

  const dfs = (v: string): number => {
    if (blocked(v)) return 0;
    let localBest = 0;
    for (const { vertex: u, edge } of graph.get(v) ?? []) {
      if (!playerEdges.has(edge) || used.has(edge)) continue;
      used.add(edge);
      localBest = Math.max(localBest, 1 + dfs(u));
      used.delete(edge);
    }
    return localBest;
  };

  for (const edge of playerEdges) {
    for (const v of board.edges[edge]) {
      best = Math.max(best, dfs(v));
    }
  }
  return best;
}

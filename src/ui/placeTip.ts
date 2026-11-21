import type { Board, Port, TerrainType } from '../core/types';
import { RES_ICON, RES_LABEL } from './resLabels';

const TERRAIN_RES: Partial<Record<TerrainType, keyof typeof RES_LABEL>> = {
  forest: 'wood',
  hills: 'brick',
  pasture: 'sheep',
  fields: 'wheat',
  mountains: 'ore',
};

function landKeys(board: Board, spotId: string): string[] {
  if (spotId.includes('|')) return board.edgeLand[spotId] ?? [];
  return board.vertexLand[spotId] ?? [];
}

function portAt(board: Board, spotId: string): Port | undefined {
  if (spotId.includes('|')) {
    const [a, b] = spotId.split('|');
    return board.ports.find((p) => p.vertices.includes(a) && p.vertices.includes(b));
  }
  return board.ports.find((p) => p.vertices.includes(spotId));
}

/** Placement-aid label for a settlement vertex or a road edge. Empty if the spot has no land. */
export function placeTipText(board: Board, spotId: string): string {
  const parts = landKeys(board, spotId).flatMap((hk) => {
    const hex = board.hexes[hk];
    if (!hex || hex.terrain === 'sea') return [];
    if (hex.terrain === 'desert') return ['Wüste'];
    const res = TERRAIN_RES[hex.terrain];
    if (!res) return [];
    return [`${RES_ICON[res]} ${RES_LABEL[res]} ${hex.numberToken ?? ''}`.trim()];
  });
  const port = portAt(board, spotId);
  if (port) {
    parts.push(port.resource ? `Hafen ${port.ratio}:1 ${RES_LABEL[port.resource]}` : `Hafen ${port.ratio}:1`);
  }
  return parts.join(' · ');
}

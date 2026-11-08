export interface WorldBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface FitResult {
  scale: number;
  x: number;
  y: number;
}

/**
 * Opening or closing a panel inside `#action-bar` (and its hint text growing/shrinking)
 * resizes that bar constantly during play. Refitting the camera on every such resize makes
 * the board jump under the player's eyes, so an action-bar resize only re-fits the view when
 * the bar itself appears or disappears (game start, game over, start screen) — that is the
 * only case where the usable board area really changes. Genuine viewport changes are handled
 * by the container ResizeObserver, and a manually adjusted view is never re-fitted.
 */
export function barResizeNeedsRefit(visible: boolean, wasVisible: boolean, userAdjusted: boolean): boolean {
  if (userAdjusted) return false;
  return visible !== wasVisible;
}

/** Scale and camera so the board box sits inside the view minus overlays. */
export function computeFit(
  viewW: number,
  viewH: number,
  box: WorldBox,
  insets: Insets,
  margin = 10,
): FitResult {
  const boxW = Math.max(0.5, box.maxX - box.minX);
  const boxH = Math.max(0.5, box.maxY - box.minY);
  const midX = (box.minX + box.maxX) / 2;
  const midY = (box.minY + box.maxY) / 2;
  const safeW = Math.max(40, viewW - insets.left - insets.right - margin * 2);
  const safeH = Math.max(40, viewH - insets.top - insets.bottom - margin * 2);
  const scale = Math.min(safeW / boxW, safeH / boxH);
  const safeCx = insets.left + margin + safeW / 2;
  const safeCy = insets.top + margin + safeH / 2;
  return {
    scale,
    x: midX - (safeCx - viewW / 2) / scale,
    y: midY - (safeCy - viewH / 2) / scale,
  };
}

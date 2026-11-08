import type { Board, Hex } from '../core';
import { BoardView, type HitObject } from './boardView';
import { barResizeNeedsRefit, computeFit, type Insets } from './fitCamera';

export class App {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  view: BoardView;
  spawned = false;
  private spawnStartMs = 0;
  private interactive: { objects: HitObject[]; cb: (obj: HitObject) => void } | null = null;
  private hovered: HitObject | null = null;
  private pointer = { x: 0, y: 0 };
  private pointerDown = { x: 0, y: 0 };
  private pendingHit: HitObject | null = null;
  private dragging = false;
  private boardEnabled = true;
  private cam = { x: 0, y: 0, scale: 52 };
  private pinchDist = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private fitted = false;
  private userAdjusted = false;
  private fitScale = 52;
  private compactBar = 0;
  private lastOceanTap = 0;
  lastPointerType: 'mouse' | 'touch' | 'pen' = 'mouse';

  onHexClick?: (hex: Hex) => void;
  onRecover: (() => void) | null = null;
  onViewAdjusted: ((adjusted: boolean) => void) | null = null;
  onBoardTap: ((hit: boolean) => void) | null = null;
  onMarkerHover: ((id: string | null, x: number, y: number) => void) | null = null;

  constructor(private container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'board-2d';
    this.canvas.style.touchAction = 'none';
    container.prepend(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D wird nicht unterstützt');
    this.ctx = ctx;
    this.view = new BoardView();

    const el = this.canvas;
    el.addEventListener('pointermove', (e) => this.onPointerMove(e));
    el.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    el.addEventListener('pointerup', (e) => this.onPointerUp(e));
    el.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    const resize = () => this.onResize();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.onResize()).observe(container);
      const bar = container.querySelector('#action-bar') as HTMLElement | null;
      if (bar) {
        let barVisible = bar.offsetHeight > 0;
        new ResizeObserver(() => {
          if (!bar.querySelector('.act-sheet')) this.compactBar = bar.getBoundingClientRect().height;
          const visible = bar.offsetHeight > 0;
          if (barResizeNeedsRefit(visible, barVisible, this.userAdjusted)) this.onResize();
          barVisible = visible;
        }).observe(bar);
      }
    }
    document.addEventListener('fullscreenchange', () => this.onResize());
    this.onResize();
    const loop = (now: number) => {
      this.tick(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  setInteractive(objects: HitObject[], cb: (obj: HitObject) => void): void {
    this.interactive = { objects, cb };
  }

  clearInteractive(): void {
    this.interactive = null;
  }

  setBoardInteraction(enabled: boolean): void {
    this.boardEnabled = enabled;
    this.canvas.style.pointerEvents = enabled ? 'auto' : 'none';
  }

  worldToScreen(x: number, y: number): { x: number; y: number } {
    return {
      x: this.container.clientWidth / 2 + (x - this.cam.x) * this.cam.scale,
      y: this.container.clientHeight / 2 + (y - this.cam.y) * this.cam.scale,
    };
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: this.cam.x + (sx - this.container.clientWidth / 2) / this.cam.scale,
      y: this.cam.y + (sy - this.container.clientHeight / 2) / this.cam.scale,
    };
  }

  loadBoard(board: Board): void {
    this.view.build(board);
    this.spawned = false;
    this.spawnStartMs = performance.now();
    this.fitted = false;
    this.syncSize();
  }

  recoverScene(): void {
    this.onResize();
    this.view.diceFx = null;
    this.onRecover?.();
  }

  resetView(): void {
    this.userAdjusted = false;
    this.onViewAdjusted?.(false);
    this.fitted = false;
    this.syncSize();
  }

  private measureInsets(): Insets {
    const cr = this.container.getBoundingClientRect();
    let top = 12;
    let bottom = 12;
    const left = 12;
    let right = 12;
    const menu = this.container.querySelector('#menu-root');
    if (menu) top = Math.max(top, menu.getBoundingClientRect().bottom - cr.top + 8);
    const bar = this.container.querySelector('#action-bar') as HTMLElement | null;
    if (bar && bar.offsetHeight > 0) {
      const br = bar.getBoundingClientRect();
      const sheet = bar.querySelector('.act-sheet');
      const height = sheet && this.compactBar > 0 ? this.compactBar : br.height;
      if (!sheet) this.compactBar = br.height;
      const barTop = br.top - cr.top;
      const barLeft = br.left - cr.left;
      // Desktop: panel sits on the right edge → reserve right inset
      if (barLeft > cr.width * 0.55) {
        right = Math.max(right, cr.right - br.left + 8);
      } else if (barTop < cr.height * 0.5) {
        top = Math.max(top, barTop + height + 8);
      } else {
        bottom = Math.max(bottom, cr.bottom - br.top + 8);
      }
    }
    this.container.querySelectorAll('.avatar').forEach((node) => {
      const r = (node as HTMLElement).getBoundingClientRect();
      if (r.width < 2) return;
      if (r.top - cr.top < cr.height * 0.42) top = Math.max(top, r.bottom - cr.top + 6);
      if (cr.bottom - r.bottom < cr.height * 0.42) bottom = Math.max(bottom, cr.bottom - r.top + 6);
    });
    return { top, right, bottom, left };
  }

  private fitCamera(): void {
    const w = Math.max(2, this.container.clientWidth);
    const h = Math.max(2, this.container.clientHeight);
    const fit = computeFit(w, h, this.view.worldBounds(), this.measureInsets(), 10);
    this.fitScale = fit.scale;
    this.cam.scale = fit.scale;
    this.cam.x = fit.x;
    this.cam.y = fit.y;
    this.clampCam();
  }

  private localPoint(e: PointerEvent): { x: number; y: number } {
    const rect = this.container.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.boardEnabled) return;
    if (e.pointerType === 'touch' || e.pointerType === 'pen' || e.pointerType === 'mouse') {
      this.lastPointerType = e.pointerType;
    }
    this.canvas.setPointerCapture(e.pointerId);
    const p = this.localPoint(e);
    this.pointers.set(e.pointerId, p);
    this.pointer = p;
    this.pointerDown = p;
    this.pendingHit = this.pick();
    this.dragging = false;
    if (this.pointers.size === 2) {
      const pts = [...this.pointers.values()];
      this.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (!this.boardEnabled) return;
    const p = this.localPoint(e);
    const prev = this.pointers.get(e.pointerId);
    this.pointer = p;

    if (this.pointers.size === 2 && this.pointers.has(e.pointerId)) {
      this.pointers.set(e.pointerId, p);
      const pts = [...this.pointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (this.pinchDist > 0 && dist > 0) {
        this.zoomAt((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2, dist / this.pinchDist);
      }
      this.pinchDist = dist;
      this.dragging = true;
      return;
    }

    if (prev && e.buttons === 1) {
      const dx = p.x - this.pointerDown.x;
      const dy = p.y - this.pointerDown.y;
      if (dx * dx + dy * dy > 36) this.dragging = true;
      if (this.dragging) {
        this.cam.x -= (p.x - prev.x) / this.cam.scale;
        this.cam.y -= (p.y - prev.y) / this.cam.scale;
        this.clampCam();
        if (!this.userAdjusted) {
          this.userAdjusted = true;
          this.onViewAdjusted?.(true);
        }
      }
      this.pointers.set(e.pointerId, p);
    }
  }

  private onPointerUp(e: PointerEvent): void {
    const p = this.localPoint(e);
    const wasDrag = this.dragging;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchDist = 0;
    if (e.buttons === 0) this.dragging = false;
    if (wasDrag) {
      this.pendingHit = null;
      return;
    }
    const dx = p.x - this.pointerDown.x;
    const dy = p.y - this.pointerDown.y;
    if (dx * dx + dy * dy > 1024) return;
    this.pointer = p;
    const hit = this.pick() ?? this.pendingHit;
    this.pendingHit = null;
    this.onBoardTap?.(!!hit);
    if (!hit) {
      if (this.lastPointerType === 'touch') {
        const now = performance.now();
        if (now - this.lastOceanTap < 340) {
          this.resetView();
          this.lastOceanTap = 0;
        } else {
          this.lastOceanTap = now;
        }
      }
      return;
    }
    if (this.interactive) this.interactive.cb(hit);
    else if (hit.userData.hex) this.onHexClick?.(hit.userData.hex);
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    if (!this.boardEnabled) return;
    const rect = this.container.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
    this.zoomAt(sx, sy, factor);
  }

  private zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.screenToWorld(sx, sy);
    const min = this.fitScale * 0.7;
    const max = this.fitScale * 3.5;
    this.cam.scale = Math.min(max, Math.max(min, this.cam.scale * factor));
    const after = this.screenToWorld(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
    this.clampCam();
    if (!this.userAdjusted) {
      this.userAdjusted = true;
      this.onViewAdjusted?.(true);
    }
  }

  private clampCam(): void {
    const box = this.view.worldBounds();
    const margin = 2;
    this.cam.x = Math.max(box.minX - margin, Math.min(box.maxX + margin, this.cam.x));
    this.cam.y = Math.max(box.minY - margin, Math.min(box.maxY + margin, this.cam.y));
  }

  private pick(): HitObject | null {
    if (!this.spawned) return null;
    const w = this.screenToWorld(this.pointer.x, this.pointer.y);
    const targets = this.interactive ? this.interactive.objects : this.view.hexes;
    for (let i = targets.length - 1; i >= 0; i--) {
      if (targets[i].hit(w.x, w.y)) return targets[i];
    }
    return null;
  }

  private tick(now: number): void {
    const cssW = this.syncSize();
    const cssH = this.container.clientHeight;
    if (cssW < 2 || cssH < 2) return;

    if (!this.spawned) this.spawned = !this.view.updateSpawn(now - this.spawnStartMs);
    this.view.updateDice(now);
    this.view.updateFloaters(now);

    const hit = this.pick();
    if (hit !== this.hovered) this.hovered = hit;
    const markerId = this.interactive ? this.hovered?.userData.targetId ?? null : null;
    this.onMarkerHover?.(markerId, this.pointer.x, this.pointer.y);
    if (!this.interactive) this.view.hover(hit);
    this.canvas.style.cursor = this.dragging ? 'grabbing' : hit ? 'pointer' : 'grab';

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, cssW, cssH);
    const sky = this.ctx.createLinearGradient(0, 0, 0, cssH);
    sky.addColorStop(0, '#7ec8ea');
    sky.addColorStop(0.55, '#c5e4f2');
    sky.addColorStop(1, '#1a4d58');
    this.ctx.fillStyle = sky;
    this.ctx.fillRect(0, 0, cssW, cssH);
    this.view.draw(this.ctx, this.cam, cssW, cssH, now);
  }

  private syncSize(): number {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w < 2 || h < 2) return w;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.floor(w * dpr));
    const bh = Math.max(1, Math.floor(h * dpr));
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
      if (!this.userAdjusted) this.fitted = false;
    }
    if (!this.fitted && !this.userAdjusted) {
      this.fitCamera();
      this.fitted = true;
    }
    return w;
  }

  private onResize(): void {
    if (!this.userAdjusted) this.fitted = false;
    this.syncSize();
  }
}

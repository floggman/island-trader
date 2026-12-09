import type { Board, Hex, ResourceType } from '../core';
import { hexToPixel } from '../core';
import { RES_ICON } from '../ui/resLabels';
import { DICE_TUMBLE_MS, DICE_TUMBLE_REDUCED_MS, diceSettleMs } from '../ui/resourceAnim';
import {
  PORT_RIM,
  TERRAIN_COLORS,
  drawDiceFace,
  portLabelCanvas,
  terrainCanvas,
  tokenCanvas,
} from './textures';

export const HEX_R = 1;

export interface HitObject {
  userData: { targetId?: string; hex?: Hex };
  hit(wx: number, wy: number): boolean;
  /** Smaller means closer. Overlapping road markers snap to the nearest edge. */
  proximity?: (wx: number, wy: number) => number;
}

export interface Camera2D {
  x: number;
  y: number;
  scale: number;
}

interface HexEntry {
  hex: Hex;
  x: number;
  y: number;
  spawnDelay: number;
  rise: number;
}

interface Marker {
  obj: HitObject;
  kind: 'vertex' | 'edge' | 'hex';
  x: number;
  y: number;
  ax?: number;
  ay?: number;
  bx?: number;
  by?: number;
  pulse: boolean;
  label?: string;
}

interface DiceAnim {
  born: number;
  faces: [number, number];
  tumbleMs: number;
  holdMs: number;
  fadeMs: number;
  spins: [number, number];
  restTilt: [number, number];
}

interface BlockFx {
  x: number;
  y: number;
  born: number;
}

interface SpawnFx {
  x: number;
  y: number;
  born: number;
  big: boolean;
}

interface CardFx {
  x: number;
  y: number;
  born: number;
}

function hexCorners(cx: number, cy: number, r: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i + 30);
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

function pathHex(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const pts = hexCorners(cx, cy, r);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function pointInHex(px: number, py: number, cx: number, cy: number, r: number): boolean {
  const pts = hexCorners(cx, cy, r);
  let inside = false;
  for (let i = 0, j = 5; i < 6; j = i++) {
    const yi = pts[i][1];
    const yj = pts[j][1];
    const xi = pts[i][0];
    const xj = pts[j][0];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.hypot(px - x, py - y);
}

function parseVertex(id: string): { x: number; y: number } {
  const [x, y] = id.split('_').map(Number);
  return { x, y };
}

function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, ((n >> 16) & 255) * amount));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 255) * amount));
  const b = Math.min(255, Math.max(0, (n & 255) * amount));
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

function mixWhite(hex: string, ratio: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) * (1 - ratio) + 255 * ratio;
  const g = ((n >> 8) & 255) * (1 - ratio) + 255 * ratio;
  const b = (n & 255) * (1 - ratio) + 255 * ratio;
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

export class BoardView {
  private hexEntries: HexEntry[] = [];
  private hexHits: HitObject[] = [];
  private markers: Marker[] = [];
  private roads: Array<{ ax: number; ay: number; bx: number; by: number; color: string }> = [];
  private buildings: Array<{ x: number; y: number; color: string; city: boolean }> = [];
  private robber: { x: number; y: number } | null = null;
  private robberKey = '';
  pxScale = 48;
  private ports: Array<{
    ax: number; ay: number; bx: number; by: number;
    dockX: number; dockY: number;
    label: HTMLCanvasElement;
    rim: string;
  }> = [];
  diceFx: DiceAnim | null = null;
  private blockFx: BlockFx[] = [];
  private spawnFx: SpawnFx[] = [];
  private cardFx: CardFx[] = [];
  private hoverHex: Hex | null = null;
  private roadPreview: { id: string; ax: number; ay: number; bx: number; by: number; color: string } | null = null;
  spawned = false;

  get markerMeshes(): HitObject[] {
    return this.markers.map((m) => m.obj);
  }

  get hexes(): HitObject[] {
    return this.hexHits;
  }

  build(board: Board): void {
    this.clear();
    for (const hex of Object.values(board.hexes)) {
      const { x, y } = hexToPixel(hex.coord);
      const delay = Math.hypot(x, y) * 90;
      this.hexEntries.push({ hex, x, y, spawnDelay: delay, rise: 0 });
      this.hexHits.push({
        userData: { hex },
        hit: (wx, wy) => pointInHex(wx, wy, x, y, HEX_R * 0.98),
      });
    }
    for (const port of board.ports) {
      const pa = parseVertex(port.vertices[0]);
      const pb = parseVertex(port.vertices[1]);
      const mx = (pa.x + pb.x) / 2;
      const my = (pa.y + pb.y) / 2;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const len = Math.hypot(dx, dy) || 1;
      let nx = -dy / len;
      let ny = dx / len;
      if (nx * mx + ny * my < 0) {
        nx = -nx;
        ny = -ny;
      }
      const rim = PORT_RIM[port.resource ?? 'generic'];
      this.ports.push({
        ax: pa.x,
        ay: pa.y,
        bx: pb.x,
        by: pb.y,
        dockX: mx + nx * 1.28,
        dockY: my + ny * 1.28,
        label: portLabelCanvas(port.ratio, port.resource ? RES_ICON[port.resource as ResourceType] : null, rim),
        rim,
      });
    }
  }

  updateSpawn(elapsed: number): boolean {
    let animating = false;
    for (const entry of this.hexEntries) {
      const p = Math.min(Math.max((elapsed - entry.spawnDelay) / 650, 0), 1);
      entry.rise = 1 - Math.pow(1 - p, 3);
      if (p < 1) animating = true;
    }
    return animating;
  }

  hover(hit: HitObject | null): void {
    this.hoverHex = hit?.userData.hex ?? null;
  }

  syncGameObjects(
    roadOwners: Record<string, number>,
    vertexBuildings: Record<string, { player: number; city: boolean }>,
    playerColors: string[],
    robberHex: string,
  ): void {
    this.roads = [];
    for (const [edgeId, owner] of Object.entries(roadOwners)) {
      const [a, b] = edgeId.split('|');
      const pa = parseVertex(a);
      const pb = parseVertex(b);
      this.roads.push({ ax: pa.x, ay: pa.y, bx: pb.x, by: pb.y, color: playerColors[owner] });
    }
    this.buildings = [];
    for (const [vertex, building] of Object.entries(vertexBuildings)) {
      const p = parseVertex(vertex);
      this.buildings.push({ x: p.x, y: p.y, color: playerColors[building.player], city: building.city });
    }
    const [qx, qy] = robberHex.split(',').map(Number);
    const pos = hexToPixel({ q: qx, r: qy });
    this.robberKey = robberHex;
    this.robber = { x: pos.x - 0.46, y: pos.y - 0.34 };
  }

  worldBounds(): { minX: number; minY: number; maxX: number; maxY: number } {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const include = (x: number, y: number, pad: number) => {
      minX = Math.min(minX, x - pad);
      minY = Math.min(minY, y - pad);
      maxX = Math.max(maxX, x + pad);
      maxY = Math.max(maxY, y + pad);
    };
    for (const entry of this.hexEntries) include(entry.x, entry.y, HEX_R * 1.05);
    for (const p of this.ports) {
      include(p.dockX, p.dockY, 0.7);
      include(p.ax, p.ay, 0.15);
      include(p.bx, p.by, 0.15);
    }
    if (!Number.isFinite(minX)) return { minX: -6, minY: -6, maxX: 6, maxY: 6 };
    return { minX, minY, maxX, maxY };
  }

  private markerHitRadius(): number {
    const fromPx = 16 / Math.max(8, this.pxScale);
    return Math.min(0.36, Math.max(0.22, fromPx));
  }

  /** Ghost of the road that a click at the current pointer would place. */
  setRoadPreview(edgeId: string | null, color = '#f4c95d'): void {
    if (!edgeId) {
      this.roadPreview = null;
      return;
    }
    const marker = this.markers.find((m) => m.kind === 'edge' && m.obj.userData.targetId === edgeId);
    if (!marker || marker.ax === undefined || marker.ay === undefined || marker.bx === undefined || marker.by === undefined) {
      this.roadPreview = null;
      return;
    }
    this.roadPreview = { id: edgeId, ax: marker.ax, ay: marker.ay, bx: marker.bx, by: marker.by, color };
  }

  showVertexMarkers(ids: string[], labels?: Record<string, string>): void {
    this.clearMarkers();
    for (const id of ids) {
      const p = parseVertex(id);
      this.markers.push({
        kind: 'vertex',
        x: p.x,
        y: p.y,
        pulse: true,
        label: labels?.[id],
        obj: {
          userData: { targetId: id },
          proximity: (wx, wy) => Math.hypot(wx - p.x, wy - p.y),
          hit: (wx, wy) => Math.hypot(wx - p.x, wy - p.y) < this.markerHitRadius(),
        },
      });
    }
  }

  showEdgeMarkers(ids: string[]): void {
    this.clearMarkers();
    for (const id of ids) {
      const [a, b] = id.split('|');
      const pa = parseVertex(a);
      const pb = parseVertex(b);
      this.markers.push({
        kind: 'edge',
        x: (pa.x + pb.x) / 2,
        y: (pa.y + pb.y) / 2,
        ax: pa.x,
        ay: pa.y,
        bx: pb.x,
        by: pb.y,
        pulse: true,
        obj: {
          userData: { targetId: id },
          proximity: (wx, wy) => distToSegment(wx, wy, pa.x, pa.y, pb.x, pb.y),
          hit: (wx, wy) => distToSegment(wx, wy, pa.x, pa.y, pb.x, pb.y) < this.markerHitRadius(),
        },
      });
    }
  }

  showHexMarkers(hexKeys: string[], board: Board): void {
    this.clearMarkers();
    for (const hk of hexKeys) {
      const h = board.hexes[hk];
      if (!h) continue;
      const { x, y } = hexToPixel(h.coord);
      this.markers.push({
        kind: 'hex',
        x,
        y,
        pulse: true,
        obj: {
          userData: { targetId: hk },
          hit: (wx, wy) => pointInHex(wx, wy, x, y, HEX_R * 1.05),
        },
      });
    }
  }

  clearMarkers(): void {
    this.markers = [];
    this.roadPreview = null;
  }

  /** Starts the dice animation; returns how long to wait before acting on the result. */
  rollDice(d1: number, d2: number): number {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.diceFx = {
      born: performance.now(),
      faces: [d1, d2],
      tumbleMs: reduce ? DICE_TUMBLE_REDUCED_MS : DICE_TUMBLE_MS,
      holdMs: reduce ? 1800 : 2400,
      fadeMs: reduce ? 180 : 420,
      spins: reduce ? [0, 0] : [3.2 + Math.random() * 0.8, -(2.8 + Math.random() * 0.8)],
      restTilt: reduce ? [0, 0] : [-0.07, 0.06],
    };
    return diceSettleMs(reduce);
  }

  updateDice(now: number): void {
    const fx = this.diceFx;
    if (!fx) return;
    const life = fx.tumbleMs + fx.holdMs + fx.fadeMs;
    if (now - fx.born >= life) this.diceFx = null;
  }

  spawnRobberBlock(x: number, y: number): void {
    this.blockFx.push({ x, y, born: performance.now() });
  }

  spawnBuildFx(x: number, y: number, big: boolean): void {
    this.spawnFx.push({ x, y, born: performance.now(), big });
  }

  spawnCardFx(x: number, y: number): void {
    this.cardFx.push({ x, y, born: performance.now() });
  }

  updateFloaters(now: number): void {
    this.blockFx = this.blockFx.filter((fx) => now - fx.born < 1300);
    this.spawnFx = this.spawnFx.filter((fx) => now - fx.born < 900);
    this.cardFx = this.cardFx.filter((fx) => now - fx.born < 1000);
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera2D, w: number, h: number, now: number): void {
    this.pxScale = cam.scale;
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-cam.x, -cam.y);

    this.drawOcean(ctx, cam, w, h, now);
    this.drawIslandFrame(ctx);
    this.drawPorts(ctx);
    for (const entry of this.hexEntries) this.drawHex(ctx, entry);
    this.drawRoads(ctx);
    this.drawBuildings(ctx);
    this.drawRobber(ctx);
    this.drawMarkers(ctx, now);
    this.drawRoadPreview(ctx);
    this.drawBlockFx(ctx, now);
    this.drawSpawnFx(ctx, now);
    this.drawCardFx(ctx, now);
    ctx.restore();
    this.drawDice(ctx, w, h, now);
    this.drawSkyDecor(ctx, w, h, now);
  }

  private drawOcean(ctx: CanvasRenderingContext2D, cam: Camera2D, w: number, h: number, now: number): void {
    const t = now / 1000;
    const halfW = (w / 2) / cam.scale + 2;
    const halfH = (h / 2) / cam.scale + 2;
    const x0 = cam.x - halfW;
    const y0 = cam.y - halfH;
    const g = ctx.createRadialGradient(cam.x, cam.y, 1, cam.x, cam.y, Math.max(halfW, halfH));
    g.addColorStop(0, '#3aa0b8');
    g.addColorStop(0.45, '#1d6d84');
    g.addColorStop(1, '#0b3140');
    ctx.fillStyle = g;
    ctx.fillRect(x0, y0, halfW * 2, halfH * 2);

    ctx.strokeStyle = 'rgba(210, 245, 255, 0.12)';
    ctx.lineWidth = 0.06;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      const y = cam.y - 6 + i * 2.1 + Math.sin(t * 0.7 + i) * 0.18;
      ctx.moveTo(cam.x - 9, y);
      ctx.bezierCurveTo(cam.x - 3, y + 0.4, cam.x + 3, y - 0.35, cam.x + 9, y);
      ctx.stroke();
    }
  }

  private drawIslandFrame(ctx: CanvasRenderingContext2D): void {
    for (const entry of this.hexEntries) {
      const s = 0.35 + entry.rise * 0.65;
      ctx.save();
      ctx.translate(entry.x, entry.y);
      ctx.scale(s, s);
      pathHex(ctx, 0, 0, HEX_R * 1.14);
      ctx.fillStyle = 'rgba(232, 214, 170, 0.55)';
      ctx.fill();
      pathHex(ctx, 0, 0, HEX_R * 1.2);
      ctx.strokeStyle = 'rgba(243, 251, 253, 0.35)';
      ctx.lineWidth = 0.08;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawHex(ctx: CanvasRenderingContext2D, entry: HexEntry): void {
    const s = 0.2 + entry.rise * 0.8;
    const hover = this.hoverHex === entry.hex ? 1.03 : 1;
    const isHovered = this.hoverHex === entry.hex;
    ctx.save();
    ctx.translate(entry.x, entry.y);
    ctx.scale(s * hover, s * hover);
    ctx.globalAlpha = entry.rise;

    // Layered tile treatment: a soft drop shadow, a dark cut edge and an
    // inset highlight make the hexes read as physical game tiles instead of
    // flat color patches, especially on small mobile screens.
    ctx.save();
    ctx.translate(0.035, 0.075);
    pathHex(ctx, 0, 0, HEX_R * 1.015);
    ctx.fillStyle = isHovered ? 'rgba(5, 18, 23, 0.48)' : 'rgba(5, 18, 23, 0.34)';
    ctx.fill();
    ctx.restore();

    pathHex(ctx, 0, 0, HEX_R * 1.025);
    ctx.fillStyle = 'rgba(20, 30, 30, 0.72)';
    ctx.fill();

    pathHex(ctx, 0, 0, HEX_R);
    ctx.fillStyle = TERRAIN_COLORS[entry.hex.terrain];
    ctx.fill();

    const tex = terrainCanvas(entry.hex.terrain);
    if (tex) {
      ctx.save();
      pathHex(ctx, 0, 0, HEX_R * 0.97);
      ctx.clip();
      ctx.drawImage(tex, -HEX_R, -HEX_R, HEX_R * 2, HEX_R * 2);
      ctx.restore();
    }

    // A subtle glassy wash preserves the texture while adding depth and a
    // consistent light direction across every terrain type.
    pathHex(ctx, 0, 0, HEX_R * 0.965);
    const sheen = ctx.createLinearGradient(-0.7, -0.85, 0.7, 0.85);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.18)');
    sheen.addColorStop(0.34, 'rgba(255, 255, 255, 0.035)');
    sheen.addColorStop(1, 'rgba(8, 18, 20, 0.22)');
    ctx.fillStyle = sheen;
    ctx.fill();

    pathHex(ctx, 0, 0, HEX_R * 0.968);
    ctx.strokeStyle = isHovered ? 'rgba(255, 249, 208, 0.82)' : 'rgba(255, 247, 214, 0.38)';
    ctx.lineWidth = isHovered ? 0.055 : 0.035;
    ctx.stroke();

    pathHex(ctx, 0, 0, HEX_R);
    ctx.strokeStyle = isHovered ? 'rgba(255, 221, 117, 0.95)' : 'rgba(32, 24, 16, 0.62)';
    ctx.lineWidth = isHovered ? 0.07 : 0.05;
    ctx.stroke();

    if (entry.hex.terrain !== 'desert' && entry.hex.numberToken !== null) {
      const token = tokenCanvas(entry.hex.numberToken);
      const tr = 0.34;
      const blocked = `${entry.hex.coord.q},${entry.hex.coord.r}` === this.robberKey;
      ctx.save();
      ctx.translate(0.025, 0.04);
      ctx.beginPath();
      ctx.arc(0, 0, tr * 1.04, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18, 15, 12, 0.38)';
      ctx.fill();
      ctx.restore();
      ctx.drawImage(token, -tr, -tr, tr * 2, tr * 2);
      ctx.beginPath();
      ctx.arc(-tr * 0.14, -tr * 0.17, tr * 0.73, Math.PI * 1.05, Math.PI * 1.68);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = 0.025;
      ctx.stroke();
      if (blocked) {
        ctx.fillStyle = 'rgba(40, 36, 32, 0.45)';
        ctx.beginPath();
        ctx.arc(0, 0, tr * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(30, 24, 20, 0.85)';
        ctx.lineWidth = 0.045;
        ctx.beginPath();
        ctx.moveTo(-tr * 0.62, tr * 0.45);
        ctx.lineTo(tr * 0.62, -tr * 0.45);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawPorts(ctx: CanvasRenderingContext2D): void {
    for (const p of this.ports) {
      ctx.strokeStyle = '#6b4423';
      ctx.lineWidth = 0.12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.ax, p.ay);
      ctx.lineTo(p.dockX, p.dockY);
      ctx.moveTo(p.bx, p.by);
      ctx.lineTo(p.dockX, p.dockY);
      ctx.stroke();
      ctx.strokeStyle = '#4a2f18';
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.moveTo(p.ax, p.ay);
      ctx.lineTo(p.bx, p.by);
      ctx.stroke();

      ctx.fillStyle = '#6b4423';
      ctx.beginPath();
      ctx.arc(p.dockX, p.dockY, 0.54, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = p.rim;
      ctx.lineWidth = 0.07;
      ctx.stroke();
      const chip = 0.9;
      ctx.drawImage(p.label, p.dockX - chip / 2, p.dockY - chip / 2, chip, chip);
    }
  }

  private drawRoads(ctx: CanvasRenderingContext2D): void {
    for (const r of this.roads) {
      ctx.strokeStyle = 'rgba(20, 16, 12, 0.55)';
      ctx.lineWidth = 0.16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(r.ax, r.ay);
      ctx.lineTo(r.bx, r.by);
      ctx.stroke();
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.moveTo(r.ax, r.ay);
      ctx.lineTo(r.bx, r.by);
      ctx.stroke();
    }
  }

  private drawBuildings(ctx: CanvasRenderingContext2D): void {
    for (const b of this.buildings) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.scale(b.city ? 1.35 : 1.25, b.city ? 1.35 : 1.25);
      if (b.city) this.drawCityIcon(ctx, b.color);
      else this.drawHouseIcon(ctx, b.color);
      ctx.restore();
    }
  }

  private drawHouseIcon(ctx: CanvasRenderingContext2D, color: string): void {
    const wall = mixWhite(color, 0.16);
    const roof = darken(color, 0.78);
    const outline = '#1b140e';

    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 0.13, 0.22, 0.08, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f3ead8';
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.024;
    ctx.beginPath();
    ctx.ellipse(0, 0.1, 0.2, 0.065, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.lineJoin = 'round';
    ctx.fillStyle = wall;
    ctx.beginPath();
    ctx.rect(-0.14, -0.05, 0.28, 0.15);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = darken(color, 0.62);
    ctx.fillRect(0.05, -0.2, 0.045, 0.09);
    ctx.strokeRect(0.05, -0.2, 0.045, 0.09);

    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(0, -0.21);
    ctx.lineTo(0.18, -0.04);
    ctx.lineTo(-0.18, -0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#3b2616';
    ctx.beginPath();
    ctx.roundRect(-0.032, 0.01, 0.064, 0.09, [0.03, 0.03, 0, 0]);
    ctx.fill();

    ctx.fillStyle = '#ffe596';
    ctx.fillRect(-0.1, -0.01, 0.042, 0.042);
    ctx.fillRect(0.058, -0.01, 0.042, 0.042);
  }

  private drawCityIcon(ctx: CanvasRenderingContext2D, color: string): void {
    const wall = mixWhite(color, 0.14);
    const shade = darken(color, 0.88);
    const roof = darken(color, 0.72);
    const outline = '#1b140e';

    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 0.14, 0.28, 0.09, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f3ead8';
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.022;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.ellipse(0, 0.11, 0.26, 0.075, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = shade;
    ctx.fillRect(-0.22, -0.17, 0.12, 0.28);
    ctx.strokeRect(-0.22, -0.17, 0.12, 0.28);

    ctx.fillStyle = wall;
    ctx.fillRect(-0.1, -0.05, 0.3, 0.16);
    ctx.strokeRect(-0.1, -0.05, 0.3, 0.16);

    ctx.fillStyle = roof;
    ctx.beginPath();
    ctx.moveTo(0.05, -0.2);
    ctx.lineTo(0.23, -0.04);
    ctx.lineTo(-0.12, -0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-0.16, -0.3);
    ctx.lineTo(-0.08, -0.16);
    ctx.lineTo(-0.24, -0.16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#3b2616';
    ctx.beginPath();
    ctx.roundRect(0.02, 0.015, 0.065, 0.095, [0.03, 0.03, 0, 0]);
    ctx.fill();

    ctx.fillStyle = '#ffe596';
    ctx.fillRect(-0.18, -0.11, 0.04, 0.05);
    ctx.fillRect(-0.05, -0.01, 0.042, 0.042);
    ctx.fillRect(0.11, -0.01, 0.042, 0.042);
  }

  private drawRobber(ctx: CanvasRenderingContext2D): void {
    if (!this.robber) return;
    const { x, y } = this.robber;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#1a1a1e';
    ctx.beginPath();
    ctx.moveTo(0, -0.28);
    ctx.lineTo(0.14, 0.16);
    ctx.lineTo(-0.14, 0.16);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -0.22, 0.09, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a3a42';
    ctx.beginPath();
    ctx.moveTo(0, -0.36);
    ctx.lineTo(0.1, -0.2);
    ctx.lineTo(-0.1, -0.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(-0.09, 0.0, 0.18, 0.035);
    ctx.fillStyle = '#ffcc66';
    ctx.beginPath();
    ctx.arc(-0.03, -0.22, 0.018, 0, Math.PI * 2);
    ctx.arc(0.03, -0.22, 0.018, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawMarkers(ctx: CanvasRenderingContext2D, now: number): void {
    const pulse = 0.94 + Math.sin(now / 1000 * 3.4) * 0.09;
    for (const m of this.markers) {
      ctx.save();
      if (m.kind === 'vertex') {
        ctx.translate(m.x, m.y);
        ctx.scale(pulse, pulse);
        const dot = Math.max(0.16, 7 / Math.max(8, this.pxScale));
        ctx.fillStyle = 'rgba(85, 221, 119, 0.92)';
        ctx.strokeStyle = 'rgba(20, 80, 40, 0.7)';
        ctx.lineWidth = 0.04;
        ctx.beginPath();
        ctx.arc(0, 0, dot, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (m.label) {
          ctx.fillStyle = '#14301c';
          ctx.font = `700 ${Math.max(0.16, 11 / Math.max(8, this.pxScale))}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(m.label, 0, 0);
        }
      } else if (m.kind === 'edge' && m.ax !== undefined && m.bx !== undefined) {
        const snapped = this.roadPreview?.id === m.obj.userData.targetId;
        ctx.strokeStyle = snapped ? 'rgba(85, 221, 119, 0.28)' : 'rgba(85, 221, 119, 0.72)';
        ctx.lineWidth = Math.max(0.12, 6 / Math.max(8, this.pxScale)) * (snapped ? 1 : pulse);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(m.ax, m.ay!);
        ctx.lineTo(m.bx, m.by!);
        ctx.stroke();
      } else {
        ctx.translate(m.x, m.y);
        ctx.scale(pulse, pulse);
        pathHex(ctx, 0, 0, HEX_R * 0.82);
        ctx.strokeStyle = 'rgba(221, 68, 68, 0.9)';
        ctx.lineWidth = 0.08;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawBlockFx(ctx: CanvasRenderingContext2D, now: number): void {
    for (const fx of this.blockFx) {
      const t = (now - fx.born) / 1300;
      if (t >= 1) continue;
      ctx.save();
      ctx.translate(fx.x, fx.y);
      ctx.globalAlpha = t < 0.55 ? 0.85 : 0.85 * (1 - (t - 0.55) / 0.45);
      const s = 0.85 + t * 0.45;
      ctx.scale(s, s);
      pathHex(ctx, 0, 0, HEX_R * 0.78);
      ctx.strokeStyle = '#c1121f';
      ctx.lineWidth = 0.08;
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(fx.x, fx.y - 0.15 - Math.sin(t * Math.PI) * 0.25);
      ctx.globalAlpha = t < 0.65 ? 1 : 1 - (t - 0.65) / 0.35;
      ctx.font = '0.45px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🚫', 0, 0);
      ctx.restore();
    }
  }

  private drawDice(ctx: CanvasRenderingContext2D, w: number, h: number, now: number): void {
    const fx = this.diceFx;
    if (!fx) return;
    const elapsed = now - fx.born;
    const t = Math.min(1, Math.max(0, elapsed / fx.tumbleMs));
    const settled = elapsed >= fx.tumbleMs;
    const fadeStart = fx.tumbleMs + fx.holdMs;
    const alpha = elapsed < fadeStart ? 1 : Math.max(0, 1 - (elapsed - fadeStart) / fx.fadeMs);
    const size = Math.max(58, Math.min(82, Math.min(w, h) * 0.145));
    const gap = size * 0.68;
    const cy = h * 0.45;
    const sum = fx.faces[0] + fx.faces[1];
    const hot = sum === 6 || sum === 8;
    const robber = sum === 7;

    ctx.save();
    ctx.globalAlpha = alpha;

    const trayW = size * 3.1;
    const trayH = size * 2.05;
    const trayX = w / 2 - trayW / 2;
    const trayY = cy - size * 0.78;
    const trayShow = Math.min(1, elapsed / 180);

    ctx.save();
    ctx.globalAlpha = alpha * trayShow;
    ctx.fillStyle = 'rgba(4, 12, 18, 0.55)';
    ctx.beginPath();
    ctx.roundRect(trayX + 3, trayY + 8, trayW, trayH, 24);
    ctx.fill();

    const wood = ctx.createLinearGradient(trayX, trayY, trayX, trayY + trayH);
    wood.addColorStop(0, '#5a3a1e');
    wood.addColorStop(0.5, '#3d2612');
    wood.addColorStop(1, '#28180a');
    ctx.fillStyle = wood;
    ctx.strokeStyle = robber ? '#e07a5f' : hot ? '#f4c95d' : 'rgba(212, 175, 55, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(trayX, trayY, trayW, trayH, 22);
    ctx.fill();
    ctx.stroke();

    const pad = 7;
    const felt = ctx.createRadialGradient(w / 2, cy - size * 0.08, 6, w / 2, cy, trayW * 0.65);
    felt.addColorStop(0, robber ? '#4a1f24' : '#1f5b44');
    felt.addColorStop(1, robber ? '#281014' : '#0f3326');
    ctx.fillStyle = felt;
    ctx.beginPath();
    ctx.roundRect(trayX + pad, trayY + pad, trayW - pad * 2, trayH - pad * 2, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 235, 180, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    if (settled) {
      const pop = Math.min(1, (elapsed - fx.tumbleMs) / 220);
      const ringAlpha = (1 - pop) * 0.55 * alpha;
      if (ringAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = ringAlpha;
        ctx.strokeStyle = robber ? '#e07a5f' : '#f4c95d';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(w / 2, cy - size * 0.08, size * (0.9 + pop * 0.65), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const delay = i * 0.08;
      const lt = Math.min(1, Math.max(0, (t - delay) / (1 - delay)));
      const easeOut = 1 - Math.pow(1 - lt, 3);
      const hop = Math.abs(Math.sin(lt * Math.PI * 2.5)) * (1 - lt) * size * 0.55;
      const startX = w / 2 + side * (gap + size * 1.35);
      const startY = cy - size * 1.25;
      const x = startX + (w / 2 + side * gap - startX) * easeOut;
      const y = startY + (cy - size * 0.12 - startY) * easeOut - hop;
      const scale = 1 + (1 - easeOut) * 0.28 + (hop / size) * 0.12;
      const rot = fx.restTilt[i] + (1 - easeOut) * fx.spins[i] * Math.PI;
      const face = settled || lt > 0.76 ? fx.faces[i] : 1 + Math.floor((now / 65 + i * 3) % 6);

      ctx.save();
      ctx.translate(x, cy - size * 0.06);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      const sh = size * 0.44 * (1 - (hop / size) * 0.35);
      ctx.beginPath();
      ctx.ellipse(0, size * 0.36, sh, sh * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      drawDiceFace(ctx, 0, 0, size, face);
      ctx.restore();
    }

    if (settled) {
      const pop = Math.min(1, (elapsed - fx.tumbleMs) / 180);
      const pillY = trayY + trayH - size * 0.33;
      const label = robber ? `7 · Räuber!` : `${fx.faces[0]} + ${fx.faces[1]} = ${sum}`;
      ctx.save();
      ctx.translate(w / 2, pillY);
      ctx.scale(0.88 + 0.12 * pop, 0.88 + 0.12 * pop);
      ctx.font = `700 ${Math.round(size * 0.34)}px "Fraunces", Georgia, serif`;
      ctx.fillStyle = robber ? '#ffb4a2' : hot ? '#ffd97d' : '#f7f1e3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  /** Live-Stand zeichnet keinen Mond und keine Wolken. */
  private drawSkyDecor(_ctx: CanvasRenderingContext2D, _w: number, _h: number, _now: number): void {}

  private drawSpawnFx(ctx: CanvasRenderingContext2D, now: number): void {
    for (const fx of this.spawnFx) {
      const t = (now - fx.born) / 900;
      if (t >= 1) continue;
      ctx.save();
      ctx.translate(fx.x, fx.y);
      const pulse = 1 + 0.35 * Math.sin(t * Math.PI);
      ctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
      ctx.strokeStyle = fx.big ? 'rgba(255, 222, 130, 0.95)' : 'rgba(170, 235, 190, 0.9)';
      ctx.lineWidth = fx.big ? 0.05 : 0.065;
      ctx.beginPath();
      ctx.arc(0, 0, 0.22 + 0.3 * t, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 0.34 + 0.55 * t, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.stroke();
      const shrink = 1 - 0.35 * t;
      ctx.scale(pulse * shrink, pulse * shrink);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawCardFx(ctx: CanvasRenderingContext2D, now: number): void {
    for (const fx of this.cardFx) {
      const t = (now - fx.born) / 1000;
      if (t >= 1) continue;
      ctx.save();
      ctx.translate(fx.x, fx.y - 0.1);
      ctx.globalAlpha = 1 - t;
      const radius = 0.2 + t * 0.9;
      ctx.strokeStyle = `rgba(212, 175, 55, ${0.9 * (1 - t)})`;
      ctx.lineWidth = 0.09 * (1 - t) + 0.02;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.62, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 245, 210, ${0.7 * (1 - t)})`;
      ctx.lineWidth = 0.05 * (1 - t) + 0.015;
      ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  clear(): void {
    this.hexEntries = [];
    this.hexHits = [];
    this.markers = [];
    this.roads = [];
    this.buildings = [];
    this.robber = null;
    this.ports = [];
    this.diceFx = null;
    this.blockFx = [];
    this.spawnFx = [];
    this.cardFx = [];
    this.hoverHex = null;
    this.roadPreview = null;
  }

  private drawRoadPreview(ctx: CanvasRenderingContext2D): void {
    const road = this.roadPreview;
    if (!road) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255, 248, 220, 0.95)';
    ctx.lineWidth = 0.2;
    ctx.beginPath();
    ctx.moveTo(road.ax, road.ay);
    ctx.lineTo(road.bx, road.by);
    ctx.stroke();
    ctx.strokeStyle = road.color;
    ctx.lineWidth = 0.12;
    ctx.stroke();
    ctx.restore();
  }
}

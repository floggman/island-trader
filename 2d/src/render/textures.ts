import type { TerrainType } from '../../../src/core';

export const TERRAIN_COLORS: Record<TerrainType, string> = {
  forest: '#2a6b4e',
  hills: '#b4533c',
  pasture: '#7dae58',
  fields: '#e8c45c',
  mountains: '#8b95a8',
  desert: '#e2c394',
  sea: '#5ec8e0',
};

export const PORT_RIM: Record<string, string> = {
  wood: '#2d6a4f',
  brick: '#b2533a',
  sheep: '#7a9e4a',
  wheat: '#d4a017',
  ore: '#6d7a90',
  generic: '#c9a227',
};

const TOKEN_DOTS = (n: number): number => 6 - Math.abs(7 - n);

function makeCanvas(size: number, draw: (ctx: CanvasRenderingContext2D) => void, height = size): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  return canvas;
}

function tree(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, hue: number): void {
  ctx.fillStyle = '#4a3224';
  ctx.fillRect(x - 2.2 * s, y, 4.4 * s, 8 * s);
  ctx.fillStyle = `hsl(${hue}, 42%, 22%)`;
  ctx.beginPath();
  ctx.moveTo(x, y - 18 * s);
  ctx.lineTo(x + 11 * s, y + 1 * s);
  ctx.lineTo(x - 11 * s, y + 1 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = `hsl(${hue}, 48%, 28%)`;
  ctx.beginPath();
  ctx.moveTo(x, y - 11 * s);
  ctx.lineTo(x + 13 * s, y + 8 * s);
  ctx.lineTo(x - 13 * s, y + 8 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = `hsl(${hue + 8}, 40%, 34%)`;
  ctx.beginPath();
  ctx.moveTo(x - 2 * s, y - 16 * s);
  ctx.lineTo(x + 6 * s, y - 4 * s);
  ctx.lineTo(x - 8 * s, y - 2 * s);
  ctx.closePath();
  ctx.fill();
}

function sheep(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.fillStyle = '#f8f8f4';
  ctx.beginPath();
  ctx.ellipse(x, y, 9 * s, 6.5 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#4a4a4a';
  ctx.beginPath();
  ctx.arc(x + 8 * s, y - 3 * s, 3 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4a4a4a';
  ctx.lineWidth = 1.6 * s;
  for (const dx of [-4, 0, 4]) {
    ctx.beginPath();
    ctx.moveTo(x + dx * s, y + 5 * s);
    ctx.lineTo(x + dx * s, y + 9 * s);
    ctx.stroke();
  }
}

const terrainPainters: Record<string, (ctx: CanvasRenderingContext2D) => void> = {
  forest: (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 80, 256);
    g.addColorStop(0, '#245a42');
    g.addColorStop(1, '#16382a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const spots: Array<[number, number, number]> = [
      [60, 70, 1], [130, 50, 0.8], [200, 80, 1.1], [90, 140, 0.9],
      [170, 150, 1], [50, 190, 0.85], [210, 200, 0.95], [130, 215, 0.8],
      [40, 110, 0.7], [230, 130, 0.75],
    ];
    spots.forEach(([x, y, s], i) => tree(ctx, x, y, s, 138 + (i % 3) * 10));
  },
  hills: (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#c46a52');
    g.addColorStop(1, '#8f3e2c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const bh = 28;
    for (let row = 0; row < 10; row++) {
      const y = row * bh;
      const offset = row % 2 === 0 ? 0 : 34;
      for (let x = -34; x < 256; x += 68) {
        ctx.fillStyle = row % 2 === 0 ? '#d07860' : '#b85a42';
        ctx.fillRect(x + offset + 4, y + 4, 58, bh - 8);
        ctx.strokeStyle = 'rgba(90, 40, 28, 0.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + offset + 4, y + 4, 58, bh - 8);
      }
    }
  },
  pasture: (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 40, 256);
    g.addColorStop(0, '#8fc45e');
    g.addColorStop(1, '#5a8c3a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    sheep(ctx, 60, 70, 1.1);
    sheep(ctx, 160, 55, 0.9);
    sheep(ctx, 110, 140, 1.2);
    sheep(ctx, 200, 160, 1);
    sheep(ctx, 70, 205, 1);
    sheep(ctx, 170, 220, 0.85);
  },
  fields: (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 256, 80);
    g.addColorStop(0, '#f0d06a');
    g.addColorStop(1, '#c9942e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(140,100,20,0.5)';
    ctx.lineWidth = 6;
    for (let x = 16; x < 256; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.quadraticCurveTo(x + 10, 128, x, 256);
      ctx.stroke();
    }
  },
  mountains: (ctx) => {
    const g = ctx.createLinearGradient(0, 80, 0, 256);
    g.addColorStop(0, '#9aa4b2');
    g.addColorStop(1, '#5c6572');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const peaks: Array<[number, number, number, string, string]> = [
      [50, 210, 55, '#6a7380', '#dfe6ec'],
      [128, 220, 110, '#5a6370', '#eef2f5'],
      [210, 205, 70, '#707888', '#e4eaee'],
      [90, 230, 40, '#646c78', '#d5dde4'],
    ];
    for (const [x, base, h, rock, snow] of peaks) {
      ctx.fillStyle = rock;
      ctx.beginPath();
      ctx.moveTo(x, base - h);
      ctx.lineTo(x + h * 0.78, base);
      ctx.lineTo(x - h * 0.78, base);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = snow;
      ctx.beginPath();
      ctx.moveTo(x, base - h);
      ctx.lineTo(x + h * 0.22, base - h * 0.58);
      ctx.lineTo(x - h * 0.22, base - h * 0.58);
      ctx.closePath();
      ctx.fill();
    }
  },
  desert: (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#edd4a4');
    g.addColorStop(1, '#c9a66e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = 'rgba(180,140,90,0.45)';
    ctx.lineWidth = 4;
    for (let y = 20; y < 256; y += 34) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y - 14, 170, y + 14, 256, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#6e8a48';
    const cactus = (x: number, y: number, s: number) => {
      ctx.fillRect(x - 3 * s, y - 22 * s, 6 * s, 22 * s);
      ctx.fillRect(x - 11 * s, y - 16 * s, 8 * s, 5 * s);
      ctx.fillRect(x - 11 * s, y - 26 * s, 5 * s, 12 * s);
      ctx.fillRect(x + 3 * s, y - 13 * s, 8 * s, 5 * s);
      ctx.fillRect(x + 8 * s, y - 22 * s, 5 * s, 12 * s);
    };
    cactus(70, 190, 1.2);
    cactus(190, 90, 0.9);
  },
};

const terrainCache = new Map<string, HTMLCanvasElement>();

export function terrainCanvas(terrain: string): HTMLCanvasElement | null {
  const painter = terrainPainters[terrain];
  if (!painter) return null;
  const cached = terrainCache.get(terrain);
  if (cached) return cached;
  const canvas = makeCanvas(256, painter);
  terrainCache.set(terrain, canvas);
  return canvas;
}

const tokenCache = new Map<number, HTMLCanvasElement>();

export function tokenCanvas(n: number): HTMLCanvasElement {
  const cached = tokenCache.get(n);
  if (cached) return cached;
  const red = n === 6 || n === 8;
  const dots = TOKEN_DOTS(n);
  const canvas = makeCanvas(256, (ctx) => {
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fillStyle = red ? '#c1121f' : '#f7f1e4';
    ctx.fill();
    ctx.strokeStyle = red ? '#7a1010' : '#c9a227';
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.fillStyle = red ? '#ffffff' : '#2a2418';
    ctx.font = '700 108px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), 128, red ? 112 : 118);
    ctx.font = '600 28px Georgia, serif';
    ctx.fillStyle = red ? 'rgba(255,255,255,0.85)' : '#6a5a38';
    ctx.fillText('•'.repeat(dots), 128, 188);
  });
  tokenCache.set(n, canvas);
  return canvas;
}

export function portLabelCanvas(ratio: number, resourceIcon: string | null, rim: string): HTMLCanvasElement {
  return makeCanvas(256, (ctx) => {
    ctx.clearRect(0, 0, 256, 256);
    const g = ctx.createRadialGradient(128, 110, 20, 128, 128, 110);
    g.addColorStop(0, '#fffaf0');
    g.addColorStop(1, '#e8dcc4');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = 16;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (resourceIcon) {
      ctx.font = '92px system-ui, sans-serif';
      ctx.fillText(resourceIcon, 128, 100);
      ctx.fillStyle = '#1a2332';
      ctx.font = '800 72px Georgia, serif';
      ctx.fillText(`${ratio}:1`, 128, 176);
    } else {
      ctx.fillStyle = '#1a2332';
      ctx.font = '800 86px Georgia, serif';
      ctx.fillText('?', 128, 96);
      ctx.font = '800 72px Georgia, serif';
      ctx.fillText(`${ratio}:1`, 128, 176);
    }
  });
}

const DICE_PIPS: Array<Array<[number, number]>> = [
  [],
  [[0.5, 0.5]],
  [[0.28, 0.28], [0.72, 0.72]],
  [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
  [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
  [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
  [[0.28, 0.28], [0.72, 0.28], [0.28, 0.5], [0.72, 0.5], [0.28, 0.72], [0.72, 0.72]],
];

export function drawDiceFace(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, face: number): void {
  const r = size * 0.2;
  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  roundRect(ctx, -size / 2 + 2, -size / 2 + size * 0.08, size, size, r);
  ctx.fill();

  const base = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
  base.addColorStop(0, '#c8b496');
  base.addColorStop(1, '#9c8668');
  roundRect(ctx, -size / 2, -size / 2 + size * 0.04, size, size, r);
  ctx.fillStyle = base;
  ctx.fill();

  const g = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
  g.addColorStop(0, '#fffdf7');
  g.addColorStop(0.55, '#f6eedf');
  g.addColorStop(1, '#e2d2b8');
  roundRect(ctx, -size / 2, -size / 2, size, size, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 96, 68, 0.72)';
  ctx.lineWidth = Math.max(1.5, size * 0.04);
  ctx.stroke();

  const inset = size * 0.08;
  roundRect(ctx, -size / 2 + inset, -size / 2 + inset, size - inset * 2, size - inset * 2, r * 0.72);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  ctx.lineWidth = Math.max(1, size * 0.02);
  ctx.stroke();

  const pipColor = face === 1 || face === 4 ? '#c1121f' : '#1b2433';
  const pipR = size * 0.095;
  for (const [px, py] of DICE_PIPS[face] ?? []) {
    const cx = (px - 0.5) * size * 0.7;
    const cy = (py - 0.5) * size * 0.7;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.arc(cx, cy + 1, pipR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pipColor;
    ctx.beginPath();
    ctx.arc(cx, cy, pipR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

import * as THREE from 'three';
import { TerrainType } from '../core';

export const TERRAIN_COLORS: Record<TerrainType, number> = {
  forest: 0x2a6b4e,
  hills: 0xb4533c,
  pasture: 0x7dae58,
  fields: 0xe8c45c,
  mountains: 0x8b95a8,
  desert: 0xe2c394,
  sea: 0x5ec8e0,
};

/** Horizon / fog — bright cartoon sky */
export const SKY_COLOR = 0xa8d8f0;
export const FOG_COLOR = 0xa8dff0;

const TOKEN_DOTS = (n: number): number => 6 - Math.abs(7 - n);

function canvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  height = size,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 8;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Vertical gradient for a sky dome (v=1 = zenith). */
export function skyGradientTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(8, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#4a9fd8');
    g.addColorStop(0.36, '#8ec8ea');
    g.addColorStop(0.58, '#d2e8f2');
    g.addColorStop(0.74, '#f0ddc0');
    g.addColorStop(0.88, '#7eb8b0');
    g.addColorStop(1, '#1a4d58');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 8, 256);
  }, 256);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function sandTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#e8d5a8');
    g.addColorStop(0.55, '#d9c08a');
    g.addColorStop(1, '#c9a86e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const x = (i * 67 + 13) % 256;
      const y = (i * 41 + 29) % 256;
      const a = 0.04 + (i % 5) * 0.02;
      ctx.fillStyle = i % 3 === 0 ? `rgba(255,245,220,${a})` : `rgba(140,110,60,${a})`;
      ctx.fillRect(x, y, 1 + (i % 2), 1);
    }
    ctx.strokeStyle = 'rgba(180, 140, 80, 0.18)';
    ctx.lineWidth = 2;
    for (let y = 18; y < 256; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(80, y - 8, 170, y + 10, 256, y);
      ctx.stroke();
    }
  });
}

export function woodPlankTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (ctx) => {
    ctx.fillStyle = '#5a3a22';
    ctx.fillRect(0, 0, 256, 256);
    const plankH = 42;
    for (let row = 0; row < 7; row++) {
      const y = row * plankH;
      ctx.fillStyle = row % 2 === 0 ? '#6b4428' : '#5c3b20';
      ctx.fillRect(0, y, 256, plankH - 2);
      ctx.fillStyle = 'rgba(30, 16, 8, 0.35)';
      ctx.fillRect(0, y + plankH - 3, 256, 3);
      ctx.strokeStyle = 'rgba(90, 55, 28, 0.45)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 4; i++) {
        const x = 20 + i * 70 + (row % 2) * 12;
        ctx.beginPath();
        ctx.moveTo(x, y + 4);
        ctx.quadraticCurveTo(x + 8, y + 20, x - 4, y + plankH - 6);
        ctx.stroke();
      }
    }
  });
}

/** Dice pip face (1–6) for BoxGeometry materials */
export function diceFaceTexture(n: number): THREE.CanvasTexture {
  const pips: Array<Array<[number, number]>> = [
    [],
    [[0.5, 0.5]],
    [[0.28, 0.28], [0.72, 0.72]],
    [[0.28, 0.28], [0.5, 0.5], [0.72, 0.72]],
    [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]],
    [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]],
    [[0.28, 0.28], [0.72, 0.28], [0.28, 0.5], [0.72, 0.5], [0.28, 0.72], [0.72, 0.72]],
  ];
  const dots = pips[n] ?? [];
  return canvasTexture(128, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#fffaf0');
    g.addColorStop(1, '#e8dcc8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(160, 140, 110, 0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, 118, 118);
    ctx.fillStyle = n === 1 ? '#c1121f' : '#1b2433';
    for (const [x, y] of dots) {
      ctx.beginPath();
      ctx.arc(x * 128, y * 128, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = n === 1 ? 'rgba(255,200,200,0.35)' : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(x * 128 - 3, y * 128 - 3, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = n === 1 ? '#c1121f' : '#1b2433';
    }
  });
}

export function tokenTexture(n: number): THREE.CanvasTexture {
  const red = n === 6 || n === 8;
  const dots = TOKEN_DOTS(n);
  return canvasTexture(256, (ctx) => {
    ctx.fillStyle = red ? '#9b1c1c' : '#f3ead8';
    ctx.fillRect(0, 0, 256, 256);
    ctx.beginPath();
    ctx.arc(128, 128, 122, 0, Math.PI * 2);
    ctx.fillStyle = red ? '#c1121f' : '#f7f1e4';
    ctx.fill();
    ctx.strokeStyle = red ? '#7a1010' : '#c9a227';
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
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
}

export function labelTexture(text: string, bg = '#f5efe0', fg = '#1a2332'): THREE.CanvasTexture {
  return canvasTexture(256, (ctx) => {
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(24, 88, 208, 80, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.font = '700 44px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 130);
  });
}

/** Round harbor token: resource icon + ratio, like official Catan harbor tiles */
export function portLabelTexture(
  ratio: number,
  resourceIcon: string | null,
  rim = '#c9a227',
): THREE.CanvasTexture {
  return canvasTexture(256, (ctx) => {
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
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(128, 128, 100, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (resourceIcon) {
      ctx.font = '78px system-ui, sans-serif';
      ctx.fillText(resourceIcon, 128, 108);
      ctx.fillStyle = '#1a2332';
      ctx.font = '700 42px Georgia, serif';
      ctx.fillText(`${ratio}:1`, 128, 178);
    } else {
      ctx.fillStyle = '#1a2332';
      ctx.font = '700 54px Georgia, serif';
      ctx.fillText('?', 128, 104);
      ctx.font = '700 42px Georgia, serif';
      ctx.fillText(`${ratio}:1`, 128, 172);
    }
  });
}

// ---------- terrain textures ----------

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
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.beginPath();
  ctx.ellipse(x + 1 * s, y + 1 * s, 8 * s, 5.5 * s, 0, 0, Math.PI * 2);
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
    ctx.fillStyle = 'rgba(40, 90, 50, 0.35)';
    for (const [x, y, w] of [[30, 40, 50], [180, 20, 70], [90, 160, 80]] as const) {
      ctx.beginPath();
      ctx.ellipse(x, y, w, w * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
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
        ctx.fillStyle = 'rgba(255, 220, 200, 0.12)';
        ctx.fillRect(x + offset + 8, y + 6, 22, 6);
      }
    }
  },
  pasture: (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 40, 256);
    g.addColorStop(0, '#8fc45e');
    g.addColorStop(1, '#5a8c3a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    const tufts = [
      12, 40, 70, 95, 120, 155, 188, 210, 28, 62, 102, 140, 176, 222,
    ];
    tufts.forEach((x, i) => {
      const y = (i * 37 + 18) % 256;
      ctx.fillRect(x, y, 3, 9);
    });
    ctx.fillStyle = '#e8c84a';
    for (const [x, y] of [[40, 30], [200, 90], [90, 180], [160, 40], [30, 220]]) {
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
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
    ctx.strokeStyle = 'rgba(255,230,150,0.85)';
    ctx.lineWidth = 2.4;
    for (let x = 28; x < 256; x += 36) {
      for (let y = 12; y < 256; y += 22) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 7, y - 10);
        ctx.stroke();
      }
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
    ctx.fillStyle = 'rgba(255,245,220,0.2)';
    ctx.beginPath();
    ctx.ellipse(180, 70, 50, 16, -0.2, 0, Math.PI * 2);
    ctx.fill();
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

const terrainTextureCache = new Map<string, THREE.CanvasTexture>();

export function terrainTexture(terrain: string): THREE.CanvasTexture | null {
  const painter = terrainPainters[terrain];
  if (!painter) return null;
  const cached = terrainTextureCache.get(terrain);
  if (cached) return cached;
  const tex = canvasTexture(256, painter);
  tex.colorSpace = THREE.SRGBColorSpace;
  terrainTextureCache.set(terrain, tex);
  return tex;
}

// ---------- emoji icon sprites ----------

const iconTextureCache = new Map<string, THREE.CanvasTexture>();

export function iconTexture(emoji: string): THREE.CanvasTexture {
  const cached = iconTextureCache.get(emoji);
  if (cached) return cached;
  const tex = canvasTexture(128, (ctx) => {
    ctx.clearRect(0, 0, 128, 128);
    ctx.font = '88px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 64, 68);
  });
  iconTextureCache.set(emoji, tex);
  return tex;
}

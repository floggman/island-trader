import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

type Color = [number, number, number];

function mix(a: Color, b: Color, amount: number): Color {
  const t = Math.max(0, Math.min(1, amount));
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function over(base: Color, top: Color, opacity: number): Color {
  return mix(base, top, opacity);
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * A dependency-free raster icon so Android receives real PNGs rather than a
 * browser-only SVG. The mark is intentionally simple: a sunlit island hex and
 * a small trading sail, both of which remain recognisable on a launcher.
 */
function islandIconPng(size: number, maskable = false): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const scale = maskable ? 0.8 : 1;
  const hexRadius = 0.285 * scale;

  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const i = row + 1 + x * 4;
      const px = (x + 0.5) / size;
      const py = (y + 0.5) / size;
      const dx = px - 0.5;
      const dy = py - 0.5;
      const radius = Math.hypot(dx, dy);

      // Deep water, with a restrained vignette and concentric cartographic waves.
      let color = mix([17, 66, 87], [6, 25, 39], smoothstep(0.18, 0.78, radius));
      const wave = Math.sin(radius * 56 - dy * 9);
      if (wave > 0.92) color = over(color, [89, 169, 180], (wave - 0.92) * 0.32);

      // A warm sun sits behind the island and gives the otherwise dark icon focus.
      const sunDistance = Math.hypot(px - 0.67, py - 0.31);
      if (sunDistance < 0.145 * scale) {
        color = mix([250, 203, 79], [233, 128, 54], sunDistance / (0.145 * scale));
      }

      // Pointy-top hex SDF; the outer band reads as a board tile at small sizes.
      const qx = Math.abs(dx);
      const qy = Math.abs(dy);
      const hexDistance = Math.max(qx * 0.8660254 + qy * 0.5, qy) - hexRadius;
      if (hexDistance < 0.018) {
        color = [225, 183, 77];
        if (hexDistance < -0.012) {
          const islandShade = smoothstep(-hexRadius, 0, dy + dx * 0.18);
          color = mix([87, 145, 72], [201, 178, 81], islandShade);

          // Three unobtrusive resource fields, separated by a pale coast road.
          const road = Math.min(Math.abs(dy + 0.075), Math.abs(dx + dy * 0.42));
          if (road < 0.012) color = [230, 211, 142];
          if (dx < -0.1 * scale && dy < 0.055 * scale) color = [60, 129, 91];
          if (dx > 0.075 * scale && dy > 0.025 * scale) color = [193, 151, 62];
        }
      }

      // Sailing trader: dark hull, mast and a high-contrast ivory sail.
      const hull = dy > 0.105 * scale && dy < 0.145 * scale && Math.abs(dx) < 0.145 * scale - (dy - 0.105 * scale) * 1.5;
      if (hull) color = [50, 47, 42];
      const mast = Math.abs(dx + 0.008 * scale) < 0.008 * scale && dy > -0.105 * scale && dy < 0.125 * scale;
      if (mast) color = [80, 54, 37];
      const leftSail = dx < -0.012 * scale && dx > -0.115 * scale && dy < 0.09 * scale && dy > -0.105 * scale + (dx + 0.012 * scale) * -1.65;
      const rightSail = dx > 0.012 * scale && dx < 0.12 * scale && dy < 0.065 * scale && dy > -0.075 * scale + (dx - 0.012 * scale) * 1.15;
      if (leftSail || rightSail) color = [246, 239, 211];

      raw[i] = color[0];
      raw[i + 1] = color[1];
      raw[i + 2] = color[2];
      raw[i + 3] = 255;
    }
  }
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crc32(buf: Buffer): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c;
}

function pwaPlugin(): Plugin {
  return {
    name: 'island-trader-pwa',
    apply: 'build',
    // Run after Vite's own HTML plugin so index.html is part of the bundle here.
    enforce: 'post',
    generateBundle(_options, bundle) {
      const names = Object.keys(bundle).sort();
      // index.html carries the main CSS inline, so its content counts as well as the hashed names.
      const version = createHash('sha256');
      for (const name of names) {
        version.update(`${name}\n`);
        const item = bundle[name];
        if (name.endsWith('.html')) version.update(item.type === 'asset' ? item.source : item.code);
      }
      const assets = names.filter((name) => !name.endsWith('.html')).map((name) => `./${name}`);
      const icon192 = islandIconPng(192);
      const icon512 = islandIconPng(512);
      const maskableIcon512 = islandIconPng(512, true);
      this.emitFile({ type: 'asset', fileName: 'icons/icon-192.png', source: icon192 });
      this.emitFile({ type: 'asset', fileName: 'icons/icon-512.png', source: icon512 });
      this.emitFile({ type: 'asset', fileName: 'icons/icon-maskable-512.png', source: maskableIcon512 });
      const sfx = ['click', 'roll', 'build', 'trade', 'steal', 'card', 'toast', 'win', 'start'].map((name) => `./audio/${name}.ogg`);
      const precache = [
        ...assets.filter((name) => !name.includes('music')),
        ...sfx,
        './icons/icon-192.png',
        './icons/icon-512.png',
        './icons/icon-maskable-512.png',
        './',
      ];
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: JSON.stringify({
          name: 'Island Trader',
          short_name: 'Island Trader',
          display: 'fullscreen',
          display_override: ['fullscreen', 'standalone'],
          orientation: 'any',
          background_color: '#0c1e28',
          theme_color: '#0c1e28',
          start_url: './',
          scope: './',
          icons: [
            { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: './icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        }),
      });
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: serviceWorkerSource(`${CACHE_PREFIX}${version.digest('hex').slice(0, 12)}`, precache),
      });
    },
  };
}

/**
 * Every cache of this app starts with this prefix. Other apps on the same
 * origin (for example island-trader-svg) keep their own caches, so cleanup
 * must never touch a name outside it.
 */
const CACHE_PREFIX = 'island-trader-2d:';

/**
 * Pages go network first, so a deploy is visible on the next load: a stale
 * cached index.html would point at hashed JS/CSS the server no longer has.
 * Hashed assets go cache first and are never answered with HTML.
 */
function serviceWorkerSource(cache: string, precache: string[]): string {
  return `const PREFIX=${JSON.stringify(CACHE_PREFIX)};
const CACHE=${JSON.stringify(cache)};
const ASSETS=${JSON.stringify(precache)};
const PAGE=new URL('./',self.location).href;
// Earlier versions named their cache after the entry asset, e.g. "./assets/index-AbC123.js".
const LEGACY=/^\\.\\/assets\\/index-[\\w-]+\\.(?:js|css)$/;
// Such an unprefixed cache is ours only if it holds this app's page.
const ownLegacy=(key)=>caches.open(key).then((c)=>c.match(PAGE)).then((hit)=>Boolean(hit));
self.addEventListener('install',(event)=>{
  event.waitUntil(caches.open(CACHE)
    .then((c)=>c.addAll(ASSETS.map((url)=>new Request(url,{cache:'reload'}))))
    .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',(event)=>{
  event.waitUntil(caches.keys()
    .then((keys)=>Promise.all(keys.map((key)=>{
      if(key===CACHE)return;
      if(key.startsWith(PREFIX))return caches.delete(key);
      if(LEGACY.test(key))return ownLegacy(key).then((own)=>own&&caches.delete(key));
    })))
    .then(()=>self.clients.claim()));
});
self.addEventListener('fetch',(event)=>{
  const req=event.request;
  if(req.method!=='GET'||!req.url.startsWith(PAGE))return;
  if(req.mode==='navigate'){
    event.respondWith(fetch(req).then((res)=>{
      if(res.ok&&(res.headers.get('content-type')||'').includes('text/html')){
        const copy=res.clone();
        caches.open(CACHE).then((c)=>c.put(PAGE,copy)).catch(()=>{});
      }
      return res;
    }).catch(()=>caches.open(CACHE).then((c)=>c.match(PAGE)).then((hit)=>hit||Response.error())));
    return;
  }
  // A server may answer a missing asset with its HTML page: pass that on, but never keep it.
  // ignoreVary: precached entries were requested by the worker, not the page (e.g. "Vary: Origin").
  event.respondWith(caches.open(CACHE).then((c)=>c.match(req,{ignoreVary:true}).then((hit)=>hit||fetch(req).then((res)=>{
    if(res.status===200&&!(res.headers.get('content-type')||'').includes('text/html')){
      const copy=res.clone();
      c.put(req,copy).catch(()=>{});
    }
    return res;
  }))));
});
`;
}

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  base: './',
  plugins: [
    pwaPlugin(),
  ],
  build: {
    outDir: resolve(projectRoot, 'dist'),
    emptyOutDir: true,
  },
});

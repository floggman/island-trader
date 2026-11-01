import { defineConfig, type Plugin } from 'vite';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

function png(size: number, rgba: [number, number, number, number]): Buffer {
  const [r, g, b, a] = rgba;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const i = row + 1 + x * 4;
      const cx = x - size / 2;
      const cy = y - size / 2;
      const inside = Math.abs(cx) < size * 0.38 && Math.abs(cy) < size * 0.33;
      raw[i] = inside ? 45 : r;
      raw[i + 1] = inside ? 106 : g;
      raw[i + 2] = inside ? 79 : b;
      raw[i + 3] = a;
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
    name: 'island-trader-2d-pwa',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle).map((name) => `./${name}`);
      const icon192 = png(192, [12, 30, 40, 255]);
      const icon512 = png(512, [12, 30, 40, 255]);
      this.emitFile({ type: 'asset', fileName: 'icons/icon-192.png', source: icon192 });
      this.emitFile({ type: 'asset', fileName: 'icons/icon-512.png', source: icon512 });
      this.emitFile({ type: 'asset', fileName: 'icons/icon-maskable-512.png', source: icon512 });
      const sfx = ['click', 'roll', 'build', 'trade', 'steal', 'card', 'toast', 'win', 'start'].map((name) => `./audio/${name}.ogg`);
      const precache = [
        ...assets.filter((name) => !name.includes('music')),
        ...sfx,
        './icons/icon-192.png',
        './icons/icon-512.png',
        './icons/icon-maskable-512.png',
        './',
      ];
      const version = assets.find((name) => name.includes('index-')) ?? 'dev';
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
        source: `const CACHE=${JSON.stringify(version)};
const ASSETS=${JSON.stringify(precache)};
self.addEventListener('install',(event)=>{event.waitUntil(caches.open(CACHE).then((cache)=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',(event)=>{event.waitUntil(caches.keys().then((keys)=>Promise.all(keys.filter((key)=>key!==CACHE).map((key)=>caches.delete(key)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',(event)=>{
  if(event.request.method!=='GET')return;
  event.respondWith(caches.match(event.request).then((hit)=>hit||fetch(event.request).then((res)=>{
    const copy=res.clone();
    caches.open(CACHE).then((cache)=>cache.put(event.request,copy)).catch(()=>{});
    return res;
  }).catch(()=>caches.match('./'))));
});
`,
      });
    },
  };
}

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const appRoot = resolve(projectRoot, '2d');

export default defineConfig({
  root: appRoot,
  base: './',
  publicDir: resolve(projectRoot, 'public'),
  envDir: projectRoot,
  server: {
    fs: { allow: [projectRoot] },
  },
  plugins: [
    {
      name: 'strip-3d-variant-link',
      transformIndexHtml(html) {
        return html.replace(/\s*<a class="variant-link"[^>]*>[\s\S]*?<\/a>/, '');
      },
    },
    pwaPlugin(),
  ],
  build: {
    outDir: resolve(projectRoot, 'dist-2d'),
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(appRoot, 'index.html'),
    },
  },
});

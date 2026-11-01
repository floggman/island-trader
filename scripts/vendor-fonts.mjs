import { readFileSync, writeFileSync } from 'node:fs';
import { get } from 'node:https';

const css = readFileSync('2d/fonts/google.css', 'utf8').replace(/^\uFEFF/, '');
const blocks = css.split('/* ').slice(1).filter((b) => b.startsWith('latin */') || b.startsWith('latin-ext */'));
const cache = new Map();

function fetch(url) {
  return new Promise((resolve, reject) => {
    get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    }).on('error', reject);
  });
}

let out = '';
let n = 0;
for (const block of blocks) {
  const url = block.match(/https:\S+?\.woff2/)?.[0];
  if (!url) continue;
  let name = cache.get(url);
  if (!name) {
    name = `f${n}.woff2`;
    n += 1;
    cache.set(url, name);
    writeFileSync(`2d/fonts/${name}`, await fetch(url));
  }
  out += `/* ${block.replace(url, `./${name}`)}`;
}
writeFileSync('2d/fonts/faces.css', out);
console.log('faces', blocks.length, 'files', cache.size);

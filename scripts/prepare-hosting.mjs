import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const dist2d = join(root, 'dist-2d');
const hosting3d = join(root, 'hosting', 'island-trader');
const hosting2d = join(root, 'hosting', 'island-trader-2d');

const args = new Set(process.argv.slice(2));
const only2d = args.has('--2d');
const only3d = args.has('--3d');
const do3d = !only2d;
const do2d = !only3d;

function copyDir(src, dest) {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const from = join(src, entry);
    const to = join(dest, entry);
    if (statSync(from).isDirectory()) copyDir(from, to);
    else cpSync(from, to);
  }
}

function publish(src, dest) {
  if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
  copyDir(src, dest);
}

function writeGuide(dest, lines) {
  writeFileSync(join(dest, 'ANLEITUNG.txt'), lines.join('\n'), 'utf8');
}

if (do3d) {
  execSync('npm run build', { cwd: root, stdio: 'inherit' });
  publish(dist, hosting3d);
  writeGuide(hosting3d, [
    'Island Trader – Upload-Anleitung (3D)',
    '====================================',
    '',
    'Dieser Ordner enthält die fertige 3D-Webseite (Production-Build).',
    'Alle Dateien hier hochladen – Ordnerstruktur beibehalten.',
    '',
    'Wichtig:',
    '- index.html muss im Stammverzeichnis der Domain/Unterordner liegen.',
    '- Der Ordner "audio" und "assets" müssen mit hochgeladen werden.',
    '- Zielpfad lokal: hosting/island-trader/',
    '- Relative Pfade (./) funktionieren auf den meisten Hosts ohne Extra-Konfiguration.',
    '- Die 2D-Variante liegt separat in hosting/island-trader-2d/',
    '',
    'Aktualisieren:',
    '  npm run build:hosting',
    '',
    'Lokal testen:',
    '  npm run preview',
    '  oder start-web.bat',
    '',
  ]);
  console.log(`\nHosting 3D bereit: ${hosting3d}`);
}

if (do2d) {
  if (only2d) execSync('npm run typecheck', { cwd: root, stdio: 'inherit' });
  execSync('npx vite build --config vite.config.2d.ts', { cwd: root, stdio: 'inherit' });
  publish(dist2d, hosting2d);
  writeGuide(hosting2d, [
    'Island Trader 2D – Upload-Anleitung',
    '===================================',
    '',
    'Dieser Ordner enthält die fertige 2D-Webseite (Canvas, ohne Three.js).',
    'Alle Dateien hier hochladen – Ordnerstruktur beibehalten.',
    '',
    'Wichtig:',
    '- index.html muss im Stammverzeichnis der Domain/Unterordner liegen',
    '  (nicht unter einem Unterpfad /2d/).',
    '- Der Ordner "audio" und "assets" müssen mit hochgeladen werden.',
    '- Zielpfad lokal: hosting/island-trader-2d/',
    '- Relative Pfade (./) funktionieren auf den meisten Hosts ohne Extra-Konfiguration.',
    '- Dies ist die 2D-Variante. Die 3D-Version liegt in hosting/island-trader/',
    '',
    'Aktualisieren:',
    '  npm run build:hosting:2d',
    '  oder: npm run build:hosting   (erzeugt 3D- und 2D-Ordner)',
    '',
    'Lokal testen:',
    '  npm run preview:2d',
    '',
  ]);
  console.log(`\nHosting 2D bereit: ${hosting2d}`);
}

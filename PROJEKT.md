# Catan

## Kurzbeschreibung

„Island Trader“, im `package.json` beschrieben als strategiespielähnlich zu Catan. Es gibt eine 3D-Variante und eine 2D-Variante.

## Technik

- TypeScript, Vite, Three.js
- `package.json`, Name `island-trader`
- Skripte: `dev`, `dev:2d`, `build`, `build:2d`, `build:hosting`, `preview`, `typecheck`, `test` (Vitest)
- Ordner `2d`, `island-trader`, `hosting`, `public`, `src`, `tests`
- Startskripte: `start-dev.bat`, `start-2d.bat`, `start-web.bat`

## Voraussetzungen

- Node.js und npm
- Browser
- Eine Node-Version steht in `package.json` nicht

## Start

Entwicklung laut `start-dev.bat`:

```bat
npm.cmd run dev
```

Die Ausgabe nennt `http://localhost:5173`. Die Batchdatei öffnet zusätzlich `http://localhost:5174`.

2D-Entwicklungsserver laut `package.json`: `npm run dev:2d`.

## Konfiguration

Keine Umgebungsvariablen in den Projektdateien gefunden.

## Offene Punkte

`node_modules` wurde nicht mitkopiert. Ein README mit festem Ablauf fehlt. `start-dev.bat` nennt zwei verschiedene Ports. Welcher Port nach `npm run dev` wirklich gilt, ist in den Dateien nicht eindeutig.

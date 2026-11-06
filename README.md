# Island Trader

Catan-ähnliches Strategiespiel für den Browser: 2D-Canvas, deutschsprachig, gegen 1–3 Bots, als PWA offline spielbar.

Live: https://app.roeckenwagen.de/island-trader-2d/

## Funktionen

- Komplette Grundregeln: Startaufbau (Schlangenreihenfolge), Räuber und Abwerfen bei 7, Häfen, längste Straße, größte Rittermacht
- Entwicklungskarten (Ritter, Siegpunkt, Straßenbau, Erfindung, Monopol) mit illustrierten Karten
- Handel mit der Bank, Häfen und Bots (inkl. Gegenangebote)
- Bots in drei Schwierigkeitsstufen, einstellbares Bot-Tempo
- Siegpunkte zum Gewinn wählbar (8 / 10 / 12 / 15), Undo im eigenen Zug, automatisches Speichern
- Würfelstatistik, Spielerstatus, Spielprotokoll, Anleitung

## Entwicklung

Voraussetzung: Node.js ≥ 18 und npm.

```bash
npm install
npm run dev        # Dev-Server auf http://localhost:5173
npm test           # Vitest (Engine, Bots, Board, Handel)
npm run typecheck
npm run build      # Production-Build nach dist/
npm run preview    # dist/ lokal ausliefern (Port 4173)
```

Unter Windows starten `start-dev.bat` bzw. `start-web.bat` dasselbe per Doppelklick.

`?autostart=1` überspringt den Startdialog, `?debug` stellt `globalThis.__catanDebug()` für Testskripte bereit.

## Aufbau

```
index.html            Markup + Haupt-CSS
src/main.ts           UI-Steuerung, HUD, Eingabe, Animationen
src/render/           Canvas-Renderer (Brett, Texturen, Kamera)
src/core/             Spiel-Engine ohne DOM (Board, Regeln, Bots, RNG, Serialisierung)
src/ui/               UI-Module (Avatare, Handel, Karten, Hilfe, Statistik, Speichern)
src/ui/cards/         Illustrierte Entwicklungskarten (CSS + SVG)
src/audio/            Soundeffekte und Musik
src/fonts/            Lokal eingebundene Schriften
public/audio/         Audiodateien
tests/                Vitest-Tests
vite.config.ts        Build inkl. PWA-Manifest, Icons und Service Worker
```

## Deployment

`dist/` ist eine statische Seite mit relativen Pfaden und kann in jeden Unterordner hochgeladen werden.

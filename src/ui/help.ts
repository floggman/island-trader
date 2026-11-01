import { RES_ICON } from './resLabels';
import type { ResourceType } from '../core';

interface HelpSection {
  title: string;
  html: string;
}

const costRow = (what: string, cost: Partial<Record<ResourceType, number>>): string =>
  `<tr><th>${what}</th><td>${(
    Object.entries(cost)
      .map(([r, n]) => `${RES_ICON[r as ResourceType]} ×${n}`)
      .join(' ')
  )}</td></tr>`;

const QUICKSTART: HelpSection = {
  title: 'Schnellstart',
  html: `
      <h3>So funktioniert ein Zug</h3>
      <ol>
        <li><strong>Würfeln</strong> – das Ergebnis legt fest, welche Felder Rohstoffe liefern. Bei einer <strong>7</strong> wird der Räuber verschoben und es gibt keine Erträge.</li>
        <li><strong>Handeln</strong> – über die Bank (Standard 4:1, mit Hafen 3:1 oder 2:1) oder mit Mitspielern kommst du an fehlende Rohstoffe.</li>
        <li><strong>Bauen</strong> – Straßen (Holz+Lehm) erweitern dein Gebiet, Siedlungen (Holz+Lehm+Wolle+Getreide) bringen 1 VP, Städte (3× Erz+2× Getreide) bringen 2 VP.</li>
        <li><strong>Entwicklungskarte kaufen</strong> (Wolle+Getreide+Erz) – Ritter, Straßenbau, Erfindung oder Monopol.</li>
        <li><strong>Zug beenden</strong> – dann sind die Bots am Zug.</li>
      </ol>
      <h3>Zum Sieg</h3>
      <p>Wer zuerst <strong>10 Siegpunkte</strong> erreicht, gewinnt: Siedlung 1 VP, Stadt 2 VP, längste Handelsstraße +2 VP, größte Rittermacht +2 VP, manche Entwicklungskarten zählen sofort.</p>
      <h3>Tipp für die ersten Züge</h3>
      <p>Platziere deine ersten Siedlungen an Ecken, die <strong>viele unterschiedliche Rohstoffe</strong> mit <strong>guten Zahlen (6 und 8)</strong> berühren. Holz und Lehm sorgen für Straßen und Wachstum, Wolle, Getreide und Erz für Städte und Karten.</p>
      <h3>Räuber im Blick</h3>
      <p>Liegt der Räuber auf deinem Feld, liefert es nichts. Mit einem <strong>Ritter</strong> verschiebst du ihn und klaust eine Karte vom betroffenen Spieler.</p>
    `,
};

const SECTIONS: HelpSection[] = [
  {
    title: 'Ziel & Ablauf',
    html: `
      <h3>Ziel</h3>
      <p>Wer zuerst <strong>10 Siegpunkte (VP)</strong> erreicht, gewinnt.</p>
      <ul>
        <li>Siedlung = <strong>1 VP</strong>, Stadt = <strong>2 VP</strong></li>
        <li>Längste Handelsstraße (mind. 5 Straßen) = <strong>2 VP</strong></li>
        <li>Größte Rittermacht (mind. 3 Ritter) = <strong>2 VP</strong></li>
        <li>Siegpunkt-Entwicklungskarten = je <strong>1 VP</strong> (verdeckt!)</li>
      </ul>
      <h3>Spielablauf pro Zug</h3>
      <ul>
        <li><strong>Optional:</strong> 1 Entwicklungskarte (auch vor dem Würfeln).</li>
        <li><strong>1. Würfeln</strong> - alle Spieler erhalten Ressourcen zu den passenden Zahlen.</li>
        <li><strong>2. Handeln &amp; Bauen</strong> - so viel du möchtest, in beliebiger Reihenfolge.</li>
        <li><strong>3. Zug beenden</strong> - der nächste Spieler ist dran.</li>
      </ul>
      <h3>Aufbauphase</h3>
      <p>Reihum (1-2-3-4-3-2-1) setzt jeder: <strong>Siedlung + angrenzende Straße</strong>. Die zweite Siedlung bringt sofort die Rohstoffe der angrenzenden Felder.</p>
    `,
  },
  {
    title: 'Bauen',
    html: `
      <h3>Kosten</h3>
      <table>
        ${costRow('Straße 🛣️', { wood: 1, brick: 1 })}
        ${costRow('Siedlung 🏠', { wood: 1, brick: 1, sheep: 1, wheat: 1 })}
        ${costRow('Stadt 🏙️ (Siedlung aufwerten)', { ore: 3, wheat: 2 })}
        ${costRow('Entwicklungskarte 🃏', { sheep: 1, wheat: 1, ore: 1 })}
      </table>
      <h3>Platzierungsregeln</h3>
      <ul>
        <li><strong>Abstandsregel:</strong> Zwischen zwei Siedlungen/Städten muss immer mindestens ein freier Bauplatz liegen.</li>
        <li>Eine neue Siedlung muss an eine <strong>eigene Straße</strong> anschließen; Städte entstehen durch Aufwerten eigener Siedlungen.</li>
        <li>Straßen müssen an dein eigenes Straßennetz oder deine Siedlungen anschließen. Fremde Siedlungen blockieren Durchfahrten.</li>
        <li>Von jeder Bauart gibt es begrenzte Vorräte: 15 Straßen, 5 Siedlungen, 4 Städte.</li>
      </ul>
    `,
  },
  {
    title: 'Handel',
    html: `
      <h3>Spielerhandel 🤝</h3>
      <p>Tausche direkt mit einem Gegner – jede Menge, jedes Verhältnis (z. B. 2 Holz gegen 1 Erz). Bots entscheiden nach Schwierigkeit, ob sie annehmen. Während ihres Zuges können Bots <strong>dir ein Angebot machen</strong> – annehmen oder ablehnen.</p>
      <p>Mit der <strong>Wildcard</strong> nennst du nur, was du brauchst. Der Gegner antwortet mit einem Gegenangebot (was er dafür will) – du nimmst an oder lehnst ab.</p>
      <h3>Bankhandel 🏦</h3>
      <p>Tausche gleichartige Rohstoffe gegen einen beliebigen anderen:</p>
      <ul>
        <li><strong>4:1</strong> - Standardrate mit der Bank (ohne Hafen)</li>
        <li><strong>3:1</strong> - mit einer eigenen Siedlung/Stadt am generischen Hafen (beliebige Ressource)</li>
        <li><strong>2:1</strong> - mit einer eigenen Siedlung/Stadt am passenden Rohstoff-Hafen</li>
      </ul>
      <p>Die beste Rate wird automatisch verwendet.</p>
      <h3>Verdeckte Hände</h3>
      <ul>
        <li>Deine Rohstoffe siehst du im Detail; Gegner zeigen nur die <strong>Anzahl Rohstoffkarten</strong>.</li>
        <li>Entwicklungskarten der Gegner sind verdeckt – du siehst nur, <strong>wie viele</strong> sie haben.</li>
        <li>Gespielte Ritter (Rittermacht) sind öffentlich.</li>
      </ul>
    `,
  },
  {
    title: 'Räuber & Sieben',
    html: `
      <h3>Wird eine 7 gewürfelt</h3>
      <ul>
        <li>Es gibt <strong>keine Rohstoffe</strong> für diese Runde.</li>
        <li>Jeder Spieler mit <strong>mehr als 7 Handkarten</strong> muss die Hälfte (abgerundet) abgeben – du wählst selbst, welche Rohstoffe zurück an die Bank gehen.</li>
        <li>Der aktive Spieler verschiebt den Räuber auf ein anderes Feld - dieses produziert nicht mehr, bis der Räuber weiterzieht.</li>
        <li>Von <strong>einem</strong> Gegner mit Siedlung/Stadt am neuen Räuberfeld und mindestens einer Handkarte wird <strong>eine zufällige Karte</strong> geklaut.</li>
      </ul>
    `,
  },
  {
    title: 'Entwicklungskarten',
    html: `
      <h3>Deck (25 Karten)</h3>
      <ul>
        <li><strong>14× Ritter ⚔️</strong> - Räuber verschieben & klauen; ab 3 gespielten Rittern: größte Rittermacht (+2 VP)</li>
        <li><strong>5× Siegpunkt 🏆</strong> - zählt verdeckt sofort zu deinen VP</li>
        <li><strong>2× Straßenbau 🛠️</strong> - 2 kostenlose Straßen</li>
        <li><strong>2× Erfindung ✨</strong> - 2 beliebige Rohstoffe aus der Bank</li>
        <li><strong>2× Monopol 💰</strong> - alle Karten eines Rohstoffs von allen Gegnern</li>
      </ul>
      <p><strong>Wichtig:</strong> Pro Zug höchstens <strong>eine</strong> Karte (auch vor dem Würfeln erlaubt). Frisch gekaufte Karten sind erst im <strong>nächsten</strong> eigenen Zug spielbar. Siegpunktkarten bleiben verdeckt, zählen aber sofort.</p>
    `,
  },
  {
    title: 'Steuerung',
    html: `
      <h3>Maus &amp; Touch</h3>
      <ul>
        <li><strong>Ziehen</strong> (linke Maustaste) bzw. <strong>ein Finger</strong> – Karte verschieben</li>
        <li><strong>Rechte Maustaste ziehen</strong> bzw. <strong>zwei Finger drehen</strong> – Insel drehen/kippen</li>
        <li><strong>Scrollen</strong> bzw. <strong>zwei Finger zoomen</strong> – Näher / weiter</li>
        <li><strong>Tippen / Klicken</strong> – Felder und Bauplätze wählen</li>
        <li><strong>Würfeln</strong> – zwei 3D-Würfel fallen auf die Insel</li>
      </ul>
      <p>Aktionen erscheinen unten mittig im Spielfeld, sobald du am Zug bist. Ereignisse werden kurz beim aktiven Avatar angezeigt. Oben links öffnet das Menü (Neues Spiel, Hilfe).</p>
      <h3>Sonstiges</h3>
      <ul>
        <li><strong>H</strong> - diese Hilfe öffnen/schließen</li>
        <li><strong>P</strong> - eigene Siegpunkte und Karten anzeigen</li>
        <li><strong>S</strong> - Würfelstatistik öffnen/schließen</li>
        <li><strong>Lautstärke</strong> - Musik und Effekte im Startbildschirm oder im Menü (☰)</li>
        <li><strong>Schwierigkeit</strong> - Leicht, Normal oder Schwer; bestimmt, wie klug die Bots spielen (Startbildschirm und Menü)</li>
      </ul>
    `,
  },
];

export function initHelp(): void {
  const backdrop = document.getElementById('help-backdrop')!;
  const tabsBox = document.getElementById('help-tabs')!;
  const body = document.getElementById('help-body')!;
  const guide = document.getElementById('game-guide');
  const helpBtn = document.getElementById('help');
  const sections = guide ? [QUICKSTART, ...SECTIONS.map((sec) => ({ ...sec }))] : SECTIONS;
  if (guide) {
    const controls = sections.find((sec) => sec.title === 'Steuerung');
    if (controls) {
      controls.html += `
      <h3>Tastatur</h3>
      <ul>
        <li><strong>Leertaste</strong> oder <strong>R</strong> – Würfeln</li>
        <li><strong>E</strong> oder <strong>Enter</strong> – Zug beenden</li>
        <li><strong>B</strong> – Bauen</li>
        <li><strong>T</strong> – Bank</li>
        <li><strong>L</strong> – Protokoll</li>
        <li><strong>F</strong> – Vollbild</li>
      </ul>`;
    }
  }
  let current = 0;

  const tabs = sections.map((sec, i) => {
    const btn = document.createElement('button');
    btn.textContent = sec.title;
    btn.addEventListener('click', () => show(i));
    tabsBox.appendChild(btn);
    return btn;
  });

  function show(i: number): void {
    current = i;
    body.innerHTML = sections[i].html;
    tabs.forEach((b, j) => b.classList.toggle('active', j === i));
  }

  const open = () => {
    backdrop.style.display = 'flex';
    show(current);
    document.getElementById('help-close')?.focus();
  };
  const close = () => {
    backdrop.style.display = 'none';
  };
  const isOpen = () => backdrop.style.display === 'flex';

  const opener = guide ?? helpBtn;
  opener?.addEventListener('click', () => {
    if (guide) current = 0;
    open();
  });
  document.getElementById('help-close')!.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  window.addEventListener('keydown', (e) => {
    if (isOpen() && e.key === 'Escape') close();
    else if ((e.key === 'h' || e.key === 'H') && !isTyping()) {
      e.preventDefault();
      isOpen() ? close() : open();
    }
  });
}

function isTyping(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
}

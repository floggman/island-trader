import type { GameEngine } from '../core/game/engine';
import { longestRoadLength } from '../core/game/longestRoad';
import { PIECE_STOCK } from '../core/game/types';
import { DEV_CARD_INFO, DEV_CARD_ORDER, countCards, devCardHTML } from './devCards';

type EngineGetter = () => GameEngine | null;

function vpRow(label: string, value: string, points: number, dim = false): string {
  const pts = points > 0 ? `+${points}` : '—';
  return `<div class="status-row${dim ? ' dim' : ''}"><span>${label}</span><span>${value}</span><strong>${pts}</strong></div>`;
}

function renderPlayerStatus(engine: GameEngine | null): void {
  const body = document.getElementById('player-status-body');
  if (!body) return;

  if (!engine) {
    body.innerHTML = '<p class="dice-stats-empty">Noch kein Spiel gestartet.</p>';
    return;
  }

  const me = 0;
  const p = engine.state.players[me];
  if (!p) {
    body.innerHTML = '<p class="dice-stats-empty">Kein Spieler gefunden.</p>';
    return;
  }

  const br = engine.vpBreakdown(me);
  const pct = Math.min(100, Math.round((br.total / Math.max(1, br.goal)) * 100));
  const roads = Object.values(engine.state.roadOwners).filter((id) => id === me).length;
  const longest = longestRoadLength(
    engine.state.board,
    engine.state.roadOwners,
    me,
    engine.state.vertexBuildings
  );

  const playable = countCards(p.devCards);
  const fresh = countCards(p.newDevCards);
  const cardRows: string[] = [];
  for (const type of DEV_CARD_ORDER) {
    const ready = playable[type];
    const bought = fresh[type];
    if (ready + bought === 0) continue;
    const info = DEV_CARD_INFO[type];
    const bits: string[] = [];
    if (ready > 0) bits.push(`${ready}× bereit`);
    if (bought > 0) bits.push(`${bought}× neu (nächster Zug)`);
    const vpNote = type === 'victoryPoint' ? ' · zählt sofort' : '';
    cardRows.push(
      `<div class="status-card">
        <span class="status-card-ico">${devCardHTML(type, { cls: 'thumb' })}</span>
        <div>
          <strong>${info.name}</strong>
          <div class="status-card-meta">${bits.join(' · ')}${vpNote}</div>
        </div>
        <span class="status-card-n">${ready + bought}</span>
      </div>`
    );
  }

  const cardsHtml = cardRows.length
    ? cardRows.join('')
    : '<p class="dice-stats-empty">Noch keine Entwicklungskarten.</p>';

  body.innerHTML = `
    <div class="status-score">
      <div class="status-score-num">${br.total}<small> / ${br.goal} VP</small></div>
      <div class="status-bar" role="progressbar" aria-valuenow="${br.total}" aria-valuemin="0" aria-valuemax="${br.goal}">
        <div class="status-bar-fill" style="width:${pct}%"></div>
      </div>
      <p class="dice-stats-meta">Sichtbar für andere: ${br.publicTotal} VP${
        br.vpCards ? ` · ${br.vpCards} verdeckte Siegpunktkarte${br.vpCards === 1 ? '' : 'n'}` : ''
      }</p>
    </div>
    <h3>Siegpunkte</h3>
    <div class="status-grid">
      ${vpRow('🏠 Siedlungen', String(br.settlements), br.settlementVp, br.settlements === 0)}
      ${vpRow('🏙️ Städte', String(br.cities), br.cityVp, br.cities === 0)}
      ${vpRow('🛣️ Längste Handelsstraße', br.longestRoad ? 'du' : `${longest}/5`, br.longestRoad ? 2 : 0, !br.longestRoad)}
      ${vpRow('⚔️ Größte Rittermacht', br.largestArmy ? 'du' : `${p.playedKnights}/3`, br.largestArmy ? 2 : 0, !br.largestArmy)}
      ${vpRow('🏆 Siegpunktkarten', String(br.vpCards), br.vpCards, br.vpCards === 0)}
    </div>
    <p class="dice-stats-meta">Straßen gebaut: ${roads}${longest ? ` · längste Kette: ${longest}` : ''}${
      p.playedKnights ? ` · Ritter gespielt: ${p.playedKnights}` : ''
    }</p>
    ${
      document.getElementById('fs-btn')
        ? `<h3>Baumeister-Bestand</h3>
    <div class="status-grid">
      ${vpRow('🛣️ Straßen übrig', String(p.roadsLeft), 0, p.roadsLeft === PIECE_STOCK.roads)}
      ${vpRow('🏠 Siedlungen übrig', String(p.settlementsLeft), 0, p.settlementsLeft === PIECE_STOCK.settlements)}
      ${vpRow('🏙️ Städte übrig', String(p.citiesLeft), 0, p.citiesLeft === PIECE_STOCK.cities)}
    </div>
    <p class="dice-stats-meta">Maximal pro Spiel: ${PIECE_STOCK.roads} Straßen · ${PIECE_STOCK.settlements} Siedlungen · ${PIECE_STOCK.cities} Städte${
      p.settlementsLeft === 0 ? ' · alle Siedlungen verbaut – Städte bauen!' : ''
    }</p>`
        : ''
    }
    <h3>Entwicklungskarten</h3>
    <div class="status-cards">${cardsHtml}</div>
  `;
}

export function initPlayerStatus(getEngine: EngineGetter, onOpen?: () => void): void {
  const backdrop = document.getElementById('player-status-backdrop');
  const openBtn = document.getElementById('player-status-btn');
  const closeBtn = document.getElementById('player-status-close');
  if (!backdrop || !openBtn || !closeBtn) return;

  const open = () => {
    onOpen?.();
    backdrop.style.display = 'flex';
    renderPlayerStatus(getEngine());
  };
  const close = () => {
    backdrop.style.display = 'none';
  };
  const isOpen = () => backdrop.style.display === 'flex';

  openBtn.addEventListener('click', open);
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  window.addEventListener('keydown', (e) => {
    if (isOpen() && e.key === 'Escape') close();
    else if ((e.key === 'p' || e.key === 'P') && !isTyping()) {
      e.preventDefault();
      isOpen() ? close() : open();
    }
  });

  (globalThis as { __openPlayerStatus?: () => void }).__openPlayerStatus = open;
  (globalThis as { __refreshPlayerStatus?: () => void }).__refreshPlayerStatus = () => {
    if (isOpen()) renderPlayerStatus(getEngine());
  };
}

function isTyping(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
}

export function openPlayerStatus(): void {
  (globalThis as { __openPlayerStatus?: () => void }).__openPlayerStatus?.();
}

export function refreshPlayerStatusIfOpen(): void {
  (globalThis as { __refreshPlayerStatus?: () => void }).__refreshPlayerStatus?.();
}

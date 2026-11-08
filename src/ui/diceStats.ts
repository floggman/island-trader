import type { GameEngine } from '../core/game/engine';
import { diceBarHeights, summarizeDiceRolls, summarizeResourceProduction } from '../core/game/diceStats';
import { RES_ICON, RES_LABEL } from './resLabels';
import type { ResourceType } from '../core';
import type { DiceRollRecord } from '../core/game/types';

type EngineGetter = () => GameEngine | null;

export const RES_BAR: Record<ResourceType, string> = {
  wood: '#2d6a4f',
  brick: '#b4533c',
  sheep: '#7dae58',
  wheat: '#d4af37',
  ore: '#8b95a8',
};

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

/** Histogram of dice sums (actual vs. expected), shared with the game-over screen */
export function diceBarsHTML(history: readonly DiceRollRecord[]): string {
  const summary = summarizeDiceRolls(history);
  const bars = diceBarHeights(summary);
  return summary.bySum
    .map((s, i) => {
      const { actualPct, expectedPct } = bars[i];
      const seven = s.sum === 7 ? ' dice-bar-seven' : '';
      const expectedNote = `${pct(s.expectedShare)} erwartet`;
      return `
        <div class="dice-bar-col${seven}">
          <div class="dice-bar-count">${s.count || ''}</div>
          <div class="dice-bar-track">
            <div class="dice-bar-actual" style="height:${actualPct}%"></div>
            <div class="dice-bar-expected" style="bottom:${expectedPct}%" title="${expectedNote}"
                 aria-label="${expectedNote}"></div>
          </div>
          <div class="dice-bar-sum">${s.sum}</div>
          <div class="dice-bar-pct">${s.count ? pct(s.share) : ''}</div>
        </div>`;
    })
    .join('');
}

function renderDiceStats(engine: GameEngine | null): void {
  const body = document.getElementById('dice-stats-body');
  if (!body) return;

  if (!engine) {
    body.innerHTML = '<p class="dice-stats-empty">Noch kein Spiel gestartet.</p>';
    return;
  }

  const { total } = summarizeDiceRolls(engine.state.rollHistory);
  if (!total) {
    body.innerHTML = '<p class="dice-stats-empty">Noch keine Würfe in diesem Spiel.</p>';
    return;
  }

  const bars = diceBarsHTML(engine.state.rollHistory);

  const res = summarizeResourceProduction(engine.state.productionTotals, engine.state.blockedProduction);
  const maxProduced = Math.max(1, ...res.byResource.map((s) => s.produced));
  const resRows = res.byResource
    .map((s) => {
      const width = Math.round((s.produced / maxProduced) * 100);
      return `
        <div class="res-stat-row">
          <span class="res-stat-label">${RES_ICON[s.resource]} ${RES_LABEL[s.resource]}</span>
          <div class="res-stat-track">
            <div class="res-stat-fill" style="width:${width}%; background:${RES_BAR[s.resource]}"></div>
          </div>
          <strong class="res-stat-n">${s.produced}</strong>
        </div>`;
    })
    .join('');
  const blockedNote = res.blockedTotal
    ? `<p class="res-stat-blocked">Räuber blockiert: ${
        res.byResource
          .filter((s) => s.blocked > 0)
          .map((s) => `${s.blocked}× ${RES_ICON[s.resource]}`)
          .join(' ')
      }</p>`
    : '';

  const recent = document.getElementById('dice-badge')
    ? `<p class="dice-stats-meta">Letzte Würfe: ${engine.state.rollHistory
        .slice(-10)
        .map((r) => r.sum)
        .join(' · ')}</p>`
    : '';

  body.innerHTML = `
    <p class="dice-stats-meta">${total} Würfe insgesamt · Goldlinie = Erwartung, grüne Säule = tatsächlich</p>
    ${recent}
    <div class="dice-bars" role="img" aria-label="Häufigkeit der Würfelsummen: Säule = tatsächlich, Goldlinie = Erwartung">${bars}</div>
    <h3>Rohstoffe</h3>
    <p class="dice-stats-meta">Produktion durch Würfel — ${res.total} Karten insgesamt</p>
    <div class="res-stats">${resRows}</div>
    ${blockedNote}
  `;
}

export function initDiceStats(getEngine: EngineGetter, onOpen?: () => void): void {
  const backdrop = document.getElementById('dice-stats-backdrop');
  const openBtn = document.getElementById('dice-stats-btn');
  const closeBtn = document.getElementById('dice-stats-close');
  if (!backdrop || !openBtn || !closeBtn) return;

  const open = () => {
    onOpen?.();
    backdrop.style.display = 'flex';
    renderDiceStats(getEngine());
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
    else if ((e.key === 's' || e.key === 'S') && !isTyping()) {
      e.preventDefault();
      isOpen() ? close() : open();
    }
  });

  (globalThis as { __refreshDiceStats?: () => void }).__refreshDiceStats = () => {
    if (isOpen()) renderDiceStats(getEngine());
  };
}

function isTyping(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
}

export function refreshDiceStatsIfOpen(): void {
  const fn = (globalThis as { __refreshDiceStats?: () => void }).__refreshDiceStats;
  fn?.();
}

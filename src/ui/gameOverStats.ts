import type { GameEngine } from '../core/game/engine';
import { summarizeDiceRolls } from '../core/game/diceStats';
import { RESOURCES, type ResourceType } from '../core/types';
import { diceBarsHTML } from './diceStats';
import { RES_ICON, RES_LABEL } from './resLabels';

type EngineGetter = () => GameEngine | null;

export interface VpPart {
  icon: string;
  label: string;
  points: number;
}

export interface PlayerSummary {
  id: number;
  name: string;
  color: string;
  vp: number;
  winner: boolean;
  vpParts: VpPart[];
  produced: Record<ResourceType, number>;
  producedTotal: number;
  blockedTotal: number;
  bankTrades: number;
  playerTrades: number;
  stealsMade: number;
  stealsSuffered: number;
  knights: number;
}

export interface GameSummary {
  winner: number | null;
  goal: number;
  turns: number;
  rounds: number;
  /** Sorted by VP (descending), winner first */
  players: PlayerSummary[];
  topSum: { sum: number; count: number } | null;
  sevens: number;
}

export interface VpChartSnapshot {
  turn: number;
  points: number[];
}

export interface VpChartPlayer {
  id: number;
  name: string;
  color: string;
}

export interface VpChartSeries {
  player: number;
  name: string;
  color: string;
  points: number[];
}

/** Converts the persisted score snapshots into one line per player. */
export function vpChartSeries(
  history: readonly VpChartSnapshot[],
  players: readonly VpChartPlayer[],
  _goal: number,
): VpChartSeries[] {
  return players.map((player) => ({
    player: player.id,
    name: player.name,
    color: player.color,
    points: history.map((snapshot) => snapshot.points[player.id] ?? 0),
  }));
}

/** Compact SVG score chart for the game-over statistics screen. */
export function vpChartHTML(
  history: readonly VpChartSnapshot[],
  players: readonly VpChartPlayer[],
  goal: number,
): string {
  const series = vpChartSeries(history, players, goal);
  const maxPoint = Math.max(goal, ...series.flatMap((line) => line.points), 1);
  const width = 360;
  const height = 166;
  const left = 30;
  const right = 10;
  const top = 12;
  const bottom = 28;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const pointCount = Math.max(1, history.length - 1);
  const x = (index: number) => left + (index / pointCount) * plotWidth;
  const y = (points: number) => top + (1 - points / maxPoint) * plotHeight;
  const linePoints = (points: number[]) => points.map((point, index) => `${x(index).toFixed(1)},${y(point).toFixed(1)}`).join(' ');
  const lines = series
    .map((line) => `<polyline fill="none" stroke="${esc(line.color)}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" points="${linePoints(line.points)}"/>`)
    .join('');
  const dots = series
    .map((line) => line.points.map((point, index) => `<circle cx="${x(index).toFixed(1)}" cy="${y(point).toFixed(1)}" r="3" fill="${esc(line.color)}"/>`).join(''))
    .join('');
  const legend = series
    .map((line) => `<span><i style="background:${esc(line.color)}"></i>${esc(line.name)}</span>`)
    .join('');
  const lastTurn = history.at(-1)?.turn ?? 0;

  return `<div class="vp-chart-wrap"><svg class="vp-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Siegpunktentwicklung über ${lastTurn} Züge" preserveAspectRatio="none">
    <line class="vp-chart-grid" x1="${left}" x2="${width - right}" y1="${y(goal)}" y2="${y(goal)}"/>
    <line class="vp-chart-axis" x1="${left}" x2="${width - right}" y1="${y(0)}" y2="${y(0)}"/>
    <text x="4" y="${y(goal) + 4}">${goal}</text><text x="17" y="${y(0) + 4}">0</text>
    <text x="${left}" y="${height - 7}">Start</text><text text-anchor="end" x="${width - right}" y="${height - 7}">${lastTurn}. Zug</text>
    ${lines}${dots}
  </svg><div class="vp-chart-legend">${legend}</div></div>`;
}

/** Collects everything the game-over screen shows (pure, DOM-free). */
export function summarizeGame(engine: GameEngine): GameSummary {
  const s = engine.state;
  const players: PlayerSummary[] = s.players.map((p) => {
    const br = engine.vpBreakdown(p.id);
    const st = s.playerStats?.[p.id];
    const vpParts: VpPart[] = [];
    if (br.settlements) vpParts.push({ icon: '🏠', label: `${br.settlements}× Siedlung`, points: br.settlementVp });
    if (br.cities) vpParts.push({ icon: '🏰', label: `${br.cities}× Stadt`, points: br.cityVp });
    if (br.longestRoad) vpParts.push({ icon: '🛣️', label: 'Längste Straße', points: 2 });
    if (br.largestArmy) vpParts.push({ icon: '⚔️', label: 'Größte Rittermacht', points: 2 });
    if (br.vpCards) vpParts.push({ icon: '🏆', label: `${br.vpCards}× Siegpunktkarte`, points: br.vpCards });
    const produced = { ...(st?.produced ?? { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 }) };
    const sum = (r: Record<ResourceType, number> | undefined) =>
      r ? RESOURCES.reduce((a, k) => a + (r[k] ?? 0), 0) : 0;
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      vp: br.total,
      winner: s.winner === p.id,
      vpParts,
      produced,
      producedTotal: sum(produced),
      blockedTotal: sum(st?.blocked),
      bankTrades: st?.bankTrades ?? 0,
      playerTrades: st?.playerTrades ?? 0,
      stealsMade: st?.stealsMade ?? 0,
      stealsSuffered: st?.stealsSuffered ?? 0,
      knights: p.playedKnights,
    };
  });
  players.sort((a, b) => Number(b.winner) - Number(a.winner) || b.vp - a.vp || a.id - b.id);

  const dice = summarizeDiceRolls(s.rollHistory);
  let topSum: GameSummary['topSum'] = null;
  for (const d of dice.bySum) {
    if (d.count > 0 && (!topSum || d.count > topSum.count)) topSum = { sum: d.sum, count: d.count };
  }
  const turns = s.rollHistory.length;
  return {
    winner: s.winner,
    goal: s.victoryPoints,
    turns,
    rounds: Math.ceil(turns / Math.max(1, s.players.length)),
    players,
    topSum,
    sevens: dice.bySum.find((d) => d.sum === 7)?.count ?? 0,
  };
}

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function nameCell(p: PlayerSummary): string {
  return `<span class="go-name"><i class="go-dot" style="background:${esc(p.color)}"></i>${esc(p.name)}</span>`;
}

export function renderGameOverHTML(engine: GameEngine): string {
  const g = summarizeGame(engine);
  const ranking = g.players
    .map((p, i) => {
      const parts = p.vpParts.length
        ? p.vpParts
            .map((v) => `<span class="go-chip" title="${esc(v.label)}">${v.icon} ${esc(v.label)} <b>+${v.points}</b></span>`)
            .join('')
        : '<span class="go-chip dim">keine Punkte</span>';
      return `
        <div class="go-rank${p.winner ? ' winner' : ''}">
          <span class="go-place">${p.winner ? '🏆' : `${i + 1}.`}</span>
          <div class="go-rank-main">
            <div class="go-rank-head">${nameCell(p)}<strong class="go-vp">${p.vp}<small> SP</small></strong></div>
            <div class="go-chips">${parts}</div>
          </div>
        </div>`;
    })
    .join('');

  const maxProduced = Math.max(1, ...g.players.map((p) => p.producedTotal));
  const prodHead = RESOURCES.map((r) => `<th title="${RES_LABEL[r]}">${RES_ICON[r]}</th>`).join('');
  const prodRows = g.players
    .map((p) => {
      const cells = RESOURCES.map((r) => `<td>${p.produced[r] || '·'}</td>`).join('');
      const best = p.producedTotal === maxProduced && p.producedTotal > 0 ? ' class="go-best"' : '';
      return `<tr><th>${nameCell(p)}</th>${cells}<td${best}><b>${p.producedTotal}</b></td></tr>`;
    })
    .join('');

  const robberRows = g.players
    .map(
      (p) => `<tr><th>${nameCell(p)}</th>
        <td>${p.blockedTotal || '·'}</td>
        <td>${p.stealsMade || '·'}</td>
        <td>${p.stealsSuffered || '·'}</td>
        <td>${p.knights || '·'}</td>
        <td>${p.bankTrades || '·'}</td>
        <td>${p.playerTrades || '·'}</td></tr>`
    )
    .join('');

  const diceMeta = g.turns
    ? `${g.turns} Würfe in ${g.rounds} Runden${g.topSum ? ` · häufigste Zahl: <b>${g.topSum.sum}</b> (${g.topSum.count}×)` : ''} · ${g.sevens}× die 7`
    : 'Keine Würfe in dieser Partie.';

  return `
    <h3>Siegpunkte</h3>
    <div class="go-ranking">${ranking}</div>

    <h3>Siegpunktentwicklung</h3>
    ${vpChartHTML(engine.state.vpHistory, engine.state.players, engine.state.victoryPoints)}

    <h3>Ertrag durch Würfel</h3>
    <div class="go-table-wrap">
      <table class="go-table">
        <thead><tr><th></th>${prodHead}<th>Σ</th></tr></thead>
        <tbody>${prodRows}</tbody>
      </table>
    </div>

    <h3>Räuber &amp; Handel</h3>
    <div class="go-table-wrap">
      <table class="go-table">
        <thead><tr><th></th>
          <th title="Vom Räuber blockierter Ertrag">🚫<small>blockiert</small></th>
          <th title="Selbst geklaut">🦹<small>geklaut</small></th>
          <th title="Bestohlen worden">😿<small>beklaut</small></th>
          <th title="Ausgespielte Ritter">⚔️<small>Ritter</small></th>
          <th title="Handel mit Bank und Häfen">🏦<small>Bank</small></th>
          <th title="Handel mit Mitspielern">🤝<small>Spieler</small></th>
        </tr></thead>
        <tbody>${robberRows}</tbody>
      </table>
    </div>

    <h3>Würfelzahlen</h3>
    <p class="dice-stats-meta">${diceMeta}</p>
    ${g.turns ? `<div class="dice-bars" role="img" aria-label="Häufigkeit der Würfelsummen: Säule = tatsächlich, Goldlinie = Erwartung">${diceBarsHTML(engine.state.rollHistory)}</div>
    <p class="dice-stats-meta">Goldlinie = Erwartung, grüne Säule = tatsächlich</p>` : ''}
  `;
}

let openFn: (() => void) | null = null;

/** Wires the game-over modal; `onNewGame` starts the next game. */
export function initGameOverStats(getEngine: EngineGetter, onNewGame: () => void, onClick?: () => void): void {
  const backdrop = document.getElementById('game-over-backdrop');
  const body = document.getElementById('game-over-body');
  const title = document.getElementById('game-over-title');
  const closeBtn = document.getElementById('game-over-close');
  const viewBtn = document.getElementById('game-over-view');
  const newBtn = document.getElementById('game-over-new');
  if (!backdrop || !body || !title || !closeBtn || !viewBtn || !newBtn) return;

  const close = () => {
    backdrop.style.display = 'none';
  };
  openFn = () => {
    const engine = getEngine();
    if (!engine) return;
    const w = engine.state.winner !== null ? engine.state.players[engine.state.winner] : null;
    title.textContent = w ? (w.id === 0 ? '🏆 Du gewinnst!' : `🏆 ${w.name} gewinnt!`) : 'Spielstatistik';
    body.innerHTML = renderGameOverHTML(engine);
    body.scrollTop = 0;
    backdrop.style.display = 'flex';
  };

  closeBtn.addEventListener('click', () => {
    onClick?.();
    close();
  });
  viewBtn.addEventListener('click', () => {
    onClick?.();
    close();
  });
  newBtn.addEventListener('click', () => {
    onClick?.();
    close();
    onNewGame();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  window.addEventListener('keydown', (e) => {
    if (backdrop.style.display === 'flex' && e.key === 'Escape') close();
  });
}

export function openGameOverStats(): void {
  openFn?.();
}

export function closeGameOverStats(): void {
  const backdrop = document.getElementById('game-over-backdrop');
  if (backdrop) backdrop.style.display = 'none';
}

import { generateBoard } from './core';
import { hexToPixel } from './core';
import { GameEngine, IllegalMoveError, type EngineSnapshot } from './core/game/engine';
import { botSetupPlace, botTurnStep, botAcceptsTrade, botCounterOffer } from './core/game/bot';
import { isBotDifficulty } from './core/game/difficulty';
import {
  PLAYER_COLOR_CHOICES,
  botPaceMs,
  getBotDifficulty,
  getBotPace,
  getCalmFirstRound,
  getPlayerColor,
  getPlayerName,
  getTotalPlayers,
  getVpToWin,
  placementAidEnabled,
  setBotDifficulty,
  setBotPace,
  setCalmFirstRound,
  setPlacementAid,
  setPlayerColor,
  setPlayerName,
  setTotalPlayers,
  setVpToWin,
} from './ui/gameSettings';
import { clearSave, readSave, writeSave } from './ui/gameSave';
import { detectStandaloneDisplay } from './ui/displayMode';
import { vertexPipSum } from './core/game/pips';
import type { Board, ResourceType } from './core/types';
import { RESOURCES } from './core/types';
import type { DevCardType, GameState } from './core/game/types';
import { App } from './render/application';
import { placeTipText } from './ui/placeTip';
import { RES_ICON, RES_LABEL } from './ui/resLabels';
import { createTradeHand, highlightTradeHand, resourceChoiceLabel } from './ui/tradeHand';
import { audio } from './audio/sound';
import { initHelp } from './ui/help';
import { initDiceStats, refreshDiceStatsIfOpen } from './ui/diceStats';
import { initGameOverStats, openGameOverStats, closeGameOverStats } from './ui/gameOverStats';
import { initPlayerStatus, openPlayerStatus, refreshPlayerStatusIfOpen } from './ui/playerStatus';
import { DEV_CARD_INFO, DEV_CARD_ORDER, countCards, devCardHTML, removedDevCard } from './ui/devCards';
import './ui/cards/cards.css';
import './ui/ui-compact.css';
import { DICE_SETTLE_MS, productionFlyTiming, stealFlyTiming, tradeFlyTiming, type FlyAnimTiming } from './ui/resourceAnim';
import { buildAvatars, updateAvatars, avatarCenter, avatarTopCenter, avatarPulse, bumpAvatarResource, beginAvatarResourceAnim, endAvatarResourceAnim, syncAvatarResources, holdResourcesUntilProductionAnim, takeProductionHold, releaseAvatarResourceHold, isAvatarResourceAnimActive, resourceAnimEpoch, pushToast, positionToastStack, clearToasts, setOnHumanStatusClick } from './ui/avatars';

let currentBoard: Board | null = null;
let engine: GameEngine | null = null;
let seenLogCount = 0;
let undoSnap: EngineSnapshot | null = null;
let rushBot = false;
let wakeLock: WakeLockSentinel | null = null;
let pendingPlace: { kind: string; id: string } | null = null;

const BOT_COLOR_POOL = ['#3d7ea6', '#7b4bdb', '#1a9b8e', '#e76f51', '#e8a317', '#e63946'];

function applyDisplayColors(game: GameEngine): void {
  const human = getPlayerColor();
  const bots = BOT_COLOR_POOL.filter((c) => c.toLowerCase() !== human.toLowerCase());
  game.state.players.forEach((p, i) => {
    p.color = i === 0 ? human : (bots[i - 1] ?? p.color);
  });
}

function syncVolumeSliders(): void {
  const music = Math.round(audio.musicVolume * 100);
  const sfx = Math.round(audio.sfxVolume * 100);
  for (const id of ['start-vol-music', 'menu-vol-music']) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = String(music);
  }
  for (const id of ['start-vol-sfx', 'menu-vol-sfx']) {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = String(sfx);
  }
}

function bindVolumeSlider(id: string, kind: 'music' | 'sfx'): void {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return;
  const apply = () => {
    void audio.unlock();
    const v = Number(el.value) / 100;
    if (kind === 'music') audio.setMusicVolume(v);
    else audio.setSfxVolume(v);
    syncVolumeSliders();
  };
  el.addEventListener('input', apply);
  el.addEventListener('change', apply);
}

function syncDifficultySelects(): void {
  const d = getBotDifficulty();
  for (const id of ['start-bot-diff', 'menu-bot-diff']) {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (el) el.value = d;
  }
}

function syncVpSelect(): void {
  const el = document.getElementById('vp-to-win') as HTMLSelectElement | null;
  if (el) el.value = String(getVpToWin());
  const tp = document.getElementById('total-players') as HTMLSelectElement | null;
  if (tp) tp.value = String(getTotalPlayers());
}

function syncColorSwatches(): void {
  const current = getPlayerColor().toLowerCase();
  for (const id of ['start-player-colors', 'menu-player-colors']) {
    const box = document.getElementById(id);
    if (!box) continue;
    if (!box.childElementCount) {
      for (const c of PLAYER_COLOR_CHOICES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'color-swatch';
        btn.dataset.color = c.hex;
        btn.title = c.label;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-label', c.label);
        btn.style.setProperty('--swatch', c.hex);
        btn.addEventListener('click', () => {
          audio.play('click');
          setPlayerColor(c.hex);
          syncColorSwatches();
          if (engine) {
            applyDisplayColors(engine);
            buildAvatars($('scene'), engine);
            afterStateChange();
          }
        });
        box.appendChild(btn);
      }
    }
    box.querySelectorAll<HTMLButtonElement>('.color-swatch').forEach((btn) => {
      const active = (btn.dataset.color ?? '').toLowerCase() === current;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });
  }
}

function syncPlayerNameInput(): void {
  const el = document.getElementById('player-name') as HTMLInputElement | null;
  if (el) el.value = getPlayerName();
}

function wireDifficultyUi(): void {
  syncDifficultySelects();
  syncVpSelect();
  syncPlayerNameInput();
  syncColorSwatches();
  for (const id of ['start-bot-diff', 'menu-bot-diff']) {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (!el) continue;
    el.addEventListener('change', () => {
      if (!isBotDifficulty(el.value)) return;
      setBotDifficulty(el.value);
      syncDifficultySelects();
      syncExtraSettings();
      if (mode === 'settlement') enterSettlementPlacement();
      audio.play('click');
    });
  }
  const tpEl = document.getElementById('total-players') as HTMLSelectElement | null;
  tpEl?.addEventListener('change', () => {
    setTotalPlayers(Number(tpEl.value));
    syncVpSelect();
    audio.play('click');
  });
  const vpEl = document.getElementById('vp-to-win') as HTMLSelectElement | null;
  vpEl?.addEventListener('change', () => {
    setVpToWin(Number(vpEl.value));
    syncVpSelect();
    audio.play('click');
  });
  const nameEl = document.getElementById('player-name') as HTMLInputElement | null;
  const savePlayerName = () => {
    setPlayerName(nameEl?.value ?? '');
    syncPlayerNameInput();
  };
  nameEl?.addEventListener('change', savePlayerName);
  nameEl?.addEventListener('blur', savePlayerName);
}

function wireAudioUi(): void {
  syncVolumeSliders();
  bindVolumeSlider('start-vol-music', 'music');
  bindVolumeSlider('menu-vol-music', 'music');
  bindVolumeSlider('start-vol-sfx', 'sfx');
  bindVolumeSlider('menu-vol-sfx', 'sfx');
  const unlock = () => { void audio.unlock(); };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}

const app = new App(document.getElementById('scene')!);
app.onHexClick = () => {};
app.onRecover = () => {
  if (!currentBoard) return;
  app.view.build(currentBoard);
  app.spawned = true;
  app.view.updateSpawn(1e6);
  if (engine) {
    app.view.syncGameObjects(
      engine.state.roadOwners,
      engine.state.vertexBuildings,
      engine.state.players.map((p) => p.color),
      engine.state.robberHex
    );
  }
  const dice = engine?.state.dice;
  if (dice) {
    app.view.rollDice(dice[0], dice[1]);
    app.view.updateDice(performance.now() + 90_000);
  }
  renderHUD();
};

const $ = (id: string) => document.getElementById(id)!;
const info = $('hint');

function tryAction(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    if (err instanceof IllegalMoveError) {
      // Never leave the user stuck in a failed placement mode
      exitMode();
      afterStateChange();
      info.textContent = `⚠️ ${err.message}`;
      pushToast(`⚠️ ${err.message}`);
    } else throw err;
  }
}

function isHumanTurn(): boolean {
  if (!engine) return false;
  const s = engine.state;
  if (s.phase === 'gameOver') return false;
  if (s.phase === 'discard') return s.discardQueue[0]?.player === 0;
  if (s.phase === 'setup') return engine.setupPlayer() === 0;
  return s.current === 0;
}

function activePlayerId(): number {
  if (!engine) return 0;
  const s = engine.state;
  return s.phase === 'setup' ? engine.setupPlayer() : s.current;
}

function emitNewLogToasts(): void {
  if (!engine) return;
  const log = engine.state.log;
  if (log.length < seenLogCount) seenLogCount = 0;
  const scene = $('scene');
  for (let i = seenLogCount; i < log.length; i++) {
    const important = /klaut dir|blockiert dein|Karten ab|möchte mit dir|Erste Runde/.test(log[i]);
    pushToast(log[i], important ? 4000 : undefined);
    audio.play('toast');
  }
  seenLogCount = log.length;
  positionToastStack(scene, activePlayerId());
}

function stealFrom(victim: number): void {
  if (!engine) return;
  engine.steal(victim);
  exitMode();
  afterStateChange();
  audio.play('steal');
}

function bindStealButton(btn: HTMLButtonElement, victim: number): void {
  btn.addEventListener('click', (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    audio.play('click');
    tryAction(() => stealFrom(victim));
  });
}

function positionStealButton(btn: HTMLButtonElement, pos: { x: number; y: number }): void {
  const gap = 10;
  const w = btn.offsetWidth;
  const h = btn.offsetHeight;
  const parent = btn.offsetParent instanceof HTMLElement ? btn.offsetParent : null;
  const boundsW = parent ? parent.clientWidth : window.innerWidth;
  const left = Math.max(12, Math.min(pos.x - w / 2, boundsW - w - 12));
  const top = Math.max(12, pos.y - h - gap);
  btn.style.left = `${left}px`;
  btn.style.top = `${top}px`;
}

function vertexWorld(id: string): { x: number; y: number } {
  const [x, y] = id.split('_').map(Number);
  return { x, y };
}

function renderStealButtons(): void {
  const layer = $('steal-layer');
  layer.innerHTML = '';
  if (!engine) return;
  const s = engine.state;
  if (s.phase !== 'robber' || s.stealCandidates.length === 0 || !isHumanTurn()) return;
  const scene = $('scene');
  for (const victim of s.stealCandidates) {
    const pos = avatarTopCenter(scene, victim);
    if (!pos) continue;
    const btn = document.createElement('button');
    btn.className = 'danger steal-btn';
    btn.textContent = `Klauen von ${s.players[victim].name}`;
    bindStealButton(btn, victim);
    layer.appendChild(btn);
    positionStealButton(btn, pos);
  }
}

// ---------- placement modes ----------

type Mode = 'idle' | 'settlement' | 'city' | 'road' | 'robber';
let mode: Mode = 'idle';
let lastModeSignature = '';
type SheetTab = '' | 'build' | 'bank' | 'trade' | 'cards';
let sheetTab: SheetTab = '';
const discardSelection: Record<ResourceType, number> = { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
let tradePartner = 1;
let tradeGiveRes: ResourceType = 'wood';
let tradeGiveAmt = 1;
let tradeRecvRes: ResourceType = 'ore';
let tradeRecvAmt = 1;
let wildcardWantRes: ResourceType = 'ore';
let wildcardWantAmt = 1;
let wildcardOffer: {
  partner: number;
  give: Partial<Record<ResourceType, number>>;
  receive: Partial<Record<ResourceType, number>>;
} | null = null;

function resetDiscardSelection(): void {
  for (const r of RESOURCES) discardSelection[r] = 0;
}

function discardSelectionTotal(): number {
  return RESOURCES.reduce((sum, r) => sum + discardSelection[r], 0);
}

function proposePlayerTrade(pid: number): void {
  if (!engine) return;
  const partner = tradePartner;
  const give: Partial<Record<ResourceType, number>> = { [tradeGiveRes]: tradeGiveAmt };
  const receive: Partial<Record<ResourceType, number>> = { [tradeRecvRes]: tradeRecvAmt };
  if (tradeGiveAmt < 1 || tradeRecvAmt < 1) {
    pushToast('⚠️ Mindestens 1 Rohstoff pro Seite');
    return;
  }
  if (partner === pid) {
    pushToast('⚠️ Wähle einen anderen Spieler');
    return;
  }
  const me = engine.state.players[pid];
  if ((me.resources[tradeGiveRes] ?? 0) < tradeGiveAmt) {
    pushToast(`⚠️ Nicht genug ${RES_LABEL[tradeGiveRes]}`);
    return;
  }
  if (partner !== 0 && !botAcceptsTrade(engine, partner, give, receive, getBotDifficulty())) {
    pushToast(`${engine.state.players[partner].name} lehnt ab`);
    audio.play('toast');
    return;
  }
  tryAction(() => {
    clearUndo();
    engine!.tradePlayers(pid, partner, give, receive);
    audio.play('trade');
    afterStateChange();
  });
}

function requestWildcardTrade(pid: number): void {
  if (!engine) return;
  if (engine.state.phase !== 'main' || engine.state.current !== pid) {
    pushToast('⚠️ Handeln nur in deinem Zug nach dem Würfeln');
    return;
  }
  const partner = tradePartner;
  const wantAmt = Math.max(1, Math.min(9, wildcardWantAmt));
  const want: Partial<Record<ResourceType, number>> = { [wildcardWantRes]: wantAmt };
  if (wantAmt < 1) {
    pushToast('⚠️ Mindestens 1 Rohstoff');
    return;
  }
  if (partner === pid) {
    pushToast('⚠️ Wähle einen anderen Spieler');
    return;
  }
  const name = engine.state.players[partner].name;
  const offer = botCounterOffer(engine, partner, want, getBotDifficulty());
  if (!offer) {
    pushToast(`${name} macht kein Angebot`);
    audio.play('toast');
    return;
  }
  wildcardOffer = { partner, give: offer.give, receive: offer.receive };
  pushToast(`${name} macht ein Gegenangebot`);
  audio.play('toast');
  renderHUD();
}

function closeSheet(): void {
  sheetTab = '';
  document.querySelector('#actions .act-sheet')?.remove();
}

function exitMode(): void {
  mode = 'idle';
  pendingPlace = null;
  document.getElementById('place-chip')?.remove();
  app.clearInteractive();
  app.view.clearMarkers();
  app.view.setRoadPreview(null);
}

function markerLabels(ids: string[]): Record<string, string> | undefined {
  if (!engine || !placementAidEnabled() || mode === 'city') return undefined;
  const labels: Record<string, string> = {};
  for (const id of ids) labels[id] = String(vertexPipSum(engine.state.board, id));
  return labels;
}

function rememberUndo(): void {
  if (!engine) return;
  const humanSetup = engine.isSetupTurn() && engine.setupPlayer() === 0;
  const humanTurn = !engine.isSetupTurn() && engine.state.current === 0;
  if (!humanSetup && !humanTurn) return;
  undoSnap = engine.takeSnapshot();
}

function performUndo(): void {
  if (!engine || !undoSnap) return;
  engine.loadSnapshot(undoSnap);
  undoSnap = null;
  applyDisplayColors(engine);
  app.view.setRoadPreview(null);
  exitMode();
  afterStateChange();
}

function clearUndo(): void {
  undoSnap = null;
}

function confirmTouch(kind: string, id: string, run: () => void): void {
  if (app.lastPointerType !== 'touch') {
    run();
    return;
  }
  if (pendingPlace?.kind === kind && pendingPlace.id === id) {
    pendingPlace = null;
    document.getElementById('place-chip')?.remove();
    run();
    return;
  }
  pendingPlace = { kind, id };
  const chip = document.getElementById('place-chip') ?? document.createElement('div');
  chip.id = 'place-chip';
  chip.innerHTML = '<button type="button" class="ok">✓ Bauen</button><button type="button" class="no">✕</button>';
  const world = kind === 'road'
    ? (() => {
        const [a, b] = id.split('|');
        const pa = vertexWorld(a);
        const pb = vertexWorld(b);
        return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
      })()
    : kind === 'robber'
      ? (() => {
          const [q, r] = id.split(',').map(Number);
          return hexToPixel({ q, r });
        })()
      : vertexWorld(id);
  const screen = app.worldToScreen(world.x, world.y);
  chip.style.left = `${screen.x + 12}px`;
  chip.style.top = `${screen.y - 10}px`;
  $('scene').appendChild(chip);
  chip.querySelector('.ok')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    pendingPlace = null;
    chip.remove();
    run();
  });
  chip.querySelector('.no')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    pendingPlace = null;
    chip.remove();
  });
}

function canContinueRoadBuild(): boolean {
  if (!engine || !isHumanTurn() || engine.isSetupTurn() || engine.state.phase !== 'main') return false;
  const p = engine.currentPlayer();
  if (p.roadsLeft <= 0) return false;
  if (engine.validRoadSpots(p.id).length === 0) return false;
  if (engine.state.freeRoads > 0) return true;
  return canAfford(p.id, { wood: 1, brick: 1 });
}

function enterSettlementPlacement(): void {
  if (!engine || !isHumanTurn()) {
    exitMode();
    return;
  }
  if (engine.isSetupTurn() && engine.state.pendingSetupVertex !== null) {
    enterRoadPlacement();
    return;
  }
  const p = engine.currentPlayer();
  const spots = engine.validSettlementSpots(p.id);
  if (!spots.length) {
    info.textContent = 'Keine gültigen Plätze - baue zuerst Straßen.';
    return;
  }
  mode = 'settlement';
  info.textContent = 'Klicke einen grünen Punkt für deine Siedlung.';
  app.view.showVertexMarkers(spots, markerLabels(spots));
  app.setInteractive(app.view.markerMeshes, (obj) => {
    const id = obj.userData.targetId as string;
    confirmTouch('settlement', id, () => tryAction(() => {
      rememberUndo();
      if (engine!.isSetupTurn()) engine!.placeSettlement(id);
      else engine!.buildSettlement(id);
      const spot = vertexWorld(obj.userData.targetId as string);
      app.view.spawnBuildFx(spot.x, spot.y, true);
      audio.play('build');
      exitMode();
      afterStateChange();
      if (engine!.isSetupTurn() && isHumanTurn()) enterRoadPlacement();
    }));
  });
}

function enterCityPlacement(): void {
  if (!engine || !isHumanTurn()) {
    exitMode();
    return;
  }
  const p = engine.currentPlayer();
  const spots = Object.keys(engine.state.vertexBuildings).filter((v) =>
    engine!.canUpgradeCity(v, p.id)
  );
  if (!spots.length) {
    info.textContent = 'Keine Siedlung zum Aufwerten.';
    return;
  }
  mode = 'city';
  info.textContent = 'Klicke eine Siedlung für deine Stadt.';
  app.view.showVertexMarkers(spots);
  app.setInteractive(app.view.markerMeshes, (obj) => {
    const id = obj.userData.targetId as string;
    confirmTouch('city', id, () => tryAction(() => {
      rememberUndo();
      engine!.buildCity(id);
      const spot = vertexWorld(obj.userData.targetId as string);
      app.view.spawnBuildFx(spot.x, spot.y, true);
      audio.play('build');
      exitMode();
      afterStateChange();
    }));
  });
}

function enterRoadPlacement(): void {
  if (!engine || !isHumanTurn()) {
    exitMode();
    return;
  }
  const spots = engine.isSetupTurn()
    ? engine.currentValidRoadSpots()
    : engine.validRoadSpots(engine.currentPlayer().id);
  if (!spots.length) {
    info.textContent = 'Keine gültigen Straßenplätze.';
    if (engine.isSetupTurn()) return;
    return;
  }
  mode = 'road';
  info.textContent = 'Die farbige Straße zeigt, wo sie beim Klick landet.';
  app.view.showEdgeMarkers(spots);
  app.setInteractive(app.view.markerMeshes, (obj) => {
    const id = obj.userData.targetId as string;
    confirmTouch('road', id, () => tryAction(() => {
      rememberUndo();
      if (engine!.isSetupTurn()) engine!.placeSetupRoad(id);
      else engine!.buildRoad(id);
      const [a, b] = (obj.userData.targetId as string).split('|');
      const pa = vertexWorld(a);
      const pb = vertexWorld(b);
      app.view.spawnBuildFx((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, false);
      audio.play('build');
      exitMode();
      afterStateChange();
      if (engine!.isSetupTurn() && isHumanTurn()) enterSettlementPlacement();
      else if (canContinueRoadBuild()) enterRoadPlacement();
    }));
  });
}

function enterRobberMode(): void {
  if (!engine || !isHumanTurn() || engine.state.phase !== 'robber') {
    exitMode();
    return;
  }
  if (engine.state.stealCandidates.length === 1) {
    const victim = engine.state.stealCandidates[0];
    exitMode();
    tryAction(() => stealFrom(victim));
    return;
  }
  if (engine.state.stealCandidates.length > 0) {
    exitMode();
    renderHUD();
    return;
  }
  mode = 'robber';
  closeSheet();
  const hexes = Object.keys(engine.state.board.hexes).filter((h) => h !== engine!.state.robberHex);
  info.textContent = 'Räuber: Klicke ein rot markiertes Feld.';
  app.view.showHexMarkers(hexes, engine.state.board);
  app.setInteractive(app.view.markerMeshes, (obj) => {
    tryAction(() => {
      engine!.moveRobber(obj.userData.targetId as string);
      exitMode();
      afterStateChange();
      if (engine!.state.stealCandidates.length === 1) {
        tryAction(() => stealFrom(engine!.state.stealCandidates[0]));
      } else if (engine!.state.stealCandidates.length > 0) {
        app.setBoardInteraction(false);
      }
    });
  });
}

// ---------- dev card modals ----------

function pickResources(title: string, count: number, cb: (picked: ResourceType[]) => void): void {
  const picked: ResourceType[] = [];
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.innerHTML = `<strong>${title}</strong>`;
  const row = document.createElement('div');
  row.className = 'res-row';
  const finish = () => {
    backdrop.remove();
    cb(picked);
  };
  for (const res of Object.keys(RES_LABEL) as ResourceType[]) {
    const btn = document.createElement('button');
    btn.textContent = `${RES_ICON[res]} ${RES_LABEL[res]}`;
    btn.addEventListener('click', () => {
      picked.push(res);
      if (picked.length >= count) finish();
      else info.textContent = `Noch ${count - picked.length} wählen...`;
    });
    row.appendChild(btn);
  }
  modal.appendChild(row);
  backdrop.appendChild(modal);
  $('scene').appendChild(backdrop);
}

function ensureCardFlashLayer(): HTMLElement {
  const existing = document.getElementById('dev-card-flash-layer');
  if (existing) return existing;
  $('scene').insertAdjacentHTML('beforeend', '<div id="dev-card-flash-layer"></div>');
  return document.getElementById('dev-card-flash-layer')!;
}

function devCardFlash(opts: {
  type: 'front' | 'back';
  /** Card shown on the front face (required for type 'front') */
  kind?: DevCardType;
  /** Animate a flip from the card back to the front */
  flip?: boolean;
  /** Caption below the card */
  cap?: string;
  dur?: number;
  delay?: number;
}): void {
  const layer = ensureCardFlashLayer();
  layer.querySelectorAll('.dev-card-flash').forEach((el) => el.remove());
  const card = document.createElement('div');
  card.className = `dev-card-flash${opts.type === 'back' ? ' back' : ''}`;
  if (opts.kind) card.dataset.card = opts.kind;
  const stage =
    opts.type === 'back' || !opts.kind
      ? '<div class="dcf-stage"><div class="dcard back"></div></div>'
      : `<div class="dcf-stage${opts.flip ? ' flip' : ''}">${opts.flip ? '<div class="dcard back"></div>' : ''}${devCardHTML(opts.kind).replace('class="dcard"', 'class="dcard front-face"')}</div>`;
  card.innerHTML = stage + (opts.cap ? `<div class="dcf-cap">${opts.cap}</div>` : '');
  const dur = opts.dur ?? 2100;
  const delay = opts.delay ?? 0;
  window.setTimeout(() => {
    layer.appendChild(card);
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('show')));
    window.setTimeout(() => {
      card.classList.remove('show');
      window.setTimeout(() => card.remove(), 420);
    }, dur);
  }, delay);
}

function spawnCardFxAtPlayer(playerId: number): void {
  const scene = $('scene');
  const pos = avatarCenter(scene, playerId);
  if (!pos) return;
  const world = app.screenToWorld(pos.x, pos.y);
  app.view.spawnCardFx(world.x, world.y);
}

let lastNewDevCounts: number[] = [];

function flashBoughtCards(): void {
  if (!engine) return;
  const players = engine.state.players;
  for (let i = 0; i < players.length; i++) {
    const next = players[i].newDevCards.length;
    const prev = lastNewDevCounts[i] ?? 0;
    if (next > prev) {
      const card = players[i].newDevCards[next - 1];
      if (i === 0) {
        devCardFlash({ type: 'front', kind: card, flip: true, cap: 'Deine neue Karte', dur: 2600 });
      } else {
        devCardFlash({ type: 'back', cap: `${players[i].name} kauft eine Karte`, dur: 1900 });
      }
    }
  }
  lastNewDevCounts = players.map((p) => p.newDevCards.length);
}

function playDevCard(card: DevCardType): void {
  if (!engine) return;
  tryAction(() => {
    clearUndo();
    spawnCardFxAtPlayer(activePlayerId());
    devCardFlash({
      type: 'front',
      kind: card,
      cap: 'Ausgespielt',
      dur: card === 'monopoly' || card === 'yearOfPlenty' ? 1150 : 1800,
    });
    if (card === 'knight') {
      engine!.playKnight();
      audio.play('card');
      afterStateChange();
      if (engine!.state.phase === 'robber' && isHumanTurn()) enterRobberMode();
    } else if (card === 'roadBuilding') {
      engine!.playRoadBuilding();
      audio.play('card');
      afterStateChange();
      if (isHumanTurn()) enterRoadPlacement();
    } else if (card === 'yearOfPlenty') {
      pickResources('Erfindung: 2 Ressourcen wählen', 2, (picked) => {
        tryAction(() => {
          engine!.playYearOfPlenty(picked[0], picked[1]);
          audio.play('card');
          afterStateChange();
        });
      });
    } else if (card === 'monopoly') {
      pickResources('Monopol: Ressource wählen', 1, (picked) => {
        tryAction(() => {
          engine!.playMonopoly(picked[0]);
          audio.play('card');
          afterStateChange();
        });
      });
    }
  });
}

// ---------- HUD ----------

function canAfford(playerIdx: number, cost: Partial<Record<ResourceType, number>>): boolean {
  const p = engine!.state.players[playerIdx];
  return Object.entries(cost).every(([r, n]) => p.resources[r as ResourceType] >= (n ?? 0));
}

function missingCost(playerIdx: number, cost: Partial<Record<ResourceType, number>>): string {
  const p = engine!.state.players[playerIdx];
  return Object.entries(cost)
    .filter(([r, n]) => p.resources[r as ResourceType] < (n ?? 0))
    .map(([r, n]) => `${(n ?? 0) - p.resources[r as ResourceType]}× ${RES_ICON[r as ResourceType]}`)
    .join(' ');
}

function blockReason(
  playerIdx: number,
  cost: Partial<Record<ResourceType, number>>,
  spots: number,
  stock: number,
  stockName: string,
): string {
  if (stock <= 0) return `keine ${stockName} mehr übrig`;
  const miss = missingCost(playerIdx, cost);
  if (miss) return `fehlt: ${miss}`;
  if (spots <= 0) return 'kein gültiger Platz';
  return '';
}

function canBuild(
  playerIdx: number,
  cost: Partial<Record<ResourceType, number>>,
  spots: number,
  stock: number,
): boolean {
  return stock > 0 && spots > 0 && canAfford(playerIdx, cost);
}

function costHtml(cost: Partial<Record<ResourceType, number>>): string {
  return Object.entries(cost)
    .map(([r, n]) => `${RES_ICON[r as ResourceType]}${n}`)
    .join(' ');
}

function formatTradeIcons(bundle: Partial<Record<ResourceType, number>>): string {
  return RESOURCES.filter((r) => (bundle[r] ?? 0) > 0)
    .map((r) => `${bundle[r]}× ${RES_ICON[r]}`)
    .join(' ');
}

function mostAbundantResource(bag: Record<ResourceType, number>, fallback: ResourceType = 'wood'): ResourceType {
  let best = fallback;
  let bestCount = -1;
  for (const r of RESOURCES) {
    const c = bag[r] ?? 0;
    if (c > bestCount) {
      bestCount = c;
      best = r;
    }
  }
  return bestCount > 0 ? best : fallback;
}

function scarcestResource(bag: Record<ResourceType, number>, exclude?: ResourceType): ResourceType {
  let best: ResourceType = exclude === 'ore' ? 'wheat' : 'ore';
  let bestCount = Infinity;
  for (const r of RESOURCES) {
    if (r === exclude) continue;
    const c = bag[r] ?? 0;
    if (c < bestCount) {
      bestCount = c;
      best = r;
    }
  }
  return best;
}

function renderHUD(): void {
  if (!engine) return;
  const s = engine.state;
  const scene = $('scene');
  const human = isHumanTurn();
  const activeId = activePlayerId();
  const stealing = s.phase === 'robber' && s.stealCandidates.length > 0 && human;
  const tradeOffer = s.pendingTradeOffer && s.pendingTradeOffer.to === 0 ? s.pendingTradeOffer : null;

  $('scene').classList.toggle('robber-steal', stealing);
  app.setBoardInteraction(!stealing);

  if (stealing && mode !== 'idle') exitMode();

  positionToastStack(scene, activeId);
  emitNewLogToasts();
  renderStealButtons();

  const hints: Record<GameState['phase'], string> = {
    setup: s.pendingSetupVertex !== null
      ? 'Schließe eine Straße an deine neue Siedlung an.'
      : 'Setze eine Siedlung und eine Straße.',
    roll: 'Würfle, um Ressourcen zu erhalten.',
    discard: 'Wähle Rohstoffe zum Abgeben (mehr als 7 Karten).',
    main: 'Bauen, handeln oder Karten spielen – dann Zug beenden.',
    robber: s.stealCandidates.length > 0
      ? 'Wähle einen Gegner zum Klauen.'
      : 'Verschiebe den Räuber auf ein anderes Landfeld.',
    gameOver: 'Das Spiel ist vorbei.',
  };

  // Placement-mode messages keep priority; otherwise show phase hint for the human
  if (mode === 'idle') {
    if (tradeOffer) {
      info.textContent = `${s.players[tradeOffer.from].name} möchte mit dir handeln.`;
    } else if (wildcardOffer) {
      info.textContent = `${s.players[wildcardOffer.partner].name} macht dir ein Gegenangebot.`;
    } else if (!human && s.phase !== 'gameOver') {
      const bot = s.players[activeId];
      info.textContent = `🤖 ${bot?.name ?? 'Bot'} ist am Zug …`;
      info.style.color = bot?.color ?? '';
    } else {
      info.style.color = '';
      info.textContent = human ? hints[s.phase] : '';
    }
  }

  const box = $('actions');
  box.innerHTML = '';
  const addGroup = (stack = false): HTMLElement => {
    const g = document.createElement('div');
    g.className = stack ? 'act-group stack' : 'act-group';
    box.appendChild(g);
    return g;
  };
  const addBtn = (
    parent: HTMLElement,
    title: string,
    fn: () => void,
    opts: { cls?: string; disabled?: boolean; cost?: string; cta?: boolean; note?: string } = {},
  ) => {
    const b = document.createElement('button');
    b.className = `${opts.cta ? 'act-cta' : 'act-btn'} ${opts.cls ?? ''}`.trim();
    b.disabled = !!opts.disabled;
    b.setAttribute('aria-label', opts.note ? `${title}. ${opts.note}` : title);
    b.innerHTML = opts.cta
      ? title
      : `<span class="act-title">${title}</span>${opts.cost ? `<span class="act-cost">${opts.cost}</span>` : ''}${opts.note ? `<span class="act-note">${opts.note}</span>` : ''}`;
    b.addEventListener('click', () => {
      audio.play('click');
      tryAction(fn);
    });
    parent.appendChild(b);
    return b;
  };
  const addUndoBtn = (parent: HTMLElement): void => {
    if (!undoSnap || parent.querySelector('[data-undo]')) return;
    const button = addBtn(parent, '↶ Rückgängig', performUndo, { cta: true });
    button.dataset.undo = '1';
  };

  if (s.phase === 'gameOver' || s.winner !== null) {
    const w = s.players[s.winner!];
    const banner = $('banner');
    const wasHidden = banner.style.display !== 'block';
    banner.style.display = 'block';
    banner.innerHTML = `🏆 ${w.name} gewinnt!<br><small>${engine.totalVP(w.id)} Siegpunkte</small><br>`;
    const row = document.createElement('div');
    row.className = 'banner-actions';
    const stats = document.createElement('button');
    stats.textContent = '📊 Statistik';
    stats.addEventListener('click', () => {
      audio.play('click');
      openGameOverStats();
    });
    const again = document.createElement('button');
    again.textContent = '🎮 Neues Spiel';
    again.className = 'primary';
    again.addEventListener('click', showStartScreen);
    row.append(stats, again);
    banner.appendChild(row);
    if (wasHidden) {
      audio.play('win');
      // Let the win banner land before the statistics slide in
      window.setTimeout(() => {
        if (engine?.state.winner !== null) openGameOverStats();
      }, 1400);
    }
  } else {
    $('banner').style.display = 'none';
  }

  if (!human && mode === 'idle' && !tradeOffer && !wildcardOffer) {
    // Bot turn: no action bar
  } else if (tradeOffer) {
    const offerBox = document.createElement('div');
    offerBox.className = 'act-sheet discard-sheet';
    offerBox.appendChild(createTradeHand(s.players[0].resources, tradeOffer.receive, tradeOffer.receive));
    offerBox.insertAdjacentHTML(
      'beforeend',
      `<div class="discard-title"><strong>${s.players[tradeOffer.from].name}</strong> bietet dir einen Handel</div>` +
      `<div class="discard-title">Du erhältst ${formatTradeIcons(tradeOffer.give)}</div>` +
      `<div class="discard-title">Du gibst ${formatTradeIcons(tradeOffer.receive)}</div>`,
    );
    box.appendChild(offerBox);
    const offerBtns = addGroup(true);
    addBtn(offerBtns, 'Annehmen', () => {
      engine!.resolvePendingTrade(true);
      audio.play('trade');
      afterStateChange();
    }, { cls: 'primary', cta: true });
    addBtn(offerBtns, 'Ablehnen', () => {
      engine!.resolvePendingTrade(false);
      afterStateChange();
    }, { cta: true });
  } else if (wildcardOffer) {
    const name = s.players[wildcardOffer.partner].name;
    const offerBox = document.createElement('div');
    offerBox.className = 'act-sheet discard-sheet';
    offerBox.appendChild(createTradeHand(s.players[0].resources, wildcardOffer.give, wildcardOffer.give));
    offerBox.insertAdjacentHTML(
      'beforeend',
      `<div class="discard-title"><strong>${name}</strong> macht ein Gegenangebot</div>` +
      `<div class="discard-title">Du erhältst ${formatTradeIcons(wildcardOffer.receive)}</div>` +
      `<div class="discard-title">Du gibst ${formatTradeIcons(wildcardOffer.give)}</div>`,
    );
    box.appendChild(offerBox);
    const offerBtns = addGroup(true);
    addBtn(offerBtns, 'Annehmen', () => {
      const offer = wildcardOffer;
      if (!offer || !engine) return;
      clearUndo();
      engine.tradePlayers(s.current, offer.partner, offer.give, offer.receive);
      wildcardOffer = null;
      audio.play('trade');
      afterStateChange();
    }, { cls: 'primary', cta: true });
    addBtn(offerBtns, 'Ablehnen', () => {
      wildcardOffer = null;
      pushToast('Angebot abgelehnt');
      renderHUD();
    }, { cta: true });
  } else if (stealing) {
    /* Auswahl nur über die Avatar-Buttons */
  } else if (mode !== 'idle') {
    const placement = addGroup(true);
    addBtn(placement, 'Abbrechen', () => { exitMode(); renderHUD(); }, { cta: true });
    addUndoBtn(placement);
  } else if (s.phase === 'setup' && isHumanTurn()) {
    if (s.pendingSetupVertex !== null) {
      addBtn(addGroup(true), '🛣️ Straße platzieren', enterRoadPlacement, { cls: 'primary', cta: true });
    } else {
      addBtn(addGroup(true), '🏠 Siedlung platzieren', enterSettlementPlacement, { cls: 'primary', cta: true });
    }
  } else if (s.phase === 'roll') {
    const pid = s.current;
    addBtn(addGroup(true), '🎲 Würfeln', () => {
      tryAction(() => {
        exitMode();
        cancelDiceWait(false);
        clearUndo();
        engine!.roll();
        audio.play('roll');
        const dice = engine!.state.dice;
        if (dice) app.view.rollDice(dice[0], dice[1]);
        holdResourcesUntilProductionAnim(engine!);
        afterStateChange();
        afterDiceSettled(() => {
          spawnProductionAnimation();
          if (engine?.state.phase === 'robber') enterRobberMode();
        });
      });
    }, { cls: 'primary', cta: true });
    if (s.freeRoads > 0) {
      addBtn(addGroup(true), `🛣️ Kostenlose Straße (${s.freeRoads})`, enterRoadPlacement, { cls: 'primary', cta: true });
    }
    if (!s.playedDevThisTurn) {
      const playable = new Set(s.players[pid].devCards);
      const dev = addGroup();
      if (playable.has('knight')) addBtn(dev, '⚔️ Ritter', () => playDevCard('knight'), { cls: 'danger' });
      if (playable.has('roadBuilding')) addBtn(dev, '🛠️ Straßenbau', () => playDevCard('roadBuilding'));
      if (playable.has('yearOfPlenty')) addBtn(dev, '✨ Erfindung', () => playDevCard('yearOfPlenty'));
      if (playable.has('monopoly')) addBtn(dev, '💰 Monopol', () => playDevCard('monopoly'));
      if (!dev.childElementCount) dev.remove();
    }
  } else if (s.phase === 'main') {
    const pid = s.current;
    const dock = document.createElement('div');
    dock.className = 'act-dock';
    const addDock = (
      ico: string,
      lab: string,
      tab: SheetTab | null,
      opts: { cls?: string; badge?: number | null; action?: () => void } = {},
    ) => {
      const b = document.createElement('button');
      b.className = 'dock-btn' + (sheetTab === tab ? ' open' : '') + (opts.cls ? ` ${opts.cls}` : '');
      b.innerHTML =
        `<span class="dock-ico">${ico}</span><span class="dock-lab">${lab}</span>` +
        (opts.badge ? `<span class="dock-badge">${opts.badge}</span>` : '');
      b.addEventListener('click', () =>
        tryAction(() => {
          audio.play('click');
          if (opts.action) opts.action();
          else {
            const next = sheetTab === tab ? '' : (tab ?? '');
            if (next === 'trade' && engine) {
              const bag = engine.state.players[pid].resources;
              tradeGiveRes = mostAbundantResource(bag, tradeGiveRes);
              if (tradeRecvRes === tradeGiveRes) {
                tradeRecvRes = scarcestResource(bag, tradeGiveRes);
              }
            }
            sheetTab = next;
            renderHUD();
          }
        })
      );
      dock.appendChild(b);
    };
    addDock('🏗️', 'Bauen', 'build');
    addDock('🏦', 'Bank', 'bank');
    addDock('🤝', 'Spieler', 'trade');
    addDock('🃏', 'Karten', 'cards', { badge: s.players[pid].devCards.length || null });
    addDock('➡️', 'Zugende', null, {
      cls: 'primary',
      action: () => {
        sheetTab = '';
        cancelDiceWait(true);
        clearUndo();
        engine!.endTurn();
        afterStateChange();
      },
    });
    box.appendChild(dock);

    const sheet = document.createElement('div');
    sheet.className = 'act-sheet';
    const sheetTitles: Record<Exclude<SheetTab, ''>, string> = {
      build: '🏗️ Bauwerk wählen',
      bank: '🏦 Mit Bank oder Hafen tauschen',
      trade: '🤝 Mit Mitspielern handeln',
      cards: '🃏 Entwicklungskarten',
    };
    if (sheetTab) {
      const head = document.createElement('div');
      head.className = 'sheet-head';
      const title = document.createElement('span');
      title.className = 'sheet-title';
      title.textContent = sheetTitles[sheetTab];
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'sheet-close';
      close.textContent = '✕';
      close.setAttribute('aria-label', 'Bereich schließen');
      close.addEventListener('click', () => {
        audio.play('click');
        sheetTab = '';
        renderHUD();
      });
      head.append(title, close);
      sheet.appendChild(head);
    }
    if (sheetTab === 'build') {
      const build = document.createElement('div');
      build.className = 'act-group';
      const roadCost = { wood: 1, brick: 1 } as const;
      const settlementCost = { wood: 1, brick: 1, sheep: 1, wheat: 1 } as const;
      const cityCost = { ore: 3, wheat: 2 } as const;
      const roadFree = s.freeRoads > 0;
      addBtn(build, '🛣️ Straße', enterRoadPlacement, {
        cost: roadFree ? 'kostenlos' : costHtml(roadCost),
        disabled: roadFree ? s.players[pid].roadsLeft <= 0 || engine.validRoadSpots(pid).length === 0 : !canBuild(pid, roadCost, engine.validRoadSpots(pid).length, s.players[pid].roadsLeft),
        note: blockReason(pid, roadFree ? {} : roadCost, engine.validRoadSpots(pid).length, s.players[pid].roadsLeft, 'Straßen'),
      });
      addBtn(build, '🏠 Siedlung', enterSettlementPlacement, {
        cost: costHtml(settlementCost),
        disabled: !canBuild(pid, settlementCost, engine.validSettlementSpots(pid).length, s.players[pid].settlementsLeft),
        note: blockReason(pid, settlementCost, engine.validSettlementSpots(pid).length, s.players[pid].settlementsLeft, 'Siedlungen'),
      });
      addBtn(build, '🏙️ Stadt', enterCityPlacement, {
        cost: costHtml(cityCost),
        disabled: !canBuild(
          pid,
          cityCost,
          Object.keys(s.vertexBuildings).filter((v) => engine!.canUpgradeCity(v, pid)).length,
          s.players[pid].citiesLeft,
        ),
        note: blockReason(
          pid,
          cityCost,
          Object.keys(s.vertexBuildings).filter((v) => engine!.canUpgradeCity(v, pid)).length,
          s.players[pid].citiesLeft,
          'Städte',
        ),
      });
      addUndoBtn(build);
      sheet.appendChild(build);
      box.appendChild(sheet);
    } else if (sheetTab === 'bank') {
      const bag = s.players[pid].resources;
      const trade = document.createElement('div');
      trade.className = 'act-trade';
      const giveWrap = document.createElement('div');
      const getWrap = document.createElement('div');
      giveWrap.innerHTML = '<label>Gib ab</label>';
      getWrap.innerHTML = '<label>Erhalte</label>';
      const give = document.createElement('select');
      const get = document.createElement('select');
      for (const r of Object.keys(RES_LABEL) as ResourceType[]) {
        give.add(new Option(resourceChoiceLabel(r, bag[r]), r));
        get.add(new Option(resourceChoiceLabel(r), r));
      }
      const bestGive = mostAbundantResource(bag, 'wood');
      give.value = bestGive;
      get.value = scarcestResource(bag, bestGive);
      giveWrap.appendChild(give);
      getWrap.appendChild(get);
      const arrow = document.createElement('div');
      arrow.className = 'act-trade-arrow';
      arrow.textContent = '→';
      const tradeBtn = document.createElement('button');
      tradeBtn.id = 'trade-btn';
      const hand = createTradeHand(bag, give.value as ResourceType);
      const updateTrade = () => {
        const g = give.value as ResourceType;
        const ratio = engine!.bestBankRatio(pid, g);
        tradeBtn.textContent = `🏦 ${ratio}× ${RES_ICON[g]}  →  1× ${RES_ICON[get.value as ResourceType]}`;
        tradeBtn.disabled = bag[g] < ratio || g === get.value;
        highlightTradeHand(hand, g, { [g]: ratio });
      };
      give.addEventListener('change', updateTrade);
      get.addEventListener('change', updateTrade);
      tradeBtn.addEventListener('click', () =>
        tryAction(() => {
          clearUndo();
          engine!.tradeBank(pid, give.value as ResourceType, get.value as ResourceType);
          audio.play('trade');
          afterStateChange();
        })
      );
      trade.append(giveWrap, arrow, getWrap, tradeBtn);
      sheet.append(hand, trade);
      box.appendChild(sheet);
      updateTrade();
    } else if (sheetTab === 'trade') {
      const bag = s.players[pid].resources;
      const trade = document.createElement('div');
      trade.className = 'act-trade player-trade';
      const partnerWrap = document.createElement('div');
      partnerWrap.className = 'player-trade-partner';
      partnerWrap.innerHTML = '<label>Mit wem?</label>';
      const partnerSel = document.createElement('select');
      for (const pl of s.players) {
        if (pl.id === pid) continue;
        partnerSel.add(new Option(pl.name, String(pl.id)));
      }
      partnerSel.value = String(tradePartner);
      partnerSel.addEventListener('change', () => {
        tradePartner = Number(partnerSel.value);
      });
      partnerWrap.appendChild(partnerSel);

      const giveWrap = document.createElement('div');
      const getWrap = document.createElement('div');
      giveWrap.innerHTML = '<label>Du gibst</label>';
      getWrap.innerHTML = '<label>Du erhältst</label>';
      const giveRes = document.createElement('select');
      const getRes = document.createElement('select');
      for (const r of RESOURCES) {
        giveRes.add(new Option(resourceChoiceLabel(r, bag[r]), r));
        getRes.add(new Option(resourceChoiceLabel(r), r));
      }
      giveRes.value = tradeGiveRes;
      getRes.value = tradeRecvRes;
      const giveAmt = document.createElement('input');
      giveAmt.type = 'number';
      giveAmt.min = '1';
      giveAmt.max = '9';
      giveAmt.value = String(tradeGiveAmt);
      const getAmt = document.createElement('input');
      getAmt.type = 'number';
      getAmt.min = '1';
      getAmt.max = '9';
      getAmt.value = String(tradeRecvAmt);
      giveWrap.append(giveRes, giveAmt);
      getWrap.append(getRes, getAmt);
      const arrow = document.createElement('div');
      arrow.className = 'act-trade-arrow';
      arrow.textContent = '↔';
      const tradeBtn = document.createElement('button');
      tradeBtn.id = 'player-trade-btn';
      tradeBtn.textContent = '🤝 Handel vorschlagen';
      const hand = createTradeHand(bag, tradeGiveRes, { [tradeGiveRes]: tradeGiveAmt });
      const syncGiveHand = () => {
        const g = giveRes.value as ResourceType;
        const amt = Math.max(1, Math.min(9, Number(giveAmt.value) || 1));
        highlightTradeHand(hand, g, { [g]: amt });
      };
      giveRes.addEventListener('change', syncGiveHand);
      giveAmt.addEventListener('input', syncGiveHand);
      tradeBtn.addEventListener('click', () => {
        tradeGiveRes = giveRes.value as ResourceType;
        tradeGiveAmt = Math.max(1, Math.min(9, Number(giveAmt.value) || 1));
        tradeRecvRes = getRes.value as ResourceType;
        tradeRecvAmt = Math.max(1, Math.min(9, Number(getAmt.value) || 1));
        proposePlayerTrade(pid);
      });
      const split = document.createElement('div');
      split.className = 'trade-split';
      split.textContent = 'oder Wildcard';
      const wildHint = document.createElement('p');
      wildHint.className = 'trade-hint';
      wildHint.textContent = 'Sag nur, was du brauchst – der Gegner nennt den Preis.';
      const wildWrap = document.createElement('div');
      wildWrap.className = 'wildcard-box';
      const needWrap = document.createElement('div');
      needWrap.innerHTML = '<label>Ich brauche</label>';
      const needRes = document.createElement('select');
      for (const r of RESOURCES) {
        needRes.add(new Option(resourceChoiceLabel(r), r));
      }
      needRes.value = wildcardWantRes;
      const needAmt = document.createElement('input');
      needAmt.type = 'number';
      needAmt.min = '1';
      needAmt.max = '9';
      needAmt.value = String(wildcardWantAmt);
      needWrap.append(needRes, needAmt);
      const wildBtn = document.createElement('button');
      wildBtn.id = 'wildcard-btn';
      wildBtn.textContent = '🎴 Gegenangebot einholen';
      wildBtn.addEventListener('click', () => {
        wildcardWantRes = needRes.value as ResourceType;
        wildcardWantAmt = Math.max(1, Math.min(9, Number(needAmt.value) || 1));
        tradePartner = Number(partnerSel.value);
        requestWildcardTrade(pid);
      });
      wildWrap.append(needWrap, wildBtn);
      trade.append(partnerWrap, giveWrap, arrow, getWrap, tradeBtn, split, wildHint, wildWrap);
      sheet.append(hand, trade);
      box.appendChild(sheet);
    } else if (sheetTab === 'cards') {
      const hand = document.createElement('div');
      hand.className = 'hand-cards';
      const ready = countCards(s.players[pid].devCards);
      const fresh = countCards(s.players[pid].newDevCards);
      let any = false;
      for (const type of DEV_CARD_ORDER) {
        const nReady = ready[type];
        const nFresh = fresh[type];
        if (nReady + nFresh === 0) continue;
        any = true;
        const row = document.createElement('div');
        row.className = `hand-card hand-card-${type}`;
        const playable = type !== 'victoryPoint' && nReady > 0 && !s.playedDevThisTurn;
        const meta =
          type === 'victoryPoint'
            ? 'zählt sofort'
            : nFresh && !nReady
              ? 'ab nächstem Zug'
              : nFresh
                ? `${nReady} bereit · ${nFresh} neu`
                : playable
                  ? '▶ ausspielen'
                  : 'bereit';
        row.innerHTML = `<span class="hand-card-face">${devCardHTML(type, { cls: 'mini' })}<span class="hand-card-count">×${nReady + nFresh}</span></span><strong class="hand-card-name">${DEV_CARD_INFO[type].name}</strong><span class="hand-card-meta">${meta}</span>`;
        if (playable) {
          row.classList.add('playable');
          row.tabIndex = 0;
          row.setAttribute('role', 'button');
          row.setAttribute('aria-label', `${DEV_CARD_INFO[type].name} ausspielen`);
          row.addEventListener('click', () => {
            audio.play('click');
            tryAction(() => playDevCard(type));
          });
          row.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              row.click();
            }
          });
        }
        hand.appendChild(row);
      }
      if (!any) {
        const empty = document.createElement('div');
        empty.className = 'hand-card empty';
        empty.textContent = 'Noch keine Entwicklungskarten';
        hand.appendChild(empty);
      }
      const overview = document.createElement('button');
      overview.type = 'button';
      overview.textContent = '🏆 Punkte & Karten';
      overview.addEventListener('click', () => {
        audio.play('click');
        openPlayerStatus();
      });
      hand.appendChild(overview);
      sheet.appendChild(hand);
      const cards = document.createElement('div');
      cards.className = 'act-group stack';
      addBtn(cards, '🃏 Karte kaufen', () => tryAction(() => {
        clearUndo();
        engine!.buyDevCard();
        audio.play('card');
        afterStateChange();
      }), {
        cost: costHtml({ sheep: 1, wheat: 1, ore: 1 }),
        disabled: !canAfford(pid, { sheep: 1, wheat: 1, ore: 1 }) || engine.remainingDevCards() <= 0,
        note: engine.remainingDevCards() <= 0
          ? 'keine Karten mehr übrig'
          : blockReason(pid, { sheep: 1, wheat: 1, ore: 1 }, 1, 1, 'Karten'),
      });
      // Playable cards are played by tapping them in the hand above
      sheet.appendChild(cards);
      box.appendChild(sheet);
    }
  } else if (s.phase === 'discard') {
    const head = s.discardQueue[0];
    if (head && head.player === 0) {
      const need = head.count;
      const picked = discardSelectionTotal();
      const sheet = document.createElement('div');
      sheet.className = 'act-sheet discard-sheet';
      sheet.innerHTML = `<div class="discard-title">Halbe Hand abgeben: <strong>${picked}/${need}</strong></div>`;
      const grid = document.createElement('div');
      grid.className = 'discard-grid';
      for (const res of RESOURCES) {
        const owned = s.players[0].resources[res];
        const row = document.createElement('div');
        row.className = 'discard-row';
        const label = document.createElement('span');
        label.className = 'discard-label';
        label.textContent = `${RES_ICON[res]} ${RES_LABEL[res]} (${owned})`;
        const minus = document.createElement('button');
        minus.type = 'button';
        minus.textContent = '−';
        minus.disabled = discardSelection[res] <= 0;
        minus.addEventListener('click', () => {
          if (discardSelection[res] > 0) {
            discardSelection[res]--;
            audio.play('click');
            renderHUD();
          }
        });
        const count = document.createElement('span');
        count.className = 'discard-count';
        count.textContent = String(discardSelection[res]);
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.textContent = '+';
        plus.disabled =
          discardSelection[res] >= owned || discardSelectionTotal() >= need;
        plus.addEventListener('click', () => {
          if (discardSelection[res] < owned && discardSelectionTotal() < need) {
            discardSelection[res]++;
            audio.play('click');
            renderHUD();
          }
        });
        row.append(label, minus, count, plus);
        grid.appendChild(row);
      }
      sheet.appendChild(grid);
      const confirm = document.createElement('button');
      confirm.className = 'act-cta primary';
      confirm.textContent = `Abgeben (${picked}/${need})`;
      confirm.disabled = picked !== need;
      confirm.addEventListener('click', () => {
        tryAction(() => {
          const amounts: Partial<Record<ResourceType, number>> = {};
          for (const r of RESOURCES) {
            if (discardSelection[r] > 0) amounts[r] = discardSelection[r];
          }
          engine!.discardResources(0, amounts);
          resetDiscardSelection();
          audio.play('trade');
          afterStateChange();
          if (engine?.state.phase === 'robber' && engine.state.current === 0) enterRobberMode();
        });
      });
      sheet.appendChild(confirm);
      box.appendChild(sheet);
    }
  } else if (s.phase === 'robber') {
    addBtn(addGroup(true), 'Räuber verschieben', enterRobberMode, { cls: 'danger', cta: true });
  }

  if (undoSnap && !box.querySelector('[data-undo]')) addUndoBtn(addGroup(true));

  if (s.phase !== 'gameOver') $('banner').style.display = 'none';
  syncDiceBadge();

  if (!isHumanTurn()) return;

  // Keep placement markers in sync with the active mode (idempotent rebuild)
  if (mode === 'robber' && s.phase === 'robber' && s.stealCandidates.length === 0) enterRobberMode();
  else if (mode === 'settlement' && s.phase === 'setup') {
    if (s.pendingSetupVertex !== null) enterRoadPlacement();
    else enterSettlementPlacement();
  } else if (mode === 'settlement' && s.phase === 'main') enterSettlementPlacement();
  else if (mode === 'city' && s.phase === 'main') enterCityPlacement();
  else if (mode === 'road' && (s.phase === 'setup' || s.phase === 'main')) enterRoadPlacement();
}

/** Shared resource fly animation (production, trade, …) */
function flyResourceIcons(opts: {
  scene: HTMLElement;
  icon: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  count: number;
  timing: FlyAnimTiming;
  startIndex?: number;
  onLeave?: () => void;
  onArrive?: () => void;
  onComplete?: () => void;
}): number {
  const { scene, icon, from, to, count, timing, onLeave, onArrive, onComplete } = opts;
  const { staggerMs, durationMs, fadeMs, arriveAt } = timing;
  let iconIndex = opts.startIndex ?? 0;
  let finished = 0;
  const easing = 'cubic-bezier(0.28, 0.82, 0.32, 1)';
  for (let n = 0; n < count; n++) {
    const delay = iconIndex * staggerMs;
    iconIndex += 1;
    const spread = (n - (count - 1) / 2) * 24;
    const el = document.createElement('div');
    el.className = 'res-fly';
    el.textContent = icon;
    el.style.left = `${from.x + spread}px`;
    el.style.top = `${from.y}px`;
    scene.appendChild(el);

    const dx = to.x - (from.x + spread);
    const dy = to.y - from.y;
    const fadeStart = Math.max(0, durationMs - fadeMs);
    const arriveMs = Math.round(durationMs * arriveAt);

    window.setTimeout(() => onLeave?.(), delay);

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        el.style.transition =
          `transform ${durationMs}ms ${easing} ${delay}ms, ` +
          `opacity ${fadeMs}ms ease ${fadeStart + delay}ms`;
        el.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.82)`;
        el.style.opacity = '0';
      });
    });

    window.setTimeout(() => onArrive?.(), delay + arriveMs);
    window.setTimeout(() => {
      el.remove();
      finished += 1;
      if (finished >= count) onComplete?.();
    }, durationMs + delay + 30);
  }
  return iconIndex;
}

function afterDiceSettled(fn: () => void): void {
  if (diceWaitTimer !== null) clearTimeout(diceWaitTimer);
  diceWaitActive = true;
  diceWaitTimer = window.setTimeout(() => {
    diceWaitTimer = null;
    diceWaitActive = false;
    fn();
  }, DICE_SETTLE_MS);
}

function cancelDiceWait(settleAvatars: boolean): void {
  if (diceWaitTimer !== null) {
    clearTimeout(diceWaitTimer);
    diceWaitTimer = null;
  }
  diceWaitActive = false;
  if (settleAvatars && engine) releaseAvatarResourceHold(engine);
}

let diceWaitTimer: ReturnType<typeof setTimeout> | null = null;
let diceWaitActive = false;

function bankScreenPos(scene: HTMLElement): { x: number; y: number } {
  return { x: scene.clientWidth / 2, y: scene.clientHeight / 2 };
}

/** Resource icons fly from producing hexes to the receiving player's avatar */
function spawnProductionAnimation(): void {
  if (!engine) return;
  const scene = $('scene');
  let iconIndex = 0;
  const held = takeProductionHold();
  const items = held.length ? held : engine.state.lastProduction.slice();
  engine.state.lastProduction = [];
  const epoch = resourceAnimEpoch();

  const dice = engine.state.dice;
  if (dice) {
    const sum = dice[0] + dice[1];
    if (sum !== 7) {
      const blocked = engine.state.board.hexes[engine.state.robberHex];
      if (blocked?.numberToken === sum) {
        const pos = hexToPixel(blocked.coord);
        app.view.spawnRobberBlock(pos.x, pos.y);
      }
    }
  }

  const releaseHold = () => {
    if (epoch !== resourceAnimEpoch()) return;
    endAvatarResourceAnim();
    if (engine && !isAvatarResourceAnimActive()) syncAvatarResources(engine);
  };

  if (!items.length) {
    releaseHold();
    return;
  }

  const flights: Array<{
    player: number;
    resource: (typeof items)[0]['resource'];
    amount: number;
    from: { x: number; y: number };
    to: { x: number; y: number };
  }> = [];
  for (const p of items) {
    const to = avatarCenter(scene, p.player);
    if (!to) continue;
    const [q, r] = p.hex.split(',').map(Number);
    const pos = hexToPixel({ q, r });
    flights.push({
      player: p.player,
      resource: p.resource,
      amount: p.amount,
      from: app.worldToScreen(pos.x, pos.y),
      to,
    });
  }
  if (!flights.length) {
    releaseHold();
    return;
  }

  const totalIcons = flights.reduce((sum, f) => sum + f.amount, 0);
  const timing = productionFlyTiming(totalIcons);

  let remaining = flights.length;
  for (const f of flights) {
    iconIndex = flyResourceIcons({
      scene,
      icon: RES_ICON[f.resource],
      from: f.from,
      to: f.to,
      count: f.amount,
      timing,
      startIndex: iconIndex,
      onComplete: () => {
        remaining -= 1;
        if (remaining > 0 || epoch !== resourceAnimEpoch()) return;
        endAvatarResourceAnim();
        if (engine && !isAvatarResourceAnimActive()) syncAvatarResources(engine);
      },
    });
  }
}

/** Resources fly between two player avatars after a player trade */
function spawnPlayerTradeAnimation(): void {
  if (!engine) return;
  const trade = engine.state.lastPlayerTrade;
  if (!trade) return;
  engine.state.lastPlayerTrade = null;

  const scene = $('scene');
  const fromPos = avatarCenter(scene, trade.from);
  const toPos = avatarCenter(scene, trade.to);
  if (!fromPos || !toPos) return;

  beginAvatarResourceAnim();
  const timing = tradeFlyTiming();
  // Rewind avatar counters to pre-trade values, then step with flying icons
  for (const r of RESOURCES) {
    const g = trade.give[r] ?? 0;
    const rc = trade.receive[r] ?? 0;
    if (g > 0) {
      bumpAvatarResource(trade.from, r, g);
      bumpAvatarResource(trade.to, r, -g);
    }
    if (rc > 0) {
      bumpAvatarResource(trade.to, r, rc);
      bumpAvatarResource(trade.from, r, -rc);
    }
  }

  let batches = 0;
  const done = () => {
    batches -= 1;
    if (batches <= 0) {
      endAvatarResourceAnim();
      if (engine) syncAvatarResources(engine);
    }
  };

  for (const r of RESOURCES) {
    const g = trade.give[r] ?? 0;
    if (g > 0) {
      batches += 1;
      flyResourceIcons({
        scene,
        icon: RES_ICON[r],
        from: fromPos,
        to: toPos,
        count: g,
        timing,
        onLeave: () => bumpAvatarResource(trade.from, r, -1),
        onArrive: () => {
          bumpAvatarResource(trade.to, r, 1);
          avatarPulse(trade.to);
        },
        onComplete: done,
      });
    }
    const rc = trade.receive[r] ?? 0;
    if (rc > 0) {
      batches += 1;
      flyResourceIcons({
        scene,
        icon: RES_ICON[r],
        from: toPos,
        to: fromPos,
        count: rc,
        timing,
        onLeave: () => bumpAvatarResource(trade.to, r, -1),
        onArrive: () => {
          bumpAvatarResource(trade.from, r, 1);
          avatarPulse(trade.from);
        },
        onComplete: done,
      });
    }
  }
  if (batches === 0) endAvatarResourceAnim();
}

/** Give icons fly avatar→bank, receive icon flies bank→avatar */
function spawnTradeAnimation(): void {
  if (!engine) return;
  const trade = engine.state.lastTrade;
  if (!trade) return;
  engine.state.lastTrade = null;

  const scene = $('scene');
  const avatar = avatarCenter(scene, trade.player);
  if (!avatar) return;
  const bank = bankScreenPos(scene);

  beginAvatarResourceAnim();
  // Show pre-trade counts, then leave/arrive step the counters
  bumpAvatarResource(trade.player, trade.give, trade.ratio);
  bumpAvatarResource(trade.player, trade.receive, -1);

  const bankMarker = document.createElement('div');
  bankMarker.className = 'res-fly bank-marker';
  bankMarker.textContent = '🏦';
  bankMarker.style.left = `${bank.x}px`;
  bankMarker.style.top = `${bank.y}px`;
  bankMarker.style.transition = 'opacity 0.4s ease 1.4s';
  scene.appendChild(bankMarker);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      bankMarker.style.opacity = '0';
    });
  });
  window.setTimeout(() => bankMarker.remove(), 2000);

  let batches = 2;
  const done = () => {
    batches -= 1;
    if (batches <= 0) {
      endAvatarResourceAnim();
      if (engine) syncAvatarResources(engine);
    }
  };

  const tradeTiming = tradeFlyTiming();

  flyResourceIcons({
    scene,
    icon: RES_ICON[trade.give],
    from: avatar,
    to: bank,
    count: trade.ratio,
    timing: tradeTiming,
    onLeave: () => bumpAvatarResource(trade.player, trade.give, -1),
    onComplete: done,
  });
  flyResourceIcons({
    scene,
    icon: RES_ICON[trade.receive],
    from: bank,
    to: avatar,
    count: 1,
    timing: tradeTiming,
    startIndex: Math.max(2, trade.ratio),
    onArrive: () => {
      bumpAvatarResource(trade.player, trade.receive, 1);
      avatarPulse(trade.player);
    },
    onComplete: done,
  });
}

/** Monopoly: resources fly from every other player to the one who played the card */
function spawnMonopolyAnimation(): void {
  if (!engine) return;
  const mono = engine.state.lastMonopoly;
  if (!mono) return;
  engine.state.lastMonopoly = null;
  const transfers = mono.from.filter((entry) => entry.count > 0);
  if (!transfers.length) return;

  const scene = $('scene');
  const to = avatarCenter(scene, mono.player);
  if (!to) return;

  beginAvatarResourceAnim();
  for (const entry of transfers) {
    bumpAvatarResource(entry.player, mono.resource, entry.count);
    bumpAvatarResource(mono.player, mono.resource, -entry.count);
  }

  let batches = 0;
  const done = () => {
    batches -= 1;
    if (batches <= 0) {
      endAvatarResourceAnim();
      if (engine) syncAvatarResources(engine);
    }
  };

  const timing = stealFlyTiming();
  for (const entry of transfers) {
    const from = avatarCenter(scene, entry.player);
    if (!from) continue;
    batches += 1;
    flyResourceIcons({
      scene,
      icon: RES_ICON[mono.resource],
      from,
      to,
      count: entry.count,
      timing,
      onLeave: () => bumpAvatarResource(entry.player, mono.resource, -1),
      onArrive: () => {
        bumpAvatarResource(mono.player, mono.resource, 1);
        avatarPulse(mono.player);
      },
      onComplete: done,
    });
  }
  if (batches === 0) {
    endAvatarResourceAnim();
    syncAvatarResources(engine);
  }
}

/** Stolen resource flies from victim avatar to thief avatar */
function spawnStealAnimation(): void {
  if (!engine) return;
  const steal = engine.state.lastSteal;
  if (!steal) return;
  engine.state.lastSteal = null;

  const scene = $('scene');
  const from = avatarCenter(scene, steal.victim);
  const to = avatarCenter(scene, steal.thief);
  if (!from || !to) return;

  beginAvatarResourceAnim();
  bumpAvatarResource(steal.victim, steal.resource, 1);
  bumpAvatarResource(steal.thief, steal.resource, -1);

  const timing = stealFlyTiming();

  flyResourceIcons({
    scene,
    icon: RES_ICON[steal.resource],
    from,
    to,
    count: 1,
    timing,
    onLeave: () => bumpAvatarResource(steal.victim, steal.resource, -1),
    onArrive: () => {
      bumpAvatarResource(steal.thief, steal.resource, 1);
      avatarPulse(steal.thief);
    },
    onComplete: () => {
      endAvatarResourceAnim();
      if (engine) syncAvatarResources(engine);
    },
  });
}

// ---------- bot scheduling ----------

let botTimer: ReturnType<typeof setTimeout> | null = null;

function clearBotTimer(): void {
  if (botTimer !== null) {
    clearTimeout(botTimer);
    botTimer = null;
  }
}

function scheduleBot(): void {
  clearBotTimer();
  if (!engine || engine.state.winner !== null) return;
  if (diceWaitActive) return;
  const s = engine.state;
  if (s.pendingTradeOffer) return;
  if (s.phase === 'setup') {
    if (engine.setupPlayer() !== 0)     botTimer = setTimeout(botSetupTick, botDelay());
  } else if (s.phase !== 'gameOver' && s.current !== 0 && s.phase !== 'discard') {
    botTimer = setTimeout(botTurnTick, botDelay());
  }
}

function botDelay(): number {
  const base = rushBot ? 40 : botPaceMs();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return Math.min(base, 80);
  return base;
}

function botSetupTick(): void {
  if (!engine || !engine.isSetupTurn() || engine.setupPlayer() === 0) return;
  botSetupPlace(engine, getBotDifficulty());
  afterStateChange();
  scheduleBot();
}

function botTurnTick(): void {
  if (!engine) return;
  const s = engine.state;
  if (s.winner !== null || s.current === 0 || s.pendingTradeOffer) return;
  const botPlayer = s.current;
  const devCardsBefore = s.players[botPlayer].devCards.slice();
  const diceBefore = s.dice?.join();
  const acted = botTurnStep(engine, getBotDifficulty(), { pauseHumanTrades: true });
  const playedCard = removedDevCard(devCardsBefore, engine.state.players[botPlayer].devCards);
  if (playedCard) {
    spawnCardFxAtPlayer(botPlayer);
    devCardFlash({
      type: 'front',
      kind: playedCard,
      cap: `${engine.state.players[botPlayer].name} spielt ${DEV_CARD_INFO[playedCard].name}`,
      dur: playedCard === 'monopoly' || playedCard === 'yearOfPlenty' ? 1500 : 1900,
    });
    audio.play('card');
  }
  const rolled = !!engine.state.dice && engine.state.dice.join() !== diceBefore;
  if (rolled) {
    cancelDiceWait(false);
    holdResourcesUntilProductionAnim(engine);
  }
  afterStateChange();
  if (rolled && engine.state.dice) {
    audio.play('roll');
    app.view.rollDice(engine.state.dice[0], engine.state.dice[1]);
    afterDiceSettled(() => {
      spawnProductionAnimation();
      if (engine?.state.phase === 'robber' && engine.state.current === 0) enterRobberMode();
      scheduleBot();
    });
    return;
  }
  if (!acted && engine.state.phase === 'main' && engine.state.current !== 0) {
    tryAction(() => engine!.endTurn());
    afterStateChange();
  }
  scheduleBot();
}

function afterStateChange(): void {
  if (!engine) return;
  if (engine.state.phase !== 'discard') resetDiscardSelection();
  // Auto-exit placement modes whenever phase or active player changes
  const sig = `${engine.state.phase}:${engine.isSetupTurn() ? engine.setupPlayer() : engine.state.current}`;
  if (mode !== 'idle' && sig !== lastModeSignature) {
    exitMode();
  }
  if (sig !== lastModeSignature) {
    sheetTab = '';
    wildcardOffer = null;
  }
  lastModeSignature = sig;
  app.view.syncGameObjects(
    engine.state.roadOwners,
    engine.state.vertexBuildings,
    engine.state.players.map((p) => p.color),
    engine.state.robberHex
  );
  updateAvatars(engine);
  renderHUD();
  spawnTradeAnimation();
  spawnPlayerTradeAnimation();
  spawnStealAnimation();
  spawnMonopolyAnimation();
  refreshDiceStatsIfOpen();
  refreshPlayerStatusIfOpen();
  flashBoughtCards();
  syncHumanSetupMode();
  syncDiceBadge();
  persistGame();
  if (engine.state.current === 0) rushBot = false;
  if (engine.state.winner !== null) void releaseWake();
  else void requestWake();
  scheduleBot();
}

function syncHumanSetupMode(): void {
  if (!engine || !engine.isSetupTurn() || !isHumanTurn()) return;
  if (engine.state.pendingSetupVertex !== null) {
    if (mode !== 'road') enterRoadPlacement();
  } else if (mode !== 'settlement') {
    enterSettlementPlacement();
  }
}

// ---------- start screen & game lifecycle ----------

const BOT_NAMES = ['Kai', 'Mira', 'Jonas', 'Lena', 'Theo', 'Nora', 'Erik', 'Svea'];

function startGame(playerName: string, totalPlayers: number, victoryPoints: number): void {
  cancelDiceWait(false);
  clearBotTimer();
  exitMode();
  sheetTab = '';
  seenLogCount = 0;
  clearToasts();
  $('steal-layer').innerHTML = '';
  tradePartner = 1;
  tradeGiveRes = 'wood';
  tradeGiveAmt = 1;
  tradeRecvRes = 'ore';
  tradeRecvAmt = 1;
  wildcardWantRes = 'ore';
  wildcardWantAmt = 1;
  wildcardOffer = null;
  const usedSeed = Math.floor(Math.random() * 1e9);
  currentBoard = generateBoard({ seed: usedSeed });
  app.loadBoard(currentBoard);
  const botPool = [...BOT_NAMES];
  let pick = usedSeed >>> 0;
  const configs = Array.from({ length: totalPlayers }, (_, i) => {
    if (i === 0) return { name: playerName };
    pick = (Math.imul(pick, 1664525) + 1013904223) >>> 0;
    const idx = pick % botPool.length;
    const name = botPool.splice(idx, 1)[0];
    return { name };
  });
  engine = new GameEngine(currentBoard, configs, usedSeed, {
    victoryPoints,
    calmFirstRound: getCalmFirstRound(),
  });
  applyDisplayColors(engine);
  clearUndo();
  lastNewDevCounts = engine.state.players.map((p) => p.newDevCards.length);
  buildAvatars($('scene'), engine);
  lastModeSignature = '';
  afterStateChange();
  if (engine.isSetupTurn() && engine.setupPlayer() === 0) {
    enterSettlementPlacement();
  }
}

function showStartScreen(): void {
  cancelDiceWait(false);
  clearBotTimer();
  engine = null;
  seenLogCount = 0;
  clearToasts();
  $('steal-layer').innerHTML = '';
  $('scene').classList.remove('robber-steal');
  app.setBoardInteraction(true);
  $('actions').innerHTML = '';
  info.textContent = '';
  $('start-backdrop').style.display = 'flex';
  $('banner').style.display = 'none';
  closeGameOverStats();
  syncVpSelect();
  syncDifficultySelects();
  syncPlayerNameInput();
  syncExtraSettings();
  const resume = document.getElementById('resume-game');
  const saved = !!readSave();
  if (resume) resume.hidden = !saved;
  const startBtn = $('start-game');
  if (startBtn) startBtn.textContent = saved ? 'Neues Spiel' : 'Spiel starten';
}

function syncDiceBadge(): void {
  const el = document.getElementById('dice-badge');
  if (!el || !engine?.state.dice) {
    if (el) el.hidden = true;
    return;
  }
  const [a, b] = engine.state.dice;
  el.hidden = false;
  el.textContent = `🎲 ${a}+${b} = ${a + b}`;
}

function persistGame(): void {
  if (!engine) return;
  if (engine.state.winner !== null || engine.state.phase === 'gameOver') {
    clearSave();
    return;
  }
  writeSave({ version: 1, snapshot: engine.takeSnapshot(), difficulty: getBotDifficulty() });
}

async function requestWake(): Promise<void> {
  const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockSentinel> } };
  if (!nav.wakeLock || !engine) return;
  try {
    wakeLock = await nav.wakeLock.request('screen');
  } catch {
    wakeLock = null;
  }
}

async function releaseWake(): Promise<void> {
  try {
    await wakeLock?.release();
  } catch {
    /* ignore */
  }
  wakeLock = null;
}

function syncExtraSettings(): void {
  const pace = document.getElementById('menu-bot-pace') as HTMLSelectElement | null;
  if (pace) pace.value = getBotPace();
  const aidOn = placementAidEnabled();
  for (const id of ['menu-placement-aid', 'start-placement-aid']) {
    const aid = document.getElementById(id) as HTMLInputElement | null;
    if (aid) aid.checked = aidOn;
  }
  const calm = document.getElementById('calm-first-round') as HTMLInputElement | null;
  if (calm) calm.checked = getCalmFirstRound();
  syncColorSwatches();
}

function renderLog(): void {
  const body = document.getElementById('log-body');
  if (!body) return;
  if (!engine) {
    body.innerHTML = '<p class="dice-stats-empty">Noch kein Spiel.</p>';
    return;
  }
  const lines = engine.state.log.slice(-200);
  body.innerHTML = lines.map((line) => {
    const head = /ist am Zug|Spiel gestartet|gewinnt/.test(line);
    return `<div class="${head ? 'log-head' : 'log-line'}">${line}</div>`;
  }).join('');
}

function toggleLog(force?: boolean): void {
  const backdrop = document.getElementById('log-backdrop');
  if (!backdrop) return;
  const open = force ?? backdrop.style.display !== 'flex';
  backdrop.style.display = open ? 'flex' : 'none';
  if (open) renderLog();
}

function resumeGame(): void {
  const save = readSave();
  if (!save) return;
  cancelDiceWait(false);
  clearBotTimer();
  exitMode();
  sheetTab = '';
  clearUndo();
  seenLogCount = save.snapshot.state.log.length;
  clearToasts();
  $('steal-layer').innerHTML = '';
  currentBoard = save.snapshot.state.board;
  app.loadBoard(currentBoard);
  engine = new GameEngine(
    currentBoard,
    save.snapshot.state.players.map((p) => ({ name: p.name, color: p.color })),
    currentBoard.seed,
    { victoryPoints: save.snapshot.state.victoryPoints, calmFirstRound: save.snapshot.calmFirstRound },
  );
  engine.loadSnapshot(save.snapshot);
  applyDisplayColors(engine);
  setBotDifficulty(save.difficulty);
  lastNewDevCounts = engine.state.players.map((p) => p.newDevCards.length);
  buildAvatars($('scene'), engine);
  lastModeSignature = '';
  $('start-backdrop').style.display = 'none';
  afterStateChange();
  void requestWake();
}

$('start-game').addEventListener('click', () => {
  void audio.unlock();
  audio.play('start');
  const name = ($('player-name') as HTMLInputElement).value.trim() || getPlayerName();
  setPlayerName(name);
  const total = Number(($('total-players') as HTMLSelectElement).value) || getTotalPlayers();
  setTotalPlayers(total);
  const victoryPoints = Number(($('vp-to-win') as HTMLSelectElement).value) || getVpToWin();
  setVpToWin(victoryPoints);
  $('start-backdrop').style.display = 'none';
  startGame(name, total, victoryPoints);
});

$('new-game').addEventListener('click', () => {
  closeAppMenu();
  audio.play('click');
  clearSave();
  clearUndo();
  showStartScreen();
});

document.getElementById('resume-game')?.addEventListener('click', () => {
  void audio.unlock();
  audio.play('start');
  resumeGame();
});
document.getElementById('view-reset')?.addEventListener('click', () => {
  audio.play('click');
  app.resetView();
});
document.getElementById('open-log')?.addEventListener('click', () => {
  closeAppMenu();
  audio.play('click');
  toggleLog(true);
});
document.getElementById('log-close')?.addEventListener('click', () => toggleLog(false));
document.getElementById('log-backdrop')?.addEventListener('click', (e) => {
  if (e.target === document.getElementById('log-backdrop')) toggleLog(false);
});
document.getElementById('menu-bot-pace')?.addEventListener('change', (e) => {
  const value = (e.target as HTMLSelectElement).value;
  if (value === 'slow' || value === 'normal' || value === 'fast') setBotPace(value);
});
for (const id of ['menu-placement-aid', 'start-placement-aid']) {
  document.getElementById(id)?.addEventListener('change', (e) => {
    setPlacementAid((e.target as HTMLInputElement).checked);
    syncExtraSettings();
    if (!placementAidEnabled()) document.getElementById('place-tip')?.remove();
    if (mode === 'settlement') enterSettlementPlacement();
  });
}
document.getElementById('calm-first-round')?.addEventListener('change', (e) => {
  setCalmFirstRound((e.target as HTMLInputElement).checked);
});

app.onViewAdjusted = (adjusted) => {
  const btn = document.getElementById('view-reset');
  if (btn) btn.hidden = !adjusted;
};
app.onMarkerHover = (id, x, y) => {
  if (mode === 'road' && id && engine) app.view.setRoadPreview(id, engine.currentPlayer().color);
  else app.view.setRoadPreview(null);
  const existing = document.getElementById('place-tip');
  if (!id || !engine || !placementAidEnabled()) {
    existing?.remove();
    return;
  }
  const text = placeTipText(engine.state.board, id);
  if (!text) {
    existing?.remove();
    return;
  }
  const tip = existing ?? document.createElement('div');
  tip.id = 'place-tip';
  tip.textContent = text;
  tip.style.left = `${x + 14}px`;
  tip.style.top = `${y + 14}px`;
  $('scene').appendChild(tip);
};
app.onBoardTap = () => {
  if (engine && !isHumanTurn()) rushBot = true;
  if (sheetTab && window.innerWidth < 1100) {
    sheetTab = '';
    renderHUD();
  }
};

window.addEventListener('keydown', (e) => {
  if (isTypingTarget()) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const logOpen = document.getElementById('log-backdrop')?.style.display === 'flex';
  if (e.key === 'Escape' && logOpen) {
    toggleLog(false);
    return;
  }
  if (e.key === 'l' || e.key === 'L') {
    e.preventDefault();
    toggleLog();
    return;
  }
  if (!engine || !isHumanTurn()) return;
  const phase = engine.state.phase;
  if ((e.key === ' ' || e.key === 'r' || e.key === 'R') && phase === 'roll') {
    e.preventDefault();
    document.querySelector<HTMLButtonElement>('#actions .act-cta.primary')?.click();
  } else if ((e.key === 'e' || e.key === 'E' || e.key === 'Enter') && phase === 'main') {
    e.preventDefault();
    clearUndo();
    tryAction(() => engine!.endTurn());
    afterStateChange();
  } else if ((e.key === 'b' || e.key === 'B') && phase === 'main') {
    e.preventDefault();
    sheetTab = sheetTab === 'build' ? '' : 'build';
    renderHUD();
  } else if ((e.key === 't' || e.key === 'T') && phase === 'main') {
    e.preventDefault();
    sheetTab = sheetTab === 'bank' ? '' : 'bank';
    renderHUD();
  }
});

document.addEventListener('visibilitychange', () => {
  persistGame();
  if (document.visibilityState === 'visible' && engine) void requestWake();
});
window.addEventListener('pagehide', () => persistGame());

const menuBtn = $('menu-btn');
const appMenu = $('app-menu');
function closeAppMenu(): void {
  appMenu.classList.remove('open');
  menuBtn.setAttribute('aria-expanded', 'false');
}
function toggleAppMenu(): void {
  const open = appMenu.classList.toggle('open');
  menuBtn.setAttribute('aria-expanded', String(open));
  if (open) audio.play('click');
}
menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleAppMenu();
});
appMenu.addEventListener('click', (e) => e.stopPropagation());
document.addEventListener('click', () => closeAppMenu());
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAppMenu();
});

const guideBtn = document.getElementById('game-guide');
guideBtn?.addEventListener('click', () => {
  closeAppMenu();
  audio.play('click');
});

function isTypingTarget(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
}

function wireFullscreen(): void {
  const fsButtons = [document.getElementById('fs-btn'), document.getElementById('start-fs-btn')].filter(
    (btn): btn is HTMLElement => btn instanceof HTMLElement,
  );
  if (!fsButtons.length) return;
  // Installierte PWA (Fullscreen/Standalone): kein Vollbild-Knopf und keine F-Taste – es gibt
  // dort nichts umzuschalten, und Chrome zeigt in dem Fenster auch keinen Beenden-Hinweis.
  if (detectStandaloneDisplay()) {
    for (const btn of fsButtons) {
      btn.classList.add('hidden');
      btn.setAttribute('aria-hidden', 'true');
    }
    return;
  }
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  const fsApi = typeof (root as unknown as { requestFullscreen?: unknown }).requestFullscreen === 'function'
    && typeof (document as unknown as { exitFullscreen?: unknown }).exitFullscreen === 'function';
  const fsOn = () => { for (const btn of fsButtons) btn.classList.add('active'); };
  const fsOff = () => { for (const btn of fsButtons) btn.classList.remove('active'); };
  const fsApply = () => {
    const active = fsApi ? document.fullscreenElement : doc.webkitFullscreenElement;
    if (active) fsOn();
    else fsOff();
  };
  const fsToggle = () => {
    if (fsApi) {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
        fsOff();
      } else {
        void root.requestFullscreen().then(fsOn).catch(() => {});
      }
      return;
    }
    if (root.webkitRequestFullscreen) {
      void root.webkitRequestFullscreen().then(fsOn).catch(() => {});
    } else {
      pushToast('⚠️ Vollbild wird von diesem Browser nicht unterstützt.');
    }
  };
  for (const btn of fsButtons) {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      audio.play('click');
      fsToggle();
    });
  }
  document.addEventListener('fullscreenchange', fsApply);
  document.addEventListener('webkitfullscreenchange', fsApply);
  if (!fsApi) fsApply();
  window.addEventListener('keydown', (e) => {
    if (!((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey)) return;
    if (isTypingTarget()) return;
    e.preventDefault();
    fsToggle();
  });
}

function onViewportChange(): void {
  if (!engine) return;
  positionToastStack($('scene'), activePlayerId());
  renderStealButtons();
}
window.addEventListener('resize', onViewportChange);
window.visualViewport?.addEventListener('resize', onViewportChange);
window.visualViewport?.addEventListener('scroll', onViewportChange);

(globalThis as { __catanRoll?: (a: number, b: number) => void }).__catanRoll = (a, b) => app.view.rollDice(a, b);
(globalThis as { __catanRecover?: () => void }).__catanRecover = () => app.recoverScene();

{
  const prod = (import.meta as { env?: { PROD?: boolean } }).env?.PROD === true;
  if (prod && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('./sw.js').then((reg) => {
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              pushToast('Neue Version verfügbar – neu laden');
            }
          });
        });
      }).catch(() => {});
    });
  }
  wireAudioUi();
  wireDifficultyUi();
  wireFullscreen();
  initHelp();
  initDiceStats(() => engine, () => {
    closeAppMenu();
    audio.play('click');
  });
  initGameOverStats(() => engine, showStartScreen, () => audio.play('click'));
  initPlayerStatus(() => engine, () => {
    closeAppMenu();
    audio.play('click');
  });
  setOnHumanStatusClick(() => {
    closeAppMenu();
    audio.play('click');
    openPlayerStatus();
  });
  document.getElementById('points-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    closeAppMenu();
    audio.play('click');
    openPlayerStatus();
  });
  const params = new URLSearchParams(window.location.search);
  if (params.has('debug')) {
    // Test hook for CDP verification scripts (?debug)
    (globalThis as Record<string, unknown>).__catanDebug = () => ({
      app,
      h: engine,
      render: afterStateChange,
      flash: devCardFlash,
    });
  }
  const autostart = params.get('autostart') === '1';
  if (autostart) {
    $('start-backdrop').style.display = 'none';
    startGame(getPlayerName(), getTotalPlayers(), getVpToWin());
  } else {
    showStartScreen();
  }
}

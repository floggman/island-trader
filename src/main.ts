import { generateBoard } from './core';
import { hexToPixel } from './core';
import { GameEngine, IllegalMoveError } from './core/game/engine';
import { botSetupPlace, botTurnStep, botAcceptsTrade, botCounterOffer } from './core/game/bot';
import { isBotDifficulty } from './core/game/difficulty';
import { getBotDifficulty, getPlayerName, getVpToWin, setBotDifficulty, setPlayerName, setVpToWin } from './ui/gameSettings';
import type { Board, ResourceType } from './core/types';
import { RESOURCES } from './core/types';
import type { DevCardType, GameState } from './core/game/types';
import { App } from './render/application';
import { RES_ICON, RES_LABEL } from './ui/resLabels';
import { createTradeHand, highlightTradeHand, resourceChoiceLabel } from './ui/tradeHand';
import { audio } from './audio/sound';
import { initHelp } from './ui/help';
import { initDiceStats, refreshDiceStatsIfOpen } from './ui/diceStats';
import { initPlayerStatus, openPlayerStatus, refreshPlayerStatusIfOpen } from './ui/playerStatus';
import { DEV_CARD_INFO, DEV_CARD_ORDER, countCards } from './ui/devCards';
import { DICE_SETTLE_MS, productionFlyTiming, stealFlyTiming, tradeFlyTiming, type FlyAnimTiming } from './ui/resourceAnim';
import { buildAvatars, updateAvatars, avatarCenter, avatarTopCenter, avatarPulse, bumpAvatarResource, bumpAvatarResourceIfCurrent, beginAvatarResourceAnim, endAvatarResourceAnim, syncAvatarResources, holdResourcesUntilProductionAnim, takeProductionHold, releaseAvatarResourceHold, isAvatarResourceAnimActive, resourceAnimEpoch, pushToast, positionToastStack, clearToasts, setOnHumanStatusClick } from './ui/avatars';
import { Vector3 } from 'three';

let currentBoard: Board | null = null;
let engine: GameEngine | null = null;
let seenLogCount = 0;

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
}

function syncPlayerNameInput(): void {
  const el = document.getElementById('player-name') as HTMLInputElement | null;
  if (el) el.value = getPlayerName();
}

function wireDifficultyUi(): void {
  syncDifficultySelects();
  syncVpSelect();
  syncPlayerNameInput();
  for (const id of ['start-bot-diff', 'menu-bot-diff']) {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    if (!el) continue;
    el.addEventListener('change', () => {
      if (!isBotDifficulty(el.value)) return;
      setBotDifficulty(el.value);
      syncDifficultySelects();
      audio.play('click');
    });
  }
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
    pushToast(log[i]);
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
  btn.style.left = `${pos.x - w / 2}px`;
  btn.style.top = `${pos.y - h - gap}px`;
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

function exitMode(): void {
  mode = 'idle';
  app.clearInteractive();
  app.view.clearMarkers();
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
  app.view.showVertexMarkers(spots);
  app.setInteractive(app.view.markerMeshes, (obj) => {
    tryAction(() => {
      if (engine!.isSetupTurn()) engine!.placeSettlement(obj.userData.targetId as string);
      else engine!.buildSettlement(obj.userData.targetId as string);
      audio.play('build');
      exitMode();
      afterStateChange();
      if (engine!.isSetupTurn() && isHumanTurn()) enterRoadPlacement();
    });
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
    tryAction(() => {
      engine!.buildCity(obj.userData.targetId as string);
      audio.play('build');
      exitMode();
      afterStateChange();
    });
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
  info.textContent = 'Klicke einen grünen Balken für deine Straße.';
  app.view.showEdgeMarkers(spots);
  app.setInteractive(app.view.markerMeshes, (obj) => {
    tryAction(() => {
      if (engine!.isSetupTurn()) engine!.placeSetupRoad(obj.userData.targetId as string);
      else engine!.buildRoad(obj.userData.targetId as string);
      audio.play('build');
      exitMode();
      afterStateChange();
      if (engine!.isSetupTurn() && isHumanTurn()) enterSettlementPlacement();
    });
  });
}

function enterRobberMode(): void {
  if (!engine || !isHumanTurn() || engine.state.phase !== 'robber') {
    exitMode();
    return;
  }
  if (engine.state.stealCandidates.length > 0) {
    exitMode();
    renderHUD();
    return;
  }
  mode = 'robber';
  const hexes = Object.keys(engine.state.board.hexes).filter((h) => h !== engine!.state.robberHex);
  info.textContent = 'Räuber: Klicke ein rot markiertes Feld.';
  app.view.showHexMarkers(hexes, engine.state.board);
  app.setInteractive(app.view.markerMeshes, (obj) => {
    tryAction(() => {
      engine!.moveRobber(obj.userData.targetId as string);
      exitMode();
      afterStateChange();
      if (engine!.state.stealCandidates.length > 0) {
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

function playDevCard(card: DevCardType): void {
  if (!engine) return;
  tryAction(() => {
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
    } else {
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
    opts: { cls?: string; disabled?: boolean; cost?: string; cta?: boolean } = {},
  ) => {
    const b = document.createElement('button');
    b.className = `${opts.cta ? 'act-cta' : 'act-btn'} ${opts.cls ?? ''}`.trim();
    b.disabled = !!opts.disabled;
    b.innerHTML = opts.cta
      ? title
      : `<span class="act-title">${title}</span>${opts.cost ? `<span class="act-cost">${opts.cost}</span>` : ''}`;
    b.addEventListener('click', () => {
      audio.play('click');
      tryAction(fn);
    });
    parent.appendChild(b);
    return b;
  };

  if (s.phase === 'gameOver' || s.winner !== null) {
    const w = s.players[s.winner!];
    const banner = $('banner');
    const wasHidden = banner.style.display !== 'block';
    banner.style.display = 'block';
    banner.innerHTML = `🏆 ${w.name} gewinnt!<br><small>${engine.totalVP(w.id)} Siegpunkte</small><br>`;
    const again = document.createElement('button');
    again.textContent = '🎮 Neues Spiel';
    again.className = 'primary';
    again.style.marginTop = '0.8rem';
    again.addEventListener('click', showStartScreen);
    banner.appendChild(again);
    if (wasHidden) audio.play('win');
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
    const stealGroup = addGroup(true);
    for (const victim of s.stealCandidates) {
      addBtn(
        stealGroup,
        `🎭 Klauen: ${s.players[victim].name}`,
        () => stealFrom(victim),
        { cls: 'danger', cta: true },
      );
    }
  } else if (mode !== 'idle') {
    addBtn(addGroup(true), 'Abbrechen', () => { exitMode(); renderHUD(); }, { cta: true });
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
            sheetTab = sheetTab === tab ? '' : (tab ?? '');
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
        engine!.endTurn();
        afterStateChange();
      },
    });
    box.appendChild(dock);

    const sheet = document.createElement('div');
    sheet.className = 'act-sheet';
    if (sheetTab === 'build') {
      const build = document.createElement('div');
      build.className = 'act-group';
      addBtn(build, '🛣️ Straße', enterRoadPlacement, {
        cost: s.freeRoads > 0 ? 'kostenlos' : costHtml({ wood: 1, brick: 1 }),
        disabled: !(canAfford(pid, { wood: 1, brick: 1 }) || s.freeRoads > 0),
      });
      addBtn(build, '🏠 Siedlung', enterSettlementPlacement, {
        cost: costHtml({ wood: 1, brick: 1, sheep: 1, wheat: 1 }),
        disabled: !(
          canAfford(pid, { wood: 1, brick: 1, sheep: 1, wheat: 1 }) &&
          s.players[pid].settlementsLeft > 0 &&
          engine.validSettlementSpots(pid).length > 0
        ),
      });
      addBtn(build, '🏙️ Stadt', enterCityPlacement, {
        cost: costHtml({ ore: 3, wheat: 2 }),
        disabled: !(
          canAfford(pid, { ore: 3, wheat: 2 }) &&
          s.players[pid].citiesLeft > 0 &&
          Object.keys(s.vertexBuildings).some((v) => engine!.canUpgradeCity(v, pid))
        ),
      });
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
      give.value = 'wood';
      get.value = 'ore';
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
          engine!.tradeBank(pid, give.value as ResourceType, get.value as ResourceType);
          audio.play('trade');
          afterStateChange();
        })
      );
      trade.append(giveWrap, arrow, getWrap, tradeBtn);
      sheet.appendChild(trade);
      box.appendChild(hand);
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
      sheet.appendChild(trade);
      box.appendChild(hand);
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
        const info = DEV_CARD_INFO[type];
        const row = document.createElement('div');
        row.className = 'hand-card';
        const left = document.createElement('span');
        left.textContent = `${info.icon} ${info.name} ×${nReady + nFresh}`;
        const right = document.createElement('span');
        right.className = 'muted';
        right.textContent =
          type === 'victoryPoint'
            ? 'zählt sofort'
            : nFresh && !nReady
              ? 'ab nächstem Zug'
              : nFresh
                ? `${nReady} bereit · ${nFresh} neu`
                : 'bereit';
        row.append(left, right);
        hand.appendChild(row);
      }
      if (!any) {
        const empty = document.createElement('div');
        empty.className = 'hand-card';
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
      cards.className = 'act-group';
      addBtn(cards, '🃏 Karte kaufen', () => tryAction(() => {
        engine!.buyDevCard();
        audio.play('card');
        afterStateChange();
      }), {
        cost: costHtml({ sheep: 1, wheat: 1, ore: 1 }),
        disabled: !canAfford(pid, { sheep: 1, wheat: 1, ore: 1 }) || engine.remainingDevCards() <= 0,
      });
      if (!s.playedDevThisTurn) {
        const playable = new Set(s.players[pid].devCards);
        if (playable.has('knight')) addBtn(cards, '⚔️ Ritter', () => playDevCard('knight'), { cls: 'danger' });
        if (playable.has('roadBuilding')) addBtn(cards, '🛠️ Straßenbau', () => playDevCard('roadBuilding'));
        if (playable.has('yearOfPlenty')) addBtn(cards, '✨ Erfindung', () => playDevCard('yearOfPlenty'));
        if (playable.has('monopoly')) addBtn(cards, '💰 Monopol', () => playDevCard('monopoly'));
      }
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

  if (s.phase !== 'gameOver') $('banner').style.display = 'none';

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
  const pulsed = new Set<number>();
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
      from: app.worldToScreen(new Vector3(pos.x, 1.3, pos.y)),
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
      onArrive: () => {
        bumpAvatarResourceIfCurrent(epoch, f.player, f.resource, 1);
        if (epoch === resourceAnimEpoch() && !pulsed.has(f.player)) {
          pulsed.add(f.player);
          avatarPulse(f.player);
        }
      },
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
    if (engine.setupPlayer() !== 0) botTimer = setTimeout(botSetupTick, 700);
  } else if (s.phase !== 'gameOver' && s.current !== 0 && s.phase !== 'discard') {
    botTimer = setTimeout(botTurnTick, 800);
  }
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
  const diceBefore = s.dice?.join();
  const acted = botTurnStep(engine, getBotDifficulty(), { pauseHumanTrades: true });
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
  refreshDiceStatsIfOpen();
  refreshPlayerStatusIfOpen();
  scheduleBot();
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
  engine = new GameEngine(currentBoard, configs, usedSeed, { victoryPoints });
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
  syncVpSelect();
  syncDifficultySelects();
  syncPlayerNameInput();
  void audio.unlock();
  audio.startMusic();
}

$('start-game').addEventListener('click', () => {
  void audio.unlock();
  audio.play('start');
  const name = ($('player-name') as HTMLInputElement).value.trim() || getPlayerName();
  setPlayerName(name);
  const total = Number(($('total-players') as HTMLSelectElement).value);
  const victoryPoints = Number(($('vp-to-win') as HTMLSelectElement).value) || getVpToWin();
  setVpToWin(victoryPoints);
  $('start-backdrop').style.display = 'none';
  startGame(name, total, victoryPoints);
});

$('new-game').addEventListener('click', () => {
  closeAppMenu();
  audio.play('click');
  showStartScreen();
});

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

$('help').addEventListener('click', () => {
  closeAppMenu();
  audio.play('click');
});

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
  wireAudioUi();
  wireDifficultyUi();
  initHelp();
  initDiceStats(() => engine, () => {
    closeAppMenu();
    audio.play('click');
  });
  initPlayerStatus(() => engine, () => {
    closeAppMenu();
    audio.play('click');
  });
  setOnHumanStatusClick(() => {
    closeAppMenu();
    audio.play('click');
    openPlayerStatus();
  });
  showStartScreen();
}

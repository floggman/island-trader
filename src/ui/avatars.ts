import type { GameEngine } from '../core/game/engine';
import { RESOURCES, type ResourceType } from '../core';
import { RES_ICON } from './resLabels';
import { DEV_CARD_INFO, DEV_CARD_ORDER, countCards } from './devCards';

const CORNERS = ['corner-bl', 'corner-br', 'corner-tr', 'corner-tl'];

/** Local human player – only their hand is fully visible */
export const HUMAN_PLAYER_ID = 0;

/** Faces matched to bot names; human player uses the settler */
const FACE_BY_NAME: Record<string, string> = {
  Kai: '🏄',
  Mira: '🧭',
  Jonas: '🧔',
  Lena: '👩‍🌾',
  Theo: '🧙',
  Nora: '🧝‍♀️',
  Erik: '🪓',
  Svea: '👸',
};
const DEFAULT_FACE = '🧑‍🌾';
const FALLBACK_FACES = ['🧔', '👩', '🧙', '🧝', '🦸', '👸', '🥷', '🤠'];

function faceFor(name: string, index: number): string {
  if (index === HUMAN_PLAYER_ID) return DEFAULT_FACE;
  return FACE_BY_NAME[name] ?? FALLBACK_FACES[index % FALLBACK_FACES.length] ?? DEFAULT_FACE;
}

function avatarImage(color: string, face: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(48, 42, 10, 64, 64, 62);
  grad.addColorStop(0, color);
  grad.addColorStop(0.55, color);
  grad.addColorStop(1, '#0c141c');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '56px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(face, 64, 70);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(64, 64, 61, 0, Math.PI * 2);
  ctx.stroke();
  return canvas.toDataURL();
}

let onHumanStatusClick: (() => void) | null = null;

export function setOnHumanStatusClick(fn: () => void): void {
  onHumanStatusClick = fn;
}

let layer: HTMLElement | null = null;
/** Visual resource counts (may lag engine state during fly animations) */
let displayRes: Record<number, Record<ResourceType, number>> = {};
/** >0 while fly animations drive the counters */
let resourceAnimLocks = 0;
/** Production still waiting to be shown as flying icons */
let productionHold: Array<{ hex: string; player: number; resource: ResourceType; amount: number }> | null = null;
/** Bumps from an older roll/trade animation must not touch the current counters */
let animEpoch = 0;

function emptyRes(): Record<ResourceType, number> {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
}

function handTotal(bag: Record<ResourceType, number>): number {
  return RESOURCES.reduce((sum, r) => sum + (bag[r] ?? 0), 0);
}

function isHandRevealed(playerId: number): boolean {
  return playerId === HUMAN_PLAYER_ID;
}

function paintResources(playerId?: number): void {
  if (!layer) return;
  const els =
    playerId === undefined
      ? (Array.from(layer.children) as HTMLElement[])
      : ([layer.querySelector(`[data-player="${playerId}"]`) as HTMLElement | null].filter(Boolean) as HTMLElement[]);
  for (const el of els) {
    const id = Number(el.dataset.player);
    const bag = displayRes[id] ?? emptyRes();
    const resEl = el.querySelector('.avatar-res') as HTMLElement | null;
    if (!resEl) continue;
    if (!isHandRevealed(id)) {
      const total = handTotal(bag);
      const warn = total > 7 ? ' avatar-hand-warn' : '';
      resEl.innerHTML =
        `<div class="avatar-hand-hidden${warn}"><span class="hand-ico">🎴</span>` +
        `<b>${total}</b><span class="hand-lab">Rohstoffe</span></div>`;
      continue;
    }
    resEl.innerHTML = RESOURCES.map((r) => {
      const n = bag[r] ?? 0;
      const dim = n === 0 ? ' empty' : '';
      const warn = handTotal(bag) > 7 ? ' warn' : '';
      return `<span class="avatar-res-item${dim}${warn}">${RES_ICON[r]}<b>${n}</b></span>`;
    }).join('');
  }
}

export function syncAvatarResources(engine: GameEngine): void {
  displayRes = {};
  for (const p of engine.state.players) {
    displayRes[p.id] = { ...p.resources };
  }
  paintResources();
}

export function bumpAvatarResource(playerId: number, resource: ResourceType, delta: number): void {
  if (!displayRes[playerId]) displayRes[playerId] = emptyRes();
  displayRes[playerId][resource] = Math.max(0, (displayRes[playerId][resource] ?? 0) + delta);
  paintResources(playerId);
  if (delta > 0 && isHandRevealed(playerId)) pulseResourceCell(playerId, resource);
  else if (delta !== 0 && !isHandRevealed(playerId)) pulseHiddenHand(playerId);
}

function pulseResourceCell(playerId: number, resource: ResourceType): void {
  if (!layer) return;
  const el = layer.querySelector(`[data-player="${playerId}"]`) as HTMLElement | null;
  if (!el) return;
  const idx = RESOURCES.indexOf(resource);
  const item = el.querySelectorAll('.avatar-res-item')[idx] as HTMLElement | undefined;
  if (!item) return;
  item.classList.remove('bump');
  void item.offsetWidth;
  item.classList.add('bump');
  window.setTimeout(() => item.classList.remove('bump'), 340);
}

function pulseHiddenHand(playerId: number): void {
  if (!layer) return;
  const el = layer.querySelector(`[data-player="${playerId}"]`) as HTMLElement | null;
  const hand = el?.querySelector('.avatar-hand-hidden') as HTMLElement | null;
  if (!hand) return;
  hand.classList.remove('bump');
  void hand.offsetWidth;
  hand.classList.add('bump');
  window.setTimeout(() => hand.classList.remove('bump'), 340);
}

export function beginAvatarResourceAnim(): number {
  resourceAnimLocks++;
  return animEpoch;
}

export function endAvatarResourceAnim(): void {
  resourceAnimLocks = Math.max(0, resourceAnimLocks - 1);
}

export function isAvatarResourceAnimActive(): boolean {
  return resourceAnimLocks > 0;
}

export function resourceAnimEpoch(): number {
  return animEpoch;
}

export function bumpAvatarResourceIfCurrent(epoch: number, playerId: number, resource: ResourceType, delta: number): void {
  if (epoch !== animEpoch) return;
  bumpAvatarResource(playerId, resource, delta);
}

function applyProductionHold(engine: GameEngine): void {
  displayRes = {};
  for (const p of engine.state.players) {
    displayRes[p.id] = { ...p.resources };
  }
  if (productionHold) {
    for (const item of productionHold) {
      const bag = displayRes[item.player];
      if (!bag) continue;
      bag[item.resource] = Math.max(0, (bag[item.resource] ?? 0) - item.amount);
    }
  }
  paintResources();
}

/** Drop any in-flight counter animation and show the real engine totals. */
export function releaseAvatarResourceHold(engine: GameEngine | null): void {
  animEpoch += 1;
  resourceAnimLocks = 0;
  productionHold = null;
  if (engine) syncAvatarResources(engine);
}

/**
 * Freeze avatar counters at pre-production values so they only rise when fly icons arrive.
 * Call immediately after engine.roll(), before afterStateChange()/updateAvatars.
 */
export function holdResourcesUntilProductionAnim(engine: GameEngine): boolean {
  const items = engine.state.lastProduction;
  if (!items.length) {
    productionHold = null;
    return false;
  }
  animEpoch += 1;
  productionHold = items.map((item) => ({ ...item }));
  resourceAnimLocks = 1;
  applyProductionHold(engine);
  return true;
}

export function takeProductionHold(): Array<{ hex: string; player: number; resource: ResourceType; amount: number }> {
  const items = productionHold ?? [];
  productionHold = null;
  return items;
}

export function buildAvatars(container: HTMLElement, engine: GameEngine): void {
  layer?.remove();
  layer = document.createElement('div');
  layer.id = 'avatar-layer';
  resourceAnimLocks = 0;
  productionHold = null;
  animEpoch += 1;
  engine.state.players.forEach((p, i) => {
    const el = document.createElement('div');
    el.className = `avatar ${CORNERS[i % CORNERS.length]}`;
    el.dataset.player = String(p.id);
    el.style.setProperty('--pcolor', p.color);
    const img = document.createElement('img');
    img.src = avatarImage(p.color, faceFor(p.name, i));
    img.alt = p.name;
    const name = document.createElement('div');
    name.className = 'avatar-name';
    name.textContent = p.name;
    const vp = document.createElement('button');
    vp.type = 'button';
    vp.className = 'avatar-vp';
    const res = document.createElement('div');
    res.className = 'avatar-res';
    const cards = document.createElement('div');
    cards.className = 'avatar-cards';
    el.append(img, name, vp, res, cards);
    el.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    el.addEventListener('pointerup', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      const wasOpen = el.classList.contains('expanded');
      for (const other of layer!.children) other.classList.remove('expanded');
      if (!wasOpen) el.classList.add('expanded');
    });
    if (i === HUMAN_PLAYER_ID) {
      vp.title = 'Punkte und Karten anzeigen';
      vp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      vp.addEventListener('pointerup', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        onHumanStatusClick?.();
      });
    }
    layer!.appendChild(el);
  });
  container.appendChild(layer);
  syncAvatarResources(engine);
  updateAvatars(engine);
}

export function updateAvatars(engine: GameEngine): void {
  if (!layer) return;
  const s = engine.state;
  const current = s.phase === 'setup' ? engine.setupPlayer() : s.current;
  if (productionHold) {
    applyProductionHold(engine);
  } else if (resourceAnimLocks === 0) {
    syncAvatarResources(engine);
  }
  for (const el of Array.from(layer.children) as HTMLElement[]) {
    const id = Number(el.dataset.player);
    const p = s.players[id];
    el.classList.toggle('active', id === current && s.phase !== 'gameOver');

    const vpEl = el.querySelector('.avatar-vp') as HTMLElement;
    if (s.phase === 'gameOver' && s.winner === id) {
      vpEl.textContent = '🏆';
    } else if (id === HUMAN_PLAYER_ID) {
      vpEl.textContent = `${engine.totalVP(id)} / ${s.victoryPoints} VP`;
    } else {
      vpEl.textContent = `${engine.publicVP(id)} VP`;
    }

    const cardsEl = el.querySelector('.avatar-cards') as HTMLElement;
    const ready = countCards(p.devCards);
    const fresh = countCards(p.newDevCards);
    if (isHandRevealed(id)) {
      const icons: string[] = [];
      for (const type of DEV_CARD_ORDER) {
        const n = ready[type] + fresh[type];
        for (let k = 0; k < n; k++) icons.push(DEV_CARD_INFO[type].icon);
      }
      const extras: string[] = [];
      if (p.playedKnights > 0) extras.push(`⚔️ ${p.playedKnights}`);
      cardsEl.textContent = icons.length
        ? `${icons.join('')}${extras.length ? ' · ' + extras.join(' · ') : ''}`
        : extras.join(' · ') || 'Keine Karten';
    } else {
      const devCount = p.devCards.length + p.newDevCards.length;
      const parts: string[] = [];
      if (devCount > 0) parts.push(`🃏 ${devCount}`);
      if (p.playedKnights > 0) parts.push(`⚔️ ${p.playedKnights}`);
      cardsEl.textContent = parts.join(' · ') || '—';
    }
  }
  paintResources();
}

export function avatarCenter(container: HTMLElement, playerId: number): { x: number; y: number } | null {
  const el = layer?.querySelector(`[data-player="${playerId}"]`) as HTMLElement | null;
  if (!el) return null;
  const cr = el.getBoundingClientRect();
  const cc = container.getBoundingClientRect();
  return { x: cr.left + cr.width / 2 - cc.left, y: cr.top + cr.height / 2 - cc.top };
}

/** Top-center of an avatar, relative to the scene container (for toasts / steal buttons). */
export function avatarTopCenter(
  container: HTMLElement,
  playerId: number,
): { x: number; y: number; bottom: number } | null {
  const el = layer?.querySelector(`[data-player="${playerId}"]`) as HTMLElement | null;
  if (!el) return null;
  const cr = el.getBoundingClientRect();
  const cc = container.getBoundingClientRect();
  return { x: cr.left + cr.width / 2 - cc.left, y: cr.top - cc.top, bottom: cr.bottom - cc.top };
}

export function avatarPulse(playerId: number): void {
  const el = layer?.querySelector(`[data-player="${playerId}"]`) as HTMLElement | null;
  if (!el) return;
  el.classList.remove('pulse');
  void el.offsetWidth;
  el.classList.add('pulse');
}

const TOAST_LIFE_MS = 2500;
const TOAST_MAX = 3;

function toastStack(): HTMLElement | null {
  return document.getElementById('toast-stack');
}

/** Positions the toast stack near the given player's avatar, clamped inside the scene. */
export function positionToastStack(container: HTMLElement, playerId: number): void {
  const stack = toastStack();
  if (!stack) return;
  const pad = 12;
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const pos = avatarTopCenter(container, playerId) ?? { x: cw / 2, y: ch * 0.2, bottom: ch * 0.2 };
  const sw = Math.min(stack.offsetWidth || 220, cw - pad * 2);
  const below = pos.y < ch * 0.38;
  stack.classList.toggle('below', below);
  const x = Math.min(Math.max(pos.x, pad + sw / 2), cw - pad - sw / 2);
  // Avatar near the top (mobile layout): stack hangs below it instead of covering it
  let y = below ? pos.bottom - 2 : Math.max(pad, pos.y - 8);
  if (!below) {
    y = Math.max(pad + 36, y);
  } else {
    y = Math.min(y, ch - pad - 40);
  }
  stack.style.left = `${x}px`;
  stack.style.top = `${y}px`;
  stack.style.width = `${sw}px`;
}

export function pushToast(text: string, lifeMs = TOAST_LIFE_MS): void {
  const stack = toastStack();
  if (!stack || !text.trim()) return;
  while (stack.children.length >= TOAST_MAX) {
    stack.firstElementChild?.remove();
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  stack.appendChild(el);
  window.setTimeout(() => {
    el.classList.add('fade');
    window.setTimeout(() => el.remove(), 450);
  }, lifeMs);
}

export function clearToasts(): void {
  toastStack()?.replaceChildren();
}

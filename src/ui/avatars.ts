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
/** Engine whose resources the avatars show */
let shownEngine: GameEngine | null = null;

/**
 * A running fly animation. The engine has already moved the cards; `pending` holds the
 * part of that change the avatars do not show yet (signed, per player and resource).
 * Avatars always show the engine count minus everything still pending, so overlapping
 * animations and re-renders in between can never leave a counter wrong.
 */
interface RunningAnim {
  pending: Map<number, Record<ResourceType, number>>;
}
const runningAnims = new Set<RunningAnim>();

export interface ResourceAnim {
  /** The engine changed `player`'s `resource` by `delta`; keep showing the old count for now. */
  hold(player: number, resource: ResourceType, delta: number): void;
  /** Show one card of a held change (its icon left or arrived). */
  step(player: number, resource: ResourceType): void;
  /** Show everything this animation still holds back. */
  end(): void;
}

type ProductionItem = { hex: string; player: number; resource: ResourceType; amount: number };
/** Dice production waiting for its fly animation */
let productionHold: { anim: ResourceAnim; items: ProductionItem[] } | null = null;

function emptyRes(): Record<ResourceType, number> {
  return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 };
}

function handTotal(bag: Record<ResourceType, number>): number {
  return RESOURCES.reduce((sum, r) => sum + (bag[r] ?? 0), 0);
}

function isHandRevealed(playerId: number): boolean {
  return playerId === HUMAN_PLAYER_ID;
}

/** What the avatar shows: engine count minus changes whose icons are still in flight */
function shownResources(playerId: number): Record<ResourceType, number> {
  const bag = { ...(shownEngine?.state.players[playerId]?.resources ?? emptyRes()) };
  for (const anim of runningAnims) {
    const pending = anim.pending.get(playerId);
    if (!pending) continue;
    for (const r of RESOURCES) bag[r] -= pending[r];
  }
  for (const r of RESOURCES) bag[r] = Math.max(0, bag[r]);
  return bag;
}

function paintResources(playerId?: number): void {
  if (!layer) return;
  const els =
    playerId === undefined
      ? (Array.from(layer.children) as HTMLElement[])
      : ([layer.querySelector(`[data-player="${playerId}"]`) as HTMLElement | null].filter(Boolean) as HTMLElement[]);
  for (const el of els) {
    const id = Number(el.dataset.player);
    const bag = shownResources(id);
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
  shownEngine = engine;
  paintResources();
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

/** Starts a fly animation whose counter changes are revealed step by step. */
export function beginResourceAnim(): ResourceAnim {
  const run: RunningAnim = { pending: new Map() };
  runningAnims.add(run);
  return {
    hold(player, resource, delta) {
      if (!runningAnims.has(run) || delta === 0) return;
      const bag = run.pending.get(player) ?? emptyRes();
      bag[resource] += delta;
      run.pending.set(player, bag);
      paintResources(player);
    },
    step(player, resource) {
      // A finished or cancelled animation must not touch the counters any more
      if (!runningAnims.has(run)) return;
      const bag = run.pending.get(player);
      if (!bag || bag[resource] === 0) return;
      const gain = bag[resource] > 0;
      bag[resource] += gain ? -1 : 1;
      paintResources(player);
      if (!isHandRevealed(player)) pulseHiddenHand(player);
      else if (gain) pulseResourceCell(player, resource);
    },
    end() {
      if (!runningAnims.delete(run)) return;
      paintResources();
    },
  };
}

/** Whether cards to or from `player` are still flying, so their avatar is not up to date yet. */
export function hasCardsInFlight(player: number): boolean {
  for (const run of runningAnims) {
    const bag = run.pending.get(player);
    if (bag && RESOURCES.some((r) => bag[r] !== 0)) return true;
  }
  return false;
}

/** Cancels every running animation and shows the engine's real counts. */
export function revealAvatarResources(): void {
  runningAnims.clear();
  productionHold = null;
  paintResources();
}

/**
 * Keeps the avatar counters at their pre-roll values until the production icons land.
 * Call right after engine.roll(), before the next render.
 */
export function holdProductionForAnim(engine: GameEngine): void {
  shownEngine = engine;
  // An older production that never got its animation is shown at once
  productionHold?.anim.end();
  productionHold = null;
  const items = engine.state.lastProduction.map((item) => ({ ...item }));
  if (!items.length) return;
  const anim = beginResourceAnim();
  for (const item of items) anim.hold(item.player, item.resource, item.amount);
  productionHold = { anim, items };
}

export function takeProductionHold(): { anim: ResourceAnim; items: ProductionItem[] } | null {
  const held = productionHold;
  productionHold = null;
  return held;
}

export function buildAvatars(container: HTMLElement, engine: GameEngine): void {
  layer?.remove();
  layer = document.createElement('div');
  layer.id = 'avatar-layer';
  runningAnims.clear();
  productionHold = null;
  shownEngine = engine;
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
  shownEngine = engine;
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

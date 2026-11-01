import { RESOURCES, type ResourceType } from '../core';
import { RES_ICON, RES_LABEL } from './resLabels';

/** Resource(s) currently offered or selected in a trade UI. */
export type TradeHandHighlight =
  | ResourceType
  | readonly ResourceType[]
  | Partial<Record<ResourceType, number>>
  | null
  | undefined;

export interface TradeHandItem {
  resource: ResourceType;
  count: number;
  empty: boolean;
  selected: boolean;
  short: boolean;
}

export function highlightSet(highlight: TradeHandHighlight): Set<ResourceType> {
  if (!highlight) return new Set();
  if (typeof highlight === 'string') return new Set([highlight]);
  if (Array.isArray(highlight)) return new Set(highlight);
  const bundle = highlight as Partial<Record<ResourceType, number>>;
  return new Set(RESOURCES.filter((r) => (bundle[r] ?? 0) > 0));
}

/** View-model for the in-sheet resource strip (testable without DOM). */
export function tradeHandItems(
  bag: Record<ResourceType, number>,
  highlight: TradeHandHighlight = null,
  need: Partial<Record<ResourceType, number>> | null = null,
): TradeHandItem[] {
  const selected = highlightSet(highlight);
  return RESOURCES.map((resource) => {
    const count = bag[resource] ?? 0;
    const required = need?.[resource] ?? 0;
    return {
      resource,
      count,
      empty: count === 0,
      selected: selected.has(resource),
      short: required > count,
    };
  });
}

export function resourceChoiceLabel(resource: ResourceType, owned?: number): string {
  const base = `${RES_ICON[resource]} ${RES_LABEL[resource]}`;
  return owned == null ? base : `${base} · ${owned}`;
}

function itemHtml(item: TradeHandItem): string {
  const cls = [
    'trade-hand-item',
    item.empty ? 'empty' : '',
    item.selected ? 'selected' : '',
    item.short ? 'short' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return `<span class="${cls}" data-res="${item.resource}">${RES_ICON[item.resource]}<b>${item.count}</b></span>`;
}

/** Compact own-hand strip for bank / player trade sheets. */
export function createTradeHand(
  bag: Record<ResourceType, number>,
  highlight: TradeHandHighlight = null,
  need: Partial<Record<ResourceType, number>> | null = null,
): HTMLElement {
  const el = document.createElement('div');
  el.className = 'trade-hand';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Dein Vorrat');
  paintTradeHand(el, bag, highlight, need);
  return el;
}

export function paintTradeHand(
  el: HTMLElement,
  bag: Record<ResourceType, number>,
  highlight: TradeHandHighlight = null,
  need: Partial<Record<ResourceType, number>> | null = null,
): void {
  const items = tradeHandItems(bag, highlight, need);
  el.innerHTML =
    `<div class="trade-hand-label">Dein Vorrat</div>` +
    `<div class="trade-hand-row">${items.map(itemHtml).join('')}</div>`;
}

export function highlightTradeHand(
  el: HTMLElement,
  highlight: TradeHandHighlight = null,
  need: Partial<Record<ResourceType, number>> | null = null,
): void {
  const selected = highlightSet(highlight);
  for (const item of el.querySelectorAll<HTMLElement>('[data-res]')) {
    const resource = item.dataset.res as ResourceType;
    const count = Number(item.querySelector('b')?.textContent ?? 0);
    item.classList.toggle('selected', selected.has(resource));
    item.classList.toggle('short', (need?.[resource] ?? 0) > count);
  }
}

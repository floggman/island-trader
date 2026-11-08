/** Class set on <html> when the page runs as an installed PWA window (see index.html head script). */
export const STANDALONE_CLASS = 'standalone-app';

export interface DisplayModes {
  /** matchMedia('(display-mode: standalone)') */
  standalone: boolean;
  /** matchMedia('(display-mode: minimal-ui)') */
  minimalUi: boolean;
  /** matchMedia('(display-mode: fullscreen)') */
  fullscreen: boolean;
  /** document.fullscreenElement !== null — the Fullscreen API is currently active */
  apiFullscreenActive: boolean;
}

/**
 * True when the app already runs as an installed PWA window (fullscreen / standalone /
 * minimal-ui): there is nothing left for the fullscreen button to toggle there.
 *
 * Chrome reports `(display-mode: fullscreen)` **also** while the Fullscreen API is active, so
 * that match alone must never hide the button — inside API fullscreen the button is the way
 * back out of it (it shows the "exit" icon).
 */
export function isStandaloneDisplay(modes: DisplayModes, iosStandalone: boolean): boolean {
  if (iosStandalone) return true;
  if (modes.standalone || modes.minimalUi) return true;
  return modes.fullscreen && !modes.apiFullscreenActive;
}

/** Reads the live browser state and decides whether the fullscreen button is needed. */
export function detectStandaloneDisplay(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  const mq = (query: string) => typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  return isStandaloneDisplay(
    {
      standalone: mq('(display-mode: standalone)'),
      minimalUi: mq('(display-mode: minimal-ui)'),
      fullscreen: mq('(display-mode: fullscreen)'),
      apiFullscreenActive: document.fullscreenElement != null,
    },
    nav.standalone === true,
  );
}

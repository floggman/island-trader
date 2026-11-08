import { describe, expect, it } from 'vitest';
import { isStandaloneDisplay } from '../src/ui/displayMode';

const modes = (over: Partial<Parameters<typeof isStandaloneDisplay>[0]> = {}) => ({
  standalone: false,
  minimalUi: false,
  fullscreen: false,
  apiFullscreenActive: false,
  ...over,
});

describe('Vollbild-Taste in der installierten PWA', () => {
  it('wird im Browser-Fenster gezeigt', () => {
    expect(isStandaloneDisplay(modes(), false)).toBe(false);
  });

  it('wird versteckt, wenn das Fenster standalone/minimal-ui (oder iOS-installiert) läuft', () => {
    expect(isStandaloneDisplay(modes({ standalone: true }), false)).toBe(true);
    expect(isStandaloneDisplay(modes({ minimalUi: true }), false)).toBe(true);
    expect(isStandaloneDisplay(modes(), true)).toBe(true);
  });

  it('wird im installierten Fullscreen-Fenster versteckt', () => {
    expect(isStandaloneDisplay(modes({ fullscreen: true }), false)).toBe(true);
  });

  it('bleibt sichtbar, solange die Fullscreen-API aktiv ist (Chrome meldet dann ebenfalls display-mode: fullscreen)', () => {
    expect(isStandaloneDisplay(modes({ fullscreen: true, apiFullscreenActive: true }), false)).toBe(false);
    expect(isStandaloneDisplay(modes({ apiFullscreenActive: true }), false)).toBe(false);
  });
});

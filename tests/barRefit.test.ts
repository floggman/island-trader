import { describe, expect, it } from 'vitest';
import { barResizeNeedsRefit } from '../src/render/fitCamera';

describe('action-bar resize → camera refit', () => {
  it('fittet nicht neu, während nur der Inhalt der Aktionsleiste wächst (Panel öffnet/schließt, Hinweistext)', () => {
    // Bar stays visible; opening "Bauen"/"Bank"/… or a longer hint must not move the board.
    expect(barResizeNeedsRefit(true, true, false)).toBe(false);
  });

  it('fittet neu, wenn die Leiste erscheint oder verschwindet (Spielstart, Spielende)', () => {
    expect(barResizeNeedsRefit(true, false, false)).toBe(true);
    expect(barResizeNeedsRefit(false, true, false)).toBe(true);
  });

  it('lässt eine selbst verschobene Ansicht unangetastet', () => {
    expect(barResizeNeedsRefit(true, false, true)).toBe(false);
    expect(barResizeNeedsRefit(true, true, true)).toBe(false);
  });
});

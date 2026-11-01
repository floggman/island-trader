import type { EngineSnapshot } from '../core/game/engine';
import { isBotDifficulty, type BotDifficulty } from '../core/game/difficulty';

export const SAVE_KEY = 'island-trader-2d-save';

export interface SavedGame {
  version: 1;
  snapshot: EngineSnapshot;
  difficulty: BotDifficulty;
}

export function parseSave(raw: string): SavedGame | null {
  try {
    const data = JSON.parse(raw) as Partial<SavedGame>;
    if (data.version !== 1 || !data.snapshot || data.snapshot.version !== 1) return null;
    if (!data.snapshot.state || data.snapshot.state.phase === 'gameOver' || data.snapshot.state.winner !== null) {
      return null;
    }
    if (!Array.isArray(data.snapshot.devDeck) || typeof data.snapshot.rng !== 'number') return null;
    const difficulty = isBotDifficulty(data.difficulty) ? data.difficulty : 'normal';
    return { version: 1, snapshot: data.snapshot, difficulty };
  } catch {
    return null;
  }
}

export function readSave(): SavedGame | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return parseSave(raw);
  } catch {
    return null;
  }
}

export function writeSave(save: SavedGame): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* Speicher voll oder privat */
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
}

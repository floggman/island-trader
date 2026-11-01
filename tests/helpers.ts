import { GameEngine } from '../src/core/game/engine';
import { RESOURCES, ResourceType } from '../src/core/types';

/** Auto-discard for tests and bot-only simulations (including player 0). */
export function resolveDiscards(engine: GameEngine): void {
  while (engine.state.phase === 'discard' && engine.state.discardQueue.length > 0) {
    const head = engine.state.discardQueue[0]!;
    const p = engine.state.players[head.player];
    const picks: Partial<Record<ResourceType, number>> = {};
    let left = head.count;
    const order = [...RESOURCES].sort((a, b) => p.resources[b] - p.resources[a]);
    for (const r of order) {
      while (left > 0 && p.resources[r] > (picks[r] ?? 0)) {
        picks[r] = (picks[r] ?? 0) + 1;
        left--;
      }
    }
    engine.discardResources(head.player, picks);
  }
}

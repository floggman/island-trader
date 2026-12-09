import { GameEngine } from '../src/core/game/engine';
import { RESOURCES, ResourceType } from '../src/core/types';

/** Lets the public view match the real hands, as if every card had been seen being taken. */
export function revealHands(engine: GameEngine): void {
  engine.state.publicHands = engine.state.players.map((p) => ({ ...p.resources }));
}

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

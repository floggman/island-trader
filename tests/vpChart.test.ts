import { describe, expect, it } from 'vitest';
import { generateBoard } from '../src/core/board';
import { GameEngine } from '../src/core/game/engine';
import { botSetupPlace } from '../src/core/game/bot';
import { vpChartHTML, vpChartSeries } from '../src/ui/gameOverStats';

describe('victory-point chart', () => {
  it('turns score snapshots into one complete, player-coloured series each', () => {
    const series = vpChartSeries(
      [
        { turn: 0, points: [0, 0] },
        { turn: 1, points: [1, 0] },
        { turn: 2, points: [1, 2] },
      ],
      [
        { id: 0, name: 'A', color: '#e63946' },
        { id: 1, name: 'B', color: '#457b9d' },
      ],
      10,
    );

    expect(series).toEqual([
      { player: 0, name: 'A', color: '#e63946', points: [0, 1, 1] },
      { player: 1, name: 'B', color: '#457b9d', points: [0, 0, 2] },
    ]);
  });

  it('records initial, setup and later scoring changes for the chart', () => {
    const engine = new GameEngine(generateBoard({ seed: 5 }), [{ name: 'A' }, { name: 'B' }], 5);
    expect(engine.state.vpHistory).toEqual([{ turn: 0, points: [0, 0] }]);

    while (engine.isSetupTurn()) botSetupPlace(engine, 'hard');
    const beforeBuild = engine.state.vpHistory.length;
    engine.state.phase = 'main';
    engine.state.current = 0;
    Object.assign(engine.state.players[0].resources, { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 });
    const settlement = Object.entries(engine.state.vertexBuildings).find(([, building]) => building.player === 0)?.[0];
    engine.buildCity(settlement!);

    expect(engine.state.vpHistory).toHaveLength(beforeBuild + 1);
    expect(engine.state.vpHistory.at(-1)?.points).toEqual(
      engine.state.players.map((player) => engine.totalVP(player.id)),
    );
  });

  it('renders an accessible SVG chart with a line and legend for each player', () => {
    const html = vpChartHTML(
      [
        { turn: 0, points: [0, 0] },
        { turn: 1, points: [1, 0] },
        { turn: 2, points: [1, 2] },
      ],
      [
        { id: 0, name: 'A', color: '#e63946' },
        { id: 1, name: 'B', color: '#457b9d' },
      ],
      10,
    );

    expect(html).toContain('class="vp-chart"');
    expect(html).toContain('aria-label="Siegpunktentwicklung über 2 Züge"');
    expect(html).toContain('stroke="#e63946"');
    expect(html).toContain('stroke="#457b9d"');
    expect(html).toContain('>A<');
    expect(html).toContain('>B<');
  });
});

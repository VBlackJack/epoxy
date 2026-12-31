/*
 * Copyright 2026 Julien Bombled
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/** A signal counter in a native level: wires stop at its edge, its digit sits above them and the wires carry signs. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn(), playStep: vi.fn() }
}));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { GameEngine } from '../core/GameEngine';
import type { CompiledLevel, SignalLink } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { COUNTER_MARK, counterEdgeInset, counterSigns, signsOverlap, spaceSigns } from './counterMarks';
import { strokeSignalLinks, type LinkOverlayEnv } from './pixelLinkOverlays';

const SIZE = 8;
const TILE = 40;
const ARROW = 0.26;
const COUNTER = { x: 3, y: 3 };
const PLATE = { x: 1, y: 3 };
const DOOR = { x: 6, y: 3 };
const centre = (v: number): number => (v + 0.5) * TILE;

interface Call {
  readonly name: string;
  readonly args: unknown[];
}

function recorder(): { ctx: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {};
  const ctx = new Proxy(props, {
    get(target, prop: string) {
      if (prop in target) return target[prop];
      return (...args: unknown[]) => calls.push({ name: prop, args });
    },
    set(target, prop: string, value: unknown) {
      target[prop] = value;
      calls.push({ name: `set ${prop}`, args: [value] });
      return true;
    }
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

function level(links: SignalLink[], extra: Partial<CompiledLevel> = {}): CompiledLevel {
  const terrain = Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => 'floor'));
  terrain[COUNTER.y][COUNTER.x] = 'signal_counter_4';
  terrain[PLATE.y][PLATE.x] = 'signal_plate';
  terrain[DOOR.y][DOOR.x] = 'toggle_wall_closed';
  terrain[6][COUNTER.x] = 'toggle_wall_closed';
  return {
    id: 'counter-render',
    number: 1,
    password: 'TEST',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 1, y: 1, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: [],
    signalLinks: links,
    ...extra
  };
}

const wire = (from: typeof PLATE, to: typeof PLATE, port?: string): SignalLink => ({
  fromX: from.x,
  fromY: from.y,
  toX: to.x,
  toY: to.y,
  ...(port === undefined ? {} : { port })
});

function draw(compiled: CompiledLevel): Call[] {
  const engine = new GameEngine();
  engine.loadLevel(compiled);
  const pal = ConfigRegistry.getGame().palette;
  const env = {
    pal: () => pal,
    linkCasing: () => undefined,
    poweredSignalCells: () => engine.getPoweredSignalCells(),
    blockCellsWidth: () => SIZE,
    isBlockCovered: () => false
  } as unknown as LinkOverlayEnv;
  const { ctx, calls } = recorder();
  strokeSignalLinks(env, ctx, engine, null, true, 0, 0, TILE);
  return calls;
}

const points = (calls: Call[], name: 'moveTo' | 'lineTo'): number[][] =>
  calls.filter((c) => c.name === name).map((c) => c.args as number[]);

describe('counter marks in a native level', () => {
  beforeEach(() => loadTestConfigs());

  it('stops a wire at the edge of the counter it enters, and only there', () => {
    const calls = draw(level([wire(PLATE, COUNTER)]));
    // The floor cable, everything painted before the counter's plate.
    const cable = calls.slice(0, calls.findIndex((c) => c.name === 'arcTo') - 2);
    const along = [...points(cable, 'moveTo'), ...points(cable, 'lineTo')].map((p) => p[0]);
    expect(points(cable, 'moveTo')[0]).toEqual([centre(PLATE.x) + COUNTER_MARK.edgeInset * TILE, centre(PLATE.y)]);
    expect(Math.max(...along)).toBeCloseTo(centre(COUNTER.x) - COUNTER_MARK.edgeInset * TILE);
  });

  it('starts a wire at the edge of the counter it leaves', () => {
    const calls = draw(level([wire(COUNTER, DOOR)]));
    expect(points(calls, 'moveTo')[0][0]).toBeCloseTo(centre(COUNTER.x) + COUNTER_MARK.edgeInset * TILE);
  });

  it('keeps a diagonal wire outside the plate', () => {
    expect(counterEdgeInset(Math.SQRT1_2, Math.SQRT1_2)).toBeCloseTo(COUNTER_MARK.edgeInset * Math.SQRT2);
  });

  it.each([
    [undefined, 'plus'],
    ['in0', 'plus'],
    ['in1', 'minus']
  ])('marks the input %s with a %s beside its source', (port, sign) => {
    const signs = counterSigns({ fromX: 0, fromY: 0, toX: 200, toY: 0, port }, false, true, TILE, ARROW);
    expect(signs.map((s) => s.sign)).toEqual([sign]);
    expect(signs[0].x).toBeCloseTo(COUNTER_MARK.sourceSignAlong * TILE);
    expect(signs[0].y).toBeCloseTo(COUNTER_MARK.sourceSignOffset * TILE);
  });

  it('keeps the input sign by the arrow head when the source is a counter', () => {
    const signs = counterSigns({ fromX: 0, fromY: 0, toX: 200, toY: 0, port: 'in1' }, true, true, TILE, ARROW);
    expect(signs[0].sign).toBe('minus');
    expect(signs[0].x).toBeGreaterThan(100);
  });

  it.each([
    [undefined, 'plus'],
    ['out0', 'plus'],
    ['out1', 'minus']
  ])('marks the output %s with a %s where the wire starts', (port, sign) => {
    const signs = counterSigns({ fromX: 0, fromY: 0, toX: 200, toY: 0, port }, true, false, TILE, ARROW);
    expect(signs.map((s) => s.sign)).toEqual([sign]);
    expect(signs[0].x).toBeLessThan(100);
  });

  it('keeps apart the signs of inputs from four sides, and of two neighbouring counters', () => {
    const inputs = [[-200, 0], [200, 0], [0, -200], [0, 200]].flatMap(([fromX, fromY]) =>
      counterSigns({ fromX, fromY, toX: 0, toY: 0 }, false, true, TILE, ARROW)
    );
    const carry = counterSigns({ fromX: 0, fromY: 0, toX: TILE, toY: 0 }, true, true, TILE, ARROW);
    for (const signs of [inputs, carry]) {
      for (const [i, a] of signs.entries()) {
        for (const b of signs.slice(i + 1)) expect(signsOverlap(a, b, TILE)).toBe(false);
      }
    }
  });

  it('spaces along the wire the signs of one source whose wires leave nearly the same way', () => {
    const signs = [[160, -80, 'in1'], [120, -80, 'in0'], [120, -80, 'in0']].flatMap(([toX, toY, port]) =>
      counterSigns({ fromX: 0, fromY: 0, toX: toX as number, toY: toY as number, port: port as string }, false, true, TILE, ARROW)
    );
    expect(signsOverlap(signs[0], signs[1], TILE)).toBe(true);
    const spaced = spaceSigns(signs, TILE);
    expect(spaced[0]).toEqual(signs[0]);
    for (const [i, a] of spaced.entries()) {
      for (const b of spaced.slice(i + 1)) expect(signsOverlap(a, b, TILE)).toBe(false);
    }
    expect(Math.hypot(spaced[1].x, spaced[1].y)).toBeGreaterThan(Math.hypot(signs[1].x, signs[1].y));
  });

  it('hands the ports of the wires to the drawing', () => {
    const engine = new GameEngine();
    engine.loadLevel(level([wire(PLATE, COUNTER, 'in1')]));
    expect(engine.getSignalLinks()?.[0].port).toBe('in1');
  });

  it('paints the digit over a wire that crosses the counter', () => {
    const calls = draw(level([wire(PLATE, DOOR), wire(COUNTER, { x: COUNTER.x, y: 6 })]));
    const digitAt = calls.findIndex((c) => c.name === 'set strokeStyle' && c.args[0] === ConfigRegistry.getGame().palette.counterDigit);
    const crossingAt = calls.findIndex((c) => c.name === 'lineTo' && (c.args[0] as number) > centre(COUNTER.x));
    expect(crossingAt).toBeGreaterThan(-1);
    expect(digitAt).toBeGreaterThan(crossingAt);
    const core = ConfigRegistry.getGame().palette.cableCoreIdle;
    expect(calls.findIndex((c) => c.name === 'set strokeStyle' && c.args[0] === core)).toBeGreaterThan(-1);
    expect(calls.slice(digitAt).filter((c) => c.args[0] === core)).toEqual([]);
  });

  it('draws no plate, sign or trimmed wire under an imported rule set', () => {
    const calls = draw(level([wire(PLATE, COUNTER), wire(COUNTER, DOOR, 'out1')], { rulesFlavor: 'cc' }));
    expect(calls.some((c) => c.args[0] === ConfigRegistry.getGame().palette.counterDigit)).toBe(false);
    expect(points(calls, 'moveTo')).toEqual([
      [centre(PLATE.x), centre(PLATE.y)],
      [centre(COUNTER.x), centre(COUNTER.y)]
    ]);
    expect(points(calls, 'lineTo')).toEqual([
      [centre(COUNTER.x), centre(COUNTER.y)],
      [centre(DOOR.x), centre(DOOR.y)]
    ]);
  });
});

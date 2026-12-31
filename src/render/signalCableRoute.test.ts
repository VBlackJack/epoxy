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

import { beforeAll, describe, expect, it } from 'vitest';
import encyclopediaJson from '../../public/configs/excavation-encyclopedia.json';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { compileArchetypeBlueprint, type EncyclopediaArchetype } from '../config/excavationEncyclopedia';
import { GameEngine } from '../core/GameEngine';
import { parseSignalPort } from '../core/signalPorts';
import type { CompiledLevel, SignalLink } from '../core/types';
import { loadTestConfigs } from '../test/loadTestConfigs';
import {
  CABLE_MAX_EXPANDED,
  CABLE_MAX_LINKS,
  layoutSignalCables,
  signalCablesOf,
  type CableLayout,
  type CablePoint,
  type CableRoute
} from './signalCableRoute';

/** Campaign levels with signal links, plus the one of the encyclopedia. */
const BUNDLED_LEVELS_WITH_LINKS = 117;
const MAX_CORNERS = 10;
const MAX_EXPANDED_BUNDLED = CABLE_MAX_EXPANDED / 2;
const SOURCE_COUNT = 5;
const LARGE_SIDE = 128;
/** One link across an open floor of LARGE_SIDE cells stays far below the state cap. */
const MAX_EXPANDED_LONG_LINK = 5_000;
const DENSE_SIDE = 32;
const DENSE_LINKS = 16;
/** Bundled routes that cannot keep off the exit, by level id. */
const OVER_THE_EXIT: readonly string[] = [];
/** Bundled routes that cannot help turning under a block or the player, by level id. */
const COVERED_CORNERS: readonly string[] = [];

interface Wired {
  readonly level: CompiledLevel;
  readonly links: readonly SignalLink[];
}

function wired(level: CompiledLevel): Wired {
  const engine = new GameEngine();
  engine.loadLevel(level);
  return { level, links: engine.getSignalLinks() ?? [] };
}

function bundledLevels(): Wired[] {
  const archetypes = (encyclopediaJson as unknown as { archetypes: EncyclopediaArchetype[] }).archetypes;
  return [
    ...ConfigRegistry.getCitadelLevels(),
    ...ConfigRegistry.getLaboratoryLevels(),
    ...ConfigRegistry.getPowerLevels(),
    ...ConfigRegistry.getTreasureLevels(),
    ...archetypes.map((archetype, index) => compileArchetypeBlueprint(archetype, index))
  ]
    .filter((level) => (level.signalLinks ?? []).length > 0)
    .map(wired);
}

const cellOf = (p: CablePoint): string | undefined => (p.x % 2 === 1 && p.y % 2 === 1 ? `${(p.x - 1) / 2},${(p.y - 1) / 2}` : undefined);
const key = (p: CablePoint): string => `${p.x},${p.y}`;

/** What a bundled map adds to the promises: its objects, its gates, its beams and what stands on its floor. */
function mapFaults({ level, links }: Wired, layout: CableLayout): { faults: string[]; exit: boolean; covered: boolean } {
  const found: string[] = [];
  let exit = false;
  let covered = false;
  const hiding = new Set(
    [...level.entities.filter((e) => ConfigRegistry.getEntityDef(e.type)?.kind === 'block'), level.playerStart].map((e) => `${e.x},${e.y}`)
  );
  layout.routes.forEach((route, index) => {
    const l = links[index];
    const name = `${l.fromX},${l.fromY}>${l.toX},${l.toY}`;
    const path = nodes(route!);
    for (const p of path.slice(1, -1)) {
      const cell = cellOf(p);
      if (cell !== undefined) {
        const [x, y] = cell.split(',').map(Number);
        const tile = ConfigRegistry.getTile(level.terrain[y][x]);
        if (tile.category === 'mechanisms' && tile.railSides === undefined) found.push(`${name} runs through the ${level.terrain[y][x]} at ${cell}`);
        if (tile.isLevelExit) exit = true;
      }
    }
    path.forEach((p, i) => {
      if (p.x % 2 !== 1 || p.y % 2 !== 0 || p.y / 2 >= level.terrain.length) return;
      const tile = ConfigRegistry.getTile(level.terrain[p.y / 2][(p.x - 1) / 2]);
      if (tile.holdDoorOpen === undefined && tile.laserGateOpen === undefined) return;
      const enters = i === path.length - 2 && path[i + 1].y === p.y + 1 && path[i - 1].y === p.y - 1;
      if (!enters) found.push(`${name} runs along the stripe at ${key(p)}`);
    });
    if (route!.beamed !== undefined) found.push(`${name} runs along a beam`);
    if (route!.points.slice(1, -1).some((p) => hiding.has(cellOf(p) ?? ''))) covered = true;
  });
  return { faults: found, exit, covered };
}

/** A room of floor with the given cells replaced. */
function room(width: number, height: number, cells: Record<string, string>, id = 'room'): CompiledLevel {
  const terrain = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => cells[`${x},${y}`] ?? 'floor'));
  return {
    id,
    number: 1,
    password: 'ROOM',
    timeLimitSeconds: 0,
    chipsRequired: 0,
    playerStart: { x: 0, y: 0, dir: 'S' },
    terrain,
    items: terrain.map((row) => row.map(() => null)),
    entities: [],
    trapLinks: [],
    cloneLinks: []
  };
}

const link = (fromX: number, fromY: number, toX: number, toY: number, port?: string): SignalLink => ({
  fromX,
  fromY,
  toX,
  toY,
  ...(port === undefined ? {} : { port })
});

/** Every lattice node of a route, corner to corner. */
function nodes(route: CableRoute): CablePoint[] {
  const result: CablePoint[] = [route.points[0]];
  for (let i = 1; i < route.points.length; i++) {
    const from = route.points[i - 1];
    const to = route.points[i];
    const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
    for (let step = 1; step <= length; step++) {
      result.push({ x: from.x + Math.sign(to.x - from.x) * step, y: from.y + Math.sign(to.y - from.y) * step });
    }
  }
  return result;
}

const netOf = (l: SignalLink): string => `${l.fromX},${l.fromY},${parseSignalPort(l.port).out ?? 0}`;
const centre = (x: number, y: number): CablePoint => ({ x: x * 2 + 1, y: y * 2 + 1 });

/** The promises every layout keeps, whatever the map; returns what is broken. */
function faults(links: readonly SignalLink[], layout: CableLayout): string[] {
  const found: string[] = [];
  const devices = new Set(links.flatMap((l) => [`${l.fromX * 2 + 1},${l.fromY * 2 + 1}`, `${l.toX * 2 + 1},${l.toY * 2 + 1}`]));
  const ways = new Map<string, string>();
  layout.routes.forEach((route, index) => {
    const l = links[index];
    const name = `${l.fromX},${l.fromY}>${l.toX},${l.toY}`;
    if (route === undefined) {
      found.push(`${name} has no route`);
      return;
    }
    const last = route.points[route.points.length - 1];
    const before = route.points[route.points.length - 2];
    const start = centre(l.fromX, l.fromY);
    const end = centre(l.toX, l.toY);
    if (route.points[0].x !== start.x || route.points[0].y !== start.y) found.push(`${name} does not leave its source`);
    if (last.x !== end.x || last.y !== end.y) found.push(`${name} does not reach its target`);
    if (Math.abs(last.x - before.x) + Math.abs(last.y - before.y) < 2) found.push(`${name} turns at its target`);
    if (route.points.some((p, i) => i > 0 && p.x !== route.points[i - 1].x && p.y !== route.points[i - 1].y)) {
      found.push(`${name} runs aslant`);
    }
    const path = nodes(route);
    layout.routes.forEach((other, j) => {
      if (j === index || other === undefined) return;
      const theirs = links[j];
      const sameNet = netOf(theirs) === netOf(l);
      if (sameNet && theirs.toX === l.toX && theirs.toY === l.toY) return;
      const way = nodes(other);
      // Another net keeps off both marks; a sibling keeps off the chevron.
      const marks = sameNet ? [way[way.length - 2]] : [way[1], way[way.length - 2]];
      const passed = new Set(path.slice(1, -1).map(key));
      if (marks.some((mark) => passed.has(key(mark)))) found.push(`${name} runs over a mark of ${theirs.fromX},${theirs.fromY}>${theirs.toX},${theirs.toY}`);
    });
    for (let i = 1; i < path.length; i++) {
      if (i < path.length - 1 && devices.has(`${path[i].x},${path[i].y}`)) found.push(`${name} runs through a device`);
      const way = [`${path[i - 1].x},${path[i - 1].y}`, `${path[i].x},${path[i].y}`].sort().join(' ');
      if ((ways.get(way) ?? netOf(l)) !== netOf(l)) found.push(`${name} shares ${way} with another net`);
      ways.set(way, netOf(l));
    }
  });
  return found;
}

describe('signal cable routes', () => {
  let levels: Wired[] = [];
  beforeAll(() => {
    loadTestConfigs();
    levels = bundledLevels();
  });

  it('lays every bundled level out without a fault', () => {
    expect(levels.length).toBeGreaterThanOrEqual(BUNDLED_LEVELS_WITH_LINKS);
    for (const { level, links } of levels) {
      const layout = layoutSignalCables(level, links);
      expect(layout, level.id).toBeDefined();
      expect(layout!.routes, level.id).toHaveLength(links.length);
      expect(faults(links, layout!), level.id).toEqual([]);
      expect(layout!.expanded, level.id).toBeLessThan(MAX_EXPANDED_BUNDLED);
      for (const route of layout!.routes) {
        expect(route!.points.length - 2, level.id).toBeLessThanOrEqual(MAX_CORNERS);
      }
    }
  });

  it('keeps every bundled cable off objects, gate stripes, beams, exits and covered corners', () => {
    const exits = new Set<string>();
    const corners = new Set<string>();
    for (const entry of levels) {
      const result = mapFaults(entry, layoutSignalCables(entry.level, entry.links)!);
      expect(result.faults, entry.level.id).toEqual([]);
      if (result.exit) exits.add(entry.level.id);
      if (result.covered) corners.add(entry.level.id);
    }
    expect([...exits]).toEqual(OVER_THE_EXIT);
    expect([...corners]).toEqual(COVERED_CORNERS);
  });

  it('searches few states for one long link on a large floor', () => {
    const last = LARGE_SIDE - 1;
    const layout = layoutSignalCables(room(LARGE_SIDE, LARGE_SIDE, {}), [link(0, 1, last, last)])!;
    expect(layout.routes[0]).toBeDefined();
    expect(layout.expanded).toBeLessThan(MAX_EXPANDED_LONG_LINK);
  });

  it('keeps the arrows of a level over the state cap', () => {
    const links = Array.from({ length: DENSE_LINKS }, (_, i) => link(1 + i, 1, DENSE_SIDE - 2 - i, DENSE_SIDE - 2));
    const floor = room(DENSE_SIDE, DENSE_SIDE, {});
    const full = layoutSignalCables(floor, links, Number.POSITIVE_INFINITY)!;
    expect(layoutSignalCables(floor, links, full.expanded / 4)).toBeUndefined();
  });

  it('keeps the whole first pass when the cap runs out while rerouting', () => {
    const links = Array.from({ length: DENSE_LINKS }, (_, i) => link(1 + i, 1, DENSE_SIDE - 2 - i, DENSE_SIDE - 2));
    const floor = room(DENSE_SIDE, DENSE_SIDE, {});
    const full = layoutSignalCables(floor, links, Number.POSITIVE_INFINITY)!;
    // One state short of the whole work stops in the second pass.
    const short = layoutSignalCables(floor, links, full.expanded - 1)!;
    const shorter = layoutSignalCables(floor, links, full.expanded - 1_000)!;
    expect(short.routes.every((route) => route !== undefined)).toBe(true);
    expect(short.expanded).toBeGreaterThan(full.expanded - 1);
    expect(shorter.routes).toEqual(short.routes);
  });

  it('forbids two nets one way, even where that is the cheapest', () => {
    const links = [link(1, 0, 5, 0), link(6, 0, 2, 0)];
    expect(faults(links, layoutSignalCables(room(7, 1, {}), links)!)).toEqual([]);
  });

  it('keeps a branch a whole cell before the chevron of a sibling', () => {
    const links = [link(0, 1, 3, 1), link(0, 1, 6, 1)];
    expect(faults(links, layoutSignalCables(room(7, 4, {}), links)!)).toEqual([]);
  });

  it('starts a far cable on another side than the neighbour link of its net', () => {
    const links = [link(1, 1, 2, 1), link(1, 1, 5, 1)];
    const layout = layoutSignalCables(room(7, 4, {}), links)!;
    expect(faults(links, layout)).toEqual([]);
    expect(nodes(layout.routes[1]!)[1]).not.toEqual(nodes(layout.routes[0]!)[1]);
  });

  it('enters a coloured gate from the side, and keeps its tip on the border when only the top is open', () => {
    const open = layoutSignalCables(room(5, 5, { '2,2': 'hold_door_red_closed' }), [link(2, 0, 2, 2)])!;
    expect(nodes(open.routes[0]!).at(-2)).not.toEqual({ x: 5, y: 4 });
    // Between neighbours there is no other side to choose.
    const forced = layoutSignalCables(room(5, 5, { '2,2': 'hold_door_red_closed' }), [link(2, 1, 2, 2)])!;
    expect(forced.routes[0]!.tipOnBorder).toBe(true);
  });

  it('crosses a beam and does not run along it', () => {
    const layout = layoutSignalCables(room(7, 5, { '0,2': 'laser_emitter_e' }), [link(1, 2, 5, 2)])!;
    expect(layout.routes[0]!.beamed).toBeUndefined();
  });

  it('gives the same routes for the same level', () => {
    for (const { level, links } of levels) {
      expect(layoutSignalCables(structuredClone(level), links), level.id).toEqual(layoutSignalCables(level, links));
    }
  });

  it('marks neighbour cells as adjacent and runs straight between them', () => {
    const layout = layoutSignalCables(room(5, 3, {}), [link(1, 1, 2, 1)]);
    expect(layout!.routes[0]).toMatchObject({ adjacent: true, points: [centre(1, 1), centre(2, 1)], hops: [], branches: [] });
  });

  it('brings five inputs to one gate, sharing only when the four sides are taken', () => {
    const links = Array.from({ length: SOURCE_COUNT }, (_, i) => link(i * 2, 6, 4, 3));
    const layout = layoutSignalCables(room(9, 7, {}), links)!;
    expect(layout.routes.every((route) => route !== undefined)).toBe(true);
    const sides = layout.routes.map((route) => JSON.stringify(nodes(route!).at(-2)));
    expect(new Set(sides).size).toBe(SOURCE_COUNT - 1);
  });

  it('still reaches a device walled in on every side', () => {
    const walls = { '3,0': 'wall', '2,1': 'wall', '4,1': 'wall', '3,2': 'wall' };
    const links = [link(0, 3, 3, 1)];
    expect(faults(links, layoutSignalCables(room(6, 4, walls), links)!)).toEqual([]);
  });

  it('keeps two output ports of one pair apart and arrives by two sides', () => {
    const links = [link(1, 2, 5, 2, 'out0>in0'), link(1, 2, 5, 2, 'out1>in1')];
    const layout = layoutSignalCables(room(7, 5, {}), links)!;
    expect(faults(links, layout)).toEqual([]);
    expect(nodes(layout.routes[0]!).at(-2)).not.toEqual(nodes(layout.routes[1]!).at(-2));
  });

  it('lays two opposite links side by side', () => {
    const links = [link(1, 1, 4, 1), link(4, 1, 1, 1)];
    expect(faults(links, layoutSignalCables(room(6, 3, {}), links)!)).toEqual([]);
  });

  it('shares a trunk within a net and marks where it splits', () => {
    const links = [link(0, 2, 5, 2), link(0, 2, 5, 0)];
    const layout = layoutSignalCables(room(7, 5, {}), links)!;
    expect(faults(links, layout)).toEqual([]);
    expect(layout.routes.flatMap((route) => route!.branches)).toHaveLength(1);
  });

  it('bridges one cable over another at a right angle', () => {
    const links = [link(0, 2, 6, 2), link(3, 0, 3, 4)];
    const layout = layoutSignalCables(room(7, 5, {}), links)!;
    expect(layout.routes[0]!.hops).toEqual([]);
    expect(layout.routes[1]!.hops).toEqual([centre(3, 2)]);
  });

  it('keeps the arrows of a level over the link cap', () => {
    const links = Array.from({ length: CABLE_MAX_LINKS + 1 }, () => link(0, 0, 2, 0));
    expect(layoutSignalCables(room(4, 2, {}), links)).toBeUndefined();
  });

  it('leaves the arrow to a link that has no way', () => {
    const layout = layoutSignalCables(room(4, 2, {}), [link(1, 0, 1, 0), link(0, 1, 3, 1)])!;
    expect(layout.routes[0]).toBeUndefined();
    expect(layout.routes[1]).toBeDefined();
  });

  it('caches by level object, so the same id with other walls is routed again', () => {
    const links = [link(0, 1, 4, 1)];
    const open = room(5, 3, {});
    const blocked = room(5, 3, { '1,1': 'wall', '2,1': 'wall', '3,1': 'wall' });
    expect(signalCablesOf(open, links)).toBe(signalCablesOf(open, links));
    expect(signalCablesOf(blocked, links)!.routes).not.toEqual(signalCablesOf(open, links)!.routes);
  });
});

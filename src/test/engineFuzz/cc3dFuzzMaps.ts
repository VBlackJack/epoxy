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

import { cc3dLevel, stacked, terrain, type GlyphMeaning } from '../../core/cc3d/cc3dTestMaps';
import type { Cc3dMobKind } from '../../core/cc3d/model';
import type { CompiledLevel, Direction } from '../../core/types';

/**
 * The synthetic CC3D maps of the engine fuzz: small rooms built from glyph rows, each one crowded with one family of mechanics so a
 * short walk reaches them. No licensed level is used. A map is loaded on demand (the level is built when asked for).
 */

/** The corpus group name of these maps, for the deep tier filter. */
export const CC3D_FUZZ_GROUP = 'cc3d-synthetic';
/** Time limit, in seconds, of the map that ends by the clock. */
const TIMED_MAP_SECONDS = 4;

/** One map of the corpus, in the shape the fuzz tiers walk. */
export interface Cc3dFuzzEntry {
  group: string;
  id: string;
  load: () => Promise<CompiledLevel>;
}

interface MapDefinition {
  id: string;
  rows: string[];
  glyphs?: Record<string, GlyphMeaning>;
  timeLimitSeconds?: number;
}

function mob(kind: Cc3dMobKind, dir: Direction = 'N'): GlyphMeaning {
  return { mob: { kind, dir } };
}

function machine(dir: Direction, template: Cc3dMobKind): GlyphMeaning {
  return { stack: [{ kind: 'floor' }, { kind: 'clone_machine', dir }], mob: { kind: template, dir } };
}

const PLATE_GREEN = stacked({ kind: 'floor' }, { kind: 'plate', color: 'green' });
const PLATE_RED = stacked({ kind: 'floor' }, { kind: 'plate', color: 'red' });
const HOLD_GREEN = stacked({ kind: 'floor' }, { kind: 'hold_door', color: 'green', open: false });
const HOLD_RED = stacked({ kind: 'floor' }, { kind: 'hold_door', color: 'red', open: false });
const TOGGLE_CONTROL = stacked({ kind: 'floor' }, { kind: 'toggle_control', color: 'green' });
const TRAP = stacked({ kind: 'floor' }, { kind: 'trap' });
const TRAP_CONTROL = stacked({ kind: 'floor' }, { kind: 'trap_control' });
const CLONE_SWITCH = stacked({ kind: 'floor' }, { kind: 'clone_switch' });
const GOLEM_CONTROL_BLUE = stacked({ kind: 'floor' }, { kind: 'golem_control_blue' });
const GOLEM_CONTROL_YELLOW = stacked({ kind: 'floor' }, { kind: 'golem_control_yellow' });
const LASER_CONTROLLER = stacked({ kind: 'floor' }, { kind: 'laser_controller' });
const SLIME_OMNI: GlyphMeaning = { stack: [{ kind: 'slime' }], mob: { kind: 'omni', dir: 'N' } };

const MAPS: MapDefinition[] = [
  {
    id: 'cc3d_fuzz_pickups',
    rows: [
      '##############',
      '#@.rIuygiD.G.#',
      '#.#1#2#3#4#A.#',
      '#.OWFTSe..N#n#',
      '#PQV.i.....X.#',
      '#.2.3.a.o.s..#',
      '##############'
    ]
  },
  {
    id: 'cc3d_fuzz_floors',
    rows: [
      '##############',
      '#@.>>>v.IIIII#',
      '#.^.#.v.I.Z.I#',
      '#.^<<<<.IcIcI#',
      '#t..?.?..k..L#',
      '#.o.f.w.s.a..#',
      '#..t...k...X.#',
      '##############'
    ],
    glyphs: {
      c: terrain('ice_corner', { corner: ['N', 'E'] })
    }
  },
  {
    id: 'cc3d_fuzz_blocks',
    rows: [
      '##############',
      '#@.K.Z.C.W.W.#',
      '#..K.K.R.....#',
      '#.WC.....T...#',
      '#..Z..PQ..V..#',
      '#.FD..G..A.X.#',
      '##############'
    ],
    glyphs: {
      R: { mob: { kind: 'reflector', mirror: 'LU' } }
    }
  },
  {
    id: 'cc3d_fuzz_walkers',
    rows: [
      '##############',
      '#@...........#',
      '#.b..B.l..L..#',
      '#....#.......#',
      '#.G..#..y..Y.#',
      '#.......#....#',
      '#.M...n....N.#',
      '##############'
    ],
    glyphs: {
      b: mob('blinky', 'E'),
      B: mob('baby_blinky', 'S'),
      l: mob('limpa', 'W'),
      L: mob('limpy', 'N'),
      G: mob('legs_green', 'E'),
      y: mob('legs_red', 'S'),
      Y: mob('bouncer', 'W'),
      M: mob('walker', 'N'),
      n: mob('bouncer', 'E'),
      N: mob('walker', 'S')
    }
  },
  {
    id: 'cc3d_fuzz_hunters',
    rows: [
      '##############',
      '#@...........#',
      '#.o..s.S..p..#',
      '#.L..#.......#',
      '#....#..g..Y.#',
      '#..i.......K.#',
      '#.....b...u..#',
      '##############'
    ],
    glyphs: {
      o: SLIME_OMNI,
      s: mob('screamer', 'E'),
      S: mob('baby_screamer', 'S'),
      p: mob('snappy', 'W'),
      g: mob('golem_blue', 'N'),
      Y: mob('golem_yellow', 'W'),
      u: mob('nibble', 'E'),
      b: GOLEM_CONTROL_BLUE,
      i: GOLEM_CONTROL_YELLOW
    }
  },
  {
    id: 'cc3d_fuzz_devices',
    rows: [
      '###############',
      '#@.p.H.q.x.z..#',
      '#..K.##.#.##.##',
      '#.P.R.J.j.Bc..#',
      '#.....k.m.b..>#',
      '#.....#.#.##.##',
      '#.M.......n.^.#',
      '###############'
    ],
    glyphs: {
      p: PLATE_GREEN,
      P: PLATE_RED,
      H: HOLD_GREEN,
      R: HOLD_RED,
      J: stacked({ kind: 'floor' }, { kind: 'toggle_door', color: 'green', open: false }),
      j: stacked({ kind: 'floor' }, { kind: 'toggle_door', color: 'green', open: true }),
      B: TOGGLE_CONTROL,
      c: TOGGLE_CONTROL,
      x: TRAP,
      z: TRAP,
      q: TRAP_CONTROL,
      k: CLONE_SWITCH,
      b: CLONE_SWITCH,
      m: machine('S', 'block_ice'),
      n: machine('N', 'walker'),
      M: mob('walker', 'E')
    }
  },
  {
    id: 'cc3d_fuzz_lasers',
    rows: [
      '##############',
      '#@.c.........#',
      '#.....S......#',
      '#..R.....T...#',
      '#.....b.B.K..#',
      '#..s.......!.#',
      '#.....d....w.#',
      '##############'
    ],
    glyphs: {
      c: LASER_CONTROLLER,
      S: { stack: [{ kind: 'floor' }, { kind: 'laser_controller' }], mob: { kind: 'laser_shooter', dir: 'E' } },
      s: mob('laser_shooter', 'N'),
      R: { mob: { kind: 'reflector', mirror: 'DL' } },
      b: mob('bot_static', 'E'),
      B: mob('bot_cw', 'N'),
      d: mob('bot_ccw', 'W'),
      w: mob('bot_multi', 'S'),
      '!': mob('golem_yellow', 'W')
    }
  },
  {
    id: 'cc3d_fuzz_clock',
    rows: ['########', '#@.....#', '#.#.##.#', '#.....X#', '########'],
    timeLimitSeconds: TIMED_MAP_SECONDS
  },
  {
    id: 'cc3d_fuzz_exit',
    rows: ['#######', '#@.i..#', '#.###.#', '#..iX.#', '#######']
  }
];

/** Ids of the maps, in walk order. */
export const CC3D_FUZZ_MAP_IDS: readonly string[] = MAPS.map((map) => map.id);

/** Builds one map by id; throws for an id that is not in the corpus. */
export function buildCc3dFuzzMap(id: string): CompiledLevel {
  const map = MAPS.find((candidate) => candidate.id === id);
  if (map === undefined) throw new Error(`${id} is not a CC3D fuzz map`);
  return cc3dLevel(map.rows, { id: map.id, glyphs: map.glyphs, timeLimitSeconds: map.timeLimitSeconds });
}

/** Every synthetic map, as corpus entries. */
export function cc3dFuzzCorpus(): Cc3dFuzzEntry[] {
  return MAPS.map((map) => ({ group: CC3D_FUZZ_GROUP, id: map.id, load: () => Promise.resolve(buildCc3dFuzzMap(map.id)) }));
}

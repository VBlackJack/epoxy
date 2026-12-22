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

import { cc3dLevel, type GlyphMeaning } from '../../core/cc3d/cc3dTestMaps';
import {
  CC3D_BLOCKER_KINDS,
  CC3D_DEVICE_KINDS,
  CC3D_FLOOR_LIKE_KINDS,
  terrainClass,
  type Cc3dColor,
  type Cc3dItemKind,
  type Cc3dMobKind,
  type Cc3dTerrain,
  type Cc3dTerrainKind
} from '../../core/cc3d/model';
import { SeededRandom } from '../../core/Random';
import type { CompiledLevel, Direction } from '../../core/types';

/**
 * Random small CC3D maps for the differential fuzz: map `seed` and its moves depend on the seed alone, so two runs of
 * the same code play the same maps and their reports can be compared line by line.
 */

const MIN_WIDTH = 8;
const MAX_WIDTH = 13;
const MIN_HEIGHT = 5;
const MAX_HEIGHT = 8;
const MIN_FEATURES = 2;
const MAX_FEATURES = 6;
/** Share of the interior turned into loose walls. */
const MAX_WALL_SHARE = 0.12;
const CHANCE_MOB_ON_TRAP = 0.3;
const CHANCE_DOOR_OPEN = 0.5;
const CHANCE_RANDOM_FORCE = 0.25;
const CHANCE_PANELS = 0.5;
const CHANCE_FISH_EXTRA = 0.2;
const CHANCE_PLAIN_SOCKET = 0.7;
const CHANCE_SECOND_ORB = 0.5;
const CHANCE_SECOND_LAYER = 0.5;
/** Optional features a map of a family gets on top of the ones it always has. */
const MIN_FAMILY_EXTRAS = 1;
const MAX_FAMILY_EXTRAS = 3;
const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];
const STEP: Readonly<Record<Direction, readonly [number, number]>> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const COLORS: readonly Cc3dColor[] = ['red', 'blue', 'yellow', 'green'];
const MIRRORS: readonly string[] = ['LU', 'DL', 'UR', 'RD'];
const MONSTERS: readonly Cc3dMobKind[] = [
  'walker', 'legs_green', 'legs_red', 'blinky', 'baby_blinky', 'limpa', 'limpy', 'bouncer', 'omni', 'screamer', 'baby_screamer', 'snappy', 'nibble'
];
const BOTS: readonly Cc3dMobKind[] = ['bot_static', 'bot_cw', 'bot_ccw', 'bot_multi'];
const BLOCKS: readonly Cc3dMobKind[] = ['block_dirt', 'block_ice', 'block_color'];
const ORBS: readonly Cc3dItemKind[] = ['orb_ice', 'orb_force', 'orb_fire', 'orb_water', 'orb_speed'];
const HAZARDS: readonly Cc3dTerrainKind[] = ['water', 'fire', 'slime'];
const GROUNDS: readonly Cc3dTerrainKind[] = ['dirt', 'gravel', 'sand', 'turtle'];
const WALLISH: readonly Cc3dTerrainKind[] = ['false_wall', 'appearing_wall', 'push_up_wall'];
const MOVE_SALT = 'cc3d-fuzz-moves';
const MAP_SALT = 'cc3d-fuzz-map';
/** Glyphs the generator may give to a cell meaning; `#`, `.` and `@` keep their base meaning. */
const GLYPH_POOL = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!$%&*+,-/:;<=>?^_|~(){}[]';
const WALL_GLYPH = '#';
const FLOOR_GLYPH = '.';
const PLAYER_GLYPH = '@';

export interface FuzzMap {
  seed: number;
  rows: string[];
  glyphs: Record<string, GlyphMeaning>;
  /** The feature families placed on the map, sorted. */
  features: string[];
  level: CompiledLevel;
}

/**
 * Sets of maps aimed at one mechanism, each with its own features and random stream, so that adding one leaves the maps
 * of the base set and of the other families as they are.
 */
export const FUZZ_FAMILIES = ['speed-orb', 'laser-room', 'legs-plates', 'slide-start', 'first-side-wall', 'stacked', 'floor-start'] as const;
export type FuzzFamily = (typeof FUZZ_FAMILIES)[number];

/** The moves of a map: one direction per letter, drawn from its seed. */
export function fuzzMoves(seed: number, count: number, family?: FuzzFamily): Direction[] {
  const key = family === undefined ? `${seed}` : `${family}:${seed}`;
  const random = new SeededRandom(SeededRandom.seedFromString(`${MOVE_SALT}:${key}`));
  return Array.from({ length: count }, () => DIRECTIONS[random.nextInt(0, DIRECTIONS.length - 1)]);
}

class Board {
  /** Interior cells, row major; null is plain floor. */
  public readonly cells: Array<GlyphMeaning | null>;
  private readonly used = new Set<number>();

  constructor(
    public readonly width: number,
    public readonly height: number,
    public readonly random: SeededRandom
  ) {
    this.cells = new Array<GlyphMeaning | null>(width * height).fill(null);
  }

  public pick<T>(list: readonly T[]): T {
    return list[this.random.nextInt(0, list.length - 1)];
  }

  public chance(probability: number): boolean {
    return this.random.next() < probability;
  }

  public claim(index: number, meaning: GlyphMeaning | null): void {
    this.used.add(index);
    this.cells[index] = meaning;
  }

  /** A random unused cell, or -1 when the board is full. */
  public free(): number {
    const open: number[] = [];
    for (let i = 0; i < this.cells.length; i++) if (!this.used.has(i)) open.push(i);
    return open.length === 0 ? -1 : this.pick(open);
  }

  /** Puts a meaning on a random unused cell. */
  public place(meaning: GlyphMeaning): void {
    const index = this.free();
    if (index >= 0) this.claim(index, meaning);
  }

  /** The unused cells beside a cell. */
  private freeBeside(index: number): number[] {
    return DIRECTIONS.map((dir) => this.beside(index, dir)).filter((other) => other >= 0 && !this.used.has(other));
  }

  /** The cell beside another one, or -1 outside the board. */
  private beside(index: number, dir: Direction): number {
    const x = (index % this.width) + STEP[dir][0];
    const y = Math.floor(index / this.width) + STEP[dir][1];
    return x < 0 || y < 0 || x >= this.width || y >= this.height ? -1 : y * this.width + x;
  }

  /** Puts a meaning on a random unused cell beside another one, when there is one. */
  public placeBeside(index: number, meaning: GlyphMeaning): void {
    const open = this.freeBeside(index);
    if (open.length > 0) this.claim(this.pick(open), meaning);
  }

  /** Puts meanings along a straight line of unused cells, stopping at the edge or at a used cell. */
  public line(length: number, meaningAt: (dir: Direction, step: number) => GlyphMeaning): void {
    let index = this.free();
    const dir = this.pick(DIRECTIONS);
    for (let i = 0; i < length && index >= 0 && !this.used.has(index); i++) {
      this.claim(index, meaningAt(dir, i));
      index = this.beside(index, dir);
    }
  }
}

function on(kind: Cc3dTerrainKind, extra: Partial<Cc3dTerrain> = {}): GlyphMeaning {
  return { stack: [{ kind: 'floor' }, { kind, ...extra }] };
}

function base(kind: Cc3dTerrainKind, extra: Partial<Cc3dTerrain> = {}): GlyphMeaning {
  return { stack: [{ kind, ...extra }] };
}

function mob(board: Board, kind: Cc3dMobKind): GlyphMeaning {
  return {
    mob: {
      kind,
      dir: board.pick(DIRECTIONS),
      ...(kind === 'block_color' ? { color: board.pick(COLORS) } : {}),
      ...(kind === 'reflector' ? { mirror: board.pick(MIRRORS) } : {})
    }
  };
}

function times(board: Board, min: number, max: number, place: () => void): void {
  for (let i = board.random.nextInt(min, max); i > 0; i--) place();
}

interface Feature {
  name: string;
  weight: number;
  add: (board: Board) => void;
}

const FEATURES: readonly Feature[] = [
  {
    name: 'clone',
    weight: 6,
    add: (b) => {
      const template = mob(b, b.pick([...MONSTERS, ...BLOCKS, ...BOTS, 'golem_blue', 'golem_yellow', 'reflector']));
      b.place({ ...on('clone_machine', { dir: b.pick(DIRECTIONS) }), ...template });
      times(b, 1, 2, () => b.place(on('clone_switch')));
    }
  },
  {
    name: 'toggle',
    weight: 4,
    add: (b) => {
      const color = b.pick(COLORS);
      times(b, 1, 2, () => b.place(on('toggle_control', { color })));
      times(b, 1, 3, () => b.place(on('toggle_door', { color, open: b.chance(CHANCE_DOOR_OPEN) })));
    }
  },
  {
    name: 'hold',
    weight: 4,
    add: (b) => {
      const color = b.pick(COLORS);
      times(b, 1, 2, () => b.place(on('plate', { color })));
      times(b, 1, 2, () => b.place(on('hold_door', { color, open: false })));
    }
  },
  {
    name: 'trap',
    weight: 4,
    add: (b) => {
      b.place(on('trap_control'));
      times(b, 1, 2, () => b.place(b.chance(CHANCE_MOB_ON_TRAP) ? { ...on('trap'), ...mob(b, b.pick([...MONSTERS, ...BLOCKS])) } : on('trap')));
    }
  },
  {
    name: 'golem_blue',
    weight: 2,
    add: (b) => {
      times(b, 1, 2, () => b.place(on('golem_control_blue')));
      times(b, 1, 2, () => b.place(mob(b, 'golem_blue')));
    }
  },
  {
    name: 'golem_yellow',
    weight: 2,
    add: (b) => {
      times(b, 1, 2, () => b.place(on('golem_control_yellow')));
      times(b, 1, 2, () => b.place(mob(b, 'golem_yellow')));
    }
  },
  {
    name: 'teleport',
    weight: 4,
    add: (b) => {
      const kind = b.pick<Cc3dTerrainKind>(['teleport_red', 'teleport_blue']);
      times(b, 2, 3, () => b.place(base(kind)));
    }
  },
  { name: 'ice', weight: 4, add: (b) => b.line(b.random.nextInt(2, 5), () => base('ice')) },
  {
    name: 'ice_corner',
    weight: 2,
    add: (b) => {
      times(b, 1, 3, () => b.place(base('ice_corner', { corner: [b.pick<Direction>(['N', 'S']), b.pick<Direction>(['E', 'W'])] })));
      b.line(b.random.nextInt(1, 3), () => base('ice'));
    }
  },
  {
    name: 'force',
    weight: 4,
    add: (b) => {
      b.line(b.random.nextInt(2, 5), (dir) => base('force', { dir }));
      if (b.chance(CHANCE_RANDOM_FORCE)) b.place(base('force_random'));
    }
  },
  { name: 'blocks', weight: 6, add: (b) => times(b, 1, 3, () => b.place(mob(b, b.pick(BLOCKS)))) },
  { name: 'reflector', weight: 2, add: (b) => times(b, 1, 2, () => b.place(mob(b, 'reflector'))) },
  { name: 'bot', weight: 3, add: (b) => times(b, 1, 2, () => b.place(mob(b, b.pick(BOTS)))) },
  {
    name: 'laser',
    weight: 2,
    add: (b) => {
      b.place(mob(b, 'laser_shooter'));
      times(b, 1, 2, () => b.place(on('laser_controller')));
    }
  },
  { name: 'monster', weight: 8, add: (b) => times(b, 1, 3, () => b.place(mob(b, b.pick(MONSTERS)))) },
  { name: 'bomb', weight: 3, add: (b) => times(b, 1, 3, () => b.place(on('bomb'))) },
  {
    name: 'hazard',
    weight: 5,
    add: (b) => {
      const kind = b.pick(HAZARDS);
      times(b, 1, 4, () => b.place(base(kind)));
    }
  },
  {
    name: 'ground',
    weight: 4,
    add: (b) => {
      const kind = b.pick(GROUNDS);
      times(b, 1, 4, () => b.place(base(kind)));
    }
  },
  {
    name: 'wallish',
    weight: 4,
    add: (b) => {
      times(b, 1, 3, () => b.place(on(b.pick(WALLISH))));
      if (b.chance(CHANCE_PANELS)) times(b, 1, 3, () => b.place({ panels: [b.pick(DIRECTIONS)] }));
    }
  },
  {
    name: 'keys',
    weight: 3,
    add: (b) => {
      const color = b.pick(COLORS);
      times(b, 1, 2, () => b.place({ item: { kind: 'key', color } }));
      times(b, 1, 2, () => b.place(on('door', { color })));
    }
  },
  { name: 'orbs', weight: 4, add: (b) => times(b, 1, 3, () => b.place({ item: { kind: b.pick(ORBS) } })) },
  {
    name: 'fish',
    weight: 3,
    add: (b) => {
      times(b, 1, 3, () => b.place({ item: { kind: b.chance(CHANCE_FISH_EXTRA) ? 'fish_extra' : 'fish' } }));
      b.place(on(b.chance(CHANCE_PLAIN_SOCKET) ? 'socket' : 'socket_red'));
    }
  },
  {
    name: 'gates',
    weight: 2,
    add: (b) => {
      b.place(on(b.pick<Cc3dTerrainKind>(['gate_tools', 'gate_keys'])));
      b.place({ item: { kind: b.pick(ORBS) } });
    }
  }
];

function baseFeature(name: string): Feature {
  const found = FEATURES.find((feature) => feature.name === name);
  if (!found) throw new Error(`Unknown fuzz feature: ${name}`);
  return found;
}

/** A line of a sliding ground with something already standing on its first cell. */
function sliderLine(board: Board, ground: (dir: Direction) => GlyphMeaning, standing: GlyphMeaning): void {
  board.line(board.random.nextInt(2, 4), (dir, step) => (step === 0 ? { ...ground(dir), ...standing } : ground(dir)));
}

const ICE_GROUND = (): GlyphMeaning => base('ice');
const FORCE_GROUND = (dir: Direction): GlyphMeaning => base('force', { dir });
const RANDOM_FORCE_GROUND = (): GlyphMeaning => base('force_random');

/** Terrain kinds that need no colour, direction or corner of their own. */
const BARE_KINDS: ReadonlySet<string> = new Set(['floor', 'ice', 'water', 'fire', 'slime', 'dirt', 'gravel', 'sand', 'turtle', 'bomb', 'false_wall', 'appearing_wall', 'push_up_wall', 'socket', 'clone_switch', 'trap', 'trap_control', 'laser_controller', 'gate_tools', 'gate_keys']);
const STACK_BASES = (CC3D_FLOOR_LIKE_KINDS as readonly Cc3dTerrainKind[]).filter((kind) => BARE_KINDS.has(kind));
const STACK_LAYERS = ([...CC3D_DEVICE_KINDS, ...CC3D_BLOCKER_KINDS] as readonly Cc3dTerrainKind[]).filter((kind) => BARE_KINDS.has(kind));

/** A floor-like base with one or two layers on it, devices below blockers as the validator asks. */
function stacked(board: Board): Cc3dTerrain[] {
  const first = board.pick(STACK_LAYERS);
  const layers = [first];
  if (board.chance(CHANCE_SECOND_LAYER)) layers.push(board.pick(STACK_LAYERS.filter((kind) => kind !== first)));
  layers.sort((a, b) => (terrainClass(a) ?? 0) - (terrainClass(b) ?? 0));
  return [board.pick(STACK_BASES), ...layers].map((kind) => ({ kind }));
}

interface Family {
  /** Features every map of the family has. */
  always: ReadonlyArray<{ name: string; add: (board: Board, player: number) => void }>;
  extras: readonly Feature[];
}

const FAMILIES: Readonly<Record<FuzzFamily, Family>> = {
  'speed-orb': {
    always: [
      {
        name: 'speed_orb',
        add: (b, player) => {
          b.placeBeside(player, { item: { kind: 'orb_speed' } });
          if (b.chance(CHANCE_SECOND_ORB)) b.place({ item: { kind: 'orb_speed' } });
        }
      }
    ],
    extras: [
      { name: 'block_on_ice', weight: 1, add: (b) => sliderLine(b, ICE_GROUND, mob(b, b.pick(BLOCKS))) },
      { name: 'block_on_force', weight: 1, add: (b) => sliderLine(b, FORCE_GROUND, mob(b, b.pick(BLOCKS))) },
      baseFeature('clone'),
      baseFeature('monster')
    ]
  },
  'laser-room': {
    always: [baseFeature('laser')],
    extras: [
      baseFeature('reflector'),
      { name: 'gravel', weight: 1, add: (b) => times(b, 1, 4, () => b.place(base('gravel'))) },
      baseFeature('monster'),
      baseFeature('blocks')
    ]
  },
  'legs-plates': {
    always: [{ name: 'legs', add: (b) => times(b, 1, 3, () => b.place(mob(b, b.pick<Cc3dMobKind>(['legs_green', 'legs_red'])))) }],
    extras: [baseFeature('hold'), baseFeature('toggle'), baseFeature('wallish'), baseFeature('monster')]
  },
  'slide-start': {
    always: [
      {
        name: 'slider',
        add: (b) =>
          times(b, 1, 3, () =>
            sliderLine(b, b.pick([ICE_GROUND, FORCE_GROUND, RANDOM_FORCE_GROUND]), mob(b, b.pick([...MONSTERS, ...BLOCKS])))
          )
      }
    ],
    extras: [baseFeature('ice'), baseFeature('force'), baseFeature('blocks'), baseFeature('monster'), baseFeature('keys')]
  },
  'first-side-wall': {
    always: [
      {
        name: 'wall_beside_monster',
        add: (b) =>
          times(b, 1, 3, () => {
            const index = b.free();
            if (index < 0) return;
            b.claim(index, mob(b, b.pick(MONSTERS)));
            b.placeBeside(index, on('appearing_wall'));
          })
      }
    ],
    extras: [baseFeature('monster'), baseFeature('bomb'), baseFeature('ground')]
  },
  'floor-start': {
    always: [
      {
        name: 'floor_under_player',
        add: (b, player) => {
          const ground = b.pick([ICE_GROUND, FORCE_GROUND, RANDOM_FORCE_GROUND]);
          b.claim(player, ground(b.pick(DIRECTIONS)));
        }
      }
    ],
    extras: [baseFeature('ice'), baseFeature('force'), baseFeature('blocks'), baseFeature('monster')]
  },
  stacked: {
    always: [
      { name: 'stack', add: (b) => times(b, 2, 5, () => b.place({ stack: stacked(b) })) },
      {
        name: 'panel_on_terrain',
        add: (b) => times(b, 1, 3, () => b.place({ stack: [{ kind: b.pick(STACK_BASES) }], panels: [b.pick(DIRECTIONS)] }))
      }
    ],
    extras: [baseFeature('bomb'), baseFeature('blocks'), baseFeature('monster')]
  }
};

const TOTAL_WEIGHT = FEATURES.reduce((sum, feature) => sum + feature.weight, 0);

function pickFeature(random: SeededRandom): Feature {
  let ticket = random.next() * TOTAL_WEIGHT;
  for (const feature of FEATURES) {
    ticket -= feature.weight;
    if (ticket < 0) return feature;
  }
  return FEATURES[FEATURES.length - 1];
}

/** The rows of the board, walled in, with one glyph per distinct cell meaning. */
function toRows(board: Board, playerIndex: number): { rows: string[]; glyphs: Record<string, GlyphMeaning> } {
  // The base glyph of a wall has no floor under it, which the level validator refuses.
  const glyphs: Record<string, GlyphMeaning> = { [WALL_GLYPH]: on('wall') };
  const byMeaning = new Map<string, string>();
  const glyphOf = (meaning: GlyphMeaning): string => {
    if (meaning.stack?.length === 1 && meaning.stack[0].kind === 'wall') return WALL_GLYPH;
    const key = JSON.stringify(meaning);
    let glyph = byMeaning.get(key);
    if (glyph === undefined) {
      glyph = GLYPH_POOL[byMeaning.size];
      if (glyph === undefined) throw new Error('The CC3D fuzz generator ran out of glyphs');
      byMeaning.set(key, glyph);
      glyphs[glyph] = meaning;
    }
    return glyph;
  };
  const wall = WALL_GLYPH.repeat(board.width + 2);
  const rows = [wall];
  // A player who starts on something else than plain floor: the player glyph takes that meaning.
  const under = board.cells[playerIndex];
  if (under !== null) glyphs[PLAYER_GLYPH] = under;
  for (let y = 0; y < board.height; y++) {
    let row = WALL_GLYPH;
    for (let x = 0; x < board.width; x++) {
      const index = y * board.width + x;
      const meaning = board.cells[index];
      row += index === playerIndex ? PLAYER_GLYPH : meaning === null ? FLOOR_GLYPH : glyphOf(meaning);
    }
    rows.push(row + WALL_GLYPH);
  }
  rows.push(wall);
  return { rows, glyphs };
}

/** Puts the features of a map of the base set on the board and returns their names. */
function addBaseFeatures(board: Board): string[] {
  const features = new Set<string>();
  for (let i = board.random.nextInt(MIN_FEATURES, MAX_FEATURES); i > 0; i--) {
    const feature = pickFeature(board.random);
    features.add(feature.name);
    feature.add(board);
  }
  return [...features];
}

function addFamilyFeatures(board: Board, name: FuzzFamily, player: number): string[] {
  const family = FAMILIES[name];
  const features = new Set<string>([name]);
  for (const feature of family.always) {
    features.add(feature.name);
    feature.add(board, player);
  }
  for (let i = board.random.nextInt(MIN_FAMILY_EXTRAS, MAX_FAMILY_EXTRAS); i > 0; i--) {
    const feature = board.pick(family.extras);
    features.add(feature.name);
    feature.add(board);
  }
  return [...features];
}

/** Builds the map of a seed, of the base set or of a family. */
export function generateFuzzMap(seed: number, family?: FuzzFamily): FuzzMap {
  const random = new SeededRandom(family === undefined ? seed : SeededRandom.seedFromString(`${MAP_SALT}:${family}:${seed}`));
  const board = new Board(random.nextInt(MIN_WIDTH, MAX_WIDTH), random.nextInt(MIN_HEIGHT, MAX_HEIGHT), random);
  const playerIndex = board.free();
  board.claim(playerIndex, null);
  board.place(base('exit'));
  const features = family === undefined ? addBaseFeatures(board) : addFamilyFeatures(board, family, playerIndex);
  for (let i = Math.floor(random.next() * MAX_WALL_SHARE * board.cells.length); i > 0; i--) board.place(base('wall'));
  const { rows, glyphs } = toRows(board, playerIndex);
  const id = family === undefined ? `cc3d_fuzz_${seed}` : `cc3d_fuzz_${family}_${seed}`;
  return { seed, rows, glyphs, features: features.sort(), level: cc3dLevel(rows, { id, glyphs }) };
}

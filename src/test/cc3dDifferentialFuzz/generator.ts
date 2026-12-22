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
import type { Cc3dColor, Cc3dItemKind, Cc3dMobKind, Cc3dTerrain, Cc3dTerrainKind } from '../../core/cc3d/model';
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

/** The moves of a map: one direction per letter, drawn from its seed. */
export function fuzzMoves(seed: number, count: number): Direction[] {
  const random = new SeededRandom(SeededRandom.seedFromString(`${MOVE_SALT}:${seed}`));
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

  /** Puts meanings along a straight line of unused cells, stopping at the edge or at a used cell. */
  public line(length: number, meaningAt: (dir: Direction) => GlyphMeaning): void {
    let index = this.free();
    const dir = this.pick(DIRECTIONS);
    for (let i = 0; i < length && index >= 0 && !this.used.has(index); i++) {
      this.claim(index, meaningAt(dir));
      const x = (index % this.width) + STEP[dir][0];
      const y = Math.floor(index / this.width) + STEP[dir][1];
      index = x < 0 || y < 0 || x >= this.width || y >= this.height ? -1 : y * this.width + x;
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

/** Builds the map of a seed. */
export function generateFuzzMap(seed: number): FuzzMap {
  const random = new SeededRandom(seed);
  const board = new Board(random.nextInt(MIN_WIDTH, MAX_WIDTH), random.nextInt(MIN_HEIGHT, MAX_HEIGHT), random);
  const playerIndex = board.free();
  board.claim(playerIndex, null);
  board.place(base('exit'));
  const features = new Set<string>();
  for (let i = random.nextInt(MIN_FEATURES, MAX_FEATURES); i > 0; i--) {
    const feature = pickFeature(random);
    features.add(feature.name);
    feature.add(board);
  }
  for (let i = Math.floor(random.next() * MAX_WALL_SHARE * board.cells.length); i > 0; i--) board.place(base('wall'));
  const { rows, glyphs } = toRows(board, playerIndex);
  return { seed, rows, glyphs, features: [...features].sort(), level: cc3dLevel(rows, { id: `cc3d_fuzz_${seed}`, glyphs }) };
}

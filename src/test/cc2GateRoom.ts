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

import { GameEngine } from '../core/GameEngine';
import { convertCc2Map } from '../formats/cc2ToEpoxy';
import { actorTile, makeMap, modTile, put } from '../formats/cc2TestMaps';
import type { Cc2Map, Cc2Tile } from '../formats/cc2Model';

/**
 * Small CC2 rooms of logic gates written one character per cell, imported as a .c2m is, and the gate outputs they show tic by tic.
 * One character is one cell (the top row and the left column are x = 0, y = 0):
 *   #  wall                      .  floor                     1-9 a-f  floor with that wire mask (N 1, E 2, S 4, W 8)
 *   P  player on a floor, facing south        Q  player on a pink button (mask 1)       p  pink button (mask 1)
 *   q  pink button feeding the wire on its east (mask 2)      o  ball heading east on a floor
 *   L, R  ball heading west, east, on a pink button (mask 1)      l, r  glider heading west, east, on a pink button (mask 1)
 *   X, N, A  XOR, NAND, AND gate facing east      n  NAND gate facing north
 */

const WALL = 0x02;
const FLOOR = 0x01;
const PINK = 0x5e;
const GATE = 0x5c;
const PLAYER = 0x16;
const BALL = 0x35;
const GLIDER = 0x19;
const NORTH = 0;
const EAST = 1;
const SOUTH = 2;
const WEST = 3;
const WIRE_MASK_DIGITS = '123456789abcdef';
const PINK_MASK = 1;
const PINK_EAST_MASK = 2;
const GATE_AND = 0x04;
const GATE_XOR = 0x0c;
const GATE_NAND = 0x14;

const GATE_TILES: Record<string, number> = { X: GATE_XOR | EAST, N: GATE_NAND | EAST, n: GATE_NAND | NORTH, A: GATE_AND | EAST };

function cellTiles(ch: string): Cc2Tile[] {
  if (ch === '#') return [{ code: WALL }];
  if (ch === '.') return [{ code: FLOOR }];
  if (ch === 'P') return [actorTile(PLAYER, SOUTH), { code: FLOOR }];
  if (ch === 'Q') return [actorTile(PLAYER, SOUTH), modTile(PINK, PINK_MASK)];
  if (ch === 'p') return [modTile(PINK, PINK_MASK)];
  if (ch === 'q') return [modTile(PINK, PINK_EAST_MASK)];
  if (ch === 'o') return [actorTile(BALL, EAST), { code: FLOOR }];
  if (ch === 'L') return [actorTile(BALL, WEST), modTile(PINK, PINK_MASK)];
  if (ch === 'R') return [actorTile(BALL, EAST), modTile(PINK, PINK_MASK)];
  if (ch === 'l') return [actorTile(GLIDER, WEST), modTile(PINK, PINK_MASK)];
  if (ch === 'r') return [actorTile(GLIDER, EAST), modTile(PINK, PINK_MASK)];
  const gate = GATE_TILES[ch];
  if (gate !== undefined) return [modTile(GATE, gate)];
  const mask = WIRE_MASK_DIGITS.indexOf(ch) + 1;
  if (mask > 0) return [modTile(FLOOR, mask)];
  throw new Error(`unknown room character ${ch}`);
}

/** The map of a room written as rows of characters. */
export function gateRoomMap(rows: readonly string[]): Cc2Map {
  const placements = rows.flatMap((row, y) => [...row].map((ch, x) => put(x, y, ...cellTiles(ch))));
  return makeMap(rows[0].length, rows.length, placements);
}

/** The cell indices of the logic gates of a room. */
export function gateCells(rows: readonly string[]): number[] {
  const width = rows[0].length;
  return rows.flatMap((row, y) => [...row].flatMap((ch, x) => (GATE_TILES[ch] !== undefined ? [y * width + x] : [])));
}

/**
 * The gates on after each of `tics` tics, as the cell indices joined by a comma (empty text for none). With `keepSelfWires` false the
 * self wires of the import are dropped first, which is what the import did before rules version 92.
 */
export function gateOutputs(rows: readonly string[], tics: number, keepSelfWires: boolean): string[] {
  const { level } = convertCc2Map(gateRoomMap(rows), { file: 'room.c2m', order: 1, sha256: 'ab'.repeat(32) });
  if (!keepSelfWires && level.cc2 !== undefined) delete level.cc2.selfWires;
  const gates = new Set(gateCells(rows));
  const engine = new GameEngine();
  engine.loadLevel(level, 0);
  const seen: string[] = [];
  for (let tic = 0; tic < tics; tic++) {
    engine.tick();
    seen.push([...(engine.getPoweredSignalCells() ?? [])].filter((cell) => gates.has(cell)).sort((a, b) => a - b).join(','));
  }
  return seen;
}

/** Run-length form of a per-tic list: the tic where the value changes and the value, the first entry at tic 0. */
export function runLengths(seen: readonly string[]): Array<[number, string]> {
  const runs: Array<[number, string]> = [];
  seen.forEach((value, tic) => {
    if (runs.length === 0 || runs[runs.length - 1][1] !== value) runs.push([tic, value]);
  });
  return runs;
}

/** The per-tic list a run-length form stands for. */
export function expandRuns(runs: ReadonlyArray<readonly [number, string]>, tics: number): string[] {
  return Array.from({ length: tics }, (_, tic) => runs.filter(([from]) => from <= tic).pop()?.[1] ?? '');
}

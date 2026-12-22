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

import { convertCc3dLevel } from '../../core/cc3d/cc3dToEpoxy';
import { epoxyEngineIdOf, epoxyIdOf, type DifferentialPair } from '../../core/cc3d/cc3dToEpoxyDifferential';
import { fuzzMoves, generateFuzzMap, type FuzzFamily, type FuzzMap } from './generator';
import { fuzzSeed, runMode, type FuzzFrame, type FuzzMode } from './runner';

/** The text of one map and one mode: its rows and legend, the presses, and what both engines showed around the first mismatch. */

const FRAMES_BEFORE = 12;
const FRAMES_AFTER = 8;

function describeMap(map: FuzzMap): string[] {
  return [
    `rows (x from 0 left, y from 0 top; the outer ring is wall):`,
    ...map.rows.map((row, y) => `${String(y).padStart(2)} ${row}`),
    'legend (# wall, . floor, @ player on floor):',
    ...Object.entries(map.glyphs).map(([glyph, meaning]) => `  ${glyph} ${JSON.stringify(meaning)}`)
  ];
}

function playerOf(p: { x: number; y: number; alive: boolean; moveCooldown: number; isSliding: boolean; dir: string; deathReasonKey: string | null }): string {
  return `${p.x},${p.y} ${p.dir} cooldown ${p.moveCooldown}${p.isSliding ? ' sliding' : ''}${p.alive ? '' : ` DEAD ${String(p.deathReasonKey)}`}`;
}

/** What both engines show: the players, the entities and shots, and the cells that differ. */
function describeFrame({ at, pair, pressed }: FuzzFrame): string[] {
  const list = (entities: ReadonlyArray<{ type: string; x: number; y: number }>, typeOf: (e: { type: string; x: number; y: number }) => string): string =>
    entities.map((e) => `${typeOf(e)}@${e.x},${e.y}`).sort().join(' ');
  const cc3dTerrain = pair.rig.engine.getTerrain();
  const epoxyTerrain = pair.epoxy.getTerrain();
  const cells: string[] = [];
  cc3dTerrain.forEach((row, y) =>
    row.forEach((id, x) => {
      if (epoxyIdOf(id) !== epoxyEngineIdOf(epoxyTerrain[y][x])) cells.push(`${x},${y} ${id}/${epoxyTerrain[y][x]}`);
    })
  );
  const inventory = (keys: Record<string, number>, tools: Iterable<string>, chips: number): string =>
    `chips left ${chips} keys ${JSON.stringify(Object.fromEntries(Object.entries(keys).filter(([, n]) => n > 0)))} tools ${[...tools].join(',') || '-'}`;
  const epoxyItems = pair.epoxy.getItems();
  const items: string[] = [];
  pair.rig.engine.getItems().forEach((row, y) =>
    row.forEach((id, x) => {
      if (id !== epoxyItems[y][x]) items.push(`${x},${y} ${String(id)}/${String(epoxyItems[y][x])}`);
    })
  );
  const faced = (entities: ReadonlyArray<{ type: string; x: number; y: number; dir: string; facing?: string }>): string =>
    entities.filter((e) => /turret|bot/.test(e.type)).map((e) => `${e.x},${e.y}:${e.facing ?? e.dir}`).sort().join(' ');
  const facings = [faced(pair.rig.entities), faced(pair.epoxy.getEntities())];
  const shots = (pair.epoxy.getShots() ?? []).map((s) => `${s.x},${s.y}:${s.dir}`).join(' ');
  return [
    `[${at}]${pressed ? ` press ${pressed}` : ''} (ticks cc3d ${pair.rig.engine.getTick()} epoxy ${pair.epoxy.getTick()})`,
    `  cc3d  player ${playerOf(pair.rig.player)} | ${list(pair.rig.entities, (e) => pair.epoxyTypeOf(e))}`,
    `  epoxy player ${playerOf(pair.epoxy.getPlayer())} | ${list(pair.epoxy.getEntities(), (e) => e.type)}${shots ? ` shots ${shots}` : ''}`,
    `  inventory cc3d ${inventory(pair.rig.player.keys, pair.rig.engine.getToolKinds(), pair.rig.engine.getChipsRemaining())} | epoxy ${inventory(pair.epoxy.getPlayer().keys, pair.epoxy.getPlayer().boots, pair.epoxy.getChipsRemaining())}`,
    ...(items.length > 0 ? [`  items cc3d/epoxy where the raw ids differ: ${items.join('; ')}`] : []),
    ...(facings[0] || facings[1] ? [`  bot facings cc3d ${facings[0]} | epoxy ${facings[1]}`] : []),
    ...(cells.length > 0 ? [`  terrain cc3d/epoxy where the ids differ: ${cells.join('; ')}`] : [])
  ];
}

export function replaySeed(seed: number, mode: FuzzMode, moveCount: number, family?: FuzzFamily): string {
  const map = generateFuzzMap(seed, family);
  const record = fuzzSeed(seed, [mode], moveCount, family);
  const head = [`${family === undefined ? '' : `family ${family}, `}seed ${seed}, mode ${mode}, verdict ${record.verdict}`, `keys: ${record.keys.join(' ') || 'none'}`, ...describeMap(map)];
  if (record.failure) return [...head, record.failure].join('\n');
  const mismatch = record.results[mode]?.mismatch ?? null;
  const at = mismatch?.at ?? Number.POSITIVE_INFINITY;
  const frames: string[][] = [];
  const presses: string[] = [];
  const errors: string[] = [];
  runMode(
    map.level,
    convertCc3dLevel(map.level).level,
    seed,
    mode,
    fuzzMoves(seed, moveCount, family),
    {
      framesAfterMismatch: FRAMES_AFTER,
      onError: (error) => errors.push(error instanceof Error ? (error.stack ?? error.message) : String(error)),
      onFrame: (frame: FuzzFrame & { pair: DifferentialPair }) => {
        if (frame.pressed && frame.at <= at) presses.push(`${frame.pressed}@${frame.at}`);
        if (frame.at >= at - FRAMES_BEFORE && frame.at <= at + FRAMES_AFTER) frames.push(describeFrame(frame));
      }
    }
  );
  const unit = mode === 'lockstep' || mode === 'midstep' ? 'tick' : 'move';
  return [
    ...head,
    ...(record.results[mode]?.clockDrift === undefined ? [] : [`clock drift from move ${record.results[mode]?.clockDrift}`]),
    mismatch ? `first mismatch: ${unit} ${mismatch.at}, ${mismatch.kind}: ${mismatch.detail}` : `no mismatch (stop: ${record.results[mode]?.stop ?? 'last move'})`,
    ...(record.results[mode]?.facingDrift === undefined ? [] : [`bot or arrow block facing differs from ${unit} ${record.results[mode]?.facingDrift}`]),
    ...(record.earlyStart === undefined ? [] : [`before the first step: ${record.earlyStart}`]),
    ...errors,
    `presses up to it (direction@${unit} whose frame it leads to): ${presses.join(' ')}`,
    ...frames.flat()
  ].join('\n');
}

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

import { ConfigRegistry } from '../../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../../config/constants';
import { BeamCell, CloneLink, Direction, GridPoint, RuntimeEntity, TurretBeamDefinition, TurretLane } from '../types';
import type { Cc3dLevel } from '../cc3d/model';
import { isCanBlockEnter } from './epoxyBlocks';
import { shotEdgeBlocked } from './epoxyShots';
import { EpoxyWorld, NO_PLAY_START_TICK, getEntityAt, isEdgeBlocked, isInBounds, mapWidth, playerAtCell } from './epoxyWorld';

/** The terrain kind of a CC3D clone machine, whose direction a bot standing on it faces at load. */
const CLONE_MACHINE_KIND = 'clone_machine';
/** Whether a push turns a turret toward the push when the definition does not say. */
const DEFAULT_FACE_ON_PUSH = true;
/** The entity type whose entry rule a converted CC3D beam follows: a CC3D bot beam stops where a dirt block could not go. */
const CC3D_BEAM_PROBE_TYPE = 'dirt_block_3d';
/** Beam opacity of a turret when the definition does not say. */
const DEFAULT_TURRET_OPACITY = 'block';
/** Whether a turret waits for the first step when the definition does not say. */
const DEFAULT_FIRES_AFTER_FIRST_STEP = true;

/** The turret definition of an entity type, undefined for any other entity. */
export function getTurretDef(type: string): TurretBeamDefinition | undefined {
  return ConfigRegistry.getEntityDef(type)?.turretBeam;
}

/** The direction a turret fires in: its facing, which is its direction until it is given one. */
export function turretFacing(entity: RuntimeEntity): Direction {
  return entity.facing ?? entity.dir;
}

/** Whether a push by the player turns this turret toward the push. */
export function turnsOnPush(def: TurretBeamDefinition): boolean {
  return def.faceOnPush ?? DEFAULT_FACE_ON_PUSH;
}

/** Whether the player has taken a first step in this level. */
function hasPlayStarted(w: EpoxyWorld): boolean {
  return w.playStartTick !== NO_PLAY_START_TICK;
}

/** Whether a turret of this definition is armed now: from load, or from the player's first step. */
function isArmed(w: EpoxyWorld, def: TurretBeamDefinition): boolean {
  return !(def.firesAfterFirstStep ?? DEFAULT_FIRES_AFTER_FIRST_STEP) || hasPlayStarted(w);
}

/** Whether an armed turning turret of this definition turns at this tick of the level. */
function turnsAt(w: EpoxyWorld, def: TurretBeamDefinition, ticksElapsed: number): boolean {
  if (def.turn === 0 || !isArmed(w, def)) return false;
  const origin = (def.firesAfterFirstStep ?? DEFAULT_FIRES_AFTER_FIRST_STEP) ? w.playStartTick : 0;
  const elapsed = ticksElapsed - origin;
  return elapsed > 0 && elapsed % def.turnPeriodTicks === 0;
}

/**
 * Turns every turning turret a quarter turn when a whole number of periods has passed since its clock
 * started: the player's first step for a turret that waits for it, the load of the level otherwise.
 * A turret that waits for the first step stays still until then. Marks the beams dirty when one turned.
 */
export function turnTurrets(w: EpoxyWorld, ticksElapsed: number): void {
  if (!w.hasTurrets) return;
  for (const entity of w.entities) {
    const def = getTurretDef(entity.type);
    if (!def || !turnsAt(w, def, ticksElapsed)) continue;
    entity.facing = turnedBy(turretFacing(entity), def.turn);
    w.beamDirty = true;
  }
}

/** The direction a number of quarter turns clockwise (negative: counter-clockwise) from another. */
function turnedBy(dir: Direction, quarterTurns: number): Direction {
  const count = ORDERED_DIRECTIONS.length;
  return ORDERED_DIRECTIONS[(ORDERED_DIRECTIONS.indexOf(dir) + quarterTurns + count) % count];
}

/**
 * A converted CC3D bot faces the way of every step it takes, pushed, slid or carried (Cc3dSimulation.beginStep gives the
 * mob the direction of the step), refused or not. Does nothing for a native turret, which is turned by the player's push only.
 */
export function faceTurretStep(w: EpoxyWorld, entity: RuntimeEntity, dir: Direction): void {
  const def = getTurretDef(entity.type);
  if (!w.cc3dPace || def === undefined) return;
  // A push made between two ticks comes before the turn of the coming tick. CC3D turns first, then the push wins, so
  // the turn still to come is taken off here (cc3dEvidenceBotTurns.test.ts).
  entity.facing = !w.inTick && turnsAt(w, def, w.cc2TickSerial ?? 0) ? turnedBy(dir, -def.turn) : dir;
  w.beamDirty = true;
}

/**
 * On a converted CC3D level (the caller checks) each rotating bot is placed one quarter turn ahead of its file direction (the converter), because CC3D
 * turns it at the start of play. Until then the bot shows the direction of the file, as CC3D does: this undoes the quarter turn,
 * and startCc3dTurrets does it again at the player's first step, after the step itself, so that a bot that step pushes turns
 * from the direction of the push, as in CC3D (Cc3dSimulation.beginPlay).
 */
export function holdCc3dTurretsAtLoad(w: EpoxyWorld): void {
  for (const entity of w.entities) {
    const def = getTurretDef(entity.type);
    if (def && def.turn !== 0) entity.facing = turnedBy(turretFacing(entity), -def.turn);
  }
}

/**
 * On a converted CC3D level (the caller checks) a bot standing on a clone machine that has a direction shows the direction of
 * the machine until the play starts, as CC3D gives it (cc3dWorld load). The converter writes it into new conversions; this
 * repairs the ones stored in a pack before it did, which are never converted again. It reads the machine layer of the cell in
 * the CC3D source when the level keeps it (so a machine without a switch is repaired too), and the clone links otherwise.
 * Runs after holdCc3dTurretsAtLoad, which it does not disturb: a rotating bot ends with the facing a new conversion gives it.
 */
export function faceCc3dCloneTemplatesAtLoad(w: EpoxyWorld, links: readonly CloneLink[], source?: Cc3dLevel): void {
  for (const entity of w.entities) {
    if (getTurretDef(entity.type) === undefined) continue;
    if (source !== undefined) {
      const machineDir = source.cells[entity.y * source.width + entity.x]?.terrain.find((layer) => layer.kind === CLONE_MACHINE_KIND)?.dir;
      if (machineDir !== undefined) entity.facing = machineDir;
      continue;
    }
    const link = links.find((candidate) => candidate.clonerX === entity.x && candidate.clonerY === entity.y);
    if (link !== undefined) entity.facing = link.templateDir;
  }
}

/** The start of play of a converted CC3D level: every rotating bot turns once (Cc3dSimulation.startBots). */
export function startCc3dTurrets(w: EpoxyWorld): void {
  if (!w.cc3dPace) return;
  for (const entity of w.entities) {
    const def = getTurretDef(entity.type);
    if (def && def.turn !== 0) entity.facing = turnedBy(turretFacing(entity), def.turn);
  }
  w.beamDirty = true;
}

function markAxis(cell: BeamCell, dir: Direction): void {
  if (dir === 'E' || dir === 'W') cell.horizontal = true;
  else cell.vertical = true;
}

/** The directions a turret fires in right now: its facing, or all four. */
function firingDirections(turret: RuntimeEntity, def: TurretBeamDefinition): readonly Direction[] {
  return def.allSides ? ORDERED_DIRECTIONS : [turretFacing(turret)];
}

/**
 * The cells one beam of a turret covers, from the muzzle outwards, whether the turret is armed or not. It
 * leaves the cell the turret faces and goes on for at most the turret's length. It stops, without covering
 * the cell, at the map edge, a thin wall, a cell a block could not enter (or a cell that is not laser
 * transparent, for opacity 'laser') and any block, mirrors included: a turret beam is never reflected.
 * It covers the first cell holding the player or a monster and ends there.
 */
function traceLane(w: EpoxyWorld, turret: RuntimeEntity, def: TurretBeamDefinition, dir: Direction): GridPoint[] {
  const cells: GridPoint[] = [];
  const vec = DIRECTION_VECTORS[dir];
  let { x, y } = turret;
  for (let step = 0; step < def.length; step++) {
    const nx = x + vec.dx;
    const ny = y + vec.dy;
    if (!isInBounds(w, nx, ny)) break;
    // A converted CC3D level: a beam passes the closed sides of a corner of ice, as a shot does (Cc3dSimulation beams).
    const atCorner = w.cc3dPace && (isIceCorner(w, x, y) || isIceCorner(w, nx, ny));
    if (atCorner ? shotEdgeBlocked(w, x, y, nx, ny, dir) : isEdgeBlocked(w, x, y, nx, ny, dir, true)) break;
    if (w.cc3dPace ? blocksCc3dBeam(w, turret, x, y, nx, ny, dir, atCorner) : blocksTurretBeam(w, def, nx, ny)) break;
    cells.push({ x: nx, y: ny });
    if (isPlayerOrMonsterAt(w, nx, ny)) break;
    x = nx;
    y = ny;
  }
  return cells;
}

/** Traces the beam of every armed turret (see traceLane), merged by cell. Receivers are not lit by a turret. */
export function traceTurretBeams(w: EpoxyWorld): BeamCell[] {
  const crossed = new Map<number, BeamCell>();
  const width = mapWidth(w);
  for (const turret of w.entities) {
    const def = getTurretDef(turret.type);
    if (!def || !isArmed(w, def)) continue;
    for (const dir of firingDirections(turret, def)) {
      for (const { x, y } of traceLane(w, turret, def, dir)) {
        const index = y * width + x;
        const cell = crossed.get(index) ?? { x, y, horizontal: false, vertical: false };
        crossed.set(index, cell);
        markAxis(cell, dir);
      }
    }
  }
  return [...crossed.values()];
}

/**
 * The lane of every turret, one for each direction it fires in, armed or not: where its beam goes or will go
 * once it is armed. A lane stopped at the muzzle is left out. Reads the world only.
 */
export function traceTurretLanes(w: EpoxyWorld): TurretLane[] {
  const lanes: TurretLane[] = [];
  if (!w.hasTurrets) return lanes;
  for (const turret of w.entities) {
    const def = getTurretDef(turret.type);
    if (!def) continue;
    for (const dir of firingDirections(turret, def)) {
      const cells = traceLane(w, turret, def, dir);
      if (cells.length > 0) lanes.push({ x: turret.x, y: turret.y, dir, cells });
    }
  }
  return lanes;
}

/** Whether the cell stops a turret beam without being covered by it. */
function blocksTurretBeam(w: EpoxyWorld, def: TurretBeamDefinition, x: number, y: number): boolean {
  const tile = ConfigRegistry.getTile(w.terrain[y][x]);
  if (tile.laserReceiverGroup !== undefined) return true;
  const opaqueTerrain = (def.opacity ?? DEFAULT_TURRET_OPACITY) === 'block' ? !tile.passableByBlock : tile.laserTransparent !== true;
  if (opaqueTerrain) return true;
  if ((def.opacity ?? DEFAULT_TURRET_OPACITY) === 'block') {
    const item = w.items[y][x];
    if (item && ConfigRegistry.getTile(item).passableByBlock === false) return true;
  }
  const occupant = getEntityAt(w, x, y);
  return occupant !== undefined && occupant.kind === 'block';
}

/**
 * Whether the cell stops the beam of a converted CC3D bot without being covered by it: the cell a dirt block could not
 * enter (fire, any item but a bomb, a closed gate, a wall, a thin wall) and any block. A monster or the player in the
 * cell does not stop it, but the terrain they stand on is judged all the same.
 */
function blocksCc3dBeam(w: EpoxyWorld, turret: RuntimeEntity, x: number, y: number, nx: number, ny: number, dir: Direction, sidesJudged: boolean): boolean {
  const occupant = getEntityAt(w, nx, ny);
  if (occupant !== undefined && occupant.kind === 'block') return true;
  const probe: RuntimeEntity = { ...turret, type: CC3D_BEAM_PROBE_TYPE, x, y };
  return !isCanBlockEnter(w, probe, nx, ny, dir, occupant, sidesJudged);
}

function isIceCorner(w: EpoxyWorld, x: number, y: number): boolean {
  return ConfigRegistry.getTile(w.terrain[y][x]).cc3dCornerBounce === true;
}

function isPlayerOrMonsterAt(w: EpoxyWorld, x: number, y: number): boolean {
  if (playerAtCell(w, x, y) !== undefined) return true;
  return w.entities.some((e) => e.kind === 'monster' && e.x === x && e.y === y);
}

/**
 * The emitter beam cells with the turret beam cells merged in, by axis. A fresh list of copied cells,
 * so the cached emitter cells are never changed; the cached list itself when no turret beam exists.
 */
export function mergeBeamCells(emitterCells: BeamCell[], turretCells: BeamCell[]): BeamCell[] {
  if (turretCells.length === 0) return emitterCells;
  const merged = new Map<string, BeamCell>();
  for (const cell of [...emitterCells, ...turretCells]) {
    const key = `${cell.x},${cell.y}`;
    const existing = merged.get(key);
    if (existing) {
      existing.horizontal = existing.horizontal || cell.horizontal;
      existing.vertical = existing.vertical || cell.vertical;
    } else {
      merged.set(key, { ...cell });
    }
  }
  return [...merged.values()];
}

/**
 * Identity of the turrets' clock for the exhaustive searches: empty on a level without turrets, else
 * whether the player has stepped and, for each distinct turn period, how far into it the clock is. The
 * facings are part of the entities; this adds the phase that decides when they turn next.
 */
export function turretPhaseKey(w: EpoxyWorld, ticksElapsed: number): string {
  if (!w.hasTurrets) return '';
  const phases = new Set<string>();
  const defs = [
    ...w.entities.map((e) => getTurretDef(e.type)),
    ...w.cloneLinks.map((link) => getTurretDef(link.templateType))
  ];
  for (const def of defs) {
    if (!def || def.turn === 0) continue;
    const waits = def.firesAfterFirstStep ?? DEFAULT_FIRES_AFTER_FIRST_STEP;
    const origin = waits ? w.playStartTick : 0;
    phases.add(waits && !hasPlayStarted(w) ? 'idle' : `${def.turnPeriodTicks}:${(ticksElapsed - origin) % def.turnPeriodTicks}`);
  }
  return `${hasPlayStarted(w)}|${[...phases].sort().join(',')}`;
}

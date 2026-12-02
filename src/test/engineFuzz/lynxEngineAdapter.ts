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

import { createHash } from 'node:crypto';
import { ConfigRegistry } from '../../config/ConfigRegistry';
import { ORDERED_DIRECTIONS } from '../../config/constants';
import { CclpEngine } from '../../core/cclp/CclpEngine';
import { Cc2Engine } from '../../core/cc2/Cc2Engine';
import { CHIP_PLACE, FIRST_SPARE_PLACE, KEY_COUNT_MODULUS } from '../../core/lynx/lynxConstants';
import { LynxEngine, SoundPlayer } from '../../core/lynx/LynxEngine';
import { World, isCreature, isRemains } from '../../core/lynx/model';
import { LYNX_RULE_MODULES } from '../../core/lynx/rules';
import { RuleModule } from '../../core/lynx/ruleApi';
import { Simulation } from '../../core/lynx/Simulation';
import type { CompiledLevel, Direction } from '../../core/types';
import { canonicalStringify } from './canonicalStringify';
import type { FuzzCapabilities, FuzzEngineAdapter, FuzzOp, OpSnapshot, UndoOracle, UndoVerdict } from './fuzzAdapter';

/** The three engines of the Lynx family: the frozen Lynx rules, the same with the CCLP modules, and the same with the CC2 modules. */
export type LynxFlavor = 'lynx' | 'cclp' | 'cc2';

/** Ticks the restore probe plays on its scratch engine, once after each of its two restores of one snapshot. */
const PROBE_TICKS = 12;
/** The press the restore probe makes before its ticks, so the scratch engine steps. */
const PROBE_PRESS: Direction = 'N';
/** Length of the hash text kept in a message. */
const SHORT_HASH_LENGTH = 12;
/** Name of the tap module. */
const TAP_NAME = 'engineFuzzTap';
/** Separators of the joined grids of the digest: tile ids hold neither. */
const GRID_CELL_SEPARATOR = ',';
const GRID_ROW_SEPARATOR = ';';
/** Key of the world.moduleData entry of the button module: link tables built at load, read-only afterwards. */
const BUTTON_LINKS_KEY = 'buttons';
/** The ids the CC2 importer writes for plain dirt, and the Lynx id the frozen Lynx engine reads (as cc2ReplayCheck.ts does). */
const CC2_DIRT_ID = 'dirt_cc2';
const LYNX_DIRT_ID = 'dirt';
const VALID_DIRECTIONS: readonly string[] = ORDERED_DIRECTIONS;
/** The keys of a World, so a field added to the model fails a test and gets a decision (hash or exclude) here. */
export const KNOWN_WORLD_KEYS: readonly string[] = [
  'tick',
  'terrain',
  'items',
  'slots',
  'chip',
  'chipState',
  'chipsRemaining',
  'complete',
  'randomForceDir',
  'walker',
  'main',
  'phaseOffset',
  'nextUid',
  'steps',
  'chipTarget',
  'monsterStarts',
  'moduleData'
];

const SILENT: SoundPlayer = { effect: () => undefined, step: () => undefined };

/** The engine's own undo bookkeeping and its player, read in place: the oracle must see which snapshot objects the stack holds. */
interface LynxInternals {
  undoStack: unknown[];
  sim: Simulation | null;
}

function internalsOf(engine: LynxEngine): LynxInternals {
  return engine as unknown as LynxInternals;
}

function short(hash: string): string {
  return hash.slice(0, SHORT_HASH_LENGTH);
}

/** The input state the world does not hold: what the oracle puts back after an undo, so a replay of the undone ticks sees the same presses. */
interface InputState {
  pending: Direction | null;
  pendingKeys: Direction[];
  heldDirs: Direction[];
}

/** A running engine and the way to reach its private simulation. */
interface Rig {
  engine: LynxEngine;
  sim: () => Simulation;
}

/** The plain Lynx rules with a tap module appended, so the test keeps the simulation the engine builds at every load. */
function buildRig(flavor: LynxFlavor): Rig {
  let held: Simulation | null = null;
  const tap: RuleModule = {
    name: TAP_NAME,
    onLoad: (ctx) => {
      if (ctx instanceof Simulation) held = ctx;
    }
  };
  const sim = (): Simulation => {
    if (held === null) throw new Error('the tap module has not seen a simulation: no level is loaded');
    return held;
  };
  if (flavor === 'lynx') return { engine: new LynxEngine(SILENT, [...LYNX_RULE_MODULES, tap]), sim };
  if (flavor === 'cclp') return { engine: new CclpEngine(SILENT, [tap]), sim };
  // The real Cc2Engine (undo refused, a private copy of the level) takes no extra module: its simulation is read from the engine.
  const engine = new Cc2Engine(SILENT);
  return { engine, sim: () => internalsOf(engine).sim as Simulation };
}

/** The level as the Lynx based engines read it: the Epoxy-only dirt of a CC2 import becomes the plain dirt (cc2ReplayCheck.ts does the same). */
function forLynxEngines(level: CompiledLevel): CompiledLevel {
  if (!level.terrain.some((row) => row.includes(CC2_DIRT_ID))) return level;
  return { ...level, terrain: level.terrain.map((row) => row.map((id) => (id === CC2_DIRT_ID ? LYNX_DIRT_ID : id))) };
}

/**
 * What the digest of a state covers.
 *
 * Covered: the whole world as `sim.capture()` gives it (terrain, items, creature slots with their data, chip state, counters, the walker and
 * main random generators, the random force floor direction, the phase offset, uid counter, steps, module data), the two move histories
 * (undo cuts both back, so they are state), and the live time limit of the level (a CC2 stopwatch changes it outside the world).
 *
 * Left out, each one checked against the engine code:
 * - `pending`, `pendingKeys`, `held`, `heldKeys` are fields of Simulation, not of the World, so capture() holds none of them. They are the
 *   input of the next tick, set by the harness (and the oracle puts them back after an undo); restore() clears pending and pendingKeys only.
 * - `world.chip` is the object in `slots[0]` (worldBuilder.ts builds it as the first place, structuredClone keeps the alias), so it would be
 *   written twice; the invariants assert the alias.
 * - `world.moduleData.buttons` holds the trap and clone link tables that the button module builds once in onLoad from the level (buttons.ts);
 *   no rule writes them (linksOf is only read). They are static level copies and the largest part of moduleData; the invariants assert that
 *   the table is unchanged since load. The other module data (the CC2 ice block flooding list) is state and stays in.
 * The random generators are kept: a state that differs only by its RNG is a different state.
 */
function digestOfSim(sim: Simulation): string {
  // The live world is read in place (canonicalStringify only reads): `sim.capture()` is a structuredClone of it, the same content at the cost
  // of a copy of both grids on every input of every walk. The grids are written as joined rows, the rest through canonicalStringify.
  const { chip: _chip, moduleData, terrain, items, ...rest } = sim.world;
  const { [BUTTON_LINKS_KEY]: _links, ...liveModuleData } = moduleData;
  const text = canonicalStringify({
    world: { ...rest, moduleData: liveModuleData },
    terrain: terrain.map((row) => row.join(GRID_CELL_SEPARATOR)).join(GRID_ROW_SEPARATOR),
    items: items.map((row) => row.map((id) => id ?? '').join(GRID_CELL_SEPARATOR)).join(GRID_ROW_SEPARATOR),
    moves: sim.moves.join(''),
    timedMoves: sim.timedMoves,
    timeLimitSeconds: sim.level.timeLimitSeconds
  });
  return createHash('sha1').update(text).digest('hex');
}

/** What the undo oracle needs from the adapter. */
interface OracleHost {
  engine: LynxEngine;
  sim(): Simulation;
  inputs(): InputState;
  setInputs(state: InputState): void;
}

interface ShadowEntry {
  /** Hash of the state at the start of the tick that took the snapshot. */
  preHash: string;
  /** Serial of that tick op. */
  serial: number;
  /** The input the tick took (pending press, held keys): what a replay of that tick needs again. */
  inputs: InputState;
}

/**
 * The undo model of LynxEngine, checked against the engine's own stack (LynxEngine.ts tick, keepSnapshot, undo).
 *
 * A tick takes a snapshot of the world at its start when a press is pending or a direction is held (the engine is live: alive, not won, not
 * paused). The snapshot is kept, pushed on the stack, only when that tick made Chip take his input and start a step
 * (`report.chipTookInput && report.chipStartedStep`); the oldest snapshot is dropped above `maxUndoSnapshots`. Undo is refused after a win,
 * else it pops the top snapshot and restores that world, so the state hash must be the one that stood at the start of that tick, and
 * the pending press is cleared. The oracle keeps, per snapshot object on the stack, the hash and the inputs of the tick that made it.
 *
 * After a successful undo the oracle puts the inputs of the tick back (the pending press, the held keys of the model): the same press
 * made again by the player. That is what lets the runner replay the undone ticks and compare them with the first run.
 */
export class LynxUndoOracle implements UndoOracle {
  private readonly entries = new Map<unknown, ShadowEntry>();
  private stackBefore: unknown[] = [];
  private pre: ShadowEntry = { preHash: '', serial: 0, inputs: { pending: null, pendingKeys: [], heldDirs: [] } };
  private liveBefore = true;
  private canUndoBefore = false;
  private wonBefore = false;

  constructor(private readonly host: OracleHost) {}

  public reset(): void {
    this.entries.clear();
    this.stackBefore = [];
  }

  private stack(): unknown[] {
    return internalsOf(this.host.engine).undoStack;
  }

  public beforeOp(_op: FuzzOp, serial: number, hashBefore: string): void {
    const sim = this.host.sim();
    this.stackBefore = [...this.stack()];
    this.pre = { preHash: hashBefore, serial, inputs: this.host.inputs() };
    this.liveBefore = sim.world.chipState.alive && !sim.world.complete;
  }

  public afterOp(op: FuzzOp, _serial: number): string[] {
    const violations: string[] = [];
    const sim = this.host.sim();
    const cap = ConfigRegistry.getGame().timing.maxUndoSnapshots;
    const before = this.stackBefore;
    const now = this.stack();
    // The new stack is the old one minus a prefix (the oldest, dropped at the cap) plus what was pushed.
    let evicted = before.length;
    for (let k = 0; k <= before.length; k++) {
      let same = true;
      for (let i = 0; i < before.length - k; i++) {
        if (now[i] !== before[k + i]) {
          same = false;
          break;
        }
      }
      if (same) {
        evicted = k;
        break;
      }
    }
    const added = now.slice(before.length - evicted);
    if (op.kind !== 'tick') {
      if (added.length > 0 || evicted > 0) violations.push(`an input (${op.kind}) changed the undo stack (${added.length} pushed, ${evicted} dropped)`);
      return violations;
    }
    if (added.length > 1) violations.push(`one tick pushed ${added.length} undo snapshots`);
    if (evicted > 0 && before.length < cap) violations.push(`the undo stack lost ${evicted} snapshot(s) below the cap (${before.length} of ${cap})`);
    if (evicted > added.length) violations.push(`the undo stack shrank by ${evicted - added.length} outside an undo`);
    if (now.length > cap) violations.push(`the undo stack holds ${now.length} snapshots, above the cap ${cap}`);
    const tookInput = this.liveBefore && (this.pre.inputs.pending !== null || sim.held !== null);
    const expectPush = tookInput && sim.report.chipTookInput && sim.report.chipStartedStep;
    if (expectPush && added.length === 0) violations.push('Chip took an input and started a step but no undo snapshot was kept');
    if (!expectPush && added.length > 0) violations.push('an undo snapshot was kept by a tick where Chip did not take an input and start a step');
    for (const snap of added) this.entries.set(snap, { ...this.pre });
    return violations;
  }

  public beforeUndo(): void {
    this.stackBefore = [...this.stack()];
    this.canUndoBefore = this.host.engine.canUndo();
    this.wonBefore = this.host.sim().world.complete;
  }

  public afterUndo(ok: boolean, hashNow: string): UndoVerdict {
    const violations: string[] = [];
    const sim = this.host.sim();
    const before = this.stackBefore;
    const now = this.stack();
    const expectUndone = before.length > 0 && !this.wonBefore;
    if (ok !== expectUndone) violations.push(ok ? 'undo took something back from an empty stack or after a win' : `undo refused with ${before.length} snapshot(s) on the stack`);
    if (ok !== this.canUndoBefore) violations.push(`canUndo() was ${this.canUndoBefore} but undo() answered ${ok}`);
    if (!ok) {
      if (now.length !== before.length) violations.push('a refused undo changed the undo stack');
      return { violations };
    }
    if (now.length !== before.length - 1 || now.some((entry, i) => entry !== before[i])) violations.push('undo did not pop exactly the top snapshot');
    const expected = this.entries.get(before[before.length - 1]);
    if (expected === undefined) {
      violations.push('the undo stack holds a snapshot the oracle never saw pushed');
      return { violations };
    }
    if (hashNow !== expected.preHash) {
      violations.push(`undo gave a state (${short(hashNow)}) other than the one at the start of tick op ${expected.serial} (${short(expected.preHash)})`);
    }
    if (sim.pending !== null || sim.pendingKeys.length > 0) violations.push('undo left a press pending');
    this.host.setInputs(expected.inputs);
    return { violations, restoredSerial: expected.serial };
  }
}

export interface LynxAdapterOptions {
  /** Lowers the undo cap (ConfigRegistry timing.maxUndoSnapshots) for the run, to exercise the drop of the oldest snapshot; put back by dispose. */
  undoCap?: number;
}

/**
 * The fuzz adapter of the Lynx family. An input is what main.ts does: a press is `attemptPlayerMove(Held)`, and the keys held down are
 * given to the engine before every tick (`holdPlayerDirections`). A `move` is a tap (it releases the keys held), a `hold` presses one or
 * two keys and keeps them down until the next move or hold.
 */
export class LynxFuzzAdapter implements FuzzEngineAdapter {
  public readonly engineName: string;
  public readonly capabilities: FuzzCapabilities;
  public readonly undoOracle?: LynxUndoOracle;
  private readonly rig: Rig;
  private scratch: Rig | undefined;
  private savedCap: number | undefined;
  private heldDirs: Direction[] = [];
  private liveBeforeOp = true;
  private undoneLast = false;
  private buttonLinksAtLoad = '';
  private seed = 0;
  private loaded: CompiledLevel;

  constructor(
    private readonly flavor: LynxFlavor,
    level: CompiledLevel,
    private readonly options: LynxAdapterOptions = {}
  ) {
    this.loaded = flavor === 'cc2' ? forLynxEngines(level) : level;
    this.engineName = { lynx: 'LynxEngine', cclp: 'CclpEngine', cc2: 'Cc2Engine' }[flavor];
    this.rig = buildRig(flavor);
    // Cc2Engine refuses undo and keeps its time limit outside the world: no undo oracle, no capture/restore round trip.
    const undo = flavor !== 'cc2';
    this.capabilities = { directions: ORDERED_DIRECTIONS, hold: true, drop: false, swap: false, cycle: false, undo };
    if (undo) {
      this.undoOracle = new LynxUndoOracle({
        engine: this.rig.engine,
        sim: this.rig.sim,
        inputs: () => this.inputs(),
        setInputs: (state) => this.setInputs(state)
      });
    }
  }

  private inputs(): InputState {
    const sim = this.rig.sim();
    return { pending: sim.pending, pendingKeys: [...sim.pendingKeys], heldDirs: [...this.heldDirs] };
  }

  private setInputs(state: InputState): void {
    const sim = this.rig.sim();
    sim.pending = state.pending;
    sim.pendingKeys = [...state.pendingKeys];
    this.heldDirs = [...state.heldDirs];
  }

  public load(seed: number): void {
    this.seed = seed;
    if (this.options.undoCap !== undefined) {
      const timing = ConfigRegistry.getGame().timing;
      this.savedCap ??= timing.maxUndoSnapshots;
      timing.maxUndoSnapshots = this.options.undoCap;
    }
    this.rig.engine.loadLevel(this.loaded, seed);
    this.undoOracle?.reset();
    this.heldDirs = [];
    this.liveBeforeOp = true;
    this.undoneLast = false;
    this.buttonLinksAtLoad = canonicalStringify(this.rig.sim().world.moduleData[BUTTON_LINKS_KEY]);
  }

  public dispose(): void {
    if (this.savedCap !== undefined) ConfigRegistry.getGame().timing.maxUndoSnapshots = this.savedCap;
    this.savedCap = undefined;
  }

  public tick(): void {
    this.rig.engine.holdPlayerDirections(this.heldDirs);
    this.rig.engine.tick();
  }

  public move(dir: string): boolean {
    this.heldDirs = [];
    return this.rig.engine.attemptPlayerMove(dir as Direction);
  }

  public hold(dirs: readonly string[]): boolean {
    this.heldDirs = [...(dirs as readonly Direction[])];
    return this.rig.engine.attemptPlayerMoveHeld(this.heldDirs);
  }

  public undo(): boolean {
    this.undoneLast = this.rig.engine.undo();
    return this.undoneLast;
  }

  /** A copy of the world, for the test that lists its fields. */
  public captureWorld(): World {
    return this.rig.sim().capture();
  }

  public hash(): string {
    return digestOfSim(this.rig.sim());
  }

  public isWon(): boolean {
    return this.rig.engine.isLevelCompleted();
  }

  public tickCount(): number {
    return this.rig.engine.getTick();
  }

  public invariants(): string[] {
    const sim = this.rig.sim();
    const world = sim.world;
    const violations: string[] = [];
    const width = sim.width;
    const height = sim.height;
    const level = sim.level;
    const onBoard = (x: number, y: number): boolean => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height;
    if (height !== level.terrain.length || world.terrain.some((row) => row.length !== width) || level.terrain.some((row) => row.length !== width)) {
      violations.push(`terrain is not ${width}x${level.terrain.length}`);
    }
    if (world.items.length !== height || world.items.some((row) => row.length !== width)) violations.push(`items are not ${width}x${height}`);
    // Chip's place holds Chip while he is on the board; his remains (or a free place) stand there once he died or left.
    if (world.chip.kind !== 'chip') violations.push('world.chip is not Chip');
    if (sim.chipOnBoard() && world.slots[CHIP_PLACE] !== world.chip) violations.push('place 0 of the creature list is not Chip while he is on the board');
    const seen = new Set<number>();
    world.slots.forEach((slot, index) => {
      if (slot === null) return;
      if (isRemains(slot)) {
        if (index === CHIP_PLACE && sim.chipOnBoard()) violations.push('remains stand in the place of Chip while he is on the board');
        if (!onBoard(slot.x, slot.y)) violations.push(`remains in place ${index} are off the board at ${slot.x},${slot.y}`);
        return;
      }
      if (!isCreature(slot)) {
        violations.push(`place ${index} holds a ${JSON.stringify((slot as { kind?: unknown }).kind)}`);
        return;
      }
      if (index === CHIP_PLACE && slot !== world.chip) violations.push('place 0 holds a creature that is not Chip');
      const isChip = index === CHIP_PLACE;
      if (isChip !== (slot.kind === 'chip')) violations.push(`creature kind ${slot.kind} in place ${index}`);
      if (!isChip) {
        if (!Number.isInteger(slot.uid) || slot.uid < FIRST_SPARE_PLACE || slot.uid >= world.nextUid) violations.push(`creature ${slot.type} in place ${index} has uid ${slot.uid} (next uid ${world.nextUid})`);
        if (seen.has(slot.uid)) violations.push(`two live creatures share uid ${slot.uid} (${slot.type})`);
        seen.add(slot.uid);
      }
      if ((!isChip || sim.chipOnBoard()) && !onBoard(slot.x, slot.y)) violations.push(`creature ${slot.uid} ${slot.type} is off the board at ${slot.x},${slot.y}`);
      if (!VALID_DIRECTIONS.includes(slot.dir)) violations.push(`creature ${slot.uid} ${slot.type} faces ${String(slot.dir)}`);
      if (!Number.isInteger(slot.remaining) || slot.remaining < 0) violations.push(`creature ${slot.uid} ${slot.type} has ${slot.remaining} units left`);
    });
    for (const [id, count] of Object.entries(world.chipState.keys)) {
      if (!Number.isInteger(count) || count < 0 || count >= KEY_COUNT_MODULUS) violations.push(`Chip holds ${count} of ${id}`);
    }
    if (!Number.isInteger(world.chipsRemaining)) violations.push(`chips remaining is ${world.chipsRemaining}`);
    if (!Number.isInteger(world.tick) || world.tick < 0) violations.push(`tick counter is ${world.tick}`);
    if (!Number.isInteger(world.steps) || world.steps < 0) violations.push(`step count is ${world.steps}`);
    if (!Number.isFinite(sim.level.timeLimitSeconds)) violations.push(`time limit is ${sim.level.timeLimitSeconds}`);
    if (world.chipState.exited && !world.complete) violations.push('Chip left the board but the level is not complete');
    const links = canonicalStringify(world.moduleData[BUTTON_LINKS_KEY]);
    if (links !== this.buttonLinksAtLoad) violations.push('the button link tables changed after load (the digest leaves them out as static)');
    if (this.rig.engine.getTick() !== world.tick) violations.push('engine tick counter differs from the world tick');
    const entityUids = new Set<number>();
    for (const entity of this.rig.engine.getEntities()) {
      if (entityUids.has(entity.uid)) violations.push(`two entities share id ${entity.uid}`);
      entityUids.add(entity.uid);
    }
    return violations;
  }

  public checkOp(op: FuzzOp, before: OpSnapshot, after: OpSnapshot): string[] {
    const violations: string[] = [];
    const world = this.rig.sim().world;
    const live = world.chipState.alive && !after.won;
    const wasLive = this.liveBeforeOp && !before.won;
    const delta = after.ticks - before.ticks;
    if (op.kind === 'tick') {
      if (!wasLive) {
        // LynxEngine.tick returns at once for a dead Chip or a won level.
        if (delta !== 0 || after.hash !== before.hash) violations.push('a tick changed the state of a dead or won player');
      } else if (delta !== 1) {
        violations.push(`an effective tick moved the tick counter by ${delta}${live ? '' : ' (the tick that ended the play)'}`);
      }
    } else if (op.kind === 'undo') {
      if (this.undoneLast ? delta >= 0 : delta !== 0) violations.push(`undo (${this.undoneLast ? 'took back' : 'refused'}) moved the tick counter by ${delta}`);
    } else {
      if (delta !== 0) violations.push(`an input (${op.kind}) moved the tick counter by ${delta}`);
      // A press only sets the input of the next tick: it is no part of the digest.
      if (after.hash !== before.hash) violations.push(`an input (${op.kind}) changed the state`);
    }
    this.liveBeforeOp = world.chipState.alive;
    return violations;
  }

  /**
   * Restore round trip on a scratch engine: a copy of the world is restored (twice, from two copies) with play in between. Both futures
   * must be the same, which shows nothing outside the world leaks into the play; the restored state must hash as the live one.
   * Not run for Cc2Engine, whose time limit lives outside the world.
   */
  public probe(): string[] {
    if (this.flavor === 'cc2') return [];
    const violations: string[] = [];
    const sim = this.rig.sim();
    const snap = sim.capture();
    const mainHash = this.hash();
    const scratch = (this.scratch ??= buildRig(this.flavor));
    scratch.engine.loadLevel(this.loaded, this.seed);
    const play = (): string[] => {
      const hashes: string[] = [];
      scratch.engine.attemptPlayerMove(PROBE_PRESS);
      for (let i = 0; i < PROBE_TICKS; i++) {
        scratch.engine.tick();
        hashes.push(digestOfSim(scratch.sim()));
      }
      return hashes;
    };
    // restore() puts back the world only; the move histories are cut back by LynxEngine.undo, so the probe copies them as undo would leave them.
    const restoreSnapshot = (): void => {
      const target = scratch.sim();
      target.restore(structuredClone(snap));
      target.moves.splice(0, target.moves.length, ...sim.moves);
      target.timedMoves.splice(0, target.timedMoves.length, ...sim.timedMoves);
    };
    restoreSnapshot();
    const restoredHash = digestOfSim(scratch.sim());
    if (restoredHash !== mainHash) violations.push(`capture then restore changed the state (${short(mainHash)} became ${short(restoredHash)})`);
    const first = play();
    restoreSnapshot();
    const second = play();
    const at = first.findIndex((hash, i) => hash !== second[i]);
    if (at >= 0) violations.push(`two plays from one restored snapshot diverge at probe tick ${at + 1}`);
    return violations;
  }
}

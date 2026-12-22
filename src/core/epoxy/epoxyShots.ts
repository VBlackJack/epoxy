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
import { DIRECTION_VECTORS } from '../../config/constants';
import { isEdgeBlockedBetween } from '../EdgeRules';
import { AudioManager } from '../../audio/AudioManager';
import { EXIT_TILE_ID, FLOOR_TILE_ID, STONE_DEATH_REASON_KEY, STONE_SHOT_PAYLOAD, reflectOnMirror, spentBombItem, RECESSED_WALL_TILE_ID } from '../coreConstants';
import { Direction, PlayerState, RuntimeEntity, Shot, ShotEffect } from '../types';
import { isLitChargeItem } from './epoxyCharges';
import { countDownShot, setShotCooldown } from './cc3dCountdown';
import {
  EpoxyContext,
  EpoxyWorld,
  cellKey,
  getEntityAt,
  isEdgeBlocked,
  isInBounds,
  removeEntity,
  releaseButtonUnder,
  shotAt,
  killPlayerAt,
  playerAtCell,
  slowsCountdowns
} from './epoxyWorld';

/** Reason shown when a shot kills the player. */
const SHOT_DEATH_REASON_KEY = 'hud.messages.death_laser';
/** Sound played when a shot kills or destroys something. */
const SHOT_HIT_SFX = 'burn';
/** Sound played when a shot sets a bomb item off. */
const SHOT_BOMB_SFX = 'bomb';
/** A shot never crosses a cell in fewer ticks than this, whatever the config says. */
const MIN_STEP_TICKS = 1;
/** What a shot does to a monster when its definition does not say. */
const DEFAULT_MONSTER_SHOT_EFFECT: ShotEffect = 'destroy';
/** What a shot does to a block that is not a mirror when its definition does not say. */
const DEFAULT_BLOCK_SHOT_EFFECT: ShotEffect = 'stop';
/** What a shot does to a mirror when its definition does not say. */
const MIRROR_SHOT_EFFECT: ShotEffect = 'reflect';

/** What a shot does to the entity: its definition says, else a mirror reflects, a monster dies and a block stops it. */
export function shotEffectOf(entity: RuntimeEntity): ShotEffect {
  const def = ConfigRegistry.getEntityDef(entity.type);
  if (def?.shotEffect !== undefined) return def.shotEffect;
  if (def?.mirrorAxis !== undefined) return MIRROR_SHOT_EFFECT;
  return entity.kind === 'monster' ? DEFAULT_MONSTER_SHOT_EFFECT : DEFAULT_BLOCK_SHOT_EFFECT;
}

/** Marks, in a shot's state key, the half tick already taken from its wait (cc3dCountdown). */
const HALF_TICK_KEY_MARK = 'h';

/**
 * Identity of the shots in flight for the exhaustive searches: empty when there are none (or the level has
 * no launchers, `undefined`), so every other key stays as it was.
 */
export function shotsStateKey(shots: readonly Shot[] | undefined): string {
  if (shots === undefined || shots.length === 0) return '';
  // The payload is written only on a shot that has one, so a launcher shot keeps the key it always had.
  return `S${shots.map((s) => `${s.x},${s.y},${s.dir},${s.cooldown}${s.cc3dHalfStep === true ? HALF_TICK_KEY_MARK : ''}${s.payload === undefined ? '' : `,${s.payload}`}`).sort().join(';')}`;
}

/** Ticks the shot takes to cross one cell: a thrown stone has its own pace, a launcher shot the level's. */
function shotStepTicksOf(w: EpoxyWorld, payload: Shot['payload']): number {
  return payload === undefined ? w.shotStepTicks : Math.max(MIN_STEP_TICKS, ConfigRegistry.getGame().timing.hurlStepTicks);
}

/** Removes the first shot in the cell, spent by what ran into it. Returns false when there is none. */
export function consumeShotAt(w: EpoxyWorld, x: number, y: number): boolean {
  return spendShotAt(w, x, y) !== undefined;
}

/** Removes the first shot in the cell and returns it, or undefined when there is none. */
export function spendShotAt(w: EpoxyWorld, x: number, y: number): Shot | undefined {
  const shot = shotAt(w, x, y);
  if (!shot) return undefined;
  w.shots = w.shots.filter((s) => s !== shot);
  return shot;
}

/** Kills the player who ran into a shot (the caller spent the shot); a thrown stone has its own death message. */
export function killPlayerByShot(ctx: EpoxyContext, payload?: Shot['payload'], player: PlayerState = ctx.world.player): void {
  killPlayerAt(ctx, player, payload === undefined ? SHOT_DEATH_REASON_KEY : STONE_DEATH_REASON_KEY, SHOT_HIT_SFX);
}

/** Removes a monster that ran into a shot (the caller spent the shot). */
export function killMonsterByShot(ctx: EpoxyContext, entity: RuntimeEntity): void {
  destroyEntityByShot(ctx, entity);
}

function destroyEntityByShot(ctx: EpoxyContext, entity: RuntimeEntity): void {
  const w = ctx.world;
  removeEntity(w, entity.uid);
  releaseButtonUnder(w, entity);
  // A block or monster gone from a beam path changes the beams.
  w.beamDirty = true;
  AudioManager.playSfx(SHOT_HIT_SFX);
  ctx.emitVisual('explosion', entity.x, entity.y);
}

/** What a shot did on entering a cell: it flew on turning to `dir`, or it ended. */
type ShotEntry = { flies: true; dir: Direction } | { flies: false };

const ENDED: ShotEntry = { flies: false };

/** The tiles a CC3D shot passes although Epoxy's native shot stops at them (CC3D stops a shot only at the blockers listed in cc3dLasers). */
const CC3D_SHOT_PASSES_TILES: readonly string[] = [EXIT_TILE_ID, RECESSED_WALL_TILE_ID];

/**
 * Whether a thin wall or a closed tile side stops the shot leaving (fromX, fromY) for the next cell. On a converted CC3D
 * level a corner of ice closes none of its sides to a shot (only a thin wall does, as in CC3D), so it is read as plain floor.
 */
function shotEdgeBlocked(w: EpoxyWorld, fromX: number, fromY: number, toX: number, toY: number, dir: Direction): boolean {
  if (!w.cc3dPace) return isEdgeBlocked(w, fromX, fromY, toX, toY, dir, true);
  const idOf = (x: number, y: number): string => (ConfigRegistry.getTile(w.terrain[y][x]).cc3dCornerBounce === true ? FLOOR_TILE_ID : w.terrain[y][x]);
  return isEdgeBlockedBetween(idOf(fromX, fromY), idOf(toX, toY), w.edgeMask, w.terrain[0].length, fromX, fromY, toX, toY, dir, true);
}

/** Whether the shot goes on into the terrain of a cell: its tile is laser transparent, or a CC3D shot passes it. */
function shotPassesTerrain(w: EpoxyWorld, x: number, y: number): boolean {
  const id = w.terrain[y][x];
  if (ConfigRegistry.getTile(id).laserTransparent === true) return true;
  return w.cc3dPace && CC3D_SHOT_PASSES_TILES.includes(id);
}

/**
 * The item of a cell a shot enters: a bomb goes off with it and any other item stops it (a lit blast charge lets a shot
 * through, as it lets a creature or a block through). Returns true when the shot ended.
 */
function shotMeetsItem(ctx: EpoxyContext, x: number, y: number): boolean {
  const w = ctx.world;
  const itemId = w.items[y][x];
  if (!itemId || isLitChargeItem(itemId)) return false;
  if (ConfigRegistry.getTile(itemId).hazard === 'bomb') {
    w.items[y][x] = spentBombItem(itemId);
    AudioManager.playSfx(SHOT_BOMB_SFX);
    ctx.emitVisual('explosion', x, y);
  }
  return true;
}

/**
 * Resolves a shot entering the cell next to (fromX, fromY) in `dir`. It ends at the map edge, a thin
 * wall and any cell that is not laser transparent. Otherwise: the player there dies; an entity acts on it
 * as its shotEffect says (a mirror turns it from its front and is destroyed with it from behind, a monster
 * dies, an ice block melts, another block stops it); with no entity, a bomb item goes off with it and any
 * other item stops it. A shot meets the entity of a cell before its item. Water, fire, ice, force floors,
 * plates, buttons and teleporters do nothing to it, and it presses and takes none.
 *
 * On a converted CC3D level (cc3dPace) the order is CC3D's (cc3dLasers.resolveShotStep): the player is hit before the terrain
 * is read (a player a toggle door closed over still dies: see "order player on a closed toggle door" in cc3dEvidenceShots.test.ts), the exit and the recessed wall do not stop the shot, a corner of ice closes no side to it, and an item stops it
 * (a bomb goes off) before the entity standing on it is looked at.
 */
function enterCell(ctx: EpoxyContext, fromX: number, fromY: number, dir: Direction, payload?: Shot['payload']): ShotEntry {
  const w = ctx.world;
  const vec = DIRECTION_VECTORS[dir];
  const nx = fromX + vec.dx;
  const ny = fromY + vec.dy;
  if (!isInBounds(w, nx, ny) || shotEdgeBlocked(w, fromX, fromY, nx, ny, dir)) return ENDED;
  const struck = playerAtCell(w, nx, ny);
  if (struck !== undefined && w.cc3dPace) {
    killPlayerByShot(ctx, payload, struck);
    return ENDED;
  }
  if (!shotPassesTerrain(w, nx, ny)) return ENDED;
  if (struck !== undefined) {
    killPlayerByShot(ctx, payload, struck);
    return ENDED;
  }

  if (w.cc3dPace && shotMeetsItem(ctx, nx, ny)) return ENDED;
  const entity = getEntityAt(w, nx, ny);
  if (entity) return enterEntityCell(ctx, entity, dir);

  if (shotMeetsItem(ctx, nx, ny)) return ENDED;
  return { flies: true, dir };
}

/**
 * The tiles a converted level plays the floor-like CC3D terrains as (CC3D_FLOOR_LIKE_KINDS): the CC3D engine writes the water of a
 * melted ice block over any of them.
 */
const CC3D_MELTABLE_TILES: ReadonlySet<string> = new Set([
  FLOOR_TILE_ID, 'water', 'fire', 'ice', 'ice_corner_3d_nw', 'ice_corner_3d_ne', 'ice_corner_3d_sw', 'ice_corner_3d_se',
  'force_n', 'force_e', 'force_s', 'force_w', 'force_cycle', EXIT_TILE_ID, 'slime_3d', 'turtle', 'dirt_3d', 'gravel', 'sand',
  'teleport_forward', 'teleport_turning'
]);

/** Whether a shot that melts the block on this cell leaves what it melts into as the floor. */
function shotMeltChangesFloor(w: EpoxyWorld, x: number, y: number): boolean {
  if (!w.cc3dPace) return w.terrain[y][x] === FLOOR_TILE_ID;
  const item = w.items[y][x];
  // A bomb lies above the floor there, so CC3D leaves the cell as it is.
  if (item !== null && ConfigRegistry.getTile(item).hazard === 'bomb') return false;
  return CC3D_MELTABLE_TILES.has(w.terrain[y][x]);
}

/** The effect of a shot entering the cell of an entity. */
function enterEntityCell(ctx: EpoxyContext, entity: RuntimeEntity, dir: Direction): ShotEntry {
  const w = ctx.world;
  const effect = shotEffectOf(entity);
  if (effect === 'stop') return ENDED;
  if (effect === 'reflect') {
    const def = ConfigRegistry.getEntityDef(entity.type);
    const turned = def?.mirrorAxis === undefined ? null : reflectOnMirror(def.mirrorAxis, def.mirrorFrontCorner, dir);
    if (turned !== null) return { flies: true, dir: turned };
    // The back of a one-sided mirror: it is destroyed with the shot.
    destroyEntityByShot(ctx, entity);
    return ENDED;
  }
  if (effect === 'melt') {
    const melted = ConfigRegistry.getEntityDef(entity.type)?.meltsInFireTo;
    // Only a block standing on plain floor leaves what it melts into (on a converted CC3D level, on any floor); elsewhere the
    // terrain stays.
    if (melted !== undefined && shotMeltChangesFloor(w, entity.x, entity.y)) w.terrain[entity.y][entity.x] = melted;
  }
  destroyEntityByShot(ctx, entity);
  return ENDED;
}

/**
 * Fires every launcher linked to the trigger at (bx, by). A launcher fires at most once per tick and only
 * while its cell still holds a launcher (one under a removable top is silent until the top is gone). The
 * shot enters the cell in front of the launcher at once; if it survives that cell it flies on. A trigger
 * without a link fires nothing. Returns false when a shot killed the player.
 */
export function fireLaunchers(ctx: EpoxyContext, bx: number, by: number): boolean {
  const w = ctx.world;
  if (!w.hasLaunchers) return w.player.alive;
  for (const link of w.launcherLinks) {
    if (link.buttonX !== bx || link.buttonY !== by) continue;
    if (!fireLauncherAt(ctx, link.launcherX, link.launcherY)) return false;
  }
  return true;
}

/**
 * Fires the launcher at (lx, ly) once: the same rules as a trigger's link (the per-tick cap, the tile check, the
 * first cell entered at once), used by a trigger link and by a signal sink. Does nothing on a level without
 * launchers or when the cell holds no launcher now. Returns false when a shot killed the player.
 */
export function fireLauncherAt(ctx: EpoxyContext, lx: number, ly: number): boolean {
  const w = ctx.world;
  if (!w.hasLaunchers) return w.player.alive;
  const launcher = ConfigRegistry.getTile(w.terrain[ly]?.[lx]).shotLauncher;
  if (!launcher) return true;
  const key = cellKey(lx, ly);
  if (w.firedLaunchers.has(key)) return true;
  w.firedLaunchers.add(key);

  const entry = enterCell(ctx, lx, ly, launcher.dir);
  if (!w.player.alive) return false;
  if (!entry.flies) return true;
  const vec = DIRECTION_VECTORS[launcher.dir];
  // Fired during a tick, the shot is advanced by that same tick: it starts one tick later to keep its pace.
  const shot: Shot = { x: lx + vec.dx, y: ly + vec.dy, dir: entry.dir, cooldown: 0 };
  setShotCooldown(slowsCountdowns(w), shot, w.shotStepTicks, !w.inTick);
  w.shots.push(shot);
  return true;
}

/**
 * True when a stone thrown from (x, y) toward `dir` would travel at least one cell without being stopped at once: the
 * cell ahead is on the map, not behind a thin wall, laser transparent, free of an entity that stops a shot and free of
 * an item other than a bomb or a lit charge. A throw that fails this is refused, so no stone is spent for nothing.
 */
export function canThrowStone(w: EpoxyWorld, x: number, y: number, dir: Direction): boolean {
  const vec = DIRECTION_VECTORS[dir];
  const nx = x + vec.dx;
  const ny = y + vec.dy;
  if (!isInBounds(w, nx, ny) || isEdgeBlocked(w, x, y, nx, ny, dir, true)) return false;
  if (ConfigRegistry.getTile(w.terrain[ny][nx]).laserTransparent !== true) return false;
  const entity = getEntityAt(w, nx, ny);
  if (entity) return shotEffectOf(entity) !== 'stop';
  const itemId = w.items[ny][nx];
  return !itemId || isLitChargeItem(itemId) || ConfigRegistry.getTile(itemId).hazard === 'bomb';
}

/**
 * Throws the player's stone one cell ahead in the direction faced, by the rules of a launcher's shot: the first cell
 * is entered at once, and a stone that survives it flies on at the stone pace. The stone is single-use: it is gone
 * once it ends, wherever that is. The caller checked canThrowStone and took the stone from the player.
 */
export function throwStone(ctx: EpoxyContext): void {
  const w = ctx.world;
  const { x, y, dir } = w.player;
  const entry = enterCell(ctx, x, y, dir, STONE_SHOT_PAYLOAD);
  if (!entry.flies) return;
  const vec = DIRECTION_VECTORS[dir];
  const stepTicks = shotStepTicksOf(w, STONE_SHOT_PAYLOAD);
  w.shots.push({
    x: x + vec.dx,
    y: y + vec.dy,
    dir: entry.dir,
    cooldown: w.inTick ? stepTicks : stepTicks - 1,
    payload: STONE_SHOT_PAYLOAD
  });
}

/**
 * Moves the shots on by a tick, in the order they were fired: a shot waits out its cooldown, then crosses
 * one cell and waits again. Does nothing while the player is dead or the level is won. Two shots never
 * spend each other: they pass through one another.
 */
export function advanceShots(ctx: EpoxyContext): void {
  const w = ctx.world;
  if (w.shots.length === 0 || !w.player.alive || w.levelCompleted) return;
  for (const shot of [...w.shots]) {
    if (!w.shots.includes(shot)) continue;
    if (shot.cooldown > 0) {
      countDownShot(slowsCountdowns(w), shot);
      continue;
    }
    const entry = enterCell(ctx, shot.x, shot.y, shot.dir, shot.payload);
    if (entry.flies) {
      const vec = DIRECTION_VECTORS[shot.dir];
      shot.x += vec.dx;
      shot.y += vec.dy;
      shot.dir = entry.dir;
      setShotCooldown(slowsCountdowns(w), shot, shotStepTicksOf(w, shot.payload), true);
    } else {
      w.shots = w.shots.filter((s) => s !== shot);
    }
    if (!w.player.alive) return;
  }
}

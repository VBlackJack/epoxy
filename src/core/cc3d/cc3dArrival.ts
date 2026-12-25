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

import { triggerEntryDevice } from './cc3dDevices';
import { onShotArrival } from './cc3dLasers';
import { MAX_TOOLS, SFX, STEP_TICKS, VISUAL_COLOR } from './cc3dConstants';
import { MONSTER_TRAITS } from './cc3dMonsterTraits';
import { playerSurvivesSlime, cornerExit, isCarriedByForce, isImmune, slidesOnIce } from './cc3dTerrainRules';
import { teleportOnArrival } from './cc3dTeleports';
import {
  Actor,
  Cell,
  MobState,
  PlayerData,
  RuleContext,
  actingTerrain,
  cellOf,
  isBlockKind,
  meltIceBlock,
  nextRandomForceDirection,
  removeMob,
  removeTop,
  replaceTop,
  stepUnits,
  touch
} from './cc3dWorld';
import type { Cc3dItem } from './model';

/**
 * What happens when a mover finishes a step onto a cell (arrival) and when the
 * player starts a step onto a door, dirt, false wall or socket (entry).
 */

/**
 * Opens what the player walks into: key doors, dirt, false walls, sockets [U].
 * Returns whether it removed the top layer (the step must then be planned again,
 * because the layer below may refuse).
 */
export function openOnEntry(ctx: RuleContext, player: PlayerData, at: Cell): boolean {
  const terrain = actingTerrain(cellOf(ctx.world, at));
  switch (terrain.kind) {
    case 'door':
      if (terrain.color && terrain.color !== 'green') player.keys[terrain.color] -= 1;
      removeTop(ctx.world, at);
      ctx.emitVisual('unlock', at.x, at.y, terrain.color);
      ctx.playSfx(SFX.door);
      return true;
    case 'socket':
    case 'socket_red':
      removeTop(ctx.world, at);
      ctx.emitVisual('unlock', at.x, at.y, VISUAL_COLOR.socket);
      ctx.playSfx(SFX.socket);
      return true;
    case 'false_wall':
    case 'dirt':
      removeTop(ctx.world, at);
      return true;
    default:
      return false;
  }
}

/** Called when the actor's step ends on its cell. */
export function onArrival(ctx: RuleContext, actor: Actor): void {
  if (actor.kind === 'shot') {
    onShotArrival(actor);
    return;
  }
  const chosen = actor.chose;
  actor.drift = null;
  actor.carried = false;
  actor.chose = false;
  triggerEntryDevice(ctx, actor);
  if (actor.kind === 'player') {
    // A golem behind him may have stepped onto him: the dead take nothing.
    if (actor.alive) arrivePlayer(ctx, actor);
    return;
  }
  // Snappy and Nibble rest for a step's worth after a step they chose (not one forced or released from a clone machine); ice, force floors and teleports still act [U, 07 section 7.9 item 5].
  if (chosen && MONSTER_TRAITS[actor.kind]?.restsBetweenSteps) {
    actor.rest = stepUnits(STEP_TICKS.normal);
  }
  arriveMob(ctx, actor);
}

/**
 * The player takes a key, a tool or an orb as his step onto its cell starts. The speed orb was seen taken then [P: play log
 * session 6]; for keys, tools and the other orbs it is [U]. What community maps that offer an orb on its own hazard show is
 * only that an item protects before the hazard of its cell is judged. So a monster can step onto the cell of the key he is
 * taking and kill him. A fish is taken when the step ends, where both of our engines take it; when the real game does is
 * not observed (cc3dEvidenceStepStartItems.test.ts).
 */
export function takeOnEntry(ctx: RuleContext, at: Cell): void {
  const kind = cellOf(ctx.world, at).item?.kind;
  if (kind === undefined || kind === 'fish' || kind === 'fish_extra') return;
  pickUp(ctx, at);
  ctx.world.player.tookOnEntry = true;
}

function arrivePlayer(ctx: RuleContext, player: PlayerData): void {
  const { world } = ctx;
  const tookOnEntry = player.tookOnEntry === true;
  delete player.tookOnEntry;
  const at: Cell = { x: player.x, y: player.y };
  const terrain = actingTerrain(cellOf(world, at));
  switch (terrain.kind) {
    case 'water':
      if (!isImmune(player, 'water')) ctx.killPlayer('water');
      break;
    case 'fire':
      if (!isImmune(player, 'fire')) ctx.killPlayer('fire');
      break;
    case 'slime':
      if (playerSurvivesSlime(player)) replaceTop(world, at, { kind: 'floor' });
      else ctx.killPlayer('slime');
      break;
    case 'bomb':
      removeTop(world, at);
      ctx.killPlayer('bomb');
      break;
    case 'exit':
      world.complete = true;
      break;
    case 'gate_tools':
      player.tools = [];
      ctx.playSfx(SFX.thief);
      break;
    case 'gate_keys':
      player.keys = { red: 0, green: 0, blue: 0, yellow: 0 };
      ctx.playSfx(SFX.thief);
      break;
    case 'teleport_red':
    case 'teleport_blue':
      teleportOnArrival(ctx, player, terrain.kind);
      break;
    default:
      applyDrift(ctx, player);
  }
  if (player.alive) {
    // What the cell holds after a pickup on entry is the tool a full belt dropped there: it stays.
    if (!tookOnEntry) pickUp(ctx, at);
    // A teleport moved the player: the item of the cell he now stands on is his too [U].
    if (player.x !== at.x || player.y !== at.y) pickUp(ctx, { x: player.x, y: player.y });
  }
}

/** Ice, ice corners and random force floors set the direction the floor keeps pushing in. */
function applyDrift(ctx: RuleContext, actor: Actor): void {
  const terrain = actingTerrain(cellOf(ctx.world, actor));
  if (terrain.kind === 'ice' && slidesOnIce(actor)) actor.drift = actor.dir;
  else if (terrain.kind === 'ice_corner' && slidesOnIce(actor)) actor.drift = cornerExit(terrain, actor.dir);
  else if (terrain.kind === 'force_random') {
    // Every entry by any mob advances the shared counter, carried or not [S, 10 item 14].
    const dir = nextRandomForceDirection(ctx.world);
    if (isCarriedByForce(actor)) actor.drift = dir;
  }
}

/** A block or a monster ends a step: blocks fill water and melt [P], clean slime into floor and stay on it [U]; a monster the floor carried into a hazard it is not immune to dies [U]. */
function arriveMob(ctx: RuleContext, mob: MobState): void {
  const { world } = ctx;
  const at: Cell = { x: mob.x, y: mob.y };
  const terrain = actingTerrain(cellOf(world, at));
  const block = isBlockKind(mob.kind);
  switch (terrain.kind) {
    case 'water':
      if (block) sinkInWater(ctx, mob, at);
      else if (!isImmune(mob, 'water')) monsterDies(ctx, mob, 'splash');
      break;
    case 'fire':
      if (block && mob.kind === 'block_ice') {
        meltIceBlock(world, mob);
        ctx.emitVisual('splash', at.x, at.y);
      } else if (!block && !isImmune(mob, 'fire')) {
        monsterDies(ctx, mob, 'explosion');
      }
      break;
    case 'slime':
      if (block) {
        // The block stays as a normal block on the cleaned floor [U].
        replaceTop(world, at, { kind: 'floor' });
        ctx.emitVisual('splash', at.x, at.y);
      } else if (isImmune(mob, 'slime')) {
        mob.slimed = true;
      } else {
        monsterDies(ctx, mob, 'splash');
      }
      break;
    case 'bomb':
      // Any mob may enter a bomb; the bomb and the mob are both gone [S, 10 item 20].
      removeTop(world, at);
      monsterDies(ctx, mob, 'explosion');
      break;
    case 'dirt':
      // Blocks clear dirt by entering it; the ice block slides over it without clearing it [S, 10 items 18, 23].
      if (block && mob.kind !== 'block_ice') replaceTop(world, at, { kind: 'floor' });
      break;
    case 'socket':
      // The first mob to enter an open blue gate turns it into floor [S, 10 item 22].
      removeTop(world, at);
      break;
    case 'teleport_red':
    case 'teleport_blue':
      teleportOnArrival(ctx, mob, terrain.kind);
      break;
    default:
      applyDrift(ctx, mob);
  }
}

function monsterDies(ctx: RuleContext, mob: MobState, form: 'splash' | 'explosion'): void {
  removeMob(ctx.world, mob);
  ctx.emitVisual(form, mob.x, mob.y);
}

/**
 * A block in water is gone and the water becomes ground: dirt under a dirt block, ice under an ice block, a bridge of
 * its colour under a colour block, which the player walks on [P]. A further block rests on the bridge and is pushed on
 * from it [D: community maps cannot be finished otherwise].
 */
function sinkInWater(ctx: RuleContext, mob: MobState, at: Cell): void {
  const { world } = ctx;
  if (mob.kind === 'block_color') {
    removeMob(world, mob);
    replaceTop(world, at, { kind: 'bridge', color: mob.color });
  } else if (mob.kind === 'block_dirt' || mob.kind === 'block_ice') {
    removeMob(world, mob);
    replaceTop(world, at, { kind: mob.kind === 'block_dirt' ? 'dirt' : 'ice' });
  }
  ctx.emitVisual('splash', at.x, at.y);
  ctx.playSfx(SFX.splash);
}

function addTool(player: PlayerData, cell: { item: Cc3dItem | null }, kind: Cc3dItem['kind']): void {
  player.tools.push(kind);
  if (player.tools.length > MAX_TOOLS) {
    // The oldest tool is dropped on the cell the player stands on [U].
    const dropped = player.tools.shift();
    if (dropped) cell.item = { kind: dropped };
  }
}

/** The player takes the item of a cell he stands on. */
function pickUp(ctx: RuleContext, at: Cell): void {
  const { world } = ctx;
  const cell = cellOf(world, at);
  const item = cell.item;
  if (!item) return;
  const player = world.player;
  touch(world, at);
  cell.item = null;
  switch (item.kind) {
    case 'fish':
    case 'fish_extra':
      // An extra FISH lowers the count like any FISH; only FISH 42 were counted at the start [U].
      world.fishRemaining -= 1;
      ctx.emitVisual('chip', at.x, at.y, VISUAL_COLOR.fish);
      ctx.playSfx(SFX.chip);
      break;
    case 'key':
      if (item.color) player.keys[item.color] += 1;
      ctx.emitVisual('item', at.x, at.y, item.color);
      ctx.playSfx(SFX.item);
      break;
    default:
      addTool(player, cell, item.kind);
      ctx.emitVisual('item', at.x, at.y, VISUAL_COLOR.item);
      ctx.playSfx(SFX.item);
  }
}

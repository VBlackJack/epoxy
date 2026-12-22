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

import { CC3D_REST_PHASE_TICKS } from '../coreConstants';
import type { RuntimeEntity, Shot } from '../types';

/**
 * The countdowns of a converted CC3D level at the half speed of the speed orb: steps and waits of monsters and blocks,
 * rests and shots. A countdown stays in whole ticks, and a sparse flag marks half a tick already taken from it, so the
 * ticks left at full speed are the countdown and the half ticks left are twice the countdown less the flag. While the
 * player holds the orb a tick takes one half; losing the orb in mid-step rounds an odd half up to a whole tick, as the
 * CC3D engine does (cc3dEvidenceSpeedOrb.test.ts). Without the orb no flag is written and every countdown is as it
 * was. On the CC3D pace a countdown under way is changed here only; a cloned copy and the level start set a fresh one,
 * with no half taken. Callers pass `slowed` as the world stands at the call (slowsCountdowns in epoxyWorld): there is no
 * latch. The module imports no engine code, which keeps it out of the engine's import cycle.
 */

const HALVES_PER_TICK = 2;
/** Half ticks one tick takes at full speed, and while the orb is held. */
const HALVES_PER_NORMAL_TICK = 2;
const HALVES_PER_SLOWED_TICK = 1;

/** Each countdown an entity carries, with the flag of its half tick. A step and a block's arrival never run together. */
const ENTITY_FLAGS = { cooldownTicks: 'cc3dHalfStep', arrivalTicks: 'cc3dHalfStep', restTicks: 'cc3dHalfRest' } as const;
type EntityCountdown = keyof typeof ENTITY_FLAGS;

/** Half ticks a countdown of `ticks` still holds. */
function halvesOf(ticks: number, half: boolean | undefined): number {
  return ticks * HALVES_PER_TICK - (half === true ? 1 : 0);
}

/**
 * The half ticks a step of `ticks` ticks holds as it is set. `spent` says the tick it starts in is already counted:
 * the countdown is set in the mover's own turn, or after it.
 */
function halvesOfStep(slowed: boolean, ticks: number, spent: boolean): number {
  const rate = slowed ? HALVES_PER_SLOWED_TICK : HALVES_PER_NORMAL_TICK;
  return ticks * HALVES_PER_TICK - (spent ? rate : 0);
}

function write(entity: RuntimeEntity, field: EntityCountdown, halves: number): void {
  const ticks = Math.ceil(halves / HALVES_PER_TICK);
  entity[field] = ticks;
  if (ticks * HALVES_PER_TICK > halves) entity[ENTITY_FLAGS[field]] = true;
  else delete entity[ENTITY_FLAGS[field]];
}

/** Sets a countdown to a step (or a wait, or a rest) of `ticks` ticks; see halvesOfStep for `spent`. */
export function setCountdown(slowed: boolean, entity: RuntimeEntity, field: EntityCountdown, ticks: number, spent: boolean): void {
  write(entity, field, halvesOfStep(slowed, ticks, spent));
}

/**
 * Gives a step set as spent its first tick back: the turn that counts it down is still to come (a release or an ejection
 * made before the entity pass of the tick).
 */
export function returnSpentTick(slowed: boolean, entity: RuntimeEntity): void {
  const rate = slowed ? HALVES_PER_SLOWED_TICK : HALVES_PER_NORMAL_TICK;
  write(entity, 'cooldownTicks', halvesOf(entity.cooldownTicks, entity.cc3dHalfStep) + rate);
}

/** Makes a step's countdown at least `ticks` whole ticks, none of them taken: the first turn that counts it takes the first. */
export function raiseCooldown(entity: RuntimeEntity, ticks: number): void {
  if (halvesOf(entity.cooldownTicks, entity.cc3dHalfStep) < ticks * HALVES_PER_TICK) write(entity, 'cooldownTicks', ticks * HALVES_PER_TICK);
}

/** Sets the rest that starts at the end of the step under way: it runs beside the step and `ticks` ticks past it. */
export function setRestAfterStep(entity: RuntimeEntity, ticks: number): void {
  write(entity, 'restTicks', halvesOf(entity.cooldownTicks, entity.cc3dHalfStep) + ticks * HALVES_PER_TICK);
}

/** Ends a countdown at once. */
export function clearCooldown(entity: RuntimeEntity): void {
  entity.cooldownTicks = 0;
  delete entity.cc3dHalfStep;
}

/** A wait of one turn that the running pass is to take, whatever the speed: the next pass is free to act. */
export function setOneTurnWait(slowed: boolean, entity: RuntimeEntity): void {
  write(entity, 'cooldownTicks', slowed ? HALVES_PER_SLOWED_TICK : HALVES_PER_NORMAL_TICK);
}

/**
 * Takes one tick off a running countdown of an entity. A step that ends on an odd half wastes the other one, and the
 * CC3D engine starts the rest in full where the step ends: the rest that this step set, which runs beside it, gets that
 * half back. A step that leaves less than a full rest behind it did not set it, such as one a force floor made
 * (cc3dEvidenceSpeedOrb.test.ts).
 */
export function countDown(slowed: boolean, entity: RuntimeEntity, field: EntityCountdown): void {
  const flag = ENTITY_FLAGS[field];
  const left = halvesOf(entity[field] as number, entity[flag]) - (slowed ? HALVES_PER_SLOWED_TICK : HALVES_PER_NORMAL_TICK);
  write(entity, field, Math.max(0, left));
  if (field === 'cooldownTicks' && left < 0 && entity.restTicks !== undefined && entity.restTicks > 0) {
    const rest = halvesOf(entity.restTicks, entity.cc3dHalfRest);
    if (rest - left === CC3D_REST_PHASE_TICKS * HALVES_PER_TICK) write(entity, 'restTicks', rest - left);
  }
}

/**
 * Whether this turn takes the first half of a tick off the entity's step, leaving its countdown as it is: what was
 * queued for the end of the step then moves one pass on.
 */
export function holdsStepThisTurn(slowed: boolean, entity: RuntimeEntity): boolean {
  return entity.cooldownTicks > 0 && entity.cc3dHalfStep !== true && slowed;
}

/** Sets the wait of a shot that crosses a cell every `ticks` ticks; see halvesOfStep for `spent`. */
export function setShotCooldown(slowed: boolean, shot: Shot, ticks: number, spent: boolean): void {
  writeShot(shot, halvesOfStep(slowed, ticks, spent));
}

/** Takes one tick off a shot's wait. */
export function countDownShot(slowed: boolean, shot: Shot): void {
  writeShot(shot, Math.max(0, halvesOf(shot.cooldown, shot.cc3dHalfStep) - (slowed ? HALVES_PER_SLOWED_TICK : HALVES_PER_NORMAL_TICK)));
}

function writeShot(shot: Shot, halves: number): void {
  shot.cooldown = Math.ceil(halves / HALVES_PER_TICK);
  if (shot.cooldown * HALVES_PER_TICK > halves) shot.cc3dHalfStep = true;
  else delete shot.cc3dHalfStep;
}

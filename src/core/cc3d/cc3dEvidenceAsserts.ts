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

import { expect } from 'vitest';
import { playScenario } from './cc3dEvidenceRig';
import type { BotFrame, BotRun, EvidenceScenario } from './cc3dEvidenceRig';
import type { DiffMismatch, DifferentialPair } from './cc3dToEpoxyDifferential';

/**
 * Assertions of the coverage evidence tests. A scenario that agrees must also prove it did something (its check
 * reads the CC3D side), or an empty scenario would agree with anything.
 */

/** Asserts that both engines agree after every move, then runs the checks that prove the scenario did something. */
export function expectAgree(scenario: EvidenceScenario, check?: (pair: DifferentialPair) => void): void {
  const outcome = playScenario(scenario);
  expect(outcome.mismatch, JSON.stringify(outcome.mismatch)).toBeNull();
  check?.(outcome.pair);
}

/** A field of a bot run frame the two engines are allowed to show differently, at the frames named, and why. */
export interface FrameException {
  frames: readonly number[];
  fields: ReadonlyArray<keyof BotFrame>;
  reason: string;
}

/** The player's cell at a press: the only thing a press lets differ. */
export const playerAtPress = (frames: readonly number[]): FrameException => ({ frames, fields: ['player'], reason: 'Epoxy moves the player at the press, CC3D at the next tick' });

/** The beams at the first press, which starts play. */
export const beamAtStart: FrameException = { frames: [0], fields: ['beam'], reason: 'the first press starts play: Epoxy shows the beams at once, CC3D from the next tick' };

/** The bots and their beams on a turn: nothing else moves with a turn. */
export const botsAtTurn = (frames: readonly number[]): FrameException => ({ frames, fields: ['bots', 'beam'], reason: 'Epoxy shows the turn of a bot one tick before CC3D' });

/**
 * Asserts both engines kill the player at the same frame of a bot run, on the same cell and for the same reason, and that every
 * field of every frame agrees but those the exceptions name. Frames are compared at the same index: playBots reads CC3D one
 * frame later, which suits a player's cell that Epoxy moves at the press and would hide a death that comes at the end of a tick.
 */
export function expectSameDeath(run: BotRun, deathFrame: number, exceptions: readonly FrameException[]): void {
  for (const engine of ['cc3d', 'epoxy'] as const) expect(run.frames.findIndex((frame) => frame[engine].player.includes('x:')), engine).toBe(deathFrame);
  expect(run.frames[deathFrame].epoxy.player).toBe(run.frames[deathFrame].cc3d.player);
  run.frames.forEach((frame, index) => {
    const allowed = exceptions.filter((exception) => exception.frames.includes(index));
    for (const field of Object.keys(frame.cc3d) as Array<keyof BotFrame>) {
      if (allowed.some((exception) => exception.fields.includes(field))) continue;
      expect(frame.epoxy[field], `frame ${index}, ${field}`).toBe(frame.cc3d[field]);
    }
  });
}

/**
 * Asserts the documented disagreement: the engines first differ on `field`. The checks run on the state at that
 * moment, so they can name what CC3D did.
 */
export function expectDisagree(scenario: EvidenceScenario, field: DiffMismatch['field'], check?: (pair: DifferentialPair) => void): void {
  const outcome = playScenario(scenario);
  expect(outcome.mismatch, 'the engines no longer differ here').not.toBeNull();
  expect(outcome.mismatch?.field).toBe(field);
  check?.(outcome.pair);
}

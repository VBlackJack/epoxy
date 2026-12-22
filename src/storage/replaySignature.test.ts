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

import { describe, expect, it, vi } from 'vitest';
import {
  isReplayPlayable,
  replaySignature,
  shouldReplaceReplay,
  UNKNOWN_REPLAY_SIGNATURE,
  type SignatureLevel
} from './replaySignature';
import { sanitizeHighScores } from './persistedState';
import { CC2_RULES_VERSION, CC3D_PACE_VERSION, CC_RULES_VERSION } from '../config/constants';

const CCLP: SignatureLevel = { ruleset: 'lynx', rulesProfile: 'cclp' };

const NATIVE: SignatureLevel = {};
const CC_FLAVOR: SignatureLevel = { rulesFlavor: 'cc' };
const CC2_IMPORT = { cc2: {} } as unknown as SignatureLevel;
const LYNX: SignatureLevel = { ruleset: 'lynx' };
const CC3D: SignatureLevel = { ruleset: 'cc3d' };
const CONVERTED_BY_ID: SignatureLevel = { id: 'cc3d_p1_001~epoxy' };
const CONVERTED_BY_SOURCE = { id: 'renamed', cc3dSource: {} } as unknown as SignatureLevel;
const CONVERTED_CLASSIC: SignatureLevel = { id: 'cc3d_p1_001~epoxy', rulesFlavor: 'cc' };

describe('replaySignature', () => {
  it('signs a CCLP level with the Lynx and the CCLP rules versions, apart from plain Lynx levels', () => {
    expect(replaySignature(CCLP)).toBe('cclp:1.1');
    expect(isReplayPlayable(CCLP, 'lynx:1')).toBe(false);
    expect(isReplayPlayable(CCLP, `epoxy-cc:${CC_RULES_VERSION}`)).toBe(false);
    expect(isReplayPlayable({ ruleset: 'lynx' }, 'cclp:1.1')).toBe(false);
  });

  it('names the engine and rules version of each kind of level', () => {
    expect(replaySignature(NATIVE)).toBe('epoxy:1');
    expect(replaySignature({ ruleset: 'epoxy' })).toBe('epoxy:1');
    expect(replaySignature(CC_FLAVOR)).toBe(`epoxy-cc:${CC_RULES_VERSION}`);
    expect(replaySignature(CC2_IMPORT)).toBe(`epoxy-cc2:${CC2_RULES_VERSION}`);
    expect(replaySignature(LYNX)).toBe('lynx:1');
    expect(replaySignature(CC3D)).toBe('cc3d:3');
  });

  it('signs a CC3D level converted to Epoxy with the pace version, found by its id or its CC3D source', () => {
    expect(replaySignature(CONVERTED_BY_ID)).toBe(`epoxy-3d:${CC3D_PACE_VERSION}`);
    expect(replaySignature(CONVERTED_BY_SOURCE)).toBe(`epoxy-3d:${CC3D_PACE_VERSION}`);
  });

  it('keeps the classic signature on a converted level of the classic rules, and the native one on a native id', () => {
    expect(replaySignature(CONVERTED_CLASSIC)).toBe(`epoxy-cc:${CC_RULES_VERSION}`);
    expect(replaySignature({ id: 'custom_level' })).toBe('epoxy:1');
  });
});

describe('isReplayPlayable', () => {
  it('plays a replay recorded on the same signature', () => {
    for (const level of [NATIVE, CC_FLAVOR, LYNX, CC3D]) {
      expect(isReplayPlayable(level, replaySignature(level))).toBe(true);
    }
  });

  it('stops playing the replay of a converted level recorded before the pace, scores kept apart', () => {
    expect(isReplayPlayable(CONVERTED_BY_ID, 'epoxy:1')).toBe(false);
    expect(isReplayPlayable(CONVERTED_BY_ID, undefined)).toBe(false);
    expect(isReplayPlayable(CONVERTED_BY_ID, replaySignature(CONVERTED_BY_ID))).toBe(true);
    expect(isReplayPlayable(NATIVE, replaySignature(CONVERTED_BY_ID))).toBe(false);
  });

  it('refuses a replay recorded on another engine', () => {
    expect(isReplayPlayable(NATIVE, replaySignature(LYNX))).toBe(false);
    expect(isReplayPlayable(NATIVE, replaySignature(CC_FLAVOR))).toBe(false);
    expect(isReplayPlayable(CC_FLAVOR, replaySignature(CC3D))).toBe(false);
  });

  it('plays a legacy record without signature only on a native Epoxy level', () => {
    expect(isReplayPlayable(NATIVE, undefined)).toBe(true);
    expect(isReplayPlayable(CC_FLAVOR, undefined)).toBe(false);
    expect(isReplayPlayable(CC2_IMPORT, undefined)).toBe(false);
    expect(isReplayPlayable(LYNX, undefined)).toBe(false);
    expect(isReplayPlayable(CC3D, undefined)).toBe(false);
  });

  it('refuses a replay when the rules version was bumped', async () => {
    const stored = replaySignature(CC_FLAVOR);
    vi.resetModules();
    vi.doMock('../config/constants', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../config/constants')>()),
      CC_RULES_VERSION: CC_RULES_VERSION + 1
    }));
    const bumped = await import('./replaySignature');
    expect(bumped.replaySignature(CC_FLAVOR)).toBe(`epoxy-cc:${CC_RULES_VERSION + 1}`);
    expect(bumped.isReplayPlayable(CC_FLAVOR, stored)).toBe(false);
    expect(bumped.isReplayPlayable(NATIVE, bumped.replaySignature(NATIVE))).toBe(true);
    vi.doUnmock('../config/constants');
    vi.resetModules();
  });
});

describe('CC2-engine signature', () => {
  it('splits a CC2-engine level from the classic DAT signature', () => {
    expect(replaySignature(CC2_IMPORT)).not.toBe(replaySignature(CC_FLAVOR));
    expect(replaySignature({ rulesFlavor: 'cc', cc2: {} } as unknown as SignatureLevel)).toBe(`epoxy-cc2:${CC2_RULES_VERSION}`);
  });

  it('no longer plays an epoxy-cc replay on a CC2 level, and still plays it on a DAT level', () => {
    const stored = `epoxy-cc:${CC_RULES_VERSION}`;
    expect(isReplayPlayable(CC2_IMPORT, stored)).toBe(false);
    expect(isReplayPlayable(CC_FLAVOR, stored)).toBe(true);
  });

  it('plays an epoxy-cc2 replay on a CC2 level only', () => {
    const stored = replaySignature(CC2_IMPORT);
    expect(isReplayPlayable(CC2_IMPORT, stored)).toBe(true);
    expect(isReplayPlayable(CC_FLAVOR, stored)).toBe(false);
    expect(isReplayPlayable(NATIVE, stored)).toBe(false);
  });

  it('signs a CC2 import with the hook off a brown button, foil bumps at teleport exits, monsters taking yellow pads and ghosts packing dirt, orange buttons working their jet at the arrival and a jet hazard judged at the slot of the player, and a hook pull that moves the block at its own turn, and a bug stepping onto a lit CC2 flame jet, and a monster killed by a bomb leaving an explosion that bars the player, and a block burned by a lit flame jet doing the same, and a gray press deferred to the slot of the player with a pressing block guarded from a push and a push onto a block sliding on ice queued and a directional block on a clone machine releasing its clone in its own direction and a clone machine bounded by the grid size rather than a fixed entity cap and a black button conducting wires straight through and a queued push on a resting block held like a main-pass step and an empty no-sign naming the item dropped on it with a yellow pad under a no-sign never taken and a monster keeping the blue key it picks up without opening a door and a player walking off a pad whose jump finds no exit with the hook pulling a block onto a teleporter and on a step forced by ice, a force floor or a pad exit, a block sliding at cooldown 0 not holding the hooked player back and the outputs of one wire phase firing from the last cell to the first and a black button read by an actor at rest and emitting one wire phase after it reads and a settle between two ticks keeping what every source emitted and a counter output wired to its own input kept by the import and a jet sparing a block in mid-step with the pushes of monsters and teleporter exits timed like the player and a yellow tank let out of a cloner stepping at once and a refused one keeping no cooldown and a block skipping an occupied teleporter with a jumper holding its pad until it lands and a monster pressing a brown button ejecting what its trap holds and a blue button marking every tank, those held in cloners included, with an ejected press landing in the original tic and a push on a moving block waiting for its turn and a rolling ball destroying lit dynamite with a no-sign over a bomb staying when it is spent and a mirror pushing lines of blocks and pulling with the hook as the player does and a sliding block not pushing a block that slides itself and the hook letting go of an actor whose step ends in the same tic and an unpowered red teleporter holding what stands on it until a way opens with a push on a block reaching a teleporter sending it out that way and a monster pulled by the hook of the player not killing him and a force floor flipped by a wire or a gray button carrying what stands on it the old way for one more decision  and a green button pressed early in a tic toggling its walls before the next held move with several players and a block or a clone landing on a yellow button turning the tanks in the tic it lands and a refused monster trying again in the next frame with a clone let out onto a slide leaving in the frame Lexy does and a self wire of an AND, XOR, NAND or latch gate kept by the import and a player walking into a lit dynamite dying in place unless a helmet, his own or the one inherited from the lighter, shields him, and the hook pulling on a step that pushes a block and holding him back on a forced step and not before a lit dynamite that kills him and a monster press freeing a trapped one only when its step is done, a hooked player refused both ways on ice sliding on, a monster jumping from a pad at its slot in the next tic and a teleporter exit probe killing a player who meets a monster and a soft pad jump at the decision of the player with the cycle counting the pickup and a monster deciding on its ice load cell as on plain ground and a player bonking on ice he stands on and a fireball melting an ice block on a forced step and a pre-pass step ending in its own pass and a level with several players run in actor order with a parked player on a trap a press opened ejected rules version 96', () => {
    expect(CC2_RULES_VERSION).toBe(96);
  });

  it('a CC2 rules bump drops the CC2 replays and keeps the DAT ones', async () => {
    const storedCc2 = replaySignature(CC2_IMPORT);
    const storedDat = replaySignature(CC_FLAVOR);
    vi.resetModules();
    vi.doMock('../config/constants', async (importOriginal) => ({
      ...(await importOriginal<typeof import('../config/constants')>()),
      CC2_RULES_VERSION: CC2_RULES_VERSION + 1
    }));
    const bumped = await import('./replaySignature');
    expect(bumped.isReplayPlayable(CC2_IMPORT, storedCc2)).toBe(false);
    expect(bumped.isReplayPlayable(CC_FLAVOR, storedDat)).toBe(true);
    vi.doUnmock('../config/constants');
    vi.resetModules();
  });
});

describe('stored signature and kept scores', () => {
  const GOOD = { bestTimeRemaining: 50, minSteps: 12, bestScore: 900 };

  it('keeps the signature, the replay and the scores of a record', () => {
    const replay = [{ tick: 1, dir: 'N' }];
    const table = sanitizeHighScores({ a: { ...GOOD, replayTimedMoves: replay, replaySignature: 'lynx:1' } });
    expect(table.a.replaySignature).toBe('lynx:1');
    expect(table.a.bestScore).toBe(900);
    expect(table.a.replayTimedMoves?.length).toBe(1);
  });

  it('a mismatching signature hides the replay but keeps the score and the replay data', () => {
    const table = sanitizeHighScores({
      a: { ...GOOD, replayTimedMoves: [{ tick: 1, dir: 'N' }], replaySignature: 'lynx:1' }
    });
    expect(isReplayPlayable(NATIVE, table.a.replaySignature)).toBe(false);
    expect(table.a.minSteps).toBe(12);
    expect(table.a.replayTimedMoves?.length).toBe(1);
  });

  it('keeps a malformed signature refused, never legacy', () => {
    const table = sanitizeHighScores({
      a: { ...GOOD, replaySignature: 5 },
      b: { ...GOOD, replaySignature: '' },
      c: { ...GOOD }
    });
    expect(table.a.replaySignature).toBe(UNKNOWN_REPLAY_SIGNATURE);
    expect(table.b.replaySignature).toBe(UNKNOWN_REPLAY_SIGNATURE);
    expect(isReplayPlayable(NATIVE, table.a.replaySignature)).toBe(false);
    expect(isReplayPlayable(NATIVE, table.b.replaySignature)).toBe(false);
    expect(table.c.replaySignature).toBeUndefined();
    expect(isReplayPlayable(NATIVE, table.c.replaySignature)).toBe(true);
  });
});

describe('shouldReplaceReplay', () => {
  const replay = [{ tick: 1, dir: 'N' }];

  it('replaces on a first win and on a better run', () => {
    expect(shouldReplaceReplay(NATIVE, undefined, false)).toBe(true);
    expect(shouldReplaceReplay(NATIVE, { replayTimedMoves: replay, replaySignature: 'epoxy:1' }, true)).toBe(true);
  });

  it('keeps a playable replay on a worse run, legacy native one included', () => {
    expect(shouldReplaceReplay(NATIVE, { replayTimedMoves: replay, replaySignature: 'epoxy:1' }, false)).toBe(false);
    expect(shouldReplaceReplay(NATIVE, { replayTimedMoves: replay }, false)).toBe(false);
  });

  it('replaces an unplayable replay even on a worse run', () => {
    expect(shouldReplaceReplay(NATIVE, { replayTimedMoves: replay, replaySignature: 'lynx:1' }, false)).toBe(true);
    expect(shouldReplaceReplay(CC_FLAVOR, { replayTimedMoves: replay }, false)).toBe(true);
    expect(
      shouldReplaceReplay(NATIVE, { replayTimedMoves: replay, replaySignature: UNKNOWN_REPLAY_SIGNATURE }, false)
    ).toBe(true);
    expect(shouldReplaceReplay(NATIVE, { replayTimedMoves: [] }, false)).toBe(true);
  });
});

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

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { expectAgree } from './cc3dEvidenceAsserts';
import { classifyLevel, EPOXY_COVERAGE } from './epoxyCoverage';
import { playScenario, room } from './cc3dEvidenceRig';
import { toolBeltOf } from '../epoxy/epoxyPlayer';
import { cc3dModel } from './cc3dTestMaps';

/**
 * Coverage evidence for the four orbs (ice, force, fire, water), which Epoxy plays as boots. Each case plays a
 * tiny CC3D map on the CC3D engine and on its conversion and compares the two after every move (see
 * cc3dEvidenceRig).
 */

beforeEach(() => {
  loadTestConfigs();
});

/** The orbs a CC3D player may hold at once; a fifth tool drops the oldest on the cell, in both engines. */
const TOOL_LIMIT = 4;
/** Orb glyphs of the test maps, and the item each leaves on the ground when it is dropped. */
const ORB_ITEM: Record<string, string> = { a: 'boots_ice', o: 'boots_force', f: 'boots_fire', w: 'boots_water' };
/** The speed orb is the glyph that fills the fifth place: it is held like the others. */
const FIFTH_TOOL = 's';

describe('ice orb', () => {
  it('stops the player sliding on ice, which carries him to the first cell past it without it', () => {
    expectAgree({ rows: room('@III..'), moves: 'E' }, (pair) => {
      expect(pair.rig.player.x).toBe(5);
    });
    expectAgree({ rows: room('@aIII..'), moves: 'EE' }, (pair) => {
      expect(pair.rig.player.x).toBe(3);
      expect(pair.rig.terrainAt(3, 1)).toBe('ice');
    });
  });
});

describe('force orb', () => {
  it('stops a force floor carrying the player, which pushes him to the first cell past it without it', () => {
    expectAgree({ rows: room('@>>>..'), moves: 'E' }, (pair) => {
      expect(pair.rig.player.x).toBe(5);
    });
    expectAgree({ rows: room('@o>>>..'), moves: 'EE' }, (pair) => {
      expect(pair.rig.player.x).toBe(3);
    });
  });
});

describe('fire orb', () => {
  it('lets the player cross fire, which kills him without it', () => {
    expectAgree({ rows: room('@fF.'), moves: 'EEE' }, (pair) => {
      expect(pair.rig.player.alive).toBe(true);
      expect(pair.rig.player.x).toBe(4);
    });
    expectAgree({ rows: room('@F.'), moves: 'E' }, (pair) => {
      expect(pair.rig.player.alive).toBe(false);
    });
  });

  it('does not protect from water', () => {
    expectAgree({ rows: room('@fW.'), moves: 'EE' }, (pair) => {
      expect(pair.rig.player.alive).toBe(false);
    });
  });
});

describe('water orb', () => {
  it('lets the player cross water, which kills him without it', () => {
    expectAgree({ rows: room('@wW.'), moves: 'EEE' }, (pair) => {
      expect(pair.rig.player.alive).toBe(true);
      expect(pair.rig.player.x).toBe(4);
    });
    expectAgree({ rows: room('@W.'), moves: 'E' }, (pair) => {
      expect(pair.rig.player.alive).toBe(false);
    });
  });

  it('does not protect from fire', () => {
    expectAgree({ rows: room('@wF.'), moves: 'EE' }, (pair) => {
      expect(pair.rig.player.alive).toBe(false);
    });
  });
});

describe('the four orbs together', () => {
  it('are all kept, and each still works', () => {
    expectAgree({ rows: room('@afwo.'), moves: 'EEEEE' }, (pair) => {
      expect(pair.rig.player.boots.size).toBe(TOOL_LIMIT);
    });
  });

  it('agree when a fifth tool is picked up: both drop the oldest on the cell', () => {
    const orders = ['afwo', 'fwoa', 'woaf', 'oafw'];
    for (const order of orders) {
      expectAgree({ rows: room(`@${order}${FIFTH_TOOL}.`), moves: 'EEEEE' }, (pair) => {
        expect(pair.rig.engine.getItems()[1][2 + TOOL_LIMIT]).toBe(ORB_ITEM[order[0]]);
        expect(pair.rig.player.boots.has(ORB_ITEM[order[0]])).toBe(false);
      });
    }
  });

  it('agree on a sixth tool: the second oldest follows the first onto the next cell', () => {
    expectAgree({ rows: room('@afwosa.'), moves: 'EEEEEE' }, (pair) => {
      expect(pair.rig.engine.getItems()[1][2 + TOOL_LIMIT]).toBe('boots_ice');
      expect(pair.rig.engine.getItems()[1][3 + TOOL_LIMIT]).toBe('boots_fire');
    });
  });

  it('agree when the dropped tool is picked back: it pushes the next oldest out in its turn', () => {
    // The fifth pickup drops the ice orb on its cell; stepping off and back onto that cell takes it again and drops the fire orb.
    expectAgree({ rows: room('@afwos.'), moves: 'EEEEEEW' }, (pair) => {
      expect(pair.rig.player.boots.has('boots_ice')).toBe(true);
      expect(pair.rig.engine.getItems()[1][2 + TOOL_LIMIT]).toBe('boots_fire');
    });
  });

  it('agree when a second orb of a kind already held is the fifth tool', () => {
    expectAgree({ rows: room('@afwoa.'), moves: 'EEEEE' }, (pair) => {
      expect(pair.rig.engine.getItems()[1][2 + TOOL_LIMIT]).toBe('boots_ice');
      expect(pair.rig.player.boots.has('boots_ice')).toBe(true);
    });
  });

  it('agree on the tools held, in order, when two orbs of a kind are picked up', () => {
    expectAgree({ rows: room('@aa.'), moves: 'EEE' }, (pair) => {
      expect(pair.rig.engine.getToolKinds()).toEqual(['orb_ice', 'orb_ice']);
    });
    expectAgree({ rows: room('@aafwos.'), moves: 'EEEEEEE' }, (pair) => {
      expect(pair.rig.engine.getToolKinds()).toEqual(['orb_fire', 'orb_water', 'orb_force', 'orb_speed']);
    });
  });

  it('agree when a thief takes every tool, a second pair of a kind included', () => {
    expectAgree({ rows: room('@aaNfwos.'), moves: 'EEEEEEEE' }, (pair) => {
      expect(pair.rig.engine.getToolKinds()).toEqual(['orb_fire', 'orb_water', 'orb_force', 'orb_speed']);
    });
  });

  it('puts down the extra pair of a kind first and keeps the worn pair when the player drops it on a converted level', () => {
    const outcome = playScenario({ rows: room('@aa.'), moves: 'EE' });
    expect(outcome.mismatch).toBeNull();
    const engine = outcome.pair.epoxy;
    expect(toolBeltOf(engine.getPlayer())).toEqual(['boots_ice', 'boots_ice']);
    outcome.pair.step('E');
    expect(engine.dropItem('boots_ice')).toBe(true);
    expect(engine.getPlayer().boots.has('boots_ice')).toBe(true);
    expect(toolBeltOf(engine.getPlayer())).toEqual(['boots_ice']);
    expect(engine.getToolBelt()).toEqual(['boots_ice']);
  });

  it('agree when a fish or a key lies beside the fifth tool: neither is a tool, so neither drops one', () => {
    expectAgree({ rows: room('@afwoi.'), moves: 'EEEEE' }, (pair) => {
      expect(pair.rig.player.boots.size).toBe(TOOL_LIMIT);
      expect(pair.rig.engine.getItems()[1][2 + TOOL_LIMIT]).toBeNull();
    });
    expectAgree({ rows: room('@afwor.'), moves: 'EEEEE' }, (pair) => {
      expect(pair.rig.player.boots.size).toBe(TOOL_LIMIT);
    });
    expectAgree({ rows: room('@afwoir.'), moves: 'EEEEEE' }, (pair) => {
      expect(pair.rig.player.boots.size).toBe(TOOL_LIMIT);
    });
  });

  it('clean slime when the fire and the water orb are held together, as the Epoxy slime_3d does', () => {
    expectAgree({ rows: room('@fwL.'), moves: 'EEE' }, (pair) => {
      expect(pair.rig.player.alive).toBe(true);
      expect(pair.rig.terrainAt(4, 1)).toBe('floor');
    });
  });
});

describe('coverage verdicts that rest on this evidence', () => {
  it('plays the orbs exactly up to the cap, each reason citing this file', () => {
    for (const key of ['orb_ice', 'orb_force', 'orb_fire', 'orb_water']) {
      expect(EPOXY_COVERAGE[key].level, key).toBe('exact');
      expect(EPOXY_COVERAGE[key].reason, key).toContain('cc3dEvidenceOrbs.test.ts');
    }
  });

  it('plays every orb count exactly: a fifth item is no longer a coverage key', () => {
    expect(classifyLevel(cc3dModel(room('@afwo.')))).toEqual({ verdict: 'exact', lost: [], approx: [] });
    // Three orbs and the speed orb are four items: none can be lost, and the speed orb alone on this map is exact.
    expect(classifyLevel(cc3dModel(room('@afws.')))).toEqual({ verdict: 'exact', lost: [], approx: [] });
    // A fifth item is the cap the engines now agree on (pinned above, in every order).
    for (const order of ['afwo', 'fwoa', 'woaf', 'oafw']) {
      expect(classifyLevel(cc3dModel(room(`@${order}${FIFTH_TOOL}.`))).approx, order).toEqual(['orb_speed']);
    }
    expect(classifyLevel(cc3dModel(room('@afwoa.')))).toEqual({ verdict: 'exact', lost: [], approx: [] });
    expect(EPOXY_COVERAGE.orbs_over_cap).toBeUndefined();
  });
});

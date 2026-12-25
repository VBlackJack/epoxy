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

import { beforeEach, describe, expect, it } from 'vitest';
import { CC_RULES_VERSION } from '../config/constants';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { isReplayPlayable, replaySignature, type SignatureLevel } from './replaySignature';

const PLAIN = 'epoxy:1';
const SUFFIXED = 'epoxy:1+slime_3d:2';

function level(patch: Partial<SignatureLevel>): SignatureLevel {
  return { terrain: [['floor', 'floor']], entities: [], ...patch };
}

const WITH_SLIME: Array<[string, SignatureLevel]> = [
  ['the grid', level({ terrain: [['floor', 'slime_3d']] })],
  ['under a removable top', level({ underlays: [{ x: 0, y: 0, terrain: 'slime_3d' }] })],
  ['a monster that trails it', level({ entities: [{ type: 'omni', x: 0, y: 0, dir: 'E' }] })],
  ['a clone template that trails it', level({ cloneLinks: [{ buttonX: 0, buttonY: 0, clonerX: 1, clonerY: 0, templateType: 'omni', templateDir: 'E' }] })]
];

const WITHOUT: SignatureLevel = level({ terrain: [['slime', 'slime_cc2']], entities: [{ type: 'dirt_block', x: 0, y: 0, dir: 'E' }] });

beforeEach(() => {
  loadTestConfigs();
});

describe('the signature of a native level with the CC3D slime', () => {
  it.each(WITH_SLIME)('is suffixed when the slime is in %s', (_name, slimed) => {
    expect(replaySignature(slimed)).toBe(SUFFIXED);
  });

  it('plays a suffixed record only, never a plain or an unsigned one', () => {
    for (const [, slimed] of WITH_SLIME) {
      expect(isReplayPlayable(slimed, SUFFIXED)).toBe(true);
      expect(isReplayPlayable(slimed, PLAIN)).toBe(false);
      expect(isReplayPlayable(slimed, undefined)).toBe(false);
    }
  });

  it('leaves every other native level on the plain signature, unsigned records included', () => {
    expect(replaySignature(WITHOUT)).toBe(PLAIN);
    expect(isReplayPlayable(WITHOUT, PLAIN)).toBe(true);
    expect(isReplayPlayable(WITHOUT, undefined)).toBe(true);
    expect(isReplayPlayable(WITHOUT, SUFFIXED)).toBe(false);
  });
});

describe('the signature of a classic-rules level with the CC3D slime', () => {
  const CLASSIC = `epoxy-cc:${CC_RULES_VERSION}`;
  const slimed = level({ rulesFlavor: 'cc', terrain: [['floor', 'slime_3d']] });
  const plain = level({ rulesFlavor: 'cc' });

  it('is suffixed with the slime, and refuses a plain or an unsigned record', () => {
    expect(replaySignature(slimed)).toBe(`${CLASSIC}+slime_3d:2`);
    expect(isReplayPlayable(slimed, `${CLASSIC}+slime_3d:2`)).toBe(true);
    expect(isReplayPlayable(slimed, CLASSIC)).toBe(false);
    expect(isReplayPlayable(slimed, undefined)).toBe(false);
  });

  it('is unchanged without it, an unsigned record still refused', () => {
    expect(replaySignature(plain)).toBe(CLASSIC);
    expect(isReplayPlayable(plain, CLASSIC)).toBe(true);
    expect(isReplayPlayable(plain, undefined)).toBe(false);
  });
});

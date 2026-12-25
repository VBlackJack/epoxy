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
import { ConfigRegistry } from '../config/ConfigRegistry';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { clearsHazard } from './validatorReach';

beforeEach(() => {
  loadTestConfigs();
});

describe('clearsHazard on the CC3D slime', () => {
  it('holds for a listed block, which stays, and not for an arrow block, which is used up', () => {
    const slime = ConfigRegistry.getTile('slime_3d');
    expect(clearsHazard(slime, 'dirt_block')).toBe(true);
    expect(clearsHazard(slime, 'arrow_block_one')).toBe(false);
  });
});

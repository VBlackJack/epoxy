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

import { describe, expect, it } from 'vitest';
import { touchStripCountLabel, touchStripTimeLabel, type StripTranslate } from './touchOverlay';

const translate: StripTranslate = (key, params) => `${key}|${JSON.stringify(params ?? null)}`;

describe('touch strip labels', () => {
  it('labels the chips counter', () => {
    expect(touchStripCountLabel({ mode: 'chips', left: 4 }, translate)).toBe('hud.touch_overlay.count.chips.label|{"count":4}');
  });

  it('labels the targets counter', () => {
    expect(touchStripCountLabel({ mode: 'targets', covered: 1, total: 3 }, translate)).toBe(
      'hud.touch_overlay.count.targets.label|{"covered":1,"total":3}'
    );
  });

  it('labels the receivers counter', () => {
    expect(touchStripCountLabel({ mode: 'receivers', lit: 2, total: 5 }, translate)).toBe(
      'hud.touch_overlay.count.receivers.label|{"lit":2,"total":5}'
    );
  });

  it('labels the timer, with and without a limit', () => {
    expect(touchStripTimeLabel(42, translate)).toBe('hud.touch_overlay.count.time.label|{"seconds":42}');
    expect(touchStripTimeLabel(null, translate)).toBe('hud.touch_overlay.count.time_unlimited.label|null');
  });
});

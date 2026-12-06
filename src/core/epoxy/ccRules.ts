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

import type { CompiledLevel } from '../types';

/**
 * True when the Epoxy engine plays the level with the classic Chip's Challenge timing rules: the level asks for
 * them (`rulesFlavor` 'cc') or is a stored CC2 import (it carries `cc2`), so an import made before the flag existed
 * gets the rules without being imported again.
 */
export function usesCcRules(level: Pick<CompiledLevel, 'rulesFlavor' | 'cc2'>): boolean {
  return level.rulesFlavor === 'cc' || level.cc2 !== undefined;
}

/**
 * True for a level converted from a CC2-engine source (.c2m: CC2 and CC1 Steam). Rules calibrated on CC2-engine
 * replays are gated on this, so .DAT and native 'cc'-flavour levels keep the shared CC model.
 */
export function usesCc2Engine(level: Pick<CompiledLevel, 'cc2'>): boolean {
  return level.cc2 !== undefined;
}

/** True for a classic CC1 level (.DAT import or 'cc' flavour) played with the frozen Lynx engine's tile rules, not the CC2 engine. */
export function isClassicCc1Level(level: Pick<CompiledLevel, 'rulesFlavor' | 'cc2'>): boolean {
  return usesCcRules(level) && !usesCc2Engine(level);
}

/** Classic CC1 level: items that admit Chip only (Lynx tileRules: chip, boots and the yellow and green keys), so no block enters them. */
export const CC1_CHIP_ONLY_ITEMS: readonly string[] = ['chip', 'boots_fire', 'boots_water', 'boots_ice', 'boots_force', 'key_yellow', 'key_green'];

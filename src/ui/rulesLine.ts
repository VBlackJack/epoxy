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

import type { CompiledLevel } from '../core/types';
import { t } from '../i18n/I18nManager';
import { cc3dFidelityOf } from '../packs/cc3dMigration';

/**
 * The one line of the HUD that says which rules the level on screen plays with. Pure text from the level; no state.
 * Every wording is a whole translated sentence, so no language has to assemble one from pieces.
 */

type RulesLevel = Pick<CompiledLevel, 'id' | 'ruleset' | 'rulesFlavor' | 'cc2' | 'cc3dSource' | 'timeLimitSeconds'>;

/** Translation key of the rules line of a level. */
export function rulesLineKey(level: RulesLevel): string {
  if (level.cc2 !== undefined) return `hud.rules.cc2_${level.cc2.coverage.verdict}.label`;
  if (level.cc3dSource !== undefined) return `hud.rules.cc3d_${cc3dFidelityOf(level) ?? 'approx'}.label`;
  if (level.ruleset === 'cc3d') return 'hud.rules.cc3d_engine.label';
  if (level.ruleset === 'lynx') return 'hud.rules.lynx.label';
  if (level.rulesFlavor === 'cc') return 'hud.rules.classic.label';
  return 'hud.rules.epoxy.label';
}

/** The rules line of a level, translated. */
export function rulesLineText(level: RulesLevel): string {
  return t(rulesLineKey(level));
}

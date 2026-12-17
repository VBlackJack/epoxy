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
import { cc3dFidelityOf, type Cc3dFidelity } from '../packs/cc3dMigration';

/**
 * What the player sees of how faithfully a level converted from CC3D is played: a badge in the level lists and the
 * score table. The verdict is read again from the converter report, never stored. Pure text and elements; no state.
 */

const BADGE_CLASS = 'packs-badge';
const BADGE_VERDICT_CLASS_PREFIX = 'packs-badge-cc3d-';

/** Translation key of the badge text of a verdict. */
export function cc3dFidelityLabelKey(verdict: Cc3dFidelity): string {
  return `cc3d.fidelity.badge.${verdict}.label`;
}

/** The fidelity badge of a level converted from CC3D, or null for any other level. */
export function cc3dFidelityBadge(level: Pick<CompiledLevel, 'id' | 'cc3dSource' | 'timeLimitSeconds'>): HTMLElement | null {
  const verdict = cc3dFidelityOf(level);
  if (verdict === null) return null;
  const badge = document.createElement('span');
  badge.className = `${BADGE_CLASS} ${BADGE_VERDICT_CLASS_PREFIX}${verdict}`;
  badge.textContent = t(cc3dFidelityLabelKey(verdict));
  badge.title = t('cc3d.fidelity.title.label');
  return badge;
}

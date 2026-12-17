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

/** Badges built per idle slice: a pack of hundreds of levels never blocks the page for all of them at once. */
const BADGES_PER_SLICE = 4;
/** Delay of the slice where requestIdleCallback does not exist. */
const FALLBACK_DELAY_MS = 0;

const pending: Array<() => void> = [];
let sliceScheduled = false;

function runSlice(): void {
  sliceScheduled = false;
  for (let done = 0; done < BADGES_PER_SLICE; done++) pending.shift()?.();
  if (pending.length > 0) scheduleSlice();
}

function scheduleSlice(): void {
  if (sliceScheduled) return;
  sliceScheduled = true;
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => runSlice());
  else setTimeout(runSlice, FALLBACK_DELAY_MS);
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

/**
 * Puts the fidelity badge of a converted CC3D level at the end of `host` without blocking: the row is shown first and the
 * badge is added from an idle slice, a few levels at a time. A level that is not a converted CC3D level costs nothing.
 */
export function appendFidelityBadgeLater(host: HTMLElement, level: Pick<CompiledLevel, 'id' | 'cc3dSource' | 'timeLimitSeconds'>): void {
  if (level.cc3dSource === undefined) return;
  pending.push(() => {
    const badge = cc3dFidelityBadge(level);
    if (badge) host.append(' ', badge);
  });
  scheduleSlice();
}

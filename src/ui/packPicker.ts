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

import { CAMPAIGN_CHAPTER_PACK_IDS } from '../config/constants';
import type { LevelPack } from '../core/types';

/** The headings of the pack list, in the order they are drawn. */
const PACK_GROUPS = {
  chapters: { i18nKey: 'app.packs.group.chapters.label' },
  epoxy: { i18nKey: 'app.packs.group.epoxy.label' },
  community: { i18nKey: 'app.packs.group.community.label' },
  yours: { i18nKey: 'app.packs.group.yours.label' }
} as const;

export interface PackGroup {
  i18nKey: string;
  packs: LevelPack[];
}

/**
 * Sorts the packs under the headings of the pack list and leaves out the empty ones. The chapters follow their
 * play order; every other group keeps the order it is given.
 */
export function groupPacks(packs: readonly LevelPack[], communityIds: ReadonlySet<string>): PackGroup[] {
  const chapters = CAMPAIGN_CHAPTER_PACK_IDS.flatMap((id) => packs.filter((pack) => pack.id === id));
  const others = packs.filter((pack) => !CAMPAIGN_CHAPTER_PACK_IDS.includes(pack.id));
  const community = others.filter((pack) => communityIds.has(pack.id));
  const own = others.filter((pack) => !communityIds.has(pack.id));
  return [
    { ...PACK_GROUPS.chapters, packs: chapters },
    { ...PACK_GROUPS.epoxy, packs: own.filter((pack) => pack.builtIn === true) },
    { ...PACK_GROUPS.community, packs: community },
    { ...PACK_GROUPS.yours, packs: own.filter((pack) => pack.builtIn !== true) }
  ].filter((group) => group.packs.length > 0);
}

/** Replaces the content of a pack select with one option group per heading. */
export function fillPackSelect(
  select: HTMLSelectElement,
  groups: readonly PackGroup[],
  activeId: string,
  optionText: (pack: LevelPack) => string,
  translate: (key: string) => string
): void {
  select.replaceChildren(
    ...groups.map((group) => {
      const heading = document.createElement('optgroup');
      heading.label = translate(group.i18nKey);
      for (const pack of group.packs) {
        const option = document.createElement('option');
        option.value = pack.id;
        option.textContent = optionText(pack);
        heading.append(option);
      }
      return heading;
    })
  );
  select.value = activeId;
}

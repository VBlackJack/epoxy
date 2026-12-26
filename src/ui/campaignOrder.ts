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

/** Where the card of the last level of an own campaign leads. */
export type CampaignEnd =
  | { kind: 'remaining'; count: number; index: number }
  | { kind: 'nextPack'; packId: string; levels: number; steps: number }
  | { kind: 'endless'; levels: number; steps: number };

/** The configured order of the own campaigns (game.json campaignOrder); anything else in the list is ignored. */
export function campaignOrderOf(config: unknown): string[] {
  const order = (config as { campaignOrder?: unknown }).campaignOrder;
  return Array.isArray(order) ? order.filter((id): id is string => typeof id === 'string') : [];
}

/** The order the end card of a pack follows: the chapters lead to one another, the other packs follow the configured order. */
export function endOrderFor(
  packId: string,
  chapterIds: readonly string[],
  configuredOrder: readonly string[]
): readonly string[] {
  return chapterIds.includes(packId) ? chapterIds : configuredOrder;
}

export interface CampaignEndInput {
  order: readonly string[];
  packId: string;
  levels: ReadonlyArray<{ id: string; missingStart?: boolean }>;
  records: Readonly<Record<string, { minSteps: number } | undefined>>;
  /** True for a pack that can be played now. */
  isAvailable: (packId: string) => boolean;
}

/** Null for a pack that is not one of the own campaigns. */
export function campaignEnd(input: CampaignEndInput): CampaignEnd | null {
  const at = input.order.indexOf(input.packId);
  if (at < 0) return null;
  const unsolved = input.levels
    .map((level, index) => ({ level, index }))
    .filter(({ level }) => !level.missingStart && !input.records[level.id]);
  if (unsolved.length > 0) return { kind: 'remaining', count: unsolved.length, index: unsolved[0].index };
  const totals = {
    levels: input.levels.length,
    steps: input.levels.reduce((sum, level) => sum + (input.records[level.id]?.minSteps ?? 0), 0)
  };
  const packId = input.order.slice(at + 1).find(input.isAvailable);
  return packId === undefined ? { kind: 'endless', ...totals } : { kind: 'nextPack', packId, ...totals };
}

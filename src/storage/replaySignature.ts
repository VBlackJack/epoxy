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

import { CC2_RULES_VERSION, CC3D_PACE_VERSION, CC3D_RULES_VERSION, CCLP_RULES_VERSION, CC_RULES_VERSION, LYNX_RULES_VERSION, NATIVE_RULES_VERSION, SLIME_3D_RULES_VERSION, SLIME_3D_TILE_ID } from '../config/constants';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { isConvertedCc3dLevel } from '../core/cc3d/cc3dConstants';
import { usesCc2Engine, usesCcRules } from '../core/epoxy/ccRules';
import type { CompiledLevel } from '../core/types';

/** Level fields the signature reads. The grid and the entities of a real level tell whether it holds the CC3D slime. */
export type SignatureLevel = Pick<CompiledLevel, 'ruleset' | 'rulesFlavor' | 'cc2' | 'cc3dSource' | 'rulesProfile'> &
  Partial<Pick<CompiledLevel, 'terrain' | 'underlays' | 'entities' | 'cloneLinks'>> & { id?: string };

/** Marks the signature of a native or classic level that holds the CC3D slime, ahead of the version of its rules. */
const SLIME_3D_SUFFIX = '+slime_3d:';

function trailsSlime3d(type: string): boolean {
  return ConfigRegistry.getEntityDef(type)?.trailTile === SLIME_3D_TILE_ID;
}

/** Adds the CC3D slime rules version to the signature of a level that holds the slime. */
function withSlime3d(level: SignatureLevel, signature: string): string {
  return holdsSlime3d(level) ? `${signature}${SLIME_3D_SUFFIX}${SLIME_3D_RULES_VERSION}` : signature;
}

/** True when the CC3D slime is on the level (in the grid or under a removable top) or a monster of it, placed or cloned, leaves it behind. */
function holdsSlime3d(level: SignatureLevel): boolean {
  return (
    level.terrain?.some((row) => row.includes(SLIME_3D_TILE_ID)) === true ||
    level.underlays?.some((under) => under.terrain === SLIME_3D_TILE_ID) === true ||
    level.entities?.some((entity) => trailsSlime3d(entity.type)) === true ||
    level.cloneLinks?.some((link) => trailsSlime3d(link.templateType)) === true
  );
}

/**
 * Names the engine and rules version a replay was recorded on, such as "epoxy:1", "epoxy-cc:1", "epoxy-cc2:1" or "epoxy-3d:1".
 * A replay plays back faithfully only on the same signature.
 */
export function replaySignature(level: SignatureLevel): string {
  // A CCLP level plays the Lynx engine with modules of its own: its replays name both versions.
  if (level.ruleset === 'lynx' && level.rulesProfile === 'cclp') return `cclp:${LYNX_RULES_VERSION}.${CCLP_RULES_VERSION}`;
  if (level.ruleset === 'lynx') return `lynx:${LYNX_RULES_VERSION}`;
  if (level.ruleset === 'cc3d') return `cc3d:${CC3D_RULES_VERSION}`;
  // A CC2-engine level has its own rules version, so its rule changes leave the replays of .DAT and native classic levels alone.
  if (usesCc2Engine(level)) return `epoxy-cc2:${CC2_RULES_VERSION}`;
  if (usesCcRules(level)) return withSlime3d(level, `epoxy-cc:${CC_RULES_VERSION}`);
  // A CC3D level converted to Epoxy plays at the CC3D pace; a replay of it from before the pace never plays again.
  if (isConvertedCc3dLevel({ id: level.id ?? '', cc3dSource: level.cc3dSource })) return `epoxy-3d:${CC3D_PACE_VERSION}`;
  return withSlime3d(level, `epoxy:${NATIVE_RULES_VERSION}`);
}

/**
 * True when a stored replay may be played on the level. A record without a signature predates the tag: it
 * matches only a native Epoxy level without the CC3D slime, whose rules did not change since.
 */
export function isReplayPlayable(level: SignatureLevel, storedSignature: string | undefined): boolean {
  const current = replaySignature(level);
  if (storedSignature === undefined) return current.startsWith('epoxy:') && !current.includes(SLIME_3D_SUFFIX);
  return storedSignature === current;
}

/** Stored in place of a signature that is present but malformed: it matches no level, so its replay is never played. */
export const UNKNOWN_REPLAY_SIGNATURE = 'unknown';

/**
 * Decides whether the replay of a win replaces the stored one. A first win, a better run, or a stored replay that
 * cannot be played on the level now (other engine or rules version, no replay) replaces it; a worse run keeps a
 * replay that still plays.
 */
export function shouldReplaceReplay(
  level: SignatureLevel,
  existing: { replayTimedMoves?: unknown[]; replaySignature?: string } | undefined,
  isBetterRun: boolean
): boolean {
  if (!existing || isBetterRun) return true;
  const hasReplay = (existing.replayTimedMoves?.length ?? 0) > 0;
  return !hasReplay || !isReplayPlayable(level, existing.replaySignature);
}

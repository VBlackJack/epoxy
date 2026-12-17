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

import type { CompiledLevel, LevelPack } from '../core/types';
import { convertCc3dLevel, type ConversionResult } from '../core/cc3d/cc3dToEpoxy';

/** What the load-time migration did to the stored CC3D levels. */
export interface Cc3dMigrationReport {
  /** Levels now played on the Epoxy engine. */
  readonly converted: number;
  /** Levels whose conversion failed or is lost: they stay CC3D levels, still playable on the CC3D engine. */
  readonly kept: number;
}

export interface Cc3dPackMigration {
  readonly pack: LevelPack;
  readonly converted: number;
  readonly kept: number;
}

/** A stored level still played by the CC3D engine. */
export function isStoredCc3dLevel(level: CompiledLevel): boolean {
  return level.ruleset === 'cc3d' && level.cc3d !== undefined;
}

/** Why a CC3D level stays on the CC3D engine: its conversion threw, or the converter reports mechanics Epoxy cannot play. */
export type Cc3dKeepReason = 'failed' | 'lost';

/** The outcome of the one decision shared by the import and the load-time migration. */
export type Cc3dLevelOutcome =
  | { readonly kind: 'converted'; readonly result: ConversionResult }
  | { readonly kind: 'kept'; readonly reason: Cc3dKeepReason };

/**
 * The single decision on a decoded CC3D level, taken from the converter report (`report.lost` counts every drop) and
 * never from a coverage verdict: a level whose conversion throws, or whose report holds a lost mechanic, stays on the
 * CC3D engine as decoded. The import and the migration both call it, so the engine and the replay signature of a level
 * cannot differ between the session that imported it and a later load.
 */
export function convertOrKeepCc3dLevel(level: CompiledLevel): Cc3dLevelOutcome {
  let result: ConversionResult;
  try {
    result = convertCc3dLevel(level);
  } catch {
    return { kind: 'kept', reason: 'failed' };
  }
  return result.report.lost.length > 0 ? { kind: 'kept', reason: 'lost' } : { kind: 'converted', result };
}

/**
 * Converts the CC3D levels of a stored pack to Epoxy levels. The converted level keeps the id of the level it replaces
 * (so scores and completion stay attached) and the CC3D payload in `cc3dSource` (so it counts as converted and can be
 * converted again). A level kept by `convertOrKeepCc3dLevel` stays as it is. A pack without a CC3D level is returned unchanged,
 * which makes a second run a no-op.
 */
export function migrateCc3dPack(pack: LevelPack): Cc3dPackMigration {
  let converted = 0;
  let kept = 0;
  const levels = pack.levels.map((level) => {
    if (!isStoredCc3dLevel(level)) return level;
    const outcome = convertOrKeepCc3dLevel(level);
    if (outcome.kind === 'kept') {
      kept++;
      return level;
    }
    converted++;
    return { ...outcome.result.level, id: level.id, cc3dSource: level.cc3d, ...(level.seed !== undefined ? { seed: level.seed } : {}) };
  });
  return { pack: converted > 0 ? { ...pack, levels } : pack, converted, kept };
}

/** How faithfully Epoxy plays a level converted from CC3D: every mechanic exact, or at least one approximated. */
export type Cc3dFidelity = 'exact' | 'approx' | 'lost';

/** The verdicts already computed, by the CC3D payload the level was converted from (a level carries it for good). */
const fidelityCache = new WeakMap<NonNullable<CompiledLevel['cc3dSource']>, Cc3dFidelity>();

/**
 * Remembers the verdict the import already computed for a payload, so showing it later costs no second conversion. The key
 * is the decoded `cc3d` of the level, which becomes the `cc3dSource` of the converted one.
 */
export function rememberCc3dFidelity(source: NonNullable<CompiledLevel['cc3dSource']>, verdict: Cc3dFidelity): void {
  fidelityCache.set(source, verdict);
}

/**
 * The fidelity of a converted CC3D level, read again from the converter report of its `cc3dSource`: the same report the
 * import counts, and nothing is stored for it. It reflects the converter as it is now, not the grid as it was converted:
 * a later converter change can move a level from one verdict to another. 'lost' is a payload whose conversion now throws
 * or reports a lost mechanic (that level would stay on the CC3D engine, see `convertOrKeepCc3dLevel`). Null for a level
 * that is not a converted CC3D level.
 */
export function cc3dFidelityOf(level: Pick<CompiledLevel, 'id' | 'cc3dSource' | 'timeLimitSeconds'>): Cc3dFidelity | null {
  const source = level.cc3dSource;
  if (source === undefined) return null;
  const cached = fidelityCache.get(source);
  if (cached !== undefined) return cached;
  const outcome = convertOrKeepCc3dLevel({ id: level.id, cc3d: source, timeLimitSeconds: level.timeLimitSeconds } as CompiledLevel);
  const verdict: Cc3dFidelity = outcome.kind === 'converted' ? (outcome.result.report.approx.length > 0 ? 'approx' : 'exact') : 'lost';
  fidelityCache.set(source, verdict);
  return verdict;
}

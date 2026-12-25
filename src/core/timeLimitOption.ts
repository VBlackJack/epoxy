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

import type { CompiledLevel } from './types';

/**
 * A level played without its time limit is a copy of it with `timeLimitSeconds: 0`, the value every engine reads as "no limit".
 * Both directions are kept here: a level always gives the same copy, and whatever takes the level in the engine out of play
 * (the editor, a check of the level, the playtest recorder) goes back to the source.
 */
const copies = new WeakMap<CompiledLevel, CompiledLevel>();
const sources = new WeakMap<CompiledLevel, CompiledLevel>();

/** The copy of a level without its time limit; the level itself when it has none, which a copy already has. */
export function untimedCopyOf(level: CompiledLevel): CompiledLevel {
  if (level.timeLimitSeconds <= 0) return level;
  let copy = copies.get(level);
  if (!copy) {
    copy = { ...level, timeLimitSeconds: 0 };
    copies.set(level, copy);
    sources.set(copy, level);
  }
  return copy;
}

/** The level a copy without time limit was made from; any other level as it is. */
export function timedSourceOf(level: CompiledLevel): CompiledLevel {
  return sources.get(level) ?? level;
}

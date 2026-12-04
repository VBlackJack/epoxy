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

/**
 * Option and meter types of the level validator, kept apart so the check modules can name them without importing
 * the validator.
 */


/** How hard the validator searches the block puzzle of a 'targets' level. */
export type BlockSearchMode = 'watch' | 'exhaustive';

/**
 * Work counters a test may hand to `validate` through `ValidateOptions.meter`. `cells` sums the cells the reach
 * walks touch (queue steps, ranking flood steps, slide path lengths, grid scans, the per-mask visited grids and the
 * per-walk grid copies), `walks` counts reach walks, `passes` counts fixpoint passes and `blockNodes` sums the block
 * layouts the `targets_unsolvable` search visited (0 when it never ran). They are observed, never read: nothing here
 * feeds a budget or a verdict.
 */
export interface ValidateWorkMeter {
  cells: number;
  walks: number;
  passes: number;
  blockNodes: number;
}

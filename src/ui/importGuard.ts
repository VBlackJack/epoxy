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

/** One import at a time: a second one is refused until the first has ended, its last dialog included. */
export interface ImportGuard {
  /** True while an import runs, including while a dialog of that import waits for the player. */
  isBusy(): boolean;
  /**
   * Runs the task when no import is in progress and answers true once it has ended. While one is, the task does not run,
   * `onRefused` is called, and the answer is false.
   */
  run(task: () => Promise<void>, onRefused: () => void): Promise<boolean>;
}

/** `onBusyChange` is told when an import starts and when it ends, for the busy state shown to assistive technology. */
export function createImportGuard(onBusyChange?: (busy: boolean) => void): ImportGuard {
  let busy = false;
  return {
    isBusy: () => busy,
    async run(task, onRefused) {
      if (busy) {
        onRefused();
        return false;
      }
      busy = true;
      onBusyChange?.(true);
      try {
        await task();
      } finally {
        busy = false;
        onBusyChange?.(false);
      }
      return true;
    }
  };
}

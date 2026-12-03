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
 * One-shot notice for browser storage failures. A failure is noted as pending;
 * it is handed out once, and only while no dialog is open. It never resets, so
 * a storage that keeps failing cannot make the notice flap.
 */
export interface StorageFailureNotice {
  noteFailure(): void;
  /** True exactly once: when a failure is pending and no dialog is open. */
  take(dialogOpen: boolean): boolean;
}

type NoticeState = 'idle' | 'pending' | 'shown';

export function createStorageFailureNotice(): StorageFailureNotice {
  let state: NoticeState = 'idle';
  return {
    noteFailure(): void {
      if (state === 'idle') state = 'pending';
    },
    take(dialogOpen: boolean): boolean {
      if (state !== 'pending' || dialogOpen) return false;
      state = 'shown';
      return true;
    }
  };
}

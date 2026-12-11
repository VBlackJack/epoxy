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

/** Milliseconds a live region stays empty before the same message is put back, so that a screen reader reads it again. */
export const STATUS_REANNOUNCE_DELAY_MS = 120;

/**
 * A live region announces a change, not a text: the same message put in again is not read. When the region already shows
 * \`message\`, it is emptied here and true is returned; the caller puts the message back after STATUS_REANNOUNCE_DELAY_MS.
 */
export function emptyForReannounce(region: HTMLElement, message: string): boolean {
  if (region.textContent !== message) return false;
  region.textContent = '';
  return true;
}

/** What showing a status message does to the shell: `show` puts it up (and starts its timer), `hold` takes it away for the gap. */
export interface StatusActions {
  show(): void;
  hold(): void;
}

/**
 * Shows a status message. With `reannounce` and a toast that already shows it, the toast is emptied and the message is held back:
 * `show` runs STATUS_REANNOUNCE_DELAY_MS later through `schedule`, so that a screen reader reads it again. Nothing sets the message
 * in the gap, so an update of the HUD cannot refill the toast early.
 */
export function presentStatus(
  region: HTMLElement | null,
  message: string,
  reannounce: boolean,
  actions: StatusActions,
  schedule: (task: () => void, delayMs: number) => void
): void {
  if (reannounce && region !== null && emptyForReannounce(region, message)) {
    actions.hold();
    schedule(actions.show, STATUS_REANNOUNCE_DELAY_MS);
  } else {
    actions.show();
  }
}

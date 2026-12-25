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

import { t } from '../i18n/I18nManager';
import { byId } from './domLookup';

/** The time limit is on unless the stored value is explicitly false. */
export function parseTimeLimitEnabled(value: unknown): boolean {
  return value !== false;
}

/** The "Time limit" setting and its button in the options drawer. It only changes the levels started or restarted afterwards. */
export class TimeLimitControl {
  private on = true;

  /** `save` writes the user settings. */
  public constructor(private readonly save: () => void) {}

  public get enabled(): boolean {
    return this.on;
  }

  /** Takes the stored value; to call before the first level starts. */
  public load(stored: unknown): void {
    this.on = parseTimeLimitEnabled(stored);
  }

  public bind(): void {
    byId('btn-time-limit-toggle')?.addEventListener('click', () => {
      this.on = !this.on;
      this.save();
      this.sync();
    });
    this.sync();
  }

  /** The .active class and the wording of the button. */
  public sync(): void {
    const button = byId('btn-time-limit-toggle');
    if (!button) return;
    button.classList.toggle('active', this.on);
    button.textContent = this.on
      ? t('app.header.time_limit_toggle.action_on')
      : t('app.header.time_limit_toggle.action_off');
  }
}

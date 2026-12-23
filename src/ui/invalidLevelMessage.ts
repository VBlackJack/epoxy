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

import type { InvalidLevelError } from '../config/ConfigValidation';
import { t } from '../i18n/I18nManager';

/** The message for a level that was refused; `startKey` is the text of the screen for a level with no valid start. */
export function invalidLevelMessage(err: InvalidLevelError, startKey: string): string {
  return t(err.kind === 'unreadable' ? 'app.packs.unreadable_level_error.label' : startKey, { id: err.levelId });
}

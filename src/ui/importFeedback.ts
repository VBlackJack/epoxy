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
import type { ChoiceRequest } from './choiceDialog';

/** Where a short message about a pack operation is shown. */
export type ImportFeedbackChannel = 'window' | 'toast';

/**
 * The toast sits in the play area, behind the pack manager while it is open, so a
 * message raised from the manager goes to the status line of its own window.
 */
export function importFeedbackChannel(managerOpen: boolean): ImportFeedbackChannel {
  return managerOpen ? 'window' : 'toast';
}

/**
 * The dialog that reports a failed import. It stays until the player closes it,
 * and its message is read by assistive technology like any dialog text.
 */
export function importFailureRequest(message: string): ChoiceRequest {
  return {
    title: t('app.packs.import_failed.title.label'),
    message,
    cancelLabel: t('app.packs.manager.convert.saved.close.action'),
    options: []
  };
}

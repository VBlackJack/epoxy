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

/** The texts of the end card's "next level" button: the i18n keys of its label and of its tooltip. */
export interface NextButtonKeys {
  label: string;
  hint: string;
}

const NEXT_LEVEL_KEYS: NextButtonKeys = {
  label: 'hud.messages.next_action.action',
  hint: 'hud.messages.next_action.hint'
};

const BACK_TO_FIRST_KEYS: NextButtonKeys = {
  label: 'hud.messages.back_to_first_action.action',
  hint: 'hud.messages.back_to_first_action.hint'
};

const PLAY_AGAIN_KEYS: NextButtonKeys = {
  label: 'hud.messages.play_again_action.action',
  hint: 'hud.messages.play_again_action.hint'
};

/** What decides where the next-level button leads. */
export interface NextButtonContext {
  /** The level on screen is the last of the pack, so the button wraps round to the first one. */
  onLastLevel: boolean;
  levelCount: number;
  testPlaying: boolean;
  endless: boolean;
  /** The last room of the tutorial, which offers the campaign in place of this button. */
  tutorialEnd: boolean;
}

/** "Next level", except on the last level of a pack, where the button says it goes back to level 1 (or plays the only level again). */
export function nextButtonKeys(context: NextButtonContext): NextButtonKeys {
  const wraps = context.onLastLevel && !context.testPlaying && !context.endless && !context.tutorialEnd;
  if (!wraps) return NEXT_LEVEL_KEYS;
  // A pack of one level has no level 1 to go back to: the button plays that level again.
  return context.levelCount > 1 ? BACK_TO_FIRST_KEYS : PLAY_AGAIN_KEYS;
}

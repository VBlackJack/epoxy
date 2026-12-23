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

/** CSS variable the desktop board height is computed from (see src/style.css). */
export const TOP_BAR_HEIGHT_VAR = '--top-bar-height';

/**
 * Keeps the CSS variable equal to the height of the header, so the board takes what the window really leaves: the
 * header wraps with the window width, the language and the endless seed box. Returns a function that stops watching.
 * A browser without ResizeObserver keeps the value of the style sheet.
 */
export function watchTopBarHeight(topBar: HTMLElement, root: HTMLElement): () => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(() => {
    root.style.setProperty(TOP_BAR_HEIGHT_VAR, `${topBar.offsetHeight}px`);
  });
  observer.observe(topBar, { box: 'border-box' });
  return () => observer.disconnect();
}

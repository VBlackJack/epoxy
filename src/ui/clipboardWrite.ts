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

/** Clipboard write shared by the pack copy and share link paths. */

/**
 * Writes text with the async Clipboard API. A clipboard that neither answers nor refuses
 * (a denied permission in some panes) counts as refused: the promise rejects after timeoutMs.
 */
export async function writeTextWithTimeout(text: string, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('clipboard timeout')), timeoutMs);
  });
  try {
    await Promise.race([navigator.clipboard.writeText(text), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

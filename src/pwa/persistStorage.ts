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

/** Media query that matches when the app runs as an installed app. */
export const STANDALONE_DISPLAY_QUERY = '(display-mode: standalone)';

export interface PersistDeps {
  readonly matchMedia: (query: string) => { matches: boolean };
  readonly storage: Pick<StorageManager, 'persisted' | 'persist'> | undefined;
  readonly onInstalled: (handler: () => void) => void;
}

/**
 * Asks the browser not to evict the saves and scores of an installed app. It
 * runs when the app is opened installed, and once more when it gets installed.
 * No interface: the browser decides, and a refusal changes nothing.
 */
export function requestPersistentStorage(deps: PersistDeps): void {
  const ask = async (): Promise<void> => {
    const { storage } = deps;
    if (!storage) return;
    try {
      if (!deps.matchMedia(STANDALONE_DISPLAY_QUERY).matches) return;
      if (!(await storage.persisted())) await storage.persist();
    } catch {
      // Persistence is a request, never a requirement.
    }
  };
  void ask();
  deps.onInstalled(() => void ask());
}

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

import { PWA_CONFIG } from '../config/constants';

/** The members of a registration this module uses. */
export interface WorkerRegistration {
  readonly waiting: ServiceWorker | null;
  readonly installing: ServiceWorker | null;
  addEventListener(type: 'updatefound', listener: () => void): void;
  update(): Promise<unknown>;
  unregister(): Promise<unknown>;
}

/** The members of navigator.serviceWorker this module uses. */
export interface WorkerContainer {
  readonly controller: ServiceWorker | null;
  register(url: string, options: { scope: string }): Promise<WorkerRegistration>;
  getRegistration(scope: string): Promise<WorkerRegistration | undefined>;
  addEventListener(type: 'controllerchange', listener: () => void): void;
}

/** The update banner of index.html. */
export interface UpdateBanner {
  show(): void;
  hide(): void;
  onReload(handler: () => void): void;
  onLater(handler: () => void): void;
}

export interface RegisterDeps {
  /** True in a production build: the dev server serves modules the worker would cache stale. */
  readonly production: boolean;
  readonly secureContext: boolean;
  readonly container: WorkerContainer | null;
  readonly banner: UpdateBanner;
  readonly reload: () => void;
  /** Subscribes to the page becoming visible again; returns nothing, lives as long as the page. */
  readonly onVisible: (handler: () => void) => void;
}

/**
 * Registers the worker and offers the player a reload when a new version is
 * ready. The page never reloads by itself: a reload happens only after the
 * player clicks Reload. The first install shows no banner, because nothing is
 * outdated yet. In development an existing worker of this scope is removed, so
 * a preview build cannot answer for the dev server. Returns false when the
 * worker is not registered.
 */
export async function registerServiceWorker(deps: RegisterDeps): Promise<boolean> {
  const { container, banner } = deps;
  if (!container) return false;
  if (!deps.production) {
    try {
      await (await container.getRegistration(PWA_CONFIG.SW_SCOPE))?.unregister();
    } catch (error) {
      console.error('Service worker removal failed:', error);
    }
    return false;
  }
  if (!deps.secureContext) return false;

  // The first install claims the page without a controller before it: that is not an update.
  let hadController = container.controller !== null;
  let reloadRequested = false;
  let registration: WorkerRegistration;
  try {
    registration = await container.register(PWA_CONFIG.SW_URL, { scope: PWA_CONFIG.SW_SCOPE });
  } catch (error) {
    console.error('Service worker registration failed:', error);
    return false;
  }

  banner.onReload(() => {
    const waiting = registration.waiting;
    if (!waiting) {
      // Another tab already activated the update: this page only has to reload.
      deps.reload();
      return;
    }
    reloadRequested = true;
    waiting.postMessage({ type: PWA_CONFIG.SKIP_WAITING_MESSAGE });
  });
  banner.onLater(() => banner.hide());

  // A controller means the page is already served by a worker: a new one is an update.
  const watch = (incoming: ServiceWorker): void => {
    incoming.addEventListener('statechange', () => {
      if (incoming.state === 'installed' && container.controller) banner.show();
    });
  };

  container.addEventListener('controllerchange', () => {
    if (reloadRequested) deps.reload();
    else if (hadController) banner.show();
    hadController = true;
  });
  registration.addEventListener('updatefound', () => {
    if (registration.installing) watch(registration.installing);
  });
  // An update can already be installing before the listener above exists.
  if (registration.installing) watch(registration.installing);
  deps.onVisible(() => {
    void registration.update().catch(() => undefined);
  });
  if (registration.waiting && container.controller) banner.show();
  return true;
}

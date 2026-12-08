// @vitest-environment happy-dom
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

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PWA_CONFIG } from '../config/constants';
import { mountModals, settleAsync } from '../test/domFixture';
import { registerServiceWorker, type RegisterDeps, type WorkerContainer, type WorkerRegistration } from './registerServiceWorker';

type Listener = () => void;

/** A worker stand-in that records the messages it receives and lets a test change its state. */
class FakeWorker extends EventTarget {
  state = 'installing';
  readonly messages: unknown[] = [];
  postMessage(message: unknown): void {
    this.messages.push(message);
  }
  setState(state: string): void {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class FakeRegistration implements WorkerRegistration {
  waiting: ServiceWorker | null = null;
  installing: ServiceWorker | null = null;
  updates = 0;
  unregistered = 0;
  private readonly listeners: Listener[] = [];
  addEventListener(_type: 'updatefound', listener: Listener): void {
    this.listeners.push(listener);
  }
  async update(): Promise<void> {
    this.updates += 1;
  }
  async unregister(): Promise<void> {
    this.unregistered += 1;
  }
  foundUpdate(worker: FakeWorker): void {
    this.installing = worker as unknown as ServiceWorker;
    for (const listener of this.listeners) listener();
  }
}

class FakeContainer implements WorkerContainer {
  controller: ServiceWorker | null = null;
  readonly registration = new FakeRegistration();
  readonly registered: Array<{ url: string; scope: string }> = [];
  private readonly listeners: Listener[] = [];
  async getRegistration(): Promise<WorkerRegistration | undefined> {
    return this.registration;
  }
  async register(url: string, options: { scope: string }): Promise<WorkerRegistration> {
    this.registered.push({ url, scope: options.scope });
    return this.registration;
  }
  addEventListener(_type: 'controllerchange', listener: Listener): void {
    this.listeners.push(listener);
  }
  changeController(): void {
    for (const listener of this.listeners) listener();
  }
}

const BANNER_ID = 'update-banner';
const HIDDEN_CLASS = 'hidden';

function banner(): HTMLElement {
  return document.getElementById(BANNER_ID) as HTMLElement;
}

function click(id: string): void {
  (document.getElementById(id) as HTMLElement).click();
}

describe('registerServiceWorker', () => {
  let container: FakeContainer;
  let reload: ReturnType<typeof vi.fn<() => void>>;
  let visible: Listener | null;

  function deps(overrides: Partial<RegisterDeps> = {}): RegisterDeps {
    return {
      production: true,
      secureContext: true,
      container,
      banner: {
        show: () => banner().classList.remove(HIDDEN_CLASS),
        hide: () => banner().classList.add(HIDDEN_CLASS),
        onReload: (handler) => document.getElementById('btn-update-reload')?.addEventListener('click', handler),
        onLater: (handler) => document.getElementById('btn-update-later')?.addEventListener('click', handler)
      },
      reload,
      onVisible: (handler) => {
        visible = handler;
      },
      ...overrides
    };
  }

  beforeEach(() => {
    mountModals(BANNER_ID);
    container = new FakeContainer();
    reload = vi.fn();
    visible = null;
  });

  it('ships the banner hidden, with a status label that is filled when shown and two translated buttons', () => {
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(true);
    expect(banner().getAttribute('role')).toBeNull();
    const label = document.getElementById('update-banner-label') as HTMLElement;
    expect(label.getAttribute('role')).toBe('status');
    expect(label.textContent).toBe('');
    expect(banner().querySelectorAll('[data-i18n]')).toHaveLength(2);
  });

  it('registers the worker with the configured url and scope', async () => {
    expect(await registerServiceWorker(deps())).toBe(true);
    expect(container.registered).toEqual([{ url: PWA_CONFIG.SW_URL, scope: PWA_CONFIG.SW_SCOPE }]);
  });

  it('shows no banner on the first install, when no worker controls the page yet', async () => {
    await registerServiceWorker(deps());
    const worker = new FakeWorker();
    container.registration.foundUpdate(worker);
    worker.setState('installed');
    container.changeController();
    expect(reload).not.toHaveBeenCalled();
    // The first claim of the page is a controllerchange with no click: nothing is outdated yet.
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(true);
  });

  it('shows the banner when an update finishes installing under a controlling worker', async () => {
    container.controller = new FakeWorker() as unknown as ServiceWorker;
    await registerServiceWorker(deps());
    const worker = new FakeWorker();
    container.registration.foundUpdate(worker);
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(true);
    worker.setState('installed');
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(false);
  });

  it('shows the banner at once when an update is already waiting', async () => {
    container.controller = new FakeWorker() as unknown as ServiceWorker;
    container.registration.waiting = new FakeWorker() as unknown as ServiceWorker;
    await registerServiceWorker(deps());
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(false);
  });

  it('posts the skip-waiting message on Reload and reloads only after the new worker takes control', async () => {
    const waiting = new FakeWorker();
    container.controller = new FakeWorker() as unknown as ServiceWorker;
    container.registration.waiting = waiting as unknown as ServiceWorker;
    await registerServiceWorker(deps());
    click('btn-update-reload');
    expect(waiting.messages).toEqual([{ type: PWA_CONFIG.SKIP_WAITING_MESSAGE }]);
    expect(reload).not.toHaveBeenCalled();
    container.changeController();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reloads at once on Reload when another tab already activated the update', async () => {
    container.controller = new FakeWorker() as unknown as ServiceWorker;
    await registerServiceWorker(deps());
    container.changeController();
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    click('btn-update-reload');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('offers the banner for an update from another tab after the first install claimed the page', async () => {
    await registerServiceWorker(deps());
    container.changeController();
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(true);
    container.changeController();
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(false);
  });

  it('watches an update that was already installing when the page registered', async () => {
    container.controller = new FakeWorker() as unknown as ServiceWorker;
    const installing = new FakeWorker();
    container.registration.installing = installing as unknown as ServiceWorker;
    await registerServiceWorker(deps());
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(true);
    installing.setState('installed');
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(false);
  });

  it('never reloads on a controller change that no click asked for', async () => {
    container.controller = new FakeWorker() as unknown as ServiceWorker;
    await registerServiceWorker(deps());
    container.changeController();
    expect(reload).not.toHaveBeenCalled();
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(false);
  });

  it('hides the banner on Later', async () => {
    container.controller = new FakeWorker() as unknown as ServiceWorker;
    container.registration.waiting = new FakeWorker() as unknown as ServiceWorker;
    await registerServiceWorker(deps());
    click('btn-update-later');
    expect(banner().classList.contains(HIDDEN_CLASS)).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it('checks for an update when the page becomes visible again', async () => {
    await registerServiceWorker(deps());
    visible?.();
    await settleAsync();
    expect(container.registration.updates).toBe(1);
  });

  it('removes an existing worker in development and does not register', async () => {
    expect(await registerServiceWorker(deps({ production: false }))).toBe(false);
    expect(container.registration.unregistered).toBe(1);
    expect(container.registered).toEqual([]);
  });

  it('does not register outside a secure context or without service worker support', async () => {
    expect(await registerServiceWorker(deps({ secureContext: false }))).toBe(false);
    expect(await registerServiceWorker(deps({ container: null }))).toBe(false);
    expect(container.registered).toEqual([]);
    expect(container.registration.unregistered).toBe(0);
  });
});

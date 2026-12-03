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

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(REDUCED_MOTION_QUERY).matches
    : false;
}

/**
 * Calls `onChange` with the new value whenever the reduced motion preference
 * changes while the page is open. Returns a function that stops watching.
 */
export function watchReducedMotion(onChange: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  const listener = (e: MediaQueryListEvent): void => onChange(e.matches);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/** Scroll behavior that honors the reduced motion preference. */
export function preferredScrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}

/** The animationend listener a previous replay left pending, per element. */
const pendingEnd = new WeakMap<HTMLElement, () => void>();

/**
 * Replays a CSS animation carried by `className` on `el`, even when it is already
 * running, and removes the class once the animation ends. Under reduced motion the
 * class is removed and not added back.
 */
export function replayAnimation(el: HTMLElement, className: string): void {
  const pending = pendingEnd.get(el);
  if (pending) {
    el.removeEventListener('animationend', pending);
    pendingEnd.delete(el);
  }
  el.classList.remove(className);
  // Under reduced motion the class has no animation, so animationend would never fire.
  if (prefersReducedMotion()) return;
  // Reading layout restarts the animation when the class is added back.
  void el.offsetWidth;
  el.classList.add(className);
  const onEnd = (): void => {
    pendingEnd.delete(el);
    el.classList.remove(className);
  };
  pendingEnd.set(el, onEnd);
  el.addEventListener('animationend', onEnd, { once: true });
}

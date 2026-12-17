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

/** Distinct errors the player is told about in one page session: a broken page must not bury the game in toasts. */
export const MAX_NOTIFIED_ERRORS = 3;

/** Distinct errors remembered for the once-only rule; beyond it a new error is logged but neither stored nor announced. */
export const MAX_TRACKED_ERRORS = 50;

/** Browser notice raised by a layout observer that skipped a delivery: harmless, never a reason to alarm the player. */
const IGNORED_MESSAGE_PREFIX = 'ResizeObserver loop';

/** Where an unexpected error came from, for the log line. */
export type ErrorSource = 'render' | 'tick' | 'window' | 'promise' | 'start';

/** What identifies an error for the once-only rule: its kind and its message. */
export function errorSignature(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/** True for the browser notices that are not errors of the page. */
export function isIgnorableError(error: unknown): boolean {
  return errorSignature(error).includes(IGNORED_MESSAGE_PREFIX);
}

export interface ErrorReporterOptions {
  /** Tells the player, once per distinct error and up to MAX_NOTIFIED_ERRORS of them. */
  notify: () => void;
  /** Writes the error to the console. */
  log: (source: ErrorSource, error: unknown) => void;
}

/** Reports an unexpected error: logged and announced once, however often it repeats. */
export function createErrorReporter(options: ErrorReporterOptions): (source: ErrorSource, error: unknown) => void {
  const seen = new Set<string>();
  let notified = 0;
  return (source, error) => {
    if (isIgnorableError(error)) return;
    const signature = errorSignature(error);
    if (seen.has(signature)) return;
    const tracked = seen.size < MAX_TRACKED_ERRORS;
    if (tracked) seen.add(signature);
    options.log(source, error);
    if (tracked && notified < MAX_NOTIFIED_ERRORS) {
      notified += 1;
      options.notify();
    }
  };
}

export interface FrameLoopOptions {
  /** Draws one frame. */
  renderFrame: () => void;
  /** Asks for the next frame (requestAnimationFrame). */
  schedule: (frame: () => void) => void;
  /** Told when a frame threw; the loop goes on. */
  onError: (error: unknown) => void;
}

/** A render loop that always asks for its next frame, even when drawing this one threw. */
export function createFrameLoop(options: FrameLoopOptions): () => void {
  const frame = (): void => {
    try {
      options.renderFrame();
    } catch (error) {
      options.onError(error);
    } finally {
      options.schedule(frame);
    }
  };
  return () => options.schedule(frame);
}

export interface TickGuardOptions<K> {
  /** One game tick. */
  tick: () => void;
  /** What the failure belongs to (the level on screen): one announcement per key. */
  currentKey: () => K;
  /** Puts the game on hold; called on every failure. */
  pause: () => void;
  /** Called on the first failure of a key only. */
  onFirstFailure: (error: unknown) => void;
}

/** A tick that cannot kill the interval: a failure pauses the game and is announced once for the level. */
export function createTickGuard<K>(options: TickGuardOptions<K>): () => void {
  let announced: { key: K } | null = null;
  return () => {
    try {
      options.tick();
    } catch (error) {
      try {
        options.pause();
      } catch {
        // A game too broken to pause still must not stop the interval.
      }
      const key = options.currentKey();
      if (announced === null || announced.key !== key) {
        announced = { key };
        options.onFirstFailure(error);
      }
    }
  };
}

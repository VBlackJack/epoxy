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

/** Distinct errors remembered for the once-only rule; beyond it one line says so and later new errors are neither logged nor announced. */
export const MAX_TRACKED_ERRORS = 50;

/** Frames in a row that may fail before the loop waits between attempts instead of retrying at screen rate. */
export const MAX_CONSECUTIVE_FRAME_FAILURES = 3;

/** Wait between two attempts once the frames keep failing. */
export const FRAME_RETRY_DELAY_MS = 1000;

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
  /** Called once, when the tracked errors are full: later new errors are no longer logged. */
  logOverflow?: () => void;
}

/** Reports an unexpected error: logged and announced once, however often it repeats. */
export function createErrorReporter(options: ErrorReporterOptions): (source: ErrorSource, error: unknown) => void {
  const seen = new Set<string>();
  let notified = 0;
  let overflowLogged = false;
  return (source, error) => {
    if (isIgnorableError(error)) return;
    const signature = errorSignature(error);
    if (seen.has(signature)) return;
    if (seen.size >= MAX_TRACKED_ERRORS) {
      if (!overflowLogged) {
        overflowLogged = true;
        options.logOverflow?.();
      }
      return;
    }
    seen.add(signature);
    options.log(source, error);
    if (notified < MAX_NOTIFIED_ERRORS) {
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
  /** Asks for the next frame after a pause, once frames keep failing. */
  scheduleLater: (frame: () => void, delayMs: number) => void;
  /** Told when a frame threw; the loop goes on. */
  onError: (error: unknown) => void;
  /** Told when a frame throws after a good one (or the first frame): the page can put the game on hold. */
  onFirstFailure?: (error: unknown) => void;
}

/**
 * A render loop that always asks for its next frame, even when drawing this one threw. After
 * MAX_CONSECUTIVE_FRAME_FAILURES failures in a row it retries every FRAME_RETRY_DELAY_MS; a good frame resets the count.
 */
export function createFrameLoop(options: FrameLoopOptions): () => void {
  let failures = 0;
  const frame = (): void => {
    try {
      options.renderFrame();
      failures = 0;
    } catch (error) {
      failures += 1;
      options.onError(error);
      if (failures === 1) options.onFirstFailure?.(error);
    } finally {
      if (failures >= MAX_CONSECUTIVE_FRAME_FAILURES) options.scheduleLater(frame, FRAME_RETRY_DELAY_MS);
      else options.schedule(frame);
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

/** What stands for the key when the page cannot tell which level is on screen. */
const UNKNOWN_KEY = Symbol('unknown-key');

/**
 * A tick whose failure is caught, so the interval keeps firing: a failure pauses the game and is announced once for the
 * level. `reset` forgets the announcement, for a level that is loaded again.
 */
export function createTickGuard<K>(options: TickGuardOptions<K>): (() => void) & { reset: () => void } {
  let announced: { key: K | typeof UNKNOWN_KEY } | null = null;
  const run = (): void => {
    try {
      options.tick();
    } catch (error) {
      try {
        options.pause();
      } catch {
        // A game too broken to pause is still left to the next tick.
      }
      let key: K | typeof UNKNOWN_KEY = UNKNOWN_KEY;
      try {
        key = options.currentKey();
      } catch {
        // The sentinel keeps the once-only rule.
      }
      if (announced === null || announced.key !== key) {
        announced = { key };
        options.onFirstFailure(error);
      }
    }
  };
  return Object.assign(run, {
    reset: () => {
      announced = null;
    }
  });
}

/** After a pack is imported: 'started' when the level on screen is the one asked for, else 'failed'. */
export function importStartOutcome(onScreen: () => unknown, expected: unknown): 'started' | 'failed' {
  try {
    return expected !== undefined && onScreen() === expected ? 'started' : 'failed';
  } catch {
    return 'failed';
  }
}

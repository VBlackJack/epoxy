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

import { CclpEngine } from './cclp/CclpEngine';
import { Cc3dEngine } from './cc3d/Cc3dEngine';
import { GameEngine } from './GameEngine';
import { SeededLynxEngine } from './SeededLynxEngine';
import { PlayEngine, VisualEventCallback, WinCallback } from './PlayEngine';
import { CompiledLevel } from './types';

/**
 * Holds one engine per ruleset and hands out the one a level asks for. The
 * Lynx engine is only built when a Lynx level is first played. The callbacks
 * are given once and reach whichever engine is running, and the total score
 * runs on when the page moves from one engine to the other.
 */
export class EngineSelector {
  private readonly epoxy = new GameEngine();
  private lynx: SeededLynxEngine | null = null;
  private cclp: CclpEngine | null = null;
  private cc3d: Cc3dEngine | null = null;
  private active: PlayEngine = this.epoxy;
  private winCallback: WinCallback | null = null;
  private visualCallback: VisualEventCallback | null = null;

  /** The engine of the level played last. */
  public get current(): PlayEngine {
    return this.active;
  }

  public setOnWinCallback(cb: WinCallback): void {
    this.winCallback = cb;
    this.epoxy.setOnWinCallback(cb);
    this.lynx?.setOnWinCallback(cb);
    this.cclp?.setOnWinCallback(cb);
    this.cc3d?.setOnWinCallback(cb);
  }

  public setOnVisualEventCallback(cb: VisualEventCallback): void {
    this.visualCallback = cb;
    this.epoxy.setOnVisualEventCallback(cb);
    this.lynx?.setOnVisualEventCallback(cb);
    this.cclp?.setOnVisualEventCallback(cb);
    this.cc3d?.setOnVisualEventCallback(cb);
  }

  /** The engine that plays the level; it becomes the current one. */
  public forLevel(level: Pick<CompiledLevel, 'ruleset' | 'rulesProfile'>): PlayEngine {
    const next = this.engineFor(level.ruleset, level.rulesProfile);
    if (next !== this.active) {
      next.carryTotalScore(this.active.getTotalScore());
      this.active = next;
    }
    return next;
  }

  private engineFor(ruleset: CompiledLevel['ruleset'], profile: CompiledLevel['rulesProfile']): PlayEngine {
    switch (ruleset) {
      case 'lynx':
        // Every non-official CC1 .DAT (bundled or imported) plays the Lynx engine with the CCLP modules.
        return profile === 'cclp' ? this.cclpEngine() : this.lynxEngine();
      case 'cc3d':
        return this.cc3dEngine();
      case 'epoxy':
      case undefined:
        return this.epoxy;
      default: {
        const unreachable: never = ruleset;
        throw new Error(`Unknown ruleset: ${String(unreachable)}`);
      }
    }
  }

  private cc3dEngine(): Cc3dEngine {
    if (this.cc3d === null) {
      this.cc3d = new Cc3dEngine();
      if (this.winCallback) this.cc3d.setOnWinCallback(this.winCallback);
      if (this.visualCallback) this.cc3d.setOnVisualEventCallback(this.visualCallback);
    }
    return this.cc3d;
  }

  private cclpEngine(): CclpEngine {
    if (this.cclp === null) {
      this.cclp = new CclpEngine();
      if (this.winCallback) this.cclp.setOnWinCallback(this.winCallback);
      if (this.visualCallback) this.cclp.setOnVisualEventCallback(this.visualCallback);
    }
    return this.cclp;
  }

  private lynxEngine(): SeededLynxEngine {
    if (this.lynx === null) {
      this.lynx = new SeededLynxEngine();
      if (this.winCallback) this.lynx.setOnWinCallback(this.winCallback);
      if (this.visualCallback) this.lynx.setOnVisualEventCallback(this.visualCallback);
    }
    return this.lynx;
  }
}

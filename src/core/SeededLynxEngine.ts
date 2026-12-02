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

import { CompiledLevel } from './types';
import { LynxEngine } from './lynx/LynxEngine';
import { defaultLevelSeed } from './levelSeed';

/**
 * The Lynx engine with the level seed read: a level that carries a seed starts with it unless the caller hands one over.
 * The Lynx folder is frozen, so the fallback lives here, and every engine built on Lynx extends this class.
 */
export class SeededLynxEngine extends LynxEngine {
  public override loadLevel(level: CompiledLevel, seed?: number): void {
    super.loadLevel(level, seed ?? defaultLevelSeed(level));
  }
}

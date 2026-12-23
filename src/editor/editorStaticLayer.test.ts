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

/** A patched CC3D picture redraws what a style that joins neighbours would draw differently. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { emptyCell, eraseTop, placeLayer } from './cc3dEdits';
import { displayLayersOf, type EditorDocument } from './editorDocument';
import { cc3dStaticLayer, type MapPainterEnv, type StaticLayer } from './editorMapPainter';
import type { Cc3dLevel } from '../core/cc3d/model';

const WIDTH = 9;
const HEIGHT = 7;
const TILE = 10;

function walled(): Cc3dLevel {
  let level: Cc3dLevel = {
    mapId: 'x',
    width: WIDTH,
    height: HEIGHT,
    cells: Array.from({ length: WIDTH * HEIGHT }, () => emptyCell()),
    mobs: [],
    player: { x: 0, y: 6, dir: 'S' }
  };
  for (let x = 2; x < 7; x++) for (let y = 2; y < 5; y++) level = placeLayer(level, x, y, { kind: 'wall' });
  return level;
}

/** The cells cleared and redrawn when one wall of a kept picture is erased. */
function redrawn(joins: boolean): string[] {
  const cleared: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_target, prop) =>
      (...args: number[]): void => {
        if (prop === 'clearRect' && args[2] === TILE) cleared.push(`${args[0] / TILE},${args[1] / TILE}`);
      },
    set: () => true
  });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  const renderer = new Proxy({} as Record<string, unknown>, {
    get: (_target, prop) => {
      if (prop === 'editorNeighbours') return () => (joins ? {} : undefined);
      if (prop === 'getAppearanceKey') return () => 'look';
      return () => undefined;
    }
  });
  let layer: StaticLayer | null = null;
  const env = {
    renderer: () => renderer,
    canvas: () => ({ width: WIDTH * TILE, height: HEIGHT * TILE }),
    getStaticLayer: () => layer,
    setStaticLayer: (made: StaticLayer | null) => {
      layer = made;
    },
    holdsExtraPlayers: () => false
  } as unknown as MapPainterEnv;
  const documentOf = (level: Cc3dLevel): EditorDocument => ({ ...displayLayersOf(level), cc3d: level, ruleset: 'cc3d' }) as unknown as EditorDocument;
  const level = walled();
  cc3dStaticLayer(env, documentOf(level), TILE);
  cc3dStaticLayer(env, documentOf(eraseTop(level, 4, 3)), TILE);
  return cleared.sort();
}

describe('patched CC3D picture', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('redraws only the edited cell for a style that draws cells alone', () => {
    expect(redrawn(false)).toEqual(['4,3']);
  });

  it('redraws the eight neighbours too for a style that joins them', () => {
    expect(redrawn(true)).toEqual(['3,2', '3,3', '3,4', '4,2', '4,3', '4,4', '5,2', '5,3', '5,4']);
  });
});

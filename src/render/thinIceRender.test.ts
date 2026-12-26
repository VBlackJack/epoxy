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

/**
 * Thin ice through the real renderer: in no style does it look like floor, plain ice, water or the turtle, its
 * moving pass repaints the water under the floe, and it holds still under reduced motion.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => ({
  AudioManager: { playSfx: vi.fn() }
}));

import { ConfigRegistry } from '../config/ConfigRegistry';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { createRecordedContext } from '../test/runewardTestContext';
import { PixelRenderer } from './PixelRenderer';
import { composeRetroLayers, retroTileLayers, type RetroPass, type RetroTileInput } from './retroCompose';
import { resolveRetroRamps } from './retroSprites';
import { RENDER_STYLES } from './styles/renderStyles';
import { RUNEWARD_PAINTERS, type RunewardPaintEnv, type RunewardTilePass } from './styles/runeward/runewardTiles';
import type { TileNeighbours } from './tileNeighbours';

const TILE = 48;
const FAR_TICK = 937;
const PLAIN: TileNeighbours = { wallMask: 0, shadowMask: 0, hash: 6, cx: 2, cy: 3 };
/** Only bit 0 of the hash differs from PLAIN: the same remainder modulo 3, so the same ice crack variant. */
const MIRRORED: TileNeighbours = { ...PLAIN, hash: 9 };
const OTHERS: readonly string[] = ['floor', 'ice', 'water', 'turtle'];
/** The styles drawn with vectors: the sprite styles are compared through their composed layers. */
const VECTOR_STYLES = RENDER_STYLES.filter((style) => style.sprite === null).map((style) => style.id);

function logOf(style: (typeof VECTOR_STYLES)[number], tileId: string, nb = PLAIN, isEditor = false): string[] {
  const renderer = new PixelRenderer();
  renderer.setStyle(style);
  const { ctx, lines } = createRecordedContext();
  renderer.drawTile(ctx, tileId, 0, 0, TILE, isEditor, false, 'all', nb);
  return lines;
}

function layers(tileId: string, pass: RetroPass, phase = 0, reducedMotion = false): ReturnType<typeof retroTileLayers> {
  const resolve = (id: string) => ConfigRegistry.getTile(id);
  const input: RetroTileInput = {
    tileId, def: resolve(tileId), resolve, pass, hash: PLAIN.hash, wallMask: 0, floorDetailEvery: 5,
    isEditor: false, revealHiddenWalls: false, isClosedTrap: true, phase, reducedMotion
  };
  return retroTileLayers(input);
}

function runeward(
  pass: RunewardTilePass,
  timeTick: number,
  reducedMotion: boolean,
  tileId = 'thin_ice',
  art = ConfigRegistry.getGame().runewardArt!
): string[] {
  const env: RunewardPaintEnv = { timeTick, signalPowered: false, reducedMotion, cache: new Map(), art };
  const { ctx, lines } = createRecordedContext();
  RUNEWARD_PAINTERS.tiles[tileId](ctx, 0, 0, TILE, pass, PLAIN, env, false, false);
  return lines;
}

/** The lines a painter adds between its own save and translate, and its restore. */
const body = (lines: readonly string[]): string => lines.slice(2, -1).join('\n').replace(/gradient#\d+/g, 'gradient');

beforeEach(() => {
  loadTestConfigs();
});

describe('thin ice drawing', () => {
  it.each(VECTOR_STYLES)('is unlike floor, ice, water and turtle in %s, in play and in the editor', (style) => {
    for (const isEditor of [false, true]) {
      const thin = logOf(style, 'thin_ice', PLAIN, isEditor);
      expect(thin).toContain('clip()');
      for (const other of OTHERS) expect(logOf(style, other, PLAIN, isEditor), other).not.toEqual(thin);
    }
  });

  it.each(VECTOR_STYLES)('mirrors the floe on one bit of the cell hash in %s', (style) => {
    expect(logOf(style, 'thin_ice', MIRRORED)).not.toEqual(logOf(style, 'thin_ice'));
  });

  it('has its own pixels in the sprite styles', () => {
    const ramps = resolveRetroRamps(ConfigRegistry.getGame().retroPalettes!, 'cyber_neon');
    const pixels = (id: string): string => composeRetroLayers(layers(id, 'all'), ramps).join(',');
    for (const other of OTHERS) expect(pixels(other), other).not.toBe(pixels('thin_ice'));
  });

  it.each(['runeward', 'parchment'])('repaints the whole water and then the ice in the moving pass of %s', (variant) => {
    const game = ConfigRegistry.getGame();
    const art = variant === 'runeward' ? game.runewardArt! : game.runewardArtVariants![variant];
    const animated = body(runeward('animated', FAR_TICK, false, 'thin_ice', art));
    const water = body(runeward('all', FAR_TICK, false, 'water', art));
    const ice = body(runeward('all', FAR_TICK, false, 'ice', art));
    expect(animated.startsWith(water)).toBe(true);
    expect(animated).toContain(ice);
  });

  it('holds still under reduced motion', () => {
    expect(runeward('animated', FAR_TICK, true)).toEqual(runeward('animated', 0, true));
    expect(runeward('animated', FAR_TICK, false)).not.toEqual(runeward('animated', 0, false));
    expect(layers('thin_ice', 'animated', 3, true)).toEqual(layers('thin_ice', 'animated', 0, true));
  });
});

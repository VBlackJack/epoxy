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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { i18n, t } from '../i18n/I18nManager';
import { objectiveEdgeArrow } from '../render/pixelLinkOverlays';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { objectiveCellName } from './objectiveName';

const BOARD = {
  getTerrain: () => [
    ['wall', 'floor', 'exit'],
    ['floor', 'floor', 'floor']
  ],
  getItems: () => [
    [null, 'chip', null],
    [null, null, null]
  ]
};

describe('the next goal is named', () => {
  beforeEach(() => {
    loadTestConfigs();
  });

  afterEach(() => {
    i18n.setLocale('fr');
  });

  it('names the terrain when the cell holds no item, and the item when it does', () => {
    expect(objectiveCellName(BOARD, { x: 2, y: 0 })).toBe(t(ConfigRegistry.getTile('exit').i18nKey));
    expect(objectiveCellName(BOARD, { x: 1, y: 0 })).toBe(t(ConfigRegistry.getTile('chip').i18nKey));
    expect(objectiveCellName(BOARD, { x: 1, y: 0 })).not.toBe(objectiveCellName(BOARD, { x: 2, y: 0 }));
  });

  it('gives no coordinates, in either language and either variant', () => {
    for (const locale of ['en', 'fr']) {
      i18n.setLocale(locale);
      for (const key of ['hud.messages.objective_found.label', 'hud.messages.objective_unreachable.label']) {
        const text = t(key, { name: 'NAME' });
        expect(text).toContain('NAME');
        expect(text).not.toMatch(/\d/);
        expect(text).not.toContain('{');
      }
    }
    i18n.setLocale('fr');
    expect(t('hud.messages.objective_found.label', { name: 'Sortie' })).toBe('Prochain objectif : Sortie');
  });
});

describe('the arrow of an objective off the screen', () => {
  const WIDTH = 400;
  const HEIGHT = 300;
  const INSET = 20;

  it('is absent for an objective on screen', () => {
    expect(objectiveEdgeArrow(200, 150, WIDTH, HEIGHT, INSET)).toBeNull();
    expect(objectiveEdgeArrow(0, 300, WIDTH, HEIGHT, INSET)).toBeNull();
  });

  it('sits on the edge nearest the objective and points at it', () => {
    const right = objectiveEdgeArrow(900, 150, WIDTH, HEIGHT, INSET);
    expect(right).toEqual({ x: WIDTH - INSET, y: 150, angle: 0 });
    const above = objectiveEdgeArrow(200, -500, WIDTH, HEIGHT, INSET);
    expect(above?.x).toBeCloseTo(200);
    expect(above?.y).toBeCloseTo(INSET);
    expect(above?.angle).toBeCloseTo(-Math.PI / 2);
  });

  it('keeps its tip below the clear band at the top, where the message is shown', () => {
    const TOP_CLEAR = 70;
    const above = objectiveEdgeArrow(200, -500, WIDTH, HEIGHT, INSET, TOP_CLEAR);
    expect(above?.y).toBeCloseTo(TOP_CLEAR);
    const diagonal = objectiveEdgeArrow(-1000, -1000, WIDTH, HEIGHT, INSET, TOP_CLEAR);
    expect(diagonal!.y).toBeGreaterThanOrEqual(TOP_CLEAR - 1e-9);
    // The other edges keep the plain inset.
    expect(objectiveEdgeArrow(900, 150, WIDTH, HEIGHT, INSET, TOP_CLEAR)).toEqual({ x: WIDTH - INSET, y: 150, angle: 0 });
  });

  it('keeps a diagonal objective inside the canvas', () => {
    const corner = objectiveEdgeArrow(-1000, 1000, WIDTH, HEIGHT, INSET);
    expect(corner).not.toBeNull();
    expect(corner!.x).toBeGreaterThanOrEqual(INSET - 1e-9);
    expect(corner!.y).toBeLessThanOrEqual(HEIGHT - INSET + 1e-9);
  });
});

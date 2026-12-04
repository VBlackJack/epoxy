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

/** The geometry of the editor stage: what is in view, where a zoom pivots, and how far a wheel has turned. */

import { t } from '../i18n/I18nManager';
import type { CanvasFit, ScrollPosition, StageView } from './canvasFit';
import { EDITOR_WHEEL_ZOOM_STEP_PX } from '../ui/uiConstants';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** WheelEvent.deltaMode values for a delta counted in lines and in pages. */
const WHEEL_DELTA_LINE = 1;
const WHEEL_DELTA_PAGE = 2;
const STAGE_CENTRE_DIVISOR = 2;
const CELL_CENTRE = 0.5;

export function updateZoomControls(fit: CanvasFit): void {
  const out = byId<HTMLButtonElement>('editor-zoom-out-btn');
  const inn = byId<HTMLButtonElement>('editor-zoom-in-btn');
  if (out) out.disabled = !fit.canZoomOut;
  if (inn) inn.disabled = !fit.canZoomIn;
  const label = byId('editor-zoom-level');
  if (label) label.textContent = t('editor.layout.zoom.level.label', { percent: fit.percent });
}

/** The stage as it is scrolled and sized now, with the canvas size of `fit`. */
export function stageView(stage: HTMLElement, fit: CanvasFit): StageView {
  return {
    scrollLeft: stage.scrollLeft,
    scrollTop: stage.scrollTop,
    clientWidth: stage.clientWidth,
    clientHeight: stage.clientHeight,
    canvasCssWidth: fit.cssWidth,
    canvasCssHeight: fit.cssHeight
  };
}

/** Where a zoom pivots, in CSS pixels from the top left of the visible stage. */
export function zoomAnchor(
  stage: HTMLElement,
  view: StageView,
  fit: CanvasFit,
  pointer: { clientX: number; clientY: number } | null,
  cursor: { x: number; y: number } | null
): { x: number; y: number } {
  if (pointer) {
    const rect = stage.getBoundingClientRect();
    return { x: pointer.clientX - rect.left - stage.clientLeft, y: pointer.clientY - rect.top - stage.clientTop };
  }
  if (cursor) {
    const x = cellCentreOnScreen(cursor.x, view.scrollLeft, view.clientWidth, view.canvasCssWidth, fit.cssTileSize);
    const y = cellCentreOnScreen(cursor.y, view.scrollTop, view.clientHeight, view.canvasCssHeight, fit.cssTileSize);
    if (x >= 0 && x <= view.clientWidth && y >= 0 && y <= view.clientHeight) return { x, y };
  }
  return { x: view.clientWidth / STAGE_CENTRE_DIVISOR, y: view.clientHeight / STAGE_CENTRE_DIVISOR };
}

/** Where the middle of a cell is on one axis of the visible stage, in CSS pixels from its start. */
export function cellCentreOnScreen(index: number, scroll: number, client: number, canvasCss: number, cssTile: number): number {
  const offset = Math.max(0, (client - canvasCss) / STAGE_CENTRE_DIVISOR);
  return offset + (index + CELL_CENTRE) * cssTile - scroll;
}

export function scrollStage(stage: HTMLElement, to: ScrollPosition): void {
  stage.scrollLeft = to.left;
  stage.scrollTop = to.top;
}

/** The middle of the visible stage on one axis, in cells from the canvas start. */
function centreInCells(scroll: number, client: number, canvasCss: number, cssTile: number): number {
  const offset = Math.max(0, (client - canvasCss) / STAGE_CENTRE_DIVISOR);
  return (scroll + client / STAGE_CENTRE_DIVISOR - offset) / cssTile;
}

/** Whether any part of a cell is in the visible stage. */
function cellInView(cell: { x: number; y: number }, view: StageView, cssTile: number): boolean {
  const left = Math.max(0, (view.clientWidth - view.canvasCssWidth) / STAGE_CENTRE_DIVISOR) + cell.x * cssTile - view.scrollLeft;
  const top = Math.max(0, (view.clientHeight - view.canvasCssHeight) / STAGE_CENTRE_DIVISOR) + cell.y * cssTile - view.scrollTop;
  return left < view.clientWidth && left + cssTile > 0 && top < view.clientHeight && top + cssTile > 0;
}

/** The changed cell nearest the middle of the stage, and whether any changed cell is in view. `cells` is not empty. */
export function nearestChangedCell(
  cells: readonly { x: number; y: number }[],
  view: StageView,
  cssTile: number
): { nearest: { x: number; y: number }; anyVisible: boolean } {
  const centreX = centreInCells(view.scrollLeft, view.clientWidth, view.canvasCssWidth, cssTile);
  const centreY = centreInCells(view.scrollTop, view.clientHeight, view.canvasCssHeight, cssTile);
  let nearest = cells[0];
  let best = Infinity;
  let anyVisible = false;
  for (const cell of cells) {
    const distance = (cell.x + CELL_CENTRE - centreX) ** 2 + (cell.y + CELL_CENTRE - centreY) ** 2;
    if (distance < best) {
      best = distance;
      nearest = cell;
    }
    if (!anyVisible && cellInView(cell, view, cssTile)) anyVisible = true;
  }
  return { nearest, anyVisible };
}

/** How many zoom steps a wheel event makes, and the travel left over; a notched wheel is one step per event. */
export function wheelSteps(travel: number, ev: WheelEvent): { steps: number; travel: number } {
  if (ev.deltaMode === WHEEL_DELTA_LINE || ev.deltaMode === WHEEL_DELTA_PAGE) {
    // A notched wheel reports lines or pages: one event is one step, whatever its size.
    return { steps: Math.sign(ev.deltaY), travel: 0 };
  }
  // A change of direction drops the travel stored the other way.
  let next = travel;
  if (Math.sign(ev.deltaY) !== Math.sign(next)) next = 0;
  next += ev.deltaY;
  const steps = Math.trunc(next / EDITOR_WHEEL_ZOOM_STEP_PX);
  next -= steps * EDITOR_WHEEL_ZOOM_STEP_PX;
  return { steps, travel: next };
}

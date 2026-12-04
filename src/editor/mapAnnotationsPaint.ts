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

/** What the editor paints over the map besides the cells: the issue markers and the beam preview, and the Beams button. */

import { t } from '../i18n/I18nManager';
import type { BeamPreview } from './beamPreview';
import type { EditorDocument } from './editorDocument';
import type { IssueMarker } from './issueMarkers';
import { editableRulesetOf, LYNX_RULESET } from './paletteAvailability';
import { drawErrorMarker, drawInfoMarker, drawIssueCellBorder, drawWarningMarker } from './editorOverlayPaint';
import {
  BIOME_ACCENT_CSS_VAR,
  EDITOR_ISSUE_MARKER_ERROR_CSS_VAR,
  EDITOR_ISSUE_MARKER_FALLBACK_ERROR,
  EDITOR_ISSUE_MARKER_FALLBACK_INFO,
  EDITOR_ISSUE_MARKER_FALLBACK_WARNING,
  EDITOR_ISSUE_MARKER_STALE_ALPHA,
  EDITOR_ISSUE_MARKER_WARNING_CSS_VAR,
  EDITOR_ISSUE_MARKER_ZOOM_THRESHOLD_PX
} from '../ui/uiConstants';

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

/** The severity colours read from the theme tokens, for the biome accent they were read under. */
export interface IssueMarkerColors {
  accent: string;
  error: string;
  warning: string;
  info: string;
}

/** The severity colours from the theme tokens (info follows the biome accent), read again only when the accent changes. */
export function readIssueMarkerColors(memo: IssueMarkerColors | null): IssueMarkerColors {
  const accent = document.documentElement.style.getPropertyValue(BIOME_ACCENT_CSS_VAR);
  if (memo?.accent === accent) return memo;
  const computed = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): string => computed.getPropertyValue(name).trim() || fallback;
  return {
    accent,
    error: read(EDITOR_ISSUE_MARKER_ERROR_CSS_VAR, EDITOR_ISSUE_MARKER_FALLBACK_ERROR),
    warning: read(EDITOR_ISSUE_MARKER_WARNING_CSS_VAR, EDITOR_ISSUE_MARKER_FALLBACK_WARNING),
    info: read(BIOME_ACCENT_CSS_VAR, EDITOR_ISSUE_MARKER_FALLBACK_INFO)
  };
}

/** Paints the markers on the canvas; a stale set is dimmed and only outlined. */
export function paintIssueMarkers(
  ctx: CanvasRenderingContext2D,
  markers: readonly IssueMarker[],
  colors: { error: string; warning: string; info: string },
  s: number,
  stale: boolean
): void {
  ctx.save();
  ctx.globalAlpha = stale ? EDITOR_ISSUE_MARKER_STALE_ALPHA : 1;
  for (const marker of markers) {
    const color = colors[marker.severity];
    if (s < EDITOR_ISSUE_MARKER_ZOOM_THRESHOLD_PX) {
      if (marker.severity !== 'info') drawIssueCellBorder(ctx, marker, color, s);
    } else if (marker.severity === 'error') {
      drawErrorMarker(ctx, marker, color, s, stale);
    } else if (marker.severity === 'warning') {
      drawWarningMarker(ctx, marker, color, s, stale);
    } else {
      drawInfoMarker(ctx, marker, color, s);
    }
  }
  ctx.restore();
}

/** Why the beam preview cannot run on this level, as a locale key, or null when it can. */
export function beamPreviewUnavailableKey(doc: EditorDocument): string | null {
  if (doc.cc3d !== undefined) return 'editor.beam_preview.unavailable_cc3d.label';
  if (editableRulesetOf(doc.ruleset) === LYNX_RULESET) return 'editor.beam_preview.unavailable_lynx.label';
  return null;
}

export function beamPreviewSummary(preview: BeamPreview): string {
  const { beamCells, litReceivers, totalReceivers, gatesOpening } = preview;
  return t('editor.beam_preview.summary.label', {
    cells: beamCells.length,
    lit: litReceivers.length,
    total: totalReceivers,
    gates: gatesOpening.length
  });
}

/** The Beams button: pressed state, and unavailable with the reason on a level the preview does not cover. */
export function paintBeamPreviewButton(reasonKey: string | null, on: boolean, preview: BeamPreview): void {
  const button = byId<HTMLButtonElement>('editor-beam-preview-btn');
  if (!button) return;
  button.classList.toggle('is-unavailable', reasonKey !== null);
  if (reasonKey !== null) {
    button.setAttribute('aria-disabled', 'true');
    button.setAttribute('aria-description', t(reasonKey));
  } else {
    button.removeAttribute('aria-disabled');
    button.removeAttribute('aria-description');
  }
  button.setAttribute('aria-pressed', String(on));
  button.title =
    reasonKey !== null ? t(reasonKey) : on && preview.hasLasers ? beamPreviewSummary(preview) : t('editor.beam_preview.title.label');
}

/** The beams painted once into an off-screen canvas. */
export interface BeamLayer {
  key: string;
  canvas: HTMLCanvasElement;
}

/**
 * The cached layer when its key is `key`, else a new one painted by `paint`. Null (paint directly, keep the cache)
 * when no canvas can be created.
 */
export function buildBeamLayer(
  cache: BeamLayer | null,
  key: string,
  size: { width: number; height: number },
  paint: (ctx: CanvasRenderingContext2D) => void
): BeamLayer | null {
  if (cache?.key === key) return cache;
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const layerCtx = canvas.getContext('2d');
  if (!layerCtx) return null;
  layerCtx.imageSmoothingEnabled = false;
  paint(layerCtx);
  return { key, canvas };
}

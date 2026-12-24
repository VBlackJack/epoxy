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

import { ConfigRegistry } from '../config/ConfigRegistry';
import { deviceRelations } from '../core/DeviceRelations';
import { deriveDisplayLayers } from '../core/cc3d/cc3dLayers';
import type { Cc3dLinks } from '../core/cc3d/cc3dLinks';
import { displayShowsPanels } from '../core/cc3d/display';
import type { Cc3dCell, Cc3dLevel } from '../core/cc3d/model';
import { LYNX_RULESET } from './paletteAvailability';
import type { CloneLink, CompiledLevel, Ruleset } from '../core/types';
import { t } from '../i18n/I18nManager';
import { strokeCased } from '../render/linkCasing';
import type { PixelRenderer } from '../render/PixelRenderer';
import type { LinkCasing } from '../render/styles/painted/kitTypes';
import {
  EDITOR_BEAM_DIM_ALPHA,
  EDITOR_BEAM_GATE_COLOR,
  EDITOR_BEAM_GATE_INSET_TILE,
  EDITOR_CC3D_ARROW_HEAD_SPREAD,
  EDITOR_CC3D_ARROW_HEAD_TILE,
  EDITOR_CC3D_BADGE_RADIUS_TILE,
  EDITOR_CC3D_LINK_COLORS,
  EDITOR_CC3D_OVERLAY_ALPHA,
  EDITOR_IGNORED_LINK_ALPHA,
  EDITOR_IGNORED_LINK_DASH,
  EDITOR_CLONER_BADGE_BACKING,
  EDITOR_CLONER_BADGE_TILE,
  EDITOR_CONNECTIONS_ROW_OUTLINE_WIDTH,
  EDITOR_HOVER_OUTLINE_COLOR,
  EDITOR_ISSUE_MARKER_BANG_Y,
  EDITOR_ISSUE_MARKER_BORDER_WIDTH,
  EDITOR_ISSUE_MARKER_COUNT_MIN_TILE_PX,
  EDITOR_ISSUE_MARKER_FONT_FAMILY,
  EDITOR_ISSUE_MARKER_GLYPH_COLOR,
  EDITOR_ISSUE_MARKER_GLYPH_FONT,
  EDITOR_ISSUE_MARKER_GLYPH_INSET,
  EDITOR_ISSUE_MARKER_INFO_SCALE,
  EDITOR_ISSUE_MARKER_INSET_PX,
  EDITOR_ISSUE_MARKER_MIN_PX,
  EDITOR_ISSUE_MARKER_OUTLINE_COLOR,
  EDITOR_ISSUE_MARKER_OUTLINE_WIDTH,
  EDITOR_ISSUE_MARKER_STROKE_WIDTH,
  EDITOR_ISSUE_MARKER_TILE,
  EDITOR_LINK_LINE_WIDTH,
  EDITOR_OVERLAY_LINE_WIDTH,
  EDITOR_PASTE_PREVIEW_ALPHA,
  EDITOR_PORT_TAG_ALONG_TILE,
  EDITOR_PORT_TAG_FILL_COLOR,
  EDITOR_PORT_TAG_FONT_FAMILY,
  EDITOR_PORT_TAG_FONT_TILE,
  EDITOR_PORT_TAG_LANE_TILE,
  EDITOR_PORT_TAG_MIN_TILE_PX,
  EDITOR_PORT_TAG_OUTLINE_COLOR,
  EDITOR_PORT_TAG_STROKE_WIDTH,
  EDITOR_RELATION_COLORS,
  EDITOR_SELECTION_DASH,
  EDITOR_SELECTION_OUTLINE_COLOR,
  EDITOR_TILE_CENTER_OFFSET
} from '../ui/uiConstants';
import type { BeamPreview } from './beamPreview';
import type { Cc3dClip } from './cc3dAreaEdits';
import { linkOverlayFor, type LinkOverlay, type OverlayArrowKind } from './cc3dLinkOverlay';
import { deviceOverlayFor } from './deviceOverlay';
import type { DeviceOverlayTags } from './deviceOverlay';
import type { EditorDocument } from './editorDocument';
import { hiddenTerrainClosed } from './editorUnderlays';
import type { IssueMarker } from './issueMarkers';
import type { LinkSession, PartnerCandidates } from './linkSession';
import { gateKindOfTile } from './signalPortRoles';
import type { CellRect, Clip } from './selectionEdits';

/**
 * Overlay painting of the level editor: issue markers, link arrows and badges, port tags, selection and paste
 * outlines, and the beam preview. Free functions over a canvas context; the editor decides when to call them.
 */

/** The preview of a CC3D clip in the shape the Epoxy preview draws, derived once per clip. */
const cc3dPreviewClips = new WeakMap<Cc3dClip, Clip>();

export function drawIssueCellBorder(ctx: CanvasRenderingContext2D, marker: IssueMarker, color: string, s: number): void {
  const half = EDITOR_ISSUE_MARKER_BORDER_WIDTH / 2;
  ctx.lineWidth = EDITOR_ISSUE_MARKER_BORDER_WIDTH;
  ctx.strokeStyle = color;
  ctx.strokeRect(marker.x * s + half, marker.y * s + half, s - EDITOR_ISSUE_MARKER_BORDER_WIDTH, s - EDITOR_ISSUE_MARKER_BORDER_WIDTH);
}

function issueMarkerSize(s: number): number {
  return Math.max(EDITOR_ISSUE_MARKER_MIN_PX, EDITOR_ISSUE_MARKER_TILE * s);
}

/** Fills (fresh) or strokes (stale) the path in the severity colour, with the thin dark outline around a fresh one. */
function paintIssueShape(ctx: CanvasRenderingContext2D, color: string, stale: boolean): void {
  if (stale) {
    ctx.lineWidth = EDITOR_ISSUE_MARKER_STROKE_WIDTH;
    ctx.strokeStyle = color;
    ctx.stroke();
    return;
  }
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = EDITOR_ISSUE_MARKER_OUTLINE_WIDTH;
  ctx.strokeStyle = EDITOR_ISSUE_MARKER_OUTLINE_COLOR;
  ctx.stroke();
}

export function drawErrorMarker(ctx: CanvasRenderingContext2D, marker: IssueMarker, color: string, s: number, stale: boolean): void {
  const size = issueMarkerSize(s);
  const x0 = marker.x * s + EDITOR_ISSUE_MARKER_INSET_PX;
  const y0 = marker.y * s + EDITOR_ISSUE_MARKER_INSET_PX;
  ctx.beginPath();
  ctx.rect(x0, y0, size, size);
  paintIssueShape(ctx, color, stale);
  const g = size * EDITOR_ISSUE_MARKER_GLYPH_INSET;
  ctx.beginPath();
  ctx.moveTo(x0 + g, y0 + g);
  ctx.lineTo(x0 + size - g, y0 + size - g);
  ctx.moveTo(x0 + size - g, y0 + g);
  ctx.lineTo(x0 + g, y0 + size - g);
  ctx.lineWidth = EDITOR_ISSUE_MARKER_OUTLINE_WIDTH;
  ctx.strokeStyle = stale ? color : EDITOR_ISSUE_MARKER_GLYPH_COLOR;
  ctx.stroke();
  drawIssueCount(ctx, marker, x0, y0, size, s);
}

export function drawWarningMarker(ctx: CanvasRenderingContext2D, marker: IssueMarker, color: string, s: number, stale: boolean): void {
  const size = issueMarkerSize(s);
  const x0 = marker.x * s + EDITOR_ISSUE_MARKER_INSET_PX;
  const y0 = marker.y * s + EDITOR_ISSUE_MARKER_INSET_PX;
  ctx.beginPath();
  ctx.moveTo(x0 + size / 2, y0);
  ctx.lineTo(x0 + size, y0 + size);
  ctx.lineTo(x0, y0 + size);
  ctx.closePath();
  paintIssueShape(ctx, color, stale);
  ctx.fillStyle = stale ? color : EDITOR_ISSUE_MARKER_GLYPH_COLOR;
  ctx.font = `bold ${size * EDITOR_ISSUE_MARKER_GLYPH_FONT}px ${EDITOR_ISSUE_MARKER_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', x0 + size / 2, y0 + size * EDITOR_ISSUE_MARKER_BANG_Y);
  drawIssueCount(ctx, marker, x0, y0, size, s);
}

export function drawInfoMarker(ctx: CanvasRenderingContext2D, marker: IssueMarker, color: string, s: number): void {
  const size = issueMarkerSize(s) * EDITOR_ISSUE_MARKER_INFO_SCALE;
  const x0 = marker.x * s + EDITOR_ISSUE_MARKER_INSET_PX;
  const y0 = marker.y * s + EDITOR_ISSUE_MARKER_INSET_PX;
  ctx.beginPath();
  ctx.arc(x0 + size / 2, y0 + size / 2, size / 2, 0, Math.PI * 2);
  ctx.lineWidth = EDITOR_ISSUE_MARKER_STROKE_WIDTH + 2 * EDITOR_ISSUE_MARKER_OUTLINE_WIDTH;
  ctx.strokeStyle = EDITOR_ISSUE_MARKER_OUTLINE_COLOR;
  ctx.stroke();
  ctx.lineWidth = EDITOR_ISSUE_MARKER_STROKE_WIDTH;
  ctx.strokeStyle = color;
  ctx.stroke();
  drawIssueCount(ctx, marker, x0, y0, size, s);
}

/** The number of issues on a cell, written beside its marker when more than one names it and the tile is large. */
function drawIssueCount(ctx: CanvasRenderingContext2D, marker: IssueMarker, x0: number, y0: number, size: number, s: number): void {
  if (marker.count <= 1 || s < EDITOR_ISSUE_MARKER_COUNT_MIN_TILE_PX) return;
  const text = String(marker.count);
  const x = x0 + size + EDITOR_ISSUE_MARKER_INSET_PX;
  ctx.font = `bold ${size * EDITOR_ISSUE_MARKER_GLYPH_FONT}px ${EDITOR_ISSUE_MARKER_FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.lineWidth = EDITOR_ISSUE_MARKER_STROKE_WIDTH;
  ctx.strokeStyle = EDITOR_ISSUE_MARKER_OUTLINE_COLOR;
  ctx.strokeText(text, x, y0);
  ctx.fillStyle = EDITOR_ISSUE_MARKER_GLYPH_COLOR;
  ctx.fillText(text, x, y0);
}

/** Paints the beams at tick 0, the dimmed later facings of the turning turrets and the gate markers. */
export function paintBeamPreview(ctx: CanvasRenderingContext2D, renderer: PixelRenderer, doc: EditorDocument, preview: BeamPreview, s: number): void {
  const board = {
    entities: doc.entities.map((entity) => ({ ...entity, kind: ConfigRegistry.getEntityDef(entity.type)?.kind ?? '' })),
    terrain: doc.terrain,
    originX: 0,
    originY: 0,
    region: { x0: 0, y0: 0 },
    unit: s,
    round: true
  };
  ctx.save();
  ctx.globalAlpha = 1;
  renderer.drawBeamCells(ctx, {
    ...board,
    cells: preview.beamCells,
    emitterCells: preview.emitterCells,
    litReceivers: preview.litReceivers
  });
  ctx.globalAlpha = EDITOR_BEAM_DIM_ALPHA;
  renderer.drawBeamCells(ctx, { ...board, cells: preview.dimTurretCells, emitterCells: [], litReceivers: [] });
  ctx.globalAlpha = 1;
  ctx.lineWidth = EDITOR_OVERLAY_LINE_WIDTH;
  ctx.strokeStyle = EDITOR_BEAM_GATE_COLOR;
  const inset = s * EDITOR_BEAM_GATE_INSET_TILE;
  for (const gate of preview.gatesOpening) ctx.strokeRect(gate.x * s + inset, gate.y * s + inset, s - inset * 2, s - inset * 2);
  ctx.restore();
}

export function outlineRect(ctx: CanvasRenderingContext2D, rect: CellRect, s: number, alpha: number): void {
  const inset = EDITOR_OVERLAY_LINE_WIDTH / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = EDITOR_OVERLAY_LINE_WIDTH;
  ctx.strokeStyle = EDITOR_SELECTION_OUTLINE_COLOR;
  ctx.setLineDash([...EDITOR_SELECTION_DASH]);
  ctx.strokeRect(
    rect.x * s + inset,
    rect.y * s + inset,
    rect.width * s - EDITOR_OVERLAY_LINE_WIDTH,
    rect.height * s - EDITOR_OVERLAY_LINE_WIDTH
  );
  ctx.restore();
}

/** A CC3D clip as the layers the preview draws: its mobs are already relative to the clip. */
export function cc3dPreviewOf(clip: Cc3dClip): Clip {
  const cached = cc3dPreviewClips.get(clip);
  if (cached) return cached;
  const { terrain, items, entities } = deriveDisplayLayers(clip);
  const preview: Clip = {
    width: clip.width,
    height: clip.height,
    terrain,
    items,
    entities: entities.map((entity) => ({ dx: entity.x, dy: entity.y, type: entity.type, dir: entity.dir })),
    playerStart: clip.player
  };
  cc3dPreviewClips.set(clip, preview);
  return preview;
}

/** `cells` are the CC3D cells behind the clip, whose thin walls are drawn over the tiles. */
export function drawPastePreview(
  ctx: CanvasRenderingContext2D,
  renderer: PixelRenderer,
  clip: Clip,
  s: number,
  anchor: { x: number; y: number },
  ruleset: Ruleset | undefined,
  cells?: readonly Cc3dCell[]
): void {
  const { x: ox, y: oy } = anchor;
  ctx.save();
  ctx.globalAlpha = EDITOR_PASTE_PREVIEW_ALPHA;
  for (let cy = 0; cy < clip.height; cy++) {
    for (let cx = 0; cx < clip.width; cx++) {
      const px = (ox + cx) * s;
      const py = (oy + cy) * s;
      const around = renderer.editorNeighbours?.(clip.terrain, cx, cy);
      // The texture of a pasted cell is the one of the map cell it lands on.
      renderer.drawTile(ctx, clip.terrain[cy][cx], px, py, s, true, true, 'all', around && { ...around, cx: ox + cx, cy: oy + cy });
      const cc3dCell = cells?.[cy * clip.width + cx];
      if (cc3dCell && cc3dCell.panels.length > 0 && !displayShowsPanels(cc3dCell)) {
        renderer.drawCellOverlay(ctx, cc3dCell.panels, false, px, py, s);
      }
      const item = clip.items[cy][cx];
      if (item) renderer.drawItem(ctx, item, px, py, s);
    }
  }
  // Thin walls and hidden terrain are Epoxy features: a Lynx level neither draws nor receives them.
  const clipEdges = ruleset === LYNX_RULESET ? [] : (clip.edges ?? []);
  for (const edge of clipEdges) {
    renderer.drawCellOverlay(ctx, edge.sides, false, (ox + edge.dx) * s, (oy + edge.dy) * s, s);
  }
  const clipUnderlays = ruleset === LYNX_RULESET ? [] : (clip.underlays ?? []);
  if (clipUnderlays.length > 0) {
    renderer.setHiddenLayerMarkers(true);
    try {
      for (const hidden of clipUnderlays) {
        renderer.drawCellOverlay(ctx, undefined, true, (ox + hidden.dx) * s, (oy + hidden.dy) * s, s, hiddenTerrainClosed(hidden.terrain));
      }
    } finally {
      renderer.setHiddenLayerMarkers(false);
    }
  }
  for (const e of clip.entities) {
    renderer.drawEntity(ctx, e.type, e.dir, (ox + e.dx) * s, (oy + e.dy) * s, s, true);
  }
  if (clip.playerStart) {
    renderer.drawPlayer(ctx, (ox + clip.playerStart.dx) * s, (oy + clip.playerStart.dy) * s, s, clip.playerStart.dir, false, true);
  }
  for (const player of clip.extraPlayers ?? []) {
    renderer.drawPlayerOfCharacter(ctx, (ox + player.dx) * s, (oy + player.dy) * s, s, player.dir, player.character);
  }
  ctx.restore();
  outlineRect(ctx, { x: ox, y: oy, width: clip.width, height: clip.height }, s, 1);
}

/** An arrow from the centre of one cell to the centre of another, head at the target. */
export function drawArrow(ctx: CanvasRenderingContext2D, color: string, from: { x: number; y: number }, to: { x: number; y: number }, s: number, casing?: LinkCasing): void {
  const c = EDITOR_TILE_CENTER_OFFSET;
  const x0 = (from.x + c) * s;
  const y0 = (from.y + c) * s;
  const x1 = (to.x + c) * s;
  const y1 = (to.y + c) * s;
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const head = EDITOR_CC3D_ARROW_HEAD_TILE * s;
  const spread = head * EDITOR_CC3D_ARROW_HEAD_SPREAD;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  strokeCased(ctx, casing, s);
  const baseX = x1 - Math.cos(angle) * head;
  const baseY = y1 - Math.sin(angle) * head;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(baseX - Math.sin(angle) * spread, baseY + Math.cos(angle) * spread);
  ctx.lineTo(baseX + Math.sin(angle) * spread, baseY - Math.cos(angle) * spread);
  ctx.closePath();
  if (casing) {
    // Under the fill, so the head keeps its colour with a dark rim.
    const width = ctx.lineWidth;
    ctx.strokeStyle = casing.color;
    ctx.lineWidth = s * casing.extraWidthTile;
    ctx.stroke();
    ctx.lineWidth = width;
  }
  ctx.fill();
}

/** The template of an Epoxy clone link, drawn with its facing in the top right corner of its clone machine. */
export function drawClonerTemplateBadge(ctx: CanvasRenderingContext2D, renderer: PixelRenderer, link: CloneLink, s: number): void {
  const size = EDITOR_CLONER_BADGE_TILE * s;
  const x = (link.clonerX + 1) * s - size;
  const y = link.clonerY * s;
  ctx.fillStyle = EDITOR_CLONER_BADGE_BACKING;
  ctx.fillRect(x, y, size, size);
  renderer.drawEntity(ctx, link.templateType, link.templateDir, x, y, size, true);
}

/** A disc in the top right corner of a cell: the template mob of a clone machine. */
export function drawBadge(ctx: CanvasRenderingContext2D, color: string, cell: { x: number; y: number }, s: number): void {
  const radius = EDITOR_CC3D_BADGE_RADIUS_TILE * s;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc((cell.x + 1) * s - radius, cell.y * s + radius, radius, 0, Math.PI * 2);
  ctx.fill();
}

/** The port tags of a signal wire: the output port beside its start, the input port beside its head. */
export function drawPortTags(ctx: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }, tags: DeviceOverlayTags, lane: number, s: number): void {
  if (s < EDITOR_PORT_TAG_MIN_TILE_PX) return;
  const c = EDITOR_TILE_CENTER_OFFSET;
  const x0 = (from.x + c) * s;
  const y0 = (from.y + c) * s;
  const x1 = (to.x + c) * s;
  const y1 = (to.y + c) * s;
  const length = Math.hypot(x1 - x0, y1 - y0);
  if (length === 0) return;
  const along = Math.min(EDITOR_PORT_TAG_ALONG_TILE * s, length / 2);
  const ux = (x1 - x0) / length;
  const uy = (y1 - y0) / length;
  // Tags of wires between the same two cells sit on separate lanes beside the arrow, never on top of each other.
  const side = EDITOR_PORT_TAG_LANE_TILE * s * (lane + 1);
  const nx = -uy * side;
  const ny = ux * side;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.font = `bold ${EDITOR_PORT_TAG_FONT_TILE * s}px ${EDITOR_PORT_TAG_FONT_FAMILY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = EDITOR_PORT_TAG_STROKE_WIDTH;
  ctx.strokeStyle = EDITOR_PORT_TAG_OUTLINE_COLOR;
  ctx.fillStyle = EDITOR_PORT_TAG_FILL_COLOR;
  const place = (key: string, x: number, y: number): void => {
    const text = t(key);
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
  };
  if (tags.from) place(tags.from, x0 + ux * along + nx, y0 + uy * along + ny);
  if (tags.to) place(tags.to, x1 - ux * along + nx, y1 - uy * along + ny);
  ctx.restore();
}

export function outlineCell(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, s: number, width: number = EDITOR_OVERLAY_LINE_WIDTH, casing?: LinkCasing): void {
  const inset = width / 2;
  if (casing) {
    ctx.lineWidth = width + s * casing.extraWidthTile;
    ctx.strokeStyle = casing.color;
    ctx.strokeRect(x * s + inset, y * s + inset, s - width, s - width);
  }
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.strokeRect(x * s + inset, y * s + inset, s - width, s - width);
}

export function drawLinkLine(ctx: CanvasRenderingContext2D, color: string, fromX: number, fromY: number, toX: number, toY: number, s: number, casing?: LinkCasing): void {
  const c = EDITOR_TILE_CENTER_OFFSET;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo((fromX + c) * s, (fromY + c) * s);
  ctx.lineTo((toX + c) * s, (toY + c) * s);
  strokeCased(ctx, casing, s);
}

/** What the CC3D link overlay reads from the editor, filled when the overlay is painted. */
export interface Cc3dOverlayView {
  /** The CC3D level of the document, undefined for an Epoxy or Lynx one. */
  level: Cc3dLevel | undefined;
  cursorCell: { x: number; y: number } | null;
  hoverCell: { x: number; y: number } | null;
  /** The dark line under the arrows and outlines, where the style needs one. */
  casing?: LinkCasing;
  /** The links derived from a level version (the editor keeps them once per version). */
  linksOf(level: Cc3dLevel): Cc3dLinks;
}

/**
 * The link overlay of a CC3D level: for the hovered cell and the keyboard cursor cell, arrows to what
 * a device works (and from what works it), the cells of its colour group, and the template badge.
 */
export function paintCc3dOverlay(ctx: CanvasRenderingContext2D, view: Cc3dOverlayView, s: number): void {
  const level = view.level;
  if (!level) return;
  const cells = [view.cursorCell, view.hoverCell].filter((cell): cell is { x: number; y: number } => cell !== null);
  if (cells.length === 0) return;
  const links = view.linksOf(level);
  const colors: Record<OverlayArrowKind, string> = EDITOR_CC3D_LINK_COLORS;
  ctx.save();
  ctx.globalAlpha = EDITOR_CC3D_OVERLAY_ALPHA;
  ctx.lineWidth = EDITOR_LINK_LINE_WIDTH;
  const drawn = new Set<string>();
  for (const cell of cells) {
    const key = `${cell.x},${cell.y}`;
    if (drawn.has(key)) continue;
    drawn.add(key);
    const overlay: LinkOverlay = linkOverlayFor(level, cell, links);
    for (const target of overlay.highlights) outlineCell(ctx, target.x, target.y, EDITOR_CC3D_LINK_COLORS.group, s, undefined, view.casing);
    for (const arrow of overlay.arrows) drawArrow(ctx, colors[arrow.kind], arrow.from, arrow.to, s, view.casing);
    for (const badge of overlay.badges) drawBadge(ctx, EDITOR_CC3D_LINK_COLORS.template, badge, s);
  }
  ctx.restore();
}

/** What the device overlay reads from the editor, filled when the overlay is painted. */
export interface DeviceOverlayView {
  /** The document as the rules see it: with the CC2 record it still keeps, if any. */
  doc: EditorDocument & Partial<Pick<CompiledLevel, 'cc2'>>;
  session: LinkSession | null;
  partners: PartnerCandidates | null;
  cursorCell: { x: number; y: number } | null;
  hoverCell: { x: number; y: number } | null;
  /** The cell of the connections row under the pointer or the focus. */
  rowCell: { x: number; y: number } | null;
  /** The dark line under the arrows and outlines, where the style needs one. */
  casing?: LinkCasing;
}

/**
 * The connections of an Epoxy level for the hovered cell and the keyboard cursor cell: arrows to what a device
 * works (and from what works it), outlines for its colour or teleport group, and a thicker outline on the cell of
 * the connections row under the pointer or the focus. During a link session it draws the session instead: the
 * partners the device can link to are outlined and the links it holds are arrows, button to target.
 */
export function paintDeviceOverlay(ctx: CanvasRenderingContext2D, view: DeviceOverlayView, s: number): void {
  const { doc, session, partners, rowCell, casing } = view;
  const cells = session ? [] : [view.cursorCell, view.hoverCell].filter((cell): cell is { x: number; y: number } => cell !== null);
  if (cells.length === 0 && !rowCell && !partners) return;
  ctx.save();
  ctx.globalAlpha = EDITOR_CC3D_OVERLAY_ALPHA;
  ctx.lineWidth = EDITOR_LINK_LINE_WIDTH;
  if (session && partners) {
    const color = EDITOR_RELATION_COLORS[session.system];
    for (const candidate of partners.candidates) outlineCell(ctx, candidate.x, candidate.y, color, s, undefined, casing);
    for (const linked of partners.linked) {
      if (session.end === 'button') drawArrow(ctx, color, session, linked, s, casing);
      else drawArrow(ctx, color, linked, session, s, casing);
    }
  }
  const drawn = new Set<string>();
  for (const cell of cells) {
    const key = `${cell.x},${cell.y}`;
    if (drawn.has(key)) continue;
    drawn.add(key);
    const overlay = deviceOverlayFor(deviceRelations(doc, cell.x, cell.y), cell, (point) => gateKindOfTile(doc.terrain[point.y]?.[point.x]));
    for (const target of overlay.highlights) outlineCell(ctx, target.x, target.y, EDITOR_RELATION_COLORS[target.system], s, undefined, casing);
    for (const arrow of overlay.arrows) {
      if (arrow.ignored) {
        ctx.save();
        ctx.setLineDash([...EDITOR_IGNORED_LINK_DASH]);
        ctx.globalAlpha = EDITOR_IGNORED_LINK_ALPHA;
        drawArrow(ctx, EDITOR_RELATION_COLORS[arrow.system], arrow.from, arrow.to, s, casing);
        ctx.restore();
      } else {
        drawArrow(ctx, EDITOR_RELATION_COLORS[arrow.system], arrow.from, arrow.to, s, casing);
      }
      if (arrow.tags) drawPortTags(ctx, arrow.from, arrow.to, arrow.tags, arrow.lane ?? 0, s);
    }
  }
  if (rowCell) outlineCell(ctx, rowCell.x, rowCell.y, EDITOR_HOVER_OUTLINE_COLOR, s, EDITOR_CONNECTIONS_ROW_OUTLINE_WIDTH, casing);
  ctx.restore();
}

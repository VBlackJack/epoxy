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
import { channelOfButtonAction, RELAY_TELEPORT_GROUP } from '../core/coreConstants';
import { padBefore } from '../core/epoxy/padOrder';
import type { PlayEngine } from '../core/PlayEngine';
import type { CompiledLevel, GridPoint, SignalLink, ThemePalette } from '../core/types';
import { isImportedLevel } from './cc2Variants';
import { counterEdgeInset, counterSigns, paintCounterPlate, paintCounterSign, spaceSigns, type PlacedSign } from './counterMarks';
import { strokeCased } from './linkCasing';
import { FULL_TURN, type PixelArtEnv } from './pixelArtEnv';
import type { RenderSettings } from './renderSettings';
import { cableCells, cableRuns, paintCableEnds, paintCableGhost, paintCables, type Cable, type CableBrush } from './signalCableArt';
import { signalCablesOf } from './signalCableRoute';
import type { LinkCasing } from './styles/painted/kitTypes';
import { teleportGroupKey, type TerrainFeatures } from './terrainState';

/** Mechanism wires and objective beacon styling. */
const LINK_DASH_PATTERN: number[] = [6, 4];
const NO_DASH: number[] = [];
const LINK_STYLE = {
  dashSpeed: 0.6,
  widthTile: 0.07,
  minWidthPx: 2,
  hoverAlpha: 0.95,
  trapAlpha: 0.72,
  clonerAlpha: 0.75,
  toggleAlpha: 0.65,
  teleportAlpha: 0.72,
  signalAlpha: 0.72,
  /** The always-drawn wires of a native level: brighter while the signal flows, both quieter than the hover. */
  signalFlowAlpha: 0.9,
  signalIdleAlpha: 0.74,
  /** Width of an always-drawn wire, a little heavier than the hovered links of the other kinds. */
  signalWidthTile: 0.085,
  /** Distance from the target's centre to the arrow's tip, in tiles: the arrow stops short of the target's symbol. */
  signalArrowInsetTile: 0.34,
  signalArrowLengthTile: 0.26,
  signalArrowHalfWidthTile: 0.15,
  /** Extra width of the dark edge under an always-drawn wire in a style that brings no casing of its own. */
  signalCasingExtraWidthTile: 0.05,
  /** The thread from a lit relay pad to where it sends first: thinner and quieter than a signal wire. */
  relayAlpha: 0.7,
  relayWidthTile: 0.045,
  relayMinWidthPx: 1.5,
  relayArrowInsetTile: 0.36,
  relayArrowLengthTile: 0.22,
  relayArrowHalfWidthTile: 0.11,
  relayCasingExtraWidthTile: 0.04,
  /** How far a relay thread runs to the right of the line between the two centres, so two opposed threads stay apart. */
  relayLaneTile: 0.11,
  objectiveAlpha: 0.92,
  objectivePulseBase: 0.36,
  objectivePulseAmplitude: 0.12,
  objectivePulseSpeed: 0.16,
  objectiveHaloOffset: 0.14,
  /** Distance of the edge arrow's tip from the board's edge, in tiles. */
  objectiveArrowInsetTile: 0.55,
  /** Height at the top of the board kept free of the edge arrow for the hint and status messages, in pixels. */
  objectiveArrowTopClearPx: 72,
  /** Length of the edge arrow, in tiles. */
  objectiveArrowLengthTile: 0.55,
  /** Half width of the edge arrow's base, in tiles. */
  objectiveArrowHalfWidthTile: 0.32,
  objectiveRingWidthTile: 0.058,
  objectiveHaloWidthTile: 0.029
} as const;

/**
 * What the link and path overlays read from the renderer. Every member is evaluated when the
 * painter asks, because the renderer changes these between and during frames.
 */
export interface LinkOverlayEnv extends PixelArtEnv {
  /** The A* click-to-move path being shown. */
  plannedPath(): readonly GridPoint[];
  /** The dark line stroked under links and the path, where the style needs one. */
  linkCasing(): LinkCasing | undefined;
  hoveredGridPoint(): GridPoint | null;
  showMechanismLinks(): boolean;
  objectivePoint(): GridPoint | null;
  terrainFeatures(): TerrainFeatures;
  /** The cells whose signal node is on; undefined without signals. */
  poweredSignalCells(): ReadonlySet<number> | undefined;
  blockCellsWidth(): number;
  /** True in the low resolution styles, whose floor cables are whole-pixel rectangles. */
  pixelCables?(): boolean;
  /** Animation clock in reference frames (fractional). */
  timeTick(): number;
  /** True when a pushable block currently sits on the cell. */
  isBlockCovered(x: number, y: number): boolean;
  activeTheme(): ThemePalette | undefined;
  /** The wired mark of a cell a signal link ends on; routed to the renderer's public method. */
  drawWiredMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void;
}

/** Where the arrow that points at an objective off the screen sits, and the way it points. */
export interface EdgeArrow {
  x: number;
  y: number;
  /** Radians, 0 pointing right. */
  angle: number;
}

/**
 * The arrow at the board's edge for an objective whose centre (`cx`, `cy`, in canvas pixels) is outside the `width` by `height` canvas,
 * or null when it is on screen. It sits on the edge, `inset` pixels in, on the line from the middle of the canvas to the objective;
 * `topInset` replaces `inset` on the top edge, where the hint and status messages are shown.
 */
export function objectiveEdgeArrow(
  cx: number,
  cy: number,
  width: number,
  height: number,
  inset: number,
  topInset: number = inset
): EdgeArrow | null {
  if (cx >= 0 && cx <= width && cy >= 0 && cy <= height) return null;
  const midX = width / 2;
  const midY = height / 2;
  const dx = cx - midX;
  const dy = cy - midY;
  const spanX = midX - inset;
  const spanY = midY - (dy < 0 ? topInset : inset);
  if (spanX <= 0 || spanY <= 0) return null;
  // How far along the line from the middle the edge box (the canvas less the inset) is reached.
  const scale = Math.min(dx === 0 ? Infinity : spanX / Math.abs(dx), dy === 0 ? Infinity : spanY / Math.abs(dy));
  return { x: midX + dx * scale, y: midY + dy * scale, angle: Math.atan2(dy, dx) };
}

/** Draws the arrow of an off-screen objective: a triangle whose tip is at the arrow's point. */
function drawEdgeArrow(ctx: CanvasRenderingContext2D, arrow: EdgeArrow, tilePixelSize: number, fill: string, outline: string): void {
  const length = tilePixelSize * LINK_STYLE.objectiveArrowLengthTile;
  const half = tilePixelSize * LINK_STYLE.objectiveArrowHalfWidthTile;
  ctx.save();
  ctx.translate(arrow.x, arrow.y);
  ctx.rotate(arrow.angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-length, -half);
  ctx.lineTo(-length, half);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(1, tilePixelSize * LINK_STYLE.objectiveHaloWidthTile);
  ctx.globalAlpha = LINK_STYLE.objectiveAlpha;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Draws the A* click-to-move path: a line through the waypoints and a ring on the destination. */
export function drawPlannedPath(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  camX: number,
  camY: number,
  tilePixelSize: number,
  settings: RenderSettings
): void {
  if (env.plannedPath().length === 0) return;
  ctx.save();
  const theme = env.activeTheme();
  const pathColor = theme ? theme.accentGlow : env.pal().pathLine;
  ctx.strokeStyle = pathColor;
  ctx.fillStyle = pathColor;
  ctx.lineWidth = tilePixelSize * settings.pathLineWidthTile;
  ctx.globalAlpha = settings.pathAlpha;
  ctx.beginPath();
  for (let i = 0; i < env.plannedPath().length; i++) {
    const pt = env.plannedPath()[i];
    const cx = (pt.x + 0.5 - camX) * tilePixelSize;
    const cy = (pt.y + 0.5 - camY) * tilePixelSize;
    if (i === 0) {
      ctx.moveTo(cx, cy);
    } else {
      ctx.lineTo(cx, cy);
    }
  }
  strokeCased(ctx, env.linkCasing(), tilePixelSize);

  const lastPt = env.plannedPath()[env.plannedPath().length - 1];
  const tx = (lastPt.x + 0.5 - camX) * tilePixelSize;
  const ty = (lastPt.y + 0.5 - camY) * tilePixelSize;
  ctx.beginPath();
  ctx.arc(tx, ty, tilePixelSize * 0.22, 0, FULL_TURN);
  strokeCased(ctx, env.linkCasing(), tilePixelSize);
  ctx.restore();
}

/** Strokes a straight wire between the centres of two grid cells. */
export function strokeGridLink(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  camX: number,
  camY: number,
  tilePixelSize: number
): void {
  if (env.isBlockCovered(ax, ay) || env.isBlockCovered(bx, by)) return;
  ctx.beginPath();
  ctx.moveTo((ax + 0.5 - camX) * tilePixelSize, (ay + 0.5 - camY) * tilePixelSize);
  ctx.lineTo((bx + 0.5 - camX) * tilePixelSize, (by + 0.5 - camY) * tilePixelSize);
  strokeCased(ctx, env.linkCasing(), tilePixelSize);
}

/** Strokes a wire from every button to every target with the current stroke style. */
export function strokeButtonLinks(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  buttons: readonly GridPoint[],
  targets: readonly GridPoint[],
  camX: number,
  camY: number,
  tilePixelSize: number
): void {
  for (const button of buttons) {
    for (const target of targets) {
      strokeGridLink(env, ctx, button.x, button.y, target.x, target.y, camX, camY, tilePixelSize);
    }
  }
}

/**
 * True when the level is played with the native Epoxy rules: the Epoxy ruleset, without the classic 'cc' flavour
 * and not an import (CC2, CC3D, converted CC3D). Such a level always shows its signal wires.
 */
export function usesNativeRules(
  level: Pick<CompiledLevel, 'ruleset' | 'rulesFlavor' | 'cc2' | 'cc3d' | 'cc3dSource'> & { id?: string }
): boolean {
  return (level.ruleset ?? 'epoxy') === 'epoxy' && level.rulesFlavor !== 'cc' && !isImportedLevel(level);
}

/** The shape of an always-drawn wire; the caller sets its colour, width, opacity and dash on the context. */
interface WireStyle {
  /** Distances in tiles. */
  readonly arrowInset: number;
  readonly arrowLength: number;
  readonly arrowHalfWidth: number;
  readonly casingExtraWidth: number;
  /** Shift of the whole wire to the right of its way. */
  readonly lane: number;
  /** Fill of the arrow head. */
  readonly fill: string;
}

const SIGNAL_WIRE_SHAPE = {
  arrowInset: LINK_STYLE.signalArrowInsetTile,
  arrowLength: LINK_STYLE.signalArrowLengthTile,
  arrowHalfWidth: LINK_STYLE.signalArrowHalfWidthTile,
  casingExtraWidth: LINK_STYLE.signalCasingExtraWidthTile,
  lane: 0
} as const;

const RELAY_WIRE_SHAPE = {
  arrowInset: LINK_STYLE.relayArrowInsetTile,
  arrowLength: LINK_STYLE.relayArrowLengthTile,
  arrowHalfWidth: LINK_STYLE.relayArrowHalfWidthTile,
  casingExtraWidth: LINK_STYLE.relayCasingExtraWidthTile,
  lane: LINK_STYLE.relayLaneTile
} as const;

/**
 * One always-drawn wire of a native level, from the centre of its source to an arrow head short of its target's
 * symbol. A block on an end does not hide it. At a counter end the wire stops at the counter's edge.
 */
function drawPermanentWire(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  link: Pick<SignalLink, 'fromX' | 'fromY' | 'toX' | 'toY'>,
  camX: number,
  camY: number,
  tilePixelSize: number,
  style: WireStyle,
  fromCounter = false,
  toCounter = false
): void {
  const dx = (link.toX - link.fromX) * tilePixelSize;
  const dy = (link.toY - link.fromY) * tilePixelSize;
  const length = Math.hypot(dx, dy);
  // A gate wired to itself has no direction to show.
  if (length === 0) return;
  const ux = dx / length;
  const uy = dy / length;
  const lane = tilePixelSize * style.lane;
  const ax = (link.fromX + 0.5 - camX) * tilePixelSize - uy * lane;
  const ay = (link.fromY + 0.5 - camY) * tilePixelSize + ux * lane;
  const start = fromCounter ? tilePixelSize * counterEdgeInset(ux, uy) : 0;
  const tip = length - tilePixelSize * (toCounter ? counterEdgeInset(ux, uy) : style.arrowInset);
  const base = tip - tilePixelSize * style.arrowLength;
  const half = tilePixelSize * style.arrowHalfWidth;
  const baseX = ax + ux * base;
  const baseY = ay + uy * base;

  ctx.beginPath();
  ctx.moveTo(ax + ux * start, ay + uy * start);
  // Between two neighbouring counters the arrow head fills the whole gap: no shaft, rather than one drawn backwards.
  ctx.lineTo(ax + ux * Math.max(start, base), ay + uy * Math.max(start, base));
  // The wire is there all game long, so it gets a dark edge even where the hover lines need none.
  const casing = env.linkCasing() ?? { color: env.pal().glyphInk, extraWidthTile: style.casingExtraWidth };
  strokeCased(ctx, casing, tilePixelSize);

  ctx.beginPath();
  ctx.moveTo(ax + ux * tip, ay + uy * tip);
  ctx.lineTo(baseX - uy * half, baseY + ux * half);
  ctx.lineTo(baseX + uy * half, baseY - ux * half);
  ctx.closePath();
  // The arrow head's edge is solid, whatever the wire's dashes.
  const color = ctx.strokeStyle;
  const width = ctx.lineWidth;
  ctx.setLineDash(NO_DASH);
  ctx.strokeStyle = casing.color;
  ctx.lineWidth = tilePixelSize * casing.extraWidthTile;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.fillStyle = style.fill;
  ctx.fill();
}

/**
 * In a native level, a thread from each lit relay pad to the pad a jump from it tries first: the previous lit one in
 * reading order. Nothing for a lone lit pad. `lit` comes from the terrain features, which list only lit pads.
 */
function strokeRelayThreads(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  lit: readonly GridPoint[],
  highlighted: boolean,
  camX: number,
  camY: number,
  tilePixelSize: number
): void {
  if (lit.length < 2) return;
  ctx.save();
  ctx.setLineDash(NO_DASH);
  const color = env.pal().linkTeleport;
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(LINK_STYLE.relayMinWidthPx, tilePixelSize * LINK_STYLE.relayWidthTile);
  ctx.globalAlpha = highlighted ? LINK_STYLE.hoverAlpha : LINK_STYLE.relayAlpha;
  const style: WireStyle = { ...RELAY_WIRE_SHAPE, fill: color };
  lit.forEach((pad, index) => {
    const target = padBefore(lit, index);
    drawPermanentWire(env, ctx, { fromX: pad.x, fromY: pad.y, toX: target.x, toY: target.y }, camX, camY, tilePixelSize, style);
  });
  ctx.restore();
}

/** The brush of the floor cables on a canvas whose cell (0, 0) has its top left corner at (`originX`, `originY`). */
function cableBrush(env: LinkOverlayEnv, ctx: CanvasRenderingContext2D, originX: number, originY: number, unit: number): CableBrush {
  const pal = env.pal();
  return {
    ctx,
    originX,
    originY,
    unit,
    pixel: env.pixelCables?.() === true,
    colours: { sheath: env.linkCasing()?.color ?? pal.cableSheath ?? pal.glyphInk, idle: pal.cableCoreIdle, live: pal.cableCoreLive }
  };
}

const isPowered = (env: LinkOverlayEnv, link: SignalLink): boolean =>
  env.poweredSignalCells()?.has(link.fromY * env.blockCellsWidth() + link.fromX) === true;

/** The floor cables of a native level, painted on the ground of the scene before anything that stands on it. */
export function paintFloorCables(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  engine: PlayEngine,
  originX: number,
  originY: number,
  unit: number
): void {
  const links = engine.getSignalLinks?.();
  if (links === undefined || links.length === 0) return;
  const layout = signalCablesOf(engine.getLevel(), links);
  if (layout === undefined) return;
  const cables: Cable[] = [];
  links.forEach((link, index) => {
    const route = layout.routes[index];
    if (route !== undefined) cables.push({ route, lit: isPowered(env, link) });
  });
  paintCables(cableBrush(env, ctx, originX, originY, unit), cables);
}

/** The cells under a block that carries a sign, mirrors and arrow blocks, by cell key. */
function signedBlockCells(env: LinkOverlayEnv, engine: PlayEngine): Set<number> {
  const cells = new Set<number>();
  for (const entity of engine.getEntities()) {
    const definition = ConfigRegistry.getEntityDef(entity.type);
    if (definition?.mirrorAxis !== undefined || definition?.pushArrows !== undefined) {
      cells.add(entity.y * env.blockCellsWidth() + entity.x);
    }
  }
  return cells;
}

/**
 * What shows of the floor cables above the scene: the whole cable for a hovered end or with the mechanism links on,
 * else only the end marks under a block and a faint core across the blocks that stand on the way.
 */
function paintCablesOverScene(
  env: LinkOverlayEnv,
  brush: CableBrush,
  cables: readonly Cable[],
  showAll: boolean,
  signed: ReadonlySet<number>
): void {
  const whole: Cable[] = [];
  for (const cable of cables) {
    if (showAll || cable.hovered === true) {
      whole.push(cable);
      continue;
    }
    const { link } = cable.route;
    // A block with a sign keeps it clean; a beam is painted over the floor, so the core is shown again above it.
    const hidden = cableCells(cable.route).filter(
      (c) => env.isBlockCovered(c.x, c.y) && !signed.has(c.y * env.blockCellsWidth() + c.x)
    );
    paintCableGhost(brush, cable, [...hidden, ...(cable.route.beamed ?? [])]);
    const source = env.isBlockCovered(link.fromX, link.fromY);
    const target = env.isBlockCovered(link.toX, link.toY);
    if (source || target) paintCableEnds(brush, cable, source, target);
  }
  paintCables(brush, whole);
}

/**
 * Strokes the signal links that are shown. A native level shows all of them all the time, as floor cables painted
 * with the scene and completed here, or as straight arrows where a cable has no route; any other level shows those
 * at the hovered cell, or all of them with showAll.
 */
export function strokeSignalLinks(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  engine: PlayEngine,
  hov: GridPoint | null,
  showAll: boolean,
  camX: number,
  camY: number,
  tilePixelSize: number
): void {
  const links = engine.getSignalLinks?.();
  if (links === undefined || links.length === 0) return;
  const powered = env.poweredSignalCells();
  const width = env.blockCellsWidth();
  const level = engine.getLevel?.();
  const permanent = level !== undefined && usesNativeRules(level);
  ctx.strokeStyle = env.pal().linkSignal;
  // The permanent wires stand still: moving dashes all game long would draw the eye away from the board.
  if (permanent) {
    ctx.lineDashOffset = 0;
    ctx.lineWidth = Math.max(LINK_STYLE.minWidthPx, tilePixelSize * LINK_STYLE.signalWidthTile);
  }
  const terrain = permanent ? engine.getTerrain() : undefined;
  const isCounter = (x: number, y: number): boolean => {
    const tileId = terrain?.[y]?.[x];
    return tileId !== undefined && ConfigRegistry.getTile(tileId).signalGate === 'counter';
  };
  const signs: PlacedSign[] = [];
  const layout = permanent ? signalCablesOf(level, links) : undefined;
  const brush = cableBrush(env, ctx, -camX * tilePixelSize, -camY * tilePixelSize, tilePixelSize);
  const cables: Cable[] = [];
  for (const [index, link] of links.entries()) {
    const isHovered =
      hov !== null &&
      ((hov.x === link.fromX && hov.y === link.fromY) || (hov.x === link.toX && hov.y === link.toY));
    if (!permanent && !showAll && !isHovered) continue;
    const flowing = powered?.has(link.fromY * width + link.fromX) === true;
    ctx.setLineDash(flowing ? NO_DASH : LINK_DASH_PATTERN);
    if (permanent) {
      const quiet = flowing ? LINK_STYLE.signalFlowAlpha : LINK_STYLE.signalIdleAlpha;
      ctx.globalAlpha = isHovered ? LINK_STYLE.hoverAlpha : quiet;
      const fromCounter = isCounter(link.fromX, link.fromY);
      const toCounter = isCounter(link.toX, link.toY);
      const route = layout?.routes[index];
      if (route === undefined) {
        drawPermanentWire(env, ctx, link, camX, camY, tilePixelSize, { ...SIGNAL_WIRE_SHAPE, fill: env.pal().linkSignal }, fromCounter, toCounter);
      } else {
        cables.push({ route, lit: flowing, hovered: isHovered });
      }
      const ends = {
        fromX: (link.fromX + 0.5 - camX) * tilePixelSize,
        fromY: (link.fromY + 0.5 - camY) * tilePixelSize,
        toX: (link.toX + 0.5 - camX) * tilePixelSize,
        toY: (link.toY + 0.5 - camY) * tilePixelSize,
        port: link.port
      };
      const runs = route === undefined ? undefined : cableRuns(brush, route);
      signs.push(...counterSigns(ends, fromCounter, toCounter, tilePixelSize, SIGNAL_WIRE_SHAPE.arrowLength, runs));
      continue;
    }
    ctx.globalAlpha = isHovered ? LINK_STYLE.hoverAlpha : LINK_STYLE.signalAlpha;
    strokeGridLink(env, ctx, link.fromX, link.fromY, link.toX, link.toY, camX, camY, tilePixelSize);
  }
  paintCablesOverScene(env, brush, cables, showAll, permanent ? signedBlockCells(env, engine) : new Set());
  if (terrain !== undefined) drawCounterMarks(env, ctx, engine, terrain, signs, camX, camY, tilePixelSize);
  ctx.setLineDash(LINK_DASH_PATTERN);
}

/** True when the player or a creature stands on the cell (the passable counters of the CC2 form let them). */
function isOccupied(engine: PlayEngine, x: number, y: number): boolean {
  const player = engine.getPlayer();
  return (player.x === x && player.y === y) || engine.getEntities().some((e) => e.x === x && e.y === y);
}

/** Above every wire of a native level: the digit of each counter on its plate, then the signs of the wires. */
function drawCounterMarks(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  engine: PlayEngine,
  terrain: readonly (readonly string[])[],
  signs: readonly PlacedSign[],
  camX: number,
  camY: number,
  tilePixelSize: number
): void {
  const pal = env.pal();
  const width = env.blockCellsWidth();
  const counts = engine.getCounterValues?.();
  const powered = env.poweredSignalCells();
  ctx.setLineDash(NO_DASH);
  ctx.globalAlpha = 1;
  for (const [cell, count] of counts ?? []) {
    const x = cell % width;
    const y = Math.floor(cell / width);
    if (terrain[y]?.[x] === undefined || env.isBlockCovered(x, y) || isOccupied(engine, x, y)) continue;
    const lit = powered?.has(cell) === true;
    paintCounterPlate(ctx, (x - camX) * tilePixelSize, (y - camY) * tilePixelSize, tilePixelSize, count, {
      plate: pal.counterPlate,
      rim: lit ? pal.counterDigitLit : pal.linkSignal,
      digit: lit ? pal.counterDigitLit : pal.counterDigit
    });
  }
  for (const sign of spaceSigns(signs, tilePixelSize)) paintCounterSign(ctx, sign, tilePixelSize, pal.linkSignal, pal.glyphInk);
}

/** A plug on every flip tile (a green toggle wall, a rail switch or a purple wall) and every wired trap a signal link ends on, shown whether or not the wires are. */
export function drawWiredFlipMarks(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  engine: PlayEngine,
  terrain: readonly (readonly string[])[],
  camX: number,
  camY: number,
  tilePixelSize: number
): void {
  const links = engine.getSignalLinks?.();
  if (links === undefined || links.length === 0) return;
  ctx.setLineDash(NO_DASH);
  ctx.globalAlpha = 1;
  const seen = new Set<number>();
  for (const link of links) {
    const cell = link.toY * env.blockCellsWidth() + link.toX;
    if (seen.has(cell) || env.isBlockCovered(link.toX, link.toY)) continue;
    const tileId = terrain[link.toY]?.[link.toX];
    if (tileId === undefined) continue;
    const target = ConfigRegistry.getTile(tileId);
    if (target.togglesTo === undefined && target.wireTogglesTo === undefined && target.wiredTrap !== true) continue;
    seen.add(cell);
    env.drawWiredMark(ctx, (link.toX - camX) * tilePixelSize, (link.toY - camY) * tilePixelSize, tilePixelSize);
  }
}

export function drawMechanismLinksAndObjective(
  env: LinkOverlayEnv,
  ctx: CanvasRenderingContext2D,
  engine: PlayEngine,
  camX: number,
  camY: number,
  tilePixelSize: number
): void {
  const pal = env.pal();
  const terrain = engine.getTerrain();
  // A cell under a block reveals nothing on hover.
  const hovered = env.hoveredGridPoint();
  const hov = hovered && !env.isBlockCovered(hovered.x, hovered.y) ? hovered : null;
  const hovTile = hov ? terrain[hov.y]?.[hov.x] : null;
  const showAll = env.showMechanismLinks();

  ctx.save();
  ctx.setLineDash(LINK_DASH_PATTERN);
  ctx.lineDashOffset = -(env.timeTick() * LINK_STYLE.dashSpeed);
  ctx.lineWidth = Math.max(LINK_STYLE.minWidthPx, tilePixelSize * LINK_STYLE.widthTile);

  // 1. Brown Button <-> Bear Trap wires
  ctx.strokeStyle = pal.linkTrap;
  for (const link of engine.getTrapLinks()) {
    const isHovered =
      hov &&
      ((hov.x === link.buttonX && hov.y === link.buttonY) ||
        (hov.x === link.trapX && hov.y === link.trapY));
    if (!showAll && !isHovered) continue;
    ctx.globalAlpha = isHovered ? LINK_STYLE.hoverAlpha : LINK_STYLE.trapAlpha;
    strokeGridLink(env, ctx, link.buttonX, link.buttonY, link.trapX, link.trapY, camX, camY, tilePixelSize);
  }

  // 2. Red Button <-> Clone Machine wires
  ctx.strokeStyle = pal.linkCloner;
  for (const link of engine.getCloneLinks()) {
    const isHovered =
      hov &&
      ((hov.x === link.buttonX && hov.y === link.buttonY) ||
        (hov.x === link.clonerX && hov.y === link.clonerY));
    if (!showAll && !isHovered) continue;
    ctx.globalAlpha = isHovered ? LINK_STYLE.hoverAlpha : LINK_STYLE.clonerAlpha;
    strokeGridLink(env, ctx, link.buttonX, link.buttonY, link.clonerX, link.clonerY, camX, camY, tilePixelSize);
  }

  // 3. Buttons <-> the tiles they toggle, and teleporter networks (lists cached on terrain change)
  const { toggleButtons, toggleWalls, channelButtons, channelWalls, flameButtons, flameTargets, teleporterGroups } =
    env.terrainFeatures();
  const hovDef = hovTile ? ConfigRegistry.getTile(hovTile) : undefined;
  const toggleVisible = showAll || hovDef?.buttonAction === 'toggle_walls';
  const flameVisible = showAll || hovDef?.buttonAction === 'toggle_flames';
  ctx.strokeStyle = pal.linkToggle;
  ctx.globalAlpha = LINK_STYLE.toggleAlpha;
  if (toggleVisible) {
    strokeButtonLinks(env, ctx, toggleButtons, toggleWalls, camX, camY, tilePixelSize);
  }
  // A colour toggle button links to the walls of its own channel only.
  const hoveredChannel = channelOfButtonAction(hovDef?.buttonAction);
  for (const [channel, buttons] of channelButtons) {
    if (!showAll && channel !== hoveredChannel) continue;
    strokeButtonLinks(env, ctx, buttons, channelWalls.get(channel) ?? [], camX, camY, tilePixelSize);
  }
  if (flameVisible) {
    strokeButtonLinks(env, ctx, flameButtons, flameTargets, camX, camY, tilePixelSize);
  }

  ctx.strokeStyle = pal.linkTeleport;
  ctx.globalAlpha = LINK_STYLE.teleportAlpha;
  const hovGroupKey = hovDef?.isTeleporter ? teleportGroupKey(hovDef) : null;
  const level = engine.getLevel?.();
  const relayThreads = level !== undefined && usesNativeRules(level);
  for (const [groupKey, cells] of teleporterGroups) {
    // The relay pads of a native level always show their threads, brighter when asked for, instead of a plain ring.
    if (relayThreads && groupKey === RELAY_TELEPORT_GROUP) {
      strokeRelayThreads(env, ctx, cells, showAll || groupKey === hovGroupKey, camX, camY, tilePixelSize);
      continue;
    }
    if (cells.length < 2 || !(showAll || groupKey === hovGroupKey)) continue;
    for (let i = 0; i < cells.length; i++) {
      const a = cells[i];
      const b = cells[(i + 1) % cells.length];
      strokeGridLink(env, ctx, a.x, a.y, b.x, b.y, camX, camY, tilePixelSize);
    }
  }

  // 3b. Signal links: solid while the signal flows, dashed while it does not
  // A native level takes the hovered cell even under a block: a floor cable ends there all the same.
  strokeSignalLinks(env, ctx, engine, relayThreads ? hovered : hov, showAll, camX, camY, tilePixelSize);
  drawWiredFlipMarks(env, ctx, engine, terrain, camX, camY, tilePixelSize);

  // 4. Objective Beacon Reticle
  const objective = env.objectivePoint();
  if (objective) {
    ctx.setLineDash(NO_DASH);
    const pulse =
      LINK_STYLE.objectivePulseBase +
      LINK_STYLE.objectivePulseAmplitude * Math.sin(env.timeTick() * LINK_STYLE.objectivePulseSpeed);
    const ox = (objective.x + 0.5 - camX) * tilePixelSize;
    const oy = (objective.y + 0.5 - camY) * tilePixelSize;

    ctx.strokeStyle = pal.objectiveRing;
    ctx.lineWidth = Math.max(1, tilePixelSize * LINK_STYLE.objectiveRingWidthTile);
    ctx.globalAlpha = LINK_STYLE.objectiveAlpha;
    ctx.beginPath();
    ctx.arc(ox, oy, tilePixelSize * pulse, 0, FULL_TURN);
    strokeCased(ctx, env.linkCasing(), tilePixelSize);

    ctx.strokeStyle = pal.objectiveHalo;
    ctx.lineWidth = Math.max(1, tilePixelSize * LINK_STYLE.objectiveHaloWidthTile);
    ctx.beginPath();
    ctx.arc(ox, oy, tilePixelSize * (pulse + LINK_STYLE.objectiveHaloOffset), 0, FULL_TURN);
    ctx.stroke();

    // An objective beyond the screen is pointed at from the edge.
    const arrow = objectiveEdgeArrow(ox, oy, ctx.canvas.width, ctx.canvas.height, tilePixelSize * LINK_STYLE.objectiveArrowInsetTile, LINK_STYLE.objectiveArrowTopClearPx);
    if (arrow !== null) drawEdgeArrow(ctx, arrow, tilePixelSize, pal.objectiveRing, pal.objectiveHalo);
  }

  ctx.restore();
}

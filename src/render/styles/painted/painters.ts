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
 * The painted objects, items and creatures of a painted style, composed over the Runeward tables. Every painter
 * here falls back to the Runeward painter of its id while its cell is not usable, and every id the sheet has no
 * cell for keeps its Runeward painter, over the painted ground carried by the art.
 */

import { ConfigRegistry } from '../../../config/ConfigRegistry';
import type { Direction, RunewardArtConfig, RunewardKeyColour } from '../../../core/types';
import { paintColorGlyph } from '../../colorGlyph';
import { BUTTON_GLYPH_KEYS, teleporterGlyphKey } from '../../paletteKeys';
import { WIRED_BASE_TILE } from '../../wiredArt';
import { CC2_ITEM_VARIANTS } from '../../cc2Variants';
import { itemEntityPainters, variantEntityPainters, variantItemPainters, variantTilePainters } from '../runeward/runewardCc2';
import { signalTile } from '../runeward/runewardMarks';
import { paintForbidBacking, paintForbidRing } from '../runeward/runewardItems';
import { TELEPORT_GLYPH_RADIUS } from '../runeward/runewardHazards';
import { castShadowIfNeeded, paintFloor, paintWater, wallHasFront } from '../runeward/runewardPainters';
import {
  RUNEWARD_PAINTERS,
  runewardClockMs,
  type RunewardEntityPainter,
  type RunewardItemPainter,
  type RunewardPaintEnv,
  type RunewardPainters,
  type RunewardTilePainter
} from '../runeward/runewardTiles';
import { withWiredMark } from '../runeward/runewardWired';
import { NEIGHBOUR, type TileNeighbours } from '../../tileNeighbours';
import type { RasterCells } from './atlasTypes';
import type { IronBarColours, PaintedKit } from './kitTypes';
import { WALL_FRONT_SHARE, paintWallRelief, WALL_RELIEF } from './surface';
import { NATIVE_SLIME_ART_ID } from '../../../config/constants';

type Art = Readonly<RunewardArtConfig>;
type Ctx = CanvasRenderingContext2D;

const TAU = Math.PI * 2;

/** Colour channels whose key and door carry the same emblem, so the shape stands for the colour glyph. */
const CHANNELS: readonly RunewardKeyColour[] = ['red', 'blue', 'yellow', 'green'];

/** Items drawn from the cell of their own name. */
const ITEM_CELLS: readonly string[] = [
  ...CHANNELS.map((colour) => `key_${colour}`),
  'chip', 'bomb', 'boots_water', 'boots_fire', 'boots_ice', 'boots_force', 'boots_speed', 'boots_pull',
  'hurl_stone', 'ward', 'pocket_gate'
];

/** Items only a sheet with extra cells paints. */
const EXTRA_ITEM_CELLS: readonly string[] = ['slow_time', 'boots_eye', 'charge', 'charge_lit', 'toll_token'];

/** Creatures with a cell per facing, by entity type; true where the facing needs a mark to be read. */
const CREATURES: Readonly<Record<string, boolean>> = {
  bug: true, paramecium: true, tank: true, lurker: true,
  walker: false, glider: false, pink_ball: false, teeth: false, fireball: false, blob: false, wisp: false
};
/** Creatures only a sheet with extra cells paints, as CREATURES. */
const EXTRA_CREATURES: Readonly<Record<string, boolean>> = { skitter: false };
/** The monster drawn as a look-alike that has art of its own on a sheet with extra cells. */
const ROVER_TYPE = 'rover';
/** The puppet is one picture for its four facings, in the cell of its own name. */
const PUPPET_TYPE = 'puppet';
/** The timid teeth has art of its own, so it replaces the dotted look-alike. */
const TIMID_TEETH = { type: 'timid_teeth', cell: 'teeth_shy' } as const;
const BLOCKS: readonly string[] = ['dirt_block', 'ice_block'];
const THIN_WALL_PREFIX = 'thin_wall_';
const MIRROR_PLAYER_TYPES: readonly string[] = ['mirror_chip', 'mirror_melinda'];
const DORMANT_LURKER_TYPE = 'lurker_dormant';

/** Proportions of the code drawn marks, as fractions of the tile. */
const SHADOW = { y: 0.86, rx: 0.3, ry: 0.07 } as const;
const CHEVRON = { reach: 0.46, depth: 0.12, halfSpan: 0.13, edge: 0.04 } as const;
const BADGE = { x: 0.8, y: 0.8, radius: 0.17, glyph: 0.11 } as const;
const RECESS = { inset: 0.11, edge: 0.09, light: 0.045 } as const;
const TELEPORT_RING = { radius: 0.43, edge: 0.11, width: 0.065, backRadius: 0.2 } as const;
/** The fissure of the sleeping lurker, the slanted ember slits looking out of it and their opacity. */
const CRACK = {
  fissure: [[0.08, 0.6], [0.3, 0.44], [0.5, 0.52], [0.7, 0.42], [0.92, 0.54], [0.7, 0.68], [0.52, 0.63], [0.44, 0.8], [0.32, 0.68]],
  eyes: [{ x: 0.36, y: 0.57, tilt: 0.45 }, { x: 0.65, y: 0.55, tilt: -0.45 }],
  eyeLength: 0.09,
  eyeHeight: 0.04,
  emberAlpha: 0.9
} as const;
const BLUE_FRONT_ALPHA = 0.45;
const BLUE_CELL_MARK = { inset: 0.14, width: 0.03, alpha: 0.4 } as const;
/**
 * The rare decorations of the grey walls: a cell is decorated when its hash, modulo `range`, reaches `from`. On a
 * front face the art is drawn at `frontScale` of the cell, so it fits the face.
 */
export const FITTING = { range: 100, from: 96, frontScale: 0.85 } as const;
/** A sheet without this cell draws no decoration. */
const FITTING_WALL_CELL = 'wall_top';
/**
 * The turning disc of a painted teleporter: the swirl inside its stone ring, clear of the glyph of a coloured one,
 * as fractions of the tile, and how much slower it turns than the drawn vortex.
 */
const SWIRL = { radius: 0.34, glyphRadius: 0.2, periodFactor: 2 } as const;
/**
 * An iron bar on a blocked edge, widths as fractions of the tile. Body against the floor, or its dark edge, stays at
 * least 3:1 on every biome; the centre line takes the thin wall colour of the art.
 */
/** The signal wire that lies straight on the floor. */
const WIRE_FLOOR_TILE = 'signal_wire_floor';

export const IRON_BAR = { thickness: 0.18, edge: 0.04, core: 0.03, coreAlpha: 0.7, body: '#9da6b3', outline: '#0b0908' } as const;
/** The item of a forbidden sign: large enough to be named behind the bar, and only slightly faded. */
const FORBIDDEN_ITEM = { scale: 0.8, alpha: 0.85 } as const;
/** The forbidden markers that have an item cell, by the id of that item. */
const FORBIDDEN_ITEMS: readonly string[] = [
  ...CHANNELS.map((colour) => `key_${colour}`),
  'boots_water', 'boots_fire', 'boots_ice', 'boots_force'
];

function lineWidth(size: number, share: number): number {
  return Math.max(1, size * share);
}

function circle(ctx: Ctx, x: number, y: number, radius: number): void {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
}

/** The shape of a colour on a dark disc in the lower right corner, for the channels whose art carries no emblem. */
function paintBadge(ctx: Ctx, size: number, art: Art, glyphKey: string, colour: RunewardKeyColour): void {
  const x = size * BADGE.x;
  const y = size * BADGE.y;
  ctx.fillStyle = art.character.outline;
  circle(ctx, x, y, size * BADGE.radius);
  ctx.fill();
  paintColorGlyph(ctx, glyphKey, x, y, size * BADGE.glyph, art.keys[colour].light);
}

/** A band along an edge, `from` and `to` tiles away from it, the full length of the cell so bars run on. */
function edgeStrip(ctx: Ctx, size: number, edge: Direction, from: number, to: number): void {
  const start = size * from;
  const width = Math.max(1, size * to - start);
  if (edge === 'N') ctx.fillRect(0, start, size, width);
  else if (edge === 'S') ctx.fillRect(0, size - start - width, size, width);
  else if (edge === 'W') ctx.fillRect(start, 0, width, size);
  else ctx.fillRect(size - start - width, 0, width, size);
}

/**
 * Iron bars on the blocked edges, layer by layer so two bars meet without an outline across the joint. The centre line
 * takes the thin wall colour of the art unless the colours name one.
 */
export function paintIronBars(ctx: Ctx, size: number, art: Art, edges: readonly Direction[], colours: IronBarColours = IRON_BAR): void {
  const { thickness, edge, core } = IRON_BAR;
  const rim = Math.max(1, size * edge) / size;
  const layers: ReadonlyArray<readonly [string, number, number, number]> = [
    [colours.outline, 0, thickness, 1],
    [colours.body, rim, thickness - rim, 1],
    [colours.line ?? art.device.thinWall.base, (thickness - core) / 2, (thickness + core) / 2, IRON_BAR.coreAlpha]
  ];
  ctx.save();
  // The caller may draw the whole cell translucent, as the paste preview of the editor does.
  const inherited = ctx.globalAlpha;
  for (const [colour, from, to, alpha] of layers) {
    ctx.globalAlpha = inherited * alpha;
    ctx.fillStyle = colour;
    for (const side of edges) edgeStrip(ctx, size, side, from, to);
  }
  ctx.restore();
}

/** A tile drawn from the cached terrain only, moved to its cell. */
function still(
  draw: (ctx: Ctx, size: number, art: Art, nb: Readonly<TileNeighbours>, isClosedTrap: boolean) => void
): RunewardTilePainter {
  return (ctx, x, y, size, pass, nb, env, _isEditor, isClosedTrap) => {
    if (pass === 'animated') return;
    ctx.save();
    ctx.translate(x, y);
    draw(ctx, size, env.art, nb, isClosedTrap);
    ctx.restore();
  };
}

/** Shades the front face of a raised cell that has no picture of its own for it. */
function darkenFront(ctx: Ctx, size: number, top: number, art: Art): void {
  ctx.save();
  ctx.globalAlpha *= BLUE_FRONT_ALPHA;
  ctx.fillStyle = art.character.outline;
  ctx.fillRect(0, top, size, size - top);
  ctx.restore();
}

/**
 * A grey wall with a decoration on some cells, chosen by the hash of the cell alone and centred on the front face
 * where one shows, on the top otherwise. A cell of unknown place, as a palette swatch, stays plain.
 */
function withFittings(under: RunewardTilePainter, cells: RasterCells, fittings: readonly string[]): RunewardTilePainter {
  return (ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap) => {
    under(ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap);
    if (pass === 'animated' || nb.cx === undefined || !cells.has(FITTING_WALL_CELL)) return;
    const roll = nb.hash % FITTING.range;
    if (roll < FITTING.from) return;
    const name = fittings[(roll - FITTING.from) % fittings.length];
    if (!wallHasFront(nb)) {
      cells.draw(ctx, name, x, y, size);
      return;
    }
    const drawn = size * FITTING.frontScale;
    const faceCentre = y + size - (size * WALL_FRONT_SHARE) / 2;
    cells.draw(ctx, name, x + (size - drawn) / 2, faceCentre - drawn / 2, drawn);
  };
}

function compose(cells: RasterCells, kit: PaintedKit): RunewardPainters {
  const base = RUNEWARD_PAINTERS;
  const whole = (ctx: Ctx, name: string, size: number, nb?: Readonly<TileNeighbours>): boolean =>
    cells.draw(ctx, name, 0, 0, size, { column: nb?.cx ?? 0, row: nb?.cy ?? 0 });

  const bob = (env: RunewardPaintEnv, size: number): number =>
    Math.sin((runewardClockMs(env) / env.art.animation.bobPeriodMs) * TAU) * size * env.art.animation.bobAmplitude;

  const tiles: Record<string, RunewardTilePainter> = {};
  /** Painted where every cell it needs is usable, the Runeward painter of the id otherwise. */
  const tile = (id: string, names: readonly string[], painter: RunewardTilePainter): void => {
    const fallback = base.tiles[id];
    tiles[id] = (ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap) => {
      const usable = names.every((name) => cells.has(name));
      (usable ? painter : fallback)(ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap);
    };
  };
  /** A cell over the painted floor. */
  const onFloor = (id: string, name: string, mark?: (ctx: Ctx, size: number, art: Art) => void): void => {
    tile(id, [name], still((ctx, size, art, nb) => {
      paintFloor(ctx, size, art, nb);
      whole(ctx, name, size, nb);
      mark?.(ctx, size, art);
    }));
  };
  /** A cell that fills the tile, under the shadow of the wall north of it. */
  const full = (id: string, name: string, mark?: (ctx: Ctx, size: number, art: Art) => void): void => {
    tile(id, [name], still((ctx, size, art, nb) => {
      whole(ctx, name, size, nb);
      mark?.(ctx, size, art);
      castShadowIfNeeded(ctx, size, art, nb);
    }));
  };
  const badge = (glyphKey: string, colour: RunewardKeyColour) => (ctx: Ctx, size: number, art: Art): void =>
    paintBadge(ctx, size, art, glyphKey, colour);

  full('dirt', 'earth');
  full('gravel', 'gravel');
  /** A painted cell that moves: the still picture is kept with the terrain, only the motion is drawn each frame. */
  const living = (
    id: string,
    name: string,
    picture: RunewardTilePainter,
    motion: (ctx: Ctx, size: number, env: RunewardPaintEnv) => void
  ): void => {
    tile(id, [name], (ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap) => {
      picture(ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap);
      if (pass !== 'animated') return;
      ctx.save();
      ctx.translate(x, y);
      motion(ctx, size, env);
      ctx.restore();
    });
  };

  const breathing = kit.exitBreath;
  if (!breathing) full('exit', 'exit');
  else living('exit', 'exit', still((ctx, size, art, nb) => {
    whole(ctx, 'exit', size, nb);
    castShadowIfNeeded(ctx, size, art, nb);
  }), (ctx, size, env) => {
    const breath = Math.sin((runewardClockMs(env) / env.art.animation.pulsePeriodMs) * TAU);
    const cx = size * breathing.x;
    const cy = size * breathing.y;
    const light = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * breathing.radius);
    light.addColorStop(0, breathing.color);
    light.addColorStop(1, env.art.clear);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= breathing.mean + breathing.swing * breath;
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, size, size);
  });
  for (const colour of CHANNELS) full(`door_${colour}`, `door_${colour}`);
  // Real and fake blue walls share one painter: nothing in it may tell them apart.
  const blueTop = kit.blueWallTop ?? 'blue_wall';
  const blueWall = still((ctx, size, art, nb) => {
    whole(ctx, blueTop, size, nb);
    if (kit.walls === 'block') return;
    const front = wallHasFront(nb);
    const top = size - size * WALL_FRONT_SHARE;
    const frontCell = front && kit.blueWallFront !== undefined && cells.has(kit.blueWallFront) ? kit.blueWallFront : null;
    if (frontCell !== null) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, top, size, size - top);
      ctx.clip();
      whole(ctx, frontCell, size, nb);
      ctx.restore();
    }
    // Lit as a lone wall: an unlit mass of blue would darken until it read as grey stone.
    paintWallRelief(ctx, size, nb, front ? top : null, kit.relief?.blueLift ?? WALL_RELIEF.blueLift, 0, kit.relief);
    // The painted stone runs on from cell to cell: a faint frame keeps the joined cells countable.
    if ((nb.wallMask & (NEIGHBOUR.N | NEIGHBOUR.E | NEIGHBOUR.S | NEIGHBOUR.W)) !== 0) {
      const inset = size * BLUE_CELL_MARK.inset;
      ctx.save();
      ctx.globalAlpha *= BLUE_CELL_MARK.alpha;
      ctx.strokeStyle = art.blueWall.line;
      ctx.lineWidth = lineWidth(size, BLUE_CELL_MARK.width);
      ctx.strokeRect(inset, inset, size - inset * 2, (front ? top : size) - inset * 2);
      ctx.restore();
    }
    if (!front) return;
    if (frontCell === null) darkenFront(ctx, size, top, art);
    ctx.fillStyle = art.blueWall.line;
    ctx.fillRect(0, top, size, lineWidth(size, CHEVRON.edge));
  });
  tile('blue_wall_real', [blueTop], blueWall);
  tile('blue_wall_fake', [blueTop], blueWall);

  full('toggle_wall_closed', 'gate_closed', badge('green', 'green'));
  onFloor('toggle_wall_open', 'gate_open', badge('green', 'green'));
  onFloor('recessed_wall', 'recessed_wall', (ctx, size, art) => {
    const inset = size * RECESS.inset;
    const span = size - inset * 2;
    ctx.strokeStyle = art.mark.recessedWall.dark;
    ctx.lineWidth = lineWidth(size, RECESS.edge);
    ctx.strokeRect(inset, inset, span, span);
    ctx.strokeStyle = art.mark.recessedWall.light;
    ctx.lineWidth = lineWidth(size, RECESS.light);
    ctx.strokeRect(inset, inset, span, span);
  });
  tile('trap', ['trap_open', 'trap_shut'], still((ctx, size, art, nb, isClosedTrap) => {
    paintFloor(ctx, size, art, nb);
    whole(ctx, isClosedTrap ? 'trap_shut' : 'trap_open', size);
  }));
  onFloor('clone_machine', 'clone_machine');
  onFloor('thief', 'thief');
  onFloor('hint', 'hint');
  onFloor('socket', 'socket');
  onFloor('button_brown', 'button_brown');
  for (const colour of ['green', 'blue', 'red'] as const) {
    const id = `button_${colour}`;
    onFloor(id, id, badge(BUTTON_GLYPH_KEYS[id], colour));
  }
  onFloor('flame_jet_off', 'grate');
  onFloor('flame_jet_on', 'grate_lit');

  for (const id of ['teleport', ...CHANNELS.map((colour) => `teleport_${colour}`)]) {
    const colourOf = (): RunewardKeyColour | undefined => {
      const key = teleporterGlyphKey(ConfigRegistry.getTile(id));
      return CHANNELS.find((channel) => channel === key);
    };
    living(id, 'teleport', still((ctx, size, art, nb) => {
      paintFloor(ctx, size, art, nb);
      whole(ctx, 'teleport', size);
      const colour = colourOf();
      if (!colour) return;
      const centre = size / 2;
      const tint = art.keys[colour];
      ctx.strokeStyle = art.character.outline;
      ctx.lineWidth = lineWidth(size, TELEPORT_RING.edge);
      circle(ctx, centre, centre, size * TELEPORT_RING.radius);
      ctx.stroke();
      ctx.strokeStyle = tint[kit.marks.ringTone];
      ctx.lineWidth = lineWidth(size, TELEPORT_RING.width);
      circle(ctx, centre, centre, size * TELEPORT_RING.radius);
      ctx.stroke();
      ctx.fillStyle = art.portal.base;
      circle(ctx, centre, centre, size * TELEPORT_RING.backRadius);
      ctx.fill();
      paintColorGlyph(ctx, colour, centre, centre, size * TELEPORT_GLYPH_RADIUS, tint[kit.marks.ringTone]);
    }), (ctx, size, env) => {
      const centre = size / 2;
      circle(ctx, centre, centre, size * SWIRL.radius);
      if (colourOf()) ctx.arc(centre, centre, size * SWIRL.glyphRadius, 0, TAU);
      ctx.clip('evenodd');
      ctx.translate(centre, centre);
      ctx.rotate(-(runewardClockMs(env) / (env.art.animation.portalPeriodMs * SWIRL.periodFactor)) * TAU);
      ctx.translate(-centre, -centre);
      whole(ctx, 'teleport', size);
    });
  }

  for (const id of Object.keys(base.tiles).filter((key) => key.startsWith(THIN_WALL_PREFIX))) {
    tile(id, [kit.sheetCell], still((ctx, size, art, nb) => {
      paintFloor(ctx, size, art, nb);
      paintIronBars(ctx, size, art, ConfigRegistry.getTile(id).blockedEdges ?? [], kit.marks.ironBar);
    }));
  }

  for (const itemId of FORBIDDEN_ITEMS) {
    tile(`forbid_${itemId}`, [itemId], still((ctx, size, art, nb) => {
      paintFloor(ctx, size, art, nb);
      paintForbidBacking(ctx, size, art);
      const drawn = size * FORBIDDEN_ITEM.scale;
      const inset = (size - drawn) / 2;
      ctx.save();
      ctx.globalAlpha *= FORBIDDEN_ITEM.alpha;
      cells.draw(ctx, itemId, inset, inset, drawn);
      ctx.restore();
      paintForbidRing(ctx, size, art);
    }));
  }

  // The slime sheet of the style; without it each slime keeps its code drawing. Set before the look-alikes so these inherit the green one.
  full('slime', 'slime');
  full(NATIVE_SLIME_ART_ID, NATIVE_SLIME_ART_ID);

  // Cells only some sheets carry; set before the look-alikes so these inherit them.
  if (kit.extraCells) {
    full('sand', 'sand');
    onFloor('transmogrifier', 'transmogrifier');
    onFloor('thief_keys', 'thief_keys');
    // The water moves under the turtle, so both passes draw them.
    tile('turtle', ['turtle', 'water'], (ctx, x, y, size, pass, nb, env) => {
      ctx.save();
      ctx.translate(x, y);
      paintWater(ctx, size, env.art, nb, pass === 'static' ? 0 : runewardClockMs(env), pass);
      cells.draw(ctx, 'turtle', 0, pass === 'static' ? 0 : bob(env, size), size);
      ctx.restore();
    });
  }

  const terrain = { ...base.tiles, ...tiles };
  const allTiles: Record<string, RunewardTilePainter> = { ...terrain, ...variantTilePainters(terrain, base.animatedTiles, kit.marks.lookAlikeBadge) };
  // A look-alike with art of its own replaces the marked copy of the tile it resembles.
  if (kit.extraCells) {
    const marked = allTiles.steel_wall;
    allTiles.steel_wall = (ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap) => {
      if (!cells.has('steel_wall')) return marked(ctx, x, y, size, pass, nb, env, isEditor, isClosedTrap);
      if (pass === 'animated') return;
      cells.draw(ctx, 'steel_wall', x, y, size);
      if (kit.walls !== 'relief') return;
      // Raised like the other walls and lit as a lone one; it never takes a fitting.
      const top = wallHasFront(nb) ? size - size * WALL_FRONT_SHARE : null;
      ctx.save();
      ctx.translate(x, y);
      paintWallRelief(ctx, size, nb, top, kit.relief?.lift ?? WALL_RELIEF.lift, 0, kit.relief);
      if (top !== null) darkenFront(ctx, size, top, env.art);
      ctx.restore();
    };
  }
  // A wired trap or jet is the plain device under the plug, so the plug goes over the painted device.
  for (const [id, baseId] of Object.entries(WIRED_BASE_TILE)) {
    allTiles[id] = withWiredMark(allTiles[baseId], base.animatedTiles.has(baseId));
  }

  // On a light floor the wire is cased like the links, so both its states read.
  const { linkCasing, wireIdle } = kit.marks;
  if (linkCasing) allTiles[WIRE_FLOOR_TILE] = signalTile(WIRE_FLOOR_TILE, linkCasing, wireIdle);
  // Wrapped after the look-alikes are built, so no other id inherits a decoration.
  if (kit.fittings) allTiles.wall = withFittings(allTiles.wall, cells, kit.fittings);

  /** A soft oval under something that stands on the floor. */
  const groundShadow = (ctx: Ctx, size: number, art: Art): void => {
    ctx.fillStyle = art.mage.shadow;
    ctx.beginPath();
    ctx.ellipse(size / 2, size * SHADOW.y, size * SHADOW.rx, size * SHADOW.ry, 0, 0, TAU);
    ctx.fill();
  };

  const items: Record<string, RunewardItemPainter> = {};
  for (const id of kit.extraCells ? [...ITEM_CELLS, ...EXTRA_ITEM_CELLS] : ITEM_CELLS) {
    const fallback = base.items[id];
    items[id] = (ctx, x, y, size, env) => {
      if (!cells.has(id)) return fallback(ctx, x, y, size, env);
      ctx.save();
      ctx.translate(x, y);
      groundShadow(ctx, size, env.art);
      cells.draw(ctx, id, 0, bob(env, size), size);
      ctx.restore();
    };
  }
  // A no-sign over a look-alike sits on the look-alike listed before it, so the old ones are left out of the base.
  const itemBase: Record<string, RunewardItemPainter> = { ...base.items, ...items };
  for (const id of Object.keys(CC2_ITEM_VARIANTS)) delete itemBase[id];
  const allItems: Record<string, RunewardItemPainter> = { ...base.items, ...items, ...variantItemPainters(itemBase, kit.marks.lookAlikeBadge) };

  /** The chevron on the leading edge of a creature whose facing is a rule of the game. */
  const chevron = (ctx: Ctx, size: number, art: Art, type: string, dir: Direction): void => {
    const dx = dir === 'E' ? 1 : dir === 'W' ? -1 : 0;
    const dy = dir === 'S' ? 1 : dir === 'N' ? -1 : 0;
    const tipX = size * (0.5 + dx * CHEVRON.reach);
    const tipY = size * (0.5 + dy * CHEVRON.reach);
    const backX = tipX - dx * size * CHEVRON.depth;
    const backY = tipY - dy * size * CHEVRON.depth;
    const span = size * CHEVRON.halfSpan;
    ctx.beginPath();
    ctx.moveTo(backX - dy * span, backY + dx * span);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(backX + dy * span, backY - dx * span);
    ctx.closePath();
    ctx.strokeStyle = art.character.outline;
    ctx.lineWidth = lineWidth(size, CHEVRON.edge) * 2;
    ctx.stroke();
    const monster = (art.monster as Readonly<Record<string, { light: string } | undefined>>)[type];
    ctx.fillStyle = monster?.light ?? art.force.arrowLight;
    ctx.fill();
  };

  const creature = (type: string, cell: string, marked: boolean, fallback: RunewardEntityPainter): RunewardEntityPainter =>
    (ctx, dir, x, y, size, env) => {
      const name = `${cell}_${dir}`;
      if (!cells.has(name)) return fallback(ctx, dir, x, y, size, env);
      ctx.save();
      ctx.translate(x, y);
      groundShadow(ctx, size, env.art);
      cells.draw(ctx, name, 0, bob(env, size), size);
      if (marked) chevron(ctx, size, env.art, type, dir);
      ctx.restore();
    };

  const creatures: Record<string, RunewardEntityPainter> = {};
  for (const [type, marked] of Object.entries(kit.extraCells ? { ...CREATURES, ...EXTRA_CREATURES } : CREATURES)) creatures[type] = creature(type, type, marked, base.entities[type]);
  for (const type of BLOCKS) {
    const fallback = base.entities[type];
    creatures[type] = (ctx, dir, x, y, size, env) => {
      if (!cells.draw(ctx, type, x, y, size)) fallback(ctx, dir, x, y, size, env);
    };
  }
  const entityBase = { ...base.entities, ...creatures };
  const allEntities: Record<string, RunewardEntityPainter> = {
    ...entityBase,
    ...variantEntityPainters(entityBase),
    ...itemEntityPainters(allItems)
  };
  // Applied after the look-alikes: the ghost stays one, drawn from the wisp; the timid teeth have art of their own.
  allEntities[TIMID_TEETH.type] = creature(TIMID_TEETH.type, TIMID_TEETH.cell, false, allEntities[TIMID_TEETH.type]);

  if (kit.extraCells) {
    allEntities[ROVER_TYPE] = creature(ROVER_TYPE, ROVER_TYPE, false, allEntities[ROVER_TYPE]);
    const puppet = allEntities[PUPPET_TYPE];
    allEntities[PUPPET_TYPE] = (ctx, dir, x, y, size, env) => {
      if (!cells.has(PUPPET_TYPE)) return puppet(ctx, dir, x, y, size, env);
      ctx.save();
      ctx.translate(x, y);
      groundShadow(ctx, size, env.art);
      cells.draw(ctx, PUPPET_TYPE, 0, bob(env, size), size);
      ctx.restore();
    };
  }

  // The sleeping lurker stays a code drawing: a crack with two dim embers, readable on every painted floor.
  const crackFallback = base.entities[DORMANT_LURKER_TYPE];
  allEntities[DORMANT_LURKER_TYPE] = (ctx, dir, x, y, size, env) => {
    if (!cells.has(kit.sheetCell)) return crackFallback(ctx, dir, x, y, size, env);
    const { art } = env;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = art.character.outline;
    ctx.beginPath();
    CRACK.fissure.forEach(([px, py], index) => (index === 0 ? ctx.moveTo(size * px, size * py) : ctx.lineTo(size * px, size * py)));
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha *= CRACK.emberAlpha;
    ctx.fillStyle = art.monster.lurker.eye;
    for (const eye of CRACK.eyes) {
      ctx.beginPath();
      ctx.ellipse(size * eye.x, size * eye.y, size * CRACK.eyeLength, size * CRACK.eyeHeight, eye.tilt, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  };
  // Without a painter of its own, a mirror player is the chosen hero seen through glass, as the shared drawing does it.
  for (const type of MIRROR_PLAYER_TYPES) delete allEntities[type];

  return { ...base, tiles: allTiles, items: allItems, entities: allEntities };
}

const composed = new WeakMap<RasterCells, Map<PaintedKit, RunewardPainters>>();

/** The Runeward tables with the painted art of a kit over them; built once per set of cells. */
export function composePaintedPainters(cells: RasterCells, kit: PaintedKit): RunewardPainters {
  let byKit = composed.get(cells);
  if (!byKit) composed.set(cells, (byKit = new Map()));
  let painters = byKit.get(kit);
  if (!painters) byKit.set(kit, (painters = compose(cells, kit)));
  return painters;
}

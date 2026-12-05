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
 * The walk toolkit the validator's reach searches share: edge and rail rules, the slide simulation, the boot mask,
 * the characters a level may field, and the small terrain helpers they read.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { DIRECTION_VECTORS } from '../config/constants';
import {
  FLOOR_TILE_ID,
  OPPOSITE_DIRECTION,
  RAIL_TRACK_COUNT,
  RAIL_TRACK_SIDES,
  DEFAULT_PLAYER_CHARACTER,
  transmogrifiedCharacter
} from './coreConstants';
import { isTransmogrifierTileId } from './RulesetFeatures';
import { isEdgeBlockedAt, isEdgeBlockedBetween } from './EdgeRules';
import { hiddenUnder, underlayMap } from './Underlays';
import { CompiledLevel, Direction, GridPoint, PlayerCharacter, TileDefinition } from './types';

/**
 * The boots held are part of the search state, as a bit mask over the boot
 * types of the tile config: a thief resets the mask, a boot on the floor sets
 * its bit. Boot types beyond this count are never considered owned, which can
 * only make the verdict stricter.
 */
const MAX_TRACKED_BOOT_TYPES = 8;

export const NO_BOOTS = 0;

interface SlideResult {
  end: GridPoint;
  path: GridPoint[];
  boots: number;
  fatal: boolean;
  /** The door or socket the slide opened on its last step (the slide stops on that cell). */
  opened?: { x: number; y: number; keyId?: string };
  /** The hazard cell that made the slide fatal, when a block could deal with it (water, slime, fire, bomb). */
  lethal?: { hazard: string; x: number; y: number };
  /** True when the slide went through a closed cell the `opensLater` callback called openable (a hold door, a laser gate). */
  passedOpenable?: boolean;
}

/**
 * What a removable top leaves in its cell once the player has removed it: the terrain hidden under it,
 * or, for a cell that hides none, the remains the tile names.
 */
export function openedTerrain(level: CompiledLevel, terrain: string[][], x: number, y: number, top: TileDefinition): string {
  return hiddenUnder(level, terrain, x, y) ?? (top.transformsToOnUnlock || FLOOR_TILE_ID);
}

/** Whether the boots mask holds a boot; given a list (the CC3D slime), whether it holds every boot of the list. */
export type BootCheck = (boots: number, bootId: string | readonly string[] | undefined) => boolean;

/** The boots a tile asks the player to hold to be safe on it: all of `sparedByBoots` (format 15) or the one it names. */
export function protectionOf(tile: TileDefinition): string | readonly string[] | undefined {
  return tile.sparedByBoots ?? tile.protectedByItem;
}

/**
 * Whether a block of this type clears a water or slime tile it enters. A tile that lists `clearedByBlocks` clears for those;
 * the CC3D slime lists none and swallows every block it admits (its `barsBlocks` never get that far).
 */
export function clearsHazard(tile: TileDefinition, type: string): boolean {
  if (tile.clearedByBlocks !== undefined) return tile.clearedByBlocks.includes(type);
  return tile.sparedByBoots !== undefined && tile.blockTransformsTo !== undefined && tile.barsBlocks?.includes(type) !== true;
}

/** Tile standing in for a swivel door while its own edges are ignored by the reachability checks. */
const SWIVEL_NEUTRAL_TILE = 'floor';

/**
 * Follows an ice slide from its first cell. The slide ends without a verdict on the first unprotected force
 * floor (the walk then stands on it), is fatal when it runs into water, fire or a bomb without protection, and
 * is fatal when it loops for longer than the grid has cells.
 */
export function simulateSlide(
  terrain: string[][],
  items: (string | null)[][],
  startX: number,
  startY: number,
  entryDir: Direction,
  startBoots: number,
  hasBoot: BootCheck,
  bootBits: Map<string, number>,
  edgeMask: Uint8Array | null,
  heldKeys: Readonly<Record<string, number>>,
  heldChips: number,
  chipsRequired: number,
  meltedFires: ReadonlySet<string>,
  swimProtection: string | undefined,
  hasToken: boolean,
  opensLater?: (tile: TileDefinition) => boolean
): SlideResult {
  const height = terrain.length;
  const width = terrain[0]?.length || 0;
  const maxSteps = width * height;

  let x = startX;
  let y = startY;
  let dir = entryDir;
  let boots = startBoots;
  const path: GridPoint[] = [{ x, y }];
  const fatal = (hazard?: string, hx?: number, hy?: number): SlideResult => ({
    end: { x, y },
    path,
    boots,
    fatal: true,
    lethal: hazard !== undefined && hx !== undefined && hy !== undefined ? { hazard, x: hx, y: hy } : undefined
  });

  // Keys and chips lying on the cells the slide passes count at once, as in the engine.
  const keys: Record<string, number> = { ...heldKeys };
  let chips = heldChips;
  const pickUp = (cx: number, cy: number): void => {
    const item = items[cy][cx];
    if (!item) return;
    const collectible = ConfigRegistry.getTile(item).collectible;
    if (collectible === 'key') keys[item] = (keys[item] || 0) + 1;
    else if (collectible === 'chip' && ConfigRegistry.getTile(item).countsAsChip !== false) chips++;
  };
  pickUp(x, y);
  let opening: { x: number; y: number; keyId?: string } | undefined;
  let passedOpenable = false;
  let stepPassedOpenable = false;

  const canEnter = (d: Direction): GridPoint | null => {
    const vec = DIRECTION_VECTORS[d];
    const nx = x + vec.dx;
    const ny = y + vec.dy;
    if (nx < 0 || nx >= width || ny < 0 || ny >= height) return null;
    if (isEdgeBlocked(terrain, edgeMask, x, y, nx, ny, d)) return null;
    const target = ConfigRegistry.getTile(terrain[ny][nx]);
    let opens: { x: number; y: number; keyId?: string } | undefined;
    if (target.requiredKey) {
      if ((keys[target.requiredKey] || 0) <= 0) return null;
      opens = { x: nx, y: ny, keyId: target.requiredKey };
    }
    if (target.requiresAllChips) {
      if (chips < chipsRequired) return null;
      opens = opens ?? { x: nx, y: ny };
    }
    if (opens) {
      opening = opens;
    } else if (!target.passableByPlayer) {
      // A closed cell that something else can open later: the slide goes through it as if it stood open.
      if (opensLater === undefined || !opensLater(target)) return null;
      stepPassedOpenable = true;
    }
    return { x: nx, y: ny };
  };

  for (let step = 0; step < maxSteps; step++) {
    const tile = ConfigRegistry.getTile(terrain[y][x]);
    if (!tile.slideType || hasBoot(boots, tile.protectedByItem)) {
      return { end: { x, y }, path, boots, fatal: false, passedOpenable: passedOpenable || undefined };
    }

    if (tile.slideType === 'force') {
      // A force floor the walk does not stand on yet ends the slide here without a verdict: the walk then stands
      // on it and tries every exit but the one against the push (an over-approximation, never a false unreachable).
      // This covers the turning and the random floors, whose push no static walk can know.
      return { end: { x, y }, path, boots, fatal: false, passedOpenable: passedOpenable || undefined };
    } else {
      dir = tile.deflectionMap?.[dir] || dir;
    }

    opening = undefined;
    stepPassedOpenable = false;
    let next = canEnter(dir);
    if (!next && tile.slideType === 'ice') {
      // Bounce back on ice
      const bounceDir = OPPOSITE_DIRECTION[dir];
      dir = tile.cc3dCornerBounce === true ? bounceDir : tile.deflectionMap?.[bounceDir] || bounceDir;
      opening = undefined;
      stepPassedOpenable = false;
      next = canEnter(dir);
    }
    if (!next) {
      // Blocked both ways: the player stops here and walks off on foot
      return { end: { x, y }, path, boots, fatal: false, passedOpenable: passedOpenable || undefined };
    }

    x = next.x;
    y = next.y;
    path.push({ x, y });
    if (stepPassedOpenable) passedOpenable = true;

    if (opening) {
      // The door or socket opens under the player; the cell it leaves behind is ground, so the slide ends here.
      return { end: { x, y }, path, boots, fatal: false, opened: opening, passedOpenable: passedOpenable || undefined };
    }
    pickUp(x, y);

    const entered = ConfigRegistry.getTile(terrain[y][x]);
    const item = items[y][x];
    if (item && ConfigRegistry.getTile(item).hazard === 'bomb') return fatal('bomb', x, y);
    boots = bootsOnArrival(boots, entered, item, bootBits, hasToken);
    // A fire an ice block melted is water now: a swimmer survives it (the slide stops there), fire boots do not.
    const protection =
      entered.hazard === 'fire' && meltedFires.has(`${x},${y}`) ? swimProtection : protectionOf(entered);
    if (
      (entered.hazard === 'water' || entered.hazard === 'fire' || entered.hazard === 'slime') &&
      !hasBoot(boots, protection)
    ) {
      return fatal(entered.hazard, x, y);
    }
  }

  return fatal();
}

/** One bit per boot type of the tile config, in a stable order. */
export function buildBootBits(characters: readonly PlayerCharacter[] = [DEFAULT_PLAYER_CHARACTER]): Map<string, number> {
  const bits = new Map<string, number>();
  const tiles = Object.values(ConfigRegistry.getTiles().tiles);
  // Only boots that some tile names as protection change what the player survives; the others (slow-time) would only grow the state space.
  const protectingBootIds = new Set(tiles.map((t) => t.protectedByItem).filter((id): id is string => id !== undefined));
  for (const tile of tiles) for (const id of tile.sparedByBoots ?? []) protectingBootIds.add(id);
  // The boots a tile asks of these characters count too (Melinda's hiking boots); no other character tracks them.
  for (const tile of tiles) {
    for (const character of characters) {
      const needed = tile.bootsForCharacter?.[character];
      if (needed !== undefined) protectingBootIds.add(needed);
    }
  }
  const bootIds = tiles
    .filter((t) => t.collectible === 'boot' && protectingBootIds.has(t.id))
    .map((t) => t.id)
    .sort()
    .slice(0, MAX_TRACKED_BOOT_TYPES);
  bootIds.forEach((id, idx) => bits.set(id, 1 << idx));
  return bits;
}

/**
 * Whether a tile stops the character: a sign of the other character is a wall, and dirt or gravel asks Melinda for hiking
 * boots, which count as held when the boots mask has them (the mask grows over the walk, so the answer is optimistic).
 */
export function characterBars(tile: TileDefinition, characters: readonly PlayerCharacter[], boots: number, bootBits: Map<string, number>): boolean {
  // With several possible characters the tile bars only when it bars every one of them.
  return characters.every((character) => {
    if (tile.characterOnly !== undefined && tile.characterOnly !== character) return true;
    const needed = tile.bootsForCharacter?.[character];
    if (needed === undefined) return false;
    const bit = bootBits.get(needed);
    return bit === undefined || (boots & bit) === 0;
  });
}

/**
 * The characters the player may be during the level: the level's character, and the other one when the level places a
 * transmogrifier (on the terrain or hidden under a removable top), which switches the player on arrival.
 */
export function possibleCharacters(level: CompiledLevel): PlayerCharacter[] {
  const own = level.character ?? DEFAULT_PLAYER_CHARACTER;
  const underlays = underlayMap(level);
  const placed =
    level.terrain.some((row) => row.some((id) => isTransmogrifierTileId(id))) ||
    (underlays !== null && [...underlays.values()].some((id) => isTransmogrifierTileId(id)));
  // Every player of a level with several is read at once, so the walk never bars a route one of them could take.
  const owns = [...new Set<PlayerCharacter>([own, ...(level.extraPlayers ?? []).map((p) => p.character)])];
  return placed ? [...new Set<PlayerCharacter>([...owns, ...owns.map((c) => transmogrifiedCharacter(c))])] : owns;
}

/**
 * Boots held after entering a cell: its boot item is picked up first, then a thief takes everything. A level that
 * places a toll token is read as never robbing the player of boots (an over-approximation).
 */
export function bootsOnArrival(
  boots: number,
  tile: TileDefinition,
  itemId: string | null,
  bootBits: Map<string, number>,
  hasToken: boolean
): number {
  // A thief takes the boots only: the origin tag bits above them (levels with several players) stay.
  if (tile.stealsBoots && !hasToken) return boots & ~((1 << bootBits.size) - 1);
  return itemId ? boots | (bootBits.get(itemId) ?? NO_BOOTS) : boots;
}

/** Whether a segment of the track cell mask touches the side. */
export function railTouchesSide(mask: number, side: Direction): boolean {
  for (let track = 0; track < RAIL_TRACK_COUNT; track++) {
    if ((mask & (1 << track)) !== 0 && RAIL_TRACK_SIDES[track].includes(side)) return true;
  }
  return false;
}

/**
 * Whether a track cell refuses a walker stepping out towards `dir` (rules of epoxyRailsCc2). Stepping back out of the
 * side it came in by is refused; otherwise some segment must join the entry side and `dir`. An arrival that carries no
 * side (teleport, slide) may leave along any segment touching `dir`. Which segment is active is ignored: a switch can
 * turn, so any segment may be open (over-approximation).
 */
export function railExitRefused(mask: number, entry: Direction | undefined, dir: Direction): boolean {
  if (entry === dir) return true;
  for (let track = 0; track < RAIL_TRACK_COUNT; track++) {
    if ((mask & (1 << track)) === 0) continue;
    const [a, b] = RAIL_TRACK_SIDES[track];
    if (entry === undefined ? a === dir || b === dir : (a === entry && b === dir) || (b === entry && a === dir)) return false;
  }
  return true;
}

/** Whether the tile's closed sides change during play: a swivel door or a rail switch. */
function turnsItsEdges(tile: TileDefinition): boolean {
  return tile.swivelTurns !== undefined || (tile.railSides !== undefined && tile.togglesTo !== undefined);
}

export function isEdgeBlocked(
  terrain: string[][],
  mask: Uint8Array | null,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  dir: Direction
): boolean {
  const fromId = terrain[fromY][fromX];
  const toId = terrain[toY][toX];
  // A rail switch flips with the green button, so like a swivel door its own sides prove nothing (both forms are
  // taken as open); straights and bends keep their exact sides through the edge rules.
  const fromSwivel = turnsItsEdges(ConfigRegistry.getTile(fromId));
  const toSwivel = turnsItsEdges(ConfigRegistry.getTile(toId));
  if (!fromSwivel && !toSwivel) return isEdgeBlockedAt(terrain, mask, fromX, fromY, toX, toY, dir);
  // A swivel door turns behind whoever passes, so for reachability it is open on every side: its own
  // blockedEdges are ignored (over-approximation of every orientation, never a false unreachable). The
  // neighbour's edges and the cell edges (mask) still apply. Cost: a one-way swivel trap is not flagged.
  // The edge is read with a neutral tile standing in for the door; the terrain is never written.
  return isEdgeBlockedBetween(
    fromSwivel ? SWIVEL_NEUTRAL_TILE : fromId,
    toSwivel ? SWIVEL_NEUTRAL_TILE : toId,
    mask,
    terrain[0].length,
    fromX,
    fromY,
    toX,
    toY,
    dir
  );
}

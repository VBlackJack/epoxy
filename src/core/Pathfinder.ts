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
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../config/constants';
import {
  BLOCK_TARGET_TILE_ID,
  MELINDA_CHARACTER,
  BRIBE_ITEM_ID,
  channelOfButtonAction,
  OPPOSITE_DIRECTION,
  RAILROAD_SIGN_ITEM_ID,
  RAIL_DEFAULT_ENTRY,
  RAIL_TRACK_COUNT,
  RAIL_TRACK_SIDES,
  TOKEN_ITEM_ID
} from './coreConstants';
import { cellEdgeMask, isEdgeBlockedAt } from './EdgeRules';
import { entityPressesPlate } from './epoxy/epoxyWorld';
import { hiddenUnder, isRemovableTop, underlayMap } from './Underlays';
import { BeamCell, ChannelColor, CompiledLevel, Direction, GridPoint, PlayerCharacter, PlayerState, RuntimeEntity, TileDefinition } from './types';

/**
 * What the path search and the objective search read from a running level. The Epoxy engine has all of it; another
 * engine is read through a view that answers for the mechanisms its rules do not have (no beams, no tracks, one character).
 */
export interface PathEngine {
  getLevel(): CompiledLevel;
  getTerrain(): string[][];
  getItems(): (string | null)[][];
  getEntities(): RuntimeEntity[];
  getPlayer(): PlayerState;
  getBeamCells(): readonly BeamCell[];
  isCellClosedTrap(x: number, y: number): boolean;
  getChipsRemaining(): number;
  holdsItem(itemId: string): boolean;
  getPlayerCharacter(): PlayerCharacter;
  getRailState(): readonly (readonly [number, number, Direction])[] | undefined;
  getRevealedTerrain?(x: number, y: number): string | undefined;
  /** The live thin-wall mask (a CC2 blast replaces the level's memoized one); absent means the level's own. */
  getEdgeMask?(): Uint8Array | null;
  canPlayerStepOn(tile: TileDefinition, itemId?: string | null): boolean;
}

/** Step cost of a plain cell. */
const BASE_STEP_COST = 1;
/** Extra cost of walking over a thief while carrying boots: prefer any detour. */
const THIEF_STEP_COST = 12;
/** Cost of a final step onto ice or a force floor, which moves the player on its own. */
const SLIDE_STEP_COST = 4;
/** Upper bound on expanded search states, as a guard against pathological door layouts. */
const MAX_EXPANDED_STATES = 20000;
/** Objective candidates the reachable objective tries a path to, best first, before it gives up. */
const MAX_OBJECTIVE_PATH_TRIES = 8;

/** Search steps still allowed to a group of path searches (see findReachableObjective). */
export interface ExpansionBudget {
  left: number;
}

interface AStarNode {
  x: number;
  y: number;
  g: number;
  f: number;
  parent: AStarNode | null;
  moveDir: Direction | null;
  /** Boots were taken by a thief earlier on this path. */
  bootsStolen: boolean;
  /** Bribes still held on this path; each pays any one thief visit, even one with nothing to take. */
  bribesLeft: number;
  /** Toll tokens still held on this path; each pays one thief visit where something would be taken. */
  tokensLeft: number;
  /** Keys were taken by a key thief earlier on this path. */
  keysStolen: boolean;
  /** Keys consumed by doors earlier on this path, per key id. */
  keysUsed: Record<string, number>;
}

/** Binary min-heap on node f. */
class NodeHeap {
  private readonly nodes: AStarNode[] = [];

  public get size(): number {
    return this.nodes.length;
  }

  public push(node: AStarNode): void {
    const nodes = this.nodes;
    nodes.push(node);
    let i = nodes.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (nodes[parent].f <= nodes[i].f) break;
      [nodes[parent], nodes[i]] = [nodes[i], nodes[parent]];
      i = parent;
    }
  }

  public pop(): AStarNode | undefined {
    const nodes = this.nodes;
    if (nodes.length === 0) return undefined;
    const top = nodes[0];
    const last = nodes.pop()!;
    if (nodes.length > 0) {
      nodes[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < nodes.length && nodes[left].f < nodes[smallest].f) smallest = left;
        if (right < nodes.length && nodes[right].f < nodes[smallest].f) smallest = right;
        if (smallest === i) break;
        [nodes[smallest], nodes[i]] = [nodes[i], nodes[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

export class Pathfinder {
  /**
   * True when stepping on the cell fires a device: a button of any kind but the brown trap button (which only holds
   * while stood on), or a toggle or pulse signal source. A held plate does not count. Looks at the terrain and the item layer.
   */
  private static triggersOnStep(tile: TileDefinition, itemId: string | null): boolean {
    const fires = (def: TileDefinition): boolean =>
      (def.buttonAction !== undefined && def.buttonAction !== 'hold_trap') ||
      def.signalSource === 'toggle' ||
      def.signalSource === 'pulse';
    return fires(tile) || (itemId !== null && fires(ConfigRegistry.getTile(itemId)));
  }

  /** True when the cell holds a colour channel button (red, blue or yellow), on the terrain or the item layer. */
  private static pressesChannelButton(tile: TileDefinition, itemId: string | null): boolean {
    if (channelOfButtonAction(tile.buttonAction) !== undefined) return true;
    return itemId !== null && channelOfButtonAction(ConfigRegistry.getTile(itemId).buttonAction) !== undefined;
  }

  /**
   * Whether resting blocks (not the player, not a monster) press every plate of the colour, so that its hold doors
   * stay open without the walker. False for a colour with no visible plate, a plate hidden under a removable top,
   * or a level with signal wiring.
   */
  private static colorHeldByBlocks(engine: PathEngine, color: ChannelColor): boolean {
    const level = engine.getLevel();
    const terrain = engine.getTerrain();
    if ((level.signalLinks?.length ?? 0) > 0) return false;
    const hidden = underlayMap(level);
    if (hidden !== null) {
      for (const id of hidden.values()) if (ConfigRegistry.getTile(id).plateColor === color) return false;
    }
    const restingBlocks = engine.getEntities().filter((e) => e.kind === 'block' && !e.isSliding && e.arrivalTicks === undefined);
    let plates = 0;
    for (let y = 0; y < terrain.length; y++) {
      for (let x = 0; x < terrain[y].length; x++) {
        if (ConfigRegistry.getTile(terrain[y][x]).plateColor !== color) continue;
        plates++;
        if (!restingBlocks.some((e) => e.x === x && e.y === y && entityPressesPlate(e.type, 'block', color))) return false;
      }
    }
    return plates > 0;
  }

  /**
   * Whether the player may step onto the cell right now, judged on the live engine: no lit beam, no closed trap and
   * no button or signal switch unless the cell ends the walk, and a hold door only while resting blocks hold it open. The
   * auto-move re-checks each step with it, since a plate crossed on the way can open a door that shielded a beam.
   */
  public static isStepSafe(engine: PathEngine, x: number, y: number, isFinal: boolean): boolean {
    const terrain = engine.getTerrain();
    if (y < 0 || y >= terrain.length || x < 0 || x >= (terrain[y]?.length ?? 0)) return false;
    if (engine.getBeamCells().some((cell) => cell.x === x && cell.y === y)) return false;
    if (isFinal) return true;
    if (engine.isCellClosedTrap(x, y)) return false;
    const tile = ConfigRegistry.getTile(terrain[y][x]);
    if (Pathfinder.triggersOnStep(tile, engine.getItems()[y][x])) return false;
    if (tile.holdDoorColor !== undefined) {
      return tile.holdDoorOpen === true && Pathfinder.colorHeldByBlocks(engine, tile.holdDoorColor);
    }
    return true;
  }

  /** Whether the next auto-move step, one cell towards `dir`, is still safe; `isFinal` marks the last step of the walk. */
  public static isNextStepSafe(engine: PathEngine, dir: Direction, isFinal: boolean): boolean {
    const player = engine.getPlayer();
    const vec = DIRECTION_VECTORS[dir];
    return Pathfinder.isStepSafe(engine, player.x + vec.dx, player.y + vec.dy, isFinal);
  }

  /**
   * Finds a click-to-move path. Cells that move the player on their own (ice,
   * force floors without boots, teleporters) can only be the last step of a
   * path: the route beyond them is not under the player's control. A thief
   * removes the boots for the rest of the path, and every door consumes one
   * of the keys the player actually holds.
   */
  public static findPath(
    engine: PathEngine,
    targetX: number,
    targetY: number,
    budget?: ExpansionBudget
  ): { moves: Direction[]; points: GridPoint[] } {
    const avoiding = Pathfinder.searchPath(engine, targetX, targetY, budget, false);
    if (avoiding.moves.length > 0) return avoiding;
    // No way round the buttons: walk as far as the first one, so the walk stops on it and the player decides what is next.
    const through = Pathfinder.searchPath(engine, targetX, targetY, budget, true);
    const terrain = engine.getTerrain();
    const items = engine.getItems();
    const firstTrigger = through.points.findIndex((p) =>
      Pathfinder.triggersOnStep(ConfigRegistry.getTile(terrain[p.y][p.x]), items[p.y][p.x])
    );
    if (firstTrigger < 0) return through;
    return { moves: through.moves.slice(0, firstTrigger + 1), points: through.points.slice(0, firstTrigger + 1) };
  }

  /** One A* search; `allowTriggers` lets the plan cross cells that fire a device (findPath truncates such a plan). */
  private static searchPath(
    engine: PathEngine,
    targetX: number,
    targetY: number,
    budget: ExpansionBudget | undefined,
    allowTriggers: boolean
  ): { moves: Direction[]; points: GridPoint[] } {
    const player = engine.getPlayer();
    const terrain = engine.getTerrain();
    const items = engine.getItems();
    const entities = engine.getEntities();
    const height = terrain.length;
    const width = terrain[0]?.length || 0;

    if (
      targetX < 0 ||
      targetX >= width ||
      targetY < 0 ||
      targetY >= height ||
      (player.x === targetX && player.y === targetY)
    ) {
      return { moves: [], points: [] };
    }

    const monsterPositions = new Set<string>();
    const blockPositions = new Set<string>();
    for (const ent of entities) {
      if (ent.kind === 'monster') {
        monsterPositions.add(`${ent.x},${ent.y}`);
      } else {
        blockPositions.add(`${ent.x},${ent.y}`);
      }
    }

    // A cell a laser beam crosses kills whoever steps in: never planned, not even as the final cell.
    const level = engine.getLevel();
    const edgeMask = engine.getEdgeMask?.() ?? cellEdgeMask(level);
    const beamCells = new Set<string>();
    for (const cell of engine.getBeamCells()) beamCells.add(`${cell.x},${cell.y}`);

    const hasBoot = (node: AStarNode, bootId: string | undefined): boolean =>
      Boolean(bootId) && !node.bootsStolen && player.boots.has(bootId!);
    // The plan walks as the character the player is now; a transmogrifier on the way is not planned through.
    const character = engine.getPlayerCharacter();
    const melinda = character === MELINDA_CHARACTER;
    // Melinda never slides on ice, as the engine rules (playerGripsTile).
    const slidesOn = (tile: TileDefinition, node: AStarNode): boolean =>
      tile.slideType !== undefined && !hasBoot(node, tile.protectedByItem) && !(melinda && tile.slideType === 'ice');
    const movesPlayerOnItsOwn = (tile: TileDefinition, node: AStarNode): boolean =>
      Boolean(tile.isTeleporter) || slidesOn(tile, node);
    // CC2 tracks, as they stand now (a switch keeps the segment it has): per track cell the open sides pairs and the side the
    // last actor came in by. The railroad sign holder ignores them.
    const railOpen = new Map<number, readonly (readonly [Direction, Direction])[]>();
    const railEntry = new Map<number, Direction>();
    const railState = engine.getRailState();
    if (railState !== undefined && !player.boots.has(RAILROAD_SIGN_ITEM_ID)) {
      const masks = new Map<number, number>();
      for (const cell of engine.getLevel().railTracks ?? []) masks.set(cell.y * width + cell.x, cell.mask);
      for (const [cell, active, entry] of railState) {
        const mask = masks.get(cell) ?? 0;
        const open: (readonly [Direction, Direction])[] = [];
        for (let track = 0; track < RAIL_TRACK_COUNT; track++) {
          if (active === -1 ? (mask & (1 << track)) !== 0 : active === track) open.push(RAIL_TRACK_SIDES[track]);
        }
        railOpen.set(cell, open);
        railEntry.set(cell, entry ?? RAIL_DEFAULT_ENTRY);
      }
    }
    /** The side a node came in by: the side of its last move, or the track cell's own record at the start. */
    const entrySide = (node: AStarNode): Direction | undefined =>
      node.moveDir !== null ? OPPOSITE_DIRECTION[node.moveDir] : railEntry.get(node.y * width + node.x);
    /** Whether the tracks stop the step from the node towards `dir`: the cell left or the cell entered refuses it. */
    const railStepRefused = (node: AStarNode, dir: Direction, nx: number, ny: number): boolean => {
      if (railOpen.size === 0) return false;
      const leaving = railOpen.get(node.y * width + node.x);
      if (leaving !== undefined) {
        const entry = entrySide(node);
        if (entry === dir || !leaving.some(([a, b]) => (a === entry && b === dir) || (b === entry && a === dir))) return true;
      }
      const entering = railOpen.get(ny * width + nx);
      return entering !== undefined && !entering.some((sides) => sides.includes(OPPOSITE_DIRECTION[dir]));
    };
    // Plate colours whose hold doors resting blocks keep open, asked once per colour.
    const plateColorCache = new Map<ChannelColor, boolean>();
    const colorHeldByBlocks = (color: ChannelColor): boolean => {
      let held = plateColorCache.get(color);
      if (held === undefined) {
        held = Pathfinder.colorHeldByBlocks(engine, color);
        plateColorCache.set(color, held);
      }
      return held;
    };
    /** A hold door is passable for a plan only when it is open and its plates are all held by resting blocks. */
    const holdDoorHeldByBlocks = (tile: TileDefinition): boolean =>
      tile.holdDoorOpen === true && tile.holdDoorColor !== undefined && colorHeldByBlocks(tile.holdDoorColor);
    const triggersOnStep = Pathfinder.triggersOnStep;
    const isKeyId = (id: string): boolean => ConfigRegistry.getTile(id).collectible === 'key';
    const stateKey = (node: AStarNode): string =>
      `${node.x},${node.y},${node.bootsStolen ? 1 : 0}${node.keysStolen ? 1 : 0},${node.bribesLeft},${node.tokensLeft},${JSON.stringify(node.keysUsed)}` +
      (railOpen.has(node.y * width + node.x) ? `,${entrySide(node)}` : '');

    const openList = new NodeHeap();
    openList.push({
      x: player.x,
      y: player.y,
      g: 0,
      f: Math.abs(targetX - player.x) + Math.abs(targetY - player.y),
      parent: null,
      moveDir: null,
      bootsStolen: false,
      bribesLeft: player.keys[BRIBE_ITEM_ID] || 0,
      tokensLeft: player.keys[TOKEN_ITEM_ID] || 0,
      keysStolen: false,
      keysUsed: {}
    });
    const bestG = new Map<string, number>();
    let expanded = 0;

    while (openList.size > 0 && expanded < MAX_EXPANDED_STATES && (budget === undefined || budget.left > 0)) {
      const curr = openList.pop()!;
      expanded++;
      if (budget !== undefined) budget.left--;

      if (curr.x === targetX && curr.y === targetY) {
        const moves: Direction[] = [];
        const points: GridPoint[] = [];
        let node: AStarNode | null = curr;
        while (node && node.moveDir) {
          moves.unshift(node.moveDir);
          points.unshift({ x: node.x, y: node.y });
          node = node.parent;
        }
        return { moves, points };
      }

      const currTile = ConfigRegistry.getTile(terrain[curr.y][curr.x]);
      // Never plan through a cell that would carry the player elsewhere
      if (curr.parent && movesPlayerOnItsOwn(currTile, curr)) {
        continue;
      }

      for (const dir of ORDERED_DIRECTIONS) {
        const vec = DIRECTION_VECTORS[dir];
        const nx = curr.x + vec.dx;
        const ny = curr.y + vec.dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;

        const topTile = ConfigRegistry.getTile(terrain[ny][nx]);
        const isTarget = nx === targetX && ny === targetY;

        if (isEdgeBlockedAt(terrain, edgeMask, curr.x, curr.y, nx, ny, dir)) continue;
        if (railStepRefused(curr, dir, nx, ny)) continue;

        const keyCoord = `${nx},${ny}`;
        if (monsterPositions.has(keyCoord)) continue;

        // Allow clicking onto an adjacent pushable block if it is the final target
        if (blockPositions.has(keyCoord) && !isTarget) {
          continue;
        }

        if (beamCells.has(keyCoord)) continue;

        // A closed trap holds whoever enters it: fine as the final cell, never as a way through
        if (!isTarget && engine.isCellClosedTrap(nx, ny)) {
          continue;
        }

        // Device safety: a button or signal switch is only ever the final cell, and a hold door is a way through only
        // while resting blocks (not the walker) hold every plate of its colour.
        // Even when crossing is allowed, a colour channel button is never crossed: it flips every door of its colour.
        if (!isTarget && triggersOnStep(topTile, items[ny][nx]) && (!allowTriggers || Pathfinder.pressesChannelButton(topTile, items[ny][nx]))) continue;
        if (topTile.holdDoorColor !== undefined && !holdDoorHeldByBlocks(topTile)) continue;

        let keysUsed = curr.keysUsed;
        if (topTile.requiredKey) {
          const keyId = topTile.requiredKey;
          const held = curr.keysStolen && isKeyId(keyId) ? 0 : (player.keys[keyId] || 0) - (curr.keysUsed[keyId] || 0);
          if (held <= 0) {
            continue;
          }
          if (topTile.consumesKey) {
            keysUsed = { ...curr.keysUsed, [keyId]: (curr.keysUsed[keyId] || 0) + 1 };
          }
        } else if (topTile.requiresAllChips) {
          if (engine.getChipsRemaining() > 0) {
            continue;
          }
        } else if (!topTile.passableByPlayer) {
          // Allow bumping into a hidden wall (revealed on touch) if it is the clicked target
          if (!(isTarget && Boolean(topTile.revealsToOnTouch))) {
            continue;
          }
        }

        // Once a removable top is gone the cell is what it hid: the rest of the step is judged on that.
        const hiddenId = isRemovableTop(topTile)
          ? engine.getRevealedTerrain
            ? engine.getRevealedTerrain(nx, ny)
            : hiddenUnder(level, terrain, nx, ny)
          : undefined;
        const nextTile = hiddenId === undefined ? topTile : ConfigRegistry.getTile(hiddenId);
        // A socket revealed here opens in the same step once every chip is taken, as a visible one does.
        const opensWithNoChipLeft = Boolean(nextTile.requiresAllChips) && engine.getChipsRemaining() === 0;
        if (hiddenId !== undefined && !nextTile.passableByPlayer && !opensWithNoChipLeft) continue;

        // A transmogrifier switches the character the plan walks as: the plan does not cross one.
        if (nextTile.transmogrifies) continue;

        const itemOnNext = items[ny][nx];
        if (itemOnNext && ConfigRegistry.getTile(itemOnNext).hazard === 'bomb') continue;

        // A barrier against an item the player carries stays solid along the whole path
        if (nextTile.forbiddenItem && engine.holdsItem(nextTile.forbiddenItem)) continue;
        // A sign of the other character is a wall, and dirt or gravel asks Melinda for her boots.
        if (nextTile.passableByPlayer && !engine.canPlayerStepOn(nextTile, itemOnNext)) continue;

        // A thief on this step, in the engine's order: a bribe pays any visit (even one with nothing to take), else a toll
        // token pays a visit where something would be taken, else the thief takes the boots and, for a key thief, the keys.
        const isThief = Boolean(nextTile.stealsBoots) || Boolean(nextTile.stealsKeys);
        const wouldTakeBoots = Boolean(nextTile.stealsBoots) && !curr.bootsStolen && player.boots.size > 0;
        const wouldTakeKeys =
          Boolean(nextTile.stealsKeys) &&
          !curr.keysStolen &&
          Object.entries(player.keys).some(([id, count]) => isKeyId(id) && count - (curr.keysUsed[id] || 0) > 0);
        const bribedHere = isThief && curr.bribesLeft > 0;
        const paidHere = !bribedHere && (wouldTakeBoots || wouldTakeKeys) && curr.tokensLeft > 0;
        const stolenBootsHere = wouldTakeBoots && !bribedHere && !paidHere;
        const stolenKeysHere = wouldTakeKeys && !bribedHere && !paidHere;
        const stolenHere = stolenBootsHere || stolenKeysHere;
        const probe: AStarNode = {
          ...curr,
          x: nx,
          y: ny,
          bootsStolen: curr.bootsStolen || stolenBootsHere,
          keysStolen: curr.keysStolen || stolenKeysHere,
          bribesLeft: curr.bribesLeft - (bribedHere ? 1 : 0),
          tokensLeft: curr.tokensLeft - (paidHere ? 1 : 0)
        };
        if (
          (nextTile.hazard === 'water' || nextTile.hazard === 'fire') &&
          !hasBoot(probe, nextTile.protectedByItem)
        ) {
          continue;
        }
        // Slime kills unless a boot protects, or every boot of a slime that turns into terrain is held.
        if (
          nextTile.hazard === 'slime' &&
          !hasBoot(probe, nextTile.protectedByItem) &&
          !(
            nextTile.sparedByBoots !== undefined &&
            nextTile.blockTransformsTo !== undefined &&
            nextTile.sparedByBoots.every((id) => hasBoot(probe, id))
          )
        ) {
          continue;
        }
        // Boots a thief took no longer let Melinda walk on dirt or gravel.
        if (probe.bootsStolen && nextTile.bootsForCharacter?.[character] !== undefined) continue;

        let stepCost = BASE_STEP_COST;
        if (stolenHere) {
          stepCost = THIEF_STEP_COST;
        } else if (slidesOn(nextTile, probe)) {
          stepCost = SLIDE_STEP_COST;
        }

        const tentativeG = curr.g + stepCost;
        const next: AStarNode = {
          x: nx,
          y: ny,
          g: tentativeG,
          f: tentativeG + Math.abs(targetX - nx) + Math.abs(targetY - ny),
          parent: curr,
          moveDir: dir,
          bootsStolen: probe.bootsStolen,
          bribesLeft: probe.bribesLeft,
          tokensLeft: probe.tokensLeft,
          keysStolen: probe.keysStolen,
          keysUsed
        };
        const key = stateKey(next);
        const prevBest = bestG.get(key);
        if (prevBest === undefined || tentativeG < prevBest) {
          bestG.set(key, tentativeG);
          openList.push(next);
        }
      }
    }

    return { moves: [], points: [] };
  }

  /**
   * Locates the most relevant next objective (key, boot, unlockable door, button, chip, or exit)
   * currently reachable by the player.
   */
  public static findNextObjective(engine: PathEngine): GridPoint | null {
    return Pathfinder.objectiveCandidates(engine)[0] ?? null;
  }

  /**
   * The next objective a tapped path can walk to now: the candidates of findNextObjective in the same order, each kept only
   * when findPath reaches it. The search for the objective crosses what the path refuses (water, monsters, blocks, thieves,
   * closed traps), so the first candidate alone is often out of reach. Null when none of the first candidates is, or when
   * the `expansions` budget ran out first (`outcome.exhausted`): the caller then keeps the first candidate, not marked reachable.
   */
  public static findReachableObjective(engine: PathEngine, expansions: number = Infinity, outcome?: { exhausted: boolean }): GridPoint | null {
    // One budget of search steps is shared by every try, so a crowded level cannot cost the page more than that in all.
    const budget: ExpansionBudget = { left: expansions };
    let tries = 0;
    if (outcome) outcome.exhausted = false;
    for (const candidate of Pathfinder.objectiveCandidates(engine)) {
      if (tries++ >= MAX_OBJECTIVE_PATH_TRIES) break;
      if (Pathfinder.findPath(engine, candidate.x, candidate.y, budget).moves.length > 0) return candidate;
      if (budget.left <= 0) {
        if (outcome) outcome.exhausted = true;
        break;
      }
    }
    return null;
  }

  /** Every objective the search finds, best first: each kind in priority order, each kind in search order, no cell twice. */
  private static objectiveCandidates(engine: PathEngine): GridPoint[] {
    const player = engine.getPlayer();
    const terrain = engine.getTerrain();
    const items = engine.getItems();
    const height = terrain.length;
    const width = terrain[0]?.length || 0;

    if (player.x < 0 || player.x >= width || player.y < 0 || player.y >= height) {
      return [];
    }

    const objectiveLevel = engine.getLevel();
    const objectiveEdgeMask = engine.getEdgeMask?.() ?? cellEdgeMask(objectiveLevel);
    const visited = Array.from({ length: height }, () => new Array<boolean>(width).fill(false));
    const queue: GridPoint[] = [{ x: player.x, y: player.y }];
    visited[player.y][player.x] = true;

    const exitCandidates: GridPoint[] = [];
    const keyOrBootCandidates: GridPoint[] = [];
    const unlockableDoorCandidates: GridPoint[] = [];
    const buttonCandidates: GridPoint[] = [];
    const chipCandidates: GridPoint[] = [];
    const targetCandidates: GridPoint[] = [];

    // In a level won by covering targets, the objective is a target no block holds yet.
    const coversTargets = engine.getLevel().winRule === 'targets';
    const blockCells = new Set<string>();
    if (coversTargets) {
      for (const e of engine.getEntities()) {
        if (e.kind === 'block') blockCells.add(`${e.x},${e.y}`);
      }
    }

    let hasClosedToggleWall = false;
    // Channels (red, blue, yellow) that still have a closed wall: a button of that channel is worth a visit.
    const closedChannelWalls = new Set<string>();
    let hasLitFlameJet = false;
    const teleporters: GridPoint[] = [];
    for (let ty = 0; ty < height; ty++) {
      for (let tx = 0; tx < width; tx++) {
        const tile = ConfigRegistry.getTile(terrain[ty][tx]);
        // A rail switch is passable in both forms but its open sides change, so it is always worth a button visit.
        if (tile.togglesTo && (!tile.passableByPlayer || tile.railSides !== undefined)) hasClosedToggleWall = true;
        if (tile.channelTogglesTo && tile.toggleChannel && !tile.passableByPlayer) closedChannelWalls.add(tile.toggleChannel);
        if (tile.flameTogglesTo && tile.hazard) hasLitFlameJet = true;
        if (tile.isTeleporter) teleporters.push({ x: tx, y: ty });
      }
    }

    for (let head = 0; head < queue.length; head++) {
      const curr = queue[head];
      const tile = ConfigRegistry.getTile(terrain[curr.y][curr.x]);
      const itemId = items[curr.y][curr.x];
      const itemDef = itemId ? ConfigRegistry.getTile(itemId) : null;

      if (
        coversTargets &&
        (curr.x !== player.x || curr.y !== player.y) &&
        terrain[curr.y][curr.x] === BLOCK_TARGET_TILE_ID &&
        !blockCells.has(`${curr.x},${curr.y}`)
      ) {
        targetCandidates.push(curr);
      }

      if (curr.x !== player.x || curr.y !== player.y) {
        if (tile.isLevelExit || (tile.requiresAllChips && engine.getChipsRemaining() === 0)) {
          exitCandidates.push(curr);
        }
        // A ward is optional gear, never the hint's next objective.
        if (itemDef && !itemDef.absorbsMonsterContact && (itemDef.collectible === 'key' || itemDef.collectible === 'boot')) {
          keyOrBootCandidates.push(curr);
        }
        const channelButton = channelOfButtonAction(tile.buttonAction);
        if (
          (tile.buttonAction === 'toggle_walls' && hasClosedToggleWall) ||
          (channelButton && closedChannelWalls.has(channelButton)) ||
          (tile.buttonAction === 'toggle_flames' && hasLitFlameJet) ||
          tile.buttonAction === 'hold_trap' ||
          tile.buttonAction === 'trigger_cloner'
        ) {
          buttonCandidates.push(curr);
        }
        if (itemDef?.collectible === 'chip') {
          chipCandidates.push(curr);
        }
      }

      if (tile.isTeleporter) {
        for (const t of teleporters) {
          if (ConfigRegistry.getTile(terrain[t.y][t.x]).teleportGroup !== tile.teleportGroup) continue;
          if (!visited[t.y][t.x]) {
            visited[t.y][t.x] = true;
            queue.push({ x: t.x, y: t.y });
          }
        }
      }

      for (const dir of ORDERED_DIRECTIONS) {
        const vec = DIRECTION_VECTORS[dir];
        const nx = curr.x + vec.dx;
        const ny = curr.y + vec.dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height || visited[ny][nx]) continue;
        if (isEdgeBlockedAt(terrain, objectiveEdgeMask, curr.x, curr.y, nx, ny, dir)) continue;

        const nextTile = ConfigRegistry.getTile(terrain[ny][nx]);

        if (nextTile.requiredKey) {
          if ((player.keys[nextTile.requiredKey] || 0) > 0) {
            // A door that hides a wall is opened for nothing: the way beyond it stays shut.
            const hiddenId = engine.getRevealedTerrain
              ? engine.getRevealedTerrain(nx, ny)
              : hiddenUnder(objectiveLevel, terrain, nx, ny);
            if (hiddenId !== undefined && !ConfigRegistry.getTile(hiddenId).passableByPlayer) continue;
            unlockableDoorCandidates.push({ x: nx, y: ny });
            visited[ny][nx] = true;
            queue.push({ x: nx, y: ny });
          }
          continue;
        }

        if (nextTile.requiresAllChips) {
          if (engine.getChipsRemaining() === 0) {
            exitCandidates.push({ x: nx, y: ny });
            visited[ny][nx] = true;
            queue.push({ x: nx, y: ny });
          }
          continue;
        }

        if (!nextTile.passableByPlayer) continue;
        if (!engine.canPlayerStepOn(nextTile, items[ny][nx])) continue;
        if (
          nextTile.hazard === 'fire' &&
          (!nextTile.protectedByItem || !player.boots.has(nextTile.protectedByItem))
        ) {
          continue;
        }

        visited[ny][nx] = true;
        queue.push({ x: nx, y: ny });
      }
    }

    const seen = new Set<string>();
    const ordered: GridPoint[] = [];
    for (const list of [targetCandidates, exitCandidates, keyOrBootCandidates, unlockableDoorCandidates, buttonCandidates, chipCandidates]) {
      for (const point of list) {
        const key = `${point.x},${point.y}`;
        if (seen.has(key)) continue;
        seen.add(key);
        ordered.push(point);
      }
    }
    return ordered;
  }
}

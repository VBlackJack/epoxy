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
 * Validator checks of the level structure: start cells, shared starts, unwired twins, link endpoints, blocks that hide
 * cells, self-feeding gate groups, the targets of a block puzzle, and the exit reachable without a socket.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { DIRECTION_VECTORS, ORDERED_DIRECTIONS } from '../config/constants';
import { BlockPuzzleSolver, requestedSearchBudget, watchSearchBudget } from './BlockPuzzleSolver';
import { HINT_TILE_ID, OPPOSITE_DIRECTION, WALL_TILE_ID, toggleWallOtherForm } from './coreConstants';
import { classicIgnoredLinks } from './DeviceRelations';
import { cellEdgeMask } from './EdgeRules';
import { isClassicCc1Level } from './epoxy/ccRules';
import { GameEngine } from './GameEngine';
import { hiddenUnder } from './Underlays';
import { CompiledLevel, Direction, GridPoint, TileDefinition, ValidationIssue } from './types';
import { isEdgeBlocked, buildBootBits, characterBars, possibleCharacters, openedTerrain, protectionOf, clearsHazard, NO_BOOTS } from './validatorReach';
import { BlockSearchMode, ValidateWorkMeter } from './validatorTypes';

/** Whether a tile is the unpowered form of a CC2 powered device (format 15): its twin teleports or transmogrifies and it does not. */
export function isUnpoweredTwin(tile: TileDefinition): boolean {
  if (tile.poweredTwin === undefined) return false;
  const twin = ConfigRegistry.getTile(tile.poweredTwin);
  return (twin.isTeleporter === true && tile.isTeleporter !== true) || (twin.transmogrifies === true && tile.transmogrifies !== true);
}

/** The cells (as `y * width + x`) a signal link ends on. */
export function wiredCells(level: CompiledLevel): Set<number> {
  const width = level.terrain[0]?.length ?? 0;
  const cells = new Set<number>();
  for (const link of level.signalLinks ?? []) cells.add(link.toY * width + link.toX);
  return cells;
}

/** Tiles that stay solid for the player whatever happens: no pusher can ever stand there. */
const PERMANENT_SOLID_TILES: ReadonlySet<string> = new Set([
  'wall',
  'blue_wall_real',
  'invisible_wall',
  'appearing_wall',
  'clone_machine'
]);

/** Warning for an unpowered twin of a CC2 powered device that no wire ends on (format 15). */
const UNWIRED_TWIN_ISSUE_KEY = 'validator.issues.unwired_off_twin.label';

/**
 * Warns when a collectible item or a hint tile lies on a cell a pushable
 * block can reach: a block covering it hides it from the player. Cheap
 * approximation: the cells each block type can reach from its starts by
 * pushes: a block moves from a cell to a neighbour only when that neighbour
 * is block-passable and the cell opposite is ground the player can stand on.
 * Other blocks and the player's route are ignored. A
 * hazard the block type refuses (mirrors and water) is never entered; water
 * the block may enter is reached but not crossed, since the block sinks there.
 */
/**
 * True for ground nobody can ever stand on: walls and fixtures. Doors, sockets, toggle walls
 * and hazards are not solid here, since a key, chips, a switch, boots or a filled pool can
 * make them standable, so a push from them is still possible.
 */
function isSolidForPusher(terrainId: string): boolean {
  return (
    PERMANENT_SOLID_TILES.has(terrainId) ||
    terrainId.startsWith('laser_emitter') ||
    terrainId.startsWith('laser_receiver')
  );
}

/**
 * The cells a block pushed from (x, y) one step in `dir` may reach: the cell
 * it enters and, when that cell is ice and the block type slides on ice,
 * every cell its slide passes over (another block in the lane could stop it
 * on any of them). The slide follows the engine: an ice corner deflects the
 * direction, the block stops on the first non-ice cell, vanishes in water or
 * slime (or in fire when the type burns), and when blocked on ice it bounces
 * back along the lane, except a block that stops at a wall (stopsAtWall, the CC3D blocks), which stays where it
 * was blocked. Other blocks, the player and the exact slide timing
 * are ignored, so the result over-approximates. Known limits: force floors
 * after the ice are not followed, and terrain changed during play (melted or
 * filled cells) is not modelled here. Without ice it is just the entered cell.
 */
function blockLandings(level: CompiledLevel, type: string, x: number, y: number, dir: Direction): GridPoint[] {
  const vec = DIRECTION_VECTORS[dir];
  const entered = { x: x + vec.dx, y: y + vec.dy };
  const def = ConfigRegistry.getEntityDef(type);
  const refused = def?.refusesHazards ?? [];
  const enterTile = ConfigRegistry.getTile(level.terrain[entered.y][entered.x]);
  if (enterTile.slideType !== 'ice' || !def?.slidesOnIce) return [entered];

  const height = level.terrain.length;
  const width = level.terrain[0]?.length ?? 0;
  const edgeMask = cellEdgeMask(level);
  const canEnter = (fx: number, fy: number, d: Direction): GridPoint | null => {
    const v = DIRECTION_VECTORS[d];
    const tx = fx + v.dx;
    const ty = fy + v.dy;
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return null;
    const dest = ConfigRegistry.getTile(level.terrain[ty][tx]);
    // A fish gate is read as open to a block (an over-approximation: it opens once the chips are in).
    if (dest.passableByBlock !== true && dest.fishGate !== true && def?.slidesOverTiles?.includes(dest.id) !== true) return null;
    if (dest.barsBlocks?.includes(type) === true) return null;
    if (dest.hazard && refused.includes(dest.hazard)) return null;
    if (isEdgeBlocked(level.terrain, edgeMask, fx, fy, tx, ty, d)) return null;
    return { x: tx, y: ty };
  };

  const landings: GridPoint[] = [];
  const visited = new Set<string>();
  let cur = entered;
  let heading: Direction = enterTile.deflectionMap?.[dir] ?? dir;
  for (;;) {
    landings.push(cur);
    const tile = ConfigRegistry.getTile(level.terrain[cur.y][cur.x]);
    // A block that sank or dissolved rests nowhere further on; fire only destroys the types that burn.
    if ((tile.hazard === 'water' || tile.hazard === 'slime') && !clearsHazard(tile, type)) break;
    if (tile.hazard === 'fire' && def?.destroyedByFire) break;
    if (tile.slideType !== 'ice') break;
    const key = `${cur.x},${cur.y},${heading}`;
    if (visited.has(key)) break;
    visited.add(key);
    const next = canEnter(cur.x, cur.y, heading);
    if (next) {
      cur = next;
      const nextTile = ConfigRegistry.getTile(level.terrain[cur.y][cur.x]);
      if (nextTile.slideType === 'ice') heading = nextTile.deflectionMap?.[heading] ?? heading;
      continue;
    }
    if (def?.stopsAtWall === true) break;
    const bounce = tile.cc3dCornerBounce === true ? OPPOSITE_DIRECTION[heading] : tile.deflectionMap?.[OPPOSITE_DIRECTION[heading]] ?? OPPOSITE_DIRECTION[heading];
    const back = canEnter(cur.x, cur.y, bounce);
    if (!back) break;
    cur = back;
    heading = bounce;
    const backTile = ConfigRegistry.getTile(level.terrain[cur.y][cur.x]);
    if (backTile.slideType === 'ice') heading = backTile.deflectionMap?.[heading] ?? heading;
  }
  return landings;
}

export function checkHiddenByBlocks(level: CompiledLevel, issues: ValidationIssue[]): void {
  const height = level.terrain.length;
  const width = level.terrain[0]?.length ?? 0;
  const edgeMask = cellEdgeMask(level);
  const starts = new Map<string, GridPoint[]>();
  for (const e of level.entities) {
    if (ConfigRegistry.getEntityDef(e.type)?.kind !== 'block') continue;
    if (e.x < 0 || e.y < 0 || e.x >= width || e.y >= height) continue;
    starts.set(e.type, [...(starts.get(e.type) ?? []), { x: e.x, y: e.y }]);
  }
  const reached = new Uint8Array(width * height);
  for (const [type, origins] of starts) {
    const refused = ConfigRegistry.getEntityDef(type)?.refusesHazards ?? [];
    const seen = new Uint8Array(width * height);
    const queue: GridPoint[] = [];
    for (const o of origins) {
      seen[o.y * width + o.x] = 1;
      queue.push(o);
    }
    for (let head = 0; head < queue.length; head++) {
      const { x, y } = queue[head];
      const here = ConfigRegistry.getTile(level.terrain[y][x]);
      // A block that sank, dissolved or burned is gone: nothing is pushed on from there.
      if ((here.hazard === 'water' || here.hazard === 'slime') && !clearsHazard(here, type)) continue;
      if (here.hazard === 'fire' && ConfigRegistry.getEntityDef(type)?.destroyedByFire) continue;
      for (const dir of ORDERED_DIRECTIONS) {
        const vec = DIRECTION_VECTORS[dir];
        const nx = x + vec.dx;
        const ny = y + vec.dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const dest = ConfigRegistry.getTile(level.terrain[ny][nx]);
        // A fish gate is read as open to a block (an over-approximation: it opens once the chips are in).
        if (dest.passableByBlock !== true && dest.fishGate !== true) continue;
        if (dest.hazard && refused.includes(dest.hazard)) continue;
        if (isEdgeBlocked(level.terrain, edgeMask, x, y, nx, ny, dir)) continue;
        // The player must be able to stand on the cell behind the block to push it this way.
        const px = x - vec.dx;
        const py = y - vec.dy;
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        if (isSolidForPusher(level.terrain[py][px])) continue;
        for (const cell of blockLandings(level, type, x, y, dir)) {
          if (seen[cell.y * width + cell.x]) continue;
          seen[cell.y * width + cell.x] = 1;
          queue.push(cell);
        }
      }
    }
    for (let i = 0; i < seen.length; i++) if (seen[i]) reached[i] = 1;
  }
  let hidden = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!reached[y * width + x]) continue;
      const item = level.items[y][x];
      const collectible = item !== null && ConfigRegistry.getTile(item).collectible !== undefined;
      if (collectible || level.terrain[y][x] === HINT_TILE_ID) hidden++;
    }
  }
  if (hidden > 0) {
    issues.push({ severity: 'warning', i18nKey: 'validator.issues.hidden_by_block.label', params: { count: hidden } });
  }
}

/** Warns when the player starts inside a wall or on a cell that holds an entity. */
export function checkStartCell(level: CompiledLevel, issues: ValidationIssue[]): void {
  const { x, y } = level.playerStart;
  if (level.terrain[y][x] === WALL_TILE_ID) {
    issues.push({ severity: 'warning', i18nKey: 'validator.issues.start_on_wall.label' });
  }
  if ((level.entities ?? []).some((e) => e.x === x && e.y === y)) {
    issues.push({ severity: 'warning', i18nKey: 'validator.issues.start_on_entity.label' });
  }
}

/** Warns when two players of a level with several start on the same cell. */
export function checkSharedStarts(level: CompiledLevel, issues: ValidationIssue[]): void {
  const seen = new Set<string>();
  for (const start of [level.playerStart, ...(level.extraPlayers ?? [])]) {
    const key = `${start.x},${start.y}`;
    if (seen.has(key)) {
      issues.push({ severity: 'warning', i18nKey: 'validator.issues.players_share_start.label', params: { x: start.x, y: start.y } });
      return;
    }
    seen.add(key);
  }
}

/** An unpowered twin (format 15) that no signal link ends on never switches on: it is dead floor, which is rarely meant. */
export function checkUnwiredTwins(level: CompiledLevel, issues: ValidationIssue[]): void {
  const wired = wiredCells(level);
  const width = level.terrain[0]?.length ?? 0;
  for (let y = 0; y < level.terrain.length; y++) {
    for (let x = 0; x < width; x++) {
      if (wired.has(y * width + x)) continue;
      if (!isUnpoweredTwin(ConfigRegistry.getTile(level.terrain[y][x]))) continue;
      issues.push({ severity: 'warning', i18nKey: UNWIRED_TWIN_ISSUE_KEY, params: { x, y } });
    }
  }
}

const LINK_IGNORED_CLASSIC_KEY = 'validator.issues.link_ignored_classic.label';

/** Warns about links whose button or target cell is no longer the tile the link needs. */
export function checkLinkEndpoints(level: CompiledLevel, issues: ValidationIssue[]): void {
  const tileAt = (x: number, y: number): TileDefinition | undefined => {
    const id = level.terrain[y]?.[x];
    return id === undefined ? undefined : ConfigRegistry.getTile(id);
  };
  for (const link of level.trapLinks ?? []) {
    if (tileAt(link.buttonX, link.buttonY)?.buttonAction !== 'hold_trap') {
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.trap_link_button.label',
        params: { x: link.buttonX, y: link.buttonY }
      });
    }
    const target = tileAt(link.trapX, link.trapY);
    if (!target?.isTrap) {
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.trap_link_target.label',
        params: { x: link.trapX, y: link.trapY }
      });
    } else if (target.sealedTrap === true) {
      // A sealed trap answers to nothing: the link does nothing.
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.trap_link_sealed.label',
        params: { x: link.trapX, y: link.trapY }
      });
    }
  }
  for (const link of level.cloneLinks ?? []) {
    if (tileAt(link.buttonX, link.buttonY)?.buttonAction !== 'trigger_cloner') {
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.clone_link_button.label',
        params: { x: link.buttonX, y: link.buttonY }
      });
    }
    if (!tileAt(link.clonerX, link.clonerY)?.isCloneMachine) {
      issues.push({
        severity: 'warning',
        i18nKey: 'validator.issues.clone_link_target.label',
        params: { x: link.clonerX, y: link.clonerY }
      });
    }
  }
  if (isClassicCc1Level(level)) checkIgnoredClassicLinks(level, issues, tileAt);
}

/**
 * On a classic CC1 level a button works only its first valid link: tells which later links the game ignores. A link whose
 * own target is invalid or sealed is already reported by checkLinkEndpoints, so only links to a good target get this note.
 */
function checkIgnoredClassicLinks(
  level: CompiledLevel,
  issues: ValidationIssue[],
  tileAt: (x: number, y: number) => TileDefinition | undefined
): void {
  const ignored = classicIgnoredLinks(level);
  for (const link of level.trapLinks ?? []) {
    const target = tileAt(link.trapX, link.trapY);
    if (!ignored.trap.has(link) || target?.isTrap !== true || target.sealedTrap === true) continue;
    issues.push({
      severity: 'info',
      i18nKey: LINK_IGNORED_CLASSIC_KEY,
      params: { x: link.buttonX, y: link.buttonY, targetX: link.trapX, targetY: link.trapY }
    });
  }
  for (const link of level.cloneLinks ?? []) {
    if (!ignored.clone.has(link) || tileAt(link.clonerX, link.clonerY)?.isCloneMachine !== true) continue;
    issues.push({
      severity: 'info',
      i18nKey: LINK_IGNORED_CLASSIC_KEY,
      params: { x: link.buttonX, y: link.buttonY, targetX: link.clonerX, targetY: link.clonerY }
    });
  }
}

/**
 * Groups with a laser gate standing on a beam while that beam lights a
 * receiver that drives gates (of its own group or another): closed, the gate
 * cuts a beam that opens gates, so it can hold itself shut or swap state with
 * another gate forever. The beams are traced from the level as laid out,
 * every gate taken as open.
 */
export function findSelfFeedingGateGroups(level: CompiledLevel): string[] {
  const openedLevel: CompiledLevel = {
    ...level,
    terrain: level.terrain.map((row) =>
      row.map((id) => {
        const tile = ConfigRegistry.getTile(id);
        return tile.laserGateGroup !== undefined && !tile.laserGateOpen && tile.laserGateTogglesTo
          ? tile.laserGateTogglesTo
          : id;
      })
    )
  };
  const engine = new GameEngine();
  engine.loadLevel(openedLevel);
  const terrain = engine.getTerrain();
  const gateGroups = new Set<string>();
  for (const row of terrain) {
    for (const id of row) {
      const group = ConfigRegistry.getTile(id).laserGateGroup;
      if (group !== undefined) gateGroups.add(group);
    }
  }
  const litDrivesGates = engine.getLitReceivers().some(({ x, y }) => {
    const group = ConfigRegistry.getTile(terrain[y][x]).laserReceiverGroup;
    return group !== undefined && gateGroups.has(group);
  });
  if (!litDrivesGates) return [];
  const flagged = new Set<string>();
  // Emitter beams only: a turret beam lights no receiver, so a gate on its path feeds nothing.
  for (const { x, y } of engine.getEmitterBeamCells()) {
    const group = ConfigRegistry.getTile(terrain[y][x]).laserGateGroup;
    if (group !== undefined) flagged.add(group);
  }
  return [...flagged].sort();
}

/**
 * Rules of a level won by covering block targets: at least one target, at
 * least as many blocks as targets, and, when the exact block search can
 * prove it on a fully modelled level, a way to cover them all. An inconclusive search is silent.
 */
export function checkTargets(
  level: CompiledLevel,
  targetCount: number,
  issues: ValidationIssue[],
  blockSearch: BlockSearchMode,
  meter?: ValidateWorkMeter
): void {
  if (targetCount === 0) {
    issues.push({ severity: 'error', i18nKey: 'validator.issues.no_targets.label' });
    return;
  }
  const blockTypes = new Set(
    Object.values(ConfigRegistry.getMonsters().entities)
      .filter((def) => def.kind === 'block')
      .map((def) => def.id)
  );
  const blocks = level.entities.filter((e) => blockTypes.has(e.type)).length;
  const hasCloner = level.cloneLinks.some((link) => blockTypes.has(link.templateType));
  if (blocks < targetCount && !hasCloner) {
    issues.push({
      severity: 'error',
      i18nKey: 'validator.issues.fewer_blocks_than_targets.label',
      params: { blocks, targets: targetCount }
    });
    return;
  }
  const start = level.playerStart;
  const startInGrid =
    Number.isInteger(start.x) &&
    Number.isInteger(start.y) &&
    start.y >= 0 &&
    start.y < level.terrain.length &&
    start.x >= 0 &&
    start.x < (level.terrain[0]?.length ?? 0);
  if (!startInGrid) return;
  // The block search plays the Epoxy rules; a Lynx or CC3D level is not played by them.
  switch (level.ruleset) {
    case 'lynx':
    case 'cc3d':
      return;
    case 'epoxy':
    case undefined:
      break;
    default: {
      const unreachable: never = level.ruleset;
      throw new Error(`Unknown ruleset: ${String(unreachable)}`);
    }
  }
  const engine = new GameEngine();
  engine.loadLevel(level);
  // Only a proof from the exact model counts: verdict() skips what it does not model and big maps.
  const budget = blockSearch === 'exhaustive' ? requestedSearchBudget() : watchSearchBudget();
  const work = meter ? { nodes: 0 } : undefined;
  const verdict = BlockPuzzleSolver.verdict(engine, budget, work);
  if (meter && work) meter.blockNodes += work.nodes;
  if (verdict.kind === 'unsolvable') {
    issues.push({ severity: 'warning', i18nKey: 'validator.issues.targets_unsolvable.label' });
  }
}

/** Whether the level holds anything that could remove a bomb: blocks, monsters, a green bomb, or a blasting or shooting device. */
function bombsMayBeRemoved(level: CompiledLevel, blocksExist: boolean): boolean {
  if (blocksExist || level.entities.length > 0 || (level.cloneLinks ?? []).length > 0) return true;
  const removes = (id: string | null | undefined): boolean => {
    if (id === null || id === undefined) return false;
    const tile = ConfigRegistry.getTile(id);
    return (
      tile.itemTogglesTo !== undefined ||
      tile.collectible === 'charge' ||
      tile.collectible === 'stone' ||
      tile.shotLauncher !== undefined ||
      tile.buttonAction === 'swap_chips_bombs'
    );
  };
  return (
    level.items.some((row) => row.some(removes)) ||
    level.terrain.some((row) => row.some(removes)) ||
    (level.underlays ?? []).some((u) => removes(u.terrain))
  );
}

/**
 * Whether the exit can be reached without passing a socket. Thin walls bind
 * exactly as in the engine, and a key door is crossed only with a key of its
 * colour picked up on the way,
 * so a key kept behind the socket opens nothing here. A consumed key is
 * treated as reusable once one is held: this over-approximates, so a rare false
 * bypass is possible but a real one is never missed.
 * Hazards bind too: water, fire and slime stop the walk unless the boots picked up on the way protect.
 * A level with a block (or a cloner of blocks) keeps them walkable, since a block can fill the hazard,
 * which preserves the never-miss contract. Teleporters are not followed (a known gap).
 * A bomb item kills, so it bars the walk unless something in the level could remove it (see bombsMayBeRemoved).
 * Boot thieves are not modelled (over-approximation: a bypass may be reported that a thief would block).
 */
export function canReachExitWithoutSocket(level: CompiledLevel): boolean {
  const height = level.terrain.length;
  const width = level.terrain[0]?.length || 0;
  const edgeMask = cellEdgeMask(level);
  const { x: sx, y: sy } = level.playerStart;
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) {
    return false;
  }
  const terrain = level.terrain.map((row) => [...row]);
  const picked = new Set<string>();
  const ownedKeys: Record<string, number> = {};
  const characters = possibleCharacters(level);
  const bootBits = buildBootBits(characters);
  let boots = NO_BOOTS;
  const blockTypes = new Set(
    Object.values(ConfigRegistry.getMonsters().entities)
      .filter((def) => def.kind === 'block')
      .map((def) => def.id)
  );
  const blocksExist =
    level.entities.some((e) => blockTypes.has(e.type)) ||
    (level.cloneLinks ?? []).some((link) => blockTypes.has(link.templateType));
  const bombsBar = !bombsMayBeRemoved(level, blocksExist);
  let changed = true;

  while (changed) {
    changed = false;
    const visited = Array.from({ length: height }, () => new Array<boolean>(width).fill(false));
    const queue: GridPoint[] = [{ x: sx, y: sy }];
    visited[sy][sx] = true;

    for (let head = 0; head < queue.length; head++) {
      const curr = queue[head];
      const currTile = ConfigRegistry.getTile(terrain[curr.y][curr.x]);
      if (currTile.isLevelExit) {
        return true;
      }
      const cellKey = `${curr.x},${curr.y}`;
      const item = level.items[curr.y]?.[curr.x];
      if (item && !picked.has(cellKey)) {
        const collectible = ConfigRegistry.getTile(item).collectible;
        if (collectible === 'key') {
          picked.add(cellKey);
          ownedKeys[item] = (ownedKeys[item] || 0) + 1;
          changed = true;
        } else if (collectible === 'boot') {
          picked.add(cellKey);
          const bit = bootBits.get(item) ?? NO_BOOTS;
          // A boot grows the mask for the whole walk (optimistic); the next pass crosses what it protects.
          if ((boots & bit) !== bit) {
            boots |= bit;
            changed = true;
          }
        }
      }
      for (const dir of ORDERED_DIRECTIONS) {
        const vec = DIRECTION_VECTORS[dir];
        const nx = curr.x + vec.dx;
        const ny = curr.y + vec.dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height || visited[ny][nx]) continue;
        if (isEdgeBlocked(terrain, edgeMask, curr.x, curr.y, nx, ny, dir)) continue;
        let nextTile = ConfigRegistry.getTile(terrain[ny][nx]);
        if (nextTile.requiresAllChips) continue;
        if (nextTile.revealsToOnTouch && nextTile.revealsToOnTouch !== terrain[ny][nx]) {
          terrain[ny][nx] = nextTile.revealsToOnTouch;
          nextTile = ConfigRegistry.getTile(terrain[ny][nx]);
          changed = true;
        }
        if (nextTile.transformsToOnStep) {
          const hidden = hiddenUnder(level, terrain, nx, ny);
          if (hidden !== undefined) {
            terrain[ny][nx] = hidden;
            nextTile = ConfigRegistry.getTile(hidden);
            changed = true;
          }
        }
        if (nextTile.requiredKey) {
          if ((ownedKeys[nextTile.requiredKey] || 0) <= 0) continue;
          terrain[ny][nx] = openedTerrain(level, terrain, nx, ny, nextTile);
          changed = true;
          // What the door hid may be a wall: the key is spent and the way stays shut.
          if (!ConfigRegistry.getTile(terrain[ny][nx]).passableByPlayer) continue;
        } else if (!nextTile.passableByPlayer) {
          continue;
        }
        if (characterBars(ConfigRegistry.getTile(terrain[ny][nx]), characters, boots, bootBits)) continue;
        const tileHere = ConfigRegistry.getTile(terrain[ny][nx]);
        // A jet the player can switch off (its other form is walkable) is no barrier: a bypass through it is real.
        const switchable = toggleWallOtherForm(tileHere);
        const switchedOff = switchable !== undefined && ConfigRegistry.getTile(switchable).passableByPlayer;
        if (tileHere.hazard && !blocksExist && !switchedOff) {
          const needed = protectionOf(tileHere);
          const wanted = needed === undefined ? [] : typeof needed === 'string' ? [needed] : needed;
          const covered = wanted.length > 0 && wanted.every((id) => {
            const bit = bootBits.get(id);
            return bit !== undefined && (boots & bit) !== 0;
          });
          if (!covered) continue;
        }
        const itemThere = level.items[ny]?.[nx];
        if (bombsBar && itemThere && ConfigRegistry.getTile(itemThere).hazard === 'bomb') continue;
        visited[ny][nx] = true;
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return false;
}

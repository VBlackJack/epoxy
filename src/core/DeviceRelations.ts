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

import { compareCodeUnits } from './compareCodeUnits';
import { ConfigRegistry } from '../config/ConfigRegistry';
import { CloneLink, CompiledLevel, TileDefinition, TrapLink } from './types';
import { BOMB_ITEM_ID, CHIP_ITEM_ID, GRAY_BUTTON_RADIUS, STEER_MONSTERS_ACTION, channelOfButtonAction } from './coreConstants';
import { firstValidLinksOf, isClassicCc1Level, usesCcRules } from './epoxy/ccRules';
import { canonicalSignalPort } from './signalPorts';
import { underlayAt, underlayMap } from './Underlays';

/**
 * What a cell of an Epoxy level does in a mechanism, and what it is wired to. Pure, read-only, no i18n:
 * the editor names the roles. Lynx and CC3D levels have no devices here (CC3D keeps its own links).
 *
 * Facets of a cell: its visible top terrain, the terrain hidden under a removable top (level.underlays) and
 * the entities standing on it. The role is the first facet that is a device (top, then hidden, then
 * entity); the relations are the union of every facet. Underlays are only kept under removable tops (key
 * doors, sockets, tiles that turn to something else under a step, see Underlays.ts), so a hidden device
 * never sits under a device top: a hidden device is wired as soon as its top is a plain removable one.
 */

/** Stable role ids of the devices; the editor maps them to names. */
export type DeviceRole =
  | 'trap_button' // brown button
  | 'trap'
  | 'clone_button' // red button
  | 'clone_machine'
  | 'shot_trigger'
  | 'shot_launcher'
  | 'pressure_plate'
  | 'hold_door'
  | 'toggle_button' // green and colour toggle buttons
  | 'toggle_wall'
  | 'teleporter'
  | 'tank_button' // blue button
  | 'tank' // an entity reversed by the blue button
  | 'flame_button' // orange button
  | 'flame_jet'
  | 'swap_button' // gray button: swaps chips and bombs around it
  | 'puppet_control'
  | 'puppet' // an entity steered by the puppet control
  | 'laser_emitter' // fires a beam, wired to nothing (the beam is geometry)
  | 'laser_receiver'
  | 'laser_gate'
  | 'signal_source' // a held signal plate
  | 'signal_gate'; // a signal logic gate or latch

/**
 * How two cells are related:
 * - 'link': an explicit link of the level (trapLinks, cloneLinks, launcherLinks, signalLinks);
 * - 'colour': same colour or group (plate and hold door, toggle button and wall of a channel, laser receiver
 *   and gate of a group, teleporters of a group); `channel` holds the colour or group id (absent for the
 *   ungrouped teleporters). Teleporters list the whole group, in both directions;
 * - 'level': a level-wide action or an engine fallback, see collectEdges.
 */
export type RelationKind = 'link' | 'colour' | 'level';

/**
 * The mechanism a relation belongs to, so the editor can tell channels apart (a red teleport group is not
 * the red toggle channel): brown button and trap, red button and clone machine, shot trigger and launcher,
 * plate and hold door, toggle button and wall, teleporter group, laser receiver and gate, blue button and
 * tank, orange button and flame jet, gray button and the chips and bombs it swaps, puppet control and puppet.
 */
export type RelationSystem =
  | 'trap'
  | 'clone'
  | 'shot'
  | 'signal'
  | 'plate'
  | 'toggle'
  | 'teleport'
  | 'laser'
  | 'tank'
  | 'flame'
  | 'swap'
  | 'puppet';

export interface Relation {
  x: number;
  y: number;
  kind: RelationKind;
  system: RelationSystem;
  channel?: string;
  /** Present (true) only on the 'level' edges of the fallbacks: from any brown button (linked or not) to an unlinked trap, and from an unlinked red button to every machine with a template. */
  fallback?: true;
  /** Signal links only: the canonical port text of the wire (see canonicalSignalPort), present only when it names a port other than the first. */
  port?: string;
  /** Present (true) only on a trap or clone link that the game ignores on a classic CC1 level (a button works only its first valid link). */
  ignored?: true;
}

/** Which facet of a cell gave its device role: the visible top, the terrain hidden under it, or an entity. */
export interface DeviceFacet {
  source: 'top' | 'hidden' | 'entity';
  /** The tile id for 'top' and 'hidden', the entity type for 'entity'. */
  id: string;
}

/**
 * The fields of a level the device queries read. The editor passes its document as is: it is a new object per
 * edit and never mutated (the memo is keyed on the object), and a DeviceLevel satisfies it.
 */
export type DeviceLevel = Pick<
  CompiledLevel,
  'ruleset' | 'terrain' | 'items' | 'entities' | 'underlays' | 'trapLinks' | 'cloneLinks' | 'launcherLinks' | 'signalLinks' | 'rulesFlavor' | 'cc2'
>;

export interface DeviceRelations {
  role: DeviceRole | null;
  facet: DeviceFacet | null;
  controls: Relation[];
  controlledBy: Relation[];
}

/** Channel of the plain toggle button and walls (the walls that declare no colour). */
const GREEN_CHANNEL = 'green';
/** Channel recorded on the chips and bombs a gray button swaps (the radius is GRAY_BUTTON_RADIUS). */
const SWAP_RADIUS_CHANNEL = 'swap_radius';
/** Teleport group of the teleporters that declare none. */
const UNGROUPED_TELEPORT_GROUP = '';

/** Button action to role. */
const ROLE_OF_BUTTON_ACTION: Record<string, DeviceRole> = {
  toggle_walls: 'toggle_button',
  toggle_walls_red: 'toggle_button',
  toggle_walls_blue: 'toggle_button',
  toggle_walls_yellow: 'toggle_button',
  reverse_tanks: 'tank_button',
  hold_trap: 'trap_button',
  trigger_cloner: 'clone_button',
  toggle_flames: 'flame_button',
  swap_chips_bombs: 'swap_button',
  steer_monsters: 'puppet_control',
  fire_launchers: 'shot_trigger'
};

interface Cell {
  x: number;
  y: number;
}

interface Edge {
  from: Cell;
  to: Cell;
  kind: RelationKind;
  system: RelationSystem;
  channel?: string;
  fallback?: true;
  port?: string;
  ignored?: true;
}

interface TileAt extends Cell {
  tile: TileDefinition;
  id: string;
  source: 'top' | 'hidden';
}

interface EntityFacet extends Cell {
  type: string;
  role: DeviceRole | null;
}

/** Per-level memo: the edges, their per-cell index and the entity facets by cell. */
interface LevelIndex {
  outgoing: Map<string, Edge[]>;
  incoming: Map<string, Edge[]>;
  entitiesByCell: Map<string, EntityFacet[]>;
  ignored: ClassicIgnoredLinks;
}

/** The trap and clone links the game ignores on a classic CC1 level. */
export interface ClassicIgnoredLinks {
  trap: ReadonlySet<TrapLink>;
  clone: ReadonlySet<CloneLink>;
}

const NO_IGNORED_LINKS: ClassicIgnoredLinks = { trap: new Set<TrapLink>(), clone: new Set<CloneLink>() };

function isEpoxy(level: DeviceLevel): boolean {
  return level.ruleset !== 'lynx' && level.ruleset !== 'cc3d';
}

function inBounds(level: DeviceLevel, x: number, y: number): boolean {
  return (
    Number.isInteger(x) && Number.isInteger(y) && y >= 0 && y < level.terrain.length && x >= 0 && x < (level.terrain[y]?.length ?? 0)
  );
}

/** The terrain tiles of a cell: the visible top first, then the one hidden under it, if any. */
function tilesAt(level: DeviceLevel, x: number, y: number): Array<{ tile: TileDefinition; id: string; source: 'top' | 'hidden' }> {
  const topId = level.terrain[y][x];
  const tiles: Array<{ tile: TileDefinition; id: string; source: 'top' | 'hidden' }> = [
    { tile: ConfigRegistry.getTile(topId), id: topId, source: 'top' }
  ];
  const width = level.terrain[0]?.length ?? 0;
  const hidden = underlayAt(underlayMap(level), width, x, y);
  if (hidden !== undefined) tiles.push({ tile: ConfigRegistry.getTile(hidden), id: hidden, source: 'hidden' });
  return tiles;
}

function roleOfTile(tile: TileDefinition): DeviceRole | null {
  if (tile.buttonAction !== undefined) return ROLE_OF_BUTTON_ACTION[tile.buttonAction] ?? null;
  if (tile.isTrap) return 'trap';
  if (tile.isCloneMachine) return 'clone_machine';
  if (tile.shotLauncher !== undefined) return 'shot_launcher';
  // A relay pad is a teleporter of the group "relay" in either form: dark, it only waits for its signal.
  if (tile.isTeleporter || tile.relayPad !== undefined) return 'teleporter';
  if (tile.laserEmitter !== undefined) return 'laser_emitter';
  if (tile.laserReceiverGroup !== undefined) return 'laser_receiver';
  if (tile.laserGateGroup !== undefined) return 'laser_gate';
  if (tile.signalSource !== undefined) return 'signal_source';
  if (tile.signalGate !== undefined) return 'signal_gate';
  if (tile.plateColor !== undefined) return 'pressure_plate';
  if (tile.holdDoorColor !== undefined) return 'hold_door';
  if (tile.togglesTo !== undefined || tile.channelTogglesTo !== undefined) return 'toggle_wall';
  if (tile.flameTogglesTo !== undefined) return 'flame_jet';
  return null;
}

function roleOfEntity(type: string): DeviceRole | null {
  const def = ConfigRegistry.getEntityDef(type);
  if (def?.reversedByButton) return 'tank';
  // As the engine does (epoxySteering.ts): only a monster is steered.
  if (def?.kind === 'monster' && def.steeredBy === STEER_MONSTERS_ACTION) return 'puppet';
  return null;
}

/**
 * The links the frozen Lynx engine never works on a classic CC1 level: per button only the first link whose target is
 * in the map and whose top tile is a trap (or a clone machine) counts, the others are ignored (see firstValidLinksOf).
 * Computed over the full link list, so a link to a sealed trap still uses the button's slot. Empty when the level is
 * not an Epoxy classic CC1 level.
 */
function computeIgnoredLinks(level: DeviceLevel): ClassicIgnoredLinks {
  if (!isEpoxy(level) || !isClassicCc1Level(level)) return NO_IGNORED_LINKS;
  const topTile = (x: number, y: number): TileDefinition | undefined => (inBounds(level, x, y) ? ConfigRegistry.getTile(level.terrain[y][x]) : undefined);
  const trapLinks = level.trapLinks ?? [];
  const cloneLinks = level.cloneLinks ?? [];
  const keptTraps = new Set(firstValidLinksOf(trapLinks, (l) => ({ x: l.trapX, y: l.trapY }), topTile, (tile) => tile.isTrap === true));
  const keptClones = new Set(firstValidLinksOf(cloneLinks, (l) => ({ x: l.clonerX, y: l.clonerY }), topTile, (tile) => tile.isCloneMachine === true));
  return {
    trap: new Set(trapLinks.filter((l) => !keptTraps.has(l))),
    clone: new Set(cloneLinks.filter((l) => !keptClones.has(l)))
  };
}

/**
 * The trap and clone links the game ignores on a classic CC1 level (empty sets on any other level). Memoised with the
 * level index, so the sets are stable per level object.
 */
export function classicIgnoredLinks(level: DeviceLevel): ClassicIgnoredLinks {
  return levelIndex(level).ignored;
}

/**
 * The target a classic CC1 button's next link takes over after an edit: the target of the first link from that button
 * in `after` that the game works and that it ignored in `before`. Null when no link changed from ignored to working
 * (every link of the button was already working or ignored the same way, or the level is not a classic CC1 level).
 */
export function classicTakeover(before: DeviceLevel, after: DeviceLevel, system: 'trap' | 'clone', button: { x: number; y: number }): { x: number; y: number } | null {
  const targetsOf = (level: DeviceLevel): Array<{ buttonX: number; buttonY: number; x: number; y: number; ignored: boolean }> => {
    const ignored = classicIgnoredLinks(level)[system];
    const links = system === 'trap'
      ? (level.trapLinks ?? []).map((l) => ({ link: l, buttonX: l.buttonX, buttonY: l.buttonY, x: l.trapX, y: l.trapY }))
      : (level.cloneLinks ?? []).map((l) => ({ link: l, buttonX: l.buttonX, buttonY: l.buttonY, x: l.clonerX, y: l.clonerY }));
    return links.map((l) => ({ buttonX: l.buttonX, buttonY: l.buttonY, x: l.x, y: l.y, ignored: (ignored as Set<unknown>).has(l.link) }));
  };
  const wasIgnored = targetsOf(before).filter((l) => l.ignored && l.buttonX === button.x && l.buttonY === button.y);
  const next = targetsOf(after).find((l) => l.buttonX === button.x && l.buttonY === button.y && !l.ignored);
  if (next === undefined) return null;
  return wasIgnored.some((l) => l.x === next.x && l.y === next.y) ? { x: next.x, y: next.y } : null;
}

function entityFacets(level: DeviceLevel): EntityFacet[] {
  return (level.entities ?? []).map((e) => ({ x: e.x, y: e.y, type: e.type, role: roleOfEntity(e.type) }));
}

/** Channel a wall answers to: the plain toggle walls are green; colour walls use their own channel. */
function wallChannel(tile: TileDefinition): string | undefined {
  if (tile.togglesTo !== undefined) return GREEN_CHANNEL;
  if (tile.channelTogglesTo !== undefined && tile.toggleChannel !== undefined) return tile.toggleChannel;
  return undefined;
}

/** Channel a toggle button works: the plain button is green, a colour button its own colour. */
function buttonChannel(tile: TileDefinition): string | undefined {
  if (tile.buttonAction === 'toggle_walls') return GREEN_CHANNEL;
  return channelOfButtonAction(tile.buttonAction);
}

/**
 * Every wiring of the level as directed edges, in the engine's terms. Level-wide rules ('level' kind):
 * - brown button: controls every trap that no trapLink names (the engine opens an unlinked trap while any
 *   brown button is held); a trap that a link names answers to its linked buttons only. Not on a level that
 *   uses the classic CC rules (CC1 and CC2 imports): an unlinked trap stays shut, so no fallback edge;
 * - red button with no cloneLink of its own: fires every clone machine that has an entity template on it. Not
 *   on a classic CC1 import: an unlinked red button fires nothing there (a CC2 import keeps it);
 * - blue button reverses every tank, puppet control steers every puppet, orange button toggles every flame
 *   jet; the targets are the entity cells or the jet cells;
 * - gray button swaps the chips and bombs in the square of radius GRAY_BUTTON_RADIUS around it: each such
 *   item cell is a target, tagged with the channel 'swap_radius'. The engine swaps the item on the button's
 *   own cell too, so that cell is listed in the button's controls and controlledBy (the one self relation);
 * - a shot trigger with no launcherLink fires nothing.
 *
 * The edge list is memoised per level object: a level is treated as immutable (the editor builds a new
 * object on every edit), so repeated calls on the same object are cheap.
 */
const indexCache = new WeakMap<DeviceLevel, LevelIndex>();

let indexBuilds = 0;
/** Test-only: how many per-level indexes were built so far (lets a test assert the memo without timing). */
export function __deviceIndexBuildCountForTests(): number {
  return indexBuilds;
}

/** A collision-free cell key, valid on ragged grids (no dependence on a row width). */
function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

function pushTo<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * The edges, indexed by cell (outgoing and incoming) with the entity facets by cell, memoised on the level
 * object so a query is O(degree) after the first call. Contract: the level object is never mutated after its
 * first query; the editor builds a new document per edit.
 */
function levelIndex(level: DeviceLevel): LevelIndex {
  const cached = indexCache.get(level);
  if (cached) return cached;
  indexBuilds++;
  const outgoing = new Map<string, Edge[]>();
  const incoming = new Map<string, Edge[]>();
  const ignored = computeIgnoredLinks(level);
  for (const e of buildEdges(level, ignored)) {
    pushTo(outgoing, cellKey(e.from.x, e.from.y), e);
    pushTo(incoming, cellKey(e.to.x, e.to.y), e);
  }
  const entitiesByCell = new Map<string, EntityFacet[]>();
  // An entity outside the grid (an editor document can hold one) belongs to no cell.
  for (const f of entityFacets(level)) if (inBounds(level, f.x, f.y)) pushTo(entitiesByCell, cellKey(f.x, f.y), f);
  const index: LevelIndex = { outgoing, incoming, entitiesByCell, ignored };
  indexCache.set(level, index);
  return index;
}

function buildEdges(level: DeviceLevel, ignoredLinks: ClassicIgnoredLinks): Edge[] {
  const edges: Edge[] = [];
  const add = (from: Cell, to: Cell, kind: RelationKind, system: RelationSystem, channel?: string, fallback?: true, port?: string, ignored?: true): void => {
    if (from.x === to.x && from.y === to.y && system !== 'swap') return;
    edges.push({
      from: { x: from.x, y: from.y },
      to: { x: to.x, y: to.y },
      kind,
      system,
      ...(channel !== undefined ? { channel } : {}),
      ...(fallback ? { fallback } : {}),
      ...(port !== undefined ? { port } : {}),
      ...(ignored ? { ignored } : {})
    });
  };

  const trapLinks = level.trapLinks ?? [];
  const cloneLinks = level.cloneLinks ?? [];
  const launcherLinks = level.launcherLinks ?? [];
  for (const l of trapLinks) {
    // A link that ends on a sealed trap does nothing, so it draws no relation.
    const endsOnSealed = inBounds(level, l.trapX, l.trapY) && tilesAt(level, l.trapX, l.trapY).some((t) => t.tile.sealedTrap === true);
    if (!endsOnSealed && inBounds(level, l.buttonX, l.buttonY) && inBounds(level, l.trapX, l.trapY)) {
      add({ x: l.buttonX, y: l.buttonY }, { x: l.trapX, y: l.trapY }, 'link', 'trap', undefined, undefined, undefined, ignoredLinks.trap.has(l) ? true : undefined);
    }
  }
  for (const l of cloneLinks) {
    if (inBounds(level, l.buttonX, l.buttonY) && inBounds(level, l.clonerX, l.clonerY)) {
      add({ x: l.buttonX, y: l.buttonY }, { x: l.clonerX, y: l.clonerY }, 'link', 'clone', undefined, undefined, undefined, ignoredLinks.clone.has(l) ? true : undefined);
    }
  }
  for (const l of launcherLinks) {
    if (inBounds(level, l.buttonX, l.buttonY) && inBounds(level, l.launcherX, l.launcherY)) {
      add({ x: l.buttonX, y: l.buttonY }, { x: l.launcherX, y: l.launcherY }, 'link', 'shot');
    }
  }

  for (const l of level.signalLinks ?? []) {
    if (inBounds(level, l.fromX, l.fromY) && inBounds(level, l.toX, l.toY)) {
      add({ x: l.fromX, y: l.fromY }, { x: l.toX, y: l.toY }, 'link', 'signal', undefined, undefined, canonicalSignalPort(l.port));
    }
  }

  const linkedTraps = new Set(trapLinks.map((l) => `${l.trapX},${l.trapY}`));
  const buttonsWithCloneLinks = new Set(cloneLinks.map((l) => `${l.buttonX},${l.buttonY}`));
  // Classic imports (CC1 and CC2) have no unlinked-trap fallback; CC1 imports have no unlinked red button fallback either.
  const classicTraps = usesCcRules(level);
  const classicClones = isClassicCc1Level(level);
  const entities = entityFacets(level);
  const entityCells = new Set(entities.map((e) => `${e.x},${e.y}`));

  const facets: TileAt[] = [];
  for (let y = 0; y < level.terrain.length; y++) {
    for (let x = 0; x < level.terrain[y].length; x++) {
      for (const t of tilesAt(level, x, y)) facets.push({ x, y, tile: t.tile, id: t.id, source: t.source });
    }
  }

  const teleportersByGroup = new Map<string, TileAt[]>();
  for (const a of facets) {
    if (!a.tile.isTeleporter && a.tile.relayPad === undefined) continue;
    const group = a.tile.teleportGroup ?? UNGROUPED_TELEPORT_GROUP;
    teleportersByGroup.set(group, [...(teleportersByGroup.get(group) ?? []), a]);
  }
  for (const [group, members] of teleportersByGroup) {
    const channel = group === UNGROUPED_TELEPORT_GROUP ? undefined : group;
    for (const a of members) for (const b of members) add(a, b, 'colour', 'teleport', channel);
  }

  for (const a of facets) {
    const action = a.tile.buttonAction;
    if (action === 'hold_trap') {
      if (classicTraps) continue;
      for (const b of facets) if (b.tile.isTrap && b.tile.sealedTrap !== true && !linkedTraps.has(`${b.x},${b.y}`)) add(a, b, 'level', 'trap', undefined, true);
    } else if (action === 'trigger_cloner' && !classicClones && !buttonsWithCloneLinks.has(`${a.x},${a.y}`)) {
      for (const b of facets) if (b.tile.isCloneMachine && entityCells.has(`${b.x},${b.y}`)) add(a, b, 'level', 'clone', undefined, true);
    } else if (action === 'reverse_tanks' || action === STEER_MONSTERS_ACTION) {
      const wanted: 'tank' | 'puppet' = action === 'reverse_tanks' ? 'tank' : 'puppet';
      for (const e of entities) if (e.role === wanted) add(a, e, 'level', wanted);
    } else if (action === 'toggle_flames') {
      for (const b of facets) if (b.tile.flameTogglesTo !== undefined) add(a, b, 'level', 'flame');
    } else if (action === 'swap_chips_bombs') {
      for (let y = a.y - GRAY_BUTTON_RADIUS; y <= a.y + GRAY_BUTTON_RADIUS; y++) {
        for (let x = a.x - GRAY_BUTTON_RADIUS; x <= a.x + GRAY_BUTTON_RADIUS; x++) {
          const item = level.items?.[y]?.[x];
          if (item === CHIP_ITEM_ID || item === BOMB_ITEM_ID) add(a, { x, y }, 'level', 'swap', SWAP_RADIUS_CHANNEL);
        }
      }
    }

    const channel = buttonChannel(a.tile);
    if (channel !== undefined) {
      for (const b of facets) if (wallChannel(b.tile) === channel) add(a, b, 'colour', 'toggle', channel);
    }
    // The green button also turns every green chip into a green bomb and back, wherever it lies.
    if (a.tile.buttonAction === 'toggle_walls') {
      level.items?.forEach((row, y) =>
        row.forEach((item, x) => {
          if (item !== null && item !== undefined && ConfigRegistry.getTile(item).itemTogglesTo !== undefined) add(a, { x, y }, 'colour', 'toggle', GREEN_CHANNEL);
        })
      );
    }
    if (a.tile.plateColor !== undefined) {
      for (const b of facets) if (b.tile.holdDoorColor === a.tile.plateColor) add(a, b, 'colour', 'plate', a.tile.plateColor);
    }
    if (a.tile.laserReceiverGroup !== undefined) {
      for (const b of facets) {
        if (b.tile.laserGateGroup === a.tile.laserReceiverGroup) add(a, b, 'colour', 'laser', a.tile.laserReceiverGroup);
      }
    }
  }
  return edges;
}

function compareRelations(a: Relation, b: Relation): number {
  return (
    a.y - b.y ||
    a.x - b.x ||
    compareCodeUnits(a.kind, b.kind) ||
    compareCodeUnits(a.system, b.system) ||
    compareCodeUnits(a.channel ?? '', b.channel ?? '') ||
    Number(a.fallback === true) - Number(b.fallback === true) ||
    Number(a.ignored === true) - Number(b.ignored === true) ||
    compareCodeUnits(a.port ?? '', b.port ?? '')
  );
}

function uniqueSorted(relations: Relation[]): Relation[] {
  const seen = new Set<string>();
  const out: Relation[] = [];
  for (const r of [...relations].sort(compareRelations)) {
    const key = `${r.x},${r.y},${r.kind},${r.system},${r.channel ?? ''},${r.fallback === true},${r.port ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

function facetOf(level: DeviceLevel, x: number, y: number): { role: DeviceRole; facet: DeviceFacet } | null {
  for (const t of tilesAt(level, x, y)) {
    const role = roleOfTile(t.tile);
    if (role !== null) return { role, facet: { source: t.source, id: t.id } };
  }
  for (const e of levelIndex(level).entitiesByCell.get(cellKey(x, y)) ?? []) {
    if (e.role !== null) return { role: e.role, facet: { source: 'entity', id: e.type } };
  }
  return null;
}

/** The facet that gives the cell its device role (top, then hidden, then entity), or null when it has none. */
export function deviceFacetAt(level: DeviceLevel, x: number, y: number): DeviceFacet | null {
  if (!isEpoxy(level) || !inBounds(level, x, y)) return null;
  return facetOf(level, x, y)?.facet ?? null;
}

/** Whether the cell holds a device (its top, a device hidden under it, or a tank or puppet standing on it). */
export function isDeviceCell(level: DeviceLevel, x: number, y: number): boolean {
  return isEpoxy(level) && inBounds(level, x, y) && facetOf(level, x, y) !== null;
}

/**
 * The role of the cell and what it controls and is controlled by, in reading order. A cell that holds no
 * device but is the end of a link, or a chip or bomb inside a gray button's radius, has role null and
 * still lists those relations. Lynx and CC3D levels, and cells outside the grid, return nothing.
 * Memoised per level object (see levelIndex): O(degree) after the first call.
 */
export function deviceRelations(level: DeviceLevel, x: number, y: number): DeviceRelations {
  if (!isEpoxy(level) || !inBounds(level, x, y)) return { role: null, facet: null, controls: [], controlledBy: [] };
  const index = levelIndex(level);
  const cell = cellKey(x, y);
  const toRelation = (c: Cell, e: Edge): Relation => ({
    x: c.x,
    y: c.y,
    kind: e.kind,
    system: e.system,
    ...(e.channel !== undefined ? { channel: e.channel } : {}),
    ...(e.fallback ? { fallback: true as const } : {}),
    ...(e.port !== undefined ? { port: e.port } : {}),
    ...(e.ignored ? { ignored: true as const } : {})
  });
  const controls = (index.outgoing.get(cell) ?? []).map((e) => toRelation(e.to, e));
  const controlledBy = (index.incoming.get(cell) ?? []).map((e) => toRelation(e.from, e));
  const found = facetOf(level, x, y);
  return {
    role: found?.role ?? null,
    facet: found?.facet ?? null,
    controls: uniqueSorted(controls),
    controlledBy: uniqueSorted(controlledBy)
  };
}

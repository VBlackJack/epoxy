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
 * A lazy index of the entities of a world by cell, for the lookups that scan the whole list: the entity at a cell, whether an entity
 * is listed, the entity of a uid. It answers exactly as the linear scan does, so play is the same with or without it.
 *
 * - A cell that holds several entities is not answered from the index: the lookup scans the list, which keeps the first in list order.
 *   The order of the list is never stored.
 * - The index is tied to the identity and the length of the entity list. Removing an entity, reordering the slots, an undo, a restore and
 *   a load each make a new array, so the index is rebuilt; a push appends, so the new entities are added.
 * - A write to the position of an entity goes through placeEntity (the fields are readonly), which moves it in the index.
 * - No index is kept below ENTITY_INDEX_MIN_ENTITIES listed entities.
 *
 * The check mode (configureEntityIndex) compares every lookup with the linear scan and throws on a difference; it is off in production.
 */

import { ENTITY_INDEX_MIN_ENTITIES } from '../coreConstants';
import type { RuntimeEntity } from '../types';
import type { EpoxyWorld } from './epoxyWorld';

/** The cell of an entity that stands outside the map, or has a position that is no cell. */
const OFF_MAP_CELL = -1;

/** The entities of one cell: none, the only one, or all of them when several share it. */
type CellHolder = RuntimeEntity | RuntimeEntity[] | undefined;

/** The index of one entity list; see the module comment for when it is kept and rebuilt. */
export interface EntityCellIndex {
  /** The array this index was built from. */
  list: RuntimeEntity[];
  /** How many entities of the list the index holds (the list only grows by a push without a new array). */
  length: number;
  width: number;
  height: number;
  /** Cell (y * width + x) -> its entity, or all of them when the cell is shared. */
  cells: CellHolder[];
  /** Entity -> its cell, OFF_MAP_CELL when it stands outside the map. */
  cellOf: Map<RuntimeEntity, number>;
  /** Uid -> the first entity of the list that has it. */
  byUid: Map<number, RuntimeEntity>;
}

let minEntities = ENTITY_INDEX_MIN_ENTITIES;
let checking = false;

/** Settings of the index for a test: the entity count from which it is kept, and the check mode. Returns a function that puts them back. */
export function configureEntityIndex(settings: { minEntities?: number; check?: boolean }): () => void {
  const saved = { minEntities, checking };
  if (settings.minEntities !== undefined) minEntities = settings.minEntities;
  if (settings.check !== undefined) checking = settings.check;
  return () => {
    minEntities = saved.minEntities;
    checking = saved.checking;
  };
}

function cellOfXY(index: EntityCellIndex, x: number, y: number): number {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < index.width && y >= 0 && y < index.height ? y * index.width + x : OFF_MAP_CELL;
}

function enter(index: EntityCellIndex, entity: RuntimeEntity, cell: number): void {
  if (cell === OFF_MAP_CELL) return;
  const held = index.cells[cell];
  if (held === undefined) index.cells[cell] = entity;
  else if (Array.isArray(held)) held.push(entity);
  else index.cells[cell] = [held, entity];
}

function leave(index: EntityCellIndex, entity: RuntimeEntity, cell: number): void {
  if (cell === OFF_MAP_CELL) return;
  const held = index.cells[cell];
  if (held === entity) {
    index.cells[cell] = undefined;
  } else if (Array.isArray(held)) {
    const at = held.indexOf(entity);
    if (at >= 0) held.splice(at, 1);
    if (held.length === 1) index.cells[cell] = held[0];
  }
}

/** Adds the entities of the list from `from` on, at the position they hold now. */
function add(index: EntityCellIndex, from: number): void {
  const list = index.list;
  for (let k = from; k < list.length; k++) {
    const entity = list[k];
    const cell = cellOfXY(index, entity.x, entity.y);
    index.cellOf.set(entity, cell);
    enter(index, entity, cell);
    if (!index.byUid.has(entity.uid)) index.byUid.set(entity.uid, entity);
  }
  index.length = list.length;
}

/** The index of the entity list of the world, built or brought up to date; undefined while the list is too short to be worth one. */
function indexOf(w: EpoxyWorld): EntityCellIndex | undefined {
  const list = w.entities;
  let index = w.cellIndex;
  if (index?.list === list) {
    if (index.length === list.length) return index;
    if (index.length < list.length) {
      add(index, index.length);
      return index;
    }
  }
  if (list.length < minEntities) {
    w.cellIndex = undefined;
    return undefined;
  }
  // The map size of the world (mapWidth and mapHeight of epoxyWorld, which this module cannot import without a cycle).
  index = { list, length: 0, width: w.terrain[0]?.length ?? 0, height: w.terrain.length, cells: [], cellOf: new Map(), byUid: new Map() };
  add(index, 0);
  w.cellIndex = index;
  return index;
}

/**
 * The one place an entity changes cell: every write to the `x` and `y` of a listed entity goes through here (both fields are
 * readonly), so the cell index follows the move. A probe copy, or an entity the index does not hold, is only given the position.
 */
export function placeEntity(w: EpoxyWorld, entity: RuntimeEntity, x: number, y: number): void {
  const target = entity as { x: number; y: number };
  target.x = x;
  target.y = y;
  const index = w.cellIndex;
  const from = index?.cellOf.get(entity);
  if (index === undefined || from === undefined) return;
  const to = cellOfXY(index, x, y);
  if (to !== from) {
    leave(index, entity, from);
    enter(index, entity, to);
    index.cellOf.set(entity, to);
  }
}

/** The first entity of the list at the cell that the predicate accepts (all of them when it is left out), as `Array.find` would answer. */
export function firstEntityAt(w: EpoxyWorld, x: number, y: number, accept?: (entity: RuntimeEntity) => boolean): RuntimeEntity | undefined {
  const found = lookupFirst(w, x, y, accept);
  if (checking) verifyFirst(w, x, y, accept, found);
  return found;
}

function lookupFirst(w: EpoxyWorld, x: number, y: number, accept?: (entity: RuntimeEntity) => boolean): RuntimeEntity | undefined {
  const index = indexOf(w);
  // Off the map, or a position that is no cell, the linear scan answers: x = -1 would otherwise alias the end of the row before.
  if (index !== undefined && Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < index.width && y >= 0 && y < index.height) {
    const held = index.cells[y * index.width + x];
    if (held === undefined) return undefined;
    if (!Array.isArray(held)) return accept === undefined || accept(held) ? held : undefined;
  }
  return w.entities.find((e) => e.x === x && e.y === y && (accept === undefined || accept(e)));
}

/** True when the entity is in the list of the world (the index answers by identity). */
export function isListed(w: EpoxyWorld, entity: RuntimeEntity): boolean {
  const index = indexOf(w);
  const listed = index !== undefined ? index.cellOf.has(entity) : w.entities.includes(entity);
  if (checking && listed !== w.entities.includes(entity)) throw new Error(`entity index: isListed(uid ${entity.uid}) answered ${listed}`);
  return listed;
}

/** The first entity of the list that has the uid. */
export function entityByUid(w: EpoxyWorld, uid: number): RuntimeEntity | undefined {
  const index = indexOf(w);
  const found = index !== undefined ? index.byUid.get(uid) : w.entities.find((e) => e.uid === uid);
  if (checking && found !== w.entities.find((e) => e.uid === uid)) throw new Error(`entity index: entityByUid(${uid}) differs from the linear scan`);
  return found;
}

function verifyFirst(w: EpoxyWorld, x: number, y: number, accept: ((entity: RuntimeEntity) => boolean) | undefined, found: RuntimeEntity | undefined): void {
  const linear = w.entities.find((e) => e.x === x && e.y === y && (accept === undefined || accept(e)));
  if (found !== linear) {
    throw new Error(`entity index: firstEntityAt(${x}, ${y}) answered uid ${found?.uid ?? 'none'}, the linear scan uid ${linear?.uid ?? 'none'}`);
  }
}

/**
 * Compares the whole index with the list: every listed entity is held at the cell its position gives and nowhere else. Throws on the
 * first difference. For tests; it builds the index when the list is long enough to have one.
 */
export function verifyEntityIndex(w: EpoxyWorld): void {
  const index = indexOf(w);
  if (index === undefined) return;
  const held = new Map<RuntimeEntity, number>();
  index.cells.forEach((holder, cell) => {
    if (holder === undefined) return;
    for (const entity of Array.isArray(holder) ? holder : [holder]) held.set(entity, (held.get(entity) ?? 0) + 1);
    if (Array.isArray(holder) && holder.length < 2) throw new Error(`entity index: cell ${cell} holds a list of ${holder.length}`);
  });
  for (const entity of w.entities) {
    const cell = cellOfXY(index, entity.x, entity.y);
    if (index.cellOf.get(entity) !== cell) throw new Error(`entity index: uid ${entity.uid} is indexed at ${index.cellOf.get(entity)}, stands at ${cell}`);
    const copies = w.entities.filter((e) => e === entity).length;
    if ((held.get(entity) ?? 0) !== (cell === OFF_MAP_CELL ? 0 : copies)) throw new Error(`entity index: uid ${entity.uid} is held ${held.get(entity) ?? 0} times`);
  }
  if (index.cellOf.size !== new Set(w.entities).size) throw new Error('entity index: it holds an entity the list does not');
}

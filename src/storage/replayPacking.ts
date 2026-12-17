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

import type { Direction, TimedMove } from '../core/types';

/**
 * Compact, lossless text form of a replay (a list of timed moves), for the high score table kept in local storage.
 *
 * Layout: one version character, then one entry per move, in order:
 *   head   one symbol of the alphabet: kind * 4 + direction index
 *   delta  the ticks since the previous move (the first one counts from 0), as a variable length number
 *   item   only for a drop: the length of the item name as a variable length number, then the name itself
 * A variable length number is written in groups of 5 bits, least significant first: a symbol below 32 ends it, a symbol of 32
 * or more carries 5 bits and says another symbol follows. Every symbol is a JSON safe ASCII character, so the stored text is
 * not escaped and is not longer than it looks.
 */

/** The 64 symbols of a head or a number group; none needs an escape in a JSON string. */
export const PACK_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The version character the packed text starts with; a text starting with another one is not read. */
export const PACK_VERSION = '1';

/** Bits of a number carried by one symbol, and the symbol value from which a number goes on in the next symbol. */
const PACK_GROUP_BITS = 5;
const PACK_GROUP_RADIX = 2 ** PACK_GROUP_BITS;

/** Most symbols a number may take: 11 groups reach 2^55, past the largest safe integer. */
const PACK_MAX_GROUPS = 11;

const DIRECTIONS: readonly Direction[] = ['N', 'E', 'S', 'W'];

/** What a move does besides its direction; the index is part of the head symbol. */
const KIND_PLAIN = 0;
const KIND_TURN = 1;
const KIND_SWAP = 2;
const KIND_CYCLE = 3;
const KIND_DROP = 4;
/** Four kinds of two-key hold, one per direction of the second key. */
const KIND_ALT_FIRST = 5;
const KIND_COUNT = KIND_ALT_FIRST + DIRECTIONS.length;

const HORIZONTAL: readonly Direction[] = ['E', 'W'];

function symbolValue(ch: string): number {
  return PACK_ALPHABET.indexOf(ch);
}

function isOrthogonal(dir: Direction, alt: Direction): boolean {
  return HORIZONTAL.includes(dir) !== HORIZONTAL.includes(alt);
}

function writeNumber(n: number): string {
  let rest = n;
  let out = '';
  while (rest >= PACK_GROUP_RADIX) {
    out += PACK_ALPHABET[(rest % PACK_GROUP_RADIX) + PACK_GROUP_RADIX];
    rest = Math.floor(rest / PACK_GROUP_RADIX);
  }
  return out + PACK_ALPHABET[rest];
}

/** The kind index of a move, or null when the move has a shape the format does not hold. */
function kindOf(move: TimedMove): number | null {
  const marks = [move.drop !== undefined, move.swap === true, move.turn === true, move.cycle === true, move.alt !== undefined];
  if (marks.filter(Boolean).length > 1) return null;
  if (move.drop !== undefined) return typeof move.drop === 'string' ? KIND_DROP : null;
  if (move.swap === true) return KIND_SWAP;
  if (move.turn === true) return KIND_TURN;
  if (move.cycle === true) return KIND_CYCLE;
  if (move.alt !== undefined) {
    const alt = DIRECTIONS.indexOf(move.alt);
    return alt >= 0 && isOrthogonal(move.dir, move.alt) ? KIND_ALT_FIRST + alt : null;
  }
  return KIND_PLAIN;
}

/**
 * Packs a replay. Returns null when it cannot be packed without loss (an empty list, a tick that is not a non-negative safe
 * integer or goes back, an unknown field value): the caller then keeps the plain array.
 */
export function packReplay(moves: readonly TimedMove[] | undefined): string | null {
  if (!moves || moves.length === 0) return null;
  let out = PACK_VERSION;
  let previous = 0;
  for (const move of moves) {
    const dir = DIRECTIONS.indexOf(move.dir);
    const kind = kindOf(move);
    if (dir < 0 || kind === null) return null;
    if (!Number.isSafeInteger(move.tick) || move.tick < previous) return null;
    out += PACK_ALPHABET[kind * DIRECTIONS.length + dir] + writeNumber(move.tick - previous);
    previous = move.tick;
    if (kind === KIND_DROP) out += writeNumber((move.drop as string).length) + (move.drop as string);
  }
  return out;
}

/** Reads a number at `at`; returns it and the index after it, or null when the text ends first or the number is too long. */
function readNumber(text: string, at: number): { value: number; next: number } | null {
  let value = 0;
  let scale = 1;
  for (let groups = 0; groups < PACK_MAX_GROUPS; groups += 1) {
    if (at + groups >= text.length) return null;
    const symbol = symbolValue(text[at + groups]);
    if (symbol < 0) return null;
    value += (symbol % PACK_GROUP_RADIX) * scale;
    if (symbol < PACK_GROUP_RADIX) return Number.isSafeInteger(value) ? { value, next: at + groups + 1 } : null;
    scale *= PACK_GROUP_RADIX;
  }
  return null;
}

/** Unpacks a replay; returns undefined for any text that is not a well formed packed replay, and never throws. */
export function unpackReplay(text: unknown): TimedMove[] | undefined {
  if (typeof text !== 'string' || text.length <= PACK_VERSION.length || !text.startsWith(PACK_VERSION)) return undefined;
  const moves: TimedMove[] = [];
  let at = PACK_VERSION.length;
  let tick = 0;
  while (at < text.length) {
    const head = symbolValue(text[at]);
    if (head < 0 || head >= KIND_COUNT * DIRECTIONS.length) return undefined;
    const delta = readNumber(text, at + 1);
    if (!delta) return undefined;
    at = delta.next;
    tick += delta.value;
    if (!Number.isSafeInteger(tick)) return undefined;
    const kind = Math.floor(head / DIRECTIONS.length);
    const dir = DIRECTIONS[head % DIRECTIONS.length];
    const move: TimedMove = { tick, dir };
    if (kind === KIND_TURN) move.turn = true;
    else if (kind === KIND_SWAP) move.swap = true;
    else if (kind === KIND_CYCLE) move.cycle = true;
    else if (kind === KIND_DROP) {
      const length = readNumber(text, at);
      if (!length || length.next + length.value > text.length) return undefined;
      move.drop = text.slice(length.next, length.next + length.value);
      at = length.next + length.value;
    } else if (kind >= KIND_ALT_FIRST) {
      const alt = DIRECTIONS[kind - KIND_ALT_FIRST];
      if (!isOrthogonal(dir, alt)) return undefined;
      move.alt = alt;
    }
    moves.push(move);
  }
  return moves;
}

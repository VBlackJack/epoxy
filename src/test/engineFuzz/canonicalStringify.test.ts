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

import { describe, expect, it } from 'vitest';
import { canonicalStringify } from './canonicalStringify';

describe('canonicalStringify', () => {
  it('sorts object keys so insertion order does not matter', () => {
    expect(canonicalStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalStringify({ a: { c: 3, d: 2 }, b: 1 }));
  });

  it('keeps a Set and an empty object apart, and a Map too', () => {
    expect(canonicalStringify(new Set())).not.toBe(canonicalStringify({}));
    expect(canonicalStringify(new Map())).not.toBe(canonicalStringify({}));
    expect(canonicalStringify(new Set())).not.toBe(canonicalStringify(new Map()));
    expect(canonicalStringify(new Set())).not.toBe(canonicalStringify([]));
  });

  it('tells Sets with different members apart and ignores their insertion order', () => {
    expect(canonicalStringify(new Set(['fire', 'water']))).toBe(canonicalStringify(new Set(['water', 'fire'])));
    expect(canonicalStringify(new Set(['fire']))).not.toBe(canonicalStringify(new Set(['water'])));
    expect(canonicalStringify(new Set([1]))).not.toBe(canonicalStringify(new Set(['1'])));
  });

  it('sorts Map entries and keeps keys and values apart', () => {
    expect(canonicalStringify(new Map([[1, 'a'], [2, 'b']]))).toBe(canonicalStringify(new Map([[2, 'b'], [1, 'a']])));
    expect(canonicalStringify(new Map([[1, 'a']]))).not.toBe(canonicalStringify(new Map([['a', 1]])));
  });

  it('keeps typed arrays apart from plain arrays and from each other', () => {
    expect(canonicalStringify(new Uint8Array([1, 2]))).not.toBe(canonicalStringify([1, 2]));
    expect(canonicalStringify(new Uint8Array([1, 2]))).not.toBe(canonicalStringify(new Uint16Array([1, 2])));
    expect(canonicalStringify(new Uint8Array([1, 2]))).not.toBe(canonicalStringify(new Uint8Array([2, 1])));
    expect(canonicalStringify(new Uint8Array([1, 2]))).toBe(canonicalStringify(new Uint8Array([1, 2])));
  });

  it('keeps undefined, null and NaN apart where JSON would merge them', () => {
    const values = [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, -0, '', 'null', false];
    const texts = values.map((value) => canonicalStringify(value));
    expect(new Set(texts).size).toBe(values.length);
    expect(canonicalStringify([undefined])).not.toBe(canonicalStringify([null]));
    expect(canonicalStringify([Number.NaN])).not.toBe(canonicalStringify([null]));
  });

  it('reads an undefined property as an absent one', () => {
    expect(canonicalStringify({ a: 1, b: undefined })).toBe(canonicalStringify({ a: 1 }));
  });

  it('marks a cycle instead of looping', () => {
    const cyclic: Record<string, unknown> = { a: 1 };
    cyclic.self = cyclic;
    expect(canonicalStringify(cyclic)).toContain('<cycle>');
  });

  it('is stable for a state holding every kind of value', () => {
    const make = (): unknown => ({ keys: { red: 1 }, boots: new Set(['fire']), cells: new Uint8Array([3]), at: new Map([[1, [undefined, Number.NaN]]]) });
    expect(canonicalStringify(make())).toBe(canonicalStringify(make()));
  });
});

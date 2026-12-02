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

/** Marker of a value met again while it is still being written (a cycle). */
const CYCLE_MARKER = '<cycle>';
/** Marker of a function or symbol, which no state hash should hold. */
const FUNCTION_MARKER = '<function>';

/**
 * A deterministic text for any state value, for hashing and comparing engine states. Unlike JSON, it keeps apart what JSON merges:
 * a Set and a Map are not an empty object, NaN and Infinity are not null, undefined (top level, array slot) is not null, a typed array
 * is not a plain array, and -0 is not 0. Object keys and Set/Map members are sorted, so insertion order never changes the text.
 * An object property whose value is undefined is left out: it reads the same as an absent one everywhere in the engines.
 */
export function canonicalStringify(value: unknown): string {
  return write(value, []);
}

function write(value: unknown, path: object[]): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'undefined':
      return 'undefined';
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      return Object.is(value, -0) ? '-0' : String(value);
    case 'bigint':
      return `${value}n`;
    case 'string':
      return JSON.stringify(value);
    case 'function':
    case 'symbol':
      return FUNCTION_MARKER;
    default:
      break;
  }
  const object = value as object;
  if (path.includes(object)) return CYCLE_MARKER;
  path.push(object);
  try {
    return writeObject(object, path);
  } finally {
    path.pop();
  }
}

function writeObject(object: object, path: object[]): string {
  if (Array.isArray(object)) {
    const parts: string[] = [];
    for (let i = 0; i < object.length; i++) parts.push(write(object[i], path));
    return `[${parts.join(',')}]`;
  }
  if (object instanceof Set) {
    return `Set{${[...object].map((member) => write(member, path)).sort().join(',')}}`;
  }
  if (object instanceof Map) {
    return `Map{${[...object].map(([key, member]) => `${write(key, path)}=>${write(member, path)}`).sort().join(',')}}`;
  }
  if (ArrayBuffer.isView(object)) {
    const name = object.constructor.name;
    const items = object instanceof DataView ? new Uint8Array(object.buffer, object.byteOffset, object.byteLength) : (object as unknown as ArrayLike<unknown>);
    const parts: string[] = [];
    for (let i = 0; i < items.length; i++) parts.push(write(items[i], path));
    return `${name}[${parts.join(',')}]`;
  }
  if (object instanceof ArrayBuffer) return `ArrayBuffer[${[...new Uint8Array(object)].join(',')}]`;
  if (object instanceof Date) return `Date(${write(object.getTime(), path)})`;
  const record = object as Record<string, unknown>;
  const parts = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${write(record[key], path)}`);
  return `{${parts.join(',')}}`;
}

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
import { parseCcx } from './CcxCodec';

const SAMPLE = `<?xml version="1.0" encoding="utf-8"?>
<levelset description="A small set" copyright="(c) 2026 Someone" author="Ada">
  <level number="1" author="Bob &amp; Co">
    <prologue><page>Hello</page></prologue>
  </level>
  <level number="2"/>
  <level number="3" author="Cy"/>
  <style name="x"/>
</levelset>`;

describe('parseCcx', () => {
  it('reads the set attributes and the level authors by number', () => {
    const data = parseCcx(SAMPLE);
    expect(data).not.toBeNull();
    expect(data?.author).toBe('Ada');
    expect(data?.description).toBe('A small set');
    expect(data?.copyright).toBe('(c) 2026 Someone');
    expect([...(data?.levelAuthors ?? [])]).toEqual([
      [1, 'Bob & Co'],
      [3, 'Cy']
    ]);
  });

  it('leaves out blank attributes and levels with a bad number, and keeps the first of a repeated number', () => {
    const data = parseCcx(
      '<levelset author=" " description=""><level number="x" author="A"/><level number="0" author="B"/><level number="4" author="C"/><level number="4" author="D"/></levelset>'
    );
    expect(data?.author).toBeUndefined();
    expect(data?.description).toBeUndefined();
    expect([...(data?.levelAuthors ?? [])]).toEqual([[4, 'C']]);
  });

  it('gives null for text that is not a levelset document', () => {
    expect(parseCcx('')).toBeNull();
    expect(parseCcx('not xml at all')).toBeNull();
    expect(parseCcx('<levelset author="x"')).toBeNull();
    expect(parseCcx('<other author="x"/>')).toBeNull();
  });

  it('refuses a DOCTYPE, so no entity can be declared', () => {
    expect(parseCcx('<!DOCTYPE levelset [<!ENTITY a "b">]><levelset author="&a;"/>')).toBeNull();
  });

  it('accepts a byte order mark', () => {
    expect(parseCcx('\uFEFF<levelset author="Ada"/>')?.author).toBe('Ada');
  });
});

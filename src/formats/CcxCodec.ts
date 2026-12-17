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

import { parseXmlDocument } from './Cc3dXmlCodec';

/**
 * Reader of the Tile World 2 `.ccx` metadata file: an XML document whose root `levelset` carries the author, description
 * and copyright of a level set, and whose `level` children carry the author of one level by number. Only attributes are
 * read, with the strict XML reader of the CC3D import (no DOCTYPE, no DOM parser), so it runs in a worker and in tests.
 * A file that does not read gives null: the metadata is a courtesy and never blocks an import.
 */

/** Extension of the metadata files. */
export const CCX_EXTENSION = '.ccx';

const ROOT_ELEMENT = 'levelset';
const LEVEL_ELEMENT = 'level';
const ATTR_AUTHOR = 'author';
const ATTR_DESCRIPTION = 'description';
const ATTR_COPYRIGHT = 'copyright';
const ATTR_NUMBER = 'number';
const DIGITS_ONLY = /^\d+$/;
const BOM_CHAR = '\uFEFF';

/** What a `.ccx` file says about a level set. */
export interface CcxData {
  author?: string;
  description?: string;
  copyright?: string;
  /** Author of a level, by level number; a level with no author attribute is absent. */
  levelAuthors: Map<number, string>;
}

function nonBlank(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** The metadata of a `.ccx` text, or null when it is not a readable `levelset` document. */
export function parseCcx(text: string): CcxData | null {
  let root: ReturnType<typeof parseXmlDocument>;
  try {
    root = parseXmlDocument(text.startsWith(BOM_CHAR) ? text.slice(1) : text);
  } catch {
    return null;
  }
  if (root.name.toLowerCase() !== ROOT_ELEMENT) return null;
  const data: CcxData = { levelAuthors: new Map<number, string>() };
  const author = nonBlank(root.attrs.get(ATTR_AUTHOR));
  const description = nonBlank(root.attrs.get(ATTR_DESCRIPTION));
  const copyright = nonBlank(root.attrs.get(ATTR_COPYRIGHT));
  if (author !== undefined) data.author = author;
  if (description !== undefined) data.description = description;
  if (copyright !== undefined) data.copyright = copyright;
  for (const child of root.children) {
    if (child.name.toLowerCase() !== LEVEL_ELEMENT) continue;
    const rawNumber = child.attrs.get(ATTR_NUMBER)?.trim() ?? '';
    const levelAuthor = nonBlank(child.attrs.get(ATTR_AUTHOR));
    if (!DIGITS_ONLY.test(rawNumber) || levelAuthor === undefined) continue;
    const number = Number(rawNumber);
    if (Number.isSafeInteger(number) && number > 0 && !data.levelAuthors.has(number)) data.levelAuthors.set(number, levelAuthor);
  }
  return data;
}

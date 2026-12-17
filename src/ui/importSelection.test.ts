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
import {
  collectDroppedFiles,
  DroppedFolderTooLargeError,
  isRecognizedImportName,
  keepFolderFiles,
  keepLevelFiles
} from './importSelection';

const names = (files: ReadonlyArray<{ name: string }>): string[] => files.map((f) => f.name);
const named = (...list: string[]): Array<{ name: string }> => list.map((name) => ({ name }));
const MAX_ENTRIES = 50;

describe('keepLevelFiles', () => {
  it('keeps level files and companions, and counts the rest', () => {
    const result = keepLevelFiles(named('a.c2m', 'game.c2g', 'readme.txt', 'pack.dat', 'pack.dac', 'x.png'));
    expect(names(result.files)).toEqual(['a.c2m', 'game.c2g', 'pack.dat', 'pack.dac']);
    expect(result.ignored).toBe(2);
  });

  it('recognizes the same names as an archive', () => {
    expect(isRecognizedImportName('level.XML')).toBe(true);
    expect(isRecognizedImportName('notes.txt')).toBe(false);
  });
});

describe('keepFolderFiles', () => {
  it('prefers CC2, even when the folder holds a .dat', () => {
    const result = keepFolderFiles(named('a.c2m', 'game.c2g', 'old.dat', 'readme.txt'));
    expect(names(result.files)).toEqual(['a.c2m', 'game.c2g']);
    expect(result.ignored).toBe(2);
  });

  it('takes CC3D when a folder holds only .xml next to other files', () => {
    expect(names(keepFolderFiles(named('1.xml', '2.xml', 'readme.txt')).files)).toEqual(['1.xml', '2.xml']);
    expect(names(keepFolderFiles(named('1.xml', 'pack.dat')).files)).toEqual(['1.xml']);
  });

  it('takes a dat set with its .dac and .ccx, and leaves the solutions out', () => {
    const result = keepFolderFiles(named('p.dat', 'p.dac', 'p.ccx', 'p.tws', 'extra.json'));
    expect(names(result.files)).toEqual(['p.dat', 'p.dac', 'p.ccx']);
    expect(result.ignored).toBe(2);
  });

  it('keeps a lone other format as it is', () => {
    expect(names(keepFolderFiles(named('puzzles.xsb', 'readme.txt')).files)).toEqual(['puzzles.xsb']);
  });

  it('keeps nothing for a folder without a level file', () => {
    expect(keepFolderFiles(named('readme.txt'))).toEqual({ files: [], ignored: 1 });
  });
});

/** A minimal stand-in for the entries the browser hands to a drop. */
function fileEntry(path: string, content: string): FileSystemEntry {
  const file = new File([content], path.slice(path.lastIndexOf('/') + 1));
  return {
    isFile: true,
    isDirectory: false,
    name: file.name,
    fullPath: path,
    file: (ok: (f: File) => void) => ok(file)
  } as unknown as FileSystemEntry;
}

function directoryEntry(path: string, children: FileSystemEntry[], batch = 2): FileSystemEntry {
  return {
    isFile: false,
    isDirectory: true,
    name: path.slice(path.lastIndexOf('/') + 1),
    fullPath: path,
    createReader: () => {
      let offset = 0;
      return {
        readEntries: (ok: (list: FileSystemEntry[]) => void) => {
          const slice = children.slice(offset, offset + batch);
          offset += batch;
          ok(slice);
        }
      };
    }
  } as unknown as FileSystemEntry;
}

const itemOf = (entry: FileSystemEntry) => ({ kind: 'file', webkitGetAsEntry: () => entry });

describe('collectDroppedFiles', () => {
  it('answers the plain files of a drop without a folder', async () => {
    const plain = new File(['x'], 'a.dat');
    const result = await collectDroppedFiles({ files: [plain], items: [itemOf(fileEntry('/a.dat', 'x'))] }, MAX_ENTRIES);
    expect(result.folder).toBe(false);
    expect(result.files).toEqual([plain]);
  });

  it('walks a folder, in every batch and sub-folder, keeping the path under the folder dropped', async () => {
    const tree = directoryEntry('/Pack', [
      fileEntry('/Pack/a.c2m', 'a'),
      directoryEntry('/Pack/sub', [fileEntry('/Pack/sub/b.c2m', 'b'), fileEntry('/Pack/sub/c.c2m', 'c')]),
      fileEntry('/Pack/readme.txt', 'r')
    ]);
    const result = await collectDroppedFiles({ files: [new File([''], 'Pack')], items: [itemOf(tree)] }, MAX_ENTRIES);
    expect(result.folder).toBe(true);
    expect(result.files.map((f) => f.webkitRelativePath)).toEqual(['Pack/a.c2m', 'Pack/sub/b.c2m', 'Pack/sub/c.c2m', 'Pack/readme.txt']);
    expect(await result.files[0].text()).toBe('a');
  });

  it('refuses a folder whose first batch is already over the bound', async () => {
    const tree = directoryEntry('/Big', [fileEntry('/Big/1.c2m', ''), fileEntry('/Big/2.c2m', ''), fileEntry('/Big/3.c2m', '')], 10);
    await expect(collectDroppedFiles({ files: [], items: [itemOf(tree)] }, 2)).rejects.toBeInstanceOf(DroppedFolderTooLargeError);
  });

  it('refuses a folder with more entries than the bound', async () => {
    const tree = directoryEntry('/Big', [fileEntry('/Big/1.c2m', ''), fileEntry('/Big/2.c2m', ''), fileEntry('/Big/3.c2m', '')]);
    await expect(collectDroppedFiles({ files: [], items: [itemOf(tree)] }, 2)).rejects.toBeInstanceOf(DroppedFolderTooLargeError);
  });
});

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

import { TWS_EXTENSION, isDatLevelFileName, isDatSetFileName } from './datSetFileNames';
import type { ImportFileLike } from './cc3dImport';
import { zipGroupOfName } from './zipImport';

/** Which files of a selection an import keeps, and how many it leaves out. */

/** The files kept for the import, and the number of files left out. */
export interface ImportSelection<T> {
  readonly files: T[];
  readonly ignored: number;
}

const PATH_SEPARATOR = '/';
const LEADING_SEPARATOR_PATTERN = /^\/+/;

/** True for a name the import knows: a level file, or a companion (.dac, .ccx, .tws) of a dat set. Same table as an archive. */
export function isRecognizedImportName(name: string): boolean {
  return zipGroupOfName(name) !== null;
}

/**
 * The files of a picked or dropped selection that name a level or a companion of one. A readme or a screenshot that sits
 * with the levels is left out and counted, instead of turning the whole selection down.
 */
export function keepLevelFiles<T extends { readonly name: string }>(files: readonly T[]): ImportSelection<T> {
  const kept = files.filter((file) => isRecognizedImportName(file.name));
  return { files: kept, ignored: files.length - kept.length };
}

/**
 * The files a folder imports: one group, chosen like an archive's (CC2, then CC3D), then a dat set (.dat/.ccl with its
 * .dac, .ccx and .tws solutions), else whatever else is recognized. Files of the other groups are left out and counted,
 * so a CC2 folder that also holds a .dat does not turn into a mixed selection. A .tws with no .dat is no pack: it is left
 * out like any other lone companion.
 */
export function keepFolderFiles<T extends { readonly name: string }>(files: readonly T[]): ImportSelection<T> {
  const recognized = files.filter((file) => isRecognizedImportName(file.name));
  const inGroup = (group: string): T[] => recognized.filter((file) => zipGroupOfName(file.name) === group);
  let kept: T[];
  if (inGroup('cc2').length > 0) kept = inGroup('cc2');
  else if (inGroup('cc3d').length > 0) kept = inGroup('cc3d');
  else if (recognized.some((file) => isDatLevelFileName(file.name))) kept = recognized.filter((file) => isDatSetFileName(file.name));
  else kept = recognized.filter((file) => !file.name.toLowerCase().endsWith(TWS_EXTENSION));
  return { files: kept, ignored: files.length - kept.length };
}

/** What the drop handler needs of the dropped data; the browser's DataTransfer satisfies it. */
export interface DroppedData {
  readonly files: FileList | readonly File[];
  readonly items?: ArrayLike<{ readonly kind: string; webkitGetAsEntry?: () => FileSystemEntry | null }>;
}

/** The files of a drop, and whether a folder was among what was dropped. */
export interface DroppedSelection {
  readonly files: ImportFileLike[];
  readonly folder: boolean;
}

/** A dropped folder holds more entries than the import reads. */
export class DroppedFolderTooLargeError extends Error {
  constructor(readonly max: number) {
    super(`A dropped folder holds more than ${max} entries`);
    this.name = 'DroppedFolderTooLargeError';
  }
}

/** A file read from a dropped folder, with the path it has under the folder dropped (a `File` made from an entry has none). */
function entryFile(file: File, path: string): ImportFileLike {
  const inFolder = path.includes(PATH_SEPARATOR);
  return {
    name: file.name,
    size: file.size,
    ...(inFolder ? { webkitRelativePath: path } : {}),
    arrayBuffer: () => file.arrayBuffer(),
    text: () => file.text()
  };
}

function fileOfEntry(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

/** Every entry of a directory: `readEntries` answers in batches and an empty batch ends the list. */
async function entriesOfDirectory(directory: FileSystemDirectoryEntry, checkCount: (batchTotal: number) => void): Promise<FileSystemEntry[]> {
  const reader = directory.createReader();
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return all;
    all.push(...batch);
    checkCount(all.length);
  }
}

/**
 * The files of a drop. Folders are walked and their files keep the path under the folder dropped, which the CC2 order
 * relies on. The entries are read synchronously, as the browser empties the drop data once the handler returns; the
 * walk then runs on. A drop without a folder answers its plain files. `maxEntries` bounds the files read from folders.
 */
export function collectDroppedFiles(data: DroppedData, maxEntries: number): Promise<DroppedSelection> {
  const plain = Array.from(data.files as ArrayLike<File>);
  const entries = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.webkitGetAsEntry?.() ?? null);
  if (!entries.some((entry) => entry?.isDirectory)) {
    return Promise.resolve({ files: plain, folder: false });
  }
  return walkEntries(entries, maxEntries);
}

async function walkEntries(entries: readonly (FileSystemEntry | null)[], maxEntries: number): Promise<DroppedSelection> {
  const files: ImportFileLike[] = [];
  let seen = 0;
  const visit = async (entry: FileSystemEntry): Promise<void> => {
    if (++seen > maxEntries) throw new DroppedFolderTooLargeError(maxEntries);
    if (entry.isFile) {
      const file = await fileOfEntry(entry as FileSystemFileEntry);
      files.push(entryFile(file, entry.fullPath.replace(LEADING_SEPARATOR_PATTERN, '')));
      return;
    }
    const children = await entriesOfDirectory(entry as FileSystemDirectoryEntry, (batchTotal) => {
      if (seen + batchTotal > maxEntries) throw new DroppedFolderTooLargeError(maxEntries);
    });
    for (const child of children) await visit(child);
  };
  for (const entry of entries) {
    if (entry) await visit(entry);
  }
  return { files, folder: true };
}

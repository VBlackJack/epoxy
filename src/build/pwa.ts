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

/// <reference types="node" />

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** Public folders whose files are precached. Music is left out: it is large and streamed with range requests. */
export const PRECACHE_PUBLIC_PREFIXES: readonly string[] = ['configs/', 'packs/', 'sprites/', 'audio/sfx/', 'icons/'];
/** Public files at the root that are precached. */
export const PRECACHE_PUBLIC_FILES: readonly string[] = ['manifest.webmanifest'];
/** File name of the built worker, at the root of the output so its scope covers the whole app. */
export const SW_OUTPUT_NAME = 'sw.js';
/** Source of the worker, relative to this file. */
const SW_SOURCE_URL = new URL('../pwa/sw.ts', import.meta.url);
/** Placeholders written in the worker source and replaced in the built file. */
export const PRECACHE_PLACEHOLDER = '__EPOXY_PRECACHE__';
export const DIGEST_PLACEHOLDER = '__EPOXY_BUILD_DIGEST__';
/** Length of the digest kept in the cache name. */
const DIGEST_LENGTH = 8;
/** Entries that must never reach a user's cache. */
const FORBIDDEN_PREFIXES: readonly string[] = ['/', 'local/', 'dist/'];
const MAP_SUFFIX = '.map';

function assertSafeEntry(entry: string): void {
  if (entry.split('/').includes('..') || FORBIDDEN_PREFIXES.some((prefix) => entry.startsWith(prefix))) {
    throw new Error(`Refusing to precache "${entry}": it is outside the published files.`);
  }
}

/**
 * The files the worker stores when it installs: the built bundle (without the
 * worker itself and source maps), the shipped public files and the app root.
 * Sorted and without duplicates, so the same build always gives the same list.
 */
export function buildPrecacheList(bundleFiles: readonly string[], publicFiles: readonly string[]): string[] {
  const entries = new Set<string>();
  for (const file of bundleFiles) {
    if (file === SW_OUTPUT_NAME || file.endsWith(MAP_SUFFIX)) continue;
    entries.add(file);
  }
  for (const file of publicFiles) {
    const shipped = PRECACHE_PUBLIC_FILES.includes(file) || PRECACHE_PUBLIC_PREFIXES.some((prefix) => file.startsWith(prefix));
    if (shipped) entries.add(file);
  }
  for (const entry of entries) assertSafeEntry(entry);
  return [...entries].sort();
}

/** Every file under a folder, as forward-slash paths relative to it. */
export function listPublicFiles(publicDir: string): string[] {
  return readdirSync(publicDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(publicDir.length + 1).replaceAll('\\', '/'))
    .sort();
}

/**
 * Short digest of the precache list and of the bytes of each file in it, bundle
 * files included: index.html has no content hash in its name.
 */
export function precacheDigest(list: readonly string[], readContent: (file: string) => Uint8Array | string | null): string {
  const hash = createHash('sha256');
  for (const entry of list) {
    hash.update(`${entry}\n`);
    const bytes = readContent(entry);
    if (bytes) hash.update(bytes);
  }
  return hash.digest('hex').slice(0, DIGEST_LENGTH);
}

/** Replaces a quoted placeholder, whatever quote style the minifier chose; it must occur exactly once. */
export function replacePlaceholder(code: string, placeholder: string, replacement: string): string {
  const pattern = new RegExp(`(["'\`])${placeholder}\\1`, 'g');
  const count = code.match(pattern)?.length ?? 0;
  if (count !== 1) throw new Error(`Expected exactly one ${placeholder} in ${SW_OUTPUT_NAME}, found ${count}.`);
  return code.replace(pattern, () => replacement);
}

/**
 * Builds the service worker next to the app: emits it as a single file with no
 * imports, then writes the precache list and a digest into it. Build only.
 */
export function pwaPlugin(): Plugin {
  let publicDir = '';
  return {
    name: 'epoxy-pwa',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    buildStart() {
      this.emitFile({ type: 'chunk', id: fileURLToPath(SW_SOURCE_URL), fileName: SW_OUTPUT_NAME });
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const worker = bundle[SW_OUTPUT_NAME];
        if (!worker || worker.type !== 'chunk') throw new Error(`${SW_OUTPUT_NAME} was not emitted.`);
        if (worker.imports.length > 0 || worker.dynamicImports.length > 0) {
          throw new Error(`${SW_OUTPUT_NAME} must have no imports, found: ${[...worker.imports, ...worker.dynamicImports].join(', ')}.`);
        }
        const root = resolve(publicDir);
        const list = buildPrecacheList(Object.keys(bundle), listPublicFiles(root));
        const publicSet = new Set(listPublicFiles(root));
        const digest = precacheDigest(list, (file) => {
          if (publicSet.has(file)) return readFileSync(join(root, file));
          const output = bundle[file];
          if (!output) return null;
          return output.type === 'chunk' ? output.code : output.source;
        });
        worker.code = replacePlaceholder(worker.code, PRECACHE_PLACEHOLDER, JSON.stringify(list));
        worker.code = replacePlaceholder(worker.code, DIGEST_PLACEHOLDER, JSON.stringify(digest));
      }
    }
  };
}

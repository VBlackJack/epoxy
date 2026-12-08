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

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Plugin } from 'vite';
import { buildPrecacheList, listPublicFiles, precacheDigest, pwaPlugin, replacePlaceholder } from './pwa';

const BUNDLE = ['index.html', 'assets/index-abc.js', 'assets/index-abc.css', 'assets/index-abc.js.map', 'sw.js'];
const PUBLIC = [
  'configs/game.json',
  'packs/a.DAT',
  'sprites/sokoban/a.png',
  'audio/sfx/step.ogg',
  'audio/music/theme.ogg',
  'icons/icon-192.png',
  'manifest.webmanifest',
  'notes.txt'
];
const PUBLIC_DIR = resolve(__dirname, '../../public');

describe('buildPrecacheList', () => {
  const list = buildPrecacheList(BUNDLE, PUBLIC);

  it('keeps the shell page and the built files, and has no app root entry', () => {
    expect(list).not.toContain('./');
    expect(list).toEqual(expect.arrayContaining(['index.html', 'assets/index-abc.js', 'assets/index-abc.css']));
  });

  it('keeps configs, packs, sprites, sound effects, icons and the manifest', () => {
    expect(list).toEqual(
      expect.arrayContaining([
        'configs/game.json',
        'packs/a.DAT',
        'sprites/sokoban/a.png',
        'audio/sfx/step.ogg',
        'icons/icon-192.png',
        'manifest.webmanifest'
      ])
    );
  });

  it('leaves out music, the worker itself, source maps and unlisted public files', () => {
    expect(list).not.toContain('audio/music/theme.ogg');
    expect(list).not.toContain('sw.js');
    expect(list).not.toContain('assets/index-abc.js.map');
    expect(list).not.toContain('notes.txt');
  });

  it('is sorted and has no duplicates', () => {
    expect(list).toEqual([...new Set(list)].sort());
    expect(buildPrecacheList([...BUNDLE, 'index.html'], PUBLIC)).toEqual(list);
  });

  it('refuses entries that would escape the published files', () => {
    expect(() => buildPrecacheList(['local/notes.md'], [])).toThrow();
    expect(() => buildPrecacheList(['dist/index.html'], [])).toThrow();
    expect(() => buildPrecacheList(['assets/../secret'], [])).toThrow();
    expect(() => buildPrecacheList(['/etc/passwd'], [])).toThrow();
    expect(() => buildPrecacheList(['x/../y'], [])).toThrow();
  });

  it('allows two dots inside a file name', () => {
    expect(buildPrecacheList(['assets/a..b.png'], [])).toEqual(['assets/a..b.png']);
  });

  it('holds nothing from local/ or dist/ on the real public folder', () => {
    const real = buildPrecacheList(BUNDLE, listPublicFiles(PUBLIC_DIR));
    expect(real.some((entry) => entry.startsWith('local/') || entry.startsWith('dist/'))).toBe(false);
    expect(real).toContain('manifest.webmanifest');
    expect(real.some((entry) => entry.startsWith('audio/music/'))).toBe(false);
    expect(real.some((entry) => entry.startsWith('icons/icon-512.png'))).toBe(true);
  });
});

describe('precacheDigest', () => {
  const bytes = new Map<string, Uint8Array>([['configs/game.json', new Uint8Array([1, 2, 3])]]);
  const read = (file: string): Uint8Array | null => bytes.get(file) ?? null;

  it('is eight hex characters and stable', () => {
    const digest = precacheDigest(['index.html', 'configs/game.json'], read);
    expect(digest).toMatch(/^[0-9a-f]{8}$/);
    expect(precacheDigest(['index.html', 'configs/game.json'], read)).toBe(digest);
  });

  it('changes when one byte of a file changes', () => {
    const before = precacheDigest(['configs/game.json'], read);
    bytes.set('configs/game.json', new Uint8Array([1, 2, 4]));
    expect(precacheDigest(['configs/game.json'], read)).not.toBe(before);
  });

  it('changes when the content of a bundle entry such as index.html changes', () => {
    const page = (html: string) => (file: string) => (file === 'index.html' ? html : null);
    expect(precacheDigest(['index.html'], page('<a>'))).not.toBe(precacheDigest(['index.html'], page('<b>')));
  });

  it('changes when the list changes', () => {
    expect(precacheDigest(['a'], read)).not.toBe(precacheDigest(['a', 'b'], read));
  });
});

describe('replacePlaceholder', () => {
  it('replaces one quoted placeholder, whatever the quote style', () => {
    expect(replacePlaceholder('const a="__X__";', '__X__', '["a"]')).toBe('const a=["a"];');
    expect(replacePlaceholder("const a='__X__';", '__X__', '["a"]')).toBe('const a=["a"];');
  });

  it('throws when the placeholder is missing or repeated', () => {
    expect(() => replacePlaceholder('const a=1;', '__X__', '1')).toThrow();
    expect(() => replacePlaceholder('"__X__";"__X__"', '__X__', '1')).toThrow();
  });
});

describe('listPublicFiles', () => {
  it('lists the real public folder with forward slashes and readable files', () => {
    const files = listPublicFiles(PUBLIC_DIR);
    expect(files).toContain('manifest.webmanifest');
    expect(files.every((file) => !file.includes('\\'))).toBe(true);
    expect(readFileSync(join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8').length).toBeGreaterThan(0);
  });
});

type Hook = (this: unknown, ...args: unknown[]) => unknown;

function runGenerateBundle(bundle: Record<string, unknown>): void {
  const plugin: Plugin = pwaPlugin();
  (plugin.configResolved as unknown as Hook)({ publicDir: PUBLIC_DIR });
  const hook = plugin.generateBundle as unknown as { handler: Hook };
  hook.handler.call({}, {}, bundle);
}

function workerChunk(code: string, imports: string[] = []): Record<string, unknown> {
  return { type: 'chunk', code, imports, dynamicImports: [] };
}

describe('pwaPlugin', () => {
  it('applies to builds only', () => {
    expect(pwaPlugin().apply).toBe('build');
  });

  it('throws when the worker has imports', () => {
    expect(() => runGenerateBundle({ 'sw.js': workerChunk('"__EPOXY_PRECACHE__";"__EPOXY_BUILD_DIGEST__"', ['x.js']) })).toThrow(/no imports/);
  });

  it('throws when the worker was not emitted', () => {
    expect(() => runGenerateBundle({ 'index.html': { type: 'asset', source: '<html>' } })).toThrow(/not emitted/);
  });

  it('writes the list and the digest into a clean worker', () => {
    const worker = workerChunk('const a="__EPOXY_PRECACHE__",b="__EPOXY_BUILD_DIGEST__";');
    runGenerateBundle({ 'sw.js': worker, 'index.html': { type: 'asset', source: '<html>' }, 'assets/a.js': workerChunk('x') });
    const code = worker.code as string;
    expect(code).not.toContain('__EPOXY');
    expect(code).toMatch(/const a=\["assets\/a\.js","audio\/sfx\/[^\]]*"?/);
    expect(code).toContain('"index.html"');
    expect(code).toMatch(/b="[0-9a-f]{8}";$/);
  });
});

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

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const PUBLIC_DIR = resolve(__dirname, '../../public');
/** A PNG file starts with its signature, then the IHDR chunk: 4 bytes length, 4 bytes type, then width and height. */
const IHDR_WIDTH_OFFSET = 16;
const IHDR_HEIGHT_OFFSET = 20;

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}
interface Manifest {
  name: string;
  start_url: string;
  scope: string;
  display: string;
  icons: ManifestIcon[];
}

const manifest = JSON.parse(readFileSync(resolve(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8')) as Manifest;

describe('web app manifest', () => {
  it('is installable from the folder it is served from', () => {
    expect(manifest.name.length).toBeGreaterThan(0);
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
  });

  it('offers a 192 and a 512 icon, and a maskable one', () => {
    const sizes = manifest.icons.map((icon) => icon.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
  });

  it.each(manifest.icons.map((icon) => [icon.src, icon] as const))('icon %s exists and has the size it declares', (_src, icon) => {
    const path = resolve(PUBLIC_DIR, icon.src);
    expect(existsSync(path)).toBe(true);
    const bytes = readFileSync(path);
    expect(bytes.subarray(1, 4).toString('ascii')).toBe('PNG');
    const [width, height] = icon.sizes.split('x').map(Number);
    expect(bytes.readUInt32BE(IHDR_WIDTH_OFFSET)).toBe(width);
    expect(bytes.readUInt32BE(IHDR_HEIGHT_OFFSET)).toBe(height);
  });
});

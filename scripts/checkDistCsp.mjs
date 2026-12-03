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

// Verifies that the built dist/index.html carries the Content Security Policy
// and contains nothing that policy would block.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(root, 'dist');
const indexPath = join(distDir, 'index.html');
const assetsDir = join(distDir, 'assets');

const problems = [];

if (!existsSync(indexPath)) {
  console.error('CSP check failed: dist/index.html not found. Run "npm run build" first.');
  process.exit(1);
}

const html = readFileSync(indexPath, 'utf8');

// The HTML spec requires the charset declaration to end within the first 1024 bytes.
const CHARSET_BYTE_LIMIT = 1024;
const charsetMatch = /<meta\s+charset=[^>]*>/i.exec(html);
if (!charsetMatch) {
  problems.push('dist/index.html has no <meta charset> declaration.');
} else {
  const charsetEnd = Buffer.byteLength(html.slice(0, charsetMatch.index + charsetMatch[0].length), 'utf8');
  if (charsetEnd > CHARSET_BYTE_LIMIT) {
    problems.push(`The <meta charset> declaration ends at byte ${charsetEnd}, past the first ${CHARSET_BYTE_LIMIT} bytes.`);
  }
}

const metaMatch = /<meta\s[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i.exec(html);
if (!metaMatch) {
  problems.push('The Content-Security-Policy meta tag is missing from dist/index.html.');
} else {
  const metaIndex = metaMatch.index;
  const firstScript = html.search(/<script/i);
  const firstLink = html.search(/<link/i);
  if (firstScript !== -1 && metaIndex > firstScript) {
    problems.push('The Content-Security-Policy meta tag comes after the first <script.');
  }
  if (firstLink !== -1 && metaIndex > firstLink) {
    problems.push('The Content-Security-Policy meta tag comes after the first <link.');
  }
}

if (/<script(?![^>]*\ssrc=)[^>]*>/i.test(html)) {
  problems.push('dist/index.html contains an inline <script> (without src).');
}
if (/<style/i.test(html)) {
  problems.push('dist/index.html contains a <style element.');
}
if (/\son[a-z]+\s*=/i.test(html)) {
  problems.push('dist/index.html contains an inline on*= event handler attribute.');
}
if (/\sstyle\s*=/i.test(html)) {
  problems.push('dist/index.html contains an inline style= attribute.');
}

if (existsSync(assetsDir)) {
  for (const name of readdirSync(assetsDir)) {
    if (name.endsWith('.js') && readFileSync(join(assetsDir, name), 'utf8').includes('data:text/javascript')) {
      problems.push(`dist/assets/${name} contains a data:text/javascript URL.`);
    }
  }
}

if (problems.length > 0) {
  console.error('CSP check failed:');
  for (const problem of problems) {
    console.error(`  - ${problem}`);
  }
  process.exit(1);
}

console.log('CSP check passed.');

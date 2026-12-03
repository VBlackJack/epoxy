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
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { cspPlugin, injectCspMeta, serializeCsp } from './csp';

const SAMPLE_HTML =
  '<!doctype html>\n<html>\n  <head>\n    <meta charset="UTF-8" />\n    <link rel="stylesheet" href="./a.css">\n    <script type="module" src="./a.js"></script>\n  </head>\n</html>\n';

describe('CSP plugin', () => {
  it('applies to builds only', () => {
    expect(cspPlugin().apply).toBe('build');
  });

  it('places one policy meta tag right after the charset, before any script or stylesheet', () => {
    const transform = cspPlugin().transformIndexHtml as { handler: (html: string, ctx: unknown) => unknown };
    const out = transform.handler(SAMPLE_HTML, {}) as string;
    const metas = out.match(/http-equiv="Content-Security-Policy"/g) ?? [];
    expect(metas).toHaveLength(1);
    expect(out).toContain(`content="${serializeCsp()}"`);
    const policyAt = out.indexOf('Content-Security-Policy');
    expect(out.indexOf('<meta charset')).toBeLessThan(policyAt);
    expect(policyAt).toBeLessThan(out.indexOf('<link'));
    expect(policyAt).toBeLessThan(out.indexOf('<script'));
  });

  it('refuses a document without a charset declaration', () => {
    expect(() => injectCspMeta('<html><head></head></html>')).toThrow();
  });

  it('serializes a strict policy', () => {
    const policy = serializeCsp();
    expect(policy).not.toContain("'unsafe-inline'");
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toMatch(/(^|\s)\*(\s|;|$)/);
    expect(policy).toContain("object-src 'none'");
  });
});

describe('index.html source guard', () => {
  const html = readFileSync(resolve(fileURLToPath(new URL('.', import.meta.url)), '../../index.html'), 'utf8');

  it('has no inline script', () => {
    expect(html).not.toMatch(/<script(?![^>]*\ssrc=)[^>]*>/i);
  });

  it('has no style element', () => {
    expect(html).not.toMatch(/<style/i);
  });

  it('has no inline event handler attribute', () => {
    expect(html).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it('has no inline style attribute', () => {
    expect(html).not.toMatch(/\sstyle\s*=/i);
  });
});

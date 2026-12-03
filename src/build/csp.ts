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

import type { Plugin } from 'vite';

/**
 * Content Security Policy of the published game. Everything is served from the
 * site itself; no inline script, inline style or remote source is allowed.
 */
export const CSP_DIRECTIVES: Readonly<Record<string, readonly string[]>> = {
  'default-src': ["'self'"],
  'script-src': ["'self'"],
  'worker-src': ["'self'"],
  'style-src': ["'self'"],
  'img-src': ["'self'", 'data:'],
  'media-src': ["'self'"],
  'connect-src': ["'self'"],
  'font-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'none'"]
};

/** Serializes directives as `name source source; name source; ...`. */
export function serializeCsp(directives: Readonly<Record<string, readonly string[]>> = CSP_DIRECTIVES): string {
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');
}

/** The charset declaration, which must stay within the first bytes of the document. */
const CHARSET_META_PATTERN = /<meta\s+charset=[^>]*>/i;

/**
 * Inserts the policy meta tag right after the charset declaration. It must come
 * before every script and stylesheet, because a meta policy only covers what
 * follows it, and after the charset, which must stay within the first 1024
 * bytes. Throws when the document has no charset declaration.
 */
export function injectCspMeta(html: string, policy: string = serializeCsp()): string {
  const match = CHARSET_META_PATTERN.exec(html);
  if (!match) throw new Error('index.html has no <meta charset> to place the Content-Security-Policy after.');
  const end = match.index + match[0].length;
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
  return `${html.slice(0, end)}\n    ${meta}${html.slice(end)}`;
}

/**
 * Adds the policy to the built index.html. Build only: the dev server injects
 * inline scripts that this policy would block.
 */
export function cspPlugin(): Plugin {
  return {
    name: 'epoxy-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html: string) => injectCspMeta(html)
    }
  };
}

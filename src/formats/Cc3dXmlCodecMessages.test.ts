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

/** The reason a level file is refused reads in the language of the player, never as parser or exception text. */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n, t } from '../i18n/I18nManager';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { decodeCc3dFiles, type Cc3dFile } from './Cc3dXmlCodec';

/** One broken file per kind of fault, with the reason a French player reads. */
const FAULTS: ReadonlyArray<[string, string]> = [
  ['<map', 'le fichier est tronqué'],
  ['<map></other>', 'une balise est mal écrite'],
  ['<map width=3></map>', 'un attribut est mal écrit'],
  ['<map name="&nothing;"></map>', 'un caractère spécial est mal écrit'],
  ['<map></map><map></map>', "la structure du fichier n'est pas valide"]
];

function messageFor(file: Cc3dFile): string {
  const [failure] = decodeCc3dFiles([file], 'Pack').failures;
  return t(failure.error.key, { ...failure.error.params });
}

beforeEach(() => {
  loadTestConfigs();
  i18n.setLocale('fr');
});

afterAll(() => {
  i18n.setLocale('en');
});

describe('the message of a level file that is refused', () => {
  it.each(FAULTS)('says in French what is wrong with %s', (xml, reason) => {
    expect(messageFor({ name: '1.xml', bytes: xml })).toContain(`XML valide : ${reason} (`);
  });

  it.each([
    ['<'],
    ['<?xml version="1.0"?>'],
    ['<!'],
    ['<!-'],
    ['<![CD'],
    ['<map'],
    ['<map '],
    ['<map na'],
    ['<map name'],
    ['<map name='],
    ['<map name="a'],
    ['<map name="a" /'],
    ['<map></'],
    ['<map></ma'],
    ['<map></map']
  ])('says a file that stops at %s is cut short', (xml) => {
    expect(messageFor({ name: '1.xml', bytes: xml })).toContain('le fichier est tronqué (');
  });

  it('gives logs and tools the English reason and the file name', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const [failure] = decodeCc3dFiles([{ name: '7.xml', bytes: '<map></other>' }], 'Pack').failures;
    expect(failure.error.message).toContain('unexpected closing tag other');
    expect(logged).toHaveBeenCalledWith('CC3D import failed:', '7.xml', failure.error);
    logged.mockRestore();
  });

  it('keeps the text of an exception out of the message', () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken: Cc3dFile = {
      name: '1.xml',
      get bytes(): string {
        throw new TypeError('internal reader failure');
      }
    };
    expect(messageFor(broken)).toBe("Le fichier n'a pas pu être lu : la structure du fichier n'est pas valide.");
    expect(decodeCc3dFiles([broken], 'Pack').failures[0].error.message).toContain('internal reader failure');
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});

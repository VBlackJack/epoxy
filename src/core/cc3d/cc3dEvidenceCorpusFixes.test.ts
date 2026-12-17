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

import { beforeEach, describe, it, vi } from 'vitest';

vi.mock('../../audio/AudioManager', () => import('../../test/silentAudio'));

import { loadTestConfigs } from '../../test/loadTestConfigs';
import { expectAgree } from './cc3dEvidenceAsserts';
import { device, holdDoor, plate, room, withMob } from './cc3dEvidenceRig';
import type { GlyphMeaning } from './cc3dTestMaps';

/**
 * Regression cases for the mechanics the CC3D corpus random walks exposed: block timing on ice, plate and toggle control timing,
 * hold doors settling at the end of the tick, and a monster stopped on a teleport pad. Each map is hand built and played move by move
 * on the CC3D engine and on its conversion, the two being compared after every move.
 */

beforeEach(() => {
  loadTestConfigs();
});

const GLYPHS: Record<string, GlyphMeaning> = {
  q: device('toggle_control', { color: 'red' }),
  '=': plate('red'),
  d: holdDoor('red'),
  J: { stack: [{ kind: 'toggle_door', open: false, color: 'red' }] },
  S: withMob({}, { kind: 'screamer', dir: 'E' }),
  P: withMob({}, { kind: 'snappy', dir: 'E' }),
  B: withMob({}, { kind: 'nibble', dir: 'E' }),
  W: withMob({}, { kind: 'bouncer', dir: 'W' }),
  K: { mob: { kind: 'block_dirt' } },
  Z: { mob: { kind: 'block_ice' } },
  x: device('clone_switch'),
  m: withMob(device('clone_machine', { dir: 'E' }), { kind: 'block_dirt' }),
  n: withMob(device('clone_machine', { dir: 'E' }), { kind: 'block_ice' }),
  t: { stack: [{ kind: 'teleport_red' }] }
};

/** A case: the interior rows of the room (the player at the top left) and one letter per move. */
type Case = [rows: string[], moves: string];

function expectAll(cases: readonly Case[]): void {
  for (const [rows, moves] of cases) {
    expectAgree({ rows: room(...rows), moves, glyphs: GLYPHS });
  }
}

describe('CC3D corpus fixes', () => {
  it('a block sliding on ice is not pushed again until its slide step is over, and an ice block moves a ready block of its chain', () => {
    // Walks with blocks and ice: the player (or an ice block) pushes a block that is still in its two-tick slide step, a block pushed by
    // a sliding block onto ice starts its own slide step, and a sliding block that is ready is pushed along by an ice block.
    expectAll([
      [['@IIZII.KI', '.ZIIZIKII', 'IIIIIIKI.'], 'EENNWWNNSEWNSS'],
      [['@I.KIIZZI', 'ZZIZIZIII', '..ZIIIZKI'], 'SEWNEENESESENE'],
      [['@ZIZIIKII', 'IIZ.ZKKZ.', 'KIK.I.ZII'], 'SSWSWWWWSNSWEW'],
      [['@ZIIZIKII', 'KZZIIIIIK', 'I.IIZKIKK'], 'ENESWEWWSESNNN'],
      [['@IZIIZIII', 'IIKIIIKZI', 'KIKIIKZZI'], 'SNWENESWNWENWE'],
      [['@ZIIIKIII', 'I#KKKIIII', 'ZKKIIZIZI'], 'NENESNWWSNWEWE'],
      [['@#ZIIKIII', 'KZIZIZIII', 'I#IKKIIII'], 'WSSEWNNEEWNWEE'],
      [['@IZIIZIII', 'KIZKIIIIZ', 'ZIZII#KII'], 'NENWENSWNEWWWN'],
      [['@IZIZIIII', 'IIIIIIKIZ', '#IZIZI###'], 'SNENNESEWWESSN'],
      [['@ZIIZIZII', 'ZIKKIKZZ#', 'IZKZZZIIK'], 'WSNEEWWSEEESEE']
    ]);
  });

  it('a block let out of a clone machine onto ice takes the same two-tick slide steps', () => {
    expectAll([
      [['@xmIIII.'], 'EEEE'],
      [['@xnIIII.'], 'EE'],
      [['@xmIIII.'], 'E'],
      [['@xmIIII.', '.........'], 'EW'],
      [['@IIIII', 'InIZII', 'xImnII'], 'SSENNNNNNS'],
      [['@IIIxx', 'xnIIII', 'IIKIZI'], 'EEWWEWNWNN']
    ]);
  });

  it('a pressure plate and a toggle control work when the player step onto them ends, not when it starts', () => {
    expectAll([
      [['@IIqqq', 'IIqJIW', 'IWJIII'], 'NEWESEEWESEESE'],
      [['@WIIdq', 'I=JWIq', 'Wq=qSd'], 'SWEWNENEEWNWWN'],
      [['@qIq=I', '=qWJII', 'd=Jd=d'], 'EWESEESSSWESNN'],
      [['@qdIIS', 'JqIIqS', 'IddWIJ'], 'SNSSWSESWSSSNE'],
      [['@..IJI', 'qJWIJJ', 'IJqIqI'], 'NWESWSWENSESWS'],
      [['@.JqII', 'qqSIqI', 'qI..qI'], 'NWNSNEEENNNEWE'],
      [['@I.IIS', 'qJqJIq', 'I..qIJ'], 'SENEWEWESSWENS'],
      [['@IqIqI', 'IJqWII', 'WqqSJS'], 'WSESSNSSEWSWEW']
    ]);
  });

  it('a hold door settles at the end of the tick: a monster still finds it open in the tick the player leaves its plate', () => {
    expectAll([
      [['@....Idd', '..=d.SSd'], 'NESENN'],
      [['@W=IdSd', '=dIdddW'], 'SNSNSS']
    ]);
  });

  it('a monster that lands on a teleport pad whose twin is occupied decides again on its next turn', () => {
    expectAll([
      [['@S.tSt', '..tISS'], 'NEWNNW'],
      [['@S.S.tS', 't.Sttt.'], 'WWNESW'],
      [['@Stt.tSS', 'I..tS...'], 'NWSSEE'],
      [['@tSt.WS', 'WW.SStI'], 'WSEENS']
    ]);
  });

  it('a snappy or a nibble near teleport pads plays as in CC3D (a blocked forced exit starts no rest)', () => {
    expectAll([
      [['@P.tSt', '..tISS'], 'NEWNNW'],
      [['@P.tSt', '..tIPS'], 'NEWNNWSE'],
      [['@B.tSt', '..tISS'], 'NEWNNW'],
      [['@tPt.WP', 'WW.SStI'], 'WSEENS'],
      [['@PtPt.', '.tBtB.'], 'EESSEE']
    ]);
  });
});

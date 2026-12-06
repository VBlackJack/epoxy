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

/**
 * A CC2 level opened in the editor keeps its cc2 record while the map is unchanged (the editor document holds none, so
 * the record is reattached from the level it was opened from), and drops it, so the level plays with CC1 rules, once
 * the map changed.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../audio/AudioManager', () => import('../test/silentAudio'));
vi.mock('../ui/confirmDialog', () => ({ confirmDialog: vi.fn() }));
vi.mock('../ui/saveIntoDialog', () => ({ askSaveInto: vi.fn(async () => null) }));

import { GameEngine } from '../core/GameEngine';
import type { EpoxyContext } from '../core/epoxy/epoxyWorld';
import type { CompiledLevel } from '../core/types';
import { cc2GridHash, convertCc2Map } from '../formats/cc2ToEpoxy';
import { makeMap, modTile, player, put } from '../formats/cc2TestMaps';
import { ROOM_ROW, room } from '../test/cc2Room';
import { loadTestConfigs } from '../test/loadTestConfigs';
import { confirmDialog } from '../ui/confirmDialog';
import { askSaveInto } from '../ui/saveIntoDialog';
import { draftOffer, levelFingerprint, type EditorDraft } from './editorDraft';
import { documentFromLevel, levelFromDocument } from './editorLevelIo';
import { SaveFlow, type SaveFlowHost } from './editorSaveFlow';
import { keepsCc2Record, levelMapChanged, prepareLevelForSave } from './saveTarget';

const CONTEXT = { id: 'saved', number: 1, password: 'TEST', fallbackTitle: 'Saved' };
const TEXTS = { title: 'Original', hint: '' };
const IMPORT_WIDTH = 6;
const IMPORT_HEIGHT = 4;
const SHA_BYTES = 32;
/** The CC2 railroad tile code, and a modifier holding one track segment. */
const CC2_TRACK_CODE = 0x4f;
const CC2_TRACK_SEGMENT_MASK = 0x11;

beforeEach(() => loadTestConfigs());

/** A CC2 import: every field the round trip must carry, with its own hash. */
function cc2Level(): CompiledLevel {
  const level = room({
    mode: 'cc2',
    terrain: { '3,3': 'signal_plate', '5,3': 'signal_gate_or_cc2', '6,6': 'rail_junction', '9,9': 'door_red' },
    entities: [
      { type: 'dirt_block', x: 4, y: 7, dir: 'E' },
      { type: 'bug', x: 8, y: 7, dir: 'N' }
    ],
    chipsRequired: 2
  });
  level.rulesFlavor = 'cc';
  level.customTitle = 'Original';
  level.cellEdges = [{ x: 7, y: 4, sides: ['N', 'W'] }, { x: 8, y: 4, sides: [], canopy: true }];
  level.underlays = [{ x: 9, y: 9, terrain: 'pressure_plate_red' }];
  level.signalLinks = [{ fromX: 3, fromY: 3, toX: 5, toY: 3 }];
  level.extraPlayers = [{ x: 3, y: 9, dir: 'E', character: 'melinda' }];
  level.railTracks = [{ x: 6, y: 6, mask: 5 }];
  level.cc2 = { ...(level.cc2 as NonNullable<CompiledLevel['cc2']>), gridHash: cc2GridHash(level) };
  return level;
}

/** The level as the editor exports it after the document round trip (no cc2 record). */
function exported(level: CompiledLevel): CompiledLevel {
  return levelFromDocument(documentFromLevel(level, TEXTS), CONTEXT);
}

describe('keepsCc2Record', () => {
  it('holds when the round trip only sorts the signal links (an orange button wired before a plate)', () => {
    const original = cc2Level();
    original.signalLinks = [{ fromX: 5, fromY: 3, toX: 9, toY: 9 }, { fromX: 3, fromY: 3, toX: 5, toY: 3 }];
    const draft = exported(original);
    expect(draft.signalLinks?.[0]).toEqual({ fromX: 3, fromY: 3, toX: 5, toY: 3 });
    // The ordered grid hash sees the sorted links as a change; the record must hold anyway.
    expect(cc2GridHash(original)).not.toBe(cc2GridHash(draft));
    expect(keepsCc2Record(original, draft)).toBe(true);
  });

  it('holds for an untouched CC2 level through the document round trip', () => {
    const original = cc2Level();
    const draft = exported(original);
    expect(draft.cc2).toBeUndefined();
    expect(levelMapChanged(original, draft)).toBe(false);
    expect(cc2GridHash(original)).toBe(cc2GridHash(draft));
    expect(keepsCc2Record(original, draft)).toBe(true);
  });

  it('holds for a fresh CC2 import that has an empty rail tile and a real one', () => {
    const map = makeMap(IMPORT_WIDTH, IMPORT_HEIGHT, [
      player(0, 0),
      put(1, 0, modTile(CC2_TRACK_CODE, 0)),
      put(2, 0, modTile(CC2_TRACK_CODE, CC2_TRACK_SEGMENT_MASK))
    ]);
    const original = convertCc2Map(map, { file: 'one.c2m', order: 1, sha256: 'ab'.repeat(SHA_BYTES) }).level;
    expect(original.cc2).toBeDefined();
    const draft = exported(original);
    expect(levelMapChanged(original, draft)).toBe(false);
    expect(keepsCc2Record(original, draft)).toBe(true);
  });

  it('is false without an original, or for a level with no cc2 record', () => {
    const level = cc2Level();
    expect(keepsCc2Record(null, exported(level))).toBe(false);
    const native = { ...level };
    delete native.cc2;
    expect(keepsCc2Record(native, exported(native))).toBe(false);
  });

  it('keeps the record when only the title, the hint or the time limit changed', () => {
    const original = cc2Level();
    for (const edit of [{ customTitle: 'Renamed' }, { customHint: 'A hint' }, { timeLimitSeconds: 300 }]) {
      const prepared = prepareLevelForSave({ ...exported(original), ...edit }, original, TEXTS);
      expect(prepared.mapChanged).toBe(false);
      expect(prepared.level.cc2).toBe(original.cc2);
    }
  });

  it('drops the record on a terrain change', () => {
    const original = cc2Level();
    const draft = exported(original);
    draft.terrain[8][8] = 'wall';
    expect(prepareLevelForSave(draft, original, TEXTS).level.cc2).toBeUndefined();
  });

  it('drops the record when the entities are reordered (same set, other order)', () => {
    const original = cc2Level();
    const draft = exported(original);
    draft.entities = [...draft.entities].reverse();
    expect(levelMapChanged(original, draft)).toBe(false);
    expect(keepsCc2Record(original, draft)).toBe(false);
    expect(prepareLevelForSave(draft, original, TEXTS).level.cc2).toBeUndefined();
  });

  it('drops the record on a chipsRequired change', () => {
    const original = cc2Level();
    const draft = { ...exported(original), chipsRequired: 3 };
    expect(prepareLevelForSave(draft, original, TEXTS).level.cc2).toBeUndefined();
  });

  it('drops the record on a ruleset change', () => {
    const original = cc2Level();
    const draft: CompiledLevel = { ...exported(original), ruleset: 'lynx' };
    expect(levelMapChanged(original, draft)).toBe(true);
    expect(prepareLevelForSave(draft, original, TEXTS).level.cc2).toBeUndefined();
  });
});

describe('the engine a saved CC2 level runs on', () => {
  const CLONER_X = 5;
  const BUTTON_X = 8;
  const BUTTON_Y = 8;

  function machineLevel(): CompiledLevel {
    const level = room({
      mode: 'cc2',
      terrain: { [`${CLONER_X},${ROOM_ROW}`]: 'clone_machine', [`${BUTTON_X},${BUTTON_Y}`]: 'button_red' },
      entities: [{ type: 'dirt_block', x: CLONER_X, y: ROOM_ROW, dir: 'E' }]
    });
    level.rulesFlavor = 'cc';
    level.cc2 = { ...(level.cc2 as NonNullable<CompiledLevel['cc2']>), gridHash: cc2GridHash(level) };
    return level;
  }

  /** True when pressing the unlinked red button lets the template out and leaves a fresh one (the CC2 engine). */
  function cloneKeepsTemplateSlot(level: CompiledLevel): boolean {
    const engine = new GameEngine();
    engine.loadLevel(level);
    const before = engine.getEntities().find((e) => e.x === CLONER_X && e.y === ROOM_ROW);
    (engine as unknown as { ctx: EpoxyContext }).ctx.triggerButton(BUTTON_X, BUTTON_Y, 'trigger_cloner');
    const slot = engine.getEntities().find((e) => e.x === CLONER_X && e.y === ROOM_ROW);
    return before !== undefined && slot !== undefined && slot.uid !== before.uid;
  }

  it('still clones as CC2 after a save with no map edit, and as classic after a terrain edit', () => {
    const original = machineLevel();
    expect(cloneKeepsTemplateSlot(original)).toBe(true);
    const untouched = prepareLevelForSave(exported(original), original, TEXTS).level;
    expect(untouched.cc2).toBeDefined();
    expect(cloneKeepsTemplateSlot(untouched)).toBe(true);
    const edit = exported(original);
    edit.terrain[10][10] = 'wall';
    const edited = prepareLevelForSave(edit, original, TEXTS).level;
    expect(edited.cc2).toBeUndefined();
    expect(cloneKeepsTemplateSlot(edited)).toBe(false);
  });
});

describe('the draft of a CC2 level', () => {
  it('gives the draft level of an untouched CC2 level its record', () => {
    const source = cc2Level();
    const kept = prepareLevelForSave(exported(source), source, TEXTS).level;
    expect(kept.cc2).toBe(source.cc2);
    // Without the record the draft could never equal its source; with it, only the editor's own bookkeeping differs.
    const draftLevel: CompiledLevel = { ...kept, id: source.id, password: source.password, customTitle: source.customTitle };
    delete draftLevel.customHint;
    const draft = { level: draftLevel, baseHash: levelFingerprint(source) } as unknown as EditorDraft;
    expect(draftOffer(draft, source)).toBe('identical');
    const dropped = { ...draftLevel };
    delete dropped.cc2;
    expect(draftOffer({ ...draft, level: dropped }, source)).toBe('restore');
  });
});

describe('the save confirmation when the map change drops the CC2 rules', () => {
  function flow(original: CompiledLevel, current: CompiledLevel): SaveFlow {
    const host: SaveFlowHost = {
      isCc3d: () => false,
      exportCompiledLevel: () => current,
      formatIssues: () => '',
      setStatusText: () => undefined,
      loadGeneration: () => 1,
      source: () => ({ packId: null, levelId: null }),
      password: () => '',
      originalLevel: () => original,
      loadedTexts: () => TEXTS,
      packLabel: (pack) => pack.id,
      rebindAfterSave: () => undefined,
      editRevision: () => 0,
      refreshContext: () => undefined,
      onLevelSaved: () => undefined
    };
    return new SaveFlow(host);
  }

  beforeEach(() => {
    vi.mocked(confirmDialog).mockReset();
    vi.mocked(askSaveInto).mockClear();
  });

  it('cancel stops the save before any destination is asked', async () => {
    vi.mocked(confirmDialog).mockResolvedValue(false);
    const original = cc2Level();
    const edited = exported(original);
    edited.terrain[8][8] = 'wall';
    await flow(original, edited).run(false);
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(askSaveInto).not.toHaveBeenCalled();
  });

  it('accept goes on to the destination question', async () => {
    vi.mocked(confirmDialog).mockResolvedValue(true);
    const original = cc2Level();
    const edited = exported(original);
    edited.terrain[8][8] = 'wall';
    await flow(original, edited).run(false);
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(askSaveInto).toHaveBeenCalledTimes(1);
  });

  it('does not ask when the map is unchanged', async () => {
    const original = cc2Level();
    await flow(original, exported(original)).run(false);
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(askSaveInto).toHaveBeenCalledTimes(1);
  });
});

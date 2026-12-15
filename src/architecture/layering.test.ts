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

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Architecture guard (dependency free, no linter).
 *
 * 1. Layering: files under src/core/ must not import from src/ui/ or src/audio/.
 *    Known violations are listed in KNOWN_LAYERING_VIOLATIONS; the list may only shrink.
 * 2. Cycles: the src import graph has known strongly connected components
 *    (KNOWN_CYCLES, the largest being the 37-file epoxy engine cycle). No other cycle may
 *    appear and the known ones may only shrink.
 *
 * When a change removes a violation or shrinks a cycle, update the lists below.
 */

const SRC_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CORE_DIR = 'core';
const FORBIDDEN_FROM_CORE = ['ui', 'audio'] as const;
const TEST_FILE_SUFFIX = '.test.ts';
const TEST_HELPER_DIR = 'test';
const SOURCE_EXTENSION = '.ts';
const INDEX_FILE = 'index.ts';
const EDGE_SEPARATOR = ' -> ';

/** Sanity floors: a broken scanner must not pass silently. */
const MIN_CORE_SUBDIRECTORIES_REACHED = 2;
const MIN_IMPORTS_FOUND = 500;
const MIN_FILES_SCANNED = 200;

/** Sorted "from -> to" pairs (src-relative, POSIX separators). */
const KNOWN_LAYERING_VIOLATIONS: readonly string[] = [
  'core/GameEngine.ts -> audio/AudioManager.ts',
  'core/cc3d/Cc3dEngine.ts -> audio/AudioManager.ts',
  'core/cc3d/Cc3dEngine.ts -> audio/stepTerrain.ts',
  'core/engineSimHash.ts -> ui/replaySchedule.ts',
  'core/epoxy/epoxyBlocks.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyCc2Items.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyCharges.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyDevices.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyDynamite.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyLasers.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyLoadBombs.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyMonsters.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyPlayer.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyPlayer.ts -> audio/stepTerrain.ts',
  'core/epoxy/epoxyRailsCc2.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyRollingBall.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyShots.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyTeleports.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyWard.ts -> audio/AudioManager.ts',
  'core/epoxy/epoxyWorld.ts -> audio/AudioManager.ts',
  'core/lynx/LynxEngine.ts -> audio/AudioManager.ts',
  'core/lynx/LynxEngine.ts -> audio/stepTerrain.ts',
];

/** Known import cycles: sorted src-relative members of each, the largest first. */
const KNOWN_CYCLES: readonly (readonly string[])[] = [
  [
    'audio/AudioManager.ts',
    'config/ConfigRegistry.ts',
    'core/EdgeRules.ts',
    'core/RulesetFeatures.ts',
    'core/blockChains.ts',
    'core/cc3d/cc3dToEpoxy.ts',
    'core/epoxy/epoxyArrowBlocks.ts',
    'core/epoxy/epoxyBlocks.ts',
    'core/epoxy/epoxyCc2Items.ts',
    'core/epoxy/epoxyCharges.ts',
    'core/epoxy/epoxyDevices.ts',
    'core/epoxy/epoxyDynamite.ts',
    'core/epoxy/epoxyEmulation.ts',
    'core/epoxy/epoxyEntityIndex.ts',
    'core/epoxy/epoxyForceCycle.ts',
    'core/epoxy/epoxyFrames.ts',
    'core/epoxy/epoxyLasers.ts',
    'core/epoxy/epoxyLurkers.ts',
    'core/epoxy/epoxyMirrors.ts',
    'core/epoxy/epoxyMonsters.ts',
    'core/epoxy/epoxyPlayer.ts',
    'core/epoxy/epoxyRails.ts',
    'core/epoxy/epoxyRailsCc2.ts',
    'core/epoxy/epoxyRollingBall.ts',
    'core/epoxy/epoxyShots.ts',
    'core/epoxy/epoxySignals.ts',
    'core/epoxy/epoxySteering.ts',
    'core/epoxy/epoxySwivels.ts',
    'core/epoxy/epoxyTeleports.ts',
    'core/epoxy/epoxyTurrets.ts',
    'core/epoxy/epoxyWard.ts',
    'core/epoxy/epoxyWorld.ts',
    'formats/DatCodec.ts',
    'packs/cc3dMigration.ts',
    'packs/packJson.ts',
    'packs/shareLink.ts',
    'storage/LevelPackStorage.ts',
  ],
  [
    'render/styles/runeward/runewardBlocks.ts',
    'render/styles/runeward/runewardCc2.ts',
    'render/styles/runeward/runewardDevices.ts',
    'render/styles/runeward/runewardHazards.ts',
    'render/styles/runeward/runewardItems.ts',
    'render/styles/runeward/runewardMarks.ts',
    'render/styles/runeward/runewardMechanisms.ts',
    'render/styles/runeward/runewardMonsters.ts',
    'render/styles/runeward/runewardPainters.ts',
    'render/styles/runeward/runewardTiles.ts',
    'render/styles/runeward/runewardWired.ts',
  ],
  [
    'editor/cellDescription.ts',
    'editor/editorKeyboard.ts',
    'editor/editorTools.ts',
    'editor/extraPlayerEdits.ts',
    'editor/mapEdits.ts',
    'editor/railTrackEdits.ts',
  ],
  [
    'editor/LevelEditor.ts',
    'editor/editorDraftSession.ts',
    'editor/editorFileImport.ts',
    'editor/editorSaveFlow.ts',
  ],
  [
    'core/cc3d/model.ts',
    'core/types.ts',
  ],
  [
    'config/ConfigValidation.ts',
    'core/signalLinks.ts',
  ],
  [
    'ui/cc2Import.ts',
    'ui/cc3dImport.ts',
  ],
  [
    'ui/walkForecast.ts',
    'ui/walkSandbox.ts',
  ],
];

function toPosix(path: string): string {
  return path.split('\\').join('/');
}

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === TEST_HELPER_DIR && dir === SRC_ROOT) continue;
      listSourceFiles(full, out);
    } else if (name.endsWith(SOURCE_EXTENSION) && !name.endsWith(TEST_FILE_SUFFIX) && !name.endsWith('.d.ts')) {
      out.push(toPosix(relative(SRC_ROOT, full)));
    }
  }
  return out.sort();
}

const IMPORT_PATTERNS: readonly RegExp[] = [
  /\b(?:import|export)\s[^'";]*?\sfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
];

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

function extractSpecifiers(source: string): string[] {
  const code = stripComments(source);
  const found = new Set<string>();
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of code.matchAll(pattern)) found.add(match[1]);
  }
  return [...found].filter((spec) => spec.startsWith('.'));
}

interface ImportGraph {
  readonly files: readonly string[];
  readonly edges: ReadonlyMap<string, readonly string[]>;
  readonly importCount: number;
}

function buildGraph(): ImportGraph {
  const files = listSourceFiles(SRC_ROOT);
  const known = new Set(files);
  const edges = new Map<string, string[]>();
  let importCount = 0;
  for (const file of files) {
    const source = readFileSync(join(SRC_ROOT, file), 'utf8');
    const targets = new Set<string>();
    for (const spec of extractSpecifiers(source)) {
      importCount++;
      const base = toPosix(relative(SRC_ROOT, resolve(SRC_ROOT, dirname(file), spec)));
      const stem = base.replace(/\.js$/, '');
      for (const candidate of [`${stem}${SOURCE_EXTENSION}`, `${stem}/${INDEX_FILE}`]) {
        if (known.has(candidate)) {
          targets.add(candidate);
          break;
        }
      }
    }
    edges.set(file, [...targets].sort());
  }
  return { files, edges, importCount };
}

/** Tarjan strongly connected components; returns components with at least two members. */
function findCycles(graph: ImportGraph): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const visit = (node: string): void => {
    index.set(node, counter);
    low.set(node, counter);
    counter++;
    stack.push(node);
    onStack.add(node);
    for (const next of graph.edges.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node)!, low.get(next)!));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node)!, index.get(next)!));
      }
    }
    if (low.get(node) === index.get(node)) {
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== node);
      if (component.length > 1) cycles.push(component.sort());
    }
  };

  for (const file of graph.files) if (!index.has(file)) visit(file);
  return cycles.sort((a, b) => b.length - a.length);
}

function coreViolations(graph: ImportGraph): string[] {
  const out: string[] = [];
  for (const [from, targets] of graph.edges) {
    if (!from.startsWith(`${CORE_DIR}/`)) continue;
    for (const to of targets) {
      if (FORBIDDEN_FROM_CORE.some((layer) => to.startsWith(`${layer}/`))) {
        out.push(`${from}${EDGE_SEPARATOR}${to}`);
      }
    }
  }
  return out.sort();
}

const graph = buildGraph();

describe('architecture guard', () => {
  it('scans enough of the source tree to be trusted', () => {
    const coreSubdirectories = new Set(
      graph.files
        .filter((file) => file.startsWith(`${CORE_DIR}/`))
        .map((file) => file.split('/'))
        .filter((parts) => parts.length > 2)
        .map((parts) => parts[1]),
    );
    expect(coreSubdirectories.size).toBeGreaterThanOrEqual(MIN_CORE_SUBDIRECTORIES_REACHED);
    expect(graph.files.length).toBeGreaterThanOrEqual(MIN_FILES_SCANNED);
    expect(graph.importCount).toBeGreaterThanOrEqual(MIN_IMPORTS_FOUND);
    expect(graph.files.some((file) => file.endsWith(TEST_FILE_SUFFIX))).toBe(false);
  });

  it('keeps src/core free of new imports from src/ui or src/audio', () => {
    const actual = coreViolations(graph);
    const known = new Set(KNOWN_LAYERING_VIOLATIONS);
    const added = actual.filter((edge) => !known.has(edge));
    const removed = KNOWN_LAYERING_VIOLATIONS.filter((edge) => !actual.includes(edge));
    expect(added, 'new layering violations (core must not import ui or audio)').toEqual([]);
    expect(removed, 'violations fixed: remove them from KNOWN_LAYERING_VIOLATIONS').toEqual([]);
  });

  it('keeps the known import cycles from growing and asks for the list to shrink with them', () => {
    const cycles = findCycles(graph);
    const owner = new Map<string, number>();
    KNOWN_CYCLES.forEach((cycle, position) => cycle.forEach((file) => owner.set(file, position)));
    const foreign = cycles.filter((cycle) => !cycle.some((file) => owner.has(file)));
    expect(foreign.map((cycle) => cycle.join(', ')), 'new import cycles').toEqual([]);

    const grown: string[] = [];
    const shrunk: string[] = [];
    const split: string[] = [];
    KNOWN_CYCLES.forEach((known, position) => {
      const matching = cycles.filter((cycle) => cycle.some((file) => owner.get(file) === position));
      if (matching.length > 1) split.push(known[0]);
      const members = new Set(matching.flat());
      for (const file of members) if (owner.get(file) !== position) grown.push(file);
      for (const file of known) if (!members.has(file)) shrunk.push(file);
    });
    expect(grown.sort(), 'files joined a known cycle').toEqual([]);
    expect(split, 'a known cycle split: update KNOWN_CYCLES').toEqual([]);
    expect(shrunk.sort(), 'files left their cycle: remove them from KNOWN_CYCLES').toEqual([]);
  });
});

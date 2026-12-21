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

import { END_TICK_KIND, FUZZ_MODES, type FuzzMode, type MapRecord } from './runner';

/** The JSON and Markdown forms of a differential fuzz run, and the comparison of two runs. No time, no duration: two runs of the same code are identical. */

export interface FuzzReport {
  seedStart: number;
  seedCount: number;
  moves: number;
  modes: FuzzMode[];
  maps: MapRecord[];
}

const NEWLINE = '\n';
const LISTED_SEEDS_PER_LINE = 20;

/** One map per line, so that a diff of two files shows the maps that changed. */
export function toJson(report: FuzzReport): string {
  const { maps, ...head } = report;
  const lines = maps.map((map) => JSON.stringify(map));
  return `${JSON.stringify(head).slice(0, -1)},"maps":[${NEWLINE}${lines.join(`,${NEWLINE}`)}${NEWLINE}]}${NEWLINE}`;
}

function table(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number>>): string[] {
  return [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.join(' | ')} |`)];
}

function seedLines(seeds: readonly number[]): string[] {
  if (seeds.length === 0) return ['none'];
  const lines: string[] = [];
  for (let i = 0; i < seeds.length; i += LISTED_SEEDS_PER_LINE) lines.push(seeds.slice(i, i + LISTED_SEEDS_PER_LINE).join(' '));
  return lines;
}

/** A disagreement: a mismatch that is neither an engine exception nor the known earlier end of a level (`end_tick`). */
function disagrees(map: MapRecord, mode: FuzzMode): boolean {
  const mismatch = map.results[mode]?.mismatch;
  return mismatch !== undefined && mismatch !== null && mismatch.kind !== 'exception' && mismatch.kind !== END_TICK_KIND;
}

function endsEarly(map: MapRecord, mode: FuzzMode): boolean {
  return map.results[mode]?.mismatch?.kind === END_TICK_KIND;
}

function threw(map: MapRecord, mode: FuzzMode): boolean {
  return map.results[mode]?.mismatch?.kind === 'exception';
}

function countBy<T>(list: readonly T[], keyOf: (item: T) => string): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const item of list) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

export function toMarkdown(report: FuzzReport): string {
  const { maps, modes } = report;
  const exact = maps.filter((map) => map.verdict === 'exact');
  const approx = maps.filter((map) => map.verdict === 'approx');
  const failed = maps.filter((map) => map.verdict === 'failed');
  const lines = [
    '# CC3D differential fuzz',
    '',
    `Seeds ${report.seedStart} to ${report.seedStart + report.seedCount - 1}, ${report.moves} moves per map.`,
    'Mismatches leave out `end_tick` (Epoxy ends the level at the start of the last step, same end), counted apart.',
    '',
    ...table(
      ['mode', 'maps', 'exact', 'approx', 'mismatches', 'on exact', 'on approx', 'end_tick only', 'early pickup seen', 'mismatches after clock drift', 'conversion failures', 'exceptions', 'monster timing stops', 'looping stops'],
      modes.map((mode) => [
        mode,
        maps.length,
        exact.length,
        approx.length,
        maps.filter((map) => disagrees(map, mode)).length,
        exact.filter((map) => disagrees(map, mode)).length,
        approx.filter((map) => disagrees(map, mode)).length,
        maps.filter((map) => endsEarly(map, mode)).length,
        maps.filter((map) => map.results[mode]?.earlyPickup === true).length,
        maps.filter((map) => disagrees(map, mode) && map.results[mode]?.clockDrift !== undefined).length,
        failed.length,
        maps.filter((map) => threw(map, mode)).length,
        maps.filter((map) => map.results[mode]?.stop === 'monster_timing').length,
        maps.filter((map) => map.results[mode]?.stop === 'looping').length
      ])
    )
  ];
  if (failed.length > 0) lines.push('', '## Conversion failures', '', ...failed.map((map) => `- ${map.seed}: ${map.failure ?? ''}`));
  const features = [...new Set(maps.flatMap((map) => map.features))].sort();
  lines.push(
    '',
    '## Mismatches on exact maps by feature (a map counts once for each of its features)',
    '',
    ...table(
      ['feature', 'exact maps', ...modes],
      features.map((feature) => {
        const holding = exact.filter((map) => map.features.includes(feature));
        return [feature, holding.length, ...modes.map((mode) => holding.filter((map) => disagrees(map, mode)).length)];
      })
    )
  );
  for (const mode of modes) {
    const bad = exact.filter((map) => disagrees(map, mode) || threw(map, mode));
    lines.push('', `## ${mode}: exact maps that disagree`, '');
    lines.push(countBy(bad, (map) => map.results[mode]?.mismatch?.kind ?? '').map(([kind, count]) => `${kind} ${count}`).join(', ') || 'none');
    lines.push('', ...seedLines(bad.map((map) => map.seed)));
    const exceptions = maps.filter((map) => threw(map, mode));
    if (exceptions.length > 0) lines.push('', `Exceptions (${mode}):`, ...exceptions.map((map) => `- ${map.seed}: ${map.results[mode]?.mismatch?.detail ?? ''}`));
  }
  return `${lines.join(NEWLINE)}${NEWLINE}`;
}

export interface ModeComparison {
  mode: FuzzMode;
  /** Maps exact now with a mismatch they did not have in the baseline: these block a change. */
  newOnExact: number[];
  /** Maps with a mismatch in the baseline and none now. */
  fixed: number[];
  /** Maps mismatching in both, at another place or in another way. */
  moved: number[];
  /** Maps where the known earlier end (`end_tick`) appeared, went or moved. */
  endTickChanged: number[];
}

export interface ReportComparison {
  /** Maps present in both reports. */
  compared: number;
  verdictChanged: Array<{ seed: number; from: string; to: string }>;
  modes: ModeComparison[];
}

export function compareReports(baseline: FuzzReport, current: FuzzReport): ReportComparison {
  const before = new Map(baseline.maps.map((map) => [map.seed, map]));
  const pairs = current.maps.flatMap((now) => {
    const then = before.get(now.seed);
    return then ? [{ then, now }] : [];
  });
  return {
    compared: pairs.length,
    verdictChanged: pairs.filter(({ then, now }) => then.verdict !== now.verdict).map(({ then, now }) => ({ seed: now.seed, from: then.verdict, to: now.verdict })),
    modes: FUZZ_MODES.filter((mode) => current.modes.includes(mode) && baseline.modes.includes(mode)).map((mode) => {
      const had = (map: MapRecord): boolean => disagrees(map, mode) || threw(map, mode);
      const endOf = (map: MapRecord): string => (endsEarly(map, mode) ? JSON.stringify(map.results[mode]?.mismatch) : '');
      const seeds = (keep: (then: MapRecord, now: MapRecord) => boolean): number[] => pairs.filter(({ then, now }) => keep(then, now)).map(({ now }) => now.seed);
      return {
        mode,
        newOnExact: seeds((then, now) => now.verdict === 'exact' && had(now) && !had(then)),
        fixed: seeds((then, now) => had(then) && !had(now) && now.verdict !== 'failed'),
        moved: seeds((then, now) => had(then) && had(now) && JSON.stringify(then.results[mode]?.mismatch) !== JSON.stringify(now.results[mode]?.mismatch)),
        endTickChanged: seeds((then, now) => endOf(then) !== endOf(now))
      };
    })
  };
}

export function comparisonMarkdown(comparison: ReportComparison): string {
  const lines = ['# Against the baseline', '', `Maps compared: ${comparison.compared}.`];
  for (const mode of comparison.modes) {
    lines.push('', `## ${mode.mode}`, '', `New mismatches on exact maps (${mode.newOnExact.length}):`, ...seedLines(mode.newOnExact));
    lines.push('', `Fixed (${mode.fixed.length}):`, ...seedLines(mode.fixed), '', `Still mismatching, differently (${mode.moved.length}):`, ...seedLines(mode.moved));
    lines.push('', `Earlier end appeared, went or moved (${mode.endTickChanged.length}):`, ...seedLines(mode.endTickChanged));
  }
  lines.push('', `## Verdict changed (${comparison.verdictChanged.length})`, '');
  lines.push(...(comparison.verdictChanged.length === 0 ? ['none'] : comparison.verdictChanged.map((change) => `- ${change.seed}: ${change.from} -> ${change.to}`)));
  return `${lines.join(NEWLINE)}${NEWLINE}`;
}

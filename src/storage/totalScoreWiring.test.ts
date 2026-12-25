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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('main.ts total score wiring', () => {
  const source = readFileSync(resolve(__dirname, '../main.ts'), 'utf8');

  it('carries the stored total between reading the saves and the first level start', () => {
    const from = source.indexOf('public async init(): Promise<void> {');
    const to = source.indexOf('private createPlaytest()');
    expect(from).toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    const body = source.slice(from, to);
    const load = body.indexOf('this.endlessFlow.loadSavedRun()');
    const carry = body.indexOf('this.engine.carryTotalScore(');
    const start = body.indexOf('this.startLevelByIndex(');
    expect(load).toBeGreaterThan(-1);
    expect(carry).toBeGreaterThan(load);
    expect(start).toBeGreaterThan(carry);
    expect(body).toMatch(
      /this\.engine\.carryTotalScore\(\s*totalScoreAtStart\(\s*savedRun\?\.totalScore\s*\?\?\s*null,\s*this\.savedTotalScore\(\)\s*\)\s*\)/
    );
  });

  it('reads the stored total from the save slots', () => {
    const from = source.indexOf('private savedTotalScore(): number | null {');
    expect(from).toBeGreaterThan(-1);
    const end = source.slice(from).search(/\r?\n {2}\}\r?\n/);
    expect(end).toBeGreaterThan(-1);
    expect(source.slice(from, from + end)).toMatch(/resumeTotalScore\(\s*packId,\s*\.\.\.this\.readSaveSlots\(/);
  });

  const methodBody = (signature: string): string => {
    const from = source.indexOf(signature);
    expect(from).toBeGreaterThan(-1);
    const end = source.slice(from).search(/\r?\n {2}\}\r?\n/);
    expect(end).toBeGreaterThan(-1);
    return source.slice(from, from + end);
  };

  it('saves the slot at a player win, after the total and the record are settled', () => {
    const body = methodBody('private bindEngineCallbacks(): void {');
    const carry = body.indexOf('this.engine.carryTotalScore(');
    const record = body.indexOf('this.recordHighScore(');
    const save = body.indexOf('this.saveWonProgress(level)');
    expect(carry).toBeGreaterThan(-1);
    expect(record).toBeGreaterThan(carry);
    expect(save).toBeGreaterThan(record);
    expect(body).toMatch(
      /if \(source === 'player' && !this\.isTestPlaying\(\) && !this\.isEndlessActive\(\)\) this\.saveWonProgress\(level\);/
    );
    const won = methodBody('private saveWonProgress(level: CompiledLevel): void {');
    expect(won).toMatch(/levelIndexAfterWin\(this\.levelOnScreen\(level\)/);
    expect(won).toMatch(/this\.saveProgress\(index\)/);
    expect(won).toMatch(/ending\?\.kind === 'remaining' \? ending\.index : null/);
  });

  it('writes the level index it is given into the slot', () => {
    const body = methodBody('private saveProgress(');
    const from = body.indexOf('JSON.stringify(');
    expect(from).toBeGreaterThan(-1);
    const json = body.slice(from);
    expect(json).toMatch(/\blevelIndex,/);
    expect(json).toMatch(/ConfigRegistry\.getLevels\(\)\[levelIndex\]\?\.id/);
    expect(json).not.toContain('this.currentLevelIndex');
  });

  it('saves the slot again on a restart, outside endless mode and test play', () => {
    const body = methodBody('private restartLevel(): void {');
    expect(body).toMatch(
      /!this\.isTestPlaying\(\) && !this\.isEndlessActive\(\) && isActivePackLevel\([^\r\n]*\) \{\s*this\.saveProgress\(\);/
    );
    expect(body.indexOf('this.saveProgress()')).toBeGreaterThan(body.indexOf('this.loadPlayLevel('));
  });

  it('wraps a Tile World replay in the replay score keeper and settles it when none starts', () => {
    const body = methodBody('private startTwsReplay(');
    expect(body).toMatch(
      /this\.replayScore\.begin\(this\.engine, this\.engine\.getLevel\(\)\.id, \(\) => \{\s*started = this\.loadRun\(/
    );
    expect(body).toMatch(/else this\.replayScore\.settle\(\);/);
  });

  it('tells the keeper of a load that succeeded and gives a Tile World run the total shown before it', () => {
    const body = methodBody('private loadRun(');
    expect(body).toContain('this.twsRun.begin(solution, this.replayScore.shownTotal());');
    const loaded = body.indexOf('this.replayScore.loaded(level.id);');
    expect(loaded).toBeGreaterThan(body.indexOf('engine.loadLevel(level);'));
    expect(loaded).toBeGreaterThan(body.indexOf('solution.load(engine, level);'));
  });

  it('settles the keeper only at a win of the player', () => {
    expect(methodBody('private bindEngineCallbacks(): void {')).toMatch(
      /this\.replayScore\.won\(this\.engine\);\s*\} else if \(!this\.twsRun\.seeded\(\)\) \{\s*this\.replayScore\.settle\(\);/
    );
  });

  it('forgets the replay when a resumed run sets the total', () => {
    expect(source).toMatch(
      /restoreTotalScore: \(total\) => \{\s*this\.replayScore\.forget\(\);\s*this\.engine\.carryTotalScore\(total\);/
    );
  });
});

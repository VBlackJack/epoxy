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

/** main.ts boots the whole application on import, so the wiring of the time limit setting is read as text. */
const source = readFileSync(resolve(__dirname, '../main.ts'), 'utf8').replace(/\r\n/g, '\n');

function methodBody(signature: string): string {
  const from = source.indexOf(signature);
  expect(from).toBeGreaterThan(-1);
  const end = source.slice(from).search(/\n {2}\}\n/);
  expect(end).toBeGreaterThan(-1);
  return source.slice(from, from + end);
}

describe('main.ts time limit wiring', () => {
  it('keeps the test play as it is and the limit of the endless run, else follows the option and the replay', () => {
    const body = methodBody('private levelToPlay(');
    expect(body).toMatch(/if \(level === this\.testPlayLevel\) return level;\s*const source = timedSourceOf\(level\);/);
    expect(body).toContain('if (this.isEndlessActive() || this.playedPackId === BUILTIN_PACK_IDS.PROCEDURAL) return source;');
    expect(body).toContain('return !this.timeLimit.enabled || untimedReplay ? untimedCopyOf(source) : source;');
  });

  it('loads a start, a restart, a replay and a Tile World solution through levelToPlay', () => {
    expect(methodBody('private loadPlayableLevel(')).toContain('this.loadPlayLevel(this.levelToPlay(levels[this.currentLevelIndex]));');
    expect(methodBody('private restartLevel(): void {')).toContain('this.loadPlayLevel(this.levelToPlay(this.engine.getLevel()));');
    expect(methodBody('private startReplay(')).toContain('const level = this.levelToPlay(this.engine.getLevel(), untimed);');
    expect(methodBody('private startTwsReplay(')).toContain('this.loadRun(this.levelToPlay(this.engine.getLevel()), player)');
  });

  it('replays the run on screen as it was played and a stored replay as its record says', () => {
    expect(source).toContain("if (current.length > 0) this.startReplay(current, 'record', timedSourceOf(level) !== level);");
    expect(source).toContain("this.startReplay(this.storedReplayFor(level) || [], 'record', this.highScores[level.id]?.replayUntimed === true);");
    expect(source).toContain("startReplay: (moves, untimed) => this.startReplay(moves, 'record', untimed),");
  });

  it('gives the editor, the library, the rules line and the import check the stored level, with its limit', () => {
    expect(methodBody('private async syncEditorWithEngineLevel(')).toContain('const level = timedSourceOf(this.engine.getLevel());');
    expect(source).toContain('engineLevel: () => timedSourceOf(this.engine.getLevel()),');
    expect(methodBody('private updateHUD(): void {')).toContain('rulesLineText(timedSourceOf(lvl))');
    expect(source).toContain('importStartOutcome(() => timedSourceOf(this.engine.getLevel()),');
  });

  it('tells the records that the run was untimed', () => {
    const body = methodBody('private recordHighScore(');
    expect(body).toContain('const untimed = timedSourceOf(level) !== level;');
    expect(body).toContain('timedMoves, level, untimed);');
  });

  it('reads the setting before the first level starts, saves it and reads it back', () => {
    expect(methodBody('private applyDisplaySettings(')).toContain('this.timeLimit.load(savedSettings.timeLimitEnabled);');
    const display = source.indexOf('this.applyDisplaySettings(savedSettings);');
    expect(display).toBeGreaterThan(-1);
    expect(source.indexOf("this.startLevelByIndex(this.currentLevelIndex, true,")).toBeGreaterThan(display);
    expect(methodBody('private saveUserSettings(): void {')).toContain('timeLimitEnabled: this.timeLimit.enabled');
    expect(methodBody('private loadUserSettings(): UserSettings {')).toContain('timeLimitEnabled: parseTimeLimitEnabled(settings.timeLimitEnabled)');
  });
});

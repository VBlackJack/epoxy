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

import { t } from '../i18n/I18nManager';
import { ConfigRegistry } from '../config/ConfigRegistry';
import type { PlayEngine } from '../core/PlayEngine';
import type { TimedMove } from '../core/types';
import { createTwsPlayer, matchTwsRecord, TwsReplayPlayer } from '../core/cclp/twsReplay';
import { TwsParseError } from '../formats/TwsCodec';
import { TwsFiles } from '../storage/TwsFiles';
import { choiceDialog } from './choiceDialog';
import { confirmDialog } from './confirmDialog';
import { SolutionControl, TWS_FORGET_CHOICE, TWS_RELOAD_CHOICE, twsMatchMessageKey, twsParseRefusal } from './twsSolution';
import { loadTwsFileForPack, pickTwsFile, twsLoadMessage } from './twsLoadFlow';

/** The Solution button: shows the proven solution of a level, or the Tile World solution of its pack, after a confirmation. */

/** What the Solution flow asks of the shell; every member is read when the flow acts. */
export interface TwsSolutionFlowHost {
  /** The engine of the level on screen, which changes with every level. */
  engine(): PlayEngine;
  twsPackId(): string | null;
  solutionControl(): SolutionControl;
  showStatus(message: string): void;
  updateHUD(): void;
  /** Reloads the level and plays the keys of a Tile World record; false when the run did not start. */
  startTwsReplay(player: TwsReplayPlayer): boolean;
  startReplay(moves: TimedMove[]): void;
  /** The proven solution of the level on screen, or null when it has none. */
  playableSolution(): TimedMove[] | null;
  /** Tells the playtest recorder that the player looked at the solution. */
  playtestSolutionViewed(): void;
}

export class TwsSolutionFlow {
  constructor(private readonly host: TwsSolutionFlowHost) {}

  /** The Solution button: what it does depends on the level (see solutionControlState). */
  async showSolution(): Promise<void> {
    const control = this.host.solutionControl();
    switch (control.action) {
      case 'tws':
        return this.showTwsSolution();
      case 'offer_load':
        return this.offerTwsFile();
      case 'loading':
        this.host.showStatus(t('hud.messages.tws_loading.label'));
        return;
      case 'error':
        return this.resolveTwsError();
      case 'none':
        this.host.showStatus(t(control.titleKey, control.titleParams));
        return;
      case 'stored':
        return this.showStoredSolution();
    }
  }

  /** Asks for a Tile World solution file for the pack of the level on screen, then loads it. */
  private async offerTwsFile(): Promise<void> {
    const packId = this.host.twsPackId();
    if (packId === null) return;
    const confirmed = await confirmDialog({
      title: t('app.confirm.title.label'),
      message: t('hud.messages.tws_offer_load.label'),
      confirmLabel: t('app.confirm.tws_load.action'),
      cancelLabel: t('app.confirm.cancel.action')
    });
    if (!confirmed) return;
    // No other await before the picker opens: a browser only opens it for a gesture that is still fresh.
    await this.loadTwsFile(packId, await pickTwsFile());
  }

  /** Loads a picked file for a pack and says what came of it. The file belongs to the pack, wherever the player is now. */
  private async loadTwsFile(packId: string, file: File | null): Promise<void> {
    if (file === null) return;
    const levels = ConfigRegistry.getAllPacks().find((pack) => pack.id === packId)?.levels ?? [];
    const result = await loadTwsFileForPack(packId, levels, file);
    this.host.showStatus(twsLoadMessage(result));
    this.host.updateHUD();
  }

  /** A stored file the reader refuses: says why and offers to forget it or to load another. */
  private async resolveTwsError(): Promise<void> {
    const packId = this.host.twsPackId();
    const file = packId === null ? undefined : TwsFiles.peek(packId);
    if (packId === null || file?.kind !== 'error') return;
    const refusal = twsParseRefusal(file.code, ConfigRegistry.getGame().twsReplay);
    await this.chooseForgetOrReload(packId, t(refusal.errorKey, refusal.params));
  }

  /** The dialog that follows a refused file: forget it, or load another. */
  private async chooseForgetOrReload(packId: string, message: string): Promise<void> {
    const answer = await choiceDialog({
      title: t('app.confirm.title.label'),
      message,
      cancelLabel: t('app.confirm.cancel.action'),
      options: [
        { id: TWS_FORGET_CHOICE, label: t('app.packs.manager.tws_forget.action'), primary: true },
        { id: TWS_RELOAD_CHOICE, label: t('app.packs.manager.tws_load_other.action') }
      ]
    });
    if (answer === TWS_FORGET_CHOICE) {
      await TwsFiles.forget(packId);
      this.host.showStatus(t('app.packs.manager.toast.tws_forgotten.label'));
      this.host.updateHUD();
    } else if (answer === TWS_RELOAD_CHOICE) {
      await this.loadTwsFile(packId, await pickTwsFile());
    }
  }

  /** Restarts the level and plays the solution of the pack's Tile World file, after a confirmation. */
  private async showTwsSolution(): Promise<void> {
    const level = this.host.engine().getLevel();
    const packId = this.host.twsPackId();
    const file = packId === null ? undefined : TwsFiles.peek(packId);
    if (packId === null || file?.kind !== 'ready') return;
    const match = matchTwsRecord(file.index, level);
    if (match.kind === 'playable') {
      const confirmed = await confirmDialog({
        title: t('app.confirm.title.label'),
        message: t('hud.messages.solution_confirm.label'),
        confirmLabel: t('app.confirm.solution.action'),
        cancelLabel: t('app.confirm.cancel.action')
      });
      // The player may have moved on, or forgotten the file, while the question was open.
      const unchanged = this.host.engine().getLevel().id === level.id && this.host.twsPackId() === packId && TwsFiles.peek(packId) === file;
      if (!confirmed || !unchanged) return;
      let player: TwsReplayPlayer;
      try {
        player = createTwsPlayer(file.index, match.entry, ConfigRegistry.getGame().twsReplay);
      } catch (e) {
        if (!(e instanceof TwsParseError)) throw e;
        const refusal = twsParseRefusal(e.code, ConfigRegistry.getGame().twsReplay);
        await this.chooseForgetOrReload(packId, t(refusal.errorKey, refusal.params));
        return;
      }
      if (this.host.startTwsReplay(player)) {
        this.host.playtestSolutionViewed();
        this.host.showStatus(t('hud.messages.tws_playing.label'));
      }
      return;
    }
    this.host.showStatus(t(twsMatchMessageKey(match.kind), { number: level.number }));
  }

  /**
   * Restarts the level and plays its proven solution, after a confirmation
   * since progress in the level is lost. Levels without a stored solution
   * (imported packs) say so.
   */
  private async showStoredSolution(): Promise<void> {
    const moves = this.host.playableSolution();
    if (!moves) {
      this.host.showStatus(t('hud.messages.no_solution.label'));
      return;
    }
    const confirmed = await confirmDialog({
      title: t('app.confirm.title.label'),
      message: t('hud.messages.solution_confirm.label'),
      confirmLabel: t('app.confirm.solution.action'),
      cancelLabel: t('app.confirm.cancel.action')
    });
    if (!confirmed) return;
    this.host.playtestSolutionViewed();
    this.host.startReplay(moves);
    this.host.showStatus(t('hud.messages.solution_playing.label'));
  }
}

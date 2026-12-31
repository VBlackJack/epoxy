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

import { ConfigBundle, ConfigRegistry } from '../config/ConfigRegistry';
import audio from '../../public/configs/audio.json';
import datFormat from '../../public/configs/dat_format.json';
import game from '../../public/configs/game.json';
import campaign from '../../public/configs/campaign.json';
import excavationCampaign from '../../public/configs/excavation-campaign.json';
import excavationLevels from '../../public/configs/excavation-levels.json';
import citadelCampaign from '../../public/configs/citadel-campaign.json';
import citadelLevels from '../../public/configs/citadel-levels.json';
import ideasCampaign from '../../public/configs/ideas-campaign.json';
import ideasLevels from '../../public/configs/ideas-levels.json';
import dungeonCampaign from '../../public/configs/dungeon-campaign.json';
import dungeonLevels from '../../public/configs/dungeon-levels.json';
import icefieldCampaign from '../../public/configs/icefield-campaign.json';
import icefieldLevels from '../../public/configs/icefield-levels.json';
import observatoryCampaign from '../../public/configs/observatory-campaign.json';
import observatoryLevels from '../../public/configs/observatory-levels.json';
import worksCampaign from '../../public/configs/works-campaign.json';
import worksLevels from '../../public/configs/works-levels.json';
import volcanoCampaign from '../../public/configs/volcano-campaign.json';
import volcanoLevels from '../../public/configs/volcano-levels.json';
import marshCampaign from '../../public/configs/marsh-campaign.json';
import marshLevels from '../../public/configs/marsh-levels.json';
import stationCampaign from '../../public/configs/station-campaign.json';
import stationLevels from '../../public/configs/station-levels.json';
import powerCampaign from '../../public/configs/power-campaign.json';
import powerLevels from '../../public/configs/power-levels.json';
import laboratoryCampaign from '../../public/configs/laboratory-campaign.json';
import laboratoryLevels from '../../public/configs/laboratory-levels.json';
import treasureCampaign from '../../public/configs/treasure-campaign.json';
import treasureLevels from '../../public/configs/treasure-levels.json';
import tutorialCampaign from '../../public/configs/tutorial-campaign.json';
import tutorialLevels from '../../public/configs/tutorial-levels.json';
import levels from '../../public/configs/levels.json';
import monsters from '../../public/configs/monsters.json';
import motifs from '../../public/configs/motifs.json';
import motifAnnotations from '../../public/configs/motif-annotations.json';
import tiles from '../../public/configs/tiles.json';
import cc3dTiles from '../../public/configs/cc3d-tiles.json';
import cc2Tiles from '../../public/configs/cc2-tiles.json';

/** Returns a deep copy of the shipped configs, safe to mutate in a test. */
export function createTestBundle(): ConfigBundle {
  return structuredClone({
    game,
    tiles,
    cc3dTiles,
    cc2Tiles,
    monsters,
    audio,
    levels,
    campaign,
    excavationLevels,
    excavationCampaign,
    citadelLevels,
    citadelCampaign,
    ideasLevels,
    ideasCampaign,
    dungeonLevels,
    dungeonCampaign,
    icefieldLevels,
    icefieldCampaign,
    observatoryLevels,
    observatoryCampaign,
    worksLevels,
    worksCampaign,
    volcanoLevels,
    volcanoCampaign,
    marshLevels,
    marshCampaign,
    stationLevels,
    stationCampaign,
    powerLevels,
    powerCampaign,
    laboratoryLevels,
    laboratoryCampaign,
    treasureLevels,
    treasureCampaign,
    tutorialLevels,
    tutorialCampaign,
    datFormat,
    motifs,
    motifAnnotations
  }) as unknown as ConfigBundle;
}

/** Installs the shipped configs into the registry singleton. */
export function loadTestConfigs(): ConfigBundle {
  const bundle = createTestBundle();
  ConfigRegistry.applyConfigs(bundle);
  return bundle;
}

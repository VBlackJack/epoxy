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
 * The pilot levels as test material: the 60 rooms of a pack the game no longer ships, kept because the design
 * tests and tools run on them. Call loadTestConfigs first: the levels are compiled against the loaded configs.
 */

import { ConfigRegistry } from '../config/ConfigRegistry';
import { findPilotConfigErrors } from '../config/ConfigValidation';
import { RETIRED_PACK_IDS } from '../config/constants';
import { CampaignChapter, CampaignConfig, CompiledLevel, GameConfig, LevelBlueprint, PilotLevelsConfig } from '../core/types';
import campaignLevels from '../../public/configs/levels.json';
import pilotCampaign from './fixtures/pilot-campaign.json';
import pilotLevels from './fixtures/pilot-levels.json';

export const RETIRED_PILOT_PACK_ID = RETIRED_PACK_IDS[0];

/** Prefix every pilot level id carries. */
export const PILOT_LEVEL_ID_PREFIX = 'epoxy_p_';

const PILOT_LEVEL_COUNT = 60;

interface PilotCorpus {
  blueprints: LevelBlueprint[];
  chapters: CampaignChapter[];
  levels: CompiledLevel[];
}

/** One corpus per loaded configuration, so a level keeps its identity between two calls. */
const cache = new WeakMap<GameConfig, PilotCorpus>();

/** A broken fixture throws: an empty list would let the tests that loop over the levels pass. */
function corpus(): PilotCorpus {
  const game = ConfigRegistry.getGame();
  const known = cache.get(game);
  if (known) return known;
  const { levels: blueprints } = structuredClone(pilotLevels) as unknown as PilotLevelsConfig;
  const campaign = structuredClone(pilotCampaign) as unknown as CampaignConfig;
  const errors = findPilotConfigErrors(
    blueprints,
    campaign,
    campaignLevels.levels.map((level) => level.id),
    PILOT_LEVEL_ID_PREFIX
  );
  if (blueprints.length !== PILOT_LEVEL_COUNT) errors.push(`expected ${PILOT_LEVEL_COUNT} levels, found ${blueprints.length}`);
  if (errors.length > 0) throw new Error(`Pilot test levels: ${errors.join('; ')}`);
  const built = {
    blueprints,
    chapters: campaign.chapters,
    levels: blueprints.map((blueprint) => ConfigRegistry.compileBlueprint(blueprint))
  };
  cache.set(game, built);
  return built;
}

export function getPilotLevels(): CompiledLevel[] {
  return corpus().levels;
}

/** The blueprints as written, with their authoring fields such as reworkOf. */
export function getPilotBlueprints(): LevelBlueprint[] {
  return corpus().blueprints;
}

/** The chapters, in play order. */
export function getPilotChapters(): CampaignChapter[] {
  return corpus().chapters;
}

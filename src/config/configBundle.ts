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

import { ConfigBundle, ConfigRegistry } from './ConfigRegistry';

/**
 * The configs the page loaded, for the generator worker. The campaign
 * blueprints and chapters are left out (the generator never reads them); the merged piece
 * legend stands in for the levels legend.
 */
export function captureConfigBundle(): ConfigBundle {
  return {
    game: ConfigRegistry.getGame(),
    tiles: ConfigRegistry.getTiles(),
    cc3dTiles: ConfigRegistry.getCc3dTiles(),
    cc2Tiles: ConfigRegistry.getCc2Tiles(),
    monsters: ConfigRegistry.getMonsters(),
    audio: ConfigRegistry.getAudio(),
    levels: { legend: ConfigRegistry.getPieceLegend(), levels: [] },
    // No campaign levels travel with the bundle, so no chapter may refer to one.
    campaign: { chapters: [] },
    datFormat: ConfigRegistry.getDatFormat(),
    motifs: ConfigRegistry.getMotifs(),
    motifAnnotations: ConfigRegistry.getMotifAnnotations()
  };
}

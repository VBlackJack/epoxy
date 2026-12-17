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

import { CCX_EXTENSION } from '../formats/CcxCodec';
import { DAC_EXTENSION } from '../formats/DacConfig';

/** File names of a dat set (.dat/.ccl with their .dac, .ccx and .tws files). A leaf module: it imports no import flow. */

/** Extensions of the level files of a dat set. */
const DAT_LEVEL_EXTENSIONS: readonly string[] = ['.dat', '.ccl'];
/** Extension of the Tile World solution files, which a dat set never imports. */
export const TWS_EXTENSION = '.tws';
const DAT_SET_EXTENSIONS: readonly string[] = [...DAT_LEVEL_EXTENSIONS, DAC_EXTENSION, CCX_EXTENSION, TWS_EXTENSION];

/** True for a file that is a .dat or .ccl level file. */
export function isDatLevelFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return DAT_LEVEL_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** True for any file of a dat set: level file, .dac, .ccx or .tws. */
export function isDatSetFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return DAT_SET_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** True for the files that only accompany a level file: .dac, .ccx and .tws. */
export function isDatCompanionFileName(name: string): boolean {
  return isDatSetFileName(name) && !isDatLevelFileName(name);
}

/** True for a file a folder pick keeps for a dat set: level files, .dac and .ccx (solutions are loaded by hand). */
export function isDatFolderFileName(name: string): boolean {
  return isDatSetFileName(name) && !name.toLowerCase().endsWith(TWS_EXTENSION);
}

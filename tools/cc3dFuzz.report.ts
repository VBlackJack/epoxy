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
 * Differential fuzz of the CC3D converter: random small CC3D maps (src/test/cc3dDifferentialFuzz/generator.ts) played on the CC3D
 * engine and, converted, on the Epoxy engine, with the same moves. A new mismatch on a map whose conversion says "exact" blocks a
 * change. The modes and the meaning of "ready" are described in src/test/cc3dDifferentialFuzz/runner.ts.
 *
 *   CC3D_FUZZ_SEED_START  first seed (default 1); map i is the map of seed i
 *   CC3D_FUZZ_SEEDS       number of maps (default 2000)
 *   CC3D_FUZZ_FAMILY_SEEDS  maps of each family aimed at one mechanism, seeds 1 up (default 200; 0 leaves them out)
 *   CC3D_FUZZ_MOVES       moves per map (default 300)
 *   CC3D_FUZZ_MODES       comma list of plain, settle, lockstep, midstep, for both sets (default: the first three for the
 *                         base set, all four for the families)
 *   CC3D_FUZZ_OUT_DIR     where cc3d-fuzz.json and cc3d-fuzz.md go (default: local/cc3d-fuzz under the repository)
 *   CC3D_FUZZ_BASELINE    a cc3d-fuzz.json of another run: cc3d-fuzz-compare.md lists the new mismatches on exact maps, the fixed
 *                         ones and the changed verdicts
 *   CC3D_FUZZ_REPLAY      a seed: nothing else is run; the map, the presses and the frames around its first mismatch are written
 *                         to replay-<seed>-<mode>.txt, in the first mode of CC3D_FUZZ_MODES (default lockstep)
 *
 * The seed range is split between this file and cc3dFuzzSecond.report.ts, one per vitest worker; the shard that finishes last
 * writes the merged report.
 *
 * Run with:
 *   npm run report:cc3d-fuzz
 */

import { it, vi } from 'vitest';

vi.mock('../src/audio/AudioManager', () => import('../src/test/silentAudio'));

import { runShard } from './cc3dFuzzRun';

it('plays random CC3D maps and their conversions (first shard)', () => runShard(0));

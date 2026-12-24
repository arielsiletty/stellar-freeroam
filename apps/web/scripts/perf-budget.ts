/**
 * Hard performance-budget gate used by CI.
 *
 * Run from the repository root:
 *   node apps/web/scripts/perf-budget.ts
 *
 * Checks the configured polygon / draw-call / material / frame-time ceilings,
 * quality-tier ordering, the 30 FPS fallback delay and the shipped audio asset
 * budget. Geometry-level triangle and draw-call counts are asserted by
 * `tests/world/budget.test.ts`; the browser frame probe lives in the E2E perf
 * suite. Any violation exits non-zero so CI fails closed.
 */
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, qualityProfiles } from '../src/core/config.ts';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(SCRIPT_DIR, '..');
const AUDIO_DIR = resolve(WEB_ROOT, 'public', 'audio');

const HARD_LIMITS = {
  maxTriangles: 2_400_000,
  maxDrawCalls: 400,
  maxMaterials: 40,
  frameBudgetMs: 16.6,
} as const;

const issues: string[] = [];

function check(condition: boolean, message: string): void {
  if (!condition) issues.push(message);
}

const budgets = config.budgets;
check(budgets.maxTriangles > 0 && budgets.maxTriangles <= HARD_LIMITS.maxTriangles, 'triangle budget exceeds 2.4M ceiling');
check(budgets.maxDrawCalls > 0 && budgets.maxDrawCalls <= HARD_LIMITS.maxDrawCalls, 'draw-call budget exceeds 400 ceiling');
check(budgets.maxMaterials > 0 && budgets.maxMaterials <= HARD_LIMITS.maxMaterials, 'material budget exceeds 40 ceiling');
check(budgets.frameBudgetMs > 0 && budgets.frameBudgetMs <= HARD_LIMITS.frameBudgetMs, 'frame p95 budget exceeds 16.6 ms');
check(budgets.targetFps === 60, 'target FPS must be 60');
check(budgets.fallbackFps === 30, 'fallback FPS must be 30');
check(config.fallback.triggerDelay >= 3, '30 FPS fallback must wait at least 3 seconds at the pixel-ratio floor');
check(config.fallback.frameDivisor >= 2, '30 FPS fallback must present at half rate');

const low = qualityProfiles.low;
const medium = qualityProfiles.medium;
const high = qualityProfiles.high;
check(low.drawDistance < medium.drawDistance && medium.drawDistance < high.drawDistance, 'draw distance must increase by tier');
check(low.particleBudget < medium.particleBudget && medium.particleBudget < high.particleBudget, 'particle budget must increase by tier');
check(low.pixelRatio <= medium.pixelRatio && medium.pixelRatio <= high.pixelRatio, 'pixel ratio must not decrease by tier');
check(low.msaa === false && medium.msaa === true, 'MSAA must be off on Low and on for Medium/High');
check(low.shadowsEnabled === false && medium.shadowsEnabled === true, 'shadows must be off on Low and on for Medium/High');
check(low.shadowMapSize <= medium.shadowMapSize && medium.shadowMapSize <= high.shadowMapSize, 'shadow map size must not decrease by tier');
for (const tier of ['low', 'medium', 'high'] as const) {
  const profile = qualityProfiles[tier];
  check(profile.shadowMapSize >= config.render.lowShadowMapSize && profile.shadowMapSize <= config.render.shadowMapSize, `${tier} shadow map out of bounds`);
  check(profile.drawDistance <= config.render.farPlane, `${tier} draw distance exceeds far plane`);
}

const expectedAudio = [
  config.audio.ambientUrl,
  ...Object.values(config.audio.sfxUrls),
].map((url) => url.split('/').pop() ?? url);
let audioFiles: string[] = [];
try {
  audioFiles = readdirSync(AUDIO_DIR).filter((name) => name.endsWith('.ogg'));
} catch {
  issues.push('missing public/audio directory');
}
for (const name of expectedAudio) {
  check(audioFiles.includes(name), `missing audio asset ${name}`);
}
const totalAudioBytes = audioFiles.reduce((sum, name) => sum + statSync(join(AUDIO_DIR, name)).size, 0);
check(totalAudioBytes > 0 && totalAudioBytes <= config.audio.maxAssetBytes, 'audio assets exceed 3 MB budget');

if (issues.length > 0) {
  console.error('Perf budget failed:');
  for (const issue of issues) console.error(`  - ${issue}`);
  process.exit(1);
}

const audioKb = Math.round(totalAudioBytes / 1024);
console.info(
  `Perf budget passed: triangles <= ${budgets.maxTriangles.toLocaleString('en-US')}, ` +
    `draw calls <= ${budgets.maxDrawCalls}, materials <= ${budgets.maxMaterials}, ` +
    `p95 <= ${budgets.frameBudgetMs} ms, fallback ${budgets.fallbackFps} FPS after ` +
    `${config.fallback.triggerDelay}s, audio ${audioKb} KB (${audioFiles.length} files).`,
);

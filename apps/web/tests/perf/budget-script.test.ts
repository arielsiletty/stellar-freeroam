import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { webRoot } from '../content/helpers';

const web = webRoot();
const repoRoot = resolve(web, '../..');

describe('performance budget script', () => {
  it('exits 0 and reports every hard budget', () => {
    const script = resolve(web, 'scripts/perf-budget.ts');
    const run = spawnSync(process.execPath, [script], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(run.status, run.stderr || run.stdout).toBe(0);
    expect(run.stdout).toContain('Perf budget passed:');
    expect(run.stdout).toContain('triangles <= 2,400,000');
    expect(run.stdout).toContain('draw calls <= 400');
    expect(run.stdout).toContain('materials <= 40');
    expect(run.stdout).toContain('p95 <= 16.6 ms');
    expect(run.stdout).toContain('fallback 30 FPS after 3s');
    expect(run.stderr).toBe('');
  });

  it('is exposed as the root perf:budget script and wired into CI', () => {
    const pkg: unknown = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
    const scripts =
      pkg !== null && typeof pkg === 'object' && 'scripts' in pkg
        ? (pkg as { scripts?: Record<string, unknown> }).scripts
        : undefined;
    expect(scripts?.['perf:budget']).toBe('node apps/web/scripts/perf-budget.ts');

    const workflow = readFileSync(resolve(repoRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(workflow).toMatch(/name: Perf budget\s+run: npm run perf:budget/u);
  });
});

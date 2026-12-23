import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { webRoot } from './helpers';

const web = webRoot();
const repoRoot = resolve(web, '../..');

describe('content lint script', () => {
  it('exits 0 and prints a validation summary', () => {
    const script = resolve(web, 'scripts/lint-content.ts');
    const run = spawnSync(process.execPath, [script], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(run.status, run.stderr || run.stdout).toBe(0);
    expect(run.stdout).toContain('Content lint passed:');
    expect(run.stdout).toContain('34 error keys');
    expect(run.stdout).toContain('27 glossary terms');
    expect(run.stdout).toContain('6 missions');
    expect(run.stdout).toContain('19 learning cards');
    expect(run.stderr).toBe('');
  });

  it('is exposed as the root content:lint script and wired into CI', () => {
    const pkg: unknown = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
    expect(pkg).toBeTypeOf('object');
    const scripts =
      pkg !== null && typeof pkg === 'object' && 'scripts' in pkg
        ? (pkg as { scripts?: Record<string, unknown> }).scripts
        : undefined;
    expect(scripts?.['content:lint']).toBe('node apps/web/scripts/lint-content.ts');

    const workflow = readFileSync(resolve(repoRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(workflow).toMatch(/name: Lint content\s+run: npm run content:lint/u);
  });
});

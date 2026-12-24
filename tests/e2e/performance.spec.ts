import { expect, test } from '@playwright/test';
import { getStats, startAdventure } from './helpers';

const TRIANGLES_BUDGET = 2_400_000;
const DRAW_CALLS_BUDGET = 400;
const MATERIALS_BUDGET = 40;

test.describe('performance budgets and quality modes', () => {
  test('reference scene stays inside hard budgets and exposes frame stats', async ({ page }) => {
    await startAdventure(page, { nickname: 'Perf Nova' });

    const stats = await getStats(page);
    expect(stats.physicsReady).toBe(true);
    expect(stats.width).toBeGreaterThan(0);
    expect(stats.height).toBeGreaterThan(0);
    expect(stats.pixelRatio).toBeGreaterThan(0);
    expect(stats.sceneTriangles).toBeGreaterThan(0);
    expect(stats.sceneTriangles).toBeLessThanOrEqual(TRIANGLES_BUDGET);
    // renderer.info also counts the shadow-map pass on Medium/High, so the
    // per-frame submitted count can be up to roughly twice the scene geometry.
    expect(stats.triangles).toBeGreaterThanOrEqual(stats.sceneTriangles);
    expect(stats.triangles).toBeLessThanOrEqual(TRIANGLES_BUDGET * 2);
    expect(stats.drawCalls).toBeGreaterThan(0);
    expect(stats.drawCalls).toBeLessThanOrEqual(DRAW_CALLS_BUDGET);
    expect(stats.uniqueMaterials).toBeGreaterThan(0);
    expect(stats.uniqueMaterials).toBeLessThanOrEqual(MATERIALS_BUDGET);
    expect(stats.lightCount).toBeLessThanOrEqual(2);
    expect(stats.chunkCount).toBeGreaterThan(0);
    expect(stats.colliderCount).toBeGreaterThan(0);
    expect(stats.buildingCount).toBeGreaterThan(0);

    await expect
      .poll(async () => (await getStats(page)).frameSampleCount, { timeout: 30_000 })
      .toBeGreaterThan(0);
    const sampled = await getStats(page);
    expect(sampled.frameP50Ms).toBeGreaterThan(0);
    expect(sampled.frameMeanMs).toBeGreaterThan(0);
    expect(sampled.frameP95Ms).toBeGreaterThanOrEqual(sampled.frameP50Ms);
    // Frame timings are informational on software WebGL (SwiftShader) and are
    // not a reference-hardware p95 assertion; see README limitations.
    expect(sampled.frameP95Ms).toBeGreaterThan(0);
  });

  test('quality tiers apply live and 30 FPS mode shows the fallback cue', async ({ page }) => {
    await startAdventure(page, { nickname: 'Tier Nova' });

    await page.keyboard.press('Escape');
    await expect(page.locator('section[data-screen="pause"]')).toBeVisible();
    await page
      .locator('section[data-screen="pause"]')
      .getByRole('button', { name: 'Settings' })
      .click();
    const settings = page.locator('section[data-screen="settings"]');
    await expect(settings).toBeVisible();

    const quality = settings.locator('select[name="quality"]');
    await quality.selectOption('low');
    await expect.poll(async () => (await getStats(page)).tier).toBe('low');
    expect((await getStats(page)).particleBudget).toBe(24);

    await quality.selectOption('high');
    await expect.poll(async () => (await getStats(page)).tier).toBe('high');
    expect((await getStats(page)).particleBudget).toBe(120);

    await quality.selectOption('medium');
    await expect.poll(async () => (await getStats(page)).tier).toBe('medium');
    expect((await getStats(page)).particleBudget).toBe(60);

    const performanceMode = settings.locator('select[name="performanceMode"]');
    await performanceMode.selectOption('30');
    await expect.poll(async () => (await getStats(page)).performanceMode).toBe('30');
    expect((await getStats(page)).performanceLocked30).toBe(true);

    await settings.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.locator('section[data-screen="pause"]')).toBeVisible();
    await page
      .locator('section[data-screen="pause"]')
      .getByRole('button', { name: 'Resume' })
      .click();
    await expect(page.locator('div.screen-frame[data-screen="game"]')).toBeVisible();
    await expect(page.getByTestId('hud-performance')).toContainText('30 FPS fallback');

    // Switching back to Auto clears the lock and the HUD cue.
    await page.keyboard.press('Escape');
    await page
      .locator('section[data-screen="pause"]')
      .getByRole('button', { name: 'Settings' })
      .click();
    await page.locator('section[data-screen="settings"] select[name="performanceMode"]').selectOption('auto');
    await expect.poll(async () => (await getStats(page)).performanceMode).toBe('auto');
    expect((await getStats(page)).performanceLocked30).toBe(false);
    await page
      .locator('section[data-screen="settings"]')
      .getByRole('button', { name: 'Back', exact: true })
      .click();
    await page
      .locator('section[data-screen="pause"]')
      .getByRole('button', { name: 'Resume' })
      .click();
    await expect(page.locator('div.screen-frame[data-screen="game"]')).toBeVisible();
    await expect(page.getByTestId('hud-performance')).toHaveCount(0);
  });
});

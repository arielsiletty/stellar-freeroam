import { expect, test } from '@playwright/test';
import {
  ALL_MISSIONS,
  completeChapterZeroMarkers,
  deployCounterAndInvoke,
  getMissions,
  getStats,
  openHistoryAndPaymentDetail,
  runInteractionAction,
  setMockLatency,
  startAdventure,
} from './helpers';

test.describe('mock-mode MVP flow', () => {
  test('boot → onboarding → chapters 0–3 → deploy → invoke', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });

    await startAdventure(page, { nickname: 'Pointer Nova' });
    await setMockLatency(page, 20);

    await completeChapterZeroMarkers(page, 'pointer');
    expect((await getMissions(page)).completed).toContain('bab-0-langkah-pertama');

    await runInteractionAction(page, 'friendbot-fountain', 'pointer');
    expect((await getMissions(page)).completed).toContain('bab-1-lahir-di-testnet');

    await runInteractionAction(page, 'post-office', 'pointer');
    expect((await getMissions(page)).completed).toContain('bab-2-kirim-kabar');

    await openHistoryAndPaymentDetail(page, 'pointer');
    const afterHistory = await getMissions(page);
    expect(afterHistory.completed).toContain('bab-3-lihat-buku-besar');
    expect(afterHistory.badges).toContain('badge.witness');

    await deployCounterAndInvoke(page, 'pointer');
    const finalMissions = await getMissions(page);
    for (const missionId of ALL_MISSIONS) {
      expect(finalMissions.completed).toContain(missionId);
    }
    for (const badge of [
      'badge.explorer',
      'badge.resident',
      'badge.courier',
      'badge.witness',
      'badge.builder',
      'badge.engineer',
    ]) {
      expect(finalMissions.badges).toContain(badge);
    }

    await expect.poll(async () => (await getStats(page)).contractCount, { timeout: 15_000 }).toBe(1);
    expect(errors).toEqual([]);
  });

  test('keyboard-only path completes chapters 0–5', async ({ page }) => {
    await startAdventure(page, { keyboard: true, nickname: 'Keyboard Nova' });
    await setMockLatency(page, 20);

    await completeChapterZeroMarkers(page, 'keyboard');
    await runInteractionAction(page, 'friendbot-fountain', 'keyboard');
    await runInteractionAction(page, 'post-office', 'keyboard');
    await openHistoryAndPaymentDetail(page, 'keyboard');
    await deployCounterAndInvoke(page, 'keyboard');

    const missions = await getMissions(page);
    for (const missionId of ALL_MISSIONS) {
      expect(missions.completed).toContain(missionId);
    }
    expect(missions.badges).toEqual(
      expect.arrayContaining([
        'badge.explorer',
        'badge.resident',
        'badge.courier',
        'badge.witness',
        'badge.builder',
        'badge.engineer',
      ]),
    );

    // The keyboard-only run never uses pointer clicks; the deterministic
    // teleport seam only replaces slow manual traversal between stations.
    await expect.poll(async () => (await getStats(page)).contractCount, { timeout: 15_000 }).toBe(1);
  });
});

import { expect, test } from '@playwright/test';
import {
  closeActionPanel,
  confirmAction,
  failNextMock,
  finishSuccessfulAction,
  getMissions,
  getStats,
  getWallet,
  openActionFrom,
  setMockLatency,
  setMockReachable,
  startAdventure,
  teleportToInteractable,
  waitForActionState,
} from './helpers';

test.describe('network failure and reset UX', () => {
  test('offline screen, failed retry, recovery and offline blockchain block', async ({
    page,
    context,
  }) => {
    await startAdventure(page, { nickname: 'Offline Nova' });
    await setMockLatency(page, 20);

    await setMockReachable(page, false);
    await context.setOffline(true);
    const offlineScreen = page.locator('section[data-screen="offline"]');
    await expect(offlineScreen).toBeVisible();
    await expect(offlineScreen.getByTestId('offline-status')).toContainText('Offline');

    await offlineScreen.getByRole('button', { name: 'Try again' }).click();
    await expect(offlineScreen.getByRole('alert')).toContainText(
      'cannot reach the Stellar testnet network',
    );
    await expect(offlineScreen).toBeVisible();

    // Restore connectivity and retry manually: the offline screen is dismissed.
    await setMockReachable(page, true);
    await context.setOffline(false);
    await offlineScreen.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('div.screen-frame[data-screen="game"]')).toBeVisible();
    await expect(offlineScreen).toBeHidden();
    await expect.poll(async () => (await getStats(page)).worldOffline).toBe(false);

    // Go offline again but choose to keep exploring: world turns grey/offline
    // and blockchain interactions are blocked with a clear notice.
    await setMockReachable(page, false);
    await context.setOffline(true);
    await expect(offlineScreen).toBeVisible();
    await offlineScreen.getByRole('button', { name: 'Continue offline' }).click();
    await expect(page.locator('div.screen-frame[data-screen="game"]')).toBeVisible();
    await expect.poll(async () => (await getStats(page)).worldOffline).toBe(true);

    await teleportToInteractable(page, 'friendbot-fountain');
    await page.keyboard.press('KeyE');
    await expect(page.locator('.action-panel')).toHaveCount(0);
    await expect(page.locator('[data-testid="tx-notice"]').first()).toContainText(
      'cannot reach the Stellar testnet network',
    );

    await setMockReachable(page, true);
    await context.setOffline(false);
    await expect.poll(async () => (await getStats(page)).worldOffline).toBe(false);
  });

  test('slow RPC shows in-progress state before settling on success', async ({ page }) => {
    await startAdventure(page, { nickname: 'Slow Nova' });
    await setMockLatency(page, 20);
    await openActionFrom(page, 'friendbot-fountain');
    await setMockLatency(page, 700);

    const startedAt = Date.now();
    await confirmAction(page, 'pointer');
    await expect(page.locator('.action-panel')).toHaveAttribute('data-action-phase', 'running');
    await waitForActionState(page, 'success');
    expect(Date.now() - startedAt).toBeGreaterThan(1_500);
    await finishSuccessfulAction(page, 'pointer');
    const wallet = await getWallet(page);
    expect(wallet.funded).toBe(true);
    expect(Number(wallet.balanceXlm)).toBeGreaterThan(0);
    await expect.poll(async () => (await getMissions(page)).completed).not.toContain(
      'bab-1-lahir-di-testnet',
    );
  });

  test('timeout keeps the hash and supports manual status check', async ({ page }) => {
    await startAdventure(page, { nickname: 'Timeout Nova' });
    await setMockLatency(page, 20);
    await failNextMock(page, 'timeout');

    await openActionFrom(page, 'friendbot-fountain');
    await confirmAction(page, 'pointer');
    await waitForActionState(page, 'unknown');

    const panel = page.locator('.action-panel');
    await expect(panel.getByRole('alert')).toContainText(
      'The network did not answer within the time limit',
    );
    await expect(panel.locator('.hash-row__value')).not.toHaveText('');
    await panel.getByRole('button', { name: 'Check status' }).click();
    await expect(panel).toContainText('The last check finished');
    await expect(panel).toHaveAttribute('data-action-state', 'unknown');
    await closeActionPanel(page, 'pointer');
    await expect(page.locator('.learning-card')).toHaveCount(0);
  });

  test('connection reset fails cleanly and a retry recovers', async ({ page }) => {
    await startAdventure(page, { nickname: 'Reset Nova' });
    await setMockLatency(page, 20);
    await failNextMock(page, 'unreachable');

    await openActionFrom(page, 'friendbot-fountain');
    await confirmAction(page, 'pointer');
    await waitForActionState(page, 'failed');
    const panel = page.locator('.action-panel');
    await expect(panel.getByRole('alert')).toContainText(
      'cannot reach the Stellar testnet network',
    );
    await closeActionPanel(page, 'pointer');

    await openActionFrom(page, 'friendbot-fountain');
    await confirmAction(page, 'pointer');
    await finishSuccessfulAction(page, 'pointer');
    const wallet = await getWallet(page);
    expect(wallet.funded).toBe(true);
    expect(Number(wallet.balanceXlm)).toBeGreaterThan(0);
    await expect(page.locator('.action-panel')).toHaveCount(0);
  });

  test('simulated testnet reset offer can be dismissed', async ({ page }) => {
    await startAdventure(page, { nickname: 'Offer Nova' });
    await page.evaluate(() => {
      const debug = window as unknown as {
        __stellarUi?: { controller: { offerTestnetReset(): void } };
      };
      debug.__stellarUi?.controller.offerTestnetReset();
    });
    const dialog = page.getByTestId('testnet-reset-offer');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Testnet account not found');
    await dialog.getByRole('button', { name: 'Stay in the city' }).click();
    await expect(dialog).toBeHidden();

    // Offer a reset again and confirm the explicit fresh-adventure path returns
    // to the title screen with a clean onboarding state.
    await page.evaluate(() => {
      const debug = window as unknown as {
        __stellarUi?: { controller: { offerTestnetReset(): void } };
      };
      debug.__stellarUi?.controller.offerTestnetReset();
    });
    await dialog.getByRole('button', { name: 'Start a new adventure' }).click();
    await expect(page.locator('section[data-screen="title"]')).toBeVisible();
  });
});

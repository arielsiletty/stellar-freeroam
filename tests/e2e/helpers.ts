import { expect, type Locator, type Page } from '@playwright/test';

export type InputMode = 'pointer' | 'keyboard';

export type MockFailureKind =
  | 'unfunded'
  | 'insufficient-balance'
  | 'destination-missing'
  | 'sequence-mismatch'
  | 'simulation-failed'
  | 'unreachable'
  | 'timeout';

export interface PerfStats {
  readonly tier: 'low' | 'medium' | 'high';
  readonly width: number;
  readonly height: number;
  readonly triangles: number;
  readonly sceneTriangles: number;
  readonly drawCalls: number;
  readonly uniqueMaterials: number;
  readonly msaaActive: boolean;
  readonly fxaaFallback: boolean;
  readonly pixelRatio: number;
  readonly adaptiveScale: number;
  readonly frameP50Ms: number;
  readonly frameP95Ms: number;
  readonly frameMeanMs: number;
  readonly frameMaxMs: number;
  readonly frameSampleCount: number;
  readonly performanceLocked30: boolean;
  readonly chunkCount: number;
  readonly visibleChunks: number;
  readonly buildingCount: number;
  readonly treeCount: number;
  readonly colliderCount: number;
  readonly staticTriangles: number;
  readonly lightCount: number;
  readonly physicsReady: boolean;
  readonly contractCount: number;
  readonly interactionId: string | null;
  readonly worldOffline: boolean;
  readonly performanceMode: 'auto' | '60' | '30';
  readonly particleBudget: number;
  readonly shadowsActive: boolean;
}

export interface MissionSnapshot {
  readonly completed: readonly string[];
  readonly active: string | null;
  readonly badges: readonly string[];
}

export const ALL_MISSIONS = [
  'bab-0-langkah-pertama',
  'bab-1-lahir-di-testnet',
  'bab-2-kirim-kabar',
  'bab-3-lihat-buku-besar',
  'bab-4-bengkel-kontrak',
  'bab-5-panggil-kontrak',
] as const;

/**
 * Headless CI runs on SwiftShader software WebGL. Rasterizing the open-world
 * reference scene in software takes seconds per frame, which makes scripted
 * gameplay impractical. Functional E2E tests therefore keep the full Three.js
 * scene graph, simulation and renderer.info counters intact and only replace
 * the final WebGL draw submission calls with no-ops. The renderer still counts
 * triangles, draw calls and materials, so budget assertions stay meaningful;
 * real-GPU frame timing remains a documented manual/live check.
 */
export async function installFastRenderer(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const names = [
      'drawArrays',
      'drawElements',
      'drawArraysInstanced',
      'drawElementsInstanced',
      'drawRangeElements',
    ];
    for (const ctor of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      const proto = ctor?.prototype as unknown as Record<string, unknown> | undefined;
      if (!proto) continue;
      for (const name of names) {
        if (typeof proto[name] === 'function') {
          proto[name] = () => undefined;
        }
      }
    }
  });
}

export async function bootToTitle(page: Page): Promise<void> {
  await installFastRenderer(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('section[data-screen="title"]')).toBeVisible({ timeout: 45_000 });
}

export async function tabUntilFocused(page: Page, target: Locator, maxTabs = 160): Promise<void> {
  for (let attempt = 0; attempt < maxTabs; attempt += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Target control was not reachable by Tab within the expected bound');
}

export async function startAdventure(
  page: Page,
  options: { readonly keyboard?: boolean; readonly nickname?: string } = {},
): Promise<void> {
  const keyboard = options.keyboard ?? false;
  const nickname = options.nickname ?? 'E2E Nova';
  await bootToTitle(page);

  const titleStart = page.locator('section[data-screen="title"] button.button--primary');
  if (keyboard) {
    await tabUntilFocused(page, titleStart);
    await page.keyboard.press('Enter');
  } else {
    await titleStart.click();
  }

  const onboarding = page.locator('section[data-screen="onboarding"]');
  await expect(onboarding).toBeVisible();
  const nicknameInput = onboarding.locator('input.text-input');
  const submit = onboarding.locator('button[type="submit"]');
  if (keyboard) {
    await tabUntilFocused(page, nicknameInput);
    await page.keyboard.type(nickname);
    await tabUntilFocused(page, submit);
    await page.keyboard.press('Enter');
  } else {
    await nicknameInput.fill(nickname);
    await submit.click();
  }

  await expect(page.locator('div.screen-frame[data-screen="game"]')).toBeVisible();
  await waitForGameReady(page);
}

export async function waitForGameReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const debug = window as unknown as {
        __stellarWorld?: { getStats(): { physicsReady: boolean } };
        __stellarUi?: {
          controller: {
            store: { wallet: { value: { address: string | null } } };
          };
          mock: unknown;
        };
      };
      const world = debug.__stellarWorld;
      const ui = debug.__stellarUi;
      return Boolean(
        world &&
          ui &&
          ui.mock !== null &&
          world.getStats().physicsReady &&
          ui.controller.store.wallet.value.address !== null,
      );
    },
    undefined,
    { timeout: 45_000, polling: 200 },
  );
}

export async function setMockLatency(page: Page, latencyMs: number): Promise<void> {
  await page.evaluate((ms) => {
    const debug = window as unknown as {
      __stellarUi?: { mock: { setLatency(latencyMs: number, jitterMs?: number): void } | null };
    };
    if (!debug.__stellarUi?.mock) throw new Error('Mock service handle unavailable');
    debug.__stellarUi.mock.setLatency(ms, 0);
  }, latencyMs);
}

export async function setMockReachable(page: Page, reachable: boolean): Promise<void> {
  await page.evaluate((value) => {
    const debug = window as unknown as {
      __stellarUi?: { mock: { setReachable(value: boolean): void } | null };
    };
    if (!debug.__stellarUi?.mock) throw new Error('Mock service handle unavailable');
    debug.__stellarUi.mock.setReachable(value);
  }, reachable);
}

export async function failNextMock(page: Page, failure: MockFailureKind): Promise<void> {
  await page.evaluate((kind) => {
    const debug = window as unknown as {
      __stellarUi?: { mock: { failNext(kind: string): void } | null };
    };
    if (!debug.__stellarUi?.mock) throw new Error('Mock service handle unavailable');
    debug.__stellarUi.mock.failNext(kind);
  }, failure);
}

export async function getStats(page: Page): Promise<PerfStats> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      __stellarWorld?: { getStats(): PerfStats };
    };
    if (!debug.__stellarWorld) throw new Error('World debug handle unavailable');
    return debug.__stellarWorld.getStats();
  });
}

export async function getMissions(page: Page): Promise<MissionSnapshot> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      __stellarUi?: {
        controller: {
          store: {
            missions: {
              value: {
                completed: readonly string[];
                active: string | null;
                badges: readonly string[];
              };
            };
          };
        };
      };
    };
    if (!debug.__stellarUi) throw new Error('UI debug handle unavailable');
    const value = debug.__stellarUi.controller.store.missions.value;
    return {
      completed: [...value.completed],
      active: value.active,
      badges: [...value.badges],
    };
  });
}

export async function inputIsLocked(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      __stellarUi?: { controller: { isInputLocked(): boolean } };
    };
    if (!debug.__stellarUi) throw new Error('UI debug handle unavailable');
    return debug.__stellarUi.controller.isInputLocked();
  });
}

export async function teleportToInteractable(page: Page, id: string): Promise<void> {
  const ok = await page.evaluate((target) => {
    const debug = window as unknown as {
      __stellarWorld?: { teleportToInteractable(id: string): boolean };
    };
    return debug.__stellarWorld?.teleportToInteractable(target) ?? false;
  }, id);
  expect(ok, `teleport seam should reach interactable ${id}`).toBe(true);
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const debug = window as unknown as {
            __stellarWorld?: { getStats(): { interactionId: string | null } };
          };
          return debug.__stellarWorld?.getStats().interactionId ?? null;
        }),
      { timeout: 5_000 },
    )
    .toBe(id);
  await expect(page.locator('[data-testid="hud-prompt"]')).toBeVisible();
}

export async function interactWith(page: Page, id: string): Promise<void> {
  await teleportToInteractable(page, id);
  await page.keyboard.press('KeyE');
}

export async function openActionFrom(page: Page, id: string): Promise<void> {
  await interactWith(page, id);
  await expect(page.locator('.action-panel')).toBeVisible();
}

export async function confirmAction(page: Page, mode: InputMode): Promise<void> {
  const panel = page.locator('.action-panel');
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-action-phase', 'preview');
  const hold = panel.locator('.hold-button');
  await expect(hold).toBeEnabled();
  if (mode === 'pointer') {
    await hold.hover();
    await page.mouse.down();
    await page.waitForTimeout(950);
    await page.mouse.up();
  } else {
    await tabUntilFocused(page, hold);
    await page.keyboard.down('Space');
    await page.waitForTimeout(950);
    await page.keyboard.up('Space');
  }
}

export async function waitForActionState(
  page: Page,
  state: 'success' | 'failed' | 'timeout' | 'unknown',
): Promise<void> {
  const panel = page.locator('.action-panel');
  await expect(panel).toHaveAttribute('data-action-state', state, { timeout: 30_000 });
  await expect(panel).toHaveAttribute('data-action-phase', 'done', { timeout: 30_000 });
}

export async function waitAndCloseLearningCard(page: Page, mode: InputMode): Promise<void> {
  const card = page.locator('.learning-card');
  await expect(card).toBeVisible({ timeout: 30_000 });
  if (mode === 'pointer') {
    await card.getByRole('button', { name: 'Close learning card' }).click();
    await expect(card).toBeHidden();
  } else {
    await page.keyboard.press('Escape');
    await expect(card).toBeHidden();
  }
}

export async function closeActionPanel(page: Page, mode: InputMode): Promise<void> {
  const panel = page.locator('.action-panel');
  if (!(await panel.isVisible())) return;
  if (mode === 'pointer') {
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(panel).toBeHidden();
  } else {
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  }
}

export async function finishSuccessfulAction(page: Page, mode: InputMode): Promise<void> {
  await waitForActionState(page, 'success');
  // Close the modal action panel first, then dismiss the learning card shown by
  // the successful transaction. Escape closes the action panel before the card.
  await closeActionPanel(page, mode);
  await waitAndCloseLearningCard(page, mode);
  const screen = await page.evaluate(() => {
    const debug = window as unknown as {
      __stellarUi?: { controller: { screen: { value: string } } };
    };
    return debug.__stellarUi?.controller.screen.value ?? null;
  });
  if (screen === 'game') {
    await expect.poll(() => inputIsLocked(page), { timeout: 5_000 }).toBe(false);
  }
}

export async function getWallet(
  page: Page,
): Promise<{ readonly address: string | null; readonly funded: boolean; readonly balanceXlm: string }> {
  return page.evaluate(() => {
    const debug = window as unknown as {
      __stellarUi?: {
        controller: {
          store: {
            wallet: {
              value: { address: string | null; funded: boolean; balanceXlm: string };
            };
          };
        };
      };
    };
    if (!debug.__stellarUi) throw new Error('UI debug handle unavailable');
    const value = debug.__stellarUi.controller.store.wallet.value;
    return { address: value.address, funded: value.funded, balanceXlm: value.balanceXlm };
  });
}

export async function runInteractionAction(
  page: Page,
  stationId: string,
  mode: InputMode,
): Promise<void> {
  await openActionFrom(page, stationId);
  await confirmAction(page, mode);
  await finishSuccessfulAction(page, mode);
}

export async function openHistoryAndPaymentDetail(page: Page, mode: InputMode): Promise<void> {
  await interactWith(page, 'ledger-tower');
  await expect(page.locator('section[data-screen="history"]')).toBeVisible();
  const detailsButton = page
    .locator('[data-testid="history-row"]')
    .first()
    .locator('.history-row__details-toggle button');
  await expect(detailsButton).toBeVisible();
  if (mode === 'pointer') {
    await detailsButton.click();
  } else {
    await tabUntilFocused(page, detailsButton);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('[data-testid="history-details"]').first()).toBeVisible();
  await waitAndCloseLearningCard(page, mode);
  if (mode === 'pointer') {
    await page.locator('section[data-screen="history"] header button').click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(page.locator('div.screen-frame[data-screen="game"]')).toBeVisible();
}

export async function openWorkshopReady(page: Page): Promise<void> {
  await interactWith(page, 'workshop');
  const workshop = page.locator('section[data-screen="workshop"]');
  await expect(workshop).toBeVisible();
  await expect(workshop.getByTestId('workshop-template-counter')).toBeVisible();
  await expect(workshop.getByTestId('workshop-wasm-state')).toHaveAttribute(
    'data-status',
    'verified',
    { timeout: 30_000 },
  );
  await expect(workshop.locator('#deploy-counter-owner')).not.toHaveValue('', {
    timeout: 15_000,
  });
}

export async function deployCounterAndInvoke(page: Page, mode: InputMode): Promise<void> {
  await openWorkshopReady(page);
  const workshop = page.locator('section[data-screen="workshop"]');
  const deploySubmit = workshop
    .locator('section[aria-labelledby="workshop-deploy-title"]')
    .locator('button[type="submit"]');
  if (mode === 'pointer') {
    await deploySubmit.click();
  } else {
    await tabUntilFocused(page, deploySubmit);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.action-panel')).toBeVisible({ timeout: 30_000 });
  await confirmAction(page, mode);
  await finishSuccessfulAction(page, mode);

  await expect(workshop.getByTestId('workshop-contract-option')).toBeVisible({
    timeout: 15_000,
  });
  const invokeButton = workshop.getByTestId('workshop-invoke-button');
  await expect(invokeButton).toBeVisible({ timeout: 15_000 });
  if (mode === 'pointer') {
    await invokeButton.click();
  } else {
    await tabUntilFocused(page, invokeButton);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.action-panel')).toBeVisible({ timeout: 30_000 });
  await confirmAction(page, mode);
  await finishSuccessfulAction(page, mode);
  await expect(workshop.getByTestId('workshop-readback')).toContainText('1', {
    timeout: 15_000,
  });
}

export async function completeChapterZeroMarkers(page: Page, mode: InputMode): Promise<void> {
  for (const marker of ['marker-1', 'marker-2', 'marker-3']) {
    await interactWith(page, marker);
  }
  await waitAndCloseLearningCard(page, mode);
  const missions = await getMissions(page);
  expect(missions.completed).toContain('bab-0-langkah-pertama');
}

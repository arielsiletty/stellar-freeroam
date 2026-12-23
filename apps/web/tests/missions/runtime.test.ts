import { afterEach, describe, expect, it, vi } from 'vitest';
import { config } from '@core/config';
import { MISSION_STORAGE_KEY, serializeMissionState, loadMissionState } from '@missions/state';
import {
  MemoryMissionStorage,
  createMissionHarness,
  settle,
  waitFor,
  type MissionHarness,
  type HarnessOptions,
} from './helpers';

const harnesses: MissionHarness[] = [];

function harness(options: HarnessOptions = {}): MissionHarness {
  const created = createMissionHarness(options);
  harnesses.push(created);
  return created;
}

afterEach(async () => {
  while (harnesses.length > 0) {
    harnesses.pop()?.dispose();
  }
  window.localStorage.clear();
  await settle();
});

const PROFILE = { nickname: 'Rina', bodyColor: 0x3366ff, accessory: 'none' } as const;

async function startGame(h: MissionHarness): Promise<void> {
  h.controller.startNewAdventure();
  h.controller.completeOnboarding(PROFILE);
  await waitFor(
    () => h.controller.screen.value === 'game' && h.store.wallet.value.address !== null,
    'game start',
  );
  await settle();
}

function interact(h: MissionHarness, id: string): void {
  h.bus.emit({ type: 'interact', id, verbKey: 'interact.use' });
}

async function touchMarkers(h: MissionHarness): Promise<void> {
  for (const id of ['marker-1', 'marker-2', 'marker-3']) interact(h, id);
  await settle();
}

function expectLockInSync(h: MissionHarness): void {
  expect(h.lockEvents.length).toBeGreaterThan(0);
  expect(h.lockEvents[h.lockEvents.length - 1]).toBe(h.controller.isInputLocked());
}

async function closeOverlays(h: MissionHarness): Promise<void> {
  h.controller.closeLearningCard();
  h.controller.closeAction();
  h.controller.dismissBadgeCelebration();
  await settle();
}

async function fundAccount(h: MissionHarness): Promise<void> {
  interact(h, 'friendbot-fountain');
  await waitFor(() => h.controller.action.value?.request.kind === 'fund', 'fund panel');
  await h.controller.startAction();
  await waitFor(() => h.controller.action.value?.state === 'success', 'fund success');
  await waitFor(() => h.store.wallet.value.funded, 'funded wallet');
  await settle();
}

describe('mission runtime chapters 0-3 on the mock service', () => {
  it('completes chapters 0 to 3 end to end with badges, hints and learning cards', async () => {
    const h = harness();
    const notices: string[] = [];
    h.bus.on('notice', (event) => notices.push(event.key));
    expect(h.store.missions.value.active).toBe('ch0');
    await startGame(h);

    expect(h.store.missions.value).toEqual({ completed: [], active: 'ch0', badges: [] });
    expect(h.controller.missionHint.value).toMatchObject({
      x: config.districtWorld.markerPositions[0]?.x,
      z: config.districtWorld.markerPositions[0]?.z,
      labelKey: 'hint.marker',
      shortHintKey: 'hint.ch0.short',
    });
    expectLockInSync(h);

    interact(h, 'marker-1');
    await settle();
    expect(h.controller.missionHint.value?.x).toBe(config.districtWorld.markerPositions[1]?.x);
    expect(h.store.missions.value.active).toBe('ch0');
    expect(h.controller.learning.value).toBeNull();

    interact(h, 'marker-2');
    await settle();
    expect(h.controller.missionHint.value?.z).toBe(config.districtWorld.markerPositions[2]?.z);
    expect(notices.filter((key) => key === 'hud.markerTouched')).toHaveLength(2);

    interact(h, 'marker-3');
    await settle();
    expect(h.store.missions.value).toEqual({
      completed: ['ch0'],
      active: 'ch1',
      badges: ['badge.explorer'],
    });
    expect(h.controller.badgeCelebration.value).toEqual({ badgeId: 'badge.explorer' });
    expect(notices).toContain('mission.rewardAwarded');
    expect(h.controller.learning.value?.card.id).toBe('lm.first-steps');
    expect(h.controller.learning.value?.collapsed).toBe(false);
    // Learning cards sit beside the world and never block movement.
    expect(h.controller.isInputLocked()).toBe(false);
    expectLockInSync(h);
    expect(h.controller.missionHint.value).toMatchObject({
      labelKey: 'district.friendbot.name',
      shortHintKey: 'hint.ch1.short',
    });
    h.controller.closeLearningCard();
    h.controller.dismissBadgeCelebration();
    await settle();

    interact(h, 'friendbot-fountain');
    await waitFor(() => h.controller.action.value?.request.kind === 'fund', 'fund panel');
    expect(h.controller.action.value?.request.values).toEqual({
      amount: config.network.friendbotAmountXlm,
    });
    expect(h.controller.isInputLocked()).toBe(true);
    expectLockInSync(h);
    await h.controller.startAction();
    await waitFor(() => h.controller.action.value?.state === 'success', 'fund success');
    await waitFor(() => h.store.wallet.value.funded, 'funded wallet');
    expect(h.store.wallet.value.balanceXlm).toBe(config.network.friendbotAmountXlm);
    await waitFor(() => h.store.missions.value.active === 'ch2', 'chapter 2 active');
    expect(h.store.missions.value.completed).toEqual(['ch0', 'ch1']);
    expect(h.store.missions.value.badges).toEqual(['badge.explorer', 'badge.resident']);
    expect(h.controller.badgeCelebration.value).toEqual({ badgeId: 'badge.resident' });
    await waitFor(() => h.controller.learning.value?.card.id === 'lm.account', 'account card');
    expect(h.controller.learning.value?.collapsed).toBe(false);
    expect(h.controller.learning.value?.card.behind?.hash).toBeTruthy();
    expect(h.controller.missionHint.value?.labelKey).toBe('district.post.name');
    expect(h.controller.history.value.some((entry) => entry.kind === 'fund' && entry.state === 'success')).toBe(
      true,
    );
    await closeOverlays(h);
    expect(h.controller.action.value).toBeNull();
    expect(h.controller.isInputLocked()).toBe(false);
    expectLockInSync(h);

    interact(h, 'post-office');
    await waitFor(() => h.controller.action.value?.request.kind === 'payment', 'payment panel');
    const paymentRequest = h.controller.action.value?.request;
    expect(paymentRequest?.amountXlm).toBe(config.missions.paymentAmountXlm);
    expect(paymentRequest?.previewErrorKey).toBeUndefined();
    expect(paymentRequest?.values?.['amount']).toBe(config.missions.paymentAmountXlm);
    expect(String(paymentRequest?.values?.['recipient'])).toContain('\u2026');
    expect(paymentRequest?.values?.['fee']).toBe('0.00001');
    await h.controller.startAction();
    await waitFor(() => h.controller.action.value?.state === 'success', 'payment success');
    await waitFor(() => h.store.wallet.value.balanceXlm === '9999', 'balance after payment');
    await waitFor(() => h.store.missions.value.active === 'ch3', 'chapter 3 active');
    expect(h.store.missions.value.completed).toEqual(['ch0', 'ch1', 'ch2']);
    expect(h.store.missions.value.badges).toEqual([
      'badge.explorer',
      'badge.resident',
      'badge.courier',
    ]);
    expect(h.controller.badgeCelebration.value).toEqual({ badgeId: 'badge.courier' });
    await waitFor(() => h.controller.learning.value?.card.id === 'lm.payment', 'payment card');
    expect(h.controller.learning.value?.collapsed).toBe(false);
    expect(h.controller.missionHint.value?.labelKey).toBe('district.ledger.name');
    await closeOverlays(h);

    h.bus.emit({ type: 'tx-detail-opened', kind: 'payment' });
    await settle();
    expect(h.store.missions.value).toEqual({
      completed: ['ch0', 'ch1', 'ch2', 'ch3'],
      active: 'ch4',
      badges: ['badge.explorer', 'badge.resident', 'badge.courier', 'badge.witness'],
    });
    expect(h.controller.badgeCelebration.value).toEqual({ badgeId: 'badge.witness' });
    expect(h.controller.learning.value?.card.id).toBe('lm.ledger');
    expect(h.controller.learning.value?.collapsed).toBe(false);
    expect(h.controller.missionHint.value?.labelKey).toBe('district.workshop.name');
    expect(notices.filter((key) => key === 'mission.rewardAwarded')).toHaveLength(4);
    expect(h.runtime.engine.hasOnChainProgress()).toBe(true);
  });

  it('shows each learning moment full once and collapsed on later visits', async () => {
    const h = harness();
    await startGame(h);

    interact(h, 'wallet-sign');
    await settle();
    expect(h.controller.learning.value?.card.id).toBe('lm.keypair');
    expect(h.controller.learning.value?.collapsed).toBe(false);
    expect(h.controller.isInputLocked()).toBe(false);
    h.controller.closeLearningCard();

    interact(h, 'wallet-sign');
    await settle();
    expect(h.controller.learning.value?.card.id).toBe('lm.keypair');
    expect(h.controller.learning.value?.collapsed).toBe(true);
    h.controller.closeLearningCard();

    await touchMarkers(h);
    expect(h.controller.learning.value?.card.id).toBe('lm.first-steps');
    expect(h.controller.learning.value?.collapsed).toBe(false);
    h.controller.closeLearningCard();

    // Mission restart keeps UI learning history, so the card is collapsed again.
    h.runtime.resetMissions();
    await settle();
    expect(h.store.missions.value).toEqual({ completed: [], active: 'ch0', badges: [] });
    expect(h.controller.missionHint.value?.labelKey).toBe('hint.marker');
    await touchMarkers(h);
    expect(h.controller.learning.value?.card.id).toBe('lm.first-steps');
    expect(h.controller.learning.value?.collapsed).toBe(true);
    h.controller.closeLearningCard();
    h.controller.dismissBadgeCelebration();

    // Deleting all data clears seen cards, so the next adventure shows them full.
    h.controller.deleteAllData();
    await settle();
    expect(h.store.missions.value.completed).toEqual([]);
    expect(h.service.hasWallet()).toBe(false);
    await startGame(h);
    expect(h.store.missions.value.active).toBe('ch0');
    await touchMarkers(h);
    expect(h.controller.learning.value?.card.id).toBe('lm.first-steps');
    expect(h.controller.learning.value?.collapsed).toBe(false);
  });

  it('does not duplicate the learning card when a transaction completes a mission', async () => {
    const h = harness();
    const shown: string[] = [];
    const original = h.controller.showLearningMoment.bind(h.controller);
    h.controller.showLearningMoment = (id, detail) => {
      shown.push(id);
      return original(id, detail);
    };
    await startGame(h);
    await touchMarkers(h);
    h.controller.closeLearningCard();
    h.controller.dismissBadgeCelebration();
    await fundAccount(h);
    expect(shown).toEqual(['lm.first-steps', 'lm.account']);
    expect(h.controller.learning.value?.card.id).toBe('lm.account');
  });

  it('shows the cause and next step on failure, then lets the player retry', async () => {
    const h = harness();
    await startGame(h);
    await touchMarkers(h);
    h.controller.closeLearningCard();
    h.controller.dismissBadgeCelebration();
    await settle();

    h.service.failNext('unreachable');
    interact(h, 'friendbot-fountain');
    await waitFor(() => h.controller.action.value?.request.kind === 'fund', 'fund panel');
    await h.controller.startAction();
    await waitFor(() => h.controller.action.value?.state === 'failed', 'fund failure');

    const failed = h.controller.action.value;
    expect(failed?.state).toBe('failed');
    expect(failed?.errorKey).toBe('errors.network.unreachable');
    expect(failed?.phase).toBe('done');
    // The panel stays open with the failure cause and the retry/close action.
    expect(h.controller.action.value).not.toBeNull();
    expect(h.controller.isInputLocked()).toBe(true);
    expect(h.store.missions.value).toEqual({
      completed: ['ch0'],
      active: 'ch1',
      badges: ['badge.explorer'],
    });
    expect(h.controller.learning.value).toBeNull();
    const historyFailure = h.controller.history.value.find((entry) => entry.state === 'failed');
    expect(historyFailure?.errorKey).toBe('errors.network.unreachable');
    await settle();

    // Next step: close the panel and try the fountain again.
    h.controller.closeAction();
    await settle();
    expect(h.controller.isInputLocked()).toBe(false);
    await fundAccount(h);
    await waitFor(() => h.store.missions.value.active === 'ch2', 'chapter 2 after retry');
    expect(h.store.missions.value.completed).toEqual(['ch0', 'ch1']);
    expect(h.controller.learning.value?.card.id).toBe('lm.account');
  });

  it('keeps a timeout in unknown state, re-checks by hash and never resends', async () => {
    const h = harness();
    await startGame(h);
    await touchMarkers(h);
    h.controller.closeLearningCard();
    h.controller.dismissBadgeCelebration();
    await settle();

    const fundSpy = vi.spyOn(h.service, 'fundWithFriendbot');
    const checkSpy = vi.spyOn(h.service, 'checkTransaction');
    h.service.failNext('timeout');
    interact(h, 'friendbot-fountain');
    await waitFor(() => h.controller.action.value?.request.kind === 'fund', 'fund panel');
    await h.controller.startAction();
    await waitFor(() => h.controller.action.value?.state === 'unknown', 'unknown outcome');

    const unknown = h.controller.action.value;
    expect(unknown?.state).toBe('unknown');
    expect(unknown?.errorKey).toBe('errors.network.timeout');
    expect(unknown?.hash).toBeTruthy();
    expect(typeof unknown?.request.onCheckStatus).toBe('function');
    expect(fundSpy).toHaveBeenCalledTimes(1);
    expect(h.store.missions.value.active).toBe('ch1');
    expect(h.store.missions.value.completed).toEqual(['ch0']);
    expect(h.controller.learning.value).toBeNull();

    await h.controller.checkActionStatus();
    await waitFor(() => h.controller.action.value?.checkState === 'checked', 'status checked');
    expect(checkSpy).toHaveBeenCalledWith(unknown?.hash);
    expect(h.controller.action.value?.state).toBe('unknown');
    expect(h.controller.action.value?.request).toBe(unknown?.request);
    expect(fundSpy).toHaveBeenCalledTimes(1);

    h.controller.closeAction();
    await settle();
    expect(h.controller.action.value).toBeNull();
    expect(h.controller.isInputLocked()).toBe(false);
    expect(fundSpy).toHaveBeenCalledTimes(1);
    expect(h.store.missions.value.active).toBe('ch1');
  });

  it('persists mission progress and learning state across reloads', async () => {
    const storage = new MemoryMissionStorage();
    const first = harness({ storage });
    await startGame(first);
    await touchMarkers(first);
    first.controller.closeLearningCard();
    first.controller.dismissBadgeCelebration();
    await settle();
    await fundAccount(first);
    first.controller.closeLearningCard();
    first.controller.closeAction();
    // Remember a station card as seen before the reload.
    interact(first, 'wallet-sign');
    await settle();
    expect(first.controller.learning.value?.collapsed).toBe(false);
    first.controller.closeLearningCard();
    await waitFor(() => first.controller.action.value === null, 'panel closed');
    expect(storage.getItem(MISSION_STORAGE_KEY)).not.toBeNull();
    const stored = loadMissionState(storage);
    expect(stored?.completed).toEqual(['ch0', 'ch1']);
    expect(stored?.active).toBe('ch2');
    first.dispose();
    harnesses.pop();

    const second = harness({ storage });
    expect(second.store.missions.value).toEqual({
      completed: ['ch0', 'ch1'],
      active: 'ch2',
      badges: ['badge.explorer', 'badge.resident'],
    });
    expect(second.controller.missionHint.value?.labelKey).toBe('district.post.name');
    await startGame(second);
    expect(second.store.missions.value.completed).toEqual(['ch0', 'ch1']);
    expect(second.store.missions.value.active).toBe('ch2');
    expect(second.controller.missionHint.value?.labelKey).toBe('district.post.name');
    interact(second, 'wallet-sign');
    await settle();
    expect(second.controller.learning.value?.card.id).toBe('lm.keypair');
    expect(second.controller.learning.value?.collapsed).toBe(true);
  });
});

describe('mission runtime testnet reset handling', () => {
  it('offers a fresh adventure when live on-chain progress has no funded account', async () => {
    const h = harness({ live: true });
    await startGame(h);
    await touchMarkers(h);
    h.controller.closeLearningCard();
    h.controller.dismissBadgeCelebration();
    await settle();
    await fundAccount(h);
    expect(h.runtime.engine.hasOnChainProgress()).toBe(true);
    await closeOverlays(h);

    h.service.clearLocalData();
    await h.runtime.refreshAccount();
    expect(h.controller.testnetResetOffer.value).toBe(true);
    expect(h.controller.isInputLocked()).toBe(true);
    expectLockInSync(h);
    expect(h.store.missions.value.completed).toEqual(['ch0', 'ch1']);

    h.controller.dismissTestnetReset();
    expect(h.controller.testnetResetOffer.value).toBe(false);
    expect(h.controller.isInputLocked()).toBe(false);
    expectLockInSync(h);
    // Refreshing again does not nag the player with the same offer.
    await h.runtime.refreshAccount();
    expect(h.controller.testnetResetOffer.value).toBe(false);

    h.controller.offerTestnetReset();
    expect(h.controller.testnetResetOffer.value).toBe(true);
    h.controller.restartAdventure();
    await settle();
    expect(h.controller.testnetResetOffer.value).toBe(false);
    expect(h.controller.screen.value).toBe('title');
    expect(h.controller.missionHint.value).toBeNull();
    expect(h.store.missions.value).toEqual({ completed: [], active: null, badges: [] });
    expect(h.runtime.engine.hasOnChainProgress()).toBe(false);
    expect(h.service.hasWallet()).toBe(false);
    expect(loadMissionState(h.storage)).toBeNull();

    await startGame(h);
    expect(h.store.missions.value).toEqual({ completed: [], active: 'ch0', badges: [] });
    expect(h.store.wallet.value.funded).toBe(false);
    expect(h.controller.missionHint.value?.labelKey).toBe('hint.marker');
  });

  it('offers the reset on boot when saved progress exists but the wallet is gone', async () => {
    const storage = new MemoryMissionStorage();
    storage.setItem(
      MISSION_STORAGE_KEY,
      serializeMissionState({
        completed: ['ch0', 'ch1'],
        active: 'ch2',
        badges: ['badge.explorer', 'badge.resident'],
        markers: ['marker-1', 'marker-2', 'marker-3'],
        interactCounts: { 'marker-1': 1, 'marker-2': 1, 'marker-3': 1 },
      }),
    );
    const h = harness({ live: true, storage });
    expect(h.store.missions.value.completed).toEqual(['ch0', 'ch1']);
    await waitFor(() => h.controller.testnetResetOffer.value, 'reset offer on boot');
    expect(h.service.hasWallet()).toBe(false);
    expect(h.controller.isInputLocked()).toBe(true);

    h.controller.restartAdventure();
    await settle();
    expect(h.controller.testnetResetOffer.value).toBe(false);
    expect(loadMissionState(storage)).toBeNull();
    expect(h.store.missions.value.completed).toEqual([]);
  });

  it('does not offer reset in mock mode or before any on-chain progress', async () => {
    const mock = harness({ live: false });
    await startGame(mock);
    await touchMarkers(mock);
    await closeOverlays(mock);
    await fundAccount(mock);
    await closeOverlays(mock);
    mock.service.clearLocalData();
    await mock.runtime.refreshAccount();
    expect(mock.controller.testnetResetOffer.value).toBe(false);

    const freshLive = harness({ live: true });
    await startGame(freshLive);
    await touchMarkers(freshLive);
    await closeOverlays(freshLive);
    freshLive.service.clearLocalData();
    await freshLive.runtime.refreshAccount();
    expect(freshLive.controller.testnetResetOffer.value).toBe(false);
  });

  it('retries the network without blocking the mission loop', async () => {
    const h = harness({ live: false });
    await startGame(h);
    h.service.setReachable(false);
    await expect(h.runtime.retryNetwork()).resolves.toBe(false);
    h.service.setReachable(true);
    await expect(h.runtime.retryNetwork()).resolves.toBe(true);
    await waitFor(() => h.store.wallet.value.address !== null, 'account after retry');
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config } from '@core/config';
import { resolveMissionHint } from '@missions/hints';
import type { MissionDefinition } from '@missions/types';
import {
  parseBadges,
  parseLearningCards,
  parseMissions,
} from '@ui/contentLoader';

function contentDir(): string {
  const root = process.cwd();
  const candidates = [resolve(root, 'public/content'), resolve(root, 'apps/web/public/content')];
  const found = candidates.find((candidate) => existsSync(resolve(candidate, 'missions.json')));
  if (!found) throw new Error('Could not locate public/content');
  return found;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function mission(id: string): MissionDefinition {
  const parsed = parseMissions(readJson(resolve(contentDir(), 'missions.json')));
  const found = parsed?.find((entry) => entry.id === id);
  if (!found?.trigger) throw new Error(`Missing mission trigger for ${id}`);
  return {
    id: found.id,
    chapter: found.chapter,
    titleKey: found.titleKey,
    ...(found.descriptionKey !== undefined ? { descriptionKey: found.descriptionKey } : {}),
    requires: found.requires,
    trigger: found.trigger,
    learningMoment: found.learningMoment,
    reward: found.reward,
  };
}

describe('mission content triggers', () => {
  it('parses every supported trigger shape through the UI content loader', () => {
    const parsed = parseMissions([
      { id: 'tx', chapter: 1, titleKey: 't', trigger: { event: 'tx', kind: 'fund', state: 'success' } },
      { id: 'act', chapter: 2, titleKey: 't', trigger: { event: 'interact', id: 'lever' } },
      { id: 'count', chapter: 2, titleKey: 't', trigger: { event: 'interact', id: 'lever', count: 2 } },
      { id: 'zero', chapter: 2, titleKey: 't', trigger: { event: 'interact', id: 'lever', count: 0 } },
      { id: 'markers', chapter: 0, titleKey: 't', trigger: { event: 'markers', count: 3 } },
      { id: 'wallet', chapter: 1, titleKey: 't', trigger: { event: 'wallet', funded: true } },
      { id: 'deploy', chapter: 4, titleKey: 't', trigger: { event: 'contract-deployed', templateId: 'counter' } },
      { id: 'deployAny', chapter: 4, titleKey: 't', trigger: { event: 'contract-deployed' } },
      { id: 'screen', chapter: 3, titleKey: 't', trigger: { event: 'screen', screen: 'history' } },
      { id: 'detail', chapter: 3, titleKey: 't', trigger: { event: 'tx-detail-opened' } },
      { id: 'detailKind', chapter: 3, titleKey: 't', trigger: { event: 'tx-detail-opened', kind: 'payment' } },
    ]);
    const byId = new Map(parsed?.map((entry) => [entry.id, entry]));
    expect(byId.get('tx')?.trigger).toEqual({ event: 'tx', kind: 'fund', state: 'success' });
    expect(byId.get('act')?.trigger).toEqual({ event: 'interact', id: 'lever' });
    expect(byId.get('count')?.trigger).toEqual({ event: 'interact', id: 'lever', count: 2 });
    expect(byId.get('zero')?.trigger).toEqual({ event: 'interact', id: 'lever' });
    expect(byId.get('markers')?.trigger).toEqual({ event: 'markers', count: 3 });
    expect(byId.get('wallet')?.trigger).toEqual({ event: 'wallet', funded: true });
    expect(byId.get('deploy')?.trigger).toEqual({ event: 'contract-deployed', templateId: 'counter' });
    expect(byId.get('deployAny')?.trigger).toEqual({ event: 'contract-deployed' });
    expect(byId.get('screen')?.trigger).toEqual({ event: 'screen', screen: 'history' });
    expect(byId.get('detail')?.trigger).toEqual({ event: 'tx-detail-opened' });
    expect(byId.get('detailKind')?.trigger).toEqual({ event: 'tx-detail-opened', kind: 'payment' });
  });

  it('drops invalid triggers while keeping the mission entry', () => {
    const parsed = parseMissions([
      { id: 'missing', chapter: 0, titleKey: 't', trigger: { kind: 'fund' } },
      { id: 'txNoState', chapter: 0, titleKey: 't', trigger: { event: 'tx', kind: 'fund' } },
      { id: 'txBadKind', chapter: 0, titleKey: 't', trigger: { event: 'tx', kind: 'nope', state: 'success' } },
      { id: 'txBadState', chapter: 0, titleKey: 't', trigger: { event: 'tx', kind: 'fund', state: 'flying' } },
      { id: 'interactNoId', chapter: 0, titleKey: 't', trigger: { event: 'interact' } },
      { id: 'interactEmpty', chapter: 0, titleKey: 't', trigger: { event: 'interact', id: '' } },
      { id: 'markersZero', chapter: 0, titleKey: 't', trigger: { event: 'markers', count: 0 } },
      { id: 'markersFloat', chapter: 0, titleKey: 't', trigger: { event: 'markers', count: 1.5 } },
      { id: 'walletBad', chapter: 0, titleKey: 't', trigger: { event: 'wallet', funded: 'yes' } },
      { id: 'screenBad', chapter: 0, titleKey: 't', trigger: { event: 'screen', screen: 'moon' } },
      { id: 'detailBad', chapter: 0, titleKey: 't', trigger: { event: 'tx-detail-opened', kind: 'nope' } },
      { id: 'unknown', chapter: 0, titleKey: 't', trigger: { event: 'teleport' } },
    ]);
    expect(parsed).toHaveLength(12);
    for (const entry of parsed ?? []) {
      expect(entry.trigger).toBeUndefined();
      expect('trigger' in entry).toBe(false);
    }
  });

  it('ships complete, resolvable chapters 0 to 3 with triggers and learning cards', () => {
    const dir = contentDir();
    const missions = parseMissions(readJson(resolve(dir, 'missions.json')));
    const badges = parseBadges(readJson(resolve(dir, 'missions.json')));
    const cards = parseLearningCards(readJson(resolve(dir, 'learning-moments.json')));
    expect(missions?.length).toBe(6);
    expect(badges?.length).toBe(6);
    const cardIds = new Set((cards ?? []).map((card) => card.id));
    const badgeIds = new Set((badges ?? []).map((badge) => badge.id));

    for (const entry of missions ?? []) {
      expect(entry.trigger).toBeDefined();
      expect(cardIds.has(entry.learningMoment)).toBe(true);
      expect(badgeIds.has(entry.reward)).toBe(true);
    }

    expect(mission('bab-0-langkah-pertama').trigger).toEqual({ event: 'markers', count: 3 });
    expect(mission('bab-1-lahir-di-testnet').trigger).toEqual({
      event: 'tx',
      kind: 'fund',
      state: 'success',
    });
    expect(mission('bab-2-kirim-kabar').trigger).toEqual({
      event: 'tx',
      kind: 'payment',
      state: 'success',
    });
    expect(mission('bab-3-lihat-buku-besar').trigger).toEqual({
      event: 'tx-detail-opened',
      kind: 'payment',
    });
    expect(config.districtWorld.markerPositions).toHaveLength(3);
  });

  it('resolves real catalog hints progressively across the three guide markers', () => {
    const ch0 = mission('bab-0-langkah-pertama');
    const first = resolveMissionHint(ch0, []);
    expect(first?.labelKey).toBe('hint.marker');
    expect(first?.shortHintKey).toBe('hint.bab-0-langkah-pertama.short');
    expect(first?.x).toBe(config.districtWorld.markerPositions[0]?.x);
    expect(first?.z).toBe(config.districtWorld.markerPositions[0]?.z);

    const second = resolveMissionHint(ch0, ['marker-1']);
    expect(second?.x).toBe(config.districtWorld.markerPositions[1]?.x);

    const third = resolveMissionHint(ch0, ['marker-1', 'marker-2']);
    expect(third?.z).toBe(config.districtWorld.markerPositions[2]?.z);
    expect(resolveMissionHint(ch0, ['marker-1', 'marker-2', 'marker-3'])).toBeNull();

    expect(resolveMissionHint(mission('bab-1-lahir-di-testnet'), [])?.labelKey).toBe(
      'district.friendbot.name',
    );
    expect(resolveMissionHint(mission('bab-2-kirim-kabar'), [])?.labelKey).toBe(
      'district.post.name',
    );
    expect(resolveMissionHint(mission('bab-3-lihat-buku-besar'), [])?.labelKey).toBe(
      'district.ledger.name',
    );
  });
});

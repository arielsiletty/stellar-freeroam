import { describe, expect, it, vi } from 'vitest';
import { setup, flush, byTestId } from './fixtures';

async function setupGame(): Promise<ReturnType<typeof setup>> {
  const ui = setup();
  await flush();
  ui.controller.goToRoot('game');
  await flush();
  return ui;
}

describe('Learning-moment card', () => {
  it('renders the full card on first view with collapsed behind-the-scenes', async () => {
    const ui = await setupGame();
    const shown = ui.controller.showLearningMoment('tx', {
      feeStroops: '250',
      sequence: '77',
      hash: 'cardhash',
    });
    await flush();
    expect(shown).toBe(true);
    const card = byTestId(ui.container, 'learning-card');
    expect(card.textContent).toContain('en:lm.test.title');
    expect(card.textContent).toContain('en:lm.test.body');
    expect(card.textContent).not.toContain('cardhash');
    expect(card.textContent).not.toContain('77');
    const behindButton = Array.from(card.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('en:learning.behindTheScenes'),
    );
    expect(behindButton?.getAttribute('aria-expanded')).toBe('false');
    behindButton?.click();
    await flush();
    const expanded = byTestId(ui.container, 'learning-card');
    expect(expanded.textContent).toContain('cardhash');
    expect(expanded.textContent).toContain('77');
    expect(expanded.textContent).toContain('250 stroop');
    expect(behindButton?.getAttribute('aria-expanded')).toBe('true');
  });

  it('caps links at 2 and glossary terms at 3', async () => {
    const ui = await setupGame();
    const card = ui.controller.catalogs.learningCards?.[0];
    expect(card).toBeDefined();
    if (!card) return;
    ui.controller.showLearningCard({
      ...card,
      links: [
        ...(card.links ?? []),
        { labelKey: 'lm.test.linkMap', screen: 'journal' },
        { labelKey: 'lm.test.linkDocs', url: 'https://example.org/third' },
      ],
      termIds: ['account', 'ledger', 'fee', 'operation'],
    });
    await flush();
    const rendered = byTestId(ui.container, 'learning-card');
    const linkButtons = rendered.querySelectorAll('.learning-card__section .button');
    expect(linkButtons.length).toBe(2);
    const termChips = rendered.querySelectorAll('.learning-card__section .chip');
    expect(termChips.length).toBe(3);
  });

  it('collapses to one line on repeat and persists seen state', async () => {
    const ui = await setupGame();
    ui.controller.showLearningMoment('tx');
    await flush();
    expect(byTestId(ui.container, 'learning-card').textContent).toContain('en:lm.test.body');
    ui.controller.closeLearningCard();
    await flush();
    ui.controller.showLearningMoment('tx');
    await flush();
    const collapsed = ui.container.querySelector<HTMLElement>('.learning-card--collapsed');
    expect(collapsed).not.toBeNull();
    expect(collapsed?.textContent).toContain('en:lm.test.title');
    expect(collapsed?.textContent).not.toContain('en:lm.test.body');
    expect(ui.container.querySelector('[data-testid="learning-card"]')).toBeNull();
    expect(ui.storage.getItem('sf:ui:learning-seen:v1')).toContain('tx');

    const sharedStorage = ui.storage;
    ui.unmount();
    const next = setup({ storage: sharedStorage });
    await flush();
    next.controller.goToRoot('game');
    await flush();
    next.controller.showLearningMoment('tx');
    await flush();
    expect(next.container.querySelector('.learning-card--collapsed')).not.toBeNull();
  });

  it('opens a glossary term and closes the learning card', async () => {
    const ui = await setupGame();
    ui.controller.showLearningMoment('tx');
    await flush();
    const card = byTestId(ui.container, 'learning-card');
    const termButton = Array.from(card.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('en:glossary.term.fee'),
    );
    expect(termButton).toBeDefined();
    termButton?.click();
    await flush();
    expect(ui.controller.screen.value).toBe('glossary');
    expect(ui.controller.learning.value).toBeNull();
    const entry = byTestId(ui.container, 'glossary-term-fee');
    expect(entry.classList.contains('is-focused')).toBe(true);
    expect(ui.container.querySelector('.glossary-screen')).not.toBeNull();
  });

  it('navigates to a link screen from the card and exposes external links', async () => {
    const ui = await setupGame();
    ui.controller.showLearningMoment('tx');
    await flush();
    const card = byTestId(ui.container, 'learning-card');
    const external = card.querySelector<HTMLAnchorElement>('a[href="https://developers.stellar.org"]');
    expect(external?.getAttribute('target')).toBe('_blank');
    expect(external?.getAttribute('rel')).toBe('noopener noreferrer');
    const mapButton = Array.from(card.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('en:lm.test.linkMap'),
    );
    mapButton?.click();
    await flush();
    expect(ui.controller.screen.value).toBe('map');
    expect(ui.controller.learning.value).toBeNull();
  });

  it('closes on Esc before backing out of the screen', async () => {
    const ui = await setupGame();
    ui.controller.showLearningMoment('tx');
    await flush();
    expect(ui.controller.learning.value).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await flush();
    expect(ui.controller.learning.value).toBeNull();
    expect(ui.controller.screen.value).toBe('game');
  });

  it('warns and returns false for an unknown learning moment', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ui = await setupGame();
    expect(ui.controller.showLearningMoment('missing-id')).toBe(false);
    expect(warnSpy).toHaveBeenCalled();
    expect(ui.controller.learning.value).toBeNull();
  });
});

import type { JSX } from 'preact';
import { useT, useUi } from '../UiContext';
import { StarMark } from '../components/Icon';

const ASSET_BASE = import.meta.env.BASE_URL || '/';

function asset(path: string): string {
  return `${ASSET_BASE}${path}`;
}

function scrollToSection(id: string): void {
  if (typeof document === 'undefined') return;
  const target = document.getElementById(id);
  if (!target) return;
  const reduceMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}

function PlatformBadge({
  label,
  children,
}: {
  readonly label: string;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <li class="landing-badge" role="img" aria-label={label}>
      {children}
    </li>
  );
}

function AppleMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true">
      <path
        fill="currentColor"
        d="M16.6 12.7c0-2.2 1.8-3.2 1.9-3.3-1-1.5-2.6-1.7-3.2-1.7-1.4-.1-2.6.8-3.3.8-.7 0-1.7-.8-2.9-.8-1.5 0-2.9.9-3.6 2.2-1.6 2.7-.4 6.7 1.1 8.9.7 1.1 1.6 2.3 2.8 2.2 1.1 0 1.5-.7 2.9-.7s1.7.7 2.9.7c1.2 0 2-1.1 2.7-2.2.9-1.3 1.2-2.5 1.3-2.6-.1-.1-2.6-1-2.6-3.5ZM14.4 6.1c.6-.7 1-1.7.9-2.7-.9 0-2 .6-2.7 1.3-.6.7-1 1.6-.9 2.6 1 .1 2-.5 2.7-1.2Z"
      />
    </svg>
  );
}

function AndroidMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="35" height="35" aria-hidden="true">
      <path
        fill="currentColor"
        d="M7.3 8.2 6 5.9l.7-.4 1.4 2.3c1.2-.5 2.5-.8 3.9-.8s2.7.3 3.9.8l1.4-2.3.7.4-1.3 2.3c1.9 1 3.2 2.8 3.4 5H5.9c.2-2.2 1.4-4 3.4-5Zm2.2 3.1a.7.7 0 1 0 0-1.4.7.7 0 0 0 0 1.4Zm5 0a.7.7 0 1 0 0-1.4.7.7 0 0 0 0 1.4Z"
      />
      <rect x="5.9" y="12.6" width="12.2" height="1.4" rx=".7" fill="currentColor" />
      <rect x="6.3" y="14.4" width="11.4" height="4.9" rx="1.5" fill="currentColor" />
      <rect x="4.6" y="14.4" width="2" height="4.2" rx="1" fill="currentColor" />
      <rect x="17.4" y="14.4" width="2" height="4.2" rx="1" fill="currentColor" />
      <rect x="9" y="19" width="2" height="2.1" rx="1" fill="currentColor" />
      <rect x="13" y="19" width="2" height="2.1" rx="1" fill="currentColor" />
    </svg>
  );
}

function SteamMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="35" height="35" aria-hidden="true">
      <circle cx="17.2" cy="6.7" r="3.2" fill="currentColor" />
      <circle cx="17.2" cy="6.7" r="1.3" fill="#ffffff" />
      <path
        fill="currentColor"
        d="M8.4 9.9a4.3 4.3 0 0 0-4 2.7l3 1.2a2.3 2.3 0 0 1 1.4-.4l2.1-2.9c-.8-.4-1.6-.6-2.5-.6Zm.8 5.2-3-1.2a4.3 4.3 0 0 0 4 5.6c2.1 0 3.9-1.5 4.3-3.5l-3.1-1.3a2.3 2.3 0 0 1-2.2.4Zm.5-2.2a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 0 0-2.8 0Z"
      />
      <path fill="currentColor" d="m10.5 14.1 2.5 1.1-.4 1-2.5-1.1z" />
    </svg>
  );
}

function SwitchMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="35" height="35" aria-hidden="true">
      <rect x="4.8" y="4.2" width="6.6" height="15.6" rx="3.1" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="12.6" y="4.2" width="6.6" height="15.6" rx="3.1" fill="currentColor" />
      <circle cx="8.1" cy="8.2" r="1.3" fill="currentColor" />
      <circle cx="15.9" cy="15.8" r="1.3" fill="#ffffff" />
    </svg>
  );
}

function StatIcon({ kind }: { readonly kind: 'book' | 'cube' | 'pin' | 'shield' }): JSX.Element {
  if (kind === 'book') {
    return (
      <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          d="M24 12c-4-3-10-4-15-3v24c5-1 11 0 15 3 4-3 10-4 15-3V9c-5-1-11 0-15 3Zm0 0v24"
        />
        <path fill="currentColor" d="M24 11v2c4-2.5 9-3.3 13-2.6V9c-5-1-10 0-13 2Zm0 24v2c4-2.6 9-3.4 13-2.7V33c-5-1-10 0-13 2Z" />
      </svg>
    );
  }
  if (kind === 'cube') {
    return (
      <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          d="m24 6 16 9v18l-16 9-16-9V15l16-9Zm0 0v18m0 0 16-9m-16 9-16-9m16 27V24"
        />
      </svg>
    );
  }
  if (kind === 'pin') {
    return (
      <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
          d="M24 5c-8 0-14 6-14 14 0 10 14 24 14 24s14-14 14-24c0-8-6-14-14-14Z"
        />
        <circle cx="24" cy="19" r="5" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        d="M24 5 8 11v12c0 10 7 16 16 20 9-4 16-10 16-20V11L24 5Z"
      />
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="m17 24 5 5 9-10"
      />
    </svg>
  );
}

export function TitleScreen(): JSX.Element {
  const { controller } = useUi();
  const t = useT();
  const hasProfile = controller.hasProfile();
  const enterAdventure = (): void => {
    if (hasProfile) controller.continueAdventure();
    else controller.startNewAdventure();
  };

  return (
    <section class="screen title-screen landing" data-screen="title">
      <header class="landing-header">
        <div class="landing-header__brand" role="img" aria-label={t('app.name')}>
          <img src={asset('brand/logo-384.png')} alt="" width="384" height="256" />
        </div>
        <nav class="landing-nav" aria-label={t('landing.nav.label')}>
          <button type="button" onClick={() => scrollToSection('landing-explore')}>
            {t('landing.nav.explore')}
          </button>
          <span aria-hidden="true">|</span>
          <button type="button" onClick={() => scrollToSection('landing-features')}>
            {t('landing.nav.features')}
          </button>
          <span aria-hidden="true">|</span>
          <button type="button" onClick={() => scrollToSection('landing-awards')}>
            {t('landing.nav.awards')}
          </button>
          <span aria-hidden="true">|</span>
          <button type="button" onClick={() => scrollToSection('landing-gallery')}>
            {t('landing.nav.gallery')}
          </button>
        </nav>
        <button
          type="button"
          class="landing-header__play"
          onClick={enterAdventure}
        >
          {t('landing.nav.play')}
        </button>
      </header>

      <main class="landing-main">
        <section class="landing-hero" id="landing-top" aria-labelledby="landing-hero-heading">
          <img
            class="landing-hero__backdrop"
            src={asset('landing/hero-bg.svg')}
            alt=""
            aria-hidden="true"
          />
          <div class="landing-hero__content">
            <h1 id="landing-hero-heading" class="title-heading sr-only">
              {t('app.name')}
            </h1>
            <img
              class="landing-hero__logo"
              src={asset('brand/logo.png')}
              alt={t('app.name')}
              width="768"
              height="512"
            />
            <p class="landing-hero__eyebrow">{t('landing.hero.eyebrow')}</p>

            <ul class="landing-badges" aria-label={t('landing.platformsLabel')}>
              <PlatformBadge label={t('landing.platform.apple')}>
                <AppleMark />
              </PlatformBadge>
              <PlatformBadge label={t('landing.platform.android')}>
                <AndroidMark />
              </PlatformBadge>
              <PlatformBadge label={t('landing.platform.steam')}>
                <SteamMark />
              </PlatformBadge>
              <PlatformBadge label={t('landing.platform.switch')}>
                <SwitchMark />
              </PlatformBadge>
            </ul>

            <p class="title-lead">{t('title.lead')}</p>

            <div class="landing-hero__actions">
              {hasProfile ? (
                <>
                  <button
                    type="button"
                    class="button button--primary landing-pill landing-pill--solid"
                    data-autofocus
                    onClick={() => controller.continueAdventure()}
                  >
                    {t('title.continue')}
                  </button>
                  <button
                    type="button"
                    class="button button--secondary landing-pill landing-pill--ghost"
                    onClick={() => controller.startNewAdventure()}
                  >
                    {t('title.start')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  class="button button--primary landing-pill landing-pill--solid"
                  data-autofocus
                  onClick={() => controller.startNewAdventure()}
                >
                  {t('title.start')}
                </button>
              )}
              <button
                type="button"
                class="button button--secondary landing-pill landing-pill--ghost"
                onClick={() => controller.navigate('settings')}
              >
                {t('title.settings')}
              </button>
            </div>

            <p class="title-footnote">{t('title.testnetNotice')}</p>
          </div>
          <button
            type="button"
            class="landing-scroll"
            aria-label={t('landing.hero.scroll')}
            onClick={() => scrollToSection('landing-explore')}
          >
            <span aria-hidden="true" />
          </button>
        </section>

        <section class="landing-explore" id="landing-explore" aria-labelledby="landing-explore-title">
          <div class="landing-explore__media">
            <img
              src={asset('landing/explore.svg')}
              alt={t('landing.explore.imageAlt')}
              loading="lazy"
            />
            <span class="landing-explore__play" aria-hidden="true">
              <StarMark />
            </span>
          </div>
          <div class="landing-explore__copy">
            <p class="landing-eyebrow landing-eyebrow--dark">{t('landing.explore.eyebrow')}</p>
            <h2 id="landing-explore-title" class="landing-title">
              {t('landing.explore.title')}
            </h2>
            <p class="landing-body">{t('landing.explore.body')}</p>
            <p class="landing-body landing-body--muted">{t('landing.explore.body2')}</p>
            <button type="button" class="landing-button-dark" onClick={enterAdventure}>
              {t('landing.explore.cta')}
            </button>
          </div>
        </section>

        <section class="landing-features" id="landing-features" aria-labelledby="landing-features-title">
          <header class="landing-section-head">
            <p class="landing-eyebrow landing-eyebrow--dark">{t('landing.features.eyebrow')}</p>
            <h2 id="landing-features-title" class="landing-title landing-title--small">
              {t('landing.features.title')}
            </h2>
            <p class="landing-section-head__sub">{t('landing.features.subtitle')}</p>
          </header>
          <div class="landing-cards">
            <article class="landing-card">
              <div class="landing-card__art">
                <img
                  src={asset('landing/workshop.svg')}
                  alt={t('landing.card1.alt')}
                  loading="lazy"
                />
              </div>
              <div class="landing-card__body">
                <span class="landing-card__tag">{t('landing.card1.tag')}</span>
                <h3>{t('landing.card1.title')}</h3>
                <p>{t('landing.card1.body')}</p>
                <span class="landing-card__meta">{t('landing.card1.meta')}</span>
              </div>
            </article>
            <article class="landing-card">
              <div class="landing-card__art">
                <img
                  src={asset('landing/explore.svg')}
                  alt={t('landing.card2.alt')}
                  loading="lazy"
                />
              </div>
              <div class="landing-card__body">
                <span class="landing-card__tag">{t('landing.card2.tag')}</span>
                <h3>{t('landing.card2.title')}</h3>
                <p>{t('landing.card2.body')}</p>
                <span class="landing-card__meta">{t('landing.card2.meta')}</span>
              </div>
            </article>
            <article class="landing-card">
              <div class="landing-card__art">
                <img
                  src={asset('landing/hero-bg.svg')}
                  alt={t('landing.card3.alt')}
                  loading="lazy"
                />
              </div>
              <div class="landing-card__body">
                <span class="landing-card__tag">{t('landing.card3.tag')}</span>
                <h3>{t('landing.card3.title')}</h3>
                <p>{t('landing.card3.body')}</p>
                <span class="landing-card__meta">{t('landing.card3.meta')}</span>
              </div>
            </article>
          </div>
        </section>

        <section class="landing-awards" id="landing-awards" aria-labelledby="landing-awards-title">
          <div class="landing-awards__clouds" aria-hidden="true" />
          <div class="landing-awards__inner">
            <h2 id="landing-awards-title" class="landing-title landing-title--light">
              {t('landing.awards.title')}
            </h2>
            <p class="landing-awards__sub">{t('landing.awards.subtitle')}</p>
            <div class="landing-stats">
              <div class="landing-stat">
                <span class="landing-stat__icon" aria-hidden="true">
                  <StatIcon kind="book" />
                </span>
                <strong class="landing-stat__value">{t('landing.awards.stat1.value')}</strong>
                <span class="landing-stat__label">{t('landing.awards.stat1.label')}</span>
              </div>
              <div class="landing-stat">
                <span class="landing-stat__icon" aria-hidden="true">
                  <StatIcon kind="cube" />
                </span>
                <strong class="landing-stat__value">{t('landing.awards.stat2.value')}</strong>
                <span class="landing-stat__label">{t('landing.awards.stat2.label')}</span>
              </div>
              <div class="landing-stat">
                <span class="landing-stat__icon" aria-hidden="true">
                  <StatIcon kind="pin" />
                </span>
                <strong class="landing-stat__value">{t('landing.awards.stat3.value')}</strong>
                <span class="landing-stat__label">{t('landing.awards.stat3.label')}</span>
              </div>
              <div class="landing-stat">
                <span class="landing-stat__icon" aria-hidden="true">
                  <StatIcon kind="shield" />
                </span>
                <strong class="landing-stat__value">{t('landing.awards.stat4.value')}</strong>
                <span class="landing-stat__label">{t('landing.awards.stat4.label')}</span>
              </div>
            </div>
          </div>
        </section>

        <section class="landing-gallery" id="landing-gallery" aria-labelledby="landing-gallery-title">
          <header class="landing-section-head landing-section-head--light">
            <p class="landing-eyebrow">{t('landing.gallery.eyebrow')}</p>
            <h2 id="landing-gallery-title" class="landing-title landing-title--small landing-title--light">
              {t('landing.gallery.title')}
            </h2>
            <p class="landing-section-head__sub">{t('landing.gallery.subtitle')}</p>
          </header>
          <div class="landing-gallery__grid">
            <figure class="landing-tile">
              <img src={asset('landing/game-city.webp')} alt={t('landing.gallery.cap1')} loading="lazy" />
              <figcaption>{t('landing.gallery.cap1')}</figcaption>
            </figure>
            <figure class="landing-tile landing-tile--wide">
              <img src={asset('landing/game-flight.webp')} alt={t('landing.gallery.cap2')} loading="lazy" />
              <figcaption>{t('landing.gallery.cap2')}</figcaption>
            </figure>
            <figure class="landing-tile">
              <img src={asset('landing/game-observatory.webp')} alt={t('landing.gallery.cap3')} loading="lazy" />
              <figcaption>{t('landing.gallery.cap3')}</figcaption>
            </figure>
            <figure class="landing-tile">
              <img src={asset('landing/explore.svg')} alt={t('landing.gallery.cap4')} loading="lazy" />
              <figcaption>{t('landing.gallery.cap4')}</figcaption>
            </figure>
            <figure class="landing-tile">
              <img src={asset('landing/hero-bg.svg')} alt={t('landing.gallery.cap5')} loading="lazy" />
              <figcaption>{t('landing.gallery.cap5')}</figcaption>
            </figure>
            <figure class="landing-tile">
              <img src={asset('landing/workshop.svg')} alt={t('landing.gallery.cap6')} loading="lazy" />
              <figcaption>{t('landing.gallery.cap6')}</figcaption>
            </figure>
          </div>
        </section>

        <section
          class="landing-community"
          id="landing-community"
          aria-labelledby="landing-community-title"
        >
          <div class="landing-community__inner">
            <img
              class="landing-community__logo"
              src={asset('brand/logo-384.png')}
              alt={t('app.name')}
              loading="lazy"
              width="384"
              height="256"
            />
            <h2 id="landing-community-title" class="landing-title landing-title--small landing-title--light">
              {t('landing.community.title')}
            </h2>
            <p class="landing-community__body">{t('landing.community.body')}</p>
            <ul class="landing-community__points">
              <li>{t('landing.community.point1')}</li>
              <li>{t('landing.community.point2')}</li>
              <li>{t('landing.community.point3')}</li>
            </ul>
            <div class="landing-community__actions">
              <button
                type="button"
                class="button landing-pill landing-pill--solid"
                onClick={enterAdventure}
              >
                {t('landing.community.cta')}
              </button>
              <button
                type="button"
                class="button landing-pill landing-pill--outline"
                onClick={() => controller.navigate('about')}
              >
                {t('title.about')}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer class="landing-footer">
        <div class="landing-footer__brand">
          <img src={asset('brand/logo-384.png')} alt="" loading="lazy" width="384" height="256" />
          <div>
            <strong>{t('app.name')}</strong>
            <span>{t('app.tagline')}</span>
          </div>
        </div>
        <p class="landing-footer__note">{t('landing.footer.note')}</p>
        <button
          type="button"
          class="landing-footer__top"
          onClick={() => scrollToSection('landing-top')}
        >
          {t('landing.footer.backToTop')}
        </button>
      </footer>
    </section>
  );
}

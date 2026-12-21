import type { JSX } from 'preact';
import { useT } from '../UiContext';

export function BootScreen(): JSX.Element {
  const t = useT();
  return (
    <section class="screen boot-screen" data-screen="boot" aria-busy="true">
      <div class="panel boot-panel">
        <span class="boot-spinner" aria-hidden="true" />
        <p>{t('boot.loading')}</p>
      </div>
    </section>
  );
}

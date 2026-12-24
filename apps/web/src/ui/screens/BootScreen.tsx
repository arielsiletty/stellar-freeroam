import type { JSX } from 'preact';
import { useT } from '../UiContext';
import { BootPanel } from '../components/BootPanel';

export interface BootScreenProps {
  readonly loaded?: number;
  readonly total?: number;
  readonly cached?: boolean;
}

export function BootScreen(props: BootScreenProps = {}): JSX.Element {
  const t = useT();
  return (
    <section class="screen boot-screen" data-screen="boot" aria-busy="true">
      <BootPanel
        t={t}
        {...(props.loaded !== undefined ? { loaded: props.loaded } : {})}
        {...(props.total !== undefined ? { total: props.total } : {})}
        {...(props.cached !== undefined ? { cached: props.cached } : {})}
      />
    </section>
  );
}

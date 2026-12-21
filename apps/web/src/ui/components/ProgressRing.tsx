import type { JSX } from 'preact';

export interface ProgressRingProps {
  readonly progress: number;
  readonly label: string;
  readonly size?: 'small' | 'normal';
}

const RADIUS = 20;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ProgressRing({ progress, label, size = 'normal' }: ProgressRingProps): JSX.Element {
  const clamped = progress < 0 ? 0 : progress > 1 ? 1 : progress;
  const offset = CIRCUMFERENCE * (1 - clamped);
  return (
    <svg
      class={`progress-ring progress-ring--${size}`}
      viewBox="0 0 48 48"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
    >
      <circle class="progress-ring__track" cx="24" cy="24" r={RADIUS} />
      <circle
        class="progress-ring__value"
        cx="24"
        cy="24"
        r={RADIUS}
        stroke-dasharray={CIRCUMFERENCE}
        stroke-dashoffset={offset}
      />
    </svg>
  );
}

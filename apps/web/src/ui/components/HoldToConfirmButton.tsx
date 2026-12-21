import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { config } from '@core/config';
import { ProgressRing } from './ProgressRing';

export interface HoldToConfirmButtonProps {
  readonly label: string;
  readonly holdLabel: string;
  readonly progressLabel: string;
  readonly disabled?: boolean;
  readonly onConfirm: () => void;
}

/** Hold for config.interaction.holdSeconds (0.6 s) to confirm. */
export function HoldToConfirmButton({
  label,
  holdLabel,
  progressLabel,
  disabled = false,
  onConfirm,
}: HoldToConfirmButtonProps): JSX.Element {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const holdingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const stopLoop = (reset: boolean): void => {
    holdingRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    if (reset) setProgress(0);
  };

  useEffect(() => {
    return () => {
      holdingRef.current = false;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    if (disabled && holdingRef.current) stopLoop(true);
  }, [disabled]);

  const beginHold = (): void => {
    if (disabled || holdingRef.current) return;
    holdingRef.current = true;
    setHolding(true);
    setProgress(0);
    const durationMs = config.interaction.holdSeconds * 1000;
    const startedAt = performance.now();
    const tick = (): void => {
      if (!holdingRef.current) return;
      const elapsed = performance.now() - startedAt;
      const next = Math.min(1, elapsed / durationMs);
      setProgress(next);
      if (next >= 1) {
        holdingRef.current = false;
        rafRef.current = null;
        setHolding(false);
        setProgress(0);
        onConfirmRef.current();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const cancelHold = (): void => {
    if (holdingRef.current) stopLoop(true);
  };

  return (
    <button
      type="button"
      class={`hold-button${holding ? ' is-holding' : ''}`}
      disabled={disabled}
      aria-label={holding ? holdLabel : label}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        beginHold();
      }}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onBlur={cancelHold}
      onKeyDown={(event) => {
        if (event.code !== 'Space' && event.code !== 'Enter' && event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (event.repeat) return;
        beginHold();
      }}
      onKeyUp={(event) => {
        if (event.code !== 'Space' && event.code !== 'Enter' && event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        cancelHold();
      }}
    >
      <ProgressRing progress={progress} label={progressLabel} />
      <span class="hold-button__text">{holding ? holdLabel : label}</span>
    </button>
  );
}

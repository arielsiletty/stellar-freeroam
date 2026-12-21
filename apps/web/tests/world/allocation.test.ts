import { describe, expect, it } from 'vitest';
import { AdaptiveResolution } from '@world/adaptiveResolution';
import { FrameStatsProbe } from '@world/renderer';
import { interpolate } from '@world/scene';

const WARMUP_FRAMES = 1_200;
const FRAMES = 600;
/** Small allowance for JIT bookkeeping; a per-frame allocation is far larger. */
const MAX_HEAP_GROWTH_BYTES = 256 * 1024;

/**
 * Exercise the allocation-free pieces that run every animation frame:
 * adaptive-resolution sampling, frame-time probe sampling and render
 * interpolation. All three must reuse their own storage.
 */
function runFrames(machine: AdaptiveResolution, probe: FrameStatsProbe, frames: number): number {
  let checksum = 0;
  for (let i = 0; i < frames; i += 1) {
    const dt = 0.012 + (i % 5) * 0.0005;
    machine.sample(dt);
    probe.sample(dt);
    checksum += interpolate(0, 1, (i % 60) / 60);
  }
  return checksum;
}

describe('frame-loop allocation smoke (WP01 acceptance)', () => {
  it('does not grow the heap over 600 frame-loop iterations', () => {
    const machine = new AdaptiveResolution();
    const probe = new FrameStatsProbe();

    // Warm up the JIT so compilation allocations are not counted.
    runFrames(machine, probe, WARMUP_FRAMES);

    const before = process.memoryUsage().heapUsed;
    const checksum = runFrames(machine, probe, FRAMES);
    const after = process.memoryUsage().heapUsed;

    expect(checksum).toBeGreaterThan(0);
    expect(probe.snapshot().sampleCount).toBeGreaterThan(0);
    expect(after - before).toBeLessThan(MAX_HEAP_GROWTH_BYTES);
  });
});

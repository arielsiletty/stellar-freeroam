"""Synthesize the local audio set for Stellar Freeroam.

All sounds are generated from sine/noise synthesis in this script; no third-party
samples are used. Output: mono OGG Vorbis files under apps/web/public/audio/.
Requires numpy and ffmpeg on PATH.
"""
from __future__ import annotations

import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 32000
ROOT = Path(__file__).resolve().parents[1] / "public" / "audio"


def write_wav(path: Path, samples: np.ndarray) -> None:
    data = np.clip(samples, -1.0, 1.0)
    pcm = (data * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(SR)
        handle.writeframes(pcm.tobytes())


def encode(name: str, samples: np.ndarray, quality: int = 4) -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / f"{name}.wav"
        write_wav(wav, samples)
        out = ROOT / f"{name}.ogg"
        subprocess.run(
            [
                "ffmpeg", "-y", "-loglevel", "error", "-i", str(wav),
                "-c:a", "libvorbis", "-q:a", str(quality), "-ac", "1", str(out),
            ],
            check=True,
        )
        print(f"{out.name}: {out.stat().st_size} bytes")


def envelope(n: int, attack: float, release: float) -> np.ndarray:
    t = np.arange(n) / SR
    total = n / SR
    env = np.ones(n)
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    r = np.clip((total - t) / max(release, 1e-4), 0, 1)
    env *= a * r
    return env


def tone(freq_fn, dur: float, amp: float = 0.3, decay: float = 0.0,
         harmonic: float = 0.18, noise: float = 0.0, seed: int = 1) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    if callable(freq_fn):
        phase = 2 * np.pi * np.cumsum(freq_fn(t)) / SR
    else:
        phase = 2 * np.pi * freq_fn * t
    wave_ = np.sin(phase) + harmonic * np.sin(2 * phase) + harmonic * 0.4 * np.sin(3 * phase)
    out = wave_ * amp
    if noise > 0:
        rng = np.random.default_rng(seed)
        nz = rng.uniform(-1, 1, n)
        # simple one-pole lowpass to soften noise
        smooth = np.empty(n)
        acc = 0.0
        alpha = 0.22
        for i in range(n):
            acc += alpha * (nz[i] - acc)
            smooth[i] = acc
        out = out + smooth * noise
    if decay > 0:
        out *= np.exp(-t * decay)
    out *= envelope(n, 0.004, min(0.08, dur * 0.5))
    return out


def mix(events: list[tuple[float, np.ndarray]], total: float) -> np.ndarray:
    out = np.zeros(int(total * SR))
    for start, data in events:
        i0 = int(start * SR)
        i1 = min(len(out), i0 + len(data))
        if i1 > i0:
            out[i0:i1] += data[: i1 - i0]
    return out


def ambient() -> np.ndarray:
    duration = 150.0  # 2.5 minutes
    n = int(duration * SR)
    t = np.arange(n) / SR
    # Four-chord progression; each chord lasts 7.5 s, repeated 5 times.
    chords = [
        (110.0, 164.81, 220.0, 329.63),
        (98.0, 146.83, 196.0, 293.66),
        (130.81, 164.81, 261.63, 392.0),
        (87.31, 130.81, 174.61, 261.63),
    ]
    out = np.zeros(n)
    bar = 7.5
    for idx, chord in enumerate(chords):
        # Periodic chord segment with raised-cosine crossfade at both ends.
        seg_n = int(bar * SR)
        seg_t = np.arange(seg_n) / SR
        seg = np.zeros(seg_n)
        for j, freq in enumerate(chord):
            lfo = 0.72 + 0.28 * np.sin(2 * np.pi * (0.11 + j * 0.03) * seg_t + idx)
            seg += np.sin(2 * np.pi * freq * seg_t + idx * 0.7) * lfo * (0.105 - j * 0.013)
            seg += np.sin(2 * np.pi * freq * 2.0 * seg_t) * lfo * 0.018
        fade = np.minimum(1.0, np.minimum(seg_t / 1.2, (bar - seg_t) / 1.2))
        seg *= np.clip(fade, 0, 1)
        repeats = int(duration // bar)
        for rep in range(repeats):
            start = int((rep * bar + idx * (bar / 4)) * SR) % n
            # wrap around for a seamless loop
            end = start + seg_n
            if end <= n:
                out[start:end] += seg
            else:
                first = n - start
                out[start:] += seg[:first]
                out[: end - n] += seg[first:]
    # Slow global pad breathing and soft airy noise (periodic over the loop length).
    breath = 0.82 + 0.18 * np.sin(2 * np.pi * t / duration * 5.0)
    out *= breath
    rng = np.random.default_rng(7)
    noise = rng.normal(0, 1, n)
    # cheap lowpass via convolution with a small moving-average kernel
    kernel = np.ones(96) / 96.0
    noise = np.convolve(noise, kernel, mode="same")
    shimmer = np.sin(2 * np.pi * 523.25 * t) * 0.012 * (0.5 + 0.5 * np.sin(2 * np.pi * t / duration * 10))
    out = out + noise * 0.028 + shimmer
    # Ensure seamless boundary: crossfade last and first 2 seconds.
    xf = int(2.0 * SR)
    ramp = np.linspace(0, 1, xf)
    head = out[:xf].copy()
    tail = out[-xf:].copy()
    out[:xf] = head * ramp + tail * (1 - ramp)
    out[-xf:] = tail
    # Normalize to a calm -12 dBFS-ish peak.
    out = out / max(1e-6, np.max(np.abs(out))) * 0.26
    return out


def main() -> None:
    encode("ambient", ambient(), quality=3)
    encode("step", mix([
        (0.0, tone(95.0, 0.085, 0.34, decay=28, harmonic=0.08, noise=0.2, seed=2)),
        (0.0, tone(lambda t: 120 - 260 * t, 0.06, 0.08, decay=40)),
    ], 0.12), quality=4)
    encode("jump", tone(lambda t: 260 + 900 * t, 0.2, 0.26, decay=7, harmonic=0.12), quality=4)
    encode("land", tone(lambda t: 150 - 360 * t, 0.16, 0.42, decay=18, harmonic=0.2, noise=0.22, seed=3), quality=4)
    encode("interact", mix([
        (0.0, tone(440.0, 0.09, 0.24, decay=25, harmonic=0.25)),
        (0.02, tone(660.0, 0.11, 0.14, decay=22, harmonic=0.1)),
    ], 0.16), quality=4)
    encode("click", tone(880.0, 0.035, 0.16, decay=60, harmonic=0.05), quality=4)
    encode("txSubmitted", mix([
        (0.0, tone(lambda t: 320 + 420 * t, 0.22, 0.2, decay=5, harmonic=0.1)),
        (0.14, tone(523.25, 0.16, 0.18, decay=12, harmonic=0.16)),
    ], 0.36), quality=4)
    encode("success", mix([
        (0.0, tone(523.25, 0.2, 0.26, decay=7, harmonic=0.16)),
        (0.09, tone(659.25, 0.2, 0.24, decay=7, harmonic=0.16)),
        (0.18, tone(783.99, 0.3, 0.26, decay=5, harmonic=0.18)),
    ], 0.52), quality=4)
    encode("fail", mix([
        (0.0, tone(246.94, 0.22, 0.28, decay=6, harmonic=0.24)),
        (0.13, tone(196.0, 0.3, 0.26, decay=5, harmonic=0.24)),
    ], 0.48), quality=4)
    encode("badge", mix([
        (0.0, tone(659.25, 0.16, 0.22, decay=8, harmonic=0.14)),
        (0.08, tone(783.99, 0.16, 0.22, decay=8, harmonic=0.14)),
        (0.16, tone(1046.5, 0.18, 0.22, decay=8, harmonic=0.14)),
        (0.24, tone(1318.51, 0.34, 0.24, decay=5, harmonic=0.16)),
    ], 0.62), quality=4)


if __name__ == "__main__":
    main()

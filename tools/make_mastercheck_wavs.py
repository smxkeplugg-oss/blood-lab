#!/usr/bin/env python3
"""Generate mastercheck test WAVs and print independent reference values.

Reference loudness uses pyloudnorm with the DeMan/BS.1770-4 filter set.
Reference true peak uses scipy.signal.resample_poly at 4x oversampling.
Run with: PYTHONPATH=.pydeps python3 tools/make_mastercheck_wavs.py
"""
import math
import os
import struct
import sys
import wave

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".pydeps"))
import numpy as np
try:
    import pyloudnorm
    HAVE_PYLOUDNORM = True
except Exception:
    HAVE_PYLOUDNORM = False
try:
    from scipy.signal import resample_poly
    HAVE_SCIPY = True
except Exception:
    HAVE_SCIPY = False

RATE = 48000
CHANNELS = 2


def write_pcm16(path: str, samples: np.ndarray) -> None:
    """samples is shape (frames, channels), float in [-1, 1]."""
    ints = np.clip(np.round(samples * 32768.0), -32768, 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(CHANNELS)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(ints.tobytes())


def make_tone(seconds: float, amplitude: float, freq: float = 997.0) -> np.ndarray:
    frames = int(round(RATE * seconds))
    t = np.arange(frames, dtype=np.float64) / RATE
    x = amplitude * np.sin(2.0 * np.pi * freq * t)
    return np.stack([x, x], axis=1)


def make_clipped(seconds: float = 30.0, amplitude: float = 1.25, freq: float = 997.0) -> np.ndarray:
    frames = int(round(RATE * seconds))
    t = np.arange(frames, dtype=np.float64) / RATE
    x = amplitude * np.sin(2.0 * np.pi * freq * t)
    x = np.clip(x, -1.0, 32767.0 / 32768.0)
    return np.stack([x, x], axis=1)


def read_pcm16(path: str) -> np.ndarray:
    with wave.open(path, "rb") as w:
        rate = w.getframerate()
        ch = w.getnchannels()
        raw = w.readframes(w.getnframes())
    ints = np.frombuffer(raw, dtype="<i2").astype(np.float64)
    data = ints / 32768.0
    return rate, ch, data.reshape(-1, ch)


def lufs_pyloudnorm(data: np.ndarray, rate: int, filter_class: str = "DeMan") -> float:
    if HAVE_PYLOUDNORM:
        meter = pyloudnorm.Meter(rate, filter_class=filter_class)
        return float(meter.integrated_loudness(data))
    # Fallback BS.1770-4 implementation with DeMan coefficients.
    from scipy.signal import lfilter
    fs = float(rate)
    k1 = math.tan(math.pi * 1681.9744509555319 / fs)
    q1 = 0.7071752369554193
    vh = 10.0 ** (3.99984385397 / 20.0)
    vb = vh ** 0.499666774155
    a01 = 1.0 + k1 / q1 + k1 * k1
    b_shelf = np.array([(vh + vb * k1 / q1 + k1 * k1) / a01,
                        2.0 * (k1 * k1 - vh) / a01,
                        (vh - vb * k1 / q1 + k1 * k1) / a01])
    a_shelf = np.array([1.0, 2.0 * (k1 * k1 - 1.0) / a01,
                        (1.0 - k1 / q1 + k1 * k1) / a01])
    k2 = math.tan(math.pi * 38.13547087613982 / fs)
    q2 = 0.5003270373253953
    a02 = 1.0 + k2 / q2 + k2 * k2
    b_hp = np.array([1.0, -2.0, 1.0])
    a_hp = np.array([1.0, 2.0 * (k2 * k2 - 1.0) / a02,
                     (1.0 - k2 / q2 + k2 * k2) / a02])
    x = data.copy()
    for ch in range(x.shape[1]):
        y = lfilter(b_shelf, a_shelf, x[:, ch])
        x[:, ch] = lfilter(b_hp, a_hp, y)
    block = int(0.4 * rate)
    hop = int(0.1 * rate)
    powers = []
    for start in range(0, len(x) - block + 1, hop):
        seg = x[start:start + block, :]
        powers.append(float(np.mean(seg * seg, axis=0).sum()))
    powers = np.array(powers)
    with np.errstate(divide="ignore"):
        loud = -0.691 + 10.0 * np.log10(powers)
    abs_ok = loud >= -70.0
    if not np.any(abs_ok):
        return float("-inf")
    ungated = float(np.mean(powers[abs_ok]))
    rel_threshold = -0.691 + 10.0 * math.log10(ungated) - 10.0
    final_ok = (loud > -70.0) & (loud > rel_threshold)
    if not np.any(final_ok):
        return float("-inf")
    return float(-0.691 + 10.0 * math.log10(float(np.mean(powers[final_ok]))))


def true_peak_dbtp(data: np.ndarray) -> float:
    peak = float(np.max(np.abs(data)))
    if HAVE_SCIPY:
        for ch in range(data.shape[1]):
            up = resample_poly(data[:, ch], 4, 1)
            p = float(np.max(np.abs(up)))
            if p > peak:
                peak = p
    if peak <= 0.0:
        return float("-inf")
    return 20.0 * math.log10(peak)


def main() -> int:
    out_dir = sys.argv[1] if len(sys.argv) > 1 else "test_audio"
    os.makedirs(out_dir, exist_ok=True)
    specs = [
        ("mc_tone_30s.wav", make_tone(30.0, 0.4)),
        ("mc_quiet.wav", make_tone(30.0, 0.04)),
        ("mc_clipped.wav", make_clipped(30.0)),
        ("mc_wrong_length.wav", make_tone(29.5, 0.4)),
    ]
    for name, data in specs:
        path = os.path.join(out_dir, name)
        write_pcm16(path, data)
        rate, ch, norm = read_pcm16(path)
        lufs = lufs_pyloudnorm(norm, rate, "DeMan")
        lufs_default = lufs_pyloudnorm(norm, rate, "K-weighting")
        sample_peak = 20.0 * math.log10(float(np.max(np.abs(norm))))
        tp = true_peak_dbtp(norm)
        clips = int(np.sum(np.abs(norm) >= 1.0))
        duration = norm.shape[0] / rate
        print(f"FILE {name}")
        print(f"  duration: {duration:.6f} s")
        print(f"  lufs_pyloudnorm_deman: {lufs:.6f} LUFS")
        print(f"  lufs_pyloudnorm_default: {lufs_default:.6f} LUFS")
        print(f"  sample_peak_dbfs: {sample_peak:.6f} dBFS")
        print(f"  true_peak_dbtp_scipy4x: {tp:.6f} dBTP")
        print(f"  clipped_samples: {clips}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

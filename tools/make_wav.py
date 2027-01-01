#!/usr/bin/env python3
"""Generate a real test WAV and print the expected values independently."""
import math
import struct
import sys

def main() -> int:
    rate = 44100
    channels = 2
    bits = 16
    seconds = 1.0
    frames = int(rate * seconds)
    amplitude = 0.5
    freq = 440.0

    samples = []
    for i in range(frames):
        v = amplitude * math.sin(2.0 * math.pi * freq * i / rate)
        s = int(round(v * 32767.0))
        s = max(-32768, min(32767, s))
        samples.append(s)

    data = bytearray()
    for s in samples:
        for _ in range(channels):
            data += struct.pack("<h", s)

    block_align = channels * bits // 8
    byte_rate = rate * block_align
    fmt = struct.pack("<HHIIHH", 1, channels, rate, byte_rate, block_align, bits)
    riff_size = 4 + (8 + len(fmt)) + (8 + len(data))

    path = sys.argv[1] if len(sys.argv) > 1 else "test_tone.wav"
    with open(path, "wb") as f:
        f.write(b"RIFF")
        f.write(struct.pack("<I", riff_size))
        f.write(b"WAVE")
        f.write(b"fmt ")
        f.write(struct.pack("<I", len(fmt)))
        f.write(fmt)
        f.write(b"data")
        f.write(struct.pack("<I", len(data)))
        f.write(data)

    peak_int = max(abs(s) for s in samples)
    peak = peak_int / 32768.0
    dbfs = 20.0 * math.log10(peak)
    print(f"wrote {path}")
    print(f"sample_rate: {rate} Hz")
    print(f"channels: {channels}")
    print(f"bit_depth: {bits} bits")
    print(f"frames: {frames}")
    print(f"duration: {frames / rate:.3f} s")
    print(f"peak_int: {peak_int}")
    print(f"peak: {dbfs:.6f} dBFS (expected rounded: {dbfs:.2f})")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())

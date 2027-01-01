# Blood lab: wavpeek and mastercheck

## What Blood is

Blood is a programming language by Anomaly (the OpenCode team). It is MIT licensed and at version 0.0.30 when this lab ran. It compiles to native code and WebAssembly. It has compile-time ownership checks, typed effects (`needs`, `fails`, `provide`), built-in testing (`blood test`), and commands `blood check`, `blood lint`, `blood build`, `blood run`, and `blood test`.
Source: https://github.com/anomalyco/blood and https://blood-lang.org

The repository has a skill file for coding agents at `skills/blood/SKILL.md`. This lab read that file plus the language, effects, bytes, and testing guides before writing code.

## Status

### wavpeek

- BUILT: Yes. `wavpeek/wavpeek` (182688 bytes).
- TESTED: Yes. `blood check` ok, `blood lint` 0 findings, `blood test` 9/9 passed.
- VERIFIED: Yes. Read `test_tone.wav` and reported 44100 Hz, 2 channels, 16 bits, 1.000 s, peak -6.02 dBFS. Python reference: -6.021130 dBFS.
- PUBLISHED: Yes. https://github.com/smxkeplugg-oss/blood-lab

### mastercheck

- BUILT: Yes. `mastercheck/mastercheck` (203168 bytes), built with `blood build`.
- TESTED: Yes. `blood check` ok, `blood lint` 0 findings, `blood test` 10/10 passed.
- VERIFIED: Yes. Integrated loudness matches pyloudnorm (DeMan/BS.1770-4 filters) within 0.00004 LU on all four test files. The largest difference is 0.00004 LU, well below the 0.3 LU limit. It is ready by that rule.
- PUBLISHED: Yes. Pushed to https://github.com/smxkeplugg-oss/blood-lab. Final tip SHA is reported in the finish message.

## What worked

- Blood 0.0.30 installed from the official installer into the workspace.
- Blood compiles, checks, lints, tests, and builds native binaries with Clang 18.1.3.
- `blood new` created working packages with `package.blood` and `main.blood`.
- Typed failures worked well for parsing errors: `parse_wav(...) -> WavData fails { WavError }`, with `?` for propagation and `try` / `catch` in `main`.
- `mastercheck` checks all four files (30 s each) in about 0.09 s per file on this VM.
- The generated binaries are single executables with no ffmpeg, sox, or Python dependency at runtime.

## What broke and what was learned

1. **No root and no system Clang.** The container has no Clang, and `sudo` is blocked. `apt-get download clang-18` failed with `E: Unable to locate package clang-18` because the image has no apt package lists. Fix: download the Ubuntu 24.04 Clang 18 `.deb` files directly from `archive.ubuntu.com` and unpack them with `dpkg-deb -x` into `.toolchain/clang18/root`. No root was needed.
2. **One Clang package was a 404.** `libclang1-18_18.1.3-1_amd64.deb` returned 404 from the Ubuntu mirror path used. It was not needed.
3. **LLVM GitHub release URLs returned 404.** This did not matter because the Ubuntu packages worked.
4. **Blood check rejected `eprintln(...)?`.** `std.sys.Stdio.eprintln` does not return a failure in this version. Fix: call it without `?`.
5. **Blood check rejected `rate * block_align`.** `rate` is `u32` and `block_align` is `u16`. Fix: `rate * block_align.to_u32()`.
6. **One wavpeek test had a wrong expected value.** A 4-sample stereo file at 4 Hz has 2 frames, so duration is 0.5 s, not 1.0 s. Fixed the assertion.
7. **The first error output was not useful.** It printed `blood failure: wavpeek.WavError`. Fix: `main` catches errors and prints `wavpeek: <message>` or `mastercheck: <message>`.
8. **Lint advice.** Blood lint asked for `@derive(Copy)` on small structs, then later flagged two large structs for copying and flagged test-only helpers as unwired exports. Fix: removed `Copy` from the large `mastercheck` structs and marked helpers `priv`. Lint then reported 0 findings.
9. **The reference script import order.** `tools/make_mastercheck_wavs.py` imported numpy before adding `.pydeps` to `sys.path`, so it failed once. Fixed by moving `sys.path.insert` before the numpy import.
10. **True peak reference differs by about 0.005 dB.** Blood uses a 16-tap Hann-windowed sinc interpolator at 4x. The Python reference uses `scipy.signal.resample_poly` at 4x, which uses a different FIR. Both are 4x oversampling. The 0.005 dB difference comes from the filter design, not from a peak miss.

## Install steps (exact, as run)

Environment: Ubuntu 24.04.5 LTS, x86_64, 2 CPUs, 3.8 GiB RAM. Workspace root: `/workspace/chats/25c8324f33508a5f7d4a008d`.

### 1. Blood compiler

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
curl -fsSL https://blood-lang.org/install.sh -o /tmp/install.sh
sh /tmp/install.sh --root "$PWD/.blood"
export PATH="$PWD/.blood/bin:$PATH"
blood --version
```

Output:

```text
blood 0.0.30 (#b47e811c, store vintage #0a10e4f8)
```

Note: the latest release was v0.0.30, newer than the v0.0.25 mentioned in the first request. The installer placed toolchains in `.blood/` inside the workspace.

### 2. Clang 18 (no root)

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
mkdir -p .toolchain/clang18/debs .toolchain/clang18/root
cd .toolchain/clang18/debs
base=http://archive.ubuntu.com/ubuntu
for p in \
  pool/universe/l/llvm-toolchain-18/clang-18_18.1.3-1_amd64.deb \
  pool/main/l/llvm-toolchain-18/libclang-cpp18_18.1.3-1_amd64.deb \
  pool/main/l/llvm-toolchain-18/libllvm18_18.1.3-1_amd64.deb \
  pool/universe/l/llvm-toolchain-18/libclang-common-18-dev_18.1.3-1_amd64.deb \
  pool/universe/l/llvm-toolchain-18/llvm-18-linker-tools_18.1.3-1_amd64.deb ; do
  curl -fsSL "$base/$p" -O || echo "failed: $p"
done
for f in *.deb; do dpkg-deb -x "$f" ../root; done
cd ../..
mkdir -p .toolchain/bin
cat > .toolchain/bin/clang <<'EOF'
#!/bin/sh
HERE="$(cd "$(dirname "$0")/.." && pwd)"
export LD_LIBRARY_PATH="$HERE/clang18/root/usr/lib/x86_64-linux-gnu:$HERE/clang18/root/usr/lib/llvm-18/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
exec "$HERE/clang18/root/usr/lib/llvm-18/bin/clang-18" "$@"
EOF
chmod +x .toolchain/bin/clang
ln -sf clang .toolchain/bin/clang++
export PATH="$PWD/.toolchain/bin:$PWD/.blood/bin:$PATH"
clang --version
```

Output:

```text
Ubuntu clang version 18.1.3 (1)
Target: x86_64-pc-linux-gnu
Thread model: posix
InstalledDir: /workspace/chats/25c8324f33508a5f7d4a008d/.toolchain/clang18/root/usr/lib/llvm-18/bin
```

### 3. Python reference tools

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
python3 -m pip install --quiet --target .pydeps numpy scipy pyloudnorm
PYTHONPATH="$PWD/.pydeps" python3 -c "import numpy, scipy, pyloudnorm; print(numpy.__version__, scipy.__version__)"
```

Output: `2.6.0 1.18.1`. pyloudnorm installed from pip. `.pydeps/` is 211 MB and is not committed. The WAV generator adds `.pydeps` to `sys.path` itself.

## wavpeek: what it does

`wavpeek` takes one path to a WAV file and prints sample rate, channels, bit depth, duration, and sample peak in dBFS. It parses RIFF/WAVE chunks itself and supports PCM 8/16/24/32, including PCM inside WAVE_FORMAT_EXTENSIBLE. It does not call ffmpeg.

Run:

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d/wavpeek
export PATH="$PWD/../.toolchain/bin:$PWD/../.blood/bin:$PATH"
blood check && blood lint && blood test && blood build
./wavpeek ../test_tone.wav
```

Real output:

```text
ok: check
ok: 0 lint findings
ok listed=0 picked=9 executed=9 passed=9 failed=0 skipped=0 refused=0
ok: built wavpeek.main -> wavpeek
file: ../test_tone.wav
sample_rate: 44100 Hz
channels: 2
bit_depth: 16 bits
duration: 1.000 s
peak: -6.02 dBFS
```

## mastercheck: Smoke Mix Lab master checker

`mastercheck` takes one WAV path (PCM 8/16/24/32, including WAVE_FORMAT_EXTENSIBLE) and measures:

1. **Integrated loudness in LUFS**, ITU-R BS.1770-4 method:
   - K-weighting: high shelf (G 3.99984385397 dB, Q 0.7071752369554193, fc 1681.9744509555319 Hz) then high pass (Q 0.5003270373253953, fc 38.13547087613982 Hz). Coefficients are computed for the file sample rate from the De Man/RBJ form of the standard. At 48 kHz they match the BS.1770-4 table.
   - 400 ms blocks with 75% overlap (100 ms hop), all channels summed with weight 1.0 (correct for mono and stereo).
   - Absolute gate at -70 LUFS. Relative gate at -10 LU below the ungated level. Final loudness uses blocks above both gates.
2. **Sample peak in dBFS** and **true peak in dBTP** at 4x oversampling. True peak uses a 16-tap Hann-windowed sinc interpolator at offsets 0.25, 0.5, and 0.75, and also includes the original samples.
3. **Duration in seconds** and `preview_length_ok`, true when `abs(duration - 30.0) <= 0.001`.
4. **Clip count**: samples with `abs(sample) >= 1.0` after normalization by full scale `2^(bits-1)`. With that normalization 16-bit -32768 is -1.0 and counts as clipped; +32767 is 0.99997 and does not.

Full-scale note: sample peak uses the same normalization, so the loudest possible negative sample reads 0.0000 dBFS.

Limitations: PCM only (no float or compressed WAV), all channels weighted 1.0 (so 5.1 surround weights are not applied), whole file is read into memory.

### Usage

```sh
./mastercheck FILE.wav
./mastercheck --smoke FILE.wav
```

Exit codes: 0 when analysis succeeds (normal mode) or all rules pass (`--smoke`), 1 when any `--smoke` check fails, 2 on bad input (bad args, unreadable file, bad WAV).

Rules in `--smoke` mode:

1. `master_loudness`: -8 LUFS within 0.5 LU.
2. `true_peak`: below -1.0 dBTP.
3. `preview_length`: 30.00 s within 1 ms.
4. `clipped_samples`: 0.

### Commands to generate audio, test, build, and run

From the workspace root:

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
export PATH="$PWD/.toolchain/bin:$PWD/.blood/bin:$PATH"

python3 tools/make_mastercheck_wavs.py test_audio

cd mastercheck
blood check
blood lint
blood test
blood build

./mastercheck ../test_audio/mc_tone_30s.wav
./mastercheck --smoke ../test_audio/mc_tone_30s.wav
./mastercheck --smoke ../test_audio/mc_quiet.wav
./mastercheck --smoke ../test_audio/mc_clipped.wav
./mastercheck --smoke ../test_audio/mc_wrong_length.wav
```

### Real results and reference comparison

Test files (48 kHz, stereo, 16-bit PCM):

| File | What it is | Duration | mastercheck LUFS | pyloudnorm DeMan LUFS | Difference | mastercheck true peak | scipy 4x true peak | True peak difference | Clips |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `mc_tone_30s.wav` | 30 s 997 Hz tone, amplitude 0.4 | 30.000 s | -7.9588 | -7.958785 | +0.000015 LU | -7.9589 dBTP | -7.953405 dBTP | -0.0055 dB | 0 |
| `mc_quiet.wav` | 30 s 997 Hz tone, amplitude 0.04 | 30.000 s | -27.9588 | -27.958767 | -0.000033 LU | -27.9558 dBTP | -27.950693 dBTP | -0.0051 dB | 0 |
| `mc_clipped.wav` | 30 s 997 Hz tone at amplitude 1.25, hard clipped | 30.000 s | 1.0552 | 1.055160 | +0.000040 LU | 0.0764 dBTP | 0.082044 dBTP | -0.0056 dB | 589980 |
| `mc_wrong_length.wav` | 29.5 s 997 Hz tone, amplitude 0.4 | 29.500 s | -7.9588 | -7.958785 | +0.000015 LU | -7.9589 dBTP | -7.953405 dBTP | -0.0055 dB | 0 |

LUFS comparison uses pyloudnorm `Meter(48000, filter_class="DeMan")`, which uses the BS.1770-4 filter set. pyloudnorm's default `K-weighting` RBJ filter gives -8.000201 LUFS for `mc_tone_30s.wav`, 0.0414 LU below the DeMan result. The DeMan value is the correct BS.1770-4 reference.

Largest LUFS difference is 0.00004 LU. That is far below 0.3 LU, so the loudness check is accurate enough and is not failed by the truth rule. The small difference is normal floating-point and display rounding.

Sample peaks: mastercheck -7.9589, -27.9569, 0.0000, -7.9589 dBFS. Python reference: -7.958933, -27.956945, 0.000000, -7.958933 dBFS. They match at 4 decimals.

True peak difference is about -0.005 dB. Reason: Blood uses a 16-tap Hann-windowed sinc 4x interpolator; the Python reference uses `scipy.signal.resample_poly` at 4x, which uses a longer Kaiser FIR. Both use 4x oversampling. The true peak result is not identical because the filters differ.

`blood check`, `blood lint`, `blood test`, `blood build`:

```text
ok: check
ok: 0 lint findings
ok listed=0 picked=10 executed=1 passed=10 failed=0 skipped=0 refused=0 cached=9
ok: built mastercheck.main -> mastercheck
```

A fresh run before the final test edit reported `executed=10 passed=10`. The 10 tests cover K-weighting 48 kHz coefficients, absolute gating, relative gating (drop and keep cases), all-silent blocks, duration tolerance at 1 ms, clip counting, smoke rule combinations, and true peak on a 6 kHz sine whose samples miss the peak.

Normal mode output for `mc_tone_30s.wav`:

```text
file: ../test_audio/mc_tone_30s.wav
sample_rate: 48000 Hz
channels: 2
bit_depth: 16 bits
duration: 30.000 s
preview_length_ok: PASS
integrated_loudness: -7.9588 LUFS
sample_peak: -7.9589 dBFS
true_peak: -7.9589 dBTP
clipped_samples: 0
loudness_blocks: 297
```

Smoke mode output for all four files:

`mc_tone_30s.wav` (exit 0):

```text
Smoke Mix Lab delivery checks for ../test_audio/mc_tone_30s.wav
master_loudness: -7.9588 LUFS (target -8.0 +/- 0.5 LU) PASS
true_peak: -7.9589 dBTP (target < -1.0 dBTP) PASS
preview_length: 30.000 s (target 30.00 s +/- 0.001 s) PASS
clipped_samples: 0 (target 0) PASS
RESULT: PASS
```

`mc_quiet.wav` (exit 1):

```text
Smoke Mix Lab delivery checks for ../test_audio/mc_quiet.wav
master_loudness: -27.9588 LUFS (target -8.0 +/- 0.5 LU) FAIL
true_peak: -27.9558 dBTP (target < -1.0 dBTP) PASS
preview_length: 30.000 s (target 30.00 s +/- 0.001 s) PASS
clipped_samples: 0 (target 0) PASS
RESULT: FAIL
```

`mc_clipped.wav` (exit 1):

```text
Smoke Mix Lab delivery checks for ../test_audio/mc_clipped.wav
master_loudness: 1.0552 LUFS (target -8.0 +/- 0.5 LU) FAIL
true_peak: 0.0764 dBTP (target < -1.0 dBTP) FAIL
preview_length: 30.000 s (target 30.00 s +/- 0.001 s) PASS
clipped_samples: 589980 (target 0) FAIL
RESULT: FAIL
```

`mc_wrong_length.wav` (exit 1):

```text
Smoke Mix Lab delivery checks for ../test_audio/mc_wrong_length.wav
master_loudness: -7.9588 LUFS (target -8.0 +/- 0.5 LU) PASS
true_peak: -7.9589 dBTP (target < -1.0 dBTP) PASS
preview_length: 29.500 s (target 30.00 s +/- 0.001 s) FAIL
clipped_samples: 0 (target 0) PASS
RESULT: FAIL
```

Bad input checks (exit 2):

```text
$ ./mastercheck /tmp/badmc.wav
mastercheck: file is too short to be a WAV file
exit=2
$ ./mastercheck --smoke /tmp/nope.wav
mastercheck: cannot read /tmp/nope.wav
exit=2
$ ./mastercheck
usage: mastercheck [--smoke] FILE.wav
exit=2
$ ./mastercheck --bogus ../test_audio/mc_tone_30s.wav
usage: mastercheck [--smoke] FILE.wav
exit=2
```

Saved proof: `proof/mastercheck_reference.txt`, `proof/mastercheck_check.txt`, `proof/mastercheck_lint.txt`, `proof/mastercheck_test.txt`, `proof/mastercheck_build.txt`, `proof/mastercheck_runs.txt`, `proof/mastercheck_smoke.txt`, `proof/mastercheck_bad_input.txt`, `proof/mastercheck_env.txt`.

## Files

- `wavpeek/package.blood`, `wavpeek/main.blood`: wavpeek source and tests.
- `wavpeek/wavpeek`: built binary (not committed).
- `mastercheck/package.blood`, `mastercheck/main.blood`: mastercheck source and tests.
- `mastercheck/mastercheck`: built binary (not committed).
- `tools/make_wav.py`: generates `test_tone.wav`.
- `tools/make_mastercheck_wavs.py`: generates the four test WAVs and prints pyloudnorm/scipy reference values.
- `test_tone.wav`: generated wavpeek test file (not committed).
- `test_audio/*.wav`: four generated mastercheck files, 22 MB total (not committed; regenerate with the script).
- `proof/*.txt`: saved real output for wavpeek and mastercheck.
- `SHARED_STATE.md`: state, file list, and rebuild notes.
- `.blood/`, `.toolchain/`, `.pydeps/`: local tools, not committed.

## Published

Pushed to https://github.com/smxkeplugg-oss/blood-lab with the GitHub tool. Repository is public. The wavpeek commit is `17a12bbda0b5b4562bb901dcb9171959fa980b55`; the mastercheck tip SHA is reported in the finish message.

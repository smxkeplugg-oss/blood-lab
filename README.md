# Blood lab: wavpeek

## What Blood is

Blood is a programming language by Anomaly (the OpenCode team). It is MIT licensed and at version 0.0.30 when this lab ran. It compiles to native code and WebAssembly. It has compile-time ownership checks, typed effects (`needs`, `fails`, `provide`), built-in testing (`blood test`), and commands `blood check`, `blood lint`, `blood build`, `blood run`, and `blood test`.
Source: https://github.com/anomalyco/blood and https://blood-lang.org

The repository has a skill file for coding agents at `skills/blood/SKILL.md`. This lab read that file plus the language, effects, bytes, and testing guides before writing code.

## Status

- BUILT: Yes. `wavpeek` compiles to a native binary with `blood build`. The binary is `wavpeek/wavpeek` (182688 bytes).
- TESTED: Yes. `blood check` is ok, `blood lint` reports 0 findings, and `blood test` reports 9 picked, 9 executed, 9 passed, 0 failed.
- VERIFIED: Yes. The binary read `test_tone.wav` and reported 44100 Hz, 2 channels, 16 bits, 1.000 s, peak -6.02 dBFS. An independent Python script computed peak -6.021130 dBFS from the same file.
- PUBLISHED: Yes. Pushed to https://github.com/smxkeplugg-oss/blood-lab with the GitHub tool. See the Published section for the commit SHA.

## What worked

- Blood 0.0.30 installed from the official installer into the workspace.
- Blood compiles, checks, lints, tests, and builds native binaries with Clang 18.1.3.
- `blood new wavpeek` created a working package with `package.blood` and `main.blood`.
- The typed failure system worked well for parsing errors: `parse_wav(...) -> WavInfo fails { WavError }`, with `?` for propagation and `try` / `catch` in `main`.
- Blood tests ran 9 cases in one file, including header parsing, peak math for 8, 16, 24, and 32 bit PCM, silence, and error paths.
- `blood check` and `blood test` were fast on this small package.
- The generated binary is a single 182 KB executable that does not call ffmpeg or any other audio tool.

## What broke and what was learned

1. **No root and no system Clang.** The container has no Clang, and `sudo` is blocked. `apt-get download clang-18` failed with `E: Unable to locate package clang-18` because the image has no apt package lists. Fix: download the Ubuntu 24.04 Clang 18 `.deb` files directly from `archive.ubuntu.com` and unpack them with `dpkg-deb -x` into `.toolchain/clang18/root`. No root was needed.
2. **One Clang package was a 404.** `libclang1-18_18.1.3-1_amd64.deb` returned 404 from the Ubuntu mirror path used. It was not needed: the driver, C++ library, LLVM library, resource headers, and linker tools were enough to compile and link a test C program and to build Blood binaries.
3. **LLVM GitHub release URLs returned 404.** The prebuilt LLVM archive URLs tried for 18.1.8 through 21.1.0 returned 404. This did not matter because the Ubuntu packages worked.
4. **Blood check rejected `eprintln(...)?`.** `std.sys.Stdio.eprintln` does not return a failure in this version, so `?` on it was a type mismatch. Fix: call it without `?`.
5. **Blood check rejected `rate * block_align`.** `rate` is `u32` and `block_align` is `u16`, so the check asked for `.to_u32()`. Fix: `rate * block_align.to_u32()`.
6. **One test had a wrong expected value.** This was my test bug, not a Blood bug: a 4-sample stereo file at 4 Hz has 2 frames, so duration is 0.5 s, not 1.0 s. Fixed the assertion.
7. **The first error message for a bad WAV was not useful.** It printed `blood failure: wavpeek.WavError`. Fix: `main` now catches the errors and prints `wavpeek: <message>`, for example `wavpeek: file is too short to be a WAV file`.
8. **Lint advice.** Blood lint suggested `@derive(Copy)` for the small `WavInfo` struct and flagged test-only helpers as unwired exports. Fix: added `@derive(Copy)` and marked helpers `priv`. Lint then reported 0 findings.
9. **blood test cache.** A second run showed `executed=0 ... cached=9`. Touching the source forced a fresh run and showed `executed=9 passed=9`. The cache is expected Blood behavior.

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

Note: the latest release was v0.0.30, newer than the v0.0.25 mentioned in the request. The installer placed toolchains in `.blood/` inside the workspace.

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

The clang wrapper is needed because the unpacked libraries are not in the system library path.

## wavpeek: what it does

`wavpeek` takes one path to a WAV file and prints:

- sample rate in Hz
- channel count
- bit depth in bits
- duration in seconds
- peak level in dBFS

It parses the RIFF/WAVE container itself: the `RIFF` and `WAVE` tags, then each chunk header (`fmt `, `data`, and skipping unknown chunks with even-byte padding). It reads the `fmt ` fields directly from the bytes. It supports PCM (format tag 1), including PCM inside `WAVE_FORMAT_EXTENSIBLE` (tag 0xFFFE), at 8, 16, 24, or 32 bits per sample.

For the peak, it decodes every sample from the `data` chunk, normalizes it by full scale (128, 32768, 8388608, or 2147483648), finds the largest absolute value, and computes `20 * log10(peak)`. Digital silence prints `-inf dBFS`. Duration is `frames / sample_rate`, where `frames = data_size / block_align`.

It does not use ffmpeg, sox, or any external audio tool. It reads the file with `std.sys.Fs.read` and writes with `std.sys.Stdio.write_out`.

Limitations: it rejects IEEE float WAVs and compressed formats. It reads the whole file into memory. It does not parse RF64 or BWF metadata.

## Commands to check, test, build, and run

Run from the workspace root:

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
export PATH="$PWD/.toolchain/bin:$PWD/.blood/bin:$PATH"

python3 tools/make_wav.py test_tone.wav

cd wavpeek
blood check
blood lint
blood test
blood build
./wavpeek ../test_tone.wav
```

## Real output

`blood check`:

```text
ok: check
```

`blood lint`:

```text
ok: 0 lint findings
```

`blood test` (fresh run):

```text
ok listed=0 picked=9 executed=9 passed=9 failed=0 skipped=0 refused=0
```

`blood build`:

```text
ok: built wavpeek.main -> wavpeek
```

`./wavpeek ../test_tone.wav`:

```text
file: ../test_tone.wav
sample_rate: 44100 Hz
channels: 2
bit_depth: 16 bits
duration: 1.000 s
peak: -6.02 dBFS
```

Exit code: 0.

Independent check with Python (`python3 tools/make_wav.py test_tone.wav`):

```text
wrote test_tone.wav
sample_rate: 44100 Hz
channels: 2
bit_depth: 16 bits
frames: 44100
duration: 1.000 s
peak_int: 16383
peak: -6.021130 dBFS (expected rounded: -6.02)
```

Bad input check:

```text
$ printf 'not a wav' > /tmp/bad.wav
$ ./wavpeek /tmp/bad.wav
wavpeek: file is too short to be a WAV file
exit=1
```

Usage check:

```text
$ ./wavpeek
usage: wavpeek FILE.wav
exit=2
```

The generated test tone is 1.000 s, 44100 Hz, 2 channels, 16 bit, 440 Hz sine at amplitude 0.5. Its SHA-256 is `5a2b80f47dbceb8b705479b1d0c7a425f4ac79ed11429f139db03a2b292eb040`.

## Tests in Blood

The 9 tests in `wavpeek/main.blood` cover:

1. 16-bit stereo WAV header, frames, duration, and peak.
2. 8-bit unsigned PCM peak.
3. 24-bit PCM peak.
4. 32-bit PCM peak.
5. Digital silence gives negative infinity and prints `-inf dBFS`.
6. Short input is rejected.
7. Non-RIFF input is rejected.
8. A WAV with no `fmt ` chunk is rejected.
9. A WAV with data but no `fmt ` chunk is rejected.

## Files

- `wavpeek/package.blood`: package manifest.
- `wavpeek/main.blood`: parser, report formatter, CLI entry, and tests.
- `wavpeek/wavpeek`: built native binary (gitignored in the repo, rebuild with `blood build`).
- `tools/make_wav.py`: generates the real test WAV and prints independent expected values.
- `test_tone.wav`: generated test file (not committed; run `python3 tools/make_wav.py test_tone.wav`).
- `proof/check.txt`, `proof/lint.txt`, `proof/test.txt`, `proof/build.txt`, `proof/run.txt`, `proof/env.txt`: saved output.
- `SHARED_STATE.md`: state, file list, and rebuild notes.
- `.blood/`: Blood 0.0.30 toolchain installed in the workspace (not published).
- `.toolchain/`: unpacked Clang 18 (not published).

## Published

Pushed to https://github.com/smxkeplugg-oss/blood-lab with the GitHub tool. Repository is public. Commit SHA for the code and README: `17a12bbda0b5b4562bb901dcb9171959fa980b55`. A later small commit updates this SHA text; the final tip SHA is reported in the finish message.

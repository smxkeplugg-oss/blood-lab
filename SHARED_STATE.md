# SHARED_STATE: Blood lab (wavpeek)

## State

- Date: 2027-01-01.
- Workspace: `/workspace/chats/25c8324f33508a5f7d4a008d`.
- OS: Ubuntu 24.04.5 LTS, x86_64, no root.
- Blood: 0.0.30 (`#b47e811c`), installed at `.blood/` with the official installer. Release v0.0.30 was the latest; the task mentioned v0.0.25.
- Clang: Ubuntu clang 18.1.3, downloaded as `.deb` files and unpacked at `.toolchain/clang18/root`, with wrapper `.toolchain/bin/clang`.
- BUILT: `wavpeek/wavpeek`, 182688 bytes.
- TESTED: `blood check` ok, `blood lint` 0 findings, `blood test` 9/9 passed.
- VERIFIED: ran the binary on `test_tone.wav`; output matched the independent Python calculation (-6.02 dBFS rounded, Python -6.021130 dBFS).
- PUBLISHED: Yes. https://github.com/smxkeplugg-oss/blood-lab (public). Code and README pushed with the GitHub tool; commit 17a12bbda0b5b4562bb901dcb9171959fa980b55. Final tip SHA is reported in the finish message.
- No client work, no live sites, no keys, no deploy. Only this workspace was changed.

## Files

- `wavpeek/main.blood`: Blood source. Contains `parse_wav`, `format_report`, `main`, and 9 tests.
- `wavpeek/package.blood`: package name `wavpeek`, version `0.1.0`, entry `wavpeek.main`.
- `wavpeek/.gitignore`: default ignores from `blood new`.
- `wavpeek/AGENTS.md`: default note from `blood new`.
- `wavpeek/wavpeek`: compiled binary. Rebuild with `blood build`.
- `tools/make_wav.py`: generates `test_tone.wav` and prints independent expected values.
- `test_tone.wav`: 44100 Hz, stereo, 16 bit, 1.000 s, 440 Hz sine at 0.5 amplitude. SHA-256 `5a2b80f47dbceb8b705479b1d0c7a425f4ac79ed11429f139db03a2b292eb040`.
- `proof/check.txt`, `proof/lint.txt`, `proof/test.txt`, `proof/build.txt`, `proof/run.txt`, `proof/env.txt`: captured real output.
- `README.md`: overview, install steps, commands, output, status.
- `SHARED_STATE.md`: this file.
- `.blood/`: 246 MB installed Blood toolchain. Not meant for git.
- `.toolchain/`: 238 MB unpacked Clang 18 plus `.deb` files. Not meant for git.

## How to rebuild

From the workspace root:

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

Expected output:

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

If `.blood` or `.toolchain` is missing after a restore, re-run the install steps in `README.md`. Both directories are workspace-local and large, so treat them as rebuildable toolchains rather than source.

## Notes for the next person

- The `PATH` needs both `.toolchain/bin` and `.blood/bin`. The clang wrapper sets `LD_LIBRARY_PATH` for the unpacked LLVM libraries.
- `blood test` can serve cached results. Add a source change or use a fresh cache if you need to see `executed=9`.
- `wavpeek` supports PCM 8/16/24/32 bit, including PCM inside WAVE_FORMAT_EXTENSIBLE. It rejects float WAVs.
- Do not commit `.blood/`, `.toolchain/`, or the compiled `wavpeek/wavpeek` binary to the public lab repo.

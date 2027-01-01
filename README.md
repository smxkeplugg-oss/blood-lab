# Blood lab: wavpeek, mastercheck, and mastergate

## What Blood is

Blood, by Anomaly (the OpenCode team), is an MIT licensed language at version 0.0.30 that compiles to native code and WebAssembly. It has typed effects and built-in testing. Sources: https://github.com/anomalyco/blood and https://blood-lang.org. The agent guide is `skills/blood/SKILL.md`.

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

### mastergate

- BUILT: Yes. `mastergate/mastercheck.wasm` (17,940 bytes), built from `mastergate/blood/` with Blood 0.0.30 for `wasm32-unknown-unknown`; static page `mastergate/index.html` with `core.js`, `app.js`, `styles.css`, and `sw.js`. The repo ships the gzip module as three 3,705-byte byte parts (`mastergate/mastercheck.wasm.gz.1`, `.2`, `.3`; 11,115 bytes total), joined and decompressed by the page with `DecompressionStream("gzip")`.
- TESTED: Yes. `blood check` ok, `blood lint` 0 findings. Node WASM check matches the `mastercheck` binary on all four test files. Playwright Chromium 161.0.8219.4 at 390x844 reported `Failures: 0` and `ALL CHECKS PASSED` for the local page, and `Failures: 0` and `ALL LIVE CHECKS PASSED` against https://mastergate-6kq.pages.dev/.
- VERIFIED: Yes. Page numbers match the `mastercheck` binary at 4 decimals on all four files, with 0.0000 LU and 0.0000 dB difference; every Smoke rule PASS/FAIL matches. Live checks: HTTP 200 over HTTPS, all 8 live files byte identical to local, live `mc_tone_30s.wav` gave `-7.9588 LUFS, PASS`, no sideways scroll at 390px, no console errors, and offline reload worked. See `proof/mastergate_live_test.txt`, `proof/mastergate_browser_test.txt`, and `proof/mastergate_wasm_node.txt`.
- PUBLISHED: Yes. Live on Cloudflare Pages at https://mastergate-6kq.pages.dev/ (project `mastergate`, direct upload, 8 static files). Also pushed to https://github.com/smxkeplugg-oss/blood-lab under `mastergate/` and `proof/`. The final tip SHA is reported in the finish message.

## What worked

- Blood 0.0.30 compiles, checks, lints, tests, and builds native binaries and WASM in this workspace.
- Typed failures worked well for WAV parsing errors, with `?` for propagation and `try` / `catch` in `main`.
- `mastercheck` checks each 30 s file in about 0.09 s on this VM; the binaries need no ffmpeg, sox, or Python at runtime.
- Blood 0.0.30 built a browser WebAssembly module with `blood build --target wasm32-unknown-unknown --emit cdylib`. The Blood WASM target worked; no local server fallback and no JS port of the analysis were needed.
- `mg_analyze` receives normalized interleaved f64 samples from the JS WAV decoder. At 48 kHz its results match the native `mastercheck` binary exactly at 4 decimals.
- The page works offline after load through a service worker; the Playwright test reloaded it offline and checked `mc_tone_30s.wav` with the same numbers.

## What broke and what was learned

1. No root and no system Clang: downloaded Ubuntu 24.04 Clang 18 debs into `.toolchain/clang18/root`; `libclang1-18` was a 404 and not needed; LLVM GitHub release URLs also returned 404.
2. `blood check` rejected `eprintln(...)?` (no failure in this version); call without `?`.
3. `rate * block_align` failed (u32 times u16); use `block_align.to_u32()`.
4. One wavpeek test expected 1.0 s for a 2-frame, 4 Hz stereo file; fixed to 0.5 s.
5. First error output was only `blood failure: wavpeek.WavError`; `main` now catches and prints `wavpeek: <message>` or `mastercheck: <message>`.
6. Blood lint asked for `@derive(Copy)` on small structs, then flagged two large structs and test-only helpers; removed Copy from large structs, marked helpers `priv`; lint reported 0 findings.
7. `tools/make_mastercheck_wavs.py` imported numpy before adding `.pydeps` to `sys.path`; moved the path insert first.
8. True peak differs from the scipy reference by about 0.005 dB because Blood uses a 16-tap Hann-windowed sinc 4x interpolator while scipy uses a different FIR; both are 4x oversampling.

Mastergate build issues (details in `mastergate/README.md`): `wasm-ld` was missing from PATH; `mastercheck` had no `@export` for cdylib; the new package needed `pub fn main()` and `ffi: Ffi { symbols: ["mg_analyze"] }`; `[f64]` slice length is elements, not bytes; headless Chromium needed libs unpacked under `/tmp/chromium-root`; large single wasm/gzip uploads failed, so the repo ships three 3,705-byte raw gzip parts joined in the page; the first screenshot fell back to monospace and the body stack was changed to sans-serif.

Cloudflare Pages direct upload needed wrangler's BLAKE3 asset key, `blake3(base64(content) + extension)[:32]`, and manifest paths with a leading `/`. Wrong keys or missing leading slashes can fail or serve 404/500. The deploy used the exact keys and verified bytes. `/index.html` returns HTTP 308 to `/`, and `/` returns HTTP 200 byte identical to `index.html`.

## Install steps (done, short)

Environment: Ubuntu 24.04.5 LTS, x86_64. Workspace: `/workspace/chats/25c8324f33508a5f7d4a008d`. Blood 0.0.30, Clang 18.1.3, and Python reference deps were installed under `.blood/`, `.toolchain/clang18/root`, and `.pydeps/` (not committed). Rebuild commands are in `SHARED_STATE.md`; repeat those install steps if a restore removes these folders.

## wavpeek: what it does

`wavpeek` takes one WAV path and prints sample rate, channels, bit depth, duration, and sample peak in dBFS. It parses RIFF/WAVE chunks itself (PCM 8/16/24/32, including PCM inside WAVE_FORMAT_EXTENSIBLE) and does not call ffmpeg.

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d/wavpeek
export PATH="$PWD/../.toolchain/bin:$PWD/../.blood/bin:$PATH"
blood check && blood lint && blood test && blood build
./wavpeek ../test_tone.wav
```

Real output: `ok: check`; `ok: 0 lint findings`; `ok listed=0 picked=9 executed=9 passed=9 failed=0 skipped=0 refused=0`; `ok: built wavpeek.main -> wavpeek`. `test_tone.wav` reports 44100 Hz, 2 channels, 16 bits, 1.000 s, peak -6.02 dBFS (Python reference -6.021130 dBFS).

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

A fresh run before the final test edit reported `executed=10 passed=10`. Tests cover K-weighting 48 kHz coefficients, absolute gating, relative gating (drop and keep), all-silent blocks, duration tolerance at 1 ms, clip counting, smoke rule combinations, and true peak on a 6 kHz sine whose samples miss the peak.

Normal mode for `mc_tone_30s.wav`: 48000 Hz, 2 channels, 16 bits, duration 30.000 s, `integrated_loudness: -7.9588 LUFS`, `sample_peak: -7.9589 dBFS`, `true_peak: -7.9589 dBTP`, `clipped_samples: 0`, 297 loudness blocks.

Smoke mode printed the four values and rule lines per file: `mc_tone_30s` PASS exit 0; `mc_quiet` FAIL (`master_loudness`) exit 1; `mc_clipped` FAIL (`master_loudness`, `true_peak`, `clipped_samples`) exit 1; `mc_wrong_length` FAIL (`preview_length`) exit 1. Bad input exits 2 with `mastercheck: ...` or the usage line (too-short WAV, missing file, missing argument, bad flag).

Saved proof: `proof/mastercheck_reference.txt`, `proof/mastercheck_check.txt`, `proof/mastercheck_lint.txt`, `proof/mastercheck_test.txt`, `proof/mastercheck_build.txt`, `proof/mastercheck_runs.txt`, `proof/mastercheck_smoke.txt`, `proof/mastercheck_bad_input.txt`, `proof/mastercheck_env.txt`.

## mastergate: browser checker

`mastergate` is a static, phone-first page that runs the same Smoke Mix Lab checks as `mastercheck` fully in the browser. It has one drop zone / file picker, reads one WAV in JS, normalizes the samples to interleaved f64, and passes the buffer and format to `mg_analyze` in `mastercheck.wasm`. The Blood WASM target worked; no fallback server or JS analysis port was used. Full details, the WASM contract, and the failure notes are in `mastergate/README.md`.

Live site: https://mastergate-6kq.pages.dev/ on Cloudflare Pages (project `mastergate`, direct upload, 8 static files). Under the result card is the line `Free check. Mastering and mixing by Smoke Mix Lab, smokemixlab.org`, with the link on `smokemixlab.org`. The service worker cache is `mastergate-v2`.

The page shows LUFS, true peak, duration, clips, and PASS/FAIL for each rule with its target: loudness -8.0 LUFS +/- 0.5 LU; true peak below -1.0 dBTP; length 30.00 s +/- 0.001 s; clipped samples 0. The footer is exactly `Mastering and mixing by Smoke Mix Lab, smokemixlab.org`. No signup, no analytics, no external requests. A service worker caches the page and the three gzip WASM parts for offline reloads.

### Build and test (exact)

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
export PATH="$PWD/.toolchain/bin:$PWD/.blood/bin:$PATH"
export BLOOD_WASM_LD="$PWD/.toolchain/bin/wasm-ld"
cd mastergate/blood
blood check
blood lint
blood build --release --opt z --lto full --target wasm32-unknown-unknown --emit cdylib -o ../mastercheck.wasm
cd ..
gzip -9 -n -c mastercheck.wasm > mastercheck.wasm.gz
python3 - <<'EOF'
from pathlib import Path
gz = Path("mastercheck.wasm.gz").read_bytes()
chunk = (len(gz) + 2) // 3
for i in range(3):
    Path(f"mastercheck.wasm.gz.{i+1}").write_bytes(gz[i*chunk:(i+1)*chunk])
EOF
cd ..
node mastergate/test_wasm.cjs
NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_browser.cjs
NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_live.cjs
```

Real build output: `ok: check`, `ok: 0 lint findings`, `ok: built mastergate -> ../mastercheck.wasm`. Build result: 17,940-byte WASM, gzip 11,115 bytes, three 3,705-byte parts. Serve `mastergate/` as static files; `test_browser.cjs` starts its own local HTTP server. Playwright Chromium 161.0.8219.4 was installed in `/tmp/mg-pw`; Chromium libs and fonts in `/tmp/chromium-root` (not committed). `test_browser.cjs` detects `/tmp/chromium-root` and sets `LD_LIBRARY_PATH` and `FONTCONFIG_PATH`. The test exited 0 with `Failures: 0` and `ALL CHECKS PASSED`; the real log is `proof/mastergate_browser_test.txt`.

### Real browser results (390x844, Chromium, Playwright)

| File | LUFS | True peak | Duration | Clips | Failed Smoke rules | Overall |
| --- | --- | --- | --- | --- | --- | --- |
| `mc_tone_30s.wav` | -7.9588 | -7.9589 | 30.000 s | 0 | none | PASS |
| `mc_quiet.wav` | -27.9588 | -27.9558 | 30.000 s | 0 | Loudness | FAIL |
| `mc_clipped.wav` | 1.0552 | 0.0764 | 30.000 s | 589980 | Loudness, True peak, Clipped samples | FAIL |
| `mc_wrong_length.wav` | -7.9588 | -7.9589 | 29.500 s | 0 | Length | FAIL |

Page values matched the compiled `mastercheck` binary at 4 decimals (0.0000 LU and 0.0000 dB difference); all PASS/FAIL badges matched, with the target text beside each rule. The test also passed: no sideways scroll (`scrollWidth=390`, `innerWidth=390`), 17px body text, drop zone 148px tall, picker target 346x144px, exact footer, no forms or signup fields, one link to https://smokemixlab.org/, no external requests, no console or page errors. Offline reload worked after the service worker took control, and an offline check of `mc_tone_30s.wav` returned `-7.9588 LUFS, -7.9589 dBTP, 30.000 s, 0, PASS`.

Live check (`mastergate/test_live.cjs`, Chromium 161, 390x844): https://mastergate-6kq.pages.dev/ returned HTTP 200 over HTTPS; all 8 live files were byte identical to local; all three WASM gzip parts returned HTTP 200; the live page gave `-7.9588 LUFS, -7.9589 dBTP, 30.000 s, 0` and `PASS`; `scrollWidth=390`, `innerWidth=390`; no console errors, page errors, or external requests; cache `mastergate-v2` held all 8 paths; offline reload worked and the offline WAV check gave `-7.9588 LUFS, PASS`. Real log: `proof/mastergate_live_test.txt`. Screenshots: `proof/mastergate_live_result_390.png` and `proof/mastergate_live_offline_390.png`.

### Untested and limits

Real phones (iOS Safari, Android Chrome), Firefox, other widths, and a custom domain were not tested; the live site is HTTPS on pages.dev, and proof is headless Chromium 161 at 390x844 only. Only 48 kHz stereo 16-bit WAVs were tested; 8/24/32-bit, mono, and WAVE_FORMAT_EXTENSIBLE decode paths exist but are untested in the browser, as are invalid WAV errors, huge files, and out-of-memory behavior. Screenshots are local only: `proof/mastergate_*.png` (not committed). No deploy to smokemixlab.org itself; the live site is on pages.dev only.

## Files

- `wavpeek/package.blood`, `wavpeek/main.blood`: wavpeek source and tests.
- `wavpeek/wavpeek`: built binary (not committed).
- `mastercheck/package.blood`, `mastercheck/main.blood`: mastercheck source and tests.
- `mastercheck/mastercheck`: built binary (not committed).
- `mastergate/blood/package.blood`, `mastergate/blood/main.blood`: Blood WASM package source, same analysis math as `mastercheck`, with `@export("mg_analyze")`.
- `mastergate/mastercheck.wasm`: local built WASM module, 17,940 bytes (not committed).
- `mastergate/mastercheck.wasm.gz.1`, `.2`, `.3`: committed 3,705-byte gzip byte parts loaded and joined by the page.
- `mastergate/index.html`, `styles.css`, `core.js`, `app.js`, `sw.js`: static page, JS WAV decoder, WASM caller, and offline service worker.
- `mastergate/test_wasm.cjs`: Node check of WASM against the four WAVs.
- `mastergate/test_browser.cjs`: Playwright local proof script.
- `mastergate/test_live.cjs`: Playwright live proof script for https://mastergate-6kq.pages.dev/.
- `proof/mastergate_wasm_node.txt`, `proof/mastergate_browser_test.txt`, `proof/mastergate_live_test.txt`: saved real mastergate output.
- `proof/mastergate_*.png`: local screenshots from the Playwright local and live proofs (not committed).
- `tools/make_wav.py`: generates `test_tone.wav`.
- `tools/make_mastercheck_wavs.py`: generates the four test WAVs and prints pyloudnorm/scipy reference values.
- `test_tone.wav`: generated wavpeek test file (not committed).
- `test_audio/*.wav`: four generated mastercheck files, 22 MB total (not committed; regenerate with the script).
- `proof/*.txt`: saved real output for wavpeek and mastercheck.
- `SHARED_STATE.md`: state, file list, and rebuild notes.
- `.blood/`, `.toolchain/`, `.pydeps/`: local tools, not committed.

## Published

Pushed to https://github.com/smxkeplugg-oss/blood-lab with the GitHub tool. Repository is public. The wavpeek commit is `17a12bbda0b5b4562bb901dcb9171959fa980b55`. The mastercheck tip before mastergate was `1130b5b00f564c335047a2c63fd8ca9209a23827`. The mastergate commits are in the repository under `mastergate/` and `proof/`; the final tip SHA is reported in the finish message.

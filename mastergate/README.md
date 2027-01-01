# mastergate

Phone-first static page that runs the Smoke Mix Lab checks fully in the browser with Blood WebAssembly. No server analysis, no signup, no external requests, works offline after load.

Live URL: https://mastergate-6kq.pages.dev/ (Cloudflare Pages project `mastergate`, direct upload, HTTPS).

Under the result card is the line `Free check. Mastering and mixing by Smoke Mix Lab, smokemixlab.org`, with the link on `smokemixlab.org`.

## What it does

- One drop zone and file picker; accepts one WAV.
- `core.js` decodes PCM WAV in JS (8/16/24/32-bit, mono/stereo/multi-channel, WAVE_FORMAT_EXTENSIBLE), normalizes to interleaved f64 samples, and calls the Blood module.
- `mastercheck.wasm` computes BS.1770-4 integrated LUFS, sample peak, 4x true peak, duration, clipped samples, and the four Smoke rules.
- Result card shows LUFS, true peak, duration, clips, and PASS/FAIL for each rule with its target:
  - Loudness: -8.0 LUFS +/- 0.5 LU.
  - True peak: below -1.0 dBTP.
  - Length: 30.00 s +/- 0.001 s.
  - Clipped samples: 0.
- Footer line: `Mastering and mixing by Smoke Mix Lab, smokemixlab.org`.
- Phone first: body text 17px, targets at least 48px, no sideways scroll at 390px.
- `sw.js` caches the page, `core.js`, `app.js`, and the three WASM gzip parts for offline reloads.

WASM export contract: `mg_analyze(samples_ptr, samples_len_in_f64, channels_u32, sample_rate_u32, out_ptr, out_len) -> i32`. `out` has 13 f64 slots: LUFS, sample peak dBFS, true peak dBTP, duration seconds, clipped samples, frames, channels, block count, loudness_ok, true_peak_ok, preview_ok, clips_ok, smoke_pass. Return codes: 0 ok, 1 bad out buffer, 2 bad format, 3 samples do not divide by channels. `[f64]` slice length is an element count, not bytes.

The Blood WASM target worked. No local server fallback and no JS port of the analysis were used.

## Files

- `blood/package.blood`, `blood/main.blood`: Blood WASM package, same math as `mastercheck`, with `@export("mg_analyze")` and `ffi: Ffi { symbols: ["mg_analyze"] }`.
- `mastercheck.wasm`: local optimized module, 17,940 bytes (not committed). SHA-256 `3f7a88fc69f39ca48c008c54d4402f110893e8c18d7832659236fbaebdfbc802`.
- `mastercheck.wasm.gz.1`, `.2`, `.3`: committed raw gzip parts, 3,705 bytes each (11,115 bytes total). SHA-256 values: part 1 `591999e4d2d8d47eb2ef59e4b2ca838a55d9c2ff5af1e6d6866bee79a8524434`, part 2 `105ef30d9b37cc5693343330c77da4bf06c628aa1139f1399bc3b724b3545d1b`, part 3 `bca6bbea3fcfb5c8dbf8cf22709ede1c2562429365a5770544c84f4069a6f263`. The joined gzip SHA-256 is `e42af65ed5bec81ed55d5778c71771d2f011e1b0b2cd97e77c4e892f976542b2`.
- `index.html`, `styles.css`: page and phone-first styles.
- `core.js`: WAV decoder and WASM caller.
- `app.js`: fetches the three parts as `ArrayBuffer` chunks, joins them, decompresses with `DecompressionStream("gzip")`, instantiates the module, renders the result card.
- `sw.js`: offline cache.
- `test_wasm.cjs`: Node check of WASM against the four WAVs.
- `test_browser.cjs`: Playwright Chromium local proof script.
- `test_live.cjs`: Playwright Chromium live proof script for https://mastergate-6kq.pages.dev/.

## Build

From the workspace root:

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
```

Real build output:

```text
ok: check
ok: 0 lint findings
ok: built mastergate -> ../mastercheck.wasm
```

The default build produced a 23,586-byte WASM; the optimized release build above produced 17,940 bytes, gzip 11,115 bytes, split into three 3,705-byte parts. Serve `mastergate/` as static files; no runtime build step is needed.

## Tests and real results

Node WASM check:

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
node mastergate/test_wasm.cjs
```

Playwright browser proof (real Chromium 161.0.8219.4, 390x844, DPR 2, mobile/touch):

```sh
cd /workspace/chats/25c8324f33508a5f7d4a008d
mkdir -p /tmp/mg-pw && cd /tmp/mg-pw && npm init -y && npm install playwright && npx playwright install chromium
cd /workspace/chats/25c8324f33508a5f7d4a008d
NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_browser.cjs
NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_live.cjs
```

In this container Chromium needed Ubuntu libs unpacked at `/tmp/chromium-root`; `test_browser.cjs` detects that directory and sets `LD_LIBRARY_PATH` and `FONTCONFIG_PATH`. Playwright and Chromium live in `/tmp` and are not committed.

The test starts its own local static HTTP server on a random port, loads the page, checks layout and footer, feeds the four WAVs, compares each displayed value and PASS/FAIL against the compiled `mastercheck/mastercheck` binary, then reloads offline and checks `mc_tone_30s.wav` again. It exited 0 with `Failures: 0` and `Result: ALL CHECKS PASSED`. Real log: `proof/mastergate_browser_test.txt`.

| File | Binary LUFS | Page LUFS | Binary true peak | Page true peak | Duration | Clips | Failed Smoke rules | Overall |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `mc_tone_30s.wav` | -7.9588 | -7.9588 | -7.9589 | -7.9589 | 30.000 s | 0 | none | PASS |
| `mc_quiet.wav` | -27.9588 | -27.9588 | -27.9558 | -27.9558 | 30.000 s | 0 | Loudness | FAIL |
| `mc_clipped.wav` | 1.0552 | 1.0552 | 0.0764 | 0.0764 | 30.000 s | 589980 | Loudness, True peak, Clipped samples | FAIL |
| `mc_wrong_length.wav` | -7.9588 | -7.9588 | -7.9589 | -7.9589 | 29.500 s | 0 | Length | FAIL |

Differences were 0.0000 LU and 0.0000 dB at the displayed precision. Full-precision Node WASM output is in `proof/mastergate_wasm_node.txt`.

Page checks passed: body 17px; drop zone 148px tall; file picker target 346x144px; `scrollWidth=390`, `bodyScrollWidth=390`, `innerWidth=390` before and after results; exact footer line before and after results; no forms or signup fields; one link to https://smokemixlab.org/ in the note; no external network requests; no console or page errors. Offline reload passed after the service worker took control, and an offline check of `mc_tone_30s.wav` returned `-7.9588 LUFS, -7.9589 dBTP, 30.000 s, 0, PASS`.

Live checks (`test_live.cjs`): root returns HTTP 200 over HTTPS; all 8 site files are HTTP 200 and byte identical to local (`/index.html` redirects 308 to `/`); all 3 WASM gzip parts return 200; live `mc_tone_30s.wav` gives `-7.9588 LUFS, -7.9589 dBTP, 30.000 s, 0`, overall `PASS`; body 17px; `scrollWidth=390`, `innerWidth=390`; note and link exact; footer exact; no external requests, console errors, or page errors; cache `mastergate-v2` holds all 8 paths; offline reload works and offline WAV check gives `-7.9588 LUFS, PASS`. Real log: `proof/mastergate_live_test.txt`.

## What did not work

1. **WASM link step needed `wasm-ld`.** The Clang bundle had no `wasm-ld` on PATH. Fix: unpacked `lld-18` and `liblld-18` debs into `.toolchain/clang18/root`, added `.toolchain/bin/wasm-ld`, set `BLOOD_WASM_LD`.
2. **Existing mastercheck package could not build as a cdylib.** `blood build --emit cdylib` returned `error: no @export functions found in 'mastercheck.main' for --cdylib/--staticlib`. Fix: created a new `mastergate` package with `@export("mg_analyze")` and left `mastercheck` unchanged.
3. **New package needed an entry point and FFI declaration.** Errors: `error: not found: definition mastergate.main` and `package.blood: a package that names C symbol mg_analyze ... must declare the ffi it writes`. Fix: added `pub fn main() -> u8 { 0 }` and `ffi: Ffi { symbols: ["mg_analyze"] }`.
4. **Slice length is elements, not bytes.** Passing `samples.len() * 8` for the `[f64]` slice length caused a wasm `unreachable` trap in Node. Fix: pass the sample count; `blood_alloc` still takes bytes.
5. **Playwright Chromium lacked system libraries.** Headless Chromium failed to launch without `libglib-2.0`, `libnss3`, `libX11`, and others. Fix: unpacked Ubuntu 24.04 debs into `/tmp/chromium-root` and added `LD_LIBRARY_PATH`, a custom `fonts.conf`, and `FONTCONFIG_PATH` for the test. Not committed.
6. **Large binary upload failed.** Tool calls with the 23,936-character base64 wasm or 23,920-character base64 gzip did not complete. Fix: optimized build (17,940 bytes), gzip (11,115 bytes), split into three 3,705-byte parts. The upload tool also auto-decoded base64 content, so committed parts are raw gzip byte chunks named `.wasm.gz.1`, `.2`, `.3`. The page joins them as bytes and decompresses them.
7. **First screenshot used a fallback monospace body font.** The font stack began with `ui-sans-serif, system-ui`, which fell back to monospace in the test container. Fix: body stack changed to `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` and proof rerun.

## Untested and limits

- Real phones and other browsers were not tested. Proof is headless Chromium 161 via Playwright at 390x844 only; iOS Safari, Android Chrome, Firefox, and other widths are untested. Gzip loading requires `DecompressionStream`, which modern browsers provide.
- The four test WAVs are 48 kHz stereo 16-bit. The JS decoder implements 8/16/24/32-bit PCM, mono, and WAVE_FORMAT_EXTENSIBLE, but only 16-bit stereo files were tested in the browser. Invalid or non-WAV files, huge files, and out-of-memory behavior are untested in the browser.
- Offline reload was tested on localhost and on the live HTTPS pages.dev site with headless Chromium; service workers require HTTPS or localhost. No custom domain was added, and smokemixlab.org itself was not edited.
- Screenshots are saved locally only: `proof/mastergate_initial_390.png`, `proof/mastergate_mc_tone_30s.png`, `proof/mastergate_mc_quiet.png`, `proof/mastergate_mc_clipped.png`, `proof/mastergate_mc_wrong_length.png`, `proof/mastergate_offline_390.png`. They are not committed; rerun `test_browser.cjs` to regenerate them.
- `mastergate/mastercheck.wasm` and `mastergate/mastercheck.wasm.gz` are local build outputs and are not committed. The repo ships the three gzip parts the page actually loads.

## Live deploy notes

- Cloudflare Pages project: `mastergate` (account `0ffd02ee02c783d91df54ea6b703b74c`), production URL https://mastergate-6kq.pages.dev/. The name `mastergate` was free.
- Direct upload used `CLOUDFLARE_UPLOAD_PAGES_ASSETS` with wrangler's key `blake3(base64(content) + extension_without_dot)[:32]`, then `CLOUDFLARE_CREATE_PAGES_DEPLOYMENT` with manifest keys starting with `/`. Only the 8 site files were deployed.
- `/index.html` returns HTTP 308 to `/`; `/` returns HTTP 200 and is byte identical to `index.html`. All other 7 files return HTTP 200 and are byte identical.
- Service worker cache is `mastergate-v2`; cached paths are `/`, `/index.html`, `/styles.css`, `/core.js`, `/app.js`, and the three `mastercheck.wasm.gz.*` parts.
- Live screenshots are local only: `proof/mastergate_live_result_390.png` and `proof/mastergate_live_offline_390.png`.

#!/usr/bin/env node
// Quick Node check of the Blood WASM module against the four test WAVs.
// Usage: node mastergate/test_wasm.cjs [test_audio_dir]
const fs = require("fs");
const path = require("path");
const core = require("./core.js");

(async function main() {
  const root = path.resolve(__dirname, "..");
  const audioDir = process.argv[2] || path.join(root, "test_audio");
  const wasmPath = path.join(__dirname, "mastercheck.wasm");
  const bytes = fs.readFileSync(wasmPath);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const e = instance.exports;
  if (e.__wasm_call_ctors) e.__wasm_call_ctors();
  const analyze = core.createAnalyzer(e);
  const files = ["mc_tone_30s.wav", "mc_quiet.wav", "mc_clipped.wav", "mc_wrong_length.wav"];
  for (const name of files) {
    const file = fs.readFileSync(path.join(audioDir, name));
    const wav = core.decodeWav(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    const r = analyze(wav.samples, wav.channels, wav.sampleRate);
    console.log(name, JSON.stringify(r));
  }
})().catch(function (err) {
  console.error("error:", err.message);
  process.exit(1);
});

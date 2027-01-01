#!/usr/bin/env node
// Real-browser Playwright proof for mastergate.
// Serves ./mastergate over local HTTP, feeds the four test WAVs, compares the
// page against the compiled mastercheck binary, and tests an offline reload.
//
// Run from the repo root with:
//   NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_browser.cjs
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawnSync } = require("child_process");

let chromium;
try {
  chromium = require("playwright").chromium;
} catch (err) {
  console.error("Playwright is not installed. Install it and set NODE_PATH, for example:");
  console.error("  mkdir -p /tmp/mg-pw && cd /tmp/mg-pw && npm init -y && npm install playwright && npx playwright install chromium");
  console.error("  NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_browser.cjs");
  process.exit(1);
}

const ROOT = path.resolve(__dirname, "..");
const SITE_DIR = __dirname;
const AUDIO_DIR = path.join(ROOT, "test_audio");
const PROOF_DIR = path.join(ROOT, "proof");
const BINARY = path.join(ROOT, "mastercheck", "mastercheck");
const FILES = ["mc_tone_30s.wav", "mc_quiet.wav", "mc_clipped.wav", "mc_wrong_length.wav"];

const EXPECTED = {
  "mc_tone_30s.wav": {
    overall: "PASS",
    rules: { loudness: "PASS", "true-peak": "PASS", length: "PASS", clips: "PASS" }
  },
  "mc_quiet.wav": {
    overall: "FAIL",
    rules: { loudness: "FAIL", "true-peak": "PASS", length: "PASS", clips: "PASS" }
  },
  "mc_clipped.wav": {
    overall: "FAIL",
    rules: { loudness: "FAIL", "true-peak": "FAIL", length: "PASS", clips: "FAIL" }
  },
  "mc_wrong_length.wav": {
    overall: "FAIL",
    rules: { loudness: "PASS", "true-peak": "PASS", length: "FAIL", clips: "PASS" }
  }
};

const EXPECTED_TARGETS = {
  loudness: "Target: -8.0 LUFS ± 0.5 LU",
  "true-peak": "Target: below -1.0 dBTP",
  length: "Target: 30.00 s ± 0.001 s",
  clips: "Target: 0"
};

const FOOTER = "Mastering and mixing by Smoke Mix Lab, smokemixlab.org";
const NOTE = "Free check. Mastering and mixing by Smoke Mix Lab, smokemixlab.org";
const NOTE_HREF = "https://smokemixlab.org/";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8"
};

let failures = 0;
function check(condition, label, detail) {
  if (condition) {
    console.log("PASS: " + label + (detail ? " | " + detail : ""));
  } else {
    failures += 1;
    console.log("FAIL: " + label + (detail ? " | " + detail : ""));
  }
}

function runMastercheck(file) {
  const result = spawnSync(BINARY, [path.join(AUDIO_DIR, file)], { encoding: "utf8" });
  if (result.error) throw new Error("Could not run mastercheck binary: " + result.error.message);
  if (result.status !== 0) throw new Error("mastercheck exited " + result.status + ": " + result.stderr);
  const text = result.stdout;
  function grab(pattern) {
    const match = text.match(pattern);
    if (!match) throw new Error("Missing " + pattern + " in mastercheck output:\n" + text);
    return match[1];
  }
  const lufsText = grab(/integrated_loudness:\s+(-?[\d.]+)\s+LUFS/);
  const truePeakText = grab(/true_peak:\s+(-?[\d.]+)\s+dBTP/);
  const durationText = grab(/duration:\s+([\d.]+)\s+s/);
  const clippedText = grab(/clipped_samples:\s+(\d+)/);
  return {
    sampleRate: grab(/sample_rate:\s+(\d+)\s+Hz/),
    channels: grab(/channels:\s+(\d+)/),
    bits: grab(/bit_depth:\s+(\d+)\s+bits/),
    lufsText: lufsText,
    truePeakText: truePeakText,
    durationText: durationText,
    clippedText: clippedText,
    lufs: parseFloat(lufsText),
    truePeak: parseFloat(truePeakText),
    duration: parseFloat(durationText),
    clipped: parseInt(clippedText, 10),
    raw: text
  };
}

function startServer() {
  const server = http.createServer(function (request, response) {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
    } catch (err) {
      response.writeHead(400);
      response.end("bad request");
      return;
    }
    const relative = pathname === "/" ? "/index.html" : pathname;
    const target = path.normalize(path.join(SITE_DIR, relative));
    if (target !== SITE_DIR && !target.startsWith(SITE_DIR + path.sep)) {
      response.writeHead(403);
      response.end("forbidden");
      return;
    }
    fs.readFile(target, function (err, data) {
      if (err) {
        response.writeHead(404);
        response.end("not found");
        return;
      }
      response.writeHead(200, { "Content-Type": MIME[path.extname(target)] || "application/octet-stream" });
      response.end(data);
    });
  });
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () {
      resolve({ server: server, port: server.address().port });
    });
  });
}

async function readPageState(page) {
  return page.evaluate(function () {
    function text(id) {
      return document.getElementById(id).textContent.trim();
    }
    var input = document.getElementById("fileInput");
    var inputRect = input.getBoundingClientRect();
    var dropRect = document.getElementById("drop").getBoundingClientRect();
    var rules = Array.prototype.slice.call(document.querySelectorAll("#rules .rule")).map(function (li) {
      return {
        key: li.dataset.rule,
        status: li.dataset.status,
        badge: li.querySelector(".rule-badge").textContent.trim(),
        value: li.querySelector(".rule-value").textContent.trim(),
        target: li.querySelector(".rule-target").textContent.trim()
      };
    });
    return {
      resultHidden: document.getElementById("resultCard").hidden,
      errorHidden: document.getElementById("errorCard").hidden,
      errorText: text("errorText"),
      status: text("status"),
      overall: text("overallBadge"),
      overallText: text("overallText"),
      fileLine: text("fileLine"),
      lufs: text("statLufs"),
      truePeak: text("statTruePeak"),
      duration: text("statDuration"),
      clips: text("statClips"),
      rules: rules,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: window.innerWidth,
      bodyFontSize: getComputedStyle(document.body).fontSize,
      dropHeight: dropRect.height,
      inputWidth: inputRect.width,
      inputHeight: inputRect.height,
      footer: document.querySelector(".site-footer p").textContent.trim(),
      note: document.querySelector(".result-note").textContent.trim().replace(/\s+/g, " "),
      noteHref: document.querySelector(".result-note a").getAttribute("href"),
      noteLinkText: document.querySelector(".result-note a").textContent.trim(),
      resultBottom: document.getElementById("resultCard").getBoundingClientRect().bottom,
      noteTop: document.querySelector(".result-note").getBoundingClientRect().top,
      forms: document.querySelectorAll("form").length,
      signupInputs: document.querySelectorAll("input[type=password], input[type=email]").length,
      anchors: document.querySelectorAll("a[href]").length
    };
  });
}

async function main() {
  if (!fs.existsSync(BINARY)) {
    throw new Error("mastercheck binary is missing at " + BINARY + ". Build it before running this proof.");
  }
  fs.mkdirSync(PROOF_DIR, { recursive: true });

  const serverInfo = await startServer();
  const baseURL = "http://127.0.0.1:" + serverInfo.port + "/";
  const launchEnv = Object.assign({}, process.env);
  if (fs.existsSync("/tmp/chromium-root/usr/lib/x86_64-linux-gnu")) {
    launchEnv.LD_LIBRARY_PATH = "/tmp/chromium-root/usr/lib/x86_64-linux-gnu:/tmp/chromium-root/lib/x86_64-linux-gnu";
    launchEnv.FONTCONFIG_PATH = "/tmp/chromium-root/etc/fonts";
  }

  const browser = await chromium.launch({ headless: true, env: launchEnv });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: "en-US"
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requestedOrigins = new Set();
  page.on("console", function (message) {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", function (error) { pageErrors.push(error.message); });
  page.on("request", function (request) {
    try { requestedOrigins.add(new URL(request.url()).origin); } catch (err) { requestedOrigins.add("invalid"); }
  });

  console.log("Browser: Chromium " + browser.version() + " (Playwright, headless)");
  console.log("Viewport: 390x844, deviceScaleFactor 2, isMobile true, hasTouch true");
  console.log("URL: " + baseURL);
  console.log("Mastercheck binary: " + BINARY);
  console.log("");

  await page.goto(baseURL, { waitUntil: "load" });
  await page.waitForFunction(function () {
    return document.getElementById("status").textContent.trim() === "";
  }, null, { timeout: 15000 });

  const initial = await readPageState(page);
  check(initial.resultHidden === true, "initial result card is hidden");
  check(initial.bodyFontSize === "17px", "body font size is 17px", initial.bodyFontSize);
  check(initial.dropHeight >= 48, "drop zone height is at least 48px", initial.dropHeight.toFixed(1) + "px");
  check(initial.inputWidth >= 48 && initial.inputHeight >= 48, "file picker target is at least 48px",
    initial.inputWidth.toFixed(1) + "x" + initial.inputHeight.toFixed(1) + "px");
  check(initial.scrollWidth <= initial.innerWidth, "no sideways scroll at 390px",
    "scrollWidth=" + initial.scrollWidth + " innerWidth=" + initial.innerWidth);
  check(initial.footer === FOOTER, "footer exact line", initial.footer);
  check(initial.note === NOTE && initial.noteLinkText === "smokemixlab.org" && initial.noteHref === NOTE_HREF,
    "result note exact line and smokemixlab.org link", initial.note + " | link=" + initial.noteLinkText + " -> " + initial.noteHref);
  check(initial.forms === 0 && initial.signupInputs === 0 && initial.anchors === 1,
    "no signup fields or forms, one smokemixlab.org link",
    "forms=" + initial.forms + " signupInputs=" + initial.signupInputs + " links=" + initial.anchors);
  await page.screenshot({ path: path.join(PROOF_DIR, "mastergate_initial_390.png"), fullPage: true });

  for (const file of FILES) {
    console.log("");
    console.log("=== " + file + " ===");
    const reference = runMastercheck(file);
    console.log("mastercheck binary: " + reference.lufsText + " LUFS, " + reference.truePeakText +
      " dBTP, " + reference.durationText + " s, " + reference.clippedText + " clips");

    await page.setInputFiles("#fileInput", path.join(AUDIO_DIR, file));
    await page.waitForFunction(function (name) {
      var card = document.getElementById("resultCard");
      return !card.hidden && document.getElementById("fileLine").textContent.indexOf(name) === 0;
    }, file, { timeout: 30000 });
    await page.waitForFunction(function () {
      return document.getElementById("status").textContent.trim() === "";
    }, null, { timeout: 15000 });

    const state = await readPageState(page);
    const expected = EXPECTED[file];
    console.log("page: " + state.lufs + ", " + state.truePeak + ", " + state.duration + ", " + state.clips +
      " | overall " + state.overall + " | " + state.overallText);

    check(state.errorHidden === true && state.resultHidden === false, "result card shown, no error", state.errorText || "none");
    check(state.lufs === reference.lufsText + " LUFS", "LUFS display matches binary text", state.lufs + " vs " + reference.lufsText + " LUFS");
    check(state.truePeak === reference.truePeakText + " dBTP", "true peak display matches binary text", state.truePeak + " vs " + reference.truePeakText + " dBTP");
    check(state.duration === reference.durationText + " s", "duration display matches binary text", state.duration + " vs " + reference.durationText + " s");
    check(state.clips === reference.clippedText, "clipped samples display matches binary text", state.clips + " vs " + reference.clippedText);
    check(Math.abs(parseFloat(state.lufs) - reference.lufs) <= 0.01, "LUFS within 0.01 LU of binary", String(Math.abs(parseFloat(state.lufs) - reference.lufs)));
    check(Math.abs(parseFloat(state.truePeak) - reference.truePeak) <= 0.01, "true peak within 0.01 dB of binary", String(Math.abs(parseFloat(state.truePeak) - reference.truePeak)));

    check(state.fileLine.indexOf(file) === 0 &&
      state.fileLine.indexOf(reference.sampleRate + " Hz") !== -1 &&
      state.fileLine.indexOf(reference.channels + " channels") !== -1 &&
      state.fileLine.indexOf(reference.bits + "-bit") !== -1,
      "file line shows name and format", state.fileLine);

    const binaryRules = {
      loudness: Math.abs(reference.lufs - (-8.0)) <= 0.5 ? "PASS" : "FAIL",
      "true-peak": reference.truePeak < -1.0 ? "PASS" : "FAIL",
      length: Math.abs(reference.duration - 30.0) <= 0.001 ? "PASS" : "FAIL",
      clips: reference.clipped === 0 ? "PASS" : "FAIL"
    };
    const binaryOverall = Object.keys(binaryRules).every(function (key) { return binaryRules[key] === "PASS"; }) ? "PASS" : "FAIL";
    check(state.overall === expected.overall && state.overall === binaryOverall,
      "overall status matches expected and binary rules", state.overall);
    check(state.rules.length === 4, "four Smoke rule rows shown", String(state.rules.length));

    for (const rule of state.rules) {
      check(rule.status.toUpperCase() === expected.rules[rule.key] &&
        rule.badge === expected.rules[rule.key] &&
        rule.status.toUpperCase() === binaryRules[rule.key],
        "rule " + rule.key + " status is " + expected.rules[rule.key], "badge=" + rule.badge + " data=" + rule.status);
      check(rule.target === EXPECTED_TARGETS[rule.key], "rule " + rule.key + " target text", rule.target);
    }
    check(state.rules[0].value === state.lufs &&
      state.rules[1].value === state.truePeak &&
      state.rules[2].value === state.duration &&
      state.rules[3].value === state.clips,
      "rule values match result measurements");
    check(state.scrollWidth <= state.innerWidth && state.bodyScrollWidth <= state.innerWidth,
      "no sideways scroll after result", "scrollWidth=" + state.scrollWidth + " bodyScrollWidth=" + state.bodyScrollWidth + " innerWidth=" + state.innerWidth);
    check(state.bodyFontSize === "17px", "body font remains 17px", state.bodyFontSize);
    check(state.footer === FOOTER, "footer exact line remained", state.footer);
    check(state.note === NOTE && state.noteHref === NOTE_HREF && state.noteLinkText === "smokemixlab.org",
      "result note line remained with link", state.note);
    check(state.resultBottom <= state.noteTop + 1, "result note sits under result card",
      "cardBottom=" + state.resultBottom.toFixed(1) + " noteTop=" + state.noteTop.toFixed(1));

    const filename = "mastergate_" + file.replace(/\.wav$/, "") + ".png";
    await page.screenshot({ path: path.join(PROOF_DIR, filename), fullPage: true });
    console.log("screenshot: proof/" + filename);
  }

  console.log("");
  console.log("=== Offline reload after load ===");
  await page.evaluate(function () {
    return navigator.serviceWorker.ready.then(function (registration) { return !!registration.active; });
  });
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(function () {
    return document.getElementById("status").textContent.trim() === "";
  }, null, { timeout: 15000 });
  const controlled = await page.evaluate(function () { return !!navigator.serviceWorker.controller; });
  check(controlled === true, "service worker controls page");

  await context.setOffline(true);
  let offlineLoaded = false;
  try {
    await page.reload({ waitUntil: "load", timeout: 15000 });
    await page.waitForFunction(function () {
      return document.getElementById("status").textContent.trim() === "" && document.getElementById("resultCard").hidden;
    }, null, { timeout: 15000 });
    offlineLoaded = true;
  } catch (err) {
    console.log("offline reload error: " + err.message.split("\n")[0]);
  }
  check(offlineLoaded, "page reloads offline");

  if (offlineLoaded) {
    await page.setInputFiles("#fileInput", path.join(AUDIO_DIR, "mc_tone_30s.wav"));
    await page.waitForFunction(function () {
      var card = document.getElementById("resultCard");
      return !card.hidden && document.getElementById("fileLine").textContent.indexOf("mc_tone_30s.wav") === 0;
    }, null, { timeout: 30000 });
    const offlineState = await readPageState(page);
    const offlineRef = runMastercheck("mc_tone_30s.wav");
    check(offlineState.lufs === offlineRef.lufsText + " LUFS" &&
      offlineState.truePeak === offlineRef.truePeakText + " dBTP" &&
      offlineState.duration === offlineRef.durationText + " s" &&
      offlineState.clips === offlineRef.clippedText &&
      offlineState.overall === "PASS",
      "offline check matches binary and passes",
      offlineState.lufs + ", " + offlineState.truePeak + ", " + offlineState.duration + ", " + offlineState.clips + " | " + offlineState.overall);
    await page.screenshot({ path: path.join(PROOF_DIR, "mastergate_offline_390.png"), fullPage: true });
    console.log("screenshot: proof/mastergate_offline_390.png");
  }
  await context.setOffline(false);

  const externalOrigins = Array.from(requestedOrigins).filter(function (origin) { return origin !== new URL(baseURL).origin; });
  check(externalOrigins.length === 0, "no external network requests", externalOrigins.join(", ") || "none");
  check(consoleErrors.length === 0, "no browser console errors", consoleErrors.join(" | ") || "none");
  check(pageErrors.length === 0, "no uncaught page errors", pageErrors.join(" | ") || "none");

  await browser.close();
  await new Promise(function (resolve) { serverInfo.server.close(resolve); });

  console.log("");
  console.log("Failures: " + failures);
  if (failures > 0) process.exit(1);
  console.log("Result: ALL CHECKS PASSED");
}

main().catch(function (err) {
  console.error("Test error: " + (err && err.stack ? err.stack : err));
  process.exit(1);
});

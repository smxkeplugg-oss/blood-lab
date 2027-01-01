#!/usr/bin/env node
// Live-browser proof for mastergate on Cloudflare Pages.
// Checks the live URL over HTTPS, byte identity of every deployed file, WASM load,
// a real 30 second WAV result, 390px layout, console errors, and offline reload.
//
// Run from the repo root with:
//   NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_live.cjs
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

let chromium;
try {
  chromium = require("playwright").chromium;
} catch (err) {
  console.error("Playwright is not installed. Install it and set NODE_PATH, for example:");
  console.error("  mkdir -p /tmp/mg-pw && cd /tmp/mg-pw && npm init -y && npm install playwright && npx playwright install chromium");
  console.error("  NODE_PATH=/tmp/mg-pw/node_modules node mastergate/test_live.cjs");
  process.exit(1);
}

const ROOT = path.resolve(__dirname, "..");
const LIVE = "https://mastergate-6kq.pages.dev";
const WAV = path.join(ROOT, "test_audio", "mc_tone_30s.wav");
const PROOF_DIR = path.join(ROOT, "proof");
const SITE_FILES = [
  "index.html",
  "styles.css",
  "core.js",
  "app.js",
  "sw.js",
  "mastercheck.wasm.gz.1",
  "mastercheck.wasm.gz.2",
  "mastercheck.wasm.gz.3"
];
const FOOTER = "Mastering and mixing by Smoke Mix Lab, smokemixlab.org";
const NOTE = "Free check. Mastering and mixing by Smoke Mix Lab, smokemixlab.org";
const NOTE_HREF = "https://smokemixlab.org/";

let failures = 0;
function check(condition, label, detail) {
  if (condition) {
    console.log("PASS: " + label + (detail ? " | " + detail : ""));
  } else {
    failures += 1;
    console.log("FAIL: " + label + (detail ? " | " + detail : ""));
  }
}

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

async function readPageState(page) {
  return page.evaluate(function () {
    function text(id) {
      return document.getElementById(id).textContent.trim();
    }
    var noteEl = document.querySelector(".result-note");
    var noteLink = noteEl.querySelector("a");
    var resultEl = document.getElementById("resultCard");
    return {
      resultHidden: resultEl.hidden,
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
      note: noteEl.textContent.trim().replace(/\s+/g, " "),
      noteHref: noteLink.getAttribute("href"),
      noteLinkText: noteLink.textContent.trim(),
      resultBottom: resultEl.getBoundingClientRect().bottom,
      noteTop: noteEl.getBoundingClientRect().top,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      innerWidth: window.innerWidth,
      bodyFontSize: getComputedStyle(document.body).fontSize,
      footer: document.querySelector(".site-footer p").textContent.trim(),
      forms: document.querySelectorAll("form").length,
      signupInputs: document.querySelectorAll("input[type=password], input[type=email]").length,
      anchors: document.querySelectorAll("a[href]").length
    };
  });
}

async function main() {
  if (!fs.existsSync(WAV)) {
    throw new Error("Missing test WAV: " + WAV);
  }
  fs.mkdirSync(PROOF_DIR, { recursive: true });

  console.log("Live URL: " + LIVE + "/");
  console.log("Test WAV: " + WAV);
  console.log("");

  console.log("=== Live HTTP and byte identity ===");
  const rootResponse = await fetch(LIVE + "/");
  const rootBody = Buffer.from(await rootResponse.arrayBuffer());
  const localIndex = fs.readFileSync(path.join(ROOT, "mastergate", "index.html"));
  check(rootResponse.status === 200 && new URL(rootResponse.url).protocol === "https:",
    "live root returns HTTP 200 over HTTPS", "HTTP " + rootResponse.status + " " + rootResponse.url);
  check(rootBody.equals(localIndex), "live root body is byte identical to local index.html",
    "bytes=" + rootBody.length + " sha256=" + sha256(rootBody));

  for (const file of SITE_FILES) {
    const url = LIVE + "/" + file;
    const response = await fetch(url);
    const liveBytes = Buffer.from(await response.arrayBuffer());
    const localBytes = fs.readFileSync(path.join(ROOT, "mastergate", file));
    const same = liveBytes.equals(localBytes);
    const finalUrl = response.url;
    const note = file === "index.html" && new URL(finalUrl).pathname === "/" ? " (redirected to /)" : "";
    check(response.status === 200 && new URL(finalUrl).protocol === "https:" && same,
      "live " + file + " is HTTP 200 over HTTPS and byte identical",
      "HTTP " + response.status + " " + finalUrl + note + " bytes=" + liveBytes.length + " sha256=" + sha256(liveBytes));
  }
  console.log("");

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
  const wasmResponses = {};
  const externalRequests = [];
  page.on("console", function (message) {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", function (error) { pageErrors.push(error.message); });
  page.on("response", function (response) {
    const url = response.url();
    if (url.indexOf("/mastercheck.wasm.gz.") !== -1) {
      wasmResponses[new URL(url).pathname] = response.status();
    }
  });
  page.on("request", function (request) {
    try {
      if (new URL(request.url()).origin !== new URL(LIVE).origin) externalRequests.push(request.url());
    } catch (err) {
      externalRequests.push(request.url());
    }
  });

  console.log("=== Live browser check (Chromium " + browser.version() + ", 390x844) ===");
  const navResponse = await page.goto(LIVE + "/", { waitUntil: "load" });
  check(navResponse.status() === 200 && new URL(navResponse.url()).protocol === "https:",
    "browser navigation returns HTTP 200 over HTTPS", "HTTP " + navResponse.status() + " " + navResponse.url());
  await page.waitForFunction(function () {
    return document.getElementById("status").textContent.trim() === "";
  }, null, { timeout: 20000 });

  const initial = await readPageState(page);
  console.log("initial live page: note=" + JSON.stringify(initial.note));
  check(initial.errorHidden === true, "WASM loads without error card", initial.errorText || "none");
  check(wasmResponses["/mastercheck.wasm.gz.1"] === 200 &&
    wasmResponses["/mastercheck.wasm.gz.2"] === 200 &&
    wasmResponses["/mastercheck.wasm.gz.3"] === 200,
    "all three WASM gzip parts load with HTTP 200",
    "part1=" + wasmResponses["/mastercheck.wasm.gz.1"] + " part2=" + wasmResponses["/mastercheck.wasm.gz.2"] + " part3=" + wasmResponses["/mastercheck.wasm.gz.3"]);
  check(initial.bodyFontSize === "17px", "body font size is 17px", initial.bodyFontSize);
  check(initial.scrollWidth <= initial.innerWidth && initial.bodyScrollWidth <= initial.innerWidth,
    "no sideways scroll at 390px before result",
    "scrollWidth=" + initial.scrollWidth + " bodyScrollWidth=" + initial.bodyScrollWidth + " innerWidth=" + initial.innerWidth);
  check(initial.note === NOTE && initial.noteLinkText === "smokemixlab.org" && initial.noteHref === NOTE_HREF,
    "result note exact line and smokemixlab.org link", initial.note + " | link=" + initial.noteLinkText + " -> " + initial.noteHref);
  check(initial.footer === FOOTER, "footer exact line", initial.footer);
  check(initial.forms === 0 && initial.signupInputs === 0 && initial.anchors === 1,
    "no signup fields or forms, one smokemixlab.org link",
    "forms=" + initial.forms + " signupInputs=" + initial.signupInputs + " links=" + initial.anchors);

  await page.setInputFiles("#fileInput", WAV);
  await page.waitForFunction(function () {
    var card = document.getElementById("resultCard");
    return !card.hidden && document.getElementById("fileLine").textContent.indexOf("mc_tone_30s.wav") === 0;
  }, null, { timeout: 30000 });
  await page.waitForFunction(function () {
    return document.getElementById("status").textContent.trim() === "";
  }, null, { timeout: 15000 });

  const liveState = await readPageState(page);
  console.log("live page result: " + liveState.lufs + ", " + liveState.truePeak + ", " + liveState.duration +
    ", " + liveState.clips + " | overall " + liveState.overall + " | " + liveState.overallText);
  check(liveState.errorHidden === true && liveState.resultHidden === false, "live result card shown, no error", liveState.errorText || "none");
  check(liveState.lufs === "-7.9588 LUFS", "live 30 s WAV gives -7.9588 LUFS", liveState.lufs);
  check(liveState.truePeak === "-7.9589 dBTP", "live true peak is -7.9589 dBTP", liveState.truePeak);
  check(liveState.duration === "30.000 s", "live duration is 30.000 s", liveState.duration);
  check(liveState.clips === "0", "live clipped samples is 0", liveState.clips);
  check(liveState.overall === "PASS" && liveState.overallText === "All four Smoke rules passed.",
    "live 30 s WAV overall PASS", liveState.overall + " | " + liveState.overallText);
  check(liveState.note === NOTE && liveState.noteHref === NOTE_HREF && liveState.noteLinkText === "smokemixlab.org",
    "live result note line and link", liveState.note);
  check(liveState.resultBottom <= liveState.noteTop + 1, "live result note sits under result card",
    "cardBottom=" + liveState.resultBottom.toFixed(1) + " noteTop=" + liveState.noteTop.toFixed(1));
  check(liveState.scrollWidth <= liveState.innerWidth && liveState.bodyScrollWidth <= liveState.innerWidth,
    "no sideways scroll at 390px after live result",
    "scrollWidth=" + liveState.scrollWidth + " bodyScrollWidth=" + liveState.bodyScrollWidth + " innerWidth=" + liveState.innerWidth);
  check(liveState.bodyFontSize === "17px", "body font remains 17px on live page", liveState.bodyFontSize);
  check(liveState.footer === FOOTER, "footer exact line on live page", liveState.footer);
  await page.screenshot({ path: path.join(PROOF_DIR, "mastergate_live_result_390.png"), fullPage: true });
  console.log("screenshot: proof/mastergate_live_result_390.png");
  console.log("");

  console.log("=== Live service worker and offline reload ===");
  await page.evaluate(function () {
    return navigator.serviceWorker.ready.then(function (registration) { return !!registration.active; });
  });
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(function () {
    return document.getElementById("status").textContent.trim() === "";
  }, null, { timeout: 20000 });
  const controlled = await page.evaluate(function () { return !!navigator.serviceWorker.controller; });
  check(controlled === true, "live service worker controls the page");

  const cacheInfo = await page.evaluate(async function () {
    var names = await caches.keys();
    var cache = await caches.open("mastergate-v2");
    var requests = await cache.keys();
    return {
      names: names,
      keys: requests.map(function (request) { return new URL(request.url).pathname; }).sort()
    };
  });
  console.log("cache names: " + cacheInfo.names.join(", "));
  console.log("cached paths: " + cacheInfo.keys.join(", "));
  check(cacheInfo.names.indexOf("mastergate-v2") !== -1, "live service worker cache mastergate-v2 exists", cacheInfo.names.join(", "));
  for (const cached of ["/", "/index.html", "/styles.css", "/core.js", "/app.js", "/mastercheck.wasm.gz.1", "/mastercheck.wasm.gz.2", "/mastercheck.wasm.gz.3"]) {
    check(cacheInfo.keys.indexOf(cached) !== -1, "cache contains " + cached, cacheInfo.keys.join(", "));
  }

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
  check(offlineLoaded, "live page reloads while offline");

  if (offlineLoaded) {
    const offlineInitial = await readPageState(page);
    const offlineControlled = await page.evaluate(function () { return !!navigator.serviceWorker.controller; });
    check(offlineControlled === true && offlineInitial.errorHidden === true,
      "offline live page is controlled and has no error card",
      "controller=" + offlineControlled + " error=" + (offlineInitial.errorText || "none"));
    check(offlineInitial.note === NOTE && offlineInitial.noteHref === NOTE_HREF,
      "offline live page keeps note and link", offlineInitial.note);
    check(offlineInitial.scrollWidth <= offlineInitial.innerWidth,
      "offline live page has no sideways scroll at 390px",
      "scrollWidth=" + offlineInitial.scrollWidth + " innerWidth=" + offlineInitial.innerWidth);

    await page.setInputFiles("#fileInput", WAV);
    await page.waitForFunction(function () {
      var card = document.getElementById("resultCard");
      return !card.hidden && document.getElementById("fileLine").textContent.indexOf("mc_tone_30s.wav") === 0;
    }, null, { timeout: 30000 });
    const offlineState = await readPageState(page);
    console.log("offline live result: " + offlineState.lufs + ", " + offlineState.truePeak + ", " + offlineState.duration +
      ", " + offlineState.clips + " | overall " + offlineState.overall + " | " + offlineState.overallText);
    check(offlineState.lufs === "-7.9588 LUFS" && offlineState.overall === "PASS" &&
      offlineState.overallText === "All four Smoke rules passed.",
      "offline live WAV check gives -7.9588 LUFS and PASS",
      offlineState.lufs + " | " + offlineState.overall + " | " + offlineState.overallText);
    await page.screenshot({ path: path.join(PROOF_DIR, "mastergate_live_offline_390.png"), fullPage: true });
    console.log("screenshot: proof/mastergate_live_offline_390.png");
  }
  await context.setOffline(false);

  check(externalRequests.length === 0, "no external network requests from live page", externalRequests.join(", ") || "none");
  check(consoleErrors.length === 0, "no browser console errors on live page", consoleErrors.join(" | ") || "none");
  check(pageErrors.length === 0, "no uncaught page errors on live page", pageErrors.join(" | ") || "none");

  await browser.close();
  console.log("");
  console.log("Failures: " + failures);
  if (failures > 0) process.exit(1);
  console.log("Result: ALL LIVE CHECKS PASSED");
}

main().catch(function (err) {
  console.error("Live test error: " + (err && err.stack ? err.stack : err));
  process.exit(1);
});

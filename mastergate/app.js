(function () {
  "use strict";

  var dropEl = document.getElementById("drop");
  var fileInput = document.getElementById("fileInput");
  var statusEl = document.getElementById("status");
  var errorCard = document.getElementById("errorCard");
  var errorText = document.getElementById("errorText");
  var resultCard = document.getElementById("resultCard");
  var overallBadge = document.getElementById("overallBadge");
  var overallText = document.getElementById("overallText");
  var fileLine = document.getElementById("fileLine");
  var statLufs = document.getElementById("statLufs");
  var statTruePeak = document.getElementById("statTruePeak");
  var statDuration = document.getElementById("statDuration");
  var statClips = document.getElementById("statClips");
  var rulesEl = document.getElementById("rules");

  var busy = false;

  function setStatus(message) {
    statusEl.textContent = message;
  }

  function showError(message) {
    errorText.textContent = message;
    errorCard.hidden = false;
    resultCard.hidden = true;
  }

  function formatNumber(value, digits) {
    if (Number.isNaN(value)) return "NaN";
    if (value === Infinity) return "inf";
    if (value === -Infinity) return "-inf";
    return value.toFixed(digits);
  }

  var WASM_PARTS = [
    "./mastercheck.wasm.gz.1",
    "./mastercheck.wasm.gz.2",
    "./mastercheck.wasm.gz.3"
  ];

  var wasmReady = (async function () {
    var buffers = await Promise.all(WASM_PARTS.map(function (url) {
      return fetch(url).then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.arrayBuffer();
      });
    }));
    var total = 0;
    buffers.forEach(function (buffer) { total += buffer.byteLength; });
    var compressed = new Uint8Array(total);
    var offset = 0;
    buffers.forEach(function (buffer) {
      compressed.set(new Uint8Array(buffer), offset);
      offset += buffer.byteLength;
    });
    if (typeof DecompressionStream !== "function") {
      throw new Error("this browser cannot decompress gzip");
    }
    var stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    var bytes = await new Response(stream).arrayBuffer();
    var result = await WebAssembly.instantiate(bytes, {});
    var exports = result.instance.exports;
    if (exports.__wasm_call_ctors) exports.__wasm_call_ctors();
    return MastergateCore.createAnalyzer(exports);
  })();

  setStatus("Loading checker...");
  wasmReady.then(function () {
    if (!busy) setStatus("");
  }).catch(function () {
    if (!busy) {
      showError("The checker module could not load. Reload the page to try again.");
      setStatus("");
    }
  });

  function renderResult(name, wav, result) {
    errorCard.hidden = true;
    resultCard.hidden = false;
    resultCard.dataset.result = result.pass ? "pass" : "fail";

    overallBadge.textContent = result.pass ? "PASS" : "FAIL";
    overallBadge.className = "overall-badge " + (result.pass ? "pass" : "fail");

    var channelText = wav.channels === 1 ? "1 channel" : wav.channels + " channels";
    fileLine.textContent = name + " · " + wav.sampleRate + " Hz · " + channelText + " · " + wav.bits + "-bit";

    statLufs.textContent = formatNumber(result.lufs, 4) + " LUFS";
    statTruePeak.textContent = formatNumber(result.truePeak, 4) + " dBTP";
    statDuration.textContent = formatNumber(result.duration, 3) + " s";
    statClips.textContent = String(result.clipped);

    var rules = [
      {
        key: "loudness",
        name: "Loudness",
        value: formatNumber(result.lufs, 4) + " LUFS",
        target: "-8.0 LUFS ± 0.5 LU",
        ok: result.loudnessOk
      },
      {
        key: "true-peak",
        name: "True peak",
        value: formatNumber(result.truePeak, 4) + " dBTP",
        target: "below -1.0 dBTP",
        ok: result.truePeakOk
      },
      {
        key: "length",
        name: "Length",
        value: formatNumber(result.duration, 3) + " s",
        target: "30.00 s ± 0.001 s",
        ok: result.previewOk
      },
      {
        key: "clips",
        name: "Clipped samples",
        value: String(result.clipped),
        target: "0",
        ok: result.clipsOk
      }
    ];

    var failed = rules.filter(function (rule) { return !rule.ok; }).map(function (rule) { return rule.name; });
    overallText.textContent = result.pass
      ? "All four Smoke rules passed."
      : "Failed rules: " + failed.join(", ") + ".";

    rulesEl.replaceChildren();
    rules.forEach(function (rule) {
      var li = document.createElement("li");
      li.className = "rule " + (rule.ok ? "is-pass" : "is-fail");
      li.dataset.rule = rule.key;
      li.dataset.status = rule.ok ? "pass" : "fail";

      var top = document.createElement("div");
      top.className = "rule-top";

      var nameEl = document.createElement("span");
      nameEl.className = "rule-name";
      nameEl.textContent = rule.name;

      var badgeEl = document.createElement("span");
      badgeEl.className = "rule-badge " + (rule.ok ? "pass" : "fail");
      badgeEl.textContent = rule.ok ? "PASS" : "FAIL";

      top.appendChild(nameEl);
      top.appendChild(badgeEl);

      var meta = document.createElement("div");
      meta.className = "rule-meta";

      var valueEl = document.createElement("span");
      valueEl.className = "rule-value";
      valueEl.textContent = rule.value;

      var targetEl = document.createElement("span");
      targetEl.className = "rule-target";
      targetEl.textContent = "Target: " + rule.target;

      meta.appendChild(valueEl);
      meta.appendChild(targetEl);

      li.appendChild(top);
      li.appendChild(meta);
      rulesEl.appendChild(li);
    });
  }

  async function processFile(file) {
    if (busy) return;
    busy = true;
    errorCard.hidden = true;
    resultCard.hidden = true;
    setStatus("Reading " + file.name + "...");

    try {
      var analyze;
      try {
        analyze = await wasmReady;
      } catch (loadError) {
        throw new Error("The checker module could not load. Reload the page to try again.");
      }

      var buffer = await file.arrayBuffer();
      var wav;
      try {
        wav = MastergateCore.decodeWav(buffer);
      } catch (decodeError) {
        throw new Error("Could not read WAV: " + decodeError.message);
      }

      setStatus("Checking " + file.name + "...");
      await new Promise(function (resolve) { setTimeout(resolve, 0); });

      var result;
      try {
        result = analyze(wav.samples, wav.channels, wav.sampleRate);
      } catch (analyzeError) {
        throw new Error("Could not check this file: " + analyzeError.message);
      }

      renderResult(file.name, wav, result);
      setStatus("");
    } catch (error) {
      showError(error && error.message ? error.message : "Something went wrong while checking this file.");
      setStatus("");
    } finally {
      busy = false;
    }
  }

  fileInput.addEventListener("change", function () {
    var file = fileInput.files && fileInput.files[0];
    if (file) processFile(file);
    fileInput.value = "";
  });

  ["dragenter", "dragover"].forEach(function (type) {
    dropEl.addEventListener(type, function (event) {
      event.preventDefault();
      event.stopPropagation();
      dropEl.classList.add("over");
    });
  });

  dropEl.addEventListener("dragleave", function (event) {
    event.preventDefault();
    dropEl.classList.remove("over");
  });

  dropEl.addEventListener("drop", function (event) {
    event.preventDefault();
    event.stopPropagation();
    dropEl.classList.remove("over");
    var files = event.dataTransfer && event.dataTransfer.files;
    if (files && files.length > 0) processFile(files[0]);
  });

  window.addEventListener("dragover", function (event) {
    event.preventDefault();
  });

  window.addEventListener("drop", function (event) {
    event.preventDefault();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }
})();

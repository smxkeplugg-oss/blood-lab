(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.MastergateCore = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function tag(view, offset) {
    return String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
  }

  function decodeWav(arrayBuffer) {
    var view = new DataView(arrayBuffer);
    var len = arrayBuffer.byteLength;
    if (len < 12) throw new Error("file is too short to be a WAV file");
    if (tag(view, 0) !== "RIFF") throw new Error("file does not start with RIFF");
    if (tag(view, 8) !== "WAVE") throw new Error("RIFF form type is not WAVE");

    var fmt = null;
    var data = null;
    var pos = 12;
    while (pos + 8 <= len) {
      var id = tag(view, pos);
      var size = view.getUint32(pos + 4, true);
      var body = pos + 8;
      if (size > len - body) throw new Error("a chunk extends past the end of the file");
      if (id === "fmt " && !fmt) fmt = { body: body, size: size };
      if (id === "data" && !data) data = { body: body, size: size };
      pos = body + size + (size & 1);
    }
    if (!fmt) throw new Error("no fmt chunk");
    if (!data) throw new Error("no data chunk");
    if (fmt.size < 16) throw new Error("fmt chunk is too short");

    var format = view.getUint16(fmt.body, true);
    var channels = view.getUint16(fmt.body + 2, true);
    var sampleRate = view.getUint32(fmt.body + 4, true);
    var blockAlign = view.getUint16(fmt.body + 12, true);
    var bits = view.getUint16(fmt.body + 14, true);
    var effective = format;
    if (format === 0xfffe) {
      if (fmt.size < 40) throw new Error("fmt chunk is too short");
      effective = view.getUint16(fmt.body + 24, true);
    }
    if (channels === 0) throw new Error("channel count is zero");
    if (sampleRate === 0) throw new Error("sample rate is zero");
    if (effective !== 1) throw new Error("audio format is not PCM");
    if (bits !== 8 && bits !== 16 && bits !== 24 && bits !== 32) {
      throw new Error("unsupported bit depth for this format");
    }
    var bytesPerSample = bits / 8;
    if (blockAlign === 0 || blockAlign < channels * bytesPerSample) {
      throw new Error("fmt chunk has a bad block align");
    }

    var frames = Math.floor(data.size / blockAlign);
    var total = frames * channels;
    var samples = new Float64Array(total);
    var out = 0;
    for (var f = 0; f < frames; f++) {
      var base = data.body + f * blockAlign;
      for (var c = 0; c < channels; c++) {
        var at = base + c * bytesPerSample;
        var value;
        if (bits === 8) {
          value = (view.getUint8(at) - 128) / 128;
        } else if (bits === 16) {
          value = view.getInt16(at, true) / 32768;
        } else if (bits === 24) {
          var raw = view.getUint8(at) | (view.getUint8(at + 1) << 8) | (view.getUint8(at + 2) << 16);
          if (raw & 0x800000) raw -= 0x1000000;
          value = raw / 8388608;
        } else {
          value = view.getInt32(at, true) / 2147483648;
        }
        samples[out++] = value;
      }
    }
    return {
      samples: samples,
      channels: channels,
      sampleRate: sampleRate,
      bits: bits,
      frames: frames,
      duration: frames / sampleRate
    };
  }

  function createAnalyzer(exports) {
    var OUT_COUNT = 13;
    var OUT_BYTES = OUT_COUNT * 8;

    return function analyze(samples, channels, sampleRate) {
      var count = samples.length;
      var sampleBytes = count * 8;
      var allocBytes = sampleBytes > 0 ? sampleBytes : 8;
      var samplePtr = exports.blood_alloc(allocBytes, 16) >>> 0;
      if (!samplePtr) throw new Error("out of memory");
      var outPtr = exports.blood_alloc(OUT_BYTES, 16) >>> 0;
      if (!outPtr) {
        exports.blood_free(samplePtr, allocBytes);
        throw new Error("out of memory");
      }
      try {
        if (count > 0) {
          new Float64Array(exports.memory.buffer, samplePtr, count).set(samples);
        }
        var rc = exports.mg_analyze(samplePtr, count, channels, sampleRate, outPtr, OUT_COUNT);
        if (rc !== 0) {
          throw new Error("analysis failed with code " + rc);
        }
        var values = new Float64Array(OUT_COUNT);
        values.set(new Float64Array(exports.memory.buffer, outPtr, OUT_COUNT));
        return {
          lufs: values[0],
          samplePeak: values[1],
          truePeak: values[2],
          duration: values[3],
          clipped: Math.round(values[4]),
          frames: Math.round(values[5]),
          channels: Math.round(values[6]),
          blockCount: Math.round(values[7]),
          loudnessOk: values[8] === 1,
          truePeakOk: values[9] === 1,
          previewOk: values[10] === 1,
          clipsOk: values[11] === 1,
          pass: values[12] === 1
        };
      } finally {
        exports.blood_free(samplePtr, allocBytes);
        exports.blood_free(outPtr, OUT_BYTES);
      }
    };
  }

  return { decodeWav: decodeWav, createAnalyzer: createAnalyzer };
});

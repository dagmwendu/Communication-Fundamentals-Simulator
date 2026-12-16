import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LIVE_CONFIG,
  DEFAULT_WBFM_CONFIG,
  IQB2_FLAG_CLIPPING,
  IQB2_FLAG_OVERFLOW,
  IQB2_FMT_UINT8_IQ,
  IQB2_HEADER_BYTES,
  computeAudioSpectrogramFrames,
  computeDeemphasisResponse,
  computeWaterfallFrames,
  decodeIqb2BinaryFrame,
  encodeStereoWav16,
  reconstructGnuRadioCaptureLpf,
  runLiveFrontEnd,
  runSharedWbfmReceiver,
  sha256HexSync,
  validateAndParseCFile,
  validateCustomChain,
  type NormalizedIqBuffer,
} from './rtlSdrLab';

function makeFmVector(
  sampleRateHz: number,
  durationSec: number,
  opts?: {
    offsetHz?: number;
    toneHz?: number;
    devHz?: number;
    pilotAmp?: number;
    lMinusRAmp?: number;
    lMinusRToneHz?: number;
  },
): { i: Float32Array; q: Float32Array } {
  const n = Math.floor(sampleRateHz * durationSec);
  const i = new Float32Array(n);
  const q = new Float32Array(n);
  const offsetHz = opts?.offsetHz ?? 0;
  const toneHz = opts?.toneHz ?? 1000;
  const devHz = opts?.devHz ?? 40_000;
  const pilotAmp = opts?.pilotAmp ?? 0;
  const lMinusRAmp = opts?.lMinusRAmp ?? 0;
  const lMinusRToneHz = opts?.lMinusRToneHz ?? 2000;
  let phase = 0;

  for (let k = 0; k < n; k++) {
    const t = k / sampleRateHz;
    const mono = Math.sin(2 * Math.PI * toneHz * t) * 0.6;
    const pilot = pilotAmp * Math.cos(2 * Math.PI * 19_000 * t);
    const lmr = lMinusRAmp * Math.sin(2 * Math.PI * lMinusRToneHz * t) * Math.sin(2 * Math.PI * 38_000 * t);
    const mpx = mono + pilot + lmr;
    const fInst = offsetHz + mpx * devHz;
    phase += (2 * Math.PI * fInst) / sampleRateHz;
    i[k] = 0.7 * Math.cos(phase);
    q[k] = 0.7 * Math.sin(phase);
  }
  return { i, q };
}

function packFloat32CFile(i: Float32Array, q: Float32Array): ArrayBuffer {
  const buf = new ArrayBuffer(i.length * 8);
  const view = new DataView(buf);
  for (let k = 0; k < i.length; k++) {
    view.setFloat32(k * 8, i[k], true);
    view.setFloat32(k * 8 + 4, q[k], true);
  }
  return buf;
}

describe('rtlSdrLab DSP engine', () => {
  it('computes correct SHA-256 hex digest (known ABC vector)', () => {
    const bytes = new TextEncoder().encode('abc');
    assert.equal(
      sha256HexSync(bytes),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('rejects HTML fallback, empty, and misaligned .cfile payloads', () => {
    const htmlBuf = new TextEncoder().encode('<!DOCTYPE html><html><body>SPA</body></html>').buffer;
    const htmlRes = validateAndParseCFile(htmlBuf, 240_000, { contentType: 'text/html' });
    assert.equal(htmlRes.ok, false);
    assert.match(htmlRes.error ?? '', /HTML/i);

    const emptyRes = validateAndParseCFile(new ArrayBuffer(0), 240_000);
    assert.equal(emptyRes.ok, false);

    const badLenRes = validateAndParseCFile(new ArrayBuffer(12), 240_000);
    assert.equal(badLenRes.ok, false);
    assert.match(badLenRes.error ?? '', /divisible by 8/i);
  });

  it('validates real complex float32 .cfile and computes accurate stats', () => {
    const vec = makeFmVector(240_000, 0.02, { devHz: 30_000 });
    const buf = packFloat32CFile(vec.i, vec.q);
    const res = validateAndParseCFile(buf, 240_000, { computeHash: true });
    assert.equal(res.ok, true);
    assert.ok(res.stats);
    assert.equal(res.stats.complexSamples, 4800);
    assert.ok(Math.abs(res.stats.durationSec - 0.02) < 1e-6);
    assert.ok(Math.abs(res.stats.iqRms - 0.7) < 0.01);
    assert.equal(res.stats.nonFiniteCount, 0);
    assert.equal(res.stats.sha256Hex.length, 64);
  });

  it('decodes IQB2 binary WebSocket frames with flags & sample conversion', () => {
    const chunkSamples = 8;
    const buf = new ArrayBuffer(IQB2_HEADER_BYTES + chunkSamples * 2);
    const view = new DataView(buf);
    view.setUint8(0, 'I'.charCodeAt(0));
    view.setUint8(1, 'Q'.charCodeAt(0));
    view.setUint8(2, 'B'.charCodeAt(0));
    view.setUint8(3, '2'.charCodeAt(0));
    view.setUint16(4, 2, true);
    view.setUint16(6, IQB2_FMT_UINT8_IQ, true);
    view.setUint32(8, 42, true);
    view.setUint32(12, IQB2_FLAG_OVERFLOW | IQB2_FLAG_CLIPPING, true);
    view.setUint32(16, 102_100_000, true);
    view.setUint32(20, 0, true);
    view.setUint32(24, 2_400_000, true);
    view.setUint32(28, chunkSamples, true);
    view.setUint32(32, 7, true);
    view.setUint32(36, 3, true);
    const raw = new Uint8Array(buf, IQB2_HEADER_BYTES);
    raw.fill(128);
    raw[0] = 255;
    raw[1] = 0;

    const frame = decodeIqb2BinaryFrame(buf);
    assert.equal(frame.seq, 42);
    assert.equal(frame.centerFreqHz, 102_100_000);
    assert.equal(frame.sampleRateHz, 2_400_000);
    assert.equal(frame.overflow, true);
    assert.equal(frame.clipping, true);
    assert.equal(frame.droppedTotal, 3);
    assert.ok(frame.i[0] > 0.99);
    assert.ok(frame.q[0] < -0.99);
  });

  it('reconstructs GNU Radio Hamming LPF (100 kHz / 30 kHz @ 2.4 MS/s) with strong attenuation at ±120 kHz', () => {
    const resp = reconstructGnuRadioCaptureLpf(2_400_000, 100_000, 30_000, 10);
    assert.equal(resp.tapCount % 2, 1);
    assert.ok(resp.tapCount >= 150 && resp.tapCount <= 250);
    assert.equal(resp.passbandEdgeHz, 85_000);
    assert.equal(resp.stopbandEdgeHz, 115_000);
    assert.ok(resp.attenAtOutputNyquistDb !== null);
    assert.ok((resp.attenAtOutputNyquistDb ?? 0) < -40);
  });

  it('executes all 6 live front-end architectures and outputs expected sample rates', () => {
    const vec = makeFmVector(2_400_000, 0.002, { offsetHz: 200_000, toneHz: 1000, devHz: 35_000 });
    const archIds = [
      'staged-ddc',
      'freq-xlating-fir',
      'direct-centered',
      'rational-resampler',
      'wideband-monitor',
      'custom-chain',
    ] as const;

    for (const archId of archIds) {
      const res = runLiveFrontEnd(vec.i, vec.q, 2_400_000, {
        ...DEFAULT_LIVE_CONFIG,
        archId,
        digitalOffsetHz: archId === 'direct-centered' ? 0 : 200_000,
        decimation: 10,
        rationalInterp: 1,
        rationalDecim: 10,
      });
      assert.equal(res.validationErrors.length, 0, `${archId} validation errors`);
      assert.ok(Math.abs(res.iq.sampleRateHz - 240_000) < 10, `${archId} output rate mismatch`);
      assert.ok(res.stages.length >= 1);
      assert.ok(res.iq.i.length > 100);
    }
  });

  it('validates custom block chains and flags invalid cutoffs or missing LPF before decimation', () => {
    const bad = validateCustomChain(240_000, [
      { id: '1', kind: 'lpf_fir', label: 'Too High', cutoffHz: 200_000, transitionHz: 20_000 },
    ]);
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.length > 0);

    const warn = validateCustomChain(2_400_000, [
      { id: '1', kind: 'decimate', label: 'No LPF', decimation: 10 },
    ]);
    assert.equal(warn.valid, true);
    assert.ok(warn.warnings.some((w) => /aliasing/i.test(w)));
  });

  it('shared WBFM receiver bypasses capture filter in recorded mode and recovers mono audio cleanly', () => {
    const vec = makeFmVector(240_000, 0.04, { toneHz: 1000, devHz: 40_000, pilotAmp: 0 });
    const norm: NormalizedIqBuffer = {
      source: 'recorded',
      i: vec.i,
      q: vec.q,
      sampleRateHz: 240_000,
      centerFreqHz: 102_100_000,
      alreadyChannelFiltered: true,
      alreadyDecimated: true,
      originalCaptureRateHz: 2_400_000,
      decimationApplied: 10,
      warnings: [],
    };
    const out = runSharedWbfmReceiver(norm, { ...DEFAULT_WBFM_CONFIG, deemphasis: '50us' });
    const chStage = out.stages.find((s) => s.id === 'channel_filter');
    assert.equal(chStage?.status, 'bypassed');
    assert.equal(out.pilotTelemetry.outputMode, 'mono');
    assert.ok(out.audio.sampleRateHz === 48_000);
    assert.ok(out.audio.peakAbs > 0.1);
  });

  it('locks 19 kHz PLL on stereo MPX test vector and falls back to mono below 100 kS/s', () => {
    const stereoVec = makeFmVector(240_000, 0.08, {
      toneHz: 1000,
      devHz: 40_000,
      pilotAmp: 0.15,
      lMinusRAmp: 0.25,
      lMinusRToneHz: 2000,
    });
    const normStereo: NormalizedIqBuffer = {
      source: 'recorded',
      i: stereoVec.i,
      q: stereoVec.q,
      sampleRateHz: 240_000,
      centerFreqHz: 102_100_000,
      alreadyChannelFiltered: true,
      alreadyDecimated: true,
      warnings: [],
    };
    const stereoOut = runSharedWbfmReceiver(normStereo, {
      ...DEFAULT_WBFM_CONFIG,
      stereoMode: 'auto',
      pilotSnrThresholdDb: 6,
    });
    assert.equal(stereoOut.pilotTelemetry.pilotDetected, true);
    assert.equal(stereoOut.pilotTelemetry.pllLocked, true);
    assert.equal(stereoOut.pilotTelemetry.outputMode, 'stereo');
    assert.ok(Math.abs(stereoOut.pilotTelemetry.pllFreqErrorHz) < 20);

    // Low sample rate (< 100 kS/s) disables stereo & RDS safely
    const lowVec = makeFmVector(80_000, 0.04, { toneHz: 1000, devHz: 15_000 });
    const lowOut = runSharedWbfmReceiver(
      {
        source: 'live',
        i: lowVec.i,
        q: lowVec.q,
        sampleRateHz: 80_000,
        centerFreqHz: 102_100_000,
        alreadyChannelFiltered: true,
        alreadyDecimated: true,
        warnings: [],
      },
      DEFAULT_WBFM_CONFIG,
    );
    assert.equal(lowOut.pilotTelemetry.stereoCapable, false);
    assert.equal(lowOut.pilotTelemetry.outputMode, 'mono');
    assert.equal(lowOut.rdsTelemetry.bandCapable, false);
  });

  it('produces steeper high-frequency rolloff for 75 us vs 50 us de-emphasis', () => {
    const d50 = computeDeemphasisResponse('50us', 15_000);
    const d75 = computeDeemphasisResponse('75us', 15_000);
    assert.ok(d75.magDb[d75.magDb.length - 1] < d50.magDb[d50.magDb.length - 1]);
  });

  it('encodes valid 16-bit PCM stereo WAV and computes waterfall/audio spectrogram matrices', () => {
    const left = new Float32Array(1024);
    const right = new Float32Array(1024);
    for (let k = 0; k < 1024; k++) {
      left[k] = 0.5 * Math.sin((2 * Math.PI * 1000 * k) / 48_000);
      right[k] = -left[k];
    }
    const wav = encodeStereoWav16(left, right, 48_000);
    assert.equal(wav.byteLength, 44 + 1024 * 4);
    const magic = new TextDecoder().decode(new Uint8Array(wav, 0, 4));
    assert.equal(magic, 'RIFF');

    const wf = computeWaterfallFrames(left, right, 48_000, 128, 0.5, 'hann', 16);
    assert.equal(wf.frames, 15);
    assert.equal(wf.bins, 128);
    assert.equal(wf.dataDb.length, 15 * 128);

    const spec = computeAudioSpectrogramFrames(left, 48_000, 256, 0.5, 16, 16_000);
    assert.equal(spec.frames, 7);
    assert.ok(spec.bins > 20);
  });
});

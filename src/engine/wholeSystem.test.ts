import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  FRAME_H,
  FRAME_W,
  LINE_SAMPLES,
  MAX_VIDEO_CLIP_SEC,
  applyBiquadLowpass,
  computeAspectFitRect,
  computeStreamingWaterfallSlice,
  encodeScanlineSignal,
  evaluateAudioSystemChain,
  generateBuiltInTestFrame,
  hilbertShiftAudio,
  normalizeAudioPeak,
  resampleLinear,
  simulateVideoScanFrame,
  validateVideoDurationSec,
  type WholeSystemAudioParams,
  type WholeSystemScheme,
} from './wholeSystem';

const BASE_AUDIO_PARAMS: WholeSystemAudioParams = {
  scheme: 'AM',
  sourceKind: 'audio-chord',
  messageFreqHz: 250,
  messageAmpV: 1.0,
  carrierHz: 4800,
  amModIndex: 0.75,
  dsbPhaseErrDeg: 0,
  ssbSideband: 'usb',
  ssbLoOffsetHz: 0,
  vsbVestigeFrac: 0.25,
  vsbSymmetrySkew: 0,
  fmBeta: 2.5,
  attenuationDb: 2.0,
  noiseRmsV: 0.03,
  channelBwFactor: 1.0,
};

describe('Whole-system audio & video engine', () => {
  it('evaluates full stage chain, spectrum, and error trace across all 5 schemes', () => {
    const schemes: WholeSystemScheme[] = ['AM', 'DSB-SC', 'SSB', 'VSB', 'FM'];
    const bwByScheme: Record<string, number> = {};

    for (const scheme of schemes) {
      const res = evaluateAudioSystemChain({
        ...BASE_AUDIO_PARAMS,
        scheme,
      });
      assert.ok(res.stages.length >= 4, `${scheme} must expose stage-by-stage chain`);
      assert.equal(res.errorSamples.length, Math.min(res.originalSamples.length, res.recoveredSamples.length));
      // Verify exact e(t) = recovered - original identity
      for (let i = 0; i < Math.min(32, res.errorSamples.length); i++) {
        assert.ok(
          Math.abs(res.errorSamples[i] - (res.recoveredSamples[i] - res.originalSamples[i])) < 1e-5,
          `${scheme} error sample ${i} mismatch`,
        );
      }
      assert.ok(res.txPowerW > 0, `${scheme} TX power should be positive`);
      assert.ok(res.rxPowerW <= res.txPowerW + 1e-9, `${scheme} RX power should reflect attenuation`);
      bwByScheme[scheme] = res.formulaBwHz;

      // Verify waterfall slice generator
      const wf = computeStreamingWaterfallSlice(res.modulatedSamples, res.sampleRateHz, 128, 512);
      assert.equal(wf.freqHz.length, 256);
      assert.equal(wf.spectrumDbFS.length, 256);
    }

    // SSB occupies half of DSB-SC/AM bandwidth, FM exceeds AM for beta=2.5
    assert.ok(bwByScheme['SSB'] < bwByScheme['AM'], 'SSB should occupy strictly less BW than AM');
    assert.ok(bwByScheme['VSB'] > bwByScheme['SSB'] && bwByScheme['VSB'] < bwByScheme['AM'], 'VSB BW lies between SSB and DSB/AM');
    assert.ok(bwByScheme['FM'] > bwByScheme['AM'], 'WBFM Carson BW should exceed AM BW');
  });

  it('rejects video clips longer than 30 s', () => {
    assert.equal(MAX_VIDEO_CLIP_SEC, 30);
    assert.equal(validateVideoDurationSec(12.5).valid, true);
    assert.equal(validateVideoDurationSec(30.0).valid, true);
    const over = validateVideoDurationSec(30.2);
    assert.equal(over.valid, false);
    assert.ok(over.reason?.includes('30'));
    assert.equal(validateVideoDurationSec(0).valid, false);
    assert.equal(validateVideoDurationSec(NaN).valid, false);
  });

  it('encodes 1D scanlines with negative sync pulses and active luminance', () => {
    const frame = generateBuiltInTestFrame(0);
    assert.equal(frame.length, FRAME_W * FRAME_H);
    const line = encodeScanlineSignal(frame, 8);
    assert.equal(line.length, LINE_SAMPLES);
    // Sync pulse region [0..11] at -0.4 V
    assert.ok(Math.abs(line[4] - (-0.4)) < 1e-5);
    // Back porch [12..19] at 0.0 V
    assert.ok(Math.abs(line[15]) < 1e-5);
    // Active region [20..115] positive luminance [0.05..1.0]
    assert.ok(line[22] >= 0.05 && line[22] <= 1.0);
  });

  it('shows monotonic PSNR degradation with channel noise and resolution blurring with tight bandwidth', () => {
    const frame = generateBuiltInTestFrame(4);
    const clean = simulateVideoScanFrame(frame, {
      scheme: 'VSB',
      amModIndex: 0.8,
      dsbPhaseErrDeg: 0,
      ssbLoOffsetHz: 0,
      vsbSymmetrySkew: 0,
      fmBeta: 2.5,
      attenuationDb: 0,
      noiseRmsV: 0.005,
      channelBwFactor: 1.0,
    });
    const noisy = simulateVideoScanFrame(frame, {
      scheme: 'VSB',
      amModIndex: 0.8,
      dsbPhaseErrDeg: 0,
      ssbLoOffsetHz: 0,
      vsbSymmetrySkew: 0,
      fmBeta: 2.5,
      attenuationDb: 6,
      noiseRmsV: 0.25,
      channelBwFactor: 1.0,
    });
    const narrowBw = simulateVideoScanFrame(frame, {
      scheme: 'VSB',
      amModIndex: 0.8,
      dsbPhaseErrDeg: 0,
      ssbLoOffsetHz: 0,
      vsbSymmetrySkew: 0,
      fmBeta: 2.5,
      attenuationDb: 0,
      noiseRmsV: 0.005,
      channelBwFactor: 0.22,
    });

    assert.ok(clean.psnrDb > noisy.psnrDb + 5, `Clean PSNR (${clean.psnrDb.toFixed(1)}) should exceed noisy (${noisy.psnrDb.toFixed(1)})`);
    assert.ok(clean.psnrDb > narrowBw.psnrDb + 2, `Wide BW PSNR (${clean.psnrDb.toFixed(1)}) should exceed narrow BW blur (${narrowBw.psnrDb.toFixed(1)})`);

    // AM overmodulation (mu = 1.55) distorts bright staircase row compared with mu = 0.75
    const amNormal = simulateVideoScanFrame(frame, {
      scheme: 'AM',
      amModIndex: 0.75,
      dsbPhaseErrDeg: 0,
      ssbLoOffsetHz: 0,
      vsbSymmetrySkew: 0,
      fmBeta: 2.5,
      attenuationDb: 0,
      noiseRmsV: 0.005,
      channelBwFactor: 1.0,
    });
    const amOver = simulateVideoScanFrame(frame, {
      scheme: 'AM',
      amModIndex: 1.55,
      dsbPhaseErrDeg: 0,
      ssbLoOffsetHz: 0,
      vsbSymmetrySkew: 0,
      fmBeta: 2.5,
      attenuationDb: 0,
      noiseRmsV: 0.005,
      channelBwFactor: 1.0,
    });
    assert.ok(amNormal.psnrDb > amOver.psnrDb, 'AM overmodulation should degrade video PSNR');
  });

  it('resamples real tones cleanly via linear interpolation without aliasing distortion', () => {
    const srcFs = 22050;
    const dstFs = 48000;
    const durSec = 0.05;
    const freqHz = 440;
    const nSrc = Math.round(srcFs * durSec);
    const src = new Float32Array(nSrc);
    for (let i = 0; i < nSrc; i++) {
      src[i] = Math.sin((2 * Math.PI * freqHz * i) / srcFs);
    }
    const dst = resampleLinear(src, srcFs, dstFs);
    assert.ok(Math.abs(dst.length - Math.round(dstFs * durSec)) <= 2);
    let maxErr = 0;
    for (let i = 2; i < dst.length - 2; i++) {
      const expected = Math.sin((2 * Math.PI * freqHz * i) / dstFs);
      maxErr = Math.max(maxErr, Math.abs(dst[i] - expected));
    }
    assert.ok(maxErr < 0.015, `Linear resampling error too high: ${maxErr}`);
  });

  it('shifts tone frequency upward via FIR Hilbert SSB shift', () => {
    const fs = 16000;
    const n = 2048;
    const toneHz = 400;
    const shiftHz = 40;
    const src = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      src[i] = Math.cos((2 * Math.PI * toneHz * i) / fs);
    }
    const shifted = hilbertShiftAudio(src, fs, shiftHz, 63);
    // Measure peak frequency on settled tail [256..1280) via DFT around 380..480 Hz
    const start = 256;
    const len = 1024;
    let bestHz = 0;
    let bestMag = -1;
    for (let f = 360; f <= 480; f += 2) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < len; i++) {
        const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (len - 1)));
        const s = shifted[start + i] * w;
        const ang = (2 * Math.PI * f * i) / fs;
        re += s * Math.cos(ang);
        im -= s * Math.sin(ang);
      }
      const mag = Math.hypot(re, im);
      if (mag > bestMag) {
        bestMag = mag;
        bestHz = f;
      }
    }
    assert.ok(
      Math.abs(bestHz - (toneHz + shiftHz)) <= 6,
      `Expected shifted tone near ${toneHz + shiftHz} Hz, got ${bestHz} Hz`,
    );
  });

  it('attenuates high-frequency hiss while preserving speech passband in rate-aware biquad LPF', () => {
    const fs = 48000;
    const n = 4096;
    const low = new Float32Array(n);
    const high = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      low[i] = Math.sin((2 * Math.PI * 300 * i) / fs);
      high[i] = Math.sin((2 * Math.PI * 6000 * i) / fs);
    }
    const lowOut = applyBiquadLowpass(low, fs, 1200);
    const highOut = applyBiquadLowpass(high, fs, 1200);
    const rmsTail = (buf: Float32Array) => {
      let s = 0;
      const st = Math.floor(buf.length / 2);
      for (let i = st; i < buf.length; i++) s += buf[i] * buf[i];
      return Math.sqrt(s / (buf.length - st));
    };
    const lowGain = rmsTail(lowOut) / rmsTail(low);
    const highGain = rmsTail(highOut) / rmsTail(high);
    assert.ok(lowGain > 0.95, `Passband gain should be near 1, got ${lowGain}`);
    assert.ok(highGain < 0.08, `Stopband gain should be < 0.08, got ${highGain}`);
  });

  it('preserves aspect ratio for 16:9 and portrait videos inside 96x64', () => {
    const wide = computeAspectFitRect(1920, 1080, FRAME_W, FRAME_H);
    assert.ok(Math.abs(wide.dw - FRAME_W) < 1e-6);
    assert.ok(Math.abs(wide.dh - 54) < 1e-4);
    assert.ok(Math.abs(wide.dy - 5) < 1e-4);

    const tall = computeAspectFitRect(1080, 1920, FRAME_W, FRAME_H);
    assert.ok(Math.abs(tall.dh - FRAME_H) < 1e-6);
    assert.ok(Math.abs(tall.dw - 36) < 1e-4);
    assert.ok(Math.abs(tall.dx - 30) < 1e-4);
  });

  it('processes the bundled NASA human voice WAV cleanly across all 5 schemes', () => {
    const raw = fs.readFileSync('public/audio/human_voice_sample.wav');
    let dataOff = 12;
    let sr = 22050;
    while (dataOff + 8 < raw.length) {
      const id = raw.toString('ascii', dataOff, dataOff + 4);
      const sz = raw.readUInt32LE(dataOff + 4);
      if (id === 'fmt ') sr = raw.readUInt32LE(dataOff + 12);
      if (id === 'data') {
        dataOff += 8;
        break;
      }
      dataOff += 8 + sz;
    }
    const n = (raw.length - dataOff) >> 1;
    const mono = new Float32Array(n);
    for (let i = 0; i < n; i++) mono[i] = raw.readInt16LE(dataOff + i * 2) / 32768;
    const norm = normalizeAudioPeak(mono, 0.92);

    const schemes: WholeSystemScheme[] = ['AM', 'DSB-SC', 'SSB', 'VSB', 'FM'];
    for (const scheme of schemes) {
      const res = evaluateAudioSystemChain({
        ...BASE_AUDIO_PARAMS,
        scheme,
        sourceKind: 'audio-file',
        customAudioSamples: norm,
        customAudioSampleRateHz: sr,
        audioCursorSec: 1.5,
      });
      assert.ok(Number.isFinite(res.outputSnrDb), `${scheme} SNR must be finite on real broadcast audio`);
      assert.ok(Number.isFinite(res.rmsErrorV), `${scheme} RMS error must be finite`);
      let energy = 0;
      for (let i = 0; i < res.originalSamples.length; i++) energy += res.originalSamples[i] ** 2;
      assert.ok(energy > 1, `${scheme} original broadcast slice must be non-silent`);
    }
  });
});

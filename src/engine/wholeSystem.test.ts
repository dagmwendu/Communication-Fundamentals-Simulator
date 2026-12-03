import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FRAME_H,
  FRAME_W,
  LINE_SAMPLES,
  MAX_VIDEO_CLIP_SEC,
  computeStreamingWaterfallSlice,
  encodeScanlineSignal,
  evaluateAudioSystemChain,
  generateBuiltInTestFrame,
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
});

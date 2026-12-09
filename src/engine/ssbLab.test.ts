import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SSB_LAB_PARAMS, evaluateSsbLab } from './ssbLab';
import { computeStageSpectrum, evaluateSsbChain } from './amplitudeModulation';

function findStrongestPeakHz(
  freqHz: Float32Array,
  magV: Float32Array,
  minHz: number,
  maxHz: number,
): { freqHz: number; magV: number } {
  let bestF = 0;
  let bestM = -1;
  for (let i = 0; i < freqHz.length; i++) {
    const f = freqHz[i];
    if (f < minHz || f > maxHz) continue;
    if (magV[i] > bestM) {
      bestM = magV[i];
      bestF = f;
    }
  }
  return { freqHz: bestF, magV: bestM };
}

describe('Upgraded SSB Laboratory DSP Engine (Tests 1-12)', () => {
  it('Test 1 & 2: Single-tone USB peaks at fc+fm and LSB peaks at fc-fm across all 3 methods', () => {
    for (const method of ['filter', 'hilbert', 'weaver'] as const) {
      const usb = evaluateSsbLab({
        ...DEFAULT_SSB_LAB_PARAMS,
        sourceKind: 'sinusoid',
        messageFreqHz: 240,
        carrierHz: 4500,
        method,
        sideband: 'usb',
        noiseRmsV: 0,
        attenuationDb: 0,
      });
      const usbPeak = findStrongestPeakHz(usb.freqHz, usb.activeSsbMagV, 3500, 5500);
      assert.ok(
        Math.abs(usbPeak.freqHz - 4740) <= 12,
        `${method} USB peak expected ~4740 Hz, got ${usbPeak.freqHz} Hz`,
      );

      const lsb = evaluateSsbLab({
        ...DEFAULT_SSB_LAB_PARAMS,
        sourceKind: 'sinusoid',
        messageFreqHz: 240,
        carrierHz: 4500,
        method,
        sideband: 'lsb',
        noiseRmsV: 0,
        attenuationDb: 0,
      });
      const lsbPeak = findStrongestPeakHz(lsb.freqHz, lsb.activeSsbMagV, 3500, 5500);
      assert.ok(
        Math.abs(lsbPeak.freqHz - 4260) <= 12,
        `${method} LSB peak expected ~4260 Hz, got ${lsbPeak.freqHz} Hz`,
      );
    }
  });

  it('Test 3: Carrier suppression at fc (no intentional carrier line) and mirrored two-sided spectrum', () => {
    const res = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      carrierHz: 4500,
      method: 'hilbert',
      sideband: 'usb',
      noiseRmsV: 0,
    });
    assert.ok(res.carrierSuppressionDbc > 50, `Carrier supp=${res.carrierSuppressionDbc} dBc`);

    const posPeak = findStrongestPeakHz(res.twoSidedFreqHz, res.twoSidedUsbMagV, 4000, 5500);
    const negPeak = findStrongestPeakHz(res.twoSidedFreqHz, res.twoSidedUsbMagV, -5500, -4000);
    assert.ok(Math.abs(posPeak.freqHz - 4740) <= 16);
    assert.ok(Math.abs(negPeak.freqHz + 4740) <= 16);
    assert.ok(Math.abs(posPeak.magV - negPeak.magV) < 0.05);
  });

  it('Test 4: Ideal SSB occupies bandwidth W rather than DSB-SC 2W and half TX power', () => {
    const res = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'audio-chord',
      messageFreqHz: 240,
      carrierHz: 4500,
      carrierAmpV: 2.0,
      method: 'hilbert',
      sideband: 'usb',
      noiseRmsV: 0,
    });
    assert.equal(res.ssbBandwidthHz, res.messageBwHz);
    assert.equal(res.dsbBandwidthHz, 2 * res.messageBwHz);
    assert.ok(res.measuredRxBandwidthHz <= res.messageBwHz * 1.15);
    // Lecture power convention: P_SSB = (Ac^2 / 4)*Pm = 0.5 * P_DSB-SC
    assert.ok(Math.abs(res.formulaSsbPowerW - 0.5 * res.formulaDsbPowerW) < 1e-6);
    assert.ok(Math.abs(res.txPowerW - res.formulaSsbPowerW) < 0.08);
  });

  it('Test 5: Phase-Shift I/Q phase error, gain imbalance, and FIR taps reduce sideband suppression', () => {
    const ideal = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      method: 'hilbert',
      hilbertMode: 'ideal-fft',
      hilbertPhaseErrorDeg: 0,
      carrierQuadPhaseErrorDeg: 0,
      iChannelGain: 1.0,
      qChannelGain: 1.0,
    });
    const impaired = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      method: 'hilbert',
      hilbertMode: 'ideal-fft',
      hilbertPhaseErrorDeg: 14,
      carrierQuadPhaseErrorDeg: -10,
      iChannelGain: 1.0,
      qChannelGain: 1.18,
    });
    assert.ok(ideal.unwantedSuppressionDb > 35);
    assert.ok(impaired.unwantedSuppressionDb < 16, `Got ${impaired.unwantedSuppressionDb}`);

    // Low-tap FIR vs high-tap FIR Hilbert
    const firLow = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      method: 'hilbert',
      hilbertMode: 'fir',
      hilbertFirTaps: 15,
    });
    const firHigh = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      method: 'hilbert',
      hilbertMode: 'fir',
      hilbertFirTaps: 99,
    });
    assert.ok(firHigh.unwantedSuppressionDb > firLow.unwantedSuppressionDb + 5);
  });

  it('Test 6: Filtering Method BPF transition width & order directly control unwanted-sideband leakage & Low-IF works', () => {
    const sharp = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      method: 'filter',
      filterTopology: 'direct',
      filterTransitionBwHz: 100,
      filterOrder: 6,
      filterStopbandAttenDb: 60,
    });
    const poor = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      method: 'filter',
      filterTopology: 'direct',
      filterTransitionBwHz: 750,
      filterOrder: 1,
      filterStopbandAttenDb: 30,
    });
    assert.ok(sharp.unwantedSuppressionDb > 38, `Sharp=${sharp.unwantedSuppressionDb}`);
    assert.ok(poor.unwantedSuppressionDb < 12, `Poor=${poor.unwantedSuppressionDb}`);

    // Low-IF + up-converter preserves USB frequency at lowIf + upConvOsc = fc
    const lowIf = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      carrierHz: 4500,
      method: 'filter',
      filterTopology: 'low-if',
      lowIfHz: 1200,
      upConvOscHz: 3300,
      upConvAutoTrack: true,
      filterTransitionBwHz: 100,
      filterOrder: 6,
    });
    const lowIfPeak = findStrongestPeakHz(lowIf.freqHz, lowIf.activeSsbMagV, 4000, 5500);
    assert.ok(Math.abs(lowIfPeak.freqHz - 4740) <= 12);
    assert.ok(lowIf.unwantedSuppressionDb > 35);
    assert.ok(lowIf.sharpness455kRatio > lowIf.sharpness9MRatio * 18);
  });

  it('Test 7: Weaver 2-stage quadrature translation verifies stage-1 & stage-2 frequencies and imbalance leakage', () => {
    const weaverUsb = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      carrierHz: 4500,
      method: 'weaver',
      sideband: 'usb',
      weaverF1Hz: 450,
      weaverLpfCutoffHz: 340,
      weaverLpfOrder: 6,
      weaverAutoF2: true,
    });
    // Stage-1 LPF I carries |fm - f1| = |240 - 450| = 210 Hz
    const lpfISpec = computeStageSpectrum(weaverUsb.weaverLpfISamples, weaverUsb.sampleRateHz);
    const lpfPeak = findStrongestPeakHz(lpfISpec.freqHz, lpfISpec.magV, 50, 1000);
    assert.ok(Math.abs(lpfPeak.freqHz - 210) <= 16, `Stage-1 LPF peak=${lpfPeak.freqHz} Hz`);
    assert.equal(weaverUsb.weaverEffectiveF2Hz, 4950);
    assert.equal(weaverUsb.weaverEffectiveCarrierHz, 4500);
    assert.ok(weaverUsb.unwantedSuppressionDb > 28, `Weaver USB supp=${weaverUsb.unwantedSuppressionDb}`);

    const weaverImpaired = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'sinusoid',
      messageFreqHz: 240,
      carrierHz: 4500,
      method: 'weaver',
      sideband: 'usb',
      weaverF1Hz: 450,
      weaverLpfCutoffHz: 340,
      weaverIqGainImbalancePct: 18,
      weaverQuadPhaseErrorDeg: 14,
    });
    assert.ok(weaverImpaired.unwantedSuppressionDb < 20, `Impaired weaver supp=${weaverImpaired.unwantedSuppressionDb}`);
  });

  it('Test 8 & 9: Coherent detection recovers scaled m(t) at φ=0° and rotates via cosφ ± m̂ sinφ without nulling at 90°', () => {
    const sync = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'triangle',
      messageFreqHz: 200,
      method: 'hilbert',
      sideband: 'usb',
      attenuationDb: 0,
      noiseRmsV: 0,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
    });
    assert.ok(sync.rxOutputNrmsePct < 12, `Expected low NRMSE, got ${sync.rxOutputNrmsePct}`);
    assert.ok(sync.phaseFamily[0].corrMessage > 0.95);
    assert.ok(Math.abs(sync.phaseFamily[0].corrHilbert) < 0.08);

    // At 90 deg, USB output correlates strongly with +Hilbert transform and does not null
    const deg90Entry = sync.phaseFamily.find((e) => e.angleDeg === 90);
    assert.ok(deg90Entry);
    assert.ok(deg90Entry.corrHilbert > 0.9, `corrHilbert=${deg90Entry.corrHilbert}`);
    assert.ok(deg90Entry.rmsV > sync.phaseFamily[0].rmsV * 0.85);

    // LSB reverses Hilbert sign (-sin phi)
    const lsbSync = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'triangle',
      messageFreqHz: 200,
      method: 'hilbert',
      sideband: 'lsb',
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    const lsb90 = lsbSync.phaseFamily.find((e) => e.angleDeg === 90);
    assert.ok(lsb90);
    assert.ok(lsb90.corrHilbert < -0.9, `LSB 90° should yield -m̂(t), corr=${lsb90.corrHilbert}`);
  });

  it('Test 10: Lecture 1000 Hz + 3000 Hz example with Δf = +50 Hz recovers peaks at ~950 Hz and ~2950 Hz', () => {
    const pitchShift = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      sourceKind: 'harmonic-pair',
      carrierHz: 6000,
      method: 'hilbert',
      sideband: 'usb',
      filterPassbandWidthHz: 3300,
      rxBpfBandwidthHz: 3300,
      rxLpfCutoffHz: 3400,
      loFreqOffsetHz: 50,
      loPhaseErrorDeg: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(pitchShift.recoveredPeakFreqsHz.length >= 2, `Peaks=${pitchShift.recoveredPeakFreqsHz}`);
    assert.ok(Math.abs(pitchShift.recoveredPeakFreqsHz[0] - 950) <= 16, `f1=${pitchShift.recoveredPeakFreqsHz[0]}`);
    assert.ok(Math.abs(pitchShift.recoveredPeakFreqsHz[1] - 2950) <= 16, `f2=${pitchShift.recoveredPeakFreqsHz[1]}`);
    assert.equal(pitchShift.harmonicRatioOrig, 3);
    assert.ok(Math.abs(pitchShift.harmonicRatioRx - 2950 / 950) < 0.02);
  });

  it('Test 11 & 12: Recovered signal differs under noise/interference/offset, and legacy evaluateSsbChain stays green', () => {
    const noisy = evaluateSsbLab({
      ...DEFAULT_SSB_LAB_PARAMS,
      noiseRmsV: 0.12,
      interferenceEnabled: true,
      interferenceFreqHz: 4740,
      interferenceAmpV: 0.4,
    });
    assert.ok(noisy.channelSnrDb < 30 && noisy.outputSnrDb < 30);

    const legacy = evaluateSsbChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 250,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 4000,
      method: 'hilbert',
      sideband: 'usb',
      filterOrder: 4,
      loFreqOffsetHz: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(legacy.unwantedSuppressionDb > 25);
  });
});

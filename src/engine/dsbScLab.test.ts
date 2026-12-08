import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_DSB_LAB_PARAMS,
  evaluateDsbScLab,
} from './dsbScLab';

function findMagNearFreq(
  freqHz: Float32Array,
  magV: Float32Array,
  targetHz: number,
  tolHz = 25,
): number {
  let maxMag = 0;
  for (let i = 0; i < freqHz.length; i++) {
    if (Math.abs(freqHz[i] - targetHz) <= tolHz && magV[i] > maxMag) {
      maxMag = magV[i];
    }
  }
  return maxMag;
}

describe('DSB-SC Generation, Coherent Demodulation & Carrier Recovery Lab Engine', () => {
  it('1-2. Ideal Product & Balanced modulators suppress carrier and match (Ac*km*Am/2) sidebands', () => {
    const prod = evaluateDsbScLab({
      modulatorType: 'product',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 3500,
      modSensitivityKm: 1.0,
      noiseRmsV: 0,
      attenuationDb: 0,
    });
    const fcMagProd = findMagNearFreq(prod.freqHz, prod.txOutputSpecMagV, 3500);
    const lsbMagProd = findMagNearFreq(prod.freqHz, prod.txOutputSpecMagV, 3360);
    const usbMagProd = findMagNearFreq(prod.freqHz, prod.txOutputSpecMagV, 3640);

    // Sideband FFT peaks sit in [0.8488*0.75, 0.75] depending on Hann bin offset; exact TX RMS power P = 0.5625 W
    assert.ok(lsbMagProd > 0.60 && lsbMagProd < 0.78, `LSB FFT peak=${lsbMagProd}`);
    assert.ok(usbMagProd > 0.60 && usbMagProd < 0.78, `USB FFT peak=${usbMagProd}`);
    assert.ok(Math.abs(prod.metrics.totalTxPowerW - 0.5625) < 0.02, `Power=${prod.metrics.totalTxPowerW}`);
    assert.ok(fcMagProd < 0.02, `Ideal fc leakage should be near 0, got ${fcMagProd}`);
    assert.ok(prod.metrics.carrierSuppressionDbc > 45);

    const bal = evaluateDsbScLab({
      modulatorType: 'balanced',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 3500,
      noiseRmsV: 0,
      attenuationDb: 0,
    });
    // Both upper and lower branches carry carrier fc, while subtractor cancels fc
    const plusFc = findMagNearFreq(
      bal.freqHz,
      evaluateDsbScLab({ modulatorType: 'balanced', noiseRmsV: 0 }).txOutputSpecMagV,
      3500,
    );
    assert.ok(plusFc < 0.02);
    assert.ok(bal.metrics.carrierSuppressionDbc > 45);

    // Verify s+(t) - s-(t) identity numerically
    let maxDiff = 0;
    for (let i = 0; i < bal.sampleCount; i++) {
      const diff = Math.abs((bal.txBranchPlusSamples[i] - bal.txBranchMinusSamples[i]) - bal.txOutputSamples[i]);
      if (diff > maxDiff) maxDiff = diff;
    }
    assert.ok(maxDiff < 1e-4, `Balanced branch subtraction mismatch: ${maxDiff}`);
  });

  it('3. Imperfect balanced modulator leaks residual carrier and drops dBc suppression', () => {
    const imbalanced = evaluateDsbScLab({
      modulatorType: 'balanced',
      upperBranchGain: 1.15,
      lowerBranchGain: 0.85,
      branchRelPhaseDeg: 12,
      carrierHz: 3500,
      messageFreqHz: 140,
      noiseRmsV: 0,
    });
    const fcLeak = findMagNearFreq(imbalanced.freqHz, imbalanced.txOutputSpecMagV, 3500);
    assert.ok(fcLeak > 0.15, `Expected carrier leakage spike at fc, got ${fcLeak}`);
    assert.ok(imbalanced.metrics.carrierSuppressionDbc < 25);
  });

  it('4-5. Ideal diode ring produces odd carrier harmonics before BPF and suppresses 3fc after BPF; mismatch creates leakage', () => {
    const ringIdeal = evaluateDsbScLab({
      modulatorType: 'ring',
      carrierHz: 3500,
      messageFreqHz: 140,
      carrierDriveAmpV: 2.0,
      diodeThresholdV: 0.0,
      diodeMismatchPct: 0,
      transformerImbalancePct: 0,
      noiseRmsV: 0,
    });
    const raw3fcSb = findMagNearFreq(ringIdeal.freqHz, ringIdeal.ringRawSpecMagV, 3500 * 3 + 140, 45);
    const post3fcSb = findMagNearFreq(ringIdeal.freqHz, ringIdeal.txOutputSpecMagV, 3500 * 3 + 140, 45);
    assert.ok(raw3fcSb > 0.12, `Expected 3fc switching sideband before BPF, got ${raw3fcSb}`);
    assert.ok(post3fcSb < raw3fcSb * 0.1, `BPF should strongly attenuate 3fc, got ${post3fcSb}`);
    assert.ok(ringIdeal.metrics.carrierSuppressionDbc > 40);

    const ringMismatch = evaluateDsbScLab({
      modulatorType: 'ring',
      carrierHz: 3500,
      messageFreqHz: 140,
      diodeMismatchPct: 18,
      transformerImbalancePct: 12,
      noiseRmsV: 0,
    });
    const leakFc = findMagNearFreq(ringMismatch.freqHz, ringMismatch.txOutputSpecMagV, 3500);
    assert.ok(leakFc > 0.12, `Expected carrier leak from diode/xf mismatch, got ${leakFc}`);
    assert.ok(ringMismatch.metrics.carrierSuppressionDbc < 22);
  });

  it('7-8. Sideband positioning tracks fm and multi-tone/triangle messages cleanly', () => {
    const tri = evaluateDsbScLab({
      sourceKind: 'triangle',
      messageFreqHz: 220,
      carrierHz: 4000,
      noiseRmsV: 0,
    });
    const usb = findMagNearFreq(tri.freqHz, tri.txOutputSpecMagV, 4220);
    const lsb = findMagNearFreq(tri.freqHz, tri.txOutputSpecMagV, 3780);
    const usb3rd = findMagNearFreq(tri.freqHz, tri.txOutputSpecMagV, 4660);
    assert.ok(usb > 0.4 && lsb > 0.4);
    assert.ok(usb3rd > 0.04, 'Triangle 3rd harmonic sideband should appear at fc + 3fm');
  });

  it('Demod 1-3. Ideal coherent detection, LO phase error cos(phi), 90 deg null, 180 deg inversion & Δf beating', () => {
    const base = {
      modulatorType: 'product' as const,
      demodMethod: 'coherent' as const,
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 3500,
      loAmpV: 2.0,
      attenuationDb: 0,
      noiseRmsV: 0,
      lpfCutoffHz: 600,
      lpfOrder: 4 as const,
      outputGain: 1.0,
    };

    const r0 = evaluateDsbScLab({ ...base, loPhaseErrorDeg: 0, loFreqOffsetHz: 0 });
    assert.ok(r0.metrics.gainExactNrmsePct < 8, `Exact gain error at 0 deg = ${r0.metrics.gainExactNrmsePct}%`);
    assert.ok(Math.abs(r0.metrics.recoveredGainRatio - 1.5) < 0.08);

    const r60 = evaluateDsbScLab({ ...base, loPhaseErrorDeg: 60, loFreqOffsetHz: 0 });
    assert.ok(
      Math.abs(r60.metrics.recoveredGainRatio / r0.metrics.recoveredGainRatio - 0.5) < 0.04,
      `Expected cos(60)=0.5 scale, got ${r60.metrics.recoveredGainRatio / r0.metrics.recoveredGainRatio}`,
    );

    const r90 = evaluateDsbScLab({ ...base, loPhaseErrorDeg: 90, loFreqOffsetHz: 0 });
    assert.ok(r90.metrics.recoveredGainRatio < 0.03, `Expected quadrature null at 90 deg, got ${r90.metrics.recoveredGainRatio}`);

    const r180 = evaluateDsbScLab({ ...base, loPhaseErrorDeg: 180, loFreqOffsetHz: 0 });
    // Exact polarity flip -> gainExactNrmsePct near 200%, dot product strongly negative
    let dot = 0;
    const mid = Math.floor(r180.sampleCount / 2);
    for (let i = mid; i < r180.sampleCount; i++) {
      dot += r180.activeRecoveredSamples[i] * r180.activeAlignedRefSamples[i];
    }
    assert.ok(dot < -50, '180 deg LO error should invert recovered waveform polarity');
    assert.ok(r180.metrics.gainExactNrmsePct > 180);

    const rDf = evaluateDsbScLab({ ...base, loPhaseErrorDeg: 0, loFreqOffsetHz: 15 });
    assert.equal(rDf.signFlipsPerSec, 30);
    assert.ok(rDf.metrics.gainNormalizedNrmsePct > 40, 'Frequency offset causes severe beating distortion');
  });

  it('Demod 4. Very low LPF cutoff attenuates high-frequency message & leaves noticeable NRMSE', () => {
    const tightLpf = evaluateDsbScLab({
      demodMethod: 'coherent',
      messageFreqHz: 320,
      lpfCutoffHz: 160,
      lpfOrder: 4,
      noiseRmsV: 0,
    });
    const wideLpf = evaluateDsbScLab({
      demodMethod: 'coherent',
      messageFreqHz: 320,
      lpfCutoffHz: 900,
      lpfOrder: 4,
      noiseRmsV: 0,
    });
    assert.ok(
      tightLpf.metrics.recoveredGainRatio < wideLpf.metrics.recoveredGainRatio * 0.45,
      'Low LPF cutoff should attenuate fm above cutoff',
    );
  });

  it('Demod 5-6. Squaring loop recovers 2fc carrier, enforces mean-square & mistuning check, and exhibits 180 deg ambiguity', () => {
    const sqGood = evaluateDsbScLab({
      demodMethod: 'squaring',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierHz: 3500,
      attenuationDb: 2,
      noiseRmsV: 0.02,
      divideByTwoPhaseInvert: false,
    });
    assert.equal(sqGood.squaringLoop.status, 'locked');
    assert.ok(sqGood.squaringLoop.tone2fcSnrDb > 10);
    assert.ok(sqGood.metrics.gainNormalizedNrmsePct < 10);

    const sqInv = evaluateDsbScLab({
      demodMethod: 'squaring',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierHz: 3500,
      attenuationDb: 2,
      noiseRmsV: 0.02,
      divideByTwoPhaseInvert: true,
    });
    assert.equal(sqInv.squaringLoop.phaseAmbiguity180, true);
    let corr = 0;
    const mid = Math.floor(sqInv.sampleCount / 2);
    for (let i = mid; i < sqInv.sampleCount; i++) {
      corr += sqGood.activeRecoveredSamples[i] * sqInv.activeRecoveredSamples[i];
    }
    assert.ok(corr < -100, '÷2 180 deg ambiguity should invert recovered message relative to 0 deg');

    // Mis-tuned 2fc BPF fails acquisition cleanly
    const sqMistuned = evaluateDsbScLab({
      demodMethod: 'squaring',
      sqBpfBandwidthHz: 300,
      sqBpfOffsetHz: 450,
    });
    assert.equal(sqMistuned.squaringLoop.status, 'failed');

    // Zero message fails 2fc generation cleanly
    const sqZeroMsg = evaluateDsbScLab({
      demodMethod: 'squaring',
      messageAmpV: 0.0,
    });
    assert.equal(sqZeroMsg.squaringLoop.status, 'failed');
  });

  it('Demod 7-9. Costas loop dynamically pulls in frequency & phase offsets, recovers from disturbances, and respects 180 deg equilibrium', () => {
    const costasLock = evaluateDsbScLab({
      ...DEFAULT_DSB_LAB_PARAMS,
      demodMethod: 'costas',
      costasInitFreqErrHz: 15,
      costasInitPhaseDeg: 48,
      costasLoopBwHz: 70,
      costasDampingZeta: 0.707,
      noiseRmsV: 0.01,
    });
    assert.ok(
      costasLock.costasLoop.lockStatus === 'locked-0' || costasLock.costasLoop.lockStatus === 'locked-180',
      `Expected Costas lock, got ${costasLock.costasLoop.lockLabel} (final phi=${costasLock.costasLoop.finalPhaseErrDeg.toFixed(1)} deg, df=${costasLock.costasLoop.finalFreqErrHz.toFixed(2)} Hz)`,
    );
    assert.ok(Math.abs(costasLock.costasLoop.finalFreqErrHz) < 2.5);
    assert.ok(costasLock.metrics.gainNormalizedNrmsePct < 20);

    // Large phase disturbance transient + recovery
    const costasDisturbed = evaluateDsbScLab({
      ...DEFAULT_DSB_LAB_PARAMS,
      demodMethod: 'costas',
      costasInitFreqErrHz: 5,
      costasInitPhaseDeg: 10,
      costasLoopBwHz: 55,
      costasDisturbPhaseDeg: 55,
      costasDisturbAtFrac: 0.35,
      noiseRmsV: 0.01,
    });
    const distIdx = Math.round(costasDisturbed.sampleCount * 0.35);
    let peakPostDistErr = 0;
    for (let i = distIdx; i < distIdx + 40; i++) {
      const a = Math.abs(costasDisturbed.costasLoop.phaseErrorDeg[i]);
      if (a > peakPostDistErr) peakPostDistErr = a;
    }
    assert.ok(peakPostDistErr > 35, `Expected disturbance phase jump >35 deg, got ${peakPostDistErr}`);
    assert.ok(
      costasDisturbed.costasLoop.lockStatus === 'locked-0' ||
        costasDisturbed.costasLoop.lockStatus === 'locked-180',
      `Loop should recover after phase hit, got ${costasDisturbed.costasLoop.lockLabel}`,
    );

    // Out-of-range frequency error unlocks
    const costasUnlocked = evaluateDsbScLab({
      ...DEFAULT_DSB_LAB_PARAMS,
      demodMethod: 'costas',
      costasInitFreqErrHz: 180,
      costasLoopBwHz: 25,
      costasVcoSensitivityHzPerV: 20,
    });
    assert.notEqual(costasUnlocked.costasLoop.lockStatus, 'locked-0');
  });

  it('Demod 10 & Part 16. Channel AWGN degrades SNR while pre-BPF rejects out-of-band interferer, and Envelope Detector fails on bipolar m(t)', () => {
    const clean = evaluateDsbScLab({
      noiseRmsV: 0.005,
      interfererAmpV: 0,
      rxBpfBandwidthHz: 1400,
    });
    const noisy = evaluateDsbScLab({
      noiseRmsV: 0.15,
      interfererAmpV: 1.5,
      interfererFreqHz: 5800,
      rxBpfCenterHz: 3500,
      rxBpfBandwidthHz: 1200,
    });
    assert.ok(clean.metrics.predetectionSnrDb > noisy.metrics.predetectionSnrDb + 12);
    // Out-of-band interferer at 5800 Hz should be heavily attenuated after BPF
    const preInt = findMagNearFreq(noisy.freqHz, noisy.channelPreBpfSpecMagV, 5800);
    const postInt = findMagNearFreq(noisy.freqHz, noisy.rxFilteredSpecMagV, 5800);
    assert.ok(preInt > 1.0 && postInt < preInt * 0.08, `Interferer pre=${preInt}, post=${postInt}`);

    // Envelope detector distortion must far exceed coherent detector error
    assert.ok(
      clean.envelopeFailure.envelopeNrmsePct > 65,
      `Envelope detector error expected high for bipolar DSB-SC, got ${clean.envelopeFailure.envelopeNrmsePct}%`,
    );
    assert.ok(clean.envelopeFailure.coherentNrmsePct < 8);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuarterWaveAntennaMeters,
  evaluateConventionalAmChain,
  evaluateDsbScChain,
  evaluateSsbChain,
  evaluateVsbChain,
  evaluateVsbFilterMagnitude,
  evaluateWhyModulate,
} from './amplitudeModulation';

describe('Amplitude modulation DSP engine', () => {
  it('computes quarter-wave antenna size and detects low-carrier spectral overlap', () => {
    const l100MHz = computeQuarterWaveAntennaMeters(100e6);
    assert.ok(Math.abs(l100MHz - 0.74948) < 0.002, `Expected ~0.75 m, got ${l100MHz}`);

    const overlap = evaluateWhyModulate({
      messageFreqHz: 500,
      carrierHz: 800,
      tuneCenterHz: 5200,
      tuneBandwidthHz: 1800,
    });
    assert.equal(overlap.hasLowCarrierOverlap, true);

    const clean = evaluateWhyModulate({
      messageFreqHz: 500,
      carrierHz: 3000,
      tuneCenterHz: 5200,
      tuneBandwidthHz: 1800,
    });
    assert.equal(clean.hasLowCarrierOverlap, false);
  });

  it('Conventional AM matches power, efficiency, trapezoid mu, and envelope recovery', () => {
    const res = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 4500,
      modulationIndex: 0.6,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
    });

    assert.equal(res.stages.length, 6);
    assert.ok(Math.abs(res.measuredMu - 0.6) < 0.03, `measuredMu=${res.measuredMu}`);
    // Pc = 2^2/2 = 2.0 W; Pt = 2*(1 + 0.36/2) = 2.36 W
    assert.ok(Math.abs(res.formulaTxPowerW - 2.36) < 0.02);
    assert.ok(Math.abs(res.totalTxPowerW - res.formulaTxPowerW) < 0.08);
    // eta = 0.36 / 2.36 = 15.25%
    assert.ok(Math.abs(res.efficiencyPct - res.formulaEfficiencyPct) < 1.2);
    assert.equal(res.rcStatus, 'optimal');
  });

  it('DSB-SC coherent output scales as cos(phaseError) and nulls at 90 degrees', () => {
    const zeroErr = evaluateDsbScChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4000,
      phaseErrorDeg: 0,
      freqOffsetHz: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(Math.abs(zeroErr.measuredAmpRatio - 1.0) < 0.05);

    const sixtyDeg = evaluateDsbScChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4000,
      phaseErrorDeg: 60,
      freqOffsetHz: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(Math.abs(sixtyDeg.measuredAmpRatio - 0.5) < 0.06);

    const ninetyDeg = evaluateDsbScChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4000,
      phaseErrorDeg: 90,
      freqOffsetHz: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(ninetyDeg.measuredAmpRatio < 0.05, `Expected near-zero at 90°, got ${ninetyDeg.measuredAmpRatio}`);
  });

  it('SSB Hilbert method suppresses unwanted sideband and halves bandwidth', () => {
    const res = evaluateSsbChain({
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

    assert.ok(res.unwantedSuppressionDb > 25, `Suppression=${res.unwantedSuppressionDb} dB`);
    assert.equal(res.transmissionBwHz, 250);
    assert.ok(Math.abs(res.totalTxPowerW - res.formulaTxPowerW) < 0.08);
  });

  it('VSB satisfies odd-symmetry condition when skew is zero and flags error when skewed', () => {
    const ideal = evaluateVsbChain({
      sourceKind: 'sinusoid',
      videoMode: true,
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4000,
      vestigeFrac: 0.2,
      symmetrySkew: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(ideal.symmetryMaxErrorPct < 0.5, `Expected <0.5% symmetry error, got ${ideal.symmetryMaxErrorPct}`);
    assert.equal(evaluateVsbFilterMagnitude(4000, 4000, 120, 600, 0), 0.5);
    assert.equal(evaluateVsbFilterMagnitude(3700, 4000, 120, 600, 0), 0);

    const skewed = evaluateVsbChain({
      sourceKind: 'sinusoid',
      videoMode: true,
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4000,
      vestigeFrac: 0.2,
      symmetrySkew: 0.45,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(skewed.symmetryMaxErrorPct > 20, `Expected large symmetry error when skewed, got ${skewed.symmetryMaxErrorPct}`);
  });

  it('Conventional AM Square-Law and Switching modulators compute ka, 8 stages, harmonics, and overlap warning', () => {
    const sqClean = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 3000,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.7,
      modulatorMethod: 'square-law',
      a1Coeff: 1.0,
      a2Coeff: 0.3,
    });
    assert.equal(sqClean.stages.length, 8);
    assert.ok(Math.abs(sqClean.effectiveKa - 0.6) < 1e-4, `ka=${sqClean.effectiveKa}`);
    assert.equal(sqClean.hasSpectralOverlap, false);

    // Check 2*fc harmonic exists in raw square-law spectrum
    let max2fcMag = 0;
    for (let k = 0; k < sqClean.nonlinearSpecFreqHz.length; k++) {
      if (Math.abs(sqClean.nonlinearSpecFreqHz[k] - 6000) <= 60) {
        if (sqClean.nonlinearSpecMagV[k] > max2fcMag) max2fcMag = sqClean.nonlinearSpecMagV[k];
      }
    }
    assert.ok(max2fcMag > 0.2, `Expected 2*fc harmonic peak in square-law spectrum, got ${max2fcMag}`);

    const sqOverlap = evaluateConventionalAmChain({
      sourceKind: 'triangle',
      messageFreqHz: 350, // W ~ 1225 Hz -> 3W ~ 3675 Hz
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 1800,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.7,
      modulatorMethod: 'square-law',
      a1Coeff: 1.0,
      a2Coeff: 0.25,
    });
    assert.equal(sqOverlap.hasSpectralOverlap, true);

    const sw = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 0.6,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.8,
      modulatorMethod: 'switching',
      diodeThresholdV: 0,
    });
    assert.equal(sw.stages.length, 8);
    assert.ok(Math.abs(sw.effectiveKa - 4 / (Math.PI * 2.0)) < 1e-4);
  });

  it('DSB-SC Balanced/Ring carrier leakage, Squaring 2fc line, beating flips, and 180 deg inversion work accurately', () => {
    const balClean = evaluateDsbScChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 3500,
      phaseErrorDeg: 0,
      freqOffsetHz: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
      modulatorType: 'balanced',
      balanceImbalancePct: 0,
    });
    const balLeak = evaluateDsbScChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 3500,
      phaseErrorDeg: 0,
      freqOffsetHz: 0,
      attenuationDb: 0,
      noiseRmsV: 0,
      modulatorType: 'balanced',
      balanceImbalancePct: 12,
    });
    assert.ok(balClean.carrierSuppressionDb > 45);
    assert.ok(balLeak.carrierSuppressionDb < balClean.carrierSuppressionDb - 15);

    const ringBeat = evaluateDsbScChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 3500,
      phaseErrorDeg: 0,
      freqOffsetHz: 10,
      attenuationDb: 0,
      noiseRmsV: 0,
      modulatorType: 'ring',
      squaringPhaseInvert: true,
    });
    assert.equal(ringBeat.signFlipsPerSec, 20);

    // Check regenerated 2*fc carrier peak in squarer spectrum
    let max2fcLine = 0;
    for (let k = 0; k < ringBeat.squarerSpecFreqHz.length; k++) {
      if (Math.abs(ringBeat.squarerSpecFreqHz[k] - 7000) <= 60) {
        if (ringBeat.squarerSpecMagV[k] > max2fcLine) max2fcLine = ringBeat.squarerSpecMagV[k];
      }
    }
    assert.ok(max2fcLine > 0.15, `Expected 2*fc carrier line in squarer spectrum, got ${max2fcLine}`);
  });

  it('SSB Phase-Shift degrades under quadrature error and LO phase rotates to Hilbert transform', () => {
    const quadErr = evaluateSsbChain({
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
      quadPhaseErrorDeg: 18,
      iqGainMismatchPct: 15,
    });
    assert.ok(quadErr.unwantedSuppressionDb < 22, `Expected degraded suppression, got ${quadErr.unwantedSuppressionDb}`);

    // LO phase rotation theta = 90 deg rotates cos -> Hilbert partner (-sin or +sin), preserving RMS without nulling!
    const lo90 = evaluateSsbChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 250,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 4000,
      method: 'hilbert',
      sideband: 'usb',
      filterOrder: 4,
      loFreqOffsetHz: 50,
      attenuationDb: 0,
      noiseRmsV: 0,
      loPhaseErrorDeg: 90,
    });
    let rxPeak = 0;
    for (let i = 300; i < 1500; i++) {
      const a = Math.abs(lo90.recoveredSamples[i]);
      if (a > rxPeak) rxPeak = a;
    }
    assert.ok(rxPeak > 0.7, `SSB should not null at 90° LO phase error, got peak=${rxPeak}`);
    assert.equal(lo90.harmonicRatioOrig, 3);
    assert.ok(Math.abs(lo90.harmonicRatioRx - 2950 / 950) < 0.02);
    assert.equal(lo90.carrierSamples.length, 2048);
    assert.equal(lo90.mixedPreLpfSamples.length, 2048);
  });

  it('Intermediate block outputs exist and transfer curves match nonlinear device physics', () => {
    const sq = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.65,
      attenuationDb: 2.0,
      noiseRmsV: 0.03,
      rcTimeMs: 0.85,
      modulatorMethod: 'square-law',
      a1Coeff: 1.0,
      a2Coeff: 0.32,
      a3Coeff: 0,
    });
    assert.equal(sq.carrierSamples.length, 4096);
    assert.ok(sq.nlTransferVi.length > 40);
    // For quadratic a2 > 0, vo(+v) > |vo(-v)|
    const lastIdx = sq.nlTransferVi.length - 1;
    assert.ok(sq.nlTransferVo[lastIdx] > Math.abs(sq.nlTransferVo[0]));

    const sw = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.65,
      attenuationDb: 2.0,
      noiseRmsV: 0.03,
      rcTimeMs: 0.85,
      modulatorMethod: 'switching',
      diodeThresholdV: 0.5,
    });
    // Diode stays zero for vi < Vgamma
    assert.equal(sw.nlTransferVo[0], 0);

    const vsb = evaluateVsbChain({
      sourceKind: 'pulse',
      videoMode: true,
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4800,
      vestigeFrac: 0.22,
      symmetrySkew: 0,
      attenuationDb: 2,
      noiseRmsV: 0.03,
    });
    assert.equal(vsb.carrierSamples.length, 2048);
    assert.equal(vsb.dsbPreFilterSamples.length, 2048);
    assert.equal(vsb.mixedPreLpfSamples.length, 2048);
  });
});


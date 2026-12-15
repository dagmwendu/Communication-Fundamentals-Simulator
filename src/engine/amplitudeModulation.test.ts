import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuarterWaveAntennaMeters,
  evaluateConventionalAmCarrierErrors,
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

  // --- Part 10: Comprehensive Conventional AM Audit Regression Tests ---

  it('1. Square-law ideal (a3 = 0): exact ka = 2*a2/a1, fc > 3W overlap guard, 2fc harmonic, clean recovery', () => {
    const ideal = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      modulatorMethod: 'square-law',
      a1Coeff: 1.2,
      a2Coeff: 0.36,
      a3Coeff: 0,
    });
    assert.equal(ideal.isCubicActive, false);
    assert.ok(Math.abs(ideal.effectiveKa - (2 * 0.36) / 1.2) < 1e-4);
    assert.equal(ideal.cubicCarrierShiftV, 0);
    assert.equal(ideal.cubicImd2fmAmpV, 0);
    assert.equal(ideal.cubicThirdHarmonicAmpV, 0);
    assert.equal(ideal.hasSpectralOverlap, false);
    assert.ok(ideal.outputSinadDb > 18, `Expected clean SINAD, got ${ideal.outputSinadDb}`);

    // Triangle with W = 3*fm = 900 Hz, fc = 2400 Hz < 3*W (2700 Hz) triggers overlap
    const overlap = evaluateConventionalAmChain({
      sourceKind: 'triangle',
      messageFreqHz: 300,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 2400,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      modulatorMethod: 'square-law',
      a1Coeff: 1.0,
      a2Coeff: 0.3,
      a3Coeff: 0,
    });
    assert.equal(overlap.messageBwHz, 900);
    assert.equal(overlap.hasSpectralOverlap, true);
  });

  it('2. Square-law nonideal cubic (a3 != 0): carrier gain shift, fc+-2fm IMD, 3fc harmonic, and 5W overlap check', () => {
    const a1 = 1.0;
    const a2 = 0.32;
    const a3 = 0.08;
    const ac = 1.8;
    const am = 0.8;
    const cubic = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 180,
      messageAmpV: am,
      carrierAmpV: ac,
      carrierHz: 3200,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      modulatorMethod: 'square-law',
      a1Coeff: a1,
      a2Coeff: a2,
      a3Coeff: a3,
    });
    assert.equal(cubic.isCubicActive, true);
    // (3/4)*a3*Ac*(Ac^2 + 2*P_m) = (3/4)*a3*Ac*(Ac^2 + Am^2) for sinusoid
    const expectedShift = (3 / 4) * a3 * ac * (ac * ac + am * am);
    assert.ok(
      Math.abs(cubic.cubicCarrierShiftV - expectedShift) < 1e-4,
      `shift=${cubic.cubicCarrierShiftV}, expected=${expectedShift}`,
    );
    assert.ok(cubic.cubicImd2fmAmpV > 0.02);
    assert.ok(cubic.cubicThirdHarmonicAmpV > 0.05);

    // Verify 3*fc line appears in nonlinear spectrum
    let max3fcMag = 0;
    for (let k = 0; k < cubic.nonlinearSpecFreqHz.length; k++) {
      if (Math.abs(cubic.nonlinearSpecFreqHz[k] - 9600) <= 60) {
        if (cubic.nonlinearSpecMagV[k] > max3fcMag) max3fcMag = cubic.nonlinearSpecMagV[k];
      }
    }
    assert.ok(max3fcMag > 0.05, `Expected 3fc peak in spectrum, got ${max3fcMag}`);

    // fc = 4.2*W (< 5W) should pass quadratic check but fail 5W cubic check
    const cubicOverlap = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 400,
      messageAmpV: 1.0,
      carrierAmpV: 1.6,
      carrierHz: 1680,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      modulatorMethod: 'square-law',
      a1Coeff: 1.0,
      a2Coeff: 0.3,
      a3Coeff: 0.05,
    });
    assert.equal(cubicOverlap.hasSpectralOverlap, true);
  });

  it('3. Switching modulator: Vg=0 half-wave Fourier coefficients vs Vg>0 duty cycle shrinkage & 2fc generation', () => {
    const swIdeal = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 0.8,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.8,
      modulatorMethod: 'switching',
      diodeThresholdV: 0,
    });
    assert.ok(Math.abs(swIdeal.switchingDutyCycle - 0.5) < 1e-4);
    assert.ok(Math.abs(swIdeal.switchingFourierCoeffs.a0 - 0.5) < 1e-4);
    assert.ok(Math.abs(swIdeal.switchingFourierCoeffs.a1 - 2 / Math.PI) < 1e-4);
    assert.ok(Math.abs(swIdeal.switchingFourierCoeffs.a2) < 1e-6);
    assert.ok(Math.abs(swIdeal.effectiveCarrierAmp - 1.0) < 1e-4);

    // At Vgamma=0, p(t)*Ac*cos creates even harmonics (2fc) while p(t)*m(t) creates sidebands at 3fc+-fm and 5fc+-fm
    let peak2fc = 0;
    let peak3fcSb = 0;
    let peak5fcSb = 0;
    for (let k = 0; k < swIdeal.nonlinearSpecFreqHz.length; k++) {
      const f = swIdeal.nonlinearSpecFreqHz[k];
      const mag = swIdeal.nonlinearSpecMagV[k];
      if (Math.abs(f - 7000) <= 60 && mag > peak2fc) peak2fc = mag;
      if ((Math.abs(f - 10350) <= 45 || Math.abs(f - 10650) <= 45) && mag > peak3fcSb) {
        peak3fcSb = mag;
      }
      if ((Math.abs(f - 17350) <= 45 || Math.abs(f - 17650) <= 45) && mag > peak5fcSb) {
        peak5fcSb = mag;
      }
    }
    assert.ok(
      peak2fc > 0.2 && peak3fcSb > 0.04 && peak5fcSb > 0.02,
      `peak2fc=${peak2fc}, peak3fcSb=${peak3fcSb}, peak5fcSb=${peak5fcSb}`,
    );

    // Nonzero diode threshold Vgamma = 0.6 V narrows duty cycle and introduces even harmonic a2 != 0
    const swThresh = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 0.8,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.8,
      modulatorMethod: 'switching',
      diodeThresholdV: 0.6,
    });
    assert.ok(swThresh.switchingDutyCycle < 0.42);
    assert.ok(Math.abs(swThresh.switchingFourierCoeffs.a2) > 0.08);
    assert.ok(swThresh.effectiveCarrierAmp < swIdeal.effectiveCarrierAmp);
  });

  it('4. Direct AM across mu = 0.25, 0.64, 1.0, 1.2: coherent mu, envelope clamping, over-modulation failure, monotonic eta', () => {
    const mus = [0.25, 0.64, 1.0, 1.2];
    const results = mus.map((mu) =>
      evaluateConventionalAmChain({
        sourceKind: 'sinusoid',
        messageFreqHz: 140,
        messageAmpV: 1.0,
        carrierAmpV: 1.8,
        carrierHz: 3500,
        modulationIndex: mu,
        attenuationDb: 0,
        noiseRmsV: 0,
        rcTimeMs: 0.85,
        modulatorMethod: 'direct',
      }),
    );

    for (let i = 0; i < mus.length; i++) {
      assert.ok(
        Math.abs(results[i].measuredMu - mus[i]) < 0.03,
        `mu=${mus[i]} -> measuredMu=${results[i].measuredMu}`,
      );
      if (i > 0) {
        assert.ok(results[i].formulaEfficiencyPct > results[i - 1].formulaEfficiencyPct);
      }
    }
    assert.ok(results[2].detectorDiagnostic !== 'over-modulated');
    // At mu=1.2, rectified envelope saturates at 1.0, coherent mu measures ~1.2, and SINAD drops sharply
    assert.ok(Math.abs(results[3].trapezoidEnvelopeMu - 1.0) < 0.04);
    assert.equal(results[3].detectorDiagnostic, 'over-modulated');
    assert.ok(
      results[3].outputSinadDb < results[1].outputSinadDb - 2.5,
      `Overmodulated SINAD (${results[3].outputSinadDb}) should drop below mu=0.64 (${results[1].outputSinadDb})`,
    );

    const overSevere = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 1.5,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      modulatorMethod: 'direct',
    });
    assert.ok(overSevere.outputSinadDb < 16);
  });

  it('5. Triangle, pulse, audio-chord, and real-time audio-file resampling preserve bandwidth and recover cleanly', () => {
    const tri = evaluateConventionalAmChain({
      sourceKind: 'triangle',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 4200,
      modulationIndex: 0.65,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.7,
    });
    assert.equal(tri.messageBwHz, 450);
    assert.equal(tri.transmissionBwHz, 900);
    assert.ok(tri.outputSinadDb > 14);

    const pulse = evaluateConventionalAmChain({
      sourceKind: 'pulse',
      messageFreqHz: 120,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 4200,
      modulationIndex: 0.65,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.7,
    });
    assert.equal(pulse.messageBwHz, 600);
    assert.equal(pulse.transmissionBwHz, 1200);

    // Real-time 44.1 kHz synthetic audio buffer (~0.2 s)
    const srcFs = 44100;
    const len = Math.floor(srcFs * 0.2);
    const audioBuf = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / srcFs;
      audioBuf[i] = 0.6 * Math.sin(2 * Math.PI * 220 * t) + 0.4 * Math.sin(2 * Math.PI * 550 * t);
    }
    const audioRes = evaluateConventionalAmChain({
      sourceKind: 'audio-file',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 4800,
      modulationIndex: 0.7,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.65,
      customAudioSamples: audioBuf,
      customAudioSampleRateHz: srcFs,
      audioBandwidthHz: 850,
    });
    assert.equal(audioRes.messageBwHz, 850);
    assert.equal(audioRes.transmissionBwHz, 1700);
    // Ensure real-time frequency is preserved (peak near 220 Hz, NOT warped ~80x higher)
    const msgSpec = audioRes.stages[0];
    let peakFreq = 0;
    let peakVal = -1;
    for (let k = 1; k < msgSpec.freqHz.length; k++) {
      if (msgSpec.magV[k] > peakVal) {
        peakVal = msgSpec.magV[k];
        peakFreq = msgSpec.freqHz[k];
      }
    }
    assert.ok(Math.abs(peakFreq - 220) < 40, `Expected real-time 220 Hz peak, got ${peakFreq} Hz`);
  });

  it('6. Envelope detector RC sweep: too-fast ripple, optimal tracking, and diagonal clipping extremes', () => {
    const base = {
      sourceKind: 'sinusoid' as const,
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.64,
      attenuationDb: 0,
      noiseRmsV: 0,
    };
    const tooFast = evaluateConventionalAmChain({ ...base, rcTimeMs: 0.15 });
    const optimal = evaluateConventionalAmChain({ ...base, rcTimeMs: 0.85 });
    const diagClip = evaluateConventionalAmChain({ ...base, rcTimeMs: 3.5 });

    assert.equal(tooFast.rcStatus, 'too-fast');
    assert.equal(optimal.rcStatus, 'optimal');
    assert.equal(diagClip.rcStatus, 'diagonal-clipping');
    assert.ok(optimal.outputSinadDb > tooFast.outputSinadDb + 2.5);
    assert.ok(optimal.outputSinadDb > diagClip.outputSinadDb + 4);
    assert.ok(optimal.detectorGainRatio > tooFast.detectorGainRatio + 0.15);
  });

  it('7. Channel AWGN sweep: outputSnrDb matches formula in linear regime and degrades sharply below threshold', () => {
    const clean = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.65,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
    });
    // Multi-seed ensemble average verifies linear-regime SNR formula match
    // (at fc=6000Hz, RC=0.5ms has 3dB cutoff 318Hz > 2*fm so RC droop <0.3dB; at fc=3500Hz, RC=0.85ms adds ~1.8dB RC roll-off at fm)
    let avgOut6k = 0;
    let avgForm6k = 0;
    const seeds = [101, 202, 303, 404, 505, 606, 707, 808];
    for (const s of seeds) {
      const r = evaluateConventionalAmChain({
        sourceKind: 'sinusoid',
        messageFreqHz: 140,
        messageAmpV: 1.0,
        carrierAmpV: 1.8,
        carrierHz: 6000,
        modulationIndex: 0.65,
        attenuationDb: 0,
        noiseRmsV: 0.08,
        rcTimeMs: 0.5,
        seed: s,
      });
      avgOut6k += r.outputSnrDb;
      avgForm6k += r.formulaOutputSnrDb;
    }
    avgOut6k /= seeds.length;
    avgForm6k /= seeds.length;
    const modNoise = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.65,
      attenuationDb: 0,
      noiseRmsV: 0.08,
      rcTimeMs: 0.85,
    });
    const heavyNoise = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.65,
      attenuationDb: 0,
      noiseRmsV: 3.5,
      rcTimeMs: 0.85,
    });

    assert.ok(clean.outputSnrDb > 60);
    assert.ok(
      Math.abs(avgOut6k - avgForm6k) < 1.0,
      `avgOut6k=${avgOut6k.toFixed(2)}, avgForm6k=${avgForm6k.toFixed(2)}`,
    );
    assert.ok(Math.abs(modNoise.outputSnrDb - modNoise.formulaOutputSnrDb) < 3.0);
    assert.ok(heavyNoise.preCnrDb < 10);
    assert.ok(heavyNoise.outputSnrDb < modNoise.outputSnrDb - 18);
  });

  it('8. Load resistance R scales Pc, PUSB, PLSB, and Pt by 1/R while preserving modulation efficiency', () => {
    const r1 = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0.6,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 1,
    });
    const r50 = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 2.0,
      carrierHz: 3500,
      modulationIndex: 0.6,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      loadResistanceOhm: 50,
    });

    assert.equal(r50.loadResistanceOhm, 50);
    assert.ok(Math.abs(r50.carrierPowerW * 50 - r1.carrierPowerW) < 1e-4);
    assert.ok(Math.abs(r50.usbPowerW * 50 - r1.usbPowerW) < 1e-4);
    assert.ok(Math.abs(r50.lsbPowerW * 50 - r1.lsbPowerW) < 1e-4);
    assert.ok(Math.abs(r50.totalTxPowerW * 50 - r1.totalTxPowerW) < 1e-4);
    assert.ok(Math.abs(r50.formulaEfficiencyPct - r1.formulaEfficiencyPct) < 1e-4);
  });

  it('9. Conventional AM exposes real BPF responses, DC-blocked stage, and coherent comparison output', () => {
    const sq = evaluateConventionalAmChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.64,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs: 0.85,
      modulatorMethod: 'square-law',
      a1Coeff: 1.0,
      a2Coeff: 0.32,
    });
    assert.equal(sq.txBpfMagResponse.length, sq.nonlinearSpecFreqHz.length);
    assert.equal(sq.rxBpfMagResponse.length, sq.nonlinearSpecFreqHz.length);
    assert.equal(sq.rectifiedSamples.length, 4096);
    assert.equal(sq.rcOutSamples.length, 4096);
    assert.equal(sq.dcBlockedSamples.length, 4096);
    assert.equal(sq.coherentRecoveredSamples.length, 4096);
    assert.ok(sq.coherentSinadDb > 25, `Expected clean coherent recovery, got ${sq.coherentSinadDb}`);

    // DC-blocking capacitor must remove the mean pedestal
    let meanDc = 0;
    const i0 = Math.floor(4096 * 0.2);
    const i1 = Math.floor(4096 * 0.85);
    for (let i = i0; i < i1; i++) meanDc += sq.dcBlockedSamples[i];
    meanDc /= i1 - i0;
    assert.ok(Math.abs(meanDc) < 0.02, `Expected near-zero DC after blocking cap, got ${meanDc}`);
  });

  it('10. Carrier phase & frequency offsets: envelope is phase-insensitive while coherent scales as cos(phi) and beats under df', () => {
    const phi60 = evaluateConventionalAmCarrierErrors({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.6,
      rcTimeMs: 0.85,
      phaseOffsetDeg: 60,
      freqOffsetHz: 0,
    });
    assert.ok(Math.abs(phi60.envPhaseAmpRatio - 1.0) < 0.04, `envPhase=${phi60.envPhaseAmpRatio}`);
    assert.ok(Math.abs(phi60.cohPhaseAmpRatio - 0.5) < 0.05, `cohPhase=${phi60.cohPhaseAmpRatio}`);

    const phi90 = evaluateConventionalAmCarrierErrors({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.6,
      rcTimeMs: 0.85,
      phaseOffsetDeg: 90,
      freqOffsetHz: 0,
    });
    assert.ok(Math.abs(phi90.envPhaseAmpRatio - 1.0) < 0.04);
    assert.ok(Math.abs(phi90.cohPhaseAmpRatio) < 0.06, `Expected coherent null at 90 deg, got ${phi90.cohPhaseAmpRatio}`);

    const phi180 = evaluateConventionalAmCarrierErrors({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.6,
      rcTimeMs: 0.85,
      phaseOffsetDeg: 180,
      freqOffsetHz: 0,
    });
    assert.ok(Math.abs(phi180.cohPhaseAmpRatio + 1.0) < 0.05, `Expected coherent inversion at 180 deg, got ${phi180.cohPhaseAmpRatio}`);

    // Small df inside Rx BPF: envelope still recovers, coherent distorts via cos(2*pi*df*t)
    const dfInBand = evaluateConventionalAmCarrierErrors({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.6,
      rcTimeMs: 0.85,
      phaseOffsetDeg: 0,
      freqOffsetHz: 60,
    });
    assert.ok(dfInBand.passbandRetentionPct > 85, `retention=${dfInBand.passbandRetentionPct}`);
    // At Δf = +60 Hz, the carrier stays centered inside the ±175 Hz Rx BPF, while USB moves to fc+200 Hz (~−3 dB skirt)
    assert.ok(dfInBand.envFreqAmpRatio > 0.75, `Expected strong envelope recovery inside Rx BPF, got ${dfInBand.envFreqAmpRatio}`);
    assert.ok(Math.abs(dfInBand.cohFreqCorr) < 0.65, `Expected coherent beating degradation, got r=${dfInBand.cohFreqCorr}`);

    // Large df outside Rx BPF: strong passband attenuation
    const dfOutBand = evaluateConventionalAmCarrierErrors({
      sourceKind: 'sinusoid',
      messageFreqHz: 140,
      messageAmpV: 1.0,
      carrierAmpV: 1.8,
      carrierHz: 3500,
      modulationIndex: 0.6,
      rcTimeMs: 0.85,
      phaseOffsetDeg: 0,
      freqOffsetHz: 950,
    });
    assert.ok(dfOutBand.passbandRetentionPct < 15, `Expected heavy attenuation out-of-band, got ${dfOutBand.passbandRetentionPct}%`);
  });
});



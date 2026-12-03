import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  besselJn,
  evaluateFmDemodulationChain,
  evaluateFmGenerationChain,
  evaluateFmSpectrumChain,
  evaluatePmFmChain,
} from './angleModulation';

describe('Angle modulation DSP engine', () => {
  it('Bessel J_n(beta) satisfies unit power sum and carrier null at beta = 2.4048', () => {
    assert.ok(Math.abs(besselJn(0, 0) - 1) < 1e-9);
    assert.ok(Math.abs(besselJn(1, 0)) < 1e-9);

    const j0AtNull = Math.abs(besselJn(0, 2.4048255577));
    assert.ok(j0AtNull < 1e-4, `Expected J0(2.4048) near zero, got ${j0AtNull}`);

    let powSum = besselJn(0, 3.5) ** 2;
    for (let n = 1; n <= 14; n++) {
      powSum += 2 * besselJn(n, 3.5) ** 2;
    }
    assert.ok(Math.abs(powSum - 1) < 1e-5, `Expected Parseval Bessel power sum = 1, got ${powSum}`);
  });

  it('PM and FM maintain constant envelope, equivalence FM(m)=PM(int m), and nonlinearity', () => {
    const res = evaluatePmFmChain({
      sourceKind: 'sinusoid',
      activeMode: 'fm',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4500,
      kfHzPerV: 500,
      kpRadPerV: 2.0,
      attenuationDb: 0,
      noiseRmsV: 0,
    });

    assert.equal(res.stages.length, 5);
    assert.ok(res.envelopeRipplePct < 3.5, `Expected constant envelope ripple < 3.5%, got ${res.envelopeRipplePct}`);
    assert.ok(res.fmOfMsgVsPmOfIntErrorPct < 1.0, `FM(m) vs PM(int m) err=${res.fmOfMsgVsPmOfIntErrorPct}%`);
    assert.ok(Math.abs(res.measuredPeakDevHz - res.formulaPeakDevHz) < 35);
    // Sum of two modulated waves does not have constant envelope Ac
    let minSumEnv = Infinity;
    for (let i = 0; i < res.sumOfWavesEnvelope.length; i++) {
      if (res.sumOfWavesEnvelope[i] < minSumEnv) minSumEnv = res.sumOfWavesEnvelope[i];
    }
    assert.ok(minSumEnv < 1.2, `Expected beating dip in sum of modulated waves, min=${minSumEnv}`);
  });

  it('FM spectrum matches Bessel line heights, Carson bandwidth, and carrier null near beta = 2.4', () => {
    const res = evaluateFmSpectrumChain({
      sourceKind: 'sinusoid',
      messageFreqHz: 250,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4500,
      beta: 2.4,
      attenuationDb: 0,
      noiseRmsV: 0,
    });

    assert.equal(res.isAtCarrierNull, true);
    assert.equal(res.carsonBwHz, 2 * (2.4 * 250 + 250));
    assert.ok(res.measured99BwHz >= res.measured98BwHz);
    // J1(2.4) ~ 0.5202 -> line amplitude ~ 1.5 * 0.5202 = 0.78 V
    const j1Idx = res.besselOrders.indexOf(1);
    assert.ok(
      Math.abs(res.besselMeasuredMagV[j1Idx] - res.besselTheoryMagV[j1Idx]) < 0.08,
      `Measured J1=${res.besselMeasuredMagV[j1Idx]} vs theory=${res.besselTheoryMagV[j1Idx]}`,
    );
  });

  it('Armstrong FM generator scales deviation by N1 * N2 and AFC loop stabilizes carrier drift', () => {
    const res = evaluateFmGenerationChain({
      sourceKind: 'sinusoid',
      generatorPath: 'armstrong',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      nbfmCarrierHz: 350,
      nbfmDevHz: 45,
      multN1: 3,
      multN2: 3,
      mixerLoHz: 1600,
      vcoNonlinPct: 0,
      vcoDriftHz: 200,
      attenuationDb: 0,
      noiseRmsV: 0,
    });

    assert.equal(res.totalMultFactor, 9);
    assert.equal(res.formulaOutputDevHz, 405);
    assert.ok(Math.abs(res.outputDevHz - 405) < 40, `Expected ~405 Hz dev, got ${res.outputDevHz}`);
    assert.ok(Math.abs(res.afcStabilizedDriftHz[res.afcStabilizedDriftHz.length - 1]) < 10);
  });

  it('FM demodulators recover baseband signal and hard limiter flattens amplitude noise', () => {
    const res = evaluateFmDemodulationChain({
      sourceKind: 'sinusoid',
      activeMethod: 'discriminator',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4500,
      peakDevHz: 480,
      pllBandwidthHz: 600,
      attenuationDb: 2,
      noiseRmsV: 0.06,
    });

    assert.equal(res.stages.length, 6);
    assert.ok(res.discriminatorErrorPct < 20, `Discriminator error=${res.discriminatorErrorPct}%`);
    assert.ok(res.pllErrorPct < 25, `PLL error=${res.pllErrorPct}%`);
    assert.ok(res.slopeErrorPct < 45, `Slope error=${res.slopeErrorPct}%`);
    assert.ok(Math.abs(res.pllPhaseErrDeg[res.pllPhaseErrDeg.length - 1]) < 20);
  });

  it('Narrowband beta ripple grows with beta, VCO loop BW above fm attenuates m(t), and Hard Limiter suppresses AM interference', () => {
    const nbClean = evaluateFmGenerationChain({
      sourceKind: 'sinusoid',
      generatorPath: 'narrowband',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      nbfmCarrierHz: 350,
      nbfmDevHz: 45,
      multN1: 3,
      multN2: 3,
      mixerLoHz: 1600,
      vcoNonlinPct: 0,
      vcoDriftHz: 0,
      nbBeta: 0.15,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    const nbDistorted = evaluateFmGenerationChain({
      sourceKind: 'sinusoid',
      generatorPath: 'narrowband',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      nbfmCarrierHz: 350,
      nbfmDevHz: 45,
      multN1: 3,
      multN2: 3,
      mixerLoHz: 1600,
      vcoNonlinPct: 0,
      vcoDriftHz: 0,
      nbBeta: 1.1,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(nbDistorted.nbEnvelopeRipplePct > nbClean.nbEnvelopeRipplePct * 4);

    const vcoSlow = evaluateFmGenerationChain({
      sourceKind: 'sinusoid',
      generatorPath: 'vco',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      nbfmCarrierHz: 350,
      nbfmDevHz: 45,
      multN1: 3,
      multN2: 3,
      mixerLoHz: 1600,
      vcoNonlinPct: 0,
      vcoDriftHz: 200,
      loopBwHz: 20,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    const vcoFast = evaluateFmGenerationChain({
      sourceKind: 'sinusoid',
      generatorPath: 'vco',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      nbfmCarrierHz: 350,
      nbfmDevHz: 45,
      multN1: 3,
      multN2: 3,
      mixerLoHz: 1600,
      vcoNonlinPct: 0,
      vcoDriftHz: 200,
      loopBwHz: 280,
      attenuationDb: 0,
      noiseRmsV: 0,
    });
    assert.ok(vcoFast.vcoLoopAttenDb > vcoSlow.vcoLoopAttenDb + 2.5);

    const withLim = evaluateFmDemodulationChain({
      sourceKind: 'sinusoid',
      activeMethod: 'discriminator',
      limiterEnabled: true,
      amFadingPct: 45,
      messageFreqHz: 160,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4500,
      peakDevHz: 480,
      pllBandwidthHz: 600,
      attenuationDb: 2,
      noiseRmsV: 0.02,
    });
    const withoutLim = evaluateFmDemodulationChain({
      sourceKind: 'sinusoid',
      activeMethod: 'discriminator',
      limiterEnabled: false,
      amFadingPct: 45,
      messageFreqHz: 160,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      carrierHz: 4500,
      peakDevHz: 480,
      pllBandwidthHz: 600,
      attenuationDb: 2,
      noiseRmsV: 0.02,
    });
    assert.ok(
      withoutLim.discriminatorErrorPct > withLim.discriminatorErrorPct + 12,
      `Expected AM leakage without limiter: with=${withLim.discriminatorErrorPct}%, without=${withoutLim.discriminatorErrorPct}%`,
    );
  });
});

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  evaluateAmFamilyNoise,
  evaluateFmNoise,
  evaluateLinkBudget,
  evaluatePreDeEmphasis,
  evaluateSchemeComparison,
  evaluateThermalNoiseFigure,
} from './noiseAndLink';

describe('Noise and Link DSP engine', () => {
  it('link budget computes exact +6.02 dB per distance doubling and received power balance', () => {
    const r1 = evaluateLinkBudget({
      txPowerDbm: 20,
      txGainDbi: 6,
      rxGainDbi: 3,
      distanceKm: 5,
      carrierFreqMhz: 100,
      txCableLengthM: 10,
      rxCableLengthM: 10,
      cableLossDbPerM: 0.1,
      miscLossDb: 2,
      bandwidthKhz: 200,
      rxNoiseFigureDb: 4,
    });
    const r2 = evaluateLinkBudget({
      txPowerDbm: 20,
      txGainDbi: 6,
      rxGainDbi: 3,
      distanceKm: 10,
      carrierFreqMhz: 100,
      txCableLengthM: 10,
      rxCableLengthM: 10,
      cableLossDbPerM: 0.1,
      miscLossDb: 2,
      bandwidthKhz: 200,
      rxNoiseFigureDb: 4,
    });

    assert.ok(Math.abs(r1.doubleDistanceStepDb - 6.0206) < 0.01);
    assert.ok(Math.abs((r2.fsplDb - r1.fsplDb) - 6.0206) < 0.01);
    const expectedPrx = 20 + 6 + 3 - r1.fsplDb - 1.0 - 1.0 - 2.0;
    assert.ok(Math.abs(r1.rxPowerDbm - expectedPrx) < 1e-6);
    assert.ok(Math.abs((r1.rxPowerDbm - r2.rxPowerDbm) - 6.0206) < 0.01);
  });

  it('thermal noise kTB and Friis cascade reveal LNA-first advantage and dominant noise stage', () => {
    const goodOrder = evaluateThermalNoiseFigure({
      bandwidthHz: 200000,
      temperatureK: 290,
      requiredSnrDb: 10,
      stages: [
        { id: 'lna', name: 'LNA', gainDb: 18, nfDb: 1.5 },
        { id: 'filter', name: 'RF Filter', gainDb: -2.5, nfDb: 2.5 },
        { id: 'mixer', name: 'Mixer', gainDb: -6, nfDb: 7.0 },
        { id: 'if-amp', name: 'IF Amp', gainDb: 24, nfDb: 4.5 },
      ],
    });

    // At 290 K, kTB in 200 kHz = -174 + 53.01 = -120.99 dBm
    assert.ok(Math.abs(goodOrder.thermalNoiseDbm - (-120.97)) < 0.25);
    assert.equal(goodOrder.dominantStageId, 'lna');

    // Dragging lossy mixer & filter ahead of LNA raises NF dramatically and shifts dominant stage
    const badOrder = evaluateThermalNoiseFigure({
      bandwidthHz: 200000,
      temperatureK: 290,
      requiredSnrDb: 10,
      stages: [
        { id: 'mixer', name: 'Mixer', gainDb: -6, nfDb: 7.0 },
        { id: 'filter', name: 'RF Filter', gainDb: -2.5, nfDb: 2.5 },
        { id: 'lna', name: 'LNA', gainDb: 18, nfDb: 1.5 },
        { id: 'if-amp', name: 'IF Amp', gainDb: 24, nfDb: 4.5 },
      ],
    });

    assert.ok(badOrder.totalNoiseFigureDb > goodOrder.totalNoiseFigureDb + 7);
    assert.ok(badOrder.sensitivityDbm > goodOrder.sensitivityDbm + 7);
    assert.notEqual(badOrder.dominantStageId, 'lna');
  });

  it('AM/DSB-SC/SSB simulations match theoretical figures of merit and exhibit AM envelope threshold', () => {
    const highSnr = evaluateAmFamilyNoise({
      sourceKind: 'sinusoid',
      activeScheme: 'am',
      messageFreqHz: 200,
      amModIndexMu: 0.7,
      inputSnrDb: 26,
    });

    const expectedAmFoM = (0.7 * 0.7) / (2 + 0.7 * 0.7);
    assert.ok(Math.abs(highSnr.amFoM - expectedAmFoM) < 0.01);
    assert.ok(Math.abs(highSnr.dsbMeasuredSnrDb - 26) < 1.5);
    assert.ok(Math.abs(highSnr.ssbMeasuredSnrDb - 26) < 1.5);
    assert.ok(Math.abs(highSnr.amMeasuredSnrDb - highSnr.amTheorySnrDb) < 1.8);

    const lowSnr = evaluateAmFamilyNoise({
      sourceKind: 'sinusoid',
      activeScheme: 'am',
      messageFreqHz: 200,
      amModIndexMu: 0.7,
      inputSnrDb: 2,
    });
    assert.ok(lowSnr.isBelowAmThreshold);
    assert.ok(lowSnr.amMeasuredSnrDb < lowSnr.amTheorySnrDb - 2.0);

    // LO phase error phi = 45 deg drops coherent DSB-SC SNR by ~3 dB (cos^2(45°) = 0.5)
    const phaseErr = evaluateAmFamilyNoise({
      sourceKind: 'sinusoid',
      activeScheme: 'dsb',
      messageFreqHz: 200,
      amModIndexMu: 0.7,
      inputSnrDb: 26,
      loPhaseErrorDeg: 45,
    });
    assert.ok(Math.abs(phaseErr.dsbMeasuredSnrDb - 23.0) < 1.5);
    assert.ok(phaseErr.chain.detectorPreLpf.length === 1024);

    // Widening IF BPF by 2x reduces pre-detection SNR by ~3 dB
    const wideIf = evaluateAmFamilyNoise({
      sourceKind: 'sinusoid',
      activeScheme: 'am',
      messageFreqHz: 200,
      amModIndexMu: 0.7,
      inputSnrDb: 26,
      ifBwMultiplier: 2.0,
    });
    assert.ok(wideIf.ifPreMeasuredSnrDb < highSnr.ifPreMeasuredSnrDb - 2.2);

    // Equal-PT gives SSB +3 dB higher IF pre-SNR than DSB-SC; Equal-Ac matches Comparison slide table
    const dsbEqPt = evaluateAmFamilyNoise({
      sourceKind: 'sinusoid',
      activeScheme: 'dsb',
      messageFreqHz: 200,
      amModIndexMu: 0.7,
      inputSnrDb: 24,
      powerMode: 'equal-pt',
    });
    const ssbEqPt = evaluateAmFamilyNoise({
      sourceKind: 'sinusoid',
      activeScheme: 'ssb',
      messageFreqHz: 200,
      amModIndexMu: 0.7,
      inputSnrDb: 24,
      powerMode: 'equal-pt',
    });
    assert.ok(ssbEqPt.ifPreMeasuredSnrDb > dsbEqPt.ifPreMeasuredSnrDb + 2.0);

    const eqAc = evaluateAmFamilyNoise({
      sourceKind: 'sinusoid',
      activeScheme: 'ssb',
      messageFreqHz: 200,
      amModIndexMu: 0.7,
      inputSnrDb: 24,
      powerMode: 'equal-ac',
    });
    assert.ok(Math.abs(eqAc.ssbTheorySnrDb - 21.0) < 0.1);
  });

  it('FM noise produces parabolic spectrum, PM produces flat spectrum, Ac/limiter/zero-crossings behave accurately', () => {
    const fmRes = evaluateFmNoise({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      peakDevHz: 1000, // beta = 5
      gammaDb: 26,
    });

    assert.ok(Math.abs(fmRes.beta - 5) < 1e-6);
    const expectedGainDb = 10 * Math.log10((3 * 25) / 2); // 15.74 dB
    assert.ok(Math.abs(fmRes.theorySnrGainDb - expectedGainDb) < 0.05);
    assert.ok(Math.abs(fmRes.measuredOutputSnrDb - fmRes.theoryOutputSnrDb) < 3.0);

    // Check FM measured output noise spectrum increases parabolically from low band to upper band
    let lowSum = 0;
    let highSum = 0;
    const w = fmRes.basebandBwHz;
    for (let i = 0; i < fmRes.noiseSpecFreqHz.length; i++) {
      const f = fmRes.noiseSpecFreqHz[i];
      if (f >= w * 0.2 && f <= w * 0.45) lowSum += fmRes.measuredNoiseSpecMagV[i];
      if (f >= w * 0.65 && f <= w * 0.95) highSum += fmRes.measuredNoiseSpecMagV[i];
    }
    const fmSlopeRatio = highSum / Math.max(1e-12, lowSum);
    assert.ok(fmSlopeRatio > 2.2);
    assert.ok(fmRes.measuredThresholdKneeGammaDb > 2 && fmRes.measuredThresholdKneeGammaDb < 30);

    // Check PM mode produces much flatter baseband noise PSD (not steep rising f^2 parabola)
    const pmRes = evaluateFmNoise({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      peakDevHz: 400, // beta_p = 2 rad
      gammaDb: 26,
      angleMode: 'pm',
    });
    let pmLow = 0;
    let pmHigh = 0;
    for (let i = 0; i < pmRes.noiseSpecFreqHz.length; i++) {
      const f = pmRes.noiseSpecFreqHz[i];
      if (f >= w * 0.2 && f <= w * 0.45) pmLow += pmRes.measuredNoiseSpecMagV[i];
      if (f >= w * 0.65 && f <= w * 0.95) pmHigh += pmRes.measuredNoiseSpecMagV[i];
    }
    const pmSlopeRatio = pmHigh / Math.max(1e-12, pmLow);
    assert.ok(pmSlopeRatio < fmSlopeRatio * 0.65);

    // Higher carrier amplitude Ac improves SNR by ~6 dB when doubled (Ac=2.0 vs 1.0)
    const lowAc = evaluateFmNoise({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      peakDevHz: 1000,
      gammaDb: 22,
      carrierAmpV: 1.0,
    });
    const highAc = evaluateFmNoise({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      peakDevHz: 1000,
      gammaDb: 22,
      carrierAmpV: 2.0,
    });
    assert.ok(highAc.measuredOutputSnrDb > lowAc.measuredOutputSnrDb + 4.5);

    // Limiter OFF leaks AM interference into FM output, while Limiter ON suppresses it
    const limOn = evaluateFmNoise({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      peakDevHz: 1000,
      gammaDb: 28,
      limiterEnabled: true,
      amInterferencePct: 35,
    });
    const limOff = evaluateFmNoise({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      peakDevHz: 1000,
      gammaDb: 28,
      limiterEnabled: false,
      amInterferencePct: 35,
    });
    assert.ok(limOn.measuredOutputSnrDb > limOff.measuredOutputSnrDb + 10);

    // Zero-crossing jitter is much smaller at high SNR (28 dB) than low SNR (2 dB)
    const noisyCross = evaluateFmNoise({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      peakDevHz: 1000,
      gammaDb: 2,
    });
    assert.ok(noisyCross.zeroCrossings.jitterRmsUs > fmRes.zeroCrossings.jitterRmsUs * 2.0);
    assert.ok(fmRes.chain.limiterZonalBpfOut.length === 2048);

    // Slide 59 check: D = 2.0 point exists on FoM axis with F_theory = 6.0 for tone FM and baseband ref = 1
    const d2Idx = fmRes.fomVsDAxis.indexOf(2);
    assert.ok(d2Idx >= 0);
    assert.ok(Math.abs(fmRes.fomVsDTheory[d2Idx] - 6.0) < 1e-6);
    assert.equal(fmRes.fomBasebandRef[d2Idx], 1.0);
  });

  it('Pre-emphasis / de-emphasis 75us beats 50us in noise suppression and shrinks required Carson BW', () => {
    const r50 = evaluatePreDeEmphasis({
      tauUs: 50,
      audioBwKhz: 15,
      requiredOutputSnrDb: 55,
      inputSnrDb: 30,
      fmToneHz: 6000,
    });
    const r75 = evaluatePreDeEmphasis({
      tauUs: 75,
      audioBwKhz: 15,
      requiredOutputSnrDb: 55,
      inputSnrDb: 30,
      fmToneHz: 6000,
    });

    assert.ok(r50.deEmphasisGainFormulaDb > 9 && r50.deEmphasisGainFormulaDb < 11.5);
    assert.ok(r75.deEmphasisGainFormulaDb > 12 && r75.deEmphasisGainFormulaDb < 14.5);
    assert.ok(r75.deEmphasisGainFormulaDb > r50.deEmphasisGainFormulaDb);
    assert.ok(Math.abs(r75.deEmphasisGainMeasuredDb - r75.deEmphasisGainFormulaDb) < 0.8);
    assert.ok(r75.carsonBwWithPeKhz < r75.carsonBwNoPeKhz);

    // 4-stage time-domain PE/DE chain proves f^2 noise reduction & symmetric two-sided filters
    assert.equal(r75.chain.audioOriginal.length, 2048);
    assert.ok(r75.chain.measuredSnrWithPeDb > r75.chain.measuredSnrNoPeDb + 5.0);
    const zeroIdx = r75.twoSidedFreqKhz.indexOf(0);
    assert.ok(zeroIdx >= 0);
    assert.ok(Math.abs(r75.twoSidedHpreLinear[zeroIdx] - 1.0) < 0.01);
    assert.ok(Math.abs(r75.twoSidedHdeSqLinear[zeroIdx] - 1.0) < 0.01);
  });

  it('Comparing schemes fills measured metrics for AM, DSB-SC, SSB, VSB, and FM', () => {
    const cmp = evaluateSchemeComparison({
      amModIndexMu: 0.8,
      fmBeta: 5.0,
      messageBwHz: 5000,
      inputSnrDb: 24,
      useCase: 'broadcast-music',
    });

    assert.equal(cmp.schemes.length, 5);
    assert.equal(cmp.recommendedSchemeId, 'FM');
    const ssb = cmp.schemes.find((s) => s.id === 'SSB')!;
    const fm = cmp.schemes.find((s) => s.id === 'FM')!;
    const am = cmp.schemes.find((s) => s.id === 'AM')!;
    assert.ok(ssb.bandwidthKhz < am.bandwidthKhz);
    assert.ok(fm.bandwidthKhz > am.bandwidthKhz);
    assert.ok(fm.snrGainDb > am.snrGainDb + 12);
  });
});

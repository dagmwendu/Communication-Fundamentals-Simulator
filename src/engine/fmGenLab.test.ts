import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateArmstrongLab,
  evaluateDirectPmLab,
  evaluateDirectVcoLab,
  evaluateDirectVsIndirectComparison,
  evaluateNarrowbandAngleLab,
  evaluatePllDirectFmLab,
  solveArmstrongTargets,
} from './fmGenLab';

describe('FM/PM Generation Laboratory DSP Engine (fmGenLab)', () => {
  it('Test A: Direct Wideband VCO tracks fi(t)=fc+kf*m(t), Δf=kf*Am, and clips honestly at limits', () => {
    const clean = evaluateDirectVcoLab({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierHz: 4500,
      carrierAmpV: 1.5,
      kfHzPerV: 450,
      vcoTuneOffsetV: 0,
      vcoMaxDevLimitHz: 1000,
      paGain: 1.5,
    });

    assert.equal(clean.isClipped, false);
    assert.ok(Math.abs(clean.idealDeltaFHz - 450) < 1e-6);
    assert.ok(Math.abs(clean.actualDeltaFHz - 450) < 10, `actualDeltaF=${clean.actualDeltaFHz}`);
    assert.ok(Math.abs(clean.beta - 3.0) < 0.08, `beta=${clean.beta}`);
    assert.ok(Math.abs(clean.paPowerW - clean.vcoPowerW * 2.25) < 0.05);

    const clipped = evaluateDirectVcoLab({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 1.2,
      carrierHz: 4500,
      carrierAmpV: 1.5,
      kfHzPerV: 900,
      vcoTuneOffsetV: 0.2,
      vcoMaxDevLimitHz: 600,
      paGain: 1.0,
    });

    assert.equal(clipped.isClipped, true);
    assert.ok(clipped.clippedSamplesPct > 15);
    assert.ok(clipped.actualDeltaFHz <= 600.01);
    assert.ok(clipped.idealDeltaFHz > 1000);
  });

  it('Test B: Direct PM phase shifter sets φ(t)=kp*m(t) and fi(t)=fc+(kp/2π)dm/dt', () => {
    const res = evaluateDirectPmLab({
      sourceKind: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.0,
      carrierHz: 4000,
      carrierAmpV: 1.5,
      kpRadPerV: 2.5,
    });

    assert.ok(Math.abs(res.peakPhaseDevRad - 2.5) < 1e-6);
    assert.ok(Math.abs(res.equivalentDeltaFHz - 2.5 * 200) < 1e-6);
    // At t = 0, sin(ωt)=0 so d(sin ωt)/dt is maximum positive -> pmInstFreqHz[1] > carrierHz
    assert.ok(
      res.pmInstFreqHz[2] > 4000 + 400,
      `Expected peak PM freq near 4500 Hz at zero crossing, got ${res.pmInstFreqHz[2]}`,
    );
    // And peak PM inst freq matches fmEq peak
    let maxPmDev = 0;
    for (let i = 4; i < res.pmInstFreqHz.length - 4; i++) {
      const d = Math.abs(res.pmInstFreqHz[i] - 4000);
      if (d > maxPmDev) maxPmDev = d;
    }
    assert.ok(Math.abs(maxPmDev - 500) < 25, `maxPmDev=${maxPmDev}`);
  });

  it('Test C: Closed-loop PLL around VCO corrects drift, cancels modulation if BW too wide, and detects unlock', () => {
    const locked = evaluatePllDirectFmLab({
      sourceKind: 'sinusoid',
      messageFreqHz: 180,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      fRefHz: 500,
      divN: 9,
      vcoFreeOffsetHz: 220,
      disturbanceStepHz: 0,
      kfHzPerV: 300,
      loopBwHz: 25,
      loopDamping: 0.85,
      loopGainScale: 1.0,
    });

    assert.equal(locked.targetCenterHz, 4500);
    assert.equal(locked.lockState, 'locked', `Expected locked, got ${locked.lockState} (err=${locked.finalFreqErrorHz} Hz)`);
    assert.ok(Math.abs(locked.finalFreqErrorHz) < 12, `finalErr=${locked.finalFreqErrorHz}`);
    assert.ok(locked.modCancellationPct < 15, `modCancel=${locked.modCancellationPct}%`);

    const wideBw = evaluatePllDirectFmLab({
      sourceKind: 'sinusoid',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      fRefHz: 500,
      divN: 9,
      vcoFreeOffsetHz: 100,
      disturbanceStepHz: 0,
      kfHzPerV: 300,
      loopBwHz: 240,
      loopDamping: 0.85,
      loopGainScale: 1.0,
    });
    assert.equal(wideBw.isModulationCancelled, true);
    assert.ok(wideBw.modCancellationPct > 25, `Expected wide loop BW to cancel m(t), got ${wideBw.modCancellationPct}%`);

    const openLoop = evaluatePllDirectFmLab({
      sourceKind: 'sinusoid',
      messageFreqHz: 180,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      fRefHz: 500,
      divN: 9,
      vcoFreeOffsetHz: 280,
      disturbanceStepHz: 0,
      kfHzPerV: 300,
      loopBwHz: 25,
      loopDamping: 0.85,
      loopGainScale: 0,
    });
    assert.equal(openLoop.lockState, 'unlocked');
  });

  it('Test D: Narrowband quadrature modulator validates small-angle bound and envelope ripple', () => {
    const validNb = evaluateNarrowbandAngleLab({
      sourceKind: 'sinusoid',
      angleMode: 'fm',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierHz: 3000,
      carrierAmpV: 1.5,
      beta1: 0.2,
    });
    assert.equal(validNb.isSmallAngleValid, true);
    assert.ok(validNb.envelopeRipplePct < 3.0);

    const invalidNb = evaluateNarrowbandAngleLab({
      sourceKind: 'sinusoid',
      angleMode: 'fm',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierHz: 3000,
      carrierAmpV: 1.5,
      beta1: 0.95,
    });
    assert.equal(invalidNb.isSmallAngleValid, false);
    assert.ok(invalidNb.envelopeRipplePct > 25);
  });

  it('Tests E, F, G: Armstrong N1 multiplier, LO Mixer (sum & diff), and N2 multiplier scale fc & Δf faithfully', () => {
    const armSum = evaluateArmstrongLab({
      sourceKind: 'sinusoid',
      angleMode: 'fm',
      arrangement: 'pre-post',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      f1Hz: 400,
      deltaF1Hz: 30,
      preMultN: 3,
      postMultN: 2,
      preHarmonicSelect: 3,
      preBpfCenterOffsetHz: 0,
      preBpfBwHz: 380,
      preBpfOrder: 6,
      postHarmonicSelect: 2,
      postBpfCenterOffsetHz: 0,
      postBpfBwHz: 750,
      postBpfOrder: 6,
      fLoHz: 1800,
      mixerSign: 'sum',
      mixerBpfBwHz: 550,
      mixerNonIdealEnabled: false,
      paGain: 1.0,
    });

    // Test E: Pre-multiplier ×3 -> fc = 1200 Hz, Δf = 90 Hz
    assert.ok(Math.abs(armSum.preMult.measuredOutputFcHz - 1200) < 25, `preFc=${armSum.preMult.measuredOutputFcHz}`);
    assert.ok(Math.abs(armSum.preMult.measuredOutputDevHz - 90) < 18, `preDev=${armSum.preMult.measuredOutputDevHz}`);

    // Test F: Mixer sum -> fc = 1200 + 1800 = 3000 Hz, Δf STILL 90 Hz!
    assert.equal(armSum.mixerSelectedFcHz, 3000);
    assert.ok(Math.abs(armSum.mixerMeasuredDevHz - 90) < 18, `mixDev=${armSum.mixerMeasuredDevHz}`);

    // Test G: Post-multiplier ×2 -> fc = 6000 Hz, Δf = 180 Hz, β = 180 / 150 = 1.2
    assert.ok(Math.abs(armSum.finalMeasuredFcHz - 6000) < 35, `finalFc=${armSum.finalMeasuredFcHz}`);
    assert.ok(Math.abs(armSum.finalMeasuredDevHz - 180) < 28, `finalDev=${armSum.finalMeasuredDevHz}`);
    assert.equal(armSum.totalMultFactor, 6);
    assert.ok(Math.abs(armSum.finalBeta - 1.2) < 1e-6);

    // Test F (diff): Mixer diff -> fc = |1200 - 1800| = 600 Hz, Δf still 90 Hz
    const armDiff = evaluateArmstrongLab({
      sourceKind: 'sinusoid',
      angleMode: 'fm',
      arrangement: 'pre-post',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      f1Hz: 400,
      deltaF1Hz: 30,
      preMultN: 3,
      postMultN: 3,
      preHarmonicSelect: 3,
      preBpfCenterOffsetHz: 0,
      preBpfBwHz: 380,
      preBpfOrder: 6,
      postHarmonicSelect: 3,
      postBpfCenterOffsetHz: 0,
      postBpfBwHz: 750,
      postBpfOrder: 6,
      fLoHz: 1800,
      mixerSign: 'diff',
      mixerBpfBwHz: 500,
      mixerNonIdealEnabled: false,
      paGain: 1.0,
    });
    assert.equal(armDiff.mixerSelectedFcHz, 600);
    assert.equal(armDiff.isDiffSidebandInverted, true);
    assert.ok(Math.abs(armDiff.mixerMeasuredDevHz - 90) < 18);
    assert.ok(Math.abs(armDiff.finalMeasuredFcHz - 1800) < 35);
    assert.ok(Math.abs(armDiff.finalMeasuredDevHz - 270) < 35);
  });

  it('Test H: Arrangement A (Pre+Post) vs Arrangement B (Post-only) with identical N_total produce different mixer fc/Δf but equal final Δf', () => {
    const arrA = evaluateArmstrongLab({
      sourceKind: 'sinusoid',
      angleMode: 'fm',
      arrangement: 'pre-post',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      f1Hz: 400,
      deltaF1Hz: 30,
      preMultN: 2,
      postMultN: 3,
      preHarmonicSelect: 2,
      preBpfCenterOffsetHz: 0,
      preBpfBwHz: 500,
      preBpfOrder: 4,
      postHarmonicSelect: 3,
      postBpfCenterOffsetHz: 0,
      postBpfBwHz: 1000,
      postBpfOrder: 4,
      fLoHz: 1600,
      mixerSign: 'sum',
      mixerBpfBwHz: 600,
      mixerNonIdealEnabled: false,
      paGain: 1.0,
    });

    const arrB = evaluateArmstrongLab({
      sourceKind: 'sinusoid',
      angleMode: 'fm',
      arrangement: 'post-only',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      f1Hz: 400,
      deltaF1Hz: 30,
      preMultN: 1,
      postMultN: 6,
      preHarmonicSelect: 1,
      preBpfCenterOffsetHz: 0,
      preBpfBwHz: 500,
      preBpfOrder: 4,
      postHarmonicSelect: 6,
      postBpfCenterOffsetHz: 0,
      postBpfBwHz: 1000,
      postBpfOrder: 4,
      fLoHz: 1600,
      mixerSign: 'sum',
      mixerBpfBwHz: 600,
      mixerNonIdealEnabled: false,
      paGain: 1.0,
    });

    assert.equal(arrA.totalMultFactor, 6);
    assert.equal(arrB.totalMultFactor, 6);
    assert.equal(arrA.finalFormulaDevHz, arrB.finalFormulaDevHz);
    assert.notEqual(arrA.mixerSelectedFcHz, arrB.mixerSelectedFcHz);
    assert.notEqual(arrA.finalFormulaFcHz, arrB.finalFormulaFcHz);
    // Stage table in post-only omits Pre-Mult stage
    assert.equal(arrA.stageTable.length, 5);
    assert.equal(arrB.stageTable.length, 4);
  });

  it('Test I: Selecting a different harmonic in nonlinear multiplier actually outputs that harmonic carrier & deviation', () => {
    const armWrongHarmonic = evaluateArmstrongLab({
      sourceKind: 'sinusoid',
      angleMode: 'fm',
      arrangement: 'pre-post',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      f1Hz: 400,
      deltaF1Hz: 35,
      preMultN: 3,
      postMultN: 2,
      // User picks harmonic k=2 instead of nominal N=3!
      preHarmonicSelect: 2,
      preBpfCenterOffsetHz: 0,
      preBpfBwHz: 450,
      preBpfOrder: 6,
      postHarmonicSelect: 2,
      postBpfCenterOffsetHz: 0,
      postBpfBwHz: 900,
      postBpfOrder: 6,
      fLoHz: 1500,
      mixerSign: 'sum',
      mixerBpfBwHz: 600,
      mixerNonIdealEnabled: false,
      paGain: 1.0,
    });

    assert.ok(
      Math.abs(armWrongHarmonic.preMult.measuredOutputFcHz - 800) < 25,
      `Expected k=2 -> 800 Hz, got ${armWrongHarmonic.preMult.measuredOutputFcHz}`,
    );
    assert.ok(
      Math.abs(armWrongHarmonic.preMult.measuredOutputDevHz - 70) < 18,
      `Expected k=2 -> 70 Hz dev, got ${armWrongHarmonic.preMult.measuredOutputDevHz}`,
    );
    // Downstream mixer + post-mult follow the actual harmonic selected: (800 + 1500)*2 = 4600 Hz
    assert.equal(armWrongHarmonic.finalFormulaFcHz, 4600);
    assert.ok(Math.abs(armWrongHarmonic.finalMeasuredFcHz - 4600) < 40);
  });

  it('Test J: Carson BW, ideal PA power scaling (fc/Δf/β invariant), Target Solver, and Direct vs Indirect comparison', () => {
    const basePa = evaluateArmstrongLab({
      sourceKind: 'triangle',
      angleMode: 'fm',
      arrangement: 'pre-post',
      messageFreqHz: 150,
      messageAmpV: 1.0,
      carrierAmpV: 1.5,
      f1Hz: 400,
      deltaF1Hz: 30,
      preMultN: 3,
      postMultN: 2,
      preHarmonicSelect: 3,
      preBpfCenterOffsetHz: 0,
      preBpfBwHz: 550,
      preBpfOrder: 4,
      postHarmonicSelect: 2,
      postBpfCenterOffsetHz: 0,
      postBpfBwHz: 1100,
      postBpfOrder: 4,
      fLoHz: 1800,
      mixerSign: 'sum',
      mixerBpfBwHz: 700,
      mixerNonIdealEnabled: false,
      paGain: 2.0,
    });

    // Triangle messageBwHz = 3 * 150 = 450 Hz; finalFormulaDevHz = 180 Hz -> Carson = 2 * (180 + 450) = 1260 Hz
    assert.equal(basePa.carsonBwHz, 2 * (180 + 450));
    // Ideal PA doubles amplitude -> 4x nominal power P = (2 * 1.5)^2 / 2 = 4.5 W
    assert.ok(Math.abs(basePa.paPowerW - 4.5) < 0.25, `paPowerW=${basePa.paPowerW}`);
    assert.ok(Math.abs(basePa.finalMeasuredFcHz - 6000) < 40);

    // Target Solver exact vs unachievable
    const exactSolve = solveArmstrongTargets({
      f1Hz: 400,
      deltaF1Hz: 30,
      fLoHz: 1800,
      targetFcHz: 6000,
      toleranceHz: 10,
      arrangement: 'pre-post',
    });
    assert.equal(exactSolve.exactMatchFound, true);
    assert.ok(exactSolve.solutions.some((s) => s.preMultN === 3 && s.postMultN === 2 && s.mixerSign === 'sum'));

    const impossibleSolve = solveArmstrongTargets({
      f1Hz: 400,
      deltaF1Hz: 30,
      fLoHz: 1800,
      targetFcHz: 6013,
      toleranceHz: 5,
      arrangement: 'pre-post',
    });
    assert.equal(impossibleSolve.exactMatchFound, false);
    assert.ok(impossibleSolve.closestMiss !== null);

    const cmp = evaluateDirectVsIndirectComparison({
      targetFcHz: 6000,
      targetDeltaFHz: 180,
      messageFreqHz: 150,
      messageBwHz: 150,
      armstrongNTotal: 6,
      armstrongAchievedFcHz: 6000,
      armstrongAchievedDevHz: 180,
      vcoDriftHz: 120,
      pllResidualErrHz: 1.2,
      vcoClipped: false,
    });
    assert.equal(cmp.length, 3);
    assert.equal(cmp[0].achievedFcHz, 6120);
  });
});

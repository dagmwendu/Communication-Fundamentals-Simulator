import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ANGLE_INTRO_PARAMS,
  evaluateAngleIntroLab,
  type IntroWaveformKind,
} from './angleIntroLab';

function hasAnyBadFloat(arr: ArrayLike<number>): boolean {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) return true;
  }
  return false;
}

describe('Phase & Frequency Modulation Intro Lab DSP Engine (Tests 1–10)', () => {
  it('Test 1 — Unmodulated carrier keeps fi(t)=fc, phi(t)=0, and constant amplitude Ac', () => {
    const res = evaluateAngleIntroLab({
      ...DEFAULT_ANGLE_INTRO_PARAMS,
      kfHzPerV: 0,
      kpRadPerV: 0,
      carrierHz: 4500,
      carrierAmpV: 1.8,
    });
    for (let i = 0; i < res.sampleCount; i++) {
      assert.equal(res.fmPhiRad[i], 0);
      assert.equal(res.pmPhiRad[i], 0);
      assert.equal(res.fmInstFreqHz[i], 4500);
      assert.equal(res.pmInstFreqHz[i], 4500);
    }
    assert.ok(Math.abs(res.metrics.fmMeasuredPeakV - 1.8) < 1e-4);
    assert.ok(Math.abs(res.metrics.pmMeasuredPeakV - 1.8) < 1e-4);
    assert.ok(res.metrics.fmEnvelopeRipplePct < 1.0);
    assert.ok(res.metrics.pmEnvelopeRipplePct < 1.0);
  });

  it('Test 2 — Sinusoidal FM satisfies Δf_FM=kf*Am, βf=Δf/fm, and fi,FM(t)=fc+kf*Am*cos(2πfmt)', () => {
    const res = evaluateAngleIntroLab({
      ...DEFAULT_ANGLE_INTRO_PARAMS,
      waveform: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.2,
      carrierHz: 5000,
      kfHzPerV: 600,
    });
    const expectedDeltaF = 600 * 1.2; // 720 Hz
    const expectedBetaF = expectedDeltaF / 200; // 3.6
    assert.ok(Math.abs(res.metrics.fmPeakFreqDevHz - expectedDeltaF) < 1e-3);
    assert.ok(Math.abs((res.metrics.fmBetaSingleTone ?? 0) - expectedBetaF) < 1e-6);
    assert.ok(Math.abs(res.metrics.fmPeakPhaseDevRad - expectedBetaF) < 0.02);

    // Sample-by-sample check against fi,FM(t) = fc + kf*Am*cos(2πfmt) and φFM(t) = βf*sin(2πfmt)
    for (let i = 0; i < res.sampleCount; i += 37) {
      const t = res.timeAxisSec[i];
      const expectedFi = 5000 + expectedDeltaF * Math.cos(2 * Math.PI * 200 * t);
      const expectedPhi = expectedBetaF * Math.sin(2 * Math.PI * 200 * t);
      assert.ok(Math.abs(res.fmInstFreqHz[i] - expectedFi) < 1e-3);
      assert.ok(Math.abs(res.fmPhiRad[i] - expectedPhi) < 2e-3);
    }
  });

  it('Test 3 — Sinusoidal PM satisfies βp=kp*Am, Δf_PM=kp*Am*fm, and fi,PM(t)=fc - kp*Am*fm*sin(2πfmt)', () => {
    const res = evaluateAngleIntroLab({
      ...DEFAULT_ANGLE_INTRO_PARAMS,
      waveform: 'sinusoid',
      messageFreqHz: 200,
      messageAmpV: 1.2,
      carrierHz: 5000,
      kpRadPerV: 2.5,
    });
    const expectedBetaP = 2.5 * 1.2; // 3.0 rad
    const expectedDeltaF = 2.5 * 1.2 * 200; // 600 Hz
    assert.ok(Math.abs((res.metrics.pmBetaSingleTone ?? 0) - expectedBetaP) < 1e-6);
    assert.ok(Math.abs(res.metrics.pmPeakPhaseDevRad - expectedBetaP) < 1e-3);
    assert.ok(Math.abs(res.metrics.pmPeakFreqDevHz - expectedDeltaF) < 5);

    // 90-degree phase shift on frequency deviation (-sin vs cos)
    for (let i = 10; i < res.sampleCount - 10; i += 41) {
      const t = res.timeAxisSec[i];
      const expectedFi = 5000 - expectedDeltaF * Math.sin(2 * Math.PI * 200 * t);
      assert.ok(Math.abs(res.pmInstFreqHz[i] - expectedFi) < 2.0);
    }
  });

  it('Test 4 — Triangle message: FM fi(t) tracks triangle while PM frequency deviation produces ± plateaus from constant slope', () => {
    const fm = 160;
    const am = 1.0;
    const kf = 500;
    const kp = 2.0;
    const res = evaluateAngleIntroLab({
      ...DEFAULT_ANGLE_INTRO_PARAMS,
      waveform: 'triangle',
      messageFreqHz: fm,
      messageAmpV: am,
      kfHzPerV: kf,
      kpRadPerV: kp,
    });
    assert.equal(res.metrics.isSingleTone, false);
    assert.equal(res.metrics.fmBetaSingleTone, null);
    // Triangle slope magnitude is 4 * Am * fm -> PM freq dev plateau = ±(kp / 2π) * 4 * Am * fm
    const expectedPlateauHz = (kp / (2 * Math.PI)) * 4 * am * fm;
    let matchingPlateauSamples = 0;
    for (let i = 20; i < res.sampleCount - 20; i++) {
      // FM freq dev tracks m(t) exactly
      assert.ok(Math.abs(res.fmFreqDevHz[i] - kf * res.messageSamples[i]) < 1e-4);
      if (Math.abs(Math.abs(res.pmFreqDevHz[i]) - expectedPlateauHz) < 5) {
        matchingPlateauSamples++;
      }
    }
    assert.ok(
      matchingPlateauSamples > res.sampleCount * 0.8,
      `Expected >80% samples on ±${expectedPlateauHz.toFixed(1)} Hz PM plateaus, got ${matchingPlateauSamples}`,
    );
  });

  it('Test 5 — Square & rectangular pulse messages use finite rise/fall time with concentrated edge spikes and no Infinity/NaN', () => {
    for (const wf of ['square', 'rect-pulse'] as const) {
      const res = evaluateAngleIntroLab({
        ...DEFAULT_ANGLE_INTRO_PARAMS,
        waveform: wf,
        messageFreqHz: 150,
        messageAmpV: 1.0,
        riseFallMs: 0.6,
        kfHzPerV: 700,
        kpRadPerV: 2.0,
      });
      assert.equal(hasAnyBadFloat(res.pmFreqDevHz), false);
      assert.equal(hasAnyBadFloat(res.fmFreqDevHz), false);
      assert.ok(res.effectiveRiseFallMs > 0);
      assert.ok(res.metrics.pmPeakFreqDevHz < 20000);
      // On flat plateaus away from edges, PM frequency deviation must return near zero
      let quietSamples = 0;
      for (let i = 0; i < res.sampleCount; i++) {
        if (Math.abs(res.pmFreqDevHz[i]) < 2.0) quietSamples++;
      }
      assert.ok(quietSamples > res.sampleCount * 0.5, `Expected flat plateaus for ${wf}`);
      // Rect pulse unipolar accumulates phase cleanly during active window
      if (wf === 'rect-pulse') {
        assert.ok(res.metrics.hasDcComponent);
        assert.ok(res.fmPhiRad[res.sampleCount - 1] > 1.0);
      }
    }
  });

  it('Test 6 — Sensitivity sweeps: increasing kf expands FM dev/index; increasing kp expands PM phase & freq dev', () => {
    const base = evaluateAngleIntroLab({ ...DEFAULT_ANGLE_INTRO_PARAMS, kfHzPerV: 400, kpRadPerV: 1.2 });
    const highKf = evaluateAngleIntroLab({ ...DEFAULT_ANGLE_INTRO_PARAMS, kfHzPerV: 1100, kpRadPerV: 1.2 });
    const highKp = evaluateAngleIntroLab({ ...DEFAULT_ANGLE_INTRO_PARAMS, kfHzPerV: 400, kpRadPerV: 3.4 });

    assert.ok(highKf.metrics.fmPeakFreqDevHz > base.metrics.fmPeakFreqDevHz * 2.5);
    assert.ok((highKf.metrics.fmBetaSingleTone ?? 0) > (base.metrics.fmBetaSingleTone ?? 0) * 2.5);
    assert.equal(highKf.metrics.pmPeakPhaseDevRad, base.metrics.pmPeakPhaseDevRad);

    assert.ok(highKp.metrics.pmPeakPhaseDevRad > base.metrics.pmPeakPhaseDevRad * 2.5);
    assert.ok(highKp.metrics.pmPeakFreqDevHz > base.metrics.pmPeakFreqDevHz * 2.5);
    assert.equal(highKp.metrics.fmPeakFreqDevHz, base.metrics.fmPeakFreqDevHz);
  });

  it('Test 7 — Message frequency fm sweep: FM Δf stays constant (βf drops), while PM βp stays constant (Δf_PM rises linearly)', () => {
    const lowFm = evaluateAngleIntroLab({ ...DEFAULT_ANGLE_INTRO_PARAMS, waveform: 'sinusoid', messageFreqHz: 100 });
    const highFm = evaluateAngleIntroLab({ ...DEFAULT_ANGLE_INTRO_PARAMS, waveform: 'sinusoid', messageFreqHz: 300 });

    // FM peak deviation unchanged; βf shrinks by 3x
    assert.ok(Math.abs(highFm.metrics.fmPeakFreqDevHz - lowFm.metrics.fmPeakFreqDevHz) < 1e-3);
    assert.ok(Math.abs((highFm.metrics.fmBetaSingleTone ?? 0) * 3 - (lowFm.metrics.fmBetaSingleTone ?? 0)) < 1e-4);

    // PM βp unchanged; Δf_PM rises by 3x
    assert.ok(Math.abs(highFm.metrics.pmPeakPhaseDevRad - lowFm.metrics.pmPeakPhaseDevRad) < 1e-4);
    assert.ok(Math.abs(highFm.metrics.pmPeakFreqDevHz / lowFm.metrics.pmPeakFreqDevHz - 3.0) < 0.03);
  });

  it('Test 8 — Constant envelope: ideal FM and PM amplitude stays locked at Ac regardless of kf or kp', () => {
    for (const [kf, kp] of [[200, 0.5], [1400, 4.5]]) {
      const res = evaluateAngleIntroLab({
        ...DEFAULT_ANGLE_INTRO_PARAMS,
        carrierAmpV: 1.75,
        kfHzPerV: kf,
        kpRadPerV: kp,
      });
      assert.ok(res.metrics.fmEnvelopeRipplePct < 3.0);
      assert.ok(res.metrics.pmEnvelopeRipplePct < 3.0);
      assert.ok(Math.abs(res.metrics.fmMeasuredPeakV - 1.75) < 0.01);
      assert.ok(Math.abs(res.metrics.pmMeasuredPeakV - 1.75) < 0.01);
    }
  });

  it('Test 9 — AM comparison: AM envelope tracks m(t) while FM/PM envelopes remain flat at Ac', () => {
    const res = evaluateAngleIntroLab({
      ...DEFAULT_ANGLE_INTRO_PARAMS,
      carrierAmpV: 1.5,
      amDepthMu: 0.75,
    });
    assert.ok(res.metrics.amPeakEnvelopeV > 1.5 * 1.7);
    assert.ok(res.metrics.amMinEnvelopeV < 1.5 * 0.3);
    for (let i = 0; i < res.sampleCount; i++) {
      assert.equal(res.constEnvUpper[i], 1.5);
      assert.equal(res.constEnvLower[i], -1.5);
    }
    // Check FM(m) == PM(∫m) and PM(m) == FM(dm/dt) identities
    assert.ok(res.metrics.fmEqPmIntegralErrPct < 1e-3);
    assert.ok(res.metrics.pmEqFmDerivErrPct < 0.2);
  });

  it('Test 10 — Numerical stability: zero NaN/Infinity and valid FFT spectra across all 8 waveforms + high dev', () => {
    const waveforms: IntroWaveformKind[] = [
      'sinusoid',
      'triangle',
      'square',
      'rect-pulse',
      'pulse-train',
      'sawtooth',
      'multi-tone',
      'audio',
    ];
    for (const wf of waveforms) {
      const res = evaluateAngleIntroLab({
        ...DEFAULT_ANGLE_INTRO_PARAMS,
        waveform: wf,
        messageFreqHz: 350,
        messageAmpV: 1.4,
        carrierHz: 6000,
        kfHzPerV: 1400,
        kpRadPerV: 4.5,
        riseFallMs: 0.35,
      });
      assert.equal(hasAnyBadFloat(res.messageSamples), false, `NaN in message for ${wf}`);
      assert.equal(hasAnyBadFloat(res.fmCarrier), false, `NaN in fmCarrier for ${wf}`);
      assert.equal(hasAnyBadFloat(res.pmCarrier), false, `NaN in pmCarrier for ${wf}`);
      assert.equal(hasAnyBadFloat(res.fmFreqDevHz), false, `NaN in fmFreqDevHz for ${wf}`);
      assert.equal(hasAnyBadFloat(res.pmFreqDevHz), false, `NaN in pmFreqDevHz for ${wf}`);
      assert.equal(hasAnyBadFloat(res.specFmMagV), false, `NaN in specFmMagV for ${wf}`);
      assert.equal(hasAnyBadFloat(res.specPmMagV), false, `NaN in specPmMagV for ${wf}`);
      assert.ok(res.sampleRateHz >= 65536);
      assert.ok(res.refZeroCrossingsSec.length > 50);
    }
  });
});

import { evaluateFmPmEquivDemo } from './angleIntroLab';

describe('FM-from-PM & PM-from-FM Equivalence Visualizations DSP (Tests 11–14)', () => {
  it('Test 11 — Default FM from PM uses bipolar 50% square wave producing zero-drift triangle integral & matching FM RF', () => {
    const res = evaluateFmPmEquivDemo({
      mode: 'fm-from-pm',
      waveform: 'square',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      dutyCycle: 0.5,
      riseFallMs: 0.4,
      carrierHz: 4500,
      carrierAmpV: 1.5,
      initialPhaseDeg: 0,
      kfHzPerV: 720,
      kpRadPerV: 2.2,
    });
    assert.equal(hasAnyBadFloat(res.transformedSamples), false);
    assert.equal(res.hasDcDrift, false);
    assert.ok(Math.abs(res.messageDcV) < 0.02, `Expected ~0 DC mean, got ${res.messageDcV}`);
    // Integral of 50%-duty bipolar square wave rises to +peak at T/2 and returns near 0 at T
    const samplesPerCycle = Math.round(res.sampleRateHz / 160);
    const halfIdx = Math.round(samplesPerCycle * 0.5);
    const oneIdx = samplesPerCycle;
    assert.ok(res.transformedSamples[halfIdx] > 0.002, 'Integral should peak positively at T/2');
    assert.ok(
      Math.abs(res.transformedSamples[oneIdx]) < res.transformedSamples[halfIdx] * 0.08,
      'Integral should return near 0 after one full 50% bipolar cycle',
    );
    assert.ok(res.rfOverlapRmsErrPct < 1e-3, `Expected exact RF overlap, got ${res.rfOverlapRmsErrPct}%`);
  });

  it('Test 12 — Default PM from FM uses triangular wave producing ± square-like derivative, initialized phase & matching PM RF', () => {
    const fm = 160;
    const am = 1.0;
    const kp = 2.2;
    const res = evaluateFmPmEquivDemo({
      mode: 'pm-from-fm',
      waveform: 'triangle',
      messageFreqHz: fm,
      messageAmpV: am,
      dutyCycle: 0.5,
      riseFallMs: 0.4,
      carrierHz: 4500,
      carrierAmpV: 1.5,
      initialPhaseDeg: 0,
      kfHzPerV: 720,
      kpRadPerV: kp,
    });
    assert.equal(hasAnyBadFloat(res.transformedSamples), false);
    // Triangle starting at +Am has initial phase offset kp * Am
    assert.ok(Math.abs(res.initialPhaseOffsetRad - kp * am) < 1e-4);
    // Derivative plateaus at ±4 * Am * fm = ±640 V/s
    const expectedSlope = 4 * am * fm;
    let plateauCount = 0;
    for (let i = 10; i < res.sampleCount - 10; i++) {
      if (Math.abs(Math.abs(res.transformedSamples[i]) - expectedSlope) < 15) {
        plateauCount++;
      }
    }
    assert.ok(plateauCount > res.sampleCount * 0.85, 'Derivative should form ± square-like levels');
    assert.ok(res.rfOverlapRmsErrPct < 0.08, `Expected tight RF overlap, got ${res.rfOverlapRmsErrPct}%`);
  });

  it('Test 13 — All 7 selectable waveforms compute actual integral/derivative, preserve DC drift on pulse-train, and match RF', () => {
    const shapes: IntroWaveformKind[] = [
      'square',
      'triangle',
      'sinusoid',
      'pulse-train',
      'sawtooth',
      'multi-tone',
      'audio',
    ];
    for (const mode of ['fm-from-pm', 'pm-from-fm'] as const) {
      for (const wf of shapes) {
        const res = evaluateFmPmEquivDemo({
          mode,
          waveform: wf,
          messageFreqHz: 160,
          messageAmpV: 1.0,
          dutyCycle: wf === 'square' ? 0.5 : 0.35,
          riseFallMs: 0.5,
          carrierHz: 4500,
          carrierAmpV: 1.5,
          initialPhaseDeg: 15,
          kfHzPerV: 720,
          kpRadPerV: 2.2,
        });
        assert.equal(hasAnyBadFloat(res.transformedSamples), false, `${mode}/${wf} transformed`);
        assert.equal(hasAnyBadFloat(res.equivCarrier), false, `${mode}/${wf} equivCarrier`);
        assert.equal(hasAnyBadFloat(res.directCarrier), false, `${mode}/${wf} directCarrier`);
        assert.ok(res.rfOverlapRmsErrPct < 0.25, `${mode}/${wf} RMS err too large: ${res.rfOverlapRmsErrPct}%`);
        if (mode === 'fm-from-pm' && wf === 'pulse-train') {
          assert.equal(res.hasDcDrift, true);
          assert.ok(res.transformedSamples[res.sampleCount - 1] > res.transformedSamples[Math.floor(res.sampleCount * 0.25)]);
        }
      }
    }
  });

  it('Test 14 — Controls (Am, fm, dutyCycle, riseFallMs) recalculate message, transform, and RF accurately', () => {
    const base = evaluateFmPmEquivDemo({
      mode: 'pm-from-fm',
      waveform: 'pulse-train',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      dutyCycle: 0.35,
      riseFallMs: 0.8,
      carrierHz: 4500,
      carrierAmpV: 1.5,
      initialPhaseDeg: 0,
      kfHzPerV: 720,
      kpRadPerV: 2.2,
    });
    const fasterEdge = evaluateFmPmEquivDemo({
      mode: 'pm-from-fm',
      waveform: 'pulse-train',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      dutyCycle: 0.35,
      riseFallMs: 0.25,
      carrierHz: 4500,
      carrierAmpV: 1.5,
      initialPhaseDeg: 0,
      kfHzPerV: 720,
      kpRadPerV: 2.2,
    });
    let maxBaseDeriv = 0;
    let maxFastDeriv = 0;
    for (let i = 0; i < base.sampleCount; i++) {
      maxBaseDeriv = Math.max(maxBaseDeriv, Math.abs(base.transformedSamples[i]));
      maxFastDeriv = Math.max(maxFastDeriv, Math.abs(fasterEdge.transformedSamples[i]));
    }
    assert.ok(maxFastDeriv > maxBaseDeriv * 2.2, 'Shorter rise/fall time should raise finite edge derivative peak');

    // Off-50% square wave should exhibit nonzero-mean integral drift
    const asymSq = evaluateFmPmEquivDemo({
      mode: 'fm-from-pm',
      waveform: 'square',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      dutyCycle: 0.7,
      riseFallMs: 0.5,
      carrierHz: 4500,
      carrierAmpV: 1.5,
      initialPhaseDeg: 0,
      kfHzPerV: 720,
      kpRadPerV: 2.2,
    });
    assert.equal(asymSq.hasDcDrift, true);
    assert.ok(asymSq.transformedSamples[asymSq.sampleCount - 1] > 0.01);
  });
});


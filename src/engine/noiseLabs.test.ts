import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAmNoiseLab, type AmNoiseLabConfig } from './amNoiseLab';
import { evaluateFmPmNoiseLab, type FmPmNoiseLabConfig } from './fmPmNoiseLab';
import { fftRadix2 } from './dsp';

function baseAmConfig(overrides: Partial<AmNoiseLabConfig> = {}): AmNoiseLabConfig {
  return {
    sourceKind: 'sinusoid',
    activeScheme: 'am',
    messageFreqHz: 250,
    messageAmpV: 1.0,
    amModIndexMu: 1.0,
    carrierAmpV: Math.SQRT2,
    txPowerRefW: 1.0,
    powerMode: 'equal-pt',
    inputSnrDb: 26,
    awgnEnabled: true,
    noiseSeed: 404,
    ifBwMultiplier: 1.0,
    lpfCutoffMultiplier: 1.15,
    rcTimeMs: 0.55,
    loPhaseErrorDeg: 0,
    loFreqOffsetHz: 0,
    fadeDepthPct: 0,
    vsbVestigeFrac: 0.25,
    vsbSymmetrySkew: 0,
    ...overrides,
  };
}

function baseFmConfig(overrides: Partial<FmPmNoiseLabConfig> = {}): FmPmNoiseLabConfig {
  return {
    sourceKind: 'sinusoid',
    angleMode: 'fm',
    messageFreqHz: 200,
    messageAmpV: 1.0,
    fmPeakDevHz: 400, // D = 2 -> F_FM = 6 (7.78 dB)
    pmSensitivityKp: 2.0,
    pmDetectorType: 'unwrapped',
    pllBandwidthHz: 600,
    carrierAmpV: Math.SQRT2,
    gammaDb: 26,
    awgnEnabled: true,
    noiseSeed: 701,
    fadeDepthPct: 0,
    ifBwMultiplier: 1.0,
    limiterEnabled: true,
    limiterThresholdV: 0.25,
    lpfCutoffMultiplier: 1.1,
    ...overrides,
  };
}

test('AM: Slide 20 & 23 power split (Pc, PSB, PT) and mu=1 => F = 1/3 (-4.77 dB)', () => {
  const res = evaluateAmNoiseLab(baseAmConfig({ amModIndexMu: 1.0, inputSnrDb: 28 }));
  const am = res.schemes.am;

  // At equal-pt=1.0 W, mu=1: Pc = 2/3 W, PSB = 1/3 W, PT = 1 W
  assert.ok(Math.abs(am.totalTxPowerW - 1.0) < 0.05, `Expected PT~1.0W, got ${am.totalTxPowerW}`);
  assert.ok(Math.abs(am.carrierPowerW - 2 / 3) < 0.05, `Expected Pc~0.667W, got ${am.carrierPowerW}`);
  assert.ok(Math.abs(am.sidebandPowerW - 1 / 3) < 0.05, `Expected PSB~0.333W, got ${am.sidebandPowerW}`);

  assert.ok(Math.abs((am.fomLinearTheory ?? 0) - 1 / 3) < 0.02, `Expected F_AM=1/3, got ${am.fomLinearTheory}`);
  const idx28 = res.sweepGammaDb.indexOf(28);
  const sweepAm28 = res.sweepAmMeasuredDb[idx28];
  const sweepFom28 = Math.pow(10, sweepAm28 / 10) / Math.pow(10, 28 / 10);
  assert.ok(
    Math.abs(sweepAm28 - (am.theoryPostSnrDb ?? 0)) < 2.0,
    `AM sweep@28=${sweepAm28.toFixed(2)} vs theory ${am.theoryPostSnrDb?.toFixed(2)}`,
  );
  assert.ok(Math.abs(sweepFom28 - 1 / 3) < 0.14, `Measured sweep F_AM=${sweepFom28}`);
});

test('AM: Overmodulation (mu = 1.40) degrades SNR even with AWGN OFF & sets honest status', () => {
  const cleanRes = evaluateAmNoiseLab(
    baseAmConfig({ sourceKind: 'triangle', messageFreqHz: 200, amModIndexMu: 0.8, awgnEnabled: false }),
  );
  const overRes = evaluateAmNoiseLab(
    baseAmConfig({ sourceKind: 'triangle', messageFreqHz: 200, amModIndexMu: 1.4, awgnEnabled: false }),
  );
  assert.equal(overRes.isOvermodulated, true);
  assert.equal(overRes.detectorStatus.code, 'overmodulated');
  assert.ok(
    overRes.activeMetrics.postDetectionSnrDb < cleanRes.activeMetrics.postDetectionSnrDb - 6,
    `Overmodulation should sharply drop SNR: clean=${cleanRes.activeMetrics.postDetectionSnrDb.toFixed(1)}, over=${overRes.activeMetrics.postDetectionSnrDb.toFixed(1)}`,
  );
});

test('AM: Low-CNR envelope threshold degradation drops below theory', () => {
  const highRes = evaluateAmNoiseLab(baseAmConfig({ amModIndexMu: 0.8, inputSnrDb: 28 }));
  const lowRes = evaluateAmNoiseLab(baseAmConfig({ amModIndexMu: 0.8, inputSnrDb: 0 }));
  assert.ok(lowRes.isBelowAmThreshold);
  assert.equal(lowRes.detectorStatus.code, 'threshold-breakdown');

  const idxHigh = highRes.sweepGammaDb.indexOf(28);
  const idxLow = lowRes.sweepGammaDb.indexOf(0);
  const highGap = highRes.sweepAmTheoryDb[idxHigh] - highRes.sweepAmMeasuredDb[idxHigh];
  const lowGap = lowRes.sweepAmTheoryDb[idxLow] - lowRes.sweepAmMeasuredDb[idxLow];
  assert.ok(lowGap > highGap + 2.0, `Threshold drop gap low=${lowGap.toFixed(2)}, high=${highGap.toFixed(2)}`);
});

test('AM/DSB/SSB/VSB: DSB phase error cos^2(phi), SSB half-BW & Hilbert distortion, VSB Nyquist fold', () => {
  const dsbAligned = evaluateAmNoiseLab(baseAmConfig({ activeScheme: 'dsb', loPhaseErrorDeg: 0 }));
  const dsb45 = evaluateAmNoiseLab(baseAmConfig({ activeScheme: 'dsb', loPhaseErrorDeg: 45 }));
  const dsb90 = evaluateAmNoiseLab(baseAmConfig({ activeScheme: 'dsb', loPhaseErrorDeg: 90 }));
  const idx26 = dsbAligned.sweepGammaDb.indexOf(26);
  assert.ok(
    Math.abs(dsbAligned.sweepDsbMeasuredDb[idx26] - 26) < 1.8,
    `Sweep DSB@26=${dsbAligned.sweepDsbMeasuredDb[idx26].toFixed(2)}`,
  );
  // At 45 deg, cos^2(45) = 0.5 -> ~3 dB loss
  assert.ok(
    dsb45.activeMetrics.postDetectionSnrDb < dsbAligned.activeMetrics.postDetectionSnrDb - 1.5,
    `Expected >=1.5dB loss at 45deg, got ${dsb45.activeMetrics.postDetectionSnrDb}`,
  );
  assert.ok(dsb90.activeMetrics.postDetectionSnrDb <= 0, `DSB at 90deg should null: ${dsb90.activeMetrics.postDetectionSnrDb}`);

  // SSB USB vs LSB bandwidth W = half DSB (2W), equal-pt F=1
  const ssbSin = evaluateAmNoiseLab(baseAmConfig({ activeScheme: 'ssb-usb', sourceKind: 'sinusoid', loPhaseErrorDeg: 0 }));
  assert.ok(Math.abs(ssbSin.schemes['ssb-usb'].ifBwHz - ssbSin.schemes.dsb.ifBwHz * 0.5) < 5);
  assert.ok(
    Math.abs(ssbSin.sweepSsbMeasuredDb[idx26] - 26) < 2.2,
    `Sweep SSB@26=${ssbSin.sweepSsbMeasuredDb[idx26].toFixed(2)}`,
  );
  // Quadrature Hilbert term m_hat on triangle reduces SNR vs locked
  const ssbTri = evaluateAmNoiseLab(baseAmConfig({ activeScheme: 'ssb-usb', sourceKind: 'triangle', loPhaseErrorDeg: 0 }));
  const ssbQuad = evaluateAmNoiseLab(baseAmConfig({ activeScheme: 'ssb-usb', sourceKind: 'triangle', loPhaseErrorDeg: 90 }));
  assert.ok(ssbQuad.activeMetrics.postDetectionSnrDb < ssbTri.activeMetrics.postDetectionSnrDb - 2);

  // VSB Nyquist vestigial symmetry check (skew=0 => fold sum ~ 1.0) & does not copy SSB FoM=1
  const vsb = evaluateAmNoiseLab(baseAmConfig({ activeScheme: 'vsb', vsbVestigeFrac: 0.3 }));
  assert.equal(vsb.activeMetrics.fomLinearTheory, null);
  assert.ok(vsb.vsbFoldSum.every((v) => Math.abs(v - 1.0) < 0.08));

  // Equal Ac mode: SSB uses 1/2 TX power of DSB (-3.01 dB)
  const sameAc = evaluateAmNoiseLab(baseAmConfig({ powerMode: 'equal-ac', activeScheme: 'ssb-lsb' }));
  assert.ok(
    Math.abs((sameAc.schemes['ssb-lsb'].theoryPostSnrDb ?? 0) - (sameAc.schemes.dsb.theoryPostSnrDb ?? 0) + 3.01) < 0.1,
  );

  // Widening IF bandwidth increases admitted IF noise power linearly
  assert.ok(sameAc.bwSweepNoiseMeasuredW[sameAc.bwSweepNoiseMeasuredW.length - 1] > sameAc.bwSweepNoiseMeasuredW[2] * 1.8);

  // Uploaded audio buffer propagates directly into simulation
  const customBuf = new Float32Array(4096);
  for (let i = 0; i < customBuf.length; i++) {
    customBuf[i] = 0.7 * Math.sin((2 * Math.PI * 370 * i) / 16000) + 0.3 * Math.cos((2 * Math.PI * 620 * i) / 16000);
  }
  const audioSim = evaluateAmNoiseLab(
    baseAmConfig({ sourceKind: 'audio-file', customAudioSamples: customBuf, customAudioSampleRateHz: 16000 }),
  );
  assert.ok(audioSim.originalSamples.some((v) => Math.abs(v) > 0.1));
});

test('FM: Constant TX envelope, Carson BW, Hard Limiter 3fc generation & Zonal BPF cleanup, F_FM=6 at D=2, f^2 noise, and cycle slips', () => {
  const fmD2 = evaluateFmPmNoiseLab(baseFmConfig({ fmPeakDevHz: 400, messageFreqHz: 200, gammaDb: 26 }));

  // Constant TX envelope at Ac
  for (let i = 0; i < fmD2.chain.txEnvelope.length; i++) {
    assert.ok(Math.abs(fmD2.chain.txEnvelope[i] - Math.SQRT2) < 1e-5);
  }

  // Carson bandwidth BT = 2(400 + 200) = 1200 Hz = 6W
  assert.equal(Math.round(fmD2.carsonBwHz), 1200);
  assert.ok(Math.abs(fmD2.devRatioD - 2.0) < 0.01);

  // D = 2 -> F_FM = 6 (7.78 dB)
  assert.ok(Math.abs((fmD2.fomLinearTheory ?? 0) - 6.0) < 0.05);
  assert.ok(
    Math.abs(fmD2.measuredOutputSnrDb - (fmD2.theoryOutputSnrDb ?? 0)) < 2.2,
    `FM D=2 measured=${fmD2.measuredOutputSnrDb.toFixed(2)} vs theory=${fmD2.theoryOutputSnrDb?.toFixed(2)}`,
  );

  // Higher D increases FM FoM
  const fmD4 = evaluateFmPmNoiseLab(baseFmConfig({ fmPeakDevHz: 800, messageFreqHz: 200, gammaDb: 26 }));
  assert.ok(fmD4.measuredOutputSnrDb > fmD2.measuredOutputSnrDb + 3.5);

  // Hard Limiter creates 3fc (15 kHz @ fs=65536), and Zonal BPF suppresses it
  const reLim = new Float32Array(2048);
  const imLim = new Float32Array(2048);
  reLim.set(fmD2.chain.limiterOut);
  fftRadix2(reLim, imLim, false);
  const reZon = new Float32Array(2048);
  const imZon = new Float32Array(2048);
  reZon.set(fmD2.chain.postLimiterOut);
  fftRadix2(reZon, imZon, false);
  const bin3fc = Math.round((15000 * 2048) / fmD2.chain.sampleRateHz);
  const mag3fcLim = Math.hypot(reLim[bin3fc], imLim[bin3fc]);
  const mag3fcZon = Math.hypot(reZon[bin3fc], imZon[bin3fc]);
  assert.ok(mag3fcLim > 10 * Math.max(1e-6, mag3fcZon), `3fc lim=${mag3fcLim.toFixed(2)} vs zonal=${mag3fcZon.toFixed(4)}`);

  // Hard Limiter ON suppresses channel AM fading much better than Limiter OFF
  const fadeLimOn = evaluateFmPmNoiseLab(baseFmConfig({ fadeDepthPct: 50, limiterEnabled: true, gammaDb: 26 }));
  const fadeLimOff = evaluateFmPmNoiseLab(baseFmConfig({ fadeDepthPct: 50, limiterEnabled: false, gammaDb: 26 }));
  assert.ok(
    fadeLimOn.measuredOutputSnrDb > fadeLimOff.measuredOutputSnrDb + 6,
    `Limiter ON=${fadeLimOn.measuredOutputSnrDb.toFixed(1)} vs OFF=${fadeLimOff.measuredOutputSnrDb.toFixed(1)}`,
  );

  // Measured FM noise PSD rises steeply with f^2 (positive log-log slope)
  assert.ok(fmD2.psdSlopeDbPerOct > 3.0, `Expected positive FM PSD slope (ideally ~6 dB/oct), got ${fmD2.psdSlopeDbPerOct.toFixed(2)}`);

  // Threshold breakdown produces actual 2pi phase slips and sharp SNR drop
  const fmBelow = evaluateFmPmNoiseLab(baseFmConfig({ fmPeakDevHz: 800, messageFreqHz: 200, gammaDb: 2 }));
  assert.equal(fmBelow.isBelowThreshold, true);
  assert.ok(fmBelow.clickCount > 0, `Expected detected clicks below threshold, got ${fmBelow.clickCount}`);
  assert.ok(fmBelow.measuredOutputSnrDb < fmD4.measuredOutputSnrDb - 15);
});

test('PM: beta_p=kp*Am stays invariant wrt fm while delta_f scales with fm, PLL shapes noise, flatter PSD than FM', () => {
  const pm200 = evaluateFmPmNoiseLab(
    baseFmConfig({ angleMode: 'pm', messageFreqHz: 200, pmSensitivityKp: 2.2, gammaDb: 26 }),
  );
  const pm400 = evaluateFmPmNoiseLab(
    baseFmConfig({ angleMode: 'pm', messageFreqHz: 400, pmSensitivityKp: 2.2, gammaDb: 26 }),
  );

  // Per Phase 8: never assign an FM deviation-ratio FoM to PM
  assert.equal(pm200.fomLinearTheory, null);
  assert.ok(Math.abs(pm200.pmBetaRad - 2.2) < 0.01);
  assert.ok(Math.abs(pm400.pmBetaRad - 2.2) < 0.01);

  // Instantaneous PM frequency deviation doubles when fm doubles from 200 -> 400 Hz
  assert.ok(
    Math.abs(pm400.effectivePeakDevHz / pm200.effectivePeakDevHz - 2.0) < 0.15,
    `PM eff peak dev: 200Hz->${pm200.effectivePeakDevHz.toFixed(1)}, 400Hz->${pm400.effectivePeakDevHz.toFixed(1)}`,
  );

  // PM recovery accuracy (unwrapped & closed-loop PLL)
  assert.ok(Math.abs(pm200.measuredOutputSnrDb - (pm200.theoryOutputSnrDb ?? 0)) < 2.2);

  // PM PSD is much flatter than FM PSD (close to 0 dB/oct vs FM ~+6 dB/oct)
  assert.ok(pm200.psdSlopeDbPerOct < 2.0, `Expected flat PM PSD slope, got ${pm200.psdSlopeDbPerOct.toFixed(2)}`);

  // Closed-loop PLL filters high-frequency noise depending on pllBandwidthHz
  const pmPllNarrow = evaluateFmPmNoiseLab(
    baseFmConfig({
      angleMode: 'pm',
      messageFreqHz: 200,
      pmSensitivityKp: 2.2,
      pmDetectorType: 'pll',
      pllBandwidthHz: 350,
      lpfCutoffMultiplier: 2.2,
      gammaDb: 24,
    }),
  );
  const pmPllWide = evaluateFmPmNoiseLab(
    baseFmConfig({
      angleMode: 'pm',
      messageFreqHz: 200,
      pmSensitivityKp: 2.2,
      pmDetectorType: 'pll',
      pllBandwidthHz: 1500,
      lpfCutoffMultiplier: 2.2,
      gammaDb: 24,
    }),
  );
  assert.ok(pmPllNarrow.outputNoisePowerW < pmPllWide.outputNoisePowerW);
  assert.ok(pmPllNarrow.pllMagSq[20] < pmPllWide.pllMagSq[20]);
});

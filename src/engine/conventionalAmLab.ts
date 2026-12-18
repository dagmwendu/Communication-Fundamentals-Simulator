import {
  computeHilbertTransform,
  computeOneSidedSpectrum,
  fillGaussianNoise,
  planSampleRateHz,
} from './dsp';
import {
  applyFrequencyDomainFilter,
  computeSamplePowerW,
} from './fundamentals';
import {
  buildSourceSamples,
  computeStageSpectrum,
  type AmSourceKind,
  type ConventionalAmCarrierErrorResult,
  type ConventionalAmModulatorMethod,
  type ConventionalAmResult,
  type StageChainEntry,
} from './amplitudeModulation';
import type { SignalRole } from '../constants/palette';

export type ConventionalAmWaveform = AmSourceKind | 'square';
export type PulsePolarity = 'bipolar' | 'unipolar';

export type ModulationRegimeId =
  | 'unmodulated'
  | 'undermodulation'
  | 'critical'
  | 'overmodulation';

export interface ModulationRegimeInfo {
  id: ModulationRegimeId;
  label: string;
  rangeLabel: string;
  description: string;
}

export interface WaveformMoments {
  mean: number;
  rms: number;
  meanSquare: number;
  variance: number;
  min: number;
  max: number;
  peakAbs: number;
}

export interface EnvelopeDetectorMetrics {
  idealRecoveredAmpV: number;
  idealNmse: number;
  idealDistortionPct: number;
  idealCorrelation: number;
  rcRecoveredAmpV: number;
  rcNmse: number;
  rcDistortionPct: number;
  rcCorrelation: number;
  envelopePeakV: number;
  envelopeMinV: number;
  isUnmodulated: boolean;
  hasInversionDistortion: boolean;
  zeroCrossingCount: number;
}

export interface CoherentDetectorMetrics {
  phaseErrorDeg: number;
  cosPhi: number;
  absCosPhi: number;
  amplitudeLossPct: number;
  theoreticalRecoveredAmpV: number;
  measuredRecoveredAmpV: number;
  correlation: number;
  nmseToScaledRef: number;
  outputSnrDb: number;
  isQuadratureNull: boolean;
  isPhaseInverted: boolean;
  linearOvermodCapable: boolean;
}

export interface PowerBreakdownMetrics {
  loadResistanceOhm: number;
  carrierPowerW: number;
  effectiveCarrierPowerW: number;
  sidebandPowerW: number;
  usbPowerW: number;
  lsbPowerW: number;
  totalPowerW: number;
  efficiencyPct: number;
  timeDomainTotalPowerW: number;
  fftCarrierPowerW: number;
  fftUsbPowerW: number;
  fftLsbPowerW: number;
  fftSidebandPowerW: number;
  fftTotalPowerW: number;
  fftEfficiencyPct: number;
  fftEnbw: number;
  zeroMeanFormulaValid: boolean;
}

export interface ConventionalAmLabResult {
  // Backward-compatible ConventionalAmResult for existing Section A/B/schematic/Phasor/Trapezoid/Sankey
  chain: ConventionalAmResult;
  waveform: ConventionalAmWaveform;
  pulseDutyCycle: number;
  pulsePolarity: PulsePolarity;
  regime: ModulationRegimeInfo;
  // Exact equation model waveforms over integer-cycle-friendly grid
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  messageNormalized: Float32Array;
  carrierReference: Float32Array;
  amSignalExact: Float32Array;
  signedEnvelope: Float32Array;
  upperEnvelopeMag: Float32Array;
  lowerEnvelopeMag: Float32Array;
  negativeSignedEnvelope: Float32Array;
  inversionMask: Uint8Array;
  zeroCrossingTimesSec: number[];
  envelopeMaxV: number;
  envelopeMinSignedV: number;
  envelopeMinMagV: number;
  momentsFormula: WaveformMoments;
  momentsMeasured: WaveformMoments;
  // Envelope detector signals (exact Rx signal model)
  rxSignalForLab: Float32Array;
  idealRectifiedEnvelope: Float32Array;
  idealEnvRecoveredNormalized: Float32Array;
  rcDetectorEnvelope: Float32Array;
  rcEnvRecoveredNormalized: Float32Array;
  rcEnvRecoveredVolts: Float32Array;
  envelopeMetrics: EnvelopeDetectorMetrics;
  // Coherent detector with phase error phi
  loWaveform: Float32Array;
  coherentMixedPhi: Float32Array;
  coherentPreDcPhi: Float32Array;
  coherentPostDcPhi: Float32Array;
  coherentPostDcSync: Float32Array;
  coherentPostDcNormalized: Float32Array;
  coherentMetrics: CoherentDetectorMetrics;
  // Power & FFT spectral verification
  power: PowerBreakdownMetrics;
  rfSpectrumFreqHz: Float32Array;
  rfSpectrumMagV: Float32Array;
  // Multi-mu comparison envelopes (mu = 0.5, 1.0, 1.2, 2.0)
  multiMuComparison: Array<{
    mu: number;
    label: string;
    signedEnv: Float32Array;
    magEnv: Float32Array;
  }>;
}

export interface ModulationSweepData {
  muAxis: number[];
  etaSinusoidPct: number[];
  etaSquarePct: number[];
  etaTrianglePct: number[];
  etaActiveWaveformPct: number[];
  powerCarrierW: number[];
  powerSidebandW: number[];
  powerUsbW: number[];
  powerLsbW: number[];
  powerTotalW: number[];
  envCorrelation: number[];
  cohCorrelation: number[];
  envNmse: number[];
  cohNmse: number[];
  envDistortionPct: number[];
  cohDistortionPct: number[];
  envRecoveredAmpV: number[];
  cohRecoveredAmpV: number[];
}

export interface PhaseSweepData {
  phiDegAxis: number[];
  signedCosPhi: number[];
  absCosPhi: number[];
  sampledCheckPhiDeg: number[];
  sampledMeasuredSignedRatio: number[];
}

export function classifyModulationIndex(mu: number): ModulationRegimeInfo {
  const m = Math.max(0, Math.min(2, mu));
  if (m <= 1e-4) {
    return {
      id: 'unmodulated',
      label: 'Unmodulated carrier',
      rangeLabel: 'μ = 0',
      description:
        'Constant carrier Ac cos(2πfct). Sideband power Psb = 0 W (η = 0%); the envelope carries no message information.',
    };
  }
  if (m < 1 - 1e-4) {
    return {
      id: 'undermodulation',
      label: 'Undermodulation',
      rangeLabel: '0 < μ < 1',
      description:
        '1 + μ·m(t) > 0 everywhere (for zero-mean ±1 waveforms). Envelope stays strictly positive for distortionless diode detection.',
    };
  }
  if (Math.abs(m - 1) <= 1e-4) {
    return {
      id: 'critical',
      label: '100% modulation',
      rangeLabel: 'μ = 1',
      description:
        'Envelope just touches 0 V without crossing or reversing phase—maximum distortionless envelope-detection efficiency.',
    };
  }
  return {
    id: 'overmodulation',
    label: 'Overmodulation',
    rangeLabel: '1 < μ ≤ 2',
    description:
      '1 + μ·m(t) turns negative during troughs, causing 180° RF carrier phase reversals. Passive envelope detectors fold negative regions into distortion, while synchronous coherent detection stays linear.',
  };
}

function applyCausalBiquadLowpass(
  input: Float32Array,
  sampleRateHz: number,
  cutoffHz: number,
): Float32Array {
  const n = input.length;
  const out = new Float32Array(n);
  const fc = Math.max(20, Math.min(cutoffHz, sampleRateHz * 0.42));
  const k = Math.tan((Math.PI * fc) / sampleRateHz);
  const norm = 1 / (1 + Math.SQRT2 * k + k * k);
  const b0 = k * k * norm;
  const b1 = 2 * b0;
  const b2 = b0;
  const a1 = 2 * (k * k - 1) * norm;
  const a2 = (1 - Math.SQRT2 * k + k * k) * norm;
  let x1 = input[0];
  let x2 = input[0];
  let y1 = input[0];
  let y2 = input[0];
  for (let i = 0; i < n; i++) {
    const x0 = input[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

export function computeWaveformMoments(
  samples: Float32Array,
  endIdx = samples.length,
): WaveformMoments {
  const len = Math.max(1, Math.min(samples.length, endIdx));
  let sum = 0;
  let sumSq = 0;
  let min = Infinity;
  let max = -Infinity;
  let peakAbs = 0;
  for (let i = 0; i < len; i++) {
    const v = samples[i];
    sum += v;
    sumSq += v * v;
    if (v < min) min = v;
    if (v > max) max = v;
    const a = Math.abs(v);
    if (a > peakAbs) peakAbs = a;
  }
  const mean = sum / len;
  const meanSquare = sumSq / len;
  const variance = Math.max(0, meanSquare - mean * mean);
  return {
    mean,
    rms: Math.sqrt(meanSquare),
    meanSquare,
    variance,
    min,
    max,
    peakAbs,
  };
}

export function getTheoreticalNormalizedMoments(options: {
  waveform: ConventionalAmWaveform;
  pulseDutyCycle?: number;
  pulsePolarity?: PulsePolarity;
  measuredNormalized?: Float32Array;
  integerPeriodSamples?: number;
}): WaveformMoments {
  const {
    waveform,
    pulseDutyCycle = 0.35,
    pulsePolarity = 'bipolar',
    measuredNormalized,
    integerPeriodSamples,
  } = options;
  const d = Math.min(0.95, Math.max(0.05, pulseDutyCycle));

  if (waveform === 'sinusoid') {
    return {
      mean: 0,
      rms: Math.SQRT1_2,
      meanSquare: 0.5,
      variance: 0.5,
      min: -1,
      max: 1,
      peakAbs: 1,
    };
  }
  if (waveform === 'square') {
    return {
      mean: 0,
      rms: 1,
      meanSquare: 1,
      variance: 1,
      min: -1,
      max: 1,
      peakAbs: 1,
    };
  }
  if (waveform === 'triangle') {
    return {
      mean: 0,
      rms: 1 / Math.sqrt(3),
      meanSquare: 1 / 3,
      variance: 1 / 3,
      min: -1,
      max: 1,
      peakAbs: 1,
    };
  }
  if (waveform === 'pulse') {
    if (pulsePolarity === 'bipolar') {
      const mean = 2 * d - 1;
      const variance = 4 * d * (1 - d);
      return {
        mean,
        rms: 1,
        meanSquare: 1,
        variance,
        min: -1,
        max: 1,
        peakAbs: 1,
      };
    }
    const variance = d * (1 - d);
    return {
      mean: d,
      rms: Math.sqrt(d),
      meanSquare: d,
      variance,
      min: 0,
      max: 1,
      peakAbs: 1,
    };
  }
  if (measuredNormalized) {
    return computeWaveformMoments(measuredNormalized, integerPeriodSamples);
  }
  return {
    mean: 0,
    rms: Math.SQRT1_2,
    meanSquare: 0.5,
    variance: 0.5,
    min: -1,
    max: 1,
    peakAbs: 1,
  };
}

/**
 * Synthesizes the normalized message m_n(t) (peak 1) and scaled m(t) = Am * m_n(t).
 * Uses exact periodic definitions:
 * - sinusoid: cos(2 pi fm t)
 * - square: symmetrical +/-1 zero-mean
 * - triangle: symmetrical +/-1 zero-mean
 * - pulse: adjustable duty cycle D in [0.05, 0.95], explicit bipolar (+/-1) or unipolar ([0, +1])
 */
export function synthesizeConventionalAmMessage(options: {
  waveform: ConventionalAmWaveform;
  sampleCount: number;
  sampleRateHz: number;
  messageFreqHz: number;
  messageAmpV: number;
  pulseDutyCycle?: number;
  pulsePolarity?: PulsePolarity;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}): {
  rawSamples: Float32Array;
  normalizedSamples: Float32Array;
  bandwidthHz: number;
  momentsFormula: WaveformMoments;
  momentsMeasured: WaveformMoments;
  integerPeriodEndIdx: number;
} {
  const {
    waveform,
    sampleCount,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    pulseDutyCycle = 0.35,
    pulsePolarity = 'bipolar',
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz = 900,
  } = options;

  const normalizedSamples = new Float32Array(sampleCount);
  const rawSamples = new Float32Array(sampleCount);
  const dt = 1 / sampleRateHz;
  const f = Math.max(1, messageFreqHz);
  const duty = Math.min(0.95, Math.max(0.05, pulseDutyCycle));
  let bandwidthHz = f;

  if (waveform === 'sinusoid') {
    const omega = 2 * Math.PI * f;
    for (let i = 0; i < sampleCount; i++) {
      const val = Math.cos(omega * (i * dt));
      normalizedSamples[i] = val;
      rawSamples[i] = messageAmpV * val;
    }
    bandwidthHz = f;
  } else if (waveform === 'square') {
    for (let i = 0; i < sampleCount; i++) {
      const phase = (((i * dt * f) % 1) + 1) % 1;
      const val = phase < 0.5 ? 1 : -1;
      normalizedSamples[i] = val;
      rawSamples[i] = messageAmpV * val;
    }
    bandwidthHz = f * 7;
  } else if (waveform === 'triangle') {
    for (let i = 0; i < sampleCount; i++) {
      const phase = (((i * dt * f) % 1) + 1) % 1;
      // Start at +1 at t=0 (cosine-aligned peak), linearly down to -1 at 0.5, back to +1 at 1.0
      const val = phase < 0.5 ? 1 - 4 * phase : -1 + 4 * (phase - 0.5);
      normalizedSamples[i] = val;
      rawSamples[i] = messageAmpV * val;
    }
    bandwidthHz = f * 3;
  } else if (waveform === 'pulse') {
    for (let i = 0; i < sampleCount; i++) {
      const phase = (((i * dt * f) % 1) + 1) % 1;
      const val =
        pulsePolarity === 'bipolar'
          ? phase < duty
            ? 1
            : -1
          : phase < duty
          ? 1
          : 0;
      normalizedSamples[i] = val;
      rawSamples[i] = messageAmpV * val;
    }
    bandwidthHz = f * 7;
  } else {
    const built = buildSourceSamples({
      sourceKind: waveform,
      sampleCount,
      sampleRateHz,
      messageFreqHz: f,
      messageAmpV,
      dutyCycle: duty,
      customAudioSamples,
      customAudioSampleRateHz,
      audioBandwidthHz,
      cosineSinusoid: true,
    });
    rawSamples.set(built.samples);
    bandwidthHz = built.bandwidthHz;
    let peak = 1e-6;
    for (let i = 0; i < sampleCount; i++) {
      const a = Math.abs(rawSamples[i]);
      if (a > peak) peak = a;
    }
    for (let i = 0; i < sampleCount; i++) {
      normalizedSamples[i] = rawSamples[i] / peak;
    }
  }

  const totalSec = sampleCount / sampleRateHz;
  const fullCycles = Math.floor(totalSec * f);
  const integerPeriodEndIdx =
    waveform === 'audio-file' || waveform === 'audio-chord' || fullCycles < 1
      ? sampleCount
      : Math.max(16, Math.min(sampleCount, Math.round((fullCycles / f) * sampleRateHz)));

  const momentsMeasured = computeWaveformMoments(normalizedSamples, integerPeriodEndIdx);
  const momentsFormula = getTheoreticalNormalizedMoments({
    waveform,
    pulseDutyCycle: duty,
    pulsePolarity,
    measuredNormalized: normalizedSamples,
    integerPeriodSamples: integerPeriodEndIdx,
  });

  return {
    rawSamples,
    normalizedSamples,
    bandwidthHz,
    momentsFormula,
    momentsMeasured,
    integerPeriodEndIdx,
  };
}

/**
 * Computes Hann-windowed FFT band powers calibrated via exact Equivalent Noise Bandwidth (ENBW).
 */
export function measureAmFftPowers(options: {
  samples: Float32Array;
  sampleRateHz: number;
  carrierHz: number;
  messageFreqHz: number;
  sidebandSpanHz: number;
  loadResistanceOhm: number;
}): {
  freqHz: Float32Array;
  magV: Float32Array;
  carrierPowerW: number;
  usbPowerW: number;
  lsbPowerW: number;
  sidebandPowerW: number;
  totalPowerW: number;
  enbw: number;
} {
  const {
    samples,
    sampleRateHz,
    carrierHz,
    messageFreqHz,
    sidebandSpanHz,
    loadResistanceOhm,
  } = options;
  const n = samples.length;
  const { freqHz, magV } = computeStageSpectrum(samples, sampleRateHz);

  // Exact ENBW of the Hann window used in computeOneSidedSpectrum
  const twoPiOverNm1 = (2 * Math.PI) / Math.max(1, n - 1);
  let sumW = 0;
  let sumW2 = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos(twoPiOverNm1 * i));
    sumW += w;
    sumW2 += w * w;
  }
  const g1 = sumW / n;
  const g2 = sumW2 / n;
  const enbw = g2 / Math.max(1e-12, g1 * g1);

  const rOhm = Math.max(0.1, loadResistanceOhm);
  const df = sampleRateHz / n;
  const nyquist = sampleRateHz / 2;

  // Keep carrier window wide enough for main lobe (~2.5*df) but strictly inside fm
  const carrierGuard = Math.max(df * 2.5, Math.min(messageFreqHz * 0.48, df * 5.0));
  const maxSpan = Math.min(
    sidebandSpanHz,
    Math.max(messageFreqHz * 1.5, carrierHz - carrierGuard),
    Math.max(messageFreqHz * 1.5, nyquist - carrierHz - df * 2),
  );

  let carSum = 0;
  let lsbSum = 0;
  let usbSum = 0;
  let totalSum = 0;

  for (let k = 0; k < freqHz.length; k++) {
    const f = freqHz[k];
    const m = magV[k];
    const pBin = k === 0 ? (m * m) / enbw : (0.5 * m * m) / enbw;
    totalSum += pBin;

    const delta = f - carrierHz;
    if (Math.abs(delta) <= carrierGuard) {
      carSum += pBin;
    } else if (delta < -carrierGuard && delta >= -maxSpan) {
      lsbSum += pBin;
    } else if (delta > carrierGuard && delta <= maxSpan) {
      usbSum += pBin;
    }
  }

  return {
    freqHz,
    magV,
    carrierPowerW: carSum / rOhm,
    usbPowerW: usbSum / rOhm,
    lsbPowerW: lsbSum / rOhm,
    sidebandPowerW: (usbSum + lsbSum) / rOhm,
    totalPowerW: totalSum / rOhm,
    enbw,
  };
}

function makeStageEntry(
  id: string,
  label: string,
  subtitle: string,
  role: SignalRole,
  timeAxisSec: Float32Array,
  timeSamples: Float32Array,
  sampleRateHz: number,
  envelopeUpper?: Float32Array,
  envelopeLower?: Float32Array,
  details?: {
    explanation?: string;
    formulaTex?: string;
    keyInsight?: string;
  },
): StageChainEntry {
  const { freqHz, magV } = computeStageSpectrum(timeSamples, sampleRateHz);
  const powerW = computeSamplePowerW(timeSamples);
  return {
    id,
    label,
    subtitle,
    role,
    timeAxisSec,
    timeSamples,
    envelopeUpper,
    envelopeLower,
    freqHz,
    magV,
    rmsV: Math.sqrt(powerW),
    powerW,
    explanation: details?.explanation,
    formulaTex: details?.formulaTex,
    keyInsight: details?.keyInsight,
  };
}

function computeSignalComparisonStats(
  ref: Float32Array,
  test: Float32Array,
  startIdx: number,
  endIdx: number,
): {
  correlation: number;
  nmse: number;
  distortionPct: number;
  projRatio: number;
  refRms: number;
  testRms: number;
} {
  let dot = 0;
  let rr = 0;
  let tt = 0;
  let errSq = 0;
  const count = Math.max(1, endIdx - startIdx);
  for (let i = startIdx; i < endIdx; i++) {
    const r = ref[i];
    const x = test[i];
    dot += r * x;
    rr += r * r;
    tt += x * x;
    const d = x - r;
    errSq += d * d;
  }
  const refRms = Math.sqrt(rr / count);
  const testRms = Math.sqrt(tt / count);
  const correlation =
    rr > 1e-12 && tt > 1e-12 ? Math.max(-1, Math.min(1, dot / Math.sqrt(rr * tt))) : 0;
  const nmse = rr > 1e-12 ? errSq / rr : 0;
  const distortionPct = Math.sqrt(Math.max(0, nmse)) * 100;
  const projRatio = rr > 1e-12 ? dot / rr : 0;
  return { correlation, nmse, distortionPct, projRatio, refRms, testRms };
}

function computePeakAbsWindow(arr: Float32Array, startIdx: number, endIdx: number): number {
  let peak = 0;
  for (let i = startIdx; i < endIdx; i++) {
    const a = Math.abs(arr[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

/**
 * Full Conventional AM lab evaluation:
 * - Preserves full ConventionalAmResult compatibility for Section A/B schematics & plots.
 * - Supports continuous mu in [0, 2], Sinusoid, Symmetrical Square, Symmetrical Triangle,
 *   and adjustable-duty/polarity Pulse.
 * - Runs both passive Diode+RC Envelope Detector and Coherent Detector with phase error phi in [-180, +180] deg.
 * - Validates theoretical, time-domain, and ENBW-calibrated FFT power & efficiency.
 */
export function evaluateConventionalAmLab(options: {
  waveform: ConventionalAmWaveform;
  pulseDutyCycle?: number;
  pulsePolarity?: PulsePolarity;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  modulationIndex: number;
  attenuationDb: number;
  noiseRmsV: number;
  rcTimeMs: number;
  coherentPhaseErrorDeg?: number;
  modulatorMethod?: ConventionalAmModulatorMethod;
  a1Coeff?: number;
  a2Coeff?: number;
  a3Coeff?: number;
  diodeThresholdV?: number;
  bpfWidthScale?: number;
  loadResistanceOhm?: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}): ConventionalAmLabResult {
  const {
    waveform,
    pulseDutyCycle = 0.35,
    pulsePolarity = 'bipolar',
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
    coherentPhaseErrorDeg = 0,
    modulatorMethod = 'direct',
    a1Coeff = 1.0,
    a2Coeff = 0.5,
    a3Coeff = 0.0,
    diodeThresholdV = 0.0,
    bpfWidthScale = 1.5,
    loadResistanceOhm = 1.0,
    seed = 101,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz = 900,
  } = options;

  const isNonlinear = modulatorMethod !== 'direct';
  const isCubicActive = modulatorMethod === 'square-law' && Math.abs(a3Coeff) >= 1e-6;
  const n = 4096;
  const highestHarmonicHz =
    modulatorMethod === 'switching'
      ? carrierHz * 5.2
      : isCubicActive
      ? carrierHz * 3.4
      : isNonlinear
      ? carrierHz * 2.4
      : Math.max(carrierHz + messageFreqHz * 11, carrierHz * 1.5);
  const sampleRateHz = isNonlinear
    ? planSampleRateHz(Math.max(highestHarmonicHz, carrierHz + messageFreqHz * 4), 2.5, 65536)
    : planSampleRateHz(highestHarmonicHz, 4, 32768);
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const {
    rawSamples: rawMsg,
    normalizedSamples: normMsg,
    bandwidthHz: msgBwHz,
    momentsFormula,
    momentsMeasured,
    integerPeriodEndIdx,
  } = synthesizeConventionalAmMessage({
    waveform,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    pulseDutyCycle,
    pulsePolarity,
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
  });

  // 99% cumulative power bandwidth of baseband message
  const msgSpecInit = computeStageSpectrum(rawMsg, sampleRateHz);
  let totalMsgSpecPow = 0;
  for (let k = 1; k < msgSpecInit.magV.length; k++) {
    totalMsgSpecPow += msgSpecInit.magV[k] * msgSpecInit.magV[k];
  }
  let measuredMsgBw99Hz = msgBwHz;
  if (totalMsgSpecPow > 1e-12) {
    let cum = 0;
    const target = totalMsgSpecPow * 0.99;
    for (let k = 1; k < msgSpecInit.magV.length; k++) {
      cum += msgSpecInit.magV[k] * msgSpecInit.magV[k];
      if (cum >= target) {
        measuredMsgBw99Hz = Math.max(messageFreqHz, msgSpecInit.freqHz[k]);
        break;
      }
    }
  }

  let peakMsg = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(rawMsg[i]);
    if (a > peakMsg) peakMsg = a;
  }
  const rawMsgPow = computeSamplePowerW(rawMsg);

  const carrierSamples = new Float32Array(n);
  const summerSamples = new Float32Array(n);
  const nonlinearRawSamples = new Float32Array(n);
  const switchingPulseSamples = new Float32Array(n);

  const clampedInputMu = Math.max(0, Math.min(2, modulationIndex));
  let effectiveKa = clampedInputMu / Math.max(1e-4, peakMsg);
  let effectiveMu = clampedInputMu;
  let effectiveCarrierAmp = carrierAmpV;
  let cubicCarrierShiftV = 0;
  let cubicImd2fmAmpV = 0;
  let cubicThirdHarmonicAmpV = 0;
  let switchingDutyCycle = 0.5;
  let switchingFourierCoeffs = {
    a0: 0.5,
    a1: 2 / Math.PI,
    a2: 0,
    a3: -2 / (3 * Math.PI),
    a5: 2 / (5 * Math.PI),
  };

  if (modulatorMethod === 'square-law') {
    const idealCarrierAmp = a1Coeff * carrierAmpV;
    if (isCubicActive) {
      const acSq = carrierAmpV * carrierAmpV;
      const gainFactor = a1Coeff + 0.75 * a3Coeff * acSq + 1.5 * a3Coeff * rawMsgPow;
      effectiveCarrierAmp = Math.max(0.05, Math.abs(gainFactor) * carrierAmpV);
      cubicCarrierShiftV = effectiveCarrierAmp - idealCarrierAmp;
      cubicImd2fmAmpV = 0.75 * Math.abs(a3Coeff) * carrierAmpV * peakMsg * peakMsg;
      cubicThirdHarmonicAmpV = 0.25 * Math.abs(a3Coeff) * carrierAmpV * acSq;
      effectiveKa = (2 * a2Coeff * carrierAmpV) / Math.max(0.05, effectiveCarrierAmp);
    } else {
      effectiveCarrierAmp = Math.max(0.05, idealCarrierAmp);
      effectiveKa = (2 * a2Coeff) / Math.max(0.05, a1Coeff);
    }
    effectiveMu = effectiveKa * peakMsg;
    for (let i = 0; i < n; i++) {
      const c = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      const vi = c + rawMsg[i];
      carrierSamples[i] = c;
      summerSamples[i] = vi;
      nonlinearRawSamples[i] = a1Coeff * vi + a2Coeff * vi * vi + a3Coeff * vi * vi * vi;
      switchingPulseSamples[i] = c >= 0 ? 1 : 0;
    }
  } else if (modulatorMethod === 'switching') {
    const ratio = Math.max(-0.99, Math.min(0.99, diodeThresholdV / Math.max(0.05, carrierAmpV)));
    const thetaC = Math.acos(ratio);
    switchingDutyCycle = thetaC / Math.PI;
    const harmonicCoeff = (k: number) =>
      (2 / (k * Math.PI)) * Math.sin(k * Math.PI * switchingDutyCycle);
    switchingFourierCoeffs = {
      a0: switchingDutyCycle,
      a1: harmonicCoeff(1),
      a2: harmonicCoeff(2),
      a3: harmonicCoeff(3),
      a5: harmonicCoeff(5),
    };
    effectiveCarrierAmp = Math.max(
      0.02,
      (carrierAmpV * thetaC - diodeThresholdV * Math.sin(thetaC)) / Math.PI,
    );
    effectiveKa = switchingFourierCoeffs.a1 / Math.max(0.02, effectiveCarrierAmp);
    effectiveMu = effectiveKa * peakMsg;
    for (let i = 0; i < n; i++) {
      const c = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      const v1 = c + rawMsg[i];
      carrierSamples[i] = c;
      summerSamples[i] = v1;
      switchingPulseSamples[i] = v1 >= diodeThresholdV ? 1 : 0;
      nonlinearRawSamples[i] = v1 >= diodeThresholdV ? v1 - diodeThresholdV : 0;
    }
  } else {
    effectiveCarrierAmp = carrierAmpV;
    effectiveMu = clampedInputMu;
    effectiveKa = effectiveMu / Math.max(1e-4, peakMsg);
    for (let i = 0; i < n; i++) {
      const c = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      carrierSamples[i] = c;
      summerSamples[i] = c + rawMsg[i];
      nonlinearRawSamples[i] =
        carrierAmpV * (1 + effectiveMu * normMsg[i]) * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      switchingPulseSamples[i] = c >= 0 ? 1 : 0;
    }
  }

  // Transfer characteristic curve vo(vi)
  const vLim = Math.max(2.0, carrierAmpV + peakMsg);
  const nlTransferVi: number[] = [];
  const nlTransferVo: number[] = [];
  for (let k = -40; k <= 40; k++) {
    const vi = (k / 40) * vLim;
    nlTransferVi.push(Number(vi.toFixed(3)));
    if (modulatorMethod === 'square-law') {
      nlTransferVo.push(a1Coeff * vi + a2Coeff * vi * vi + a3Coeff * vi * vi * vi);
    } else if (modulatorMethod === 'switching') {
      nlTransferVo.push(vi >= diodeThresholdV ? vi - diodeThresholdV : 0);
    } else {
      nlTransferVo.push(vi);
    }
  }

  const bpfHalfBw = Math.max(msgBwHz * 1.05, msgBwHz * bpfWidthScale);
  const bpfBandwidthHz = 2 * bpfHalfBw;
  const overlapMultiplier = isCubicActive ? 5 : 3;
  const hasSpectralOverlap = carrierHz <= overlapMultiplier * msgBwHz;

  const modulatedSamples = new Float32Array(n);
  const envelopeUpper = new Float32Array(n);
  const envelopeLower = new Float32Array(n);

  // Exact mathematical conventional AM envelope & signal (always available & synced to active effectiveMu)
  const signedEnvelope = new Float32Array(n);
  const negativeSignedEnvelope = new Float32Array(n);
  const upperEnvelopeMag = new Float32Array(n);
  const lowerEnvelopeMag = new Float32Array(n);
  const amSignalExact = new Float32Array(n);
  const inversionMask = new Uint8Array(n);
  const zeroCrossingTimesSec: number[] = [];
  let envelopeMaxV = -Infinity;
  let envelopeMinSignedV = Infinity;
  let envelopeMinMagV = Infinity;

  for (let i = 0; i < n; i++) {
    const sEnv = effectiveCarrierAmp * (1 + effectiveMu * normMsg[i]);
    const aEnv = Math.abs(sEnv);
    signedEnvelope[i] = sEnv;
    negativeSignedEnvelope[i] = -sEnv;
    upperEnvelopeMag[i] = aEnv;
    lowerEnvelopeMag[i] = -aEnv;
    amSignalExact[i] = sEnv * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
    inversionMask[i] = sEnv < -1e-6 ? 1 : 0;

    if (i < integerPeriodEndIdx) {
      if (sEnv > envelopeMaxV) envelopeMaxV = sEnv;
      if (sEnv < envelopeMinSignedV) envelopeMinSignedV = sEnv;
      if (aEnv < envelopeMinMagV) envelopeMinMagV = aEnv;
    }
    if (i > 0) {
      const prev = signedEnvelope[i - 1];
      if ((prev > 1e-6 && sEnv <= -1e-6) || (prev < -1e-6 && sEnv >= 1e-6)) {
        const frac = Math.abs(prev) / Math.max(1e-9, Math.abs(prev - sEnv));
        zeroCrossingTimesSec.push(timeAxisSec[i - 1] + frac * dt);
      } else if (Math.abs(sEnv) <= 1e-4 && Math.abs(prev) > 1e-4) {
        zeroCrossingTimesSec.push(timeAxisSec[i]);
      }
    }
  }

  if (modulatorMethod === 'direct') {
    modulatedSamples.set(amSignalExact);
    envelopeUpper.set(upperEnvelopeMag);
    envelopeLower.set(lowerEnvelopeMag);
  } else {
    const bpfOut = applyFrequencyDomainFilter(nonlinearRawSamples, sampleRateHz, (f) => {
      const d = Math.abs(Math.abs(f) - carrierHz) / bpfHalfBw;
      return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
    });
    modulatedSamples.set(bpfOut);
    const hBuf = new Float32Array(n);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeHilbertTransform(modulatedSamples, hBuf, wRe, wIm);
    for (let i = 0; i < n; i++) {
      const env = Math.hypot(modulatedSamples[i], hBuf[i]);
      envelopeUpper[i] = env;
      envelopeLower[i] = -env;
    }
  }

  const nonlinearSpec = computeStageSpectrum(nonlinearRawSamples, sampleRateHz);

  // Synchronous signed envelope measurement for mu readout
  const syncMixed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    syncMixed[i] = modulatedSamples[i] * 2 * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
  }
  const signedEnvSamples = applyFrequencyDomainFilter(syncMixed, sampleRateHz, (f) => {
    const af = Math.abs(f);
    const lpCutoff = Math.min(carrierHz * 0.6, Math.max(msgBwHz * 2.2, messageFreqHz * 2.5));
    return { re: 1 / Math.sqrt(1 + Math.pow(af / lpCutoff, 8)), im: 0 };
  });

  // Channel (attenuation + AWGN)
  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSignalOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = modulatedSamples[i] * attenLinear;
    channelSignalOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  const rxPassHalfBw = Math.max(msgBwHz * 1.25, messageFreqHz * 1.35);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / rxPassHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfSigOnly = applyFrequencyDomainFilter(channelSignalOnly, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  // Passive Envelope Detector
  const rcSec = Math.max(1e-5, rcTimeMs * 1e-3);
  const decay = Math.exp(-dt / rcSec);
  const steadyStart = Math.min(n - 1, Math.floor(n * 0.15));
  const rawSteadyMax = Math.max(steadyStart + 16, Math.floor(n * 0.85));
  const steadyCycles = Math.floor(((rawSteadyMax - steadyStart) / sampleRateHz) * Math.max(1, messageFreqHz));
  const steadyEnd =
    waveform === 'audio-file' || waveform === 'audio-chord' || steadyCycles < 1
      ? rawSteadyMax
      : Math.min(
          n,
          steadyStart + Math.max(16, Math.round((steadyCycles / Math.max(1, messageFreqHz)) * sampleRateHz)),
        );
  const gainRestore =
    peakMsg / Math.max(1e-4, effectiveCarrierAmp * attenLinear * Math.max(0.05, effectiveMu));
  const postRcLpHz = Math.max(msgBwHz * 2.2, carrierHz * 0.45);

  const runEnvelopeDetector = (rfIn: Float32Array) => {
    const rect = new Float32Array(n);
    for (let i = 0; i < n; i++) rect[i] = rfIn[i] > 0 ? rfIn[i] : 0;

    const rcOut = new Float32Array(n);
    let vc = rect[0];
    for (let i = 0; i < n; i++) {
      const vin = rect[i];
      vc = vin >= vc ? vin : vc * decay;
      rcOut[i] = vc;
    }

    let meanRc = 0;
    for (let i = steadyStart; i < steadyEnd; i++) meanRc += rcOut[i];
    meanRc /= Math.max(1, steadyEnd - steadyStart);

    const acOnly = new Float32Array(n);
    for (let i = 0; i < n; i++) acOnly[i] = (rcOut[i] - meanRc) * gainRestore;

    const lp1 = applyCausalBiquadLowpass(acOnly, sampleRateHz, postRcLpHz);
    const recovered = applyCausalBiquadLowpass(lp1, sampleRateHz, postRcLpHz);
    return { rect, rcOut, acOnly, recovered };
  };

  const {
    rect: rectifiedSamples,
    rcOut: rcOutSamples,
    acOnly: dcBlockedSamples,
    recovered: recoveredSamples,
  } = runEnvelopeDetector(rxRfSamples);
  const { recovered: cleanRecoveredSamples } =
    noiseRmsV > 1e-6 ? runEnvelopeDetector(rxRfSigOnly) : { recovered: recoveredSamples };

  // Also run exact mathematical lab envelope detector on exact AM + scaled Rx noise (or modulated)
  const rxSignalForLab = new Float32Array(n);
  const labNoise =
    noiseRmsV > 1e-6 ? rxRfNoiseOnly : new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rxSignalForLab[i] = amSignalExact[i] * attenLinear + labNoise[i];
  }

  // Ideal rectified envelope: E_rec(t) = atten * |Ac[1 + mu*m_n(t)]| (+ noise envelope contribution if noisy)
  const idealRectifiedEnvelope = new Float32Array(n);
  if (noiseRmsV > 1e-6) {
    const hRx = new Float32Array(n);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeHilbertTransform(rxSignalForLab, hRx, wRe, wIm);
    for (let i = 0; i < n; i++) {
      idealRectifiedEnvelope[i] = Math.hypot(rxSignalForLab[i], hRx[i]);
    }
  } else {
    for (let i = 0; i < n; i++) {
      idealRectifiedEnvelope[i] = attenLinear * upperEnvelopeMag[i];
    }
  }

  // Zero-mean normalized message reference m_ac(t) = normMsg(t) - mean(normMsg)
  const normMsgAc = new Float32Array(n);
  const msgMeanFormula = momentsFormula.mean;
  for (let i = 0; i < n; i++) {
    normMsgAc[i] = normMsg[i] - msgMeanFormula;
  }

  let meanIdealEnv = 0;
  for (let i = 0; i < integerPeriodEndIdx; i++) meanIdealEnv += idealRectifiedEnvelope[i];
  meanIdealEnv /= Math.max(1, integerPeriodEndIdx);

  const idealEnvRecoveredNormalized = new Float32Array(n);
  const scaleInvEnv =
    effectiveMu > 1e-5
      ? 1 / Math.max(1e-6, attenLinear * effectiveCarrierAmp * effectiveMu)
      : 0;
  for (let i = 0; i < n; i++) {
    idealEnvRecoveredNormalized[i] =
      effectiveMu > 1e-5 ? (idealRectifiedEnvelope[i] - meanIdealEnv) * scaleInvEnv : 0;
  }

  // RC envelope detector on rxSignalForLab (for direct lab comparison with ideal rectified envelope)
  const rcEnvLab = runEnvelopeDetector(rxSignalForLab);
  const rcDetectorEnvelope = rcEnvLab.rcOut;
  const rcEnvRecoveredVolts = new Float32Array(n);
  const rcEnvRecoveredNormalized = new Float32Array(n);
  const voltsPerUnitMsg =
    effectiveMu > 1e-5 ? (attenLinear * effectiveCarrierAmp * effectiveMu) / Math.max(1e-6, peakMsg) : 0;
  let meanRcSmooth = 0;
  for (let i = steadyStart; i < steadyEnd; i++) meanRcSmooth += rcEnvLab.recovered[i];
  meanRcSmooth /= Math.max(1, steadyEnd - steadyStart);

  for (let i = 0; i < n; i++) {
    const smoothZeroMean = rcEnvLab.recovered[i] - meanRcSmooth;
    rcEnvRecoveredVolts[i] = effectiveMu > 1e-5 ? smoothZeroMean * voltsPerUnitMsg : 0;
    rcEnvRecoveredNormalized[i] = effectiveMu > 1e-5 ? smoothZeroMean / Math.max(1e-6, peakMsg) : 0;
  }

  const idealStats = computeSignalComparisonStats(
    normMsgAc,
    idealEnvRecoveredNormalized,
    steadyStart,
    steadyEnd,
  );

  // Compensate causal RC + smoothing filter linear group delay (<= 2 ms) while preserving nonlinear diagonal clipping
  const rcDelayMax = Math.min(128, Math.floor(sampleRateHz * 0.002));
  let bestRcStats = computeSignalComparisonStats(
    normMsgAc,
    rcEnvRecoveredNormalized,
    steadyStart,
    steadyEnd,
  );
  if (effectiveMu > 1e-5) {
    for (let lag = 1; lag <= rcDelayMax; lag++) {
      let dot = 0;
      let rr = 0;
      let tt = 0;
      let errSq = 0;
      const cnt = Math.max(1, steadyEnd - steadyStart);
      for (let i = steadyStart; i < steadyEnd; i++) {
        const r = normMsgAc[Math.max(0, i - lag)];
        const x = rcEnvRecoveredNormalized[i];
        dot += r * x;
        rr += r * r;
        tt += x * x;
        const d = x - r;
        errSq += d * d;
      }
      const corr = rr > 1e-12 && tt > 1e-12 ? dot / Math.sqrt(rr * tt) : 0;
      if (corr > bestRcStats.correlation) {
        const nmse = rr > 1e-12 ? errSq / rr : 0;
        bestRcStats = {
          correlation: Math.max(-1, Math.min(1, corr)),
          nmse,
          distortionPct: Math.sqrt(Math.max(0, nmse)) * 100,
          projRatio: rr > 1e-12 ? dot / rr : 0,
          refRms: Math.sqrt(rr / cnt),
          testRms: Math.sqrt(tt / cnt),
        };
      }
    }
  }

  let envPeakVal = 0;
  let envMinVal = Infinity;
  for (let i = steadyStart; i < steadyEnd; i++) {
    if (idealRectifiedEnvelope[i] > envPeakVal) envPeakVal = idealRectifiedEnvelope[i];
    if (idealRectifiedEnvelope[i] < envMinVal) envMinVal = idealRectifiedEnvelope[i];
  }

  const isUnmodulated = effectiveMu <= 1e-4;
  const envelopeMetrics: EnvelopeDetectorMetrics = {
    idealRecoveredAmpV: isUnmodulated
      ? 0
      : computePeakAbsWindow(idealEnvRecoveredNormalized, steadyStart, steadyEnd) *
        (attenLinear * effectiveCarrierAmp * effectiveMu),
    idealNmse: isUnmodulated ? 0 : idealStats.nmse,
    idealDistortionPct: isUnmodulated ? 0 : idealStats.distortionPct,
    idealCorrelation: isUnmodulated ? 0 : idealStats.correlation,
    rcRecoveredAmpV: isUnmodulated
      ? 0
      : computePeakAbsWindow(rcEnvRecoveredVolts, steadyStart, steadyEnd),
    rcNmse: isUnmodulated ? 0 : bestRcStats.nmse,
    rcDistortionPct: isUnmodulated ? 0 : bestRcStats.distortionPct,
    rcCorrelation: isUnmodulated ? 0 : bestRcStats.correlation,
    envelopePeakV: envPeakVal,
    envelopeMinV: envMinVal,
    isUnmodulated,
    hasInversionDistortion: envelopeMinSignedV < -1e-4,
    zeroCrossingCount: zeroCrossingTimesSec.length,
  };

  // Coherent Detector with interactive phase error phi in [-180, 180] deg
  // Exact textbook model:
  // r(t) = atten * Ac[1 + mu*m(t)] cos(wc*t) + n(t)
  // lo(t) = cos(wc*t + phi)
  // v_LPF(t) = (atten * Ac / 2) * [1 + mu*m(t)] * cos(phi)
  // v_rec(t) = (atten * Ac * mu / 2) * m_ac(t) * cos(phi)
  const phiRad = (coherentPhaseErrorDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phiRad);
  const absCosPhi = Math.abs(cosPhi);

  const loWaveform = new Float32Array(n);
  const coherentMixedPhi = new Float32Array(n);
  const cohSyncMixed = new Float32Array(n);
  const coherentMixedClean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const lo = Math.cos(2 * Math.PI * carrierHz * t + phiRad);
    const loSync = Math.cos(2 * Math.PI * carrierHz * t);
    loWaveform[i] = lo;
    coherentMixedPhi[i] = rxSignalForLab[i] * lo;
    coherentMixedClean[i] = attenLinear * amSignalExact[i] * lo;
    cohSyncMixed[i] = attenLinear * amSignalExact[i] * loSync;
  }

  const cohLpCutoffHz = Math.min(
    carrierHz * 0.65,
    Math.max(msgBwHz * 2.2, messageFreqHz * 3.0),
  );
  const cohLpFilter = (f: number) => {
    const af = Math.abs(f);
    return { re: 1 / Math.sqrt(1 + Math.pow(af / cohLpCutoffHz, 12)), im: 0 };
  };

  const coherentPreDcPhi = applyFrequencyDomainFilter(coherentMixedPhi, sampleRateHz, cohLpFilter);
  const cohPreDcClean = applyFrequencyDomainFilter(coherentMixedClean, sampleRateHz, cohLpFilter);
  const cohPreDcSync = applyFrequencyDomainFilter(cohSyncMixed, sampleRateHz, cohLpFilter);

  let cohMeanPhi = 0;
  let cohMeanClean = 0;
  let cohMeanSync = 0;
  for (let i = steadyStart; i < steadyEnd; i++) {
    cohMeanPhi += coherentPreDcPhi[i];
    cohMeanClean += cohPreDcClean[i];
    cohMeanSync += cohPreDcSync[i];
  }
  const steadyLen = Math.max(1, steadyEnd - steadyStart);
  cohMeanPhi /= steadyLen;
  cohMeanClean /= steadyLen;
  cohMeanSync /= steadyLen;

  const coherentPostDcPhi = new Float32Array(n);
  const coherentPostDcClean = new Float32Array(n);
  const coherentPostDcSync = new Float32Array(n);
  const coherentPostDcNormalized = new Float32Array(n);
  const cohNormDiv =
    effectiveMu > 1e-5 ? Math.max(1e-6, 0.5 * attenLinear * effectiveCarrierAmp * effectiveMu) : 1;

  for (let i = 0; i < n; i++) {
    coherentPostDcPhi[i] = coherentPreDcPhi[i] - cohMeanPhi;
    coherentPostDcClean[i] = cohPreDcClean[i] - cohMeanClean;
    coherentPostDcSync[i] = cohPreDcSync[i] - cohMeanSync;
    coherentPostDcNormalized[i] =
      effectiveMu > 1e-5 ? coherentPostDcPhi[i] / cohNormDiv : 0;
  }

  const cohRefStats = computeSignalComparisonStats(
    normMsgAc,
    coherentPostDcNormalized,
    steadyStart,
    steadyEnd,
  );
  // Scaled reference = cos(phi) * m_ac(t)
  const scaledRef = new Float32Array(n);
  for (let i = 0; i < n; i++) scaledRef[i] = normMsgAc[i] * cosPhi;
  const cohScaledStats = computeSignalComparisonStats(
    scaledRef,
    coherentPostDcNormalized,
    steadyStart,
    steadyEnd,
  );

  // Coherent output SNR (clean vs noisy)
  let cohSigPow = 0;
  let cohNoisePow = 0;
  for (let i = steadyStart; i < steadyEnd; i++) {
    cohSigPow += coherentPostDcClean[i] * coherentPostDcClean[i];
    const dn = coherentPostDcPhi[i] - coherentPostDcClean[i];
    cohNoisePow += dn * dn;
  }
  const cohOutSnrDb =
    noiseRmsV > 1e-6
      ? cohSigPow <= 1e-12
        ? -60
        : 10 * Math.log10(Math.max(1e-9, cohSigPow / Math.max(1e-14, cohNoisePow)))
      : 100;

  const theoCohAmpV = 0.5 * attenLinear * effectiveCarrierAmp * effectiveMu * absCosPhi;
  const measCohAmpV = isUnmodulated
    ? 0
    : computePeakAbsWindow(coherentPostDcPhi, steadyStart, steadyEnd);

  const coherentMetrics: CoherentDetectorMetrics = {
    phaseErrorDeg: coherentPhaseErrorDeg,
    cosPhi,
    absCosPhi,
    amplitudeLossPct: (1 - absCosPhi) * 100,
    theoreticalRecoveredAmpV: theoCohAmpV,
    measuredRecoveredAmpV: measCohAmpV,
    correlation: isUnmodulated || absCosPhi < 1e-4 ? 0 : cohRefStats.correlation,
    nmseToScaledRef: isUnmodulated || absCosPhi < 1e-4 ? 0 : cohScaledStats.nmse,
    outputSnrDb: cohOutSnrDb,
    isQuadratureNull: absCosPhi < 1e-3,
    isPhaseInverted: cosPhi < -1e-3,
    linearOvermodCapable: !isUnmodulated && absCosPhi >= 1e-3,
  };

  // Existing Section B comparison coherent detector (2*cos(wc*t) so Section B schema matches)
  const cohGainRestore =
    peakMsg / Math.max(1e-4, effectiveCarrierAmp * attenLinear * Math.max(0.05, effectiveMu));
  const coherentMixedSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    coherentMixedSamples[i] = rxRfSamples[i] * 2 * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
  }
  const cohLpHz = Math.min(carrierHz * 0.6, Math.max(msgBwHz * 1.4, messageFreqHz * 1.6));
  const cohLpf = applyFrequencyDomainFilter(coherentMixedSamples, sampleRateHz, (f) => ({
    re: 1 / Math.sqrt(1 + Math.pow(Math.abs(f) / cohLpHz, 8)),
    im: 0,
  }));
  let cohMean = 0;
  for (let i = steadyStart; i < steadyEnd; i++) cohMean += cohLpf[i];
  cohMean /= steadyLen;
  const coherentRecoveredSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    coherentRecoveredSamples[i] = (cohLpf[i] - cohMean) * cohGainRestore;
  }
  let cohDot = 0;
  let cohMm = 0;
  let cohRr = 0;
  for (let i = steadyStart; i < steadyEnd; i++) {
    cohDot += rawMsg[i] * coherentRecoveredSamples[i];
    cohMm += rawMsg[i] * rawMsg[i];
    cohRr += coherentRecoveredSamples[i] * coherentRecoveredSamples[i];
  }
  const cohRho =
    cohMm > 1e-12 && cohRr > 1e-12
      ? Math.max(-0.99999, Math.min(0.99999, cohDot / Math.sqrt(cohMm * cohRr)))
      : 0;
  const coherentGainRatio = cohMm > 1e-12 ? cohDot / cohMm : 0;
  const coherentSinadDb =
    cohRho > 0
      ? 10 * Math.log10((cohRho * cohRho) / Math.max(1e-12, 1 - cohRho * cohRho))
      : -20;

  // Power & Efficiency (exact general pulse formula + zero-mean exact formulas + FFT verification)
  const rOhm = Math.max(0.1, loadResistanceOhm);
  const mMean = momentsFormula.mean;
  const mSq = momentsFormula.meanSquare;
  const mVar = momentsFormula.variance;

  const carrierPowerW = (effectiveCarrierAmp * effectiveCarrierAmp) / (2 * rOhm);
  const effectiveCarrierPowerW =
    carrierPowerW * (1 + effectiveMu * mMean) * (1 + effectiveMu * mMean);
  const sidebandPowerW = carrierPowerW * effectiveMu * effectiveMu * mVar;
  const usbPowerW = sidebandPowerW / 2;
  const lsbPowerW = sidebandPowerW / 2;
  // Exact total power Pt = Pc [1 + 2*mu*m_bar + mu^2 * E[m^2]] = Pc_shifted + Psb
  const formulaTxPowerW = carrierPowerW * (1 + 2 * effectiveMu * mMean + effectiveMu * effectiveMu * mSq);
  const formulaEfficiencyPct =
    formulaTxPowerW > 1e-12 ? (sidebandPowerW / formulaTxPowerW) * 100 : 0;

  const timeDomainTotalPowerW =
    computeSamplePowerW(modulatedSamples.slice(0, integerPeriodEndIdx)) / rOhm;
  const fftSpecSpan = Math.max(msgBwHz * 3.5, messageFreqHz * 17);
  const fftPowers = measureAmFftPowers({
    samples: modulatedSamples,
    sampleRateHz,
    carrierHz,
    messageFreqHz,
    sidebandSpanHz: fftSpecSpan,
    loadResistanceOhm: rOhm,
  });

  const power: PowerBreakdownMetrics = {
    loadResistanceOhm: rOhm,
    carrierPowerW,
    effectiveCarrierPowerW,
    sidebandPowerW,
    usbPowerW,
    lsbPowerW,
    totalPowerW: formulaTxPowerW,
    efficiencyPct: formulaEfficiencyPct,
    timeDomainTotalPowerW,
    fftCarrierPowerW: fftPowers.carrierPowerW,
    fftUsbPowerW: fftPowers.usbPowerW,
    fftLsbPowerW: fftPowers.lsbPowerW,
    fftSidebandPowerW: fftPowers.sidebandPowerW,
    fftTotalPowerW: fftPowers.totalPowerW,
    fftEfficiencyPct:
      fftPowers.totalPowerW > 1e-12
        ? (fftPowers.sidebandPowerW / fftPowers.totalPowerW) * 100
        : 0,
    fftEnbw: fftPowers.enbw,
    zeroMeanFormulaValid: Math.abs(mMean) <= 1e-3,
  };

  // Multi-mu envelope comparison at mu = [0.5, 1.0, 1.2, 2.0]
  const multiMuComparison = [0.5, 1.0, 1.2, 2.0].map((muRef) => {
    const sEnv = new Float32Array(n);
    const mEnv = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const e = effectiveCarrierAmp * (1 + muRef * normMsg[i]);
      sEnv[i] = e;
      mEnv[i] = Math.abs(e);
    }
    return {
      mu: muRef,
      label: `μ = ${muRef.toFixed(1)}`,
      signedEnv: sEnv,
      magEnv: mEnv,
    };
  });

  // Legacy chain metrics (BPF responses, SNR, RC bounds, trapezoid)
  const txBpfMagResponse = new Float32Array(nonlinearSpec.freqHz.length);
  const rxBpfMagResponse = new Float32Array(nonlinearSpec.freqHz.length);
  for (let k = 0; k < nonlinearSpec.freqHz.length; k++) {
    const f = nonlinearSpec.freqHz[k];
    const dTx = Math.abs(Math.abs(f) - carrierHz) / bpfHalfBw;
    txBpfMagResponse[k] = modulatorMethod === 'direct' ? 1 : 1 / Math.sqrt(1 + Math.pow(dTx, 8));
    rxBpfMagResponse[k] = bpFilter(f).re;
  }

  let hAbsMax = 0;
  let hAbsMin = Infinity;
  let hSignedMax = -Infinity;
  let hSignedMin = Infinity;
  for (let i = steadyStart; i < steadyEnd; i++) {
    const aAbs = Math.abs(envelopeUpper[i]);
    if (aAbs > hAbsMax) hAbsMax = aAbs;
    if (aAbs < hAbsMin) hAbsMin = aAbs;
    const aSigned = signedEnvSamples[i];
    if (aSigned > hSignedMax) hSignedMax = aSigned;
    if (aSigned < hSignedMin) hSignedMin = aSigned;
  }
  const trapezoidEnvelopeMu =
    hAbsMax + hAbsMin > 1e-6 ? (hAbsMax - hAbsMin) / (hAbsMax + hAbsMin) : effectiveMu;
  const measuredMu =
    hSignedMax + hSignedMin > 1e-4
      ? (hSignedMax - hSignedMin) / (hSignedMax + hSignedMin)
      : trapezoidEnvelopeMu;

  const sigPassW = computeSamplePowerW(rxRfSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const rxCarrierPowerW = (effectiveCarrierAmp * attenLinear) ** 2 / 2;
  const preCnrDb = 10 * Math.log10(Math.max(1e-9, rxCarrierPowerW / noisePassW));
  const theoreticalNoisePassW = Math.max(
    1e-12,
    noiseRmsV * noiseRmsV * ((2 * rxPassHalfBw) / (sampleRateHz / 2)),
  );
  const formulaChannelSnrDb =
    10 *
    Math.log10(
      Math.max(1e-9, (formulaTxPowerW * rOhm * attenLinear * attenLinear) / theoreticalNoisePassW),
    );

  const fom =
    (effectiveMu * effectiveMu * mVar) / Math.max(1e-4, 1 + 2 * effectiveMu * mMean + effectiveMu * effectiveMu * mSq);
  const formulaOutputSnrDb =
    noiseRmsV > 1e-6
      ? 10 * Math.log10(Math.max(1e-9, (sigPassW / noisePassW) * 2 * fom))
      : 100;

  const audioBandW = Math.max(msgBwHz * 1.22, messageFreqHz * 1.25);
  const cleanW = applyCausalBiquadLowpass(cleanRecoveredSamples, sampleRateHz, audioBandW);
  const noisyW = applyCausalBiquadLowpass(recoveredSamples, sampleRateHz, audioBandW);
  let cleanSigW = 0;
  let noiseOutW = 0;
  for (let i = steadyStart; i < steadyEnd; i++) {
    cleanSigW += cleanW[i] * cleanW[i];
    const dn = noisyW[i] - cleanW[i];
    noiseOutW += dn * dn;
  }
  const outputSnrDb =
    noiseRmsV > 1e-6
      ? 10 * Math.log10(Math.max(1e-9, cleanSigW / Math.max(1e-12, noiseOutW)))
      : 100;

  const maxLag = Math.min(256, Math.floor(sampleRateHz * 0.0025));
  let bestRho = 0;
  let detectorGainRatio = isUnmodulated ? 0 : 1;
  if (!isUnmodulated) {
    bestRho = -1;
    for (let lag = 0; lag <= maxLag; lag++) {
      let dot = 0;
      let mm = 0;
      let rr = 0;
      for (let i = steadyStart; i < steadyEnd; i++) {
        const m = rawMsg[Math.max(0, i - lag)];
        const rec = recoveredSamples[i];
        dot += m * rec;
        mm += m * m;
        rr += rec * rec;
      }
      const rho = mm > 1e-12 && rr > 1e-12 ? dot / Math.sqrt(mm * rr) : 0;
      if (rho > bestRho) {
        bestRho = rho;
        detectorGainRatio = mm > 1e-12 ? dot / mm : 1;
      }
    }
  }
  const outputSinadDb = isUnmodulated
    ? -40
    : 10 * Math.log10((bestRho * bestRho) / Math.max(1e-12, 1 - bestRho * bestRho));

  const rcPeriodMinMs = (1 / Math.max(100, carrierHz)) * 1000;
  const rcMinMs = rcPeriodMinMs * 2.2;
  const clampedMuForSlope = Math.min(0.98, Math.max(0.12, effectiveMu));
  const rcMaxMs =
    (Math.sqrt(Math.max(0.02, 1 - clampedMuForSlope * clampedMuForSlope)) /
      (clampedMuForSlope * 2 * Math.PI * Math.max(10, messageFreqHz))) *
    1000;
  const rcRecommendedMs = Math.sqrt(rcMinMs * rcMaxMs);
  const rcStatus: ConventionalAmResult['rcStatus'] =
    rcTimeMs < rcMinMs ? 'too-fast' : rcTimeMs > rcMaxMs ? 'diagonal-clipping' : 'optimal';
  const detectorDiagnostic: ConventionalAmResult['detectorDiagnostic'] =
    effectiveMu > 1.0 ? 'over-modulated' : rcStatus;

  const rcCurveMu: number[] = [];
  const rcCurveMaxMs: number[] = [];
  const rcCurveLowerMs: number[] = [];
  for (let m = 0.1; m <= 0.98; m += 0.04) {
    rcCurveMu.push(Number(m.toFixed(2)));
    const maxV =
      (Math.sqrt(Math.max(0.01, 1 - m * m)) / (m * 2 * Math.PI * Math.max(10, messageFreqHz))) *
      1000;
    rcCurveMaxMs.push(Number(Math.min(12, maxV).toFixed(3)));
    rcCurveLowerMs.push(Number(rcMinMs.toFixed(3)));
  }

  const baseChain: StageChainEntry[] = [
    makeStageEntry(
      'am-msg',
      'Message m(t)',
      `Baseband (W = ${msgBwHz.toFixed(0)} Hz)`,
      'message',
      timeAxisSec,
      rawMsg,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Original baseband information signal before modulation. Its normalized shape, mean, and variance govern both envelope limits and sideband power efficiency.',
        formulaTex: 'm(t),\\quad B_{\\text{base}} = W',
        keyInsight: `Peak |m(t)| = ${peakMsg.toFixed(2)} V, mean m̄ = ${mMean.toFixed(2)}, RMS = ${(momentsFormula.rms * peakMsg).toFixed(2)} V.`,
      },
    ),
  ];

  if (modulatorMethod === 'square-law') {
    baseChain.push(
      makeStageEntry(
        'am-sum',
        'Linear Summer',
        'vi = Ac cos + m(t)',
        'carrier',
        timeAxisSec,
        summerSamples,
        sampleRateHz,
        undefined,
        undefined,
        {
          explanation:
            'Adds the unmodulated carrier Ac cos(2πfct) and the message m(t) linearly—no sidebands exist yet, just two separate spectral bands.',
          formulaTex: 'v_i(t) = A_c\\cos(2\\pi f_c t) + m(t)',
          keyInsight: 'Linear addition creates zero cross-products; the nonlinear device next creates the AM sidebands.',
        },
      ),
      makeStageEntry(
        'am-nl',
        isCubicActive ? 'Cubic Nonlinear Device' : 'Square-Law Device',
        isCubicActive
          ? `a1=${a1Coeff.toFixed(1)}, a2=${a2Coeff.toFixed(2)}, a3=${a3Coeff.toFixed(2)}`
          : `a1=${a1Coeff.toFixed(1)}, a2=${a2Coeff.toFixed(2)} (a3=0)`,
        'carrier',
        timeAxisSec,
        nonlinearRawSamples,
        sampleRateHz,
        undefined,
        undefined,
        {
          explanation: isCubicActive
            ? 'Nonideal cubic nonlinearity vo = a1·vi + a2·vi² + a3·vi³ alters the carrier gain, generates 3rd-order intermodulation at fc ± 2fm inside the AM band, and adds a 3fc harmonic.'
            : 'Passes vi(t) through an ideal quadratic transfer vo = a1·vi + a2·vi². Squaring creates the wanted 2·a2·Ac·m(t)cos(ωct) product plus unwanted baseband a2·m²(t) (0..2W) and a 2fc harmonic.',
          formulaTex: isCubicActive
            ? 'v_o = a_1 v_i + a_2 v_i^2 + a_3 v_i^3'
            : 'v_o = a_1 v_i + a_2 v_i^2 \\supset a_1 A_c\\!\\left[1 + \\frac{2a_2}{a_1}m(t)\\right]\\!\\cos\\omega_c t',
          keyInsight: isCubicActive
            ? `Cubic a3=${a3Coeff.toFixed(2)} shifts carrier to ${effectiveCarrierAmp.toFixed(2)} V and creates fc±2fm IMD (${cubicImd2fmAmpV.toFixed(3)} V) + 3fc (${cubicThirdHarmonicAmpV.toFixed(3)} V).`
            : `ka = 2a2/a1 = ${effectiveKa.toFixed(2)} V⁻¹ → μ = ${effectiveMu.toFixed(2)}.`,
        },
      ),
      makeStageEntry(
        'am-mod',
        'Bandpass Filter (fc)',
        `BW = ${bpfBandwidthHz.toFixed(0)} Hz`,
        'modulated',
        timeAxisSec,
        modulatedSamples,
        sampleRateHz,
        envelopeUpper,
        envelopeLower,
        {
          explanation:
            'Bandpass filter centered at fc passes the AM band while rejecting baseband m, m² (0..2W) and high harmonics (2fc, 3fc).',
          formulaTex: 's_{\\text{AM}}(t) = A_{c,\\text{eff}}\\left[1 + k_a m(t)\\right]\\cos(2\\pi f_c t)',
          keyInsight:
            effectiveMu > 1
              ? 'Overmodulation (μ > 1): signed envelope crosses zero and reverses carrier phase by 180°!'
              : 'Envelope tracks 1 + ka·m(t) cleanly.',
        },
      ),
    );
  } else if (modulatorMethod === 'switching') {
    baseChain.push(
      makeStageEntry(
        'am-sum',
        'Summer v1(t)',
        'Ac cos + m(t)',
        'carrier',
        timeAxisSec,
        summerSamples,
        sampleRateHz,
        undefined,
        undefined,
        {
          explanation:
            'Sums large carrier Ac cos(2πfct) (Ac ≫ |m(t)|) with message m(t) so carrier polarity governs when the diode conducts.',
          formulaTex: 'v_1(t) = A_c\\cos(2\\pi f_c t) + m(t),\\quad A_c \\gg |m(t)|',
          keyInsight:
            carrierAmpV < peakMsg * 1.4
              ? 'Ac is close to |m(t)|: diode switching loses clean periodicity!'
              : 'Ac dominates polarity, driving clean periodic diode switching.',
        },
      ),
      makeStageEntry(
        'am-sw',
        'Diode Switch v2(t)',
        `Vγ = ${diodeThresholdV.toFixed(2)} V (D=${(switchingDutyCycle * 100).toFixed(0)}%)`,
        'carrier',
        timeAxisSec,
        nonlinearRawSamples,
        sampleRateHz,
        undefined,
        undefined,
        {
          explanation:
            'Forward-biased when v1 ≥ Vγ and off when v1 < Vγ, multiplying v1(t) − Vγ by switching train p(t).',
          formulaTex: 'p(t) = D + \\sum_{n=1}^{\\infty}\\frac{2}{n\\pi}\\sin(n\\pi D)\\cos(2\\pi n f_c t)',
          keyInsight: `Duty D=${(switchingDutyCycle * 100).toFixed(1)}%, Ac_eff=${effectiveCarrierAmp.toFixed(2)} V, μ=${effectiveMu.toFixed(2)}.`,
        },
      ),
      makeStageEntry(
        'am-mod',
        'Bandpass Filter (fc)',
        `BW = ${bpfBandwidthHz.toFixed(0)} Hz`,
        'modulated',
        timeAxisSec,
        modulatedSamples,
        sampleRateHz,
        envelopeUpper,
        envelopeLower,
        {
          explanation:
            'Extracts only the fundamental fc component from the switched half-wave train.',
          formulaTex:
            'v_o|_{f_c} = A_{c,\\text{eff}}(V_\\gamma)\\left[1 + k_a(V_\\gamma)m(t)\\right]\\cos(2\\pi f_c t)',
          keyInsight: `Output carrier amplitude = ${effectiveCarrierAmp.toFixed(2)} V.`,
        },
      ),
    );
  } else {
    baseChain.push(
      makeStageEntry(
        'am-mod',
        'AM Modulator',
        `μ = ${effectiveMu.toFixed(2)}`,
        'modulated',
        timeAxisSec,
        modulatedSamples,
        sampleRateHz,
        envelopeUpper,
        envelopeLower,
        {
          explanation:
            'Direct mathematical AM equation s(t) = Ac[1 + μ·m_n(t)]cos(2πfct) across μ ∈ [0, 2].',
          formulaTex: 's(t) = A_c[1 + \\mu m_n(t)]\\cos(2\\pi f_c t)',
          keyInsight:
            effectiveMu > 1
              ? 'Overmodulation (μ > 1): signed envelope crosses zero and flips carrier phase 180°.'
              : effectiveMu <= 1e-4
              ? 'Unmodulated carrier (μ = 0): zero sideband power.'
              : 'Clean positive envelope Ac[1 + μ·m_n(t)].',
        },
      ),
    );
  }

  baseChain.push(
    makeStageEntry(
      'am-ch',
      'Channel + Rx BPF',
      `-${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(3)} V`,
      'noise',
      timeAxisSec,
      rxRfSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Applies channel attenuation α and additive white Gaussian noise followed by an RF/IF bandpass filter around fc.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{AM}}(t) + n_{\\text{BPF}}(t)',
        keyInsight:
          noiseRmsV > 1e-6
            ? `Pre-detection SNR = ${channelSnrDb.toFixed(1)} dB.`
            : 'Noise-free channel.',
      },
    ),
    makeStageEntry(
      'am-rect',
      'Diode Rectifier',
      'Half-wave max(0, r)',
      'carrier',
      timeAxisSec,
      rectifiedSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Conducts on positive RF carrier half-cycles and tracks |1 + μ·m_n(t)| without needing a local oscillator.',
        formulaTex: 'v_{\\text{rect}}(t) = \\max\\!\\big(0,\\, r(t)\\big)',
        keyInsight:
          effectiveMu > 1
            ? 'Overmodulation failure: negative envelopes fold upward as Ac|1 + μ·m_n(t)|.'
            : 'Passive rectification restores baseband envelope energy.',
      },
    ),
    makeStageEntry(
      'am-rc',
      'RC Envelope Filter',
      `RC = ${rcTimeMs.toFixed(2)} ms (${rcStatus})`,
      'carrier',
      timeAxisSec,
      rcOutSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Capacitor charges to carrier peaks and discharges exponentially through R between peaks.',
        formulaTex: '\\frac{1}{f_c} \\ll RC \\le \\frac{\\sqrt{1 - \\mu^2}}{\\mu\\,2\\pi f_m}',
        keyInsight:
          rcStatus === 'too-fast'
            ? 'RC too small: carrier ripple leaks through.'
            : rcStatus === 'diagonal-clipping'
            ? 'RC too large: diagonal clipping lags falling slopes.'
            : 'RC sits inside the valid design window.',
      },
    ),
    makeStageEntry(
      'am-out',
      'DC Block + Audio Out',
      'Recovered m̂(t)',
      'recovered',
      timeAxisSec,
      recoveredSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Series DC-blocking capacitor removes the steady carrier pedestal so only zero-mean message variation reaches the load.',
        formulaTex: '\\hat{m}(t) \\propto v_{\\text{RC}}(t) - \\overline{v_{\\text{RC}}}',
        keyInsight: isUnmodulated
          ? 'μ = 0: envelope is constant Ac; no message information exists.'
          : effectiveMu > 1
          ? `Envelope folding distortion (μ = ${effectiveMu.toFixed(2)} > 1): SINAD = ${outputSinadDb.toFixed(1)} dB.`
          : `Envelope correlation ρ = ${envelopeMetrics.rcCorrelation.toFixed(3)}, distortion = ${envelopeMetrics.rcDistortionPct.toFixed(1)}%.`,
      },
    ),
  );

  const trapLen = 1024;
  const trapezoidX = rawMsg.slice(0, trapLen);
  const trapezoidY = modulatedSamples.slice(0, trapLen);

  const chain: ConventionalAmResult = {
    sampleRateHz,
    stages: baseChain,
    modulatorMethod,
    messageSamples: rawMsg,
    carrierSamples,
    summerSamples,
    nonlinearRawSamples,
    switchingPulseSamples,
    modulatedSamples,
    rxRfSamples,
    recoveredSamples,
    envelopeUpper,
    envelopeLower,
    nonlinearSpecFreqHz: nonlinearSpec.freqHz,
    nonlinearSpecMagV: nonlinearSpec.magV,
    nlTransferVi,
    nlTransferVo,
    trapezoidX,
    trapezoidY,
    effectiveCarrierAmp,
    effectiveKa,
    effectiveMu,
    measuredMu,
    trapezoidEnvelopeMu,
    hasSpectralOverlap,
    messageBwHz: msgBwHz,
    measuredMsgBw99Hz,
    bpfCenterHz: carrierHz,
    bpfBandwidthHz,
    loadResistanceOhm: rOhm,
    totalTxPowerW: timeDomainTotalPowerW,
    formulaTxPowerW,
    carrierPowerW,
    sidebandPowerW,
    usbPowerW,
    lsbPowerW,
    efficiencyPct: formulaEfficiencyPct,
    formulaEfficiencyPct,
    transmissionBwHz: 2 * msgBwHz,
    channelSnrDb,
    formulaChannelSnrDb,
    preCnrDb,
    outputSnrDb,
    formulaOutputSnrDb,
    outputSinadDb,
    detectorGainRatio,
    rcPeriodMinMs,
    rcMinMs,
    rcMaxMs,
    rcRecommendedMs,
    rcStatus,
    detectorDiagnostic,
    rcCurveMu,
    rcCurveMaxMs,
    rcCurveLowerMs,
    isCubicActive,
    cubicCarrierShiftV,
    cubicImd2fmAmpV,
    cubicThirdHarmonicAmpV,
    switchingDutyCycle,
    switchingFourierCoeffs,
    txBpfMagResponse,
    rxBpfMagResponse,
    rxBpfHalfBwHz: rxPassHalfBw,
    rectifiedSamples,
    rcOutSamples,
    dcBlockedSamples,
    coherentMixedSamples,
    coherentRecoveredSamples,
    coherentSinadDb,
    coherentGainRatio,
  };

  return {
    chain,
    waveform,
    pulseDutyCycle,
    pulsePolarity,
    regime: classifyModulationIndex(effectiveMu),
    sampleRateHz,
    timeAxisSec,
    messageNormalized: normMsg,
    carrierReference: carrierSamples,
    amSignalExact,
    signedEnvelope,
    upperEnvelopeMag,
    lowerEnvelopeMag,
    negativeSignedEnvelope,
    inversionMask,
    zeroCrossingTimesSec,
    envelopeMaxV,
    envelopeMinSignedV,
    envelopeMinMagV,
    momentsFormula,
    momentsMeasured,
    rxSignalForLab,
    idealRectifiedEnvelope,
    idealEnvRecoveredNormalized,
    rcDetectorEnvelope,
    rcEnvRecoveredNormalized,
    rcEnvRecoveredVolts,
    envelopeMetrics,
    loWaveform,
    coherentMixedPhi,
    coherentPreDcPhi,
    coherentPostDcPhi,
    coherentPostDcSync,
    coherentPostDcNormalized,
    coherentMetrics,
    power,
    rfSpectrumFreqHz: fftPowers.freqHz,
    rfSpectrumMagV: fftPowers.magV,
    multiMuComparison,
  };
}

/**
 * Evaluates theoretical & measured curves across mu in [0, 2] for Efficiency,
 * Power components, and Envelope vs Coherent Detector performance.
 */
export function evaluateModulationIndexSweep(options: {
  waveform: ConventionalAmWaveform;
  pulseDutyCycle?: number;
  pulsePolarity?: PulsePolarity;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  rcTimeMs: number;
  loadResistanceOhm: number;
  coherentPhaseErrorDeg?: number;
}): ModulationSweepData {
  const {
    waveform,
    pulseDutyCycle = 0.35,
    pulsePolarity = 'bipolar',
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    rcTimeMs,
    loadResistanceOhm,
    coherentPhaseErrorDeg = 0,
  } = options;

  const rOhm = Math.max(0.1, loadResistanceOhm);
  const pc = (carrierAmpV * carrierAmpV) / (2 * rOhm);
  const activeMoments = getTheoreticalNormalizedMoments({
    waveform,
    pulseDutyCycle,
    pulsePolarity,
  });

  const muAxis: number[] = [];
  const etaSinusoidPct: number[] = [];
  const etaSquarePct: number[] = [];
  const etaTrianglePct: number[] = [];
  const etaActiveWaveformPct: number[] = [];
  const powerCarrierW: number[] = [];
  const powerSidebandW: number[] = [];
  const powerUsbW: number[] = [];
  const powerLsbW: number[] = [];
  const powerTotalW: number[] = [];
  const envCorrelation: number[] = [];
  const cohCorrelation: number[] = [];
  const envNmse: number[] = [];
  const cohNmse: number[] = [];
  const envDistortionPct: number[] = [];
  const cohDistortionPct: number[] = [];
  const envRecoveredAmpV: number[] = [];
  const cohRecoveredAmpV: number[] = [];

  for (let step = 0; step <= 40; step++) {
    const mu = Number((step * 0.05).toFixed(2));
    muAxis.push(mu);

    const muSq = mu * mu;
    etaSinusoidPct.push((muSq / (2 + muSq)) * 100);
    etaSquarePct.push((muSq / (1 + muSq)) * 100);
    etaTrianglePct.push((muSq / (3 + muSq)) * 100);

    const pCarEff = pc * (1 + mu * activeMoments.mean) ** 2;
    const pSb = pc * muSq * activeMoments.variance;
    const pTot = pc * (1 + 2 * mu * activeMoments.mean + muSq * activeMoments.meanSquare);

    powerCarrierW.push(pCarEff);
    powerSidebandW.push(pSb);
    powerUsbW.push(pSb / 2);
    powerLsbW.push(pSb / 2);
    powerTotalW.push(pTot);
    etaActiveWaveformPct.push(pTot > 1e-12 ? (pSb / pTot) * 100 : 0);

    const res = evaluateConventionalAmLab({
      waveform,
      pulseDutyCycle,
      pulsePolarity,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      modulationIndex: mu,
      attenuationDb: 0,
      noiseRmsV: 0,
      rcTimeMs,
      coherentPhaseErrorDeg,
      modulatorMethod: 'direct',
      loadResistanceOhm: rOhm,
    });

    envCorrelation.push(res.envelopeMetrics.idealCorrelation);
    cohCorrelation.push(res.coherentMetrics.correlation);
    envNmse.push(res.envelopeMetrics.idealNmse);
    cohNmse.push(res.coherentMetrics.nmseToScaledRef);
    envDistortionPct.push(res.envelopeMetrics.idealDistortionPct);
    cohDistortionPct.push(res.coherentMetrics.nmseToScaledRef > 0 ? Math.sqrt(res.coherentMetrics.nmseToScaledRef) * 100 : 0);
    envRecoveredAmpV.push(res.envelopeMetrics.idealRecoveredAmpV);
    cohRecoveredAmpV.push(res.coherentMetrics.measuredRecoveredAmpV);
  }

  return {
    muAxis,
    etaSinusoidPct,
    etaSquarePct,
    etaTrianglePct,
    etaActiveWaveformPct,
    powerCarrierW,
    powerSidebandW,
    powerUsbW,
    powerLsbW,
    powerTotalW,
    envCorrelation,
    cohCorrelation,
    envNmse,
    cohNmse,
    envDistortionPct,
    cohDistortionPct,
    envRecoveredAmpV,
    cohRecoveredAmpV,
  };
}

/**
 * Evaluates coherent phase-error response curves across phi in [-180, +180] deg.
 */
export function evaluateCoherentPhaseSweep(options: {
  waveform: ConventionalAmWaveform;
  pulseDutyCycle?: number;
  pulsePolarity?: PulsePolarity;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  modulationIndex: number;
  rcTimeMs: number;
}): PhaseSweepData {
  const phiDegAxis: number[] = [];
  const signedCosPhi: number[] = [];
  const absCosPhi: number[] = [];

  for (let deg = -180; deg <= 180; deg += 5) {
    phiDegAxis.push(deg);
    const c = Math.cos((deg * Math.PI) / 180);
    signedCosPhi.push(c);
    absCosPhi.push(Math.abs(c));
  }

  const sampledCheckPhiDeg = [-180, -90, 0, 30, 60, 90, 180];
  const sampledMeasuredSignedRatio = sampledCheckPhiDeg.map((deg) => {
    const res = evaluateConventionalAmLab({
      ...options,
      attenuationDb: 0,
      noiseRmsV: 0,
      coherentPhaseErrorDeg: deg,
      modulatorMethod: 'direct',
    });
    const normSync = new Float32Array(res.coherentPostDcSync.length);
    const div =
      res.chain.effectiveMu > 1e-5
        ? Math.max(1e-6, 0.5 * options.carrierAmpV * res.chain.effectiveMu)
        : 1;
    for (let i = 0; i < normSync.length; i++) {
      normSync[i] = res.coherentPostDcSync[i] / div;
    }
    const start = Math.floor(normSync.length * 0.2);
    const end = Math.floor(normSync.length * 0.85);
    let dot = 0;
    let rr = 0;
    for (let i = start; i < end; i++) {
      dot += normSync[i] * res.coherentPostDcNormalized[i];
      rr += normSync[i] * normSync[i];
    }
    return rr > 1e-12 ? dot / rr : 0;
  });

  return {
    phiDegAxis,
    signedCosPhi,
    absCosPhi,
    sampledCheckPhiDeg,
    sampledMeasuredSignedRatio,
  };
}

/**
 * Carrier phase (phi) & frequency (Delta f) mismatch evaluator supporting all Conventional AM waveforms.
 */
export function evaluateConventionalAmCarrierErrorsLab(options: {
  waveform: ConventionalAmWaveform;
  pulseDutyCycle?: number;
  pulsePolarity?: PulsePolarity;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  modulationIndex: number;
  rcTimeMs: number;
  phaseOffsetDeg: number;
  freqOffsetHz: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}): ConventionalAmCarrierErrorResult {
  const {
    waveform,
    pulseDutyCycle = 0.35,
    pulsePolarity = 'bipolar',
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    modulationIndex,
    rcTimeMs,
    phaseOffsetDeg,
    freqOffsetHz,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz = 900,
  } = options;

  const n = 2048;
  const maxCarrierReach = carrierHz + Math.abs(freqOffsetHz) + Math.max(messageFreqHz * 4, 800);
  const sampleRateHz = planSampleRateHz(maxCarrierReach, 5.5, 65536);
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const {
    rawSamples: rawMsg,
    normalizedSamples: normMsg,
    bandwidthHz: msgBwHz,
  } = synthesizeConventionalAmMessage({
    waveform,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    pulseDutyCycle,
    pulsePolarity,
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
  });

  let peakMsg = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(rawMsg[i]);
    if (a > peakMsg) peakMsg = a;
  }

  const phiRad = (phaseOffsetDeg * Math.PI) / 180;
  const fShifted = Math.max(200, carrierHz + freqOffsetHz);

  const originalAmSamples = new Float32Array(n);
  const originalEnvelope = new Float32Array(n);
  const phaseShiftRxSamples = new Float32Array(n);
  const phaseShiftEnvelope = new Float32Array(n);
  const freqOffsetRxSamples = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const envSigned = carrierAmpV * (1 + modulationIndex * normMsg[i]);
    originalEnvelope[i] = Math.abs(envSigned);
    phaseShiftEnvelope[i] = Math.abs(envSigned);
    originalAmSamples[i] = envSigned * Math.cos(2 * Math.PI * carrierHz * t);
    phaseShiftRxSamples[i] = envSigned * Math.cos(2 * Math.PI * carrierHz * t + phiRad);
    freqOffsetRxSamples[i] = envSigned * Math.cos(2 * Math.PI * fShifted * t + phiRad);
  }

  const rxBpfHalfBwHz = Math.max(msgBwHz * 1.22, messageFreqHz * 1.25);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / rxBpfHalfBwHz;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };

  const idealFiltered = applyFrequencyDomainFilter(originalAmSamples, sampleRateHz, bpFilter);
  const phaseFiltered = applyFrequencyDomainFilter(phaseShiftRxSamples, sampleRateHz, bpFilter);
  const freqOffsetFilteredSamples = applyFrequencyDomainFilter(freqOffsetRxSamples, sampleRateHz, bpFilter);

  const hBuf = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(freqOffsetFilteredSamples, hBuf, wRe, wIm);
  const freqOffsetEnvelope = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    freqOffsetEnvelope[i] = Math.hypot(freqOffsetFilteredSamples[i], hBuf[i]);
  }

  const rcSec = Math.max(1e-5, rcTimeMs * 1e-3);
  const decay = Math.exp(-dt / rcSec);
  const steadyStart = Math.floor(n * 0.2);
  const steadyEnd = Math.floor(n * 0.85);
  const gainRestore = peakMsg / Math.max(1e-4, carrierAmpV * Math.max(0.05, modulationIndex));
  const postRcLpHz = Math.max(msgBwHz * 2.0, carrierHz * 0.45);
  const cohLpHz = Math.min(carrierHz * 0.6, Math.max(msgBwHz * 1.4, messageFreqHz * 1.6));

  const runEnv = (rfIn: Float32Array): Float32Array => {
    const rcOut = new Float32Array(n);
    let vc = Math.max(0, rfIn[0]);
    for (let i = 0; i < n; i++) {
      const vin = rfIn[i] > 0 ? rfIn[i] : 0;
      vc = vin >= vc ? vin : vc * decay;
      rcOut[i] = vc;
    }
    let mean = 0;
    for (let i = steadyStart; i < steadyEnd; i++) mean += rcOut[i];
    mean /= Math.max(1, steadyEnd - steadyStart);
    const ac = new Float32Array(n);
    for (let i = 0; i < n; i++) ac[i] = (rcOut[i] - mean) * gainRestore;
    const lp1 = applyCausalBiquadLowpass(ac, sampleRateHz, postRcLpHz);
    return applyCausalBiquadLowpass(lp1, sampleRateHz, postRcLpHz);
  };

  const runCoh = (rfIn: Float32Array): Float32Array => {
    const mixed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      mixed[i] = rfIn[i] * 2 * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
    }
    const lp = applyFrequencyDomainFilter(mixed, sampleRateHz, (f) => ({
      re: 1 / Math.sqrt(1 + Math.pow(Math.abs(f) / cohLpHz, 8)),
      im: 0,
    }));
    let mean = 0;
    for (let i = steadyStart; i < steadyEnd; i++) mean += lp[i];
    mean /= Math.max(1, steadyEnd - steadyStart);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = (lp[i] - mean) * gainRestore;
    return out;
  };

  const envOutIdeal = runEnv(idealFiltered);
  const envOutPhaseShift = runEnv(phaseFiltered);
  const envOutFreqOffset = runEnv(freqOffsetFilteredSamples);

  const cohOutIdeal = runCoh(idealFiltered);
  const cohOutPhaseShift = runCoh(phaseFiltered);
  const cohOutFreqOffset = runCoh(freqOffsetFilteredSamples);

  const rms = (arr: Float32Array) => {
    let s = 0;
    for (let i = steadyStart; i < steadyEnd; i++) s += arr[i] * arr[i];
    return Math.sqrt(s / Math.max(1, steadyEnd - steadyStart));
  };
  const signedProj = (ref: Float32Array, test: Float32Array) => {
    let dot = 0;
    let rr = 0;
    for (let i = steadyStart; i < steadyEnd; i++) {
      dot += ref[i] * test[i];
      rr += ref[i] * ref[i];
    }
    return rr > 1e-12 ? dot / rr : 0;
  };
  const corr = (ref: Float32Array, test: Float32Array) => {
    let dot = 0;
    let rr = 0;
    let tt = 0;
    for (let i = steadyStart; i < steadyEnd; i++) {
      dot += ref[i] * test[i];
      rr += ref[i] * ref[i];
      tt += test[i] * test[i];
    }
    return rr > 1e-12 && tt > 1e-12 ? dot / Math.sqrt(rr * tt) : 0;
  };

  const envIdealRms = Math.max(1e-6, rms(envOutIdeal));
  const envPhaseAmpRatio = rms(envOutPhaseShift) / envIdealRms;
  const envFreqAmpRatio = rms(envOutFreqOffset) / envIdealRms;
  const cohPhaseAmpRatio = signedProj(cohOutIdeal, cohOutPhaseShift);
  const cohPhaseTheoryCos = Math.cos(phiRad);
  const cohFreqCorr = corr(cohOutIdeal, cohOutFreqOffset);

  const prePow = Math.max(1e-9, computeSamplePowerW(freqOffsetRxSamples.slice(steadyStart, steadyEnd)));
  const postPow = computeSamplePowerW(freqOffsetFilteredSamples.slice(steadyStart, steadyEnd));
  const passbandRetentionPct = Math.max(0, Math.min(100, (postPow / prePow) * 100));

  const idealSpec = computeStageSpectrum(originalAmSamples, sampleRateHz);
  const shiftedSpec = computeStageSpectrum(freqOffsetRxSamples, sampleRateHz);
  const rxBpfMagResponse = new Float32Array(idealSpec.freqHz.length);
  for (let k = 0; k < idealSpec.freqHz.length; k++) {
    rxBpfMagResponse[k] = bpFilter(idealSpec.freqHz[k]).re;
  }

  return {
    sampleRateHz,
    timeAxisSec,
    freqHz: idealSpec.freqHz,
    originalAmSamples,
    originalEnvelope,
    phaseShiftRxSamples,
    phaseShiftEnvelope,
    freqOffsetRxSamples,
    freqOffsetFilteredSamples,
    freqOffsetEnvelope,
    idealSpecMagV: idealSpec.magV,
    shiftedSpecMagV: shiftedSpec.magV,
    rxBpfMagResponse,
    envOutIdeal,
    envOutPhaseShift,
    envOutFreqOffset,
    cohOutIdeal,
    cohOutPhaseShift,
    cohOutFreqOffset,
    envPhaseAmpRatio,
    cohPhaseAmpRatio,
    cohPhaseTheoryCos,
    envFreqAmpRatio,
    cohFreqCorr,
    passbandRetentionPct,
    rxBpfHalfBwHz,
    rxCenterHz: carrierHz,
  };
}

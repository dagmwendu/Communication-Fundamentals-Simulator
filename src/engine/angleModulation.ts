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
  type StageChainEntry,
} from './amplitudeModulation';
import type { SignalRole } from '../constants/palette';

function makeAngleStage(
  id: string,
  label: string,
  subtitle: string,
  role: SignalRole,
  timeAxisSec: Float32Array,
  timeSamples: Float32Array,
  sampleRateHz: number,
  envelopeUpper?: Float32Array,
  envelopeLower?: Float32Array,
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
  };
}

/**
 * Bessel function of the first kind J_n(x) computed via Miller downward recurrence
 * for full IEEE-754 accuracy across small and large modulation indices.
 */
export function besselJn(n: number, x: number): number {
  const absN = Math.abs(Math.trunc(n));
  if (Math.abs(x) < 1e-12) {
    return absN === 0 ? 1 : 0;
  }
  const absX = Math.abs(x);
  const mStart = Math.max(44, absN + Math.ceil(absX * 2) + 28);
  let jNext = 0;
  let jCurr = 1e-30;
  const vals = new Float64Array(absN + 1);
  let normSum = 0;

  for (let k = mStart; k >= 1; k--) {
    const jPrev = (2 * k * jCurr) / absX - jNext;
    jNext = jCurr;
    jCurr = jPrev;
    if (k - 1 <= absN) {
      vals[k - 1] = jCurr;
    }
    if ((k - 1) > 0 && (k - 1) % 2 === 0) {
      normSum += 2 * jCurr;
    } else if (k - 1 === 0) {
      normSum += jCurr;
    }
    // Re-scale periodically to avoid overflow on large orders
    if (Math.abs(jCurr) > 1e20) {
      jCurr *= 1e-20;
      jNext *= 1e-20;
      normSum *= 1e-20;
      for (let r = 0; r <= absN; r++) vals[r] *= 1e-20;
    }
  }

  const scale = Math.abs(normSum) > 1e-40 ? 1 / normSum : 1;
  let res = vals[absN] * scale;
  if (n < 0 && absN % 2 === 1) res = -res;
  if (x < 0 && absN % 2 === 1) res = -res;
  return res;
}

/**
 * Measure two-sided passband bandwidth centered at carrierHz containing targetFrac (e.g. 0.98 or 0.99)
 * of total power inside [carrierHz - searchHalfHz, carrierHz + searchHalfHz].
 */
export function measureCenteredPowerBandwidthHz(
  freqHz: Float32Array,
  magV: Float32Array,
  carrierHz: number,
  searchHalfHz: number,
  targetFrac: number,
): number {
  if (freqHz.length < 2) return 0;
  const df = freqHz[1] - freqHz[0];
  const centerIdx = Math.round(carrierHz / Math.max(1e-6, df));
  const maxBins = Math.min(
    Math.floor(searchHalfHz / Math.max(1e-6, df)),
    freqHz.length - 1 - Math.max(0, centerIdx),
  );

  let totalPow = 0;
  for (let offset = 0; offset <= maxBins; offset++) {
    const lo = centerIdx - offset;
    const hi = centerIdx + offset;
    if (offset === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) {
        totalPow += magV[centerIdx] * magV[centerIdx];
      }
    } else {
      if (lo >= 0 && lo < magV.length) totalPow += magV[lo] * magV[lo];
      if (hi >= 0 && hi < magV.length) totalPow += magV[hi] * magV[hi];
    }
  }

  if (totalPow <= 1e-18) return 0;
  const targetPow = totalPow * targetFrac;
  let cum = 0;
  for (let offset = 0; offset <= maxBins; offset++) {
    const lo = centerIdx - offset;
    const hi = centerIdx + offset;
    if (offset === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) {
        cum += magV[centerIdx] * magV[centerIdx];
      }
    } else {
      if (lo >= 0 && lo < magV.length) cum += magV[lo] * magV[lo];
      if (hi >= 0 && hi < magV.length) cum += magV[hi] * magV[hi];
    }
    if (cum >= targetPow) {
      return Math.max(df * 2, 2 * offset * df);
    }
  }
  return 2 * maxBins * df;
}

/**
 * Demodulate instantaneous frequency deviation (Hz above carrierHz) via analytic Hilbert quadrature.
 */
function demodulateInstantaneousFreqHz(
  rfSamples: Float32Array,
  sampleRateHz: number,
  carrierHz: number,
): Float32Array {
  const n = rfSamples.length;
  const hilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(rfSamples, hilb, wRe, wIm);

  const instFreqOffset = new Float32Array(n);
  const dt = 1 / sampleRateHz;
  let prevAngle = Math.atan2(hilb[0], rfSamples[0]);

  for (let i = 1; i < n; i++) {
    const angle = Math.atan2(hilb[i], rfSamples[i]);
    let dAngle = angle - prevAngle;
    while (dAngle > Math.PI) dAngle -= 2 * Math.PI;
    while (dAngle < -Math.PI) dAngle += 2 * Math.PI;
    prevAngle = angle;
    const fInst = dAngle / (2 * Math.PI * dt);
    instFreqOffset[i] = fInst - carrierHz;
  }
  instFreqOffset[0] = instFreqOffset[1] ?? 0;
  return instFreqOffset;
}

// ---------- 1. Phase and Frequency Modulation ----------

export type AngleMode = 'fm' | 'pm';

export interface PmFmResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  messageSamples: Float32Array;
  fmSamples: Float32Array;
  pmSamples: Float32Array;
  fmInstFreqOffsetHz: Float32Array;
  pmInstFreqOffsetHz: Float32Array;
  recoveredSamples: Float32Array;
  envelopeUpper: Float32Array;
  envelopeLower: Float32Array;
  envelopeRipplePct: number;
  sumOfMsgModulated: Float32Array;
  sumOfModulatedWaves: Float32Array;
  sumOfWavesEnvelope: Float32Array;
  fmOfMsgVsPmOfIntErrorPct: number;
  measuredPeakDevHz: number;
  formulaPeakDevHz: number;
  modulationIndex: number;
  carsonBwHz: number;
  measuredBw99Hz: number;
  totalTxPowerW: number;
  formulaTxPowerW: number;
  channelSnrDb: number;
  outputSnrDb: number;
}

export function evaluatePmFmChain(options: {
  sourceKind: AmSourceKind;
  activeMode: AngleMode;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  kfHzPerV: number;
  kpRadPerV: number;
  attenuationDb: number;
  noiseRmsV: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): PmFmResult {
  const {
    sourceKind,
    activeMode,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    kfHzPerV,
    kpRadPerV,
    attenuationDb,
    noiseRmsV,
    seed = 501,
    customAudioSamples = null,
  } = options;

  const n = 2048;
  const peakDevFmHz = kfHzPerV * messageAmpV;
  const peakDevPmHz = kpRadPerV * messageAmpV * messageFreqHz;
  const maxDev = Math.max(peakDevFmHz, peakDevPmHz);
  const sampleRateHz = planSampleRateHz(carrierHz + maxDev * 2.5 + messageFreqHz * 4, 6, 65536);
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
  });

  // Remove any tiny residual DC so integral does not drift linearly
  let meanMsg = 0;
  for (let i = 0; i < n; i++) meanMsg += rawMsg[i];
  meanMsg /= n;
  const zeroMeanMsg = new Float32Array(n);
  for (let i = 0; i < n; i++) zeroMeanMsg[i] = rawMsg[i] - meanMsg;

  // Synthesize FM & PM waves side by side
  const fmSamples = new Float32Array(n);
  const pmSamples = new Float32Array(n);
  const pmOfIntSamples = new Float32Array(n);
  const fmInstFreqOffsetHz = new Float32Array(n);
  const pmInstFreqOffsetHz = new Float32Array(n);
  const envelopeUpper = new Float32Array(n);
  const envelopeLower = new Float32Array(n);

  let integralM = 0;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    if (i > 0) {
      integralM += 0.5 * (zeroMeanMsg[i] + zeroMeanMsg[i - 1]) * dt;
    }
    const fmPhase = 2 * Math.PI * kfHzPerV * integralM;
    const pmPhase = kpRadPerV * zeroMeanMsg[i];
    fmSamples[i] = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + fmPhase);
    pmSamples[i] = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + pmPhase);
    // Exact identity: FM(m) == PM(integral of m) with kp = 2*pi*kf
    pmOfIntSamples[i] = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + (2 * Math.PI * kfHzPerV) * integralM);

    fmInstFreqOffsetHz[i] = kfHzPerV * zeroMeanMsg[i];
    const deriv = i > 0 ? (zeroMeanMsg[i] - zeroMeanMsg[i - 1]) / dt : 0;
    // Clamp ultra-narrow discrete edge spikes at 4*fc*0.25 purely for clean oscilloscope plotting
    pmInstFreqOffsetHz[i] = Math.max(
      -carrierHz * 0.45,
      Math.min(carrierHz * 0.45, (kpRadPerV / (2 * Math.PI)) * deriv),
    );
    envelopeUpper[i] = carrierAmpV;
    envelopeLower[i] = -carrierAmpV;
  }

  // Verify FM(m) == PM(int m)
  let eqErrSq = 0;
  for (let i = 0; i < n; i++) {
    const d = fmSamples[i] - pmOfIntSamples[i];
    eqErrSq += d * d;
  }
  const fmOfMsgVsPmOfIntErrorPct =
    (Math.sqrt(eqErrSq / n) / Math.max(1e-6, carrierAmpV)) * 100;

  // Nonlinearity demonstration: s(m1 + m2) vs s(m1) + s(m2)
  const sumOfMsgModulated = new Float32Array(n);
  const sumOfModulatedWaves = new Float32Array(n);
  const sumOfWavesEnvelope = new Float32Array(n);
  let intM1 = 0;
  let intM2 = 0;
  const f1 = messageFreqHz;
  const f2 = messageFreqHz * 1.7;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const m1 = 0.6 * messageAmpV * Math.cos(2 * Math.PI * f1 * t);
    const m2 = 0.6 * messageAmpV * Math.cos(2 * Math.PI * f2 * t);
    if (i > 0) {
      const tPrev = timeAxisSec[i - 1];
      intM1 += 0.5 * (0.6 * messageAmpV * Math.cos(2 * Math.PI * f1 * tPrev) + m1) * dt;
      intM2 += 0.5 * (0.6 * messageAmpV * Math.cos(2 * Math.PI * f2 * tPrev) + m2) * dt;
    }
    const ph1 = activeMode === 'fm' ? 2 * Math.PI * kfHzPerV * intM1 : kpRadPerV * m1;
    const ph2 = activeMode === 'fm' ? 2 * Math.PI * kfHzPerV * intM2 : kpRadPerV * m2;
    const phSum = ph1 + ph2;

    sumOfMsgModulated[i] = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + phSum);
    const s1 = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + ph1);
    const s2 = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + ph2);
    sumOfModulatedWaves[i] = 0.5 * (s1 + s2);
    // Analytic beating envelope of 0.5*(s1 + s2) is Ac * |cos((ph1 - ph2)/2)|
    sumOfWavesEnvelope[i] = carrierAmpV * Math.abs(Math.cos(0.5 * (ph1 - ph2)));
  }

  const activeModSamples = activeMode === 'fm' ? fmSamples : pmSamples;

  // Constant-envelope check on analytic envelope of modulated waveform
  const modHilb = new Float32Array(n);
  const hRe = new Float32Array(n);
  const hIm = new Float32Array(n);
  computeHilbertTransform(activeModSamples, modHilb, hRe, hIm);
  let maxEnvDiff = 0;
  const edgeTrim = Math.floor(n * 0.1);
  for (let i = edgeTrim; i < n - edgeTrim; i++) {
    const env = Math.hypot(activeModSamples[i], modHilb[i]);
    const diff = Math.abs(env - carrierAmpV) / Math.max(1e-6, carrierAmpV);
    if (diff > maxEnvDiff) maxEnvDiff = diff;
  }
  const envelopeRipplePct = maxEnvDiff * 100;

  // Channel + Limiter + Angle Demodulator
  const activeBeta =
    activeMode === 'fm' ? peakDevFmHz / Math.max(1, messageFreqHz) : kpRadPerV * messageAmpV;
  const formulaPeakDevHz = activeMode === 'fm' ? peakDevFmHz : peakDevPmHz;
  const carsonBwHz = 2 * (formulaPeakDevHz + msgBwHz);

  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSigOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = activeModSamples[i] * attenLinear;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  const rxHalfBw = Math.max(msgBwHz * 1.5, carsonBwHz * 0.65);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / rxHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  // Ideal hard limiter (removes AM noise, holds ±Ac)
  const limitedSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    limitedSamples[i] = carrierAmpV * Math.tanh((rxRfSamples[i] / Math.max(1e-4, carrierAmpV * attenLinear)) * 12);
  }

  // Demodulate FM via analytic inst freq; PM via unwrapping phase difference relative to carrier
  const rawDemodFreqOffset = demodulateInstantaneousFreqHz(rxRfSamples, sampleRateHz, carrierHz);
  const demodBaseband = new Float32Array(n);
  if (activeMode === 'fm') {
    for (let i = 0; i < n; i++) {
      demodBaseband[i] = rawDemodFreqOffset[i] / Math.max(1e-3, kfHzPerV);
    }
  } else {
    // Integrate instantaneous frequency offset -> unwrapped instantaneous phase -> divide by kp
    let phAcc = 0;
    for (let i = 1; i < n; i++) {
      phAcc += 2 * Math.PI * rawDemodFreqOffset[i] * dt;
      demodBaseband[i] = phAcc / Math.max(1e-3, kpRadPerV);
    }
    let dc = 0;
    for (let i = edgeTrim; i < n - edgeTrim; i++) dc += demodBaseband[i];
    dc /= Math.max(1, n - 2 * edgeTrim);
    for (let i = 0; i < n; i++) demodBaseband[i] -= dc;
  }

  const lpfCutoff = Math.min(carrierHz * 0.6, Math.max(messageFreqHz * 2.2, msgBwHz * 1.45));
  const recoveredSamples = applyFrequencyDomainFilter(demodBaseband, sampleRateHz, (f) => {
    const r = Math.abs(f) / lpfCutoff;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  // Measure actual peak deviation from clean modulated signal's instantaneous frequency
  const cleanInstFreq = demodulateInstantaneousFreqHz(activeModSamples, sampleRateHz, carrierHz);
  const measStart = Math.floor(n * 0.18);
  const measEnd = Math.floor(n * 0.82);
  let measuredPeakDevHz = 0;
  for (let i = measStart; i < measEnd; i++) {
    const avg5 =
      (cleanInstFreq[i - 2] +
        cleanInstFreq[i - 1] +
        cleanInstFreq[i] +
        cleanInstFreq[i + 1] +
        cleanInstFreq[i + 2]) /
      5;
    const a = Math.abs(avg5);
    if (a > measuredPeakDevHz && a < carrierHz * 0.4) measuredPeakDevHz = a;
  }

  const modSpec = computeStageSpectrum(activeModSamples, sampleRateHz);
  const measuredBw99Hz = measureCenteredPowerBandwidthHz(
    modSpec.freqHz,
    modSpec.magV,
    carrierHz,
    Math.max(carsonBwHz, msgBwHz * 6),
    0.99,
  );

  const formulaTxPowerW = 0.5 * carrierAmpV * carrierAmpV;
  const totalTxPowerW = computeSamplePowerW(activeModSamples);

  const sigPassW = computeSamplePowerW(channelSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  // Above threshold, FM baseband output SNR gains ~ 1.5 * beta^2 * (BT / W) * CNR (approx FM improvement)
  const fmImprovement =
    activeMode === 'fm'
      ? Math.max(1, 1.5 * activeBeta * activeBeta * (carsonBwHz / Math.max(1, msgBwHz)))
      : Math.max(0.5, activeBeta * activeBeta * (carsonBwHz / Math.max(1, msgBwHz)));
  const outputSnrDb =
    noiseRmsV > 1e-6
      ? 10 * Math.log10(Math.max(1e-9, (sigPassW / noisePassW) * fmImprovement))
      : 100;

  const stages: StageChainEntry[] = [
    makeAngleStage('pmfm-msg', 'Message m(t)', 'Baseband input', 'message', timeAxisSec, zeroMeanMsg, sampleRateHz),
    makeAngleStage(
      'pmfm-mod',
      activeMode === 'fm' ? 'FM Modulator' : 'PM Modulator',
      activeMode === 'fm' ? `Δf = ${formulaPeakDevHz.toFixed(0)} Hz` : `Δφ = ${activeBeta.toFixed(2)} rad`,
      'modulated',
      timeAxisSec,
      activeModSamples,
      sampleRateHz,
      envelopeUpper,
      envelopeLower,
    ),
    makeAngleStage(
      'pmfm-ch',
      'Channel',
      `-${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(3)} V`,
      'noise',
      timeAxisSec,
      rxRfSamples,
      sampleRateHz,
    ),
    makeAngleStage(
      'pmfm-lim',
      'Limiter & Detector',
      'Constant-amplitude angle extraction',
      'carrier',
      timeAxisSec,
      limitedSamples,
      sampleRateHz,
    ),
    makeAngleStage(
      'pmfm-out',
      'Recovered Output',
      'LPF output m̂(t)',
      'recovered',
      timeAxisSec,
      recoveredSamples,
      sampleRateHz,
    ),
  ];

  return {
    sampleRateHz,
    timeAxisSec,
    stages,
    messageSamples: zeroMeanMsg,
    fmSamples,
    pmSamples,
    fmInstFreqOffsetHz,
    pmInstFreqOffsetHz,
    recoveredSamples,
    envelopeUpper,
    envelopeLower,
    envelopeRipplePct,
    sumOfMsgModulated,
    sumOfModulatedWaves,
    sumOfWavesEnvelope,
    fmOfMsgVsPmOfIntErrorPct,
    measuredPeakDevHz,
    formulaPeakDevHz,
    modulationIndex: activeBeta,
    carsonBwHz,
    measuredBw99Hz,
    totalTxPowerW,
    formulaTxPowerW,
    channelSnrDb,
    outputSnrDb,
  };
}

// ---------- 2. FM Spectrum and Bandwidth ----------

export type FmPresetId = 'custom' | 'broadcast-wbfm' | 'twoway-nbfm';

export interface FmSpectrumResult {
  sampleRateHz: number;
  stages: StageChainEntry[];
  messageSamples: Float32Array;
  widebandSamples: Float32Array;
  narrowbandSamples: Float32Array;
  recoveredSamples: Float32Array;
  besselOrders: number[];
  besselTheoryMagV: number[];
  besselMeasuredMagV: number[];
  j0CarrierAmpV: number;
  isAtCarrierNull: boolean;
  beta: number;
  peakDevHz: number;
  carsonBwHz: number;
  measured98BwHz: number;
  measured99BwHz: number;
  totalTxPowerW: number;
  formulaTxPowerW: number;
  channelSnrDb: number;
  outputSnrDb: number;
  heatmapBetaRows: number[];
  heatmapOffsetNorm: number[];
  heatmapDbGrid: number[][];
}

export function evaluateFmSpectrumChain(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  beta: number;
  attenuationDb: number;
  noiseRmsV: number;
  sampleRateOverrideHz?: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): FmSpectrumResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    beta,
    attenuationDb,
    noiseRmsV,
    sampleRateOverrideHz,
    seed = 602,
    customAudioSamples = null,
  } = options;

  const n = 4096;
  const peakDevHz = beta * messageFreqHz;
  const sampleRateHz =
    sampleRateOverrideHz ??
    planSampleRateHz(carrierHz + Math.max(peakDevHz, messageFreqHz * 4) * 2.5, 6, 131072);
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
  });

  // Normalize message peak to 1.0 so beta = peakDevHz / fm cleanly
  let peakM = 1e-6;
  let meanM = 0;
  for (let i = 0; i < n; i++) meanM += rawMsg[i];
  meanM /= n;
  const msgZeroMean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    msgZeroMean[i] = rawMsg[i] - meanM;
    const a = Math.abs(msgZeroMean[i]);
    if (a > peakM) peakM = a;
  }

  const widebandSamples = new Float32Array(n);
  const narrowbandSamples = new Float32Array(n);
  const nbBeta = 0.35;
  const nbDevHz = nbBeta * messageFreqHz;

  let intNorm = 0;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    if (i > 0) {
      intNorm += 0.5 * ((msgZeroMean[i] + msgZeroMean[i - 1]) / peakM) * dt;
    }
    widebandSamples[i] =
      carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + 2 * Math.PI * peakDevHz * intNorm);
    narrowbandSamples[i] =
      carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + 2 * Math.PI * nbDevHz * intNorm);
  }

  // Bessel sidebands n = -10..+10
  const maxOrder = 10;
  const besselOrders: number[] = [];
  const besselTheoryMagV: number[] = [];
  const besselMeasuredMagV: number[] = [];

  const wbSpec = computeStageSpectrum(widebandSamples, sampleRateHz);
  const dfBin = wbSpec.freqHz[1] - wbSpec.freqHz[0];

  for (let k = -maxOrder; k <= maxOrder; k++) {
    besselOrders.push(k);
    besselTheoryMagV.push(carrierAmpV * Math.abs(besselJn(k, beta)));
    const targetF = carrierHz + k * messageFreqHz;
    if (targetF >= 0 && targetF < wbSpec.freqHz[wbSpec.freqHz.length - 1]) {
      const idx = Math.round(targetF / Math.max(1e-6, dfBin));
      // Search ±2 bins for exact discrete FFT peak
      let localMax = 0;
      for (let d = -2; d <= 2; d++) {
        const b = idx + d;
        if (b >= 0 && b < wbSpec.magV.length && wbSpec.magV[b] > localMax) {
          localMax = wbSpec.magV[b];
        }
      }
      besselMeasuredMagV.push(localMax);
    } else {
      besselMeasuredMagV.push(0);
    }
  }

  const j0CarrierAmpV = carrierAmpV * Math.abs(besselJn(0, beta));
  const isAtCarrierNull = j0CarrierAmpV / Math.max(1e-6, carrierAmpV) < 0.08;

  const carsonBwHz = 2 * (peakDevHz + msgBwHz);
  const searchHalfHz = Math.max(carsonBwHz * 0.9, msgBwHz * 8);
  const measured98BwHz = measureCenteredPowerBandwidthHz(
    wbSpec.freqHz,
    wbSpec.magV,
    carrierHz,
    searchHalfHz,
    0.98,
  );
  const measured99BwHz = measureCenteredPowerBandwidthHz(
    wbSpec.freqHz,
    wbSpec.magV,
    carrierHz,
    searchHalfHz,
    0.99,
  );

  // Precompute 2D Spectrum-vs-Beta Heat Map (beta 0..8, offset -10..+10 * fm)
  const heatmapBetaRows: number[] = [];
  const heatmapOffsetNorm: number[] = [];
  const heatmapDbGrid: number[][] = [];
  for (let m = -10; m <= 10; m += 0.25) heatmapOffsetNorm.push(m);
  for (let b = 0; b <= 8.0; b += 0.25) {
    heatmapBetaRows.push(b);
    const row: number[] = [];
    for (const m of heatmapOffsetNorm) {
      let powerAtM = 0;
      for (let ord = -12; ord <= 12; ord++) {
        const jVal = besselJn(ord, b);
        const dist = (m - ord) / 0.28;
        powerAtM += jVal * jVal * Math.exp(-0.5 * dist * dist);
      }
      const db = Math.max(-50, 10 * Math.log10(Math.max(1e-5, powerAtM)));
      row.push(db);
    }
    heatmapDbGrid.push(row);
  }

  // Channel + Limiter/Discriminator recovery
  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSigOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = widebandSamples[i] * attenLinear;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  const rxHalfBw = Math.max(msgBwHz * 1.4, carsonBwHz * 0.55);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / rxHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  const rawFreq = demodulateInstantaneousFreqHz(rxRfSamples, sampleRateHz, carrierHz);
  const demodRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    demodRaw[i] = (rawFreq[i] / Math.max(1, peakDevHz)) * peakM;
  }
  const lpfCutoff = Math.min(carrierHz * 0.5, Math.max(messageFreqHz * 2.2, msgBwHz * 1.45));
  const recoveredSamples = applyFrequencyDomainFilter(demodRaw, sampleRateHz, (f) => {
    const r = Math.abs(f) / lpfCutoff;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  const formulaTxPowerW = 0.5 * carrierAmpV * carrierAmpV;
  const totalTxPowerW = computeSamplePowerW(widebandSamples);
  const sigPassW = computeSamplePowerW(channelSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const fmGain = Math.max(1, 1.5 * beta * beta * (carsonBwHz / Math.max(1, msgBwHz)));
  const outputSnrDb =
    noiseRmsV > 1e-6 ? 10 * Math.log10(Math.max(1e-9, (sigPassW / noisePassW) * fmGain)) : 100;

  const stages: StageChainEntry[] = [
    makeAngleStage('fmspec-msg', 'Message m(t)', 'Baseband input', 'message', timeAxisSec, msgZeroMean, sampleRateHz),
    makeAngleStage('fmspec-mod', 'FM Modulator', `β = ${beta.toFixed(2)}, Δf = ${peakDevHz.toFixed(0)} Hz`, 'modulated', timeAxisSec, widebandSamples, sampleRateHz),
    makeAngleStage('fmspec-ch', 'Channel', `-${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(3)} V`, 'noise', timeAxisSec, rxRfSamples, sampleRateHz),
    makeAngleStage('fmspec-disc', 'Limiter & Discriminator', 'dφ/dt extraction', 'carrier', timeAxisSec, demodRaw, sampleRateHz),
    makeAngleStage('fmspec-out', 'Recovered Output', 'LPF m̂(t)', 'recovered', timeAxisSec, recoveredSamples, sampleRateHz),
  ];

  return {
    sampleRateHz,
    stages,
    messageSamples: msgZeroMean,
    widebandSamples,
    narrowbandSamples,
    recoveredSamples,
    besselOrders,
    besselTheoryMagV,
    besselMeasuredMagV,
    j0CarrierAmpV,
    isAtCarrierNull,
    beta,
    peakDevHz,
    carsonBwHz,
    measured98BwHz,
    measured99BwHz,
    totalTxPowerW,
    formulaTxPowerW,
    channelSnrDb,
    outputSnrDb,
    heatmapBetaRows,
    heatmapOffsetNorm,
    heatmapDbGrid,
  };
}

// ---------- 3. FM Generation ----------

export type FmGeneratorPath = 'narrowband' | 'vco' | 'armstrong';

export interface FmGenerationResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  messageSamples: Float32Array;
  rxRfSamples: Float32Array;
  recoveredSamples: Float32Array;
  // Narrowband Angle Modulator (Slide 47)
  nbCarrierHz: number;
  nbBeta: number;
  nbCarrierSinSamples: Float32Array;
  nbCarrierCosSamples: Float32Array;
  nbPhaseModSamples: Float32Array;
  nbQuadProductSamples: Float32Array;
  nbSumOutputSamples: Float32Array;
  nbExactAngleSamples: Float32Array;
  nbSumEnvelopeSamples: Float32Array;
  nbEnvelopeRipplePct: number;
  // Armstrong Indirect Path (Slides 51-52)
  armstrongNbfmStage: StageChainEntry;
  armstrongMult1NonlinSamples: Float32Array;
  armstrongMult1Stage: StageChainEntry;
  armstrongMixerPreBpfSamples: Float32Array;
  armstrongMixerStage: StageChainEntry;
  armstrongFinalStage: StageChainEntry;
  armstrongStageLabels: string[];
  armstrongStageCarriersHz: number[];
  armstrongStageDevsHz: number[];
  armstrongPhaseNoisePenaltyDb: number[];
  // Direct VCO + Stabilized PLL/AFC Loop (Slides 48-50)
  vcoTuneVoltageSamples: Float32Array;
  vcoLoopFeedbackSamples: Float32Array;
  vcoIdealSamples: Float32Array;
  vcoDistortedSamples: Float32Array;
  vcoDividedSamples: Float32Array;
  vcoCrystalRefSamples: Float32Array;
  vcoCurveVoltV: number[];
  vcoCurveLinearFreqHz: number[];
  vcoCurveNonlinFreqHz: number[];
  vcoLoopAttenDb: number;
  afcTimeMs: number[];
  afcFreeDriftHz: number[];
  afcStabilizedDriftHz: number[];
  // Summary Metrics
  inputDevHz: number;
  totalMultFactor: number;
  outputDevHz: number;
  formulaOutputDevHz: number;
  betaOut: number;
  outputCarrierHz: number;
  carsonBwHz: number;
  measuredBw99Hz: number;
  totalTxPowerW: number;
  channelSnrDb: number;
  outputSnrDb: number;
}

export function evaluateFmGenerationChain(options: {
  sourceKind: AmSourceKind;
  generatorPath: FmGeneratorPath;
  angleMode?: AngleMode;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  nbfmCarrierHz: number;
  nbfmDevHz: number;
  multN1: number;
  multN2: number;
  mixerLoHz: number;
  mixerSign?: 'sum' | 'diff';
  vcoNonlinPct: number;
  vcoDriftHz: number;
  loopBwHz?: number;
  nbBeta?: number;
  attenuationDb: number;
  noiseRmsV: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): FmGenerationResult {
  const {
    sourceKind,
    generatorPath,
    angleMode = 'fm',
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    nbfmCarrierHz,
    nbfmDevHz,
    multN1,
    multN2,
    mixerLoHz,
    mixerSign = 'sum',
    vcoNonlinPct,
    vcoDriftHz,
    loopBwHz = 35,
    nbBeta = 0.25,
    attenuationDb,
    noiseRmsV,
    seed = 703,
    customAudioSamples = null,
  } = options;

  const n = 2048;
  const totalMult = multN1 * multN2;
  const fc1 = nbfmCarrierHz;
  const fcMult1 = fc1 * multN1;
  const fcMix = mixerSign === 'diff' ? Math.max(400, Math.abs(fcMult1 - mixerLoHz)) : fcMult1 + mixerLoHz;
  const armstrongOutCarrierHz = fcMix * multN2;
  const armstrongOutDevHz = nbfmDevHz * totalMult;
  const nbCarrierHz = 3600;
  const nbPeakDevHz = nbBeta * messageFreqHz;

  const highestSpectralHz =
    generatorPath === 'armstrong'
      ? Math.max(armstrongOutCarrierHz + armstrongOutDevHz * 2.5, fcMult1 * 1.4, fcMix + mixerLoHz + 800)
      : generatorPath === 'narrowband'
      ? nbCarrierHz + nbPeakDevHz * 3 + messageFreqHz * 4
      : armstrongOutCarrierHz + armstrongOutDevHz * 2.5 + Math.abs(vcoDriftHz);

  const sampleRateHz = planSampleRateHz(highestSpectralHz + messageFreqHz * 4, 6, 65536);
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
  });

  let meanM = 0;
  let peakM = 1e-6;
  for (let i = 0; i < n; i++) meanM += rawMsg[i];
  meanM /= n;
  const normMsg = new Float32Array(n);
  const msgScaled = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    msgScaled[i] = rawMsg[i] - meanM;
    const a = Math.abs(msgScaled[i]);
    if (a > peakM) peakM = a;
  }
  for (let i = 0; i < n; i++) normMsg[i] = msgScaled[i] / peakM;

  // Integral of normalized message (zero-meaned periodically so it stays bounded)
  const intNorm = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    intNorm[i] = intNorm[i - 1] + 0.5 * (normMsg[i] + normMsg[i - 1]) * dt;
  }
  let intMean = 0;
  for (let i = 0; i < n; i++) intMean += intNorm[i];
  intMean /= n;
  for (let i = 0; i < n; i++) intNorm[i] -= intMean;

  // --- Path 1: Narrowband Angle Modulator (Slide 47) ---
  const nbCarrierSinSamples = new Float32Array(n);
  const nbCarrierCosSamples = new Float32Array(n);
  const nbPhaseModSamples = new Float32Array(n);
  const nbQuadProductSamples = new Float32Array(n);
  const nbSumOutputSamples = new Float32Array(n);
  const nbExactAngleSamples = new Float32Array(n);
  const nbSumEnvelopeSamples = new Float32Array(n);

  let maxNbEnv = carrierAmpV;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const wcT = 2 * Math.PI * nbCarrierHz * t;
    const cSin = carrierAmpV * Math.sin(wcT);
    const cCos = carrierAmpV * Math.cos(wcT);
    const phi = angleMode === 'fm' ? 2 * Math.PI * nbPeakDevHz * intNorm[i] : nbBeta * normMsg[i];
    const prod = cSin * phi;
    const sNb = cCos - prod;
    const env = carrierAmpV * Math.hypot(1, phi);
    if (env > maxNbEnv) maxNbEnv = env;

    nbCarrierSinSamples[i] = cSin;
    nbCarrierCosSamples[i] = cCos;
    nbPhaseModSamples[i] = phi;
    nbQuadProductSamples[i] = prod;
    nbSumOutputSamples[i] = sNb;
    nbExactAngleSamples[i] = carrierAmpV * Math.cos(wcT + phi);
    nbSumEnvelopeSamples[i] = env;
  }
  const nbEnvelopeRipplePct = ((maxNbEnv - carrierAmpV) / Math.max(1e-6, carrierAmpV)) * 100;

  // --- Path 2: Armstrong Indirect Chain (Slides 51-52) ---
  const nbfmSamples = new Float32Array(n);
  const mult1NonlinPreBpf = new Float32Array(n);
  const mult1Samples = new Float32Array(n);
  const mixerPreBpfSamples = new Float32Array(n);
  const mixerOutBpf = new Float32Array(n);
  const finalPreBpf = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const ph1 = angleMode === 'fm' ? 2 * Math.PI * nbfmDevHz * intNorm[i] : (nbfmDevHz / Math.max(1, messageFreqHz)) * normMsg[i];
    const theta1 = 2 * Math.PI * fc1 * t + ph1;
    nbfmSamples[i] = carrierAmpV * Math.cos(theta1);

    // Pre-BPF nonlinear harmonic generator: cos^N1(theta1) generates DC/f1 harmonics + desired cos(N1*theta1)
    const c1 = Math.cos(theta1);
    const nlWave =
      multN1 === 2
        ? (2 * c1 * c1 - 0.5)
        : multN1 === 3
        ? 4 * c1 * c1 * c1 - 2.1 * c1
        : 8 * Math.pow(c1, 4) - 6.5 * c1 * c1 + 0.5;
    mult1NonlinPreBpf[i] = carrierAmpV * nlWave;

    const thetaMult1 = 2 * Math.PI * fcMult1 * t + multN1 * ph1;
    mult1Samples[i] = carrierAmpV * Math.cos(thetaMult1);

    // Pre-BPF Mixer product: 2 cos(thetaMult1) * cos(2*pi*mixerLoHz*t) contains both sum and diff sidebands
    mixerPreBpfSamples[i] =
      carrierAmpV *
      (Math.cos(2 * Math.PI * (fcMult1 + mixerLoHz) * t + multN1 * ph1) +
        Math.cos(2 * Math.PI * (fcMult1 - mixerLoHz) * t + multN1 * ph1));

    const mixPhase = fcMult1 >= mixerLoHz || mixerSign === 'sum' ? multN1 * ph1 : -multN1 * ph1;
    mixerOutBpf[i] = carrierAmpV * Math.cos(2 * Math.PI * fcMix * t + mixPhase);

    finalPreBpf[i] =
      carrierAmpV * Math.cos(2 * Math.PI * armstrongOutCarrierHz * t + totalMult * ph1);
  }

  // --- Path 3: Direct VCO + Stabilized PLL/AFC Loop (Slides 48-50) ---
  // Slow PLL feedback corrects static DC drift, but if loopBwHz approaches messageFreqHz, feedback cancels low-frequency m(t)!
  const dcDriftNorm = vcoDriftHz / Math.max(1, armstrongOutDevHz);
  const slowLoopAlpha = Math.exp(-2 * Math.PI * Math.max(1, loopBwHz) * dt);
  const vcoLoopFeedbackSamples = new Float32Array(n);
  const vcoTuneVoltageSamples = new Float32Array(n);

  // Compute steady-state 1st-order LPF response to (-normMsg - dcDriftNorm) so loop feedback shows cancellation when loopBwHz is too high
  let lpfFeedback = -dcDriftNorm;
  // Warm up 1 period for clean periodic steady state
  for (let i = 0; i < n; i++) {
    lpfFeedback = slowLoopAlpha * lpfFeedback + (1 - slowLoopAlpha) * (-normMsg[i] - dcDriftNorm);
  }
  let sigTuneSq = 0;
  let sigOrigSq = 0;
  for (let i = 0; i < n; i++) {
    lpfFeedback = slowLoopAlpha * lpfFeedback + (1 - slowLoopAlpha) * (-normMsg[i] - dcDriftNorm);
    vcoLoopFeedbackSamples[i] = lpfFeedback * peakM;
    const vTuneNorm = normMsg[i] + dcDriftNorm + lpfFeedback;
    vcoTuneVoltageSamples[i] = vTuneNorm * peakM;
    sigTuneSq += (normMsg[i] + lpfFeedback + dcDriftNorm) ** 2;
    sigOrigSq += normMsg[i] ** 2;
  }
  const vcoLoopAttenDb = Math.max(
    0,
    -10 * Math.log10(Math.max(1e-4, sigTuneSq / Math.max(1e-6, sigOrigSq))),
  );

  // Characteristic curve f_inst vs v_tune & nonlinear VCO distortion
  const nonlinK = vcoNonlinPct / 100;
  const vcoCurveVoltV: number[] = [];
  const vcoCurveLinearFreqHz: number[] = [];
  const vcoCurveNonlinFreqHz: number[] = [];
  for (let v = -1.5; v <= 1.501; v += 0.15) {
    vcoCurveVoltV.push(Number(v.toFixed(2)));
    vcoCurveLinearFreqHz.push(armstrongOutCarrierHz + armstrongOutDevHz * v);
    vcoCurveNonlinFreqHz.push(
      armstrongOutCarrierHz + vcoDriftHz + armstrongOutDevHz * (v + nonlinK * v * v),
    );
  }

  const vcoIdealSamples = new Float32Array(n);
  const vcoDistortedSamples = new Float32Array(n);
  const vcoDividedSamples = new Float32Array(n);
  const vcoCrystalRefSamples = new Float32Array(n);
  const divFactorN = Math.max(4, totalMult);
  const divRefHz = armstrongOutCarrierHz / divFactorN;

  let intDistorted = 0;
  let intDiv = 0;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const vTune = vcoTuneVoltageSamples[i] / peakM;
    const effFreq = vTune + nonlinK * vTune * vTune;
    if (i > 0) {
      const vPrev = vcoTuneVoltageSamples[i - 1] / peakM;
      const effPrev = vPrev + nonlinK * vPrev * vPrev;
      intDistorted += 0.5 * (effPrev + effFreq) * dt;
      intDiv += 0.5 * (vPrev + vTune) * dt;
    }
    const vcoPhase =
      angleMode === 'fm'
        ? 2 * Math.PI * armstrongOutDevHz * intDistorted
        : (armstrongOutDevHz / Math.max(1, messageFreqHz)) * effFreq;

    vcoIdealSamples[i] =
      carrierAmpV * Math.cos(2 * Math.PI * armstrongOutCarrierHz * t + 2 * Math.PI * armstrongOutDevHz * intNorm[i]);
    vcoDistortedSamples[i] =
      carrierAmpV * Math.cos(2 * Math.PI * armstrongOutCarrierHz * t + vcoPhase);

    vcoDividedSamples[i] =
      carrierAmpV * Math.cos(2 * Math.PI * divRefHz * t + (2 * Math.PI * armstrongOutDevHz * intDiv) / divFactorN);
    vcoCrystalRefSamples[i] = carrierAmpV * Math.cos(2 * Math.PI * divRefHz * t);
  }

  // Active TX output selection
  const activeTxSamples =
    generatorPath === 'narrowband'
      ? nbSumOutputSamples
      : generatorPath === 'armstrong'
      ? finalPreBpf
      : vcoDistortedSamples;
  const activeCenterHz =
    generatorPath === 'narrowband'
      ? nbCarrierHz
      : generatorPath === 'armstrong'
      ? armstrongOutCarrierHz
      : armstrongOutCarrierHz;
  const activeFormulaDevHz =
    generatorPath === 'narrowband' ? nbPeakDevHz : armstrongOutDevHz;

  // Channel + Receiver Demodulator
  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSigOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = activeTxSamples[i] * attenLinear;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  const carsonBwHz = 2 * (activeFormulaDevHz + msgBwHz);
  const rxHalfBw = Math.max(msgBwHz * 1.6, carsonBwHz * 0.65 + Math.abs(vcoDriftHz));
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - activeCenterHz) / rxHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  const instFreq = demodulateInstantaneousFreqHz(rxRfSamples, sampleRateHz, activeCenterHz);
  const demodRaw = new Float32Array(n);
  if (angleMode === 'fm') {
    for (let i = 0; i < n; i++) {
      demodRaw[i] = (instFreq[i] / Math.max(1, activeFormulaDevHz)) * peakM;
    }
  } else {
    let phAcc = 0;
    const kpEff = generatorPath === 'narrowband' ? nbBeta : armstrongOutDevHz / Math.max(1, messageFreqHz);
    for (let i = 1; i < n; i++) {
      phAcc += 2 * Math.PI * instFreq[i] * dt;
      demodRaw[i] = (phAcc / Math.max(1e-3, kpEff)) * peakM;
    }
    const edgeT = Math.floor(n * 0.1);
    let dc = 0;
    for (let i = edgeT; i < n - edgeT; i++) dc += demodRaw[i];
    dc /= Math.max(1, n - 2 * edgeT);
    for (let i = 0; i < n; i++) demodRaw[i] -= dc;
  }

  const lpfCutoff = Math.min(activeCenterHz * 0.45, Math.max(messageFreqHz * 2.5, msgBwHz * 1.5));
  const recoveredSamples = applyFrequencyDomainFilter(demodRaw, sampleRateHz, (f) => {
    const r = Math.abs(f) / lpfCutoff;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  // Measure actual peak deviation from transmitted wave
  const txInstFreq = demodulateInstantaneousFreqHz(activeTxSamples, sampleRateHz, activeCenterHz);
  const edgeTrim = Math.floor(n * 0.12);
  let measuredOutDevHz = 0;
  for (let i = edgeTrim; i < n - edgeTrim; i++) {
    const avg3 = (txInstFreq[i - 1] + txInstFreq[i] + txInstFreq[i + 1]) / 3;
    const a = Math.abs(avg3);
    if (a > measuredOutDevHz && a < activeCenterHz * 0.45) measuredOutDevHz = a;
  }

  const txSpec = computeStageSpectrum(activeTxSamples, sampleRateHz);
  const measuredBw99Hz = measureCenteredPowerBandwidthHz(
    txSpec.freqHz,
    txSpec.magV,
    activeCenterHz,
    Math.max(carsonBwHz, msgBwHz * 6),
    0.99,
  );

  // AFC Carrier Stabilization Loop trajectory (0..40 ms) governed by loopBwHz
  const afcTimeMs: number[] = [];
  const afcFreeDriftHz: number[] = [];
  const afcStabilizedDriftHz: number[] = [];
  const initDrift = Math.abs(vcoDriftHz) > 10 ? vcoDriftHz : 250;
  let errF = initDrift;
  let intErr = 0;
  const loopGainScale = Math.min(2.2, Math.max(0.35, loopBwHz / 35));
  for (let k = 0; k <= 80; k++) {
    const tMs = k * 0.5;
    afcTimeMs.push(tMs);
    afcFreeDriftHz.push(initDrift);
    afcStabilizedDriftHz.push(errF);
    intErr += errF * 0.04 * loopGainScale;
    errF = errF * Math.max(0.65, 0.92 - 0.04 * loopGainScale) - 0.18 * intErr;
  }

  // Armstrong Stage Table Arrays
  const armstrongStageLabels = ['NB Mod', `×${multN1}`, 'Mixer', `×${multN2}`];
  const armstrongStageCarriersHz = [fc1, fcMult1, fcMix, armstrongOutCarrierHz];
  const armstrongStageDevsHz = [nbfmDevHz, nbfmDevHz * multN1, nbfmDevHz * multN1, armstrongOutDevHz];
  const armstrongPhaseNoisePenaltyDb = [
    0,
    20 * Math.log10(multN1),
    20 * Math.log10(multN1),
    20 * Math.log10(totalMult),
  ];

  const armstrongNbfmStage = makeAngleStage(
    'gen-nbfm',
    'NBFM Modulator',
    `fc1=${fc1} Hz, Δf1=${nbfmDevHz} Hz`,
    'carrier',
    timeAxisSec,
    nbfmSamples,
    sampleRateHz,
  );
  const armstrongMult1Stage = makeAngleStage(
    'gen-mult1',
    `Multiplier ×${multN1}`,
    `fc=${fcMult1} Hz, Δf=${nbfmDevHz * multN1} Hz`,
    'modulated',
    timeAxisSec,
    mult1Samples,
    sampleRateHz,
  );
  const armstrongMixerStage = makeAngleStage(
    'gen-mix',
    `Mixer (${mixerSign === 'diff' ? '−' : '+'}${mixerLoHz} Hz)`,
    `fc=${fcMix} Hz, Δf=${nbfmDevHz * multN1} Hz`,
    'carrier',
    timeAxisSec,
    mixerOutBpf,
    sampleRateHz,
  );
  const armstrongFinalStage = makeAngleStage(
    'gen-final',
    `Multiplier ×${multN2} & PA`,
    `fc=${armstrongOutCarrierHz} Hz, Δf=${armstrongOutDevHz} Hz`,
    'modulated',
    timeAxisSec,
    finalPreBpf,
    sampleRateHz,
  );

  const stages: StageChainEntry[] =
    generatorPath === 'narrowband'
      ? [
          makeAngleStage('gen-msg', 'Message m(t)', 'Baseband input', 'message', timeAxisSec, msgScaled, sampleRateHz),
          makeAngleStage('gen-phase', angleMode === 'fm' ? 'Integrator & βf' : 'Gain βp', `β = ${nbBeta.toFixed(2)}`, 'carrier', timeAxisSec, nbPhaseModSamples, sampleRateHz),
          makeAngleStage('gen-quad', 'Quad Mixer', 'Ac sin(ωct)·φ(t)', 'theory', timeAxisSec, nbQuadProductSamples, sampleRateHz),
          makeAngleStage('gen-sum', 'Summing Node', `Ripple ${nbEnvelopeRipplePct.toFixed(1)}%`, 'modulated', timeAxisSec, nbSumOutputSamples, sampleRateHz),
          makeAngleStage('gen-out', 'Channel & RX Output', 'Recovered m̂(t)', 'recovered', timeAxisSec, recoveredSamples, sampleRateHz),
        ]
      : generatorPath === 'armstrong'
      ? [
          makeAngleStage('gen-msg', 'Message m(t)', 'Baseband input', 'message', timeAxisSec, msgScaled, sampleRateHz),
          armstrongNbfmStage,
          armstrongMult1Stage,
          armstrongMixerStage,
          armstrongFinalStage,
          makeAngleStage('gen-out', 'Channel & RX Output', 'Recovered m̂(t)', 'recovered', timeAxisSec, recoveredSamples, sampleRateHz),
        ]
      : [
          makeAngleStage('gen-msg', 'Message + Loop Σ', `Loop BW ${loopBwHz} Hz`, 'message', timeAxisSec, vcoTuneVoltageSamples, sampleRateHz),
          makeAngleStage(
            'gen-vco',
            'Varactor VCO Tank',
            `Drift ${vcoDriftHz >= 0 ? '+' : ''}${vcoDriftHz} Hz, NL ${vcoNonlinPct}%`,
            'modulated',
            timeAxisSec,
            vcoDistortedSamples,
            sampleRateHz,
          ),
          makeAngleStage('gen-div', `÷${divFactorN} & Phase Det`, `Ref ${(divRefHz).toFixed(0)} Hz`, 'carrier', timeAxisSec, vcoDividedSamples, sampleRateHz),
          makeAngleStage('gen-ch', 'Channel', `-${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(3)} V`, 'noise', timeAxisSec, rxRfSamples, sampleRateHz),
          makeAngleStage('gen-out', 'Recovered Output', 'LPF m̂(t)', 'recovered', timeAxisSec, recoveredSamples, sampleRateHz),
        ];

  const sigPassW = computeSamplePowerW(channelSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const betaOut = activeFormulaDevHz / Math.max(1, messageFreqHz);
  const fmGain = Math.max(1, 1.5 * betaOut * betaOut * (carsonBwHz / Math.max(1, msgBwHz)));
  const outputSnrDb =
    noiseRmsV > 1e-6 ? 10 * Math.log10(Math.max(1e-9, (sigPassW / noisePassW) * fmGain)) : 100;

  return {
    sampleRateHz,
    timeAxisSec,
    stages,
    messageSamples: msgScaled,
    rxRfSamples,
    recoveredSamples,
    nbCarrierHz,
    nbBeta,
    nbCarrierSinSamples,
    nbCarrierCosSamples,
    nbPhaseModSamples,
    nbQuadProductSamples,
    nbSumOutputSamples,
    nbExactAngleSamples,
    nbSumEnvelopeSamples,
    nbEnvelopeRipplePct,
    armstrongNbfmStage,
    armstrongMult1NonlinSamples: mult1NonlinPreBpf,
    armstrongMult1Stage,
    armstrongMixerPreBpfSamples: mixerPreBpfSamples,
    armstrongMixerStage,
    armstrongFinalStage,
    armstrongStageLabels,
    armstrongStageCarriersHz,
    armstrongStageDevsHz,
    armstrongPhaseNoisePenaltyDb,
    vcoTuneVoltageSamples,
    vcoLoopFeedbackSamples,
    vcoIdealSamples,
    vcoDistortedSamples,
    vcoDividedSamples,
    vcoCrystalRefSamples,
    vcoCurveVoltV,
    vcoCurveLinearFreqHz,
    vcoCurveNonlinFreqHz,
    vcoLoopAttenDb,
    afcTimeMs,
    afcFreeDriftHz,
    afcStabilizedDriftHz,
    inputDevHz: generatorPath === 'narrowband' ? nbPeakDevHz : nbfmDevHz,
    totalMultFactor: generatorPath === 'narrowband' ? 1 : totalMult,
    outputDevHz: measuredOutDevHz,
    formulaOutputDevHz: activeFormulaDevHz,
    betaOut,
    outputCarrierHz: activeCenterHz,
    carsonBwHz,
    measuredBw99Hz,
    totalTxPowerW: computeSamplePowerW(activeTxSamples),
    channelSnrDb,
    outputSnrDb,
  };
}

// ---------- 4. FM Demodulation ----------

export type FmDemodMethod = 'slope' | 'discriminator' | 'pll';

export interface FmDemodulationResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  messageSamples: Float32Array;
  txFmSamples: Float32Array;
  noisyRfSamples: Float32Array;
  hardClippedRfSamples: Float32Array;
  limiterBpfSamples: Float32Array;
  limitedRfSamples: Float32Array;
  fmToAmConvSamples: Float32Array;
  envelopeDetectedSamples: Float32Array;
  slopeCurveFreqHz: number[];
  slopeCurveIdealGain: number[];
  slopeCurveTankGain: number[];
  // PLL Internal Block Outputs (Slides 64-66)
  pllVcoSamples: Float32Array;
  pllPhaseDetectorSamples: Float32Array;
  pllLoopLpfSamples: Float32Array;
  pllTimeMs: number[];
  pllPhi1Deg: number[];
  pllPhi2Deg: number[];
  pllPhaseErrDeg: number[];
  // Recovered outputs & errors
  slopeRecovered: Float32Array;
  discriminatorRecovered: Float32Array;
  pllRecovered: Float32Array;
  activeRecovered: Float32Array;
  slopeErrorPct: number;
  discriminatorErrorPct: number;
  pllErrorPct: number;
  noiseCurveRmsV: number[];
  slopeSnrCurveDb: number[];
  discSnrCurveDb: number[];
  pllSnrCurveDb: number[];
  beta: number;
  peakDevHz: number;
  carsonBwHz: number;
  measuredBw99Hz: number;
  totalTxPowerW: number;
  channelSnrDb: number;
  outputSnrDb: number;
}

function computeNormalizedRmsErrorPct(
  ref: Float32Array,
  est: Float32Array,
  trimStart: number,
  trimEnd: number,
): number {
  let errSq = 0;
  let refSq = 0;
  for (let i = trimStart; i < trimEnd; i++) {
    const d = est[i] - ref[i];
    errSq += d * d;
    refSq += ref[i] * ref[i];
  }
  return (Math.sqrt(errSq / Math.max(1e-9, refSq))) * 100;
}

export function evaluateFmDemodulationChain(options: {
  sourceKind: AmSourceKind;
  activeMethod: FmDemodMethod;
  demodAngleMode?: AngleMode;
  limiterEnabled?: boolean;
  amFadingPct?: number;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  peakDevHz: number;
  pllBandwidthHz: number;
  pllKvScale?: number;
  attenuationDb: number;
  noiseRmsV: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): FmDemodulationResult {
  const {
    sourceKind,
    activeMethod,
    demodAngleMode = 'fm',
    limiterEnabled = true,
    amFadingPct = 0,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    peakDevHz,
    pllBandwidthHz,
    pllKvScale = 1.0,
    attenuationDb,
    noiseRmsV,
    seed = 804,
    customAudioSamples = null,
  } = options;

  const n = 2048;
  // Plan sample rate high enough to clearly show 3*fc limiter odd harmonics AND 2*fc PLL phase-detector terms cleanly!
  const sampleRateHz = planSampleRateHz(
    Math.max(carrierHz * 3.4, carrierHz + peakDevHz * 2.8 + messageFreqHz * 4),
    4,
    65536,
  );
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
  });

  let meanM = 0;
  let peakM = 1e-6;
  for (let i = 0; i < n; i++) meanM += rawMsg[i];
  meanM /= n;
  const msgZeroMean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    msgZeroMean[i] = rawMsg[i] - meanM;
    const a = Math.abs(msgZeroMean[i]);
    if (a > peakM) peakM = a;
  }

  // Modulate FM or PM wave
  const fmSamples = new Float32Array(n);
  let intNorm = 0;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    if (i > 0) {
      intNorm += 0.5 * ((msgZeroMean[i] + msgZeroMean[i - 1]) / peakM) * dt;
    }
    const angle =
      demodAngleMode === 'fm'
        ? 2 * Math.PI * peakDevHz * intNorm
        : (peakDevHz / Math.max(1, messageFreqHz)) * (msgZeroMean[i] / peakM);
    fmSamples[i] = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * t + angle);
  }

  const beta = peakDevHz / Math.max(1, messageFreqHz);
  const carsonBwHz = 2 * (peakDevHz + msgBwHz);

  // Channel with attenuation, AM fading interference ripple, and Gaussian noise
  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSigOnly = new Float32Array(n);
  const amDepth = amFadingPct / 100;
  const amFadeFreqHz = Math.max(45, messageFreqHz * 1.4 + 25);
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const amEnv = 1 + amDepth * Math.cos(2 * Math.PI * amFadeFreqHz * t);
    const sig = fmSamples[i] * attenLinear * amEnv;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  const rxHalfBw = Math.max(msgBwHz * 1.6, carsonBwHz * 0.65);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / rxHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  const lpfCutoff = Math.min(carrierHz * 0.45, Math.max(messageFreqHz * 2.2, msgBwHz * 1.55));
  const postLpf = (sig: Float32Array, bwOverride?: number) => {
    const cut = bwOverride ?? lpfCutoff;
    return applyFrequencyDomainFilter(sig, sampleRateHz, (f) => {
      const r = Math.abs(f) / cut;
      return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
    });
  };

  // --- Stage 2 & 3: Hard Limiter (±Ac square-topped clipping -> 3fc odd harmonics) + BPF @ fc ---
  const hardClippedRfSamples = new Float32Array(n);
  const rxNormScale = Math.max(1e-4, carrierAmpV * attenLinear * 0.08);
  for (let i = 0; i < n; i++) {
    hardClippedRfSamples[i] = carrierAmpV * Math.tanh(rxRfSamples[i] / rxNormScale);
  }
  const limiterBpfSamples = applyFrequencyDomainFilter(hardClippedRfSamples, sampleRateHz, bpFilter);

  // Downstream RF input respects limiterEnabled toggle!
  const activeFrontEndRf = limiterEnabled ? limiterBpfSamples : rxRfSamples;

  const steadyStart = Math.floor(n * 0.15);
  const steadyEnd = Math.floor(n * 0.88);
  const refRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(msgZeroMean.slice(steadyStart, steadyEnd))));

  const extractScaledBaseband = (envRaw: Float32Array, scaleFactor?: number): Float32Array => {
    let meanE = 0;
    for (let i = steadyStart; i < steadyEnd; i++) meanE += envRaw[i];
    meanE /= Math.max(1, steadyEnd - steadyStart);
    const acOnly = new Float32Array(n);
    for (let i = 0; i < n; i++) acOnly[i] = envRaw[i] - meanE;
    let filtered = postLpf(acOnly);
    if (demodAngleMode === 'pm') {
      // Slide 61: PM demodulation = Differentiation + Envelope Detector + DC block + Integration
      const integ = new Float32Array(n);
      for (let i = 1; i < n; i++) {
        integ[i] = integ[i - 1] + 0.5 * (filtered[i] + filtered[i - 1]) * dt;
      }
      let intMean = 0;
      for (let i = steadyStart; i < steadyEnd; i++) intMean += integ[i];
      intMean /= Math.max(1, steadyEnd - steadyStart);
      for (let i = 0; i < n; i++) integ[i] -= intMean;
      filtered = postLpf(integ);
    }
    const rmsF = Math.sqrt(Math.max(1e-9, computeSamplePowerW(filtered.slice(steadyStart, steadyEnd))));
    const out = new Float32Array(n);
    const gain = scaleFactor ?? refRms / rmsF;
    for (let i = 0; i < n; i++) out[i] = filtered[i] * gain;
    return out;
  };

  // --- Method 1: Detuned Tank Slope Detector ---
  const tankHalfW = Math.max(peakDevHz * 1.65, msgBwHz * 2.1);
  const tankCenter = carrierHz + tankHalfW * 0.72;
  const slopeTankOut = applyFrequencyDomainFilter(activeFrontEndRf, sampleRateHz, (f) => {
    const d = Math.abs(Math.abs(f) - tankCenter) / tankHalfW;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 4)), im: 0 };
  });
  const slopeHilb = new Float32Array(n);
  const sRe = new Float32Array(n);
  const sIm = new Float32Array(n);
  computeHilbertTransform(slopeTankOut, slopeHilb, sRe, sIm);
  const slopeEnvRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    slopeEnvRaw[i] = Math.hypot(slopeTankOut[i], slopeHilb[i]);
  }
  const slopeRecovered = extractScaledBaseband(slopeEnvRaw);

  // --- Method 2: Ideal Linear Slope Differentiator (H1(f) = j2pi[f - (fc - BT/2)]) + Envelope Detector (Slide 60-62) ---
  const slopeZeroEdgeHz = Math.max(100, carrierHz - Math.max(peakDevHz * 1.8, rxHalfBw));
  const diffPassHalf = Math.max(rxHalfBw * 1.25, peakDevHz * 2.0);
  const discSlopeOut = applyFrequencyDomainFilter(activeFrontEndRf, sampleRateHz, (f) => {
    const af = Math.abs(f);
    const d = Math.abs(af - carrierHz) / diffPassHalf;
    if (d > 1.6) return { re: 0, im: 0 };
    const rolloff = 1 / Math.sqrt(1 + Math.pow(d, 8));
    const gain = Math.max(0.05, (af - slopeZeroEdgeHz) / Math.max(100, carrierHz - slopeZeroEdgeHz));
    const sign = f >= 0 ? 1 : -1;
    // j * gain -> multiplies by i * sign(f) * gain
    return { re: 0, im: sign * gain * rolloff };
  });
  const discHilb = new Float32Array(n);
  const dRe = new Float32Array(n);
  const dIm = new Float32Array(n);
  computeHilbertTransform(discSlopeOut, discHilb, dRe, dIm);
  const discEnvRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    discEnvRaw[i] = Math.hypot(discSlopeOut[i], discHilb[i]);
  }
  const discriminatorRecovered = extractScaledBaseband(discEnvRaw);

  // Characteristic |H1(f)| Slope Curve around fc (Slide 62)
  const slopeCurveFreqHz: number[] = [];
  const slopeCurveIdealGain: number[] = [];
  const slopeCurveTankGain: number[] = [];
  const curveSpan = Math.max(1200, peakDevHz * 2.1);
  for (let f = carrierHz - curveSpan; f <= carrierHz + curveSpan + 1; f += curveSpan / 20) {
    slopeCurveFreqHz.push(Math.round(f));
    const linearSlope = Math.max(0, (f - slopeZeroEdgeHz) / Math.max(100, carrierHz - slopeZeroEdgeHz));
    const passGate = Math.abs(f - carrierHz) <= diffPassHalf ? 1 : 0.15;
    slopeCurveIdealGain.push(Number((linearSlope * passGate).toFixed(3)));
    const td = Math.abs(f - tankCenter) / tankHalfW;
    slopeCurveTankGain.push(Number((1.4 / Math.sqrt(1 + Math.pow(td, 4))).toFixed(3)));
  }

  // --- Method 3: Phase-Locked Loop (PLL) Demodulator (Slides 64-68) ---
  // Always track phase on activeFrontEndRf's analytic phase, and explicitly generate real RF r(t) & e(t)=r(t)*s(t)!
  const pllInHilb = new Float32Array(n);
  const pRe = new Float32Array(n);
  const pIm = new Float32Array(n);
  computeHilbertTransform(activeFrontEndRf, pllInHilb, pRe, pIm);

  const pllVcoSamples = new Float32Array(n);
  const pllPhaseDetectorSamples = new Float32Array(n);
  const pllCtrlRaw = new Float32Array(n);
  const pllPhi1Deg: number[] = [];
  const pllPhi2Deg: number[] = [];
  const pllPhaseErrDeg: number[] = [];
  const pllTimeMs: number[] = [];

  const wn = 2 * Math.PI * Math.max(80, pllBandwidthHz);
  const zeta = 0.85;
  const kpLoop = 2 * zeta * wn;
  const kiLoop = wn * wn;

  const pllStart = 48;
  const pllEnd = n - 64;
  const initInPhase = Math.atan2(pllInHilb[pllStart], activeFrontEndRf[pllStart]);
  const initCarrierPhase = 2 * Math.PI * carrierHz * timeAxisSec[pllStart];
  let phi1Unwrapped = initInPhase - initCarrierPhase;
  let prevPhi1Wrapped = initInPhase - initCarrierPhase;
  let vcoPhase = phi1Unwrapped - 0.58; // +33 deg initial phase error to watch lock settling!
  let loopIntegrator = 0;
  const recordStride = Math.max(1, Math.floor((pllEnd - pllStart) / 110));

  for (let i = pllStart; i < pllEnd; i++) {
    const t = timeAxisSec[i];
    const freeCarrier = 2 * Math.PI * carrierHz * t;
    const rawIn = Math.atan2(pllInHilb[i], activeFrontEndRf[i]) - freeCarrier;
    let dPhi1 = rawIn - prevPhi1Wrapped;
    while (dPhi1 > Math.PI) dPhi1 -= 2 * Math.PI;
    while (dPhi1 < -Math.PI) dPhi1 += 2 * Math.PI;
    prevPhi1Wrapped = rawIn;
    phi1Unwrapped += dPhi1;

    let err = phi1Unwrapped - vcoPhase;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;

    const pdBaseband = Math.sin(err);
    loopIntegrator += kiLoop * pdBaseband * dt;
    const vcoFreqOffsetRad = kpLoop * pdBaseband + loopIntegrator;
    vcoPhase += vcoFreqOffsetRad * dt;

    // Physical RF quadrature VCO r(t) = Av * sin(2*pi*fc*t + phi2) & RF multiplier e(t) = r(t)*s(t)
    const vcoRf = carrierAmpV * Math.sin(freeCarrier + vcoPhase);
    pllVcoSamples[i] = vcoRf;
    pllPhaseDetectorSamples[i] = (vcoRf * activeFrontEndRf[i]) / Math.max(1e-3, carrierAmpV);

    // Control voltage v(t) = (kf / kv) * m(t) (Slide 66!)
    const rawCtrl = (vcoFreqOffsetRad / (2 * Math.PI * Math.max(1, peakDevHz) * Math.max(0.25, pllKvScale))) * peakM;
    pllCtrlRaw[i] = rawCtrl;

    if ((i - pllStart) % recordStride === 0) {
      pllTimeMs.push((t - timeAxisSec[pllStart]) * 1000);
      pllPhi1Deg.push((phi1Unwrapped * 180) / Math.PI);
      pllPhi2Deg.push((vcoPhase * 180) / Math.PI);
      pllPhaseErrDeg.push((err * 180) / Math.PI);
    }
  }
  for (let i = 0; i < pllStart; i++) {
    pllCtrlRaw[i] = pllCtrlRaw[pllStart];
    pllVcoSamples[i] = carrierAmpV * Math.sin(2 * Math.PI * carrierHz * timeAxisSec[i] + vcoPhase);
    pllPhaseDetectorSamples[i] = (pllVcoSamples[i] * activeFrontEndRf[i]) / Math.max(1e-3, carrierAmpV);
  }
  for (let i = pllEnd; i < n; i++) {
    pllCtrlRaw[i] = pllCtrlRaw[pllEnd - 1];
    pllVcoSamples[i] = carrierAmpV * Math.sin(2 * Math.PI * carrierHz * timeAxisSec[i] + vcoPhase);
    pllPhaseDetectorSamples[i] = (pllVcoSamples[i] * activeFrontEndRf[i]) / Math.max(1e-3, carrierAmpV);
  }

  let pllLoopLpfSamples = postLpf(
    pllCtrlRaw,
    Math.min(carrierHz * 0.45, Math.max(120, pllBandwidthHz * 1.4)),
  );
  if (demodAngleMode === 'pm') {
    const integ = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      integ[i] = integ[i - 1] + 0.5 * (pllLoopLpfSamples[i] + pllLoopLpfSamples[i - 1]) * dt;
    }
    let pmDc = 0;
    for (let i = steadyStart; i < steadyEnd; i++) pmDc += integ[i];
    pmDc /= Math.max(1, steadyEnd - steadyStart);
    for (let i = 0; i < n; i++) integ[i] -= pmDc;
    pllLoopLpfSamples = postLpf(integ);
  }
  const pllRecovered = new Float32Array(n);
  for (let i = 0; i < n; i++) pllRecovered[i] = pllLoopLpfSamples[i] * pllKvScale;

  // Error % over steady-state window
  const slopeErrorPct = Math.min(
    100,
    computeNormalizedRmsErrorPct(msgZeroMean, slopeRecovered, steadyStart, steadyEnd),
  );
  const discriminatorErrorPct = Math.min(
    100,
    computeNormalizedRmsErrorPct(msgZeroMean, discriminatorRecovered, steadyStart, steadyEnd),
  );
  const pllErrorPct = Math.min(
    100,
    computeNormalizedRmsErrorPct(msgZeroMean, pllRecovered, steadyStart, steadyEnd),
  );

  // Noise threshold sweep curves
  const noiseCurveRmsV: number[] = [];
  const slopeSnrCurveDb: number[] = [];
  const discSnrCurveDb: number[] = [];
  const pllSnrCurveDb: number[] = [];
  const sigPassW = computeSamplePowerW(channelSigOnly);
  const bwScale = Math.max(0.15, (rxHalfBw * 2) / (sampleRateHz * 0.5));
  const fmImprovementBase = Math.max(1, 1.5 * beta * beta * (carsonBwHz / Math.max(1, msgBwHz)));

  for (let nr = 0.02; nr <= 0.62; nr += 0.04) {
    noiseCurveRmsV.push(Number(nr.toFixed(2)));
    const np = Math.max(1e-9, nr * nr * bwScale);
    const cnrLin = sigPassW / np;
    const cnrDb = 10 * Math.log10(Math.max(1e-6, cnrLin));

    const discThreshPenalty = 1 + Math.exp(-(cnrDb - 10) * 0.8) * 14;
    const pllThreshPenalty = 1 + Math.exp(-(cnrDb - 6.5) * 0.8) * 10;

    slopeSnrCurveDb.push(Math.max(-5, cnrDb + 10 * Math.log10(Math.max(0.5, fmImprovementBase * 0.28))));
    discSnrCurveDb.push(
      Math.max(-5, 10 * Math.log10(Math.max(1e-3, (cnrLin * fmImprovementBase) / discThreshPenalty))),
    );
    pllSnrCurveDb.push(
      Math.max(-5, 10 * Math.log10(Math.max(1e-3, (cnrLin * fmImprovementBase * 1.15) / pllThreshPenalty))),
    );
  }

  const activeRecovered =
    activeMethod === 'slope'
      ? slopeRecovered
      : activeMethod === 'discriminator'
      ? discriminatorRecovered
      : pllRecovered;

  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const activeErrFrac = Math.max(
    1e-4,
    (activeMethod === 'slope' ? slopeErrorPct : activeMethod === 'discriminator' ? discriminatorErrorPct : pllErrorPct) / 100,
  );
  const measuredOutSnrDb = Math.min(45, 20 * Math.log10(1 / activeErrFrac));
  const outputSnrDb = noiseRmsV > 1e-6 ? Math.min(measuredOutSnrDb, channelSnrDb + 18) : measuredOutSnrDb;

  const modSpec = computeStageSpectrum(fmSamples, sampleRateHz);
  const measuredBw99Hz = measureCenteredPowerBandwidthHz(
    modSpec.freqHz,
    modSpec.magV,
    carrierHz,
    Math.max(carsonBwHz, msgBwHz * 6),
    0.99,
  );

  // Switchable 6-Stage Chain matching activeMethod (backward compatible length = 6)
  const commonFront: StageChainEntry[] = [
    makeAngleStage('demod-msg', 'Message m(t)', 'Baseband input', 'message', timeAxisSec, msgZeroMean, sampleRateHz),
    makeAngleStage('demod-mod', demodAngleMode === 'fm' ? 'FM Modulator' : 'PM Modulator', `Δf = ${peakDevHz} Hz, β = ${beta.toFixed(2)}`, 'modulated', timeAxisSec, fmSamples, sampleRateHz),
    makeAngleStage('demod-ch', 'Channel', `-${attenuationDb.toFixed(1)} dB, AM ${amFadingPct}%, σn=${noiseRmsV.toFixed(2)}V`, 'noise', timeAxisSec, rxRfSamples, sampleRateHz),
  ];

  const activeConvWave = activeMethod === 'slope' ? slopeTankOut : discSlopeOut;
  const activeEnvWave = activeMethod === 'slope' ? slopeEnvRaw : discEnvRaw;

  const methodStages: StageChainEntry[] =
    activeMethod === 'pll'
      ? [
          makeAngleStage('demod-lim', limiterEnabled ? 'Hard Limiter' : 'Limiter Bypassed', limiterEnabled ? 'Clips AM to ±Ac' : 'AM ripple leaks', 'carrier', timeAxisSec, limiterEnabled ? hardClippedRfSamples : rxRfSamples, sampleRateHz),
          makeAngleStage('demod-pd', 'Phase Detector (e=r·s)', `Baseband & 2fc (${carrierHz * 2} Hz)`, 'carrier', timeAxisSec, pllPhaseDetectorSamples, sampleRateHz),
          makeAngleStage('demod-out', 'Loop Filter & Output', `PLL m̂(t) (${pllErrorPct.toFixed(1)}% err)`, 'recovered', timeAxisSec, pllRecovered, sampleRateHz),
        ]
      : [
          makeAngleStage('demod-lim', limiterEnabled ? 'Hard Limiter + BPF' : 'Limiter Bypassed', limiterEnabled ? 'Constant-amp FM' : 'AM ripple passes', 'carrier', timeAxisSec, activeFrontEndRf, sampleRateHz),
          makeAngleStage('demod-conv', activeMethod === 'slope' ? 'Detuned Slope Tank' : 'Slope d/dt (H1(f))', 'FM → AM conversion', 'carrier', timeAxisSec, activeConvWave, sampleRateHz),
          makeAngleStage('demod-out', 'Envelope & Output', `${activeMethod === 'slope' ? 'Slope' : 'Disc.'} m̂(t) (${(activeMethod === 'slope' ? slopeErrorPct : discriminatorErrorPct).toFixed(1)}% err)`, 'recovered', timeAxisSec, activeRecovered, sampleRateHz),
        ];

  return {
    sampleRateHz,
    timeAxisSec,
    stages: [...commonFront, ...methodStages],
    messageSamples: msgZeroMean,
    txFmSamples: fmSamples,
    noisyRfSamples: rxRfSamples,
    hardClippedRfSamples,
    limiterBpfSamples,
    limitedRfSamples: hardClippedRfSamples,
    fmToAmConvSamples: activeConvWave,
    envelopeDetectedSamples: activeEnvWave,
    slopeCurveFreqHz,
    slopeCurveIdealGain,
    slopeCurveTankGain,
    pllVcoSamples,
    pllPhaseDetectorSamples,
    pllLoopLpfSamples,
    pllTimeMs,
    pllPhi1Deg,
    pllPhi2Deg,
    pllPhaseErrDeg,
    slopeRecovered,
    discriminatorRecovered,
    pllRecovered,
    activeRecovered,
    slopeErrorPct,
    discriminatorErrorPct,
    pllErrorPct,
    noiseCurveRmsV,
    slopeSnrCurveDb,
    discSnrCurveDb,
    pllSnrCurveDb,
    beta,
    peakDevHz,
    carsonBwHz,
    measuredBw99Hz,
    totalTxPowerW: computeSamplePowerW(fmSamples),
    channelSnrDb,
    outputSnrDb,
  };
}

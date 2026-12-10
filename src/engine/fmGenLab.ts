import {
  computeHilbertTransform,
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
} from './amplitudeModulation';
import type { AngleMode } from './angleModulation';

// ---------- Shared Helpers ----------

export interface LabMessageData {
  sampleRateHz: number;
  sampleCount: number;
  timeAxisSec: Float32Array;
  messageSamples: Float32Array;
  normMsg: Float32Array;
  intNorm: Float32Array;
  diffNorm: Float32Array;
  peakM: number;
  messageBwHz: number;
}

export function buildLabMessage(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  sampleCount?: number;
  highestSpectralHz: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}): LabMessageData {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    sampleCount = 4096,
    highestSpectralHz,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz,
  } = options;

  const sampleRateHz = planSampleRateHz(
    Math.max(4000, highestSpectralHz + messageFreqHz * 4),
    5,
    32768,
  );
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) timeAxisSec[i] = i * dt;

  const { samples: rawMsg, bandwidthHz } = buildSourceSamples({
    sourceKind,
    sampleCount,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
    cosineSinusoid: false,
  });

  // Preserve zero-DC analytical waveforms (sinusoid, triangle, pulse, audio-chord) without
  // distorting peaks via finite-window mean subtraction; only strip residual DC on uploaded audio.
  const messageSamples = new Float32Array(sampleCount);
  let meanM = 0;
  if (sourceKind === 'audio-file') {
    for (let i = 0; i < sampleCount; i++) meanM += rawMsg[i];
    meanM /= sampleCount;
  }
  let peakM = 1e-6;
  for (let i = 0; i < sampleCount; i++) {
    const v = rawMsg[i] - meanM;
    messageSamples[i] = v;
    const a = Math.abs(v);
    if (a > peakM) peakM = a;
  }

  const normMsg = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) normMsg[i] = messageSamples[i] / peakM;

  // Periodic zero-mean trapezoidal integral of normMsg
  const intNorm = new Float32Array(sampleCount);
  for (let i = 1; i < sampleCount; i++) {
    intNorm[i] = intNorm[i - 1] + 0.5 * (normMsg[i] + normMsg[i - 1]) * dt;
  }
  if (sourceKind === 'audio-file') {
    let intMean = 0;
    for (let i = 0; i < sampleCount; i++) intMean += intNorm[i];
    intMean /= sampleCount;
    for (let i = 0; i < sampleCount; i++) intNorm[i] -= intMean;
  } else {
    // Center strictly by (max+min)/2 so analytical sinusoid/triangle/pulse integrals stay symmetric ±peak
    let intMin = Infinity;
    let intMax = -Infinity;
    for (let i = 0; i < sampleCount; i++) {
      if (intNorm[i] < intMin) intMin = intNorm[i];
      if (intNorm[i] > intMax) intMax = intNorm[i];
    }
    const mid = 0.5 * (intMin + intMax);
    for (let i = 0; i < sampleCount; i++) intNorm[i] -= mid;
  }

  // Smooth finite-difference derivative dm_norm/dt (1-2-1 smoothed to prevent Inf/NaN at step edges)
  const smoothed = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const prev = normMsg[Math.max(0, i - 1)];
    const next = normMsg[Math.min(sampleCount - 1, i + 1)];
    smoothed[i] = 0.25 * prev + 0.5 * normMsg[i] + 0.25 * next;
  }
  const diffNorm = new Float32Array(sampleCount);
  for (let i = 1; i < sampleCount - 1; i++) {
    diffNorm[i] = (smoothed[i + 1] - smoothed[i - 1]) / (2 * dt);
  }
  diffNorm[0] = (smoothed[1] - smoothed[0]) / dt;
  diffNorm[sampleCount - 1] =
    (smoothed[sampleCount - 1] - smoothed[sampleCount - 2]) / dt;

  return {
    sampleRateHz,
    sampleCount,
    timeAxisSec,
    messageSamples,
    normMsg,
    intNorm,
    diffNorm,
    peakM,
    messageBwHz: bandwidthHz,
  };
}

export function computeButterworthBpf(
  samples: Float32Array,
  sampleRateHz: number,
  centerHz: number,
  bandwidthHz: number,
  order = 4,
): Float32Array {
  const halfBw = Math.max(25, bandwidthHz * 0.5);
  const safeOrder = Math.max(2, Math.min(10, Math.round(order)));
  return applyFrequencyDomainFilter(samples, sampleRateHz, (f) => {
    const af = Math.abs(f);
    if (af < 10) return { re: 0, im: 0 };
    const ratio = Math.abs(af - centerHz) / halfBw;
    const mag = 1 / Math.sqrt(1 + Math.pow(ratio, 2 * safeOrder));
    return { re: mag, im: 0 };
  });
}

export function measureClusterCentroidHz(
  freqHz: Float32Array,
  magV: Float32Array,
  minSearchHz = 50,
  clusterHalfWindowHz = 1200,
): number {
  if (freqHz.length < 4) return 0;
  let peakBin = 0;
  let peakVal = -1;
  for (let i = 1; i < freqHz.length; i++) {
    if (freqHz[i] < minSearchHz) continue;
    if (magV[i] > peakVal) {
      peakVal = magV[i];
      peakBin = i;
    }
  }
  if (peakVal <= 1e-12) return 0;
  const fPeak = freqHz[peakBin];
  let weightedSum = 0;
  let totalPow = 0;
  for (let i = 1; i < freqHz.length; i++) {
    if (Math.abs(freqHz[i] - fPeak) <= clusterHalfWindowHz) {
      const p = magV[i] * magV[i];
      weightedSum += freqHz[i] * p;
      totalPow += p;
    }
  }
  return totalPow > 1e-18 ? weightedSum / totalPow : fPeak;
}

export function extractInstantaneousFreqHz(
  rfSamples: Float32Array,
  sampleRateHz: number,
  referenceCenterHz: number,
  basebandLpfHz: number,
): Float32Array {
  const n = rfSamples.length;
  const hilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(rfSamples, hilb, wRe, wIm);

  const rawFreq = new Float32Array(n);
  const twoPiDt = (2 * Math.PI) / sampleRateHz;
  let prevRe = rfSamples[0];
  let prevIm = hilb[0];

  for (let i = 1; i < n; i++) {
    const re = rfSamples[i];
    const im = hilb[i];
    const cRe = re * prevRe + im * prevIm;
    const cIm = im * prevRe - re * prevIm;
    const dPhi = Math.atan2(cIm, cRe);
    rawFreq[i] = dPhi / twoPiDt - referenceCenterHz;
    prevRe = re;
    prevIm = im;
  }
  rawFreq[0] = rawFreq[1];

  const safeCut = Math.min(sampleRateHz * 0.35, Math.max(120, basebandLpfHz));
  return applyFrequencyDomainFilter(rawFreq, sampleRateHz, (f) => {
    const r = Math.abs(f) / safeCut;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });
}

export function measurePeakInteriorAbs(arr: Float32Array, trimFrac = 0.18): number {
  const n = arr.length;
  const start = Math.floor(n * trimFrac);
  const end = Math.ceil(n * (1 - trimFrac));
  const count = Math.max(1, end - start);
  let mean = 0;
  for (let i = start; i < end; i++) mean += arr[i];
  mean /= count;
  let maxVal = 0;
  for (let i = start; i < end; i++) {
    const a = Math.abs(arr[i] - mean);
    if (a > maxVal) maxVal = a;
  }
  return maxVal;
}

export function measureCenteredBw99Hz(
  freqHz: Float32Array,
  magV: Float32Array,
  centerHz: number,
  searchHalfHz: number,
): number {
  if (freqHz.length < 2) return 0;
  const df = freqHz[1] - freqHz[0];
  const centerIdx = Math.round(centerHz / Math.max(1e-6, df));
  const maxBins = Math.min(
    Math.floor(searchHalfHz / Math.max(1e-6, df)),
    freqHz.length - 1 - Math.max(0, centerIdx),
  );
  let totalPow = 0;
  for (let off = 0; off <= maxBins; off++) {
    const lo = centerIdx - off;
    const hi = centerIdx + off;
    if (off === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) totalPow += magV[centerIdx] ** 2;
    } else {
      if (lo >= 0 && lo < magV.length) totalPow += magV[lo] ** 2;
      if (hi >= 0 && hi < magV.length) totalPow += magV[hi] ** 2;
    }
  }
  if (totalPow <= 1e-18) return 0;
  const target = totalPow * 0.99;
  let cum = 0;
  for (let off = 0; off <= maxBins; off++) {
    const lo = centerIdx - off;
    const hi = centerIdx + off;
    if (off === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) cum += magV[centerIdx] ** 2;
    } else {
      if (lo >= 0 && lo < magV.length) cum += magV[lo] ** 2;
      if (hi >= 0 && hi < magV.length) cum += magV[hi] ** 2;
    }
    if (cum >= target) return Math.max(2 * df, 2 * off * df);
  }
  return 2 * maxBins * df;
}

// ============================================================================
// A1. DIRECT WIDEBAND FM USING A VCO
// ============================================================================

export interface DirectVcoParams {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierHz: number;
  carrierAmpV: number;
  kfHzPerV: number;
  vcoTuneOffsetV: number;
  vcoMaxDevLimitHz: number;
  paGain: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export interface DirectVcoResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  messageSamples: Float32Array;
  tuningVoltageSamples: Float32Array;
  idealInstFreqHz: Float32Array;
  actualInstFreqHz: Float32Array;
  vcoRfSamples: Float32Array;
  paRfSamples: Float32Array;
  vcoSpectrumFreqHz: Float32Array;
  vcoSpectrumMagV: Float32Array;
  paSpectrumMagV: Float32Array;
  idealDeltaFHz: number;
  actualDeltaFHz: number;
  beta: number;
  carsonBwHz: number;
  measuredBw99Hz: number;
  isClipped: boolean;
  clippedSamplesPct: number;
  minInstFreqHz: number;
  maxInstFreqHz: number;
  vcoPowerW: number;
  paPowerW: number;
}

export function evaluateDirectVcoLab(params: DirectVcoParams): DirectVcoResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierHz,
    carrierAmpV,
    kfHzPerV,
    vcoTuneOffsetV,
    vcoMaxDevLimitHz,
    paGain,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz,
  } = params;

  const idealDeltaFHz = Math.abs(kfHzPerV * messageAmpV);
  const offsetHz = kfHzPerV * vcoTuneOffsetV;
  const maxPossibleFreq =
    carrierHz + Math.min(vcoMaxDevLimitHz, idealDeltaFHz + Math.abs(offsetHz));

  const msg = buildLabMessage({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    sampleCount: 4096,
    highestSpectralHz: Math.max(carrierHz + 2500, maxPossibleFreq + 2000),
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
  });

  const n = msg.sampleCount;
  const dt = 1 / msg.sampleRateHz;
  const tuningVoltageSamples = new Float32Array(n);
  const idealInstFreqHz = new Float32Array(n);
  const actualInstFreqHz = new Float32Array(n);
  const vcoRfSamples = new Float32Array(n);
  const paRfSamples = new Float32Array(n);

  const fMinRail = Math.max(80, carrierHz - Math.max(50, vcoMaxDevLimitHz));
  const fMaxRail = carrierHz + Math.max(50, vcoMaxDevLimitHz);
  let clippedCount = 0;
  let minF = Infinity;
  let maxF = -Infinity;
  let maxDevActual = 0;

  let phase = 0;
  for (let i = 0; i < n; i++) {
    const vTune = msg.messageSamples[i] + vcoTuneOffsetV;
    tuningVoltageSamples[i] = vTune;
    const fIdeal = carrierHz + kfHzPerV * vTune;
    idealInstFreqHz[i] = fIdeal;

    const fClamped = Math.min(fMaxRail, Math.max(fMinRail, fIdeal));
    if (Math.abs(fClamped - fIdeal) > 1e-3) {
      clippedCount++;
    }
    actualInstFreqHz[i] = fClamped;
    if (fClamped < minF) minF = fClamped;
    if (fClamped > maxF) maxF = fClamped;

    const dev = Math.abs(fClamped - carrierHz);
    if (dev > maxDevActual) maxDevActual = dev;

    if (i > 0) {
      phase += 2 * Math.PI * 0.5 * (actualInstFreqHz[i - 1] + fClamped) * dt;
    }
    const vcoVal = carrierAmpV * Math.cos(phase);
    vcoRfSamples[i] = vcoVal;
    paRfSamples[i] = vcoVal * paGain;
  }

  const vcoSpec = computeStageSpectrum(vcoRfSamples, msg.sampleRateHz);
  const paSpec = computeStageSpectrum(paRfSamples, msg.sampleRateHz);

  const beta = maxDevActual / Math.max(1, messageFreqHz);
  const carsonBwHz = 2 * (maxDevActual + msg.messageBwHz);
  const measuredBw99Hz = measureCenteredBw99Hz(
    paSpec.freqHz,
    paSpec.magV,
    carrierHz + (clippedCount === 0 ? offsetHz : 0),
    Math.max(carsonBwHz * 1.4, msg.messageBwHz * 6),
  );

  return {
    sampleRateHz: msg.sampleRateHz,
    timeAxisSec: msg.timeAxisSec,
    messageSamples: msg.messageSamples,
    tuningVoltageSamples,
    idealInstFreqHz,
    actualInstFreqHz,
    vcoRfSamples,
    paRfSamples,
    vcoSpectrumFreqHz: vcoSpec.freqHz,
    vcoSpectrumMagV: vcoSpec.magV,
    paSpectrumMagV: paSpec.magV,
    idealDeltaFHz,
    actualDeltaFHz: maxDevActual,
    beta,
    carsonBwHz,
    measuredBw99Hz,
    isClipped: clippedCount > 0,
    clippedSamplesPct: (clippedCount / n) * 100,
    minInstFreqHz: minF,
    maxInstFreqHz: maxF,
    vcoPowerW: computeSamplePowerW(vcoRfSamples),
    paPowerW: computeSamplePowerW(paRfSamples),
  };
}

// ============================================================================
// A2. DIRECT PM USING A VARIABLE PHASE SHIFTER
// ============================================================================

export interface DirectPmParams {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierHz: number;
  carrierAmpV: number;
  kpRadPerV: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export interface DirectPmResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  messageSamples: Float32Array;
  phaseDeviationRad: Float32Array;
  pmInstFreqHz: Float32Array;
  fmEqInstFreqHz: Float32Array;
  carrierRefSamples: Float32Array;
  pmRfSamples: Float32Array;
  fmRefSamples: Float32Array;
  pmSpectrumFreqHz: Float32Array;
  pmSpectrumMagV: Float32Array;
  fmRefSpectrumMagV: Float32Array;
  peakPhaseDevRad: number;
  peakPhaseDevDeg: number;
  equivalentDeltaFHz: number;
  carsonBwHz: number;
}

export function evaluateDirectPmLab(params: DirectPmParams): DirectPmResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierHz,
    carrierAmpV,
    kpRadPerV,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz,
  } = params;

  const peakPhaseDevRad = Math.abs(kpRadPerV * messageAmpV);
  const equivalentDeltaFHz = peakPhaseDevRad * messageFreqHz;

  const msg = buildLabMessage({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    sampleCount: 4096,
    highestSpectralHz: carrierHz + Math.max(2500, equivalentDeltaFHz * 2.5 + messageFreqHz * 4),
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
  });

  const n = msg.sampleCount;
  const phaseDeviationRad = new Float32Array(n);
  const pmInstFreqHz = new Float32Array(n);
  const fmEqInstFreqHz = new Float32Array(n);
  const carrierRefSamples = new Float32Array(n);
  const pmRfSamples = new Float32Array(n);
  const fmRefSamples = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = msg.timeAxisSec[i];
    const phiPm = kpRadPerV * msg.messageSamples[i];
    phaseDeviationRad[i] = phiPm;

    const dmDt = msg.diffNorm[i] * msg.peakM;
    pmInstFreqHz[i] = carrierHz + (kpRadPerV / (2 * Math.PI)) * dmDt;
    fmEqInstFreqHz[i] = carrierHz + equivalentDeltaFHz * msg.normMsg[i];

    const wcT = 2 * Math.PI * carrierHz * t;
    carrierRefSamples[i] = carrierAmpV * Math.cos(wcT);
    pmRfSamples[i] = carrierAmpV * Math.cos(wcT + phiPm);

    const phiFmEq = 2 * Math.PI * equivalentDeltaFHz * msg.intNorm[i];
    fmRefSamples[i] = carrierAmpV * Math.cos(wcT + phiFmEq);
  }

  const pmSpec = computeStageSpectrum(pmRfSamples, msg.sampleRateHz);
  const fmSpec = computeStageSpectrum(fmRefSamples, msg.sampleRateHz);

  return {
    sampleRateHz: msg.sampleRateHz,
    timeAxisSec: msg.timeAxisSec,
    messageSamples: msg.messageSamples,
    phaseDeviationRad,
    pmInstFreqHz,
    fmEqInstFreqHz,
    carrierRefSamples,
    pmRfSamples,
    fmRefSamples,
    pmSpectrumFreqHz: pmSpec.freqHz,
    pmSpectrumMagV: pmSpec.magV,
    fmRefSpectrumMagV: fmSpec.magV,
    peakPhaseDevRad,
    peakPhaseDevDeg: (peakPhaseDevRad * 180) / Math.PI,
    equivalentDeltaFHz,
    carsonBwHz: 2 * (equivalentDeltaFHz + msg.messageBwHz),
  };
}

// ============================================================================
// A3. STABILIZED DIRECT FM USING A PLL FEEDBACK LOOP AROUND THE VCO
// ============================================================================

export type PllLockState = 'unlocked' | 'acquiring' | 'locked' | 'disturbance';

export interface PllDirectFmParams {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  fRefHz: number;
  divN: number;
  vcoFreeOffsetHz: number;
  disturbanceStepHz: number;
  kfHzPerV: number;
  loopBwHz: number;
  loopDamping: number;
  loopGainScale: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export interface PllDirectFmResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  messageSamples: Float32Array;
  targetCenterHz: number;
  freeRunningCenterHz: number;
  refCrystalSamples: Float32Array;
  dividedVcoSamples: Float32Array;
  phaseErrorRad: Float32Array;
  pdOutputSamples: Float32Array;
  loopCorrectionHz: Float32Array;
  messageTuneHz: Float32Array;
  combinedTuneHz: Float32Array;
  vcoInstFreqHz: Float32Array;
  vcoOutputSamples: Float32Array;
  paOutputSamples: Float32Array;
  spectrumFreqHz: Float32Array;
  spectrumMagV: Float32Array;
  lockState: PllLockState;
  finalFreqErrorHz: number;
  initialFreqErrorHz: number;
  finalPhaseErrorDeg: number;
  modCancellationPct: number;
  modAttenDb: number;
  isModulationCancelled: boolean;
  disturbanceTimeMs: number;
}

export function evaluatePllDirectFmLab(params: PllDirectFmParams): PllDirectFmResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    fRefHz,
    divN,
    vcoFreeOffsetHz,
    disturbanceStepHz,
    kfHzPerV,
    loopBwHz,
    loopDamping,
    loopGainScale,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz,
  } = params;

  const targetCenterHz = fRefHz * divN;
  const peakDevHz = kfHzPerV * messageAmpV;
  const highestHz = Math.max(
    targetCenterHz + Math.abs(vcoFreeOffsetHz) + Math.abs(disturbanceStepHz) + peakDevHz * 2 + 1500,
    4000,
  );

  const msg = buildLabMessage({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    sampleCount: 4096,
    highestSpectralHz: highestHz,
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
  });

  const n = msg.sampleCount;
  const dt = 1 / msg.sampleRateHz;
  const disturbanceIdx = Math.floor(n * 0.45);
  const disturbanceTimeMs = msg.timeAxisSec[disturbanceIdx] * 1000;

  const refCrystalSamples = new Float32Array(n);
  const dividedVcoSamples = new Float32Array(n);
  const phaseErrorRad = new Float32Array(n);
  const pdOutputSamples = new Float32Array(n);
  const loopCorrectionHz = new Float32Array(n);
  const messageTuneHz = new Float32Array(n);
  const combinedTuneHz = new Float32Array(n);
  const vcoInstFreqHz = new Float32Array(n);
  const vcoOutputSamples = new Float32Array(n);
  const paOutputSamples = new Float32Array(n);

  // Behavioral type-II 2nd-order control loop around the VCO (normalized at PD output after ÷N):
  // θ_err_div = θ_ref - θ_vco / N  =>  d(θ_err_div)/dt = 2π (f_ref - f_vco / N)
  // Loop Filter + PI correction drives VCO center in Hz:
  // Natural frequency ω_n = 2π * loopBwHz; damping ζ = loopDamping.
  // Because dθ/dt includes 2π and feedback uses ÷N, open-loop L(s) = (2π/N)(Kp/s + Ki/s²) = (2ζω_n s + ω_n²)/s²
  // requires dividing by 2π: Kp = 2*ζ*loopBwHz*N [Hz/rad], Ki = 2π*loopBwHz²*N [Hz/(rad·s)].
  const safeBwHz = Math.max(1, loopBwHz);
  const wn = 2 * Math.PI * safeBwHz;
  const gainFactor = Math.max(0, loopGainScale);
  const kpLoopHzPerRad = (2 * Math.max(0.2, loopDamping) * wn * divN * gainFactor) / (2 * Math.PI);
  const kiLoopHzPerRadSec = (wn * wn * divN * gainFactor) / (2 * Math.PI);

  // Low-pass filter on PD multiplier output to reject high-frequency ripple while preserving loop phase margin
  const pdLpfAlpha = Math.exp(-2 * Math.PI * Math.max(safeBwHz * 4, Math.min(fRefHz * 0.6, 800)) * dt);

  let thetaRef = 0;
  let thetaVco = 0;
  let integratorHz = 0;
  let pdFiltered = 0;
  let vcoCorrHz = 0;

  // If loopGainScale == 0 (open loop test) or huge offset, start at initial offset so we observe acquisition or unlock
  for (let i = 0; i < n; i++) {
    const t = msg.timeAxisSec[i];
    const activeDriftHz = vcoFreeOffsetHz + (i >= disturbanceIdx ? disturbanceStepHz : 0);
    const modHz = kfHzPerV * msg.messageSamples[i];
    messageTuneHz[i] = modHz;

    // 1. Reference crystal oscillator phase
    thetaRef = 2 * Math.PI * fRefHz * t;
    refCrystalSamples[i] = Math.cos(thetaRef);

    // 2. Divided VCO feedback signal (÷N)
    const thetaDiv = thetaVco / divN;
    dividedVcoSamples[i] = Math.cos(thetaDiv);

    // 3. Phase Detector comparing reference (+) vs ÷N feedback (-)
    // Wrapped phase error in [-π, π]
    let dTheta = (thetaRef - thetaDiv) % (2 * Math.PI);
    if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
    if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
    phaseErrorRad[i] = dTheta;

    // Sinusoidal/multiplier phase detector output includes sin(Δθ) + 2*f_ref carrier term
    const pdRaw = Math.sin(dTheta) - Math.sin(thetaRef + thetaDiv) * 0.35;
    pdOutputSamples[i] = pdRaw;
    pdFiltered = pdLpfAlpha * pdFiltered + (1 - pdLpfAlpha) * Math.sin(dTheta);

    // 4. Loop Filter produces center-frequency correction (before Summing Node Σ)
    // Pull-in range guard: if loop gain is zero or initial/disturbed beat is wildly outside loop capture range,
    // sin(dTheta) slips cycles honestly instead of magically snapping!
    if (gainFactor > 0.01) {
      integratorHz += kiLoopHzPerRadSec * pdFiltered * dt;
      // Soft physical op-amp rail limit on loop integrator
      const maxRail = Math.max(2500, targetCenterHz * 0.65);
      integratorHz = Math.max(-maxRail, Math.min(maxRail, integratorHz));
      vcoCorrHz = kpLoopHzPerRad * pdFiltered + integratorHz;
    } else {
      vcoCorrHz = 0;
    }
    loopCorrectionHz[i] = vcoCorrHz;

    // 5. Summing Node Σ AFTER Loop Filter: combines fast message + slow loop correction
    const totalTune = modHz + vcoCorrHz;
    combinedTuneHz[i] = totalTune;

    // 6. VCO instantaneous frequency
    const fVco = Math.max(80, targetCenterHz + activeDriftHz + totalTune);
    vcoInstFreqHz[i] = fVco;

    // 7. VCO phase accumulation & output
    thetaVco += 2 * Math.PI * fVco * dt;
    const vcoWave = carrierAmpV * Math.cos(thetaVco);
    vcoOutputSamples[i] = vcoWave;
    paOutputSamples[i] = vcoWave * 1.35;
  }

  // Evaluate cycle-averaged frequency error over an exact integer number of message periods
  // at the end of the simulation window so AC FM modulation cancels cleanly.
  const samplesPerMsgPeriod = Math.max(8, Math.round(msg.sampleRateHz / Math.max(10, messageFreqHz)));
  const tailBudget = Math.floor(n * 0.25);
  const wholePeriods = Math.max(1, Math.floor(tailBudget / samplesPerMsgPeriod));
  const tailLen = Math.min(tailBudget, wholePeriods * samplesPerMsgPeriod);
  const tailStart = Math.max(0, n - tailLen);
  let tailAvgFreq = 0;
  let tailRmsPhaseErr = 0;
  for (let i = tailStart; i < n; i++) {
    tailAvgFreq += vcoInstFreqHz[i];
    tailRmsPhaseErr += phaseErrorRad[i] * phaseErrorRad[i];
  }
  tailAvgFreq /= Math.max(1, n - tailStart);
  tailRmsPhaseErr = Math.sqrt(tailRmsPhaseErr / Math.max(1, n - tailStart));
  const finalFreqErrorHz = tailAvgFreq - targetCenterHz;
  const finalPhaseErrorDeg = (phaseErrorRad[n - 1] * 180) / Math.PI;

  // Check disturbance zone error shortly after step if disturbance != 0
  const postDistIdx = Math.min(n - 1, disturbanceIdx + Math.floor(n * 0.06));
  const postDistErrHz = Math.abs(
    vcoInstFreqHz[postDistIdx] - messageTuneHz[postDistIdx] - targetCenterHz,
  );

  // Check modulation cancellation: compare RMS of (vcoInstFreqHz - mean) vs RMS of messageTuneHz
  let meanInst = 0;
  for (let i = tailStart; i < n; i++) meanInst += vcoInstFreqHz[i];
  meanInst /= Math.max(1, n - tailStart);
  let modOutSq = 0;
  let modRefSq = 0;
  for (let i = tailStart; i < n; i++) {
    const acOut = vcoInstFreqHz[i] - meanInst;
    modOutSq += acOut * acOut;
    modRefSq += messageTuneHz[i] * messageTuneHz[i];
  }
  const modRatio = modRefSq > 1e-9 ? Math.sqrt(modOutSq / modRefSq) : 1;
  const modAttenDb = Math.max(0, -20 * Math.log10(Math.max(1e-3, modRatio)));
  const modCancellationPct = Math.max(0, Math.min(100, (1 - Math.min(1, modRatio)) * 100));

  // Determine lock state strictly from simulated errors
  const totalDriftAbs = Math.abs(vcoFreeOffsetHz + disturbanceStepHz);
  let lockState: PllLockState;
  if (gainFactor <= 0.01 || Math.abs(finalFreqErrorHz) > Math.max(45, totalDriftAbs * 0.45) || tailRmsPhaseErr > 1.2) {
    lockState = 'unlocked';
  } else if (Math.abs(disturbanceStepHz) >= 25 && postDistErrHz > Math.abs(disturbanceStepHz) * 0.2 && Math.abs(finalFreqErrorHz) > 12) {
    lockState = 'disturbance';
  } else if (Math.abs(finalFreqErrorHz) > 12 || tailRmsPhaseErr > 0.38) {
    lockState = 'acquiring';
  } else if (Math.abs(disturbanceStepHz) >= 25 && postDistErrHz > 18 && Math.abs(finalFreqErrorHz) <= 12) {
    lockState = 'locked';
  } else {
    lockState = 'locked';
  }

  const spec = computeStageSpectrum(vcoOutputSamples, msg.sampleRateHz);

  return {
    sampleRateHz: msg.sampleRateHz,
    timeAxisSec: msg.timeAxisSec,
    messageSamples: msg.messageSamples,
    targetCenterHz,
    freeRunningCenterHz: targetCenterHz + vcoFreeOffsetHz,
    refCrystalSamples,
    dividedVcoSamples,
    phaseErrorRad,
    pdOutputSamples,
    loopCorrectionHz,
    messageTuneHz,
    combinedTuneHz,
    vcoInstFreqHz,
    vcoOutputSamples,
    paOutputSamples,
    spectrumFreqHz: spec.freqHz,
    spectrumMagV: spec.magV,
    lockState,
    finalFreqErrorHz,
    initialFreqErrorHz: vcoFreeOffsetHz,
    finalPhaseErrorDeg,
    modCancellationPct,
    modAttenDb,
    isModulationCancelled: modCancellationPct > 15,
    disturbanceTimeMs,
  };
}

// ============================================================================
// A4. NARROWBAND ANGLE MODULATOR (β1 ≪ 1 QUADRATURE TOPOLOGY)
// ============================================================================

export interface NarrowbandAngleParams {
  sourceKind: AmSourceKind;
  angleMode: AngleMode;
  messageFreqHz: number;
  messageAmpV: number;
  carrierHz: number;
  carrierAmpV: number;
  beta1: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export interface NarrowbandAngleResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  messageSamples: Float32Array;
  phiSamples: Float32Array;
  carrierCosSamples: Float32Array;
  carrierSinSamples: Float32Array;
  quadProductSamples: Float32Array;
  nbOutputSamples: Float32Array;
  exactOutputSamples: Float32Array;
  envelopeSamples: Float32Array;
  nbSpectrumFreqHz: Float32Array;
  nbSpectrumMagV: Float32Array;
  exactSpectrumMagV: Float32Array;
  peakDevHz: number;
  beta1: number;
  envelopeRipplePct: number;
  isSmallAngleValid: boolean;
}

export function evaluateNarrowbandAngleLab(
  params: NarrowbandAngleParams,
): NarrowbandAngleResult {
  const {
    sourceKind,
    angleMode,
    messageFreqHz,
    messageAmpV,
    carrierHz,
    carrierAmpV,
    beta1,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz,
  } = params;

  const peakDevHz = beta1 * messageFreqHz;
  const msg = buildLabMessage({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    sampleCount: 4096,
    highestSpectralHz: carrierHz + peakDevHz * 3 + messageFreqHz * 5,
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
  });

  const n = msg.sampleCount;
  const phiSamples = new Float32Array(n);
  const carrierCosSamples = new Float32Array(n);
  const carrierSinSamples = new Float32Array(n);
  const quadProductSamples = new Float32Array(n);
  const nbOutputSamples = new Float32Array(n);
  const exactOutputSamples = new Float32Array(n);
  const envelopeSamples = new Float32Array(n);

  let maxEnv = carrierAmpV;
  for (let i = 0; i < n; i++) {
    const t = msg.timeAxisSec[i];
    const wcT = 2 * Math.PI * carrierHz * t;
    const cCos = carrierAmpV * Math.cos(wcT);
    const cSin = carrierAmpV * Math.sin(wcT);
    const phi = angleMode === 'fm' ? 2 * Math.PI * peakDevHz * msg.intNorm[i] : beta1 * msg.normMsg[i];
    const prod = cSin * phi;
    const sNb = cCos - prod;
    const env = carrierAmpV * Math.hypot(1, phi);
    if (env > maxEnv) maxEnv = env;

    phiSamples[i] = phi;
    carrierCosSamples[i] = cCos;
    carrierSinSamples[i] = cSin;
    quadProductSamples[i] = prod;
    nbOutputSamples[i] = sNb;
    exactOutputSamples[i] = carrierAmpV * Math.cos(wcT + phi);
    envelopeSamples[i] = env;
  }

  const envelopeRipplePct = ((maxEnv - carrierAmpV) / Math.max(1e-6, carrierAmpV)) * 100;
  const nbSpec = computeStageSpectrum(nbOutputSamples, msg.sampleRateHz);
  const exSpec = computeStageSpectrum(exactOutputSamples, msg.sampleRateHz);

  return {
    sampleRateHz: msg.sampleRateHz,
    timeAxisSec: msg.timeAxisSec,
    messageSamples: msg.messageSamples,
    phiSamples,
    carrierCosSamples,
    carrierSinSamples,
    quadProductSamples,
    nbOutputSamples,
    exactOutputSamples,
    envelopeSamples,
    nbSpectrumFreqHz: nbSpec.freqHz,
    nbSpectrumMagV: nbSpec.magV,
    exactSpectrumMagV: exSpec.magV,
    peakDevHz,
    beta1,
    envelopeRipplePct,
    isSmallAngleValid: beta1 <= 0.35,
  };
}

// ============================================================================
// B. INDIRECT METHOD — ARMSTRONG MODULATOR, MULTIPLIER & MIXER LAB
// ============================================================================

export type ArmstrongArrangement = 'pre-post' | 'post-only' | 'custom';

export interface MultiplierStageResult {
  inputFcHz: number;
  inputDevHz: number;
  nominalN: number;
  selectedHarmonicK: number;
  bpfCenterHz: number;
  bpfBwHz: number;
  bpfOrder: number;
  bypassed: boolean;
  nonlinearSamples: Float32Array;
  nonlinearFreqHz: Float32Array;
  nonlinearMagV: Float32Array;
  harmonicMagnitudes: Array<{ k: number; freqHz: number; magV: number }>;
  filteredSamples: Float32Array;
  filteredFreqHz: Float32Array;
  filteredMagV: Float32Array;
  measuredOutputFcHz: number;
  measuredOutputDevHz: number;
  outputRmsV: number;
  phaseNoiseRiseDb: number;
}

/**
 * Simulates a genuine nonlinear class-C pulse harmonic generator followed by a tunable BPF
 * that isolates whichever harmonic falls inside [bpfCenterHz - bpfBwHz/2, bpfCenterHz + bpfBwHz/2].
 */
export function simulateMultiplierStage(options: {
  thetaInSamples: Float32Array;
  inputFcHz: number;
  inputDevHz: number;
  messageBwHz: number;
  carrierAmpV: number;
  sampleRateHz: number;
  nominalN: number;
  selectedHarmonicK: number;
  bpfCenterHz: number;
  bpfBwHz: number;
  bpfOrder: number;
  maxHarmonicOrder?: number;
}): MultiplierStageResult {
  const {
    thetaInSamples,
    inputFcHz,
    inputDevHz,
    messageBwHz,
    carrierAmpV,
    sampleRateHz,
    nominalN,
    selectedHarmonicK,
    bpfCenterHz,
    bpfBwHz,
    bpfOrder,
    maxHarmonicOrder = Math.max(8, nominalN + 2, selectedHarmonicK + 2),
  } = options;

  const n = thetaInSamples.length;
  const bypassed = nominalN <= 1;

  if (bypassed) {
    const pass = new Float32Array(n);
    for (let i = 0; i < n; i++) pass[i] = carrierAmpV * Math.cos(thetaInSamples[i]);
    const spec = computeStageSpectrum(pass, sampleRateHz);
    const measFc = measureClusterCentroidHz(spec.freqHz, spec.magV, 40, Math.max(400, inputDevHz * 2 + messageBwHz * 2));
    const inst = extractInstantaneousFreqHz(pass, sampleRateHz, measFc, messageBwHz * 1.5);
    const measDev = measurePeakInteriorAbs(inst);
    return {
      inputFcHz,
      inputDevHz,
      nominalN: 1,
      selectedHarmonicK: 1,
      bpfCenterHz: inputFcHz,
      bpfBwHz,
      bpfOrder,
      bypassed: true,
      nonlinearSamples: pass,
      nonlinearFreqHz: spec.freqHz,
      nonlinearMagV: spec.magV,
      harmonicMagnitudes: [{ k: 1, freqHz: inputFcHz, magV: carrierAmpV }],
      filteredSamples: pass,
      filteredFreqHz: spec.freqHz,
      filteredMagV: spec.magV,
      measuredOutputFcHz: measFc,
      measuredOutputDevHz: measDev,
      outputRmsV: Math.sqrt(computeSamplePowerW(pass)),
      phaseNoiseRiseDb: 0,
    };
  }

  // Genuine nonlinear class-C pulse shaping of cos(theta_in):
  // Narrow conduction tip pulse (cos theta > 0.72, ~±44 deg) yields rich, nearly flat harmonics k = 1..8
  // whose instantaneous phase is strictly k * theta_in(t) = 2π (k f_in) t + k φ_in(t)!
  const nonlinearSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = Math.cos(thetaInSamples[i]);
    const tip = Math.max(0, (c - 0.72) / 0.28);
    const pulse = tip * tip;
    nonlinearSamples[i] = carrierAmpV * (2.6 * pulse - 0.12);
  }

  const nlSpec = computeStageSpectrum(nonlinearSamples, sampleRateHz);
  const harmonicMagnitudes: Array<{ k: number; freqHz: number; magV: number }> = [];
  for (let k = 1; k <= maxHarmonicOrder; k++) {
    const fTarget = k * inputFcHz;
    if (fTarget >= sampleRateHz * 0.48) break;
    // Integrate power in ±(k*inputDevHz + 2*messageBwHz) around k*inputFcHz
    const halfSearch = Math.max(80, Math.min(inputFcHz * 0.42, k * inputDevHz + messageBwHz * 1.5));
    let pow = 0;
    for (let b = 0; b < nlSpec.freqHz.length; b++) {
      if (Math.abs(nlSpec.freqHz[b] - fTarget) <= halfSearch) {
        pow += nlSpec.magV[b] * nlSpec.magV[b];
      }
    }
    harmonicMagnitudes.push({ k, freqHz: fTarget, magV: Math.sqrt(pow) });
  }

  // Real bandpass filter centered at bpfCenterHz with bandwidth bpfBwHz (default >=6th order selectivity)
  const effectiveOrder = Math.max(6, bpfOrder);
  const bpfRaw = computeButterworthBpf(
    nonlinearSamples,
    sampleRateHz,
    bpfCenterHz,
    bpfBwHz,
    effectiveOrder,
  );

  // Measure target harmonic peak gain normalization (simulating tuned tank matching nominal harmonic level,
  // while honestly decaying to ~0 when bpfCenterHz is detuned off any harmonic!)
  const refBpf = computeButterworthBpf(
    nonlinearSamples,
    sampleRateHz,
    selectedHarmonicK * inputFcHz,
    bpfBwHz,
    effectiveOrder,
  );
  const refRms = Math.max(1e-4, Math.sqrt(computeSamplePowerW(refBpf)));
  const ampScale = (carrierAmpV / Math.SQRT2) / refRms;
  const filteredSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    filteredSamples[i] = bpfRaw[i] * ampScale;
  }

  const outSpec = computeStageSpectrum(filteredSamples, sampleRateHz);
  const measFc = measureClusterCentroidHz(
    outSpec.freqHz,
    outSpec.magV,
    40,
    Math.max(260, Math.min(bpfBwHz * 0.75, inputFcHz * 0.85)),
  );
  const inst = extractInstantaneousFreqHz(
    filteredSamples,
    sampleRateHz,
    measFc,
    Math.max(160, messageBwHz * 1.4),
  );
  const measDev = measurePeakInteriorAbs(inst);

  return {
    inputFcHz,
    inputDevHz,
    nominalN,
    selectedHarmonicK,
    bpfCenterHz,
    bpfBwHz,
    bpfOrder,
    bypassed: false,
    nonlinearSamples,
    nonlinearFreqHz: nlSpec.freqHz,
    nonlinearMagV: nlSpec.magV,
    harmonicMagnitudes,
    filteredSamples,
    filteredFreqHz: outSpec.freqHz,
    filteredMagV: outSpec.magV,
    measuredOutputFcHz: measFc,
    measuredOutputDevHz: measDev,
    outputRmsV: Math.sqrt(computeSamplePowerW(filteredSamples)),
    phaseNoiseRiseDb: 20 * Math.log10(Math.max(1, selectedHarmonicK)),
  };
}

export interface ArmstrongLabParams {
  sourceKind: AmSourceKind;
  angleMode: AngleMode;
  arrangement: ArmstrongArrangement;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  f1Hz: number;
  deltaF1Hz: number;
  preMultN: number;
  postMultN: number;
  /** Harmonic index isolated by Pre-Mixer Multiplier BPF (usually == preMultN) */
  preHarmonicSelect: number;
  preBpfCenterOffsetHz: number;
  preBpfBwHz: number;
  preBpfOrder: number;
  /** Harmonic index isolated by Post-Mixer Multiplier BPF (usually == postMultN) */
  postHarmonicSelect: number;
  postBpfCenterOffsetHz: number;
  postBpfBwHz: number;
  postBpfOrder: number;
  fLoHz: number;
  mixerSign: 'sum' | 'diff';
  mixerBpfBwHz: number;
  mixerNonIdealEnabled: boolean;
  paGain: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export interface ArmstrongStageRow {
  id: string;
  name: string;
  carrierHz: number;
  deltaFHz: number;
  beta: number;
  fmHz: number;
  carsonBwHz: number;
  phaseNoiseRiseDb: number;
}

export interface ArmstrongLabResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  messageSamples: Float32Array;
  messageBwHz: number;
  // Stage 1: Crystal NB Modulator
  f1Hz: number;
  deltaF1Hz: number;
  beta1: number;
  isSmallAngleValid: boolean;
  nbModSamples: Float32Array;
  nbModFreqHz: Float32Array;
  nbModMagV: Float32Array;
  // Stage 2: Pre-Mixer Multiplier (or Bypass when preMultN = 1)
  effectivePreN: number;
  preMult: MultiplierStageResult;
  // Stage 3: Mixer + LO
  fLoHz: number;
  mixerSign: 'sum' | 'diff';
  mixerSumFcHz: number;
  mixerDiffFcHz: number;
  mixerSelectedFcHz: number;
  mixerRejectedFcHz: number;
  isDiffSidebandInverted: boolean;
  isDiffFoldoverRisk: boolean;
  mixerPreBpfSamples: Float32Array;
  mixerPreBpfFreqHz: Float32Array;
  mixerPreBpfMagV: Float32Array;
  mixerOutSamples: Float32Array;
  mixerOutFreqHz: Float32Array;
  mixerOutMagV: Float32Array;
  mixerMeasuredDevHz: number;
  // Stage 4: Post-Mixer Multiplier (or Bypass when postMultN = 1)
  effectivePostN: number;
  postMult: MultiplierStageResult;
  // Stage 5: PA Output
  paGain: number;
  paPowerGainDb: number;
  paOutSamples: Float32Array;
  paOutFreqHz: Float32Array;
  paOutMagV: Float32Array;
  paPowerW: number;
  // Totals
  totalMultFactor: number;
  finalFormulaFcHz: number;
  finalMeasuredFcHz: number;
  finalFormulaDevHz: number;
  finalMeasuredDevHz: number;
  finalBeta: number;
  carsonBwHz: number;
  measuredBw99Hz: number;
  totalPhaseNoiseRiseDb: number;
  stageTable: ArmstrongStageRow[];
  phaseNoiseComparison: Array<{ n: number; label: string; riseDb: number; practicalNote: string }>;
}

export function evaluateArmstrongLab(params: ArmstrongLabParams): ArmstrongLabResult {
  const {
    sourceKind,
    angleMode,
    arrangement,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    f1Hz,
    deltaF1Hz,
    preMultN,
    postMultN,
    preHarmonicSelect,
    preBpfCenterOffsetHz,
    preBpfBwHz,
    preBpfOrder,
    postHarmonicSelect,
    postBpfCenterOffsetHz,
    postBpfBwHz,
    postBpfOrder,
    fLoHz,
    mixerSign,
    mixerBpfBwHz,
    mixerNonIdealEnabled,
    paGain,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz,
  } = params;

  const effectivePreN = arrangement === 'post-only' ? 1 : Math.max(1, Math.round(preMultN));
  const effectivePostN = Math.max(1, Math.round(postMultN));
  const activePreHarm = effectivePreN === 1 ? 1 : Math.max(1, Math.round(preHarmonicSelect));
  const activePostHarm = effectivePostN === 1 ? 1 : Math.max(1, Math.round(postHarmonicSelect));

  const fcPre = f1Hz * activePreHarm;
  const fSum = fcPre + fLoHz;
  const fDiff = Math.max(80, Math.abs(fcPre - fLoHz));
  const fcMix = mixerSign === 'sum' ? fSum : fDiff;
  const fcFinal = fcMix * activePostHarm;

  // Plan sample rate high enough to prevent aliasing across nonlinear harmonics of Pre & Post multipliers
  const highestHarmonicPre = f1Hz * Math.max(effectivePreN + 3, activePreHarm + 2);
  const highestHarmonicPost = fcMix * Math.max(effectivePostN + 2, activePostHarm + 2);
  const highestFreq = Math.max(
    highestHarmonicPre,
    fSum + fLoHz * 1.2,
    highestHarmonicPost + deltaF1Hz * activePreHarm * activePostHarm * 2,
    fcFinal + 2500,
  );

  const msg = buildLabMessage({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    sampleCount: 4096,
    highestSpectralHz: highestFreq,
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
  });

  const n = msg.sampleCount;
  const theta1 = new Float32Array(n);
  const nbModSamples = new Float32Array(n);
  const beta1 = deltaF1Hz / Math.max(1, messageFreqHz);

  for (let i = 0; i < n; i++) {
    const t = msg.timeAxisSec[i];
    const phi1 =
      angleMode === 'fm'
        ? 2 * Math.PI * deltaF1Hz * msg.intNorm[i]
        : beta1 * msg.normMsg[i];
    const th = 2 * Math.PI * f1Hz * t + phi1;
    theta1[i] = th;
    nbModSamples[i] = carrierAmpV * Math.cos(th);
  }
  const nbSpec = computeStageSpectrum(nbModSamples, msg.sampleRateHz);

  // Stage 2: Pre-Mixer Multiplier
  const preBpfCenter = Math.max(80, activePreHarm * f1Hz + preBpfCenterOffsetHz);
  const preMult = simulateMultiplierStage({
    thetaInSamples: theta1,
    inputFcHz: f1Hz,
    inputDevHz: deltaF1Hz,
    messageBwHz: msg.messageBwHz,
    carrierAmpV,
    sampleRateHz: msg.sampleRateHz,
    nominalN: effectivePreN,
    selectedHarmonicK: activePreHarm,
    bpfCenterHz: preBpfCenter,
    bpfBwHz: preBpfBwHz,
    bpfOrder: preBpfOrder,
    maxHarmonicOrder: Math.max(6, effectivePreN + 2, activePreHarm + 2),
  });

  // Extract continuous phase theta_pre(t) from preMult.filteredSamples via analytic Hilbert unwrap
  // Wait: using true filtered output phase means even if user detunes BPF or picks wrong harmonic,
  // the Mixer & Post-Multiplier receive the ACTUAL filtered RF waveform!
  const preHilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(preMult.filteredSamples, preHilb, wRe, wIm);

  // Stage 3: Mixer with LO
  const mixerPreBpfSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = msg.timeAxisSec[i];
    const loSig = Math.cos(2 * Math.PI * fLoHz * t);
    let mixVal = 2 * preMult.filteredSamples[i] * loSig;
    if (mixerNonIdealEnabled) {
      // LO feedthrough + 2nd-order spur at |2*fcPre - fLo|
      mixVal +=
        0.22 * carrierAmpV * loSig +
        0.15 * carrierAmpV * Math.cos(2 * Math.PI * (fcPre * 2 - fLoHz) * t);
    }
    mixerPreBpfSamples[i] = mixVal;
  }
  const mixerPreSpec = computeStageSpectrum(mixerPreBpfSamples, msg.sampleRateHz);

  // Mixer BPF selects sum or diff
  const mixerOutRaw = computeButterworthBpf(
    mixerPreBpfSamples,
    msg.sampleRateHz,
    fcMix,
    mixerBpfBwHz,
    6,
  );
  const mixRms = Math.max(1e-5, Math.sqrt(computeSamplePowerW(mixerOutRaw)));
  const mixScale = (carrierAmpV / Math.SQRT2) / mixRms;
  const mixerOutSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) mixerOutSamples[i] = mixerOutRaw[i] * mixScale;

  const mixerOutSpec = computeStageSpectrum(mixerOutSamples, msg.sampleRateHz);
  const mixerMeasFc = measureClusterCentroidHz(
    mixerOutSpec.freqHz,
    mixerOutSpec.magV,
    40,
    Math.max(450, mixerBpfBwHz * 0.75),
  );
  const mixerInst = extractInstantaneousFreqHz(
    mixerOutSamples,
    msg.sampleRateHz,
    mixerMeasFc,
    Math.max(160, msg.messageBwHz * 1.4),
  );
  const mixerMeasuredDevHz = measurePeakInteriorAbs(mixerInst);

  // Unwrap mixerOutSamples phase cleanly for Post-Multiplier nonlinear stage
  const mixHilb = new Float32Array(n);
  computeHilbertTransform(mixerOutSamples, mixHilb, wRe, wIm);
  const thetaMix = new Float32Array(n);
  let unwrapAcc = Math.atan2(mixHilb[0], mixerOutSamples[0]);
  thetaMix[0] = unwrapAcc;
  for (let i = 1; i < n; i++) {
    const cRe = mixerOutSamples[i] * mixerOutSamples[i - 1] + mixHilb[i] * mixHilb[i - 1];
    const cIm = mixHilb[i] * mixerOutSamples[i - 1] - mixerOutSamples[i] * mixHilb[i - 1];
    unwrapAcc += Math.atan2(cIm, cRe);
    thetaMix[i] = unwrapAcc;
  }

  // Stage 4: Post-Mixer Multiplier
  const postBpfCenter = Math.max(100, activePostHarm * fcMix + postBpfCenterOffsetHz);
  const devAtMixer = deltaF1Hz * activePreHarm;
  const postMult = simulateMultiplierStage({
    thetaInSamples: thetaMix,
    inputFcHz: fcMix,
    inputDevHz: devAtMixer,
    messageBwHz: msg.messageBwHz,
    carrierAmpV,
    sampleRateHz: msg.sampleRateHz,
    nominalN: effectivePostN,
    selectedHarmonicK: activePostHarm,
    bpfCenterHz: postBpfCenter,
    bpfBwHz: postBpfBwHz,
    bpfOrder: postBpfOrder,
    maxHarmonicOrder: Math.max(6, effectivePostN + 2, activePostHarm + 2),
  });

  // Stage 5: Final Power Amplifier (PA)
  const paOutSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    paOutSamples[i] = postMult.filteredSamples[i] * paGain;
  }
  const paSpec = computeStageSpectrum(paOutSamples, msg.sampleRateHz);
  const paPowerW = computeSamplePowerW(paOutSamples);
  const totalMultFactor = activePreHarm * activePostHarm;
  const finalFormulaDevHz = deltaF1Hz * totalMultFactor;
  const finalBeta = finalFormulaDevHz / Math.max(1, messageFreqHz);
  const carsonBwHz = 2 * (finalFormulaDevHz + msg.messageBwHz);
  const measuredBw99Hz = measureCenteredBw99Hz(
    paSpec.freqHz,
    paSpec.magV,
    postMult.measuredOutputFcHz,
    Math.max(carsonBwHz * 1.4, msg.messageBwHz * 6),
  );

  const stageTable: ArmstrongStageRow[] = [
    {
      id: 'nb-mod',
      name: '1. Crystal NB Mod',
      carrierHz: f1Hz,
      deltaFHz: deltaF1Hz,
      beta: beta1,
      fmHz: messageFreqHz,
      carsonBwHz: 2 * (deltaF1Hz + msg.messageBwHz),
      phaseNoiseRiseDb: 0,
    },
    ...(effectivePreN > 1
      ? [
          {
            id: 'pre-mult',
            name: `2. Pre-Mult (×${activePreHarm})`,
            carrierHz: fcPre,
            deltaFHz: deltaF1Hz * activePreHarm,
            beta: beta1 * activePreHarm,
            fmHz: messageFreqHz,
            carsonBwHz: 2 * (deltaF1Hz * activePreHarm + msg.messageBwHz),
            phaseNoiseRiseDb: 20 * Math.log10(activePreHarm),
          },
        ]
      : []),
    {
      id: 'mixer',
      name: `3. Mixer (${mixerSign === 'sum' ? '+' : '−'}LO)`,
      carrierHz: fcMix,
      deltaFHz: devAtMixer,
      beta: beta1 * activePreHarm,
      fmHz: messageFreqHz,
      carsonBwHz: 2 * (devAtMixer + msg.messageBwHz),
      phaseNoiseRiseDb: 20 * Math.log10(activePreHarm),
    },
    ...(effectivePostN > 1
      ? [
          {
            id: 'post-mult',
            name: `4. Post-Mult (×${activePostHarm})`,
            carrierHz: fcFinal,
            deltaFHz: finalFormulaDevHz,
            beta: finalBeta,
            fmHz: messageFreqHz,
            carsonBwHz,
            phaseNoiseRiseDb: 20 * Math.log10(totalMultFactor),
          },
        ]
      : []),
    {
      id: 'pa-out',
      name: `5. Class-C PA (${paGain.toFixed(1)}×)`,
      carrierHz: fcFinal,
      deltaFHz: finalFormulaDevHz,
      beta: finalBeta,
      fmHz: messageFreqHz,
      carsonBwHz,
      phaseNoiseRiseDb: 20 * Math.log10(totalMultFactor),
    },
  ];

  return {
    sampleRateHz: msg.sampleRateHz,
    timeAxisSec: msg.timeAxisSec,
    messageSamples: msg.messageSamples,
    messageBwHz: msg.messageBwHz,
    f1Hz,
    deltaF1Hz,
    beta1,
    isSmallAngleValid: beta1 <= 0.35,
    nbModSamples,
    nbModFreqHz: nbSpec.freqHz,
    nbModMagV: nbSpec.magV,
    effectivePreN,
    preMult,
    fLoHz,
    mixerSign,
    mixerSumFcHz: fSum,
    mixerDiffFcHz: fDiff,
    mixerSelectedFcHz: fcMix,
    mixerRejectedFcHz: mixerSign === 'sum' ? fDiff : fSum,
    isDiffSidebandInverted: mixerSign === 'diff' && fcPre < fLoHz,
    isDiffFoldoverRisk: mixerSign === 'diff' && fDiff < (deltaF1Hz * activePreHarm + msg.messageBwHz) * 1.5,
    mixerPreBpfSamples,
    mixerPreBpfFreqHz: mixerPreSpec.freqHz,
    mixerPreBpfMagV: mixerPreSpec.magV,
    mixerOutSamples,
    mixerOutFreqHz: mixerOutSpec.freqHz,
    mixerOutMagV: mixerOutSpec.magV,
    mixerMeasuredDevHz,
    effectivePostN,
    postMult,
    paGain,
    paPowerGainDb: 20 * Math.log10(Math.max(0.1, paGain)),
    paOutSamples,
    paOutFreqHz: paSpec.freqHz,
    paOutMagV: paSpec.magV,
    paPowerW,
    totalMultFactor,
    finalFormulaFcHz: fcFinal,
    finalMeasuredFcHz: postMult.measuredOutputFcHz,
    finalFormulaDevHz,
    finalMeasuredDevHz: postMult.measuredOutputDevHz,
    finalBeta,
    carsonBwHz,
    measuredBw99Hz,
    totalPhaseNoiseRiseDb: 20 * Math.log10(totalMultFactor),
    stageTable,
    phaseNoiseComparison: [
      {
        n: 3,
        label: '×3 (Low-order tripler)',
        riseDb: 20 * Math.log10(3),
        practicalNote: 'Ideal +9.5 dB phase-noise scaling; easy harmonic filtering.',
      },
      {
        n: 10,
        label: '×10 (Decade stage)',
        riseDb: 20 * Math.log10(10),
        practicalNote: 'Ideal +20.0 dB noise rise; tighter BPF needed between harmonics.',
      },
      {
        n: 75,
        label: '×75 (Multi-stage broadcast)',
        riseDb: 20 * Math.log10(75),
        practicalNote: 'Ideal +37.5 dB close-in noise rise; cascaded ×3×5×5 + additive thermal floor in real hardware.',
      },
    ],
  };
}

// ============================================================================
// TARGET-FREQUENCY SOLVER FOR ARMSTRONG ARCHITECTURES
// ============================================================================

export interface ArmstrongTargetSolution {
  preMultN: number;
  postMultN: number;
  totalMultN: number;
  mixerSign: 'sum' | 'diff';
  preFcHz: number;
  mixFcHz: number;
  finalFcHz: number;
  errorHz: number;
  outputDevHz: number;
  phaseNoiseRiseDb: number;
}

export interface ArmstrongSolverResult {
  targetFcHz: number;
  toleranceHz: number;
  exactMatchFound: boolean;
  solutions: ArmstrongTargetSolution[];
  closestMiss: ArmstrongTargetSolution | null;
  diagnostic: string;
}

export function solveArmstrongTargets(options: {
  f1Hz: number;
  deltaF1Hz: number;
  fLoHz: number;
  targetFcHz: number;
  toleranceHz?: number;
  arrangement: ArmstrongArrangement;
  maxMult?: number;
}): ArmstrongSolverResult {
  const {
    f1Hz,
    deltaF1Hz,
    fLoHz,
    targetFcHz,
    toleranceHz = 25,
    arrangement,
    maxMult = 12,
  } = options;

  const preMin = arrangement === 'pre-post' ? 2 : 1;
  const preMax = arrangement === 'post-only' ? 1 : maxMult;
  const postMin = arrangement === 'pre-post' ? 2 : 1;
  const postMax = maxMult;

  const matches: ArmstrongTargetSolution[] = [];
  let closest: ArmstrongTargetSolution | null = null;

  for (let n1 = preMin; n1 <= preMax; n1++) {
    const preFc = n1 * f1Hz;
    for (const sign of ['sum', 'diff'] as const) {
      const mixFc = sign === 'sum' ? preFc + fLoHz : Math.abs(preFc - fLoHz);
      if (mixFc < 50) continue;
      for (let n2 = postMin; n2 <= postMax; n2++) {
        const finalFc = mixFc * n2;
        const err = Math.abs(finalFc - targetFcHz);
        const totalMultN = n1 * n2;
        const cand: ArmstrongTargetSolution = {
          preMultN: n1,
          postMultN: n2,
          totalMultN,
          mixerSign: sign,
          preFcHz: preFc,
          mixFcHz: mixFc,
          finalFcHz: finalFc,
          errorHz: err,
          outputDevHz: deltaF1Hz * totalMultN,
          phaseNoiseRiseDb: 20 * Math.log10(totalMultN),
        };
        if (!closest || err < closest.errorHz) {
          closest = cand;
        }
        if (err <= toleranceHz) {
          matches.push(cand);
        }
      }
    }
  }

  matches.sort((a, b) => a.errorHz - b.errorHz || a.totalMultN - b.totalMultN);
  const top = matches.slice(0, 6);
  const exactMatchFound = top.length > 0;

  const diagnostic = exactMatchFound
    ? `Found ${top.length} integer multiplier solution(s) within ±${toleranceHz} Hz of ${targetFcHz} Hz.`
    : closest
    ? `No integer (N_pre, N_post) combination within 1..${maxMult} lands within ±${toleranceHz} Hz of ${targetFcHz} Hz. Closest is ×${closest.preMultN} → ${closest.mixerSign} → ×${closest.postMultN} = ${closest.finalFcHz} Hz (off by ${closest.errorHz} Hz).`
    : 'No feasible solution in range.';

  return {
    targetFcHz,
    toleranceHz,
    exactMatchFound,
    solutions: top,
    closestMiss: closest,
    diagnostic,
  };
}

// ============================================================================
// DIRECT VS INDIRECT COMPARISON AT SHARED TARGET (fc, Δf)
// ============================================================================

export interface GenerationMethodComparisonRow {
  method: string;
  achievedFcHz: number;
  achievedDevHz: number;
  beta: number;
  carsonBwHz: number;
  carrierStability: string;
  linearityBehavior: string;
  phaseNoiseImpact: string;
  complexitySummary: string;
}

export function evaluateDirectVsIndirectComparison(options: {
  targetFcHz: number;
  targetDeltaFHz: number;
  messageFreqHz: number;
  messageBwHz: number;
  armstrongNTotal: number;
  armstrongAchievedFcHz: number;
  armstrongAchievedDevHz: number;
  vcoDriftHz: number;
  pllResidualErrHz: number;
  vcoClipped: boolean;
}): GenerationMethodComparisonRow[] {
  const {
    targetFcHz,
    targetDeltaFHz,
    messageFreqHz,
    messageBwHz,
    armstrongNTotal,
    armstrongAchievedFcHz,
    armstrongAchievedDevHz,
    vcoDriftHz,
    pllResidualErrHz,
    vcoClipped,
  } = options;

  const targetBeta = targetDeltaFHz / Math.max(1, messageFreqHz);
  const armBeta = armstrongAchievedDevHz / Math.max(1, messageFreqHz);

  return [
    {
      method: 'Direct Wideband VCO',
      achievedFcHz: targetFcHz + vcoDriftHz,
      achievedDevHz: targetDeltaFHz,
      beta: targetBeta,
      carsonBwHz: 2 * (targetDeltaFHz + messageBwHz),
      carrierStability: `Open-loop drift: ${vcoDriftHz >= 0 ? '+' : ''}${vcoDriftHz.toFixed(0)} Hz`,
      linearityBehavior: vcoClipped
        ? 'Saturated at tuning rails (clipping distortion)'
        : 'Limited by varactor f_i(v) tuning linearity',
      phaseNoiseImpact: 'Direct VCO phase noise (no ×N multiplication penalty)',
      complexitySummary: '1 oscillator + varactor tuning (fewest RF stages)',
    },
    {
      method: 'Direct VCO + PLL Feedback',
      achievedFcHz: targetFcHz + pllResidualErrHz,
      achievedDevHz: targetDeltaFHz,
      beta: targetBeta,
      carsonBwHz: 2 * (targetDeltaFHz + messageBwHz),
      carrierStability: `Crystal-locked via ÷N loop (err ${pllResidualErrHz >= 0 ? '+' : ''}${pllResidualErrHz.toFixed(1)} Hz)`,
      linearityBehavior: 'Must keep loop BW ≪ fm_min or slow loop cancels modulation',
      phaseNoiseImpact: 'Reference noise scales inside loop BW; VCO dominates outside',
      complexitySummary: 'VCO + ÷N divider + Phase Detector + Loop Filter + Σ node',
    },
    {
      method: 'Indirect Armstrong Chain',
      achievedFcHz: armstrongAchievedFcHz,
      achievedDevHz: armstrongAchievedDevHz,
      beta: armBeta,
      carsonBwHz: 2 * (armstrongAchievedDevHz + messageBwHz),
      carrierStability: 'Locked to crystal NBFM f1 & crystal LO',
      linearityBehavior: 'High linearity because β1 ≪ 1 at modulator',
      phaseNoiseImpact: `+${(20 * Math.log10(Math.max(1, armstrongNTotal))).toFixed(1)} dB (${armstrongNTotal}× multiplier scaling)`,
      complexitySummary: 'NB Mod + Harmonic Multiplier(s) + LO Mixer + Tuned BPFs',
    },
  ];
}

// ============================================================================
// UTILITY: QUICK AUDIO PREVIEW NOISE FLOOR + SNR ESTIMATE FOR CHAIN COMPARISON
// ============================================================================

export function addChannelAwgn(
  cleanRf: Float32Array,
  attenuationDb: number,
  noiseRmsV: number,
  seed = 701,
): Float32Array {
  const n = cleanRf.length;
  const atten = Math.pow(10, -attenuationDb / 20);
  const noise = new Float32Array(n);
  fillGaussianNoise(noise, noiseRmsV, seed, 0);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = cleanRf[i] * atten + noise[i];
  return out;
}

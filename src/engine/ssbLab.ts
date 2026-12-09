import {
  buildSourceSamples,
  computeStageSpectrum,
  type AmSourceKind,
  type SidebandChoice,
} from './amplitudeModulation';
import {
  computeHilbertTransform,
  fftRadix2,
  fillGaussianNoise,
  planSampleRateHz,
} from './dsp';
import {
  applyFrequencyDomainFilter,
  computeSamplePowerW,
} from './fundamentals';

export type SsbGenMethod = 'filter' | 'hilbert' | 'weaver';
export type SsbFilterTopology = 'direct' | 'low-if';
export type SsbHilbertMode = 'ideal-fft' | 'fir';
export type SsbSourceKind = AmSourceKind | 'harmonic-pair';

export interface SsbLabParams {
  sourceKind: SsbSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierHz: number;
  carrierAmpV: number;
  method: SsbGenMethod;
  sideband: SidebandChoice;

  // Generation I — Filtering Method
  filterTopology: SsbFilterTopology;
  filterCenterOffsetHz: number;
  filterPassbandWidthHz: number;
  filterTransitionBwHz: number;
  filterOrder: number;
  filterStopbandAttenDb: number;
  filterPassbandRippleDb: number;
  lowIfHz: number;
  upConvOscHz: number;
  upConvAutoTrack: boolean;

  // Generation II — Phase-Shift Method
  hilbertMode: SsbHilbertMode;
  hilbertFirTaps: number;
  hilbertPhaseErrorDeg: number;
  carrierQuadPhaseErrorDeg: number;
  iChannelGain: number;
  qChannelGain: number;

  // Generation III — Weaver Method
  weaverF1Hz: number;
  weaverF2Hz: number;
  weaverAutoF2: boolean;
  weaverLpfCutoffHz: number;
  weaverLpfOrder: number;
  weaverIqGainImbalancePct: number;
  weaverQuadPhaseErrorDeg: number;

  // Channel & Receiver
  attenuationDb: number;
  noiseRmsV: number;
  interferenceEnabled: boolean;
  interferenceFreqHz: number;
  interferenceAmpV: number;
  rxBpfBandwidthHz: number;
  rxBpfOrder: number;
  loPhaseErrorDeg: number;
  loFreqOffsetHz: number;
  rxLpfCutoffHz: number;

  seed?: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export const DEFAULT_SSB_LAB_PARAMS: SsbLabParams = {
  sourceKind: 'audio-chord',
  messageFreqHz: 240,
  messageAmpV: 1.0,
  carrierHz: 4500,
  carrierAmpV: 1.5,
  method: 'hilbert',
  sideband: 'usb',

  filterTopology: 'direct',
  filterCenterOffsetHz: 0,
  filterPassbandWidthHz: 760,
  filterTransitionBwHz: 180,
  filterOrder: 4,
  filterStopbandAttenDb: 55,
  filterPassbandRippleDb: 0.2,
  lowIfHz: 1200,
  upConvOscHz: 3300,
  upConvAutoTrack: true,

  hilbertMode: 'ideal-fft',
  hilbertFirTaps: 47,
  hilbertPhaseErrorDeg: 0,
  carrierQuadPhaseErrorDeg: 0,
  iChannelGain: 1.0,
  qChannelGain: 1.0,

  weaverF1Hz: 450,
  weaverF2Hz: 4950,
  weaverAutoF2: true,
  weaverLpfCutoffHz: 360,
  weaverLpfOrder: 6,
  weaverIqGainImbalancePct: 0,
  weaverQuadPhaseErrorDeg: 0,

  attenuationDb: 2.0,
  noiseRmsV: 0.03,
  interferenceEnabled: false,
  interferenceFreqHz: 4260,
  interferenceAmpV: 0.35,
  rxBpfBandwidthHz: 850,
  rxBpfOrder: 4,
  loPhaseErrorDeg: 0,
  loFreqOffsetHz: 0,
  rxLpfCutoffHz: 950,
  seed: 303,
};

export interface SsbPhaseFamilyEntry {
  angleDeg: number;
  recoveredSamples: Float32Array;
  corrMessage: number;
  corrHilbert: number;
  rmsV: number;
}

export interface SsbMethodSummaryRow {
  method: SsbGenMethod;
  label: string;
  unwantedSuppressionDb: number;
  carrierSuppressionDbc: number;
  desiredPowerW: number;
  unwantedLeakPowerW: number;
  occupiedBwHz: number;
  rxOutputSnrDb: number;
  complexityNote: string;
}

export interface SsbLabResult {
  sampleRateHz: number;
  sampleCount: number;
  timeAxisSec: Float32Array;
  freqHz: Float32Array;
  twoSidedFreqHz: Float32Array;

  // Baseband & Carriers
  messageSamples: Float32Array;
  messageBwHz: number;
  hilbertIdealSamples: Float32Array;
  hilbertUsedSamples: Float32Array;
  carrierSamples: Float32Array;
  carrierQuadSamples: Float32Array;

  // DSB-SC Reference
  dsbScSamples: Float32Array;
  dsbIfSamples: Float32Array;

  // Gen I — Filtering Method Signals & Filter Curve
  filterOutSamples: Float32Array;
  filterIfFilteredSamples: Float32Array;
  upConvLoSamples: Float32Array;
  filterEffectiveCenterHz: number;
  filterBpfFreqHz: Float32Array;
  filterBpfMag: Float32Array;
  ifSharpnessFreqHz: number[];
  ifSharpnessRatio: number[];
  sharpness455kRatio: number;
  sharpness9MRatio: number;

  // Gen II — Phase-Shift Method Signals
  phIBranchSamples: Float32Array;
  phQBranchSamples: Float32Array;
  phOutSamples: Float32Array;
  phIdealRefSamples: Float32Array;
  phIdealRefMagV: Float32Array;

  // Gen III — Weaver Method Signals
  weaverMix1ISamples: Float32Array;
  weaverMix1QSamples: Float32Array;
  weaverLpfISamples: Float32Array;
  weaverLpfQSamples: Float32Array;
  weaverMix2ISamples: Float32Array;
  weaverMix2QSamples: Float32Array;
  weaverOutSamples: Float32Array;
  weaverEffectiveF2Hz: number;
  weaverEffectiveCarrierHz: number;

  // Active Transmitter USB & LSB & Selected Output
  activeSsbSamples: Float32Array;
  usbSamples: Float32Array;
  lsbSamples: Float32Array;

  // Channel & Receiver Coherent Pipeline
  channelSamples: Float32Array;
  rxBpfSamples: Float32Array;
  rxBpfMag: Float32Array;
  loSamples: Float32Array;
  mixedPreLpfSamples: Float32Array;
  recoveredSamples: Float32Array;
  cleanRecoveredSamples: Float32Array;

  // Phase Error Multi-Angle Family (0, 30, 45, 60, 90)
  phaseFamily: SsbPhaseFamilyEntry[];

  // One-Sided Spectra (0..Fs/2)
  msgMagV: Float32Array;
  hilbMagV: Float32Array;
  dsbMagV: Float32Array;
  usbMagV: Float32Array;
  lsbMagV: Float32Array;
  activeSsbMagV: Float32Array;
  channelMagV: Float32Array;
  rxBpfMagV: Float32Array;
  mixedPreLpfMagV: Float32Array;
  recoveredMagV: Float32Array;
  loMagV: Float32Array;

  // Two-Sided Spectra (-Fs/2..+Fs/2)
  twoSidedMsgMagV: Float32Array;
  twoSidedDsbMagV: Float32Array;
  twoSidedUsbMagV: Float32Array;
  twoSidedLsbMagV: Float32Array;
  twoSidedActiveSsbMagV: Float32Array;
  twoSidedRxBpfMagV: Float32Array;
  twoSidedRecoveredMagV: Float32Array;

  // Performance Metrics
  desiredSidebandPowerW: number;
  unwantedLeakPowerW: number;
  unwantedSuppressionDb: number;
  carrierSuppressionDbc: number;
  txPowerW: number;
  formulaSsbPowerW: number;
  formulaDsbPowerW: number;
  messagePowerW: number;
  dsbBandwidthHz: number;
  ssbBandwidthHz: number;
  measuredRxBandwidthHz: number;
  channelSnrDb: number;
  outputSnrDb: number;
  rxOutputNrmsePct: number;
  rxGainRatio: number;
  effectiveLoFreqHz: number;
  pitchShiftHz: number;
  harmonicRatioOrig: number;
  harmonicRatioRx: number;
  recoveredPeakFreqsHz: number[];

  // Fair Comparison Rows across Filtering, Phase-Shift, and Weaver
  methodComparison: SsbMethodSummaryRow[];
}

export function evalSsbFilterMagnitude(
  absFreqHz: number,
  centerHz: number,
  passbandWidthHz: number,
  transitionBwHz: number,
  order: number,
  stopbandAttenDb: number,
  passbandRippleDb: number,
): number {
  const halfP = Math.max(40, passbandWidthHz / 2);
  const delta = Math.abs(absFreqHz - centerHz);
  const floor = Math.pow(10, -Math.max(10, stopbandAttenDb) / 20);

  if (delta <= halfP) {
    if (passbandRippleDb <= 1e-4) return 1.0;
    const rippleMod = 0.5 * (1 - Math.cos((2 * Math.PI * delta) / halfP));
    return Math.max(floor, Math.pow(10, -(passbandRippleDb * rippleMod) / 20));
  }

  const edgeDist = delta - halfP;
  const normTrans = Math.max(15, transitionBwHz * 0.5);
  const u = edgeDist / normTrans;
  const butter = 1 / Math.sqrt(1 + Math.pow(u, 2 * Math.max(1, order)));
  return Math.max(floor, butter);
}

/**
 * Computes two-sided Hermitian magnitude spectrum over [-Fs/2, +Fs/2 - df].
 * Uses 0.5 * N_one_sided amplitude scaling so cosine of amplitude A gives A/2 at +f0 and -f0.
 */
export function computeTwoSidedMagnitudeSpectrum(
  samples: Float32Array,
  sampleRateHz: number,
): { freqHz: Float32Array; magV: Float32Array } {
  const n = samples.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const twoPiOverNm1 = (2 * Math.PI) / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos(twoPiOverNm1 * i));
    re[i] = samples[i] * w;
  }
  fftRadix2(re, im, false);

  const half = n >> 1;
  const df = sampleRateHz / n;
  const scale = 2 / n; // coherent Hann gain = 0.5 -> two-sided impulse = A/2 * (n/2) => divide by n/2 -> 2/n
  const freqHz = new Float32Array(n);
  const magV = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const k = (i + half) % n; // fftshift so index 0 is -Fs/2
    const signedBin = i - half;
    freqHz[i] = signedBin * df;
    magV[i] = Math.hypot(re[k], im[k]) * scale;
  }
  return { freqHz, magV };
}

function applyWindowedFirHilbert(
  samples: Float32Array,
  tapsRaw: number,
): Float32Array {
  const n = samples.length;
  let taps = Math.max(7, Math.min(199, Math.round(tapsRaw)));
  if (taps % 2 === 0) taps += 1;
  const half = (taps - 1) >> 1;

  // Symmetric Type-III FIR Hilbert kernel centered at 0 delay (circular evaluation on periodic signal)
  const kernel = new Float32Array(taps);
  for (let m = 0; m < taps; m++) {
    const k = m - half;
    if (k === 0 || Math.abs(k) % 2 === 0) {
      kernel[m] = 0;
    } else {
      const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * m) / (taps - 1)); // Hamming window
      kernel[m] = (2 / (Math.PI * k)) * w;
    }
  }

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let m = 0; m < taps; m++) {
      const k = m - half;
      const srcIdx = ((i - k) % n + n) % n;
      acc += kernel[m] * samples[srcIdx];
    }
    out[i] = acc;
  }
  return out;
}

function applyHilbertPhaseError(
  hilbertSamples: Float32Array,
  baseSamples: Float32Array,
  phaseErrorDeg: number,
  sampleRateHz: number,
): Float32Array {
  if (Math.abs(phaseErrorDeg) < 1e-4) return hilbertSamples;
  const rad = (phaseErrorDeg * Math.PI) / 180;
  // Applying H_err(f) = (-j sgn(f)) * e^{+j sgn(f) rad} = (cos(rad) * H_ideal + sin(rad) * I)
  // in frequency domain ensures exact Hermitian symmetry for every positive & negative component:
  void sampleRateHz;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const out = new Float32Array(baseSamples.length);
  for (let i = 0; i < baseSamples.length; i++) {
    out[i] = c * hilbertSamples[i] + s * baseSamples[i];
  }
  return out;
}

function computeSidebandAndCarrierStats(
  samples: Float32Array,
  sampleRateHz: number,
  carrierHz: number,
  msgBwHz: number,
  sideband: SidebandChoice,
): {
  desiredPowerW: number;
  unwantedPowerW: number;
  carrierPowerW: number;
  unwantedSuppressionDb: number;
  carrierSuppressionDbc: number;
} {
  const spec = computeStageSpectrum(samples, sampleRateHz);
  const searchSpan = Math.max(msgBwHz * 1.65, 1000);
  let desiredPowerW = 0;
  let unwantedPowerW = 0;
  let carrierPowerW = 0;

  for (let k = 0; k < spec.freqHz.length; k++) {
    const f = spec.freqHz[k];
    if (f < 20) continue;
    const df = f - carrierHz;
    if (Math.abs(df) > searchSpan) continue;
    const binPow = 0.5 * spec.magV[k] * spec.magV[k];
    if (Math.abs(df) <= 18) {
      carrierPowerW += binPow;
    } else if (sideband === 'usb') {
      if (df > 18) desiredPowerW += binPow;
      else if (df < -18) unwantedPowerW += binPow;
    } else {
      if (df < -18) desiredPowerW += binPow;
      else if (df > 18) unwantedPowerW += binPow;
    }
  }

  const unwantedSuppressionDb = Math.min(
    75,
    10 * Math.log10(Math.max(1e-11, desiredPowerW) / Math.max(1e-11, unwantedPowerW)),
  );
  const carrierSuppressionDbc = Math.min(
    80,
    10 * Math.log10(Math.max(1e-11, desiredPowerW) / Math.max(1e-11, carrierPowerW)),
  );

  return {
    desiredPowerW,
    unwantedPowerW,
    carrierPowerW,
    unwantedSuppressionDb,
    carrierSuppressionDbc,
  };
}

function measureOccupiedBandwidth98Hz(
  freqHz: Float32Array,
  magV: Float32Array,
  minFHz: number,
  maxFHz: number,
): number {
  let totalPow = 0;
  const binPow: number[] = [];
  const binFreq: number[] = [];
  for (let k = 0; k < freqHz.length; k++) {
    const f = freqHz[k];
    if (f < minFHz || f > maxFHz) continue;
    const p = magV[k] * magV[k];
    totalPow += p;
    binPow.push(p);
    binFreq.push(f);
  }
  if (totalPow <= 1e-12 || binFreq.length < 2) return 0;

  const lowCut = totalPow * 0.01;
  const highCut = totalPow * 0.99;
  let cum = 0;
  let fLow = binFreq[0];
  let fHigh = binFreq[binFreq.length - 1];
  let foundLow = false;
  for (let i = 0; i < binPow.length; i++) {
    cum += binPow[i];
    if (!foundLow && cum >= lowCut) {
      fLow = binFreq[i];
      foundLow = true;
    }
    if (cum >= highCut) {
      fHigh = binFreq[i];
      break;
    }
  }
  return Math.max(0, fHigh - fLow);
}

function normalizedCorrelation(a: Float32Array, b: Float32Array, start: number, end: number): number {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = start; i < end; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  if (aa <= 1e-12 || bb <= 1e-12) return 0;
  return dot / Math.sqrt(aa * bb);
}

function findTopSpectralPeaksHz(
  freqHz: Float32Array,
  magV: Float32Array,
  maxFreqHz: number,
  count = 3,
): number[] {
  const candidates: Array<{ f: number; m: number }> = [];
  let maxM = 0;
  for (let k = 1; k < freqHz.length - 1; k++) {
    if (freqHz[k] > maxFreqHz) break;
    if (magV[k] > maxM) maxM = magV[k];
  }
  const thresh = maxM * 0.18;
  for (let k = 2; k < freqHz.length - 2; k++) {
    const f = freqHz[k];
    if (f > maxFreqHz) break;
    const m = magV[k];
    if (m >= thresh && m >= magV[k - 1] && m >= magV[k + 1]) {
      candidates.push({ f, m });
    }
  }
  candidates.sort((x, y) => y.m - x.m);
  const chosen: number[] = [];
  for (const c of candidates) {
    if (chosen.some((existing) => Math.abs(existing - c.f) < 35)) continue;
    chosen.push(Math.round(c.f));
    if (chosen.length >= count) break;
  }
  return chosen.sort((a, b) => a - b);
}

export function evaluateSsbLab(params: SsbLabParams): SsbLabResult {
  const n = 4096;
  const isHarmonicPair = params.sourceKind === 'harmonic-pair';
  const estMsgBwHz = isHarmonicPair
    ? 3000
    : params.sourceKind === 'audio-file'
    ? params.audioBandwidthHz ?? 1000
    : params.sourceKind === 'pulse'
    ? params.messageFreqHz * 5
    : params.sourceKind === 'triangle'
    ? params.messageFreqHz * 3
    : params.sourceKind === 'audio-chord'
    ? params.messageFreqHz * 2.2
    : params.messageFreqHz;

  const effF2Plan = params.weaverAutoF2
    ? params.sideband === 'usb'
      ? params.carrierHz + params.weaverF1Hz
      : params.carrierHz - params.weaverF1Hz
    : params.weaverF2Hz;
  const effUpConvPlan = params.upConvAutoTrack
    ? Math.max(200, params.carrierHz - params.lowIfHz)
    : params.upConvOscHz;

  const maxRfHz = Math.max(
    params.carrierHz * 2.4 + Math.abs(params.loFreqOffsetHz),
    params.carrierHz + estMsgBwHz * 1.8,
    effF2Plan + params.weaverF1Hz + estMsgBwHz,
    params.lowIfHz + effUpConvPlan + estMsgBwHz,
    params.interferenceEnabled ? params.interferenceFreqHz + 500 : 0,
  );
  const sampleRateHz = planSampleRateHz(maxRfHz, 2.5, 32768);
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  // 1. Source baseband m(t)
  let rawMsg: Float32Array;
  let msgBwHz: number;
  if (isHarmonicPair) {
    rawMsg = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = timeAxisSec[i];
      rawMsg[i] =
        params.messageAmpV *
        (0.65 * Math.cos(2 * Math.PI * 1000 * t) + 0.35 * Math.cos(2 * Math.PI * 3000 * t));
    }
    msgBwHz = 3000;
  } else {
    const built = buildSourceSamples({
      sourceKind: params.sourceKind as AmSourceKind,
      sampleCount: n,
      sampleRateHz,
      messageFreqHz: params.messageFreqHz,
      messageAmpV: params.messageAmpV,
      customAudioSamples: params.customAudioSamples ?? null,
      customAudioSampleRateHz: params.customAudioSampleRateHz,
      audioBandwidthHz: params.audioBandwidthHz ?? 1000,
      cosineSinusoid: true,
    });
    rawMsg = built.samples;
    msgBwHz = built.bandwidthHz;
  }

  // Hilbert transforms: Ideal FFT vs windowed FIR
  const hilbertIdealSamples = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(rawMsg, hilbertIdealSamples, wRe, wIm);

  const baseHilbert =
    params.hilbertMode === 'fir'
      ? applyWindowedFirHilbert(rawMsg, params.hilbertFirTaps)
      : hilbertIdealSamples;
  const hilbertUsedSamples = applyHilbertPhaseError(
    baseHilbert,
    rawMsg,
    params.hilbertPhaseErrorDeg,
    sampleRateHz,
  );

  // Carrier oscillators & DSB-SC references
  const fc = params.carrierHz;
  const ac = params.carrierAmpV;
  const carrierSamples = new Float32Array(n);
  const carrierQuadSamples = new Float32Array(n);
  const dsbScSamples = new Float32Array(n);
  const dsbIfSamples = new Float32Array(n);
  const upConvLoSamples = new Float32Array(n);
  const carQuadErrRad = (params.carrierQuadPhaseErrorDeg * Math.PI) / 180;

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const c = Math.cos(2 * Math.PI * fc * t);
    const sImperf = Math.sin(2 * Math.PI * fc * t + carQuadErrRad);
    carrierSamples[i] = ac * c;
    carrierQuadSamples[i] = ac * sImperf;
    dsbScSamples[i] = ac * rawMsg[i] * c;
    dsbIfSamples[i] = ac * rawMsg[i] * Math.cos(2 * Math.PI * params.lowIfHz * t);
    upConvLoSamples[i] = Math.cos(2 * Math.PI * effUpConvPlan * t);
  }

  // ---------- Generation I: Filtering Method (Direct or Low-IF + Up-converter) ----------
  const runFilteringMethod = (targetSb: SidebandChoice) => {
    const baseAnchor = params.filterTopology === 'low-if' ? params.lowIfHz : fc;
    const halfP = Math.max(40, params.filterPassbandWidthHz / 2);
    const guardOffset = Math.min(80, halfP * 0.12);
    const nomCenter =
      targetSb === 'usb'
        ? baseAnchor + halfP + guardOffset
        : Math.max(80, baseAnchor - halfP - guardOffset);
    const effectiveCenterHz = Math.max(80, nomCenter + params.filterCenterOffsetHz);
    const dsbInput = params.filterTopology === 'low-if' ? dsbIfSamples : dsbScSamples;

    const filteredAtBase = applyFrequencyDomainFilter(dsbInput, sampleRateHz, (f) => {
      const mag = evalSsbFilterMagnitude(
        Math.abs(f),
        effectiveCenterHz,
        params.filterPassbandWidthHz,
        params.filterTransitionBwHz,
        params.filterOrder,
        params.filterStopbandAttenDb,
        params.filterPassbandRippleDb,
      );
      return { re: mag, im: 0 };
    });

    if (params.filterTopology === 'direct') {
      return {
        rfOut: filteredAtBase,
        ifFiltered: filteredAtBase,
        effectiveCenterHz,
        rfCenterForFilterPlot: effectiveCenterHz,
      };
    }

    // Up-convert from lowIfHz via 2 * cos(2π f_up t) -> keep upper sum band near lowIfHz + effUpConvPlan
    const upMixed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      upMixed[i] = filteredAtBase[i] * 2 * upConvLoSamples[i];
    }
    const targetRfCenter = params.lowIfHz + effUpConvPlan;
    const rfBpfHalf = Math.max(msgBwHz * 1.4, params.filterPassbandWidthHz * 1.15, 700);
    const rfOut = applyFrequencyDomainFilter(upMixed, sampleRateHz, (f) => {
      const dist = Math.abs(Math.abs(f) - targetRfCenter) / rfBpfHalf;
      return { re: 1 / Math.sqrt(1 + Math.pow(dist, 8)), im: 0 };
    });

    return {
      rfOut,
      ifFiltered: filteredAtBase,
      effectiveCenterHz,
      rfCenterForFilterPlot: effectiveCenterHz + effUpConvPlan,
    };
  };

  const filterRes = runFilteringMethod(params.sideband);
  const filterUsb = params.sideband === 'usb' ? filterRes : runFilteringMethod('usb');
  const filterLsb = params.sideband === 'lsb' ? filterRes : runFilteringMethod('lsb');

  // ---------- Generation II: Phase-Shift (Hilbert / I-Q) Method ----------
  const phIBranchSamples = new Float32Array(n);
  const phQBranchSamples = new Float32Array(n);
  const phUsbSamples = new Float32Array(n);
  const phLsbSamples = new Float32Array(n);
  const phIdealUsbSamples = new Float32Array(n);
  const phIdealLsbSamples = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const c = Math.cos(2 * Math.PI * fc * t);
    const sImperf = Math.sin(2 * Math.PI * fc * t + carQuadErrRad);
    const sIdeal = Math.sin(2 * Math.PI * fc * t);

    const iBr = 0.5 * ac * params.iChannelGain * rawMsg[i] * c;
    const qBr = 0.5 * ac * params.qChannelGain * hilbertUsedSamples[i] * sImperf;
    phIBranchSamples[i] = iBr;
    phQBranchSamples[i] = qBr;
    phUsbSamples[i] = iBr - qBr;
    phLsbSamples[i] = iBr + qBr;

    const iId = 0.5 * ac * rawMsg[i] * c;
    const qId = 0.5 * ac * hilbertIdealSamples[i] * sIdeal;
    phIdealUsbSamples[i] = iId - qId;
    phIdealLsbSamples[i] = iId + qId;
  }
  const phOutSamples = params.sideband === 'usb' ? phUsbSamples : phLsbSamples;
  const phIdealRefSamples =
    params.sideband === 'usb' ? phIdealUsbSamples : phIdealLsbSamples;

  // ---------- Generation III: Weaver Quadrature Frequency-Translation Method ----------
  const runWeaverMethod = (targetSb: SidebandChoice) => {
    const f1 = Math.max(80, params.weaverF1Hz);
    const f2 = params.weaverAutoF2
      ? targetSb === 'usb'
        ? fc + f1
        : Math.max(200, fc - f1)
      : params.weaverF2Hz;
    const wQGain = 1 + params.weaverIqGainImbalancePct / 100;
    const wQRad = (params.weaverQuadPhaseErrorDeg * Math.PI) / 180;

    const mix1I = new Float32Array(n);
    const mix1Q = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = timeAxisSec[i];
      mix1I[i] = 2 * rawMsg[i] * Math.cos(2 * Math.PI * f1 * t);
      mix1Q[i] = -2 * rawMsg[i] * Math.sin(2 * Math.PI * f1 * t);
    }

    const lpfCut = Math.max(40, params.weaverLpfCutoffHz);
    const lpfOrd = Math.max(1, params.weaverLpfOrder);
    const lpFn = (f: number) => {
      const r = Math.abs(f) / lpfCut;
      return { re: 1 / Math.sqrt(1 + Math.pow(r, 2 * lpfOrd)), im: 0 };
    };
    const lpfI = applyFrequencyDomainFilter(mix1I, sampleRateHz, lpFn);
    const lpfQ = applyFrequencyDomainFilter(mix1Q, sampleRateHz, lpFn);

    const mix2I = new Float32Array(n);
    const mix2Q = new Float32Array(n);
    const out = new Float32Array(n);
    const idealOut = new Float32Array(n);
    let dotOutIdeal = 0;
    let dotIdealIdeal = 0;
    for (let i = 0; i < n; i++) {
      const t = timeAxisSec[i];
      const cos2 = Math.cos(2 * Math.PI * f2 * t);
      const sin2 = Math.sin(2 * Math.PI * f2 * t);
      const mi = 0.5 * ac * lpfI[i] * cos2;
      const mq = 0.5 * ac * wQGain * lpfQ[i] * Math.sin(2 * Math.PI * f2 * t + wQRad);
      const id =
        targetSb === 'usb'
          ? 0.5 * ac * (lpfI[i] * cos2 - lpfQ[i] * sin2)
          : 0.5 * ac * (lpfI[i] * cos2 + lpfQ[i] * sin2);
      mix2I[i] = mi;
      mix2Q[i] = mq;
      out[i] = targetSb === 'usb' ? mi - mq : mi + mq;
      idealOut[i] = id;
      dotOutIdeal += out[i] * id;
      dotIdealIdeal += id * id;
    }

    const scale = dotOutIdeal / Math.max(1e-12, dotIdealIdeal);
    const mirrorResidual = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      mirrorResidual[i] = out[i] - scale * idealOut[i];
    }
    const mirrorLeakPowerW = computeSamplePowerW(mirrorResidual);

    const effFc = targetSb === 'usb' ? f2 - f1 : f2 + f1;
    return { mix1I, mix1Q, lpfI, lpfQ, mix2I, mix2Q, out, f2, effFc, mirrorLeakPowerW };
  };

  const weaverRes = runWeaverMethod(params.sideband);
  const weaverUsb = params.sideband === 'usb' ? weaverRes : runWeaverMethod('usb');
  const weaverLsb = params.sideband === 'lsb' ? weaverRes : runWeaverMethod('lsb');

  // Active TX output + USB / LSB pair for active architecture
  const activeSsbSamples =
    params.method === 'filter'
      ? filterRes.rfOut
      : params.method === 'weaver'
      ? weaverRes.out
      : phOutSamples;
  const usbSamples =
    params.method === 'filter'
      ? filterUsb.rfOut
      : params.method === 'weaver'
      ? weaverUsb.out
      : phUsbSamples;
  const lsbSamples =
    params.method === 'filter'
      ? filterLsb.rfOut
      : params.method === 'weaver'
      ? weaverLsb.out
      : phLsbSamples;

  // ---------- Channel: Attenuation + AWGN + Optional Interfering Tone ----------
  const attenLinear = Math.pow(10, -params.attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, params.noiseRmsV, params.seed ?? 303, 0);

  const interferenceVec = new Float32Array(n);
  if (params.interferenceEnabled && params.interferenceAmpV > 1e-4) {
    for (let i = 0; i < n; i++) {
      interferenceVec[i] =
        params.interferenceAmpV * Math.cos(2 * Math.PI * params.interferenceFreqHz * timeAxisSec[i]);
    }
  }

  const channelSigOnly = new Float32Array(n);
  const channelSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = activeSsbSamples[i] * attenLinear;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i] + interferenceVec[i];
  }

  // ---------- Receiver Coherent / Product Demodulator ----------
  const rxFc =
    params.method === 'weaver'
      ? weaverRes.effFc
      : params.method === 'filter' && params.filterTopology === 'low-if'
      ? params.lowIfHz + effUpConvPlan
      : fc;
  const rxBpfHalf = Math.max(80, params.rxBpfBandwidthHz / 2);
  const rxBpfCenter =
    params.sideband === 'usb'
      ? rxFc + rxBpfHalf
      : Math.max(80, rxFc - rxBpfHalf);
  const rxBpfOrd = Math.max(1, params.rxBpfOrder);
  const rxBpfFn = (f: number) => {
    const dist = Math.abs(Math.abs(f) - rxBpfCenter) / rxBpfHalf;
    return { re: 1 / Math.sqrt(1 + Math.pow(dist, 2 * rxBpfOrd)), im: 0 };
  };

  const rxBpfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, rxBpfFn);
  const rxBpfSigOnly = applyFrequencyDomainFilter(channelSigOnly, sampleRateHz, rxBpfFn);
  const rxBpfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, rxBpfFn);

  const demux = (rfSignal: Float32Array, loDeltaFHz: number, loPhaseDeg: number) => {
    const thetaRad = (loPhaseDeg * Math.PI) / 180;
    const effectiveLo = rxFc + loDeltaFHz;
    // Scale 4 / (Ac * alpha) restores exact unit amplitude for s_SSB = (Ac/2)[m cos - m̂ sin]
    const gain = 4 / Math.max(1e-4, ac * attenLinear);
    const lo = new Float32Array(n);
    const mixed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const c = Math.cos(2 * Math.PI * effectiveLo * timeAxisSec[i] + thetaRad);
      lo[i] = c;
      mixed[i] = rfSignal[i] * gain * c;
    }
    const lpfCut = Math.min(rxFc * 0.85, Math.max(150, params.rxLpfCutoffHz + Math.abs(loDeltaFHz)));
    const rec = applyFrequencyDomainFilter(mixed, sampleRateHz, (f) => {
      const r = Math.abs(f) / lpfCut;
      return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
    });
    return { lo, mixed, rec };
  };

  const rxMain = demux(rxBpfSamples, params.loFreqOffsetHz, params.loPhaseErrorDeg);
  const rxClean = demux(rxBpfSigOnly, params.loFreqOffsetHz, params.loPhaseErrorDeg);

  // Multi-angle phase error family [0, 30, 45, 60, 90] deg on clean signal (Δf = 0)
  const steadyStart = Math.floor(n * 0.1);
  const steadyEnd = Math.floor(n * 0.9);
  const phaseAngles = [0, 30, 45, 60, 90];
  const phaseFamily: SsbPhaseFamilyEntry[] = phaseAngles.map((angleDeg) => {
    const res = demux(rxBpfSigOnly, 0, angleDeg);
    return {
      angleDeg,
      recoveredSamples: res.rec,
      corrMessage: normalizedCorrelation(res.rec, rawMsg, steadyStart, steadyEnd),
      corrHilbert: normalizedCorrelation(res.rec, hilbertIdealSamples, steadyStart, steadyEnd),
      rmsV: Math.sqrt(computeSamplePowerW(res.rec.subarray(steadyStart, steadyEnd))),
    };
  });

  // ---------- Spectra (One-Sided & Two-Sided) ----------
  const sMsg = computeStageSpectrum(rawMsg, sampleRateHz);
  const sHilb = computeStageSpectrum(hilbertUsedSamples, sampleRateHz);
  const sDsb = computeStageSpectrum(dsbScSamples, sampleRateHz);
  const sUsb = computeStageSpectrum(usbSamples, sampleRateHz);
  const sLsb = computeStageSpectrum(lsbSamples, sampleRateHz);
  const sAct = computeStageSpectrum(activeSsbSamples, sampleRateHz);
  const sCh = computeStageSpectrum(channelSamples, sampleRateHz);
  const sRxBpf = computeStageSpectrum(rxBpfSamples, sampleRateHz);
  const sMix = computeStageSpectrum(rxMain.mixed, sampleRateHz);
  const sRec = computeStageSpectrum(rxMain.rec, sampleRateHz);
  const sLo = computeStageSpectrum(rxMain.lo, sampleRateHz);
  const sPhIdeal = computeStageSpectrum(phIdealRefSamples, sampleRateHz);

  const tsMsg = computeTwoSidedMagnitudeSpectrum(rawMsg, sampleRateHz);
  const tsDsb = computeTwoSidedMagnitudeSpectrum(dsbScSamples, sampleRateHz);
  const tsUsb = computeTwoSidedMagnitudeSpectrum(usbSamples, sampleRateHz);
  const tsLsb = computeTwoSidedMagnitudeSpectrum(lsbSamples, sampleRateHz);
  const tsAct = computeTwoSidedMagnitudeSpectrum(activeSsbSamples, sampleRateHz);
  const tsRxBpf = computeTwoSidedMagnitudeSpectrum(rxBpfSamples, sampleRateHz);
  const tsRec = computeTwoSidedMagnitudeSpectrum(rxMain.rec, sampleRateHz);

  // Filter frequency response grids aligned to one-sided frequency axis
  const filterBpfFreqHz = sMsg.freqHz;
  const filterBpfMag = new Float32Array(filterBpfFreqHz.length);
  const rxBpfMag = new Float32Array(filterBpfFreqHz.length);
  for (let k = 0; k < filterBpfFreqHz.length; k++) {
    const f = filterBpfFreqHz[k];
    filterBpfMag[k] = evalSsbFilterMagnitude(
      f,
      filterRes.effectiveCenterHz,
      params.filterPassbandWidthHz,
      params.filterTransitionBwHz,
      params.filterOrder,
      params.filterStopbandAttenDb,
      params.filterPassbandRippleDb,
    );
    const dist = Math.abs(f - rxBpfCenter) / rxBpfHalf;
    rxBpfMag[k] = 1 / Math.sqrt(1 + Math.pow(dist, 2 * rxBpfOrd));
  }

  // Lecture Low-IF sharpness comparison curve: 600 Hz / fc from 10 kHz to 100 MHz
  const ifSharpnessFreqHz = [1e4, 5e4, 2e5, 4.55e5, 1e6, 3e6, 9e6, 3e7, 1e8];
  const ifSharpnessRatio = ifSharpnessFreqHz.map((f) => 600 / f);
  const sharpness455kRatio = 600 / 4.55e5;
  const sharpness9MRatio = 600 / 9e6;

  // ---------- Performance & Power Metrics ----------
  const rawActiveStats = computeSidebandAndCarrierStats(
    activeSsbSamples,
    sampleRateHz,
    rxFc,
    msgBwHz,
    params.sideband,
  );
  const extraMirrorPowerW = params.method === 'weaver' ? weaverRes.mirrorLeakPowerW : 0;
  const combinedUnwantedW = rawActiveStats.unwantedPowerW + extraMirrorPowerW;
  const activeStats = {
    ...rawActiveStats,
    unwantedPowerW: combinedUnwantedW,
    unwantedSuppressionDb:
      10 * Math.log10(Math.max(1e-12, rawActiveStats.desiredPowerW) / Math.max(1e-12, combinedUnwantedW)),
  };
  const messagePowerW = computeSamplePowerW(rawMsg);
  const formulaDsbPowerW = 0.5 * ac * ac * messagePowerW;
  const formulaSsbPowerW = 0.25 * ac * ac * messagePowerW;
  const txPowerW = computeSamplePowerW(activeSsbSamples);

  const rxSpanLow = Math.max(20, rxFc - msgBwHz * 1.4);
  const rxSpanHigh = rxFc + msgBwHz * 1.4;
  const measuredRxBandwidthHz = measureOccupiedBandwidth98Hz(
    sAct.freqHz,
    sAct.magV,
    rxSpanLow,
    rxSpanHigh,
  );

  const sigPassW = computeSamplePowerW(rxBpfSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxBpfNoiseOnly));
  const channelSnrDb =
    params.noiseRmsV > 1e-6 ? 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW)) : 100;

  let cleanPow = 0;
  let errPow = 0;
  let refPow = 0;
  for (let i = steadyStart; i < steadyEnd; i++) {
    const c = rxClean.rec[i];
    const r = rxMain.rec[i];
    const m = rawMsg[i];
    cleanPow += c * c;
    errPow += (r - c) * (r - c);
    refPow += m * m;
  }
  const outputSnrDb =
    params.noiseRmsV > 1e-6 || (params.interferenceEnabled && params.interferenceAmpV > 1e-4)
      ? 10 * Math.log10(Math.max(1e-9, cleanPow / Math.max(1e-12, errPow)))
      : 100;

  let diffRef = 0;
  let dotRef = 0;
  for (let i = steadyStart; i < steadyEnd; i++) {
    const m = rawMsg[i];
    const r = rxMain.rec[i];
    dotRef += m * r;
    diffRef += (r - m) * (r - m);
  }
  const rxOutputNrmsePct = Math.sqrt(diffRef / Math.max(1e-12, refPow)) * 100;
  const rxGainRatio = dotRef / Math.max(1e-12, refPow);

  const pitchShiftHz = params.sideband === 'usb' ? -params.loFreqOffsetHz : params.loFreqOffsetHz;
  const f1Orig = 1000;
  const f2Orig = 3000;
  const f1Rx = Math.max(30, f1Orig + pitchShiftHz);
  const f2Rx = Math.max(30, f2Orig + pitchShiftHz);
  const harmonicRatioOrig = f2Orig / f1Orig;
  const harmonicRatioRx = f2Rx / f1Rx;
  const recoveredPeakFreqsHz = findTopSpectralPeaksHz(
    sRec.freqHz,
    sRec.magV,
    Math.max(4000, msgBwHz * 1.4 + Math.abs(params.loFreqOffsetHz)),
    3,
  );

  // ---------- Fair Cross-Method Comparison Under Identical Source & Channel ----------
  const evaluateComparisonRow = (
    mKind: SsbGenMethod,
    label: string,
    txSig: Float32Array,
    compFc: number,
    complexityNote: string,
    extraUnwantedW = 0,
  ): SsbMethodSummaryRow => {
    const stats = computeSidebandAndCarrierStats(
      txSig,
      sampleRateHz,
      compFc,
      msgBwHz,
      params.sideband,
    );
    const totalUnwantedW = stats.unwantedPowerW + extraUnwantedW;
    const suppDb =
      10 * Math.log10(Math.max(1e-12, stats.desiredPowerW) / Math.max(1e-12, totalUnwantedW));
    const txSpec = computeStageSpectrum(txSig, sampleRateHz);
    const bw = measureOccupiedBandwidth98Hz(
      txSpec.freqHz,
      txSpec.magV,
      Math.max(20, compFc - msgBwHz * 1.35),
      compFc + msgBwHz * 1.35,
    );
    const sigCh = new Float32Array(n);
    const totCh = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = txSig[i] * attenLinear;
      sigCh[i] = s;
      totCh[i] = s + noiseVec[i] + interferenceVec[i];
    }
    const fSig = applyFrequencyDomainFilter(sigCh, sampleRateHz, rxBpfFn);
    const fTot = applyFrequencyDomainFilter(totCh, sampleRateHz, rxBpfFn);
    const recC = demux(fSig, params.loFreqOffsetHz, params.loPhaseErrorDeg).rec;
    const recN = demux(fTot, params.loFreqOffsetHz, params.loPhaseErrorDeg).rec;
    let sP = 0;
    let nP = 0;
    for (let i = steadyStart; i < steadyEnd; i++) {
      sP += recC[i] * recC[i];
      nP += (recN[i] - recC[i]) * (recN[i] - recC[i]);
    }
    const snr =
      params.noiseRmsV > 1e-6 || (params.interferenceEnabled && params.interferenceAmpV > 1e-4)
        ? 10 * Math.log10(Math.max(1e-9, sP / Math.max(1e-12, nP)))
        : 100;

    return {
      method: mKind,
      label,
      unwantedSuppressionDb: suppDb,
      carrierSuppressionDbc: stats.carrierSuppressionDbc,
      desiredPowerW: stats.desiredPowerW,
      unwantedLeakPowerW: totalUnwantedW,
      occupiedBwHz: bw,
      rxOutputSnrDb: snr,
      complexityNote,
    };
  };

  const methodComparison: SsbMethodSummaryRow[] = [
    evaluateComparisonRow(
      'filter',
      `Gen I · Filtering (${params.filterTopology === 'low-if' ? 'Low-IF' : 'Direct'})`,
      filterRes.rfOut,
      params.filterTopology === 'low-if' ? params.lowIfHz + effUpConvPlan : fc,
      params.filterTopology === 'low-if'
        ? 'IF crystal BPF + up-converter'
        : `Sharp order-${params.filterOrder} BPF`,
    ),
    evaluateComparisonRow(
      'hilbert',
      `Gen II · Phase-Shift (${params.hilbertMode === 'fir' ? `${params.hilbertFirTaps}-tap FIR` : 'Ideal Hilbert'})`,
      phOutSamples,
      fc,
      'Wideband −90° Hilbert + I/Q arms',
    ),
    evaluateComparisonRow(
      'weaver',
      'Gen III · Weaver (2-Stage I/Q)',
      weaverRes.out,
      weaverRes.effFc,
      'Two quad oscillators + symmetric LPFs',
      weaverRes.mirrorLeakPowerW,
    ),
  ];

  return {
    sampleRateHz,
    sampleCount: n,
    timeAxisSec,
    freqHz: sMsg.freqHz,
    twoSidedFreqHz: tsMsg.freqHz,

    messageSamples: rawMsg,
    messageBwHz: msgBwHz,
    hilbertIdealSamples,
    hilbertUsedSamples,
    carrierSamples,
    carrierQuadSamples,

    dsbScSamples,
    dsbIfSamples,

    filterOutSamples: filterRes.rfOut,
    filterIfFilteredSamples: filterRes.ifFiltered,
    upConvLoSamples,
    filterEffectiveCenterHz: filterRes.rfCenterForFilterPlot,
    filterBpfFreqHz,
    filterBpfMag,
    ifSharpnessFreqHz,
    ifSharpnessRatio,
    sharpness455kRatio,
    sharpness9MRatio,

    phIBranchSamples,
    phQBranchSamples,
    phOutSamples,
    phIdealRefSamples,
    phIdealRefMagV: sPhIdeal.magV,

    weaverMix1ISamples: weaverRes.mix1I,
    weaverMix1QSamples: weaverRes.mix1Q,
    weaverLpfISamples: weaverRes.lpfI,
    weaverLpfQSamples: weaverRes.lpfQ,
    weaverMix2ISamples: weaverRes.mix2I,
    weaverMix2QSamples: weaverRes.mix2Q,
    weaverOutSamples: weaverRes.out,
    weaverEffectiveF2Hz: weaverRes.f2,
    weaverEffectiveCarrierHz: weaverRes.effFc,

    activeSsbSamples,
    usbSamples,
    lsbSamples,

    channelSamples,
    rxBpfSamples,
    rxBpfMag,
    loSamples: rxMain.lo,
    mixedPreLpfSamples: rxMain.mixed,
    recoveredSamples: rxMain.rec,
    cleanRecoveredSamples: rxClean.rec,

    phaseFamily,

    msgMagV: sMsg.magV,
    hilbMagV: sHilb.magV,
    dsbMagV: sDsb.magV,
    usbMagV: sUsb.magV,
    lsbMagV: sLsb.magV,
    activeSsbMagV: sAct.magV,
    channelMagV: sCh.magV,
    rxBpfMagV: sRxBpf.magV,
    mixedPreLpfMagV: sMix.magV,
    recoveredMagV: sRec.magV,
    loMagV: sLo.magV,

    twoSidedMsgMagV: tsMsg.magV,
    twoSidedDsbMagV: tsDsb.magV,
    twoSidedUsbMagV: tsUsb.magV,
    twoSidedLsbMagV: tsLsb.magV,
    twoSidedActiveSsbMagV: tsAct.magV,
    twoSidedRxBpfMagV: tsRxBpf.magV,
    twoSidedRecoveredMagV: tsRec.magV,

    desiredSidebandPowerW: activeStats.desiredPowerW,
    unwantedLeakPowerW: activeStats.unwantedPowerW,
    unwantedSuppressionDb: activeStats.unwantedSuppressionDb,
    carrierSuppressionDbc: activeStats.carrierSuppressionDbc,
    txPowerW,
    formulaSsbPowerW,
    formulaDsbPowerW,
    messagePowerW,
    dsbBandwidthHz: 2 * msgBwHz,
    ssbBandwidthHz: msgBwHz,
    measuredRxBandwidthHz,
    channelSnrDb,
    outputSnrDb,
    rxOutputNrmsePct,
    rxGainRatio,
    effectiveLoFreqHz: rxFc + params.loFreqOffsetHz,
    pitchShiftHz,
    harmonicRatioOrig,
    harmonicRatioRx,
    recoveredPeakFreqsHz,

    methodComparison,
  };
}

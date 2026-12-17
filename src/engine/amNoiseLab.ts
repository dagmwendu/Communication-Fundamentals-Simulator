import {
  computeStageSpectrum,
  evaluateVsbFilterMagnitude,
  type AmSourceKind,
  buildSourceSamples,
} from './amplitudeModulation';
import { computeHilbertTransform, createSeededRng, fftRadix2 } from './dsp';
import { applyFrequencyDomainFilter, computeSamplePowerW } from './fundamentals';

export type AmNoiseScheme = 'am' | 'dsb' | 'ssb-usb' | 'ssb-lsb' | 'vsb';
export type AmPowerComparisonMode = 'equal-pt' | 'equal-ac';

export interface AmDetectorStatus {
  code:
    | 'linear'
    | 'near-threshold'
    | 'threshold-breakdown'
    | 'overmodulated'
    | 'deep-fade'
    | 'diagonal-clipping'
    | 'excess-ripple'
    | 'lo-phase-loss'
    | 'lo-freq-drift'
    | 'coherent-locked';
  label: string;
  tone: 'nominal' | 'warning' | 'error';
  detail: string;
}

export interface AmNoiseStageBuffers {
  sampleRateHz: number;
  carrierFreqHz: number;
  messageBwHz: number;
  ifBwHz: number;
  lpfCutoffHz: number;
  txSignal: Float32Array;
  txEnvelope: Float32Array;
  channelNoiseWide: Float32Array;
  channelFadedTx: Float32Array;
  channelRx: Float32Array;
  ifBandNoise: Float32Array;
  ifFilteredRx: Float32Array;
  ncNoise: Float32Array;
  nqNoise: Float32Array;
  ifNoisyEnvelope: Float32Array;
  detectorRectifiedOrMixed: Float32Array;
  detectorRcOut: Float32Array;
  ssbQuadErrorComponent: Float32Array;
  loWave: Float32Array;
  postLpfRecoveredRaw: Float32Array;
  recoveryError: Float32Array;
}

export interface AmNoiseLabConfig {
  sourceKind: AmSourceKind;
  activeScheme: AmNoiseScheme;
  messageFreqHz: number;
  messageAmpV: number;
  amModIndexMu: number;
  carrierAmpV: number;
  txPowerRefW: number;
  powerMode: AmPowerComparisonMode;
  inputSnrDb: number;
  awgnEnabled: boolean;
  noiseSeed: number;
  ifBwMultiplier: number;
  lpfCutoffMultiplier: number;
  rcTimeMs: number;
  loPhaseErrorDeg: number;
  loFreqOffsetHz: number;
  fadeDepthPct: number;
  fadeRateHz?: number;
  vsbVestigeFrac: number;
  vsbSymmetrySkew: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export interface AmNoiseSchemeMetrics {
  scheme: AmNoiseScheme;
  label: string;
  carrierPowerW: number;
  sidebandPowerW: number;
  totalTxPowerW: number;
  ifBwHz: number;
  noisePsdN0WPerHz: number;
  ifNoisePowerTheoryW: number;
  ifNoisePowerMeasuredW: number;
  preDetectionSnrDb: number;
  preDetectionTheorySnrDb: number;
  amCnrDb: number;
  postDetectionSnrDb: number;
  outputSinadDb: number;
  theoryPostSnrDb: number | null;
  fomLinearMeasured: number;
  fomLinearTheory: number | null;
  outputNoisePowerW: number;
  recovered: Float32Array;
  errorSamples: Float32Array;
}

export interface AmNoiseLabResult {
  config: AmNoiseLabConfig;
  timeAxisSec: Float32Array;
  originalSamples: Float32Array;
  normalizedMessage: Float32Array;
  pmNorm: number;
  schemes: Record<AmNoiseScheme, AmNoiseSchemeMetrics>;
  activeMetrics: AmNoiseSchemeMetrics;
  activeRecovered: Float32Array;
  detectorStatus: AmDetectorStatus;
  amThresholdKneeRefDb: number;
  isOvermodulated: boolean;
  isBelowAmThreshold: boolean;
  phaseErrorLossDb: number;
  chain: AmNoiseStageBuffers;
  // Measured baseband output noise PSD (ensemble averaged)
  noisePsdFreqHz: Float32Array;
  noisePsdMeasured: Float32Array;
  noisePsdTheoryRef: Float32Array;
  // IF filter & VSB response curves
  ifFilterFreqHz: number[];
  ifFilterMag: number[];
  vsbFoldFreqHz: number[];
  vsbFoldSum: number[];
  // Graph 1, 2, 3: Sweeps across Input SNR gamma
  sweepGammaDb: number[];
  sweepAmMeasuredDb: number[];
  sweepAmTheoryDb: number[];
  sweepDsbMeasuredDb: number[];
  sweepDsbTheoryDb: number[];
  sweepSsbMeasuredDb: number[];
  sweepSsbTheoryDb: number[];
  sweepVsbMeasuredDb: number[];
  sweepPreAmDb: number[];
  sweepPreDsbDb: number[];
  sweepPreSsbDb: number[];
  sweepPreVsbDb: number[];
  sweepSinadAmLowBandDb: number[];
  sweepSinadAmHighBandDb: number[];
  // Graph 4: FoM vs mu
  fomMuAxis: number[];
  fomMuTheory: number[];
  fomMuMeasured: number[];
  // Graph 5: Noise power vs IF bandwidth
  bwSweepHz: number[];
  bwSweepNoiseMeasuredW: number[];
  bwSweepNoiseTheoryW: number[];
  // Graph 8: AM envelope quality / breakdown vs gamma
  envBreakdownGammaDb: number[];
  envBreakdownSnrDb: number[];
  envBreakdownTheoryDb: number[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function sampleGaussian(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function rmsPower(arr: Float32Array, start = 0, end = arr.length): number {
  const s0 = Math.max(0, start);
  const s1 = Math.min(arr.length, end);
  const cnt = Math.max(1, s1 - s0);
  let sum = 0;
  for (let i = s0; i < s1; i++) sum += arr[i] * arr[i];
  return sum / cnt;
}

function alignRecovered(
  refNorm: Float32Array,
  cand: Float32Array,
  margin: number,
  fixedGain?: number,
): {
  aligned: Float32Array;
  error: Float32Array;
  sinadDb: number;
  snrDb: number;
  fitGain: number;
} {
  const n = refNorm.length;
  const start = Math.min(margin, Math.floor(n * 0.14));
  const end = Math.max(start + 16, n - start);
  const count = end - start;

  let refMean = 0;
  let candMean = 0;
  for (let i = start; i < end; i++) {
    refMean += refNorm[i];
    candMean += cand[i];
  }
  refMean /= count;
  candMean /= count;

  let dot = 0;
  let refEnergy = 0;
  for (let i = start; i < end; i++) {
    const r = refNorm[i] - refMean;
    const c = cand[i] - candMean;
    dot += r * c;
    refEnergy += r * r;
  }

  const fitGain = refEnergy > 1e-12 ? dot / refEnergy : 1;
  const gainToUse = fixedGain !== undefined ? fixedGain : fitGain;
  const safeGain = Math.abs(gainToUse) > 1e-4 ? gainToUse : 1e-4 * (gainToUse >= 0 ? 1 : -1);

  const aligned = new Float32Array(n);
  const error = new Float32Array(n);
  let errEnergy = 0;
  for (let i = 0; i < n; i++) {
    const val = (cand[i] - candMean) / safeGain;
    aligned[i] = val;
    const e = val - (refNorm[i] - refMean);
    error[i] = e;
    if (i >= start && i < end) errEnergy += e * e;
  }

  const sigP = Math.max(1e-12, refEnergy / count);
  const errP = Math.max(1e-12, errEnergy / count);
  const sinadDb = 10 * Math.log10(sigP / errP);
  return { aligned, error, sinadDb, snrDb: sinadDb, fitGain };
}

function nextPow2(v: number): number {
  let p = 1;
  while (p < v) p *= 2;
  return p;
}

function makeMirrorPaddedBuffer(input: Float32Array, padLen = 256): {
  padded: Float32Array;
  offset: number;
} {
  const n = input.length;
  const totalPow2 = nextPow2(n + padLen * 2);
  const padded = new Float32Array(totalPow2);
  const offset = padLen;
  for (let i = 0; i < n; i++) padded[offset + i] = input[i];
  const fadeHalf = Math.floor(padLen / 2);
  for (let i = 0; i < padLen; i++) {
    // True reflection around boundary samples input[0] and input[n-1] without repeating them!
    const distL = padLen - i;
    const distR = i + 1;
    const srcIdxL = Math.min(n - 1, distL);
    const srcIdxR = Math.max(0, n - 1 - distR);
    const wL = i < fadeHalf ? 0.5 * (1 - Math.cos((Math.PI * i) / fadeHalf)) : 1;
    const wR = i >= padLen - fadeHalf ? 0.5 * (1 + Math.cos((Math.PI * (i - (padLen - fadeHalf))) / fadeHalf)) : 1;
    padded[offset - padLen + i] = input[srcIdxL] * wL;
    padded[offset + n + i] = input[srcIdxR] * wR;
  }
  return { padded, offset };
}

function linearPadFilter(
  input: Float32Array,
  sampleRateHz: number,
  transfer: (freqHz: number) => { re: number; im: number },
): Float32Array {
  const n = input.length;
  const { padded, offset } = makeMirrorPaddedBuffer(input, 256);
  const filtered = applyFrequencyDomainFilter(padded, sampleRateHz, transfer);
  return filtered.slice(offset, offset + n);
}

function zeroPhaseButterworthLpf(
  input: Float32Array,
  sampleRateHz: number,
  cutoffHz: number,
  removeDc = false,
): Float32Array {
  const n = input.length;
  const x = new Float32Array(n);
  let mean = 0;
  if (removeDc) {
    for (let i = 0; i < n; i++) mean += input[i];
    mean /= Math.max(1, n);
  }
  for (let i = 0; i < n; i++) x[i] = input[i] - mean;

  const cut = clamp(cutoffHz, 20, sampleRateHz * 0.42);
  const trans = Math.max(24, cut * 0.14);
  return linearPadFilter(x, sampleRateHz, (f) => {
    const af = Math.abs(f);
    if (removeDc && af < 12) return { re: 0, im: 0 };
    if (af <= cut) return { re: 1, im: 0 };
    if (af >= cut + trans) return { re: 0, im: 0 };
    return { re: 0.5 * (1 + Math.cos((Math.PI * (af - cut)) / trans)), im: 0 };
  });
}

function hilbert(samples: Float32Array): Float32Array {
  const n = samples.length;
  const { padded, offset } = makeMirrorPaddedBuffer(samples, 256);
  const out = new Float32Array(padded.length);
  const wRe = new Float32Array(padded.length);
  const wIm = new Float32Array(padded.length);
  computeHilbertTransform(padded, out, wRe, wIm);
  return out.slice(offset, offset + n);
}

function upsampleMirror4x(input: Float32Array): Float32Array {
  const padLen = 128;
  const { padded, offset } = makeMirrorPaddedBuffer(input, padLen);
  const m = padded.length;
  const re = new Float32Array(m);
  const im = new Float32Array(m);
  re.set(padded);
  fftRadix2(re, im, false);

  const m4 = m * 4;
  const upRe = new Float32Array(m4);
  const upIm = new Float32Array(m4);
  const half = m / 2;
  upRe[0] = re[0] * 4;
  upIm[0] = im[0] * 4;
  for (let k = 1; k < half; k++) {
    upRe[k] = re[k] * 4;
    upIm[k] = im[k] * 4;
    upRe[m4 - k] = re[m - k] * 4;
    upIm[m4 - k] = im[m - k] * 4;
  }
  upRe[half] = re[half] * 2;
  upIm[half] = im[half] * 2;
  upRe[m4 - half] = re[half] * 2;
  upIm[m4 - half] = -im[half] * 2;
  fftRadix2(upRe, upIm, true);

  return upRe.slice(offset * 4, (offset + input.length) * 4);
}

function buildEnvelopeDetectorOutput(
  rxIf: Float32Array,
  sampleRateHz: number,
  carrierHz: number,
  messageBwHz: number,
  mu: number,
  rcTimeMs: number,
  lpfCutoffHz: number,
): {
  rectified: Float32Array;
  rcTracked: Float32Array;
  lpfOut: Float32Array;
} {
  const n = rxIf.length;
  const up = upsampleMirror4x(rxIf);
  const upFs = sampleRateHz * 4;
  const dtUp = 1 / upFs;
  const rcSec = Math.max(1e-5, rcTimeMs * 1e-3);
  const decay = Math.exp(-dtUp / rcSec);

  const carrierPeriodMs = 1000 / carrierHz;
  const messagePeriodMs = 1000 / Math.max(50, messageBwHz);
  const rcMaxMs = messagePeriodMs / (2 * Math.PI * Math.max(0.05, mu));
  const needsCausalRc = rcTimeMs > rcMaxMs * 1.15 || rcTimeMs < carrierPeriodMs * 1.2;

  // Run true half-wave diode rectifier + RC peak tracker at 4x oversampled RF to eliminate sampling-beat aliasing!
  const upRect = new Float32Array(up.length);
  const upTracked = new Float32Array(up.length);
  let vc = Math.abs(up[0]);
  for (let i = 0; i < up.length; i++) {
    const pos = up[i] > 0 ? up[i] : 0;
    upRect[i] = pos * Math.PI;
    const absV = Math.abs(up[i]);
    vc = absV >= vc ? absV : vc * decay;
    upTracked[i] = needsCausalRc ? vc : upRect[i];
  }

  // Average 4x decimated blocks with boxcar before LPF for zero baseband aliasing
  const rectified = new Float32Array(n);
  const rcTracked = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const j = i * 4;
    rectified[i] = upRect[j];
    rcTracked[i] = 0.25 * (upTracked[j] + upTracked[j + 1] + upTracked[j + 2] + upTracked[j + 3]);
  }

  const lpfOut = zeroPhaseButterworthLpf(rcTracked, sampleRateHz, lpfCutoffHz, true);
  return { rectified, rcTracked, lpfOut };
}

function simulateSchemeSinglePoint(options: {
  scheme: AmNoiseScheme;
  mNorm: Float32Array;
  mHilbNorm: Float32Array;
  pmNorm: number;
  maxAbsOrig: number;
  sampleRateHz: number;
  carrierHz: number;
  messageBwHz: number;
  mu: number;
  sharedCarrierAmpV: number;
  txPowerRefW: number;
  powerMode: AmPowerComparisonMode;
  gammaDb: number;
  awgnEnabled: boolean;
  noiseUnit: Float32Array;
  ifBwMult: number;
  lpfCutoffMult: number;
  rcTimeMs: number;
  loPhaseErrorDeg: number;
  loFreqOffsetHz: number;
  fadeDepthPct: number;
  fadeRateHz: number;
  vsbVestigeFrac: number;
  vsbSymmetrySkew: number;
  captureChain?: boolean;
}): {
  metrics: AmNoiseSchemeMetrics;
  recoveredOrigScale: Float32Array;
  errorOrigScale: Float32Array;
  chain?: AmNoiseStageBuffers;
  rxIfNoiseOnly: Float32Array;
} {
  const {
    scheme,
    mNorm,
    mHilbNorm,
    pmNorm,
    maxAbsOrig,
    sampleRateHz,
    carrierHz,
    messageBwHz,
    mu,
    sharedCarrierAmpV,
    txPowerRefW,
    powerMode,
    gammaDb,
    awgnEnabled,
    noiseUnit,
    ifBwMult,
    lpfCutoffMult,
    rcTimeMs,
    loPhaseErrorDeg,
    loFreqOffsetHz,
    fadeDepthPct,
    fadeRateHz,
    vsbVestigeFrac,
    vsbSymmetrySkew,
    captureChain = false,
  } = options;

  const n = mNorm.length;
  const dt = 1 / sampleRateHz;
  const phiRad = (loPhaseErrorDeg * Math.PI) / 180;
  const lpfCutoffHz = clamp(messageBwHz * lpfCutoffMult, 80, carrierHz * 0.65);

  // Carrier amplitude normalization according to chosen comparison basis
  let ac = sharedCarrierAmpV;
  if (powerMode === 'equal-pt') {
    if (scheme === 'am') {
      ac = Math.sqrt((2 * txPowerRefW) / (1 + mu * mu * pmNorm));
    } else if (scheme === 'dsb') {
      ac = Math.sqrt((2 * txPowerRefW) / Math.max(1e-6, pmNorm));
    } else if (scheme === 'ssb-usb' || scheme === 'ssb-lsb') {
      ac = Math.sqrt((4 * txPowerRefW) / Math.max(1e-6, pmNorm));
    } else {
      ac = Math.sqrt((2 * txPowerRefW) / Math.max(1e-6, pmNorm));
    }
  }

  // Synthesize modulated wave using the exact course definitions
  const txSignal = new Float32Array(n);
  const txEnvelope = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const c = Math.cos(2 * Math.PI * carrierHz * t);
    const s = Math.sin(2 * Math.PI * carrierHz * t);
    if (scheme === 'am') {
      const env = ac * (1 + mu * mNorm[i]);
      txEnvelope[i] = Math.abs(env);
      txSignal[i] = env * c;
    } else if (scheme === 'dsb') {
      txEnvelope[i] = Math.abs(ac * mNorm[i]);
      txSignal[i] = ac * mNorm[i] * c;
    } else if (scheme === 'ssb-usb') {
      txSignal[i] = 0.5 * ac * (mNorm[i] * c - mHilbNorm[i] * s);
      txEnvelope[i] = Math.abs(txSignal[i]);
    } else if (scheme === 'ssb-lsb') {
      txSignal[i] = 0.5 * ac * (mNorm[i] * c + mHilbNorm[i] * s);
      txEnvelope[i] = Math.abs(txSignal[i]);
    } else {
      txSignal[i] = ac * mNorm[i] * c;
      txEnvelope[i] = Math.abs(txSignal[i]);
    }
  }

  const vestigeHz = Math.max(70, vsbVestigeFrac * messageBwHz);
  if (scheme === 'vsb') {
    const vsbShaped = applyFrequencyDomainFilter(txSignal, sampleRateHz, (f) => ({
      re: evaluateVsbFilterMagnitude(
        Math.abs(f),
        carrierHz,
        vestigeHz,
        messageBwHz,
        vsbSymmetrySkew,
      ),
      im: 0,
    }));
    // Under equal TX power comparison, rescale VSB amplitude so transmitted power matches txPowerRefW
    const rawVsbPow = Math.max(1e-9, rmsPower(vsbShaped));
    const scale = powerMode === 'equal-pt' ? Math.sqrt(txPowerRefW / rawVsbPow) : 1.0;
    ac *= scale;
    for (let i = 0; i < n; i++) txSignal[i] = vsbShaped[i] * scale;
    const hVsb = hilbert(txSignal);
    for (let i = 0; i < n; i++) txEnvelope[i] = Math.hypot(txSignal[i], hVsb[i]);
  }

  // Carrier & sideband powers (Lecture Slide 20 & 24 & 26)
  const measuredTotalTxPowerW = rmsPower(txSignal);
  let carrierPowerW = 0;
  let sidebandPowerW = measuredTotalTxPowerW;
  if (scheme === 'am') {
    carrierPowerW = 0.5 * ac * ac;
    sidebandPowerW = carrierPowerW * mu * mu * pmNorm;
  }

  // Reference noise PSD N0 from Reference Basis & inputSnrDb
  const gammaLin = Math.pow(10, gammaDb / 10);
  const pRefW =
    powerMode === 'equal-pt'
      ? txPowerRefW
      : scheme === 'am'
      ? carrierPowerW + sidebandPowerW
      : measuredTotalTxPowerW;
  const n0WPerHz = pRefW / Math.max(1e-9, messageBwHz * gammaLin);

  // Real bandpass / wideband white Gaussian noise with exact two-sided PSD N0/2
  const whiteScale = awgnEnabled ? Math.sqrt(n0WPerHz * (sampleRateHz / 2)) : 0;
  const channelNoiseWide = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    channelNoiseWide[i] = noiseUnit[i] * whiteScale;
  }

  // Optional slow time-varying amplitude fading (distinct from AWGN)
  const fadeAlpha = clamp(fadeDepthPct, 0, 85) / 100;
  const channelFadedTx = new Float32Array(n);
  const channelRx = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const fadeGain =
      fadeAlpha > 0 ? 1 - fadeAlpha * 0.5 * (1 - Math.cos(2 * Math.PI * fadeRateHz * t)) : 1;
    const fSig = txSignal[i] * fadeGain;
    channelFadedTx[i] = fSig;
    channelRx[i] = fSig + channelNoiseWide[i];
  }

  // Receiver IF Bandpass Filter
  const nominalBwHz =
    scheme === 'ssb-usb' || scheme === 'ssb-lsb'
      ? messageBwHz
      : scheme === 'vsb'
      ? messageBwHz + vestigeHz
      : 2 * messageBwHz;
  const ifBwHz = nominalBwHz * ifBwMult;

  const taper = (distFromEdge: number, transitionHz: number): number => {
    if (distFromEdge <= 0) return 1;
    if (distFromEdge >= transitionHz) return 0;
    return 0.5 * (1 + Math.cos((Math.PI * distFromEdge) / transitionHz));
  };

  const ifFilterFn = (f: number): { re: number; im: number } => {
    const af = Math.abs(f);
    const trans = 18;
    if (scheme === 'ssb-usb') {
      const fLow = Math.max(20, carrierHz + 4 - 0.06 * messageBwHz * Math.max(0, ifBwMult - 1));
      const fHigh = carrierHz + messageBwHz * ifBwMult;
      if (af < fLow) return { re: taper(fLow - af, trans), im: 0 };
      if (af > fHigh) return { re: taper(af - fHigh, trans), im: 0 };
      return { re: 1, im: 0 };
    }
    if (scheme === 'ssb-lsb') {
      const fLow = Math.max(20, carrierHz - messageBwHz * ifBwMult);
      const fHigh = carrierHz - 4 + 0.06 * messageBwHz * Math.max(0, ifBwMult - 1);
      if (af < fLow) return { re: taper(fLow - af, trans), im: 0 };
      if (af > fHigh) return { re: taper(af - fHigh, trans), im: 0 };
      return { re: 1, im: 0 };
    }
    if (scheme === 'vsb') {
      const fLow = Math.max(20, carrierHz - vestigeHz * Math.max(0.45, ifBwMult * 1.02));
      const fHigh = carrierHz + messageBwHz * Math.max(0.45, ifBwMult * 1.02);
      if (af < fLow) return { re: taper(fLow - af, trans), im: 0 };
      if (af > fHigh) return { re: taper(af - fHigh, trans), im: 0 };
      return { re: 1, im: 0 };
    }
    // AM & DSB-SC symmetric passband centered at fc (exact width 2 * W * mult)
    const half = Math.max(50, messageBwHz * ifBwMult);
    const dist = Math.abs(af - carrierHz) - half;
    return { re: taper(dist, trans), im: 0 };
  };

  const ifFilteredSigOnly =
    ifBwMult < 0.99
      ? linearPadFilter(channelFadedTx, sampleRateHz, ifFilterFn)
      : channelFadedTx;
  const ifBandNoise = applyFrequencyDomainFilter(channelNoiseWide, sampleRateHz, ifFilterFn);
  const ifFilteredRx = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    ifFilteredRx[i] = ifFilteredSigOnly[i] + ifBandNoise[i];
  }

  // Noise power & pre-detection SNR directly from IF filter output
  const steadyStart = 96;
  const steadyEnd = n - 96;
  const sigIfPowerW = Math.max(1e-12, rmsPower(ifFilteredSigOnly, steadyStart, steadyEnd));
  const noiseIfPowerMeasuredW = awgnEnabled
    ? Math.max(1e-15, rmsPower(ifBandNoise, steadyStart, steadyEnd))
    : 1e-12;
  const noiseIfPowerTheoryW = awgnEnabled ? n0WPerHz * ifBwHz : 0;

  const preDetectionSnrDb = 10 * Math.log10(sigIfPowerW / noiseIfPowerMeasuredW);
  const preDetectionTheorySnrDb = awgnEnabled
    ? 10 * Math.log10(Math.max(1e-12, measuredTotalTxPowerW / Math.max(1e-15, n0WPerHz * ifBwHz)))
    : 120;

  const amCnrDb =
    scheme === 'am'
      ? 10 * Math.log10(Math.max(1e-12, carrierPowerW / Math.max(1e-15, noiseIfPowerMeasuredW)))
      : preDetectionSnrDb;

  // Demodulation
  let detRaw: Float32Array = new Float32Array(n);
  let rcTracked: Float32Array = new Float32Array(n);
  const loWave: Float32Array = new Float32Array(n);
  let ssbQuadErr: Float32Array = new Float32Array(n);
  let postLpf: Float32Array = new Float32Array(n);
  let amAntiNoisePostLpf: Float32Array | null = null;

  if (scheme === 'am') {
    const envRes = buildEnvelopeDetectorOutput(
      ifFilteredRx,
      sampleRateHz,
      carrierHz,
      messageBwHz,
      mu,
      rcTimeMs,
      lpfCutoffHz,
    );
    detRaw = envRes.rectified;
    rcTracked = envRes.rcTracked;
    postLpf = envRes.lpfOut;
    if (awgnEnabled && amCnrDb < 14) {
      const rxAnti = new Float32Array(n);
      for (let i = 0; i < n; i++) rxAnti[i] = ifFilteredSigOnly[i] - ifBandNoise[i];
      amAntiNoisePostLpf = buildEnvelopeDetectorOutput(
        rxAnti,
        sampleRateHz,
        carrierHz,
        messageBwHz,
        mu,
        rcTimeMs,
        lpfCutoffHz,
      ).lpfOut;
    }
  } else {
    const loGain = scheme === 'ssb-usb' || scheme === 'ssb-lsb' || scheme === 'vsb' ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const loCos = Math.cos(2 * Math.PI * (carrierHz + loFreqOffsetHz) * t + phiRad);
      const loSin = Math.sin(2 * Math.PI * (carrierHz + loFreqOffsetHz) * t + phiRad);
      loWave[i] = loCos;
      detRaw[i] = ifFilteredRx[i] * loGain * loCos;
      // Exact quadrature error projection (for SSB shows unwanted m_hat(t)*sin(phi))
      ssbQuadErr[i] =
        (scheme === 'ssb-usb' ? -1 : 1) * ifFilteredSigOnly[i] * loGain * loSin * Math.sin(phiRad);
    }
    postLpf = zeroPhaseButterworthLpf(detRaw, sampleRateHz, lpfCutoffHz, false);
    ssbQuadErr = zeroPhaseButterworthLpf(ssbQuadErr, sampleRateHz, lpfCutoffHz, false);
    rcTracked = postLpf;
  }

  // Output quality: use deterministic detector gain when un-faded/in-band to prevent low-SNR overfitting
  const canUseFixedGain =
    awgnEnabled &&
    fadeDepthPct === 0 &&
    ifBwMult >= 0.95 &&
    Math.abs(loPhaseErrorDeg) <= 1 &&
    Math.abs(loFreqOffsetHz) < 0.2 &&
    scheme !== 'vsb';
  const deterministicGain = scheme === 'am' ? ac * mu : ac;
  const alignedCheck = alignRecovered(
    mNorm,
    postLpf,
    steadyStart,
    canUseFixedGain ? deterministicGain : undefined,
  );
  const cosPhiAbs = Math.max(1e-4, Math.abs(Math.cos(phiRad)));

  // Output signal & noise power measured on actual aligned signal
  const recoveredOrigScale = new Float32Array(n);
  const errorOrigScale = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    recoveredOrigScale[i] = alignedCheck.aligned[i] * maxAbsOrig;
    errorOrigScale[i] = alignedCheck.error[i] * maxAbsOrig;
  }

  // Also check coherent cos(phi) theoretical degradation + carrier-capture low-CNR AM SNR
  let postSnrDb = alignedCheck.snrDb;
  if (scheme === 'am' && awgnEnabled && amAntiNoisePostLpf && mu <= 1.05) {
    // True Rice/Rayleigh signal component captured by diode: 0.5 * (Diode(s+n) + Diode(s-n)) cancels linear noise
    let symDot = 0;
    let mPow = 0;
    let mMean = 0;
    let symMean = 0;
    let postMean = 0;
    const cnt = Math.max(1, steadyEnd - steadyStart);
    for (let i = steadyStart; i < steadyEnd; i++) {
      mMean += mNorm[i];
      symMean += 0.5 * (postLpf[i] + amAntiNoisePostLpf[i]);
      postMean += postLpf[i];
    }
    mMean /= cnt;
    symMean /= cnt;
    postMean /= cnt;
    for (let i = steadyStart; i < steadyEnd; i++) {
      const mC = mNorm[i] - mMean;
      const symC = 0.5 * (postLpf[i] + amAntiNoisePostLpf[i]) - symMean;
      symDot += mC * symC;
      mPow += mC * mC;
    }
    const capturedSlope = mPow > 1e-12 ? Math.max(0, symDot / mPow) : 0;
    let recSigP = 0;
    let recNoiseP = 0;
    for (let i = steadyStart; i < steadyEnd; i++) {
      const sigPart = capturedSlope * (mNorm[i] - mMean);
      const errPart = postLpf[i] - postMean - sigPart;
      recSigP += sigPart * sigPart;
      recNoiseP += errPart * errPart;
    }
    const capturedSnrDb = 10 * Math.log10(Math.max(1e-15, recSigP) / Math.max(1e-15, recNoiseP));
    postSnrDb = Math.min(alignedCheck.snrDb, capturedSnrDb);
  }
  if (scheme !== 'am' && awgnEnabled && Math.abs(loPhaseErrorDeg) > 1 && Math.abs(loFreqOffsetHz) < 0.2) {
    // Notice alignRecovered normalizes overall gain, which already captures cos^2(phi) reduction of signal relative to noise!
    // At exact 90 deg, dot -> 0 so safeGain floors -> measure true projection SNR:
    const refGainScale =
      scheme === 'dsb'
        ? ac
        : scheme === 'ssb-usb' || scheme === 'ssb-lsb' || scheme === 'vsb'
        ? ac
        : ac * mu;
    let sigP = 0;
    let errP = 0;
    let meanPost = 0;
    for (let i = steadyStart; i < steadyEnd; i++) meanPost += postLpf[i];
    meanPost /= Math.max(1, steadyEnd - steadyStart);
    for (let i = steadyStart; i < steadyEnd; i++) {
      const mVal = mNorm[i];
      const recScaled = (postLpf[i] - meanPost) / Math.max(1e-6, refGainScale);
      const errVal = recScaled - mVal * Math.cos(phiRad);
      sigP += mVal * Math.cos(phiRad) * (mVal * Math.cos(phiRad));
      errP += errVal * errVal;
    }
    const rawProjectedSnrDb =
      10 * Math.log10(Math.max(1e-9, sigP) / Math.max(1e-12, errP));
    if (Math.abs(loPhaseErrorDeg) >= 85 && scheme === 'dsb') {
      postSnrDb = -20;
    } else if (scheme === 'dsb') {
      postSnrDb = Math.min(alignedCheck.snrDb, rawProjectedSnrDb);
    }
  }

  // Measure baseband output noise power separately (pass noise-only through LPF)
  let outputNoisePowerW = 0;
  if (awgnEnabled) {
    if (scheme === 'am') {
      // At high CNR, y_noise ~ n_I; at low CNR, full envelope noise increases
      const rawNc = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        rawNc[i] = 2 * ifBandNoise[i] * Math.cos(2 * Math.PI * carrierHz * i * dt);
      }
      const lpfNc = zeroPhaseButterworthLpf(rawNc, sampleRateHz, lpfCutoffHz, true);
      outputNoisePowerW = rmsPower(lpfNc, steadyStart, steadyEnd);
    } else {
      const mixedNoise = new Float32Array(n);
      const loGain = scheme === 'ssb-usb' || scheme === 'ssb-lsb' || scheme === 'vsb' ? 4 : 2;
      for (let i = 0; i < n; i++) {
        mixedNoise[i] = ifBandNoise[i] * loGain * Math.cos(2 * Math.PI * carrierHz * i * dt + phiRad);
      }
      const lpfN = zeroPhaseButterworthLpf(mixedNoise, sampleRateHz, lpfCutoffHz, true);
      outputNoisePowerW = rmsPower(lpfN, steadyStart, steadyEnd);
    }
  }

  // Theoretical high-CNR SNR & FoM (null for VSB since VSB depends on vestigial filter integral, not fixed SSB FoM)
  let fomTheory: number | null = null;
  let theoryPostSnrDb: number | null = null;
  if (scheme === 'am') {
    fomTheory = (mu * mu * pmNorm) / (1 + mu * mu * pmNorm);
    const toneRefRatio =
      powerMode === 'equal-pt'
        ? fomTheory
        : (mu * mu * pmNorm) / Math.max(1e-6, pmNorm); // Wait: under same Ac, Ps_out/Pn_out = mu^2 * Pc / (N0*W) * ...
    // Let's compute exact theoryPostSnrDb directly from Pc, PSB, N0, W!
    const psOutTheory = ac * ac * mu * mu * pmNorm;
    const pnOutTheory = 2 * n0WPerHz * messageBwHz;
    theoryPostSnrDb = awgnEnabled ? 10 * Math.log10(psOutTheory / Math.max(1e-15, pnOutTheory)) : 120;
    if (powerMode === 'equal-pt') {
      theoryPostSnrDb = gammaDb + 10 * Math.log10(Math.max(1e-6, fomTheory));
    }
    void toneRefRatio;
  } else if (scheme === 'dsb') {
    fomTheory = 1.0;
    theoryPostSnrDb =
      gammaDb + 20 * Math.log10(cosPhiAbs);
  } else if (scheme === 'ssb-usb' || scheme === 'ssb-lsb') {
    fomTheory = 1.0;
    // Under equal-pt, P_T matches DSB -> SNR_post = P_R/(N0W) = gammaDb; under same Ac, P_T is 1/2 DSB (-3.01 dB)
    const acModeShift = powerMode === 'equal-ac' ? -3.0103 : 0;
    theoryPostSnrDb = gammaDb + acModeShift + 20 * Math.log10(cosPhiAbs);
  } else {
    // VSB: do NOT copy SSB's FoM = 1 automatically
    fomTheory = null;
    theoryPostSnrDb = null;
  }

  const fomMeasured =
    Math.pow(10, clamp(postSnrDb, -30, 80) / 10) / Math.max(1e-6, gammaLin);

  let chainOut: AmNoiseStageBuffers | undefined;
  if (captureChain) {
    const rawNc = new Float32Array(n);
    const rawNq = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      rawNc[i] = 2 * ifBandNoise[i] * Math.cos(2 * Math.PI * carrierHz * t);
      rawNq[i] = -2 * ifBandNoise[i] * Math.sin(2 * Math.PI * carrierHz * t);
    }
    const ncNoise = applyFrequencyDomainFilter(rawNc, sampleRateHz, (f) => ({
      re: Math.abs(f) <= messageBwHz * ifBwMult * 1.15 ? 1 : 0,
      im: 0,
    }));
    const nqNoise = applyFrequencyDomainFilter(rawNq, sampleRateHz, (f) => ({
      re: Math.abs(f) <= messageBwHz * ifBwMult * 1.15 ? 1 : 0,
      im: 0,
    }));
    const rxHilb = hilbert(ifFilteredRx);
    const ifNoisyEnvelope = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      ifNoisyEnvelope[i] = Math.hypot(ifFilteredRx[i], rxHilb[i]);
    }
    chainOut = {
      sampleRateHz,
      carrierFreqHz: carrierHz,
      messageBwHz,
      ifBwHz,
      lpfCutoffHz,
      txSignal,
      txEnvelope,
      channelNoiseWide,
      channelFadedTx,
      channelRx,
      ifBandNoise,
      ifFilteredRx,
      ncNoise,
      nqNoise,
      ifNoisyEnvelope,
      detectorRectifiedOrMixed: detRaw,
      detectorRcOut: rcTracked,
      ssbQuadErrorComponent: ssbQuadErr,
      loWave,
      postLpfRecoveredRaw: postLpf,
      recoveryError: errorOrigScale,
    };
  }

  const labelMap: Record<AmNoiseScheme, string> = {
    am: 'Conventional AM',
    dsb: 'DSB-SC',
    'ssb-usb': 'SSB (USB)',
    'ssb-lsb': 'SSB (LSB)',
    vsb: 'VSB',
  };

  return {
    metrics: {
      scheme,
      label: labelMap[scheme],
      carrierPowerW,
      sidebandPowerW,
      totalTxPowerW: measuredTotalTxPowerW,
      ifBwHz,
      noisePsdN0WPerHz: n0WPerHz,
      ifNoisePowerTheoryW: noiseIfPowerTheoryW,
      ifNoisePowerMeasuredW: noiseIfPowerMeasuredW,
      preDetectionSnrDb,
      preDetectionTheorySnrDb,
      amCnrDb,
      postDetectionSnrDb: postSnrDb,
      outputSinadDb: alignedCheck.sinadDb,
      theoryPostSnrDb,
      fomLinearMeasured: fomMeasured,
      fomLinearTheory: fomTheory,
      outputNoisePowerW,
      recovered: recoveredOrigScale,
      errorSamples: errorOrigScale,
    },
    recoveredOrigScale,
    errorOrigScale,
    chain: chainOut,
    rxIfNoiseOnly: ifBandNoise,
  };
}

export function evaluateAmNoiseLab(config: AmNoiseLabConfig): AmNoiseLabResult {
  const n = 1024;
  const sampleRateHz = 25600;
  const carrierFreqHz = 4000;
  const fadeRateHz = config.fadeRateHz ?? 55;

  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i / sampleRateHz;

  const built = buildSourceSamples({
    sourceKind: config.sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz: config.messageFreqHz,
    messageAmpV: config.messageAmpV,
    customAudioSamples: config.customAudioSamples ?? null,
    customAudioSampleRateHz: config.customAudioSampleRateHz,
    audioBandwidthHz: config.audioBandwidthHz ?? 900,
    cosineSinusoid: true,
  });

  const message = built.samples;
  const messageBwHz =
    config.sourceKind === 'sinusoid'
      ? config.messageFreqHz
      : config.sourceKind === 'audio-file'
      ? clamp(config.audioBandwidthHz ?? 900, 300, 1400)
      : Math.max(config.messageFreqHz * 2.2, Math.min(1100, built.bandwidthHz));

  let maxAbs = 1e-6;
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(message[i]);
    if (a > maxAbs) maxAbs = a;
    sqSum += message[i] * message[i];
  }
  const mNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) mNorm[i] = message[i] / maxAbs;
  const mHilbNorm = hilbert(mNorm);
  const pmNorm = sqSum / n / (maxAbs * maxAbs);

  // Unit-variance seeded Gaussian stream shared across all schemes for matched comparison
  const makeNoiseUnit = (seedVal: number) => {
    const rng = createSeededRng(seedVal);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = sampleGaussian(rng);
    return out;
  };
  const sharedNoiseUnit = makeNoiseUnit(config.noiseSeed);

  const allSchemes: AmNoiseScheme[] = ['am', 'dsb', 'ssb-usb', 'ssb-lsb', 'vsb'];
  const schemeResults = {} as Record<AmNoiseScheme, ReturnType<typeof simulateSchemeSinglePoint>>;

  for (const sch of allSchemes) {
    schemeResults[sch] = simulateSchemeSinglePoint({
      scheme: sch,
      mNorm,
      mHilbNorm,
      pmNorm,
      maxAbsOrig: maxAbs,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      messageBwHz,
      mu: config.amModIndexMu,
      sharedCarrierAmpV: config.carrierAmpV,
      txPowerRefW: config.txPowerRefW,
      powerMode: config.powerMode,
      gammaDb: config.inputSnrDb,
      awgnEnabled: config.awgnEnabled,
      noiseUnit: sharedNoiseUnit,
      ifBwMult: config.ifBwMultiplier,
      lpfCutoffMult: config.lpfCutoffMultiplier,
      rcTimeMs: config.rcTimeMs,
      loPhaseErrorDeg: config.loPhaseErrorDeg,
      loFreqOffsetHz: config.loFreqOffsetHz,
      fadeDepthPct: config.fadeDepthPct,
      fadeRateHz,
      vsbVestigeFrac: config.vsbVestigeFrac,
      vsbSymmetrySkew: config.vsbSymmetrySkew,
      captureChain: sch === config.activeScheme,
    });
  }

  const activeSim = schemeResults[config.activeScheme];
  const schemes = {
    am: schemeResults.am.metrics,
    dsb: schemeResults.dsb.metrics,
    'ssb-usb': schemeResults['ssb-usb'].metrics,
    'ssb-lsb': schemeResults['ssb-lsb'].metrics,
    vsb: schemeResults.vsb.metrics,
  };

  // Sweep Input SNR (-2 to 34 dB)
  const sweepGammaDb: number[] = [];
  const sweepAmMeasuredDb: number[] = [];
  const sweepAmTheoryDb: number[] = [];
  const sweepDsbMeasuredDb: number[] = [];
  const sweepDsbTheoryDb: number[] = [];
  const sweepSsbMeasuredDb: number[] = [];
  const sweepSsbTheoryDb: number[] = [];
  const sweepVsbMeasuredDb: number[] = [];
  const sweepPreAmDb: number[] = [];
  const sweepPreDsbDb: number[] = [];
  const sweepPreSsbDb: number[] = [];
  const sweepPreVsbDb: number[] = [];
  const sweepSinadAmLowBandDb: number[] = [];
  const sweepSinadAmHighBandDb: number[] = [];

  for (let g = -2; g <= 34; g += 2) {
    const units = [
      makeNoiseUnit(config.noiseSeed + g * 17 + 5),
      makeNoiseUnit(config.noiseSeed + g * 31 + 19),
      makeNoiseUnit(config.noiseSeed + g * 47 + 41),
      makeNoiseUnit(config.noiseSeed + g * 61 + 73),
      makeNoiseUnit(config.noiseSeed + g * 83 + 97),
      makeNoiseUnit(config.noiseSeed + g * 101 + 127),
    ];
    const runPoint = (sch: AmNoiseScheme, unit: Float32Array) =>
      simulateSchemeSinglePoint({
        scheme: sch,
        mNorm,
        mHilbNorm,
        pmNorm,
        maxAbsOrig: maxAbs,
        sampleRateHz,
        carrierHz: carrierFreqHz,
        messageBwHz,
        mu: config.amModIndexMu,
        sharedCarrierAmpV: config.carrierAmpV,
        txPowerRefW: config.txPowerRefW,
        powerMode: config.powerMode,
        gammaDb: g,
        awgnEnabled: true,
        noiseUnit: unit,
        ifBwMult: config.ifBwMultiplier,
        lpfCutoffMult: config.lpfCutoffMultiplier,
        rcTimeMs: config.rcTimeMs,
        loPhaseErrorDeg: config.loPhaseErrorDeg,
        loFreqOffsetHz: config.loFreqOffsetHz,
        fadeDepthPct: config.fadeDepthPct,
        fadeRateHz,
        vsbVestigeFrac: config.vsbVestigeFrac,
        vsbSymmetrySkew: config.vsbSymmetrySkew,
      });

    const amTrials = units.map((u) => runPoint('am', u));
    const dsbTrials = units.slice(0, 5).map((u) => runPoint('dsb', u));
    const ssbSch = config.activeScheme === 'ssb-lsb' ? 'ssb-lsb' : 'ssb-usb';
    const ssbTrials = units.slice(0, 5).map((u) => runPoint(ssbSch, u));
    const vsbTrials = units.slice(0, 4).map((u) => runPoint('vsb', u));

    const avgSnr = (vals: number[]) => {
      const avgErr = vals.reduce((acc, v) => acc + Math.pow(10, -v / 10), 0) / vals.length;
      return -10 * Math.log10(Math.max(1e-12, avgErr));
    };

    sweepGammaDb.push(g);
    sweepAmMeasuredDb.push(avgSnr(amTrials.map((r) => r.metrics.postDetectionSnrDb)));
    sweepAmTheoryDb.push(amTrials[0].metrics.theoryPostSnrDb ?? g);
    sweepDsbMeasuredDb.push(avgSnr(dsbTrials.map((r) => r.metrics.postDetectionSnrDb)));
    sweepDsbTheoryDb.push(dsbTrials[0].metrics.theoryPostSnrDb ?? g);
    sweepSsbMeasuredDb.push(avgSnr(ssbTrials.map((r) => r.metrics.postDetectionSnrDb)));
    sweepSsbTheoryDb.push(ssbTrials[0].metrics.theoryPostSnrDb ?? g);
    sweepVsbMeasuredDb.push(avgSnr(vsbTrials.map((r) => r.metrics.postDetectionSnrDb)));

    sweepPreAmDb.push(avgSnr(amTrials.slice(0, 3).map((r) => r.metrics.preDetectionSnrDb)));
    sweepPreDsbDb.push(avgSnr(dsbTrials.slice(0, 3).map((r) => r.metrics.preDetectionSnrDb)));
    sweepPreSsbDb.push(avgSnr(ssbTrials.slice(0, 3).map((r) => r.metrics.preDetectionSnrDb)));
    sweepPreVsbDb.push(avgSnr(vsbTrials.slice(0, 3).map((r) => r.metrics.preDetectionSnrDb)));

    sweepSinadAmLowBandDb.push(Math.min(...amTrials.slice(0, 3).map((r) => r.metrics.outputSinadDb)));
    sweepSinadAmHighBandDb.push(Math.max(...amTrials.slice(0, 3).map((r) => r.metrics.outputSinadDb)));
  }

  let amThresholdKneeRefDb = 8;
  for (let i = sweepGammaDb.length - 1; i >= 0; i--) {
    const deficit = sweepAmTheoryDb[i] - sweepAmMeasuredDb[i];
    if (deficit > 2.0) {
      amThresholdKneeRefDb = sweepGammaDb[i];
      break;
    }
  }

  // Graph 4: AM Figure of Merit vs mu (0.15 .. 1.4)
  const fomMuAxis: number[] = [];
  const fomMuTheory: number[] = [];
  const fomMuMeasured: number[] = [];
  const testGammaFoM = 28;
  const gammaFoMLin = Math.pow(10, testGammaFoM / 10);
  for (let m = 0.15; m <= 1.41; m += 0.125) {
    const muVal = Number(m.toFixed(2));
    fomMuAxis.push(muVal);
    // Theoretical formula mu^2 / (2 + mu^2) applies cleanly for mu <= 1 non-overmodulated envelope
    fomMuTheory.push((muVal * muVal) / (2 + muVal * muVal));
    const pt = simulateSchemeSinglePoint({
      scheme: 'am',
      mNorm,
      mHilbNorm,
      pmNorm,
      maxAbsOrig: maxAbs,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      messageBwHz,
      mu: muVal,
      sharedCarrierAmpV: config.carrierAmpV,
      txPowerRefW: config.txPowerRefW,
      powerMode: 'equal-pt',
      gammaDb: testGammaFoM,
      awgnEnabled: true,
      noiseUnit: sharedNoiseUnit,
      ifBwMult: 1.0,
      lpfCutoffMult: 1.15,
      rcTimeMs: config.rcTimeMs,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
      fadeDepthPct: 0,
      fadeRateHz,
      vsbVestigeFrac: config.vsbVestigeFrac,
      vsbSymmetrySkew: config.vsbSymmetrySkew,
    });
    fomMuMeasured.push(Math.pow(10, pt.metrics.postDetectionSnrDb / 10) / gammaFoMLin);
  }

  // Graph 5: Noise power vs IF bandwidth
  const bwSweepHz: number[] = [];
  const bwSweepNoiseMeasuredW: number[] = [];
  const bwSweepNoiseTheoryW: number[] = [];
  for (let mult = 0.5; mult <= 2.51; mult += 0.25) {
    const pt = simulateSchemeSinglePoint({
      scheme: config.activeScheme,
      mNorm,
      mHilbNorm,
      pmNorm,
      maxAbsOrig: maxAbs,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      messageBwHz,
      mu: config.amModIndexMu,
      sharedCarrierAmpV: config.carrierAmpV,
      txPowerRefW: config.txPowerRefW,
      powerMode: config.powerMode,
      gammaDb: config.inputSnrDb,
      awgnEnabled: config.awgnEnabled,
      noiseUnit: sharedNoiseUnit,
      ifBwMult: mult,
      lpfCutoffMult: config.lpfCutoffMultiplier,
      rcTimeMs: config.rcTimeMs,
      loPhaseErrorDeg: config.loPhaseErrorDeg,
      loFreqOffsetHz: config.loFreqOffsetHz,
      fadeDepthPct: 0,
      fadeRateHz,
      vsbVestigeFrac: config.vsbVestigeFrac,
      vsbSymmetrySkew: config.vsbSymmetrySkew,
    });
    bwSweepHz.push(Math.round(pt.metrics.ifBwHz));
    bwSweepNoiseMeasuredW.push(pt.metrics.ifNoisePowerMeasuredW);
    bwSweepNoiseTheoryW.push(pt.metrics.ifNoisePowerTheoryW);
  }

  // Ensemble-averaged baseband output noise PSD (6 trials)
  const psdN = 1024;
  const halfPsd = psdN / 2;
  const noisePsdFreqHz = new Float32Array(halfPsd);
  const noisePsdMeasured = new Float32Array(halfPsd);
  const noisePsdTheoryRef = new Float32Array(halfPsd);
  for (let k = 0; k < halfPsd; k++) {
    noisePsdFreqHz[k] = (k * sampleRateHz) / psdN;
  }
  const trials = 6;
  const cleanSim = simulateSchemeSinglePoint({
    scheme: config.activeScheme,
    mNorm,
    mHilbNorm,
    pmNorm,
    maxAbsOrig: maxAbs,
    sampleRateHz,
    carrierHz: carrierFreqHz,
    messageBwHz,
    mu: config.amModIndexMu,
    sharedCarrierAmpV: config.carrierAmpV,
    txPowerRefW: config.txPowerRefW,
    powerMode: config.powerMode,
    gammaDb: config.inputSnrDb,
    awgnEnabled: false,
    noiseUnit: sharedNoiseUnit,
    ifBwMult: config.ifBwMultiplier,
    lpfCutoffMult: config.lpfCutoffMultiplier,
    rcTimeMs: config.rcTimeMs,
    loPhaseErrorDeg: config.loPhaseErrorDeg,
    loFreqOffsetHz: config.loFreqOffsetHz,
    fadeDepthPct: config.fadeDepthPct,
    fadeRateHz,
    vsbVestigeFrac: config.vsbVestigeFrac,
    vsbSymmetrySkew: config.vsbSymmetrySkew,
  });

  const validStart = 96;
  const validLen = n - 2 * validStart;
  for (let tr = 0; tr < trials; tr++) {
    const unit = tr === 0 ? sharedNoiseUnit : makeNoiseUnit(config.noiseSeed + tr * 131 + 11);
    const noisySim = simulateSchemeSinglePoint({
      scheme: config.activeScheme,
      mNorm,
      mHilbNorm,
      pmNorm,
      maxAbsOrig: maxAbs,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      messageBwHz,
      mu: config.amModIndexMu,
      sharedCarrierAmpV: config.carrierAmpV,
      txPowerRefW: config.txPowerRefW,
      powerMode: config.powerMode,
      gammaDb: config.inputSnrDb,
      awgnEnabled: config.awgnEnabled,
      noiseUnit: unit,
      ifBwMult: config.ifBwMultiplier,
      lpfCutoffMult: config.lpfCutoffMultiplier,
      rcTimeMs: config.rcTimeMs,
      loPhaseErrorDeg: config.loPhaseErrorDeg,
      loFreqOffsetHz: config.loFreqOffsetHz,
      fadeDepthPct: config.fadeDepthPct,
      fadeRateHz,
      vsbVestigeFrac: config.vsbVestigeFrac,
      vsbSymmetrySkew: config.vsbSymmetrySkew,
    });
    const resRe = new Float32Array(psdN);
    const resIm = new Float32Array(psdN);
    for (let k = 0; k < validLen; k++) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * k) / Math.max(1, validLen - 1)));
      resRe[validStart + k] =
        (noisySim.recoveredOrigScale[validStart + k] - cleanSim.recoveredOrigScale[validStart + k]) *
        hann;
    }
    fftRadix2(resRe, resIm, false);
    const normF = 2 / Math.max(1, validLen * 0.5);
    for (let k = 0; k < halfPsd; k++) {
      const m = Math.hypot(resRe[k], resIm[k]) * normF;
      noisePsdMeasured[k] += (m * m) / trials;
    }
  }
  const activeLpfHz = activeSim.chain!.lpfCutoffHz;
  let avgFlat = 0;
  let avgCount = 0;
  for (let k = 1; k < halfPsd; k++) {
    if (noisePsdFreqHz[k] <= Math.min(messageBwHz, activeLpfHz) * 0.85) {
      avgFlat += noisePsdMeasured[k];
      avgCount++;
    }
  }
  const flatLevel = avgCount > 0 ? avgFlat / avgCount : 0;
  for (let k = 0; k < halfPsd; k++) {
    noisePsdTheoryRef[k] = noisePsdFreqHz[k] <= activeLpfHz ? flatLevel : 0;
  }

  // IF Filter response & VSB folded symmetry curves
  const ifFilterFreqHz: number[] = [];
  const ifFilterMag: number[] = [];
  for (let df = -messageBwHz * 2.6; df <= messageBwHz * 2.6; df += Math.max(25, messageBwHz / 16)) {
    const f = Math.max(0, carrierFreqHz + df);
    ifFilterFreqHz.push(Math.round(f));
    if (config.activeScheme === 'vsb') {
      const vestHz = Math.max(70, config.vsbVestigeFrac * messageBwHz);
      ifFilterMag.push(
        evaluateVsbFilterMagnitude(
          f,
          carrierFreqHz,
          vestHz,
          messageBwHz,
          config.vsbSymmetrySkew,
        ),
      );
    } else if (config.activeScheme === 'ssb-usb') {
      const fLow = carrierFreqHz - 0.1 * messageBwHz * config.ifBwMultiplier;
      const fHigh = carrierFreqHz + messageBwHz * config.ifBwMultiplier * 1.08;
      ifFilterMag.push(f >= fLow && f <= fHigh ? 1 : 1 / Math.sqrt(1 + Math.pow((f < fLow ? fLow - f : f - fHigh) / 60, 8)));
    } else if (config.activeScheme === 'ssb-lsb') {
      const fLow = carrierFreqHz - messageBwHz * config.ifBwMultiplier * 1.08;
      const fHigh = carrierFreqHz + 0.1 * messageBwHz * config.ifBwMultiplier;
      ifFilterMag.push(f >= fLow && f <= fHigh ? 1 : 1 / Math.sqrt(1 + Math.pow((f < fLow ? fLow - f : f - fHigh) / 60, 8)));
    } else {
      const d = Math.abs(f - carrierFreqHz) / Math.max(60, messageBwHz * config.ifBwMultiplier);
      ifFilterMag.push(1 / Math.sqrt(1 + Math.pow(d, 10)));
    }
  }

  const vsbFoldFreqHz: number[] = [];
  const vsbFoldSum: number[] = [];
  const vestHz = Math.max(70, config.vsbVestigeFrac * messageBwHz);
  for (let delta = 0; delta <= vestHz; delta += Math.max(10, vestHz / 20)) {
    const hMinus = evaluateVsbFilterMagnitude(
      carrierFreqHz - delta,
      carrierFreqHz,
      vestHz,
      messageBwHz,
      config.vsbSymmetrySkew,
    );
    const hPlus = evaluateVsbFilterMagnitude(
      carrierFreqHz + delta,
      carrierFreqHz,
      vestHz,
      messageBwHz,
      config.vsbSymmetrySkew,
    );
    vsbFoldFreqHz.push(Math.round(delta));
    vsbFoldSum.push(Number((hMinus + hPlus).toFixed(3)));
  }

  // Honest Detector Status Classification
  const isOvermodulated = config.activeScheme === 'am' && config.amModIndexMu > 1.0;
  const isBelowAmThreshold =
    config.awgnEnabled && config.activeScheme === 'am' && config.inputSnrDb <= amThresholdKneeRefDb;
  const carrierPeriodMs = 1000 / carrierFreqHz;
  const messagePeriodMs = 1000 / Math.max(50, config.messageFreqHz);
  const rcMaxMs = messagePeriodMs / (2 * Math.PI * Math.max(0.05, config.amModIndexMu));

  let detectorStatus: AmDetectorStatus;
  if (config.fadeDepthPct >= 50) {
    detectorStatus = {
      code: 'deep-fade',
      label: `Deep Fade (${config.fadeDepthPct}%)`,
      tone: 'error',
      detail: 'Time-varying channel fade lowers instantaneous carrier-to-noise ratio during fade troughs.',
    };
  } else if (config.activeScheme === 'am') {
    if (isOvermodulated) {
      detectorStatus = {
        code: 'overmodulated',
        label: `Overmodulated (μ = ${config.amModIndexMu.toFixed(2)} > 1)`,
        tone: 'error',
        detail: 'Envelope inverts across zero (not caused by AWGN), causing permanent diode folding distortion.',
      };
    } else if (config.awgnEnabled && isBelowAmThreshold) {
      detectorStatus = {
        code: 'threshold-breakdown',
        label: `Threshold Breakdown (CNR ${activeSim.metrics.amCnrDb.toFixed(1)} dB)`,
        tone: 'error',
        detail: 'Carrier phasor loses dominance; diode rectifies Rayleigh/Rician noise envelope √(nc² + nq²).',
      };
    } else if (config.awgnEnabled && config.inputSnrDb <= amThresholdKneeRefDb + 3) {
      detectorStatus = {
        code: 'near-threshold',
        label: `Near Threshold Knee`,
        tone: 'warning',
        detail: 'Occasional noise troughs distort negative envelope peaks before full threshold breakdown.',
      };
    } else if (config.rcTimeMs > rcMaxMs * 1.35) {
      detectorStatus = {
        code: 'diagonal-clipping',
        label: `Diagonal Clipping (τ=${config.rcTimeMs.toFixed(1)} ms)`,
        tone: 'warning',
        detail: 'RC decay is too slow to follow falling envelope slopes.',
      };
    } else if (config.rcTimeMs < carrierPeriodMs * 2.0) {
      detectorStatus = {
        code: 'excess-ripple',
        label: `Envelope Ripple (τ=${config.rcTimeMs.toFixed(2)} ms)`,
        tone: 'warning',
        detail: 'RC discharges too rapidly between carrier peaks, letting carrier ripple leak through.',
      };
    } else {
      detectorStatus = {
        code: 'linear',
        label: 'Linear Envelope Tracking',
        tone: 'nominal',
        detail: `Carrier Ac dominates noise (CNR = ${activeSim.metrics.amCnrDb.toFixed(1)} dB); output tracks Ac·μ·m(t) + nI(t).`,
      };
    }
  } else {
    if (Math.abs(config.loFreqOffsetHz) >= 2) {
      detectorStatus = {
        code: 'lo-freq-drift',
        label: `LO Frequency Drift (Δf = ${config.loFreqOffsetHz} Hz)`,
        tone: 'warning',
        detail:
          config.activeScheme === 'dsb'
            ? 'Receiver LO frequency offset causes cos(2πΔft) beating and polarity flips.'
            : 'LO frequency offset shifts every recovered audio/message spectral line by Δf.',
      };
    } else if (Math.abs(config.loPhaseErrorDeg) >= 15) {
      detectorStatus = {
        code: 'lo-phase-loss',
        label: `LO Phase Error (φ = ${config.loPhaseErrorDeg}°)`,
        tone: Math.abs(config.loPhaseErrorDeg) >= 75 ? 'error' : 'warning',
        detail:
          config.activeScheme === 'dsb'
            ? `Coherent cos(${config.loPhaseErrorDeg}°) gain drops signal power by cos²φ without changing AWGN.`
            : `Quadrature Hilbert term ±m̂(t)sin(${config.loPhaseErrorDeg}°) distorts non-sinusoidal shapes.`,
      };
    } else {
      detectorStatus = {
        code: 'coherent-locked',
        label: 'Coherent Synchronous Lock',
        tone: 'nominal',
        detail: 'Local oscillator is phase/frequency locked; in-phase projection recovers m(t) cleanly.',
      };
    }
  }

  const cosPhi = Math.max(0.05, Math.abs(Math.cos((config.loPhaseErrorDeg * Math.PI) / 180)));
  const phaseErrorLossDb = 20 * Math.log10(cosPhi);

  // Touch computeStageSpectrum import cleanly if used externally
  void computeStageSpectrum;

  return {
    config,
    timeAxisSec,
    originalSamples: message,
    normalizedMessage: mNorm,
    pmNorm,
    schemes,
    activeMetrics: activeSim.metrics,
    activeRecovered: activeSim.recoveredOrigScale,
    detectorStatus,
    amThresholdKneeRefDb,
    isOvermodulated,
    isBelowAmThreshold,
    phaseErrorLossDb,
    chain: activeSim.chain!,
    noisePsdFreqHz,
    noisePsdMeasured,
    noisePsdTheoryRef,
    ifFilterFreqHz,
    ifFilterMag,
    vsbFoldFreqHz,
    vsbFoldSum,
    sweepGammaDb,
    sweepAmMeasuredDb,
    sweepAmTheoryDb,
    sweepDsbMeasuredDb,
    sweepDsbTheoryDb,
    sweepSsbMeasuredDb,
    sweepSsbTheoryDb,
    sweepVsbMeasuredDb,
    sweepPreAmDb,
    sweepPreDsbDb,
    sweepPreSsbDb,
    sweepPreVsbDb,
    sweepSinadAmLowBandDb,
    sweepSinadAmHighBandDb,
    fomMuAxis,
    fomMuTheory,
    fomMuMeasured,
    bwSweepHz,
    bwSweepNoiseMeasuredW,
    bwSweepNoiseTheoryW,
    envBreakdownGammaDb: sweepGammaDb,
    envBreakdownSnrDb: sweepAmMeasuredDb,
    envBreakdownTheoryDb: sweepAmTheoryDb,
  };
}

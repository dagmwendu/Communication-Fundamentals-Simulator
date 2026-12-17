import {
  buildSourceSamples,
  computeStageSpectrum,
  type AmSourceKind,
} from './amplitudeModulation';
import { computeHilbertTransform, createSeededRng, fftRadix2 } from './dsp';
import { applyFrequencyDomainFilter } from './fundamentals';

export type AngleModMode = 'fm' | 'pm';
export type PmDetectorKind = 'unwrapped' | 'pll';

export interface FmZeroCrossingInfo {
  timeMs: Float32Array;
  cleanWave: Float32Array;
  noisyWave: Float32Array;
  cleanCrossingsMs: number[];
  noisyCrossingsMs: number[];
  jitterRmsUs: number;
  spuriousCount: number;
}

export interface FmPhasorInfo {
  iClean: Float32Array;
  qClean: Float32Array;
  iNoisy: Float32Array;
  qNoisy: Float32Array;
  phaseJitterDegRms: number;
}

export interface FmPmNoiseLabConfig {
  sourceKind: AmSourceKind;
  angleMode: AngleModMode;
  messageFreqHz: number;
  messageAmpV: number;
  // FM controls
  fmPeakDevHz: number;
  // PM controls (strictly k_p in rad/V so beta_p = k_p * A_m, independent of f_m)
  pmSensitivityKp: number;
  pmDetectorType: PmDetectorKind;
  pllBandwidthHz: number;
  // Channel & RF parameters
  carrierAmpV: number;
  gammaDb: number;
  awgnEnabled: boolean;
  noiseSeed: number;
  fadeDepthPct: number;
  fadeRateHz?: number;
  // Receiver IF & Limiter & LPF
  ifBwMultiplier: number;
  limiterEnabled: boolean;
  limiterThresholdV: number;
  lpfCutoffMultiplier: number;
  // Optional audio file source
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
}

export interface FmPmStageChain {
  sampleRateHz: number;
  carrierFreqHz: number;
  basebandBwHz: number;
  carsonBwHz: number;
  ifBwHz: number;
  lpfCutoffHz: number;
  // Stage 1: TX
  txSignal: Float32Array;
  txEnvelope: Float32Array;
  txInstPhaseRad: Float32Array;
  txInstFreqDevHz: Float32Array;
  // Stage 2: Channel
  channelNoiseWide: Float32Array;
  channelFadedTx: Float32Array;
  channelRx: Float32Array;
  channelRxEnvelope: Float32Array;
  // Stage 3: IF BPF
  ifBandNoise: Float32Array;
  ifFilteredSigOnly: Float32Array;
  ifBpfOut: Float32Array;
  ifEnvelope: Float32Array;
  // Stage 4: Hard Limiter
  limiterOut: Float32Array;
  // Stage 5: Post-Limiter Zonal BPF
  postLimiterOut: Float32Array;
  postLimiterEnvelope: Float32Array;
  // Stage 6: Demodulator Pre-LPF
  discPreLpfOut: Float32Array;
  unwrappedPhaseErrorRad: Float32Array;
  pllEstimatedPhaseRad: Float32Array;
  pllPhaseErrorRad: Float32Array;
  // Stage 7 & 8: Post-LPF & Final Recovered / Error
  postLpfRecovered: Float32Array;
  recoveryError: Float32Array;
  // Message derivative for PM education
  messageDerivativeNorm: Float32Array;
}

export interface FmPmNoiseLabResult {
  config: FmPmNoiseLabConfig;
  timeAxisSec: Float32Array;
  originalSamples: Float32Array;
  normalizedMessage: Float32Array;
  pmNorm: number;
  // Angle modulation parameters
  effectivePeakDevHz: number;
  devRatioD: number;
  fmBeta: number;
  pmBetaRad: number;
  carsonBwHz: number;
  ifBwHz: number;
  basebandBwHz: number;
  carrierPowerW: number;
  // Noise & CNR metrics
  noisePsdN0WPerHz: number;
  ifNoisePowerTheoryW: number;
  ifNoisePowerMeasuredW: number;
  rejectedNoisePowerW: number;
  preDetectionCnrDb: number;
  effectiveGammaDb: number;
  // Output metrics
  measuredOutputSnrDb: number;
  measuredOutputSinadDb: number;
  theoryOutputSnrDb: number | null;
  fomLinearMeasured: number;
  fomLinearTheory: number | null; // null in PM mode (per Phase 8: never assign deviation-ratio FoM to PM)
  outputNoisePowerW: number;
  rmsErrorV: number;
  peakErrorV: number;
  phaseErrRmsDeg: number;
  // Click / cycle-slip metrics
  clickCount: number;
  clickIndices: number[];
  clickTimesMs: number[];
  // Threshold detection
  measuredThresholdKneeGammaDb: number;
  measuredThresholdKneeIfCnrDb: number;
  isBelowThreshold: boolean;
  // Spectral & PSD comparison (same post-limiter signal evaluated for both FM and PM!)
  psdFreqHz: Float32Array;
  psdFmMeasured: Float32Array;
  psdPmMeasured: Float32Array;
  psdFmTheory: Float32Array;
  psdPmTheory: Float32Array;
  pllMagSq: Float32Array;
  lpfMagSq: Float32Array;
  psdSlopeDbPerOct: number;
  // Sweeps & diagnostics
  sweepGammaDb: number[];
  sweepMeasuredSnrDb: number[];
  sweepLimiterOffSnrDb: number[];
  sweepTheorySnrDb: number[];
  fomVsDAxis: number[];
  fomVsDMeasured: number[];
  fomVsDTheory: number[];
  fomBasebandRef: number[];
  zeroCrossings: FmZeroCrossingInfo;
  phasorData: FmPhasorInfo;
  chain: FmPmStageChain;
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

function nextPow2(v: number): number {
  let p = 1;
  while (p < v) p *= 2;
  return p;
}

function makeMirrorPaddedBuffer(input: Float32Array, padLen = 1024): {
  padded: Float32Array;
  offset: number;
} {
  const n = input.length;
  const totalPow2 = nextPow2(n + padLen * 2);
  const padded = new Float32Array(totalPow2);
  const offset = padLen;
  for (let i = 0; i < n; i++) padded[offset + i] = input[i];
  for (let i = 0; i < padLen; i++) {
    const distL = padLen - i;
    const distR = i + 1;
    const srcIdxL = Math.min(n - 1, distL);
    const srcIdxR = Math.max(0, n - 1 - distR);
    padded[offset - padLen + i] = input[srcIdxL];
    padded[offset + n + i] = input[srcIdxR];
  }
  return { padded, offset };
}

function linearPadFilter(
  input: Float32Array,
  sampleRateHz: number,
  transfer: (freqHz: number) => { re: number; im: number },
): Float32Array {
  const n = input.length;
  const { padded, offset } = makeMirrorPaddedBuffer(input, 1024);
  const filtered = applyFrequencyDomainFilter(padded, sampleRateHz, transfer);
  return filtered.slice(offset, offset + n);
}

function chooseOddReflection(input: Float32Array, fromStart: boolean): boolean {
  const n = input.length;
  if (n < 96) return false;
  const trim = 6;
  const blockAvg = (startIdx: number): number => {
    let s = 0;
    for (let j = 0; j < 20; j++) {
      s += input[clamp(startIdx + j, 0, n - 1)];
    }
    return s / 20;
  };
  const b0 = fromStart ? blockAvg(trim) : blockAvg(n - trim - 20);
  const b1 = fromStart ? blockAvg(trim + 20) : blockAvg(n - trim - 40);
  const b2 = fromStart ? blockAvg(trim + 40) : blockAvg(n - trim - 60);
  const slope = Math.abs(b1 - b0);
  const curv = Math.abs(b2 - 2 * b1 + b0);
  return slope * 0.45 > curv;
}

function zeroPhaseButterworthLpf(
  input: Float32Array,
  sampleRateHz: number,
  cutoffHz: number,
  symHint?: { oddL: boolean; oddR: boolean },
): Float32Array {
  const n = input.length;
  const cut = clamp(cutoffHz, 25, sampleRateHz * 0.42);
  const trans = Math.max(24, cut * 0.14);

  // Subtract DC mean inside interior window so outer cosine fade to 0 never drags DC offset (crucial for PM!)
  const m0 = Math.min(16, Math.floor(n * 0.1));
  const m1 = Math.max(m0 + 1, n - m0);
  let mean = 0;
  for (let i = m0; i < m1; i++) mean += input[i];
  mean /= m1 - m0;

  // Replace outer 4 samples (subject to Hilbert V-corner singularity) with smooth tangent from [4..11]
  const work = new Float32Array(n);
  for (let i = 0; i < n; i++) work[i] = input[i] - mean;
  if (n > 24) {
    const sL = (work[10] - work[4]) / 6;
    const sR = (work[n - 1 - 10] - work[n - 1 - 4]) / 6;
    for (let k = 0; k < 4; k++) {
      work[k] = work[4] - sL * (4 - k);
      work[n - 1 - k] = work[n - 1 - 4] - sR * (4 - k);
    }
  }

  const padLen = 3072;
  const totalPow2 = nextPow2(n + padLen * 2); // 8192 for n=2048
  const offset = padLen;
  const padded = new Float32Array(totalPow2);
  for (let i = 0; i < n; i++) padded[offset + i] = work[i];

  const oddL = symHint ? symHint.oddL : chooseOddReflection(work, true);
  const oddR = symHint ? symHint.oddR : chooseOddReflection(work, false);
  const ancL = work[0];
  const ancR = work[n - 1];

  const fadeHalf = 1024;
  for (let k = 1; k <= padLen; k++) {
    const srcL = work[k < n ? k : Math.max(0, 2 * (n - 1) - k)];
    const srcR = work[n - 1 - k >= 0 ? n - 1 - k : Math.min(n - 1, k - (n - 1))];
    let vL = oddL ? 2 * ancL - srcL : srcL;
    let vR = oddR ? 2 * ancR - srcR : srcR;
    const rem = padLen - k;
    if (rem < fadeHalf) {
      const w = 0.5 * (1 - Math.cos((Math.PI * rem) / fadeHalf));
      vL *= w;
      vR *= w;
    }
    padded[offset - k] = vL;
    padded[offset + n - 1 + k] = vR;
  }

  const filtered = applyFrequencyDomainFilter(padded, sampleRateHz, (freqHz) => {
    const af = Math.abs(freqHz);
    if (af <= cut) return { re: 1, im: 0 };
    if (af >= cut + trans) return { re: 0, im: 0 };
    const u = (af - cut) / trans;
    return { re: 0.5 * (1 + Math.cos(Math.PI * u)), im: 0 };
  });

  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = filtered[offset + i] + mean;
  return out;
}

function hilbert(samples: Float32Array): Float32Array {
  const n = samples.length;
  const { padded, offset } = makeMirrorPaddedBuffer(samples, 1024);
  const out = new Float32Array(padded.length);
  const wRe = new Float32Array(padded.length);
  const wIm = new Float32Array(padded.length);
  computeHilbertTransform(padded, out, wRe, wIm);
  return out.slice(offset, offset + n);
}

function alignRecovered(
  refArr: Float32Array,
  cand: Float32Array,
  margin: number,
  fixedGain?: number,
): {
  aligned: Float32Array;
  error: Float32Array;
  sinadDb: number;
  rmsErr: number;
  peakErr: number;
  gain: number;
} {
  const n = refArr.length;
  const start = Math.min(margin, Math.floor(n * 0.14));
  const end = Math.max(start + 16, n - start);
  const count = end - start;

  let refMean = 0;
  let candMean = 0;
  for (let i = start; i < end; i++) {
    refMean += refArr[i];
    candMean += cand[i];
  }
  refMean /= count;
  candMean /= count;

  let dot = 0;
  let refEnergy = 0;
  for (let i = start; i < end; i++) {
    const r = refArr[i] - refMean;
    const c = cand[i] - candMean;
    dot += r * c;
    refEnergy += r * r;
  }

  const autoGain = refEnergy > 1e-12 ? dot / refEnergy : 1;
  const gain = fixedGain ?? (Math.abs(autoGain) > 1e-4 ? autoGain : 1e-4 * (autoGain >= 0 ? 1 : -1));

  const aligned = new Float32Array(n);
  const error = new Float32Array(n);
  let errEnergy = 0;
  let peakErr = 0;
  for (let i = 0; i < n; i++) {
    const val = (cand[i] - candMean) / gain;
    aligned[i] = val;
    const e = val - (refArr[i] - refMean);
    error[i] = e;
    if (i >= start && i < end) {
      errEnergy += e * e;
      if (Math.abs(e) > peakErr) peakErr = Math.abs(e);
    }
  }

  const sigP = Math.max(1e-12, refEnergy / count);
  const errP = Math.max(1e-12, errEnergy / count);
  const sinadDb = 10 * Math.log10(sigP / errP);
  return { aligned, error, sinadDb, rmsErr: Math.sqrt(errP), peakErr, gain };
}

function findZeroCrossingsMs(
  wave: Float32Array,
  sampleRateHz: number,
  startIdx: number,
  endIdx: number,
): number[] {
  const crossings: number[] = [];
  for (let i = startIdx; i < endIdx - 1; i++) {
    const a = wave[i];
    const b = wave[i + 1];
    if ((a <= 0 && b > 0) || (a >= 0 && b < 0)) {
      const frac = Math.abs(b - a) > 1e-9 ? Math.abs(a) / Math.abs(b - a) : 0.5;
      crossings.push(((i - startIdx + frac) / sampleRateHz) * 1000);
    }
  }
  return crossings;
}

/**
 * Evaluate exact transfer magnitude squared |H_PLL(f)|^2 of a 2nd-order Type-II loop
 * with damping zeta = 0.7071 and 3-dB bandwidth pllBwHz.
 */
function evalPllMagSq(freqHz: number, pllBwHz: number): number {
  const fn = Math.max(40, pllBwHz) / 2.06; // 3dB closed-loop BW for zeta=0.707 is ~2.06*fn
  const u = Math.abs(freqHz) / fn;
  const zeta = 0.7071;
  const num = 1 + Math.pow(2 * zeta * u, 2);
  const den = Math.pow(1 - u * u, 2) + Math.pow(2 * zeta * u, 2);
  return num / Math.max(1e-9, den);
}

/**
 * Simulate wrapped phase through a discrete-time 2nd-order Type-II Closed-Loop PLL.
 */
function runClosedLoopPll(
  wrappedPhase: Float32Array,
  sampleRateHz: number,
  pllBwHz: number,
): {
  estimatedPhase: Float32Array;
  phaseError: Float32Array;
  cycleSlips: number;
} {
  const n = wrappedPhase.length;
  const estimatedPhase = new Float32Array(n);
  const phaseError = new Float32Array(n);
  const dt = 1 / sampleRateHz;

  const fn = Math.max(40, pllBwHz) / 2.06;
  const wn = 2 * Math.PI * fn;
  const zeta = 0.7071;
  const kpLoop = 2 * zeta * wn * dt;
  const kiLoop = wn * wn * dt * dt;

  let vcoPhase = wrappedPhase[0] ?? 0;
  let integrator = 0;
  let cycleSlips = 0;
  let slipLockout = 0;

  for (let i = 0; i < n; i++) {
    const err = Math.atan2(
      Math.sin(wrappedPhase[i] - vcoPhase),
      Math.cos(wrappedPhase[i] - vcoPhase),
    );
    phaseError[i] = err;
    estimatedPhase[i] = vcoPhase;

    if (slipLockout > 0) slipLockout--;
    if (i > 20 && slipLockout === 0 && Math.abs(err) > 2.65) {
      cycleSlips++;
      slipLockout = 8;
    }

    integrator += kiLoop * err;
    const step = kpLoop * err + integrator;
    vcoPhase += step;
  }

  return { estimatedPhase, phaseError, cycleSlips };
}

function simulateAngleSinglePoint(options: {
  messageOrig: Float32Array;
  mNorm: Float32Array;
  mDerivNorm: Float32Array;
  maxAbsOrig: number;
  sampleRateHz: number;
  carrierHz: number;
  basebandBwHz: number;
  angleMode: AngleModMode;
  fmPeakDevHz: number;
  pmSensitivityKp: number;
  pmDetectorType: PmDetectorKind;
  pllBandwidthHz: number;
  carrierAmpV: number;
  gammaDb: number;
  awgnEnabled: boolean;
  noiseUnit: Float32Array;
  fadeDepthPct: number;
  fadeRateHz: number;
  ifBwMultiplier: number;
  limiterEnabled: boolean;
  limiterThresholdV: number;
  lpfCutoffMultiplier: number;
  captureChain?: boolean;
}): {
  recoveredOrig: Float32Array;
  cleanRecoveredOrig: Float32Array;
  errorOrig: Float32Array;
  snrDb: number;
  sinadDb: number;
  rmsErrV: number;
  peakErrV: number;
  outputNoisePowerW: number;
  clickCount: number;
  clickIndices: number[];
  clickTimesMs: number[];
  phaseErrRmsDeg: number;
  ifCnrDb: number;
  ifBwHz: number;
  carsonBwHz: number;
  effectivePeakDevHz: number;
  fmBeta: number;
  pmBetaRad: number;
  ifNoisePowerTheoryW: number;
  ifNoisePowerMeasuredW: number;
  rejectedNoisePowerW: number;
  noisePsdN0: number;
  // Outputs from identical postLimiter wave for clean matched FM vs PM PSD inspection
  fmFromPostLimResidual: Float32Array;
  pmFromPostLimResidual: Float32Array;
  chain?: FmPmStageChain;
  zeroCrossings?: FmZeroCrossingInfo;
  phasorData?: FmPhasorInfo;
} {
  const {
    messageOrig,
    mNorm,
    mDerivNorm,
    maxAbsOrig,
    sampleRateHz,
    carrierHz,
    basebandBwHz,
    angleMode,
    fmPeakDevHz,
    pmSensitivityKp,
    pmDetectorType,
    pllBandwidthHz,
    carrierAmpV,
    gammaDb,
    awgnEnabled,
    noiseUnit,
    fadeDepthPct,
    fadeRateHz,
    ifBwMultiplier,
    limiterEnabled,
    limiterThresholdV,
    lpfCutoffMultiplier,
    captureChain = false,
  } = options;

  const n = messageOrig.length;
  const dt = 1 / sampleRateHz;
  const ac = clamp(carrierAmpV, 0.5, 2.5);

  // Instantaneous phase deviation (rad) and frequency deviation (Hz)
  const txInstPhaseRad = new Float32Array(n);
  const txInstFreqDevHz = new Float32Array(n);
  const pmBetaRad = pmSensitivityKp * maxAbsOrig;

  let integral = 0;
  let maxPmDevHz = 10;
  for (let i = 0; i < n; i++) {
    if (angleMode === 'fm') {
      if (i > 0) integral += 0.5 * (mNorm[i - 1] + mNorm[i]) * dt;
      txInstPhaseRad[i] = 2 * Math.PI * fmPeakDevHz * integral;
      txInstFreqDevHz[i] = fmPeakDevHz * mNorm[i];
    } else {
      txInstPhaseRad[i] = pmSensitivityKp * messageOrig[i];
      const fDev = (pmSensitivityKp * (mDerivNorm[i] * maxAbsOrig)) / (2 * Math.PI);
      txInstFreqDevHz[i] = fDev;
      if (Math.abs(fDev) > maxPmDevHz) maxPmDevHz = Math.abs(fDev);
    }
  }

  const effectivePeakDevHz = angleMode === 'fm' ? fmPeakDevHz : maxPmDevHz;
  const carsonBwHz = 2 * (effectivePeakDevHz + basebandBwHz);
  const ifBwHz = clamp(carsonBwHz * ifBwMultiplier, 300, carrierHz * 1.75);
  const lpfCutoffHz = clamp(basebandBwHz * lpfCutoffMultiplier, 120, carrierHz * 0.65);

  // Dominant frequency estimate for FM beta
  let mSq = 0;
  let mdSq = 0;
  for (let i = 0; i < n; i++) {
    mSq += mNorm[i] * mNorm[i];
    mdSq += mDerivNorm[i] * mDerivNorm[i];
  }
  const fDomHz = Math.max(60, Math.sqrt(mdSq / Math.max(1e-9, mSq)) / (2 * Math.PI));
  const fmBeta = fmPeakDevHz / fDomHz;

  // Stage 1: Constant-envelope angle-modulated TX signal
  const txSignal = new Float32Array(n);
  const txEnvelope = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    txSignal[i] = ac * Math.cos(2 * Math.PI * carrierHz * t + txInstPhaseRad[i]);
    txEnvelope[i] = ac;
  }

  // Stage 2: Channel fading + AWGN calibrated against unit reference P_ref = 1.0 W
  const gammaLinRef = Math.pow(10, gammaDb / 10);
  const n0 = 1.0 / Math.max(1e-9, basebandBwHz * gammaLinRef);
  const whiteScale = awgnEnabled ? Math.sqrt(n0 * (sampleRateHz / 2)) : 0;

  const channelNoiseWide = new Float32Array(n);
  const channelFadedTx = new Float32Array(n);
  const channelRx = new Float32Array(n);
  const fadeAlpha = clamp(fadeDepthPct, 0, 80) / 100;

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const fadeGain =
      fadeAlpha > 0 ? 1 - fadeAlpha * 0.5 * (1 - Math.cos(2 * Math.PI * fadeRateHz * t)) : 1;
    const faded = txSignal[i] * fadeGain;
    const nw = noiseUnit[i] * whiteScale;
    channelFadedTx[i] = faded;
    channelNoiseWide[i] = nw;
    channelRx[i] = faded + nw;
  }

  // Stage 3: Carson IF Bandpass Filter (fc +/- ifBwHz/2) with flat passband & smooth taper
  const halfIf = ifBwHz * 0.5;
  const ifFilterFn = (f: number): { re: number; im: number } => {
    const af = Math.abs(f);
    const dist = Math.abs(af - carrierHz) - halfIf;
    if (dist <= 0) return { re: 1, im: 0 };
    const trans = Math.max(40, halfIf * 0.12);
    if (dist >= trans) return { re: 0, im: 0 };
    return { re: 0.5 * (1 + Math.cos((Math.PI * dist) / trans)), im: 0 };
  };

  const ifFilteredSigOnly = linearPadFilter(channelFadedTx, sampleRateHz, ifFilterFn);
  const ifBandNoise = linearPadFilter(channelNoiseWide, sampleRateHz, ifFilterFn);
  const ifBpfOut = new Float32Array(n);
  for (let i = 0; i < n; i++) ifBpfOut[i] = ifFilteredSigOnly[i] + ifBandNoise[i];

  const steadyStart = 160;
  const steadyEnd = n - 160;
  const sigIfPower = Math.max(1e-12, rmsPower(ifFilteredSigOnly, steadyStart, steadyEnd));
  const noiseWidePower = awgnEnabled ? rmsPower(channelNoiseWide, steadyStart, steadyEnd) : 0;
  const noiseIfPower = awgnEnabled
    ? Math.max(1e-15, rmsPower(ifBandNoise, steadyStart, steadyEnd))
    : 1e-15;
  const rejectedNoisePowerW = Math.max(0, noiseWidePower - noiseIfPower);
  const ifNoisePowerTheoryW = awgnEnabled ? n0 * ifBwHz : 0;
  const ifCnrDb = 10 * Math.log10(sigIfPower / noiseIfPower);

  // Stage 4: Hard Limiter (4x oversampled FFT interpolation prevents 7fc..19fc aliasing onto fc!)
  const applyOversampledLimiter = (inp: Float32Array): { clipped: Float32Array; zonal: Float32Array } => {
    if (!limiterEnabled) {
      return { clipped: inp, zonal: inp };
    }
    const os = 4;
    const nOs = n * os;
    const re = new Float32Array(nOs);
    const im = new Float32Array(nOs);
    const inRe = new Float32Array(n);
    const inIm = new Float32Array(n);
    inRe.set(inp);
    fftRadix2(inRe, inIm, false);
    // Upsample in frequency domain preserving Hermitian symmetry
    re[0] = inRe[0] * os;
    re[n / 2] = inRe[n / 2] * os * 0.5;
    re[nOs - n / 2] = inRe[n / 2] * os * 0.5;
    for (let k = 1; k < n / 2; k++) {
      re[k] = inRe[k] * os;
      im[k] = inIm[k] * os;
      re[nOs - k] = inRe[n - k] * os;
      im[nOs - k] = inIm[n - k] * os;
    }
    fftRadix2(re, im, true);

    const vTh = Math.max(0.05, limiterThresholdV);
    const fundPeak = ac * (Math.PI / 4);
    for (let i = 0; i < nOs; i++) {
      re[i] = fundPeak * Math.tanh(re[i] / vTh);
      im[i] = 0;
    }
    // Downsample clipped wave back to sampleRateHz (keeps fc & 3fc=15kHz & 5fc=25kHz alias-free!)
    fftRadix2(re, im, false);
    const clipRe = new Float32Array(n);
    const clipIm = new Float32Array(n);
    clipRe[0] = re[0] / os;
    for (let k = 1; k < n / 2; k++) {
      clipRe[k] = re[k] / os;
      clipIm[k] = im[k] / os;
      clipRe[n - k] = re[nOs - k] / os;
      clipIm[n - k] = im[nOs - k] / os;
    }
    fftRadix2(clipRe, clipIm, true);
    const clipped = clipRe;

    const zonalCutHalf = Math.min(carrierHz * 0.85, Math.max(halfIf * 1.15, 1600));
    const zonal = linearPadFilter(clipped, sampleRateHz, (f) => {
      const af = Math.abs(f);
      if (af > carrierHz * 2.1) return { re: 0, im: 0 };
      const dist = Math.abs(af - carrierHz) - zonalCutHalf;
      if (dist <= 0) return { re: 1, im: 0 };
      if (dist >= 160) return { re: 0, im: 0 };
      return { re: 0.5 * (1 + Math.cos((Math.PI * dist) / 160)), im: 0 };
    });
    return { clipped, zonal };
  };

  const noisyLimStage = applyOversampledLimiter(ifBpfOut);
  const limiterOut = noisyLimStage.clipped;
  const postLimiterOut = noisyLimStage.zonal;

  // Clean noise-free reference path through exact same filter structure
  const cleanIf = linearPadFilter(txSignal, sampleRateHz, ifFilterFn);
  const cleanPostLimiter = applyOversampledLimiter(cleanIf).zonal;

  // Stage 6: Demodulator (strictly consumes Stage 5 postLimiterOut!)
  const extractPhaseAndDisc = (
    rfWave: Float32Array,
    refPhaseClean?: Float32Array,
    refHzClean?: Float32Array,
  ) => {
    const hilb = hilbert(rfWave);
    const iBase = new Float32Array(n);
    const qBase = new Float32Array(n);
    const envArr = new Float32Array(n);
    const wrappedPhi = new Float32Array(n);
    const unwrappedPhi = new Float32Array(n);
    const instFreqHz = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const c = Math.cos(2 * Math.PI * carrierHz * t);
      const s = Math.sin(2 * Math.PI * carrierHz * t);
      const iComp = rfWave[i] * c + hilb[i] * s;
      const qComp = hilb[i] * c - rfWave[i] * s;
      iBase[i] = iComp;
      qBase[i] = qComp;
      envArr[i] = Math.hypot(iComp, qComp);
      wrappedPhi[i] = Math.atan2(qComp, iComp);
    }

    let meanEnv = 0;
    for (let i = steadyStart; i < steadyEnd; i++) meanEnv += envArr[i];
    meanEnv = Math.max(1e-6, meanEnv / Math.max(1, steadyEnd - steadyStart));

    let unwrapAcc = wrappedPhi[0];
    unwrappedPhi[0] = unwrapAcc;
    for (let i = 1; i < n; i++) {
      let dPhi = wrappedPhi[i] - wrappedPhi[i - 1];
      if (dPhi > Math.PI) dPhi -= 2 * Math.PI;
      if (dPhi < -Math.PI) dPhi += 2 * Math.PI;
      unwrapAcc += dPhi;
      unwrappedPhi[i] = unwrapAcc;
      instFreqHz[i] = (dPhi * sampleRateHz) / (2 * Math.PI);
    }
    instFreqHz[0] = instFreqHz[1] ?? 0;

    // Raw FM discriminator signal & raw PM unwrapped signal from identical postLimiterOut
    const fmRaw = new Float32Array(n);
    const pmRaw = new Float32Array(n);
    const pllRes = runClosedLoopPll(wrappedPhi, sampleRateHz, pllBandwidthHz);

    // If limiter is OFF or only partially saturated, amplitude fluctuations perturb the non-limited slope detector
    for (let i = 0; i < n; i++) {
      const envRatio = envArr[i] / meanEnv;
      const amPerturbNorm = limiterEnabled ? 1.0 : envRatio;
      const envLeakOffset = limiterEnabled ? 0 : (envRatio - 1) * Math.max(250, effectivePeakDevHz) * 0.55;

      fmRaw[i] = ((instFreqHz[i] * amPerturbNorm + envLeakOffset) / Math.max(1, fmPeakDevHz)) * maxAbsOrig;
      const pmPhaseSample =
        angleMode === 'pm' && pmDetectorType === 'pll'
          ? pllRes.estimatedPhase[i]
          : unwrappedPhi[i];
      pmRaw[i] = (pmPhaseSample * amPerturbNorm + (limiterEnabled ? 0 : (envRatio - 1) * 0.35)) / Math.max(1e-4, pmSensitivityKp);
    }

    // Track real 2*pi cycle slips & sharp click spikes against reference trajectory
    const clickIndices: number[] = [];
    const clickTimesMs: number[] = [];
    const unwrappedErrRad = new Float32Array(n);
    let errWrapAcc = 0;
    let prevDiff = 0;
    let sqPhiErr = 0;
    let slipCooldown = 0;

    if (refPhaseClean && refHzClean) {
      let meanPhaseOffset = 0;
      for (let i = steadyStart; i < steadyEnd; i++) {
        const d = Math.atan2(
          Math.sin(wrappedPhi[i] - refPhaseClean[i]),
          Math.cos(wrappedPhi[i] - refPhaseClean[i]),
        );
        meanPhaseOffset += d;
      }
      meanPhaseOffset /= Math.max(1, steadyEnd - steadyStart);

      for (let i = 0; i < n; i++) {
        const curDiff = Math.atan2(
          Math.sin(wrappedPhi[i] - refPhaseClean[i] - meanPhaseOffset),
          Math.cos(wrappedPhi[i] - refPhaseClean[i] - meanPhaseOffset),
        );
        if (i === 0) {
          errWrapAcc = curDiff;
        } else {
          let step = curDiff - prevDiff;
          if (step > Math.PI) step -= 2 * Math.PI;
          if (step < -Math.PI) step += 2 * Math.PI;
          errWrapAcc += step;
        }
        prevDiff = curDiff;
        unwrappedErrRad[i] = errWrapAcc;
        if (i >= steadyStart && i < steadyEnd) {
          sqPhiErr += curDiff * curDiff;
        }

        if (slipCooldown > 0) slipCooldown--;
        const freqSpike = Math.abs(instFreqHz[i] - refHzClean[i]);
        const phaseSlipEvent =
          i >= steadyStart &&
          i < steadyEnd &&
          slipCooldown === 0 &&
          (freqSpike > Math.max(effectivePeakDevHz * 1.9 + basebandBwHz, basebandBwHz * 2.4) ||
            (i > steadyStart + 2 &&
              Math.abs(unwrappedErrRad[i] - unwrappedErrRad[i - 3]) > 4.1));

        if (phaseSlipEvent) {
          clickIndices.push(i);
          clickTimesMs.push(i * dt * 1000);
          slipCooldown = 10;
        }
      }
    }

    const phaseErrRmsDeg =
      (Math.sqrt(sqPhiErr / Math.max(1, steadyEnd - steadyStart)) * 180) / Math.PI;

    return {
      iBase,
      qBase,
      envArr,
      wrappedPhi,
      unwrappedPhi,
      instFreqHz,
      fmRaw,
      pmRaw,
      pllEstimated: pllRes.estimatedPhase,
      pllPhaseError: pllRes.phaseError,
      unwrappedErrRad,
      clickIndices,
      clickTimesMs,
      phaseErrRmsDeg,
    };
  };

  const cleanDemod = extractPhaseAndDisc(cleanPostLimiter);
  const noisyDemod = extractPhaseAndDisc(
    postLimiterOut,
    cleanDemod.wrappedPhi,
    cleanDemod.instFreqHz,
  );

  // Stage 7: Baseband LPF (zero-phase FFT LPF with matched clean/noisy boundary symmetry)
  const fmSym = {
    oddL: chooseOddReflection(cleanDemod.fmRaw, true),
    oddR: chooseOddReflection(cleanDemod.fmRaw, false),
  };
  const pmSym = {
    oddL: chooseOddReflection(cleanDemod.pmRaw, true),
    oddR: chooseOddReflection(cleanDemod.pmRaw, false),
  };
  const cleanFmLpf = zeroPhaseButterworthLpf(cleanDemod.fmRaw, sampleRateHz, lpfCutoffHz, fmSym);
  const noisyFmLpf = zeroPhaseButterworthLpf(noisyDemod.fmRaw, sampleRateHz, lpfCutoffHz, fmSym);
  const cleanPmLpf = zeroPhaseButterworthLpf(cleanDemod.pmRaw, sampleRateHz, lpfCutoffHz, pmSym);
  const noisyPmLpf = zeroPhaseButterworthLpf(noisyDemod.pmRaw, sampleRateHz, lpfCutoffHz, pmSym);

  const activeCleanLpf = angleMode === 'fm' ? cleanFmLpf : cleanPmLpf;
  const activeNoisyLpf = angleMode === 'fm' ? noisyFmLpf : noisyPmLpf;

  // Calibrate gain against noise-free reference (keeping nominal PM/FM gain steady)
  const cleanFit = alignRecovered(messageOrig, activeCleanLpf, steadyStart);
  const noisyFit = alignRecovered(messageOrig, activeNoisyLpf, steadyStart, cleanFit.gain);

  // Noise residual for both FM and PM (used for side-by-side PSD plots)
  const fmFromPostLimResidual = new Float32Array(n);
  const pmFromPostLimResidual = new Float32Array(n);
  const fmCleanFit = alignRecovered(messageOrig, cleanFmLpf, steadyStart);
  const pmCleanFit = alignRecovered(messageOrig, cleanPmLpf, steadyStart);
  for (let i = 0; i < n; i++) {
    fmFromPostLimResidual[i] =
      (noisyFmLpf[i] - cleanFmLpf[i]) / Math.max(1e-4, Math.abs(fmCleanFit.gain));
    pmFromPostLimResidual[i] =
      (noisyPmLpf[i] - cleanPmLpf[i]) / Math.max(1e-4, Math.abs(pmCleanFit.gain));
  }

  // Output noise power directly from un-normalized active residual (scaled by ideal 1.0 message gain so PLL peaking/attenuation compares raw noise variance fairly!)
  const activeResidual = new Float32Array(n);
  const nominalGain = angleMode === 'fm' ? Math.max(1e-4, Math.abs(cleanFit.gain)) : 1.0;
  for (let i = 0; i < n; i++) {
    activeResidual[i] = (activeNoisyLpf[i] - activeCleanLpf[i]) / nominalGain;
  }
  const outputNoisePowerW = awgnEnabled ? rmsPower(activeResidual, steadyStart, steadyEnd) : 0;

  // Compute genuine SNR against clean message & SINAD (includes distortion when LPF too narrow)
  const snrCheck = alignRecovered(cleanFit.aligned, activeNoisyLpf, steadyStart, cleanFit.gain);

  let chainPayload: FmPmStageChain | undefined;
  let zeroCrossingsPayload: FmZeroCrossingInfo | undefined;
  let phasorPayload: FmPhasorInfo | undefined;

  if (captureChain) {
    const channelRxEnvelope = new Float32Array(n);
    const chHilb = hilbert(channelRx);
    for (let i = 0; i < n; i++) channelRxEnvelope[i] = Math.hypot(channelRx[i], chHilb[i]);

    const zStart = 380;
    const zLen = Math.min(200, n - zStart - 1);
    const zEnd = zStart + zLen;
    const zTimeMs = new Float32Array(zLen);
    const zCleanWave = new Float32Array(zLen);
    const zNoisyWave = new Float32Array(zLen);
    for (let k = 0; k < zLen; k++) {
      zTimeMs[k] = (k / sampleRateHz) * 1000;
      zCleanWave[k] = txSignal[zStart + k];
      zNoisyWave[k] = ifBpfOut[zStart + k];
    }
    const cleanCrossingsMs = findZeroCrossingsMs(txSignal, sampleRateHz, zStart, zEnd);
    const noisyCrossingsMs = findZeroCrossingsMs(ifBpfOut, sampleRateHz, zStart, zEnd);
    let sqJitterUs = 0;
    for (const tc of cleanCrossingsMs) {
      let bestDistMs = 1e9;
      for (const tn of noisyCrossingsMs) {
        const d = Math.abs(tn - tc);
        if (d < bestDistMs) bestDistMs = d;
      }
      if (bestDistMs < 1e8) sqJitterUs += bestDistMs * 1000 * (bestDistMs * 1000);
    }
    const jitterRmsUs = Math.sqrt(sqJitterUs / Math.max(1, cleanCrossingsMs.length));
    const spuriousCount = Math.max(0, noisyCrossingsMs.length - cleanCrossingsMs.length);
    zeroCrossingsPayload = {
      timeMs: zTimeMs,
      cleanWave: zCleanWave,
      noisyWave: zNoisyWave,
      cleanCrossingsMs,
      noisyCrossingsMs,
      jitterRmsUs,
      spuriousCount,
    };

    const pStart = 280;
    const pCount = 320;
    const iClean = new Float32Array(pCount);
    const qClean = new Float32Array(pCount);
    const iNoisy = new Float32Array(pCount);
    const qNoisy = new Float32Array(pCount);
    for (let k = 0; k < pCount; k++) {
      const idx = pStart + k;
      iClean[k] = cleanDemod.iBase[idx] / ac;
      qClean[k] = cleanDemod.qBase[idx] / ac;
      iNoisy[k] = noisyDemod.iBase[idx] / ac;
      qNoisy[k] = noisyDemod.qBase[idx] / ac;
    }
    phasorPayload = {
      iClean,
      qClean,
      iNoisy,
      qNoisy,
      phaseJitterDegRms: noisyDemod.phaseErrRmsDeg,
    };

    chainPayload = {
      sampleRateHz,
      carrierFreqHz: carrierHz,
      basebandBwHz,
      carsonBwHz,
      ifBwHz,
      lpfCutoffHz,
      txSignal,
      txEnvelope,
      txInstPhaseRad,
      txInstFreqDevHz,
      channelNoiseWide,
      channelFadedTx,
      channelRx,
      channelRxEnvelope,
      ifBandNoise,
      ifFilteredSigOnly,
      ifBpfOut,
      ifEnvelope: noisyDemod.envArr,
      limiterOut,
      postLimiterOut,
      postLimiterEnvelope: noisyDemod.envArr,
      discPreLpfOut: angleMode === 'fm' ? noisyDemod.fmRaw : noisyDemod.pmRaw,
      unwrappedPhaseErrorRad: noisyDemod.unwrappedErrRad,
      pllEstimatedPhaseRad: noisyDemod.pllEstimated,
      pllPhaseErrorRad: noisyDemod.pllPhaseError,
      postLpfRecovered: noisyFit.aligned,
      recoveryError: noisyFit.error,
      messageDerivativeNorm: mDerivNorm,
    };
  }

  return {
    recoveredOrig: noisyFit.aligned,
    cleanRecoveredOrig: cleanFit.aligned,
    errorOrig: noisyFit.error,
    snrDb: snrCheck.sinadDb,
    sinadDb: noisyFit.sinadDb,
    rmsErrV: noisyFit.rmsErr,
    peakErrV: noisyFit.peakErr,
    outputNoisePowerW,
    clickCount: noisyDemod.clickIndices.length,
    clickIndices: noisyDemod.clickIndices,
    clickTimesMs: noisyDemod.clickTimesMs,
    phaseErrRmsDeg: noisyDemod.phaseErrRmsDeg,
    ifCnrDb,
    ifBwHz,
    carsonBwHz,
    effectivePeakDevHz,
    fmBeta,
    pmBetaRad,
    ifNoisePowerTheoryW,
    ifNoisePowerMeasuredW: noiseIfPower,
    rejectedNoisePowerW,
    noisePsdN0: n0,
    fmFromPostLimResidual,
    pmFromPostLimResidual,
    chain: chainPayload,
    zeroCrossings: zeroCrossingsPayload,
    phasorData: phasorPayload,
  };
}

export function evaluateFmPmNoiseLab(config: FmPmNoiseLabConfig): FmPmNoiseLabResult {
  const n = 2048;
  const sampleRateHz = 65536;
  const carrierFreqHz = 5000;
  const fadeRateHz = config.fadeRateHz ?? 85;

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

  const orig = built.samples;
  const basebandBwHz =
    config.sourceKind === 'sinusoid'
      ? Math.max(100, config.messageFreqHz)
      : config.sourceKind === 'audio-file'
      ? clamp(config.audioBandwidthHz ?? 900, 300, 1400)
      : Math.max(config.messageFreqHz * 2.0, Math.min(1100, built.bandwidthHz));

  let maxAbs = 1e-6;
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(orig[i]);
    if (a > maxAbs) maxAbs = a;
    sqSum += orig[i] * orig[i];
  }
  const mNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) mNorm[i] = orig[i] / maxAbs;
  const pmNorm = sqSum / n / (maxAbs * maxAbs);

  // Smooth numerical derivative dm_norm/dt for accurate PM instantaneous frequency
  const mDerivNorm = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    mDerivNorm[i] = ((mNorm[i + 1] - mNorm[i - 1]) * sampleRateHz) / 2;
  }
  mDerivNorm[0] = (mNorm[1] - mNorm[0]) * sampleRateHz;
  mDerivNorm[n - 1] = (mNorm[n - 1] - mNorm[n - 2]) * sampleRateHz;

  const makeNoiseUnit = (seedVal: number) => {
    const rng = createSeededRng(seedVal);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = sampleGaussian(rng);
    return out;
  };
  const sharedNoiseUnit = makeNoiseUnit(config.noiseSeed);

  const ac = clamp(config.carrierAmpV, 0.5, 2.5);
  const carrierPowerW = 0.5 * ac * ac;
  const effectiveGammaDb = config.gammaDb + 10 * Math.log10(carrierPowerW); // relative to P_ref = 1 W

  const current = simulateAngleSinglePoint({
    messageOrig: orig,
    mNorm,
    mDerivNorm,
    maxAbsOrig: maxAbs,
    sampleRateHz,
    carrierHz: carrierFreqHz,
    basebandBwHz,
    angleMode: config.angleMode,
    fmPeakDevHz: config.fmPeakDevHz,
    pmSensitivityKp: config.pmSensitivityKp,
    pmDetectorType: config.pmDetectorType,
    pllBandwidthHz: config.pllBandwidthHz,
    carrierAmpV: ac,
    gammaDb: config.gammaDb,
    awgnEnabled: config.awgnEnabled,
    noiseUnit: sharedNoiseUnit,
    fadeDepthPct: config.fadeDepthPct,
    fadeRateHz,
    ifBwMultiplier: config.ifBwMultiplier,
    limiterEnabled: config.limiterEnabled,
    limiterThresholdV: config.limiterThresholdV,
    lpfCutoffMultiplier: config.lpfCutoffMultiplier,
    captureChain: true,
  });

  const devRatioD =
    config.angleMode === 'fm'
      ? config.fmPeakDevHz / Math.max(1, basebandBwHz)
      : current.effectivePeakDevHz / Math.max(1, basebandBwHz);

  // Theory predictions (Phase 7 & Phase 8 strict discipline!)
  let fomLinearTheory: number | null = null;
  let theoryOutputSnrDb: number | null = null;
  if (config.angleMode === 'fm') {
    const toneFactor = config.sourceKind === 'sinusoid' ? 0.5 : pmNorm;
    fomLinearTheory = 3 * devRatioD * devRatioD * toneFactor;
    theoryOutputSnrDb = config.awgnEnabled
      ? effectiveGammaDb + 10 * Math.log10(Math.max(1e-6, fomLinearTheory))
      : 120;
  } else {
    // PM: do NOT assign an FM-style deviation-ratio FoM!
    // Exact formula: SNR_post,PM = kp^2 * Pm * P_R / (N0 * W) = beta_p^2 * pm_norm * gamma_eff
    fomLinearTheory = null;
    const toneFactor = config.sourceKind === 'sinusoid' ? 0.5 : pmNorm;
    const pmGainRatio = current.pmBetaRad * current.pmBetaRad * toneFactor;
    theoryOutputSnrDb = config.awgnEnabled
      ? effectiveGammaDb + 10 * Math.log10(Math.max(1e-6, pmGainRatio))
      : 120;
  }

  const fomLinearMeasured =
    Math.pow(10, clamp(current.snrDb, -30, 80) / 10) /
    Math.max(1e-9, Math.pow(10, effectiveGammaDb / 10));

  // Matched ensemble-averaged PSD for BOTH FM and PM from the SAME postLimiterOut waveform
  const psdN = 4096;
  const halfPsd = psdN / 2;
  const psdFreqHz = new Float32Array(halfPsd);
  for (let k = 0; k < halfPsd; k++) psdFreqHz[k] = (k * sampleRateHz) / psdN;

  const psdFmMeasured = new Float32Array(halfPsd);
  const psdPmMeasured = new Float32Array(halfPsd);
  const trials = 6;
  const validStart = 160;
  const validLen = n - 2 * validStart;

  for (let tr = 0; tr < trials; tr++) {
    const unit = tr === 0 ? sharedNoiseUnit : makeNoiseUnit(config.noiseSeed + tr * 149 + 23);
    const pt = simulateAngleSinglePoint({
      messageOrig: orig,
      mNorm,
      mDerivNorm,
      maxAbsOrig: maxAbs,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      basebandBwHz,
      angleMode: config.angleMode,
      fmPeakDevHz: config.fmPeakDevHz,
      pmSensitivityKp: config.pmSensitivityKp,
      pmDetectorType: config.pmDetectorType,
      pllBandwidthHz: config.pllBandwidthHz,
      carrierAmpV: ac,
      gammaDb: Math.max(14, config.gammaDb),
      awgnEnabled: config.awgnEnabled,
      noiseUnit: unit,
      fadeDepthPct: 0,
      fadeRateHz,
      ifBwMultiplier: config.ifBwMultiplier,
      limiterEnabled: true,
      limiterThresholdV: config.limiterThresholdV,
      lpfCutoffMultiplier: config.lpfCutoffMultiplier,
    });

    const accumulatePsd = (res: Float32Array, outArr: Float32Array) => {
      const re = new Float32Array(psdN);
      const im = new Float32Array(psdN);
      let meanR = 0;
      for (let k = 0; k < validLen; k++) meanR += res[validStart + k];
      meanR /= Math.max(1, validLen);
      for (let k = 0; k < validLen; k++) {
        const hann = 0.5 * (1 - Math.cos((2 * Math.PI * k) / Math.max(1, validLen - 1)));
        re[k] = (res[validStart + k] - meanR) * hann;
      }
      fftRadix2(re, im, false);
      const norm = 2.0 / Math.max(1, validLen * 0.5);
      for (let k = 0; k < halfPsd; k++) {
        const m = Math.hypot(re[k], im[k]) * norm;
        outArr[k] += (m * m) / trials;
      }
    };

    accumulatePsd(pt.fmFromPostLimResidual, psdFmMeasured);
    accumulatePsd(pt.pmFromPostLimResidual, psdPmMeasured);
  }

  // Theoretical shapes & response overlays
  const activeLpfHz = current.chain!.lpfCutoffHz;
  const psdFmTheory = new Float32Array(halfPsd);
  const psdPmTheory = new Float32Array(halfPsd);
  const pllMagSq = new Float32Array(halfPsd);
  const lpfMagSq = new Float32Array(halfPsd);

  let sumFmF2 = 0;
  let sumF4 = 0;
  let sumPmFlat = 0;
  let flatCount = 0;

  for (let k = 0; k < halfPsd; k++) {
    const f = psdFreqHz[k];
    const hLpfSq = 1 / (1 + Math.pow(f / Math.max(60, activeLpfHz), 8));
    const hPllSq =
      config.angleMode === 'pm' && config.pmDetectorType === 'pll'
        ? evalPllMagSq(f, config.pllBandwidthHz)
        : 1.0;
    lpfMagSq[k] = hLpfSq;
    pllMagSq[k] = hPllSq;

    if (f >= 48 && f <= Math.min(basebandBwHz, activeLpfHz) * 0.88) {
      const f2 = f * f;
      sumFmF2 += psdFmMeasured[k] * f2;
      sumF4 += f2 * f2;
      sumPmFlat += psdPmMeasured[k] / Math.max(0.15, hPllSq);
      flatCount++;
    }
  }

  const fmScale = sumF4 > 0 ? sumFmF2 / sumF4 : 0;
  const pmBase = flatCount > 0 ? sumPmFlat / flatCount : 0;
  for (let k = 0; k < halfPsd; k++) {
    const f = psdFreqHz[k];
    psdFmTheory[k] = fmScale * f * f * lpfMagSq[k];
    psdPmTheory[k] = pmBase * pllMagSq[k] * lpfMagSq[k];
  }

  // Fit log-log slope of active PSD across [0.25*W, 0.85*W] in dB/octave
  const activePsd = config.angleMode === 'fm' ? psdFmMeasured : psdPmMeasured;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  let slopePts = 0;
  const fLowSlope = Math.max(48, Math.min(basebandBwHz, activeLpfHz) * 0.25);
  const fHighSlope = Math.max(fLowSlope * 1.5, Math.min(basebandBwHz, activeLpfHz) * 0.85);
  for (let k = 1; k < halfPsd; k++) {
    const f = psdFreqHz[k];
    if (f >= fLowSlope && f <= fHighSlope && activePsd[k] > 1e-12) {
      const x = Math.log2(f);
      const y = 10 * Math.log10(activePsd[k]);
      sumX += x;
      sumY += y;
      sumXX += x * x;
      sumXY += x * y;
      slopePts++;
    }
  }
  const denomSlope = slopePts * sumXX - sumX * sumX;
  const psdSlopeDbPerOct =
    slopePts >= 3 && Math.abs(denomSlope) > 1e-9
      ? (slopePts * sumXY - sumX * sumY) / denomSlope
      : 0;

  // Sweep gamma (0..36 dB): Limiter Active vs Limiter Bypassed
  const sweepGammaDb: number[] = [];
  const sweepMeasuredSnrDb: number[] = [];
  const sweepLimiterOffSnrDb: number[] = [];
  const sweepTheorySnrDb: number[] = [];

  for (let g = 0; g <= 36; g += 2) {
    const uA = makeNoiseUnit(config.noiseSeed + g * 19 + 7);
    const uB = makeNoiseUnit(config.noiseSeed + g * 37 + 83);
    const runSweep = (u: Float32Array, limOn: boolean) =>
      simulateAngleSinglePoint({
        messageOrig: orig,
        mNorm,
        mDerivNorm,
        maxAbsOrig: maxAbs,
        sampleRateHz,
        carrierHz: carrierFreqHz,
        basebandBwHz,
        angleMode: config.angleMode,
        fmPeakDevHz: config.fmPeakDevHz,
        pmSensitivityKp: config.pmSensitivityKp,
        pmDetectorType: config.pmDetectorType,
        pllBandwidthHz: config.pllBandwidthHz,
        carrierAmpV: ac,
        gammaDb: g,
        awgnEnabled: true,
        noiseUnit: u,
        fadeDepthPct: config.fadeDepthPct,
        fadeRateHz,
        ifBwMultiplier: config.ifBwMultiplier,
        limiterEnabled: limOn,
        limiterThresholdV: config.limiterThresholdV,
        lpfCutoffMultiplier: config.lpfCutoffMultiplier,
      });

    const pA = runSweep(uA, config.limiterEnabled);
    const pB = runSweep(uB, config.limiterEnabled);
    const pOff = config.limiterEnabled ? runSweep(uA, false) : pA;

    const avgErr = 0.5 * (Math.pow(10, -pA.snrDb / 10) + Math.pow(10, -pB.snrDb / 10));
    sweepGammaDb.push(g);
    sweepMeasuredSnrDb.push(-10 * Math.log10(Math.max(1e-12, avgErr)));
    sweepLimiterOffSnrDb.push(pOff.snrDb);

    if (config.angleMode === 'fm' && fomLinearTheory !== null) {
      sweepTheorySnrDb.push(
        g + 10 * Math.log10(carrierPowerW) + 10 * Math.log10(Math.max(1e-6, fomLinearTheory)),
      );
    } else {
      const pmFactor =
        current.pmBetaRad * current.pmBetaRad * (config.sourceKind === 'sinusoid' ? 0.5 : pmNorm);
      sweepTheorySnrDb.push(
        g + 10 * Math.log10(carrierPowerW) + 10 * Math.log10(Math.max(1e-6, pmFactor)),
      );
    }
  }

  let measuredThresholdKneeGammaDb = sweepGammaDb[0];
  for (let i = sweepGammaDb.length - 1; i >= 1; i--) {
    const dropCur = sweepTheorySnrDb[i] - sweepMeasuredSnrDb[i];
    const dropNext = sweepTheorySnrDb[i - 1] - sweepMeasuredSnrDb[i - 1];
    if (dropCur >= 1.8 && dropNext >= 2.8) {
      measuredThresholdKneeGammaDb = sweepGammaDb[i];
      break;
    }
  }
  const measuredThresholdKneeIfCnrDb =
    measuredThresholdKneeGammaDb +
    10 * Math.log10(carrierPowerW) -
    10 * Math.log10(current.ifBwHz / Math.max(1, basebandBwHz));

  // FM FoM vs D sweep (0..3.25) — Slide 30 check: D=2 -> F_FM = 6 (7.78 dB)
  const fomVsDAxis: number[] = [];
  const fomVsDMeasured: number[] = [];
  const fomVsDTheory: number[] = [];
  const fomBasebandRef: number[] = [];
  const gammaHigh = 28;
  const gammaHighLin = Math.pow(10, gammaHigh / 10);
  const toneFactorFm = config.sourceKind === 'sinusoid' ? 0.5 : pmNorm;

  for (let d = 0.0; d <= 3.26; d += 0.25) {
    const fTh = 3 * d * d * toneFactorFm;
    fomVsDAxis.push(Number(d.toFixed(2)));
    fomVsDTheory.push(fTh);
    fomBasebandRef.push(1.0);
    if (d < 0.2) {
      fomVsDMeasured.push(fTh);
      continue;
    }
    const testDev = d * basebandBwHz;
    const pt = simulateAngleSinglePoint({
      messageOrig: orig,
      mNorm,
      mDerivNorm,
      maxAbsOrig: maxAbs,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      basebandBwHz,
      angleMode: 'fm',
      fmPeakDevHz: testDev,
      pmSensitivityKp: config.pmSensitivityKp,
      pmDetectorType: 'unwrapped',
      pllBandwidthHz: config.pllBandwidthHz,
      carrierAmpV: Math.SQRT2,
      gammaDb: gammaHigh,
      awgnEnabled: true,
      noiseUnit: sharedNoiseUnit,
      fadeDepthPct: 0,
      fadeRateHz,
      ifBwMultiplier: 1.0,
      limiterEnabled: true,
      limiterThresholdV: 0.3,
      lpfCutoffMultiplier: 1.05,
    });
    fomVsDMeasured.push(Math.pow(10, pt.snrDb / 10) / gammaHighLin);
  }

  void computeStageSpectrum;

  return {
    config,
    timeAxisSec,
    originalSamples: orig,
    normalizedMessage: mNorm,
    pmNorm,
    effectivePeakDevHz: current.effectivePeakDevHz,
    devRatioD,
    fmBeta: current.fmBeta,
    pmBetaRad: current.pmBetaRad,
    carsonBwHz: current.carsonBwHz,
    ifBwHz: current.ifBwHz,
    basebandBwHz,
    carrierPowerW,
    noisePsdN0WPerHz: current.noisePsdN0,
    ifNoisePowerTheoryW: current.ifNoisePowerTheoryW,
    ifNoisePowerMeasuredW: current.ifNoisePowerMeasuredW,
    rejectedNoisePowerW: current.rejectedNoisePowerW,
    preDetectionCnrDb: current.ifCnrDb,
    effectiveGammaDb,
    measuredOutputSnrDb: current.snrDb,
    measuredOutputSinadDb: current.sinadDb,
    theoryOutputSnrDb,
    fomLinearMeasured,
    fomLinearTheory,
    outputNoisePowerW: current.outputNoisePowerW,
    rmsErrorV: current.rmsErrV,
    peakErrorV: current.peakErrV,
    phaseErrRmsDeg: current.phaseErrRmsDeg,
    clickCount: current.clickCount,
    clickIndices: current.clickIndices,
    clickTimesMs: current.clickTimesMs,
    measuredThresholdKneeGammaDb,
    measuredThresholdKneeIfCnrDb,
    isBelowThreshold: config.awgnEnabled && config.gammaDb <= measuredThresholdKneeGammaDb,
    psdFreqHz,
    psdFmMeasured,
    psdPmMeasured,
    psdFmTheory,
    psdPmTheory,
    pllMagSq,
    lpfMagSq,
    psdSlopeDbPerOct,
    sweepGammaDb,
    sweepMeasuredSnrDb,
    sweepLimiterOffSnrDb,
    sweepTheorySnrDb,
    fomVsDAxis,
    fomVsDMeasured,
    fomVsDTheory,
    fomBasebandRef,
    zeroCrossings: current.zeroCrossings!,
    phasorData: current.phasorData!,
    chain: current.chain!,
  };
}

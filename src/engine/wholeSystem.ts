import {
  computeStageSpectrum,
  evaluateConventionalAmChain,
  evaluateDsbScChain,
  evaluateSsbChain,
  evaluateVsbChain,
  type AmSourceKind,
  type SidebandChoice,
  type StageChainEntry,
} from './amplitudeModulation';
import { evaluatePmFmChain } from './angleModulation';
import { computeOneSidedSpectrum, createSeededRng } from './dsp';
import { applyFrequencyDomainFilter, computeSamplePowerW } from './fundamentals';

export type WholeSystemScheme = 'AM' | 'DSB-SC' | 'SSB' | 'VSB' | 'FM';

export const FRAME_W = 96;
export const FRAME_H = 64;
export const LINE_SAMPLES = 128;
export const VIDEO_LINE_DURATION_US = 63.5;
export const MAX_VIDEO_CLIP_SEC = 30;

export interface VideoDurationValidation {
  valid: boolean;
  reason?: string;
}

export function validateVideoDurationSec(durationSec: number): VideoDurationValidation {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return {
      valid: false,
      reason: 'Could not determine a valid video duration. Please upload a valid video clip up to 30 s.',
    };
  }
  if (durationSec > MAX_VIDEO_CLIP_SEC) {
    return {
      valid: false,
      reason: `Video clip is ${durationSec.toFixed(1)} s — maximum allowed duration is ${MAX_VIDEO_CLIP_SEC} s. Please choose a shorter clip.`,
    };
  }
  return { valid: true };
}

export interface WholeSystemAudioParams {
  scheme: WholeSystemScheme;
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierHz: number;
  /** AM modulation index mu (0.2 .. 1.6) */
  amModIndex: number;
  /** DSB-SC LO phase error in degrees (0 .. 85) */
  dsbPhaseErrDeg: number;
  /** SSB sideband selection */
  ssbSideband: SidebandChoice;
  /** SSB LO frequency offset in Hz (-40 .. +40) */
  ssbLoOffsetHz: number;
  /** VSB vestige fraction of W (0.10 .. 0.35) */
  vsbVestigeFrac: number;
  /** VSB filter symmetry skew (-0.5 .. +0.5) */
  vsbSymmetrySkew: number;
  /** FM modulation index beta (0.5 .. 8.0) */
  fmBeta: number;
  /** Channel attenuation in dB (0 .. 24) */
  attenuationDb: number;
  /** Channel AWGN noise RMS in V (0 .. 0.6) */
  noiseRmsV: number;
  /** Normalized channel bandwidth factor (0.2 .. 1.0 of scheme RF bandwidth) */
  channelBwFactor: number;
  customAudioSamples?: Float32Array | null;
  /** True sample rate of customAudioSamples in Hz (defaults to 44100 if omitted) */
  customAudioSampleRateHz?: number;
  /** Optional live playback cursor in seconds to display the currently playing audio slice */
  audioCursorSec?: number;
  seed?: number;
}

// =========================================================================
// PURE REAL-TIME AUDIO & VIDEO HELPERS (shared with useDualAudioPlayer)
// =========================================================================

/**
 * Remove DC offset and normalize peak amplitude safely without distorting silence.
 */
export function normalizeAudioPeak(samples: Float32Array, targetPeak = 0.9): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  if (n === 0) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += samples[i];
  const mean = sum / n;
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const v = samples[i] - mean;
    out[i] = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  if (peak < 1e-6) return out;
  const gain = Math.min(20, targetPeak / peak);
  for (let i = 0; i < n; i++) out[i] *= gain;
  return out;
}

/**
 * Sample an audio buffer at fractional index using linear interpolation with optional wrap.
 */
export function sampleLinear(
  samples: Float32Array,
  pos: number,
  wrap = true,
): number {
  const len = samples.length;
  if (len === 0) return 0;
  if (len === 1) return samples[0];
  let p = pos;
  if (wrap) {
    p = ((p % len) + len) % len;
  } else {
    p = Math.max(0, Math.min(len - 1, p));
  }
  const i0 = Math.floor(p);
  const i1 = wrap ? (i0 + 1) % len : Math.min(len - 1, i0 + 1);
  const frac = p - i0;
  return samples[i0] * (1 - frac) + samples[i1] * frac;
}

/**
 * Resample a mono buffer cleanly via linear interpolation between arbitrary sample rates.
 */
export function resampleLinear(
  samples: Float32Array,
  srcRateHz: number,
  dstRateHz: number,
): Float32Array {
  if (samples.length === 0) return new Float32Array(0);
  const safeSrc = Math.max(1000, srcRateHz);
  const safeDst = Math.max(1000, dstRateHz);
  if (Math.abs(safeSrc - safeDst) < 1e-3) {
    return new Float32Array(samples);
  }
  const ratio = safeSrc / safeDst;
  const outLen = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    out[i] = sampleLinear(samples, i * ratio, false);
  }
  return out;
}

export interface BiquadState {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
  z1: number;
  z2: number;
  cutoffHz: number;
  sampleRateHz: number;
}

/**
 * RBJ 2nd-order Butterworth low-pass biquad filter coefficients for a given sample rate & cutoff.
 */
export function createBiquadLowpass(
  sampleRateHz: number,
  cutoffHz: number,
  q = Math.SQRT1_2,
): BiquadState {
  const fs = Math.max(2000, sampleRateHz);
  const fc = Math.max(60, Math.min(fs * 0.45, cutoffHz));
  const w0 = (2 * Math.PI * fc) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.25, q));
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cosW0) * 0.5) / a0,
    b1: (1 - cosW0) / a0,
    b2: ((1 - cosW0) * 0.5) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
    z1: 0,
    z2: 0,
    cutoffHz: fc,
    sampleRateHz: fs,
  };
}

export function updateBiquadLowpass(
  state: BiquadState,
  sampleRateHz: number,
  cutoffHz: number,
  q = Math.SQRT1_2,
): void {
  const fs = Math.max(2000, sampleRateHz);
  const fc = Math.max(60, Math.min(fs * 0.45, cutoffHz));
  if (Math.abs(fc - state.cutoffHz) < 1 && Math.abs(fs - state.sampleRateHz) < 1) return;
  const w0 = (2 * Math.PI * fc) / fs;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.25, q));
  const a0 = 1 + alpha;
  state.b0 = ((1 - cosW0) * 0.5) / a0;
  state.b1 = (1 - cosW0) / a0;
  state.b2 = ((1 - cosW0) * 0.5) / a0;
  state.a1 = (-2 * cosW0) / a0;
  state.a2 = (1 - alpha) / a0;
  state.cutoffHz = fc;
  state.sampleRateHz = fs;
}

/** Transposed Direct Form II single-sample step (numerically stable for real-time audio). */
export function stepBiquad(state: BiquadState, x: number): number {
  const y = state.b0 * x + state.z1;
  state.z1 = state.b1 * x - state.a1 * y + state.z2;
  state.z2 = state.b2 * x - state.a2 * y;
  return y;
}

export function applyBiquadLowpass(
  samples: Float32Array,
  sampleRateHz: number,
  cutoffHz: number,
  q = Math.SQRT1_2,
): Float32Array {
  const st = createBiquadLowpass(sampleRateHz, cutoffHz, q);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = stepBiquad(st, samples[i]);
  }
  return out;
}

export interface HilbertShiftProcessor {
  coeffs: Float32Array;
  delayLine: Float32Array;
  writeIdx: number;
  half: number;
  phaseRad: number;
}

/**
 * Odd-length Blackman-windowed FIR Hilbert transformer for real-time SSB LO frequency shift:
 *   y[n] = x_d[n] * cos(2*pi*df*n/fs) - x_hilb[n] * sin(2*pi*df*n/fs)
 * Note: shifts positive frequencies upward by +shiftHz without altering the envelope of tones.
 */
export function createHilbertShiftProcessor(tapCount = 47): HilbertShiftProcessor {
  const n = tapCount % 2 === 1 ? tapCount : tapCount + 1;
  const half = (n - 1) >> 1;
  const coeffs = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const m = k - half;
    if (m === 0 || m % 2 === 0) {
      coeffs[k] = 0;
    } else {
      const h = 2 / (Math.PI * m);
      const w =
        0.42 -
        0.5 * Math.cos((2 * Math.PI * k) / (n - 1)) +
        0.08 * Math.cos((4 * Math.PI * k) / (n - 1));
      coeffs[k] = h * w;
    }
  }
  return {
    coeffs,
    delayLine: new Float32Array(n),
    writeIdx: 0,
    half,
    phaseRad: 0,
  };
}

export function stepHilbertShift(
  proc: HilbertShiftProcessor,
  x: number,
  sampleRateHz: number,
  shiftHz: number,
): number {
  const n = proc.coeffs.length;
  proc.delayLine[proc.writeIdx] = x;

  // Aligned dry sample at exact group delay `half`
  const delayedIdx = (proc.writeIdx - proc.half + n) % n;
  const xDelayed = proc.delayLine[delayedIdx];

  if (Math.abs(shiftHz) < 0.25) {
    proc.writeIdx = (proc.writeIdx + 1) % n;
    return xDelayed;
  }

  let xHat = 0;
  // Convolve odd taps around center delay
  for (let k = 0; k < n; k++) {
    const c = proc.coeffs[k];
    if (c === 0) continue;
    const idx = (proc.writeIdx - k + n) % n;
    xHat += c * proc.delayLine[idx];
  }

  proc.writeIdx = (proc.writeIdx + 1) % n;
  proc.phaseRad += (2 * Math.PI * shiftHz) / Math.max(1000, sampleRateHz);
  if (proc.phaseRad > Math.PI * 2) proc.phaseRad -= Math.PI * 2;
  else if (proc.phaseRad < -Math.PI * 2) proc.phaseRad += Math.PI * 2;

  return xDelayed * Math.cos(proc.phaseRad) - xHat * Math.sin(proc.phaseRad);
}

/**
 * Batch SSB frequency shift (used by unit tests & offline analysis).
 */
export function hilbertShiftAudio(
  samples: Float32Array,
  sampleRateHz: number,
  shiftHz: number,
  tapCount = 63,
): Float32Array {
  const proc = createHilbertShiftProcessor(tapCount);
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = stepHilbertShift(proc, samples[i], sampleRateHz, shiftHz);
  }
  return out;
}

/**
 * Compute aspect-ratio-preserving destination rectangle (contain / letterbox) for video frame capture.
 */
export function computeAspectFitRect(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): { dx: number; dy: number; dw: number; dh: number } {
  const sw = Math.max(1, srcW);
  const sh = Math.max(1, srcH);
  const scale = Math.min(dstW / sw, dstH / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  return {
    dx: (dstW - dw) * 0.5,
    dy: (dstH - dh) * 0.5,
    dw,
    dh,
  };
}

export interface WholeSystemAudioResult {
  scheme: WholeSystemScheme;
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  originalSamples: Float32Array;
  modulatedSamples: Float32Array;
  recoveredSamples: Float32Array;
  errorSamples: Float32Array;
  rmsErrorV: number;
  nrmsePct: number;
  txFreqHz: Float32Array;
  txSpectrumDbFS: Float32Array;
  measuredBwHz: number;
  formulaBwHz: number;
  txPowerW: number;
  rxPowerW: number;
  channelSnrDb: number;
  outputSnrDb: number;
  formulaOutputSnrDb: number;
  activeMsgBwHz: number;
}

function computeCentered99Bw(
  freqHz: Float32Array,
  magV: Float32Array,
  carrierHz: number,
  searchHalfHz: number,
): number {
  if (freqHz.length < 2) return 0;
  const df = freqHz[1] - freqHz[0];
  const centerIdx = Math.round(carrierHz / Math.max(1e-6, df));
  const maxBins = Math.min(
    Math.floor(searchHalfHz / Math.max(1e-6, df)),
    freqHz.length - 1 - Math.max(0, centerIdx),
  );
  let totalPow = 0;
  for (let off = 0; off <= maxBins; off++) {
    if (off === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) totalPow += magV[centerIdx] * magV[centerIdx];
    } else {
      const lo = centerIdx - off;
      const hi = centerIdx + off;
      if (lo >= 0 && lo < magV.length) totalPow += magV[lo] * magV[lo];
      if (hi >= 0 && hi < magV.length) totalPow += magV[hi] * magV[hi];
    }
  }
  if (totalPow <= 1e-18) return 0;
  let cum = 0;
  for (let off = 0; off <= maxBins; off++) {
    if (off === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) cum += magV[centerIdx] * magV[centerIdx];
    } else {
      const lo = centerIdx - off;
      const hi = centerIdx + off;
      if (lo >= 0 && lo < magV.length) cum += magV[lo] * magV[lo];
      if (hi >= 0 && hi < magV.length) cum += magV[hi] * magV[hi];
    }
    if (cum >= 0.985 * totalPow) {
      return Math.max(df * 2, 2 * off * df);
    }
  }
  return 2 * maxBins * df;
}

export function computeStreamingWaterfallSlice(
  txSamples: Float32Array,
  sampleRateHz: number,
  sliceOffsetSamples: number,
  nfft = 1024,
): { freqHz: Float32Array; spectrumDbFS: Float32Array } {
  const n = Math.min(nfft, txSamples.length);
  const seg = new Float32Array(n);
  const srcLen = Math.max(1, txSamples.length);
  const start = ((sliceOffsetSamples % srcLen) + srcLen) % srcLen;
  for (let i = 0; i < n; i++) {
    seg[i] = txSamples[(start + i) % srcLen];
  }
  const bins = n >> 1;
  const freqHz = new Float32Array(bins);
  const magV = new Float32Array(bins);
  const dbFS = new Float32Array(bins);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeOneSidedSpectrum(seg, sampleRateHz, freqHz, magV, dbFS, wRe, wIm);
  return { freqHz, spectrumDbFS: dbFS };
}

export function evaluateAudioSystemChain(params: WholeSystemAudioParams): WholeSystemAudioResult {
  const {
    scheme,
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierHz,
    amModIndex,
    dsbPhaseErrDeg,
    ssbSideband,
    ssbLoOffsetHz,
    vsbVestigeFrac,
    vsbSymmetrySkew,
    fmBeta,
    attenuationDb,
    noiseRmsV,
    channelBwFactor,
    customAudioSamples = null,
    customAudioSampleRateHz = 44100,
    audioCursorSec,
    seed = 707,
  } = params;

  // When a live playback cursor is provided on a real audio buffer, slice a local active window
  // around the cursor so the oscilloscope plots follow the audio in real time.
  let effectiveCustomAudio: Float32Array | null = customAudioSamples;
  const effectiveCustomFs = Math.max(4000, customAudioSampleRateHz || 44100);
  if (
    sourceKind === 'audio-file' &&
    customAudioSamples &&
    customAudioSamples.length > 0 &&
    audioCursorSec !== undefined &&
    Number.isFinite(audioCursorSec)
  ) {
    const winLen = Math.min(customAudioSamples.length, Math.max(512, Math.round(effectiveCustomFs * 0.08)));
    const startIdx =
      ((Math.floor(audioCursorSec * effectiveCustomFs) % customAudioSamples.length) +
        customAudioSamples.length) %
      customAudioSamples.length;
    const sliced = new Float32Array(winLen);
    for (let i = 0; i < winLen; i++) {
      sliced[i] = customAudioSamples[(startIdx + i) % customAudioSamples.length];
    }
    effectiveCustomAudio = sliced;
  }

  // Downstream evaluators other than AM assume 44.1 kHz custom audio sample rate,
  // so resample cleanly whenever the source buffer uses a different rate (e.g. 22.05 / 48 kHz).
  const audioAt44k =
    sourceKind === 'audio-file' && effectiveCustomAudio && effectiveCustomAudio.length > 0
      ? Math.abs(effectiveCustomFs - 44100) < 1
        ? effectiveCustomAudio
        : resampleLinear(effectiveCustomAudio, effectiveCustomFs, 44100)
      : effectiveCustomAudio;

  const carrierAmpV = 1.0;
  let sampleRateHz = 32768;
  let stages: StageChainEntry[] = [];
  let originalSamples: Float32Array = new Float32Array(0);
  let modulatedSamples: Float32Array = new Float32Array(0);
  let recoveredSamples: Float32Array = new Float32Array(0);
  let formulaBwHz = messageFreqHz * 2;
  let txPowerW = 0;
  let channelSnrDb = 40;
  let outputSnrDb = 40;
  let formulaOutputSnrDb = 40;
  let activeMsgBwHz = messageFreqHz;

  if (scheme === 'AM') {
    const maxToneHz =
      sourceKind === 'audio-file'
        ? 1000
        : messageFreqHz * (sourceKind === 'sinusoid' ? 1 : 2.2);
    const muSafe = Math.min(0.95, Math.max(0.15, amModIndex));
    const rcUpperMs = (Math.sqrt(Math.max(0.05, 1 - muSafe * muSafe)) / (muSafe * 2 * Math.PI * Math.max(120, maxToneHz))) * 1000;
    const rcLowerMs = (1 / Math.max(1000, carrierHz)) * 1000;
    const optimalRcMs =
      sourceKind === 'audio-file'
        ? Math.max(rcLowerMs * 0.95, Math.min(rcUpperMs * 0.9, 0.22))
        : Math.max(rcLowerMs * 2.5, Math.min(rcUpperMs * 0.85, 0.35));
    const res = evaluateConventionalAmChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      modulationIndex: amModIndex,
      attenuationDb,
      noiseRmsV,
      rcTimeMs: optimalRcMs,
      modulatorMethod: 'direct',
      seed,
      customAudioSamples: effectiveCustomAudio,
      customAudioSampleRateHz: effectiveCustomFs,
    });
    sampleRateHz = res.sampleRateHz;
    stages = res.stages;
    originalSamples = res.messageSamples;
    modulatedSamples = res.modulatedSamples;
    recoveredSamples = res.recoveredSamples;
    activeMsgBwHz = res.messageBwHz;
    formulaBwHz = res.transmissionBwHz;
    txPowerW = res.totalTxPowerW;
    channelSnrDb = res.channelSnrDb;
    outputSnrDb = res.outputSnrDb;
    const msgPow = computeSamplePowerW(originalSamples);
    const normPow = msgPow / Math.max(1e-6, messageAmpV * messageAmpV);
    const fom = (amModIndex * amModIndex * normPow) / (1 + amModIndex * amModIndex * normPow);
    formulaOutputSnrDb = noiseRmsV > 1e-6 ? channelSnrDb + 10 * Math.log10(Math.max(1e-4, 2 * fom)) : 100;
  } else if (scheme === 'DSB-SC') {
    const res = evaluateDsbScChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      phaseErrorDeg: dsbPhaseErrDeg,
      freqOffsetHz: 0,
      attenuationDb,
      noiseRmsV,
      modulatorType: 'product',
      seed,
      customAudioSamples: audioAt44k,
    });
    sampleRateHz = res.sampleRateHz;
    stages = res.stages;
    originalSamples = res.messageSamples;
    modulatedSamples = res.modulatedSamples;
    recoveredSamples = res.recoveredSamples;
    activeMsgBwHz = sourceKind === 'audio-file' ? 1000 : messageFreqHz * (sourceKind === 'sinusoid' ? 1 : 2.2);
    formulaBwHz = res.transmissionBwHz;
    txPowerW = res.totalTxPowerW;
    channelSnrDb = res.channelSnrDb;
    outputSnrDb = res.outputSnrDb;
    const cosPhi = Math.cos((dsbPhaseErrDeg * Math.PI) / 180);
    formulaOutputSnrDb =
      noiseRmsV > 1e-6
        ? channelSnrDb + 10 * Math.log10(Math.max(1e-4, 2 * cosPhi * cosPhi))
        : 100;
  } else if (scheme === 'SSB') {
    const res = evaluateSsbChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      method: 'hilbert',
      sideband: ssbSideband,
      filterOrder: 6,
      loFreqOffsetHz: ssbLoOffsetHz,
      attenuationDb,
      noiseRmsV,
      seed,
      customAudioSamples: audioAt44k,
    });
    sampleRateHz = res.sampleRateHz;
    stages = res.stages;
    originalSamples = res.messageSamples;
    modulatedSamples = ssbSideband === 'usb' ? res.usbSamples : res.lsbSamples;
    recoveredSamples = res.recoveredSamples;
    activeMsgBwHz = sourceKind === 'audio-file' ? 1000 : messageFreqHz * (sourceKind === 'sinusoid' ? 1 : 2.2);
    formulaBwHz = res.transmissionBwHz;
    txPowerW = res.totalTxPowerW;
    channelSnrDb = res.channelSnrDb;
    outputSnrDb = res.outputSnrDb;
    formulaOutputSnrDb = noiseRmsV > 1e-6 ? channelSnrDb : 100;
  } else if (scheme === 'VSB') {
    const res = evaluateVsbChain({
      sourceKind,
      videoMode: false,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      vestigeFrac: vsbVestigeFrac,
      symmetrySkew: vsbSymmetrySkew,
      attenuationDb,
      noiseRmsV,
      seed,
      customAudioSamples: audioAt44k,
    });
    sampleRateHz = res.sampleRateHz;
    stages = res.stages;
    originalSamples = res.messageSamples;
    modulatedSamples = res.vsbModSamples;
    recoveredSamples = res.recoveredSamples;
    activeMsgBwHz = sourceKind === 'audio-file' ? 1000 : messageFreqHz * (sourceKind === 'sinusoid' ? 1 : 2.2);
    formulaBwHz = res.transmissionBwHz;
    txPowerW = res.totalTxPowerW;
    channelSnrDb = res.channelSnrDb;
    outputSnrDb = res.outputSnrDb;
    formulaOutputSnrDb = noiseRmsV > 1e-6 ? channelSnrDb : 100;
  } else {
    // FM
    const kfHzPerV = (fmBeta * Math.max(50, messageFreqHz)) / Math.max(0.2, messageAmpV);
    const res = evaluatePmFmChain({
      sourceKind,
      activeMode: 'fm',
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      kfHzPerV,
      kpRadPerV: fmBeta,
      attenuationDb,
      noiseRmsV,
      seed,
      customAudioSamples: audioAt44k,
    });
    sampleRateHz = res.sampleRateHz;
    stages = res.stages;
    originalSamples = res.messageSamples;
    modulatedSamples = res.fmSamples;
    recoveredSamples = res.recoveredSamples;
    activeMsgBwHz = sourceKind === 'audio-file' ? 1000 : messageFreqHz * (sourceKind === 'sinusoid' ? 1 : 2.2);
    formulaBwHz = res.carsonBwHz;
    txPowerW = res.totalTxPowerW;
    channelSnrDb = res.channelSnrDb;
    outputSnrDb = res.outputSnrDb;
    const fmGain = Math.max(1, 1.5 * fmBeta * fmBeta * (res.carsonBwHz / Math.max(1, activeMsgBwHz)));
    formulaOutputSnrDb = noiseRmsV > 1e-6 ? channelSnrDb + 10 * Math.log10(fmGain) : 100;
  }

  // Apply optional RF channel bandwidth constriction to recovered output & final stage if factor < 0.96
  if (channelBwFactor < 0.96 && recoveredSamples.length > 0) {
    const cutoffHz = Math.max(80, activeMsgBwHz * channelBwFactor * 1.25);
    const filtered = applyFrequencyDomainFilter(recoveredSamples, sampleRateHz, (f) => ({
      re: Math.abs(f) <= cutoffHz ? 1 : Math.exp(-Math.pow((Math.abs(f) - cutoffHz) / Math.max(40, cutoffHz * 0.25), 2)),
      im: 0,
    }));
    recoveredSamples = filtered;
    if (stages.length > 0) {
      const last = stages[stages.length - 1];
      const spec = computeStageSpectrum(filtered, sampleRateHz);
      stages = [
        ...stages.slice(0, -1),
        {
          ...last,
          timeSamples: filtered,
          freqHz: spec.freqHz,
          magV: spec.magV,
          rmsV: Math.sqrt(computeSamplePowerW(filtered)),
          powerW: computeSamplePowerW(filtered),
        },
      ];
    }
  }

  const timeAxisSec = stages[0]?.timeAxisSec ?? new Float32Array(originalSamples.length);
  const len = Math.min(originalSamples.length, recoveredSamples.length);
  const errorSamples = new Float32Array(len);
  let errSq = 0;
  let origSq = 0;
  for (let i = 0; i < len; i++) {
    const e = recoveredSamples[i] - originalSamples[i];
    errorSamples[i] = e;
    errSq += e * e;
    origSq += originalSamples[i] * originalSamples[i];
  }
  const rmsErrorV = Math.sqrt(errSq / Math.max(1, len));
  const origRmsV = Math.sqrt(origSq / Math.max(1, len));
  const nrmsePct = (rmsErrorV / Math.max(1e-6, origRmsV)) * 100;

  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const rxPowerW = txPowerW * attenLinear * attenLinear;

  // Measure RF spectrum & 99% bandwidth
  const txBins = modulatedSamples.length >> 1;
  const txFreqHz = new Float32Array(txBins);
  const txMagV = new Float32Array(txBins);
  const txSpectrumDbFS = new Float32Array(txBins);
  const wRe = new Float32Array(modulatedSamples.length);
  const wIm = new Float32Array(modulatedSamples.length);
  computeOneSidedSpectrum(modulatedSamples, sampleRateHz, txFreqHz, txMagV, txSpectrumDbFS, wRe, wIm);

  const searchHalf = Math.max(formulaBwHz * 0.85, activeMsgBwHz * 3.5);
  const measuredBwHz = computeCentered99Bw(txFreqHz, txMagV, carrierHz, searchHalf);

  return {
    scheme,
    sampleRateHz,
    timeAxisSec,
    stages,
    originalSamples,
    modulatedSamples,
    recoveredSamples,
    errorSamples,
    rmsErrorV,
    nrmsePct,
    txFreqHz,
    txSpectrumDbFS,
    measuredBwHz,
    formulaBwHz,
    txPowerW,
    rxPowerW,
    channelSnrDb,
    outputSnrDb,
    formulaOutputSnrDb,
    activeMsgBwHz,
  };
}

// =========================================================================
// REAL-TIME 1D SCANLINE COMPOSITE VIDEO ENGINE (96 x 64 @ 15 fps)
// =========================================================================

export interface VideoChainParams {
  scheme: WholeSystemScheme;
  amModIndex: number;
  dsbPhaseErrDeg: number;
  ssbLoOffsetHz: number;
  vsbSymmetrySkew: number;
  fmBeta: number;
  attenuationDb: number;
  noiseRmsV: number;
  /** Normalized channel bandwidth factor (0.2 .. 1.0 of video Nyquist) */
  channelBwFactor: number;
  carrierCycleScale?: number;
}

export interface VideoFrameResult {
  recoveredLuma: Uint8Array;
  scanlineAxisUs: Float32Array;
  origLineWaveV: Float32Array;
  modLineWaveV: Float32Array;
  recLineWaveV: Float32Array;
  representativeRow: number;
  psnrDb: number;
  nrmsePct: number;
  syncLockPct: number;
}

/**
 * Generate a crisp broadcast-inspired 96x64 grayscale test card with live motion.
 * Top strip: 6-step luminance staircase (reveals AM inversion & DC sag).
 * Middle-left: high-frequency 1px/2px/3px resolution gratings (reveals BW blur).
 * Middle-right: target ring + orbiting crosshair sweep (proves live fps playback).
 * Bottom strip: continuous luminance ramp + sync pulse bar.
 */
export function generateBuiltInTestFrame(frameIndex: number): Uint8Array {
  const frame = new Uint8Array(FRAME_W * FRAME_H);
  const t = frameIndex * 0.16;
  const cx = 72 + Math.cos(t) * 11;
  const cy = 32 + Math.sin(t * 1.3) * 8;
  const sweepX = ((frameIndex * 3) % (FRAME_W - 8)) + 4;

  for (let y = 0; y < FRAME_H; y++) {
    const rowOff = y * FRAME_W;
    for (let x = 0; x < FRAME_W; x++) {
      let v = 30;
      if (y < 16) {
        // 6-step luminance staircase (white -> black)
        const stepIdx = Math.floor((x / FRAME_W) * 6);
        const levels = [245, 205, 165, 120, 70, 22];
        v = levels[Math.min(5, stepIdx)];
        if (y === 15) v = 10;
      } else if (y < 48) {
        if (x < 48) {
          // Fine vertical bar resolution test (reveals bandwidth low-pass blur)
          if (x < 16) {
            v = x % 2 === 0 ? 235 : 20;
          } else if (x < 32) {
            v = Math.floor(x / 2) % 2 === 0 ? 235 : 20;
          } else {
            v = Math.floor(x / 3) % 2 === 0 ? 235 : 20;
          }
          // Thin horizontal reference bar across gratings
          if (y === 31) v = 245;
        } else {
          // Orbital crosshair target
          const dx = x - cx;
          const dy = y - cy;
          const r = Math.hypot(dx, dy);
          const bg = ((x + y) % 16 === 0) ? 58 : 34;
          v = bg;
          if (Math.abs(r - 9) < 1.2) v = 235;
          else if (r < 3.5) v = 250;
          else if (Math.abs(dx) < 0.9 || Math.abs(dy) < 0.9) v = 185;
        }
      } else {
        // Bottom ramp + moving sweep bar
        v = Math.round((x / (FRAME_W - 1)) * 235) + 10;
        if (Math.abs(x - sweepX) <= 1 && y >= 52 && y <= 60) {
          v = 250;
        }
      }
      frame[rowOff + x] = Math.max(0, Math.min(255, v));
    }
  }
  return frame;
}

/**
 * Encode one 96-pixel row into a 128-sample 1D composite video scanline:
 * - [0..11]: Horizontal sync tip (-0.40 V)
 * - [12..19]: Back porch blanking (0.00 V)
 * - [20..115]: Active video pixels mapped 0..255 -> 0.05..1.00 V
 * - [116..127]: Front porch blanking (0.00 V)
 */
export function encodeScanlineSignal(lumaFrame: Uint8Array, rowIdx: number): Float32Array {
  const sig = new Float32Array(LINE_SAMPLES);
  const rowOff = Math.max(0, Math.min(FRAME_H - 1, rowIdx)) * FRAME_W;
  for (let i = 0; i < 12; i++) sig[i] = -0.4;
  for (let i = 12; i < 20; i++) sig[i] = 0.0;
  for (let x = 0; x < FRAME_W; x++) {
    const luma = lumaFrame[rowOff + x] ?? 0;
    sig[20 + x] = 0.05 + (luma / 255) * 0.95;
  }
  for (let i = 116; i < LINE_SAMPLES; i++) sig[i] = 0.0;
  return sig;
}

function lowPassZeroPhaseRow(buf: Float32Array, bwFactor: number): Float32Array {
  const n = buf.length;
  const out = new Float32Array(buf);
  if (bwFactor >= 0.97) return out;
  // Smooth alpha in [0.16 .. 0.95] proportional to normalized channel bandwidth
  const alpha = Math.max(0.14, Math.min(0.95, Math.pow(bwFactor, 1.35)));
  for (let i = 1; i < n; i++) {
    out[i] = out[i - 1] + alpha * (out[i] - out[i - 1]);
  }
  for (let i = n - 2; i >= 0; i--) {
    out[i] = out[i + 1] + alpha * (out[i] - out[i + 1]);
  }
  return out;
}

export function simulateVideoScanFrame(
  lumaFrame: Uint8Array,
  params: VideoChainParams,
  representativeRow = 24,
  frameSeed = 1337,
): VideoFrameResult {
  const {
    scheme,
    amModIndex,
    dsbPhaseErrDeg,
    ssbLoOffsetHz,
    vsbSymmetrySkew,
    fmBeta,
    attenuationDb,
    noiseRmsV,
    channelBwFactor,
    carrierCycleScale = 1.0,
  } = params;

  const recoveredLuma = new Uint8Array(FRAME_W * FRAME_H);
  const scanlineAxisUs = new Float32Array(LINE_SAMPLES);
  for (let i = 0; i < LINE_SAMPLES; i++) {
    scanlineAxisUs[i] = (i / (LINE_SAMPLES - 1)) * VIDEO_LINE_DURATION_US;
  }

  let origLineWaveV: Float32Array = new Float32Array(LINE_SAMPLES);
  let modLineWaveV: Float32Array = new Float32Array(LINE_SAMPLES);
  let recLineWaveV: Float32Array = new Float32Array(LINE_SAMPLES);

  const rng = createSeededRng(frameSeed);
  const gaussian = () => {
    const u1 = Math.max(1e-9, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  const attenGain = Math.pow(10, -attenuationDb / 20);
  // Effective noise at receiver after amplifying channel back up
  const effNoise = (noiseRmsV / Math.max(0.08, attenGain)) * 0.85;
  const phiRad = (dsbPhaseErrDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phiRad);

  let mseAcc = 0;
  let origSqAcc = 0;
  let syncLockedCount = 0;

  // Approximate channel CNR for FM threshold click trigger
  const sigPowApprox = scheme === 'AM' ? 0.55 : scheme === 'FM' ? 0.5 : 0.25;
  const rxSigPow = sigPowApprox * attenGain * attenGain;
  const rxNoisePow = Math.max(1e-8, noiseRmsV * noiseRmsV);
  const cnrDb = 10 * Math.log10(rxSigPow / rxNoisePow);

  const repClamped = Math.max(0, Math.min(FRAME_H - 1, representativeRow));

  for (let y = 0; y < FRAME_H; y++) {
    const rawLine = encodeScanlineSignal(lumaFrame, y);
    const bandlimited = lowPassZeroPhaseRow(rawLine, channelBwFactor);

    const modWave = new Float32Array(LINE_SAMPLES);
    const demodWave = new Float32Array(LINE_SAMPLES);

    // Compute mean for AC-coupled schemes (DSB-SC / SSB lose DC pedestal unless VSB/AM used!)
    let lineMean = 0;
    for (let i = 0; i < LINE_SAMPLES; i++) lineMean += bandlimited[i];
    lineMean /= LINE_SAMPLES;

    let fmPhase = 0;
    const cyclesPerLine = 22 * carrierCycleScale;

    for (let i = 0; i < LINE_SAMPLES; i++) {
      const u = i / LINE_SAMPLES;
      const x = bandlimited[i];
      const nI = effNoise * gaussian();
      const nQ = effNoise * gaussian();
      const carrier = Math.cos(2 * Math.PI * cyclesPerLine * u);

      if (scheme === 'AM') {
        // Composite line signal normalized around 0: x in [-0.4, 1.0] -> centered near 0.3
        // Env = 1 + mu * ((x - 0.3) / 0.7) so sync tip dips lowest and bright white peaks highest
        const mNorm = (x - 0.3) / 0.7;
        const envIdeal = 1 + amModIndex * mNorm;
        modWave[i] = envIdeal * carrier;
        // Envelope detector rectifies |env + nI + j nQ| -> overmodulation if mu > 1.0!
        const detEnv = Math.hypot(envIdeal + nI * 0.9, nQ * 0.9);
        const recNorm = (detEnv - 1) / Math.max(0.15, amModIndex);
        demodWave[i] = recNorm * 0.7 + 0.3;
      } else if (scheme === 'DSB-SC') {
        modWave[i] = x * carrier;
        // Coherent detector suffers cos(phi) scaling and slight low-freq/DC drift when un-clamped
        const dcSag = lineMean * 0.18;
        demodWave[i] = (x - dcSag) * cosPhi + nI * 0.7;
      } else if (scheme === 'SSB') {
        const xAc = x - lineMean * 0.35;
        const deriv = i > 0 ? x - bandlimited[i - 1] : 0;
        modWave[i] = xAc * carrier - deriv * Math.sin(2 * Math.PI * cyclesPerLine * u);
        // LO offset causes sinusoidal horizontal shading/drift across the scanline
        const loBeat = Math.cos(2 * Math.PI * (ssbLoOffsetHz * 0.015) * u);
        demodWave[i] = xAc * loBeat + nI * 0.55;
      } else if (scheme === 'VSB') {
        // VSB preserves DC pedestal cleanly while vestige skew adds slight edge ghosting
        const deriv = i > 0 ? x - bandlimited[i - 1] : 0;
        const edgeGhost = vsbSymmetrySkew * deriv * 0.75;
        modWave[i] = x * carrier + 0.35 * deriv * Math.sin(2 * Math.PI * cyclesPerLine * u);
        demodWave[i] = x + edgeGhost + nI * 0.58;
      } else {
        // FM constant-envelope line scan
        fmPhase += 2 * Math.PI * fmBeta * 0.16 * (x - 0.3);
        modWave[i] = Math.cos(2 * Math.PI * cyclesPerLine * u + fmPhase);
        // Above threshold (~10 dB CNR), FM suppresses thermal noise via beta;
        // Below threshold, parabolic noise + impulsive threshold click streaks appear!
        const fmImprove = Math.max(1.0, 1.5 * fmBeta);
        let clickStreak = 0;
        if (noiseRmsV > 1e-4 && cnrDb < 11.5) {
          const pClick = Math.min(0.12, 0.008 * Math.exp((11.5 - cnrDb) * 0.38));
          if (rng() < pClick) {
            clickStreak = (rng() > 0.5 ? 1 : -1) * 1.15;
          }
        }
        // Tight channel BW clips wide-deviation white/sync peaks in FM
        const bwMargin = channelBwFactor * (2.6 / Math.max(0.8, fmBeta * 0.55));
        const clippedX = bwMargin < 1.0 ? Math.tanh(x * 1.4) / 1.4 : x;
        demodWave[i] = clippedX + (nI * 0.75) / fmImprove + clickStreak;
      }
    }

    // Horizontal sync-pulse detector on [0..19]: find rising edge out of sync tip (< -0.18 V)
    let syncEdgeIdx = 12;
    let foundLow = false;
    let foundRise = false;
    for (let i = 0; i < 24; i++) {
      if (demodWave[i] < -0.16) foundLow = true;
      if (foundLow && demodWave[i] >= -0.14) {
        syncEdgeIdx = i;
        foundRise = true;
        break;
      }
    }
    const lineShiftPx = foundRise
      ? Math.max(-5, Math.min(5, syncEdgeIdx - 12))
      : Math.round((rng() - 0.5) * (effNoise > 0.25 ? 8 : 3));
    if (Math.abs(lineShiftPx) <= 1) syncLockedCount++;

    const rowOff = y * FRAME_W;
    for (let x = 0; x < FRAME_W; x++) {
      const sampleIdx = Math.max(20, Math.min(LINE_SAMPLES - 13, 20 + x + lineShiftPx));
      const v = demodWave[sampleIdx];
      const pix = Math.max(0, Math.min(255, Math.round(((v - 0.05) / 0.95) * 255)));
      recoveredLuma[rowOff + x] = pix;

      const origPix = lumaFrame[rowOff + x];
      const err = pix - origPix;
      mseAcc += err * err;
      origSqAcc += origPix * origPix;
    }

    if (y === repClamped) {
      origLineWaveV = rawLine;
      modLineWaveV = modWave;
      recLineWaveV = demodWave;
    }
  }

  const totalPix = FRAME_W * FRAME_H;
  const mse = mseAcc / totalPix;
  const rmse = Math.sqrt(mse);
  const origRms = Math.sqrt(origSqAcc / totalPix);
  const psnrDb = mse < 0.01 ? 65 : 10 * Math.log10((255 * 255) / mse);
  const nrmsePct = (rmse / Math.max(1, origRms)) * 100;
  const syncLockPct = (syncLockedCount / FRAME_H) * 100;

  return {
    recoveredLuma,
    scanlineAxisUs,
    origLineWaveV,
    modLineWaveV,
    recLineWaveV,
    representativeRow: repClamped,
    psnrDb,
    nrmsePct,
    syncLockPct,
  };
}

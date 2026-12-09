import {
  computeHilbertTransform,
  computeOneSidedSpectrum,
  planSampleRateHz,
} from './dsp';
import { applyFrequencyDomainFilter } from './fundamentals';

export type IntroWaveformKind =
  | 'sinusoid'
  | 'triangle'
  | 'square'
  | 'rect-pulse'
  | 'pulse-train'
  | 'sawtooth'
  | 'multi-tone'
  | 'audio';

export type PhasorCarrierMode = 'unmodulated' | 'fm' | 'pm';

export type HighlightQuantity =
  | 'none'
  | 'phase-dev'
  | 'inst-freq'
  | 'freq-dev'
  | 'max-phase'
  | 'max-freq';

export interface AngleIntroParams {
  waveform: IntroWaveformKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierHz: number;
  carrierAmpV: number;
  initialPhaseDeg: number;
  kfHzPerV: number;
  kpRadPerV: number;
  amDepthMu: number;
  riseFallMs: number;
  pulseDutyCycle: number;
  audioBandwidthHz: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
}

export const DEFAULT_ANGLE_INTRO_PARAMS: AngleIntroParams = {
  waveform: 'sinusoid',
  messageFreqHz: 160,
  messageAmpV: 1.0,
  carrierHz: 4500,
  carrierAmpV: 1.5,
  initialPhaseDeg: 0,
  kfHzPerV: 720,
  kpRadPerV: 2.2,
  amDepthMu: 0.7,
  riseFallMs: 0.6,
  pulseDutyCycle: 0.35,
  audioBandwidthHz: 900,
  customAudioSamples: null,
};

export interface ZeroCrossingEvent {
  timeSec: number;
  slopeSign: 1 | -1;
}

export interface AngleIntroMetrics {
  // Single-tone applicability
  isSingleTone: boolean;
  hasDcComponent: boolean;
  messageDcV: number;
  messagePeakV: number;
  messageBwHz: number;

  // FM quantities (computed over observation window)
  fmPeakFreqDevHz: number;
  fmMaxPosFreqDevHz: number;
  fmMaxNegFreqDevHz: number;
  fmPeakPhaseDevRad: number;
  fmBetaSingleTone: number | null;
  fmIdealEnvelopeV: number;
  fmMeasuredPeakV: number;
  fmEnvelopeRipplePct: number;

  // PM quantities (computed over observation window)
  pmPeakFreqDevHz: number;
  pmMaxPosFreqDevHz: number;
  pmMaxNegFreqDevHz: number;
  pmPeakPhaseDevRad: number;
  pmBetaSingleTone: number | null;
  pmIdealEnvelopeV: number;
  pmMeasuredPeakV: number;
  pmEnvelopeRipplePct: number;

  // AM comparison quantities
  amPeakEnvelopeV: number;
  amMinEnvelopeV: number;

  // Equivalence check: FM(m) vs PM(int m) with kp = 2*pi*kf, and PM(m) vs FM(dm/dt) with kf = kp/(2*pi)
  fmEqPmIntegralErrPct: number;
  pmEqFmDerivErrPct: number;

  // Qualitative occupied bandwidths (98% energy around fc)
  unmodBwHz: number;
  amBwHz: number;
  fmBwHz: number;
  pmBwHz: number;
}

export interface AngleIntroResult {
  sampleRateHz: number;
  sampleCount: number;
  dtSec: number;
  durationSec: number;
  effectiveRiseFallMs: number;
  timeAxisSec: Float32Array;

  // Baseband & derivative / integral
  messageSamples: Float32Array;
  dmDtSamples: Float32Array;
  integralSamples: Float32Array;

  // Reference & modulated carriers
  unmodulatedCarrier: Float32Array;
  amCarrier: Float32Array;
  fmCarrier: Float32Array;
  pmCarrier: Float32Array;
  fmFromPmCarrier: Float32Array;
  pmFromFmCarrier: Float32Array;

  // Envelopes
  constEnvUpper: Float32Array;
  constEnvLower: Float32Array;
  amEnvUpper: Float32Array;
  amEnvLower: Float32Array;

  // Total instantaneous phases psi(t) vs phase deviations phi(t)
  unmodPsiRad: Float32Array;
  fmPsiRad: Float32Array;
  pmPsiRad: Float32Array;
  fmPhiRad: Float32Array;
  pmPhiRad: Float32Array;

  // Instantaneous frequencies & deviations
  fmInstFreqHz: Float32Array;
  pmInstFreqHz: Float32Array;
  fmFreqDevHz: Float32Array;
  pmFreqDevHz: Float32Array;

  // Qualitative spectra (all computed from simulated samples)
  specFreqHz: Float32Array;
  specUnmodMagV: Float32Array;
  specAmMagV: Float32Array;
  specFmMagV: Float32Array;
  specPmMagV: Float32Array;

  // Zero-crossing timing markers (rising zero crossings across full buffer)
  refZeroCrossingsSec: number[];
  fmZeroCrossingsSec: number[];
  pmZeroCrossingsSec: number[];

  // Numerical metrics
  metrics: AngleIntroMetrics;
}

/**
 * Smooth raised-cosine edge blend from 0 to 1 for u in [0, 1].
 */
function smoothStep01(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return 0.5 * (1 - Math.cos(Math.PI * u));
}

function buildMessageWaveform(options: {
  waveform: IntroWaveformKind;
  n: number;
  sampleRateHz: number;
  messageFreqHz: number;
  messageAmpV: number;
  riseFallSec: number;
  pulseDutyCycle: number;
  squareDutyCycle?: number;
  audioBandwidthHz: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
}): { samples: Float32Array; bandwidthHz: number; effectiveRiseFallSec: number } {
  const {
    waveform,
    n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    riseFallSec,
    pulseDutyCycle,
    squareDutyCycle = 0.5,
    audioBandwidthHz,
    customAudioSamples,
    customAudioSampleRateHz,
  } = options;

  const out = new Float32Array(n);
  const dt = 1 / sampleRateHz;
  const fm = Math.max(10, messageFreqHz);
  const T = 1 / fm;
  const duty = Math.min(0.85, Math.max(0.15, waveform === 'square' ? squareDutyCycle : pulseDutyCycle));
  // Clamp transition time so both rising & falling edges fit cleanly inside period/pulse
  const tr = Math.max(3 * dt, Math.min(riseFallSec, T * Math.min(duty, 1 - duty) * 0.45));

  if (waveform === 'sinusoid') {
    // Cosine convention matches Section 5 equations: m(t) = Am cos(2π fm t)
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      out[i] = messageAmpV * Math.cos(2 * Math.PI * fm * t);
    }
    return { samples: out, bandwidthHz: fm, effectiveRiseFallSec: 0 };
  }

  if (waveform === 'triangle') {
    // Symmetric triangle wave in [-Am, +Am] starting at +Am at t = 0
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const u = ((t * fm) % 1 + 1) % 1;
      const tri = u < 0.5 ? 1 - 4 * u : -3 + 4 * u;
      out[i] = messageAmpV * tri;
    }
    return { samples: out, bandwidthHz: fm * 5, effectiveRiseFallSec: 0 };
  }

  if (waveform === 'square') {
    // Bipolar square wave [-Am, +Am] with centered raised-cosine edges at t = 0 and t = duty * T.
    // At 50% duty, positive and negative lobes match identically (zero mean -> pure repeating triangle integral).
    const halfTr = 0.5 * tr;
    const fallCenter = duty * T;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const tMod = ((t % T) + T) % T;
      let val: number;
      if (tMod < halfTr) {
        val = -1 + 2 * smoothStep01((tMod + halfTr) / tr);
      } else if (tMod < fallCenter - halfTr) {
        val = 1;
      } else if (tMod < fallCenter + halfTr) {
        val = 1 - 2 * smoothStep01((tMod - (fallCenter - halfTr)) / tr);
      } else if (tMod < T - halfTr) {
        val = -1;
      } else {
        val = -1 + 2 * smoothStep01((tMod - (T - halfTr)) / tr);
      }
      out[i] = messageAmpV * val;
    }
    return {
      samples: out,
      bandwidthHz: Math.max(fm * 5, Math.min(sampleRateHz * 0.2, 0.5 / tr)),
      effectiveRiseFallSec: tr,
    };
  }

  if (waveform === 'rect-pulse') {
    // Isolated unipolar rectangular pulse centered inside the observation window [0.22*dur, 0.54*dur]
    const dur = n * dt;
    const tStart = dur * 0.22;
    const tEnd = dur * 0.54;
    const pulseTr = Math.max(3 * dt, Math.min(riseFallSec, (tEnd - tStart) * 0.25));
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      let val = 0;
      if (t >= tStart && t < tStart + pulseTr) {
        val = smoothStep01((t - tStart) / pulseTr);
      } else if (t >= tStart + pulseTr && t < tEnd - pulseTr) {
        val = 1;
      } else if (t >= tEnd - pulseTr && t <= tEnd) {
        val = 1 - smoothStep01((t - (tEnd - pulseTr)) / pulseTr);
      }
      out[i] = messageAmpV * val;
    }
    return {
      samples: out,
      bandwidthHz: Math.max(fm * 2, 1 / Math.max(1e-4, tEnd - tStart)),
      effectiveRiseFallSec: pulseTr,
    };
  }

  if (waveform === 'pulse-train') {
    // Unipolar periodic pulse train [0, +Am] with finite rise/fall transitions
    const onDur = duty * T;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const tMod = ((t % T) + T) % T;
      let val = 0;
      if (tMod < tr) {
        val = smoothStep01(tMod / tr);
      } else if (tMod < onDur - tr) {
        val = 1;
      } else if (tMod < onDur) {
        val = 1 - smoothStep01((tMod - (onDur - tr)) / tr);
      }
      out[i] = messageAmpV * val;
    }
    return {
      samples: out,
      bandwidthHz: Math.max(fm * 5, Math.min(sampleRateHz * 0.2, 0.5 / tr)),
      effectiveRiseFallSec: tr,
    };
  }

  if (waveform === 'sawtooth') {
    // Periodic sawtooth ramping smoothly from -Am to +Am over (T - tr), then smoothly resetting in tr
    const rampDur = Math.max(dt * 4, T - tr);
    const resetTr = T - rampDur;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const tMod = ((t % T) + T) % T;
      let val: number;
      if (tMod < rampDur) {
        val = -1 + (2 * tMod) / rampDur;
      } else {
        val = 1 - 2 * smoothStep01((tMod - rampDur) / Math.max(dt, resetTr));
      }
      out[i] = messageAmpV * val;
    }
    return {
      samples: out,
      bandwidthHz: Math.max(fm * 6, Math.min(sampleRateHz * 0.2, 0.5 / Math.max(dt, resetTr))),
      effectiveRiseFallSec: resetTr,
    };
  }

  if (waveform === 'multi-tone') {
    // 3-tone normalized sum of cosines
    const raw = new Float32Array(n);
    let peak = 1e-6;
    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const v =
        0.54 * Math.cos(2 * Math.PI * fm * t) +
        0.31 * Math.cos(2 * Math.PI * (1.75 * fm) * t) +
        0.21 * Math.cos(2 * Math.PI * (2.6 * fm) * t);
      raw[i] = v;
      if (Math.abs(v) > peak) peak = Math.abs(v);
    }
    for (let i = 0; i < n; i++) out[i] = (raw[i] / peak) * messageAmpV;
    return { samples: out, bandwidthHz: fm * 2.6, effectiveRiseFallSec: 0 };
  }

  // 'audio': uploaded audio file if provided, otherwise dynamically contoured harmonic speech/music signal
  if (customAudioSamples && customAudioSamples.length > 16) {
    const srcFs = Math.max(2000, customAudioSampleRateHz ?? 44100);
    const srcLen = customAudioSamples.length;
    const windowSec = n * dt;
    const srcWindowLen = Math.min(srcLen, Math.max(32, Math.round(windowSec * srcFs)));
    let bestStart = 0;
    if (srcLen > srcWindowLen) {
      let bestEnergy = -1;
      const hop = Math.max(1, Math.floor(srcWindowLen / 3));
      for (let start = 0; start + srcWindowLen <= srcLen; start += hop) {
        let energy = 0;
        const step = Math.max(1, Math.floor(srcWindowLen / 128));
        for (let k = 0; k < srcWindowLen; k += step) {
          const v = customAudioSamples[start + k];
          energy += v * v;
        }
        if (energy > bestEnergy) {
          bestEnergy = energy;
          bestStart = start;
        }
      }
    }
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const pos = bestStart + (i * srcFs) / sampleRateHz;
      const i0 = Math.min(srcLen - 1, Math.floor(pos));
      const i1 = Math.min(srcLen - 1, i0 + 1);
      const frac = Math.max(0, Math.min(1, pos - i0));
      const val = customAudioSamples[i0] * (1 - frac) + customAudioSamples[i1] * frac;
      out[i] = val;
      mean += val;
    }
    mean /= n;
    for (let i = 0; i < n; i++) out[i] -= mean;
    const targetW = Math.min(Math.max(150, audioBandwidthHz), sampleRateHz * 0.35);
    const filtered = applyFrequencyDomainFilter(out, sampleRateHz, (f) => {
      const af = Math.abs(f);
      if (af < 12) return { re: 0, im: 0 };
      return { re: 1 / Math.sqrt(1 + Math.pow(af / targetW, 8)), im: 0 };
    });
    let peak = 1e-6;
    for (let i = 0; i < n; i++) {
      if (Math.abs(filtered[i]) > peak) peak = Math.abs(filtered[i]);
    }
    for (let i = 0; i < n; i++) out[i] = (filtered[i] / peak) * messageAmpV;
    return { samples: out, bandwidthHz: targetW, effectiveRiseFallSec: 0 };
  }

  // Built-in speech/music-like harmonic audio signal modulated by a syllable envelope
  const rawAudio = new Float32Array(n);
  let audioPeak = 1e-6;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const syllableEnv = 0.65 + 0.35 * Math.cos(2 * Math.PI * (fm * 0.25) * t - 0.5);
    const v =
      syllableEnv *
      (0.55 * Math.cos(2 * Math.PI * fm * t) +
        0.28 * Math.cos(2 * Math.PI * (fm * 1.5) * t + 0.4) +
        0.18 * Math.cos(2 * Math.PI * (fm * 2.25) * t - 0.7) +
        0.10 * Math.cos(2 * Math.PI * (fm * 3.1) * t + 0.9));
    rawAudio[i] = v;
    if (Math.abs(v) > audioPeak) audioPeak = Math.abs(v);
  }
  for (let i = 0; i < n; i++) out[i] = (rawAudio[i] / audioPeak) * messageAmpV;
  return { samples: out, bandwidthHz: fm * 3.1, effectiveRiseFallSec: 0 };
}

function measureOccupiedBandwidth98Hz(
  freqHz: Float32Array,
  magV: Float32Array,
  carrierHz: number,
  searchHalfHz: number,
): number {
  if (freqHz.length < 2) return 0;
  const df = Math.max(1e-6, freqHz[1] - freqHz[0]);
  const centerIdx = Math.round(carrierHz / df);
  const maxBins = Math.min(
    Math.floor(searchHalfHz / df),
    freqHz.length - 1 - Math.max(0, centerIdx),
  );
  let totalPow = 0;
  for (let off = 0; off <= maxBins; off++) {
    if (off === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) totalPow += magV[centerIdx] ** 2;
    } else {
      const lo = centerIdx - off;
      const hi = centerIdx + off;
      if (lo >= 0 && lo < magV.length) totalPow += magV[lo] ** 2;
      if (hi >= 0 && hi < magV.length) totalPow += magV[hi] ** 2;
    }
  }
  if (totalPow <= 1e-18) return 0;
  const target = totalPow * 0.98;
  let cum = 0;
  for (let off = 0; off <= maxBins; off++) {
    if (off === 0) {
      if (centerIdx >= 0 && centerIdx < magV.length) cum += magV[centerIdx] ** 2;
    } else {
      const lo = centerIdx - off;
      const hi = centerIdx + off;
      if (lo >= 0 && lo < magV.length) cum += magV[lo] ** 2;
      if (hi >= 0 && hi < magV.length) cum += magV[hi] ** 2;
    }
    if (cum >= target) return Math.max(df * 2, 2 * off * df);
  }
  return 2 * maxBins * df;
}

function extractRisingZeroCrossingsSec(
  samples: Float32Array,
  dtSec: number,
): number[] {
  const crossings: number[] = [];
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];
    if (prev <= 0 && curr > 0) {
      const denom = curr - prev;
      const frac = denom > 1e-12 ? -prev / denom : 0.5;
      crossings.push((i - 1 + frac) * dtSec);
    }
  }
  return crossings;
}

function measureEnvelopeRipplePct(samples: Float32Array, idealAmpV: number): number {
  const n = samples.length;
  const hilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(samples, hilb, wRe, wIm);
  const trim = Math.floor(n * 0.1);
  let maxErr = 0;
  for (let i = trim; i < n - trim; i++) {
    const env = Math.hypot(samples[i], hilb[i]);
    const rel = Math.abs(env - idealAmpV) / Math.max(1e-6, idealAmpV);
    if (rel > maxErr) maxErr = rel;
  }
  return maxErr * 100;
}

export function evaluateAngleIntroLab(params: AngleIntroParams): AngleIntroResult {
  const {
    waveform,
    messageFreqHz,
    messageAmpV,
    carrierHz,
    carrierAmpV,
    initialPhaseDeg,
    kfHzPerV,
    kpRadPerV,
    amDepthMu,
    riseFallMs,
    pulseDutyCycle,
    audioBandwidthHz,
    customAudioSamples,
    customAudioSampleRateHz,
  } = params;

  const n = 8192;
  const safeRiseSec = Math.max(0.00015, riseFallMs / 1000);
  const estFmDev = Math.abs(kfHzPerV * messageAmpV);
  const estSlopeMax =
    waveform === 'sinusoid'
      ? 2 * Math.PI * messageFreqHz * messageAmpV
      : waveform === 'triangle'
      ? 4 * messageFreqHz * messageAmpV
      : (Math.PI * messageAmpV) / safeRiseSec;
  const estPmDev = (Math.abs(kpRadPerV) / (2 * Math.PI)) * estSlopeMax;
  const highestNeededHz = carrierHz + Math.max(estFmDev, estPmDev) * 1.35 + messageFreqHz * 4;
  // Cap sample rate cleanly at 131072 Hz (at N=8192 this provides 62.5 ms window with 29+ samples per carrier cycle @ 4.5 kHz)
  const sampleRateHz = Math.min(131072, planSampleRateHz(highestNeededHz, 12, 65536));
  const dtSec = 1 / sampleRateHz;
  const durationSec = n * dtSec;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dtSec;

  const { samples: messageSamples, bandwidthHz: messageBwHz, effectiveRiseFallSec } =
    buildMessageWaveform({
      waveform,
      n,
      sampleRateHz,
      messageFreqHz,
      messageAmpV,
      riseFallSec: safeRiseSec,
      pulseDutyCycle,
      audioBandwidthHz,
      customAudioSamples,
      customAudioSampleRateHz,
    });

  // Compute dm/dt via centered second-order finite differences (smooth and finite everywhere)
  const dmDtSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      dmDtSamples[i] = (messageSamples[1] - messageSamples[0]) / dtSec;
    } else if (i === n - 1) {
      dmDtSamples[i] = (messageSamples[n - 1] - messageSamples[n - 2]) / dtSec;
    } else {
      dmDtSamples[i] = (messageSamples[i + 1] - messageSamples[i - 1]) / (2 * dtSec);
    }
  }

  // Cumulative trapezoidal integral from t0 = 0
  const integralSamples = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    integralSamples[i] = integralSamples[i - 1] + 0.5 * (messageSamples[i - 1] + messageSamples[i]) * dtSec;
  }

  // Measure actual message peak & DC mean over window
  let msgMean = 0;
  let msgPeak = 0;
  for (let i = 0; i < n; i++) {
    msgMean += messageSamples[i];
    const absM = Math.abs(messageSamples[i]);
    if (absM > msgPeak) msgPeak = absM;
  }
  msgMean /= n;
  const safeMsgPeak = Math.max(1e-6, msgPeak);

  const theta0Rad = (initialPhaseDeg * Math.PI) / 180;
  const safeMu = Math.min(0.95, Math.max(0.05, amDepthMu));

  const unmodulatedCarrier = new Float32Array(n);
  const amCarrier = new Float32Array(n);
  const fmCarrier = new Float32Array(n);
  const pmCarrier = new Float32Array(n);

  const constEnvUpper = new Float32Array(n);
  const constEnvLower = new Float32Array(n);
  const amEnvUpper = new Float32Array(n);
  const amEnvLower = new Float32Array(n);

  const unmodPsiRad = new Float32Array(n);
  const fmPsiRad = new Float32Array(n);
  const pmPsiRad = new Float32Array(n);
  const fmPhiRad = new Float32Array(n);
  const pmPhiRad = new Float32Array(n);

  const fmInstFreqHz = new Float32Array(n);
  const pmInstFreqHz = new Float32Array(n);
  const fmFreqDevHz = new Float32Array(n);
  const pmFreqDevHz = new Float32Array(n);

  const pmOfIntCarrier = new Float32Array(n);
  const fmOfDerivCarrier = new Float32Array(n);
  let intDmDt = 0;

  let fmPeakFreqDevHz = 0;
  let fmMaxPosFreqDevHz = -Infinity;
  let fmMaxNegFreqDevHz = Infinity;
  let fmPeakPhaseDevRad = 0;
  let fmMeasuredPeakV = 0;

  let pmPeakFreqDevHz = 0;
  let pmMaxPosFreqDevHz = -Infinity;
  let pmMaxNegFreqDevHz = Infinity;
  let pmPeakPhaseDevRad = 0;
  let pmMeasuredPeakV = 0;

  let amPeakEnvelopeV = 0;
  let amMinEnvelopeV = Infinity;

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const m = messageSamples[i];
    const slope = dmDtSamples[i];
    const intM = integralSamples[i];

    const basePsi = 2 * Math.PI * carrierHz * t + theta0Rad;
    unmodPsiRad[i] = basePsi;
    unmodulatedCarrier[i] = carrierAmpV * Math.cos(basePsi);

    // FM quantities
    const phiFm = 2 * Math.PI * kfHzPerV * intM || 0;
    const psiFm = basePsi + phiFm;
    const fdFm = kfHzPerV * m || 0;
    fmPhiRad[i] = phiFm;
    fmPsiRad[i] = psiFm;
    fmFreqDevHz[i] = fdFm;
    fmInstFreqHz[i] = carrierHz + fdFm;
    fmCarrier[i] = carrierAmpV * Math.cos(psiFm);

    // Exact mathematical equivalence: PM of integral of m with kp_eq = 2*pi*kf
    pmOfIntCarrier[i] = carrierAmpV * Math.cos(basePsi + (2 * Math.PI * kfHzPerV) * intM);

    // PM quantities
    const phiPm = kpRadPerV * m || 0;
    const psiPm = basePsi + phiPm;
    const fdPm = (kpRadPerV / (2 * Math.PI)) * slope || 0;
    pmPhiRad[i] = phiPm;
    pmPsiRad[i] = psiPm;
    pmFreqDevHz[i] = fdPm;
    pmInstFreqHz[i] = carrierHz + fdPm;
    pmCarrier[i] = carrierAmpV * Math.cos(psiPm);

    // Exact mathematical equivalence: FM of dm/dt with kf_eq = kp/(2*pi) + initial offset kp*m(0)
    if (i > 0) {
      intDmDt += 0.5 * (dmDtSamples[i - 1] + slope) * dtSec;
    }
    const phiPmFromFm = 2 * Math.PI * (kpRadPerV / (2 * Math.PI)) * intDmDt + kpRadPerV * messageSamples[0];
    fmOfDerivCarrier[i] = carrierAmpV * Math.cos(basePsi + phiPmFromFm);

    // Envelopes & AM reference
    constEnvUpper[i] = carrierAmpV;
    constEnvLower[i] = -carrierAmpV;
    const mNorm = m / safeMsgPeak;
    const amEnv = carrierAmpV * (1 + safeMu * mNorm);
    amEnvUpper[i] = amEnv;
    amEnvLower[i] = -amEnv;
    amCarrier[i] = amEnv * Math.cos(basePsi);

    // Track extrema
    if (Math.abs(fdFm) > fmPeakFreqDevHz) fmPeakFreqDevHz = Math.abs(fdFm);
    if (fdFm > fmMaxPosFreqDevHz) fmMaxPosFreqDevHz = fdFm;
    if (fdFm < fmMaxNegFreqDevHz) fmMaxNegFreqDevHz = fdFm;
    if (Math.abs(phiFm) > fmPeakPhaseDevRad) fmPeakPhaseDevRad = Math.abs(phiFm);
    if (Math.abs(fmCarrier[i]) > fmMeasuredPeakV) fmMeasuredPeakV = Math.abs(fmCarrier[i]);

    if (Math.abs(fdPm) > pmPeakFreqDevHz) pmPeakFreqDevHz = Math.abs(fdPm);
    if (fdPm > pmMaxPosFreqDevHz) pmMaxPosFreqDevHz = fdPm;
    if (fdPm < pmMaxNegFreqDevHz) pmMaxNegFreqDevHz = fdPm;
    if (Math.abs(phiPm) > pmPeakPhaseDevRad) pmPeakPhaseDevRad = Math.abs(phiPm);
    if (Math.abs(pmCarrier[i]) > pmMeasuredPeakV) pmMeasuredPeakV = Math.abs(pmCarrier[i]);

    if (amEnv > amPeakEnvelopeV) amPeakEnvelopeV = amEnv;
    if (amEnv < amMinEnvelopeV) amMinEnvelopeV = amEnv;
  }

  let eqErrSq = 0;
  let eqDerivErrSq = 0;
  for (let i = 0; i < n; i++) {
    const d = fmCarrier[i] - pmOfIntCarrier[i];
    eqErrSq += d * d;
    const d2 = pmCarrier[i] - fmOfDerivCarrier[i];
    eqDerivErrSq += d2 * d2;
  }
  const fmEqPmIntegralErrPct =
    (Math.sqrt(eqErrSq / n) / Math.max(1e-6, carrierAmpV)) * 100;
  const pmEqFmDerivErrPct =
    (Math.sqrt(eqDerivErrSq / n) / Math.max(1e-6, carrierAmpV)) * 100;

  // Spectra computed from actual simulated signals via single Radix-2 FFT helper
  const halfBins = n >> 1;
  const specFreqHz = new Float32Array(halfBins);
  const specUnmodMagV = new Float32Array(halfBins);
  const specAmMagV = new Float32Array(halfBins);
  const specFmMagV = new Float32Array(halfBins);
  const specPmMagV = new Float32Array(halfBins);
  const dummyDb = new Float32Array(halfBins);
  const workRe = new Float32Array(n);
  const workIm = new Float32Array(n);

  computeOneSidedSpectrum(unmodulatedCarrier, sampleRateHz, specFreqHz, specUnmodMagV, dummyDb, workRe, workIm);
  computeOneSidedSpectrum(amCarrier, sampleRateHz, specFreqHz, specAmMagV, dummyDb, workRe, workIm);
  computeOneSidedSpectrum(fmCarrier, sampleRateHz, specFreqHz, specFmMagV, dummyDb, workRe, workIm);
  computeOneSidedSpectrum(pmCarrier, sampleRateHz, specFreqHz, specPmMagV, dummyDb, workRe, workIm);

  const bwSearchHalf = Math.min(sampleRateHz * 0.45, Math.max(messageBwHz * 8, Math.max(fmPeakFreqDevHz, pmPeakFreqDevHz) * 2.5, 2500));
  const unmodBwHz = measureOccupiedBandwidth98Hz(specFreqHz, specUnmodMagV, carrierHz, bwSearchHalf);
  const amBwHz = measureOccupiedBandwidth98Hz(specFreqHz, specAmMagV, carrierHz, bwSearchHalf);
  const fmBwHz = measureOccupiedBandwidth98Hz(specFreqHz, specFmMagV, carrierHz, bwSearchHalf);
  const pmBwHz = measureOccupiedBandwidth98Hz(specFreqHz, specPmMagV, carrierHz, bwSearchHalf);

  const fmEnvelopeRipplePct = measureEnvelopeRipplePct(fmCarrier, carrierAmpV);
  const pmEnvelopeRipplePct = measureEnvelopeRipplePct(pmCarrier, carrierAmpV);

  const refZeroCrossingsSec = extractRisingZeroCrossingsSec(unmodulatedCarrier, dtSec);
  const fmZeroCrossingsSec = extractRisingZeroCrossingsSec(fmCarrier, dtSec);
  const pmZeroCrossingsSec = extractRisingZeroCrossingsSec(pmCarrier, dtSec);

  const isSingleTone = waveform === 'sinusoid';
  const fmBetaSingleTone = isSingleTone ? (kfHzPerV * messageAmpV) / Math.max(1e-6, messageFreqHz) : null;
  const pmBetaSingleTone = isSingleTone ? kpRadPerV * messageAmpV : null;

  return {
    sampleRateHz,
    sampleCount: n,
    dtSec,
    durationSec,
    effectiveRiseFallMs: effectiveRiseFallSec * 1000,
    timeAxisSec,
    messageSamples,
    dmDtSamples,
    integralSamples,
    unmodulatedCarrier,
    amCarrier,
    fmCarrier,
    pmCarrier,
    fmFromPmCarrier: pmOfIntCarrier,
    pmFromFmCarrier: fmOfDerivCarrier,
    constEnvUpper,
    constEnvLower,
    amEnvUpper,
    amEnvLower,
    unmodPsiRad,
    fmPsiRad,
    pmPsiRad,
    fmPhiRad,
    pmPhiRad,
    fmInstFreqHz,
    pmInstFreqHz,
    fmFreqDevHz,
    pmFreqDevHz,
    specFreqHz,
    specUnmodMagV,
    specAmMagV,
    specFmMagV,
    specPmMagV,
    refZeroCrossingsSec,
    fmZeroCrossingsSec,
    pmZeroCrossingsSec,
    metrics: {
      isSingleTone,
      hasDcComponent: Math.abs(msgMean) > safeMsgPeak * 0.05,
      messageDcV: msgMean,
      messagePeakV: msgPeak,
      messageBwHz,
      fmPeakFreqDevHz,
      fmMaxPosFreqDevHz,
      fmMaxNegFreqDevHz,
      fmPeakPhaseDevRad,
      fmBetaSingleTone,
      fmIdealEnvelopeV: carrierAmpV,
      fmMeasuredPeakV,
      fmEnvelopeRipplePct,
      pmPeakFreqDevHz,
      pmMaxPosFreqDevHz,
      pmMaxNegFreqDevHz,
      pmPeakPhaseDevRad,
      pmBetaSingleTone,
      pmIdealEnvelopeV: carrierAmpV,
      pmMeasuredPeakV,
      pmEnvelopeRipplePct,
      amPeakEnvelopeV,
      amMinEnvelopeV,
      fmEqPmIntegralErrPct,
      pmEqFmDerivErrPct,
      unmodBwHz,
      amBwHz,
      fmBwHz,
      pmBwHz,
    },
  };
}

export type FmPmDemoMode = 'fm-from-pm' | 'pm-from-fm';

export interface FmPmEquivDemoParams {
  mode: FmPmDemoMode;
  waveform: IntroWaveformKind;
  messageFreqHz: number;
  messageAmpV: number;
  dutyCycle: number;
  riseFallMs: number;
  carrierHz: number;
  carrierAmpV: number;
  initialPhaseDeg: number;
  kfHzPerV: number;
  kpRadPerV: number;
  audioBandwidthHz?: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
}

export interface FmPmEquivDemoResult {
  mode: FmPmDemoMode;
  sampleRateHz: number;
  sampleCount: number;
  dtSec: number;
  durationSec: number;
  effectiveRiseFallMs: number;
  timeAxisSec: Float32Array;
  messageSamples: Float32Array;
  transformedSamples: Float32Array; // integral ∫m(τ)dτ [V·s] for fm-from-pm, derivative dm/dt [V/s] for pm-from-fm
  equivPhiRad: Float32Array;
  directPhiRad: Float32Array;
  equivCarrier: Float32Array;
  directCarrier: Float32Array;
  initialPhaseOffsetRad: number;
  messageDcV: number;
  messagePeakV: number;
  hasDcDrift: boolean;
  rfOverlapRmsErrPct: number;
  maxPhaseErrRad: number;
}

export function evaluateFmPmEquivDemo(params: FmPmEquivDemoParams): FmPmEquivDemoResult {
  const {
    mode,
    waveform,
    messageFreqHz,
    messageAmpV,
    dutyCycle,
    riseFallMs,
    carrierHz,
    carrierAmpV,
    initialPhaseDeg,
    kfHzPerV,
    kpRadPerV,
    audioBandwidthHz = 900,
    customAudioSamples = null,
    customAudioSampleRateHz,
  } = params;

  const n = 8192;
  const safeRiseSec = Math.max(0.00012, riseFallMs / 1000);
  const estFmDev = Math.abs(kfHzPerV * messageAmpV);
  const estSlopeMax =
    waveform === 'sinusoid'
      ? 2 * Math.PI * messageFreqHz * messageAmpV
      : waveform === 'triangle'
      ? 4 * messageFreqHz * messageAmpV
      : (Math.PI * messageAmpV) / safeRiseSec;
  const estPmDev = (Math.abs(kpRadPerV) / (2 * Math.PI)) * estSlopeMax;
  const highestNeededHz = carrierHz + Math.max(estFmDev, estPmDev) * 1.35 + messageFreqHz * 4;
  const sampleRateHz = Math.min(131072, planSampleRateHz(highestNeededHz, 12, 65536));
  const dtSec = 1 / sampleRateHz;
  const durationSec = n * dtSec;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dtSec;

  const { samples: messageSamples, effectiveRiseFallSec } = buildMessageWaveform({
    waveform,
    n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    riseFallSec: safeRiseSec,
    pulseDutyCycle: dutyCycle,
    squareDutyCycle: dutyCycle,
    audioBandwidthHz,
    customAudioSamples,
    customAudioSampleRateHz,
  });

  // Measure mean DC & peak amplitude of actual synthesized message (no DC removal!)
  let msgSum = 0;
  let messagePeakV = 0;
  for (let i = 0; i < n; i++) {
    msgSum += messageSamples[i];
    const a = Math.abs(messageSamples[i]);
    if (a > messagePeakV) messagePeakV = a;
  }
  const messageDcV = msgSum / n;
  const hasDcDrift = Math.abs(messageDcV) > Math.max(1e-6, messagePeakV) * 0.03;

  const transformedSamples = new Float32Array(n);
  const equivPhiRad = new Float32Array(n);
  const directPhiRad = new Float32Array(n);
  const equivCarrier = new Float32Array(n);
  const directCarrier = new Float32Array(n);

  const theta0Rad = (initialPhaseDeg * Math.PI) / 180;
  const initialPhaseOffsetRad = mode === 'pm-from-fm' ? kpRadPerV * (messageSamples[0] ?? 0) : 0;

  if (mode === 'fm-from-pm') {
    // 1. Integrator: cumulative trapezoidal integral ∫_{0}^{t} m(τ) dτ (preserves DC drift)
    for (let i = 1; i < n; i++) {
      transformedSamples[i] =
        transformedSamples[i - 1] + 0.5 * (messageSamples[i - 1] + messageSamples[i]) * dtSec;
    }
    const kpEq = 2 * Math.PI * kfHzPerV;
    for (let i = 0; i < n; i++) {
      const basePsi = 2 * Math.PI * carrierHz * timeAxisSec[i] + theta0Rad;
      const phiEq = kpEq * transformedSamples[i];
      const phiDirect = 2 * Math.PI * kfHzPerV * transformedSamples[i];
      equivPhiRad[i] = phiEq;
      directPhiRad[i] = phiDirect;
      equivCarrier[i] = carrierAmpV * Math.cos(basePsi + phiEq);
      directCarrier[i] = carrierAmpV * Math.cos(basePsi + phiDirect);
    }
  } else {
    // 2. Differentiator: centered second-order finite differences dm(t)/dt (smooth & finite everywhere)
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        transformedSamples[i] = (messageSamples[1] - messageSamples[0]) / dtSec;
      } else if (i === n - 1) {
        transformedSamples[i] = (messageSamples[n - 1] - messageSamples[n - 2]) / dtSec;
      } else {
        transformedSamples[i] = (messageSamples[i + 1] - messageSamples[i - 1]) / (2 * dtSec);
      }
    }
    const kfEq = kpRadPerV / (2 * Math.PI);
    let intDmDt = 0;
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        intDmDt += 0.5 * (transformedSamples[i - 1] + transformedSamples[i]) * dtSec;
      }
      const basePsi = 2 * Math.PI * carrierHz * timeAxisSec[i] + theta0Rad;
      const phiEq = 2 * Math.PI * kfEq * intDmDt + initialPhaseOffsetRad;
      const phiDirect = kpRadPerV * messageSamples[i];
      equivPhiRad[i] = phiEq;
      directPhiRad[i] = phiDirect;
      equivCarrier[i] = carrierAmpV * Math.cos(basePsi + phiEq);
      directCarrier[i] = carrierAmpV * Math.cos(basePsi + phiDirect);
    }
  }

  let errSq = 0;
  let maxPhaseErrRad = 0;
  for (let i = 0; i < n; i++) {
    const d = equivCarrier[i] - directCarrier[i];
    errSq += d * d;
    const pErr = Math.abs(equivPhiRad[i] - directPhiRad[i]);
    if (pErr > maxPhaseErrRad) maxPhaseErrRad = pErr;
  }
  const rfOverlapRmsErrPct = (Math.sqrt(errSq / n) / Math.max(1e-6, carrierAmpV)) * 100;

  return {
    mode,
    sampleRateHz,
    sampleCount: n,
    dtSec,
    durationSec,
    effectiveRiseFallMs: effectiveRiseFallSec * 1000,
    timeAxisSec,
    messageSamples,
    transformedSamples,
    equivPhiRad,
    directPhiRad,
    equivCarrier,
    directCarrier,
    initialPhaseOffsetRad,
    messageDcV,
    messagePeakV,
    hasDcDrift,
    rfOverlapRmsErrPct,
    maxPhaseErrRad,
  };
}


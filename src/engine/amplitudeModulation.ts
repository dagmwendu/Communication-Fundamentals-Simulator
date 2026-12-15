import {
  computeHilbertTransform,
  computeOneSidedSpectrum,
  fftRadix2,
  fillGaussianNoise,
  planSampleRateHz,
  synthesizeSource,
} from './dsp';
import {
  applyFrequencyDomainFilter,
  computeSamplePowerW,
} from './fundamentals';
import type { SignalRole } from '../constants/palette';
import type { SignalWaveform } from './types';

export const SPEED_OF_LIGHT_MPS = 2.99792458e8;

export type AmSourceKind = SignalWaveform | 'audio-chord' | 'audio-file';

export interface StageChainEntry {
  id: string;
  label: string;
  subtitle: string;
  role: SignalRole;
  timeAxisSec: Float32Array;
  timeSamples: Float32Array;
  envelopeUpper?: Float32Array;
  envelopeLower?: Float32Array;
  freqHz: Float32Array;
  magV: Float32Array;
  rmsV: number;
  powerW: number;
  explanation?: string;
  formulaTex?: string;
  keyInsight?: string;
}

export function buildSourceSamples(options: {
  sourceKind: AmSourceKind;
  sampleCount: number;
  sampleRateHz: number;
  messageFreqHz: number;
  messageAmpV: number;
  dutyCycle?: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz?: number;
  cosineSinusoid?: boolean;
  includeVideoPedestal?: boolean;
}): { samples: Float32Array; bandwidthHz: number } {
  const {
    sourceKind,
    sampleCount,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    dutyCycle = 0.35,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz,
    cosineSinusoid = false,
    includeVideoPedestal = false,
  } = options;

  const out = new Float32Array(sampleCount);
  const dt = 1 / sampleRateHz;

  if (sourceKind === 'audio-file' && customAudioSamples && customAudioSamples.length > 0) {
    // Respect uploaded audio sample rate, extract an active real-time window, resample cleanly,
    // remove DC, bandlimit to target W to prevent aliasing, and normalize peak to messageAmpV.
    const srcFs = Math.max(2000, customAudioSampleRateHz ?? 44100);
    const srcLen = customAudioSamples.length;
    const windowSec = sampleCount / sampleRateHz;
    const srcWindowLen = Math.min(srcLen, Math.max(32, Math.round(windowSec * srcFs)));

    // Find the most active slice so leading silence does not produce a flat waveform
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

    // Resample slice via linear interpolation at true sample-rate ratio
    let mean = 0;
    for (let i = 0; i < sampleCount; i++) {
      const pos = bestStart + (i * srcFs) / sampleRateHz;
      const idx0 = Math.min(srcLen - 1, Math.floor(pos));
      const idx1 = Math.min(srcLen - 1, idx0 + 1);
      const frac = Math.max(0, Math.min(1, pos - idx0));
      const val = customAudioSamples[idx0] * (1 - frac) + customAudioSamples[idx1] * frac;
      out[i] = val;
      mean += val;
    }
    mean /= Math.max(1, sampleCount);
    for (let i = 0; i < sampleCount; i++) out[i] -= mean;

    const targetW = Math.min(
      Math.max(150, audioBandwidthHz ?? 1000),
      sampleRateHz * 0.4,
    );
    const filtered = applyFrequencyDomainFilter(out, sampleRateHz, (f) => {
      const af = Math.abs(f);
      if (af < 15) return { re: 0, im: 0 };
      const lp = 1 / Math.sqrt(1 + Math.pow(af / targetW, 8));
      return { re: lp, im: 0 };
    });

    let peak = 1e-6;
    for (let i = 0; i < sampleCount; i++) {
      const a = Math.abs(filtered[i]);
      if (a > peak) peak = a;
    }
    for (let i = 0; i < sampleCount; i++) {
      out[i] = (filtered[i] / peak) * messageAmpV;
    }
    return { samples: out, bandwidthHz: targetW };
  }

  if (includeVideoPedestal) {
    // Video-like composite line signal: DC pedestal + sync pulse + luminance ramp + tone detail
    for (let i = 0; i < sampleCount; i++) {
      const t = i * dt;
      const cyc = ((t * messageFreqHz) % 1 + 1) % 1;
      let val = 0;
      if (cyc < 0.12) {
        val = -0.35; // sync tip
      } else if (cyc < 0.22) {
        val = 0.0; // blanking porch
      } else if (cyc < 0.58) {
        val = 0.45 + 0.35 * Math.sin(2 * Math.PI * messageFreqHz * 2 * t); // luminance + detail
      } else if (cyc < 0.85) {
        val = 0.75; // white bar
      } else {
        val = 0.15;
      }
      out[i] = val * messageAmpV;
    }
    return { samples: out, bandwidthHz: messageFreqHz * 4 };
  }

  if (sourceKind === 'audio-chord') {
    for (let i = 0; i < sampleCount; i++) {
      const t = i * dt;
      out[i] =
        messageAmpV *
        (0.55 * Math.cos(2 * Math.PI * messageFreqHz * t) +
          0.3 * Math.cos(2 * Math.PI * (messageFreqHz * 1.5) * t) +
          0.15 * Math.cos(2 * Math.PI * (messageFreqHz * 2.2) * t));
    }
    return { samples: out, bandwidthHz: messageFreqHz * 2.2 };
  }

  if (sourceKind === 'sinusoid' && cosineSinusoid) {
    const omega = 2 * Math.PI * messageFreqHz;
    for (let i = 0; i < sampleCount; i++) {
      out[i] = messageAmpV * Math.cos(omega * (i * dt));
    }
    return { samples: out, bandwidthHz: messageFreqHz };
  }

  const waveform: SignalWaveform =
    sourceKind === 'audio-file' ? 'sum-of-tones' : sourceKind;
  synthesizeSource(
    out,
    sampleRateHz,
    {
      waveform,
      frequencyHz: messageFreqHz,
      amplitudeV: messageAmpV,
      dcOffsetV: 0,
      dutyCycle,
      symmetry: 0.5,
      tones: [
        { frequencyHz: messageFreqHz, amplitudeV: messageAmpV * 0.7, phaseDeg: 0 },
        { frequencyHz: messageFreqHz * 2, amplitudeV: messageAmpV * 0.3, phaseDeg: 0 },
      ],
    },
    0,
  );

  // Triangle harmonics decay as 1/n^2 (~98.7% energy inside 3*fm); pulse decays as 1/n (needs ~5*fm)
  const bwMult =
    waveform === 'pulse'
      ? 5
      : waveform === 'triangle'
      ? 3
      : waveform === 'sum-of-tones'
      ? 2
      : 1;
  return { samples: out, bandwidthHz: messageFreqHz * bwMult };
}

export function computeStageSpectrum(
  samples: Float32Array,
  sampleRateHz: number,
): { freqHz: Float32Array; magV: Float32Array } {
  const n = samples.length;
  const bins = n >> 1;
  const freqHz = new Float32Array(bins);
  const magV = new Float32Array(bins);
  const dbScratch = new Float32Array(bins);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeOneSidedSpectrum(samples, sampleRateHz, freqHz, magV, dbScratch, wRe, wIm);
  return { freqHz, magV };
}

function makeStage(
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

// ---------- 1. Why Modulate ----------

export function computeQuarterWaveAntennaMeters(freqHz: number): number {
  return SPEED_OF_LIGHT_MPS / (4 * Math.max(1, freqHz));
}

export function evaluateWhyModulate(options: {
  messageFreqHz: number;
  carrierHz: number;
  tuneCenterHz: number;
  tuneBandwidthHz: number;
}): {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  basebandSamples: Float32Array;
  translatedSamples: Float32Array;
  fdmSamples: Float32Array;
  tunedOutSamples: Float32Array;
  freqHz: Float32Array;
  basebandMagV: Float32Array;
  translatedMagV: Float32Array;
  fdmMagV: Float32Array;
  hasLowCarrierOverlap: boolean;
  carrierCentersHz: number[];
  antennaLengthM: number;
} {
  const { messageFreqHz, carrierHz, tuneCenterHz, tuneBandwidthHz } = options;
  const n = 2048;
  const sampleRateHz = 32768;
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  const basebandSamples = new Float32Array(n);
  const translatedSamples = new Float32Array(n);
  const fdmSamples = new Float32Array(n);

  // Use a rich 3-tone baseband message up to W = messageFreqHz * 2
  const wMaxHz = messageFreqHz * 2;
  const c1 = 2200;
  const c2 = 5200;
  const c3 = 8200;

  for (let i = 0; i < n; i++) {
    const t = i * dt;
    timeAxisSec[i] = t;

    const msg =
      0.6 * Math.cos(2 * Math.PI * messageFreqHz * t) +
      0.4 * Math.cos(2 * Math.PI * (messageFreqHz * 1.8) * t);
    basebandSamples[i] = msg;
    translatedSamples[i] = msg * Math.cos(2 * Math.PI * carrierHz * t);

    // 3 multiplexed channels at 2.2 kHz, 5.2 kHz, 8.2 kHz
    const m1 = 0.8 * Math.cos(2 * Math.PI * 300 * t);
    const m2 = 0.7 * Math.cos(2 * Math.PI * 450 * t) + 0.35 * Math.cos(2 * Math.PI * 750 * t);
    const m3 = 0.9 * (Math.cos(2 * Math.PI * 250 * t) + 0.4 * Math.cos(2 * Math.PI * 600 * t));
    fdmSamples[i] =
      m1 * Math.cos(2 * Math.PI * c1 * t) +
      m2 * Math.cos(2 * Math.PI * c2 * t) +
      m3 * Math.cos(2 * Math.PI * c3 * t);
  }

  // Tunable bandpass receiver window over FDM spectrum
  const tunedOutSamples = applyFrequencyDomainFilter(fdmSamples, sampleRateHz, (f) => {
    const dist = Math.abs(Math.abs(f) - tuneCenterHz) / Math.max(100, tuneBandwidthHz / 2);
    const mag = 1 / Math.sqrt(1 + Math.pow(dist, 8));
    return { re: mag, im: 0 };
  });

  const sBase = computeStageSpectrum(basebandSamples, sampleRateHz);
  const sTrans = computeStageSpectrum(translatedSamples, sampleRateHz);
  const sFdm = computeStageSpectrum(fdmSamples, sampleRateHz);

  return {
    sampleRateHz,
    timeAxisSec,
    basebandSamples,
    translatedSamples,
    fdmSamples,
    tunedOutSamples,
    freqHz: sBase.freqHz,
    basebandMagV: sBase.magV,
    translatedMagV: sTrans.magV,
    fdmMagV: sFdm.magV,
    hasLowCarrierOverlap: carrierHz <= wMaxHz * 1.05,
    carrierCentersHz: [c1, c2, c3],
    antennaLengthM: computeQuarterWaveAntennaMeters(carrierHz),
  };
}

// ---------- 2. Conventional AM ----------

export type ConventionalAmModulatorMethod = 'square-law' | 'switching' | 'direct';

export interface ConventionalAmResult {
  sampleRateHz: number;
  stages: StageChainEntry[];
  modulatorMethod: ConventionalAmModulatorMethod;
  messageSamples: Float32Array;
  carrierSamples: Float32Array;
  summerSamples: Float32Array;
  nonlinearRawSamples: Float32Array;
  switchingPulseSamples: Float32Array;
  modulatedSamples: Float32Array;
  rxRfSamples: Float32Array;
  recoveredSamples: Float32Array;
  envelopeUpper: Float32Array;
  envelopeLower: Float32Array;
  nonlinearSpecFreqHz: Float32Array;
  nonlinearSpecMagV: Float32Array;
  nlTransferVi: number[];
  nlTransferVo: number[];
  trapezoidX: Float32Array;
  trapezoidY: Float32Array;
  effectiveCarrierAmp: number;
  effectiveKa: number;
  effectiveMu: number;
  measuredMu: number;
  trapezoidEnvelopeMu: number;
  hasSpectralOverlap: boolean;
  messageBwHz: number;
  measuredMsgBw99Hz: number;
  bpfCenterHz: number;
  bpfBandwidthHz: number;
  loadResistanceOhm: number;
  totalTxPowerW: number;
  formulaTxPowerW: number;
  carrierPowerW: number;
  sidebandPowerW: number;
  usbPowerW: number;
  lsbPowerW: number;
  efficiencyPct: number;
  formulaEfficiencyPct: number;
  transmissionBwHz: number;
  channelSnrDb: number;
  formulaChannelSnrDb: number;
  preCnrDb: number;
  outputSnrDb: number;
  formulaOutputSnrDb: number;
  outputSinadDb: number;
  detectorGainRatio: number;
  rcPeriodMinMs: number;
  rcMinMs: number;
  rcMaxMs: number;
  rcRecommendedMs: number;
  rcStatus: 'too-fast' | 'optimal' | 'diagonal-clipping';
  detectorDiagnostic: 'optimal' | 'too-fast' | 'diagonal-clipping' | 'over-modulated';
  rcCurveMu: number[];
  rcCurveMaxMs: number[];
  rcCurveLowerMs: number[];
  isCubicActive: boolean;
  cubicCarrierShiftV: number;
  cubicImd2fmAmpV: number;
  cubicThirdHarmonicAmpV: number;
  switchingDutyCycle: number;
  switchingFourierCoeffs: { a0: number; a1: number; a2: number; a3: number; a5: number };
  // Real intermediate circuit-node signals & filter responses for schematic/inspector views
  txBpfMagResponse: Float32Array;
  rxBpfMagResponse: Float32Array;
  rxBpfHalfBwHz: number;
  rectifiedSamples: Float32Array;
  rcOutSamples: Float32Array;
  dcBlockedSamples: Float32Array;
  coherentMixedSamples: Float32Array;
  coherentRecoveredSamples: Float32Array;
  coherentSinadDb: number;
  coherentGainRatio: number;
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

export function evaluateConventionalAmChain(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  modulationIndex: number;
  attenuationDb: number;
  noiseRmsV: number;
  rcTimeMs: number;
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
}): ConventionalAmResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    modulationIndex,
    attenuationDb,
    noiseRmsV,
    rcTimeMs,
    modulatorMethod = 'direct',
    a1Coeff = 1.0,
    a2Coeff = 0.32,
    a3Coeff = 0.0,
    diodeThresholdV = 0.0,
    bpfWidthScale = 1.3,
    loadResistanceOhm = 1.0,
    seed = 101,
    customAudioSamples = null,
    customAudioSampleRateHz,
    audioBandwidthHz = 900,
  } = options;

  const isNonlinear = modulatorMethod !== 'direct';
  const isCubicActive = modulatorMethod === 'square-law' && Math.abs(a3Coeff) >= 1e-6;
  const n = isNonlinear ? 4096 : 2048;
  // Oversample nonlinear generators so 2*fc, 3*fc, and up to 5*fc (switching) stay alias-free
  const highestHarmonicHz =
    modulatorMethod === 'switching'
      ? carrierHz * 5.2
      : isCubicActive
      ? carrierHz * 3.4
      : isNonlinear
      ? carrierHz * 2.4
      : carrierHz + messageFreqHz * 4;
  const sampleRateHz = isNonlinear
    ? planSampleRateHz(Math.max(highestHarmonicHz, carrierHz + messageFreqHz * 4), 2.5, 65536)
    : planSampleRateHz(highestHarmonicHz, 6, 32768);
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
    customAudioSampleRateHz,
    audioBandwidthHz,
    cosineSinusoid: true,
  });

  // Measure actual 99% cumulative power bandwidth of the baseband signal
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
  const normMsg = new Float32Array(n);
  for (let i = 0; i < n; i++) normMsg[i] = rawMsg[i] / peakMsg;

  // Compute carrier c(t) = Ac cos(2 pi fc t) and summer input v_i(t) = c(t) + m(t)
  const carrierSamples = new Float32Array(n);
  const summerSamples = new Float32Array(n);
  const nonlinearRawSamples = new Float32Array(n);
  const switchingPulseSamples = new Float32Array(n);

  let effectiveKa = modulationIndex / Math.max(1e-4, peakMsg);
  let effectiveMu = modulationIndex;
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
    // vo = a1 vi + a2 vi^2 (+ optional cubic a3 vi^3)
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
    // Exact half-wave diode switching: v2(t) = max(0, v1(t) - Vgamma)
    // Conduction angle theta_c = arccos(Vgamma / Ac), duty D = theta_c / pi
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
    for (let i = 0; i < n; i++) {
      const c = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      carrierSamples[i] = c;
      summerSamples[i] = c + rawMsg[i];
      nonlinearRawSamples[i] =
        carrierAmpV * (1 + modulationIndex * normMsg[i]) * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      switchingPulseSamples[i] = c >= 0 ? 1 : 0;
    }
  }

  // Device transfer characteristic vo(vi) across [-Vlim, +Vlim]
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

  // Bandpass filter centered at fc: theoretical AM transmission BW is 2W,
  // implemented 4th-order Butterworth BPF uses passband width 2W * bpfWidthScale to avoid corner droop.
  const bpfHalfBw = Math.max(msgBwHz * 1.05, msgBwHz * bpfWidthScale);
  const bpfBandwidthHz = 2 * bpfHalfBw;
  const overlapMultiplier = isCubicActive ? 5 : 3;
  const hasSpectralOverlap = carrierHz <= overlapMultiplier * msgBwHz;

  const modulatedSamples = new Float32Array(n);
  const envelopeUpper = new Float32Array(n);
  const envelopeLower = new Float32Array(n);

  if (modulatorMethod === 'direct') {
    for (let i = 0; i < n; i++) {
      const envSigned = carrierAmpV * (1 + modulationIndex * normMsg[i]);
      envelopeUpper[i] = envSigned;
      envelopeLower[i] = -envSigned;
      modulatedSamples[i] = envSigned * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
    }
  } else {
    const bpfOut = applyFrequencyDomainFilter(nonlinearRawSamples, sampleRateHz, (f) => {
      const d = Math.abs(Math.abs(f) - carrierHz) / bpfHalfBw;
      return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
    });
    modulatedSamples.set(bpfOut);
    // Analytic magnitude envelope via Hilbert transform (shows |env| folding when mu > 1)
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

  // Coherent signed envelope (via synchronous 2*cos(wc*t) + LPF) to measure true mu even for mu > 1
  const syncMixed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    syncMixed[i] = modulatedSamples[i] * 2 * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
  }
  const signedEnvSamples = applyFrequencyDomainFilter(syncMixed, sampleRateHz, (f) => {
    const af = Math.abs(f);
    const lpCutoff = Math.min(carrierHz * 0.6, Math.max(msgBwHz * 2.2, messageFreqHz * 2.5));
    return { re: 1 / Math.sqrt(1 + Math.pow(af / lpCutoff, 8)), im: 0 };
  });

  // Channel (attenuation + Gaussian noise)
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

  // Receiver front-end RF/IF BPF matched to 2W transmission band (with minimal edge droop)
  const rxPassHalfBw = Math.max(msgBwHz * 1.22, messageFreqHz * 1.25);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / rxPassHalfBw;
    const mag = 1 / Math.sqrt(1 + Math.pow(d, 8));
    return { re: mag, im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfSigOnly = applyFrequencyDomainFilter(channelSignalOnly, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  // Helper running the exact 3-stage passive Envelope Detector on any RF input
  const rcSec = Math.max(1e-5, rcTimeMs * 1e-3);
  const decay = Math.exp(-dt / rcSec);
  const steadyStart = Math.min(n - 1, Math.floor(n * 0.2));
  const steadyEnd = Math.max(steadyStart + 16, Math.floor(n * 0.85));
  const gainRestore =
    peakMsg / Math.max(1e-4, effectiveCarrierAmp * attenLinear * Math.max(0.05, effectiveMu));
  const postRcLpHz = Math.max(msgBwHz * 2.0, carrierHz * 0.45);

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

    // 4th-order causal Butterworth audio/smoothing filter (avoids circular FFT wraparound & rejects fc ripple)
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

  // Actual TX and RX BPF magnitude responses on the exact FFT frequency bins
  const txBpfMagResponse = new Float32Array(nonlinearSpec.freqHz.length);
  const rxBpfMagResponse = new Float32Array(nonlinearSpec.freqHz.length);
  for (let k = 0; k < nonlinearSpec.freqHz.length; k++) {
    const f = nonlinearSpec.freqHz[k];
    const dTx = Math.abs(Math.abs(f) - carrierHz) / bpfHalfBw;
    txBpfMagResponse[k] = modulatorMethod === 'direct' ? 1 : 1 / Math.sqrt(1 + Math.pow(dTx, 8));
    rxBpfMagResponse[k] = bpFilter(f).re;
  }

  // Real Synchronous (Coherent) Detector running on exact rxRfSamples (comparison architecture)
  const cohGainRestore =
    peakMsg / Math.max(1e-4, effectiveCarrierAmp * attenLinear * Math.max(0.05, effectiveMu));
  const coherentMixedSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    coherentMixedSamples[i] = rxRfSamples[i] * 2 * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
  }
  const cohLpHz = Math.min(carrierHz * 0.6, Math.max(msgBwHz * 1.4, messageFreqHz * 1.6));
  const cohLpf = applyFrequencyDomainFilter(coherentMixedSamples, sampleRateHz, (f) => {
    const af = Math.abs(f);
    return { re: 1 / Math.sqrt(1 + Math.pow(af / cohLpHz, 8)), im: 0 };
  });
  let cohMean = 0;
  for (let i = steadyStart; i < steadyEnd; i++) cohMean += cohLpf[i];
  cohMean /= Math.max(1, steadyEnd - steadyStart);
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
  const cohRho = cohMm > 1e-12 && cohRr > 1e-12 ? Math.max(-0.99999, Math.min(0.99999, cohDot / Math.sqrt(cohMm * cohRr))) : 0;
  const coherentGainRatio = cohMm > 1e-12 ? cohDot / cohMm : 0;
  const coherentSinadDb =
    cohRho > 0
      ? 10 * Math.log10((cohRho * cohRho) / Math.max(1e-12, 1 - cohRho * cohRho))
      : -20;

  // Measure trapezoid height (|env|) and signed algebraic mu inside interior steady window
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

  // Power breakdown with explicit load resistance R (Ohm)
  const rOhm = Math.max(0.1, loadResistanceOhm);
  const normMsgPow = computeSamplePowerW(normMsg);
  const carrierPowerW = (effectiveCarrierAmp * effectiveCarrierAmp) / (2 * rOhm);
  const sidebandPowerW = carrierPowerW * effectiveMu * effectiveMu * normMsgPow;
  const usbPowerW = sidebandPowerW / 2;
  const lsbPowerW = sidebandPowerW / 2;
  const formulaTxPowerW = carrierPowerW + sidebandPowerW;
  const totalTxPowerW = computeSamplePowerW(modulatedSamples) / rOhm;
  const efficiencyPct = totalTxPowerW > 0 ? (sidebandPowerW / totalTxPowerW) * 100 : 0;
  const formulaEfficiencyPct =
    sourceKind === 'sinusoid'
      ? ((effectiveMu * effectiveMu) / (2 + effectiveMu * effectiveMu)) * 100
      : (sidebandPowerW / Math.max(1e-9, formulaTxPowerW)) * 100;

  // Pre-detection SNR (in Rx BPF ≈ 2W) vs true measured Post-detection SNR (in baseband W) and SINAD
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
    (effectiveMu * effectiveMu * normMsgPow) /
    Math.max(1e-4, 1 + effectiveMu * effectiveMu * normMsgPow);
  const formulaOutputSnrDb =
    noiseRmsV > 1e-6
      ? 10 * Math.log10(Math.max(1e-9, (sigPassW / noisePassW) * 2 * fom))
      : 100;

  // Baseband W-limited noise SNR (clean detector output vs noisy detector output)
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

  // Waveform fidelity / correlation SINAD + unscaled detector gain ratio (so gain sag or distortion is visible)
  const maxLag = Math.min(256, Math.floor(sampleRateHz * 0.0025));
  let bestRho = -1;
  let detectorGainRatio = 1;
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
  const outputSinadDb =
    10 * Math.log10((bestRho * bestRho) / Math.max(1e-12, 1 - bestRho * bestRho));

  // Slide 38 Design Rule: 1/fc << RC <= sqrt(1 - mu^2) / (mu * 2 pi fm) (derived for sinusoidal AM)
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
    makeStage(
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
          'Original baseband information signal before modulation. Its peak amplitude Am and bandwidth W set the modulation index and required 2W RF bandwidth.',
        formulaTex: 'm(t),\\quad B_{\\text{base}} = W',
        keyInsight: `Peak |m(t)| = ${peakMsg.toFixed(2)} V, baseband bandwidth W = ${msgBwHz.toFixed(0)} Hz (99% power ≈ ${measuredMsgBw99Hz.toFixed(0)} Hz).`,
      },
    ),
  ];

  if (modulatorMethod === 'square-law') {
    baseChain.push(
      makeStage(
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
      makeStage(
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
            : `ka = 2a2/a1 = ${effectiveKa.toFixed(2)} V⁻¹ → μ = ${effectiveMu.toFixed(2)}. ${hasSpectralOverlap ? 'Warning: fc ≤ 3W causes baseband m² to overlap the lower sideband!' : 'Clean separation because fc > 3W.'}`,
        },
      ),
      makeStage(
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
            'A sharp bandpass filter centered at fc passes the [fc − W, fc + W] AM band while rejecting baseband m, m² (0..2W) and high harmonics (2fc, 3fc).',
          formulaTex: 's_{\\text{AM}}(t) = A_{c,\\text{eff}}\\left[1 + k_a m(t)\\right]\\cos(2\\pi f_c t)',
          keyInsight: effectiveMu > 1 ? 'Over-modulation (μ > 1): envelope crosses zero and reverses carrier phase by 180°!' : 'Envelope tracks 1 + ka·m(t) cleanly.',
        },
      ),
    );
  } else if (modulatorMethod === 'switching') {
    baseChain.push(
      makeStage(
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
            'Sums large carrier Ac cos(2πfct) (Ac ≫ |m(t)|) with message m(t) so the carrier polarity governs when the diode conducts.',
          formulaTex: 'v_1(t) = A_c\\cos(2\\pi f_c t) + m(t),\\quad A_c \\gg |m(t)|',
          keyInsight: carrierAmpV < peakMsg * 1.4 ? 'Ac is close to |m(t)|: diode switching loses clean periodicity!' : 'Ac dominates polarity, driving clean periodic diode switching.',
        },
      ),
      makeStage(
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
            'Forward-biased when v1 ≥ Vγ and off when v1 < Vγ, multiplying v1(t) − Vγ by a switching train p(t) of duty cycle D = arccos(Vγ/Ac)/π containing DC, fc, and harmonics.',
          formulaTex: 'p(t) = D + \\sum_{n=1}^{\\infty}\\frac{2}{n\\pi}\\sin(n\\pi D)\\cos(2\\pi n f_c t)',
          keyInsight: `Duty D=${(switchingDutyCycle * 100).toFixed(1)}%, Ac_eff=${effectiveCarrierAmp.toFixed(2)} V, ka=${effectiveKa.toFixed(2)} V⁻¹ → μ=${effectiveMu.toFixed(2)}.`,
        },
      ),
      makeStage(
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
            'Extracts only the fundamental fc component from the switched half-wave train, removing baseband m(t) and harmonics (2fc if D≠0.5, 3fc, 5fc).',
          formulaTex:
            diodeThresholdV <= 1e-4
              ? 'v_o|_{f_c} = \\frac{A_c}{2}\\!\\left[1 + \\frac{4}{\\pi A_c}m(t)\\right]\\cos(2\\pi f_c t)'
              : 'v_o|_{f_c} = A_{c,\\text{eff}}(V_\\gamma)\\left[1 + k_a(V_\\gamma)m(t)\\right]\\cos(2\\pi f_c t)',
          keyInsight: `Output carrier amplitude = ${effectiveCarrierAmp.toFixed(2)} V (Ac/2 = ${(carrierAmpV * 0.5).toFixed(2)} V at Vγ = 0).`,
        },
      ),
    );
  } else {
    baseChain.push(
      makeStage(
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
            'Direct mathematical AM multiplier producing carrier plus upper and lower sidebands with envelope Ac[1 + μ·m_norm(t)].',
          formulaTex: 's(t) = A_c[1 + k_a m(t)]\\cos(2\\pi f_c t)',
          keyInsight: effectiveMu > 1 ? 'Over-modulated (μ > 1): envelope crosses zero and reverses phase.' : 'Clean positive envelope.',
        },
      ),
    );
  }

  baseChain.push(
    makeStage(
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
          'Applies channel path attenuation α and additive white Gaussian noise, followed by an RF/IF bandpass filter of width ≈ 2W around fc.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{AM}}(t) + n_{\\text{BPF}}(t)',
        keyInsight: noiseRmsV > 1e-6 ? `Pre-detection Input SNR = ${channelSnrDb.toFixed(1)} dB (CNR = ${preCnrDb.toFixed(1)} dB) in BT = ${(2 * msgBwHz).toFixed(0)} Hz.` : 'Noise-free channel.',
      },
    ),
    makeStage(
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
          'First stage of the passive Envelope Detector: the diode conducts on positive RF half-cycles (forward-biased ON) and blocks negative half-cycles (reverse-biased OFF).',
        formulaTex: 'v_{\\text{rect}}(t) = \\max\\!\\big(0,\\, r(t)\\big)',
        keyInsight: effectiveMu > 1 ? 'Warning: phase reversals during μ > 1 fold negative envelopes upward!' : 'No local oscillator needed—passive rectification restores baseband energy.',
      },
    ),
    makeStage(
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
          'Capacitor charges rapidly to positive carrier peaks (diode ON) and discharges exponentially through R between peaks (diode OFF). Valid sinusoidal window: 1/fc ≪ RC ≤ √(1−μ²)/(μ·2πfm).',
        formulaTex: '\\frac{1}{f_c} \\ll RC \\le \\frac{\\sqrt{1 - \\mu^2}}{\\mu\\,2\\pi f_m}',
        keyInsight:
          rcStatus === 'too-fast'
            ? 'RC too small: capacitor drops between RF cycles, leaving carrier ripple.'
            : rcStatus === 'diagonal-clipping'
            ? 'RC too large: capacitor lags steep falling envelopes (diagonal clipping).'
            : 'RC sits inside the valid design window—smooth envelope tracking!',
      },
    ),
    makeStage(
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
          'Series DC-blocking capacitor removes the steady carrier pedestal so only the zero-mean message waveform m̂(t) reaches the loudspeaker.',
        formulaTex: '\\hat{m}(t) \\propto v_{\\text{RC}}(t) - \\overline{v_{\\text{RC}}}',
        keyInsight:
          effectiveMu > 1
            ? `Envelope folding distortion (μ > 1): waveform SINAD = ${outputSinadDb.toFixed(1)} dB.`
            : noiseRmsV > 1e-6
            ? `Post-Detection Output SNR = ${outputSnrDb.toFixed(1)} dB (Linear Theory: ${formulaOutputSnrDb.toFixed(1)} dB).`
            : `Clean noise-free recovery (detector gain ratio = ${detectorGainRatio.toFixed(2)}×).`,
      },
    ),
  );

  const trapLen = 1024;
  const trapezoidX = rawMsg.slice(0, trapLen);
  const trapezoidY = modulatedSamples.slice(0, trapLen);

  return {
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
    totalTxPowerW,
    formulaTxPowerW,
    carrierPowerW,
    sidebandPowerW,
    usbPowerW,
    lsbPowerW,
    efficiencyPct,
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
}

export interface ConventionalAmCarrierErrorResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  freqHz: Float32Array;
  originalAmSamples: Float32Array;
  originalEnvelope: Float32Array;
  phaseShiftRxSamples: Float32Array;
  phaseShiftEnvelope: Float32Array;
  freqOffsetRxSamples: Float32Array;
  freqOffsetFilteredSamples: Float32Array;
  freqOffsetEnvelope: Float32Array;
  idealSpecMagV: Float32Array;
  shiftedSpecMagV: Float32Array;
  rxBpfMagResponse: Float32Array;
  envOutIdeal: Float32Array;
  envOutPhaseShift: Float32Array;
  envOutFreqOffset: Float32Array;
  cohOutIdeal: Float32Array;
  cohOutPhaseShift: Float32Array;
  cohOutFreqOffset: Float32Array;
  envPhaseAmpRatio: number;
  cohPhaseAmpRatio: number;
  cohPhaseTheoryCos: number;
  envFreqAmpRatio: number;
  cohFreqCorr: number;
  passbandRetentionPct: number;
  rxBpfHalfBwHz: number;
  rxCenterHz: number;
}

/**
 * Evaluates constant carrier phase offset (phi) and carrier frequency offset (Delta f)
 * on Conventional AM reception — strictly separated from intrinsic AM modulation.
 * Compares passive diode envelope detection vs synchronous coherent detection on the
 * exact same received signal models and Rx front-end bandpass filter.
 */
export function evaluateConventionalAmCarrierErrors(options: {
  sourceKind: AmSourceKind;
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
    sourceKind,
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

  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
    customAudioSampleRateHz,
    audioBandwidthHz,
    cosineSinusoid: true,
  });

  let peakMsg = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(rawMsg[i]);
    if (a > peakMsg) peakMsg = a;
  }
  const normMsg = new Float32Array(n);
  for (let i = 0; i < n; i++) normMsg[i] = rawMsg[i] / peakMsg;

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

  // Fixed receiver front-end BPF centered at nominal fc
  const rxBpfHalfBwHz = Math.max(msgBwHz * 1.22, messageFreqHz * 1.25);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / rxBpfHalfBwHz;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };

  const idealFiltered = applyFrequencyDomainFilter(originalAmSamples, sampleRateHz, bpFilter);
  const phaseFiltered = applyFrequencyDomainFilter(phaseShiftRxSamples, sampleRateHz, bpFilter);
  const freqOffsetFilteredSamples = applyFrequencyDomainFilter(freqOffsetRxSamples, sampleRateHz, bpFilter);

  // Measure analytic envelope of filtered frequency-shifted RF signal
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

  // Measure amplitude scaling ratios vs ideal recovered output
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

// ---------- 3. DSB-SC ----------

export type DsbModulatorType = 'product' | 'balanced' | 'ring';

export interface DsbScResult {
  sampleRateHz: number;
  stages: StageChainEntry[];
  modulatorType: DsbModulatorType;
  messageSamples: Float32Array;
  carrierSamples: Float32Array;
  txBranchPlusSamples: Float32Array;
  txBranchMinusSamples: Float32Array;
  ringSwitchSamples: Float32Array;
  preBpfRingSamples: Float32Array;
  modulatedSamples: Float32Array;
  rxRfSamples: Float32Array;
  loSamples: Float32Array;
  mixedPreLpfSamples: Float32Array;
  recoveredSamples: Float32Array;
  beatingEnvelopeUpper: Float32Array;
  beatingEnvelopeLower: Float32Array;
  signFlipsPerSec: number;
  carrierSuppressionDb: number;
  squarerOutSamples: Float32Array;
  squarerSpecFreqHz: Float32Array;
  squarerSpecMagV: Float32Array;
  costasIArmSamples: Float32Array;
  costasQArmSamples: Float32Array;
  costasDiscriminatorSamples: Float32Array;
  measuredAmpRatio: number;
  formulaAmpRatio: number;
  totalTxPowerW: number;
  formulaTxPowerW: number;
  transmissionBwHz: number;
  channelSnrDb: number;
  outputSnrDb: number;
  recoveryTimeMs: number[];
  squaringLoopPhaseErrDeg: number[];
  costasLoopPhaseErrDeg: number[];
}

export function evaluateDsbScChain(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  phaseErrorDeg: number;
  freqOffsetHz: number;
  attenuationDb: number;
  noiseRmsV: number;
  modulatorType?: DsbModulatorType;
  balanceImbalancePct?: number;
  squaringPhaseInvert?: boolean;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): DsbScResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    phaseErrorDeg,
    freqOffsetHz,
    attenuationDb,
    noiseRmsV,
    modulatorType = 'product',
    balanceImbalancePct = 0,
    squaringPhaseInvert = false,
    seed = 202,
    customAudioSamples = null,
  } = options;

  const n = 2048;
  const sampleRateHz = planSampleRateHz(Math.max(carrierHz * 3.5, carrierHz + messageFreqHz * 4), 4, 65536);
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

  const imb = Math.max(0, Math.min(0.25, balanceImbalancePct / 100));
  const carrierSamples = new Float32Array(n);
  const txBranchPlusSamples = new Float32Array(n);
  const txBranchMinusSamples = new Float32Array(n);
  const ringSwitchSamples = new Float32Array(n);
  const modSamples = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const c = Math.cos(2 * Math.PI * carrierHz * t);
    carrierSamples[i] = carrierAmpV * c;
    // Balanced AM branches (Slide 48): s+ = (Ac/2)[1 + m]cos, s- = (Ac/2)[1 - m]cos
    const sPlus = 0.5 * carrierAmpV * (1 + rawMsg[i]) * c;
    const sMinus = 0.5 * carrierAmpV * (1 - rawMsg[i]) * c * (1 - imb);
    txBranchPlusSamples[i] = sPlus;
    txBranchMinusSamples[i] = sMinus;

    const sq = c >= 0 ? 1 : -1;
    ringSwitchSamples[i] = sq;

    if (modulatorType === 'balanced') {
      modSamples[i] = sPlus - sMinus;
    } else if (modulatorType === 'ring') {
      // Diode ring multiplies m(t) by square wave (+ imbalance carrier leak) before BPF at fc
      const rawRing = (Math.PI / 4) * carrierAmpV * (rawMsg[i] * sq + imb * 0.45 * sq);
      modSamples[i] = rawRing;
    } else {
      modSamples[i] = carrierAmpV * (rawMsg[i] + imb * 0.35) * c;
    }
  }

  // Ring modulator BPF at fc removes 3fc, 5fc switching harmonics
  const txModOutput =
    modulatorType === 'ring'
      ? applyFrequencyDomainFilter(modSamples, sampleRateHz, (f) => {
          const d = Math.abs(Math.abs(f) - carrierHz) / Math.max(messageFreqHz * 2, msgBwHz * 1.45);
          return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
        })
      : modSamples;

  // Measure carrier suppression (dB) at fc relative to sidebands
  const txSpec = computeStageSpectrum(txModOutput, sampleRateHz);
  let fcPow = 0;
  let sbPow = 0;
  for (let k = 0; k < txSpec.freqHz.length; k++) {
    const f = txSpec.freqHz[k];
    const p = txSpec.magV[k] * txSpec.magV[k];
    if (Math.abs(f - carrierHz) <= 25) fcPow += p;
    else if (Math.abs(f - carrierHz) <= msgBwHz * 1.5) sbPow += p;
  }
  const carrierSuppressionDb = Math.min(
    65,
    10 * Math.log10(Math.max(1e-9, sbPow) / Math.max(1e-9, fcPow)),
  );

  // Channel
  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSigOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = txModOutput[i] * attenLinear;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  const passHalfBw = Math.max(messageFreqHz * 1.8, msgBwHz * 1.35);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / passHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  const phiRad = (phaseErrorDeg * Math.PI) / 180;
  const polaritySign = squaringPhaseInvert ? -1 : 1;
  const loGain = (2 * polaritySign) / Math.max(1e-4, carrierAmpV * attenLinear);
  const loSamples = new Float32Array(n);
  const mixedSamples = new Float32Array(n);
  const mixedQ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const arg = 2 * Math.PI * (carrierHz + freqOffsetHz) * t + phiRad;
    loSamples[i] = polaritySign * Math.cos(arg);
    mixedSamples[i] = rxRfSamples[i] * loGain * Math.cos(arg);
    mixedQ[i] = rxRfSamples[i] * loGain * Math.sin(arg);
  }

  // Low-pass filter removes 2*fc product term (Slide 49: cos(4 pi fc t))
  const lpfCutoff = Math.min(carrierHz * 0.85, Math.max(messageFreqHz * 1.6, msgBwHz * 1.25));
  const lpfFn = (f: number) => {
    const r = Math.abs(f) / lpfCutoff;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  };
  const lpfOutSamples = applyFrequencyDomainFilter(mixedSamples, sampleRateHz, lpfFn);
  const costasIArmSamples = lpfOutSamples;
  const costasQArmSamples = applyFrequencyDomainFilter(mixedQ, sampleRateHz, lpfFn);
  const costasDiscriminatorSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    costasDiscriminatorSamples[i] = costasIArmSamples[i] * costasQArmSamples[i];
  }

  // Squaring Loop (Slide 55): s^2(t) = (Ac^2 m^2(t)/2)[1 + cos(4 pi fc t)] -> creates line at 2*fc!
  const squarerOutSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    squarerOutSamples[i] = rxRfSamples[i] * rxRfSamples[i];
  }
  const squarerSpec = computeStageSpectrum(squarerOutSamples, sampleRateHz);

  // Slide 52 Beating envelope: ±messageAmpV * cos(2 pi df t + phi)
  const beatingEnvelopeUpper = new Float32Array(n);
  const beatingEnvelopeLower = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = messageAmpV * Math.cos(2 * Math.PI * freqOffsetHz * timeAxisSec[i] + phiRad);
    beatingEnvelopeUpper[i] = b;
    beatingEnvelopeLower[i] = -b;
  }

  const inRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(rawMsg)));
  const outRms = Math.sqrt(computeSamplePowerW(lpfOutSamples));
  const measuredAmpRatio = outRms / inRms;
  const formulaAmpRatio = Math.abs(Math.cos(phiRad));

  const msgPowerW = computeSamplePowerW(rawMsg);
  const formulaTxPowerW = 0.5 * carrierAmpV * carrierAmpV * msgPowerW;
  const totalTxPowerW = computeSamplePowerW(txModOutput);

  const sigPassW = computeSamplePowerW(channelSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const outputSnrDb =
    noiseRmsV > 1e-6
      ? 10 * Math.log10(Math.max(1e-9, (sigPassW / noisePassW) * 2 * Math.max(1e-4, Math.cos(phiRad) ** 2)))
      : 100;

  // PLL locking trajectories for Costas & Squaring loops
  const recoveryTimeMs: number[] = [];
  const squaringLoopPhaseErrDeg: number[] = [];
  const costasLoopPhaseErrDeg: number[] = [];
  let phiCostas = ((phaseErrorDeg || 45) * Math.PI) / 180;
  let phiSquaring = ((phaseErrorDeg || 45) * Math.PI) / 180;
  let intCostas = 0;
  let intSquaring = 0;
  const stepMs = 0.5;
  for (let k = 0; k <= 80; k++) {
    recoveryTimeMs.push(k * stepMs);
    costasLoopPhaseErrDeg.push((phiCostas * 180) / Math.PI);
    squaringLoopPhaseErrDeg.push((phiSquaring * 180) / Math.PI);

    const errC = Math.sin(2 * phiCostas);
    intCostas += errC * 0.018;
    phiCostas -= 0.14 * errC + intCostas;

    const errS = Math.sin(2 * phiSquaring);
    intSquaring += errS * 0.012;
    phiSquaring -= 0.09 * errS + intSquaring;
  }

  const modLabel =
    modulatorType === 'balanced'
      ? 'Balanced Modulator'
      : modulatorType === 'ring'
      ? 'Ring Modulator + BPF'
      : 'Product Modulator';
  const modFormula =
    modulatorType === 'balanced'
      ? 's(t) = s_+(t) - s_-(t) = A_c m(t)\\cos(2\\pi f_c t)'
      : modulatorType === 'ring'
      ? 's(t) = \\text{BPF}\\!\\{m(t)\\cdot\\text{sgn}(\\cos 2\\pi f_c t)\\}'
      : 's(t) = A_c m(t)\\cos(2\\pi f_c t)';

  const stages: StageChainEntry[] = [
    makeStage(
      'dsb-msg',
      'Message m(t)',
      `Baseband (W ≈ ${msgBwHz.toFixed(0)} Hz)`,
      'message',
      timeAxisSec,
      rawMsg,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Zero-mean baseband message m(t). Unlike conventional AM, no DC carrier offset is added before modulation.',
        formulaTex: 'm(t),\\quad P_m = \\overline{m^2(t)}',
        keyInsight: '100% of transmitted DSB-SC power will go directly into the two sidebands.',
      },
    ),
    makeStage(
      'dsb-mod',
      modLabel,
      imb > 0 ? `Leak: ${carrierSuppressionDb.toFixed(0)} dB supp.` : 'Carrier suppressed',
      'modulated',
      timeAxisSec,
      txModOutput,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          modulatorType === 'balanced'
            ? 'Subtracts two opposite AM branches s+(t) − s−(t) to cancel the carrier line. Any branch gain mismatch leaks residual carrier at fc.'
            : modulatorType === 'ring'
            ? 'Diode ring bridges switch polarity at carrier rate (square wave p_sq(t)), then BPF at fc removes 3fc, 5fc. Diode/transformer imbalance leaves 30–50 dB carrier leakage.'
            : 'Directly multiplies m(t) by Ac cos(2πfct), translating M(f) to fc ± fm with phase reversals at every m(t) zero-crossing.',
        formulaTex: modFormula,
        keyInsight: imb > 0 ? `Imbalance (${balanceImbalancePct.toFixed(0)}%) leaks a carrier spike at ${carrierHz} Hz (${carrierSuppressionDb.toFixed(1)} dB suppression).` : 'Carrier completely suppressed at fc; phase reverses 180° when m(t) crosses zero.',
      },
    ),
    makeStage(
      'dsb-ch',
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
          'Applies channel attenuation and additive Gaussian noise, then pre-selects the 2W signal band centered at fc.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{DSB}}(t) + n_{\\text{BPF}}(t)',
        keyInsight: 'Envelope detection fails here because |m(t)| folds negative half-cycles—coherent LO mixing is mandatory.',
      },
    ),
    makeStage(
      'dsb-mix',
      'Coherent LO Mixer',
      `Δφ=${phaseErrorDeg}°, Δf=${freqOffsetHz} Hz`,
      'carrier',
      timeAxisSec,
      mixedSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Multiplies received DSB-SC by locally regenerated 2cos(2π(fc+Δf)t + φ), producing the baseband term m(t)cos(φ) PLUS a double-frequency term at 2fc.',
        formulaTex: '2s(t)\\cos(2\\pi f_c t + \\phi) = A_c m(t)\\cos\\phi\\,[1 + \\cos(4\\pi f_c t)]',
        keyInsight: 'Inspect the spectrum here: you see BOTH the recovered baseband at 0 Hz AND the unwanted 2fc term before the LPF!',
      },
    ),
    makeStage(
      'dsb-lpf',
      'Low-Pass Filter',
      `Cutoff ${lpfCutoff.toFixed(0)} Hz`,
      'carrier',
      timeAxisSec,
      lpfOutSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Removes the 2fc high-frequency sum product, leaving strictly the synchronous baseband term scaled by cos(Δφ) and cos(2πΔft).',
        formulaTex: 'y(t) = \\text{LPF}\\{v(t)\\} = A_c m(t)\\cos(2\\pi\\Delta f\\,t + \\phi)',
        keyInsight: Math.abs(freqOffsetHz) > 0 ? `Δf = ${freqOffsetHz} Hz causes slow fading & ${2 * Math.abs(freqOffsetHz)} sign-flips/sec!` : `Constant phase error scales amplitude cleanly by cos(${phaseErrorDeg}°) = ${Math.cos(phiRad).toFixed(2)}.`,
      },
    ),
    makeStage(
      'dsb-out',
      'Recovered Output',
      squaringPhaseInvert ? '180° inverted (ambig.)' : 'Coherent m̂(t)',
      'recovered',
      timeAxisSec,
      lpfOutSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Final demodulated baseband audio delivered to the destination after LPF filtering and carrier recovery synchronization.',
        formulaTex: '\\hat{m}(t) = \\pm m(t)\\cos(2\\pi\\Delta f\\,t + \\Delta\\phi)',
        keyInsight: squaringPhaseInvert ? 'Squaring loop 180° phase ambiguity flips output polarity!' : `Measured/input ratio = ${measuredAmpRatio.toFixed(2)}×.`,
      },
    ),
  ];

  return {
    sampleRateHz,
    stages,
    modulatorType,
    messageSamples: rawMsg,
    carrierSamples,
    txBranchPlusSamples,
    txBranchMinusSamples,
    ringSwitchSamples,
    preBpfRingSamples: modSamples,
    modulatedSamples: txModOutput,
    rxRfSamples,
    loSamples,
    mixedPreLpfSamples: mixedSamples,
    recoveredSamples: lpfOutSamples,
    beatingEnvelopeUpper,
    beatingEnvelopeLower,
    signFlipsPerSec: 2 * Math.abs(freqOffsetHz),
    carrierSuppressionDb,
    squarerOutSamples,
    squarerSpecFreqHz: squarerSpec.freqHz,
    squarerSpecMagV: squarerSpec.magV,
    costasIArmSamples,
    costasQArmSamples,
    costasDiscriminatorSamples,
    measuredAmpRatio,
    formulaAmpRatio,
    totalTxPowerW,
    formulaTxPowerW,
    transmissionBwHz: 2 * msgBwHz,
    channelSnrDb,
    outputSnrDb,
    recoveryTimeMs,
    squaringLoopPhaseErrDeg,
    costasLoopPhaseErrDeg,
  };
}

// ---------- 4. SSB ----------

export type SsbMethod = 'hilbert' | 'filter';
export type SidebandChoice = 'usb' | 'lsb';

export interface SsbResult {
  sampleRateHz: number;
  stages: StageChainEntry[];
  messageSamples: Float32Array;
  carrierSamples: Float32Array;
  carrierQuadSamples: Float32Array;
  hilbertPartnerSamples: Float32Array;
  iBranchSamples: Float32Array;
  qBranchSamples: Float32Array;
  dsbReferenceSamples: Float32Array;
  usbSamples: Float32Array;
  lsbSamples: Float32Array;
  rxRfSamples: Float32Array;
  loSamples: Float32Array;
  mixedPreLpfSamples: Float32Array;
  recoveredSamples: Float32Array;
  stackedFreqHz: Float32Array;
  msgMagV: Float32Array;
  dsbMagV: Float32Array;
  usbMagV: Float32Array;
  lsbMagV: Float32Array;
  unwantedSuppressionDb: number;
  sharpnessCurveOrders: number[];
  sharpnessCurveDb: number[];
  ifSharpnessFreqHz: number[];
  ifSharpnessRatio: number[];
  harmonicRatioOrig: number;
  harmonicRatioRx: number;
  totalTxPowerW: number;
  formulaTxPowerW: number;
  transmissionBwHz: number;
  channelSnrDb: number;
  outputSnrDb: number;
}

export function evaluateSsbChain(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  method: SsbMethod;
  sideband: SidebandChoice;
  filterOrder: number;
  loFreqOffsetHz: number;
  attenuationDb: number;
  noiseRmsV: number;
  quadPhaseErrorDeg?: number;
  iqGainMismatchPct?: number;
  loPhaseErrorDeg?: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): SsbResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    method,
    sideband,
    filterOrder,
    loFreqOffsetHz,
    attenuationDb,
    noiseRmsV,
    quadPhaseErrorDeg = 0,
    iqGainMismatchPct = 0,
    loPhaseErrorDeg = 0,
    seed = 303,
    customAudioSamples = null,
  } = options;

  const n = 2048;
  const sampleRateHz = planSampleRateHz(carrierHz + messageFreqHz * 4, 6, 32768);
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

  // Hilbert partner m_hat(t) (Slide 64: H(f) = -j sgn(f))
  const hilbertMsg = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(rawMsg, hilbertMsg, wRe, wIm);

  const quadErrRad = (quadPhaseErrorDeg * Math.PI) / 180;
  const qGain = 1 + iqGainMismatchPct / 100;

  const carrierSamples = new Float32Array(n);
  const carrierQuadSamples = new Float32Array(n);
  const dsbSamples = new Float32Array(n);
  const iBranchSamples = new Float32Array(n);
  const qBranchSamples = new Float32Array(n);
  const usbHilbert = new Float32Array(n);
  const lsbHilbert = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const c = Math.cos(2 * Math.PI * carrierHz * t);
    const sImperfect = qGain * Math.sin(2 * Math.PI * carrierHz * t + quadErrRad);
    carrierSamples[i] = carrierAmpV * c;
    carrierQuadSamples[i] = carrierAmpV * sImperfect;
    const iBr = 0.5 * carrierAmpV * rawMsg[i] * c;
    const qBr = 0.5 * carrierAmpV * hilbertMsg[i] * sImperfect;
    iBranchSamples[i] = iBr;
    qBranchSamples[i] = qBr;
    dsbSamples[i] = carrierAmpV * rawMsg[i] * c;
    usbHilbert[i] = iBr - qBr;
    lsbHilbert[i] = iBr + qBr;
  }

  // Filter-method SSB (Slide 62-63: DSB-SC -> Sharp BPF)
  const filterSideband = (targetSide: SidebandChoice, order: number) => {
    const sbCenter = targetSide === 'usb' ? carrierHz + msgBwHz * 0.65 : carrierHz - msgBwHz * 0.65;
    const halfW = Math.max(80, msgBwHz * 0.65);
    return applyFrequencyDomainFilter(dsbSamples, sampleRateHz, (f) => {
      const af = Math.abs(f);
      const dist = Math.abs(af - sbCenter) / halfW;
      const mag = 1 / Math.sqrt(1 + Math.pow(dist, 2 * order));
      return { re: mag, im: 0 };
    });
  };

  const activeSsbSamples =
    method === 'hilbert'
      ? sideband === 'usb'
        ? usbHilbert
        : lsbHilbert
      : filterSideband(sideband, filterOrder);

  const usbSamples = method === 'hilbert' ? usbHilbert : filterSideband('usb', filterOrder);
  const lsbSamples = method === 'hilbert' ? lsbHilbert : filterSideband('lsb', filterOrder);

  // Measure unwanted sideband rejection (dB)
  const ssbSpec = computeStageSpectrum(activeSsbSamples, sampleRateHz);
  let wantedPow = 0;
  let unwantedPow = 0;
  for (let k = 0; k < ssbSpec.freqHz.length; k++) {
    const f = ssbSpec.freqHz[k];
    if (Math.abs(f - carrierHz) > msgBwHz * 1.5) continue;
    const p = ssbSpec.magV[k] * ssbSpec.magV[k];
    if (sideband === 'usb') {
      if (f > carrierHz + 15) wantedPow += p;
      else if (f < carrierHz - 15) unwantedPow += p;
    } else {
      if (f < carrierHz - 15) wantedPow += p;
      else if (f > carrierHz + 15) unwantedPow += p;
    }
  }
  const unwantedSuppressionDb = Math.min(
    65,
    10 * Math.log10(Math.max(1e-9, wantedPow) / Math.max(1e-9, unwantedPow)),
  );

  // Rejection vs filter sharpness curve (orders 1..8)
  const sharpnessCurveOrders = [1, 2, 3, 4, 5, 6, 7, 8];
  const sharpnessCurveDb = sharpnessCurveOrders.map((ord) => {
    const ratio = (2 * messageFreqHz + msgBwHz * 0.65) / Math.max(80, msgBwHz * 0.65);
    return Math.min(70, 10 * ord * Math.log10(1 + ratio * ratio * 0.65));
  });

  // Slide 63 IF sharpness curve: transition width 600 Hz / f_c across 10 kHz .. 100 MHz
  const ifSharpnessFreqHz = [1e4, 5e4, 2e5, 4.55e5, 1e6, 3e6, 9e6, 3e7, 1e8];
  const ifSharpnessRatio = ifSharpnessFreqHz.map((fc) => 600 / fc);

  // Channel
  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSigOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = activeSsbSamples[i] * attenLinear;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  // Receiver IF filter matched to chosen single sideband
  const rxCenter = sideband === 'usb' ? carrierHz + msgBwHz * 0.55 : carrierHz - msgBwHz * 0.55;
  const rxHalfW = Math.max(100, msgBwHz * 0.65);
  const rxFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - rxCenter) / rxHalfW;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, rxFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, rxFilter);

  // Coherent detector with LO phase error theta (Slide 70-71) AND frequency offset Delta f (Slide 72)
  const thetaRad = (loPhaseErrorDeg * Math.PI) / 180;
  const loGain = 4 / Math.max(1e-4, carrierAmpV * attenLinear);
  const loSamples = new Float32Array(n);
  const mixedSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const loCos = Math.cos(2 * Math.PI * (carrierHz + loFreqOffsetHz) * timeAxisSec[i] + thetaRad);
    loSamples[i] = loCos;
    mixedSamples[i] = rxRfSamples[i] * loGain * loCos;
  }

  const lpfCutoff = Math.min(carrierHz * 0.85, msgBwHz * 1.45 + Math.abs(loFreqOffsetHz));
  const recoveredSamples = applyFrequencyDomainFilter(mixedSamples, sampleRateHz, (f) => {
    const r = Math.abs(f) / lpfCutoff;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  // Worked Example 7: 1:3 harmonic ratio check under LO detuning
  const shiftHz = sideband === 'usb' ? -loFreqOffsetHz : loFreqOffsetHz;
  const f1Orig = 1000;
  const f2Orig = 3000;
  const f1Rx = Math.max(50, f1Orig + shiftHz);
  const f2Rx = Math.max(50, f2Orig + shiftHz);
  const harmonicRatioOrig = f2Orig / f1Orig;
  const harmonicRatioRx = f2Rx / f1Rx;

  const sMsg = computeStageSpectrum(rawMsg, sampleRateHz);
  const sDsb = computeStageSpectrum(dsbSamples, sampleRateHz);
  const sUsb = computeStageSpectrum(usbSamples, sampleRateHz);
  const sLsb = computeStageSpectrum(lsbSamples, sampleRateHz);

  const msgPowerW = computeSamplePowerW(rawMsg);
  const formulaTxPowerW = 0.25 * carrierAmpV * carrierAmpV * msgPowerW;
  const totalTxPowerW = computeSamplePowerW(activeSsbSamples);

  const sigPassW = computeSamplePowerW(channelSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const outputSnrDb = noiseRmsV > 1e-6 ? channelSnrDb : 100;

  const stages: StageChainEntry[] = [
    makeStage(
      'ssb-msg',
      'Message m(t)',
      `Baseband (W ≈ ${msgBwHz.toFixed(0)} Hz)`,
      'message',
      timeAxisSec,
      rawMsg,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Original baseband message occupying bandwidth W. Because positive and negative frequency spectra of real m(t) are Hermitian conjugates, one sideband already holds all information.',
        formulaTex: 'M(f) = M^*(-f),\\quad B_{\\text{base}} = W',
        keyInsight: `SSB aims to transmit only ${sideband.toUpperCase()} in bandwidth W instead of 2W.`,
      },
    ),
    ...(method === 'hilbert'
      ? [
          makeStage(
            'ssb-hilb',
            'Hilbert −90° Partner',
            `m̂(t), δθ=${quadPhaseErrorDeg}°`,
            'carrier',
            timeAxisSec,
            hilbertMsg,
            sampleRateHz,
            undefined,
            undefined,
            {
              explanation:
                'All-pass quadrature filter H(f) = −j sgn(f) rotates positive frequencies by −90° and negative frequencies by +90° while keeping |H(f)| = 1.',
              formulaTex: '\\hat{m}(t) = \\mathcal{H}\\{m(t)\\},\\quad H(f) = -j\\,\\text{sgn}(f)',
              keyInsight:
                Math.abs(quadPhaseErrorDeg) > 1 || iqGainMismatchPct > 1
                  ? `90° phase error (${quadPhaseErrorDeg}°) / I-Q mismatch (${iqGainMismatchPct}%) degrades sideband cancellation!`
                  : 'Exact 90° shift & matched I/Q gains give deep opposite-sideband cancellation.',
            },
          ),
          makeStage(
            'ssb-mod',
            `Phase-Shift ${sideband.toUpperCase()}`,
            `Supp ${unwantedSuppressionDb.toFixed(1)} dB`,
            'modulated',
            timeAxisSec,
            activeSsbSamples,
            sampleRateHz,
            undefined,
            undefined,
            {
              explanation:
                'Combines in-phase m(t)cos(ωct) and quadrature m̂(t)sin(ωct) via ± summing node to cancel the unwanted sideband.',
              formulaTex:
                sideband === 'usb'
                  ? 's_{\\text{USB}}(t) = \\frac{A_c}{2}[m(t)\\cos\\omega_c t - \\hat{m}(t)\\sin\\omega_c t]'
                  : 's_{\\text{LSB}}(t) = \\frac{A_c}{2}[m(t)\\cos\\omega_c t + \\hat{m}(t)\\sin\\omega_c t]',
              keyInsight:
                sourceKind === 'sinusoid'
                  ? 'For a single tone m(t)=Am cos(ωmt), USB is a pure constant-envelope sinusoid at fc + fm!'
                  : `Achieved ${unwantedSuppressionDb.toFixed(1)} dB sideband suppression.`,
            },
          ),
        ]
      : [
          makeStage(
            'ssb-dsb',
            'DSB-SC Pre-Filter',
            'Both sidebands (2W)',
            'carrier',
            timeAxisSec,
            dsbSamples,
            sampleRateHz,
            undefined,
            undefined,
            {
              explanation:
                'First generates standard DSB-SC with both upper and lower sidebands around the intermediate/carrier frequency.',
              formulaTex: 's_{\\text{DSB}}(t) = A_c m(t)\\cos(2\\pi f_c t)',
              keyInsight: 'Practically done at a low IF (e.g., 455 kHz) where crystal filter transition sharpness 600 Hz/f_IF is ~20× easier than at 9 MHz RF.',
            },
          ),
          makeStage(
            'ssb-mod',
            `Sideband Filter (N=${filterOrder})`,
            `${sideband.toUpperCase()}, ${unwantedSuppressionDb.toFixed(1)} dB`,
            'modulated',
            timeAxisSec,
            activeSsbSamples,
            sampleRateHz,
            undefined,
            undefined,
            {
              explanation:
                'Sharp order-N bandpass filter rejects the unwanted sideband at the carrier edge and passes only the selected sideband.',
              formulaTex: 's_{\\text{SSB}}(t) = \\text{BPF}_{\\text{USB/LSB}}\\{s_{\\text{DSB}}(t)\\}',
              keyInsight: `Butterworth order N = ${filterOrder} gives ${unwantedSuppressionDb.toFixed(1)} dB unwanted-sideband rejection.`,
            },
          ),
        ]),
    makeStage(
      'ssb-ch',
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
          'Half-bandwidth (W) channel filter passes only the selected sideband and half as much noise power as DSB-SC.',
        formulaTex: 'B_T = W,\\quad N_{\\text{SSB}} = N_0 W',
        keyInsight: `Pre-detection single-sideband SNR = ${noiseRmsV > 1e-6 ? `${channelSnrDb.toFixed(1)} dB` : '∞'}.`,
      },
    ),
    makeStage(
      'ssb-mix',
      'Coherent Detector',
      `θ=${loPhaseErrorDeg}°, Δf=${loFreqOffsetHz} Hz`,
      'carrier',
      timeAxisSec,
      mixedSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Multiplies received SSB by local cos(2π(fc+Δf)t + θ), generating baseband m(t)cosθ ± m̂(t)sinθ plus 2fc terms removed by the LPF.',
        formulaTex: 'x(t)\\cos(2\\pi f_c t + \\theta) = \\frac{A_c}{2}[m(t)\\cos\\theta \\pm \\hat{m}(t)\\sin\\theta] + (2f_c\\text{ terms})',
        keyInsight: 'Notice that unlike DSB-SC, a 90° phase error does NOT null SSB—it converts m(t) into its Hilbert transform ±m̂(t)!',
      },
    ),
    makeStage(
      'ssb-out',
      'Recovered Output',
      Math.abs(loFreqOffsetHz) > 0 ? `Pitch shift ${shiftHz >= 0 ? '+' : ''}${shiftHz} Hz` : `Phase θ=${loPhaseErrorDeg}°`,
      'recovered',
      timeAxisSec,
      recoveredSamples,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'LPF removes 2fc terms. Phase error θ rotates waveform shape between m(t) and m̂(t) (speech stays intelligible); frequency offset Δf shifts every harmonic additively.',
        formulaTex: '\\hat{m}(t) = m(t)\\cos\\theta \\pm \\hat{m}(t)\\sin\\theta',
        keyInsight:
          Math.abs(loFreqOffsetHz) > 0
            ? `Δf = ${loFreqOffsetHz} Hz shifts 1:3 harmonic ratio to 1:${harmonicRatioRx.toFixed(2)} (inharmonic speech/music)!`
            : Math.abs(loPhaseErrorDeg) > 5
            ? `Constant θ = ${loPhaseErrorDeg}° introduces phase distortion m̂(t)sinθ—visible on pulse/triangle shapes, zero sideband leakage!`
            : 'Exact coherent recovery with zero phase distortion and intact harmonic ratios.',
      },
    ),
  ];

  return {
    sampleRateHz,
    stages,
    messageSamples: rawMsg,
    carrierSamples,
    carrierQuadSamples,
    hilbertPartnerSamples: hilbertMsg,
    iBranchSamples,
    qBranchSamples,
    dsbReferenceSamples: dsbSamples,
    usbSamples,
    lsbSamples,
    rxRfSamples,
    loSamples,
    mixedPreLpfSamples: mixedSamples,
    recoveredSamples,
    stackedFreqHz: sMsg.freqHz,
    msgMagV: sMsg.magV,
    dsbMagV: sDsb.magV,
    usbMagV: sUsb.magV,
    lsbMagV: sLsb.magV,
    unwantedSuppressionDb,
    sharpnessCurveOrders,
    sharpnessCurveDb,
    ifSharpnessFreqHz,
    ifSharpnessRatio,
    harmonicRatioOrig,
    harmonicRatioRx,
    totalTxPowerW,
    formulaTxPowerW,
    transmissionBwHz: msgBwHz,
    channelSnrDb,
    outputSnrDb,
  };
}

// ---------- 5. VSB ----------

export function evaluateVsbFilterMagnitude(
  absFreqHz: number,
  carrierHz: number,
  vestigeHz: number,
  messageBwHz: number,
  symmetrySkew: number,
): number {
  const safeFv = Math.max(40, vestigeHz);
  const delta = absFreqHz - carrierHz; // signed offset from fc
  const upperEdge = messageBwHz * 1.15;

  // Below lower vestige edge (delta < -fv): full stopband (0.0)
  if (delta < -safeFv) {
    return 0;
  }

  // Above upper passband edge (delta > W): smooth upper rolloff from 1.0 down to 0
  if (delta > upperEdge) {
    const d = (delta - upperEdge) / Math.max(60, messageBwHz * 0.25);
    return 1 / (1 + Math.pow(d, 4));
  }

  // Vestigial transition region [-fv, +fv] around fc:
  // Ideal odd-symmetric ramp: 0.5 + 0.5 * sin((pi/2) * delta / fv) => H(fc-f) + H(fc+f) = 1.0
  if (Math.abs(delta) <= safeFv) {
    const shifted = delta - symmetrySkew * safeFv;
    const u = Math.max(-1, Math.min(1, shifted / safeFv));
    return 0.5 + 0.5 * Math.sin((Math.PI / 2) * u);
  }

  // Full upper sideband flat passband (+fv .. +upperEdge)
  return 1.0;
}

export interface VsbResult {
  sampleRateHz: number;
  stages: StageChainEntry[];
  messageSamples: Float32Array;
  carrierSamples: Float32Array;
  dsbPreFilterSamples: Float32Array;
  vsbModSamples: Float32Array;
  rxRfSamples: Float32Array;
  mixedPreLpfSamples: Float32Array;
  recoveredSamples: Float32Array;
  filterFreqHz: number[];
  filterMag: number[];
  sumCheckFreqHz: number[];
  foldedSum: number[];
  idealUnity: number[];
  symmetryMaxErrorPct: number;
  totalTxPowerW: number;
  transmissionBwHz: number;
  formulaBwRangeHz: [number, number];
  channelSnrDb: number;
  outputSnrDb: number;
}

export function evaluateVsbChain(options: {
  sourceKind: AmSourceKind;
  videoMode: boolean;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  vestigeFrac: number; // 0.1 to 0.35 of W
  symmetrySkew: number; // -0.6 to +0.6 (0 = exact odd symmetry)
  attenuationDb: number;
  noiseRmsV: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): VsbResult {
  const {
    sourceKind,
    videoMode,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    vestigeFrac,
    symmetrySkew,
    attenuationDb,
    noiseRmsV,
    seed = 404,
    customAudioSamples = null,
  } = options;

  const n = 2048;
  const sampleRateHz = planSampleRateHz(carrierHz + messageFreqHz * 5, 6, 32768);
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
    includeVideoPedestal: videoMode,
  });

  // DSB-SC pre-filter product (or small carrier reference for video sync)
  const carrierSamples = new Float32Array(n);
  const dsbSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
    carrierSamples[i] = carrierAmpV * c;
    dsbSamples[i] = carrierAmpV * rawMsg[i] * c;
  }

  const vestigeHz = Math.max(80, vestigeFrac * msgBwHz);
  const vsbFilterFn = (f: number) => {
    const mag = evaluateVsbFilterMagnitude(
      Math.abs(f),
      carrierHz,
      vestigeHz,
      msgBwHz,
      symmetrySkew,
    );
    return { re: mag, im: 0 };
  };

  // Stage 2: VSB sideband-shaped signal
  const vsbSamples = applyFrequencyDomainFilter(dsbSamples, sampleRateHz, vsbFilterFn);

  // Stage 3: Channel
  const attenLinear = Math.pow(10, -attenuationDb / 20);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const channelSamples = new Float32Array(n);
  const channelSigOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sig = vsbSamples[i] * attenLinear;
    channelSigOnly[i] = sig;
    channelSamples[i] = sig + noiseVec[i];
  }

  // Receiver front-end filter passing [fc - fv, fc + W]
  const rxFilterFn = (f: number) => {
    const af = Math.abs(f);
    if (af >= carrierHz - vestigeHz * 1.2 && af <= carrierHz + msgBwHz * 1.25) {
      return { re: 1, im: 0 };
    }
    const dist =
      af < carrierHz
        ? (carrierHz - vestigeHz * 1.2 - af) / 120
        : (af - (carrierHz + msgBwHz * 1.25)) / 120;
    return { re: 1 / Math.sqrt(1 + Math.pow(dist, 6)), im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, rxFilterFn);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, rxFilterFn);

  // Stage 4: Coherent detection with 4/(Ac*atten) scale (since H(fc)=0.5 -> double-sideband sum adds to 1)
  const loGain = 4 / Math.max(1e-4, carrierAmpV * attenLinear);
  const mixedSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mixedSamples[i] = rxRfSamples[i] * loGain * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
  }

  // Stage 5: Low-pass filter recovers baseband output (including DC pedestal!)
  const lpfCutoff = Math.min(carrierHz * 0.85, msgBwHz * 1.35);
  const recoveredSamples = applyFrequencyDomainFilter(mixedSamples, sampleRateHz, (f) => {
    const r = Math.abs(f) / lpfCutoff;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  // Filter shape editor curve & odd-symmetry verification around fc (sampled symmetrically so fc is exact)
  const filterFreqHz: number[] = [];
  const filterMag: number[] = [];
  const stepF = 20;
  const startOffset = -Math.ceil((msgBwHz * 1.1) / stepF) * stepF;
  const endOffset = Math.ceil((msgBwHz * 1.4) / stepF) * stepF;
  for (let df = startOffset; df <= endOffset; df += stepF) {
    const f = Math.max(0, carrierHz + df);
    filterFreqHz.push(f);
    filterMag.push(
      evaluateVsbFilterMagnitude(f, carrierHz, vestigeHz, msgBwHz, symmetrySkew),
    );
  }

  const sumCheckFreqHz: number[] = [];
  const foldedSum: number[] = [];
  const idealUnity: number[] = [];
  let maxErr = 0;
  for (let f = 0; f <= vestigeHz; f += Math.max(10, vestigeHz / 30)) {
    const hMinus = evaluateVsbFilterMagnitude(
      carrierHz - f,
      carrierHz,
      vestigeHz,
      msgBwHz,
      symmetrySkew,
    );
    const hPlus = evaluateVsbFilterMagnitude(
      carrierHz + f,
      carrierHz,
      vestigeHz,
      msgBwHz,
      symmetrySkew,
    );
    const s = hMinus + hPlus;
    sumCheckFreqHz.push(f);
    foldedSum.push(s);
    idealUnity.push(1.0);
    const err = Math.abs(s - 1.0);
    if (err > maxErr) maxErr = err;
  }

  const sigPassW = computeSamplePowerW(channelSigOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const outputSnrDb = noiseRmsV > 1e-6 ? channelSnrDb : 100;

  const stages: StageChainEntry[] = [
    makeStage(
      'vsb-msg',
      'Message m(t)',
      videoMode ? 'Video pulse + DC' : 'Baseband input',
      'message',
      timeAxisSec,
      rawMsg,
      sampleRateHz,
    ),
    makeStage(
      'vsb-mod',
      'VSB Sideband Filter',
      `fv = ${vestigeHz.toFixed(0)} Hz`,
      'modulated',
      timeAxisSec,
      vsbSamples,
      sampleRateHz,
    ),
    makeStage(
      'vsb-ch',
      'Channel',
      `-${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(3)} V`,
      'noise',
      timeAxisSec,
      rxRfSamples,
      sampleRateHz,
    ),
    makeStage(
      'vsb-det',
      'Coherent Detector',
      'LO + vestige compensation',
      'carrier',
      timeAxisSec,
      mixedSamples,
      sampleRateHz,
    ),
    makeStage(
      'vsb-out',
      'Recovered Output',
      'LPF output m̂(t)',
      'recovered',
      timeAxisSec,
      recoveredSamples,
      sampleRateHz,
    ),
  ];

  // Keep fftRadix2 import active for build cleanliness
  void fftRadix2;

  return {
    sampleRateHz,
    stages,
    messageSamples: rawMsg,
    carrierSamples,
    dsbPreFilterSamples: dsbSamples,
    vsbModSamples: vsbSamples,
    rxRfSamples,
    mixedPreLpfSamples: mixedSamples,
    recoveredSamples,
    filterFreqHz,
    filterMag,
    sumCheckFreqHz,
    foldedSum,
    idealUnity,
    symmetryMaxErrorPct: maxErr * 100,
    totalTxPowerW: computeSamplePowerW(vsbSamples),
    transmissionBwHz: msgBwHz + vestigeHz,
    formulaBwRangeHz: [msgBwHz * 1.1, msgBwHz * 1.25],
    channelSnrDb,
    outputSnrDb,
  };
}

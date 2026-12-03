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
    includeVideoPedestal = false,
  } = options;

  const out = new Float32Array(sampleCount);
  const dt = 1 / sampleRateHz;

  if (sourceKind === 'audio-file' && customAudioSamples && customAudioSamples.length > 0) {
    // Resample / slice uploaded audio cleanly into window
    const srcLen = customAudioSamples.length;
    let peak = 1e-6;
    for (let i = 0; i < srcLen; i++) {
      const a = Math.abs(customAudioSamples[i]);
      if (a > peak) peak = a;
    }
    const stride = Math.max(1, Math.floor(srcLen / sampleCount));
    for (let i = 0; i < sampleCount; i++) {
      const idx = Math.min(srcLen - 1, Math.floor((i * srcLen) / sampleCount));
      // Average local samples lightly if downsampling
      let acc = 0;
      let cnt = 0;
      for (let k = 0; k < Math.min(stride, 4) && idx + k < srcLen; k++) {
        acc += customAudioSamples[idx + k];
        cnt++;
      }
      out[i] = ((acc / Math.max(1, cnt)) / peak) * messageAmpV;
    }
    return { samples: out, bandwidthHz: Math.min(1800, Math.max(300, messageFreqHz * 2.5)) };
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

  const bwMult = waveform === 'triangle' || waveform === 'pulse' ? 3.5 : waveform === 'sum-of-tones' ? 2 : 1;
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
  effectiveKa: number;
  effectiveMu: number;
  measuredMu: number;
  hasSpectralOverlap: boolean;
  messageBwHz: number;
  bpfCenterHz: number;
  bpfBandwidthHz: number;
  totalTxPowerW: number;
  formulaTxPowerW: number;
  carrierPowerW: number;
  sidebandPowerW: number;
  efficiencyPct: number;
  formulaEfficiencyPct: number;
  transmissionBwHz: number;
  channelSnrDb: number;
  outputSnrDb: number;
  rcMinMs: number;
  rcMaxMs: number;
  rcRecommendedMs: number;
  rcStatus: 'too-fast' | 'optimal' | 'diagonal-clipping';
  rcCurveMu: number[];
  rcCurveMaxMs: number[];
  rcCurveLowerMs: number[];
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
  seed?: number;
  customAudioSamples?: Float32Array | null;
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
    seed = 101,
    customAudioSamples = null,
  } = options;

  const isNonlinear = modulatorMethod !== 'direct';
  const n = isNonlinear ? 4096 : 2048;
  // Oversample nonlinear generators so 2*fc and 3*fc stay alias-free over the same 62.5 ms window
  const sampleRateHz = isNonlinear
    ? planSampleRateHz(Math.max(carrierHz * 3.2, carrierHz + messageFreqHz * 4), 4, 65536)
    : planSampleRateHz(carrierHz + messageFreqHz * 4, 6, 32768);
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

  let peakMsg = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(rawMsg[i]);
    if (a > peakMsg) peakMsg = a;
  }
  const normMsg = new Float32Array(n);
  for (let i = 0; i < n; i++) normMsg[i] = rawMsg[i] / peakMsg;

  // Compute carrier c(t) = Ac cos(2 pi fc t) and summer input v_i(t) = c(t) + m(t)
  const carrierSamples = new Float32Array(n);
  const summerSamples = new Float32Array(n);
  const nonlinearRawSamples = new Float32Array(n);
  const switchingPulseSamples = new Float32Array(n);

  let effectiveKa = modulationIndex / Math.max(1e-4, messageAmpV);
  let effectiveMu = modulationIndex;

  if (modulatorMethod === 'square-law') {
    // Slide 34: v_o = a1 v_i + a2 v_i^2 (+ optional a3 v_i^3), k_a = 2 a2 / a1
    effectiveKa = (2 * a2Coeff) / Math.max(0.05, a1Coeff);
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
    // Slide 35: Diode switch conducts when v1(t) = Ac cos + m(t) >= V_gamma
    effectiveKa = 4 / (Math.PI * Math.max(0.2, carrierAmpV));
    effectiveMu = effectiveKa * peakMsg;
    for (let i = 0; i < n; i++) {
      const c = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      const v1 = c + rawMsg[i];
      carrierSamples[i] = c;
      summerSamples[i] = v1;
      switchingPulseSamples[i] = c >= 0 ? 1 : 0;
      nonlinearRawSamples[i] = v1 >= diodeThresholdV ? v1 - diodeThresholdV : 0;
    }
  } else {
    for (let i = 0; i < n; i++) {
      const c = carrierAmpV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
      carrierSamples[i] = c;
      summerSamples[i] = c + rawMsg[i];
      nonlinearRawSamples[i] = carrierAmpV * (1 + modulationIndex * normMsg[i]) * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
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

  // Bandpass filter centered at fc with width 2W * bpfWidthScale
  const bpfHalfBw = Math.max(messageFreqHz * 1.4, msgBwHz * bpfWidthScale);
  const bpfBandwidthHz = 2 * bpfHalfBw;
  const hasSpectralOverlap = carrierHz <= 3 * msgBwHz;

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
    // Analytic envelope via Hilbert transform so envelope matches actual BPF output (including distortion if fc <= 3W!)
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

  // Measure actual carrier amplitude emerging from BPF (a1*Ac for square-law, Ac/2 for switching)
  const effectiveCarrierAmp =
    modulatorMethod === 'square-law'
      ? a1Coeff * carrierAmpV
      : modulatorMethod === 'switching'
      ? carrierAmpV * 0.5
      : carrierAmpV;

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

  const passHalfBw = Math.max(messageFreqHz * 1.8, msgBwHz * 1.35);
  const bpFilter = (f: number) => {
    const d = Math.abs(Math.abs(f) - carrierHz) / passHalfBw;
    const mag = 1 / Math.sqrt(1 + Math.pow(d, 8));
    return { re: mag, im: 0 };
  };
  const rxRfSamples = applyFrequencyDomainFilter(channelSamples, sampleRateHz, bpFilter);
  const rxRfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, bpFilter);

  // Envelope Detector Stage 1: Half-wave Diode Rectifier (forward-biased ON, reverse-biased OFF)
  const rectifiedSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rectifiedSamples[i] = rxRfSamples[i] > 0 ? rxRfSamples[i] : 0;
  }

  // Envelope Detector Stage 2: RC Smoothing Capacitor
  const rcSec = Math.max(1e-5, rcTimeMs * 1e-3);
  const decay = Math.exp(-dt / rcSec);
  const rcOutSamples = new Float32Array(n);
  let vc = effectiveCarrierAmp * attenLinear;
  for (let i = 0; i < n; i++) {
    const vin = rectifiedSamples[i];
    vc = vin >= vc ? vin : vc * decay;
    rcOutSamples[i] = vc;
  }

  // Envelope Detector Stage 3: DC-Blocking Capacitor + Post-Smoothing
  const dcBlockCutoff = Math.max(25, messageFreqHz * 0.2);
  const steadyStart = Math.min(n - 1, Math.floor(n * 0.15));
  let meanRc = 0;
  for (let i = steadyStart; i < n; i++) meanRc += rcOutSamples[i];
  meanRc /= Math.max(1, n - steadyStart);

  const acOnly = new Float32Array(n);
  const gainRestore =
    1 / Math.max(1e-4, effectiveCarrierAmp * attenLinear * Math.max(0.05, effectiveMu));
  for (let i = 0; i < n; i++) {
    acOnly[i] = (rcOutSamples[i] - meanRc) * gainRestore * messageAmpV;
  }

  const recoveredSamples = applyFrequencyDomainFilter(acOnly, sampleRateHz, (f) => {
    const af = Math.abs(f);
    if (af < dcBlockCutoff * 0.2) return { re: 0, im: 0 };
    const lp = 1 / Math.sqrt(1 + Math.pow(af / (carrierHz * 0.65), 6));
    return { re: lp, im: 0 };
  });

  // Measure trapezoid height & modulation index
  let hMax = 0;
  let hMin = Infinity;
  for (let i = steadyStart; i < n; i++) {
    const a = Math.abs(envelopeUpper[i]);
    if (a > hMax) hMax = a;
    if (a < hMin) hMin = a;
  }
  const measuredMu =
    hMax + hMin > 1e-6 ? (hMax - hMin) / (hMax + hMin) : effectiveMu;

  // Power breakdown
  const normMsgPow = computeSamplePowerW(normMsg);
  const carrierPowerW = (effectiveCarrierAmp * effectiveCarrierAmp) / 2;
  const sidebandPowerW = carrierPowerW * effectiveMu * effectiveMu * normMsgPow;
  const formulaTxPowerW = carrierPowerW * (1 + effectiveMu * effectiveMu * normMsgPow);
  const totalTxPowerW = computeSamplePowerW(modulatedSamples);
  const efficiencyPct = totalTxPowerW > 0 ? (sidebandPowerW / totalTxPowerW) * 100 : 0;
  const formulaEfficiencyPct =
    sourceKind === 'sinusoid'
      ? ((effectiveMu * effectiveMu) / (2 + effectiveMu * effectiveMu)) * 100
      : (sidebandPowerW / Math.max(1e-9, formulaTxPowerW)) * 100;

  // Channel & output SNR
  const sigPassW = computeSamplePowerW(channelSignalOnly);
  const noisePassW = Math.max(1e-12, computeSamplePowerW(rxRfNoiseOnly));
  const channelSnrDb = 10 * Math.log10(Math.max(1e-9, sigPassW / noisePassW));
  const postNoiseScale =
    noiseRmsV > 1e-6
      ? (effectiveMu * effectiveMu * normMsgPow) /
        Math.max(1e-4, 1 + effectiveMu * effectiveMu * normMsgPow)
      : 1;
  const outputSnrDb =
    noiseRmsV > 1e-6
      ? 10 * Math.log10(Math.max(1e-9, (sigPassW / noisePassW) * 2 * postNoiseScale))
      : 100;

  // Slide 38 Design Rule: 1/fc << RC <= sqrt(1 - mu^2) / (mu * 2 pi fm)
  const rcMinMs = (1 / Math.max(100, carrierHz)) * 1000 * 2.2;
  const clampedMuForSlope = Math.min(0.98, Math.max(0.12, effectiveMu));
  const rcMaxMs =
    (Math.sqrt(Math.max(0.02, 1 - clampedMuForSlope * clampedMuForSlope)) /
      (clampedMuForSlope * 2 * Math.PI * Math.max(10, messageFreqHz))) *
    1000;
  const rcRecommendedMs = Math.sqrt(rcMinMs * rcMaxMs);
  const rcStatus: ConventionalAmResult['rcStatus'] =
    rcTimeMs < rcMinMs ? 'too-fast' : rcTimeMs > rcMaxMs ? 'diagonal-clipping' : 'optimal';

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
      `Baseband (W ≈ ${msgBwHz.toFixed(0)} Hz)`,
      'message',
      timeAxisSec,
      rawMsg,
      sampleRateHz,
      undefined,
      undefined,
      {
        explanation:
          'Original baseband information signal before modulation. Its peak amplitude Am and highest frequency W set the modulation index and required 2W RF bandwidth.',
        formulaTex: 'm(t),\\quad B_{\\text{base}} = W',
        keyInsight: `Peak |m(t)| = ${peakMsg.toFixed(2)} V, baseband width W ≈ ${msgBwHz.toFixed(0)} Hz.`,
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
        'Square-Law Device',
        `a1=${a1Coeff.toFixed(1)}, a2=${a2Coeff.toFixed(2)}`,
        'carrier',
        timeAxisSec,
        nonlinearRawSamples,
        sampleRateHz,
        undefined,
        undefined,
        {
          explanation:
            'Passes vi(t) through a quadratic transfer v_o = a1·vi + a2·vi². Squaring creates the wanted 2·a2·Ac·m(t)cos(ωct) product plus unwanted baseband a2·m²(t) (0..2W) and a 2fc harmonic.',
          formulaTex: 'v_o = a_1 v_i + a_2 v_i^2 \\supset a_1 A_c\\!\\left[1 + \\frac{2a_2}{a_1}m(t)\\right]\\!\\cos\\omega_c t',
          keyInsight: `ka = 2a2/a1 = ${effectiveKa.toFixed(2)} V⁻¹ → μ = ${effectiveMu.toFixed(2)}. ${hasSpectralOverlap ? 'Warning: fc ≤ 3W causes baseband m² to overlap the lower sideband!' : 'Clean separation because fc > 3W.'}`,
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
            'A sharp bandpass filter centered at fc with width 2W passes the carrier and AM sidebands while rejecting baseband m, m² (0..2W) and the 2fc harmonic.',
          formulaTex: 's_{\\text{AM}}(t) = a_1 A_c\\!\\left[1 + k_a m(t)\\right]\\cos(2\\pi f_c t)',
          keyInsight: effectiveMu > 1 ? 'Over-modulation (μ > 1): envelope crosses zero and reverses phase!' : 'Envelope tracks 1 + ka·m(t) cleanly.',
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
        `Vγ = ${diodeThresholdV.toFixed(2)} V`,
        'carrier',
        timeAxisSec,
        nonlinearRawSamples,
        sampleRateHz,
        undefined,
        undefined,
        {
          explanation:
            'Forward-biased when v1 ≥ Vγ and off when v1 < Vγ, effectively multiplying v1(t) by a square-wave switching train p(t) containing DC, fc, 3fc, 5fc harmonics.',
          formulaTex: 'v_2(t) \\approx v_1(t)\\,p(t),\\quad p(t)=\\frac{1}{2}+\\frac{2}{\\pi}\\sum_{n=1}^{\\infty}\\frac{(-1)^{n-1}}{2n-1}\\cos[2\\pi(2n-1)f_c t]',
          keyInsight: `Effective sensitivity ka = 4/(πAc) = ${effectiveKa.toFixed(2)} V⁻¹ → μ = ${effectiveMu.toFixed(2)}.`,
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
            'Extracts only the fundamental fc component from the switched half-wave train, removing baseband m(t) and odd harmonics at 3fc, 5fc.',
          formulaTex: 'v_o|_{f_c} = \\frac{A_c}{2}\\!\\left[1 + \\frac{4}{\\pi A_c}m(t)\\right]\\cos(2\\pi f_c t)',
          keyInsight: `Output carrier amplitude halves to Ac/2 = ${(carrierAmpV * 0.5).toFixed(2)} V due to the 1/2 fundamental weight of p(t).`,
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
          keyInsight: effectiveMu > 1 ? 'Over-modulated (μ > 1): envelope phase reverses.' : 'Clean positive envelope.',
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
          'Applies channel path attenuation and additive white Gaussian noise, followed by an RF/IF bandpass filter of width 2W around fc.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{AM}}(t) + n_{\\text{BPF}}(t)',
        keyInsight: noiseRmsV > 1e-6 ? `Pre-detection CNR = ${channelSnrDb.toFixed(1)} dB in BT = ${(2 * msgBwHz).toFixed(0)} Hz.` : 'Noise-free channel.',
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
          'First half of the passive Envelope Detector: the diode conducts on positive RF half-cycles (forward-biased ON) and blocks negative half-cycles (reverse-biased OFF).',
        formulaTex: 'v_{\\text{rect}}(t) = \\max\\!\\big(0,\\, r(t)\\big)',
        keyInsight: 'No local oscillator or carrier synchronization is needed—only passive rectification.',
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
          'Capacitor charges rapidly to positive carrier peaks and discharges slowly through R between peaks. RC must satisfy 1/fc ≪ RC ≤ √(1−μ²)/(μ·2πfm).',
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
          'Series DC-blocking capacitor removes the steady carrier pedestal Ac so only the zero-mean message waveform m̂(t) reaches the loudspeaker.',
        formulaTex: '\\hat{m}(t) \\propto v_{\\text{RC}}(t) - \\overline{v_{\\text{RC}}}',
        keyInsight: effectiveMu > 1 ? 'Envelope inversion (μ > 1) causes severe harmonic distortion at the detector!' : `Audio SNR = ${noiseRmsV > 1e-6 ? `${outputSnrDb.toFixed(1)} dB` : '∞'}.`,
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
    effectiveKa,
    effectiveMu,
    measuredMu,
    hasSpectralOverlap,
    messageBwHz: msgBwHz,
    bpfCenterHz: carrierHz,
    bpfBandwidthHz,
    totalTxPowerW,
    formulaTxPowerW,
    carrierPowerW,
    sidebandPowerW,
    efficiencyPct,
    formulaEfficiencyPct,
    transmissionBwHz: 2 * msgBwHz,
    channelSnrDb,
    outputSnrDb,
    rcMinMs,
    rcMaxMs,
    rcRecommendedMs,
    rcStatus,
    rcCurveMu,
    rcCurveMaxMs,
    rcCurveLowerMs,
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

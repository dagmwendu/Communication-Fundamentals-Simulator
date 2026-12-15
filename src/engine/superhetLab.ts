import { computeHilbertTransform, fillGaussianNoise } from './dsp';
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
import type { BandStationSpec, LoInjectionSide } from './receivers';

export type SuperhetModulationType =
  | 'am'
  | 'dsb-sc'
  | 'ssb-sc'
  | 'vsb'
  | 'fm'
  | 'pm';

export type SuperhetDemodulatorId =
  | 'envelope'
  | 'coherent'
  | 'squaring'
  | 'costas'
  | 'discriminator'
  | 'slope'
  | 'pll'
  | 'pm-diff-int';

export type SuperhetDemodVisualKind =
  | 'envelope'
  | 'coherent'
  | 'discriminator'
  | 'pll';

export interface ModulationMeta {
  id: SuperhetModulationType;
  label: string;
  shortLabel: string;
  defaultDemodulator: SuperhetDemodulatorId;
  supportedDemodulators: SuperhetDemodulatorId[];
  topicId: string;
  topicTitle: string;
  recommendedIfBwHz: number;
}

export interface DemodulatorMeta {
  id: SuperhetDemodulatorId;
  label: string;
  shortLabel: string;
  visualKind: SuperhetDemodVisualKind;
  purpose: string;
  formulaTex: string;
  topicId: string;
  topicTitle: string;
}

export const MODULATION_ORDER: SuperhetModulationType[] = [
  'am',
  'dsb-sc',
  'ssb-sc',
  'vsb',
  'fm',
  'pm',
];

export const MODULATION_META_MAP: Record<SuperhetModulationType, ModulationMeta> = {
  am: {
    id: 'am',
    label: 'Conventional AM',
    shortLabel: 'AM',
    defaultDemodulator: 'envelope',
    supportedDemodulators: ['envelope', 'coherent'],
    topicId: 'conventional-am',
    topicTitle: 'Conventional AM',
    recommendedIfBwHz: 1400,
  },
  'dsb-sc': {
    id: 'dsb-sc',
    label: 'DSB-SC',
    shortLabel: 'DSB-SC',
    defaultDemodulator: 'coherent',
    supportedDemodulators: ['coherent', 'squaring', 'costas'],
    topicId: 'dsb-sc',
    topicTitle: 'DSB-SC',
    recommendedIfBwHz: 1400,
  },
  'ssb-sc': {
    id: 'ssb-sc',
    label: 'SSB-SC',
    shortLabel: 'SSB-SC',
    defaultDemodulator: 'coherent',
    supportedDemodulators: ['coherent'],
    topicId: 'ssb',
    topicTitle: 'SSB',
    recommendedIfBwHz: 1000,
  },
  vsb: {
    id: 'vsb',
    label: 'VSB',
    shortLabel: 'VSB',
    defaultDemodulator: 'coherent',
    supportedDemodulators: ['coherent'],
    topicId: 'vsb',
    topicTitle: 'VSB',
    recommendedIfBwHz: 1200,
  },
  fm: {
    id: 'fm',
    label: 'FM',
    shortLabel: 'FM',
    defaultDemodulator: 'discriminator',
    supportedDemodulators: ['discriminator', 'slope', 'pll'],
    topicId: 'fm-demodulation',
    topicTitle: 'FM demodulation',
    recommendedIfBwHz: 2600,
  },
  pm: {
    id: 'pm',
    label: 'PM',
    shortLabel: 'PM',
    defaultDemodulator: 'pm-diff-int',
    supportedDemodulators: ['pm-diff-int', 'pll'],
    topicId: 'pm-and-fm',
    topicTitle: 'Phase and frequency modulation',
    recommendedIfBwHz: 2400,
  },
};

export const DEMODULATOR_ORDER: SuperhetDemodulatorId[] = [
  'envelope',
  'coherent',
  'squaring',
  'costas',
  'discriminator',
  'slope',
  'pll',
  'pm-diff-int',
];

export const DEMODULATOR_META_MAP: Record<SuperhetDemodulatorId, DemodulatorMeta> = {
  envelope: {
    id: 'envelope',
    label: 'Envelope Detector',
    shortLabel: 'Envelope',
    visualKind: 'envelope',
    purpose: 'Rectifies the IF signal and tracks its positive peaks with an RC network.',
    formulaTex: 'v_{\\text{env}}(t) \\approx A_c[1 + \\mu m(t)]',
    topicId: 'conventional-am',
    topicTitle: 'Conventional AM',
  },
  coherent: {
    id: 'coherent',
    label: 'Coherent / Product Detector',
    shortLabel: 'Coherent',
    visualKind: 'coherent',
    purpose: 'Multiplies the IF signal by a synchronized local carrier and low-pass filters.',
    formulaTex: 'y(t) = \\text{LPF}\\!\\left\\{v_{\\text{IF}}(t)\\cdot 2\\cos(2\\pi f_{\\text{IF}} t + \\phi)\\right\\}',
    topicId: 'dsb-sc',
    topicTitle: 'DSB-SC',
  },
  squaring: {
    id: 'squaring',
    label: 'Squaring-Loop Detector',
    shortLabel: 'Squaring',
    visualKind: 'coherent',
    purpose: 'Squares the suppressed-carrier IF signal to regenerate a carrier reference at 2·fIF.',
    formulaTex: 'v_{\\text{IF}}^2(t) \\xrightarrow{\\text{BPF }2f_{\\text{IF}}} \\xrightarrow{\\div 2} \\cos(2\\pi f_{\\text{IF}} t)',
    topicId: 'dsb-sc',
    topicTitle: 'DSB-SC',
  },
  costas: {
    id: 'costas',
    label: 'Costas-Loop I/Q Detector',
    shortLabel: 'Costas',
    visualKind: 'pll',
    purpose: 'Uses parallel I/Q product arms and feedback to lock onto suppressed-carrier IF phase.',
    formulaTex: 'e(t) = I(t)\\cdot Q(t) \\propto \\sin(2\\theta_e)',
    topicId: 'dsb-sc',
    topicTitle: 'DSB-SC',
  },
  discriminator: {
    id: 'discriminator',
    label: 'Limiter + Linear d/dt Discriminator',
    shortLabel: 'Discrim.',
    visualKind: 'discriminator',
    purpose: 'Limits amplitude variations, converts frequency deviation to AM via differentiation, and detects the envelope.',
    formulaTex: 'H_1(f) = j2\\pi\\!\\left[f - \\left(f_{\\text{IF}} - \\tfrac{B_{\\text{IF}}}{2}\\right)\\right]',
    topicId: 'fm-demodulation',
    topicTitle: 'FM demodulation',
  },
  slope: {
    id: 'slope',
    label: 'Detuned RLC Slope Detector',
    shortLabel: 'Slope RLC',
    visualKind: 'discriminator',
    purpose: 'Places a resonant tank slightly off fIF so frequency variations map along its filter slope.',
    formulaTex: 'v_{\\text{env}}(t) \\approx |H_{\\text{tank}}(f_i(t))|',
    topicId: 'fm-demodulation',
    topicTitle: 'FM demodulation',
  },
  pll: {
    id: 'pll',
    label: 'Phase-Locked Loop (PLL) Detector',
    shortLabel: 'PLL',
    visualKind: 'pll',
    purpose: 'Tracks the IF signal phase with a VCO; the loop control voltage follows instantaneous frequency.',
    formulaTex: 'v_c(t) = \\frac{k_f}{k_v}\\,m(t)',
    topicId: 'fm-demodulation',
    topicTitle: 'FM demodulation',
  },
  'pm-diff-int': {
    id: 'pm-diff-int',
    label: 'Differentiator + Envelope + Integrator',
    shortLabel: 'PM Det.',
    visualKind: 'discriminator',
    purpose: 'Differentiates PM to AM, detects the envelope, blocks DC, and integrates to recover phase.',
    formulaTex: '\\hat{m}(t) \\propto \\int \\text{Env}\\!\\left\\{\\tfrac{d}{dt}v_{\\text{IF}}(t)\\right\\} dt',
    topicId: 'pm-and-fm',
    topicTitle: 'Phase and frequency modulation',
  },
};

export function isDemodulatorCompatible(
  mod: SuperhetModulationType,
  demod: SuperhetDemodulatorId,
): boolean {
  return MODULATION_META_MAP[mod].supportedDemodulators.includes(demod);
}

export function getLearnMoreTopic(
  mod: SuperhetModulationType,
  demod: SuperhetDemodulatorId,
): { topicId: string; topicTitle: string } {
  if (mod === 'ssb-sc' && demod === 'coherent') {
    return { topicId: 'ssb', topicTitle: 'SSB' };
  }
  if (mod === 'vsb' && demod === 'coherent') {
    return { topicId: 'vsb', topicTitle: 'VSB' };
  }
  if (mod === 'am' && demod === 'coherent') {
    return { topicId: 'conventional-am', topicTitle: 'Conventional AM' };
  }
  if (mod === 'pm' && demod === 'pll') {
    return { topicId: 'pm-and-fm', topicTitle: 'Phase and frequency modulation' };
  }
  return {
    topicId: DEMODULATOR_META_MAP[demod].topicId,
    topicTitle: DEMODULATOR_META_MAP[demod].topicTitle,
  };
}

export interface SuperhetLabParams {
  // Incoming modulation & selectable demodulator
  modulationType: SuperhetModulationType;
  demodulatorId: SuperhetDemodulatorId;
  amModIndex: number; // 0.2 .. 1.4
  ssbSideband: 'usb' | 'lsb';
  vsbVestigeFrac: number; // 0.1 .. 0.45
  fmPeakDevHz: number; // 200 .. 1100 Hz
  pmModIndexRad: number; // 0.4 .. 3.0 rad

  // Baseband message source
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  customAudioSamples?: Float32Array | null;

  // Antenna & received RF band
  wantedAmpV: number;
  adjacentAmpV: number;
  imageAmpV: number;
  stationSepHz: number;
  noiseRmsV: number;
  rfFadingEnabled: boolean;

  // RF Preselector
  tunedCarrierHz: number;
  rfTuneOffsetHz: number;
  rfSelectivity: number; // 0.1 (wide) .. 1.0 (sharp)
  rfFilterOrder: 2 | 4 | 6;
  rfPassbandRippleDb: number; // 0 .. 3 dB

  // Local oscillator (separate branch)
  ifFreqHz: number; // 2500 .. 6000 Hz (default 4000)
  injectionSide: LoInjectionSide;
  loManualOffsetHz: number; // -1500 .. +1500 Hz
  loAmpV: number; // 0.3 .. 2.0 V

  // Mixer
  mixerConversionGain: number; // 0.4 .. 2.0
  loLeakageEnabled: boolean;

  // IF Filter & Amplifier
  ifCenterOffsetHz: number; // -1500 .. +1500 Hz
  ifBandwidthHz: number; // 400 .. 3800 Hz
  ifFilterOrder: 2 | 4 | 6 | 8;
  ifGainDb: number; // -6 .. +12 dB
  ifCompressionEnabled: boolean;

  // AGC Feedback Control Loop
  agcEnabled: boolean;
  agcAttackMs: number; // 1 .. 20 ms
  agcReleaseMs: number; // 4 .. 45 ms
  agcTargetV: number; // 0.4 .. 1.6 V
  agcMinGainDb: number; // -20 .. 0 dB
  agcMaxGainDb: number; // 6 .. 32 dB
  agcFadeDepthDb: number; // 0 .. 24 dB
  agcBurstDb: number; // 0 .. 12 dB

  // Demodulator & Audio
  detectorTimeConstScale: number; // 0.25 .. 4.0 (envelope RC)
  detectorNonidealEnabled: boolean; // diode drop
  detPhaseErrDeg: number; // -180 .. +180 (coherent)
  detFreqErrHz: number; // -250 .. +250 (coherent)
  fmLimiterEnabled: boolean; // discriminator/slope/PLL limiter
  pllBandwidthHz: number; // 150 .. 1400 Hz (PLL / Costas)
  audioLpfCutoffHz: number; // 250 .. 2500 Hz
  audioOutputGain: number; // 0.4 .. 2.0

  // Display mode / optional realistic AM preset reference
  realisticAmPreset: boolean;
  seed?: number;
}

export const DEFAULT_SUPERHET_LAB_PARAMS: SuperhetLabParams = {
  modulationType: 'am',
  demodulatorId: 'envelope',
  amModIndex: 0.65,
  ssbSideband: 'usb',
  vsbVestigeFrac: 0.25,
  fmPeakDevHz: 600,
  pmModIndexRad: 1.4,

  sourceKind: 'sinusoid',
  messageFreqHz: 240,
  messageAmpV: 1.0,
  customAudioSamples: null,

  wantedAmpV: 1.0,
  adjacentAmpV: 0.85,
  imageAmpV: 0.95,
  stationSepHz: 2500,
  noiseRmsV: 0.02,
  rfFadingEnabled: false,

  tunedCarrierHz: 9000,
  rfTuneOffsetHz: 0,
  rfSelectivity: 0.35,
  rfFilterOrder: 4,
  rfPassbandRippleDb: 0,

  ifFreqHz: 4000,
  injectionSide: 'high-side',
  loManualOffsetHz: 0,
  loAmpV: 1.0,

  mixerConversionGain: 1.0,
  loLeakageEnabled: false,

  ifCenterOffsetHz: 0,
  ifBandwidthHz: 1400,
  ifFilterOrder: 6,
  ifGainDb: 0,
  ifCompressionEnabled: false,

  agcEnabled: true,
  agcAttackMs: 4,
  agcReleaseMs: 12,
  agcTargetV: 1.0,
  agcMinGainDb: -16,
  agcMaxGainDb: 22,
  agcFadeDepthDb: 12,
  agcBurstDb: 6.4,

  detectorTimeConstScale: 1.0,
  detectorNonidealEnabled: false,
  detPhaseErrDeg: 0,
  detFreqErrHz: 0,
  fmLimiterEnabled: true,
  pllBandwidthHz: 650,
  audioLpfCutoffHz: 900,
  audioOutputGain: 1.0,

  realisticAmPreset: false,
  seed: 901,
};

export interface SuperhetDemodTransferCurve {
  title: string;
  xLabel: string;
  yLabel: string;
  xUnit: string;
  yUnit: string;
  series: {
    label: string;
    role: 'theory' | 'modulated' | 'recovered' | 'noise' | 'carrier';
    x: number[];
    y: number[];
    dashed?: boolean;
  }[];
  xRange?: [number, number];
  yRange?: [number, number];
}

export interface SuperhetLabResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  stations: BandStationSpec[];

  // Active modulation / demodulator metadata
  modulationType: SuperhetModulationType;
  demodulatorId: SuperhetDemodulatorId;
  activeDemodLabel: string;
  activeDemodShortLabel: string;
  activeDemodPurpose: string;
  activeDemodFormulaTex: string;
  demodVisualKind: SuperhetDemodVisualKind;
  isCompatible: boolean;
  demodWarning: string | null;
  learnMoreTopicId: string;
  learnMoreTopicTitle: string;
  sidebandInvertedAtIf: boolean;

  // Key frequencies
  wantedCarrierHz: number;
  rfCenterHz: number;
  ifFreqHz: number;
  ifCenterActualHz: number;
  loNominalHz: number;
  loFreqHz: number;
  imageFreqRawHz: number;
  imageFreqHz: number;
  lowSideImageOutOfRange: boolean;
  mixerSumFreqHz: number;
  mixerDiffFreqHz: number;
  ifLandingErrorHz: number;

  // Filter characteristics
  rfFilterBandwidthHz: number;
  ifBandwidthHz: number;
  rfFilterCurveFreqHz: Float32Array;
  rfFilterCurveMag: Float32Array;
  ifFilterCurveMag: Float32Array;

  // Signal arrays for inspector & comparison
  antennaSamples: Float32Array;
  rfFilteredSamples: Float32Array;
  loSamples: Float32Array;
  loFreqAxisHz: Float32Array;
  loMagV: Float32Array;
  mixerSamples: Float32Array;
  ifFilteredSamples: Float32Array;
  demodRawSamples: Float32Array; // pre-DC-block / pre-LPF demodulator output
  detectorBeforeDcSamples: Float32Array;
  detectorAfterDcSamples: Float32Array;
  messageSamples: Float32Array;
  recoveredSamples: Float32Array;
  recoveredFreqHz: Float32Array;
  recoveredMagV: Float32Array;
  ifEnvelopeSamples: Float32Array;
  demodTransferCurve: SuperhetDemodTransferCurve | null;

  // Metrics
  imageRejectionDb: number;
  formulaImageRejectionDb: number;
  adjacentRejectionDb: number;
  wantedPassbandLossDb: number;
  measuredImageLeakageRatio: number;
  outputSnrDb: number;
  outputCorrelation: number;
  ifSnrDb: number;
  detectorRipplePct: number;
  agcAppliedGainDb: number;
  pllFinalPhaseErrDeg: number | null;
  squarerPeakHz: number | null;

  // Dynamic AGC control loop response (0..50 ms)
  agcTimeMs: number[];
  agcRfEnvelopeV: number[];
  agcControlVoltageV: number[];
  agcIfWithGainV: number[];
  agcIfNoGainV: number[];
  agcGainDb: number[];

  // Optional physical display values (for MW AM reference mode)
  displayScaleLabel: string;
  displayFcText: string;
  displayIfText: string;
  displayLoText: string;
  displayImageText: string;
}

function makeStage(
  id: string,
  label: string,
  subtitle: string,
  role: StageChainEntry['role'],
  timeAxisSec: Float32Array,
  samples: Float32Array,
  sampleRateHz: number,
  explanation: string,
  formulaTex: string,
  keyInsight?: string,
  envelopeUpper?: Float32Array,
  envelopeLower?: Float32Array,
): StageChainEntry {
  const { freqHz, magV } = computeStageSpectrum(samples, sampleRateHz);
  const powerW = computeSamplePowerW(samples);
  return {
    id,
    label,
    subtitle,
    role,
    timeAxisSec,
    timeSamples: samples,
    envelopeUpper,
    envelopeLower,
    freqHz,
    magV,
    rmsV: Math.sqrt(Math.max(0, powerW)),
    powerW,
    explanation,
    formulaTex,
    keyInsight,
  };
}

function computeSnrAndCorr(
  refClean: Float32Array,
  testSig: Float32Array,
): { snrDb: number; corr: number } {
  const n = Math.min(refClean.length, testSig.length);
  const i0 = Math.floor(n * 0.14);
  const i1 = Math.floor(n * 0.88);
  let dot = 0;
  let refSq = 0;
  let testSq = 0;
  for (let i = i0; i < i1; i++) {
    dot += refClean[i] * testSig[i];
    refSq += refClean[i] * refClean[i];
    testSq += testSig[i] * testSig[i];
  }
  const corr =
    refSq > 1e-12 && testSq > 1e-12
      ? dot / Math.sqrt(refSq * testSq)
      : 0;
  // Positive-only scale for SNR when checking polarity inversion/mismatch?
  // Allow signed fit for coherent 180° carrier recovery ambiguity only on squaring/costas externally;
  // here keep signed dot/refSq for standard waveform fidelity SNR.
  const scale = refSq > 1e-12 ? Math.max(0, dot / refSq) : 1;
  let errSq = 0;
  let scaledRefSq = 0;
  for (let i = i0; i < i1; i++) {
    const s = (scale > 0.02 ? scale : 1) * refClean[i];
    const d = testSig[i] - s;
    errSq += d * d;
    scaledRefSq += s * s;
  }
  const snrDb =
    errSq < 1e-10
      ? 55
      : Math.max(-15, Math.min(55, 10 * Math.log10(Math.max(1e-9, scaledRefSq / errSq))));
  return { snrDb, corr };
}

function removeMean(sig: Float32Array, i0: number, i1: number): Float32Array {
  let m = 0;
  for (let i = i0; i < i1; i++) m += sig[i];
  m /= Math.max(1, i1 - i0);
  const out = new Float32Array(sig.length);
  for (let i = 0; i < sig.length; i++) out[i] = sig[i] - m;
  return out;
}

function applyHardLimiter(samples: Float32Array, targetAmp: number): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  const softK = Math.max(0.05, targetAmp * 0.12);
  for (let i = 0; i < n; i++) {
    out[i] = targetAmp * Math.tanh(samples[i] / softK);
  }
  return out;
}

function runEnvelopeDetector(
  ifSamples: Float32Array,
  sampleRateHz: number,
  audioLpfCutoffHz: number,
  rcScale: number,
  diodeDropV: number,
): { envRaw: Float32Array; envAfterDc: Float32Array; audioOut: Float32Array; ripplePct: number } {
  const n = ifSamples.length;
  const dt = 1 / sampleRateHz;

  const rect = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = ifSamples[i] - diodeDropV;
    rect[i] = v > 0 ? v : 0;
  }

  const baseRcSec = Math.max(1.2e-4, 0.35 / Math.max(120, audioLpfCutoffHz));
  const rcSec = Math.max(4e-5, Math.min(0.015, baseRcSec * rcScale));
  const decay = Math.exp(-dt / rcSec);
  const envRaw = new Float32Array(n);
  let vc = 0;
  for (let i = 0; i < n; i++) {
    vc = rect[i] >= vc ? rect[i] : vc * decay;
    envRaw[i] = vc;
  }

  const s0 = Math.floor(n * 0.12);
  const s1 = Math.floor(n * 0.9);
  const envAfterDc = removeMean(envRaw, s0, s1);

  const highFreqRipple = applyFrequencyDomainFilter(envAfterDc, sampleRateHz, (f) => {
    const af = Math.abs(f);
    return { re: af > Math.max(1800, audioLpfCutoffHz * 1.4) ? 1 : 0, im: 0 };
  });
  const envRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(envAfterDc.slice(s0, s1))));
  const ripRms = Math.sqrt(Math.max(0, computeSamplePowerW(highFreqRipple.slice(s0, s1))));
  const ripplePct = Math.min(100, (ripRms / envRms) * 100);

  const audioOut = applyFrequencyDomainFilter(envAfterDc, sampleRateHz, (f) => {
    const r = Math.abs(f) / Math.max(180, audioLpfCutoffHz);
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 6)), im: 0 };
  });

  return { envRaw, envAfterDc, audioOut, ripplePct };
}

function runAudioLpf(sig: Float32Array, sampleRateHz: number, cutoffHz: number): Float32Array {
  return applyFrequencyDomainFilter(sig, sampleRateHz, (f) => {
    const r = Math.abs(f) / Math.max(180, cutoffHz);
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 6)), im: 0 };
  });
}

function estimateIfRipplePct(
  preDc: Float32Array,
  sampleRateHz: number,
  audioLpfCutoffHz: number,
): number {
  const s0 = Math.floor(preDc.length * 0.12);
  const s1 = Math.floor(preDc.length * 0.9);
  const ac = removeMean(preDc, s0, s1);
  const hf = applyFrequencyDomainFilter(ac, sampleRateHz, (f) => ({
    re: Math.abs(f) > Math.max(1800, audioLpfCutoffHz * 1.4) ? 1 : 0,
    im: 0,
  }));
  const rms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(ac.slice(s0, s1))));
  const rip = Math.sqrt(Math.max(0, computeSamplePowerW(hf.slice(s0, s1))));
  return Math.min(100, (rip / rms) * 100);
}

function synthesizeWantedModulatedSignal(
  mod: SuperhetModulationType,
  msgNorm: Float32Array,
  timeAxisSec: Float32Array,
  sampleRateHz: number,
  carrierHz: number,
  ampV: number,
  p: SuperhetLabParams,
): Float32Array {
  const n = msgNorm.length;
  const dt = 1 / sampleRateHz;
  const out = new Float32Array(n);

  if (mod === 'am') {
    const mu = Math.max(0.15, Math.min(1.5, p.amModIndex));
    for (let i = 0; i < n; i++) {
      out[i] = ampV * (1 + mu * msgNorm[i]) * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
    }
    return out;
  }

  if (mod === 'dsb-sc') {
    for (let i = 0; i < n; i++) {
      out[i] = ampV * msgNorm[i] * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
    }
    return out;
  }

  if (mod === 'ssb-sc') {
    const hilb = new Float32Array(n);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeHilbertTransform(msgNorm, hilb, wRe, wIm);
    const sign = p.ssbSideband === 'usb' ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const ang = 2 * Math.PI * carrierHz * timeAxisSec[i];
      out[i] = ampV * (msgNorm[i] * Math.cos(ang) + sign * hilb[i] * Math.sin(ang));
    }
    return out;
  }

  if (mod === 'vsb') {
    const dsb = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      dsb[i] = ampV * msgNorm[i] * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i]);
    }
    const vestigeHz = Math.max(120, p.vsbVestigeFrac * Math.max(p.messageFreqHz * 2.2, 480));
    return applyFrequencyDomainFilter(dsb, sampleRateHz, (f) => {
      const af = Math.abs(f);
      const offset = af - carrierHz; // >0 USB, <0 LSB
      let h = 0.5;
      if (offset >= vestigeHz) h = 1.0;
      else if (offset <= -vestigeHz) h = 0.0;
      else h = 0.5 * (1 + Math.sin((Math.PI * offset) / (2 * vestigeHz)));
      return { re: h * 2, im: 0 };
    });
  }

  if (mod === 'fm') {
    const kf = Math.max(100, p.fmPeakDevHz);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      phase += 2 * Math.PI * kf * msgNorm[i] * dt;
      out[i] = ampV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i] + phase);
    }
    return out;
  }

  // PM
  const kp = Math.max(0.2, p.pmModIndexRad);
  for (let i = 0; i < n; i++) {
    out[i] = ampV * Math.cos(2 * Math.PI * carrierHz * timeAxisSec[i] + kp * msgNorm[i]);
  }
  return out;
}

/**
 * Computes the complete, self-consistent Superheterodyne Receiver DSP simulation.
 * Every 3D component, demodulator subsystem, signal-chain plot, audio buffer, and
 * numerical readout derives directly from the actual IF filter output.
 */
export function evaluateSuperhetLab(rawParams: Partial<SuperhetLabParams> = {}): SuperhetLabResult {
  const p: SuperhetLabParams = { ...DEFAULT_SUPERHET_LAB_PARAMS, ...rawParams };
  const n = 4096;
  const sampleRateHz = 65536; // Nyquist = 32768 Hz, df = 16 Hz
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const ifFreqHz = Math.max(2000, Math.min(6000, p.ifFreqHz));
  const wantedCarrierHz = p.tunedCarrierHz;
  const rfCenterHz = Math.max(1000, Math.min(28000, wantedCarrierHz + p.rfTuneOffsetHz));

  const loNominalHz =
    p.injectionSide === 'high-side'
      ? wantedCarrierHz + ifFreqHz
      : Math.max(500, wantedCarrierHz - ifFreqHz);
  const loFreqHz = Math.max(500, Math.min(28000, loNominalHz + p.loManualOffsetHz));
  const sidebandInvertedAtIf = loFreqHz > wantedCarrierHz;

  const imageFreqRawHz =
    p.injectionSide === 'high-side'
      ? wantedCarrierHz + 2 * ifFreqHz
      : wantedCarrierHz - 2 * ifFreqHz;
  const lowSideImageOutOfRange = p.injectionSide === 'low-side' && imageFreqRawHz < 500;
  const imageFreqHz = Math.max(500, imageFreqRawHz);

  const mixerSumFreqHz = wantedCarrierHz + loFreqHz;
  const mixerDiffFreqHz = Math.abs(wantedCarrierHz - loFreqHz);
  const ifLandingErrorHz = mixerDiffFreqHz - ifFreqHz;
  const ifCenterActualHz = Math.max(1000, Math.min(12000, ifFreqHz + p.ifCenterOffsetHz));

  const compatible = isDemodulatorCompatible(p.modulationType, p.demodulatorId);
  const demodMeta = DEMODULATOR_META_MAP[p.demodulatorId];
  const learnMore = getLearnMoreTopic(p.modulationType, p.demodulatorId);

  // Baseband message synthesis
  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind: p.sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz: p.messageFreqHz,
    messageAmpV: p.messageAmpV,
    customAudioSamples: p.customAudioSamples ?? null,
  });

  let meanM = 0;
  let peakM = 1e-6;
  for (let i = 0; i < n; i++) meanM += rawMsg[i];
  meanM /= n;
  const msgClean = new Float32Array(n);
  const msgNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    msgClean[i] = rawMsg[i] - meanM;
    const a = Math.abs(msgClean[i]);
    if (a > peakM) peakM = a;
  }
  for (let i = 0; i < n; i++) msgNorm[i] = msgClean[i] / peakM;

  // Multi-station antenna band: wanted + adjacent channel(s) + explicit image station
  const sep = Math.max(1200, Math.min(5000, p.stationSepHz));
  const stations: BandStationSpec[] = [
    {
      freqHz: wantedCarrierHz,
      label: `Wanted ${(wantedCarrierHz / 1000).toFixed(1)}k (${MODULATION_META_MAP[p.modulationType].shortLabel})`,
      toneHz: p.messageFreqHz,
      ampV: p.wantedAmpV,
      isWanted: true,
      isImage: false,
    },
  ];

  const adjCandidates = [wantedCarrierHz - sep, wantedCarrierHz + sep];
  adjCandidates.forEach((fAdj, idx) => {
    if (fAdj < 1200 || fAdj > 27500) return;
    if (Math.abs(fAdj - imageFreqHz) < 650 && !lowSideImageOutOfRange) return;
    stations.push({
      freqHz: fAdj,
      label: `Adj ${idx === 0 ? '−' : '+'} ${(fAdj / 1000).toFixed(1)}k`,
      toneHz: idx === 0 ? 320 : 384,
      ampV: p.adjacentAmpV,
      isWanted: false,
      isImage: false,
    });
  });

  if (!lowSideImageOutOfRange && imageFreqHz >= 500 && imageFreqHz <= 27500) {
    stations.push({
      freqHz: imageFreqHz,
      label: `Image ${(imageFreqHz / 1000).toFixed(1)}k`,
      toneHz: 496,
      ampV: p.imageAmpV,
      isWanted: false,
      isImage: true,
    });
  }

  // Synthesize wanted RF signal using the selected modulation scheme
  const wantedBaseRf = synthesizeWantedModulatedSignal(
    p.modulationType,
    msgNorm,
    timeAxisSec,
    sampleRateHz,
    wantedCarrierHz,
    p.wantedAmpV,
    p,
  );

  const antennaCleanWantedOnly = new Float32Array(n);
  const antennaAdjacentOnly = new Float32Array(n);
  const antennaImageOnly = new Float32Array(n);
  const antennaRf = new Float32Array(n);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, p.noiseRmsV, p.seed ?? 901, 0);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const fadeMul = p.rfFadingEnabled ? 0.65 + 0.35 * Math.cos(2 * Math.PI * 24 * t) : 1.0;
    const wantedVal = fadeMul * wantedBaseRf[i];
    antennaCleanWantedOnly[i] = wantedVal;

    let sum = wantedVal + noiseVec[i];
    let adjSum = 0;
    let imgSum = 0;
    for (const st of stations) {
      if (st.isWanted) continue;
      const stVal =
        st.ampV *
        (1 + 0.55 * Math.cos(2 * Math.PI * st.toneHz * t)) *
        Math.cos(2 * Math.PI * st.freqHz * t);
      sum += stVal;
      if (st.isImage) imgSum += stVal;
      else adjSum += stVal;
    }
    antennaRf[i] = sum;
    antennaImageOnly[i] = imgSum;
    antennaAdjacentOnly[i] = adjSum;
  }

  // Stage 2: Tunable RF Preselector centered at rfCenterHz
  const rfHalfBwHz = 16500 - Math.max(0.05, Math.min(1.0, p.rfSelectivity)) * 14300;
  const rfFilterBandwidthHz = 2 * rfHalfBwHz;
  const rippleLin = Math.max(0, Math.min(3, p.rfPassbandRippleDb));
  const rfOrder = p.rfFilterOrder;
  const rfFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - rfCenterHz) / Math.max(400, rfHalfBwHz);
    const butter = 1 / Math.sqrt(1 + Math.pow(d, rfOrder));
    let rippleFactor = 1.0;
    if (rippleLin > 0.01 && d <= 1.2) {
      const rippleDb = -rippleLin * 0.5 * (1 - Math.cos(Math.min(1, d) * Math.PI * 3));
      rippleFactor = Math.pow(10, rippleDb / 20);
    }
    return { re: butter * rippleFactor, im: 0 };
  };

  const rfFiltered = applyFrequencyDomainFilter(antennaRf, sampleRateHz, rfFilterFn);
  const rfFilteredWantedOnly = applyFrequencyDomainFilter(antennaCleanWantedOnly, sampleRateHz, rfFilterFn);
  const rfFilteredImageOnly = applyFrequencyDomainFilter(antennaImageOnly, sampleRateHz, rfFilterFn);
  const rfFilteredAdjacentOnly = applyFrequencyDomainFilter(antennaAdjacentOnly, sampleRateHz, rfFilterFn);
  const rfFilteredNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, rfFilterFn);

  const imgGain = rfFilterFn(imageFreqHz).re;
  const formulaImageRejectionDb = -20 * Math.log10(Math.max(1e-5, imgGain));
  const imgInPow = computeSamplePowerW(antennaImageOnly);
  const imgOutPow = computeSamplePowerW(rfFilteredImageOnly);
  const imageRejectionDb =
    imgInPow > 1e-9
      ? Math.max(0, 10 * Math.log10(imgInPow / Math.max(1e-12, imgOutPow)))
      : formulaImageRejectionDb;

  const adjInPow = computeSamplePowerW(antennaAdjacentOnly);
  const adjOutPow = computeSamplePowerW(rfFilteredAdjacentOnly);
  const adjacentRejectionDb =
    adjInPow > 1e-9
      ? Math.max(0, 10 * Math.log10(adjInPow / Math.max(1e-12, adjOutPow)))
      : 0;

  const wantedInPow = computeSamplePowerW(antennaCleanWantedOnly);
  const wantedOutPow = computeSamplePowerW(rfFilteredWantedOnly);
  const wantedPassbandLossDb =
    wantedInPow > 1e-9
      ? Math.max(0, 10 * Math.log10(wantedInPow / Math.max(1e-12, wantedOutPow)))
      : 0;

  // Separate Local Oscillator Branch
  const loSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    loSamples[i] = p.loAmpV * Math.cos(2 * Math.PI * loFreqHz * timeAxisSec[i]);
  }
  const { freqHz: loFreqAxisHz, magV: loMagV } = computeStageSpectrum(loSamples, sampleRateHz);

  // Stage 3: Mixer v_M(t) = g_mix * v_RF(t) * (2 * A_LO cos(2π f_LO t)) + optional LO leakage
  const mixerOut = new Float32Array(n);
  const mixerWantedOnly = new Float32Array(n);
  const mixerImageOnly = new Float32Array(n);
  const mixerNoiseOnly = new Float32Array(n);
  const mixerAdjOnly = new Float32Array(n);
  const gMix = p.mixerConversionGain;
  const leakAmp = p.loLeakageEnabled ? 0.35 * p.loAmpV : 0;

  for (let i = 0; i < n; i++) {
    const loDrive = 2 * loSamples[i];
    const leak = leakAmp * Math.cos(2 * Math.PI * loFreqHz * timeAxisSec[i]);
    mixerOut[i] = gMix * rfFiltered[i] * loDrive + leak;
    mixerWantedOnly[i] = gMix * rfFilteredWantedOnly[i] * loDrive;
    mixerImageOnly[i] = gMix * rfFilteredImageOnly[i] * loDrive;
    mixerAdjOnly[i] = gMix * rfFilteredAdjacentOnly[i] * loDrive;
    mixerNoiseOnly[i] = gMix * rfFilteredNoiseOnly[i] * loDrive;
  }

  // Stage 4: Fixed-center IF Band-pass Filter + IF Amplifier (+ AGC)
  const ifHalfBwHz = Math.max(180, p.ifBandwidthHz * 0.5);
  const ifOrder = p.ifFilterOrder;
  const ifFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - ifCenterActualHz) / ifHalfBwHz;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, ifOrder)), im: 0 };
  };

  let ifOut = applyFrequencyDomainFilter(mixerOut, sampleRateHz, ifFilterFn);
  const ifWantedOnly = applyFrequencyDomainFilter(mixerWantedOnly, sampleRateHz, ifFilterFn);
  const ifImageOnly = applyFrequencyDomainFilter(mixerImageOnly, sampleRateHz, ifFilterFn);
  const ifAdjOnly = applyFrequencyDomainFilter(mixerAdjOnly, sampleRateHz, ifFilterFn);
  const ifNoiseOnly = applyFrequencyDomainFilter(mixerNoiseOnly, sampleRateHz, ifFilterFn);

  const manualIfLin = Math.pow(10, p.ifGainDb / 20);
  for (let i = 0; i < n; i++) ifOut[i] *= manualIfLin;

  let agcAppliedGainDb = 0;
  if (p.agcEnabled) {
    const ifRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(ifOut)));
    const targetIfRms = 0.72 * p.agcTargetV;
    const minLin = Math.pow(10, p.agcMinGainDb / 20);
    const maxLin = Math.pow(10, p.agcMaxGainDb / 20);
    const agcScale = Math.max(minLin, Math.min(maxLin, targetIfRms / ifRms));
    agcAppliedGainDb = 20 * Math.log10(Math.max(1e-6, agcScale));
    for (let i = 0; i < n; i++) ifOut[i] *= agcScale;
  }

  if (p.ifCompressionEnabled) {
    const clipLvl = 1.25;
    for (let i = 0; i < n; i++) {
      ifOut[i] = clipLvl * Math.tanh(ifOut[i] / clipLvl);
    }
  }

  // Approximate envelope upper/lower for IF waveform plot
  const ifEnvelopeSamples = new Float32Array(n);
  const ifEnvNeg = new Float32Array(n);
  let eVal = 0;
  const eDecay = Math.exp(-dt / 0.00055);
  for (let i = 0; i < n; i++) {
    const av = Math.abs(ifOut[i]);
    eVal = av >= eVal ? av : eVal * eDecay;
    ifEnvelopeSamples[i] = eVal;
    ifEnvNeg[i] = -eVal;
  }

  // Filter overlay curves
  const specProbe = computeStageSpectrum(antennaRf, sampleRateHz);
  const rfFilterCurveFreqHz = specProbe.freqHz;
  const rfFilterCurveMag = new Float32Array(rfFilterCurveFreqHz.length);
  const ifFilterCurveMag = new Float32Array(rfFilterCurveFreqHz.length);
  for (let i = 0; i < rfFilterCurveFreqHz.length; i++) {
    const f = rfFilterCurveFreqHz[i];
    rfFilterCurveMag[i] = rfFilterFn(f).re;
    ifFilterCurveMag[i] = ifFilterFn(f).re;
  }

  // =========================================================================
  // Stage 5: SELECTABLE DEMODULATOR — fed STRICTLY from actual `ifOut`!
  // =========================================================================
  const s0 = Math.floor(n * 0.12);
  const s1 = Math.floor(n * 0.9);
  const idealRefRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(msgClean.slice(s0, s1))));

  let demodRawSamples: Float32Array = new Float32Array(n);
  let detectorBeforeDcSamples: Float32Array = new Float32Array(n);
  let detectorAfterDcSamples: Float32Array = new Float32Array(n);
  let rawAudioOut: Float32Array = new Float32Array(n);
  let ripplePct = 0;
  let demodTransferCurve: SuperhetDemodTransferCurve | null = null;
  let pllFinalPhaseErrDeg: number | null = null;
  let squarerPeakHz: number | null = null;
  let scaleReference = 1.0;

  if (p.demodulatorId === 'envelope') {
    const diodeDropV = p.detectorNonidealEnabled ? 0.16 : 0;
    const res = runEnvelopeDetector(
      ifOut,
      sampleRateHz,
      p.audioLpfCutoffHz,
      p.detectorTimeConstScale,
      diodeDropV,
    );
    demodRawSamples = res.envRaw;
    detectorBeforeDcSamples = res.envRaw;
    detectorAfterDcSamples = res.envAfterDc;
    rawAudioOut = res.audioOut;
    ripplePct = res.ripplePct;

    // Reference nominal scale from ideal carrier/AM depth so attenuation/fading/mismatch stay honest!
    const cleanRef = runEnvelopeDetector(
      ifWantedOnly,
      sampleRateHz,
      Math.max(p.messageFreqHz * 2.5, msgBwHz * 1.5, 900),
      1.0,
      0,
    );
    const cleanDetRms = Math.sqrt(Math.max(1e-6, computeSamplePowerW(cleanRef.audioOut.slice(s0, s1))));
    // Avoid amplifying near-zero FM/PM constant-envelope residual noise into fake signal!
    scaleReference =
      p.modulationType === 'am'
        ? Math.min(8, idealRefRms / Math.max(0.05, cleanDetRms))
        : 1.5;

    // Envelope diode transfer characteristic
    const xs: number[] = [];
    const ys: number[] = [];
    const drop = p.detectorNonidealEnabled ? 0.16 : 0;
    for (let x = -1.5; x <= 1.501; x += 0.1) {
      xs.push(Number(x.toFixed(2)));
      ys.push(Number(Math.max(0, x - drop).toFixed(3)));
    }
    demodTransferCurve = {
      title: 'Diode Envelope Rectifier Characteristic',
      xLabel: 'Input v_IF (V)',
      yLabel: 'Rectified v_d (V)',
      xUnit: 'V',
      yUnit: 'V',
      series: [{ label: 'v_d = max(0, v_IF − V_γ)', role: 'theory', x: xs, y: ys }],
      xRange: [-1.5, 1.5],
      yRange: [0, 1.6],
    };
  } else if (p.demodulatorId === 'coherent') {
    const phiRad = (p.detPhaseErrDeg * Math.PI) / 180;
    const fLoDet = ifFreqHz + p.detFreqErrHz;
    const mixed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      mixed[i] = ifOut[i] * 2 * Math.cos(2 * Math.PI * fLoDet * timeAxisSec[i] + phiRad);
    }
    demodRawSamples = mixed;
    detectorBeforeDcSamples = mixed;
    detectorAfterDcSamples = removeMean(mixed, s0, s1);
    ripplePct = estimateIfRipplePct(mixed, sampleRateHz, p.audioLpfCutoffHz);
    rawAudioOut = runAudioLpf(detectorAfterDcSamples, sampleRateHz, p.audioLpfCutoffHz);

    // Honest coherent scale computed with zero phase/freq error on wanted signal (so cos(phi) truly scales!)
    const refMix = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      refMix[i] = ifWantedOnly[i] * 2 * Math.cos(2 * Math.PI * ifFreqHz * timeAxisSec[i]);
    }
    const refLpf = runAudioLpf(removeMean(refMix, s0, s1), sampleRateHz, Math.max(900, p.audioLpfCutoffHz));
    const refRmsC = Math.sqrt(Math.max(1e-6, computeSamplePowerW(refLpf.slice(s0, s1))));
    scaleReference =
      p.modulationType === 'fm' || p.modulationType === 'pm'
        ? 1.0
        : Math.min(8, idealRefRms / Math.max(0.05, refRmsC));

    // Coherent phase-error gain curve cos(φ)
    const xs: number[] = [];
    const ys: number[] = [];
    for (let deg = -180; deg <= 180; deg += 10) {
      xs.push(deg);
      ys.push(Number(Math.cos((deg * Math.PI) / 180).toFixed(3)));
    }
    demodTransferCurve = {
      title: 'Coherent Detector Gain vs Phase Error φ',
      xLabel: 'Phase error φ (deg)',
      yLabel: 'Normalized gain',
      xUnit: '°',
      yUnit: '×',
      series: [{ label: 'cos(φ)', role: 'theory', x: xs, y: ys }],
      xRange: [-180, 180],
      yRange: [-1.1, 1.1],
    };
  } else if (p.demodulatorId === 'squaring') {
    // Real squaring-loop carrier recovery from actual ifOut: r² -> BPF@2fIF -> hilbert phase/2
    const sq = new Float32Array(n);
    for (let i = 0; i < n; i++) sq[i] = ifOut[i] * ifOut[i];
    const target2If = 2 * ifFreqHz;
    const sqSpec = computeStageSpectrum(sq, sampleRateHz);
    // Find dominant peak near 2*fIF
    let bestBin = Math.round(target2If / (sampleRateHz / n));
    let bestMag = -1;
    const loBin = Math.max(2, Math.round((target2If - 1800) / (sampleRateHz / n)));
    const hiBin = Math.min(sqSpec.magV.length - 2, Math.round((target2If + 1800) / (sampleRateHz / n)));
    for (let b = loBin; b <= hiBin; b++) {
      if (sqSpec.magV[b] > bestMag) {
        bestMag = sqSpec.magV[b];
        bestBin = b;
      }
    }
    squarerPeakHz = Number(sqSpec.freqHz[bestBin].toFixed(0));

    const bpf2If = applyFrequencyDomainFilter(sq, sampleRateHz, (f) => {
      const d = Math.abs(Math.abs(f) - target2If) / 380;
      return { re: 1 / Math.sqrt(1 + Math.pow(d, 6)), im: 0 };
    });
    const h2 = new Float32Array(n);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeHilbertTransform(bpf2If, h2, wRe, wIm);

    const phiErrRad = (p.detPhaseErrDeg * Math.PI) / 180;
    const mixed = new Float32Array(n);
    let unwrapped = 0;
    let prev = Math.atan2(h2[0], bpf2If[0]);
    for (let i = 0; i < n; i++) {
      const cur = Math.atan2(h2[i], bpf2If[i]);
      let dp = cur - prev;
      while (dp > Math.PI) dp -= 2 * Math.PI;
      while (dp < -Math.PI) dp += 2 * Math.PI;
      prev = cur;
      unwrapped += dp;
      const recCarrier = 2 * Math.cos(0.5 * unwrapped + phiErrRad);
      mixed[i] = ifOut[i] * recCarrier;
    }

    // Resolve static 180° squaring-loop ambiguity only when compatible so plot reads clearly
    const midAc = removeMean(mixed, s0, s1);
    let audioCandidate = runAudioLpf(midAc, sampleRateHz, p.audioLpfCutoffHz);
    if (p.modulationType === 'dsb-sc') {
      let dotS = 0;
      for (let i = s0; i < s1; i++) dotS += audioCandidate[i] * msgClean[i];
      if (dotS < 0) {
        for (let i = 0; i < n; i++) audioCandidate[i] = -audioCandidate[i];
      }
    }
    demodRawSamples = mixed;
    detectorBeforeDcSamples = bpf2If;
    detectorAfterDcSamples = midAc;
    ripplePct = estimateIfRipplePct(mixed, sampleRateHz, p.audioLpfCutoffHz);
    rawAudioOut = audioCandidate;

    const audRms = Math.sqrt(Math.max(1e-6, computeSamplePowerW(rawAudioOut.slice(s0, s1))));
    scaleReference =
      p.modulationType === 'dsb-sc' || p.modulationType === 'am'
        ? Math.min(8, idealRefRms / Math.max(0.05, audRms))
        : 1.0;

    // Show squared spectrum |R²(f)| around 2*fIF
    const xs: number[] = [];
    const ys: number[] = [];
    const step = Math.max(1, Math.floor((hiBin - loBin) / 48));
    for (let b = loBin; b <= hiBin; b += step) {
      xs.push(Math.round(sqSpec.freqHz[b]));
      ys.push(Number(sqSpec.magV[b].toFixed(3)));
    }
    demodTransferCurve = {
      title: 'Squaring-Loop Output Spectrum Around 2·fIF',
      xLabel: 'Frequency (Hz)',
      yLabel: '|R²(f)| (V)',
      xUnit: 'Hz',
      yUnit: 'V',
      series: [{ label: 'Recovered 2·fIF line', role: 'carrier', x: xs, y: ys }],
    };
  } else if (p.demodulatorId === 'costas') {
    // Real discrete-time Costas I/Q loop on actual ifOut
    const wn = 2 * Math.PI * Math.max(60, Math.min(900, p.pllBandwidthHz * 0.55));
    const zeta = 0.85;
    const kpC = 2 * zeta * wn;
    const kiC = wn * wn;

    let theta = (p.detPhaseErrDeg * Math.PI) / 180 + 0.35; // initial offset so acquisition is visible
    let integ = 0;
    let iLp = 0;
    let qLp = 0;
    const lpfAlpha = 1 - Math.exp(-dt / Math.max(1e-4, 1 / (2 * Math.PI * Math.max(220, p.audioLpfCutoffHz))));
    const iOut = new Float32Array(n);
    const qOut = new Float32Array(n);
    const tMs: number[] = [];
    const errDeg: number[] = [];
    const stride = Math.max(1, Math.floor(n / 90));

    for (let i = 0; i < n; i++) {
      const ang = 2 * Math.PI * ifFreqHz * timeAxisSec[i] + theta;
      const iMix = 2 * ifOut[i] * Math.cos(ang);
      const qMix = -2 * ifOut[i] * Math.sin(ang);
      iLp += lpfAlpha * (iMix - iLp);
      qLp += lpfAlpha * (qMix - qLp);
      const err = iLp * qLp;
      integ += kiC * err * dt;
      theta += (kpC * err + integ) * dt;
      iOut[i] = iLp;
      qOut[i] = qLp;
      if (i % stride === 0) {
        tMs.push(Number((timeAxisSec[i] * 1000).toFixed(2)));
        let eWrapped = ((theta % Math.PI) * 180) / Math.PI;
        if (eWrapped > 90) eWrapped -= 180;
        if (eWrapped < -90) eWrapped += 180;
        errDeg.push(Number(eWrapped.toFixed(1)));
      }
    }
    pllFinalPhaseErrDeg = errDeg[errDeg.length - 1] ?? 0;

    let audioCandidate = removeMean(iOut, s0, s1);
    if (p.modulationType === 'dsb-sc' || p.modulationType === 'am') {
      let dotS = 0;
      for (let i = s0; i < s1; i++) dotS += audioCandidate[i] * msgClean[i];
      if (dotS < 0) {
        for (let i = 0; i < n; i++) audioCandidate[i] = -audioCandidate[i];
      }
    }
    demodRawSamples = iOut;
    detectorBeforeDcSamples = qOut;
    detectorAfterDcSamples = audioCandidate;
    ripplePct = estimateIfRipplePct(iOut, sampleRateHz, p.audioLpfCutoffHz);
    rawAudioOut = runAudioLpf(audioCandidate, sampleRateHz, p.audioLpfCutoffHz);

    const audRms = Math.sqrt(Math.max(1e-6, computeSamplePowerW(rawAudioOut.slice(s0, s1))));
    scaleReference =
      p.modulationType === 'dsb-sc' || p.modulationType === 'am'
        ? Math.min(8, idealRefRms / Math.max(0.05, audRms))
        : 1.0;

    demodTransferCurve = {
      title: 'Costas-Loop Phase Acquisition',
      xLabel: 'Time (ms)',
      yLabel: 'VCO Phase Error (°)',
      xUnit: 'ms',
      yUnit: '°',
      series: [{ label: 'Costas θ_e(t)', role: 'theory', x: tMs, y: errDeg }],
      yRange: [-95, 95],
    };
  } else if (
    p.demodulatorId === 'discriminator' ||
    p.demodulatorId === 'slope' ||
    p.demodulatorId === 'pm-diff-int'
  ) {
    // Limiter + linear slope differentiator OR detuned RLC slope tank + envelope (+ integrator for PM)
    const activeIf = p.fmLimiterEnabled ? applyHardLimiter(ifOut, 1.0) : ifOut;
    const isSlope = p.demodulatorId === 'slope';
    const isPmDiff = p.demodulatorId === 'pm-diff-int';

    const span = Math.max(1200, Math.max(p.fmPeakDevHz, p.ifBandwidthHz * 0.5) * 1.9);
    const slopeZeroEdgeHz = Math.max(150, ifCenterActualHz - span * 0.85);
    const tankHalfW = Math.max(950, p.ifBandwidthHz * 0.9);
    const tankCenter = ifCenterActualHz + tankHalfW * 0.72;

    const shapedIf = applyFrequencyDomainFilter(activeIf, sampleRateHz, (f) => {
      const af = Math.abs(f);
      if (isSlope) {
        const d = Math.abs(af - tankCenter) / tankHalfW;
        return { re: 1 / Math.sqrt(1 + Math.pow(d, 4)), im: 0 };
      }
      const d = Math.abs(af - ifCenterActualHz) / (span * 0.85);
      if (d > 1.7) return { re: 0, im: 0 };
      const rolloff = 1 / Math.sqrt(1 + Math.pow(d, 8));
      const gain = Math.max(0.05, (af - slopeZeroEdgeHz) / Math.max(150, ifCenterActualHz - slopeZeroEdgeHz));
      return { re: 0, im: (f >= 0 ? 1 : -1) * gain * rolloff };
    });

    const shHilb = new Float32Array(n);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeHilbertTransform(shapedIf, shHilb, wRe, wIm);
    const envRaw = new Float32Array(n);
    for (let i = 0; i < n; i++) envRaw[i] = Math.hypot(shapedIf[i], shHilb[i]);

    const ac = removeMean(envRaw, s0, s1);
    let filtered = runAudioLpf(ac, sampleRateHz, p.audioLpfCutoffHz);
    if (isPmDiff) {
      const integ = new Float32Array(n);
      for (let i = 1; i < n; i++) {
        integ[i] = integ[i - 1] + 0.5 * (filtered[i] + filtered[i - 1]) * dt;
      }
      // Remove slow DC/drift component via detrended mean + high-pass baseline removal
      const integDetrend = removeMean(integ, s0, s1);
      filtered = runAudioLpf(integDetrend, sampleRateHz, p.audioLpfCutoffHz);
      // Scale dt-integrated phase derivative back to nominal radian scale so gain cap never crushes PM
      const postIntRms = Math.sqrt(Math.max(1e-12, computeSamplePowerW(filtered.slice(s0, s1))));
      if (p.modulationType === 'pm' && postIntRms > 1e-7) {
        const unitScale = idealRefRms / postIntRms;
        const appliedUnit = Math.min(8000, unitScale);
        for (let i = 0; i < n; i++) filtered[i] *= appliedUnit;
      }
    }

    // Match detector slope polarity to injection side on real high-side spectral inversion
    if (sidebandInvertedAtIf && compatible) {
      for (let i = 0; i < n; i++) filtered[i] = -filtered[i];
    }

    demodRawSamples = envRaw;
    detectorBeforeDcSamples = envRaw;
    detectorAfterDcSamples = ac;
    ripplePct = estimateIfRipplePct(envRaw, sampleRateHz, p.audioLpfCutoffHz);
    rawAudioOut = filtered;

    // Normalize ONLY against expected FM/PM sensitivity so mismatched AM/DSB stays distorted!
    const cleanRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(rawAudioOut.slice(s0, s1))));
    scaleReference =
      p.modulationType === 'pm' && isPmDiff
        ? Math.min(4, idealRefRms / Math.max(0.05, cleanRms))
        : p.modulationType === 'fm' && !isPmDiff
        ? Math.min(25, idealRefRms / Math.max(0.015, cleanRms))
        : Math.min(8, idealRefRms / Math.max(0.05, cleanRms));

    // Characteristic |H(f)| transfer curve around fIF
    const xs: number[] = [];
    const yIdeal: number[] = [];
    const yTank: number[] = [];
    const curveSpan = Math.max(1400, span * 0.9);
    for (let f = Math.max(400, ifCenterActualHz - curveSpan); f <= ifCenterActualHz + curveSpan + 1; f += curveSpan / 20) {
      xs.push(Math.round(f));
      const gLin = Math.max(0, (f - slopeZeroEdgeHz) / Math.max(150, ifCenterActualHz - slopeZeroEdgeHz));
      const gate = Math.abs(f - ifCenterActualHz) <= span * 0.85 ? 1 : 0.15;
      yIdeal.push(Number((gLin * gate).toFixed(3)));
      const td = Math.abs(f - tankCenter) / tankHalfW;
      yTank.push(Number((1.4 / Math.sqrt(1 + Math.pow(td, 4))).toFixed(3)));
    }
    demodTransferCurve = {
      title: isSlope
        ? 'Detuned RLC Slope Tank Characteristic |H(f)|'
        : 'FM Linear Differentiator Characteristic |H₁(f)|',
      xLabel: 'Frequency around fIF (Hz)',
      yLabel: '|H(f)| Gain',
      xUnit: 'Hz',
      yUnit: '×',
      series: [
        { label: 'Linear slope |H₁(f)|', role: 'theory', x: xs, y: yIdeal, dashed: isSlope },
        { label: 'Detuned tank |H_tank(f)|', role: 'modulated', x: xs, y: yTank, dashed: !isSlope },
      ],
    };
  } else {
    // PLL Detector operating directly on actual ifOut
    const activeIf = p.fmLimiterEnabled ? applyHardLimiter(ifOut, 1.0) : ifOut;
    const pllInHilb = new Float32Array(n);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeHilbertTransform(activeIf, pllInHilb, wRe, wIm);

    const pllCtrl = new Float32Array(n);
    const wn = 2 * Math.PI * Math.max(120, p.pllBandwidthHz);
    const zeta = 0.85;
    const kpL = 2 * zeta * wn;
    const kiL = wn * wn;
    const iStart = 32;
    const iEnd = n - 32;
    let phi1Unw = Math.atan2(pllInHilb[iStart], activeIf[iStart]) - 2 * Math.PI * ifFreqHz * timeAxisSec[iStart];
    let prevW = phi1Unw;
    let vcoPhase = phi1Unw - 0.52;
    let loopInt = 0;

    const tMs: number[] = [];
    const phi1Arr: number[] = [];
    const phi2Arr: number[] = [];
    const errArr: number[] = [];
    const stride = Math.max(1, Math.floor((iEnd - iStart) / 90));

    for (let i = iStart; i < iEnd; i++) {
      const t = timeAxisSec[i];
      const freeCarrier = 2 * Math.PI * ifFreqHz * t;
      const rawIn = Math.atan2(pllInHilb[i], activeIf[i]) - freeCarrier;
      let dp = rawIn - prevW;
      while (dp > Math.PI) dp -= 2 * Math.PI;
      while (dp < -Math.PI) dp += 2 * Math.PI;
      prevW = rawIn;
      phi1Unw += dp;

      let err = phi1Unw - vcoPhase;
      while (err > Math.PI) err -= 2 * Math.PI;
      while (err < -Math.PI) err += 2 * Math.PI;

      const pd = Math.sin(err);
      loopInt += kiL * pd * dt;
      const vcoFreqOffsetRad = kpL * pd + loopInt;
      vcoPhase += vcoFreqOffsetRad * dt;
      pllCtrl[i] = vcoFreqOffsetRad / (2 * Math.PI * Math.max(150, p.fmPeakDevHz));

      if ((i - iStart) % stride === 0) {
        tMs.push(Number(((t - timeAxisSec[iStart]) * 1000).toFixed(2)));
        phi1Arr.push(Number(((phi1Unw * 180) / Math.PI).toFixed(1)));
        phi2Arr.push(Number(((vcoPhase * 180) / Math.PI).toFixed(1)));
        errArr.push(Number(((err * 180) / Math.PI).toFixed(1)));
      }
    }
    for (let i = 0; i < iStart; i++) pllCtrl[i] = pllCtrl[iStart];
    for (let i = iEnd; i < n; i++) pllCtrl[i] = pllCtrl[iEnd - 1];
    pllFinalPhaseErrDeg = errArr[errArr.length - 1] ?? 0;

    let lpfOut = runAudioLpf(removeMean(pllCtrl, s0, s1), sampleRateHz, Math.min(2500, Math.max(250, p.audioLpfCutoffHz)));
    if (p.modulationType === 'pm') {
      const integ = new Float32Array(n);
      for (let i = 1; i < n; i++) {
        integ[i] = integ[i - 1] + 0.5 * (lpfOut[i] + lpfOut[i - 1]) * dt;
      }
      lpfOut = runAudioLpf(removeMean(integ, s0, s1), sampleRateHz, p.audioLpfCutoffHz);
      const postIntRms = Math.sqrt(Math.max(1e-12, computeSamplePowerW(lpfOut.slice(s0, s1))));
      if (postIntRms > 1e-7) {
        const appliedUnit = Math.min(8000, idealRefRms / postIntRms);
        for (let i = 0; i < n; i++) lpfOut[i] *= appliedUnit;
      }
    }

    // Match PLL control polarity to high-side injection spectral inversion
    if (sidebandInvertedAtIf && compatible) {
      for (let i = 0; i < n; i++) lpfOut[i] = -lpfOut[i];
    }

    demodRawSamples = pllCtrl;
    detectorBeforeDcSamples = pllCtrl;
    detectorAfterDcSamples = removeMean(pllCtrl, s0, s1);
    ripplePct = estimateIfRipplePct(pllCtrl, sampleRateHz, p.audioLpfCutoffHz);
    rawAudioOut = lpfOut;

    const cleanRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(rawAudioOut.slice(s0, s1))));
    scaleReference =
      p.modulationType === 'pm'
        ? Math.min(4, idealRefRms / Math.max(0.05, cleanRms))
        : p.modulationType === 'fm'
        ? Math.min(20, idealRefRms / Math.max(0.02, cleanRms))
        : 1.0;

    demodTransferCurve = {
      title: 'PLL Phase Tracking & Lock Error',
      xLabel: 'Time (ms)',
      yLabel: 'Phase (deg)',
      xUnit: 'ms',
      yUnit: '°',
      series: [
        { label: 'Input φ₁(t)', role: 'carrier', x: tMs, y: phi1Arr },
        { label: 'VCO φ₂(t)', role: 'recovered', x: tMs, y: phi2Arr, dashed: true },
        { label: 'Error φ_e(t)', role: 'noise', x: tMs, y: errArr },
      ],
    };
  }

  // Final recovered audio output
  const recoveredSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    recoveredSamples[i] = rawAudioOut[i] * scaleReference * p.audioOutputGain;
  }
  const { freqHz: recoveredFreqHz, magV: recoveredMagV } = computeStageSpectrum(
    recoveredSamples,
    sampleRateHz,
  );

  // Metrics
  const ifWantedPow = computeSamplePowerW(ifWantedOnly);
  const ifImpairPow = Math.max(
    1e-9,
    computeSamplePowerW(ifImageOnly) +
      computeSamplePowerW(ifAdjOnly) +
      computeSamplePowerW(ifNoiseOnly),
  );
  const ifSnrDb = Math.max(-10, Math.min(55, 10 * Math.log10(Math.max(1e-9, ifWantedPow / ifImpairPow))));
  const { snrDb: outputSnrDb, corr: outputCorrelation } = computeSnrAndCorr(msgClean, recoveredSamples);
  const measuredImageLeakageRatio = Math.sqrt(
    Math.max(0, computeSamplePowerW(ifImageOnly) / Math.max(1e-9, ifWantedPow)),
  );

  let demodWarning: string | null = null;
  if (!compatible) {
    if (p.demodulatorId === 'envelope' && (p.modulationType === 'fm' || p.modulationType === 'pm')) {
      demodWarning = `Incompatible: ${MODULATION_META_MAP[p.modulationType].shortLabel} has a nearly constant envelope, so envelope detection recovers almost no message.`;
    } else if (p.demodulatorId === 'envelope' && p.modulationType === 'dsb-sc') {
      demodWarning = 'Incompatible: DSB-SC reverses carrier phase at zero crossings, so envelope detection folds negative lobes into |m(t)| distortion.';
    } else {
      demodWarning = `Incompatible pairing: ${demodMeta.label} is not matched to ${MODULATION_META_MAP[p.modulationType].label}; output reflects real distorted recovery.`;
    }
  } else if (p.modulationType === 'am' && p.demodulatorId === 'envelope' && p.amModIndex > 1.0) {
    demodWarning = `Over-modulation (μ = ${p.amModIndex.toFixed(2)} > 1): envelope crosses zero and folds upward during diode detection.`;
  } else if (Math.abs(ifLandingErrorHz) > p.ifBandwidthHz * 0.45) {
    demodWarning = `LO offset shifts the wanted station ${ifLandingErrorHz > 0 ? '+' : ''}${ifLandingErrorHz} Hz off the fixed IF passband.`;
  } else if (ifSnrDb < 3) {
    demodWarning = `Low IF SNR (${ifSnrDb.toFixed(1)} dB): image or adjacent interference is leaking past the RF preselector and degrading recovery.`;
  }

  // Dynamic AGC control loop response (0..50 ms, smooth log-domain dB loop)
  const agcTimeMs: number[] = [];
  const agcRfEnvelopeV: number[] = [];
  const agcControlVoltageV: number[] = [];
  const agcIfWithGainV: number[] = [];
  const agcIfNoGainV: number[] = [];
  const agcGainDb: number[] = [];

  const fadeLin = Math.pow(10, -Math.max(0, p.agcFadeDepthDb) / 20);
  const burstLin = Math.pow(10, Math.max(0, p.agcBurstDb) / 20);
  const targetDb = 20 * Math.log10(Math.max(0.1, p.agcTargetV));
  let gDbCur = 0;
  const steps = 200;
  const totalMs = 50;
  const dtMs = totalMs / steps;
  const attackAlpha = 1 - Math.exp(-dtMs / Math.max(0.4, p.agcAttackMs));
  const releaseAlpha = 1 - Math.exp(-dtMs / Math.max(0.8, p.agcReleaseMs));

  const smoothStep = (x: number, edge: number, width: number) => {
    const u = Math.max(0, Math.min(1, (x - edge) / width));
    return u * u * (3 - 2 * u);
  };

  for (let k = 0; k <= steps; k++) {
    const tMs = k * dtMs;
    const wFadeIn = smoothStep(tMs, 9.5, 1.5);
    const wBurstIn = smoothStep(tMs, 25.0, 2.0);
    const wRecover = smoothStep(tMs, 39.0, 2.0);

    let rfLevel = 1.0 * (1 - wFadeIn) + fadeLin * wFadeIn;
    rfLevel = rfLevel * (1 - wBurstIn) + burstLin * wBurstIn;
    rfLevel = rfLevel * (1 - wRecover) + 0.9 * wRecover;

    const detDb = 20 * Math.log10(Math.max(1e-3, rfLevel)) + gDbCur;
    const alpha = detDb > targetDb ? attackAlpha * 1.8 : releaseAlpha;
    const desiredGDb = Math.max(
      p.agcMinGainDb,
      Math.min(p.agcMaxGainDb, targetDb - 20 * Math.log10(Math.max(0.05, rfLevel))),
    );
    if (p.agcEnabled) {
      gDbCur = gDbCur + Math.min(0.95, alpha) * (desiredGDb - gDbCur);
    } else {
      gDbCur = 0;
    }

    const gCur = Math.pow(10, gDbCur / 20);
    const ctrlV = Math.max(
      0,
      Math.min(5, ((p.agcMaxGainDb - gDbCur) / Math.max(1, p.agcMaxGainDb - p.agcMinGainDb)) * 5),
    );

    if (k % 2 === 0) {
      agcTimeMs.push(Number(tMs.toFixed(2)));
      agcRfEnvelopeV.push(Number(rfLevel.toFixed(3)));
      agcControlVoltageV.push(Number(ctrlV.toFixed(3)));
      agcIfNoGainV.push(Number(rfLevel.toFixed(3)));
      agcIfWithGainV.push(Number((rfLevel * gCur).toFixed(3)));
      agcGainDb.push(Number(gDbCur.toFixed(2)));
    }
  }

  // Synchronized 6-stage chain (preserves exact IDs sh-ant .. sh-aud!)
  const stages: StageChainEntry[] = [
    makeStage(
      'sh-ant',
      '1. Antenna Band',
      `${stations.length} stations · ${MODULATION_META_MAP[p.modulationType].shortLabel}`,
      'carrier',
      timeAxisSec,
      antennaRf,
      sampleRateHz,
      'Receives the wanted station alongside neighboring stations, the image station, and noise.',
      'v_{\\text{ant}}(t) = s_w(t) + s_{\\text{adj}}(t) + s_{\\text{img}}(t) + n(t)',
      `Wanted ${(wantedCarrierHz / 1000).toFixed(1)} kHz · Image ${(imageFreqHz / 1000).toFixed(1)} kHz`,
    ),
    makeStage(
      'sh-rf',
      '2. RF Preselector',
      `Tuned ${(rfCenterHz / 1000).toFixed(1)}k (BW ${(rfFilterBandwidthHz / 1000).toFixed(1)}k)`,
      'modulated',
      timeAxisSec,
      rfFiltered,
      sampleRateHz,
      'Selects a band around the desired station and attenuates the image frequency before mixing.',
      'L_{\\text{img}} = -20\\log_{10}|H_{\\text{RF}}(f_{\\text{img}})|',
      `Image rejection: ${imageRejectionDb.toFixed(1)} dB · Passband loss: ${wantedPassbandLossDb.toFixed(1)} dB`,
    ),
    makeStage(
      'sh-mix',
      '3. Mixer + LO',
      `fLO ${(loFreqHz / 1000).toFixed(1)}k (${p.injectionSide === 'high-side' ? 'high' : 'low'})`,
      'carrier',
      timeAxisSec,
      mixerOut,
      sampleRateHz,
      'Combines RF and LO signals to translate the wanted station to the fixed intermediate frequency.',
      'f_{\\text{IF}} = |f_{\\text{RF}} - f_{\\text{LO}}|',
      `f_diff = ${(mixerDiffFreqHz / 1000).toFixed(2)} kHz · f_sum = ${(mixerSumFreqHz / 1000).toFixed(2)} kHz`,
    ),
    makeStage(
      'sh-if',
      '4. IF Filter / Amp',
      `fIF ${(ifCenterActualHz / 1000).toFixed(2)}k, BW ${p.ifBandwidthHz} Hz`,
      'modulated',
      timeAxisSec,
      ifOut,
      sampleRateHz,
      'Selects the wanted intermediate-frequency channel and amplifies it before demodulation.',
      'f_{\\text{IF}} = |f_{\\text{RF}} - f_{\\text{LO}}|',
      Math.abs(ifLandingErrorHz) > 250
        ? `LO error puts signal ${ifLandingErrorHz > 0 ? '+' : ''}${ifLandingErrorHz.toFixed(0)} Hz off fixed IF`
        : `IF SNR: ${ifSnrDb.toFixed(1)} dB · AGC gain: ${agcAppliedGainDb >= 0 ? '+' : ''}${agcAppliedGainDb.toFixed(1)} dB`,
      ifEnvelopeSamples,
      ifEnvNeg,
    ),
    makeStage(
      'sh-det',
      '5. Demodulator',
      `${demodMeta.shortLabel}${compatible ? '' : ' (mismatch)'}`,
      'carrier',
      timeAxisSec,
      demodRawSamples,
      sampleRateHz,
      demodMeta.purpose,
      demodMeta.formulaTex,
      compatible
        ? `Active: ${demodMeta.label}`
        : `Mismatch with ${MODULATION_META_MAP[p.modulationType].shortLabel}`,
    ),
    makeStage(
      'sh-aud',
      '6. Audio / Baseband',
      `LPF ${p.audioLpfCutoffHz} Hz · SNR ${outputSnrDb.toFixed(1)} dB`,
      'recovered',
      timeAxisSec,
      recoveredSamples,
      sampleRateHz,
      'Low-pass filters residual IF products and delivers the recovered message signal.',
      'y(t) = G_a \\cdot \\text{LPF}\\!\\left\\{d(t) - \\overline{d}\\right\\}',
      `Output SNR: ${outputSnrDb.toFixed(1)} dB · r = ${outputCorrelation.toFixed(2)}`,
    ),
  ];

  // Optional physical MW AM broadcast display strings
  const mwScale = p.realisticAmPreset;
  const displayScaleLabel = mwScale ? 'MW AM Display (scaled DSP)' : 'Educational RF Plan';
  const mwFc = 540 + ((wantedCarrierHz - 6500) / (15000 - 6500)) * (1620 - 540);
  const mwIf = 455;
  const mwLo = p.injectionSide === 'high-side' ? mwFc + mwIf : mwFc - mwIf;
  const mwImg = p.injectionSide === 'high-side' ? mwFc + 2 * mwIf : mwFc - 2 * mwIf;

  return {
    sampleRateHz,
    timeAxisSec,
    stages,
    stations,
    modulationType: p.modulationType,
    demodulatorId: p.demodulatorId,
    activeDemodLabel: demodMeta.label,
    activeDemodShortLabel: demodMeta.shortLabel,
    activeDemodPurpose: demodMeta.purpose,
    activeDemodFormulaTex: demodMeta.formulaTex,
    demodVisualKind: demodMeta.visualKind,
    isCompatible: compatible,
    demodWarning,
    learnMoreTopicId: learnMore.topicId,
    learnMoreTopicTitle: learnMore.topicTitle,
    sidebandInvertedAtIf,
    wantedCarrierHz,
    rfCenterHz,
    ifFreqHz,
    ifCenterActualHz,
    loNominalHz,
    loFreqHz,
    imageFreqRawHz,
    imageFreqHz,
    lowSideImageOutOfRange,
    mixerSumFreqHz,
    mixerDiffFreqHz,
    ifLandingErrorHz,
    rfFilterBandwidthHz,
    ifBandwidthHz: p.ifBandwidthHz,
    rfFilterCurveFreqHz,
    rfFilterCurveMag,
    ifFilterCurveMag,
    antennaSamples: antennaRf,
    rfFilteredSamples: rfFiltered,
    loSamples,
    loFreqAxisHz,
    loMagV,
    mixerSamples: mixerOut,
    ifFilteredSamples: ifOut,
    demodRawSamples,
    detectorBeforeDcSamples,
    detectorAfterDcSamples,
    messageSamples: msgClean,
    recoveredSamples,
    recoveredFreqHz,
    recoveredMagV,
    ifEnvelopeSamples,
    demodTransferCurve,
    imageRejectionDb,
    formulaImageRejectionDb,
    adjacentRejectionDb,
    wantedPassbandLossDb,
    measuredImageLeakageRatio,
    outputSnrDb,
    outputCorrelation,
    ifSnrDb,
    detectorRipplePct: ripplePct,
    agcAppliedGainDb,
    pllFinalPhaseErrDeg,
    squarerPeakHz,
    agcTimeMs,
    agcRfEnvelopeV,
    agcControlVoltageV,
    agcIfWithGainV,
    agcIfNoGainV,
    agcGainDb,
    displayScaleLabel,
    displayFcText: mwScale ? `${Math.round(mwFc)} kHz` : `${wantedCarrierHz} Hz`,
    displayIfText: mwScale ? `${mwIf} kHz` : `${ifFreqHz} Hz`,
    displayLoText: mwScale ? `${Math.round(mwLo)} kHz` : `${loFreqHz} Hz`,
    displayImageText: mwScale ? `${Math.round(mwImg)} kHz` : `${imageFreqRawHz} Hz`,
  };
}

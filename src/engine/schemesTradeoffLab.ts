import type { SignalRole } from '../constants/palette';
import type { AmSourceKind } from './amplitudeModulation';
import { computeHilbertTransform, createSeededRng, fftRadix2 } from './dsp';
import { applyFrequencyDomainFilter } from './fundamentals';

export type SchemeId = 'AM' | 'DSB-SC' | 'SSB-SC' | 'VSB' | 'FM' | 'PM';

export type TradeoffMessageKind =
  | 'sinusoid'
  | 'speech-audio'
  | 'multi-tone'
  | 'triangle'
  | 'square-pulse'
  | 'audio-file';

export type TradeoffPresetId =
  | 'am-mw'
  | 'broadcast-music'
  | 'hf-voice'
  | 'tv-video'
  | 'dsb-subcarrier'
  | 'pm-telemetry'
  | 'emergency-2way';

export type TxNormalizationMode =
  | 'equal-avg-power'
  | 'equal-peak-amp'
  | 'equal-rx-power'
  | 'equal-bw';

export type NoiseFairnessBasis =
  | 'same-n0'
  | 'same-noise-power'
  | 'same-rx-power';

export type PaLinearityMode = 'linear' | 'saturating';

export type FmBandOption = 'wideband' | 'narrowband';

export type ExperimentId =
  | 'exp-limited-bw'
  | 'exp-low-tx-power'
  | 'exp-high-noise'
  | 'exp-sync-error'
  | 'exp-fading'
  | 'exp-fm-vs-pm-freq'
  | 'exp-vsb-vs-ssb'
  | 'exp-am-mu';

export interface PriorityWeights {
  bandwidth: number; // 0..10
  power: number; // 0..10
  noise: number; // 0..10
  rxSimplicity: number; // 0..10
  fidelity: number; // 0..10
}

export interface ApplicationRequirements {
  maxRfBandwidthKhz: number;
  minOutputSnrDb: number;
  maxTxPowerWatts: number;
  maxRxComplexity: number; // 1..10
  minFidelityPct: number; // 0..100
  syncAvailable: boolean;
  fadingToleranceRequired: boolean;
}

export interface TradeoffLabParams {
  // Preset context
  useCase: TradeoffPresetId;

  // Group 1: Message and bandwidth
  messageKind: TradeoffMessageKind;
  messageBwHz: number; // W: 1000..20000 Hz
  messageToneHz: number; // fm: 300..20000 Hz (clamped <= W)
  messageAmpV: number; // Am: 0.4..1.5 V
  videoPedestal: boolean;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;

  // Group 2: Transmitter power and modulation
  amModIndexMu: number; // μ: 0.1..1.5 (allows overmodulation demo >1)
  fmKfHzPerV: number; // kf in Hz/V (Δf_FM = kf * Am)
  pmKpRadPerV: number; // kp in rad/V (β_p = kp * Am)
  fmBandOption: FmBandOption;
  ssbSideband: 'usb' | 'lsb';
  ssbPracticalTransitionFrac: number; // 0..0.35 W (practical SSB low-freq edge roll-off)
  vsbVestigeFrac: number; // fv / W: 0.05..0.60
  vsbResidualCarrier: number; // 0..0.40 (for TV sync carrier)
  txPowerWatts: number; // Average TX power limit P_T: 0.1..100 W
  paMode: PaLinearityMode;
  paBackoffDb: number; // 0..12 dB

  // Group 3: Channel conditions
  availableChannelBwKhz: number; // 2..220 kHz
  inputSnrDb: number; // Reference γ = P_rx / (N0 * W): 2..36 dB
  txNormMode: TxNormalizationMode;
  noiseBasis: NoiseFairnessBasis;
  fadingDepthPct: number; // 0..80 %
  ampNoisePct: number; // 0..40 %
  freqSelectiveTiltDb: number; // 0..16 dB
  aciLevelDb: number; // -45..-3 dBc (adjacent-channel interferer)
  aciEnabled: boolean;
  impulseNoisePct: number; // 0..40 %

  // Group 4: Receiver conditions
  syncQualityPct: number; // 0..100 %
  loPhaseErrorDeg: number; // -60..60 deg
  loFreqOffsetHz: number; // -150..150 Hz
  vsbSymmetryError: number; // -0.35..0.35
  fmLimiterEnabled: boolean;
  pmPhaseTrackErrDeg: number; // 0..45 deg phase jitter/error
  rxComplexityBudget: number; // 1..10

  // Group 5: Application requirements & weights
  requirements: ApplicationRequirements;
  weights: PriorityWeights;
}

export interface ComplexityFactors {
  carrierSync: number; // 0..3
  filterSelectivity: number; // 0..3
  phaseFreqSensitivity: number; // 0..2.5
  hardwareAndPower: number; // 0..2.5
  totalScore: number; // 1..10
  mainRequirement: string;
  rxPowerClass: 'Low' | 'Moderate' | 'Higher';
}

export interface RequirementCheckDetail {
  label: string;
  passed: boolean;
  constrained: boolean;
  actualText: string;
  limitText: string;
  reason?: string;
}

export interface SchemeEvaluationResult {
  id: SchemeId;
  shortLabel: string;
  fullName: string;
  role: SignalRole;

  // Waveforms & Spectra (aligned to shared timeAxisMs / freqAxisKhz)
  txWaveform: Float32Array;
  txEnvelopeUpper?: Float32Array;
  txEnvelopeLower?: Float32Array;
  noisyRxWaveform: Float32Array;
  recoveredWaveform: Float32Array;
  txSpectrumDb: Float32Array; // relative to reference peak
  rxSpectrumDb: Float32Array;
  txSpectrumLinear: Float32Array;

  // Bandwidth metrics (physical kHz)
  idealBwFormulaLabel: string;
  occupiedBwKhz: number; // theoretical/formula occupied BW
  measured99BwKhz: number; // measured 99% power BW from spectrum
  bandwidthRatioW: number; // occupiedBwKhz / (W/1000)
  carsonIsEstimate: boolean;
  exceedsChannelBw: boolean;
  outOfBandPowerPct: number;

  // Power metrics (distinct concepts A & B)
  txAvgPowerW: number;
  txPeakPowerW: number;
  carrierPowerW: number;
  sidebandPowerW: number;
  infoBearingPowerPct: number; // Part A: useful information-bearing share
  paRequirementLabel: string; // Part B: linear vs constant-envelope PA
  constantEnvelope: boolean;
  paClippingDistortionPct: number;

  // Angle & AM telemetry
  amOvermodulated: boolean;
  fmBeta: number;
  fmPeakDevKhz: number;
  pmBetaRad: number;
  pmPeakDevKhz: number;

  // Noise, Channel & Recovery metrics
  preDetectionCnrDb: number;
  measuredOutputSnrDb: number;
  theoryOutputSnrDb: number;
  theoryAssumptions: string;
  snrGainDb: number;
  fidelityPct: number; // 0..100 correlation/waveform fidelity
  clicksPerWindow: number;
  isBelowThreshold: boolean;

  // Complexity & Sync
  complexity: ComplexityFactors;

  // Radar & Scoring
  radarAxes: number[]; // [Spectral Compactness, Info Power Eff, SNR Robustness, Rx Simplicity, Signal Fidelity]
  weightedScore: number; // 0..100 weighted application match
  requirementsMet: boolean;
  statusTag: 'PASS' | 'CONSTRAINED' | 'FAIL';
  requirementChecks: RequirementCheckDetail[];
  failureSummary: string;
  tradeoffNote: string;

  // Sweep curves across Input SNR (4..34 dB)
  sweepOutputSnrDb: number[];
  sweepTheorySnrDb: number[];
}

export interface VsbFilterResponseData {
  offsetKhz: number[];
  hUpper: number[];
  hLower: number[];
  hComplementSum: number[];
  maxComplementDeviation: number;
}

export interface TradeoffLabResult {
  params: TradeoffLabParams;
  sampleRateSimHz: number;
  physScalePerSim: number;
  carrierSimHz: number;
  physicalCarrierLabelKhz: number;
  messageBwKhz: number;
  messageToneKhz: number;
  timeAxisMs: Float32Array; // physical-scaled ms (or ms on shared plot)
  freqAxisOffsetKhz: Float32Array; // baseband-centered physical frequency offset (f - fc) in kHz
  messageSamples: Float32Array;
  messageDerivativeMaxVPerSec: number;
  messageRmsNorm: number;
  sweepInputSnrDb: number[];
  vsbFilter: VsbFilterResponseData;
  schemes: SchemeEvaluationResult[];
  rankedSchemeIds: SchemeId[];
  bestCandidateId: SchemeId;
  dynamicExplanation: string;
  fairnessNote: string;
}

export interface PresetDefinition {
  id: TradeoffPresetId;
  title: string;
  shortTitle: string;
  badge: string;
  illustrativeNote: string;
  params: Omit<TradeoffLabParams, 'useCase' | 'customAudioSamples' | 'customAudioSampleRateHz'>;
}

export interface ExperimentDefinition {
  id: ExperimentId;
  number: number;
  title: string;
  goal: string;
  whatToWatch: string;
  applyPatch: (current: TradeoffLabParams) => TradeoffLabParams;
}

export const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    id: 'am-mw',
    title: 'A. Regional Medium-Wave AM Broadcast',
    shortTitle: 'Regional MW AM',
    badge: 'Mass broadcast · Simple Rx',
    illustrativeNote:
      'Illustrative MW AM channel (10 kHz spacing, simple envelope detector, atmospheric noise/fading, no carrier sync hardware).',
    params: {
      messageKind: 'speech-audio',
      messageBwHz: 5000,
      messageToneHz: 1200,
      messageAmpV: 1.0,
      videoPedestal: false,
      amModIndexMu: 0.85,
      fmKfHzPerV: 15000,
      pmKpRadPerV: 2.0,
      fmBandOption: 'wideband',
      ssbSideband: 'usb',
      ssbPracticalTransitionFrac: 0.06,
      vsbVestigeFrac: 0.25,
      vsbResidualCarrier: 0.2,
      txPowerWatts: 10,
      paMode: 'linear',
      paBackoffDb: 6,
      availableChannelBwKhz: 10,
      inputSnrDb: 24,
      txNormMode: 'equal-avg-power',
      noiseBasis: 'same-n0',
      fadingDepthPct: 20,
      ampNoisePct: 8,
      freqSelectiveTiltDb: 2,
      aciLevelDb: -24,
      aciEnabled: false,
      impulseNoisePct: 12,
      syncQualityPct: 90,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
      vsbSymmetryError: 0,
      fmLimiterEnabled: true,
      pmPhaseTrackErrDeg: 0,
      rxComplexityBudget: 4.0,
      requirements: {
        maxRfBandwidthKhz: 10,
        minOutputSnrDb: 13,
        maxTxPowerWatts: 25,
        maxRxComplexity: 4.0,
        minFidelityPct: 75,
        syncAvailable: false,
        fadingToleranceRequired: false,
      },
      weights: {
        bandwidth: 6,
        power: 3,
        noise: 4,
        rxSimplicity: 10,
        fidelity: 6,
      },
    },
  },
  {
    id: 'broadcast-music',
    title: 'B. High-Fidelity FM Broadcast',
    shortTitle: 'Hi-Fi FM Broadcast',
    badge: 'Wideband · Constant envelope',
    illustrativeNote:
      'Illustrative VHF FM broadcast conditions (15 kHz audio, ±75 kHz deviation, 200 kHz channel, saturating Class-C PA).',
    params: {
      messageKind: 'multi-tone',
      messageBwHz: 15000,
      messageToneHz: 3000,
      messageAmpV: 1.0,
      videoPedestal: false,
      amModIndexMu: 0.8,
      fmKfHzPerV: 75000,
      pmKpRadPerV: 3.5,
      fmBandOption: 'wideband',
      ssbSideband: 'usb',
      ssbPracticalTransitionFrac: 0.05,
      vsbVestigeFrac: 0.25,
      vsbResidualCarrier: 0.0,
      txPowerWatts: 20,
      paMode: 'saturating',
      paBackoffDb: 2,
      availableChannelBwKhz: 200,
      inputSnrDb: 28,
      txNormMode: 'equal-avg-power',
      noiseBasis: 'same-n0',
      fadingDepthPct: 8,
      ampNoisePct: 4,
      freqSelectiveTiltDb: 1,
      aciLevelDb: -26,
      aciEnabled: false,
      impulseNoisePct: 0,
      syncQualityPct: 95,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
      vsbSymmetryError: 0,
      fmLimiterEnabled: true,
      pmPhaseTrackErrDeg: 0,
      rxComplexityBudget: 7.5,
      requirements: {
        maxRfBandwidthKhz: 200,
        minOutputSnrDb: 24,
        maxTxPowerWatts: 50,
        maxRxComplexity: 7.5,
        minFidelityPct: 90,
        syncAvailable: true,
        fadingToleranceRequired: true,
      },
      weights: {
        bandwidth: 2,
        power: 6,
        noise: 10,
        rxSimplicity: 4,
        fidelity: 10,
      },
    },
  },
  {
    id: 'hf-voice',
    title: 'C. Long-Distance HF Voice Link',
    shortTitle: 'Long-Range HF Voice',
    badge: 'Crowded spectrum · Weak SNR',
    illustrativeNote:
      'Illustrative 3–30 MHz HF sky-wave voice link (2.8 kHz speech, 3.0 kHz channel spacing, selective fading, tunable BFO).',
    params: {
      messageKind: 'speech-audio',
      messageBwHz: 2800,
      messageToneHz: 1000,
      messageAmpV: 1.0,
      videoPedestal: false,
      amModIndexMu: 0.8,
      fmKfHzPerV: 4200,
      pmKpRadPerV: 1.6,
      fmBandOption: 'narrowband',
      ssbSideband: 'usb',
      ssbPracticalTransitionFrac: 0.04,
      vsbVestigeFrac: 0.25,
      vsbResidualCarrier: 0.0,
      txPowerWatts: 5,
      paMode: 'linear',
      paBackoffDb: 6,
      availableChannelBwKhz: 3.0,
      inputSnrDb: 17,
      txNormMode: 'equal-avg-power',
      noiseBasis: 'same-n0',
      fadingDepthPct: 30,
      ampNoisePct: 10,
      freqSelectiveTiltDb: 4,
      aciLevelDb: -20,
      aciEnabled: true,
      impulseNoisePct: 8,
      syncQualityPct: 95,
      loPhaseErrorDeg: 2,
      loFreqOffsetHz: 1,
      vsbSymmetryError: 0,
      fmLimiterEnabled: true,
      pmPhaseTrackErrDeg: 2,
      rxComplexityBudget: 9.5,
      requirements: {
        maxRfBandwidthKhz: 3.2,
        minOutputSnrDb: 13,
        maxTxPowerWatts: 10,
        maxRxComplexity: 9.5,
        minFidelityPct: 75,
        syncAvailable: true,
        fadingToleranceRequired: false,
      },
      weights: {
        bandwidth: 10,
        power: 9,
        noise: 7,
        rxSimplicity: 2,
        fidelity: 6,
      },
    },
  },
  {
    id: 'tv-video',
    title: 'D. Analog Television Picture Transmission',
    shortTitle: 'Analog TV Picture',
    badge: 'Low-freq sync · VSB compromise',
    illustrativeNote:
      'Illustrative scaled video baseband (12 kHz model representing ~4.2 MHz video; square-pulse with DC pedestal & sync edges). Practical SSB filter roll-off distorts near-DC video.',
    params: {
      messageKind: 'square-pulse',
      messageBwHz: 12000,
      messageToneHz: 2000,
      messageAmpV: 1.0,
      videoPedestal: true,
      amModIndexMu: 0.85,
      fmKfHzPerV: 30000,
      pmKpRadPerV: 2.0,
      fmBandOption: 'wideband',
      ssbSideband: 'usb',
      ssbPracticalTransitionFrac: 0.18,
      vsbVestigeFrac: 0.25,
      vsbResidualCarrier: 0.18,
      txPowerWatts: 25,
      paMode: 'linear',
      paBackoffDb: 6,
      availableChannelBwKhz: 16.5,
      inputSnrDb: 26,
      txNormMode: 'equal-avg-power',
      noiseBasis: 'same-n0',
      fadingDepthPct: 10,
      ampNoisePct: 4,
      freqSelectiveTiltDb: 1,
      aciLevelDb: -28,
      aciEnabled: false,
      impulseNoisePct: 0,
      syncQualityPct: 96,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
      vsbSymmetryError: 0,
      fmLimiterEnabled: true,
      pmPhaseTrackErrDeg: 0,
      rxComplexityBudget: 8.5,
      requirements: {
        maxRfBandwidthKhz: 17,
        minOutputSnrDb: 18,
        maxTxPowerWatts: 50,
        maxRxComplexity: 8.5,
        minFidelityPct: 86,
        syncAvailable: true,
        fadingToleranceRequired: false,
      },
      weights: {
        bandwidth: 8,
        power: 5,
        noise: 5,
        rxSimplicity: 4,
        fidelity: 10,
      },
    },
  },
  {
    id: 'dsb-subcarrier',
    title: 'E. DSB-SC Subcarrier Link (FM Stereo L−R Block)',
    shortTitle: 'DSB-SC Subcarrier',
    badge: '38 kHz L−R subchannel · Sync via 19 kHz pilot',
    illustrativeNote:
      'Illustrative baseband multiplex block (e.g., 38 kHz DSB-SC L−R difference subchannel regenerated from a 19 kHz pilot inside FM stereo—distinct from the overall RF FM transmission carrier).',
    params: {
      messageKind: 'multi-tone',
      messageBwHz: 15000,
      messageToneHz: 2500,
      messageAmpV: 1.0,
      videoPedestal: false,
      amModIndexMu: 0.75,
      fmKfHzPerV: 50000,
      pmKpRadPerV: 2.5,
      fmBandOption: 'wideband',
      ssbSideband: 'usb',
      ssbPracticalTransitionFrac: 0.08,
      vsbVestigeFrac: 0.25,
      vsbResidualCarrier: 0.0,
      txPowerWatts: 5,
      paMode: 'linear',
      paBackoffDb: 8,
      availableChannelBwKhz: 32,
      inputSnrDb: 26,
      txNormMode: 'equal-avg-power',
      noiseBasis: 'same-n0',
      fadingDepthPct: 0,
      ampNoisePct: 0,
      freqSelectiveTiltDb: 0,
      aciLevelDb: -35,
      aciEnabled: false,
      impulseNoisePct: 0,
      syncQualityPct: 98,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
      vsbSymmetryError: 0,
      fmLimiterEnabled: true,
      pmPhaseTrackErrDeg: 0,
      rxComplexityBudget: 7.0,
      requirements: {
        maxRfBandwidthKhz: 32,
        minOutputSnrDb: 22,
        maxTxPowerWatts: 10,
        maxRxComplexity: 7.0,
        minFidelityPct: 92,
        syncAvailable: true,
        fadingToleranceRequired: false,
      },
      weights: {
        bandwidth: 5,
        power: 9,
        noise: 7,
        rxSimplicity: 7,
        fidelity: 9,
      },
    },
  },
  {
    id: 'pm-telemetry',
    title: 'F. Analog PM Telemetry & Command Link',
    shortTitle: 'PM Telemetry Link',
    badge: 'Analog PM carrier · Constant envelope',
    illustrativeNote:
      'Illustrative analog phase-modulated telemetry carrier (distinct from digital PSK): constant-envelope PA compatibility with phase-coherent receiver.',
    params: {
      messageKind: 'multi-tone',
      messageBwHz: 4000,
      messageToneHz: 1400,
      messageAmpV: 1.0,
      videoPedestal: false,
      amModIndexMu: 0.8,
      fmKfHzPerV: 6000,
      pmKpRadPerV: 2.2,
      fmBandOption: 'wideband',
      ssbSideband: 'usb',
      ssbPracticalTransitionFrac: 0.06,
      vsbVestigeFrac: 0.25,
      vsbResidualCarrier: 0.0,
      txPowerWatts: 4,
      paMode: 'saturating',
      paBackoffDb: 1,
      availableChannelBwKhz: 28,
      inputSnrDb: 22,
      txNormMode: 'equal-avg-power',
      noiseBasis: 'same-n0',
      fadingDepthPct: 25,
      ampNoisePct: 12,
      freqSelectiveTiltDb: 1,
      aciLevelDb: -25,
      aciEnabled: false,
      impulseNoisePct: 5,
      syncQualityPct: 95,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
      vsbSymmetryError: 0,
      fmLimiterEnabled: true,
      pmPhaseTrackErrDeg: 2,
      rxComplexityBudget: 7.5,
      requirements: {
        maxRfBandwidthKhz: 28,
        minOutputSnrDb: 20,
        maxTxPowerWatts: 8,
        maxRxComplexity: 7.5,
        minFidelityPct: 88,
        syncAvailable: true,
        fadingToleranceRequired: true,
      },
      weights: {
        bandwidth: 6,
        power: 9,
        noise: 8,
        rxSimplicity: 5,
        fidelity: 8,
      },
    },
  },
  {
    id: 'emergency-2way',
    title: 'G. Emergency Two-Way Voice Radio',
    shortTitle: 'Emergency Two-Way',
    badge: 'NBFM option · Fading & impulse clicks',
    illustrativeNote:
      'Illustrative VHF dispatch/emergency two-way radio (15 kHz channel, battery nonlinear PA, fading, ignition noise, no precision sync).',
    params: {
      messageKind: 'speech-audio',
      messageBwHz: 3000,
      messageToneHz: 1000,
      messageAmpV: 1.0,
      videoPedestal: false,
      amModIndexMu: 0.85,
      fmKfHzPerV: 4500,
      pmKpRadPerV: 1.6,
      fmBandOption: 'narrowband',
      ssbSideband: 'usb',
      ssbPracticalTransitionFrac: 0.05,
      vsbVestigeFrac: 0.25,
      vsbResidualCarrier: 0.0,
      txPowerWatts: 5,
      paMode: 'saturating',
      paBackoffDb: 1,
      availableChannelBwKhz: 16,
      inputSnrDb: 16,
      txNormMode: 'equal-avg-power',
      noiseBasis: 'same-n0',
      fadingDepthPct: 45,
      ampNoisePct: 20,
      freqSelectiveTiltDb: 2,
      aciLevelDb: -16,
      aciEnabled: true,
      impulseNoisePct: 22,
      syncQualityPct: 85,
      loPhaseErrorDeg: 8,
      loFreqOffsetHz: 15,
      vsbSymmetryError: 0,
      fmLimiterEnabled: true,
      pmPhaseTrackErrDeg: 8,
      rxComplexityBudget: 6.0,
      requirements: {
        maxRfBandwidthKhz: 16,
        minOutputSnrDb: 14,
        maxTxPowerWatts: 10,
        maxRxComplexity: 6.0,
        minFidelityPct: 75,
        syncAvailable: false,
        fadingToleranceRequired: true,
      },
      weights: {
        bandwidth: 6,
        power: 8,
        noise: 10,
        rxSimplicity: 6,
        fidelity: 5,
      },
    },
  },
];

export const DEFAULT_TRADEOFF_PARAMS: TradeoffLabParams = {
  useCase: 'broadcast-music',
  ...PRESET_DEFINITIONS[1].params,
};

export function getPresetById(id: TradeoffPresetId): PresetDefinition {
  return PRESET_DEFINITIONS.find((p) => p.id === id) ?? PRESET_DEFINITIONS[1];
}

export const INTERACTIVE_EXPERIMENTS: ExperimentDefinition[] = [
  {
    id: 'exp-limited-bw',
    number: 1,
    title: 'Limited Bandwidth',
    goal: 'Fix a 5 kHz message and squeeze channel bandwidth to 5.8 kHz.',
    whatToWatch: 'FM, AM, DSB-SC, and VSB spill beyond channel boundaries and suffer truncation distortion while SSB fits.',
    applyPatch: (cur) => ({
      ...cur,
      messageKind: 'multi-tone',
      messageBwHz: 5000,
      messageToneHz: 1500,
      availableChannelBwKhz: 5.8,
      vsbVestigeFrac: 0.35,
      ssbPracticalTransitionFrac: 0.04,
      fmKfHzPerV: 18000,
      pmKpRadPerV: 2.5,
      paMode: 'linear',
      fadingDepthPct: 0,
      impulseNoisePct: 0,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
      requirements: {
        ...cur.requirements,
        maxRfBandwidthKhz: 5.8,
        maxRxComplexity: 9.5,
        minOutputSnrDb: 16,
        fadingToleranceRequired: false,
        syncAvailable: true,
      },
    }),
  },
  {
    id: 'exp-low-tx-power',
    number: 2,
    title: 'Low TX Power',
    goal: 'Drop TX power to 0.3 W under Equal-N0 comparison.',
    whatToWatch: 'AM loses >65% power to its unmodulated carrier while suppressed-carrier & angle schemes preserve SNR better.',
    applyPatch: (cur) => ({
      ...cur,
      txPowerWatts: 0.3,
      noiseBasis: 'same-n0',
      txNormMode: 'equal-avg-power',
      inputSnrDb: 16,
      amModIndexMu: 0.7,
      availableChannelBwKhz: 80,
      fadingDepthPct: 0,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
    }),
  },
  {
    id: 'exp-high-noise',
    number: 3,
    title: 'Increasing AWGN',
    goal: 'Drop reference SNR γ to 8 dB near FM & AM thresholds.',
    whatToWatch: 'Watch the sweep curve: FM collapses sharply below its threshold knee with phase clicks while coherent DSB/SSB degrade linearly.',
    applyPatch: (cur) => ({
      ...cur,
      inputSnrDb: 8,
      fmKfHzPerV: 25000,
      availableChannelBwKhz: 100,
      fadingDepthPct: 0,
      impulseNoisePct: 0,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
    }),
  },
  {
    id: 'exp-sync-error',
    number: 4,
    title: 'Carrier Sync Error',
    goal: 'Inject 38° LO phase error & 40 Hz offset (Sync = 55%).',
    whatToWatch: 'DSB-SC/VSB attenuate, SSB suffers phase distortion & pitch shift, PM drifts—while AM envelope & FM discriminator stay immune.',
    applyPatch: (cur) => ({
      ...cur,
      messageKind: 'triangle',
      loPhaseErrorDeg: 38,
      loFreqOffsetHz: 40,
      pmPhaseTrackErrDeg: 24,
      syncQualityPct: 55,
      inputSnrDb: 26,
      fadingDepthPct: 0,
    }),
  },
  {
    id: 'exp-fading',
    number: 5,
    title: 'Amplitude Fading',
    goal: 'Apply 55% flat amplitude fading + 25% amplitude noise (with limiter ON).',
    whatToWatch: 'Constant-envelope FM/PM with limiting reject AM ripple cleanly; compare with frequency-selective tilt >0 dB where even FM degrades.',
    applyPatch: (cur) => ({
      ...cur,
      fadingDepthPct: 55,
      ampNoisePct: 25,
      freqSelectiveTiltDb: 0,
      fmLimiterEnabled: true,
      paMode: 'saturating',
      paBackoffDb: 1,
      inputSnrDb: 24,
      availableChannelBwKhz: 90,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
    }),
  },
  {
    id: 'exp-fm-vs-pm-freq',
    number: 6,
    title: 'FM vs PM Message Freq',
    goal: 'Fix kf = 6 kHz/V, kp = 2 rad/V, Am = 1 V and raise fm to 4 kHz.',
    whatToWatch: 'FM Δf remains 6.0 kHz (so β_FM drops to 1.5), whereas PM β_p stays 2.0 rad and Δf_PM rises to 8.0 kHz!',
    applyPatch: (cur) => ({
      ...cur,
      messageKind: 'sinusoid',
      messageBwHz: 6000,
      messageToneHz: 4000,
      messageAmpV: 1.0,
      fmKfHzPerV: 6000,
      pmKpRadPerV: 2.0,
      availableChannelBwKhz: 60,
      fadingDepthPct: 0,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
    }),
  },
  {
    id: 'exp-vsb-vs-ssb',
    number: 7,
    title: 'VSB vs SSB Filter',
    goal: 'Use square-pulse video baseband with practical SSB edge roll-off (0.24 W).',
    whatToWatch: 'Practical SSB filter attenuates low-frequency pulse flat-tops while VSB complementary vestige (fv = 0.25 W) preserves pulse fidelity.',
    applyPatch: (cur) => ({
      ...cur,
      messageKind: 'square-pulse',
      messageBwHz: 10000,
      messageToneHz: 1800,
      videoPedestal: true,
      ssbPracticalTransitionFrac: 0.24,
      vsbVestigeFrac: 0.25,
      vsbSymmetryError: 0,
      availableChannelBwKhz: 15,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
    }),
  },
  {
    id: 'exp-am-mu',
    number: 8,
    title: 'AM Overmodulation',
    goal: 'Push AM modulation index μ to 1.30 (> 1.0).',
    whatToWatch: 'AM carrier wastes less power fractionally, but envelope reversal causes severe diode-detector rectification distortion.',
    applyPatch: (cur) => ({
      ...cur,
      messageKind: 'sinusoid',
      amModIndexMu: 1.3,
      inputSnrDb: 28,
      availableChannelBwKhz: 40,
      fadingDepthPct: 0,
      loPhaseErrorDeg: 0,
      loFreqOffsetHz: 0,
    }),
  },
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function sampleGaussian(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function hilbert(samples: Float32Array): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(samples, out, wRe, wIm);
  return out;
}

function rms(arr: Float32Array): number {
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += arr[i] * arr[i];
  return Math.sqrt(s / Math.max(1, arr.length));
}

function snapHarmonicSimHz(targetHz: number, dfHz: number, minHz: number, maxHz: number): number {
  const snapped = Math.round(targetHz / dfHz) * dfHz;
  return clamp(snapped, minHz, maxHz);
}

function buildSharedMessage(options: {
  kind: TradeoffMessageKind;
  n: number;
  simFs: number;
  simW: number;
  simFm: number;
  ampV: number;
  videoPedestal: boolean;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;
}): Float32Array {
  const {
    kind,
    n,
    simFs,
    simW,
    simFm,
    ampV,
    videoPedestal,
    customAudioSamples,
    customAudioSampleRateHz,
  } = options;
  const out = new Float32Array(n);
  const df = simFs / n;

  if (kind === 'audio-file' && customAudioSamples && customAudioSamples.length > 0) {
    const srcFs = Math.max(4000, customAudioSampleRateHz ?? 44100);
    const srcLen = customAudioSamples.length;
    const winRatio = (n / simFs) * (simW / 1000);
    const srcWinLen = Math.min(srcLen, Math.max(64, Math.round(winRatio * srcFs)));
    let bestStart = 0;
    if (srcLen > srcWinLen) {
      let bestE = -1;
      const hop = Math.max(1, Math.floor(srcWinLen / 3));
      for (let st = 0; st + srcWinLen <= srcLen; st += hop) {
        let e = 0;
        const step = Math.max(1, Math.floor(srcWinLen / 96));
        for (let k = 0; k < srcWinLen; k += step) {
          const v = customAudioSamples[st + k];
          e += v * v;
        }
        if (e > bestE) {
          bestE = e;
          bestStart = st;
        }
      }
    }
    let mean = 0;
    for (let i = 0; i < n; i++) {
      const pos = bestStart + (i / (n - 1)) * (srcWinLen - 1);
      const i0 = Math.min(srcLen - 1, Math.floor(pos));
      const i1 = Math.min(srcLen - 1, i0 + 1);
      const frac = clamp(pos - i0, 0, 1);
      const v = customAudioSamples[i0] * (1 - frac) + customAudioSamples[i1] * frac;
      out[i] = v;
      mean += v;
    }
    mean /= n;
    for (let i = 0; i < n; i++) out[i] -= mean;
    const lp = applyFrequencyDomainFilter(out, simFs, (f) => ({
      re: Math.abs(f) <= simW ? 1 / Math.sqrt(1 + Math.pow(Math.abs(f) / (simW * 0.92), 6)) : 0,
      im: 0,
    }));
    let pk = 1e-6;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(lp[i]));
    for (let i = 0; i < n; i++) out[i] = (lp[i] / pk) * ampV;
    return out;
  }

  if (kind === 'sinusoid') {
    for (let i = 0; i < n; i++) {
      const t = i / simFs;
      out[i] = ampV * Math.cos(2 * Math.PI * simFm * t);
    }
    return out;
  }

  if (kind === 'triangle') {
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / simFs;
      const ph = ((t * simFm) % 1 + 1) % 1;
      raw[i] = 1 - 4 * Math.abs(ph - 0.5);
    }
    const bl = applyFrequencyDomainFilter(raw, simFs, (f) => ({
      re: Math.abs(f) <= simW * 1.02 ? 1 : 0,
      im: 0,
    }));
    let pk = 1e-6;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(bl[i]));
    for (let i = 0; i < n; i++) out[i] = (bl[i] / pk) * ampV;
    return out;
  }

  if (kind === 'square-pulse') {
    // Realistic finite rise-time pulse/square wave band-limited cleanly to simW
    const raw = new Float32Array(n);
    const rise = 0.04;
    for (let i = 0; i < n; i++) {
      const t = i / simFs;
      const ph = ((t * simFm) % 1 + 1) % 1;
      const duty = videoPedestal ? 0.35 : 0.5;
      let val = 0;
      if (ph < rise) val = -1 + (2 * ph) / rise;
      else if (ph < duty) val = 1;
      else if (ph < duty + rise) val = 1 - (2 * (ph - duty)) / rise;
      else val = -1;
      if (videoPedestal) {
        // Add low-frequency video luminance ramp / pedestal modulation
        const fSlow = Math.max(df, Math.round((simFm * 0.25) / df) * df);
        val = 0.65 * val + 0.35 * Math.sin(2 * Math.PI * fSlow * t);
      }
      raw[i] = val;
    }
    const bl = applyFrequencyDomainFilter(raw, simFs, (f) => {
      const af = Math.abs(f);
      if (af <= simW * 0.9) return { re: 1, im: 0 };
      if (af <= simW * 1.1) {
        const u = (af - simW * 0.9) / (simW * 0.2);
        return { re: 0.5 * (1 + Math.cos(Math.PI * u)), im: 0 };
      }
      return { re: 0, im: 0 };
    });
    let pk = 1e-6;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(bl[i]));
    for (let i = 0; i < n; i++) out[i] = (bl[i] / pk) * ampV;
    return out;
  }

  if (kind === 'multi-tone') {
    const f1 = snapHarmonicSimHz(Math.min(simFm, simW * 0.32), df, df * 2, simW * 0.45);
    const f2 = snapHarmonicSimHz(Math.min(simW * 0.64, f1 * 1.9), df, f1 + df * 2, simW * 0.72);
    const f3 = snapHarmonicSimHz(Math.min(simW * 0.92, f1 * 2.8), df, f2 + df * 2, simW * 0.96);
    for (let i = 0; i < n; i++) {
      const t = i / simFs;
      out[i] =
        0.52 * Math.cos(2 * Math.PI * f1 * t) +
        0.31 * Math.cos(2 * Math.PI * f2 * t + 0.35) +
        0.17 * Math.cos(2 * Math.PI * f3 * t - 0.45);
    }
    let pk = 1e-6;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(out[i]));
    for (let i = 0; i < n; i++) out[i] = (out[i] / pk) * ampV;
    return out;
  }

  // speech-audio: voiced pitch + formants + slow syllable envelope across 0.1W .. 0.95W
  const fPitch = snapHarmonicSimHz(Math.min(simFm, simW * 0.24), df, df * 2, simW * 0.32);
  const fForm1 = snapHarmonicSimHz(fPitch * 2.2, df, fPitch + df * 2, simW * 0.62);
  const fForm2 = snapHarmonicSimHz(fPitch * 3.6, df, fForm1 + df * 2, simW * 0.92);
  const fSyll = snapHarmonicSimHz(Math.max(df, fPitch * 0.35), df, df, fPitch);
  for (let i = 0; i < n; i++) {
    const t = i / simFs;
    const syllEnv = 0.68 + 0.32 * Math.cos(2 * Math.PI * fSyll * t - 0.4);
    out[i] =
      syllEnv *
      (0.54 * Math.cos(2 * Math.PI * fPitch * t) +
        0.32 * Math.cos(2 * Math.PI * fForm1 * t + 0.5) +
        0.14 * Math.cos(2 * Math.PI * fForm2 * t - 0.25));
  }
  let mean = 0;
  for (let i = 0; i < n; i++) mean += out[i];
  mean /= n;
  let pk = 1e-6;
  for (let i = 0; i < n; i++) {
    out[i] -= mean;
    pk = Math.max(pk, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] = (out[i] / pk) * ampV;
  return out;
}

function buildVsbFilterFn(
  carrierSimHz: number,
  simW: number,
  vestigeFrac: number,
  symmetryError: number,
): (fHz: number) => { re: number; im: number } {
  const fv = Math.max(24, vestigeFrac * simW);
  const upperStop = carrierSimHz + simW * 1.12;
  const rollEnd = upperStop + Math.max(32, simW * 0.14);
  return (fHz: number) => {
    const af = Math.abs(fHz);
    const delta = af - carrierSimHz;
    if (delta < -fv - 24 || af > rollEnd) return { re: 0, im: 0 };
    if (delta < -fv) {
      const u = clamp((delta + fv + 24) / 24, 0, 1);
      return { re: 0.08 * u, im: 0 };
    }
    if (delta <= fv) {
      // Odd-symmetric linear/raised-cosine vestige centered at 0.5 at fc
      const base = 0.5 + 0.5 * (delta / fv);
      const asym = symmetryError * Math.cos((Math.PI * 0.5 * delta) / fv);
      return { re: clamp(base + asym, 0, 1.35), im: 0 };
    }
    if (af <= upperStop) return { re: 1, im: 0 };
    const u = clamp((rollEnd - af) / (rollEnd - upperStop), 0, 1);
    return { re: 0.5 * (1 - Math.cos(Math.PI * u)), im: 0 };
  };
}

function measureRecoveredSnrAndFidelity(
  ref: Float32Array,
  cand: Float32Array,
  marginSamples: number,
): { snrDb: number; fidelityPct: number; aligned: Float32Array } {
  const n = ref.length;
  const start = Math.min(marginSamples, Math.floor(n * 0.12));
  const end = Math.max(start + 32, n - start);
  const count = end - start;

  let refMean = 0;
  let candMean = 0;
  for (let i = start; i < end; i++) {
    refMean += ref[i];
    candMean += cand[i];
  }
  refMean /= count;
  candMean /= count;

  let dot = 0;
  let refEnergy = 0;
  let candEnergy = 0;
  for (let i = start; i < end; i++) {
    const r = ref[i] - refMean;
    const c = cand[i] - candMean;
    dot += r * c;
    refEnergy += r * r;
    candEnergy += c * c;
  }

  const rawGain = refEnergy > 1e-12 ? dot / refEnergy : 1;
  // Preserve genuine nulling when coherent LO reaches ~90 deg without dividing by ~0
  const safeGain =
    Math.abs(rawGain) >= 0.04 ? rawGain : rawGain >= 0 ? 0.04 : -0.04;

  const aligned = new Float32Array(n);
  let errEnergy = 0;
  for (let i = 0; i < n; i++) {
    const v = (cand[i] - candMean) / safeGain + refMean;
    aligned[i] = v;
    if (i >= start && i < end) {
      const diff = v - ref[i];
      errEnergy += diff * diff;
    }
  }

  // If gain collapsed near zero, reflect true signal loss directly
  const sigPow = refEnergy / count;
  const errPow = Math.max(1e-12, errEnergy / count);
  const rawSnrDb = 10 * Math.log10(sigPow / errPow);
  const corr =
    refEnergy > 1e-12 && candEnergy > 1e-12
      ? dot / Math.sqrt(refEnergy * candEnergy)
      : 0;
  const nrmse = Math.sqrt(errPow / Math.max(1e-12, sigPow));
  const fidelityPct = clamp(
    Math.max(0, corr) * 100 * (1 / (1 + 0.35 * nrmse * nrmse)),
    0,
    100,
  );

  return {
    snrDb: clamp(rawSnrDb, -25, 60),
    fidelityPct,
    aligned,
  };
}

function applyNonlinearPa(
  rfSignal: Float32Array,
  simFs: number,
  carrierSimHz: number,
  passHalfBwSim: number,
  backoffDb: number,
  targetRmsV: number,
): { output: Float32Array; distortionPct: number } {
  const n = rfSignal.length;
  const hilb = hilbert(rfSignal);
  // Saturation ceiling scales with back-off relative to target nominal RMS:
  // at 0 dB backoff, Vsat = targetRms * sqrt(2) * 1.05 (clips envelope peaks above constant-envelope peak)
  const backoffLin = Math.pow(10, clamp(backoffDb, 0, 12) / 20);
  const vSat = Math.max(1e-4, targetRmsV * Math.SQRT2 * backoffLin * 1.02);

  const compressed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const env = Math.hypot(rfSignal[i], hilb[i]);
    if (env > 1e-9) {
      // Soft-saturation AM/AM compression preserving instantaneous carrier phase
      const compressedEnv = vSat * Math.tanh(env / vSat);
      compressed[i] = (rfSignal[i] / env) * compressedEnv;
    }
  }

  // Zonal BPF passes fundamental zone around fc
  const zoneHalf = Math.min(carrierSimHz * 0.72, Math.max(passHalfBwSim * 1.45, 2400));
  const zonal = applyFrequencyDomainFilter(compressed, simFs, (f) => {
    const af = Math.abs(f);
    return {
      re: af >= carrierSimHz - zoneHalf && af <= carrierSimHz + zoneHalf ? 1 : 0,
      im: 0,
    };
  });

  // Measure clipping distortion normalized to same RMS
  const rmsIn = rms(rfSignal);
  const rmsOut = rms(zonal);
  const scale = rmsOut > 1e-9 ? rmsIn / rmsOut : 1;
  let diffSq = 0;
  for (let i = 0; i < n; i++) {
    const d = zonal[i] * scale - rfSignal[i];
    diffSq += d * d;
  }
  const distortionPct = clamp(
    (Math.sqrt(diffSq / n) / Math.max(1e-6, rmsIn)) * 100,
    0,
    100,
  );

  return { output: zonal, distortionPct };
}

function buildComplexityFactors(
  id: SchemeId,
  syncQualityPct: number,
): ComplexityFactors {
  const syncPenalty = (100 - clamp(syncQualityPct, 0, 100)) / 100;
  switch (id) {
    case 'AM':
      return {
        carrierSync: 0.0,
        filterSelectivity: 1.0,
        phaseFreqSensitivity: 0.2,
        hardwareAndPower: 0.9,
        totalScore: 2.1,
        mainRequirement: 'Envelope detection (diode + RC)',
        rxPowerClass: 'Low',
      };
    case 'DSB-SC':
      return {
        carrierSync: 2.4,
        filterSelectivity: 1.1,
        phaseFreqSensitivity: Number((2.0 + 0.5 * syncPenalty).toFixed(1)),
        hardwareAndPower: 1.4,
        totalScore: Number(clamp(6.9 + 0.5 * syncPenalty, 1, 10).toFixed(1)),
        mainRequirement: 'Coherent carrier recovery (Costas/squaring) & product detector',
        rxPowerClass: 'Moderate',
      };
    case 'SSB-SC':
      return {
        carrierSync: 2.7,
        filterSelectivity: 2.6,
        phaseFreqSensitivity: Number((2.4 + 0.3 * syncPenalty).toFixed(1)),
        hardwareAndPower: 1.5,
        totalScore: Number(clamp(9.2 + 0.3 * syncPenalty, 1, 10).toFixed(1)),
        mainRequirement: 'Precision BFO reinsertion & sharp crystal/Hilbert sideband filtering',
        rxPowerClass: 'Moderate',
      };
    case 'VSB':
      return {
        carrierSync: 2.1,
        filterSelectivity: 2.2,
        phaseFreqSensitivity: 1.8,
        hardwareAndPower: 1.5,
        totalScore: 7.6,
        mainRequirement: 'Vestigial-slope IF response + coherent/synchronous recovery',
        rxPowerClass: 'Moderate',
      };
    case 'FM':
      return {
        carrierSync: 0.5,
        filterSelectivity: 1.5,
        phaseFreqSensitivity: 0.8,
        hardwareAndPower: 2.3,
        totalScore: 5.1,
        mainRequirement: 'Wideband IF + hard limiter + discriminator / PLL',
        rxPowerClass: 'Higher',
      };
    case 'PM':
      return {
        carrierSync: 2.0,
        filterSelectivity: 1.5,
        phaseFreqSensitivity: Number((2.1 + 0.4 * syncPenalty).toFixed(1)),
        hardwareAndPower: 2.0,
        totalScore: Number(clamp(7.6 + 0.4 * syncPenalty, 1, 10).toFixed(1)),
        mainRequirement: 'Phase-sensitive coherent reference / carrier-tracking PLL',
        rxPowerClass: 'Higher',
      };
  }
}

interface SingleSchemeChannelSim {
  txWaveform: Float32Array;
  txEnvelopeUpper?: Float32Array;
  txEnvelopeLower?: Float32Array;
  noisyRxWaveform: Float32Array;
  recoveredWaveform: Float32Array;
  paClippingDistortionPct: number;
  preDetectionCnrDb: number;
  measuredOutputSnrDb: number;
  fidelityPct: number;
  clicksPerWindow: number;
  carrierPowerW: number;
  sidebandPowerW: number;
  txAvgPowerW: number;
  txPeakPowerW: number;
}

function simulateAllSchemesOnce(options: {
  n: number;
  simFs: number;
  simFc: number;
  simW: number;
  physScale: number;
  message: Float32Array;
  messageHilb: Float32Array;
  mNorm: Float32Array;
  mHilbNorm: Float32Array;
  pmNorm: number;
  params: TradeoffLabParams;
  gammaDb: number;
  fmDevSimHz: number;
  pmBetaUsed: number;
  seed: number;
  computeSpectraEnvelope: boolean;
}): Record<SchemeId, SingleSchemeChannelSim> {
  const {
    n,
    simFs,
    simFc,
    simW,
    physScale,
    message,
    messageHilb,
    mNorm,
    mHilbNorm,
    pmNorm,
    params,
    gammaDb,
    fmDevSimHz,
    pmBetaUsed,
    seed,
    computeSpectraEnvelope,
  } = options;

  const mu = clamp(params.amModIndexMu, 0.05, 1.5);
  const chanHalfBwSim = clamp(
    ((params.availableChannelBwKhz * 1000) / Math.max(1e-6, physScale)) * 0.5,
    simW * 0.2,
    simFc * 0.72,
  );
  const targetAvgPowerW = Math.max(0.05, params.txPowerWatts);

  // Build baseline unscaled modulated waveforms
  const rawWaves: Record<SchemeId, Float32Array> = {
    AM: new Float32Array(n),
    'DSB-SC': new Float32Array(n),
    'SSB-SC': new Float32Array(n),
    VSB: new Float32Array(n),
    FM: new Float32Array(n),
    PM: new Float32Array(n),
  };

  let integral = 0;
  let meanNorm = 0;
  for (let i = 0; i < n; i++) meanNorm += mNorm[i];
  meanNorm /= n;

  for (let i = 0; i < n; i++) {
    const t = i / simFs;
    const c = Math.cos(2 * Math.PI * simFc * t);
    const s = Math.sin(2 * Math.PI * simFc * t);

    rawWaves.AM[i] = (1 + mu * mNorm[i]) * c;
    rawWaves['DSB-SC'][i] = mNorm[i] * c;

    const sbSign = params.ssbSideband === 'usb' ? -1 : 1;
    rawWaves['SSB-SC'][i] = 0.5 * (mNorm[i] * c + sbSign * mHilbNorm[i] * s);

    // Base signal for VSB before asymmetric VSB filter (includes optional residual carrier for TV sync)
    rawWaves.VSB[i] = (params.vsbResidualCarrier + mNorm[i]) * c;

    integral += (mNorm[i] - meanNorm) / simFs;
    rawWaves.FM[i] = Math.cos(2 * Math.PI * simFc * t + 2 * Math.PI * fmDevSimHz * integral);
    rawWaves.PM[i] = Math.cos(2 * Math.PI * simFc * t + pmBetaUsed * mNorm[i]);
  }

  // Practical SSB near-carrier filter roll-off (exposes Experiment 7 & TV DC droop)
  if (params.ssbPracticalTransitionFrac > 0.01) {
    const transSim = params.ssbPracticalTransitionFrac * simW;
    rawWaves['SSB-SC'] = applyFrequencyDomainFilter(rawWaves['SSB-SC'], simFs, (f) => {
      const af = Math.abs(f);
      const dist = params.ssbSideband === 'usb' ? af - simFc : simFc - af;
      if (dist <= 0) return { re: 0, im: 0 };
      if (dist < transSim) {
        const u = dist / transSim;
        return { re: 0.5 * (1 - Math.cos(Math.PI * u)), im: 0 };
      }
      return { re: 1, im: 0 };
    });
  }

  // Apply VSB asymmetric filter H_VSB(f)
  const vsbFilterFn = buildVsbFilterFn(
    simFc,
    simW,
    params.vsbVestigeFrac,
    params.vsbSymmetryError,
  );
  rawWaves.VSB = applyFrequencyDomainFilter(rawWaves.VSB, simFs, vsbFilterFn);

  // Apply TX normalization mode
  const scaledTx: Record<SchemeId, Float32Array> = {
    AM: new Float32Array(n),
    'DSB-SC': new Float32Array(n),
    'SSB-SC': new Float32Array(n),
    VSB: new Float32Array(n),
    FM: new Float32Array(n),
    PM: new Float32Array(n),
  };
  const carrierPowerMap: Record<SchemeId, number> = {
    AM: 0,
    'DSB-SC': 0,
    'SSB-SC': 0,
    VSB: 0,
    FM: 0,
    PM: 0,
  };
  const sidebandPowerMap: Record<SchemeId, number> = {
    AM: 0,
    'DSB-SC': 0,
    'SSB-SC': 0,
    VSB: 0,
    FM: 0,
    PM: 0,
  };
  const paDistortionMap: Record<SchemeId, number> = {
    AM: 0,
    'DSB-SC': 0,
    'SSB-SC': 0,
    VSB: 0,
    FM: 0,
    PM: 0,
  };

  const schemeList: SchemeId[] = ['AM', 'DSB-SC', 'SSB-SC', 'VSB', 'FM', 'PM'];
  const refTargetRms = Math.sqrt(targetAvgPowerW);
  const peakRefV = Math.sqrt(2 * targetAvgPowerW);

  for (const id of schemeList) {
    const raw = rawWaves[id];
    const rawRms = Math.max(1e-6, rms(raw));
    let rawPeak = 1e-6;
    for (let i = 0; i < n; i++) rawPeak = Math.max(rawPeak, Math.abs(raw[i]));

    let scale = 1;
    if (params.txNormMode === 'equal-peak-amp') {
      scale = peakRefV / rawPeak;
    } else {
      // equal-avg-power, equal-rx-power, and equal-bw normalize average TX power to P_T
      scale = refTargetRms / rawRms;
    }

    for (let i = 0; i < n; i++) scaledTx[id][i] = raw[i] * scale;

    // Optional nonlinear saturating PA stage before antenna
    if (params.paMode === 'saturating') {
      const halfBw =
        id === 'SSB-SC'
          ? simW * 0.55
          : id === 'VSB'
          ? simW * (0.5 + params.vsbVestigeFrac * 0.5)
          : id === 'FM'
          ? fmDevSimHz + simW
          : id === 'PM'
          ? pmBetaUsed * simW + simW
          : simW;
      const paRes = applyNonlinearPa(
        scaledTx[id],
        simFs,
        simFc,
        halfBw,
        params.paBackoffDb,
        refTargetRms,
      );
      scaledTx[id] = paRes.output;
      paDistortionMap[id] = paRes.distortionPct;
    }

    const totalP = Math.pow(rms(scaledTx[id]), 2);
    if (id === 'AM') {
      const pcShare = 1 / (1 + mu * mu * pmNorm);
      carrierPowerMap[id] = totalP * pcShare;
      sidebandPowerMap[id] = totalP - carrierPowerMap[id];
    } else if (id === 'VSB' && params.vsbResidualCarrier > 0.005) {
      // Measure residual carrier bin power around simFc relative to total VSB power
      const re = new Float32Array(n);
      const im = new Float32Array(n);
      re.set(scaledTx[id]);
      fftRadix2(re, im, false);
      const fcBin = Math.round(simFc / (simFs / n));
      let carEnergy = 0;
      let totEnergy = 0;
      for (let k = 1; k < n / 2; k++) {
        const e = re[k] * re[k] + im[k] * im[k];
        totEnergy += e;
        if (Math.abs(k - fcBin) <= 1) carEnergy += e;
      }
      const carFrac = totEnergy > 1e-12 ? clamp(carEnergy / totEnergy, 0, 0.9) : 0;
      carrierPowerMap[id] = totalP * carFrac;
      sidebandPowerMap[id] = totalP * (1 - carFrac);
    } else {
      carrierPowerMap[id] = 0;
      sidebandPowerMap[id] = totalP;
    }
  }

  // Generate shared physical channel impairments
  const rng = createSeededRng(seed);
  const rawWhite = new Float32Array(n);
  for (let i = 0; i < n; i++) rawWhite[i] = sampleGaussian(rng);

  // Impulse spikes
  const impulseWave = new Float32Array(n);
  if (params.impulseNoisePct > 0) {
    const pImpulse = (params.impulseNoisePct / 100) * 0.018;
    const ampImp = refTargetRms * (2.5 + 4.5 * (params.impulseNoisePct / 40));
    for (let i = 0; i < n; i++) {
      if (rng() < pImpulse) {
        impulseWave[i] = (rng() > 0.5 ? 1 : -1) * ampImp;
      }
    }
  }

  // Flat fading + amplitude noise multiplicative envelope
  const fadeDepth = clamp(params.fadingDepthPct, 0, 80) / 100;
  const ampNoiseFrac = clamp(params.ampNoisePct, 0, 40) / 100;
  const fFadeSim = Math.max(16, Math.round((simW * 0.08) / 16) * 16);
  const envMod = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / simFs;
    const slowFade = 1 - fadeDepth * 0.5 * (1 - Math.cos(2 * Math.PI * fFadeSim * t));
    const amRipple =
      ampNoiseFrac > 0
        ? ampNoiseFrac *
          (0.62 * Math.cos(2 * Math.PI * (simW * 0.14) * t) +
            0.38 * Math.sin(2 * Math.PI * (simW * 0.23) * t))
        : 0;
    envMod[i] = Math.max(0.18, slowFade * (1 + amRipple));
  }

  // Adjacent-channel interferer at simFc + max(chanHalfBwSim * 1.15, simW * 1.45)
  const aciWave = new Float32Array(n);
  if (params.aciEnabled) {
    const fInt = clamp(
      simFc + Math.max(chanHalfBwSim * 1.08, simW * 1.35),
      simFc + simW * 1.15,
      simFs * 0.44,
    );
    const aciAmp = refTargetRms * Math.SQRT2 * Math.pow(10, clamp(params.aciLevelDb, -45, -2) / 20);
    for (let i = 0; i < n; i++) {
      const t = i / simFs;
      aciWave[i] = aciAmp * Math.cos(2 * Math.PI * fInt * t + 0.6 * Math.sin(2 * Math.PI * 192 * t));
    }
  }

  // Receiver sync quality & errors
  const syncScale = 1 + ((100 - clamp(params.syncQualityPct, 0, 100)) / 100) * 1.2;
  const phiErrRad = ((clamp(params.loPhaseErrorDeg, -75, 75) * syncScale) * Math.PI) / 180;
  const dfSimErr =
    clamp(params.loFreqOffsetHz, -150, 150) * syncScale / Math.max(1e-6, physScale);
  const pmTrackRad = ((clamp(params.pmPhaseTrackErrDeg, 0, 45) * syncScale) * Math.PI) / 180;

  const gammaLin = Math.pow(10, gammaDb / 10);
  // N0 baseline calibrated against targetAvgPowerW at baseband bandwidth simW:
  // gamma = P_ref / (N0 * simW)  =>  N0 = P_ref / (gamma * simW)
  const baseN0 = targetAvgPowerW / Math.max(1e-6, gammaLin * simW);
  const totalBaseWhiteVar = baseN0 * (simFs / 2); // variance across full [0, simFs/2]

  const outMap = {} as Record<SchemeId, SingleSchemeChannelSim>;
  const pmCarsonHalf = pmBetaUsed * simW + simW;
  const fmCarsonHalf = fmDevSimHz + simW;

  for (const id of schemeList) {
    const tx = scaledTx[id];

    // Occupied RF IF passband around simFc
    let rxHalfBw = simW;
    if (id === 'SSB-SC') rxHalfBw = simW * 0.56;
    else if (id === 'VSB') rxHalfBw = simW * 0.5 * (1 + params.vsbVestigeFrac);
    else if (id === 'FM') rxHalfBw = fmCarsonHalf;
    else if (id === 'PM') rxHalfBw = pmCarsonHalf;

    // 1. Apply channel multipath / flat fading + amp noise + frequency-selective tilt
    const faded = new Float32Array(n);
    for (let i = 0; i < n; i++) faded[i] = tx[i] * envMod[i];

    // Equal RX power comparison scales received RMS before noise addition to match targetAvgPowerW
    if (params.txNormMode === 'equal-rx-power') {
      const fRms = Math.max(1e-6, rms(faded));
      const rxScale = refTargetRms / fRms;
      for (let i = 0; i < n; i++) faded[i] *= rxScale;
    }

    // Frequency-selective channel tilt / notch + hard channel bandwidth truncation mask
    // Center the available channel passband on each scheme's active spectral band (e.g. USB occupies [fc, fc+W])
    const chanCenterSim =
      id === 'SSB-SC'
        ? params.ssbSideband === 'usb'
          ? simFc + simW * 0.5
          : simFc - simW * 0.5
        : id === 'VSB'
        ? simFc + simW * (1 - params.vsbVestigeFrac) * 0.5
        : simFc;
    const tiltDb = clamp(params.freqSelectiveTiltDb, 0, 16);
    const chanDistorted = applyFrequencyDomainFilter(faded, simFs, (f) => {
      const af = Math.abs(f);
      const chanOffset = af - chanCenterSim;
      const offset = af - simFc;
      // Channel bandwidth truncation mask
      const inChannel = Math.abs(chanOffset) <= chanHalfBwSim;
      const bwMask = inChannel
        ? 1
        : Math.exp(-Math.pow((Math.abs(chanOffset) - chanHalfBwSim) / Math.max(32, simW * 0.12), 2));
      if (bwMask < 0.01) return { re: 0, im: 0 };

      let mag = bwMask;
      let phase = 0;
      if (tiltDb > 0.2) {
        // Asymmetric notch/tilt across passband causing linear & AM-to-PM distortion
        const u = clamp(offset / Math.max(120, simW), -2.5, 2.5);
        const gainDb = -0.45 * tiltDb * (u + 0.55 * u * u);
        mag *= Math.pow(10, clamp(gainDb, -18, 4) / 20);
        phase = -0.18 * (tiltDb / 10) * u * u * Math.sign(f || 1);
      }
      return { re: mag * Math.cos(phase), im: mag * Math.sin(phase) };
    });

    // 2. Calibrate noise PSD according to selected fairness basis
    const sigRxPow = Math.max(1e-9, Math.pow(rms(chanDistorted), 2));
    const effectiveBpfHalf = Math.min(chanHalfBwSim, rxHalfBw);
    const effectiveFilterBw = Math.max(64, id === 'SSB-SC' ? simW : 2 * effectiveBpfHalf);

    let noiseRmsScale = Math.sqrt(totalBaseWhiteVar);
    if (params.noiseBasis === 'same-noise-power') {
      // Total noise inside this receiver's IF bandwidth equals N0 * (2 * simW) reference
      const targetIfNoisePow = baseN0 * simW;
      const scaleForIf = Math.sqrt((targetIfNoisePow / effectiveFilterBw) * (simFs / 2));
      noiseRmsScale = scaleForIf;
    } else if (params.noiseBasis === 'same-rx-power') {
      // Hold input signal-to-noise density referenced to actual received signal power
      const n0Rx = sigRxPow / Math.max(1e-6, gammaLin * simW);
      noiseRmsScale = Math.sqrt(n0Rx * (simFs / 2));
    }

    const totalChannelRx = new Float32Array(n);
    const bandInputOnlyNoise = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const wn = rawWhite[i] * noiseRmsScale + impulseWave[i];
      bandInputOnlyNoise[i] = wn;
      totalChannelRx[i] = chanDistorted[i] + wn + aciWave[i];
    }

    // 3. Apply receiver pre-detection IF BPF matching the scheme's RF bandwidth & channel limit
    const bpfLow =
      id === 'SSB-SC'
        ? params.ssbSideband === 'usb'
          ? simFc - simW * 0.08
          : simFc - Math.min(chanHalfBwSim, simW * 1.08)
        : id === 'VSB'
        ? simFc - Math.min(chanHalfBwSim, simW * params.vsbVestigeFrac * 1.15)
        : simFc - Math.min(chanHalfBwSim, rxHalfBw * 1.05);

    const bpfHigh =
      id === 'SSB-SC'
        ? params.ssbSideband === 'usb'
          ? simFc + Math.min(chanHalfBwSim, simW * 1.08)
          : simFc + simW * 0.08
        : id === 'VSB'
        ? simFc + Math.min(chanHalfBwSim, simW * 1.08)
        : simFc + Math.min(chanHalfBwSim, rxHalfBw * 1.05);

    const rxFilter = (f: number) => {
      const af = Math.abs(f);
      if (af >= bpfLow && af <= bpfHigh) return { re: 1, im: 0 };
      const dist = af < bpfLow ? bpfLow - af : af - bpfHigh;
      const edge = Math.exp(-Math.pow(dist / Math.max(24, simW * 0.08), 2));
      return { re: edge > 0.01 ? edge : 0, im: 0 };
    };

    const rxSigFiltered = applyFrequencyDomainFilter(chanDistorted, simFs, rxFilter);
    const rxNoiseFiltered = applyFrequencyDomainFilter(bandInputOnlyNoise, simFs, rxFilter);
    const rxAciFiltered = params.aciEnabled
      ? applyFrequencyDomainFilter(aciWave, simFs, rxFilter)
      : new Float32Array(n);

    const ifOut = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      ifOut[i] = rxSigFiltered[i] + rxNoiseFiltered[i] + rxAciFiltered[i];
    }

    const pSigIf = Math.max(1e-12, Math.pow(rms(rxSigFiltered), 2));
    const pNoiseIf = Math.max(
      1e-12,
      Math.pow(rms(rxNoiseFiltered), 2) + Math.pow(rms(rxAciFiltered), 2),
    );
    const preDetectionCnrDb = 10 * Math.log10(pSigIf / pNoiseIf);

    // 4. Functional receiver demodulation
    let rawDemod: Float32Array;
    let clicks = 0;

    if (id === 'AM') {
      // Envelope detector via analytic magnitude |z_if(t)| followed by baseband LPF
      const hIf = hilbert(ifOut);
      const env = new Float32Array(n);
      for (let i = 0; i < n; i++) env[i] = Math.hypot(ifOut[i], hIf[i]);
      rawDemod = applyFrequencyDomainFilter(env, simFs, (f) => ({
        re: Math.abs(f) <= simW * 1.08 ? 1 : 0,
        im: 0,
      }));
    } else if (id === 'DSB-SC' || id === 'SSB-SC' || id === 'VSB') {
      const mixed = new Float32Array(n);
      const gainMult = id === 'SSB-SC' ? 4 : 2;
      for (let i = 0; i < n; i++) {
        const t = i / simFs;
        const lo = Math.cos(2 * Math.PI * (simFc + dfSimErr) * t + phiErrRad);
        mixed[i] = gainMult * ifOut[i] * lo;
      }
      rawDemod = applyFrequencyDomainFilter(mixed, simFs, (f) => ({
        re: Math.abs(f) <= simW * 1.08 ? 1 : 0,
        im: 0,
      }));
    } else {
      // FM & PM: optional hard limiter -> analytic angle extraction -> discriminator or phase detector
      const hIf = hilbert(ifOut);
      const preLpf = new Float32Array(n);
      let prevAng = 0;
      let unwrapped = 0;
      const sigIfRms = Math.max(1e-6, rms(rxSigFiltered) * Math.SQRT2);

      for (let i = 0; i < n; i++) {
        const t = i / simFs;
        const c = Math.cos(2 * Math.PI * (simFc + (id === 'PM' ? dfSimErr * 0.25 : 0)) * t);
        const s = Math.sin(2 * Math.PI * (simFc + (id === 'PM' ? dfSimErr * 0.25 : 0)) * t);
        const iBase = ifOut[i] * c + hIf[i] * s;
        const qBase = hIf[i] * c - ifOut[i] * s;

        const envRatio = params.fmLimiterEnabled
          ? 1.0
          : Math.hypot(iBase, qBase) / sigIfRms;
        const ang = Math.atan2(qBase, iBase);

        if (i > 0) {
          let dPhi = ang - prevAng;
          if (dPhi > Math.PI) dPhi -= 2 * Math.PI;
          if (dPhi < -Math.PI) dPhi += 2 * Math.PI;
          unwrapped += dPhi;

          const instFreqSim = (dPhi * simFs) / (2 * Math.PI);
          if (Math.abs(instFreqSim) > Math.max(fmDevSimHz, pmBetaUsed * simW) * 1.9 + simW) {
            clicks += 1;
          }
          if (id === 'FM') {
            preLpf[i] = (instFreqSim / Math.max(1, fmDevSimHz)) * params.messageAmpV * envRatio;
          } else {
            // PM phase detector includes phase tracking error ripple
            const trackErr =
              pmTrackRad * (0.65 * Math.sin(2 * Math.PI * (simW * 0.18) * t) + 0.35);
            preLpf[i] =
              ((unwrapped + trackErr) / Math.max(0.05, pmBetaUsed)) *
              params.messageAmpV *
              envRatio;
          }
        } else {
          unwrapped = ang;
        }
        prevAng = ang;
      }
      preLpf[0] = preLpf[1] ?? 0;

      // Remove residual linear drift on PM caused by carrier phase unwrap offset
      if (id === 'PM') {
        const startSlope = preLpf[Math.floor(n * 0.15)];
        const endSlope = preLpf[Math.floor(n * 0.85)];
        const slope = (endSlope - startSlope) / Math.max(1, Math.floor(n * 0.7));
        for (let i = 0; i < n; i++) {
          preLpf[i] -= slope * (i - n * 0.5);
        }
      }

      rawDemod = applyFrequencyDomainFilter(preLpf, simFs, (f) => ({
        re: Math.abs(f) <= simW * 1.06 ? 1 : 0,
        im: 0,
      }));
    }

    const margin = Math.min(256, Math.floor(n * 0.08));
    const check = measureRecoveredSnrAndFidelity(message, rawDemod, margin);

    let envUpper: Float32Array | undefined;
    let envLower: Float32Array | undefined;
    if (computeSpectraEnvelope && (id === 'AM' || id === 'DSB-SC' || id === 'FM' || id === 'PM')) {
      const hTx = hilbert(scaledTx[id]);
      envUpper = new Float32Array(n);
      envLower = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const e = Math.hypot(scaledTx[id][i], hTx[i]);
        envUpper[i] = e;
        envLower[i] = -e;
      }
    }

    let pk = 0;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(scaledTx[id][i]));

    outMap[id] = {
      txWaveform: scaledTx[id],
      txEnvelopeUpper: envUpper,
      txEnvelopeLower: envLower,
      noisyRxWaveform: ifOut,
      recoveredWaveform: check.aligned,
      paClippingDistortionPct: paDistortionMap[id],
      preDetectionCnrDb,
      measuredOutputSnrDb: check.snrDb,
      fidelityPct: check.fidelityPct,
      clicksPerWindow: clicks,
      carrierPowerW: carrierPowerMap[id],
      sidebandPowerW: sidebandPowerMap[id],
      txAvgPowerW: Math.pow(rms(scaledTx[id]), 2),
      txPeakPowerW: pk * pk,
    };
  }

  return outMap;
}

export function evaluateTradeoffLab(
  paramsInput: TradeoffLabParams,
  seed = 909,
): TradeoffLabResult {
  const params: TradeoffLabParams = {
    ...paramsInput,
    messageBwHz: clamp(paramsInput.messageBwHz, 800, 20000),
    messageToneHz: clamp(paramsInput.messageToneHz, 200, Math.min(20000, paramsInput.messageBwHz)),
    messageAmpV: clamp(paramsInput.messageAmpV, 0.3, 1.5),
  };

  const n = 4096;
  const simFs = 65536;
  const dfSim = simFs / n; // 16 Hz
  const simFc = 14400; // 900 * 16 Hz
  const simW = 800; // 50 * 16 Hz represents physical messageBwHz
  const physScale = params.messageBwHz / simW; // physical Hz per 1 sim Hz
  const toneRatio = clamp(params.messageToneHz / params.messageBwHz, 0.08, 1.0);
  const simFm = snapHarmonicSimHz(toneRatio * simW, dfSim, dfSim * 4, simW);

  const message = buildSharedMessage({
    kind: params.messageKind,
    n,
    simFs,
    simW,
    simFm,
    ampV: params.messageAmpV,
    videoPedestal: params.videoPedestal,
    customAudioSamples: params.customAudioSamples,
    customAudioSampleRateHz: params.customAudioSampleRateHz,
  });
  const messageHilb = hilbert(message);

  // Peak normalize mNorm and compute actual RMS ratio Pm_norm
  let mMaxAbs = 1e-6;
  let mSqSum = 0;
  for (let i = 0; i < n; i++) {
    mMaxAbs = Math.max(mMaxAbs, Math.abs(message[i]));
    mSqSum += message[i] * message[i];
  }
  const mNorm = new Float32Array(n);
  const mHilbNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mNorm[i] = message[i] / mMaxAbs;
    mHilbNorm[i] = messageHilb[i] / mMaxAbs;
  }
  const pmNorm = clamp(mSqSum / n / (mMaxAbs * mMaxAbs), 0.01, 1.0);

  // Compute physical message derivative max|dm/dt| in V/s for PM frequency deviation
  // Δf_PM = (kp / 2π) * max|dm/dt|
  const dtPhys = 1 / (simFs * physScale);
  let maxSlopeVPerSec = 0;
  const marginDeriv = 64;
  for (let i = marginDeriv; i < n - marginDeriv; i++) {
    const slope = Math.abs(message[i + 1] - message[i - 1]) / (2 * dtPhys);
    if (slope > maxSlopeVPerSec) maxSlopeVPerSec = slope;
  }

  // Compute FM & PM deviations in physical Hz & simulation Hz
  const rawFmPeakDevHz =
    params.fmBandOption === 'narrowband'
      ? Math.min(params.fmKfHzPerV * params.messageAmpV, params.messageBwHz * 1.5)
      : params.fmKfHzPerV * params.messageAmpV;
  const rawPmBetaRad = params.pmKpRadPerV * params.messageAmpV;
  const rawPmPeakDevHz = (params.pmKpRadPerV / (2 * Math.PI)) * maxSlopeVPerSec;

  // Under equal-bw fairness mode, cap FM & PM deviation to fit within availableChannelBwKhz
  const chanHalfPhysHz = Math.max(params.messageBwHz * 0.5, params.availableChannelBwKhz * 500);
  const maxAngleDevHz = Math.max(params.messageBwHz * 0.15, chanHalfPhysHz - params.messageBwHz);
  const fmPeakDevHz =
    params.txNormMode === 'equal-bw' ? Math.min(rawFmPeakDevHz, maxAngleDevHz) : rawFmPeakDevHz;
  const pmPeakDevHz =
    params.txNormMode === 'equal-bw' ? Math.min(rawPmPeakDevHz, maxAngleDevHz) : rawPmPeakDevHz;
  const pmBetaUsed =
    params.txNormMode === 'equal-bw' && rawPmPeakDevHz > 1e-6
      ? rawPmBetaRad * (pmPeakDevHz / rawPmPeakDevHz)
      : rawPmBetaRad;

  // Map physical FM deviation to simulation Hz (cap safely inside Nyquist guardband)
  const fmDevSimHz = clamp(fmPeakDevHz / physScale, 32, 6800);
  const pmBetaClampedSim = clamp(pmBetaUsed, 0.1, 6.5);

  const mainSim = simulateAllSchemesOnce({
    n,
    simFs,
    simFc,
    simW,
    physScale,
    message,
    messageHilb,
    mNorm,
    mHilbNorm,
    pmNorm,
    params,
    gammaDb: params.inputSnrDb,
    fmDevSimHz,
    pmBetaUsed: pmBetaClampedSim,
    seed,
    computeSpectraEnvelope: true,
  });

  // Input-SNR Sweep (4..34 dB) at fast N=2048 so sweep curves show AM & FM threshold knees cleanly
  const nSweep = 2048;
  const simFmSweep = snapHarmonicSimHz(toneRatio * simW, simFs / nSweep, (simFs / nSweep) * 2, simW);
  const sweepMsg = buildSharedMessage({
    kind: params.messageKind,
    n: nSweep,
    simFs,
    simW,
    simFm: simFmSweep,
    ampV: params.messageAmpV,
    videoPedestal: params.videoPedestal,
    customAudioSamples: params.customAudioSamples,
    customAudioSampleRateHz: params.customAudioSampleRateHz,
  });
  const sweepHilb = hilbert(sweepMsg);
  let swMax = 1e-6;
  let swSq = 0;
  for (let i = 0; i < nSweep; i++) {
    swMax = Math.max(swMax, Math.abs(sweepMsg[i]));
    swSq += sweepMsg[i] * sweepMsg[i];
  }
  const swNorm = new Float32Array(nSweep);
  const swHilbNorm = new Float32Array(nSweep);
  for (let i = 0; i < nSweep; i++) {
    swNorm[i] = sweepMsg[i] / swMax;
    swHilbNorm[i] = sweepHilb[i] / swMax;
  }
  const swPmNorm = clamp(swSq / nSweep / (swMax * swMax), 0.01, 1.0);

  const sweepInputSnrDb: number[] = [];
  const sweepMeasByScheme: Record<SchemeId, number[]> = {
    AM: [],
    'DSB-SC': [],
    'SSB-SC': [],
    VSB: [],
    FM: [],
    PM: [],
  };

  for (let g = 4; g <= 34; g += 3) {
    sweepInputSnrDb.push(g);
    const pt = simulateAllSchemesOnce({
      n: nSweep,
      simFs,
      simFc,
      simW,
      physScale,
      message: sweepMsg,
      messageHilb: sweepHilb,
      mNorm: swNorm,
      mHilbNorm: swHilbNorm,
      pmNorm: swPmNorm,
      params,
      gammaDb: g,
      fmDevSimHz,
      pmBetaUsed: pmBetaClampedSim,
      seed: seed + g * 17 + 5,
      computeSpectraEnvelope: false,
    });
    (['AM', 'DSB-SC', 'SSB-SC', 'VSB', 'FM', 'PM'] as SchemeId[]).forEach((id) => {
      sweepMeasByScheme[id].push(Number(pt[id].measuredOutputSnrDb.toFixed(2)));
    });
  }

  // Time axis in physical ms (or clean physical period view) & frequency offset axis around fc in kHz
  const timeAxisMs = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    timeAxisMs[i] = ((i / simFs) / physScale) * 1000;
  }

  // Extract baseband-centered RF spectrum slice around simFc: [-maxOffsetSim, +maxOffsetSim]
  const dfPhysKhz = (dfSim * physScale) / 1000;
  const fcBin = Math.round(simFc / dfSim);
  const maxSpanBins = Math.min(fcBin - 8, Math.floor((n / 2 - fcBin - 8)), 620);
  const specLen = maxSpanBins * 2 + 1;
  const freqAxisOffsetKhz = new Float32Array(specLen);
  for (let k = 0; k < specLen; k++) {
    freqAxisOffsetKhz[k] = (k - maxSpanBins) * dfPhysKhz;
  }

  // VSB complementary filter response H(fc + f) + H(fc - f) over 0..W
  const vsbFilterFn = buildVsbFilterFn(
    simFc,
    simW,
    params.vsbVestigeFrac,
    params.vsbSymmetryError,
  );
  const vsbOffsetsKhz: number[] = [];
  const vsbHUpper: number[] = [];
  const vsbHLower: number[] = [];
  const vsbHComp: number[] = [];
  let maxCompDev = 0;
  const wKhz = params.messageBwHz / 1000;
  for (let i = 0; i <= 40; i++) {
    const frac = i / 40;
    const fSim = frac * simW;
    const hu = vsbFilterFn(simFc + fSim).re;
    const hl = vsbFilterFn(simFc - fSim).re;
    const sum = hu + hl;
    maxCompDev = Math.max(maxCompDev, Math.abs(sum - 1.0));
    vsbOffsetsKhz.push(Number((frac * wKhz).toFixed(2)));
    vsbHUpper.push(Number(hu.toFixed(3)));
    vsbHLower.push(Number(hl.toFixed(3)));
    vsbHComp.push(Number(sum.toFixed(3)));
  }

  // Build FFT spectrum analyzer for all 6 schemes
  const schemeMeta: Record<
    SchemeId,
    {
      shortLabel: string;
      fullName: string;
      role: SignalRole;
      idealBwFormulaLabel: string;
      occupiedBwKhz: number;
      carsonIsEstimate: boolean;
      paRequirementLabel: string;
      constantEnvelope: boolean;
    }
  > = {
    AM: {
      shortLabel: 'AM',
      fullName: 'Conventional AM (DSB + Carrier)',
      role: 'carrier',
      idealBwFormulaLabel: '2W',
      occupiedBwKhz: 2 * wKhz,
      carsonIsEstimate: false,
      paRequirementLabel: 'Linear PA required (envelope varies)',
      constantEnvelope: false,
    },
    'DSB-SC': {
      shortLabel: 'DSB-SC',
      fullName: 'DSB-SC (Suppressed Carrier)',
      role: 'modulated',
      idealBwFormulaLabel: '2W',
      occupiedBwKhz: 2 * wKhz,
      carsonIsEstimate: false,
      paRequirementLabel: 'Linear PA required (phase-reversing envelope)',
      constantEnvelope: false,
    },
    'SSB-SC': {
      shortLabel: 'SSB-SC',
      fullName: 'SSB-SC (Single Sideband)',
      role: 'message',
      idealBwFormulaLabel: 'W',
      occupiedBwKhz: wKhz,
      carsonIsEstimate: false,
      paRequirementLabel: 'Linear PA required (envelope varies with m̂)',
      constantEnvelope: false,
    },
    VSB: {
      shortLabel: 'VSB',
      fullName: 'Vestigial Sideband (VSB)',
      role: 'theory',
      idealBwFormulaLabel: 'W + fv',
      occupiedBwKhz: wKhz * (1 + params.vsbVestigeFrac),
      carsonIsEstimate: false,
      paRequirementLabel: 'Linear PA required for faithful envelope',
      constantEnvelope: false,
    },
    FM: {
      shortLabel: 'FM',
      fullName: params.fmBandOption === 'narrowband' ? 'FM (Narrowband)' : 'FM (Wideband)',
      role: 'recovered',
      idealBwFormulaLabel: '≈ 2(Δf_FM + W)',
      occupiedBwKhz: 2 * (fmPeakDevHz / 1000 + wKhz),
      carsonIsEstimate: true,
      paRequirementLabel: 'Constant envelope (nonlinear Class-C/E PA OK)',
      constantEnvelope: true,
    },
    PM: {
      shortLabel: 'PM',
      fullName: 'Phase Modulation (PM)',
      role: 'noise',
      idealBwFormulaLabel: '≈ 2(Δf_PM + W)',
      occupiedBwKhz: 2 * (pmPeakDevHz / 1000 + wKhz),
      carsonIsEstimate: true,
      paRequirementLabel: 'Constant envelope (nonlinear Class-C/E PA OK)',
      constantEnvelope: true,
    },
  };

  const wNormSum = Math.max(
    1,
    params.weights.bandwidth +
      params.weights.power +
      params.weights.noise +
      params.weights.rxSimplicity +
      params.weights.fidelity,
  );

  const schemes: SchemeEvaluationResult[] = (
    ['AM', 'DSB-SC', 'SSB-SC', 'VSB', 'FM', 'PM'] as SchemeId[]
  ).map((id) => {
    const sim = mainSim[id];
    const meta = schemeMeta[id];

    // Compute clean & noisy spectra centered on simFc
    const txRe = new Float32Array(n);
    const txIm = new Float32Array(n);
    const rxRe = new Float32Array(n);
    const rxIm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
      txRe[i] = sim.txWaveform[i] * hann;
      rxRe[i] = sim.noisyRxWaveform[i] * hann;
    }
    fftRadix2(txRe, txIm, false);
    fftRadix2(rxRe, rxIm, false);

    const txSpecLin = new Float32Array(specLen);
    const txSpecDb = new Float32Array(specLen);
    const rxSpecDb = new Float32Array(specLen);
    let txMax = 1e-9;
    for (let k = 0; k < specLen; k++) {
      const bin = fcBin + (k - maxSpanBins);
      const m = Math.hypot(txRe[bin], txIm[bin]) * (4 / n);
      txSpecLin[k] = m;
      if (m > txMax) txMax = m;
    }

    let totPow = 0;
    let outOfBandPow = 0;
    const halfChanKhz = params.availableChannelBwKhz * 0.5;
    const chanOffsetKhz =
      id === 'SSB-SC'
        ? params.ssbSideband === 'usb'
          ? wKhz * 0.5
          : -wKhz * 0.5
        : id === 'VSB'
        ? wKhz * (1 - params.vsbVestigeFrac) * 0.5
        : 0;
    for (let k = 0; k < specLen; k++) {
      const bin = fcBin + (k - maxSpanBins);
      const mr = Math.hypot(rxRe[bin], rxIm[bin]) * (4 / n);
      const p = txSpecLin[k] * txSpecLin[k];
      totPow += p;
      if (Math.abs(freqAxisOffsetKhz[k] - chanOffsetKhz) > halfChanKhz) outOfBandPow += p;
      txSpecDb[k] = Math.max(-75, 20 * Math.log10(Math.max(1e-6, txSpecLin[k] / txMax)));
      rxSpecDb[k] = Math.max(-75, 20 * Math.log10(Math.max(1e-6, mr / txMax)));
    }

    // Measure 99% power bandwidth around fc from txSpecLin
    const target99 = totPow * 0.99;
    let cumPow = txSpecLin[maxSpanBins] * txSpecLin[maxSpanBins];
    let halfBins99 = 0;
    for (let d = 1; d <= maxSpanBins && cumPow < target99; d++) {
      const pLo = txSpecLin[maxSpanBins - d] * txSpecLin[maxSpanBins - d];
      const pHi = txSpecLin[maxSpanBins + d] * txSpecLin[maxSpanBins + d];
      cumPow += pLo + pHi;
      halfBins99 = d;
    }
    const measured99BwKhz = Math.max(wKhz * 0.25, 2 * halfBins99 * dfPhysKhz);

    // For asymmetric SSB/VSB, also compute one-sided span
    let ssbSpanBins = 0;
    if (id === 'SSB-SC' || id === 'VSB') {
      let loB = maxSpanBins;
      let hiB = maxSpanBins;
      const thresh = txMax * 0.04;
      for (let k = 0; k < specLen; k++) {
        if (txSpecLin[k] >= thresh) {
          loB = Math.min(loB, k);
          hiB = Math.max(hiB, k);
        }
      }
      ssbSpanBins = Math.max(1, hiB - loB);
    }
    const effectiveMeasuredBwKhz =
      id === 'SSB-SC' || id === 'VSB'
        ? Math.max(dfPhysKhz, ssbSpanBins * dfPhysKhz)
        : measured99BwKhz;

    const outOfBandPowerPct = totPow > 1e-12 ? (outOfBandPow / totPow) * 100 : 0;
    const exceedsChannelBw =
      meta.occupiedBwKhz > params.availableChannelBwKhz + 0.05 ||
      outOfBandPowerPct > 4.0;

    // Information-bearing power efficiency (Part A)
    const infoBearingPowerPct =
      sim.txAvgPowerW > 1e-9
        ? clamp((sim.sidebandPowerW / sim.txAvgPowerW) * 100, 0, 100)
        : 100;

    // Verified theoretical high-CNR curves & assumptions
    const mu = clamp(params.amModIndexMu, 0.05, 1.5);
    const fmDevRatioD = fmPeakDevHz / Math.max(1, params.messageBwHz);
    const fmBeta = fmPeakDevHz / Math.max(1, params.messageToneHz);
    const pmBeta = pmBetaUsed;
    const amFoM = (mu * mu * pmNorm) / (1 + mu * mu * pmNorm);
    const phiErrRad = (params.loPhaseErrorDeg * Math.PI) / 180;
    const cohPhaseLossDb =
      id === 'DSB-SC' || id === 'VSB'
        ? 20 * Math.log10(Math.max(0.05, Math.abs(Math.cos(phiErrRad))))
        : 0;

    let theorySnrOffsetDb = 0;
    let theoryAssumptions = '';
    if (id === 'AM') {
      theorySnrOffsetDb = 10 * Math.log10(Math.max(1e-6, amFoM));
      theoryAssumptions = `High-CNR envelope limit (μ=${mu.toFixed(2)}, Pm=${pmNorm.toFixed(2)}, no overmodulation)`;
    } else if (id === 'DSB-SC') {
      theorySnrOffsetDb = cohPhaseLossDb;
      theoryAssumptions = 'Coherent product detector; requires phase-locked carrier';
    } else if (id === 'SSB-SC') {
      theorySnrOffsetDb = 0;
      theoryAssumptions = 'Ideal Hilbert SSB + coherent detection (Δf=0)';
    } else if (id === 'VSB') {
      theorySnrOffsetDb = -0.7 - (params.vsbResidualCarrier > 0.02 ? 1.5 : 0);
      theoryAssumptions = 'Complementary VSB H(fc+f)+H(fc-f)≈1 + coherent recovery';
    } else if (id === 'FM') {
      const fmFom = 3 * fmDevRatioD * fmDevRatioD * pmNorm;
      theorySnrOffsetDb = 10 * Math.log10(Math.max(1e-4, fmFom));
      theoryAssumptions = `High-CNR Carson limit (D=${fmDevRatioD.toFixed(2)}); breaks below ~10 dB CNR threshold`;
    } else {
      const pmFom = pmBeta * pmBeta * pmNorm;
      theorySnrOffsetDb = 10 * Math.log10(Math.max(1e-4, pmFom));
      theoryAssumptions = `High-CNR phase detector limit (βp=${pmBeta.toFixed(2)} rad); requires phase stability`;
    }

    // Account for equal-peak-amp TX scaling offset relative to avg-power baseline
    const refAvgW = Math.max(0.05, params.txPowerWatts);
    const normTxShiftDb = 10 * Math.log10(Math.max(1e-4, sim.txAvgPowerW / refAvgW));
    const theoryOutputSnrDb =
      params.inputSnrDb +
      theorySnrOffsetDb +
      (params.txNormMode === 'equal-peak-amp' ? normTxShiftDb : 0);
    const sweepTheorySnrDb = sweepInputSnrDb.map((g) =>
      Number(
        (g + theorySnrOffsetDb + (params.txNormMode === 'equal-peak-amp' ? normTxShiftDb : 0)).toFixed(2),
      ),
    );

    const complexity = buildComplexityFactors(id, params.syncQualityPct);
    const isBelowThreshold =
      (id === 'FM' || id === 'PM')
        ? sim.preDetectionCnrDb < 10.5 || sim.clicksPerWindow >= 2
        : id === 'AM'
        ? sim.preDetectionCnrDb < 10.0
        : false;

    // Evaluate all application requirements numerically (no hardcoded winners!)
    const req = params.requirements;
    const requiresSync = id === 'DSB-SC' || id === 'SSB-SC' || id === 'VSB' || id === 'PM';
    const syncPassed = !requiresSync || req.syncAvailable;
    const bwPassed = meta.occupiedBwKhz <= req.maxRfBandwidthKhz + 0.05;
    const bwMarginPassed = meta.occupiedBwKhz <= params.availableChannelBwKhz + 0.05;
    const snrPassed = sim.measuredOutputSnrDb >= req.minOutputSnrDb;
    const fidelityPassed = sim.fidelityPct >= req.minFidelityPct;
    const rxCompPassed = complexity.totalScore <= req.maxRxComplexity + 0.05;
    const powerBudgetPassed =
      sim.txAvgPowerW <= req.maxTxPowerWatts + 0.05 &&
      (params.paMode === 'linear' || meta.constantEnvelope || sim.paClippingDistortionPct < 10);
    const fadingOk =
      !req.fadingToleranceRequired ||
      meta.constantEnvelope ||
      (params.fadingDepthPct < 30 && sim.fidelityPct >= req.minFidelityPct);

    const requirementChecks: RequirementCheckDetail[] = [
      {
        label: 'RF Bandwidth',
        passed: bwPassed && bwMarginPassed,
        constrained: !bwMarginPassed || !bwPassed,
        actualText: `${meta.occupiedBwKhz.toFixed(1)} kHz`,
        limitText: `≤ ${Math.min(req.maxRfBandwidthKhz, params.availableChannelBwKhz).toFixed(1)} kHz`,
        reason:
          !bwPassed || !bwMarginPassed
            ? `Occupied ${meta.occupiedBwKhz.toFixed(1)} kHz exceeds ${Math.min(req.maxRfBandwidthKhz, params.availableChannelBwKhz).toFixed(1)} kHz limit`
            : undefined,
      },
      {
        label: 'Recovered SNR',
        passed: snrPassed,
        constrained: !snrPassed,
        actualText: `${sim.measuredOutputSnrDb.toFixed(1)} dB`,
        limitText: `≥ ${req.minOutputSnrDb.toFixed(1)} dB`,
        reason: !snrPassed
          ? `Measured SNR ${sim.measuredOutputSnrDb.toFixed(1)} dB is below ${req.minOutputSnrDb.toFixed(1)} dB target`
          : undefined,
      },
      {
        label: 'Waveform Fidelity',
        passed: fidelityPassed,
        constrained: !fidelityPassed,
        actualText: `${sim.fidelityPct.toFixed(0)}%`,
        limitText: `≥ ${req.minFidelityPct.toFixed(0)}%`,
        reason: !fidelityPassed
          ? `Fidelity ${sim.fidelityPct.toFixed(0)}% falls short of ${req.minFidelityPct.toFixed(0)}%`
          : undefined,
      },
      {
        label: 'Rx Complexity & Sync',
        passed: rxCompPassed && syncPassed,
        constrained: !rxCompPassed || !syncPassed,
        actualText: `${complexity.totalScore.toFixed(1)}/10${requiresSync ? ' (Sync)' : ''}`,
        limitText: `≤ ${req.maxRxComplexity.toFixed(1)}/10${req.syncAvailable ? '' : ' (No sync)'}`,
        reason: !syncPassed
          ? `${id} requires coherent carrier synchronization (Sync Available = No)`
          : !rxCompPassed
          ? `Rx complexity ${complexity.totalScore.toFixed(1)} exceeds ${req.maxRxComplexity.toFixed(1)} budget`
          : undefined,
      },
      {
        label: 'Power / PA / Fading',
        passed: powerBudgetPassed && fadingOk,
        constrained: !powerBudgetPassed || !fadingOk,
        actualText: `${infoBearingPowerPct.toFixed(0)}% info · ${meta.constantEnvelope ? 'Const Env' : 'Linear PA'}`,
        limitText: req.fadingToleranceRequired ? 'Fading-tolerant' : `≤ ${req.maxTxPowerWatts} W`,
        reason: !powerBudgetPassed
          ? `PA clipping distortion ${sim.paClippingDistortionPct.toFixed(0)}% on non-constant envelope`
          : !fadingOk
          ? `Envelope scheme degrades under ${params.fadingDepthPct}% fading`
          : undefined,
      },
    ];

    const failedChecks = requirementChecks.filter((c) => !c.passed);
    const requirementsMet = failedChecks.length === 0;
    const statusTag: SchemeEvaluationResult['statusTag'] = requirementsMet
      ? 'PASS'
      : !syncPassed || !bwPassed || !snrPassed
      ? 'FAIL'
      : 'CONSTRAINED';

    // 0..100 normalized axes for Radar and Priority Scoring
    const spectralCompactScore = clamp(
      100 * Math.min(1.0, (wKhz * 1.1) / Math.max(wKhz * 0.5, meta.occupiedBwKhz)) *
        (bwMarginPassed ? 1.0 : 0.65),
      5,
      100,
    );
    const powerScore = clamp(
      infoBearingPowerPct * 0.65 + (meta.constantEnvelope ? 35 : params.paMode === 'saturating' ? 5 : 22),
      5,
      100,
    );
    const snrRobustScore = clamp(((sim.measuredOutputSnrDb + 6) / 42) * 100, 2, 100);
    const rxSimpleScore = clamp(((10 - complexity.totalScore) / 8.5) * 100, 5, 100);
    const fidelityScore = sim.fidelityPct;

    const rawWeighted =
      (params.weights.bandwidth * spectralCompactScore +
        params.weights.power * powerScore +
        params.weights.noise * snrRobustScore +
        params.weights.rxSimplicity * rxSimpleScore +
        params.weights.fidelity * fidelityScore) /
      wNormSum;

    // Penalize hard requirement violations transparently in application score
    const passMultiplier = requirementsMet ? 1.0 : Math.max(0.35, 1 - failedChecks.length * 0.16);
    const weightedScore = clamp(rawWeighted * passMultiplier, 1, 100);

    const failureSummary =
      failedChecks.length === 0
        ? 'Satisfies all active bandwidth, SNR, complexity, sync, and PA requirements.'
        : failedChecks.map((f) => f.reason).filter(Boolean).join('; ');

    let tradeoffNote = '';
    if (id === 'AM') {
      tradeoffNote =
        mu > 1
          ? `Overmodulated (μ=${mu.toFixed(2)}): envelope detector rectifies inverted peaks.`
          : `Envelope detector needs no sync (complexity ${complexity.totalScore.toFixed(1)}), but carrier consumes ${(100 - infoBearingPowerPct).toFixed(0)}% of TX power.`;
    } else if (id === 'DSB-SC') {
      tradeoffNote =
        '100% sideband power in 2W bandwidth, but coherent product detection fails if carrier phase drifts.';
    } else if (id === 'SSB-SC') {
      tradeoffNote =
        params.messageKind === 'square-pulse' && params.ssbPracticalTransitionFrac > 0.1
          ? 'Minimum bandwidth W, but practical SSB filter transition attenuates low-frequency pulse flat-tops.'
          : `Minimum bandwidth (${meta.occupiedBwKhz.toFixed(1)} kHz = W) and 100% sideband power, at the cost of precision BFO sync & sharp filtering.`;
    } else if (id === 'VSB') {
      tradeoffNote = `Passes near-DC content via fv=${(params.vsbVestigeFrac * wKhz).toFixed(1)} kHz vestige (${meta.occupiedBwKhz.toFixed(1)} kHz total) without brick-wall SSB filter cutoff.`;
    } else if (id === 'FM') {
      tradeoffNote = exceedsChannelBw
        ? `Wideband SNR gain (+${(sim.measuredOutputSnrDb - params.inputSnrDb).toFixed(1)} dB), but ${meta.occupiedBwKhz.toFixed(1)} kHz Carson BW exceeds ${params.availableChannelBwKhz.toFixed(1)} kHz channel.`
        : `Constant envelope enables efficient nonlinear PA & fading immunity, trading ${meta.occupiedBwKhz.toFixed(1)} kHz spectrum for SNR.`;
    } else {
      tradeoffNote = `Constant-envelope phase modulation (βp=${pmBeta.toFixed(2)} rad, Δf_PM=${(pmPeakDevHz / 1000).toFixed(1)} kHz from dm/dt); requires phase-stable receiver.`;
    }

    return {
      id,
      shortLabel: meta.shortLabel,
      fullName: meta.fullName,
      role: meta.role,
      txWaveform: sim.txWaveform,
      txEnvelopeUpper: sim.txEnvelopeUpper,
      txEnvelopeLower: sim.txEnvelopeLower,
      noisyRxWaveform: sim.noisyRxWaveform,
      recoveredWaveform: sim.recoveredWaveform,
      txSpectrumDb: txSpecDb,
      rxSpectrumDb: rxSpecDb,
      txSpectrumLinear: txSpecLin,
      idealBwFormulaLabel: meta.idealBwFormulaLabel,
      occupiedBwKhz: meta.occupiedBwKhz,
      measured99BwKhz: effectiveMeasuredBwKhz,
      bandwidthRatioW: meta.occupiedBwKhz / Math.max(0.1, wKhz),
      carsonIsEstimate: meta.carsonIsEstimate,
      exceedsChannelBw,
      outOfBandPowerPct,
      txAvgPowerW: sim.txAvgPowerW,
      txPeakPowerW: sim.txPeakPowerW,
      carrierPowerW: sim.carrierPowerW,
      sidebandPowerW: sim.sidebandPowerW,
      infoBearingPowerPct,
      paRequirementLabel: meta.paRequirementLabel,
      constantEnvelope: meta.constantEnvelope,
      paClippingDistortionPct: sim.paClippingDistortionPct,
      amOvermodulated: id === 'AM' && mu > 1.0,
      fmBeta,
      fmPeakDevKhz: fmPeakDevHz / 1000,
      pmBetaRad: pmBeta,
      pmPeakDevKhz: pmPeakDevHz / 1000,
      preDetectionCnrDb: sim.preDetectionCnrDb,
      measuredOutputSnrDb: sim.measuredOutputSnrDb,
      theoryOutputSnrDb,
      theoryAssumptions,
      snrGainDb: sim.measuredOutputSnrDb - params.inputSnrDb,
      fidelityPct: sim.fidelityPct,
      clicksPerWindow: sim.clicksPerWindow,
      isBelowThreshold,
      complexity,
      radarAxes: [
        spectralCompactScore,
        powerScore,
        snrRobustScore,
        rxSimpleScore,
        fidelityScore,
      ],
      weightedScore,
      requirementsMet,
      statusTag,
      requirementChecks,
      failureSummary,
      tradeoffNote,
      sweepOutputSnrDb: sweepMeasByScheme[id],
      sweepTheorySnrDb,
    };
  });

  // Rank candidates strictly from live computed pass/fail & weighted application score
  const ranked = [...schemes].sort((a, b) => {
    if (a.requirementsMet !== b.requirementsMet) return a.requirementsMet ? -1 : 1;
    return b.weightedScore - a.weightedScore;
  });
  const rankedSchemeIds = ranked.map((s) => s.id);
  const best = ranked[0];
  const runnerUp = ranked[1];

  let dynamicExplanation = '';
  if (best.requirementsMet) {
    dynamicExplanation = `${best.fullName} leads for the current constraints (${best.occupiedBwKhz.toFixed(1)} kHz BW, ${best.measuredOutputSnrDb.toFixed(1)} dB SNR_out, ${best.fidelityPct.toFixed(0)}% fidelity, score ${best.weightedScore.toFixed(0)}/100). ${best.tradeoffNote}`;
  } else {
    dynamicExplanation = `No single scheme meets every hard constraint simultaneously; ${best.shortLabel} ranks closest (${best.weightedScore.toFixed(0)}/100), failing only: ${best.failureSummary}. Runner-up ${runnerUp.shortLabel} issue: ${runnerUp.failureSummary}.`;
  }

  const fairnessNote =
    `TX norm: ${params.txNormMode.replace(/-/g, ' ')} · Noise fairness: ${params.noiseBasis.replace(/-/g, ' ')}. ` +
    (params.noiseBasis === 'same-n0'
      ? 'Equal N0 scales pre-detection noise N_IF = N0·BT proportionally with each receiver IF bandwidth.'
      : params.noiseBasis === 'same-noise-power'
      ? 'Equal total IF noise holds N_IF constant across schemes, giving wider-IF FM a lower noise PSD per Hz.'
      : 'Equal RX RF power locks detector input SNR reference before modulation gain.');

  return {
    params,
    sampleRateSimHz: simFs,
    physScalePerSim: physScale,
    carrierSimHz: simFc,
    physicalCarrierLabelKhz: (simFc * physScale) / 1000,
    messageBwKhz: wKhz,
    messageToneKhz: params.messageToneHz / 1000,
    timeAxisMs,
    freqAxisOffsetKhz,
    messageSamples: message,
    messageDerivativeMaxVPerSec: maxSlopeVPerSec,
    messageRmsNorm: Math.sqrt(pmNorm),
    sweepInputSnrDb,
    vsbFilter: {
      offsetKhz: vsbOffsetsKhz,
      hUpper: vsbHUpper,
      hLower: vsbHLower,
      hComplementSum: vsbHComp,
      maxComplementDeviation: maxCompDev,
    },
    schemes,
    rankedSchemeIds,
    bestCandidateId: best.id,
    dynamicExplanation,
    fairnessNote,
  };
}

export function toChainAudioSourceKind(kind: TradeoffMessageKind): AmSourceKind {
  if (kind === 'speech-audio' || kind === 'multi-tone') return 'audio-chord';
  if (kind === 'square-pulse') return 'pulse';
  if (kind === 'triangle') return 'triangle';
  if (kind === 'audio-file') return 'audio-file';
  return 'sinusoid';
}

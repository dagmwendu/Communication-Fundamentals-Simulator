import { fillGaussianNoise } from './dsp';
import { computeStageSpectrum } from './amplitudeModulation';
import { applyFrequencyDomainFilter } from './fundamentals';
import {
  applySimpleButterworthLp,
  buildAntennaPolarPattern,
  buildAudiblePreviewBuffer,
  buildTopicAccountEntries,
  C_LIGHT_M_S,
  computeLinkAndFriisCascade,
  evaluateBeforeAfterComparison,
  hilbertTransformArray,
  measureStageStats,
  synthesizeProgramSignal,
  type EndToEndStageData,
  type EndToEndSystemResult,
  type StageDescriptor,
} from './endToEndShared';

export type HfBandPresetId = '20m-usb-dx' | '40m-lsb-nvis' | '10m-usb-day';
export type SsbSidebandChoice = 'USB' | 'LSB';
export type SsbGenMethod = 'filter' | 'phasing';
export type HfPropagationCondition = 'quiet-good' | 'moderate-fading' | 'disturbed-storm';
export type HfLoInjection = 'low-side' | 'high-side';

export interface HfSsbParams {
  bandPreset: HfBandPresetId;
  sourceKind: 'speech' | 'test-tone' | 'audio-file';
  followSignalTone: boolean;
  toneFreqHz: number;
  voiceUpperHz: number; // 2100..3600 Hz (typ 3000 Hz)
  sideband: SsbSidebandChoice;
  ssbMethod: SsbGenMethod;
  filterSharpness: number; // 4..14 filter order
  txUpInjection: 'sum-noninvert' | 'high-side-invert';
  paNonlinearity: number; // 0.0 (linear AB) .. 1.0 (saturated nonlinear)
  hfCarrierMhz: number; // 3.0..30.0 MHz
  txPowerWatts: number; // 10..1500 W (PEP)
  txAntennaGainDbi: number;
  distanceKm: number; // 50..4000 km
  propagationCondition: HfPropagationCondition;
  envNoiseLevel: number; // 1..10
  interfererEnabled: boolean;
  interfererLevelDbRel: number;
  rxIfMhz: number; // editable e.g. 9.0 MHz
  rxIfBandwidthKhz: number; // 1.6..4.0 kHz (typ 2.7 kHz)
  rxLoInjection: HfLoInjection;
  rxErrorPpm: number; // -15..+15 ppm
  bfoErrorHz: number; // -250..+250 Hz
  agcEnabled: boolean;
  customAudioSamples?: Float32Array | null;
}

export const DEFAULT_HF_SSB_PARAMS: HfSsbParams = {
  bandPreset: '20m-usb-dx',
  sourceKind: 'speech',
  followSignalTone: false,
  toneFreqHz: 960,
  voiceUpperHz: 3000,
  sideband: 'USB',
  ssbMethod: 'phasing',
  filterSharpness: 8,
  txUpInjection: 'sum-noninvert',
  paNonlinearity: 0.05,
  hfCarrierMhz: 14.2,
  txPowerWatts: 100,
  txAntennaGainDbi: 2.15,
  distanceKm: 1200,
  propagationCondition: 'quiet-good',
  envNoiseLevel: 2.2,
  interfererEnabled: true,
  interfererLevelDbRel: -6,
  rxIfMhz: 9.0,
  rxIfBandwidthKhz: 2.7,
  rxLoInjection: 'low-side',
  rxErrorPpm: 0,
  bfoErrorHz: 0,
  agcEnabled: true,
  customAudioSamples: null,
};

const SIM_N = 16384;
const SIM_FS = 196_608; // df = 12 Hz, Nyquist = 98.304 kHz (3 * f_RF = 84 kHz stays unaliased)
const SIM_IF1_HZ = 12_000;
const SIM_RF_HZ = 28_000;
const SIM_IF2_HZ = 12_000;

export const HF_SSB_STAGE_DESCRIPTORS: StageDescriptor[] = [
  {
    index: 1,
    id: 'hf-stage-1',
    shortLabel: 'Operator Voice',
    title: '1. Operator Voice (Acoustic Input)',
    section: 'source',
    purpose: 'Captures human speech or calibrated test tone before electrical voice-band conditioning.',
    relatedTopics: [
      { topicId: 'communication-system', role: 'direct', note: 'Acoustic voice message at the origin of the HF link.' },
      { topicId: 'audio-video-system', role: 'direct', note: 'Live speech/tone audio routed through SSB voice path.' },
    ],
  },
  {
    index: 2,
    id: 'hf-stage-2',
    shortLabel: 'Mic & Voice Filter',
    title: '2. Microphone and Voice-Band Audio Filtering (300–3000 Hz)',
    section: 'source',
    purpose: 'Restricts speech to the 300–3000 Hz intelligibility band, trimming wasted RF bandwidth.',
    relatedTopics: [
      { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Voice bandpass confines spectral occupancy to ~2.7 kHz.' },
      { topicId: 'systems-and-filters', role: 'direct', note: 'Audio bandpass shaping removes sub-300 Hz hum and high hiss.' },
    ],
  },
  {
    index: 3,
    id: 'hf-stage-3',
    shortLabel: 'Balanced Modulator',
    title: '3. Balanced Modulator (Suppressed-Carrier DSB-SC)',
    section: 'transmitter',
    purpose: 'Multiplies voice by the first IF carrier to produce DSB-SC with zero intentional carrier.',
    relatedTopics: [
      { topicId: 'dsb-sc', role: 'direct', note: 's_DSB-SC(t) = Ac·km·m(t)·cos(2πf_IF1 t) suppresses the carrier.' },
      { topicId: 'signals-and-spectra', role: 'direct', note: 'Shows symmetric USB and LSB sidebands around f_IF1.' },
    ],
  },
  {
    index: 4,
    id: 'hf-stage-4',
    shortLabel: 'SSB Selection',
    title: '4. Single-Sideband Selection (Filter or Hilbert Phasing)',
    section: 'transmitter',
    purpose: 'Removes the unwanted sideband via steep crystal filtering or Hilbert 90° quadrature cancellation.',
    relatedTopics: [
      { topicId: 'ssb', role: 'direct', note: 'Generates true USB or LSB using either Filter or Phasing method.' },
      { topicId: 'hilbert-complex-envelope', role: 'direct', note: 'Phasing method relies directly on 90° Hilbert transform quadrature pairs.' },
    ],
  },
  {
    index: 5,
    id: 'hf-stage-5',
    shortLabel: 'HF Upconversion',
    title: '5. Frequency Upconversion to 3–30 MHz HF Band',
    section: 'transmitter',
    purpose: 'Mixes IF SSB to the desired HF channel while handling high-side/low-side spectral inversion.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'Translates voice into HF ionospheric bands with half-wave dipole sizing.' },
      { topicId: 'superheterodyne-receiver', role: 'supporting', note: 'Same mixer & LO spectral translation and sideband inversion rules.' },
    ],
  },
  {
    index: 6,
    id: 'hf-stage-6',
    shortLabel: 'Linear RF PA',
    title: '6. Linear RF Power Amplifier (IMD & Spectral Regrowth)',
    section: 'transmitter',
    purpose: 'Boosts SSB RF to 10–1500 W PEP linearly; demonstrates how nonlinearity creates IMD splatter.',
    relatedTopics: [
      { topicId: 'ssb', role: 'direct', note: 'Envelope-varying SSB requires linear Class-AB amplification unlike FM.' },
      { topicId: 'fourier-series', role: 'supporting', note: 'Nonlinear saturation creates odd-order intermodulation harmonics.' },
    ],
  },
  {
    index: 7,
    id: 'hf-stage-7',
    shortLabel: 'HF Dipole Antenna',
    title: '7. Transmit Antenna (HF Half-Wave Dipole)',
    section: 'transmitter',
    purpose: 'Radiates 3–30 MHz energy; relates ideal λ/2 to practical shortened wire dipole dimensions.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'Illustrates practical λ/2 dimensions (e.g., ~10 m at 14.2 MHz vs ~20 m at 7.1 MHz).' },
      { topicId: 'channel-link-budget', role: 'direct', note: 'Adds antenna gain to PEP transmit power.' },
    ],
  },
  {
    index: 8,
    id: 'hf-stage-8',
    shortLabel: 'Ionospheric HF',
    title: '8. HF Propagation Channel (Ionospheric Sky-Wave & Noise)',
    section: 'channel',
    purpose: 'Models F2 sky-wave refraction, D-layer absorption, MUF skip, fading, atmospheric noise, and interference.',
    relatedTopics: [
      { topicId: 'channel-link-budget', role: 'direct', note: 'Sky-wave + ground-wave attenuation over hundreds/thousands of km.' },
      { topicId: 'random-signals-noise', role: 'direct', note: 'Atmospheric HF static and Rayleigh-like ionospheric fading.' },
    ],
  },
  {
    index: 9,
    id: 'hf-stage-9',
    shortLabel: 'RX RF Front End',
    title: '9. Receive Antenna & Preselector RF Front End',
    section: 'receiver',
    purpose: 'Captures weak sky-wave RF, attenuates out-of-band signals, and sets LNA noise figure.',
    relatedTopics: [
      { topicId: 'thermal-noise-figure', role: 'direct', note: 'Front-end NF plus external atmospheric HF noise sets link SNR.' },
    ],
  },
  {
    index: 10,
    id: 'hf-stage-10',
    shortLabel: 'Mixer & LO',
    title: '10. Receiver Mixer and Local Oscillator',
    section: 'receiver',
    purpose: 'Converts incoming HF channel to receiver IF while tracking LO injection direction and ppm drift.',
    relatedTopics: [
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Downconverts RF to IF with high-side or low-side LO spectral handling.' },
    ],
  },
  {
    index: 11,
    id: 'hf-stage-11',
    shortLabel: 'Crystal IF Filter',
    title: '11. Narrow SSB Crystal IF Selectivity',
    section: 'receiver',
    purpose: 'Applies a steep ~2.7 kHz IF crystal filter to slice out the wanted sideband and reject adjacent interference.',
    relatedTopics: [
      { topicId: 'systems-and-filters', role: 'direct', note: 'Steep bandpass crystal filter sets adjacent-channel selectivity.' },
      { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Matches IF passband tightly to 2.7 kHz SSB occupancy.' },
    ],
  },
  {
    index: 12,
    id: 'hf-stage-12',
    shortLabel: 'Product Det & BFO',
    title: '12. Product Detector and Beat-Frequency Oscillator (BFO)',
    section: 'receiver',
    purpose: 'Reinserts the missing carrier coherently at the IF sideband edge; BFO offset shifts recovered voice pitch.',
    relatedTopics: [
      { topicId: 'ssb', role: 'direct', note: 'Coherent product detection with local BFO; demonstrates Δf pitch shift.' },
      { topicId: 'noise-in-am-dsb-ssb', role: 'direct', note: 'Coherent SSB preserves pre-detection SNR without envelope threshold.' },
    ],
  },
  {
    index: 13,
    id: 'hf-stage-13',
    shortLabel: 'AGC & Speaker',
    title: '13. AGC Feedback Loop and Voice Audio Recovery',
    section: 'destination',
    purpose: 'Smooths ionospheric QSB fading via AGC feedback, filters audio, and drives the operator speaker.',
    relatedTopics: [
      { topicId: 'comparing-schemes', role: 'direct', note: 'Demonstrates why SSB excels in narrowband, power-efficient long-range voice.' },
      { topicId: 'audio-video-system', role: 'direct', note: 'Compares original vs recovered speech waveform and audio.' },
    ],
  },
];

export const HF_OTHER_SYSTEM_TOPIC_MAP: Record<string, { systemName: string; roleDescription: string }> = {
  'conventional-am': {
    systemName: 'AM Radio Broadcast (Stages 5 & 14)',
    roleDescription: 'Transmits full carrier and both sidebands for envelope detection, costing 2× bandwidth and carrier power.',
  },
  vsb: {
    systemName: 'Analog Television Broadcast (Stages 5 & 12)',
    roleDescription: 'Vestigial sideband preserves low-frequency video sync/DC, whereas voice-band speech starts at 300 Hz so pure SSB works cleanly.',
  },
  'pm-and-fm': {
    systemName: 'FM Radio Broadcast and Stereo / TV Sound',
    roleDescription: 'Angle modulation expands bandwidth for high fidelity, whereas HF voice minimizes bandwidth to ~2.7 kHz.',
  },
  'fm-spectrum-bandwidth': {
    systemName: 'FM Radio Broadcast and Stereo (Stage 5)',
    roleDescription: 'Bessel sidebands apply to constant-envelope FM rather than linear SSB.',
  },
  'fm-generation': {
    systemName: 'FM Radio Broadcast and Stereo (Stage 5)',
    roleDescription: 'VCO / Armstrong FM generation applies to wideband VHF radio rather than SSB.',
  },
  'fm-demodulation': {
    systemName: 'FM Radio Broadcast and Stereo (Stage 14)',
    roleDescription: 'Limiter/discriminator demodulates FM rather than coherent BFO product detection.',
  },
  'am-broadcast-receiver': {
    systemName: 'AM Radio Broadcast (Stages 9–16)',
    roleDescription: 'Uses diode envelope detection rather than coherent BFO product detection.',
  },
  'fm-broadcast-receiver-stereo': {
    systemName: 'FM Radio Broadcast and Stereo',
    roleDescription: 'VHF stereo multiplex with 19 kHz pilot applies to FM broadcast rather than monophonic HF voice.',
  },
  'noise-in-fm': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 13–14)',
    roleDescription: 'Parabolic FM noise and capture threshold apply to FM rather than linear coherent SSB.',
  },
  'pre-emphasis-de-emphasis': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 3 & 16)',
    roleDescription: 'Counters triangular FM noise rather than flat coherent SSB audio noise.',
  },
  'rtl-sdr': {
    systemName: 'Real Signals (RTL-SDR)',
    roleDescription: 'Standard RTL-SDR tunes 24–1766 MHz VHF/UHF without a direct-sampling HF upconverter.',
  },
};

function computeSidebandPowers(
  freqHz: Float32Array,
  magV: Float32Array,
  centerHz: number,
  spanHz = 4200,
): { lsbPow: number; usbPow: number; carrierPow: number } {
  let lsbPow = 0;
  let usbPow = 0;
  let carrierPow = 0;
  for (let i = 0; i < freqHz.length; i++) {
    const f = freqHz[i];
    const p = magV[i] * magV[i];
    if (Math.abs(f - centerHz) <= 75) {
      carrierPow += p;
    } else if (f >= centerHz - spanHz && f < centerHz - 180) {
      lsbPow += p;
    } else if (f > centerHz + 180 && f <= centerHz + spanHz) {
      usbPow += p;
    }
  }
  return { lsbPow, usbPow, carrierPow };
}

export function evaluateHfSsbSystem(params: HfSsbParams): EndToEndSystemResult {
  const simFs = SIM_FS;
  const n = SIM_N;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i / simFs;

  // Stage 1: Operator Voice
  const voiceRaw = synthesizeProgramSignal({
    sourceKind: params.followSignalTone ? 'test-tone' : params.sourceKind,
    followSignalTone: params.followSignalTone,
    sampleCount: n,
    sampleRateHz: simFs,
    toneFreqHz: params.toneFreqHz,
    amplitudeV: 0.9,
    customSamples: params.customAudioSamples,
  });

  // Remove any tiny DC bias so balanced modulator achieves clean carrier suppression
  let meanRaw = 0;
  for (let i = 0; i < n; i++) meanRaw += voiceRaw[i];
  meanRaw /= n;
  for (let i = 0; i < n; i++) voiceRaw[i] -= meanRaw;

  // Stage 2: Microphone & Voice-Band Audio Filter (300..voiceUpperHz)
  const voiceFiltered = applyFrequencyDomainFilter(voiceRaw, simFs, (f) => {
    const af = Math.abs(f);
    if (af < 240) return { re: 1 / Math.sqrt(1 + Math.pow(240 / Math.max(10, af), 6)), im: 0 };
    const lp = 1 / Math.sqrt(1 + Math.pow(af / Math.max(1200, params.voiceUpperHz), 8));
    return { re: lp, im: 0 };
  });

  // Normalize RMS cleanly
  const voiceRms = Math.max(1e-4, measureStageStats(voiceFiltered).rmsV);
  const voiceScale = 0.45 / voiceRms;
  for (let i = 0; i < n; i++) voiceFiltered[i] *= voiceScale;

  // Stage 3: Balanced Modulator -> DSB-SC at SIM_IF1_HZ = 12,000 Hz
  const if1Carrier = new Float32Array(n);
  const dsbSc = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = Math.cos(2 * Math.PI * SIM_IF1_HZ * timeAxisSec[i]);
    if1Carrier[i] = c;
    dsbSc[i] = 1.4 * voiceFiltered[i] * c;
  }

  // Determine IF1 sideband needed so AFTER Stage 5 TX upconversion the radiated RF sideband matches params.sideband
  const txUpInverts = params.txUpInjection === 'high-side-invert';
  const if1Sideband: SsbSidebandChoice = txUpInverts
    ? params.sideband === 'USB'
      ? 'LSB'
      : 'USB'
    : params.sideband;

  // Stage 4: SSB Selection (Filter Method vs Hilbert Phasing Method)
  const ssbIf1 = new Float32Array(n);
  const hilbertVoice = hilbertTransformArray(voiceFiltered);
  if (params.ssbMethod === 'phasing') {
    // Phasing method: USB = m(t)cos(wt) - m_hat(t)sin(wt); LSB = m(t)cos(wt) + m_hat(t)sin(wt)
    const sign = if1Sideband === 'USB' ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const wT = 2 * Math.PI * SIM_IF1_HZ * timeAxisSec[i];
      ssbIf1[i] = 0.7 * (voiceFiltered[i] * Math.cos(wT) + sign * hilbertVoice[i] * Math.sin(wT));
    }
  } else {
    // Filter method: crystal/mechanical bandpass selects upper or lower sideband from DSB-SC
    const order = Math.max(4, params.filterSharpness);
    const centerShift = if1Sideband === 'USB' ? SIM_IF1_HZ + 1700 : SIM_IF1_HZ - 1700;
    const halfBw = 1480;
    const filtered = applyFrequencyDomainFilter(dsbSc, simFs, (f) => {
      const dist = Math.abs(Math.abs(f) - centerShift);
      return { re: 1 / Math.sqrt(1 + Math.pow(dist / halfBw, order * 2)), im: 0 };
    });
    ssbIf1.set(filtered);
  }

  const s4Spec = computeStageSpectrum(ssbIf1, simFs);
  const s4Powers = computeSidebandPowers(s4Spec.freqHz, s4Spec.magV, SIM_IF1_HZ);
  const s4Wanted = if1Sideband === 'USB' ? s4Powers.usbPow : s4Powers.lsbPow;
  const s4Unwanted = if1Sideband === 'USB' ? s4Powers.lsbPow : s4Powers.usbPow;
  const sidebandSuppressionDb = 10 * Math.log10(Math.max(1e-9, s4Wanted) / Math.max(1e-9, s4Unwanted));

  // Stage 5: Frequency Upconversion to RF (SIM_RF_HZ = 28,000 Hz)
  // sum-noninvert: f_LO = 16,000 -> RF = LO + IF1 = 28,000 (keeps orientation)
  // high-side-invert: f_LO = 40,000 -> RF = LO - IF1 = 28,000 (inverts IF1 orientation)
  const simTxLoHz = txUpInverts ? SIM_RF_HZ + SIM_IF1_HZ : SIM_RF_HZ - SIM_IF1_HZ;
  const mixedUpRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mixedUpRaw[i] = ssbIf1[i] * 2.0 * Math.cos(2 * Math.PI * simTxLoHz * timeAxisSec[i]);
  }
  const ssbRf = applyFrequencyDomainFilter(mixedUpRaw, simFs, (f) => {
    const dist = Math.abs(Math.abs(f) - SIM_RF_HZ);
    return { re: 1 / Math.sqrt(1 + Math.pow(dist / 4800, 10)), im: 0 };
  });

  // Stage 6: Linear RF Power Amplifier (with adjustable PA nonlinearity causing IMD spectral regrowth)
  const paDrive = 1.0 + params.paNonlinearity * 4.8;
  const paGainLin = Math.sqrt(params.txPowerWatts / 100);
  const paIdealRf = new Float32Array(n);
  const paNonlinearRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    paIdealRf[i] = ssbRf[i] * paGainLin;
    if (params.paNonlinearity <= 0.02) {
      paNonlinearRaw[i] = paIdealRf[i];
    } else {
      // Smooth odd-order saturation: introduces 3rd & 5th order IMD regrowth right around f_RF
      const norm = ssbRf[i] * paDrive;
      paNonlinearRaw[i] = (Math.tanh(norm) / Math.tanh(paDrive * 0.55)) * 0.55 * paGainLin;
    }
  }
  // Harmonic tank strips 3*f_RF (~84 kHz) while letting in-band IMD3/IMD5 regrowth around 28 kHz pass cleanly
  const paTxOut = applyFrequencyDomainFilter(paNonlinearRaw, simFs, (f) => {
    const dist = Math.abs(Math.abs(f) - SIM_RF_HZ);
    return { re: 1 / Math.sqrt(1 + Math.pow(dist / 14000, 8)), im: 0 };
  });

  // Measure IMD spectral regrowth power outside main voice passband [3.8..12 kHz from carrier]
  const s6Spec = computeStageSpectrum(paTxOut, simFs);
  let mainSigPow = 0;
  let imdOutBandPow = 0;
  for (let i = 0; i < s6Spec.freqHz.length; i++) {
    const d = Math.abs(s6Spec.freqHz[i] - SIM_RF_HZ);
    const p = s6Spec.magV[i] * s6Spec.magV[i];
    if (d <= 3600) mainSigPow += p;
    else if (d > 3800 && d <= 12000) imdOutBandPow += p;
  }
  const imdDbc = 10 * Math.log10(Math.max(1e-10, imdOutBandPow) / Math.max(1e-9, mainSigPow));

  // Stage 7: Transmit Dipole Antenna
  const lambdaM = C_LIGHT_M_S / (params.hfCarrierMhz * 1e6);
  const dipoleIdealM = lambdaM / 2;
  const dipolePracticalM = dipoleIdealM * 0.95; // End-effect velocity factor ~0.95
  const txPolar = buildAntennaPolarPattern('half-wave-dipole', 1.0);
  const antGainLin = Math.pow(10, params.txAntennaGainDbi / 20);
  const txRadiated = new Float32Array(n);
  for (let i = 0; i < n; i++) txRadiated[i] = paTxOut[i] * antGainLin;

  // Stage 8: Educational HF Ionospheric Propagation Channel (NOT FSPL alone!)
  const fMhz = params.hfCarrierMhz;
  const dKm = params.distanceKm;
  // Ground-wave path (useful under ~150 km on lower HF; collapses quickly with f and d)
  const groundWaveLossDb = 48 + 0.35 * dKm + 2.6 * fMhz + 14 * Math.log10(Math.max(5, dKm));
  // Sky-wave F2 hop model: D-layer daytime absorption proportional to 1/f^2 + MUF skip penalty if f > MUF
  const condFactor =
    params.propagationCondition === 'quiet-good'
      ? { mufMhz: 29.5, dLayerDb: 3.5, fadingDepth: 0.25 }
      : params.propagationCondition === 'moderate-fading'
        ? { mufMhz: 21.5, dLayerDb: 7.5, fadingDepth: 0.55 }
        : { mufMhz: 15.0, dLayerDb: 15.0, fadingDepth: 0.78 };
  const hopCount = Math.max(1, Math.ceil(dKm / 2200));
  const dLayerAbsorptionDb = condFactor.dLayerDb * Math.pow(7.0 / Math.max(3.0, fMhz), 1.65) * hopCount;
  const mufExcessMhz = Math.max(0, fMhz - condFactor.mufMhz);
  const mufPenetrationLossDb = mufExcessMhz > 0 ? 18 + mufExcessMhz * 4.5 : 0; // Skip penetration above MUF!
  const skyWaveLossDb =
    (dKm < 80 ? 96 : 62 + 20 * Math.log10(Math.max(80, dKm))) +
    hopCount * 3.5 +
    dLayerAbsorptionDb +
    mufPenetrationLossDb;
  // Combine ground-wave and sky-wave powers
  const effectiveChannelLossDb = -10 * Math.log10(Math.pow(10, -groundWaveLossDb / 10) + Math.pow(10, -skyWaveLossDb / 10));

  // External atmospheric HF noise rises at lower frequencies (~3-7 MHz)
  const atmNoiseDbm = -108 + (18 / Math.max(3, fMhz)) * 4.2 + params.envNoiseLevel * 2.2;
  const txPowerDbm = 10 * Math.log10(params.txPowerWatts * 1000);
  const rxBwHz = params.rxIfBandwidthKhz * 1000;

  const linkCascade = computeLinkAndFriisCascade({
    initialPowerDbm: txPowerDbm,
    bandwidthHz: rxBwHz,
    rfCascadeStartIdx: 4,
    stages: [
      { stageName: 'Linear RF PA', gainDb: 0, nfDb: 0, note: `${params.txPowerWatts} W PEP Class-AB` },
      { stageName: 'TX Coax Feed', gainDb: -0.9, nfDb: 0.9, note: '50 Ω low-loss coax' },
      { stageName: 'HF Dipole TX', gainDb: params.txAntennaGainDbi, nfDb: 0, note: `L ≈ ${dipolePracticalM.toFixed(1)} m` },
      { stageName: 'Ionosphere', gainDb: -effectiveChannelLossDb, nfDb: 0, externalNoiseDbm: atmNoiseDbm, note: 'Sky-wave + ground-wave + atm noise' },
      { stageName: 'RX Antenna', gainDb: 2.0, nfDb: 0, note: 'HF dipole/whip' },
      { stageName: 'RF Preselect', gainDb: 12.0, nfDb: 7.5, note: 'High-IP3 HF front end' },
      { stageName: 'Mixer & LO', gainDb: -6.0, nfDb: 7.0, note: `IF = ${params.rxIfMhz.toFixed(1)} MHz` },
      { stageName: 'Crystal IF', gainDb: 52.0, nfDb: 4.5, note: `${params.rxIfBandwidthKhz.toFixed(1)} kHz crystal filter` },
    ],
  });

  // Channel waveform: QSB slow fading + atmospheric noise + optional adjacent CW/SSB interferer
  const chGainNorm = Math.pow(10, -(effectiveChannelLossDb - 75) / 40);
  const clampedChScale = Math.max(0.08, Math.min(1.3, chGainNorm));
  const noiseSigma = 0.015 * params.envNoiseLevel * (1 + (7 / Math.max(3, fMhz)) * 0.45);
  const noiseBuf = new Float32Array(n);
  fillGaussianNoise(noiseBuf, noiseSigma, 811);

  const adjFreqHz = params.sideband === 'USB' ? SIM_RF_HZ + 4300 : SIM_RF_HZ - 4300;
  const adjAmp = params.interfererEnabled ? 0.36 * Math.pow(10, params.interfererLevelDbRel / 20) : 0;

  const rfChannelOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const qsb = 1.0 - condFactor.fadingDepth * 0.45 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 24 * timeAxisSec[i]));
    const adj = adjAmp > 0 ? adjAmp * clampedChScale * Math.cos(2 * Math.PI * adjFreqHz * timeAxisSec[i]) : 0;
    rfChannelOut[i] = txRadiated[i] * clampedChScale * qsb + adj + noiseBuf[i];
  }

  // Stage 9: RX Antenna & RF Front End Preselector
  const rxRfFront = applyFrequencyDomainFilter(rfChannelOut, simFs, (f) => {
    const dist = Math.abs(Math.abs(f) - SIM_RF_HZ);
    return { re: 1 / Math.sqrt(1 + Math.pow(dist / 9500, 6)), im: 0 };
  });

  // Stage 10: RX Mixer & LO -> IF2 (12,000 Hz)
  // Low-side: f_LO = 28000 - 12000 = 16000 (non-inverting)
  // High-side: f_LO = 28000 + 12000 = 40000 (inverting!)
  const rxInverts = params.rxLoInjection === 'high-side';
  const ppmErrorHz = (params.rxErrorPpm * 1e-6) * params.hfCarrierMhz * 1e6;
  const simRxLoHz = (rxInverts ? SIM_RF_HZ + SIM_IF2_HZ : SIM_RF_HZ - SIM_IF2_HZ) + Math.max(-450, Math.min(450, ppmErrorHz));
  const rxMixed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rxMixed[i] = rxRfFront[i] * 2.0 * Math.cos(2 * Math.PI * simRxLoHz * timeAxisSec[i]);
  }

  // Track the true IF2 sideband after RX mixer!
  const effectiveIf2Sideband: SsbSidebandChoice = rxInverts
    ? params.sideband === 'USB'
      ? 'LSB'
      : 'USB'
    : params.sideband;

  // Stage 11: Narrow SSB Crystal IF Filter
  const ifBwHz = params.rxIfBandwidthKhz * 1000;
  const ifCenterShift = effectiveIf2Sideband === 'USB' ? SIM_IF2_HZ + ifBwHz * 0.54 : SIM_IF2_HZ - ifBwHz * 0.54;
  const xtalHalfBw = ifBwHz * 0.5;
  const xtalOrder = Math.max(4, params.filterSharpness);
  const xtalGain = (fAbs: number): number => {
    const dist = Math.abs(fAbs - ifCenterShift);
    return 1 / Math.sqrt(1 + Math.pow(dist / xtalHalfBw, xtalOrder * 2));
  };
  const ifCrystalOut = applyFrequencyDomainFilter(rxMixed, simFs, (f) => ({
    re: xtalGain(Math.abs(f)),
    im: 0,
  }));

  // Build Crystal Filter curve for visualization
  const xtalCurve = {
    freqKhz: [] as number[],
    respDb: [] as number[],
  };
  for (let k = -50; k <= 50; k++) {
    const fKhz = 12.0 + k * 0.1;
    const g = xtalGain(fKhz * 1000);
    xtalCurve.freqKhz.push(Number(fKhz.toFixed(2)));
    xtalCurve.respDb.push(Number(Math.max(-60, 20 * Math.log10(Math.max(1e-3, g))).toFixed(1)));
  }

  // Stage 12: Product Detector & BFO (Reinserts missing carrier at SIM_IF2_HZ + bfoErrorHz)
  const simBfoHz = SIM_IF2_HZ + params.bfoErrorHz;
  const prodDetRaw = new Float32Array(n);
  const bfoOsc = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const b = Math.cos(2 * Math.PI * simBfoHz * timeAxisSec[i]);
    bfoOsc[i] = b;
    prodDetRaw[i] = ifCrystalOut[i] * 2.0 * b;
  }
  const prodDetAudio = applySimpleButterworthLp(prodDetRaw, simFs, Math.max(2400, params.voiceUpperHz * 1.15), 8);

  // Stage 13: Closed-Loop AGC & Audio Recovery
  const agcOut = new Float32Array(n);
  const agcControlV = new Float32Array(n);
  const agcGainArr = new Float32Array(n);
  const rmsPreAgc = Math.max(1e-4, measureStageStats(prodDetAudio).rmsV);
  const targetAudioRms = 0.45;
  let envDet = rmsPreAgc * 1.4;
  const atkAlpha = 0.005;
  const relAlpha = 0.00018;
  for (let i = 0; i < n; i++) {
    const absV = Math.abs(prodDetAudio[i]);
    envDet = absV > envDet ? envDet + atkAlpha * (absV - envDet) : envDet + relAlpha * (absV - envDet);
    const gain = params.agcEnabled ? Math.min(8.0, Math.max(0.15, targetAudioRms / Math.max(0.03, envDet))) : targetAudioRms / rmsPreAgc;
    agcControlV[i] = Math.min(3.0, envDet);
    agcGainArr[i] = gain;
    agcOut[i] = prodDetAudio[i] * gain;
  }

  // Clean Before-and-After comparison
  const totalPitchShiftHz = Math.abs(params.bfoErrorHz) + Math.abs(ppmErrorHz);
  const beforeAfter = evaluateBeforeAfterComparison({
    timeAxisSec,
    originalMono: voiceFiltered,
    recoveredMono: agcOut,
    sampleRateHz: simFs,
    specMaxFreqHz: 5000,
    inputSnrDb: linkCascade.nodes[4]?.snrDb ?? 25,
    ifSnrDb: linkCascade.finalSnrDb,
    explanationNote:
      totalPitchShiftHz > 5
        ? `BFO/LO frequency error (${(params.bfoErrorHz + ppmErrorHz).toFixed(1)} Hz) shifts recovered speech harmonics, causing pitch distortion and reducing waveform correlation.`
        : params.paNonlinearity > 0.25
          ? 'Nonlinear PA saturation introduces odd-order intermodulation distortion (IMD) and out-of-band splatter.'
          : 'Coherent product detection with locked BFO recovers crisp voice with high SNR and minimal 2.7 kHz channel occupancy.',
  });

  // Stage spectra
  const s1 = computeStageSpectrum(voiceRaw, simFs);
  const s2 = computeStageSpectrum(voiceFiltered, simFs);
  const s3 = computeStageSpectrum(dsbSc, simFs);
  const s5 = computeStageSpectrum(ssbRf, simFs);
  const s7 = computeStageSpectrum(txRadiated, simFs);
  const s8 = computeStageSpectrum(rfChannelOut, simFs);
  const s9 = computeStageSpectrum(rxRfFront, simFs);
  const s10 = computeStageSpectrum(rxMixed, simFs);
  const s11 = computeStageSpectrum(ifCrystalOut, simFs);
  const s12 = computeStageSpectrum(prodDetAudio, simFs);
  const s13 = computeStageSpectrum(agcOut, simFs);

  // I/Q complex envelope of SSB RF around SIM_RF_HZ
  const hilRf = hilbertTransformArray(ssbRf);
  const iEnv = new Float32Array(n);
  const qEnv = new Float32Array(n);
  const ampEnv = new Float32Array(n);
  const phEnv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const th = 2 * Math.PI * SIM_RF_HZ * timeAxisSec[i];
    const c = Math.cos(th);
    const s = Math.sin(th);
    iEnv[i] = ssbRf[i] * c + hilRf[i] * s;
    qEnv[i] = hilRf[i] * c - ssbRf[i] * s;
    ampEnv[i] = Math.hypot(iEnv[i], qEnv[i]);
    phEnv[i] = Math.atan2(qEnv[i], iEnv[i]);
  }

  const stageDetails: Array<Omit<EndToEndStageData, keyof StageDescriptor>> = [
    {
      // 1
      inputSignalName: 'Operator vocal tract',
      operationPerformed: params.followSignalTone ? `Calibrated ${params.toneFreqHz} Hz tone` : `Source: ${params.sourceKind}`,
      outputSignalName: 'Acoustic voice m_raw(t)',
      formulaTex: `m(t),\\; B_{\\text{voice}} \\approx 300\\text{–}${params.voiceUpperHz}\\text{ Hz}`,
      measurements: [
        { label: 'RMS', value: measureStageStats(voiceRaw).rmsV.toFixed(3), unit: 'V' },
        { label: 'Mode', value: params.followSignalTone ? 'Test tone' : params.sourceKind },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Raw Voice m_raw(t)', role: 'message', samples: voiceRaw }],
      timeWindowSamples: 4000,
      freqHz: s1.freqHz,
      specTraces: [{ label: '|M_raw(f)|', role: 'message', magValues: s1.magV }],
      specMaxFreqHz: 5500,
    },
    {
      // 2
      inputSignalName: 'Raw microphone voltage',
      operationPerformed: `Voice BPF (300–${params.voiceUpperHz} Hz)`,
      outputSignalName: 'Voice-band signal m(t)',
      formulaTex: `H_{\\text{voice}}(f) \\neq 0 \\text{ for } 300\\text{ Hz} \\le |f| \\le ${params.voiceUpperHz}\\text{ Hz}`,
      measurements: [
        { label: 'Passband', value: `0.3–${(params.voiceUpperHz / 1000).toFixed(1)}`, unit: 'kHz' },
        { label: 'RMS', value: measureStageStats(voiceFiltered).rmsV.toFixed(3), unit: 'V' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Filtered Voice m(t)', role: 'message', samples: voiceFiltered },
        { label: 'Raw Voice', role: 'theory', samples: voiceRaw, dashed: true },
      ],
      timeWindowSamples: 4000,
      freqHz: s2.freqHz,
      specTraces: [{ label: '|M_filt(f)|', role: 'message', magValues: s2.magV }],
      specMaxFreqHz: 5500,
    },
    {
      // 3
      inputSignalName: 'Voice m(t) + IF1 carrier',
      operationPerformed: 'Balanced product modulation (carrier suppressed)',
      outputSignalName: 'DSB-SC signal at 1st IF',
      formulaTex: `s_{\\text{DSB-SC}}(t) = A_c k_m m(t)\\cos(2\\pi f_{\\text{IF1}} t)`,
      measurements: [
        { label: 'Carrier peak', value: Math.sqrt(s4Powers.carrierPow).toFixed(4), unit: 'V (≈0)' },
        { label: 'Sidebands', value: 'USB + LSB' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'DSB-SC Output', role: 'modulated', samples: dsbSc },
        { label: 'Envelope ±m(t)', role: 'theory', samples: voiceFiltered, dashed: true },
      ],
      timeWindowSamples: 1800,
      freqHz: s3.freqHz,
      specTraces: [{ label: '|S_DSB-SC(f)|', role: 'modulated', magValues: s3.magV }],
      specMinFreqHz: 6000,
      specMaxFreqHz: 18000,
    },
    {
      // 4
      inputSignalName: 'DSB-SC at 1st IF',
      operationPerformed:
        params.ssbMethod === 'phasing'
          ? `Hilbert 90° phasing (${if1Sideband} at IF1 → ${params.sideband} at RF)`
          : `Steep filter method (${if1Sideband} at IF1 → ${params.sideband} at RF)`,
      outputSignalName: `SSB signal (${if1Sideband} @ IF1)`,
      formulaTex:
        params.ssbMethod === 'phasing'
          ? `s_{\\text{SSB}}(t) = m(t)\\cos(\\omega_{\\text{IF1}} t) ${if1Sideband === 'USB' ? '-' : '+'} \\hat{m}(t)\\sin(\\omega_{\\text{IF1}} t)`
          : `s_{\\text{SSB}}(t) = s_{\\text{DSB-SC}}(t) * h_{\\text{${if1Sideband}}}(t)`,
      measurements: [
        { label: 'Method', value: params.ssbMethod === 'phasing' ? 'Hilbert Phasing' : 'Crystal Filter' },
        { label: 'Sideband Rej', value: sidebandSuppressionDb.toFixed(1), unit: 'dB' },
        { label: 'IF1 Sideband', value: if1Sideband },
      ],
      timeAxisSec,
      timeTraces: [{ label: `SSB (${if1Sideband} @ IF1)`, role: 'modulated', samples: ssbIf1 }],
      timeWindowSamples: 1800,
      freqHz: s4Spec.freqHz,
      specTraces: [{ label: '|S_SSB,IF1(f)|', role: 'modulated', magValues: s4Spec.magV }],
      specMinFreqHz: 6000,
      specMaxFreqHz: 18000,
    },
    {
      // 5
      inputSignalName: `IF1 SSB (${if1Sideband})`,
      operationPerformed: `${txUpInverts ? 'Inverting f_LO − f_IF1' : 'Non-inverting f_LO + f_IF1'} mixer → ${params.hfCarrierMhz.toFixed(3)} MHz (${params.sideband})`,
      outputSignalName: `HF RF SSB (${params.sideband})`,
      formulaTex: txUpInverts
        ? `f_{\\text{RF}} = f_{\\text{LO}} - f_{\\text{IF1}}\\text{ (inverts } ${if1Sideband} \\to \\text{${params.sideband}})`
        : `f_{\\text{RF}} = f_{\\text{LO}} + f_{\\text{IF1}}\\text{ (preserves ${params.sideband})}`,
      measurements: [
        { label: 'HF Carrier', value: params.hfCarrierMhz.toFixed(3), unit: 'MHz' },
        { label: 'Radiated SB', value: params.sideband },
        { label: 'LO mode', value: txUpInverts ? 'Inverting' : 'Non-invert' },
      ],
      timeAxisSec,
      timeTraces: [{ label: `Upconverted RF (${params.sideband})`, role: 'modulated', samples: ssbRf }],
      timeWindowSamples: 1400,
      freqHz: s5.freqHz,
      specTraces: [{ label: '|S_RF(f)|', role: 'modulated', magValues: s5.magV }],
      specMinFreqHz: 21000,
      specMaxFreqHz: 35000,
    },
    {
      // 6
      inputSignalName: 'Low-level HF SSB',
      operationPerformed: `RF PA (${params.txPowerWatts} W PEP, nonlinearity=${params.paNonlinearity.toFixed(2)})`,
      outputSignalName: 'Amplified HF SSB',
      formulaTex: `y(t) \\approx G x(t) - \\alpha_3 x^3(t),\\; \\text{IMD regrowth} = ${imdDbc.toFixed(1)}\\text{ dBc}`,
      measurements: [
        { label: 'PEP Power', value: String(params.txPowerWatts), unit: 'W' },
        { label: 'IMD splatter', value: imdDbc.toFixed(1), unit: 'dBc' },
      ],
      warnings:
        params.paNonlinearity > 0.3
          ? [`PA nonlinearity (${params.paNonlinearity.toFixed(2)}) is generating ${imdDbc.toFixed(1)} dBc intermodulation splatter outside the 3 kHz SSB channel!`]
          : undefined,
      timeAxisSec,
      timeTraces: [
        { label: 'PA Output (Actual)', role: 'modulated', samples: paTxOut },
        { label: 'Ideal Linear PA', role: 'theory', samples: paIdealRf, dashed: true },
      ],
      timeWindowSamples: 1400,
      freqHz: s6Spec.freqHz,
      specTraces: [{ label: '|S_PA(f)| (IMD Splatter)', role: 'modulated', magValues: s6Spec.magV }],
      specMinFreqHz: 18000,
      specMaxFreqHz: 38000,
    },
    {
      // 7
      inputSignalName: 'PA output RF',
      operationPerformed: `Half-wave wire dipole (L_ideal=${dipoleIdealM.toFixed(2)} m, L_prac≈${dipolePracticalM.toFixed(2)} m)`,
      outputSignalName: 'Radiated HF EM wave',
      formulaTex: `L_{\\text{ideal}} = \\frac{\\lambda}{2} = ${dipoleIdealM.toFixed(2)}\\text{ m},\\; L_{\\text{prac}} \\approx 0.95\\frac{\\lambda}{2} = ${dipolePracticalM.toFixed(2)}\\text{ m}`,
      measurements: [
        { label: 'Wavelength λ', value: lambdaM.toFixed(2), unit: 'm' },
        { label: 'Ideal λ/2', value: dipoleIdealM.toFixed(2), unit: 'm' },
        { label: 'Practical L', value: dipolePracticalM.toFixed(2), unit: 'm' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Radiated HF Wave', role: 'modulated', samples: txRadiated }],
      timeWindowSamples: 1400,
      freqHz: s7.freqHz,
      specTraces: [{ label: '|E_HF(f)|', role: 'modulated', magValues: s7.magV }],
      specMinFreqHz: 21000,
      specMaxFreqHz: 35000,
      extraVisualKind: 'polar-antenna',
      extraVisualData: {
        title: 'Half-Wave HF Dipole Radiation Pattern',
        anglesRad: txPolar.anglesRad,
        radii: txPolar.radii,
      },
    },
    {
      // 8
      inputSignalName: 'Radiated HF wave',
      operationPerformed: `Ionospheric sky-wave (${dKm} km, ${hopCount} hop) + ground-wave + QSB + atm noise`,
      outputSignalName: 'Sky-wave signal at RX',
      formulaTex: `L_{\\text{HF}} = -10\\log_{10}(10^{-L_{\\text{gw}}/10} + 10^{-L_{\\text{sky}}/10}) = ${effectiveChannelLossDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Distance', value: String(dKm), unit: 'km' },
        { label: 'Sky-wave loss', value: skyWaveLossDb.toFixed(1), unit: 'dB' },
        { label: 'MUF limit', value: condFactor.mufMhz.toFixed(1), unit: 'MHz' },
      ],
      warnings:
        mufExcessMhz > 0
          ? [`Operating frequency ${fMhz.toFixed(1)} MHz exceeds current MUF (${condFactor.mufMhz.toFixed(1)} MHz) — sky-wave penetrates ionosphere (skip outage)!`]
          : undefined,
      builtInTheoryNote:
        'Educational ionospheric model (distinct from free-space loss and simpler than full VOACAP ray-tracing): captures D-layer 1/f² absorption, MUF penetration, multi-hop loss, QSB fading, and atmospheric HF static.',
      timeAxisSec,
      timeTraces: [{ label: 'Channel RX + QSB + Static', role: 'noise', samples: rfChannelOut }],
      timeWindowSamples: 1600,
      freqHz: s8.freqHz,
      specTraces: [{ label: '|R_HF,ch(f)|', role: 'noise', magValues: s8.magV }],
      specMinFreqHz: 20000,
      specMaxFreqHz: 36000,
    },
    {
      // 9
      inputSignalName: 'Incoming HF field',
      operationPerformed: 'RX preselector BPF + High-IP3 front end (NF = 7.5 dB)',
      outputSignalName: 'Filtered RX RF',
      formulaTex: `N_{\\text{ext+int}} = kT_{\\text{eff}}B,\\; \\text{NF}_{\\text{LNA}} = 7.5\\text{ dB}`,
      measurements: [
        { label: 'RX Power', value: (linkCascade.nodes[4]?.signalDbm ?? -90).toFixed(1), unit: 'dBm' },
        { label: 'Atm Noise', value: atmNoiseDbm.toFixed(1), unit: 'dBm' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Preselector Out', role: 'modulated', samples: rxRfFront }],
      timeWindowSamples: 1400,
      freqHz: s9.freqHz,
      specTraces: [{ label: '|R_pre(f)|', role: 'modulated', magValues: s9.magV }],
      specMinFreqHz: 20000,
      specMaxFreqHz: 36000,
    },
    {
      // 10
      inputSignalName: 'Filtered RX RF',
      operationPerformed: `${rxInverts ? 'High-side (inverting)' : 'Low-side (non-inverting)'} LO → ${params.rxIfMhz.toFixed(2)} MHz IF`,
      outputSignalName: `IF2 SSB (${effectiveIf2Sideband})`,
      formulaTex: `f_{\\text{IF}} = ${params.rxIfMhz.toFixed(2)}\\text{ MHz},\\; \\Delta f_{\\text{ppm}} = ${ppmErrorHz >= 0 ? '+' : ''}${ppmErrorHz.toFixed(1)}\\text{ Hz}`,
      measurements: [
        { label: 'IF Center', value: params.rxIfMhz.toFixed(2), unit: 'MHz' },
        { label: 'IF2 Sideband', value: effectiveIf2Sideband },
        { label: 'LO Error', value: `${ppmErrorHz.toFixed(1)}`, unit: 'Hz' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'RX Mixer Output', role: 'carrier', samples: rxMixed }],
      timeWindowSamples: 1400,
      freqHz: s10.freqHz,
      specTraces: [{ label: '|R_mix(f)|', role: 'carrier', magValues: s10.magV }],
      specMinFreqHz: 6000,
      specMaxFreqHz: 19000,
    },
    {
      // 11
      inputSignalName: 'Mixed IF spectrum',
      operationPerformed: `Educational crystal IF filter (BW=${params.rxIfBandwidthKhz.toFixed(1)} kHz, order=${xtalOrder})`,
      outputSignalName: 'Narrowband IF SSB',
      formulaTex: `|H_{\\text{xtal}}(f)| = \\left(1 + \\left(\\frac{f - f_{\\text{IF,center}}}{B_{\\text{IF}}/2}\\right)^{2n}\\right)^{-1/2}`,
      measurements: [
        { label: 'Crystal BW', value: params.rxIfBandwidthKhz.toFixed(1), unit: 'kHz' },
        { label: 'Filter order', value: String(xtalOrder) },
      ],
      builtInTheoryNote:
        'Real HF transceivers use varied IF architectures (455 kHz, 9 MHz, 45/70 MHz up-conversion, or SDR DDC); the crystal filter profile here illustrates sharp adjacent-channel rejection.',
      timeAxisSec,
      timeTraces: [{ label: 'Crystal Filter Out', role: 'modulated', samples: ifCrystalOut }],
      timeWindowSamples: 1800,
      freqHz: s11.freqHz,
      specTraces: [{ label: '|R_xtal(f)|', role: 'modulated', magValues: s11.magV }],
      specMinFreqHz: 6000,
      specMaxFreqHz: 18000,
      extraVisualKind: 'crystal-filter',
      extraVisualData: xtalCurve,
    },
    {
      // 12
      inputSignalName: `Narrow IF SSB (${effectiveIf2Sideband})`,
      operationPerformed: `Product detector × BFO (offset ${params.bfoErrorHz >= 0 ? '+' : ''}${params.bfoErrorHz} Hz)`,
      outputSignalName: 'Demodulated baseband voice',
      formulaTex: `\\hat{m}(t) = \\text{LPF}\\!\\left\\{2 r_{\\text{IF}}(t)\\cos\\!\\big(2\\pi(f_{\\text{IF}} + \\Delta f_{\\text{BFO}})t\\big)\\right\\}`,
      measurements: [
        { label: 'BFO Error', value: `${params.bfoErrorHz >= 0 ? '+' : ''}${params.bfoErrorHz}`, unit: 'Hz' },
        { label: 'Total Shift', value: `${(params.bfoErrorHz + ppmErrorHz).toFixed(1)}`, unit: 'Hz' },
      ],
      warnings:
        totalPitchShiftHz > 15
          ? [`BFO/LO error (${(params.bfoErrorHz + ppmErrorHz).toFixed(1)} Hz) shifts speech harmonics, causing unnatural pitch distortion.`]
          : undefined,
      timeAxisSec,
      timeTraces: [
        { label: 'Demodulated Audio', role: 'recovered', samples: prodDetAudio },
        { label: 'Original Voice', role: 'message', samples: voiceFiltered, dashed: true },
      ],
      timeWindowSamples: 4000,
      freqHz: s12.freqHz,
      specTraces: [{ label: '|M_det(f)|', role: 'recovered', magValues: s12.magV }],
      specMaxFreqHz: 5500,
    },
    {
      // 13
      inputSignalName: 'Demodulated voice',
      operationPerformed: params.agcEnabled ? 'Fast-attack / slow-release AGC + speaker amp' : 'Fixed gain + speaker amp (AGC OFF)',
      outputSignalName: 'Stabilized operator voice',
      formulaTex: `y_{\\text{spk}}(t) = G_{\\text{AGC}}(t)\\,\\hat{m}(t),\\; \\text{SNR}_{\\text{out}} = ${beforeAfter.outputSnrDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Output SNR', value: beforeAfter.outputSnrDb.toFixed(1), unit: 'dB' },
        { label: 'AGC', value: params.agcEnabled ? 'Locked' : 'Off' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Speaker Output', role: 'recovered', samples: agcOut },
        { label: 'Original Voice', role: 'message', samples: voiceFiltered, dashed: true },
      ],
      timeWindowSamples: 4000,
      freqHz: s13.freqHz,
      specTraces: [{ label: '|M_spk(f)|', role: 'recovered', magValues: s13.magV }],
      specMaxFreqHz: 5500,
      extraVisualKind: 'agc-loop',
      extraVisualData: {
        timeAxisSec,
        controlVoltage: agcControlV,
        gainHistory: agcGainArr,
      },
    },
  ];

  const stages: EndToEndStageData[] = HF_SSB_STAGE_DESCRIPTORS.map((desc, idx) => ({
    ...desc,
    ...stageDetails[idx],
  }));

  const topicAccount = buildTopicAccountEntries(stages, HF_OTHER_SYSTEM_TOPIC_MAP);

  return {
    systemId: 'hf-ssb',
    systemTitle: 'HF Voice Radio (Single Sideband · 3–30 MHz)',
    realCarrierLabel: `${params.hfCarrierMhz.toFixed(3)} MHz (${params.sideband})`,
    realChannelSpacingLabel: `~3.0 kHz SSB channel (regional band plans vary)`,
    realIfLabel: `${params.rxIfMhz.toFixed(2)} MHz IF`,
    realModulationSummary: `${params.sideband} (${params.ssbMethod === 'phasing' ? 'Hilbert Phasing' : 'Filter Method'})`,
    simSampleRateHz: simFs,
    simDurationMs: (n / simFs) * 1000,
    stages,
    linkLevels: linkCascade.nodes,
    inputThermalNoiseDbm: linkCascade.inputThermalNoiseDbm,
    totalCascadeNfDb: linkCascade.totalCascadeNfDb,
    finalRfSnrDb: linkCascade.finalSnrDb,
    demodOutputSnrDb: beforeAfter.outputSnrDb,
    propagationModelNote:
      'Educational HF sky-wave + ground-wave model (distinct from simple FSPL and simpler than full VOACAP ionospheric prediction): models F2 hop loss, 1/f² D-layer absorption, MUF penetration skip, QSB fading, and atmospheric HF static across 3–30 MHz.',
    beforeAfter,
    iqView: {
      timeAxisSec,
      iSamples: iEnv,
      qSamples: qEnv,
      amplitudeEnv: ampEnv,
      phaseRad: phEnv,
      maxRangeV: 1.5,
      summaryNote:
        'SSB has a non-constant complex envelope g(t) = m(t) ± j·m̂(t) whose instantaneous amplitude varies directly with speech, explaining why Stage 6 requires a linear Class-AB RF amplifier.',
    },
    topicAccount,
    audioPlaybackSampleRateHz: 44100,
    originalAudioLeft: buildAudiblePreviewBuffer(voiceFiltered, simFs, 44100),
    recoveredAudioLeft: buildAudiblePreviewBuffer(agcOut, simFs, 44100),
  };
}

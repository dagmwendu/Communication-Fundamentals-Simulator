import { createSeededRng, fftRadix2 } from './dsp';
import { R820T_GAIN_STEPS_DB, snapToNearestDiscreteGain } from './rtlSdrWebUsb';

export const SPEED_OF_LIGHT_MPS = 299_792_458;

export type SdrSourceMode = 'live' | 'synthetic';
export type SdrModScheme = 'WBFM' | 'NFM' | 'AM' | 'SPECTRUM_ONLY';
export type AmDemodMethod = 'envelope' | 'synchronous';
export type DeemphasisProfile = '50us' | '75us' | 'off';
export type FftWindowType = 'rectangular' | 'hann' | 'blackman';
export type FftLengthOption = 1024 | 2048 | 4096 | 8192;
export type BasebandWaveformKind = 'sinusoid' | 'sum_of_tones' | 'speech_like';

export type SyntheticScenarioId =
  | 'fm_stereo'
  | 'fm_mono'
  | 'nfm'
  | 'am_airband'
  | 'am_mw'
  | 'cellular_band'
  | 'adjacent_channel'
  | 'co_channel'
  | 'freq_drift'
  | 'multipath_fading'
  | 'imd_nonlinearity'
  | 'noise_only';

export type ProvenanceTag = 'MEASURED' | 'ESTIMATED' | 'SIMULATED' | 'THEORETICAL';

export type AntennaProfileId =
  | 'fm_dipole'
  | 'telescopic_whip'
  | 'broadband_rx'
  | 'cellular_blade'
  | 'custom';

export interface AntennaProfile {
  id: AntennaProfileId;
  name: string;
  antennaType: string;
  intendedBand: string;
  specRangeMHz: [number, number];
  nominalGainDbi: number;
  impedanceOhm: number;
  efficiencyPct: number;
  polarization: 'Vertical' | 'Horizontal' | 'Slant / Dual' | 'Custom';
  connectorType: string;
  feedlineCable: string;
  feedlineLengthM: number;
  notes: string;
}

export const ANTENNA_PROFILES: AntennaProfile[] = [
  {
    id: 'fm_dipole',
    name: 'FM Broadcast Half-Wave Dipole',
    antennaType: 'Resonant Half-Wave Dipole',
    intendedBand: '87.5–108 MHz FM / VHF',
    specRangeMHz: [84, 114],
    nominalGainDbi: 2.15,
    impedanceOhm: 73,
    efficiencyPct: 92,
    polarization: 'Horizontal',
    connectorType: 'SMA-Male via Balun',
    feedlineCable: 'RG-58 / RG-174 Coax',
    feedlineLengthM: 1.5,
    notes: 'Theoretical resonant half-wave dipole tuned near ~98 MHz. Strong mismatch above 300 MHz.',
  },
  {
    id: 'telescopic_whip',
    name: 'Telescopic Monopole Whip',
    antennaType: 'Adjustable Monopole + Ground Plane',
    intendedBand: '50–500 MHz VHF / UHF',
    specRangeMHz: [50, 500],
    nominalGainDbi: 1.5,
    impedanceOhm: 50,
    efficiencyPct: 82,
    polarization: 'Vertical',
    connectorType: 'SMA-Male Magnetic Base',
    feedlineCable: 'RG-174 Coax',
    feedlineLengthM: 1.8,
    notes: 'Quarter-wave monopole whose resonant frequency depends on physical extension length.',
  },
  {
    id: 'broadband_rx',
    name: 'Broadband Receive Discone / Wideband',
    antennaType: 'Wideband Discone / Log-Receive',
    intendedBand: '25–1300 MHz Scanner Band',
    specRangeMHz: [25, 1300],
    nominalGainDbi: 0.0,
    impedanceOhm: 50,
    efficiencyPct: 76,
    polarization: 'Vertical',
    connectorType: 'SMA-Male / N-to-SMA',
    feedlineCable: 'LMR-240 / RG-58 Coax',
    feedlineLengthM: 3.0,
    notes: 'Broadband impedance match across VHF and UHF without peak directional gain.',
  },
  {
    id: 'cellular_blade',
    name: 'Cellular-Style Blade Monopole',
    antennaType: 'Planar / Sleeve Blade',
    intendedBand: '700–2700 MHz UHF / Cellular',
    specRangeMHz: [690, 2700],
    nominalGainDbi: 2.5,
    impedanceOhm: 50,
    efficiencyPct: 85,
    polarization: 'Vertical',
    connectorType: 'SMA-Male Swivel',
    feedlineCable: 'Direct SMA Pigtail',
    feedlineLengthM: 0.3,
    notes: 'Compact UHF sleeve blade. Electrically tiny (~λ/25) at 98 MHz VHF FM, causing heavy mismatch loss.',
  },
  {
    id: 'custom',
    name: 'Custom User Antenna',
    antennaType: 'User-Specified Antenna',
    intendedBand: 'Editable Band',
    specRangeMHz: [24, 1766],
    nominalGainDbi: 0.0,
    impedanceOhm: 50,
    efficiencyPct: 75,
    polarization: 'Custom',
    connectorType: 'SMA-Male',
    feedlineCable: 'User Coax',
    feedlineLengthM: 1.0,
    notes: 'User-entered manual antenna parameters.',
  },
];

export interface SyntheticScenarioSpec {
  id: SyntheticScenarioId;
  label: string;
  shortDesc: string;
  scheme: SdrModScheme;
  defaultCenterFreqHz: number;
  defaultSampleRateHz: number;
  defaultDevHz: number;
  defaultAmDepth: number;
  defaultMessageFreqHz: number;
  defaultStereoPilot: boolean;
  defaultSnrDb: number;
  defaultInterferenceDb: number;
  defaultInterferenceOffsetHz: number;
  defaultDriftHz: number;
  defaultMultipathGain: number;
  defaultImdDrive: number;
}

export const SYNTHETIC_SCENARIOS: SyntheticScenarioSpec[] = [
  {
    id: 'fm_stereo',
    label: 'FM Stereo Multiplex',
    shortDesc: 'L+R (0–15 kHz) + 19 kHz Pilot + 38 kHz DSB-SC L−R + 57 kHz RDS spectral band',
    scheme: 'WBFM',
    defaultCenterFreqHz: 98_100_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: true,
    defaultSnrDb: 32,
    defaultInterferenceDb: -18,
    defaultInterferenceOffsetHz: 300_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'fm_mono',
    label: 'FM Mono Broadcast',
    shortDesc: 'Wideband FM broadcast without 19 kHz pilot or 38 kHz stereo subcarrier',
    scheme: 'WBFM',
    defaultCenterFreqHz: 99_500_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 600,
    defaultStereoPilot: false,
    defaultSnrDb: 30,
    defaultInterferenceDb: -40,
    defaultInterferenceOffsetHz: 350_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'nfm',
    label: 'Narrowband FM (NFM)',
    shortDesc: 'Two-way VHF/UHF NFM (±2.5 to ±5 kHz deviation, narrow 12.5 kHz channel)',
    scheme: 'NFM',
    defaultCenterFreqHz: 145_500_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 5_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 780,
    defaultStereoPilot: false,
    defaultSnrDb: 26,
    defaultInterferenceDb: -40,
    defaultInterferenceOffsetHz: 50_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'am_airband',
    label: 'Airband AM (VHF)',
    shortDesc: '118–137 MHz aviation voice AM with modulation depth μ and tower carrier',
    scheme: 'AM',
    defaultCenterFreqHz: 118_400_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 5_000,
    defaultAmDepth: 0.7,
    defaultMessageFreqHz: 620,
    defaultStereoPilot: false,
    defaultSnrDb: 24,
    defaultInterferenceDb: -16,
    defaultInterferenceOffsetHz: -220_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'am_mw',
    label: 'Medium-Wave AM (Direct Sampling)',
    shortDesc: '530–1700 kHz broadcast AM (physical dongle needs direct sampling or upconverter)',
    scheme: 'AM',
    defaultCenterFreqHz: 1_000_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 5_000,
    defaultAmDepth: 0.75,
    defaultMessageFreqHz: 500,
    defaultStereoPilot: false,
    defaultSnrDb: 22,
    defaultInterferenceDb: -14,
    defaultInterferenceOffsetHz: 90_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'cellular_band',
    label: 'Cellular Downlink (Spectrum Only)',
    shortDesc: '945 MHz LTE/GSM multi-carrier downlink blocks (receive-only policy locked)',
    scheme: 'SPECTRUM_ONLY',
    defaultCenterFreqHz: 945_000_000,
    defaultSampleRateHz: 2_048_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: false,
    defaultSnrDb: 25,
    defaultInterferenceDb: -6,
    defaultInterferenceOffsetHz: 550_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'adjacent_channel',
    label: 'Adjacent-Channel Interference',
    shortDesc: 'Strong neighbor station at Δf offset testing NCO tuning & FIR channel selectivity',
    scheme: 'WBFM',
    defaultCenterFreqHz: 98_100_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: true,
    defaultSnrDb: 24,
    defaultInterferenceDb: 4,
    defaultInterferenceOffsetHz: 260_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'co_channel',
    label: 'Co-Channel Interference (Capture Effect)',
    shortDesc: 'Overlapping station inside passband demonstrating FM capture & AM heterodyne beat',
    scheme: 'WBFM',
    defaultCenterFreqHz: 101_100_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: false,
    defaultSnrDb: 28,
    defaultInterferenceDb: -4,
    defaultInterferenceOffsetHz: 12_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'freq_drift',
    label: 'LO Frequency Offset & Drift',
    shortDesc: 'Crystal ppm offset / thermal drift shifting carrier off baseband zero',
    scheme: 'WBFM',
    defaultCenterFreqHz: 98_100_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: true,
    defaultSnrDb: 28,
    defaultInterferenceDb: -40,
    defaultInterferenceOffsetHz: 300_000,
    defaultDriftHz: 18_000,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
  {
    id: 'multipath_fading',
    label: 'Multipath + Rayleigh/Rician Fading',
    shortDesc: 'Delayed echo + envelope fading notches across RF passband',
    scheme: 'WBFM',
    defaultCenterFreqHz: 98_100_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: true,
    defaultSnrDb: 24,
    defaultInterferenceDb: -40,
    defaultInterferenceOffsetHz: 300_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0.58,
    defaultImdDrive: 0,
  },
  {
    id: 'imd_nonlinearity',
    label: 'Two-Tone Intermodulation (IMD3)',
    shortDesc: 'Front-end overload generating 2f1−f2 & 2f2−f1 spurs inside receiver passband',
    scheme: 'WBFM',
    defaultCenterFreqHz: 98_100_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 60_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: false,
    defaultSnrDb: 30,
    defaultInterferenceDb: 0,
    defaultInterferenceOffsetHz: 140_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0.45,
  },
  {
    id: 'noise_only',
    label: 'Noise-Only ADC Baseline',
    shortDesc: 'Zero external carrier — inspect white thermal + N-bit ADC quantization floor',
    scheme: 'WBFM',
    defaultCenterFreqHz: 98_100_000,
    defaultSampleRateHz: 1_024_000,
    defaultDevHz: 75_000,
    defaultAmDepth: 0.65,
    defaultMessageFreqHz: 440,
    defaultStereoPilot: false,
    defaultSnrDb: 0,
    defaultInterferenceDb: -60,
    defaultInterferenceOffsetHz: 300_000,
    defaultDriftHz: 0,
    defaultMultipathGain: 0,
    defaultImdDrive: 0,
  },
];

/**
 * Cellular bands strictly restricted to spectrum observation (never demodulated).
 */
export function isCellularBandHz(freqHz: number): boolean {
  const mhz = freqHz / 1e6;
  return (
    (mhz >= 703 && mhz <= 791) ||
    (mhz >= 824 && mhz <= 896) ||
    (mhz >= 921 && mhz <= 962)
  );
}

export interface DipoleMetrics {
  freqMHz: number;
  wavelengthMeters: number;
  shorteningFactor: number;
  freeSpaceTotalMeters: number;
  freeSpaceArmMeters: number;
  practicalTotalMeters: number;
  practicalArmMeters: number;
}

/**
 * Half-wave dipole calculator:
 *   λ = c / f
 *   L_total_free = λ / 2,   L_arm_free = λ / 4
 *   L_practical = k * L_free (default end-effect shortening factor k = 0.95)
 */
export function computeDipoleMetrics(freqMHz: number, shorteningFactor = 0.95): DipoleMetrics {
  const safeMHz = Math.max(0.5, freqMHz);
  const k = Math.max(0.7, Math.min(1.0, shorteningFactor));
  const wavelengthMeters = SPEED_OF_LIGHT_MPS / (safeMHz * 1e6);
  const freeSpaceTotalMeters = wavelengthMeters / 2;
  const freeSpaceArmMeters = wavelengthMeters / 4;
  return {
    freqMHz: safeMHz,
    wavelengthMeters,
    shorteningFactor: k,
    freeSpaceTotalMeters,
    freeSpaceArmMeters,
    practicalTotalMeters: freeSpaceTotalMeters * k,
    practicalArmMeters: freeSpaceArmMeters * k,
  };
}

export interface VswrMetrics {
  vswr: number;
  reflectionCoeff: number;
  returnLossDb: number;
  mismatchLossDb: number;
  deliveredPowerPct: number;
}

export function computeVswrMetrics(vswr: number): VswrMetrics {
  const s = Math.max(1.0, vswr);
  const reflectionCoeff = (s - 1) / (s + 1);
  const g2 = Math.min(0.999999, reflectionCoeff * reflectionCoeff);
  const mismatchLossDb = g2 <= 1e-12 ? 0 : -10 * Math.log10(1 - g2);
  const returnLossDb = reflectionCoeff <= 1e-6 ? 60 : -20 * Math.log10(reflectionCoeff);
  return {
    vswr: s,
    reflectionCoeff,
    returnLossDb,
    mismatchLossDb,
    deliveredPowerPct: (1 - g2) * 100,
  };
}

export function computeSyntheticAntennaAmplitudeFactor(
  profile: AntennaProfile,
  freqHz: number,
  vswrOverride?: number,
): number {
  const mhz = freqHz / 1e6;
  const [fMin, fMax] = profile.specRangeMHz;
  let matchFactor = 1.0;
  if (mhz < fMin) {
    const ratio = fMin / Math.max(0.5, mhz);
    matchFactor = Math.max(0.12, 1 / (1 + 0.9 * (ratio - 1) * (ratio - 1)));
  } else if (mhz > fMax) {
    const ratio = mhz / Math.max(1, fMax);
    matchFactor = Math.max(0.14, 1 / (1 + 1.1 * (ratio - 1) * (ratio - 1)));
  }
  const effScale = Math.sqrt(Math.max(0.1, profile.efficiencyPct / 100));
  const gainScale = Math.pow(10, Math.max(-10, Math.min(12, profile.nominalGainDbi)) / 20);
  const vswr = computeVswrMetrics(vswrOverride ?? 1.2);
  const vswrScale = Math.sqrt(vswr.deliveredPowerPct / 100);
  return Math.max(0.08, Math.min(1.6, matchFactor * effScale * gainScale * vswrScale));
}

export interface WindowMetrics {
  windowType: FftWindowType;
  coherentGain: number;
  enbwBins: number;
  enbwHz: number;
  resolutionBwHz: number;
  scallopLossNote: string;
}

export interface FftSpectrumResult {
  offsetHz: Float32Array;
  magDbFS: Float32Array;
  psdDbFsPerHz: Float32Array;
  linearMagFS: Float32Array;
  windowMetrics: WindowMetrics;
}

export function computeComplexWindowedSpectrum(
  iVec: Float32Array,
  qVec: Float32Array,
  sampleRateHz: number,
  fftLen: number,
  windowType: FftWindowType,
): FftSpectrumResult {
  const n = Math.max(64, fftLen);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const avail = Math.min(n, iVec.length, qVec.length);

  let winSum = 0;
  let winSqSum = 0;
  for (let k = 0; k < n; k++) {
    let w = 1.0;
    if (windowType === 'hann') {
      w = 0.5 * (1 - Math.cos((2 * Math.PI * k) / Math.max(1, n - 1)));
    } else if (windowType === 'blackman') {
      const a0 = 0.42;
      const a1 = 0.5;
      const a2 = 0.08;
      w =
        a0 -
        a1 * Math.cos((2 * Math.PI * k) / Math.max(1, n - 1)) +
        a2 * Math.cos((4 * Math.PI * k) / Math.max(1, n - 1));
    }
    const iv = k < avail ? iVec[k] : 0;
    const qv = k < avail ? qVec[k] : 0;
    re[k] = iv * w;
    im[k] = qv * w;
    winSum += w;
    winSqSum += w * w;
  }

  fftRadix2(re, im);

  const offsetHz = new Float32Array(n);
  const linearMagFS = new Float32Array(n);
  const magDbFS = new Float32Array(n);
  const psdDbFsPerHz = new Float32Array(n);
  const half = n >> 1;
  const safeSum = Math.max(1e-9, winSum);
  const safeSqSum = Math.max(1e-9, winSqSum);
  const enbwBins = (n * safeSqSum) / (safeSum * safeSum);
  const df = sampleRateHz / n;

  for (let k = 0; k < n; k++) {
    const src = (k + half) % n;
    offsetHz[k] = ((k - half) / n) * sampleRateHz;
    const magComplex = Math.hypot(re[src], im[src]);
    const normMag = magComplex / safeSum;
    linearMagFS[k] = normMag;
    magDbFS[k] = 20 * Math.log10(Math.max(1e-6, normMag));
    const psd = (magComplex * magComplex) / (sampleRateHz * safeSqSum);
    psdDbFsPerHz[k] = 10 * Math.log10(Math.max(1e-13, psd));
  }

  return {
    offsetHz,
    magDbFS,
    psdDbFsPerHz,
    linearMagFS,
    windowMetrics: {
      windowType,
      coherentGain: safeSum / n,
      enbwBins,
      enbwHz: enbwBins * df,
      resolutionBwHz: df,
      scallopLossNote:
        windowType === 'rectangular'
          ? 'Highest frequency resolution (ENBW = 1.00 bin), ~13 dB sidelobes, high spectral leakage on non-bin tones.'
          : windowType === 'hann'
          ? 'Balanced leakage/resolution (ENBW ≈ 1.50 bins), −31.5 dB first sidelobe.'
          : 'Deepest sidelobe suppression (−58 dB, ENBW ≈ 1.73 bins) for resolving weak signals beside strong carriers.',
    },
  };
}

export function computeRealOneSidedDbFS(
  samples: Float32Array,
  sampleRateHz: number,
  windowType: FftWindowType = 'hann',
): { freqHz: Float32Array; magDbFS: Float32Array; linearMag: Float32Array } {
  let n = 64;
  while (n * 2 <= samples.length && n < 8192) n *= 2;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  let winSum = 0;
  for (let k = 0; k < n; k++) {
    let w = 1.0;
    if (windowType === 'hann') {
      w = 0.5 * (1 - Math.cos((2 * Math.PI * k) / Math.max(1, n - 1)));
    } else if (windowType === 'blackman') {
      w =
        0.42 -
        0.5 * Math.cos((2 * Math.PI * k) / Math.max(1, n - 1)) +
        0.08 * Math.cos((4 * Math.PI * k) / Math.max(1, n - 1));
    }
    re[k] = (samples[k] ?? 0) * w;
    winSum += w;
  }
  fftRadix2(re, im);

  const bins = n >> 1;
  const freqHz = new Float32Array(bins);
  const linearMag = new Float32Array(bins);
  const magDbFS = new Float32Array(bins);
  const norm = Math.max(1e-9, winSum * 0.5);

  for (let b = 0; b < bins; b++) {
    freqHz[b] = (b / n) * sampleRateHz;
    const scale = b === 0 ? winSum : norm;
    const m = Math.hypot(re[b], im[b]) / scale;
    linearMag[b] = m;
    magDbFS[b] = 20 * Math.log10(Math.max(1e-6, m));
  }
  return { freqHz, magDbFS, linearMag };
}

export interface FirFilterDesign {
  taps: Float32Array;
  filterType: string;
  cutoffHz: number;
  passbandHz: number;
  stopbandHz: number;
  transitionWidthHz: number;
  order: number;
  groupDelaySamples: number;
  groupDelayMs: number;
  freqHz: number[];
  magnitudeDb: number[];
  phaseDeg: number[];
}

/**
 * Design a linear-phase Hamming-windowed sinc FIR lowpass channel filter BEFORE decimation.
 */
export function designWindowedSincLowpass(
  sampleRateHz: number,
  cutoffHz: number,
  numTaps = 49,
): FirFilterDesign {
  const safeTaps = numTaps % 2 === 0 ? numTaps + 1 : numTaps;
  const taps = new Float32Array(safeTaps);
  const mid = (safeTaps - 1) / 2;
  const fcNorm = Math.max(0.01, Math.min(0.47, cutoffHz / sampleRateHz));
  let sum = 0;

  for (let n = 0; n < safeTaps; n++) {
    const k = n - mid;
    const sinc = k === 0 ? 2 * fcNorm : Math.sin(2 * Math.PI * fcNorm * k) / (Math.PI * k);
    const win = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / Math.max(1, safeTaps - 1));
    taps[n] = sinc * win;
    sum += taps[n];
  }
  for (let n = 0; n < safeTaps; n++) taps[n] /= Math.max(1e-9, sum);

  // Compute Bode magnitude & phase response up to min(sampleRateHz/2, cutoffHz * 3)
  const plotMaxHz = Math.min(sampleRateHz * 0.49, Math.max(cutoffHz * 2.8, 25_000));
  const pts = 96;
  const freqHz: number[] = [];
  const magnitudeDb: number[] = [];
  const phaseDeg: number[] = [];

  for (let i = 0; i < pts; i++) {
    const f = (i / (pts - 1)) * plotMaxHz;
    const omega = (2 * Math.PI * f) / sampleRateHz;
    let hr = 0;
    let hi = 0;
    for (let n = 0; n < safeTaps; n++) {
      hr += taps[n] * Math.cos(omega * n);
      hi -= taps[n] * Math.sin(omega * n);
    }
    const mag = Math.hypot(hr, hi);
    freqHz.push(Math.round(f));
    magnitudeDb.push(Math.max(-70, 20 * Math.log10(Math.max(1e-4, mag))));
    phaseDeg.push((Math.atan2(hi, hr) * 180) / Math.PI);
  }

  const transitionWidthHz = Math.round((3.3 * sampleRateHz) / safeTaps);
  const groupDelaySamples = mid;
  const groupDelayMs = (groupDelaySamples / sampleRateHz) * 1000;

  return {
    taps,
    filterType: `Linear-phase Hamming Windowed-Sinc FIR (${safeTaps} taps)`,
    cutoffHz: Math.round(fcNorm * sampleRateHz),
    passbandHz: Math.max(500, Math.round(fcNorm * sampleRateHz - transitionWidthHz * 0.5)),
    stopbandHz: Math.round(fcNorm * sampleRateHz + transitionWidthHz * 0.5),
    transitionWidthHz,
    order: safeTaps - 1,
    groupDelaySamples,
    groupDelayMs,
    freqHz,
    magnitudeDb,
    phaseDeg,
  };
}

function applyComplexFirAndDecimate(
  inI: Float32Array,
  inQ: Float32Array,
  taps: Float32Array,
  decimationFactor: number,
): { outI: Float32Array; outQ: Float32Array } {
  const n = Math.min(inI.length, inQ.length);
  const decN = Math.max(16, Math.floor(n / decimationFactor));
  const outI = new Float32Array(decN);
  const outQ = new Float32Array(decN);
  const L = taps.length;
  const half = (L - 1) >> 1;

  for (let d = 0; d < decN; d++) {
    const center = d * decimationFactor;
    let accI = 0;
    let accQ = 0;
    for (let j = 0; j < L; j++) {
      const idx = center + (j - half);
      if (idx >= 0 && idx < n) {
        const h = taps[j];
        accI += inI[idx] * h;
        accQ += inQ[idx] * h;
      }
    }
    outI[d] = accI;
    outQ[d] = accQ;
  }
  return { outI, outQ };
}

export interface SdrStageEntry {
  id: string;
  stageNumber: number;
  label: string;
  subtitle: string;
  timeAxisSec: Float32Array;
  timeSamples: Float32Array;
  timeUnit: string;
  freqHz: Float32Array;
  magDbFS: Float32Array;
  specUnit: string;
  inputRateHz: number;
  outputRateHz: number;
  rmsNormFS: number;
  peakDbFS: number;
  explanation: string;
  formulaTex: string;
  keyInsight: string;
  role: 'carrier' | 'modulated' | 'message' | 'recovered' | 'noise' | 'theory';
}

export interface SyntheticRfGenParams {
  scenarioId: SyntheticScenarioId;
  centerFreqHz: number;
  sampleRateHz: number;
  gainDb: number;
  schemeOverride?: 'WBFM' | 'NFM' | 'AM';
  carrierAmplitude: number;
  messageFreqHz: number;
  waveformKind: BasebandWaveformKind;
  fmDevHz: number;
  amDepth: number;
  stereoPilotEnabled: boolean;
  snrDb: number;
  interferenceDb: number;
  interferenceSpacingHz: number;
  driftHz: number;
  multipathGain: number;
  imdDrive: number;
  adcBitDepth: number;
  antennaFactor: number;
  frameTick: number;
  numComplexSamples: number;
}

export interface SyntheticGenOutput {
  iqUint8: Uint8Array;
  effectiveScheme: SdrModScheme;
  theoreticalSqnrDb: number;
  clippingPct: number;
}

/**
 * Generates realistic interleaved unsigned N-bit quantized (scaled to uint8 0..255) I/Q samples
 * at genuine RF ADC sample rate `sampleRateHz` without baseband time-warping.
 */
export function buildSyntheticRfIq(p: SyntheticRfGenParams): SyntheticGenOutput {
  const n = Math.max(1024, p.numComplexSamples);
  const cellularLocked = isCellularBandHz(p.centerFreqHz) || p.scenarioId === 'cellular_band';
  const spec = SYNTHETIC_SCENARIOS.find((s) => s.id === p.scenarioId) ?? SYNTHETIC_SCENARIOS[0];
  const effectiveScheme: SdrModScheme = cellularLocked
    ? 'SPECTRUM_ONLY'
    : p.schemeOverride ?? spec.scheme;

  const bits = Math.max(4, Math.min(12, Math.round(p.adcBitDepth)));
  const quantLevels = Math.pow(2, bits);
  const theoreticalSqnrDb = 6.02 * bits + 1.76;

  // Gain scaling relative to nominal 28 dB so gain overload / ADC clipping is realistic
  const gainLinear = Math.pow(10, (p.gainDb - 28) / 20);
  const ampMain =
    p.scenarioId === 'noise_only'
      ? 0
      : Math.max(0.02, Math.min(1.8, p.carrierAmplitude * p.antennaFactor * gainLinear));

  // Derive calibrated noise sigma from target SNR relative to ampMain (or nominal -52 dBFS baseline for noise-only)
  const refAmp = p.scenarioId === 'noise_only' ? 0.35 * gainLinear : Math.max(0.08, ampMain);
  const snrLinear = Math.pow(10, Math.max(-5, p.snrDb) / 10);
  const sigmaPerAxis =
    p.scenarioId === 'noise_only'
      ? 0.018 * Math.max(0.4, gainLinear)
      : Math.max(0.002, refAmp / Math.sqrt(2 * snrLinear));

  const intAmp =
    p.scenarioId === 'noise_only'
      ? 0
      : ampMain * Math.pow(10, p.interferenceDb / 20);

  const rng = createSeededRng(7331 + (p.frameTick % 240) * 19 + bits * 7);
  const gauss = () => {
    const u1 = Math.max(1e-10, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  const outBytes = new Uint8Array(n * 2);
  let clippedSamples = 0;

  // Continuous phase accumulators anchored smoothly on frameTick for realistic animated waveform
  const frameDurationSec = n / p.sampleRateHz;
  const tStart = (p.frameTick % 120) * frameDurationSec;
  let phaseMain = (p.frameTick * 0.41) % (2 * Math.PI);
  let phaseAdj = (p.frameTick * 0.17) % (2 * Math.PI);

  const evalMsg = (f0: number, tAbs: number): number => {
    if (p.waveformKind === 'sinusoid') {
      return Math.cos(2 * Math.PI * f0 * tAbs);
    }
    if (p.waveformKind === 'sum_of_tones') {
      return (
        0.65 * Math.cos(2 * Math.PI * f0 * tAbs) +
        0.35 * Math.cos(2 * Math.PI * (f0 * 2.25) * tAbs + 0.4)
      );
    }
    // Speech-like syllabic multi-harmonic envelope
    const syllabic = 0.58 + 0.42 * Math.sin(2 * Math.PI * 3.5 * tAbs);
    return (
      syllabic *
      (0.55 * Math.cos(2 * Math.PI * f0 * tAbs) +
        0.3 * Math.cos(2 * Math.PI * (f0 * 2.1) * tAbs) +
        0.15 * Math.cos(2 * Math.PI * (f0 * 3.4) * tAbs))
    );
  };

  const driftOffset = p.driftHz + (p.scenarioId === 'freq_drift' ? 1800 * Math.sin(p.frameTick * 0.12) : 0);
  const delaySamples = Math.max(2, Math.round(p.sampleRateHz * 0.000008)); // ~8 us multipath echo
  const histI = new Float32Array(n);
  const histQ = new Float32Array(n);

  for (let k = 0; k < n; k++) {
    const tAbs = tStart + k / p.sampleRateHz;
    let sI = 0;
    let sQ = 0;

    if (p.scenarioId !== 'noise_only') {
      if (effectiveScheme === 'SPECTRUM_ONLY') {
        // Multi-carrier OFDM-style downlink spectral block + neighbor ARFCN
        let cI = 0;
        let cQ = 0;
        for (let sc = -10; sc <= 10; sc++) {
          const fSc = driftOffset + sc * (p.sampleRateHz * 0.015);
          const ph = 2 * Math.PI * fSc * tAbs + sc * 1.9 + 0.25 * Math.sin(tAbs * 80 + sc);
          cI += Math.cos(ph) * 0.16;
          cQ += Math.sin(ph) * 0.16;
        }
        sI += ampMain * cI;
        sQ += ampMain * cQ;
        if (intAmp > 0.01) {
          for (let sc = -6; sc <= 6; sc++) {
            const fSc = p.interferenceSpacingHz + sc * (p.sampleRateHz * 0.015);
            const ph = 2 * Math.PI * fSc * tAbs + sc * 2.3;
            sI += intAmp * Math.cos(ph) * 0.16;
            sQ += intAmp * Math.sin(ph) * 0.16;
          }
        }
      } else if (effectiveScheme === 'WBFM' || effectiveScheme === 'NFM') {
        const msgL = evalMsg(p.messageFreqHz, tAbs);
        const msgR =
          p.waveformKind === 'sinusoid'
            ? 0.45 * Math.cos(2 * Math.PI * (p.messageFreqHz * 1.5) * tAbs + 0.7)
            : 0.75 * evalMsg(p.messageFreqHz * 1.25, tAbs);

        let mpx = msgL;
        if (effectiveScheme === 'WBFM' && p.stereoPilotEnabled) {
          const lPlusR = 0.45 * (msgL + msgR);
          const lMinusR = 0.45 * (msgL - msgR);
          const pilot = 0.09 * Math.cos(2 * Math.PI * 19_000 * tAbs);
          const dsbScStereo = lMinusR * Math.cos(2 * Math.PI * 38_000 * tAbs);
          const rdsRegion = 0.04 * Math.cos(2 * Math.PI * 57_000 * tAbs + 0.4 * Math.sin(2 * Math.PI * 1187.5 * tAbs));
          mpx = 0.85 * lPlusR + pilot + 0.85 * dsbScStereo + rdsRegion;
        }
        const fInst = p.fmDevHz * mpx + driftOffset;
        phaseMain += (2 * Math.PI * fInst) / p.sampleRateHz;
        sI += ampMain * Math.cos(phaseMain);
        sQ += ampMain * Math.sin(phaseMain);

        if (intAmp > 0.01) {
          const adjMsg = Math.cos(2 * Math.PI * 330 * tAbs);
          const adjDev = effectiveScheme === 'WBFM' ? 45_000 : p.fmDevHz;
          phaseAdj += (2 * Math.PI * (adjDev * adjMsg + p.interferenceSpacingHz)) / p.sampleRateHz;
          sI += intAmp * Math.cos(phaseAdj);
          sQ += intAmp * Math.sin(phaseAdj);
        }
      } else {
        // AM (Airband or MW)
        const audio = evalMsg(p.messageFreqHz, tAbs);
        const env = Math.max(0, 1 + p.amDepth * audio);
        const phCarrier = 2 * Math.PI * driftOffset * tAbs;
        sI += ampMain * 0.58 * env * Math.cos(phCarrier);
        sQ += ampMain * 0.58 * env * Math.sin(phCarrier);

        if (intAmp > 0.01) {
          const adjEnv = 1 + 0.55 * Math.cos(2 * Math.PI * 520 * tAbs);
          const phAdj = 2 * Math.PI * p.interferenceSpacingHz * tAbs;
          sI += intAmp * 0.5 * adjEnv * Math.cos(phAdj);
          sQ += intAmp * 0.5 * adjEnv * Math.sin(phAdj);
        }
      }

      // Optional multipath delayed echo + Rayleigh/Rician slow fading
      histI[k] = sI;
      histQ[k] = sQ;
      if (p.multipathGain > 0.01 && k >= delaySamples) {
        const fade = 0.72 + 0.28 * Math.sin(2 * Math.PI * 1.8 * tAbs + 0.6);
        const echoPhase = 1.9;
        const eI = histI[k - delaySamples];
        const eQ = histQ[k - delaySamples];
        sI = sI * fade + p.multipathGain * (eI * Math.cos(echoPhase) - eQ * Math.sin(echoPhase));
        sQ = sQ * fade + p.multipathGain * (eI * Math.sin(echoPhase) + eQ * Math.cos(echoPhase));
      }

      // Optional two-tone front-end IMD3 nonlinearity: z_nl = z + k3 * |z|^2 * z
      if (p.imdDrive > 0.01) {
        const magSq = sI * sI + sQ * sQ;
        const k3 = -0.35 * p.imdDrive;
        sI += k3 * magSq * sI;
        sQ += k3 * magSq * sQ;
      }
    }

    // Add AWGN and subtle realistic ADC DC offset (+1.5 LSB)
    const iVal = sI + sigmaPerAxis * gauss() + 0.012;
    const qVal = sQ + sigmaPerAxis * gauss() - 0.008;

    // Quantize to `bits`-bit ADC resolution mapped back onto [0, 255] uint8 scale
    const normI = Math.max(-1, Math.min(1, iVal));
    const normQ = Math.max(-1, Math.min(1, qVal));
    if (Math.abs(iVal) >= 1.0) clippedSamples++;
    if (Math.abs(qVal) >= 1.0) clippedSamples++;

    const qStepI = Math.round(((normI + 1) * 0.5) * (quantLevels - 1)) / (quantLevels - 1);
    const qStepQ = Math.round(((normQ + 1) * 0.5) * (quantLevels - 1)) / (quantLevels - 1);
    outBytes[k * 2] = Math.max(0, Math.min(255, Math.round(qStepI * 255)));
    outBytes[k * 2 + 1] = Math.max(0, Math.min(255, Math.round(qStepQ * 255)));
  }

  return {
    iqUint8: outBytes,
    effectiveScheme,
    theoreticalSqnrDb,
    clippingPct: (clippedSamples / (n * 2)) * 100,
  };
}

export interface RtlSdrParams {
  sourceMode: SdrSourceMode;
  centerFreqHz: number;
  tuningOffsetHz: number;
  sampleRateHz: number;
  gainDb: number;
  scheme: 'WBFM' | 'NFM' | 'AM';
  amDemodMethod?: AmDemodMethod;
  amSyncCarrierErrorHz?: number;
  deemphasisProfile?: DeemphasisProfile;
  stereoDecodeMode?: 'stereo' | 'mono';
  pilotPhaseErrorDeg?: number;
  squelchSnrDb?: number;
  audioGain?: number;
  nfmDeviationHz?: number;
  fftLength?: FftLengthOption;
  fftWindow?: FftWindowType;
  calibrationOffsetDb?: number | null;
  liveIqInterleaved?: Uint8Array | null;
  syntheticParams?: Omit<SyntheticRfGenParams, 'frameTick' | 'numComplexSamples'>;
  frameTick?: number;
}

export interface RtlSdrResult {
  sourceMode: SdrSourceMode;
  hasLiveData: boolean;
  effectiveScheme: SdrModScheme;
  cellularLocked: boolean;
  directSamplingRequired: boolean;
  tuningOffsetOutOfRange: boolean;
  centerFreqHz: number;
  tunedFreqHz: number;
  sampleRateHz: number;
  decimationFactor: number;
  decimatedRateHz: number;
  deemphasisApplied: DeemphasisProfile;
  // ADC quality telemetry
  adcDcOffsetI: number;
  adcDcOffsetQ: number;
  iqGainImbalancePct: number;
  clippingPct: number;
  adcClippingWarning: boolean;
  // Spectra
  rfOffsetHz: Float32Array;
  rfMagDbFS: Float32Array;
  rfPsdDbFsPerHz: Float32Array;
  ddcMagDbFS: Float32Array;
  windowMetrics: WindowMetrics;
  // Channel FIR filter
  firDesign: FirFilterDesign;
  // Complex baseband I/Q (post-FIR decimated)
  iSamples: Float32Array;
  qSamples: Float32Array;
  // Demodulator & MPX & Audio stages
  mpxFreqHz: Float32Array;
  mpxMagDbFS: Float32Array;
  demodBeforeFilterSamples: Float32Array;
  audioAfterFilterSamples: Float32Array;
  audioLeftSamples: Float32Array;
  audioRightSamples: Float32Array;
  // Audio spectra (before vs after de-emphasis/filter)
  audioBeforeSpecFreqHz: Float32Array;
  audioBeforeSpecDbFS: Float32Array;
  audioAfterSpecFreqHz: Float32Array;
  audioAfterSpecDbFS: Float32Array;
  // Measurements & theoretical comparison
  noiseFloorDbFS: number;
  peakCarrierDbFS: number;
  estimatedSnrDb: number;
  occupiedBwHz: number;
  carsonBwHz: number;
  peakDeviationHz: number;
  theoreticalDeviationHz: number;
  fmModIndex: number;
  amModDepth: number;
  pilotDetected: boolean;
  pilotLevelDbFS: number;
  pilotFreqHz: number;
  stereoChannelGainFactor: number;
  squelchOpen: boolean;
  calibrationOffsetDb: number | null;
  // Complete 9-stage receiver chain
  stages: SdrStageEntry[];
}

function makeStageSpectrum(samples: Float32Array, sampleRateHz: number, windowType: FftWindowType) {
  const { freqHz, magDbFS } = computeRealOneSidedDbFS(samples, sampleRateHz, windowType);
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) sumSq += samples[i] * samples[i];
  const rmsNormFS = Math.sqrt(sumSq / Math.max(1, samples.length));
  let peakDb = -100;
  for (let i = 0; i < magDbFS.length; i++) {
    if (magDbFS[i] > peakDb) peakDb = magDbFS[i];
  }
  return { freqHz, magDbFS, rmsNormFS, peakDbFS: peakDb };
}

/**
 * Full 9-Stage RTL-SDR Receiver DSP Pipeline:
 * 1. Antenna & RF Environment -> 2. RF Front End & Tuner -> 3. ADC & Complex I/Q Sampling ->
 * 4. Digital Downconversion (DDC) -> 5. FIR Anti-Aliasing Filter & Decimation ->
 * 6. Demodulation (FM / NFM / AM) -> 7. FM Multiplex & Stereo Decoding ->
 * 8. Audio Filtering & De-emphasis -> 9. Audio Output.
 */
export function evaluateRtlSdrChain(params: RtlSdrParams): RtlSdrResult {
  const {
    sourceMode,
    centerFreqHz,
    tuningOffsetHz,
    sampleRateHz,
    gainDb,
    scheme,
    amDemodMethod = 'envelope',
    amSyncCarrierErrorHz = 0,
    deemphasisProfile = '75us',
    stereoDecodeMode = 'stereo',
    pilotPhaseErrorDeg = 0,
    squelchSnrDb = 2,
    audioGain = 1.0,
    nfmDeviationHz = 5_000,
    fftLength = 4096,
    fftWindow = 'hann',
    calibrationOffsetDb = null,
    liveIqInterleaved = null,
    syntheticParams,
    frameTick = 0,
  } = params;

  const tunedFreqHz = centerFreqHz + tuningOffsetHz;
  const cellularLocked = isCellularBandHz(centerFreqHz) || isCellularBandHz(tunedFreqHz);
  const directSamplingRequired = centerFreqHz < 24_000_000;
  const tuningOffsetOutOfRange = Math.abs(tuningOffsetHz) > sampleRateHz * 0.48;

  const numRaw = Math.max(4096, fftLength);
  let activeIqBytes: Uint8Array | null = null;
  let hasLiveData = false;
  let effectiveScheme: SdrModScheme = cellularLocked ? 'SPECTRUM_ONLY' : scheme;
  let theoreticalDevHz =
    scheme === 'WBFM' ? 75_000 : scheme === 'NFM' ? nfmDeviationHz : 0;

  if (sourceMode === 'live') {
    if (liveIqInterleaved && liveIqInterleaved.length >= 2048) {
      hasLiveData = true;
      activeIqBytes = liveIqInterleaved;
    }
  } else {
    const synthCfg: SyntheticRfGenParams = {
      scenarioId: syntheticParams?.scenarioId ?? 'fm_stereo',
      centerFreqHz,
      sampleRateHz,
      gainDb,
      schemeOverride: cellularLocked ? undefined : scheme,
      carrierAmplitude: syntheticParams?.carrierAmplitude ?? 0.65,
      messageFreqHz: syntheticParams?.messageFreqHz ?? 440,
      waveformKind: syntheticParams?.waveformKind ?? 'sum_of_tones',
      fmDevHz:
        syntheticParams?.fmDevHz ??
        (scheme === 'NFM' ? nfmDeviationHz : 75_000),
      amDepth: syntheticParams?.amDepth ?? 0.7,
      stereoPilotEnabled: syntheticParams?.stereoPilotEnabled ?? (scheme === 'WBFM'),
      snrDb: syntheticParams?.snrDb ?? 30,
      interferenceDb: syntheticParams?.interferenceDb ?? -18,
      interferenceSpacingHz: syntheticParams?.interferenceSpacingHz ?? 300_000,
      driftHz: syntheticParams?.driftHz ?? 0,
      multipathGain: syntheticParams?.multipathGain ?? 0,
      imdDrive: syntheticParams?.imdDrive ?? 0,
      adcBitDepth: syntheticParams?.adcBitDepth ?? 8,
      antennaFactor: syntheticParams?.antennaFactor ?? 1.0,
      frameTick,
      numComplexSamples: numRaw,
    };
    const synthOut = buildSyntheticRfIq(synthCfg);
    activeIqBytes = synthOut.iqUint8;
    effectiveScheme = cellularLocked ? 'SPECTRUM_ONLY' : synthOut.effectiveScheme;
    theoreticalDevHz =
      effectiveScheme === 'WBFM'
        ? synthCfg.fmDevHz
        : effectiveScheme === 'NFM'
        ? synthCfg.fmDevHz
        : 0;
  }

  // Stage 3: 8-bit unsigned [0..255] -> normalized [-1, +1] full-scale I/Q + DC/imbalance telemetry
  const availPairs = activeIqBytes ? Math.min(numRaw, Math.floor(activeIqBytes.length / 2)) : 0;
  const rawLen = Math.max(1024, availPairs > 0 ? availPairs : numRaw);
  const rawI = new Float32Array(numRaw);
  const rawQ = new Float32Array(numRaw);

  let sumI = 0;
  let sumQ = 0;
  let clippedCount = 0;
  if (activeIqBytes && availPairs >= 256) {
    for (let k = 0; k < availPairs; k++) {
      const bi = activeIqBytes[k * 2];
      const bq = activeIqBytes[k * 2 + 1];
      if (bi === 0 || bi === 255) clippedCount++;
      if (bq === 0 || bq === 255) clippedCount++;
      sumI += (bi - 127.5) / 127.5;
      sumQ += (bq - 127.5) / 127.5;
    }
    const meanI = sumI / availPairs;
    const meanQ = sumQ / availPairs;
    for (let k = 0; k < availPairs; k++) {
      rawI[k] = (activeIqBytes[k * 2] - 127.5) / 127.5 - meanI;
      rawQ[k] = (activeIqBytes[k * 2 + 1] - 127.5) / 127.5 - meanQ;
    }
    sumI = meanI;
    sumQ = meanQ;
  }
  const clippingPct = availPairs > 0 ? (clippedCount / (availPairs * 2)) * 100 : 0;
  const adcClippingWarning = clippingPct > 0.5;

  let powI = 0;
  let powQ = 0;
  for (let k = 0; k < availPairs; k++) {
    powI += rawI[k] * rawI[k];
    powQ += rawQ[k] * rawQ[k];
  }
  const rmsI = Math.sqrt(powI / Math.max(1, availPairs));
  const rmsQ = Math.sqrt(powQ / Math.max(1, availPairs));
  const iqGainImbalancePct =
    rmsI + rmsQ > 1e-6 ? (Math.abs(rmsI - rmsQ) / ((rmsI + rmsQ) * 0.5)) * 100 : 0;

  // Compute pre-DDC RF spectrum
  const rfSpec = computeComplexWindowedSpectrum(rawI, rawQ, sampleRateHz, fftLength, fftWindow);

  // Stage 4: Digital Downconversion (DDC) complex NCO mixer: exp(-j 2π f_offset n / Fs)
  const ddcI = new Float32Array(numRaw);
  const ddcQ = new Float32Array(numRaw);
  const dPhiNco = (-2 * Math.PI * tuningOffsetHz) / sampleRateHz;
  for (let k = 0; k < numRaw; k++) {
    const ph = dPhiNco * k;
    const c = Math.cos(ph);
    const s = Math.sin(ph);
    ddcI[k] = rawI[k] * c - rawQ[k] * s;
    ddcQ[k] = rawI[k] * s + rawQ[k] * c;
  }
  const ddcSpec = computeComplexWindowedSpectrum(ddcI, ddcQ, sampleRateHz, fftLength, fftWindow);

  // Stage 5: FIR Anti-Aliasing Channel Filter BEFORE integer decimation
  // Keep WBFM decimated rate >= 240 kSPS so 0-57 kHz MPX (19 kHz pilot + 38 kHz DSB-SC) sits cleanly inside Nyquist!
  const decimationFactor =
    effectiveScheme === 'WBFM'
      ? Math.max(1, Math.min(8, Math.floor(sampleRateHz / 250_000)))
      : effectiveScheme === 'NFM' || effectiveScheme === 'AM'
      ? Math.max(2, Math.min(32, Math.floor(sampleRateHz / 48_000)))
      : Math.max(1, Math.min(8, Math.floor(sampleRateHz / 256_000)));
  const decimatedRateHz = sampleRateHz / decimationFactor;

  const firCutoffHz =
    effectiveScheme === 'WBFM'
      ? Math.min(110_000, decimatedRateHz * 0.42)
      : effectiveScheme === 'NFM'
      ? Math.min(12_500, decimatedRateHz * 0.35)
      : effectiveScheme === 'AM'
      ? Math.min(8_000, decimatedRateHz * 0.32)
      : Math.min(115_000, decimatedRateHz * 0.42);

  const firDesign = designWindowedSincLowpass(sampleRateHz, firCutoffHz, 49);
  const { outI: iSamples, outQ: qSamples } = applyComplexFirAndDecimate(
    ddcI,
    ddcQ,
    firDesign.taps,
    decimationFactor,
  );
  const decN = iSamples.length;

  // Estimate RF noise floor, peak carrier, SNR & occupied RF bandwidth around tuningOffsetHz
  const passHalfHz =
    effectiveScheme === 'WBFM'
      ? 125_000
      : effectiveScheme === 'NFM'
      ? 16_000
      : effectiveScheme === 'AM'
      ? 12_000
      : 450_000;

  let sigPower = 0;
  let peakCarrierDbFS = -110;
  const oobPowers: number[] = [];
  for (let k = 0; k < rfSpec.offsetHz.length; k++) {
    const p = rfSpec.linearMagFS[k] * rfSpec.linearMagFS[k];
    const dist = Math.abs(rfSpec.offsetHz[k] - tuningOffsetHz);
    if (dist <= passHalfHz) {
      sigPower += p;
      if (rfSpec.magDbFS[k] > peakCarrierDbFS) peakCarrierDbFS = rfSpec.magDbFS[k];
    } else if (Math.abs(rfSpec.offsetHz[k]) < sampleRateHz * 0.44) {
      oobPowers.push(p);
    }
  }
  oobPowers.sort((a, b) => a - b);
  const medianBinPow = oobPowers.length > 0 ? oobPowers[Math.floor(oobPowers.length * 0.45)] : 1e-12;
  const avgNoiseBinPow = Math.max(1e-12, medianBinPow / 0.693147);
  const dfRf = sampleRateHz / rfSpec.offsetHz.length;
  const passBins = Math.max(1, Math.round((2 * passHalfHz) / dfRf));
  const noiseInPass = avgNoiseBinPow * passBins;
  const netSigPow = Math.max(0, sigPower - noiseInPass);
  const noiseFloorDbFS = 10 * Math.log10(Math.max(1e-12, avgNoiseBinPow));
  const estimatedSnrDb =
    netSigPow <= noiseInPass * 0.15
      ? 0
      : Math.min(65, Math.max(0, 10 * Math.log10(netSigPow / Math.max(1e-12, noiseInPass))));

  // 98% power occupied RF bandwidth inside passband
  let occupiedBwHz = 0;
  if (netSigPow > noiseInPass * 0.2) {
    const centerBin = Math.round(((tuningOffsetHz / sampleRateHz) + 0.5) * rfSpec.offsetHz.length);
    const maxStep = Math.min(rfSpec.offsetHz.length >> 2, Math.round((passHalfHz / sampleRateHz) * rfSpec.offsetHz.length));
    let cum = 0;
    const target = sigPower * 0.96;
    for (let s = 0; s <= maxStep; s++) {
      if (s === 0) {
        if (centerBin >= 0 && centerBin < rfSpec.linearMagFS.length) {
          cum += rfSpec.linearMagFS[centerBin] ** 2;
        }
      } else {
        if (centerBin - s >= 0) cum += rfSpec.linearMagFS[centerBin - s] ** 2;
        if (centerBin + s < rfSpec.linearMagFS.length) cum += rfSpec.linearMagFS[centerBin + s] ** 2;
      }
      if (cum >= target) {
        occupiedBwHz = Math.max(dfRf * 2, 2 * s * dfRf);
        break;
      }
    }
  }

  // Squelch state check
  const squelchOpen =
    effectiveScheme !== 'SPECTRUM_ONLY' &&
    availPairs > 0 &&
    estimatedSnrDb >= squelchSnrDb;

  // Stage 6 & 7: Demodulation & FM Stereo Multiplex
  const demodBeforeFilterSamples = new Float32Array(decN);
  const audioAfterFilterSamples = new Float32Array(decN);
  const audioLeftSamples = new Float32Array(decN);
  const audioRightSamples = new Float32Array(decN);
  const instFreqHz = new Float32Array(decN);

  let measuredPeakDevHz = 0;
  let measuredAmDepth = 0;

  if (effectiveScheme === 'SPECTRUM_ONLY' || availPairs === 0) {
    demodBeforeFilterSamples.fill(0);
    audioAfterFilterSamples.fill(0);
    audioLeftSamples.fill(0);
    audioRightSamples.fill(0);
  } else if (effectiveScheme === 'WBFM' || effectiveScheme === 'NFM') {
    const normScaleHz = effectiveScheme === 'WBFM' ? 75_000 : Math.max(2_500, nfmDeviationHz);
    for (let d = 1; d < decN; d++) {
      const re = iSamples[d] * iSamples[d - 1] + qSamples[d] * qSamples[d - 1];
      const im = qSamples[d] * iSamples[d - 1] - iSamples[d] * qSamples[d - 1];
      const dPhi = Math.atan2(im, re);
      const fInst = (dPhi * decimatedRateHz) / (2 * Math.PI);
      instFreqHz[d] = fInst;
    }
    instFreqHz[0] = instFreqHz[1] ?? 0;

    // Remove average frequency offset (carrier drift / mistuning DC) from AC deviation waveform
    const startTrim = Math.min(20, decN >> 3);
    const endTrim = Math.max(startTrim + 16, decN - Math.min(20, decN >> 3));
    let meanF = 0;
    for (let d = startTrim; d < endTrim; d++) meanF += instFreqHz[d];
    meanF /= Math.max(1, endTrim - startTrim);

    let maxDev = 0;
    for (let d = 0; d < decN; d++) {
      const acHz = instFreqHz[d] - meanF;
      demodBeforeFilterSamples[d] = Math.max(-1.4, Math.min(1.4, acHz / normScaleHz));
      if (d >= startTrim && d < endTrim) {
        const a = Math.abs(acHz);
        if (a > maxDev) maxDev = a;
      }
    }
    measuredPeakDevHz = netSigPow > noiseInPass * 0.25 ? Math.min(140_000, maxDev) : 0;
  } else {
    // AM: envelope or synchronous detector
    const rawDemod = new Float32Array(decN);
    if (amDemodMethod === 'synchronous') {
      // Coherent real part after optional user-injected carrier frequency error
      for (let d = 0; d < decN; d++) {
        const t = d / decimatedRateHz;
        const ph = -2 * Math.PI * amSyncCarrierErrorHz * t;
        rawDemod[d] = iSamples[d] * Math.cos(ph) - qSamples[d] * Math.sin(ph);
      }
    } else {
      for (let d = 0; d < decN; d++) {
        rawDemod[d] = Math.hypot(iSamples[d], qSamples[d]);
      }
    }

    const startTrim = Math.min(20, decN >> 3);
    const endTrim = Math.max(startTrim + 16, decN - Math.min(20, decN >> 3));
    let meanEnv = 0;
    let envMax = -Infinity;
    let envMin = Infinity;
    for (let d = startTrim; d < endTrim; d++) {
      meanEnv += rawDemod[d];
      if (rawDemod[d] > envMax) envMax = rawDemod[d];
      if (rawDemod[d] < envMin) envMin = rawDemod[d];
    }
    meanEnv /= Math.max(1, endTrim - startTrim);

    const norm = Math.max(1e-3, Math.abs(meanEnv));
    for (let d = 0; d < decN; d++) {
      demodBeforeFilterSamples[d] = Math.max(-1.4, Math.min(1.4, (rawDemod[d] - meanEnv) / norm));
    }
    if (amDemodMethod === 'envelope' && netSigPow > noiseInPass * 0.25) {
      let smoothMax = -Infinity;
      let smoothMin = Infinity;
      for (let d = startTrim + 3; d < endTrim - 3; d++) {
        let acc = 0;
        for (let k = -3; k <= 3; k++) acc += rawDemod[d + k];
        const avg = acc / 7;
        if (avg > smoothMax) smoothMax = avg;
        if (avg < smoothMin) smoothMin = avg;
      }
      if (smoothMax + smoothMin > 1e-4) {
        measuredAmDepth = Math.min(1.5, Math.max(0, (smoothMax - smoothMin) / (smoothMax + smoothMin)));
      }
    }
  }

  // Genuine MPX spectrum at real decimatedRateHz (NO rate warping!)
  const mpxSpec = computeRealOneSidedDbFS(demodBeforeFilterSamples, decimatedRateHz, fftWindow);

  // Detect 19 kHz FM Stereo Pilot genuinely in decimated MPX spectrum
  let pilotPeakDb = -100;
  let pilotNoiseDb = -100;
  let pilotFreqHz = 19_000;
  if (effectiveScheme === 'WBFM' && decimatedRateHz >= 100_000) {
    for (let b = 0; b < mpxSpec.freqHz.length; b++) {
      const f = mpxSpec.freqHz[b];
      if (Math.abs(f - 19_000) <= 1800) {
        if (mpxSpec.magDbFS[b] > pilotPeakDb) {
          pilotPeakDb = mpxSpec.magDbFS[b];
          pilotFreqHz = f;
        }
      } else if (f >= 15_500 && f <= 23_000) {
        pilotNoiseDb = Math.max(pilotNoiseDb, mpxSpec.magDbFS[b]);
      }
    }
  }
  const pilotDetected =
    effectiveScheme === 'WBFM' &&
    decimatedRateHz >= 100_000 &&
    netSigPow > noiseInPass * 0.2 &&
    pilotPeakDb > -52 &&
    pilotPeakDb > pilotNoiseDb + 4;

  // Stage 7 & 8: Stereo L-R decode + Audio LPF + De-emphasis (FM ONLY — never AM!)
  const deemphEffective: DeemphasisProfile =
    effectiveScheme === 'AM' ? 'off' : deemphasisProfile;

  const tauSec =
    deemphEffective === '50us' ? 50e-6 : deemphEffective === '75us' ? 75e-6 : 0;
  const fcDeemph = tauSec > 0 ? 1 / (2 * Math.PI * tauSec) : 15_000;
  const audioCutoff = Math.min(
    effectiveScheme === 'AM' ? 4_500 : effectiveScheme === 'NFM' ? 3_500 : 15_000,
    deemphEffective === 'off' ? 15_000 : fcDeemph,
  );
  const audioAlpha = 1 - Math.exp((-2 * Math.PI * audioCutoff) / Math.max(1, decimatedRateHz));

  const stereoGainCos = Math.cos((pilotPhaseErrorDeg * Math.PI) / 180);

  if (effectiveScheme !== 'SPECTRUM_ONLY' && availPairs > 0) {
    // Lowpass L+R channel (extract baseband <= 15 kHz) and optional 38 kHz L-R coherent decode
    let lprLp = 0;
    let lmrLp = 0;
    const lrSubAlpha = 1 - Math.exp((-2 * Math.PI * 14_500) / Math.max(1, decimatedRateHz));
    const phaseErrRad = (pilotPhaseErrorDeg * Math.PI) / 180;

    for (let d = 0; d < decN; d++) {
      const mpxVal = demodBeforeFilterSamples[d];
      lprLp = lprLp + lrSubAlpha * (mpxVal - lprLp);

      if (effectiveScheme === 'WBFM' && pilotDetected && stereoDecodeMode === 'stereo') {
        const t = d / decimatedRateHz;
        const mixedLr = 2 * mpxVal * Math.cos(2 * Math.PI * 38_000 * t + phaseErrRad);
        lmrLp = lmrLp + lrSubAlpha * (mixedLr - lmrLp);
      } else {
        lmrLp = 0;
      }

      const targetMono = lprLp;
      const targetLeft = 0.5 * (lprLp + lmrLp);
      const targetRight = 0.5 * (lprLp - lmrLp);

      const prevL = d > 0 ? audioLeftSamples[d - 1] : targetLeft;
      const prevR = d > 0 ? audioRightSamples[d - 1] : targetRight;
      const prevM = d > 0 ? audioAfterFilterSamples[d - 1] : targetMono;

      const squelchMul = squelchOpen ? audioGain : 0;
      audioAfterFilterSamples[d] = Math.max(
        -1.2,
        Math.min(1.2, (prevM + audioAlpha * (targetMono - prevM)) * squelchMul),
      );
      audioLeftSamples[d] = Math.max(
        -1.2,
        Math.min(1.2, (prevL + audioAlpha * (targetLeft - prevL)) * squelchMul),
      );
      audioRightSamples[d] = Math.max(
        -1.2,
        Math.min(1.2, (prevR + audioAlpha * (targetRight - prevR)) * squelchMul),
      );
    }
  }

  const beforeAudSpec = computeRealOneSidedDbFS(demodBeforeFilterSamples, decimatedRateHz, fftWindow);
  const afterAudSpec = computeRealOneSidedDbFS(audioAfterFilterSamples, decimatedRateHz, fftWindow);

  // Carson / Theoretical Bandwidth expectation
  const maxModFreqHz =
    effectiveScheme === 'WBFM'
      ? pilotDetected
        ? 53_000
        : 15_000
      : effectiveScheme === 'NFM'
      ? 3_000
      : 5_000;
  const carsonBwHz =
    effectiveScheme === 'WBFM' || effectiveScheme === 'NFM'
      ? 2 * (theoreticalDevHz + maxModFreqHz)
      : effectiveScheme === 'AM'
      ? 2 * maxModFreqHz
      : 450_000;
  const fmModIndex =
    effectiveScheme === 'WBFM' || effectiveScheme === 'NFM'
      ? measuredPeakDevHz / Math.max(1, effectiveScheme === 'WBFM' ? 15_000 : 3_000)
      : 0;

  // Build 9 causal Receiver Stages (strictly NO Volts / NO Watts across 1-ohm!)
  const rawTimeSec = new Float32Array(rawLen);
  for (let k = 0; k < rawLen; k++) rawTimeSec[k] = k / sampleRateHz;
  const decTimeSec = new Float32Array(decN);
  for (let d = 0; d < decN; d++) decTimeSec[d] = d / decimatedRateHz;

  const s3Trace = rawI.subarray(0, rawLen);
  const s3Stat = makeStageSpectrum(s3Trace, sampleRateHz, fftWindow);

  const s4Trace = ddcI.subarray(0, rawLen);
  const s4Stat = makeStageSpectrum(s4Trace, sampleRateHz, fftWindow);

  const s5Stat = makeStageSpectrum(iSamples, decimatedRateHz, fftWindow);
  const s6Stat = makeStageSpectrum(demodBeforeFilterSamples, decimatedRateHz, fftWindow);
  const s7Trace = effectiveScheme === 'WBFM' && stereoDecodeMode === 'stereo' ? audioLeftSamples : audioAfterFilterSamples;
  const s7Stat = makeStageSpectrum(s7Trace, decimatedRateHz, fftWindow);
  const s8Stat = makeStageSpectrum(audioAfterFilterSamples, decimatedRateHz, fftWindow);

  const calTag = calibrationOffsetDb !== null ? 'Calibrated dBm' : 'dBFS (uncalibrated)';

  const stages: SdrStageEntry[] = [
    {
      id: 'sdr-stage-1-antenna',
      stageNumber: 1,
      label: '1. Antenna & RF Environment',
      subtitle: `${(centerFreqHz / 1e6).toFixed(3)} MHz · λ = ${(SPEED_OF_LIGHT_MPS / Math.max(1, centerFreqHz)).toFixed(2)} m`,
      timeAxisSec: rawTimeSec,
      timeSamples: s3Trace,
      timeUnit: 'norm FS',
      freqHz: rfSpec.offsetHz,
      magDbFS: rfSpec.magDbFS,
      specUnit: calTag,
      inputRateHz: sampleRateHz,
      outputRateHz: sampleRateHz,
      rmsNormFS: s3Stat.rmsNormFS,
      peakDbFS: peakCarrierDbFS,
      role: 'carrier',
      formulaTex: '\\lambda = \\frac{c}{f}, \\quad L_{\\text{dipole}} = k\\frac{\\lambda}{2}',
      explanation:
        'Physical antenna couples incident RF waves into 50 Ω coax. Software cannot measure antenna pattern or VSWR without external hardware calibration.',
      keyInsight: directSamplingRequired
        ? 'Frequency < 24 MHz requires direct sampling or upconverter on physical RTL-SDR.'
        : 'Center frequency lies inside standard R820T2 VHF/UHF tuner range (24–1766 MHz).',
    },
    {
      id: 'sdr-stage-2-tuner',
      stageNumber: 2,
      label: '2. RF Front End & Tuner',
      subtitle: `Gain ${gainDb.toFixed(1)} dB · Peak ${peakCarrierDbFS.toFixed(1)} dBFS`,
      timeAxisSec: rawTimeSec,
      timeSamples: s3Trace,
      timeUnit: 'norm FS',
      freqHz: rfSpec.offsetHz,
      magDbFS: rfSpec.magDbFS,
      specUnit: calTag,
      inputRateHz: sampleRateHz,
      outputRateHz: sampleRateHz,
      rmsNormFS: s3Stat.rmsNormFS,
      peakDbFS: peakCarrierDbFS,
      role: 'modulated',
      formulaTex: 'f_{\\text{IF}} = |f_{\\text{RF}} - f_{\\text{LO}}| \\;\\; (3.57\\text{ MHz in R820T2})',
      explanation:
        'Tuner RF preselection filter, LNA, LO synthesizer, mixer, and IF filter select an instantaneous span equal to Fs around Center Frequency.',
      keyInsight: adcClippingWarning
        ? `ADC OVERLOAD WARNING: ${clippingPct.toFixed(2)}% clipped samples — reduce RF gain!`
        : 'Excessive RF gain saturates the 8-bit ADC and creates intermodulation spurs.',
    },
    {
      id: 'sdr-stage-3-adc',
      stageNumber: 3,
      label: '3. ADC & Complex I/Q Sampling',
      subtitle: `${(sampleRateHz / 1e6).toFixed(3)} MSPS · 8-bit [0..255]`,
      timeAxisSec: rawTimeSec,
      timeSamples: s3Trace,
      timeUnit: 'norm FS',
      freqHz: s3Stat.freqHz,
      magDbFS: s3Stat.magDbFS,
      specUnit: 'dBFS',
      inputRateHz: sampleRateHz,
      outputRateHz: sampleRateHz,
      rmsNormFS: s3Stat.rmsNormFS,
      peakDbFS: s3Stat.peakDbFS,
      role: 'modulated',
      formulaTex: 'I[n] = \\frac{I_{\\text{raw}}[n] - 127.5}{127.5}, \\quad Q[n] = \\frac{Q_{\\text{raw}}[n] - 127.5}{127.5}',
      explanation:
        'Dual ADCs output interleaved unsigned 8-bit integers [0..255], mapped onto normalized full-scale [-1, +1] (not physical Volts without calibration).',
      keyInsight: `DC offset: (${adcFormatNum(sumI)}, ${adcFormatNum(sumQ)}) FS · I/Q gain imbalance: ${iqGainImbalancePct.toFixed(1)}% · Clipped: ${clippingPct.toFixed(2)}%.`,
    },
    {
      id: 'sdr-stage-4-ddc',
      stageNumber: 4,
      label: '4. Digital Downconversion (DDC)',
      subtitle: `NCO ${(tuningOffsetHz / 1e3).toFixed(1)} kHz -> 0 Hz`,
      timeAxisSec: rawTimeSec,
      timeSamples: s4Trace,
      timeUnit: 'norm FS',
      freqHz: ddcSpec.offsetHz,
      magDbFS: ddcSpec.magDbFS,
      specUnit: 'dBFS',
      inputRateHz: sampleRateHz,
      outputRateHz: sampleRateHz,
      rmsNormFS: s4Stat.rmsNormFS,
      peakDbFS: s4Stat.peakDbFS,
      role: 'theory',
      formulaTex: 'z_{\\text{DDC}}[n] = z[n]\\,e^{-j2\\pi f_{\\text{off}} n / f_s}',
      explanation:
        'Complex NCO rotates the target offset f_off down to 0 Hz inside the digital capture span without changing the RF tuner PLL.',
      keyInsight: tuningOffsetOutOfRange
        ? 'Digital offset exceeds ±Fs/2 capture span — retune Center Frequency!'
        : `Tuned RF frequency = ${(tunedFreqHz / 1e6).toFixed(4)} MHz.`,
    },
    {
      id: 'sdr-stage-5-fir',
      stageNumber: 5,
      label: '5. Channel Filter & Decimation',
      subtitle: `FIR ${firDesign.taps.length}-tap @ ${(firDesign.cutoffHz / 1e3).toFixed(1)} kHz · ÷${decimationFactor}`,
      timeAxisSec: decTimeSec,
      timeSamples: iSamples,
      timeUnit: 'norm FS',
      freqHz: s5Stat.freqHz,
      magDbFS: s5Stat.magDbFS,
      specUnit: 'dBFS',
      inputRateHz: sampleRateHz,
      outputRateHz: decimatedRateHz,
      rmsNormFS: s5Stat.rmsNormFS,
      peakDbFS: s5Stat.peakDbFS,
      role: 'message',
      formulaTex: `f_{s,\\text{dec}} = \\frac{f_s}{D} = \\frac{${(sampleRateHz / 1e6).toFixed(3)}\\text{ MSPS}}{${decimationFactor}} = ${(decimatedRateHz / 1e3).toFixed(1)}\\text{ kSPS}`,
      explanation:
        'Windowed-sinc linear-phase FIR low-pass filter suppresses adjacent channels and out-of-band noise BEFORE integer decimation prevents aliasing.',
      keyInsight: `Group delay = ${firDesign.groupDelaySamples.toFixed(0)} samples (${firDesign.groupDelayMs.toFixed(3)} ms); transition Δf ≈ ${(firDesign.transitionWidthHz / 1e3).toFixed(1)} kHz.`,
    },
    {
      id: 'sdr-stage-6-demod',
      stageNumber: 6,
      label:
        effectiveScheme === 'SPECTRUM_ONLY'
          ? '6. Demodulation (Locked)'
          : effectiveScheme === 'AM'
          ? `6. AM ${amDemodMethod === 'synchronous' ? 'Synchronous' : 'Envelope'} Demod`
          : `6. ${effectiveScheme} Arctan Discriminator`,
      subtitle:
        effectiveScheme === 'SPECTRUM_ONLY'
          ? 'Cellular Policy Lock'
          : effectiveScheme === 'AM'
          ? `Depth μ ≈ ${(measuredAmDepth * 100).toFixed(0)}%`
          : `Peak Δf ≈ ${(measuredPeakDevHz / 1e3).toFixed(1)} kHz`,
      timeAxisSec: decTimeSec,
      timeSamples: demodBeforeFilterSamples,
      timeUnit: effectiveScheme === 'AM' ? 'norm env' : 'norm Δf',
      freqHz: s6Stat.freqHz,
      magDbFS: s6Stat.magDbFS,
      specUnit: 'dBFS',
      inputRateHz: decimatedRateHz,
      outputRateHz: decimatedRateHz,
      rmsNormFS: s6Stat.rmsNormFS,
      peakDbFS: s6Stat.peakDbFS,
      role: effectiveScheme === 'SPECTRUM_ONLY' ? 'noise' : 'recovered',
      formulaTex:
        effectiveScheme === 'AM'
          ? amDemodMethod === 'synchronous'
            ? '\\hat{m}[n] = \\operatorname{Re}\\!\\left\\{z_{\\text{dec}}[n] e^{-j2\\pi f_{\\text{err}}n/f_s}\\right\\}'
            : '\\hat{a}[n] = \\sqrt{I[n]^2 + Q[n]^2}'
          : effectiveScheme === 'SPECTRUM_ONLY'
          ? '\\text{Cellular receive-only policy: zero baseband output}'
          : 'f_{\\text{inst}}[n] = \\frac{f_{s,\\text{dec}}}{2\\pi}\\arg\\!\\left(z[n]z^*[n-1]\\right)',
      explanation:
        effectiveScheme === 'AM'
          ? 'AM recovers the modulating signal from carrier envelope magnitude (non-coherent) or in-phase projection (coherent).'
          : effectiveScheme === 'SPECTRUM_ONLY'
          ? 'Cellular bands remain strictly restricted to RF spectrum occupancy monitoring.'
          : 'FM polar discriminator extracts instantaneous frequency proportional to phase derivative Δφ[n].',
      keyInsight:
        effectiveScheme === 'WBFM'
          ? `Measured modulation index β ≈ ${fmModIndex.toFixed(2)}.`
          : effectiveScheme === 'AM' && amDemodMethod === 'synchronous' && amSyncCarrierErrorHz !== 0
          ? `Carrier frequency error ${amSyncCarrierErrorHz} Hz introduces beat fading cos(2π·Δf·t)!`
          : 'Ready for baseband multiplex / audio conditioning.',
    },
    {
      id: 'sdr-stage-7-mpx',
      stageNumber: 7,
      label: '7. FM Multiplex & Stereo Decode',
      subtitle:
        effectiveScheme === 'WBFM'
          ? pilotDetected
            ? `19 kHz Pilot Locked (${pilotPeakDb.toFixed(1)} dBFS)`
            : 'Mono / No 19 kHz Pilot'
          : 'Bypassed (Non-WBFM)',
      timeAxisSec: decTimeSec,
      timeSamples: s7Trace,
      timeUnit: 'norm audio',
      freqHz: mpxSpec.freqHz,
      magDbFS: mpxSpec.magDbFS,
      specUnit: 'dBFS',
      inputRateHz: decimatedRateHz,
      outputRateHz: decimatedRateHz,
      rmsNormFS: s7Stat.rmsNormFS,
      peakDbFS: s7Stat.peakDbFS,
      role: 'recovered',
      formulaTex: 'L = \\tfrac{1}{2}[(L+R) + (L-R)], \\quad R = \\tfrac{1}{2}[(L+R) - (L-R)]',
      explanation:
        'FM MPX stacks 0–15 kHz (L+R), 19 kHz stereo pilot, 23–53 kHz (38 kHz DSB-SC L−R), and 57 kHz RDS spectral energy (not decoded here).',
      keyInsight:
        effectiveScheme === 'WBFM'
          ? `38 kHz coherent phase error = ${pilotPhaseErrorDeg.toFixed(0)}° scales L−R amplitude by cos(φ) = ${stereoGainCos.toFixed(3)}.`
          : 'Multiplex stereo decoding applies strictly to wideband FM broadcast.',
    },
    {
      id: 'sdr-stage-8-deemph',
      stageNumber: 8,
      label: '8. Audio Filtering & De-emphasis',
      subtitle:
        deemphEffective === 'off'
          ? 'De-emphasis OFF (AM / Flat)'
          : `${deemphEffective} (${fcDeemph.toFixed(0)} Hz pole)`,
      timeAxisSec: decTimeSec,
      timeSamples: audioAfterFilterSamples,
      timeUnit: 'norm audio',
      freqHz: s8Stat.freqHz,
      magDbFS: s8Stat.magDbFS,
      specUnit: 'dBFS',
      inputRateHz: decimatedRateHz,
      outputRateHz: decimatedRateHz,
      rmsNormFS: s8Stat.rmsNormFS,
      peakDbFS: s8Stat.peakDbFS,
      role: 'message',
      formulaTex:
        deemphEffective === 'off'
          ? 'H_{\\text{audio}}(f) = \\text{LPF}(f) \\;\\; (\\text{no FM de-emphasis on AM})'
          : `H_{\\text{de}}(f) = \\frac{1}{1 + j 2\\pi f \\tau}, \\quad \\tau = ${deemphEffective === '50us' ? '50' : '75'}\\,\\mu\\text{s}`,
      explanation:
        'Suppresses parabolic high-frequency FM demodulation noise (+20 dB/dec) while restoring flat program frequency response and enforcing squelch.',
      keyInsight: squelchOpen
        ? `Squelch OPEN (SNR ${estimatedSnrDb.toFixed(1)} dB ≥ ${squelchSnrDb.toFixed(1)} dB).`
        : `Squelch MUTED (SNR ${estimatedSnrDb.toFixed(1)} dB < ${squelchSnrDb.toFixed(1)} dB).`,
    },
    {
      id: 'sdr-stage-9-output',
      stageNumber: 9,
      label: '9. Audio Output (Web Audio)',
      subtitle:
        effectiveScheme === 'SPECTRUM_ONLY'
          ? 'Locked (Zero Audio)'
          : stereoDecodeMode === 'stereo' && pilotDetected
          ? 'Stereo L/R -> Soundcard'
          : 'Mono -> Soundcard',
      timeAxisSec: decTimeSec,
      timeSamples: audioAfterFilterSamples,
      timeUnit: 'norm audio',
      freqHz: afterAudSpec.freqHz,
      magDbFS: afterAudSpec.magDbFS,
      specUnit: 'dBFS',
      inputRateHz: decimatedRateHz,
      outputRateHz: 48_000,
      rmsNormFS: s8Stat.rmsNormFS,
      peakDbFS: s8Stat.peakDbFS,
      role: 'recovered',
      formulaTex: 'y_{L/R}[n] \\xrightarrow{\\text{Resample } \\to\\, 48\\text{ kHz}} \\text{Web Audio Sink}',
      explanation:
        'Resamples conditioned baseband audio cleanly to the browser AudioContext sample rate with volume gain, clipping protection, and mono/stereo routing.',
      keyInsight:
        sourceMode === 'live'
          ? 'Plays strictly real demodulated live RTL-SDR I/Q audio — zero hidden synthetic audio.'
          : 'Plays demodulated synthetic I/Q audio generated by the active lab scenario.',
    },
  ];

  return {
    sourceMode,
    hasLiveData,
    effectiveScheme,
    cellularLocked,
    directSamplingRequired,
    tuningOffsetOutOfRange,
    centerFreqHz,
    tunedFreqHz,
    sampleRateHz,
    decimationFactor,
    decimatedRateHz,
    deemphasisApplied: deemphEffective,
    adcDcOffsetI: sumI,
    adcDcOffsetQ: sumQ,
    iqGainImbalancePct,
    clippingPct,
    adcClippingWarning,
    rfOffsetHz: rfSpec.offsetHz,
    rfMagDbFS: rfSpec.magDbFS,
    rfPsdDbFsPerHz: rfSpec.psdDbFsPerHz,
    ddcMagDbFS: ddcSpec.magDbFS,
    windowMetrics: rfSpec.windowMetrics,
    firDesign,
    iSamples,
    qSamples,
    mpxFreqHz: mpxSpec.freqHz,
    mpxMagDbFS: mpxSpec.magDbFS,
    demodBeforeFilterSamples,
    audioAfterFilterSamples,
    audioLeftSamples,
    audioRightSamples,
    audioBeforeSpecFreqHz: beforeAudSpec.freqHz,
    audioBeforeSpecDbFS: beforeAudSpec.magDbFS,
    audioAfterSpecFreqHz: afterAudSpec.freqHz,
    audioAfterSpecDbFS: afterAudSpec.magDbFS,
    noiseFloorDbFS,
    peakCarrierDbFS,
    estimatedSnrDb,
    occupiedBwHz,
    carsonBwHz,
    peakDeviationHz: measuredPeakDevHz,
    theoreticalDeviationHz: theoreticalDevHz,
    fmModIndex,
    amModDepth: measuredAmDepth,
    pilotDetected,
    pilotLevelDbFS: pilotPeakDb,
    pilotFreqHz,
    stereoChannelGainFactor: stereoGainCos,
    squelchOpen,
    calibrationOffsetDb,
    stages,
  };
}

function adcFormatNum(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(3)}`;
}

export interface StereoAudioChunk {
  left: Float32Array;
  right: Float32Array;
  clipped: boolean;
}

/**
 * Demodulate raw interleaved uint8 I/Q packets into stereo/mono 48 kHz Web Audio PCM.
 * Used identically for BOTH Live Hardware packets and Synthetic Lab IQ packets!
 * Strictly outputs all zeros when cellularLocked is true or scheme is SPECTRUM_ONLY.
 */
export function demodulateIqToStereoAudio(
  iqUint8: Uint8Array,
  sampleRateHz: number,
  tuningOffsetHz: number,
  scheme: SdrModScheme,
  cellularLocked: boolean,
  options?: {
    targetAudioRateHz?: number;
    deemphasisProfile?: DeemphasisProfile;
    stereoMode?: 'stereo' | 'mono';
    pilotPhaseErrorDeg?: number;
    nfmDeviationHz?: number;
    amDemodMethod?: AmDemodMethod;
    amSyncCarrierErrorHz?: number;
    audioGain?: number;
    squelchMuted?: boolean;
  },
): StereoAudioChunk {
  const targetAudioRateHz = options?.targetAudioRateHz ?? 48_000;
  const complexCount = Math.floor(iqUint8.length / 2);
  const expectedOut = Math.max(
    128,
    Math.round((Math.max(256, complexCount) / Math.max(1, sampleRateHz)) * targetAudioRateHz),
  );

  if (cellularLocked || scheme === 'SPECTRUM_ONLY' || complexCount < 64 || options?.squelchMuted) {
    return {
      left: new Float32Array(expectedOut),
      right: new Float32Array(expectedOut),
      clipped: false,
    };
  }

  let meanI = 0;
  let meanQ = 0;
  for (let k = 0; k < complexCount; k++) {
    meanI += iqUint8[k * 2];
    meanQ += iqUint8[k * 2 + 1];
  }
  meanI /= complexCount;
  meanQ /= complexCount;

  // DDC frequency shift
  const shiftedI = new Float32Array(complexCount);
  const shiftedQ = new Float32Array(complexCount);
  const dPhiNco = (-2 * Math.PI * tuningOffsetHz) / sampleRateHz;
  for (let k = 0; k < complexCount; k++) {
    const rI = (iqUint8[k * 2] - meanI) / 127.5;
    const rQ = (iqUint8[k * 2 + 1] - meanQ) / 127.5;
    const ang = dPhiNco * k;
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    shiftedI[k] = rI * c - rQ * s;
    shiftedQ[k] = rI * s + rQ * c;
  }

  const dec1 =
    scheme === 'WBFM'
      ? Math.max(1, Math.min(8, Math.floor(sampleRateHz / 250_000)))
      : Math.max(2, Math.min(32, Math.floor(sampleRateHz / 48_000)));
  const chanRate = sampleRateHz / dec1;
  const firCutoff =
    scheme === 'WBFM'
      ? Math.min(110_000, chanRate * 0.42)
      : scheme === 'NFM'
      ? Math.min(12_500, chanRate * 0.35)
      : Math.min(8_000, chanRate * 0.32);

  const fir = designWindowedSincLowpass(sampleRateHz, firCutoff, 33);
  const { outI: fI, outQ: fQ } = applyComplexFirAndDecimate(shiftedI, shiftedQ, fir.taps, dec1);
  const decN = fI.length;
  if (decN < 16) {
    return {
      left: new Float32Array(expectedOut),
      right: new Float32Array(expectedOut),
      clipped: false,
    };
  }

  const mpx = new Float32Array(decN);
  if (scheme === 'WBFM' || scheme === 'NFM') {
    const normScale = scheme === 'WBFM' ? 75_000 : Math.max(2_500, options?.nfmDeviationHz ?? 5_000);
    for (let d = 1; d < decN; d++) {
      const re = fI[d] * fI[d - 1] + fQ[d] * fQ[d - 1];
      const im = fQ[d] * fI[d - 1] - fI[d] * fQ[d - 1];
      mpx[d] = ((Math.atan2(im, re) * chanRate) / (2 * Math.PI)) / normScale;
    }
    mpx[0] = mpx[1] ?? 0;
  } else {
    const syncErr = options?.amSyncCarrierErrorHz ?? 0;
    const isSync = options?.amDemodMethod === 'synchronous';
    for (let d = 0; d < decN; d++) {
      if (isSync) {
        const ph = -2 * Math.PI * syncErr * (d / chanRate);
        mpx[d] = fI[d] * Math.cos(ph) - fQ[d] * Math.sin(ph);
      } else {
        mpx[d] = Math.hypot(fI[d], fQ[d]);
      }
    }
  }

  let meanDc = 0;
  for (let d = 0; d < decN; d++) meanDc += mpx[d];
  meanDc /= decN;

  const stereoMode = options?.stereoMode ?? 'stereo';
  const phaseErrRad = ((options?.pilotPhaseErrorDeg ?? 0) * Math.PI) / 180;
  const deemph = scheme === 'AM' ? 'off' : options?.deemphasisProfile ?? '75us';
  const tau = deemph === '50us' ? 50e-6 : deemph === '75us' ? 75e-6 : 0;
  const fcDe = tau > 0 ? 1 / (2 * Math.PI * tau) : 15_000;
  const cutHz = Math.min(scheme === 'AM' ? 4_500 : scheme === 'NFM' ? 3_500 : 15_000, fcDe);
  const alphaDe = 1 - Math.exp((-2 * Math.PI * cutHz) / Math.max(1, chanRate));
  const lrAlpha = 1 - Math.exp((-2 * Math.PI * 14_500) / Math.max(1, chanRate));

  const chL = new Float32Array(decN);
  const chR = new Float32Array(decN);
  let lpr = 0;
  let lmr = 0;
  let lpL = 0;
  let lpR = 0;
  const normAm = scheme === 'AM' ? Math.max(0.05, Math.abs(meanDc)) : 1.0;

  for (let d = 0; d < decN; d++) {
    const ac = (mpx[d] - meanDc) / normAm;
    lpr = lpr + lrAlpha * (ac - lpr);
    if (scheme === 'WBFM' && stereoMode === 'stereo' && chanRate >= 100_000) {
      const mixed = 2 * ac * Math.cos(2 * Math.PI * 38_000 * (d / chanRate) + phaseErrRad);
      lmr = lmr + lrAlpha * (mixed - lmr);
    } else {
      lmr = 0;
    }
    const targetL = scheme === 'WBFM' && stereoMode === 'stereo' ? 0.5 * (lpr + lmr) : lpr;
    const targetR = scheme === 'WBFM' && stereoMode === 'stereo' ? 0.5 * (lpr - lmr) : lpr;
    lpL = lpL + alphaDe * (targetL - lpL);
    lpR = lpR + alphaDe * (targetR - lpR);
    chL[d] = lpL;
    chR[d] = lpR;
  }

  const audioCount = Math.max(64, Math.round((decN / chanRate) * targetAudioRateHz));
  const outL = new Float32Array(audioCount);
  const outR = new Float32Array(audioCount);
  const ratio = decN / audioCount;
  const gain = options?.audioGain ?? 1.0;
  let clipped = false;

  for (let i = 0; i < audioCount; i++) {
    const s = Math.floor(i * ratio);
    const e = Math.min(decN, Math.max(s + 1, Math.floor((i + 1) * ratio)));
    let aL = 0;
    let aR = 0;
    for (let k = s; k < e; k++) {
      aL += chL[k];
      aR += chR[k];
    }
    const inv = 1 / (e - s);
    const rawL = aL * inv * gain;
    const rawR = aR * inv * gain;
    if (Math.abs(rawL) > 0.98 || Math.abs(rawR) > 0.98) clipped = true;
    outL[i] = Math.max(-1, Math.min(1, rawL));
    outR[i] = Math.max(-1, Math.min(1, rawR));
  }

  return { left: outL, right: outR, clipped };
}

export interface RegionalFmGridPreset {
  id: 'eu_et_africa' | 'americas' | 'japan';
  label: string;
  bandStartMHz: number;
  bandEndMHz: number;
  channelStepMHz: number;
  defaultDeemphasis: DeemphasisProfile;
}

export const REGIONAL_FM_BANDS: RegionalFmGridPreset[] = [
  {
    id: 'eu_et_africa',
    label: 'ITU Region 1 (Ethiopia / Europe / Africa): 87.5–108.0 MHz · 50 μs',
    bandStartMHz: 87.5,
    bandEndMHz: 108.0,
    channelStepMHz: 0.1,
    defaultDeemphasis: '50us',
  },
  {
    id: 'americas',
    label: 'ITU Region 2 (Americas): 88.1–107.9 MHz (200 kHz odd) · 75 μs',
    bandStartMHz: 88.1,
    bandEndMHz: 107.9,
    channelStepMHz: 0.2,
    defaultDeemphasis: '75us',
  },
  {
    id: 'japan',
    label: 'Japan Wide FM: 76.0–95.0 MHz · 50 μs',
    bandStartMHz: 76.0,
    bandEndMHz: 95.0,
    channelStepMHz: 0.1,
    defaultDeemphasis: '50us',
  },
];

export interface SdrTheoryConnectionCard {
  topicId: string;
  topicTitle: string;
  whatConcept: string;
  whyUsed: string;
  whereInSdr: string;
  whatObserved: string;
  formulaTex: string;
}

export const SDR_THEORY_CONNECTIONS: SdrTheoryConnectionCard[] = [
  {
    topicId: 'signals-and-spectra',
    topicTitle: 'Signals & Spectra',
    whatConcept: 'Frequency-domain power/amplitude spectral representation',
    whyUsed: 'Inspect multiple stations, spurs, and noise floor simultaneously inside the capture span.',
    whereInSdr: 'Top RF Spectrum & Waterfall Analyzer',
    whatObserved: 'Carriers, sidebands, and noise floor shifting smoothly in real time.',
    formulaTex: 'S(f) = \\int_{-\\infty}^{\\infty} z(t) e^{-j2\\pi ft}\\,dt',
  },
  {
    topicId: 'fourier-transform-bandwidth',
    topicTitle: 'Fourier Transform & Bandwidth',
    whatConcept: 'FFT length N, Δf = Fs/N, windowing, and occupied vs Carson bandwidth',
    whyUsed: 'Trades frequency resolution against time responsiveness and controls spectral leakage.',
    whereInSdr: 'FFT Size, Window (Rect/Hann/Blackman) & ENBW controls',
    whatObserved: 'Blackman lowers sidelobes by >40 dB at the cost of wider mainlobe ENBW.',
    formulaTex: '\\Delta f = \\frac{f_s}{N}, \\quad \\text{ENBW} = \\Delta f \\cdot \\frac{N\\sum w_n^2}{(\\sum w_n)^2}',
  },
  {
    topicId: 'hilbert-complex-envelope',
    topicTitle: 'Complex Envelope & I/Q',
    whatConcept: 'Complex baseband z(t) = I(t) + jQ(t)',
    whyUsed: 'Distinguishes positive vs negative frequency offsets around the tuned center frequency.',
    whereInSdr: 'Stage 3 (ADC I/Q) & Complex-Plane Trajectory plot',
    whatObserved: 'FM produces a constant-radius circle; AM varies the radius with the envelope.',
    formulaTex: 'z[n] = I[n] + jQ[n] = A[n]e^{j\\phi[n]}',
  },
  {
    topicId: 'systems-and-filters',
    topicTitle: 'Systems, LPF & Decimation',
    whatConcept: 'FIR anti-aliasing low-pass filtering before integer downsampling',
    whyUsed: 'Rejects adjacent channels and prevents out-of-band energy from folding into baseband.',
    whereInSdr: 'Stage 5 (FIR Channel Filter Bode plot & Decimator ÷D)',
    whatObserved: 'Adjacent station energy disappears while group delay stays linear.',
    formulaTex: 'y[m] = \\sum_{k} h[k]\\,x[mD - k]',
  },
  {
    topicId: 'conventional-am',
    topicTitle: 'Conventional AM & Airband',
    whatConcept: 'Carrier + envelope s(t) = Ac[1 + μ m(t)] cos(ωct)',
    whyUsed: 'Airband (118–137 MHz) and MW AM transmit voice amplitude envelopes.',
    whereInSdr: 'Stage 6 (AM Envelope & Synchronous Demodulator)',
    whatObserved: 'Envelope depth μ matches modulation peaks; sync error creates audible beat fading.',
    formulaTex: '\\hat{a}[n] = \\sqrt{I[n]^2 + Q[n]^2} - \\bar{a}',
  },
  {
    topicId: 'dsb-sc',
    topicTitle: 'DSB-SC & 38 kHz Stereo Subcarrier',
    whatConcept: 'Suppressed-carrier DSB modulation around 38 kHz in FM MPX',
    whyUsed: 'Carries stereo difference signal (L−R) inside 23–53 kHz without wasting carrier power.',
    whereInSdr: 'Stage 7 (FM Multiplex & Stereo L−R Decoder)',
    whatObserved: 'Phase error φ on the 38 kHz reference attenuates L−R by cos(φ).',
    formulaTex: 'x_{\\text{DSB}}[n] = (L-R)\\cos(2\\pi \\cdot 38\\text{k}\\,t)',
  },
  {
    topicId: 'pm-and-fm',
    topicTitle: 'Phase & Frequency Modulation',
    whatConcept: 'Instantaneous frequency f_i(t) = fc + kf m(t)',
    whyUsed: 'FM encodes audio inside frequency deviation Δf while holding RF amplitude constant.',
    whereInSdr: 'Synthetic FM scenarios & Complex I/Q circle',
    whatObserved: 'Higher Δf spreads RF sidebands wider while I/Q stays on the constant-radius circle.',
    formulaTex: '\\phi(t) = 2\\pi k_f \\int m(\\tau)\\,d\\tau',
  },
  {
    topicId: 'fm-spectrum-bandwidth',
    topicTitle: 'FM Spectrum & Carson Bandwidth',
    whatConcept: 'B_T ≈ 2(Δf + W_max) linking deviation and highest MPX frequency',
    whyUsed: 'Predicts why stereo FM (53 kHz MPX) occupies ~256 kHz and requires wide channel filters.',
    whereInSdr: 'RF Bandwidth Bracket & Carson vs Measured Readout',
    whatObserved: 'Measured 96% occupied bandwidth tracks 2(Δf + W) closely across FM presets.',
    formulaTex: 'B_T \\approx 2(\\Delta f + W_{\\max})',
  },
  {
    topicId: 'fm-demodulation',
    topicTitle: 'FM Demodulation (Quadrature Discriminator)',
    whatConcept: 'Instantaneous phase step arg(z[n] z*[n-1])',
    whyUsed: 'Converts quadrature angle changes directly into frequency deviation without an analog tank.',
    whereInSdr: 'Stage 6 (Arctangent Discriminator)',
    whatObserved: 'Frequency drift appears as a DC offset at the discriminator output.',
    formulaTex: '\\Delta f[n] = \\frac{f_{s,\\text{dec}}}{2\\pi}\\operatorname{atan2}(Q_n I_{n-1} - I_n Q_{n-1}, I_n I_{n-1} + Q_n Q_{n-1})',
  },
  {
    topicId: 'superheterodyne-receiver',
    topicTitle: 'Superheterodyne Receiver Architecture',
    whatConcept: 'Hardware RF tuner + low-IF mixing + digital IF/baseband processing',
    whyUsed: 'R820T2 tunes 24–1766 MHz onto 3.57 MHz IF before RTL2832U digitizes complex baseband.',
    whereInSdr: 'Stage 2 (Tuner Front End) & Stage 4 (Digital NCO)',
    whatObserved: 'Hardware PLL steps vs smooth digital NCO offset tuning inside Fs.',
    formulaTex: 'f_{\\text{tuned}} = f_{\\text{center}} + f_{\\text{NCO}}',
  },
  {
    topicId: 'fm-broadcast-receiver-stereo',
    topicTitle: 'FM Broadcast Stereo Receiver',
    whatConcept: 'Composite MPX decoding: L+R, 19 kHz pilot, 38 kHz L−R, L/R matrix',
    whyUsed: 'Backwards-compatible mono + full stereo audio delivery from one FM carrier.',
    whereInSdr: 'Stage 7 (FM Multiplex Spectrum & Stereo L/R Outputs)',
    whatObserved: '19 kHz pilot spike separates baseband L+R from 23–53 kHz L−R.',
    formulaTex: 'm_{\\text{MPX}} = (L+R) + A_p\\cos(\\omega_p t) + (L-R)\\cos(2\\omega_p t)',
  },
  {
    topicId: 'thermal-noise-figure',
    topicTitle: 'Thermal Noise, Noise Figure & ADC Floor',
    whatConcept: 'Front-end thermal noise floor + cascaded gain/NF',
    whyUsed: 'Explains why open-port baseline settles near hardware floor and antenna mismatch lowers SNR.',
    whereInSdr: 'Noise-Only Baseline & RF SNR / Noise Floor Readouts',
    whatObserved: 'Increasing receiver bandwidth or noise raises floor; antenna mismatch cuts carrier.',
    formulaTex: 'N_0 = k T B \\cdot F_{\\text{sys}}',
  },
  {
    topicId: 'noise-in-fm',
    topicTitle: 'Noise in FM & Threshold Effect',
    whatConcept: 'Parabolic PSD f² noise rise and threshold clicks below ~10–12 dB CNR',
    whyUsed: 'Shows why wideband FM improves SNR above threshold but collapses sharply below threshold.',
    whereInSdr: 'Synthetic SNR Sweep + Before-Deemphasis Audio Spectrum',
    whatObserved: 'Noise density climbs toward 53 kHz in MPX until threshold spikes break audio.',
    formulaTex: 'S_{n,\\text{out}}(f) \\propto \\frac{N_0 f^2}{A_c^2}',
  },
  {
    topicId: 'pre-emphasis-de-emphasis',
    topicTitle: 'Pre-emphasis & De-emphasis',
    whatConcept: '1/(1 + j 2π f τ) RC de-emphasis filter (50 μs / 75 μs)',
    whyUsed: 'Cuts parabolic high-frequency FM hiss above 2.1–3.2 kHz without dulling broadcast audio.',
    whereInSdr: 'Stage 8 (Before vs After De-emphasis Plots, disabled on AM)',
    whatObserved: 'Switching 50 μs / 75 μs / Off visibly tilts upper audio spectrum hiss.',
    formulaTex: '|H_{\\text{de}}(f)|^2 = \\frac{1}{1 + (2\\pi f \\tau)^2}',
  },
  {
    topicId: 'comparing-schemes',
    topicTitle: 'Comparing AM, NFM & WBFM Schemes',
    whatConcept: 'Bandwidth vs SNR vs Fidelity trade-off across real RF services',
    whyUsed: 'Airband AM saves spectrum (~8–10 kHz), NFM saves power (12.5 kHz), WBFM trades 250 kHz for Hi-Fi stereo.',
    whereInSdr: 'Preset Band Switcher & Bandwidth/SNR Readouts',
    whatObserved: 'Dramatic bandwidth jump from AM/NFM up to WBFM stereo.',
    formulaTex: '(\\text{SNR})_o^{\\text{FM}} = \\frac{3}{2}\\beta^2(\\text{SNR})_T \\cdot \\text{De-emph}',
  },
];

export { R820T_GAIN_STEPS_DB, snapToNearestDiscreteGain };

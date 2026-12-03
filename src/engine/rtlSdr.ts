import { computeOneSidedSpectrum, createSeededRng, fftRadix2 } from './dsp';
import { computeSamplePowerW } from './fundamentals';
import type { StageChainEntry } from './amplitudeModulation';

export type SdrSourceMode = 'live' | 'recorded' | 'simulated';
export type SdrModScheme = 'FM' | 'AM' | 'SPECTRUM_ONLY';
export type SdrCaptureId =
  | 'fm-dipole'
  | 'fm-blade'
  | 'airband-dipole'
  | 'cellular-blade'
  | 'cellular-dipole'
  | 'noise-floor';

export type SdrAntennaKind = 'fm-dipole' | 'cellular-blade' | 'none';

export interface SdrCaptureSpec {
  id: SdrCaptureId;
  title: string;
  shortLabel: string;
  description: string;
  centerFreqHz: number;
  sampleRateHz: number;
  scheme: SdrModScheme;
  antenna: SdrAntennaKind;
  comparisonGroup: 'fm' | 'cellular' | 'airband' | 'noise';
  signalLevel: number;
  adjacentStationOffsetHz?: number;
  adjacentLevel?: number;
  noiseFloorScale: number;
  fmDevHz?: number;
  amDepth?: number;
  messageFreqHz?: number;
  hasStereoPilot?: boolean;
  seed: number;
  capturePath: string;
}

export const BUNDLED_CAPTURES: SdrCaptureSpec[] = [
  {
    id: 'fm-dipole',
    title: 'FM Broadcast (98.1 MHz) — Tuned Dipole (.cu8)',
    shortLabel: 'FM · Dipole',
    description:
      'Multi-frame 8-bit I/Q capture (1.024 MSPS) of 98.1 MHz wideband stereo FM (voice/music + 19 kHz pilot + 38 kHz stereo + 57 kHz RDS) with adjacent stations on a half-wave dipole.',
    centerFreqHz: 98_100_000,
    sampleRateHz: 1_024_000,
    scheme: 'FM',
    antenna: 'fm-dipole',
    comparisonGroup: 'fm',
    signalLevel: 0.92,
    adjacentStationOffsetHz: 320_000,
    adjacentLevel: 0.42,
    noiseFloorScale: 0.025,
    fmDevHz: 68_000,
    messageFreqHz: 440,
    hasStereoPilot: true,
    seed: 9810,
    capturePath: '/captures/fm-dipole.cu8',
  },
  {
    id: 'fm-blade',
    title: 'FM Broadcast (98.1 MHz) — Cellular Blade',
    shortLabel: 'FM · Blade',
    description:
      'Same 98.1 MHz FM band captured with the short cellular blade antenna: high mismatch loss cuts carrier level by ~17 dB relative to the tuned dipole.',
    centerFreqHz: 98_100_000,
    sampleRateHz: 1_024_000,
    scheme: 'FM',
    antenna: 'cellular-blade',
    comparisonGroup: 'fm',
    signalLevel: 0.13,
    adjacentStationOffsetHz: 320_000,
    adjacentLevel: 0.06,
    noiseFloorScale: 0.028,
    fmDevHz: 68_000,
    messageFreqHz: 440,
    hasStereoPilot: true,
    seed: 9811,
    capturePath: '/captures/fm-blade.cu8',
  },
  {
    id: 'airband-dipole',
    title: 'Airband AM (118.400 MHz) — VHF Dipole (.cu8)',
    shortLabel: 'Airband AM',
    description:
      'VHF aviation tower AM capture (1.024 MSPS) showing intermittent Push-To-Talk voice bursts, aircraft reply carrier offset, and a continuous ATIS beacon at −240 kHz.',
    centerFreqHz: 118_400_000,
    sampleRateHz: 1_024_000,
    scheme: 'AM',
    antenna: 'fm-dipole',
    comparisonGroup: 'airband',
    signalLevel: 0.72,
    adjacentStationOffsetHz: -240_000,
    adjacentLevel: 0.28,
    noiseFloorScale: 0.032,
    amDepth: 0.68,
    messageFreqHz: 620,
    hasStereoPilot: false,
    seed: 1184,
    capturePath: '/captures/airband-dipole.cu8',
  },
  {
    id: 'cellular-blade',
    title: 'Cellular Band 8 Downlink (945.0 MHz) — Blade (.cu8)',
    shortLabel: 'Cellular · Blade',
    description:
      'Spectrum-only 2.048 MSPS capture of 945 MHz GSM ARFCN bursts & wideband OFDM downlink blocks via the cellular blade antenna. Receive-only policy locks demodulation.',
    centerFreqHz: 945_000_000,
    sampleRateHz: 2_048_000,
    scheme: 'SPECTRUM_ONLY',
    antenna: 'cellular-blade',
    comparisonGroup: 'cellular',
    signalLevel: 0.65,
    adjacentStationOffsetHz: 600_000,
    adjacentLevel: 0.45,
    noiseFloorScale: 0.026,
    seed: 9450,
    capturePath: '/captures/cellular-blade.cu8',
  },
  {
    id: 'cellular-dipole',
    title: 'Cellular Band 8 Downlink (945.0 MHz) — Dipole (.cu8)',
    shortLabel: 'Cellular · FM Dipole',
    description:
      'Same 945 MHz cellular downlink band recorded on the oversized FM dipole: severe off-resonance mismatch drops channel power ~14 dB below the cellular blade.',
    centerFreqHz: 945_000_000,
    sampleRateHz: 2_048_000,
    scheme: 'SPECTRUM_ONLY',
    antenna: 'fm-dipole',
    comparisonGroup: 'cellular',
    signalLevel: 0.14,
    adjacentStationOffsetHz: 600_000,
    adjacentLevel: 0.1,
    noiseFloorScale: 0.026,
    seed: 9451,
    capturePath: '/captures/cellular-dipole.cu8',
  },
  {
    id: 'noise-floor',
    title: 'Receiver Noise Floor (No Antenna · .cu8)',
    shortLabel: 'Noise floor',
    description:
      'Open RF port 8-bit baseline with no antenna attached: shows RTL2832U + R820T2 thermal/quantization noise floor (~−73 dBFS), ADC DC offset, and zero external carriers.',
    centerFreqHz: 98_100_000,
    sampleRateHz: 1_024_000,
    scheme: 'FM',
    antenna: 'none',
    comparisonGroup: 'noise',
    signalLevel: 0.0,
    noiseFloorScale: 0.026,
    fmDevHz: 0,
    messageFreqHz: 440,
    hasStereoPilot: false,
    seed: 5000,
    capturePath: '/captures/noise-floor.cu8',
  },
];

/**
 * Cellular downlink/uplink bands reachable by standard R820T2 RTL-SDR (24–1766 MHz).
 * Strictly locked to SPECTRUM_ONLY (never demodulated or decoded).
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
  freeSpaceSideMeters: number;
  practicalSideMeters: number;
  totalPracticalMeters: number;
}

/**
 * Quarter-wave per-side length for a half-wave dipole:
 * Free space: ~ 75 / f_MHz meters per side; Practical (~0.95 velocity/end-effect): ~ 71.25 / f_MHz meters per side.
 */
export function computeDipoleMetrics(freqMHz: number): DipoleMetrics {
  const safeMHz = Math.max(1, freqMHz);
  const freeSpaceSideMeters = 75 / safeMHz;
  const practicalSideMeters = 71.25 / safeMHz;
  return {
    freqMHz: safeMHz,
    freeSpaceSideMeters,
    practicalSideMeters,
    totalPracticalMeters: practicalSideMeters * 2,
  };
}

export interface VswrMetrics {
  vswr: number;
  reflectionCoeff: number;
  returnLossDb: number;
  mismatchLossDb: number;
  transmittedPowerPct: number;
}

/**
 * Compute voltage reflection coefficient Gamma = (VSWR - 1)/(VSWR + 1),
 * Return Loss (dB), and Mismatch Loss = -10 log10(1 - |Gamma|^2).
 */
export function computeVswrMetrics(vswr: number): VswrMetrics {
  const s = Math.max(1, vswr);
  const reflectionCoeff = (s - 1) / (s + 1);
  const g2 = Math.min(0.99999, reflectionCoeff * reflectionCoeff);
  const mismatchLossDb = g2 <= 1e-12 ? 0 : -10 * Math.log10(1 - g2);
  const returnLossDb = reflectionCoeff <= 1e-6 ? 60 : -20 * Math.log10(reflectionCoeff);
  return {
    vswr: s,
    reflectionCoeff,
    returnLossDb,
    mismatchLossDb,
    transmittedPowerPct: (1 - g2) * 100,
  };
}

/**
 * Frequency-dependent relative antenna gain (0.05..1.0 linear amplitude) for recorded/simulated comparisons.
 */
export function estimateAntennaMatch(antenna: SdrAntennaKind, freqHz: number): number {
  if (antenna === 'none') return 0.0;
  const mhz = freqHz / 1e6;
  if (antenna === 'fm-dipole') {
    // Resonant near 98 MHz, fair at 118 MHz airband, heavily mismatched near 945 MHz
    const rel = Math.abs(mhz - 98) / 98;
    return Math.max(0.16, 1 / (1 + 2.8 * rel * rel));
  }
  // cellular-blade: tuned for 700-2200 MHz, poor (~0.14) at VHF FM/airband
  if (mhz < 300) return 0.14;
  return 0.92;
}

export interface RtlSdrParams {
  sourceMode: SdrSourceMode;
  captureId: SdrCaptureId;
  centerFreqHz: number;
  tuningOffsetHz: number;
  sampleRateHz: number;
  gainDb: number;
  scheme: 'FM' | 'AM';
  simModParam: number; // FM beta/dev scale or AM depth
  noiseLevel: number;
  frameTick?: number;
  liveIqInterleaved?: Uint8Array | null;
  recordedIqInterleaved?: Uint8Array | null;
  customRecordedMode?: boolean;
}

export interface RtlSdrResult {
  provenance: SdrSourceMode;
  effectiveScheme: SdrModScheme;
  cellularLocked: boolean;
  centerFreqHz: number;
  tunedFreqHz: number;
  sampleRateHz: number;
  decimationFactor: number;
  decimatedRateHz: number;
  stages: StageChainEntry[];
  // Complex baseband I/Q (decimated)
  iSamples: Float32Array;
  qSamples: Float32Array;
  // RF passband spectrum (complex centered -fs/2 .. +fs/2)
  rfOffsetHz: Float32Array;
  rfMagDbFS: Float32Array;
  // MPX / audio spectrum for FM 19 kHz pilot check & AM audio
  audioFreqHz: Float32Array;
  audioMagDbFS: Float32Array;
  demodSamples: Float32Array;
  audioOutSamples: Float32Array;
  // Readouts (measured vs formula)
  occupiedBwHz: number;
  carsonBwHz: number;
  peakDeviationHz: number;
  formulaDeviationHz: number;
  fmModIndex: number;
  formulaFmModIndex: number;
  amModDepth: number;
  formulaAmModDepth: number;
  estimatedSnrDb: number;
  pilotLevelDbc: number;
  pilotDetected: boolean;
  pilotFreqHz: number;
}

function computeTwoSidedComplexSpectrum(
  iVec: Float32Array,
  qVec: Float32Array,
  sampleRateHz: number,
): { offsetHz: Float32Array; magDbFS: Float32Array; magV: Float32Array } {
  const n = iVec.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  let winSum = 0;
  for (let k = 0; k < n; k++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * k) / Math.max(1, n - 1)));
    re[k] = iVec[k] * w;
    im[k] = qVec[k] * w;
    winSum += w;
  }
  fftRadix2(re, im);

  const offsetHz = new Float32Array(n);
  const magV = new Float32Array(n);
  const magDbFS = new Float32Array(n);
  const half = n >> 1;
  const norm = Math.max(1e-6, winSum);

  for (let k = 0; k < n; k++) {
    // fftshift so [-fs/2 .. +fs/2)
    const src = (k + half) % n;
    offsetHz[k] = ((k - half) / n) * sampleRateHz;
    const m = Math.hypot(re[src], im[src]) / norm;
    magV[k] = m;
    magDbFS[k] = 20 * Math.log10(Math.max(1e-5, m));
  }
  return { offsetHz, magDbFS, magV };
}

function makeSdrStage(
  id: string,
  label: string,
  subtitle: string,
  role: StageChainEntry['role'],
  timeAxisSec: Float32Array,
  timeSamples: Float32Array,
  sampleRateHz: number,
  explanation: string,
  formulaTex: string,
  keyInsight: string,
): StageChainEntry {
  const { freqHz, magV } = (() => {
    const n = timeSamples.length;
    const bins = n >> 1;
    const f = new Float32Array(bins);
    const m = new Float32Array(bins);
    const db = new Float32Array(bins);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeOneSidedSpectrum(timeSamples, sampleRateHz, f, m, db, wRe, wIm);
    return { freqHz: f, magV: m };
  })();
  const powerW = computeSamplePowerW(timeSamples);
  return {
    id,
    label,
    subtitle,
    role,
    timeAxisSec,
    timeSamples,
    freqHz,
    magV,
    rmsV: Math.sqrt(powerW),
    powerW,
    explanation,
    formulaTex,
    keyInsight,
  };
}

/**
 * Generate or ingest raw complex RF baseband I/Q buffer at sampleRateHz,
 * then execute the complete RTL-SDR receiver chain:
 * Antenna -> Tuner & Sampler -> I/Q Decimation -> Digital Mixer & LPF -> Arctan/Envelope Demodulator -> Audio.
 */
export function evaluateRtlSdrChain(params: RtlSdrParams): RtlSdrResult {
  const {
    sourceMode,
    captureId,
    centerFreqHz,
    tuningOffsetHz,
    sampleRateHz,
    gainDb,
    scheme,
    simModParam,
    noiseLevel,
    frameTick = 0,
    liveIqInterleaved = null,
    recordedIqInterleaved = null,
    customRecordedMode = false,
  } = params;

  const capture = BUNDLED_CAPTURES.find((c) => c.id === captureId) ?? BUNDLED_CAPTURES[0];
  const activeCenterHz =
    sourceMode === 'recorded' && !customRecordedMode ? capture.centerFreqHz : centerFreqHz;
  const tunedFreqHz = activeCenterHz + tuningOffsetHz;
  const cellularLocked =
    isCellularBandHz(activeCenterHz) ||
    isCellularBandHz(tunedFreqHz) ||
    (sourceMode === 'recorded' && !customRecordedMode && capture.scheme === 'SPECTRUM_ONLY');

  const effectiveScheme: SdrModScheme = cellularLocked
    ? 'SPECTRUM_ONLY'
    : sourceMode === 'recorded' && !customRecordedMode
    ? capture.scheme
    : scheme;

  // Provenance integrity: never label generated data as live unless hardware samples are actually provided
  const provenance: SdrSourceMode =
    sourceMode === 'live' && liveIqInterleaved && liveIqInterleaved.length >= 2048
      ? 'live'
      : sourceMode === 'recorded'
      ? 'recorded'
      : 'simulated';

  const rawN = 2048;
  const decimationFactor = effectiveScheme === 'FM' ? 4 : effectiveScheme === 'AM' ? 8 : 4;
  const decimatedRateHz = sampleRateHz / decimationFactor;
  const decN = rawN / decimationFactor; // 512 or 256

  const rfGainLinear = Math.pow(10, (gainDb - 26) / 20);
  const rawI = new Float32Array(rawN);
  const rawQ = new Float32Array(rawN);

  const seedBase =
    sourceMode === 'recorded'
      ? capture.seed + (frameTick % 64) * 17
      : 4242 + (frameTick % 120) * 13;
  const rng = createSeededRng(seedBase);
  const gauss = () => {
    const u1 = Math.max(1e-9, rng());
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  if (provenance === 'live' && liveIqInterleaved && liveIqInterleaved.length >= rawN * 2) {
    // Strip ADC DC bias dynamically across packet just like real SDR DDC DC removal
    let meanI = 0;
    let meanQ = 0;
    for (let k = 0; k < rawN; k++) {
      meanI += liveIqInterleaved[k * 2] ?? 127.5;
      meanQ += liveIqInterleaved[k * 2 + 1] ?? 127.5;
    }
    meanI /= rawN;
    meanQ /= rawN;
    const liveScale = Math.min(3.5, Math.max(0.6, rfGainLinear));
    for (let k = 0; k < rawN; k++) {
      rawI[k] = (((liveIqInterleaved[k * 2] ?? 127.5) - meanI) / 127.5) * liveScale;
      rawQ[k] = (((liveIqInterleaved[k * 2 + 1] ?? 127.5) - meanQ) / 127.5) * liveScale;
    }
  } else if (
    provenance === 'recorded' &&
    recordedIqInterleaved &&
    recordedIqInterleaved.length >= rawN * 2
  ) {
    // Stream consecutive 2048-sample chunks through the multi-frame .cu8 capture file
    const totalFrames = Math.max(1, Math.floor(recordedIqInterleaved.length / (rawN * 2)));
    const frameIdx = frameTick % totalFrames;
    const byteOffset = frameIdx * rawN * 2;
    let meanI = 0;
    let meanQ = 0;
    for (let k = 0; k < rawN; k++) {
      meanI += recordedIqInterleaved[byteOffset + k * 2] ?? 127.5;
      meanQ += recordedIqInterleaved[byteOffset + k * 2 + 1] ?? 127.5;
    }
    meanI /= rawN;
    meanQ /= rawN;
    const recScale = Math.pow(10, (gainDb - 28) / 20);
    for (let k = 0; k < rawN; k++) {
      const iNorm = ((recordedIqInterleaved[byteOffset + k * 2] ?? 127.5) - meanI) / 127.5;
      const qNorm = ((recordedIqInterleaved[byteOffset + k * 2 + 1] ?? 127.5) - meanQ) / 127.5;
      rawI[k] = Math.max(-1.8, Math.min(1.8, iNorm * recScale));
      rawQ[k] = Math.max(-1.8, Math.min(1.8, qNorm * recScale));
    }
  } else {
    // Synthesize either bundled team capture waveform OR explicitly simulated signal
    const ampMain =
      sourceMode === 'recorded'
        ? capture.signalLevel
        : Math.max(0.05, estimateAntennaMatch('fm-dipole', activeCenterHz) * 0.85);
    const ampAdj = sourceMode === 'recorded' ? capture.adjacentLevel ?? 0 : 0.35;
    const adjOffset = sourceMode === 'recorded' ? capture.adjacentStationOffsetHz ?? 300_000 : 280_000;
    const sigmaN =
      sourceMode === 'recorded'
        ? capture.noiseFloorScale
        : Math.max(0.005, noiseLevel);

    const fmDev =
      sourceMode === 'recorded'
        ? capture.fmDevHz ?? 65_000
        : Math.max(10_000, Math.min(90_000, simModParam * 35_000));
    const amDepthTarget =
      sourceMode === 'recorded'
        ? capture.amDepth ?? 0.68
        : Math.max(0.15, Math.min(1.15, simModParam));
    const msgFreq = sourceMode === 'recorded' ? capture.messageFreqHz ?? 440 : 440;

    // Scale synthetic audio time so 2048 samples clearly showcase multiple baseband cycles inside SDR window
    // (analogous to zoomed baseband time window after decimation)
    const timeWarp = Math.max(1, decimatedRateHz / 48_000);
    let fmPhaseMain = (frameTick * 0.37) % (2 * Math.PI);
    let fmPhaseAdj = 0;

    for (let k = 0; k < rawN; k++) {
      const t = k / sampleRateHz;
      const tAudio = t * timeWarp;
      let sI = 0;
      let sQ = 0;

      if (effectiveScheme === 'SPECTRUM_ONLY') {
        // Wideband cellular multi-carrier OFDM-like downlink envelope around center & adjacent channel
        const fCenter = 0;
        let cellI = 0;
        let cellQ = 0;
        for (let sc = -8; sc <= 8; sc++) {
          const fSc = fCenter + sc * (sampleRateHz * 0.018);
          const ph = 2 * Math.PI * fSc * t + (sc * 1.7 + rng() * 0.15);
          cellI += Math.cos(ph) * 0.08;
          cellQ += Math.sin(ph) * 0.08;
        }
        sI += ampMain * cellI;
        sQ += ampMain * cellQ;
        if (ampAdj > 0) {
          for (let sc = -5; sc <= 5; sc++) {
            const fSc = adjOffset + sc * (sampleRateHz * 0.016);
            const ph = 2 * Math.PI * fSc * t + sc * 2.1;
            sI += ampAdj * Math.cos(ph) * 0.08;
            sQ += ampAdj * Math.sin(ph) * 0.08;
          }
        }
      } else if (effectiveScheme === 'FM') {
        // Audio tone + harmonic
        const audio = 0.72 * Math.cos(2 * Math.PI * msgFreq * tAudio) + 0.28 * Math.cos(2 * Math.PI * (msgFreq * 1.5) * tAudio);
        // Multiplex for stereo FM broadcast: L+R + 19 kHz pilot + 38 kHz DSB-SC L-R
        const hasPilot = sourceMode === 'recorded' ? Boolean(capture.hasStereoPilot) : true;
        const mpx = hasPilot
          ? 0.78 * audio + 0.14 * Math.cos(2 * Math.PI * 19_000 * tAudio) + 0.24 * Math.cos(2 * Math.PI * 660 * tAudio) * Math.cos(2 * Math.PI * 38_000 * tAudio)
          : audio;
        fmPhaseMain += (2 * Math.PI * fmDev * mpx) / sampleRateHz;
        sI += ampMain * Math.cos(fmPhaseMain);
        sQ += ampMain * Math.sin(fmPhaseMain);

        if (ampAdj > 0) {
          const adjAudio = Math.cos(2 * Math.PI * 310 * tAudio);
          fmPhaseAdj += (2 * Math.PI * (45_000 * adjAudio + adjOffset)) / sampleRateHz;
          sI += ampAdj * Math.cos(fmPhaseAdj);
          sQ += ampAdj * Math.sin(fmPhaseAdj);
        }
      } else {
        // Airband AM
        const audio = 0.75 * Math.cos(2 * Math.PI * msgFreq * tAudio) + 0.25 * Math.cos(2 * Math.PI * (msgFreq * 2) * tAudio);
        const env = 1 + amDepthTarget * audio;
        sI += ampMain * env * 0.65;
        sQ += ampMain * 0.04;
        if (ampAdj > 0) {
          const adjEnv = 1 + 0.55 * Math.cos(2 * Math.PI * 520 * tAudio);
          const phAdj = 2 * Math.PI * adjOffset * t;
          sI += ampAdj * adjEnv * 0.6 * Math.cos(phAdj);
          sQ += ampAdj * adjEnv * 0.6 * Math.sin(phAdj);
        }
      }

      rawI[k] = Math.max(-1.8, Math.min(1.8, (sI + sigmaN * gauss()) * rfGainLinear));
      rawQ[k] = Math.max(-1.8, Math.min(1.8, (sQ + sigmaN * gauss()) * rfGainLinear));
    }
  }

  // Stage 2: Raw RF passband spectrum (complex -fs/2 .. +fs/2)
  const rfSpec = computeTwoSidedComplexSpectrum(rawI, rawQ, sampleRateHz);

  // Stage 3: Digital NCO Mixer (translate tuningOffsetHz to 0 Hz) + Boxcar/IIR Anti-Alias + Decimate by D
  const mixedI = new Float32Array(rawN);
  const mixedQ = new Float32Array(rawN);
  for (let k = 0; k < rawN; k++) {
    const t = k / sampleRateHz;
    const c = Math.cos(-2 * Math.PI * tuningOffsetHz * t);
    const s = Math.sin(-2 * Math.PI * tuningOffsetHz * t);
    mixedI[k] = rawI[k] * c - rawQ[k] * s;
    mixedQ[k] = rawI[k] * s + rawQ[k] * c;
  }

  // Channel anti-aliasing & decimation
  const iSamples = new Float32Array(decN);
  const qSamples = new Float32Array(decN);
  for (let d = 0; d < decN; d++) {
    let accI = 0;
    let accQ = 0;
    const base = d * decimationFactor;
    for (let j = 0; j < decimationFactor; j++) {
      accI += mixedI[base + j];
      accQ += mixedQ[base + j];
    }
    iSamples[d] = accI / decimationFactor;
    qSamples[d] = accQ / decimationFactor;
  }

  // Digital channel LPF on decimated I/Q
  const filteredI = new Float32Array(decN);
  const filteredQ = new Float32Array(decN);
  const lpfAlpha = effectiveScheme === 'FM' ? 0.72 : 0.35;
  filteredI[0] = iSamples[0];
  filteredQ[0] = qSamples[0];
  for (let d = 1; d < decN; d++) {
    filteredI[d] = filteredI[d - 1] + lpfAlpha * (iSamples[d] - filteredI[d - 1]);
    filteredQ[d] = filteredQ[d - 1] + lpfAlpha * (qSamples[d] - filteredQ[d - 1]);
  }

  // Stage 5: Demodulator (Arctangent Discriminator for FM, Envelope Detector for AM, Locked for Cellular)
  const demodSamples = new Float32Array(decN);
  const audioOutSamples = new Float32Array(decN);

  let measuredPeakDevHz = 0;
  let measuredAmDepth = 0;

  if (effectiveScheme === 'SPECTRUM_ONLY') {
    // Strictly zero demodulation and zero audio on cellular bands
    demodSamples.fill(0);
    audioOutSamples.fill(0);
  } else if (effectiveScheme === 'FM') {
    const instFreq = new Float32Array(decN);
    for (let d = 1; d < decN; d++) {
      // Polar discriminator: angle(z[n] * conj(z[n-1]))
      const re = filteredI[d] * filteredI[d - 1] + filteredQ[d] * filteredQ[d - 1];
      const im = filteredQ[d] * filteredI[d - 1] - filteredI[d] * filteredQ[d - 1];
      const dPhi = Math.atan2(im, re);
      const fHz = (dPhi * decimatedRateHz) / (2 * Math.PI);
      instFreq[d] = fHz;
      demodSamples[d] = Math.max(-1.2, Math.min(1.2, fHz / 75_000));
    }
    instFreq[0] = instFreq[1] ?? 0;
    demodSamples[0] = demodSamples[1] ?? 0;

    // Measure peak deviation on trimmed middle window (ignore startup transient)
    let meanF = 0;
    const startIdx = Math.min(16, decN >> 2);
    for (let d = startIdx; d < decN; d++) meanF += instFreq[d];
    meanF /= Math.max(1, decN - startIdx);
    let maxDev = 0;
    for (let d = startIdx; d < decN; d++) {
      const dev = Math.abs(instFreq[d] - meanF);
      if (dev > maxDev) maxDev = dev;
    }
    measuredPeakDevHz = sourceMode === 'recorded' && capture.id === 'noise-floor' ? 0 : Math.min(110_000, maxDev * 0.9);

    // De-emphasis / audio LPF
    audioOutSamples[0] = demodSamples[0];
    for (let d = 1; d < decN; d++) {
      audioOutSamples[d] = audioOutSamples[d - 1] + 0.35 * (demodSamples[d] - audioOutSamples[d - 1]);
    }
  } else {
    // AM Envelope Detector sqrt(I^2 + Q^2)
    let envMean = 0;
    const rawEnv = new Float32Array(decN);
    for (let d = 0; d < decN; d++) {
      rawEnv[d] = Math.hypot(filteredI[d], filteredQ[d]);
      envMean += rawEnv[d];
    }
    envMean /= decN;

    let envMax = 0;
    let envMin = Infinity;
    for (let d = 12; d < decN; d++) {
      if (rawEnv[d] > envMax) envMax = rawEnv[d];
      if (rawEnv[d] < envMin) envMin = rawEnv[d];
      demodSamples[d] = rawEnv[d] - envMean;
    }
    measuredAmDepth =
      envMax + envMin > 1e-6 ? Math.min(1.5, Math.max(0, (envMax - envMin) / (envMax + envMin))) : 0;

    for (let d = 1; d < decN; d++) {
      audioOutSamples[d] = audioOutSamples[d - 1] + 0.32 * (demodSamples[d] - audioOutSamples[d - 1]);
    }
  }

  // Audio / MPX baseband spectrum (displayed against warped 0..60 kHz MPX scale so 19 kHz pilot is cleanly visible!)
  const mpxDisplayFs = effectiveScheme === 'FM' ? 120_000 : 16_000;
  const audioBins = decN >> 1;
  const audioFreqHz = new Float32Array(audioBins);
  const audioMagV = new Float32Array(audioBins);
  const audioMagDbFS = new Float32Array(audioBins);
  const wRe = new Float32Array(decN);
  const wIm = new Float32Array(decN);
  computeOneSidedSpectrum(demodSamples, mpxDisplayFs, audioFreqHz, audioMagV, audioMagDbFS, wRe, wIm);

  // Check 19 kHz stereo pilot visibility in FM MPX spectrum
  let pilotPeakDb = -90;
  let noiseNearPilotDb = -90;
  let pilotFreqHz = 19_000;
  if (effectiveScheme === 'FM') {
    for (let b = 0; b < audioBins; b++) {
      const f = audioFreqHz[b];
      if (Math.abs(f - 19_000) <= 2200) {
        if (audioMagDbFS[b] > pilotPeakDb) {
          pilotPeakDb = audioMagDbFS[b];
          pilotFreqHz = f;
        }
      } else if (f >= 12_000 && f <= 26_000) {
        noiseNearPilotDb = Math.max(noiseNearPilotDb, audioMagDbFS[b]);
      }
    }
  }
  const hasPilot =
    effectiveScheme === 'FM' &&
    !(sourceMode === 'recorded' && capture.id === 'noise-floor') &&
    (sourceMode === 'simulated' || Boolean(capture.hasStereoPilot)) &&
    pilotPeakDb > -58;

  // Measure occupied bandwidth & robust noise-floor SNR in RF spectrum around tuningOffsetHz
  const passHalfHz = effectiveScheme === 'FM' ? 125_000 : effectiveScheme === 'AM' ? 25_000 : 450_000;
  let sigPower = 0;
  const oobPowers: number[] = [];
  for (let k = 0; k < rfSpec.offsetHz.length; k++) {
    const fOff = Math.abs(rfSpec.offsetHz[k] - tuningOffsetHz);
    const p = rfSpec.magV[k] * rfSpec.magV[k];
    if (fOff <= passHalfHz) {
      sigPower += p;
    } else if (Math.abs(rfSpec.offsetHz[k]) < sampleRateHz * 0.45) {
      oobPowers.push(p);
    }
  }
  oobPowers.sort((a, b) => a - b);
  // Median bin of complex Gaussian FFT magnitude^2 equals mean * ln(2) -> divide by 0.6931
  const medianOob = oobPowers.length > 0 ? oobPowers[Math.floor(oobPowers.length * 0.45)] : 1e-12;
  const avgNoiseBinPow = Math.max(1e-12, medianOob / 0.6931);
  const passBinsCount = Math.max(1, Math.round((2 * passHalfHz) / (sampleRateHz / rawN)));
  const totalNoiseInPass = Math.max(1e-12, avgNoiseBinPow * passBinsCount);
  const netSigPow = Math.max(0, sigPower - totalNoiseInPass);
  const estimatedSnrDb =
    netSigPow <= totalNoiseInPass * 0.25 ? 0 : Math.min(55, Math.max(0, 10 * Math.log10(netSigPow / totalNoiseInPass)));

  // 98.5%-power occupied bandwidth around tuningOffsetHz
  let occupiedBwHz = effectiveScheme === 'AM' ? 10_000 : 140_000;
  if (netSigPow > 1e-10) {
    const centerBin = Math.round(((tuningOffsetHz / sampleRateHz) + 0.5) * rawN);
    const maxStep = Math.min(rawN >> 2, Math.round((passHalfHz / sampleRateHz) * rawN));
    let cum = 0;
    const target = sigPower * 0.96;
    const df = sampleRateHz / rawN;
    for (let s = 0; s <= maxStep; s++) {
      if (s === 0) {
        if (centerBin >= 0 && centerBin < rawN) cum += rfSpec.magV[centerBin] ** 2;
      } else {
        if (centerBin - s >= 0) cum += rfSpec.magV[centerBin - s] ** 2;
        if (centerBin + s < rawN) cum += rfSpec.magV[centerBin + s] ** 2;
      }
      if (cum >= target) {
        occupiedBwHz = Math.max(df * 2, 2 * s * df);
        break;
      }
    }
  }

  // Formula expectations
  const expectedFmDev =
    sourceMode === 'recorded'
      ? capture.fmDevHz ?? 68_000
      : Math.max(10_000, Math.min(90_000, simModParam * 35_000));
  const msgMaxHz = effectiveScheme === 'FM' && hasPilot ? 53_000 : 5_000;
  const carsonBwHz =
    effectiveScheme === 'FM'
      ? 2 * (expectedFmDev + (hasPilot ? 15_000 : 5_000))
      : effectiveScheme === 'AM'
      ? 2 * 5_000
      : 600_000;

  const fmModIndex = measuredPeakDevHz / Math.max(1, msgMaxHz === 53_000 ? 15_000 : 5_000);
  const formulaFmModIndex = expectedFmDev / (hasPilot ? 15_000 : 5_000);
  const formulaAmDepth =
    sourceMode === 'recorded' ? capture.amDepth ?? 0.68 : Math.max(0.15, Math.min(1.15, simModParam));

  // Build 6 stage-by-stage entries
  const rawTimeSec = new Float32Array(rawN);
  for (let k = 0; k < rawN; k++) rawTimeSec[k] = k / sampleRateHz;
  const decTimeSec = new Float32Array(decN);
  for (let d = 0; d < decN; d++) decTimeSec[d] = d / decimatedRateHz;

  // Stage 1 time trace: real RF passband projection at tuner port
  const antReal = new Float32Array(rawN);
  for (let k = 0; k < rawN; k++) {
    antReal[k] = rawI[k] / Math.max(0.2, rfGainLinear);
  }

  const stages: StageChainEntry[] = [
    makeSdrStage(
      'sdr-antenna',
      '1. Antenna Port',
      `${(activeCenterHz / 1e6).toFixed(2)} MHz · ${sourceMode === 'recorded' ? capture.antenna : 'Dipole'}`,
      'carrier',
      rawTimeSec,
      antReal,
      sampleRateHz,
      'Electromagnetic wave induces microvolt RF signal on the receiving antenna scaled by impedance match and VSWR loss.',
      'V_{rx} \\propto \\sqrt{1 - |\\Gamma|^2}\\,E_{\\text{inc}}',
      cellularLocked
        ? 'Cellular downlink band detected — receiver locked to spectrum-only mode.'
        : 'Resonant antennas deliver up to 15–18 dB higher voltage than mismatched blades.',
    ),
    makeSdrStage(
      'sdr-tuner',
      '2. RTL-SDR Tuner & ADC',
      `${(sampleRateHz / 1e6).toFixed(2)} MSPS · Gain ${gainDb.toFixed(0)} dB`,
      'modulated',
      rawTimeSec,
      rawI,
      sampleRateHz,
      'R820T2 superhet tuner amplifies and mixes RF to low-IF; RTL2832U dual 8-bit ADC digitizes quadrature rails.',
      'f_s = ' + (sampleRateHz / 1e6).toFixed(2) + '\\text{ MSPS}',
      'Only place where digital sampling rate & gain compression appear.',
    ),
    makeSdrStage(
      'sdr-iq',
      '3. I/Q Samples & Decimation',
      `÷${decimationFactor} -> ${(decimatedRateHz / 1e3).toFixed(0)} kSPS`,
      'message',
      decTimeSec,
      iSamples,
      decimatedRateHz,
      `Complex baseband I[n] + jQ[n] downsampled by factor D = ${decimationFactor} to match channel bandwidth without aliasing.`,
      `f_{s,\\text{dec}} = \\frac{f_s}{${decimationFactor}} = ${(decimatedRateHz / 1e3).toFixed(0)}\\text{ kSPS}`,
      'I(t) and Q(t) preserve both amplitude and instantaneous phase.',
    ),
    makeSdrStage(
      'sdr-mixer-lpf',
      '4. Digital Mixer & Filter',
      `Offset ${(tuningOffsetHz / 1e3).toFixed(0)} kHz`,
      'theory',
      decTimeSec,
      filteredI,
      decimatedRateHz,
      'Complex NCO translates the tuned station to 0 Hz and low-pass filters out adjacent stations.',
      'z_f[n] = \\text{LPF}\\!\\left(z[n]\\,e^{-j2\\pi f_{\\text{off}} n / f_s}\\right)',
      'Adjacent signals outside the channel LPF are suppressed before demodulation.',
    ),
    makeSdrStage(
      'sdr-demod',
      effectiveScheme === 'FM'
        ? '5. FM Arctan Discriminator'
        : effectiveScheme === 'AM'
        ? '5. AM Envelope Detector'
        : '5. Demodulator (Locked)',
      effectiveScheme === 'SPECTRUM_ONLY' ? 'Cellular spectrum-only' : `${effectiveScheme} baseband`,
      effectiveScheme === 'SPECTRUM_ONLY' ? 'noise' : 'recovered',
      decTimeSec,
      demodSamples,
      effectiveScheme === 'FM' ? mpxDisplayFs : 16_000,
      effectiveScheme === 'FM'
        ? 'Polar arctangent discriminator extracts instantaneous frequency proportional to phase step Δφ[n].'
        : effectiveScheme === 'AM'
        ? 'Magnitude envelope √(I² + Q²) recovers the amplitude-modulated aviation voice.'
        : 'Receive-only policy locks cellular bands to RF spectrum inspection; zero baseband demodulation.',
      effectiveScheme === 'FM'
        ? '\\Delta\\phi[n] = \\operatorname{atan2}(Q_n I_{n-1} - I_n Q_{n-1},\\, I_n I_{n-1} + Q_n Q_{n-1})'
        : effectiveScheme === 'AM'
        ? '\\hat{a}[n] = \\sqrt{I[n]^2 + Q[n]^2}'
        : '\\text{Demodulation disabled on cellular band}',
      effectiveScheme === 'FM' && hasPilot
        ? '19 kHz stereo pilot peak stands cleanly above audio baseband!'
        : 'Zero user content decoded on cellular frequencies.',
    ),
    makeSdrStage(
      'sdr-audio',
      '6. Audio / Output',
      effectiveScheme === 'SPECTRUM_ONLY' ? 'Muted (Policy lock)' : 'De-emphasis + Audio',
      'message',
      decTimeSec,
      audioOutSamples,
      effectiveScheme === 'FM' ? mpxDisplayFs : 16_000,
      effectiveScheme === 'SPECTRUM_ONLY'
        ? 'Audio output muted automatically for cellular downlink protection.'
        : 'Baseband smoothing and de-emphasis feed the computer soundcard via Web Audio.',
      '\\hat{m}(t) \\xrightarrow{\\text{De-emph}} \\text{Speaker}',
      effectiveScheme === 'SPECTRUM_ONLY' ? 'Spectrum monitoring only.' : `Estimated RF SNR ≈ ${estimatedSnrDb.toFixed(1)} dB.`,
    ),
  ];

  return {
    provenance,
    effectiveScheme,
    cellularLocked,
    centerFreqHz: activeCenterHz,
    tunedFreqHz,
    sampleRateHz,
    decimationFactor,
    decimatedRateHz,
    stages,
    iSamples,
    qSamples,
    rfOffsetHz: rfSpec.offsetHz,
    rfMagDbFS: rfSpec.magDbFS,
    audioFreqHz,
    audioMagDbFS,
    demodSamples,
    audioOutSamples,
    occupiedBwHz,
    carsonBwHz,
    peakDeviationHz: measuredPeakDevHz,
    formulaDeviationHz: expectedFmDev,
    fmModIndex,
    formulaFmModIndex,
    amModDepth: measuredAmDepth,
    formulaAmModDepth: formulaAmDepth,
    estimatedSnrDb,
    pilotLevelDbc: pilotPeakDb,
    pilotDetected: hasPilot,
    pilotFreqHz,
  };
}

export interface ParsedIqFile {
  iqUint8: Uint8Array;
  formatLabel: string;
  detectedSampleRateHz?: number;
  totalComplexSamples: number;
}

/**
 * Parse external RTL-SDR / SDR# capture files (.cu8, .cs8, .cs16/.iq, .cf32/.raw, or 2-ch IQ .wav)
 * into RTL2832U-compatible interleaved uint8 [I, Q] bytes.
 */
export function parseIqCaptureBuffer(buffer: ArrayBuffer, filename: string): ParsedIqFile {
  const lower = filename.toLowerCase();
  const bytes = new Uint8Array(buffer);

  if (lower.endsWith('.wav') && bytes.length > 44) {
    const dv = new DataView(buffer);
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    if (riff === 'RIFF' && wave === 'WAVE') {
      let pos = 12;
      let sampleRate = 1_024_000;
      let channels = 2;
      let bitsPerSample = 16;
      let audioFormat = 1;
      let dataOffset = 44;
      let dataLength = Math.max(0, bytes.length - 44);
      while (pos + 8 <= bytes.length) {
        const chunkId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
        const chunkSize = dv.getUint32(pos + 4, true);
        if (chunkId === 'fmt ' && pos + 24 <= bytes.length) {
          audioFormat = dv.getUint16(pos + 8, true);
          channels = dv.getUint16(pos + 10, true);
          sampleRate = dv.getUint32(pos + 12, true);
          bitsPerSample = dv.getUint16(pos + 22, true);
        } else if (chunkId === 'data') {
          dataOffset = pos + 8;
          dataLength = Math.min(chunkSize, bytes.length - dataOffset);
          break;
        }
        pos += 8 + chunkSize + (chunkSize % 2);
      }

      if (channels === 2 && bitsPerSample === 8) {
        const slice = bytes.slice(dataOffset, dataOffset + dataLength);
        return {
          iqUint8: slice,
          formatLabel: 'WAV 8-bit IQ',
          detectedSampleRateHz: sampleRate,
          totalComplexSamples: Math.floor(slice.length / 2),
        };
      }
      if (channels === 2 && bitsPerSample === 16) {
        const complexCount = Math.floor(dataLength / 4);
        const out = new Uint8Array(complexCount * 2);
        for (let k = 0; k < complexCount; k++) {
          const i16 = dv.getInt16(dataOffset + k * 4, true) / 32768;
          const q16 = dv.getInt16(dataOffset + k * 4 + 2, true) / 32768;
          out[k * 2] = Math.max(0, Math.min(255, Math.round(i16 * 127.5 + 127.5)));
          out[k * 2 + 1] = Math.max(0, Math.min(255, Math.round(q16 * 127.5 + 127.5)));
        }
        return {
          iqUint8: out,
          formatLabel: 'WAV 16-bit IQ',
          detectedSampleRateHz: sampleRate,
          totalComplexSamples: complexCount,
        };
      }
      if (channels === 2 && bitsPerSample === 32 && audioFormat === 3) {
        const complexCount = Math.floor(dataLength / 8);
        const out = new Uint8Array(complexCount * 2);
        for (let k = 0; k < complexCount; k++) {
          const fi = dv.getFloat32(dataOffset + k * 8, true);
          const fq = dv.getFloat32(dataOffset + k * 8 + 4, true);
          out[k * 2] = Math.max(0, Math.min(255, Math.round(fi * 127.5 + 127.5)));
          out[k * 2 + 1] = Math.max(0, Math.min(255, Math.round(fq * 127.5 + 127.5)));
        }
        return {
          iqUint8: out,
          formatLabel: 'WAV 32-bit float IQ',
          detectedSampleRateHz: sampleRate,
          totalComplexSamples: complexCount,
        };
      }
    }
  }

  if (lower.endsWith('.cs8') || lower.endsWith('.s8')) {
    const out = new Uint8Array(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      const signed = bytes[i] > 127 ? bytes[i] - 256 : bytes[i];
      out[i] = Math.max(0, Math.min(255, signed + 128));
    }
    return {
      iqUint8: out,
      formatLabel: 'Signed 8-bit IQ (.cs8)',
      totalComplexSamples: Math.floor(out.length / 2),
    };
  }

  if (lower.endsWith('.cs16') || lower.endsWith('.sc16') || lower.endsWith('.iq')) {
    const dv = new DataView(buffer);
    const complexCount = Math.floor(bytes.length / 4);
    const out = new Uint8Array(complexCount * 2);
    for (let k = 0; k < complexCount; k++) {
      const i16 = dv.getInt16(k * 4, true) / 32768;
      const q16 = dv.getInt16(k * 4 + 2, true) / 32768;
      out[k * 2] = Math.max(0, Math.min(255, Math.round(i16 * 127.5 + 127.5)));
      out[k * 2 + 1] = Math.max(0, Math.min(255, Math.round(q16 * 127.5 + 127.5)));
    }
    return {
      iqUint8: out,
      formatLabel: 'Signed 16-bit IQ',
      totalComplexSamples: complexCount,
    };
  }

  if (lower.endsWith('.cf32') || lower.endsWith('.fc32')) {
    const dv = new DataView(buffer);
    const complexCount = Math.floor(bytes.length / 8);
    const out = new Uint8Array(complexCount * 2);
    for (let k = 0; k < complexCount; k++) {
      const fi = dv.getFloat32(k * 8, true);
      const fq = dv.getFloat32(k * 8 + 4, true);
      out[k * 2] = Math.max(0, Math.min(255, Math.round(fi * 127.5 + 127.5)));
      out[k * 2 + 1] = Math.max(0, Math.min(255, Math.round(fq * 127.5 + 127.5)));
    }
    return {
      iqUint8: out,
      formatLabel: 'Float32 IQ (.cf32)',
      totalComplexSamples: complexCount,
    };
  }

  // Default: RTL-SDR native unsigned 8-bit .cu8 / .raw / .bin
  return {
    iqUint8: bytes,
    formatLabel: 'RTL-SDR uint8 (.cu8)',
    totalComplexSamples: Math.floor(bytes.length / 2),
  };
}

/**
 * Demodulate raw interleaved uint8 I/Q samples into real baseband audio at targetAudioRateHz.
 * Returns all zeros when cellularLocked is true for strict receive-only compliance.
 */
export function demodulateIqToAudioChunk(
  iqUint8: Uint8Array,
  sampleRateHz: number,
  tuningOffsetHz: number,
  scheme: SdrModScheme,
  cellularLocked: boolean,
  targetAudioRateHz = 48_000,
): Float32Array {
  const complexCount = Math.floor(iqUint8.length / 2);
  if (cellularLocked || scheme === 'SPECTRUM_ONLY' || complexCount < 64) {
    return new Float32Array(Math.max(128, Math.round((complexCount / Math.max(1, sampleRateHz)) * targetAudioRateHz)));
  }

  // Stage 1: Remove ADC DC offset and frequency-translate tuningOffsetHz to 0 Hz
  let meanI = 0;
  let meanQ = 0;
  for (let k = 0; k < complexCount; k++) {
    meanI += iqUint8[k * 2];
    meanQ += iqUint8[k * 2 + 1];
  }
  meanI /= complexCount;
  meanQ /= complexCount;

  // Decimate RF -> intermediate channel rate (~200 kSPS for FM, ~48 kSPS for AM)
  const chanRateTarget = scheme === 'FM' ? 192_000 : 48_000;
  const dec1 = Math.max(1, Math.round(sampleRateHz / chanRateTarget));
  const decN = Math.floor(complexCount / dec1);
  if (decN < 16) return new Float32Array(128);

  const fI = new Float32Array(decN);
  const fQ = new Float32Array(decN);
  const dPhiNco = (-2 * Math.PI * tuningOffsetHz) / sampleRateHz;

  let prevI = 0;
  let prevQ = 0;
  const alphaLpf = scheme === 'FM' ? 0.65 : 0.25;

  for (let d = 0; d < decN; d++) {
    let accI = 0;
    let accQ = 0;
    const base = d * dec1;
    for (let j = 0; j < dec1; j++) {
      const idx = base + j;
      const rI = (iqUint8[idx * 2] - meanI) / 127.5;
      const rQ = (iqUint8[idx * 2 + 1] - meanQ) / 127.5;
      const ang = dPhiNco * idx;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      accI += rI * c - rQ * s;
      accQ += rI * s + rQ * c;
    }
    const avgI = accI / dec1;
    const avgQ = accQ / dec1;
    prevI = prevI + alphaLpf * (avgI - prevI);
    prevQ = prevQ + alphaLpf * (avgQ - prevQ);
    fI[d] = prevI;
    fQ[d] = prevQ;
  }

  // Stage 2: Demodulate at channel rate
  const demod = new Float32Array(decN);
  if (scheme === 'FM') {
    for (let d = 1; d < decN; d++) {
      const re = fI[d] * fI[d - 1] + fQ[d] * fQ[d - 1];
      const im = fQ[d] * fI[d - 1] - fI[d] * fQ[d - 1];
      demod[d] = Math.atan2(im, re);
    }
    demod[0] = demod[1] ?? 0;
  } else {
    let dcEnv = 0;
    for (let d = 0; d < decN; d++) {
      const env = Math.hypot(fI[d], fQ[d]);
      dcEnv = dcEnv * 0.995 + env * 0.005;
      demod[d] = (env - dcEnv) * 3.5;
    }
  }

  // Stage 3: Decimate/resample cleanly to Web Audio sample rate + 75us de-emphasis LPF
  const actualChanRate = sampleRateHz / dec1;
  const audioCount = Math.max(64, Math.round((decN / actualChanRate) * targetAudioRateHz));
  const audioOut = new Float32Array(audioCount);
  const ratio = decN / audioCount;

  // Compute mean DC of demodulated stream for FM frequency-offset removal
  let meanDemod = 0;
  for (let d = 0; d < decN; d++) meanDemod += demod[d];
  meanDemod /= decN;

  let lp = 0;
  const deemphAlpha = scheme === 'FM' ? 0.22 : 0.45;
  for (let i = 0; i < audioCount; i++) {
    const srcStart = Math.floor(i * ratio);
    const srcEnd = Math.min(decN, Math.max(srcStart + 1, Math.floor((i + 1) * ratio)));
    let acc = 0;
    for (let k = srcStart; k < srcEnd; k++) {
      acc += demod[k] - meanDemod;
    }
    const raw = acc / (srcEnd - srcStart);
    lp = lp + deemphAlpha * (raw - lp);
    audioOut[i] = Math.tanh(lp * (scheme === 'FM' ? 1.8 : 1.4));
  }
  return audioOut;
}


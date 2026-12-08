import type { SignalRole } from '../constants/palette';
import { TOPIC_GROUPS } from '../constants/topics';
import type { LevelStagePoint } from '../components/plots/LevelDiagramPlot';
import { computeStageSpectrum } from './amplitudeModulation';
import { computeHilbertTransform } from './dsp';
import { applyFrequencyDomainFilter, computeSamplePowerW } from './fundamentals';

export const K_BOLTZMANN = 1.380649e-23;
export const C_LIGHT_M_S = 299792458;

export interface TypicalParamBadge {
  label: string;
  value: string;
  note?: string;
}

export interface StageMeasurement {
  label: string;
  value: string;
  unit?: string;
}

export interface StageTopicLink {
  topicId: string;
  role: 'direct' | 'supporting';
  note?: string;
}

export interface StageTraceSpec {
  label: string;
  role: SignalRole;
  samples: Float32Array;
  dashed?: boolean;
}

export interface StageSpecTrace {
  label: string;
  role: SignalRole;
  magValues: Float32Array;
  dashed?: boolean;
}

export type StageExtraVisualKind =
  | 'polar-antenna'
  | 'agc-loop'
  | 'rc-envelope-guide'
  | 'bessel-bars'
  | 'constant-envelope'
  | 'mpx-breakdown'
  | 'deemphasis-compare'
  | 'tv-frame-pair'
  | 'tv-scanline'
  | 'vsb-nyquist'
  | 'crystal-filter'
  | 'hf-pa-linearity';

export interface StageDescriptor {
  index: number;
  id: string;
  shortLabel: string;
  title: string;
  section: 'source' | 'transmitter' | 'channel' | 'receiver' | 'destination';
  purpose: string;
  relatedTopics: StageTopicLink[];
}

export interface EndToEndStageData {
  index: number; // 1-based stage number
  id: string;
  shortLabel: string;
  title: string;
  section: 'source' | 'transmitter' | 'channel' | 'receiver' | 'destination';
  purpose: string;
  inputSignalName: string;
  operationPerformed: string;
  outputSignalName: string;
  formulaTex: string;
  derivationTex?: string;
  measurements: StageMeasurement[];
  relatedTopics: StageTopicLink[];
  builtInTheoryNote?: string;
  warnings?: string[];
  timeAxisSec: Float32Array;
  timeTraces: StageTraceSpec[];
  envelopeUpper?: Float32Array;
  envelopeLower?: Float32Array;
  timePlotTitle?: string;
  timeWindowSamples?: number;
  freqHz: Float32Array;
  specTraces: StageSpecTrace[];
  specPlotTitle?: string;
  specMinFreqHz?: number;
  specMaxFreqHz: number;
  bandwidthBracketHz?: [number, number];
  specAnnotations?: { x: number; y: number; label: string }[];
  hasSpectrum?: boolean;
  extraVisualKind?: StageExtraVisualKind;
  extraVisualData?: Record<string, unknown>;
}

export interface SignalLevelNode extends LevelStagePoint {
  gainOrLossDb: number;
  nfDb: number;
  snrDb: number;
  note: string;
}

export interface TopicAccountEntry {
  topicId: string;
  topicTitle: string;
  groupLabel: string;
  coverageKind: 'direct' | 'supporting' | 'other-system';
  stageNumbers: number[];
  stageTitles: string[];
  roleDescription: string;
  otherSystemLabel?: string;
}

export interface BeforeAfterComparison {
  timeAxisSec: Float32Array;
  originalMono: Float32Array;
  recoveredMono: Float32Array;
  errorMono: Float32Array;
  originalRight?: Float32Array;
  recoveredRight?: Float32Array;
  errorRight?: Float32Array;
  freqHz: Float32Array;
  origSpecV: Float32Array;
  recSpecV: Float32Array;
  rightOrigSpecV?: Float32Array;
  rightRecSpecV?: Float32Array;
  specMaxFreqHz: number;
  measuredGainRatio: number;
  dcOffsetRemovedV: number;
  lagSamples: number;
  inputSnrDb: number;
  ifSnrDb: number;
  outputSnrDb: number;
  rightOutputSnrDb?: number;
  distortionPct: number;
  correlation: number;
  explanationNote: string;
}

export interface ComplexEnvelopeData {
  timeAxisSec: Float32Array;
  iSamples: Float32Array;
  qSamples: Float32Array;
  amplitudeEnv: Float32Array;
  phaseRad: Float32Array;
  maxRangeV: number;
  summaryNote: string;
}

export interface EndToEndSystemResult {
  systemId: 'am-broadcast' | 'fm-broadcast-stereo' | 'analog-tv' | 'hf-ssb';
  systemTitle: string;
  realCarrierLabel: string;
  realChannelSpacingLabel: string;
  realIfLabel: string;
  realModulationSummary: string;
  simSampleRateHz: number;
  simDurationMs: number;
  stages: EndToEndStageData[];
  linkLevels: SignalLevelNode[];
  inputThermalNoiseDbm: number;
  totalCascadeNfDb: number;
  finalRfSnrDb: number;
  demodOutputSnrDb: number;
  propagationModelNote: string;
  beforeAfter: BeforeAfterComparison;
  iqView: ComplexEnvelopeData;
  topicAccount: TopicAccountEntry[];
  audioPlaybackSampleRateHz: number;
  originalAudioLeft: Float32Array;
  recoveredAudioLeft: Float32Array;
  originalAudioRight?: Float32Array;
  recoveredAudioRight?: Float32Array;
}

export interface CascadeStageInput {
  stageName: string;
  gainDb: number;
  nfDb: number;
  /** Optional stage-added external noise floor (dBm), e.g., atmospheric noise at Rx antenna */
  externalNoiseDbm?: number;
  note: string;
}

/**
 * Computes exact cascaded signal power (dBm), thermal/external noise power (dBm),
 * Friis noise figure across active receiver stages, and SNR at every link block.
 */
export function computeLinkAndFriisCascade(options: {
  initialPowerDbm: number;
  bandwidthHz: number;
  tempK?: number;
  stages: CascadeStageInput[];
  rfCascadeStartIdx: number;
}): {
  nodes: SignalLevelNode[];
  inputThermalNoiseDbm: number;
  totalCascadeNfDb: number;
  finalSnrDb: number;
} {
  const { initialPowerDbm, bandwidthHz, tempK = 290, stages, rfCascadeStartIdx } = options;
  const bw = Math.max(100, bandwidthHz);
  const ktbWatts = K_BOLTZMANN * tempK * bw;
  const inputThermalNoiseDbm = 10 * Math.log10(ktbWatts * 1000);

  let sigDbm = initialPowerDbm;
  let noiseWatts = ktbWatts;
  let rxCumGainLin = 1;
  let rxTotalF = 1;
  let rxStarted = false;

  const nodes: SignalLevelNode[] = [];

  for (let i = 0; i < stages.length; i++) {
    const st = stages[i];
    sigDbm += st.gainDb;
    const gLin = Math.pow(10, st.gainDb / 10);

    // Signal-independent noise propagates through gain, plus NF noise (and optional external sky/man-made noise)
    noiseWatts *= gLin;
    const fLin = Math.pow(10, Math.max(0, st.nfDb) / 10);
    if (st.nfDb > 0) {
      // Output-referred added thermal noise for stage at T0=290K: (F - 1) * kTB * G
      noiseWatts += (fLin - 1) * ktbWatts * gLin;
    }
    if (st.externalNoiseDbm !== undefined) {
      noiseWatts += Math.pow(10, (st.externalNoiseDbm - 30) / 10);
    }

    if (i >= rfCascadeStartIdx) {
      if (!rxStarted) {
        rxTotalF = fLin;
        rxStarted = true;
      } else {
        rxTotalF += (fLin - 1) / Math.max(1e-12, rxCumGainLin);
      }
      rxCumGainLin *= gLin;
    }

    const noiseFloorDbm = 10 * Math.log10(Math.max(1e-22, noiseWatts) * 1000);
    const snrDb = sigDbm - noiseFloorDbm;

    nodes.push({
      stageName: st.stageName,
      signalDbm: Number(sigDbm.toFixed(2)),
      noiseFloorDbm: Number(noiseFloorDbm.toFixed(2)),
      gainOrLossDb: Number(st.gainDb.toFixed(2)),
      nfDb: Number(st.nfDb.toFixed(2)),
      snrDb: Number(snrDb.toFixed(2)),
      note: st.note,
    });
  }

  const totalCascadeNfDb = 10 * Math.log10(Math.max(1, rxTotalF));
  const finalSnrDb = nodes[nodes.length - 1]?.snrDb ?? 0;

  return {
    nodes,
    inputThermalNoiseDbm: Number(inputThermalNoiseDbm.toFixed(2)),
    totalCascadeNfDb: Number(totalCascadeNfDb.toFixed(2)),
    finalSnrDb: Number(finalSnrDb.toFixed(2)),
  };
}

export type EndToEndMediaSource = 'speech' | 'music' | 'test-tone' | 'audio-file';

/**
 * Generates realistic baseband speech-like, music-like, calibrated test-tone,
 * or resampled uploaded audio waveforms cleanly within nominal baseband bandwidth.
 */
export function synthesizeProgramSignal(options: {
  sourceKind: EndToEndMediaSource;
  followSignalTone: boolean;
  sampleCount: number;
  sampleRateHz: number;
  toneFreqHz: number;
  amplitudeV: number;
  channel?: 'left' | 'right' | 'mono';
  customSamples?: Float32Array | null;
}): Float32Array {
  const {
    sourceKind,
    followSignalTone,
    sampleCount,
    sampleRateHz,
    toneFreqHz,
    amplitudeV,
    channel = 'mono',
    customSamples = null,
  } = options;

  const out = new Float32Array(sampleCount);

  if (followSignalTone || sourceKind === 'test-tone') {
    const f = channel === 'right' ? toneFreqHz * 1.25 : toneFreqHz;
    for (let i = 0; i < sampleCount; i++) {
      out[i] = amplitudeV * Math.cos(2 * Math.PI * f * (i / sampleRateHz));
    }
    return out;
  }

  if (sourceKind === 'audio-file' && customSamples && customSamples.length > 16) {
    // Stretch or loop uploaded audio cleanly across sample window
    const step = customSamples.length / sampleCount;
    let peak = 1e-6;
    for (let i = 0; i < sampleCount; i++) {
      const idx = Math.min(customSamples.length - 1, Math.floor(i * step));
      const v = customSamples[idx];
      out[i] = v;
      if (Math.abs(v) > peak) peak = Math.abs(v);
    }
    const scale = amplitudeV / peak;
    for (let i = 0; i < sampleCount; i++) out[i] *= scale;
    return out;
  }

  if (sourceKind === 'speech') {
    // Realistic speech-like cadence: pitch F0 (~145 Hz) with formant harmonics (435, 870, 1450, 2320 Hz)
    // and syllable amplitude envelope
    const pitch = channel === 'right' ? 162 : 145;
    for (let i = 0; i < sampleCount; i++) {
      const t = i / sampleRateHz;
      const env =
        0.55 +
        0.45 *
          (0.65 * Math.sin(2 * Math.PI * 18 * t + 0.3) +
            0.35 * Math.cos(2 * Math.PI * 34 * t));
      const glottal =
        0.42 * Math.sin(2 * Math.PI * pitch * t) +
        0.34 * Math.sin(2 * Math.PI * (pitch * 3) * t + 0.25) +
        0.24 * Math.sin(2 * Math.PI * (pitch * 6) * t + 0.8) +
        0.14 * Math.sin(2 * Math.PI * (pitch * 10) * t - 0.4);
      out[i] = amplitudeV * 0.78 * Math.max(0.15, env) * glottal;
    }
    return out;
  }

  // Rich stereo/mono music chord progression
  const base = channel === 'right' ? Math.max(220, toneFreqHz * 0.75) : Math.max(200, toneFreqHz * 0.625);
  for (let i = 0; i < sampleCount; i++) {
    const t = i / sampleRateHz;
    const phraseEnv = 0.78 + 0.22 * Math.cos(2 * Math.PI * 16 * t + (channel === 'right' ? 1.1 : 0));
    const chord =
      channel === 'right'
        ? 0.46 * Math.cos(2 * Math.PI * base * t) +
          0.31 * Math.cos(2 * Math.PI * (base * 1.498) * t + 0.35) +
          0.18 * Math.cos(2 * Math.PI * (base * 2.24) * t - 0.5) +
          0.11 * Math.cos(2 * Math.PI * (base * 3.1) * t)
        : 0.48 * Math.cos(2 * Math.PI * base * t) +
          0.29 * Math.cos(2 * Math.PI * (base * 1.25) * t - 0.25) +
          0.19 * Math.cos(2 * Math.PI * (base * 2.0) * t + 0.4) +
          0.10 * Math.cos(2 * Math.PI * (base * 3.5) * t);
    out[i] = amplitudeV * phraseEnv * chord;
  }
  return out;
}

/**
 * Computes honest before-and-after alignment accounting only for known constant gain,
 * DC offset, and small integer filter propagation delay (without hiding real nonlinear
 * distortion, noise, or clipping).
 */
export function evaluateBeforeAfterComparison(options: {
  timeAxisSec: Float32Array;
  originalMono: Float32Array;
  recoveredMono: Float32Array;
  originalRight?: Float32Array;
  recoveredRight?: Float32Array;
  sampleRateHz: number;
  specMaxFreqHz: number;
  inputSnrDb: number;
  ifSnrDb: number;
  explanationNote: string;
}): BeforeAfterComparison {
  const {
    timeAxisSec,
    originalMono,
    recoveredMono,
    originalRight,
    recoveredRight,
    sampleRateHz,
    specMaxFreqHz,
    inputSnrDb,
    ifSnrDb,
    explanationNote,
  } = options;

  const n = Math.min(originalMono.length, recoveredMono.length);
  const s0 = Math.floor(n * 0.14);
  const s1 = Math.floor(n * 0.88);
  const len = Math.max(16, s1 - s0);

  let recMean = 0;
  let origMean = 0;
  for (let i = s0; i < s1; i++) {
    recMean += recoveredMono[i];
    origMean += originalMono[i];
  }
  recMean /= len;
  origMean /= len;

  // Bounded physical filter/RC delay search (up to ~1.5 ms)
  const maxLag = Math.min(120, Math.max(12, Math.floor(sampleRateHz * 0.0015)), Math.floor(len * 0.15));
  const margin = maxLag + 2;
  let bestLag = 0;
  let bestCorr = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag += 4) {
    let dot = 0;
    for (let i = s0 + margin; i < s1 - margin; i++) {
      dot += (originalMono[i] - origMean) * (recoveredMono[i + lag] - recMean);
    }
    if (dot > bestCorr) {
      bestCorr = dot;
      bestLag = lag;
    }
  }
  const coarseLag = bestLag;
  for (let lag = Math.max(-maxLag, coarseLag - 4); lag <= Math.min(maxLag, coarseLag + 4); lag++) {
    let dot = 0;
    for (let i = s0 + margin; i < s1 - margin; i++) {
      dot += (originalMono[i] - origMean) * (recoveredMono[i + lag] - recMean);
    }
    if (dot > bestCorr) {
      bestCorr = dot;
      bestLag = lag;
    }
  }

  let dot = 0;
  let origPow = 0;
  let recPow = 0;
  for (let i = s0 + margin; i < s1 - margin; i++) {
    const o = originalMono[i] - origMean;
    const r = recoveredMono[i + bestLag] - recMean;
    dot += o * r;
    origPow += o * o;
    recPow += r * r;
  }

  const gain = origPow > 1e-12 ? Math.max(1e-4, dot / origPow) : 1;
  const correlation =
    origPow > 1e-12 && recPow > 1e-12
      ? Math.max(-1, Math.min(1, dot / Math.sqrt(origPow * recPow)))
      : 0;

  const errorMono = new Float32Array(n);
  const recAligned = new Float32Array(n);
  let errPow = 0;
  let count = 0;

  for (let i = 0; i < n; i++) {
    const srcIdx = Math.max(0, Math.min(n - 1, i + bestLag));
    const alignedVal = (recoveredMono[srcIdx] - recMean) / gain;
    recAligned[i] = alignedVal;
    const err = alignedVal - (originalMono[i] - origMean);
    errorMono[i] = err;
    if (i >= s0 + margin && i < s1 - margin) {
      errPow += err * err;
      count++;
    }
  }

  const meanOrigPow = origPow / Math.max(1, s1 - s0 - 2 * margin);
  const meanErrPow = Math.max(1e-12, errPow / Math.max(1, count));
  const outputSnrDb = Math.max(-10, Math.min(55, 10 * Math.log10(meanOrigPow / meanErrPow)));
  const distortionPct = Math.min(100, Math.sqrt(meanErrPow / Math.max(1e-10, meanOrigPow)) * 100);

  let errorRight: Float32Array | undefined;
  let rightOutputSnrDb: number | undefined;
  let rightAligned: Float32Array | undefined;
  if (originalRight && recoveredRight) {
    errorRight = new Float32Array(n);
    rightAligned = new Float32Array(n);
    let rMean = 0;
    let oRMean = 0;
    for (let i = s0; i < s1; i++) {
      rMean += recoveredRight[i];
      oRMean += originalRight[i];
    }
    rMean /= len;
    oRMean /= len;
    let dotR = 0;
    let oRPow = 0;
    for (let i = s0 + margin; i < s1 - margin; i++) {
      const o = originalRight[i] - oRMean;
      const r = recoveredRight[i + bestLag] - rMean;
      dotR += o * r;
      oRPow += o * o;
    }
    const gainR = oRPow > 1e-12 ? Math.max(1e-4, dotR / oRPow) : gain;
    let errRPow = 0;
    for (let i = 0; i < n; i++) {
      const srcIdx = Math.max(0, Math.min(n - 1, i + bestLag));
      const a = (recoveredRight[srcIdx] - rMean) / gainR;
      rightAligned[i] = a;
      const err = a - (originalRight[i] - oRMean);
      errorRight[i] = err;
      if (i >= s0 + margin && i < s1 - margin) errRPow += err * err;
    }
    const meanORPow = oRPow / Math.max(1, s1 - s0 - 2 * margin);
    const meanErrRPow = Math.max(1e-12, errRPow / Math.max(1, count));
    rightOutputSnrDb =
      meanORPow > 1e-6 ? Math.max(-10, Math.min(55, 10 * Math.log10(meanORPow / meanErrRPow))) : outputSnrDb;
  }

  const specOrig = computeStageSpectrum(originalMono, sampleRateHz);
  const specRec = computeStageSpectrum(recAligned, sampleRateHz);

  let rightOrigSpecV: Float32Array | undefined;
  let rightRecSpecV: Float32Array | undefined;
  if (originalRight && rightAligned) {
    rightOrigSpecV = computeStageSpectrum(originalRight, sampleRateHz).magV;
    rightRecSpecV = computeStageSpectrum(rightAligned, sampleRateHz).magV;
  }

  return {
    timeAxisSec,
    originalMono,
    recoveredMono: recAligned,
    errorMono,
    originalRight,
    recoveredRight: rightAligned,
    errorRight,
    freqHz: specOrig.freqHz,
    origSpecV: specOrig.magV,
    recSpecV: specRec.magV,
    rightOrigSpecV,
    rightRecSpecV,
    specMaxFreqHz,
    measuredGainRatio: Number(gain.toFixed(3)),
    dcOffsetRemovedV: Number(recMean.toFixed(4)),
    lagSamples: bestLag,
    inputSnrDb: Number(inputSnrDb.toFixed(1)),
    ifSnrDb: Number(ifSnrDb.toFixed(1)),
    outputSnrDb: Number(outputSnrDb.toFixed(1)),
    rightOutputSnrDb: rightOutputSnrDb !== undefined ? Number(rightOutputSnrDb.toFixed(1)) : undefined,
    distortionPct: Number(distortionPct.toFixed(2)),
    correlation: Number(correlation.toFixed(4)),
    explanationNote,
  };
}

/**
 * Generates an analytic polar pattern (dipole / vertical antenna azimuthal or elevation slice)
 * normalized to maxRadius.
 */
export function buildAntennaPolarPattern(patternKind: 'vertical-monopole' | 'half-wave-dipole', maxGainNorm = 1): {
  anglesRad: number[];
  radii: number[];
} {
  const anglesRad: number[] = [];
  const radii: number[] = [];
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    anglesRad.push(theta);
    let r = maxGainNorm;
    if (patternKind === 'half-wave-dipole') {
      // Classic figure-8 E-plane dipole radiation pattern |cos((pi/2)cos(theta)) / sin(theta)|
      const s = Math.sin(theta);
      if (Math.abs(s) < 1e-4) {
        r = 0;
      } else {
        r = maxGainNorm * Math.abs(Math.cos((Math.PI / 2) * Math.cos(theta)) / s);
      }
    } else {
      // Omnidirectional azimuth pattern with slight realistic tower mounting ripple
      r = maxGainNorm * (0.94 + 0.06 * Math.cos(2 * theta));
    }
    radii.push(Math.min(maxGainNorm, r));
  }
  return { anglesRad, radii };
}

/**
 * Generates the Account Panel list covering EVERY existing theoretical/syllabus topic
 * dynamically from TOPIC_GROUPS and the current system's stage metadata.
 */
export function buildTopicAccountEntries(
  stages: EndToEndStageData[],
  otherSystemByTopicId: Record<string, { systemName: string; roleDescription: string }>,
): TopicAccountEntry[] {
  const entries: TopicAccountEntry[] = [];

  for (const group of TOPIC_GROUPS) {
    if (group.id === 'real-life-systems') continue;
    for (const topic of group.topics) {
      const matchedStages = stages.filter((st) =>
        st.relatedTopics.some((rt) => rt.topicId === topic.id),
      );
      if (matchedStages.length > 0) {
        const hasDirect = matchedStages.some((st) =>
          st.relatedTopics.some((rt) => rt.topicId === topic.id && rt.role === 'direct'),
        );
        const notes = matchedStages
          .map((st) => st.relatedTopics.find((rt) => rt.topicId === topic.id)?.note)
          .filter(Boolean);
        entries.push({
          topicId: topic.id,
          topicTitle: topic.title,
          groupLabel: group.label,
          coverageKind: hasDirect ? 'direct' : 'supporting',
          stageNumbers: matchedStages.map((s) => s.index),
          stageTitles: matchedStages.map((s) => `Stage ${s.index}: ${s.shortLabel}`),
          roleDescription: notes[0] ?? topic.summary,
        });
      } else {
        const other = otherSystemByTopicId[topic.id];
        entries.push({
          topicId: topic.id,
          topicTitle: topic.title,
          groupLabel: group.label,
          coverageKind: 'other-system',
          stageNumbers: [],
          stageTitles: [],
          otherSystemLabel: other?.systemName ?? 'Other real-life broadcast system',
          roleDescription: other?.roleDescription ?? topic.summary,
        });
      }
    }
  }

  return entries;
}

/**
 * Resamples audio array linearly to standard 44.1 kHz or target audio rate for clear Web Audio playback.
 */
export function buildAudiblePreviewBuffer(
  samples: Float32Array,
  simSampleRateHz: number,
  targetAudioRateHz = 44100,
  durationSec = 1.6,
): Float32Array {
  const outLen = Math.max(1024, Math.floor(targetAudioRateHz * durationSec));
  const out = new Float32Array(outLen);
  if (samples.length < 32) return out;

  const srcLen = samples.length;
  const trimStart = Math.floor(srcLen * 0.12);
  const trimEnd = Math.max(trimStart + 32, Math.floor(srcLen * 0.88));
  const span = trimEnd - trimStart;
  const ratio = Math.max(0.05, simSampleRateHz / targetAudioRateHz);
  const loopPeriodOut = Math.max(32, span / ratio);
  const fadeOutSamples = Math.min(48, Math.floor(loopPeriodOut * 0.08));

  for (let i = 0; i < outLen; i++) {
    const posOut = i % loopPeriodOut;
    const srcPos = posOut * ratio;
    const idx0 = Math.floor(srcPos) % span;
    const idx1 = (idx0 + 1) % span;
    const frac = srcPos - Math.floor(srcPos);
    const raw = samples[trimStart + idx0] * (1 - frac) + samples[trimStart + idx1] * frac;

    let win = 1;
    if (posOut < fadeOutSamples) win = posOut / Math.max(1, fadeOutSamples);
    else if (posOut > loopPeriodOut - fadeOutSamples) {
      win = (loopPeriodOut - posOut) / Math.max(1, fadeOutSamples);
    }
    out[i] = raw * Math.max(0, Math.min(1, win));
  }
  return out;
}

export function applySimpleButterworthLp(
  samples: Float32Array,
  sampleRateHz: number,
  cutoffHz: number,
  order = 6,
): Float32Array {
  const cut = Math.max(50, cutoffHz);
  return applyFrequencyDomainFilter(samples, sampleRateHz, (f) => {
    const r = Math.abs(f) / cut;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, order)), im: 0 };
  });
}

export function measureStageStats(samples: Float32Array): { rmsV: number; peakV: number; powerW: number } {
  const powerW = computeSamplePowerW(samples);
  let peakV = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peakV) peakV = a;
  }
  return {
    rmsV: Math.sqrt(Math.max(0, powerW)),
    peakV,
    powerW,
  };
}

export function hilbertTransformArray(samples: Float32Array): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(samples, out, wRe, wIm);
  return out;
}

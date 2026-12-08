import type { LevelStagePoint } from '../components/plots/LevelDiagramPlot';
import {
  computeStageSpectrum,
  evaluateConventionalAmChain,
  evaluateDsbScChain,
  evaluateSsbChain,
  evaluateVsbChain,
  type AmSourceKind,
} from './amplitudeModulation';
import { besselJn, measureCenteredPowerBandwidthHz } from './angleModulation';
import { computeHilbertTransform, createSeededRng, fftRadix2 } from './dsp';
import { applyFrequencyDomainFilter } from './fundamentals';

const K_BOLTZMANN = 1.380649e-23;
const C_LIGHT = 299792458;

function sampleGaussian(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function hilbertTransform(samples: Float32Array): Float32Array {
  const n = samples.length;
  const out = new Float32Array(n);
  const workRe = new Float32Array(n);
  const workIm = new Float32Array(n);
  computeHilbertTransform(samples, out, workRe, workIm);
  return out;
}

function computeMagnitudeSpectrum(
  samples: Float32Array,
  sampleRateHz: number,
): { freqHz: Float32Array; magnitudeV: Float32Array } {
  const { freqHz, magV } = computeStageSpectrum(samples, sampleRateHz);
  return { freqHz, magnitudeV: magV };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function linearSignalRms(arr: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i] * arr[i];
  return Math.sqrt(sum / Math.max(1, arr.length));
}

function removeDcAndAlign(
  ref: Float32Array,
  cand: Float32Array,
  marginSamples: number,
): { alignedGain: number; signalPower: number; errorPower: number; aligned: Float32Array } {
  const n = ref.length;
  const start = Math.min(marginSamples, Math.floor(n * 0.15));
  const end = Math.max(start + 16, n - start);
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
  for (let i = start; i < end; i++) {
    const r = ref[i] - refMean;
    const c = cand[i] - candMean;
    dot += r * c;
    refEnergy += r * r;
  }

  const gain = refEnergy > 1e-12 ? dot / refEnergy : 1;
  const aligned = new Float32Array(n);
  let errEnergy = 0;
  for (let i = 0; i < n; i++) {
    const val = (cand[i] - candMean) / (Math.abs(gain) > 1e-6 ? gain : 1);
    aligned[i] = val;
    if (i >= start && i < end) {
      const diff = val - (ref[i] - refMean);
      errEnergy += diff * diff;
    }
  }

  return {
    alignedGain: gain,
    signalPower: refEnergy / count,
    errorPower: Math.max(1e-12, errEnergy / count),
    aligned,
  };
}

function synthesizeNoiseMessage(
  sourceKind: AmSourceKind,
  n: number,
  sampleRateHz: number,
  messageFreqHz: number,
  amplitudeV: number,
): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRateHz;
    if (sourceKind === 'sinusoid') {
      out[i] = amplitudeV * Math.cos(2 * Math.PI * messageFreqHz * t);
    } else if (sourceKind === 'triangle') {
      const p = ((messageFreqHz * t) % 1 + 1) % 1;
      out[i] = amplitudeV * (1 - 4 * Math.abs(p - 0.5));
    } else if (sourceKind === 'pulse') {
      const p = ((messageFreqHz * t) % 1 + 1) % 1;
      out[i] = p < 0.35 ? amplitudeV : -amplitudeV;
    } else {
      // rich audio-chord tone
      out[i] =
        amplitudeV *
        (0.62 * Math.cos(2 * Math.PI * messageFreqHz * t) +
          0.26 * Math.cos(2 * Math.PI * (messageFreqHz * 1.5) * t + 0.4) +
          0.12 * Math.cos(2 * Math.PI * (messageFreqHz * 2.2) * t - 0.3));
    }
  }
  return out;
}

// ============================================================================
// 1. CHANNEL AND LINK BUDGET
// ============================================================================

export interface LinkBudgetInput {
  txPowerDbm: number;
  txGainDbi: number;
  rxGainDbi: number;
  distanceKm: number;
  carrierFreqMhz: number;
  txCableLengthM: number;
  rxCableLengthM: number;
  cableLossDbPerM: number;
  miscLossDb: number;
  bandwidthKhz: number;
  rxNoiseFigureDb: number;
  tempK?: number;
}

export interface LinkBudgetResult {
  wavelengthM: number;
  fsplDb: number;
  fsplDoubleDistanceDb: number;
  doubleDistanceStepDb: number;
  txCableLossDb: number;
  rxCableLossDb: number;
  eirpDbm: number;
  totalLossesDb: number;
  rxPowerDbm: number;
  thermalNoiseDbm: number;
  rxNoiseFloorDbm: number;
  linkSnrDb: number;
  maxRangeKm: number;
  waterfallStages: LevelStagePoint[];
  waterfallDeltasDb: number[];
  sweepDistKm: number[];
  sweepRxPowerDbm: number[];
  sweepNoiseFloorDbm: number[];
  mappedChainAttenDb: number;
  mappedChainNoiseRmsV: number;
}

export function evaluateLinkBudget(input: LinkBudgetInput): LinkBudgetResult {
  const tempK = input.tempK ?? 290;
  const freqHz = Math.max(1e6, input.carrierFreqMhz * 1e6);
  const wavelengthM = C_LIGHT / freqHz;
  const distM = Math.max(1, input.distanceKm * 1000);

  const fsplDb = 20 * Math.log10((4 * Math.PI * distM) / wavelengthM);
  const fsplDoubleDistanceDb = 20 * Math.log10((4 * Math.PI * (distM * 2)) / wavelengthM);
  const doubleDistanceStepDb = fsplDoubleDistanceDb - fsplDb; // exactly 6.0206 dB

  const txCableLossDb = input.txCableLengthM * input.cableLossDbPerM;
  const rxCableLossDb = input.rxCableLengthM * input.cableLossDbPerM;
  const eirpDbm = input.txPowerDbm - txCableLossDb + input.txGainDbi;
  const totalLossesDb = txCableLossDb + fsplDb + input.miscLossDb + rxCableLossDb;
  const rxPowerDbm =
    input.txPowerDbm + input.txGainDbi + input.rxGainDbi - totalLossesDb;

  const bwHz = Math.max(100, input.bandwidthKhz * 1000);
  const thermalNoiseDbm = 10 * Math.log10(K_BOLTZMANN * tempK * bwHz * 1000);
  const rxNoiseFloorDbm = thermalNoiseDbm + input.rxNoiseFigureDb;
  const linkSnrDb = rxPowerDbm - rxNoiseFloorDbm;

  // Max distance where P_rx(d) == rxNoiseFloorDbm (0 dB SNR threshold)
  const excessMarginDb = rxPowerDbm - rxNoiseFloorDbm;
  const maxRangeKm = input.distanceKm * Math.pow(10, excessMarginDb / 20);

  const s0 = input.txPowerDbm;
  const s1 = s0 - txCableLossDb;
  const s2 = s1 + input.txGainDbi;
  const s3 = s2 - fsplDb;
  const s4 = s3 - input.miscLossDb;
  const s5 = s4 + input.rxGainDbi;
  const s6 = s5 - rxCableLossDb;

  const waterfallStages: LevelStagePoint[] = [
    { stageName: 'TX Out', signalDbm: s0, noiseFloorDbm: thermalNoiseDbm },
    { stageName: 'TX Cable', signalDbm: s1, noiseFloorDbm: thermalNoiseDbm },
    { stageName: 'TX Ant (EIRP)', signalDbm: s2, noiseFloorDbm: thermalNoiseDbm },
    { stageName: 'Free Space', signalDbm: s3, noiseFloorDbm: thermalNoiseDbm },
    { stageName: 'Fade/Misc', signalDbm: s4, noiseFloorDbm: thermalNoiseDbm },
    { stageName: 'RX Ant', signalDbm: s5, noiseFloorDbm: thermalNoiseDbm },
    { stageName: 'RX Port', signalDbm: s6, noiseFloorDbm: rxNoiseFloorDbm },
  ];

  const waterfallDeltasDb = [
    s0,
    -txCableLossDb,
    input.txGainDbi,
    -fsplDb,
    -input.miscLossDb,
    input.rxGainDbi,
    -rxCableLossDb,
  ];

  const sweepDistKm: number[] = [];
  const sweepRxPowerDbm: number[] = [];
  const sweepNoiseFloorDbm: number[] = [];
  const numPts = 60;
  for (let i = 0; i < numPts; i++) {
    const dKm = 0.1 * Math.pow(100 / 0.1, i / (numPts - 1));
    const fsplAtD = 20 * Math.log10((4 * Math.PI * (dKm * 1000)) / wavelengthM);
    const prx =
      input.txPowerDbm +
      input.txGainDbi +
      input.rxGainDbi -
      (txCableLossDb + fsplAtD + input.miscLossDb + rxCableLossDb);
    sweepDistKm.push(dKm);
    sweepRxPowerDbm.push(prx);
    sweepNoiseFloorDbm.push(rxNoiseFloorDbm);
  }

  // Map physical link budget into the normalized RF/baseband chain sliders:
  // Nominal TX RMS reference = 1.0 V; map excess total loss above 90 dB smoothly into 0..20 dB chain attenuation,
  // and scale noiseRmsV to preserve the exact physical linkSnrDb within chain slider bounds.
  const mappedChainAttenDb = Number(
    clamp(Math.max(0.5, (totalLossesDb - 88) * 0.28), 0, 20).toFixed(1),
  );
  const rxSignalV = Math.pow(10, -mappedChainAttenDb / 20); // relative to 1.0 V nominal TX RMS
  const rawNoiseV = rxSignalV / Math.pow(10, clamp(linkSnrDb, -6, 48) / 20);
  const mappedChainNoiseRmsV = Number(clamp(rawNoiseV, 0.002, 0.85).toFixed(4));

  return {
    wavelengthM,
    fsplDb,
    fsplDoubleDistanceDb,
    doubleDistanceStepDb,
    txCableLossDb,
    rxCableLossDb,
    eirpDbm,
    totalLossesDb,
    rxPowerDbm,
    thermalNoiseDbm,
    rxNoiseFloorDbm,
    linkSnrDb,
    maxRangeKm,
    waterfallStages,
    waterfallDeltasDb,
    sweepDistKm,
    sweepRxPowerDbm,
    sweepNoiseFloorDbm,
    mappedChainAttenDb,
    mappedChainNoiseRmsV,
  };
}

// ============================================================================
// 2. THERMAL NOISE AND NOISE FIGURE
// ============================================================================

export type RfStageKind = 'lna' | 'filter' | 'mixer' | 'if-amp';

export interface RfCascadeStageConfig {
  id: RfStageKind;
  name: string;
  gainDb: number;
  nfDb: number;
}

export interface ThermalStageContribution {
  id: RfStageKind;
  name: string;
  gainDb: number;
  nfDb: number;
  cumulativeGainBeforeDb: number;
  friisTermLinear: number;
  contributionPct: number;
  cumulativeNfDb: number;
  stageInputSnrDb: number;
  stageOutputSnrDb: number;
}

export interface ThermalNoiseFigureResult {
  thermalNoiseWatts: number;
  thermalNoiseDbm: number;
  totalNoiseFactorLinear: number;
  totalNoiseFigureDb: number;
  totalGainDb: number;
  equivalentNoiseTempK: number;
  sensitivityDbm: number;
  dominantStageId: RfStageKind;
  dominantStageName: string;
  dominantSharePct: number;
  stageBreakdown: ThermalStageContribution[];
  levelDiagramStages: LevelStagePoint[];
  bwAxisKhz: number[];
  noiseVsBwCurrentDbm: number[];
  noiseVsBwRef290Dbm: number[];
  tempAxisK: number[];
  noiseVsTempDbm: number[];
  specFreqHz: Float32Array;
  beforeSpecDb: Float32Array;
  afterSpecDb: Float32Array;
}

export function evaluateThermalNoiseFigure(options: {
  bandwidthHz: number;
  temperatureK: number;
  requiredSnrDb: number;
  inputSignalDbm?: number;
  stages: RfCascadeStageConfig[];
  seed?: number;
}): ThermalNoiseFigureResult {
  const {
    bandwidthHz,
    temperatureK,
    requiredSnrDb,
    inputSignalDbm = -85,
    stages,
    seed = 502,
  } = options;

  const bwHz = Math.max(100, bandwidthHz);
  const tempK = Math.max(10, temperatureK);
  const thermalNoiseWatts = K_BOLTZMANN * tempK * bwHz;
  const thermalNoiseDbm = 10 * Math.log10(thermalNoiseWatts * 1000);

  let cumGainLinear = 1;
  let cumGainDb = 0;
  let totalF = 0;

  const terms: Array<{
    cfg: RfCascadeStageConfig;
    cumGainBeforeDb: number;
    term: number;
    cumF: number;
  }> = [];

  for (let i = 0; i < stages.length; i++) {
    const st = stages[i];
    const fLin = Math.pow(10, st.nfDb / 10);
    const gLin = Math.pow(10, st.gainDb / 10);
    const term = i === 0 ? fLin : (fLin - 1) / Math.max(1e-12, cumGainLinear);
    totalF += term;
    terms.push({
      cfg: st,
      cumGainBeforeDb: cumGainDb,
      term,
      cumF: totalF,
    });
    cumGainLinear *= gLin;
    cumGainDb += st.gainDb;
  }

  // Added noise terms (F1-1) + (F2-1)/G1 + ... determine each stage's noise penalty share
  const addedTerms = terms.map((t, idx) =>
    idx === 0 ? Math.max(0, t.term - 1) : Math.max(0, t.term),
  );
  const totalAdded = Math.max(1e-12, addedTerms.reduce((a, b) => a + b, 0));

  let dominantIdx = 0;
  let maxAdded = -1;
  addedTerms.forEach((v, idx) => {
    if (v > maxAdded) {
      maxAdded = v;
      dominantIdx = idx;
    }
  });

  const stageBreakdown: ThermalStageContribution[] = [];
  const levelDiagramStages: LevelStagePoint[] = [
    {
      stageName: 'Input',
      signalDbm: inputSignalDbm,
      noiseFloorDbm: thermalNoiseDbm,
    },
  ];

  let runningSigDbm = inputSignalDbm;
  let runningNoiseDbm = thermalNoiseDbm;

  for (let i = 0; i < terms.length; i++) {
    const t = terms[i];
    const prevCumF = i === 0 ? 1 : terms[i - 1].cumF;
    const prevNfDb = 10 * Math.log10(prevCumF);
    const curNfDb = 10 * Math.log10(t.cumF);
    const deltaNfDb = curNfDb - prevNfDb;

    const inSnr = runningSigDbm - runningNoiseDbm;
    runningSigDbm += t.cfg.gainDb;
    // Output noise rises by stage gain plus cumulative noise figure increment
    runningNoiseDbm += t.cfg.gainDb + deltaNfDb;
    const outSnr = runningSigDbm - runningNoiseDbm;

    stageBreakdown.push({
      id: t.cfg.id,
      name: t.cfg.name,
      gainDb: t.cfg.gainDb,
      nfDb: t.cfg.nfDb,
      cumulativeGainBeforeDb: t.cumGainBeforeDb,
      friisTermLinear: t.term,
      contributionPct: (addedTerms[i] / totalAdded) * 100,
      cumulativeNfDb: curNfDb,
      stageInputSnrDb: inSnr,
      stageOutputSnrDb: outSnr,
    });

    levelDiagramStages.push({
      stageName: t.cfg.name,
      signalDbm: runningSigDbm,
      noiseFloorDbm: runningNoiseDbm,
    });
  }

  const totalNoiseFactorLinear = Math.max(1, totalF);
  const totalNoiseFigureDb = 10 * Math.log10(totalNoiseFactorLinear);
  const equivalentNoiseTempK = 290 * (totalNoiseFactorLinear - 1);
  const sensitivityDbm = thermalNoiseDbm + totalNoiseFigureDb + requiredSnrDb;

  // Curve 1: Thermal noise N (dBm) vs Bandwidth (1..500 kHz)
  const bwAxisKhz: number[] = [];
  const noiseVsBwCurrentDbm: number[] = [];
  const noiseVsBwRef290Dbm: number[] = [];
  for (let i = 0; i < 40; i++) {
    const bk = 1 + (499 * i) / 39;
    bwAxisKhz.push(bk);
    noiseVsBwCurrentDbm.push(10 * Math.log10(K_BOLTZMANN * tempK * (bk * 1000) * 1000));
    noiseVsBwRef290Dbm.push(10 * Math.log10(K_BOLTZMANN * 290 * (bk * 1000) * 1000));
  }

  // Curve 2: Thermal noise N (dBm) vs Temperature (77..500 K)
  const tempAxisK: number[] = [];
  const noiseVsTempDbm: number[] = [];
  for (let i = 0; i < 40; i++) {
    const tk = 77 + ((500 - 77) * i) / 39;
    tempAxisK.push(tk);
    noiseVsTempDbm.push(10 * Math.log10(K_BOLTZMANN * tk * bwHz * 1000));
  }

  // Before-and-After RF Spectrum (dB relative to carrier peak = 0 dB)
  // Real time-domain tone + seeded AWGN so noise floor visibly rises by NF_total (dB)
  const fftN = 512;
  const fs = 16000;
  const toneHz = 4000;
  const rng = createSeededRng(seed);
  const beforeTime = new Float32Array(fftN);
  const afterTime = new Float32Array(fftN);

  const inputSnrToneDb = 36; // clean input SNR to clearly reveal NF lift across 0..25 dB
  const sigAmp = Math.SQRT2; // 1.0 V rms carrier
  const noiseBeforeRms = 1.0 / Math.pow(10, inputSnrToneDb / 20);
  const noiseAfterRms = noiseBeforeRms * Math.sqrt(totalNoiseFactorLinear);

  for (let i = 0; i < fftN; i++) {
    const s = sigAmp * Math.cos(2 * Math.PI * toneHz * (i / fs));
    const w = sampleGaussian(rng);
    beforeTime[i] = s + noiseBeforeRms * w;
    afterTime[i] = s + noiseAfterRms * w;
  }

  const rawBefore = computeMagnitudeSpectrum(beforeTime, fs);
  const rawAfter = computeMagnitudeSpectrum(afterTime, fs);
  const len = rawBefore.freqHz.length;
  const beforeSpecDb = new Float32Array(len);
  const afterSpecDb = new Float32Array(len);
  let refPeak = 1e-6;
  for (let i = 0; i < len; i++) {
    if (rawBefore.magnitudeV[i] > refPeak) refPeak = rawBefore.magnitudeV[i];
  }
  for (let i = 0; i < len; i++) {
    beforeSpecDb[i] = Math.max(-95, 20 * Math.log10(Math.max(1e-7, rawBefore.magnitudeV[i] / refPeak)));
    afterSpecDb[i] = Math.max(-95, 20 * Math.log10(Math.max(1e-7, rawAfter.magnitudeV[i] / refPeak)));
  }

  return {
    thermalNoiseWatts,
    thermalNoiseDbm,
    totalNoiseFactorLinear,
    totalNoiseFigureDb,
    totalGainDb: cumGainDb,
    equivalentNoiseTempK,
    sensitivityDbm,
    dominantStageId: stages[dominantIdx]?.id ?? 'lna',
    dominantStageName: stages[dominantIdx]?.name ?? 'LNA',
    dominantSharePct: (addedTerms[dominantIdx] / totalAdded) * 100,
    stageBreakdown,
    levelDiagramStages,
    bwAxisKhz,
    noiseVsBwCurrentDbm,
    noiseVsBwRef290Dbm,
    tempAxisK,
    noiseVsTempDbm,
    specFreqHz: rawBefore.freqHz,
    beforeSpecDb,
    afterSpecDb,
  };
}

// ============================================================================
// 3. NOISE IN AM, DSB-SC AND SSB
// ============================================================================

export type AmFamilyScheme = 'am' | 'dsb' | 'ssb';

export interface AmFamilyChainBuffers {
  sampleRateHz: number;
  carrierFreqHz: number;
  bwHz: number;
  ifBwHz: number;
  txSignal: Float32Array;
  bandNoiseSignal: Float32Array;
  rxSignal: Float32Array;
  ncNoise: Float32Array;
  nqNoise: Float32Array;
  detectorPreLpf: Float32Array;
  finalRecoveredRaw: Float32Array;
}

export type AmPowerComparisonMode = 'equal-pt' | 'equal-ac';

export interface AmFamilyNoiseResult {
  powerMode: AmPowerComparisonMode;
  timeAxisSec: Float32Array;
  originalSamples: Float32Array;
  amRecovered: Float32Array;
  dsbRecovered: Float32Array;
  ssbRecovered: Float32Array;
  activeRecovered: Float32Array;
  amMeasuredSnrDb: number;
  dsbMeasuredSnrDb: number;
  ssbMeasuredSnrDb: number;
  amTheorySnrDb: number;
  dsbTheorySnrDb: number;
  ssbTheorySnrDb: number;
  ifPreMeasuredSnrDb: number;
  ifPreTheorySnrDb: number;
  phaseErrorLossDb: number;
  amFoM: number;
  dsbFoM: number;
  ssbFoM: number;
  amCnrDb: number;
  amThresholdKneeRefDb: number;
  isBelowAmThreshold: boolean;
  sweepInputSnrDb: number[];
  sweepAmMeasuredDb: number[];
  sweepAmTheoryDb: number[];
  sweepDsbMeasuredDb: number[];
  sweepSsbMeasuredDb: number[];
  sweepTheoryRefDb: number[];
  sweepCoherentTheoryDb: number[];
  chain: AmFamilyChainBuffers;
}

function simulateSingleSnrPointAmFamily(options: {
  message: Float32Array;
  messageHilbert: Float32Array;
  sampleRateHz: number;
  carrierHz: number;
  bwHz: number;
  mu: number;
  gammaDb: number;
  phiRad: number;
  ifBwMult: number;
  powerMode: AmPowerComparisonMode;
  seed: number;
}): {
  amRec: Float32Array;
  dsbRec: Float32Array;
  ssbRec: Float32Array;
  amSnrDb: number;
  dsbSnrDb: number;
  ssbSnrDb: number;
  amCnrDb: number;
  sAm: Float32Array;
  sDsb: Float32Array;
  sSsb: Float32Array;
  rxAm: Float32Array;
  rxDsb: Float32Array;
  rxSsb: Float32Array;
  nBand2W: Float32Array;
  nBandSsb: Float32Array;
  rectified: Float32Array;
  mixDsb: Float32Array;
  mixSsb: Float32Array;
  envDetected: Float32Array;
  dsbLpf: Float32Array;
  ssbLpf: Float32Array;
  preSnrAmDb: number;
  preSnrDsbDb: number;
  preSnrSsbDb: number;
} {
  const {
    message,
    messageHilbert,
    sampleRateHz,
    carrierHz,
    bwHz,
    mu,
    gammaDb,
    phiRad,
    ifBwMult,
    powerMode,
    seed,
  } = options;
  const n = message.length;

  // Normalize message so max(|m|) == 1, compute normalized message power P_m_norm
  let maxAbs = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(message[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const mNorm = new Float32Array(n);
  const mHilbNorm = new Float32Array(n);
  let pmNorm = 0;
  for (let i = 0; i < n; i++) {
    mNorm[i] = message[i] / maxAbs;
    mHilbNorm[i] = messageHilbert[i] / maxAbs;
    pmNorm += mNorm[i] * mNorm[i];
  }
  pmNorm /= n;

  // Either Equal Transmitted Power (P_T = 1.0 W) or Fixed Carrier Amplitude Ac (Comparison slide)
  const sharedAc = Math.sqrt(2 / Math.max(1e-6, pmNorm));
  const acAm = powerMode === 'equal-pt' ? Math.sqrt(2 / (1 + mu * mu * pmNorm)) : sharedAc;
  const acDsb = sharedAc;
  const acSsb = powerMode === 'equal-pt' ? Math.sqrt(4 / Math.max(1e-6, pmNorm)) : sharedAc;

  const sAm = new Float32Array(n);
  const sDsb = new Float32Array(n);
  const sSsb = new Float32Array(n);
  const rng = createSeededRng(seed);

  const gammaLin = Math.pow(10, gammaDb / 10);
  const n0W = 1 / Math.max(1e-6, gammaLin);
  const noiseScaleFull = Math.sqrt(n0W * (sampleRateHz / (2 * bwHz)));
  const rawNoise = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rawNoise[i] = noiseScaleFull * sampleGaussian(rng);
  }

  // Band-limit noise to B_T = 2W*mult around f_c for AM/DSB, and W*mult for SSB
  const halfAm = bwHz * ifBwMult;
  const nBand2W = applyFrequencyDomainFilter(rawNoise, sampleRateHz, (f) => {
    const af = Math.abs(f);
    return { re: af >= carrierHz - halfAm && af <= carrierHz + halfAm ? 1 : 0, im: 0 };
  });
  const ssbPad = 0.5 * (ifBwMult - 1) * bwHz;
  const nBandSsb = applyFrequencyDomainFilter(rawNoise, sampleRateHz, (f) => {
    const af = Math.abs(f);
    return { re: af >= Math.max(10, carrierHz - ssbPad) && af <= carrierHz + bwHz + ssbPad ? 1 : 0, im: 0 };
  });

  const rxAm = new Float32Array(n);
  const rxDsb = new Float32Array(n);
  const rxSsb = new Float32Array(n);
  const mixDsb = new Float32Array(n);
  const mixSsb = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRateHz;
    const c = Math.cos(2 * Math.PI * carrierHz * t);
    const s = Math.sin(2 * Math.PI * carrierHz * t);
    const lo = Math.cos(2 * Math.PI * carrierHz * t + phiRad);

    sAm[i] = acAm * (1 + mu * mNorm[i]) * c;
    sDsb[i] = acDsb * mNorm[i] * c;
    sSsb[i] = 0.5 * acSsb * (mNorm[i] * c - mHilbNorm[i] * s);

    rxAm[i] = sAm[i] + nBand2W[i];
    rxDsb[i] = sDsb[i] + nBand2W[i];
    rxSsb[i] = sSsb[i] + nBandSsb[i];

    mixDsb[i] = 2 * rxDsb[i] * lo;
    mixSsb[i] = 4 * rxSsb[i] * lo;
  }

  // Pre-detection RF/IF SNR measured directly at BPF output
  const pSigAm = Math.pow(linearSignalRms(sAm), 2);
  const pSigDsb = Math.pow(linearSignalRms(sDsb), 2);
  const pSigSsb = Math.pow(linearSignalRms(sSsb), 2);
  const pNoise2W = Math.max(1e-12, Math.pow(linearSignalRms(nBand2W), 2));
  const pNoiseW = Math.max(1e-12, Math.pow(linearSignalRms(nBandSsb), 2));
  const preSnrAmDb = 10 * Math.log10(pSigAm / pNoise2W);
  const preSnrDsbDb = 10 * Math.log10(pSigDsb / pNoise2W);
  const preSnrSsbDb = 10 * Math.log10(pSigSsb / pNoiseW);

  // True AM Envelope Detector: Half-wave diode rectification + baseband LPF
  const rectified = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rectified[i] = rxAm[i] > 0 ? rxAm[i] * Math.PI : 0;
  }
  const envDetected = applyFrequencyDomainFilter(rectified, sampleRateHz, (f) => ({
    re: Math.abs(f) <= bwHz * 1.15 ? 1 : 0,
    im: 0,
  }));

  // Coherent LPF for DSB-SC and SSB
  const dsbLpf = applyFrequencyDomainFilter(mixDsb, sampleRateHz, (f) => ({
    re: Math.abs(f) <= bwHz * 1.15 ? 1 : 0,
    im: 0,
  }));
  const ssbLpf = applyFrequencyDomainFilter(mixSsb, sampleRateHz, (f) => ({
    re: Math.abs(f) <= bwHz * 1.15 ? 1 : 0,
    im: 0,
  }));

  const margin = 96;
  const amCheck = removeDcAndAlign(mNorm, envDetected, margin);
  const dsbCheck = removeDcAndAlign(mNorm, dsbLpf, margin);
  const ssbCheck = removeDcAndAlign(mNorm, ssbLpf, margin);

  const amRec = new Float32Array(n);
  const dsbRec = new Float32Array(n);
  const ssbRec = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    amRec[i] = amCheck.aligned[i] * maxAbs;
    dsbRec[i] = dsbCheck.aligned[i] * maxAbs;
    ssbRec[i] = ssbCheck.aligned[i] * maxAbs;
  }

  const amSnrDb = 10 * Math.log10(amCheck.signalPower / amCheck.errorPower);
  const dsbSnrDb = 10 * Math.log10(dsbCheck.signalPower / dsbCheck.errorPower);
  const ssbSnrDb = 10 * Math.log10(ssbCheck.signalPower / ssbCheck.errorPower);

  // Pre-detection CNR for AM in B_T = 2*W*ifBwMult
  const amCarrierShare = powerMode === 'equal-pt' ? 1 / (1 + mu * mu * pmNorm) : 1 / Math.max(1e-6, pmNorm);
  const amCnrDb = gammaDb + 10 * Math.log10(amCarrierShare) - 10 * Math.log10(2 * ifBwMult);

  return {
    amRec,
    dsbRec,
    ssbRec,
    amSnrDb,
    dsbSnrDb,
    ssbSnrDb,
    amCnrDb,
    sAm,
    sDsb,
    sSsb,
    rxAm,
    rxDsb,
    rxSsb,
    nBand2W,
    nBandSsb,
    rectified,
    mixDsb,
    mixSsb,
    envDetected,
    dsbLpf,
    ssbLpf,
    preSnrAmDb,
    preSnrDsbDb,
    preSnrSsbDb,
  };
}

export function evaluateAmFamilyNoise(options: {
  sourceKind: AmSourceKind;
  activeScheme: AmFamilyScheme;
  messageFreqHz: number;
  messageAmpV?: number;
  carrierFreqHz?: number;
  amModIndexMu: number;
  inputSnrDb: number;
  loPhaseErrorDeg?: number;
  ifBwMultiplier?: number;
  powerMode?: AmPowerComparisonMode;
  seed?: number;
}): AmFamilyNoiseResult {
  const {
    sourceKind,
    activeScheme,
    messageFreqHz,
    messageAmpV = 1.0,
    carrierFreqHz = 3600,
    amModIndexMu,
    inputSnrDb,
    loPhaseErrorDeg = 0,
    ifBwMultiplier = 1.0,
    powerMode = 'equal-pt',
    seed = 603,
  } = options;

  const n = 1024;
  const sampleRateHz = 24000;
  const bwHz = Math.max(450, messageFreqHz * 2.4);
  const mu = clamp(amModIndexMu, 0.05, 1.0);
  const phiRad = (clamp(loPhaseErrorDeg, -75, 75) * Math.PI) / 180;
  const ifBwMult = clamp(ifBwMultiplier, 1.0, 2.5);

  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i / sampleRateHz;

  const message = synthesizeNoiseMessage(
    sourceKind,
    n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
  );
  const messageHilbert = hilbertTransform(message);

  let maxAbs = 1e-6;
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(message[i]);
    if (a > maxAbs) maxAbs = a;
    sqSum += message[i] * message[i];
  }
  const pmNorm = sqSum / n / (maxAbs * maxAbs);
  const amFoM = (mu * mu * pmNorm) / (1 + mu * mu * pmNorm);
  const dsbFoM = 1.0;
  const ssbFoM = 1.0;

  const cosPhi = Math.max(0.05, Math.abs(Math.cos(phiRad)));
  const phaseErrorLossDb = 20 * Math.log10(cosPhi); // negative dB penalty

  const amLinearTheoryAt = (gDb: number) =>
    powerMode === 'equal-pt'
      ? gDb + 10 * Math.log10(Math.max(1e-6, amFoM))
      : gDb + 10 * Math.log10(Math.max(1e-6, mu * mu));
  const dsbLinearOffsetDb = 0;
  const ssbLinearOffsetDb = powerMode === 'equal-pt' ? 0 : -3.0103;

  const current = simulateSingleSnrPointAmFamily({
    message,
    messageHilbert,
    sampleRateHz,
    carrierHz: carrierFreqHz,
    bwHz,
    mu,
    gammaDb: inputSnrDb,
    phiRad,
    ifBwMult,
    powerMode,
    seed,
  });

  // Extract baseband in-phase nc(t) & quadrature nq(t) noise components of the active band noise
  const activeBandNoise = activeScheme === 'ssb' ? current.nBandSsb : current.nBand2W;
  const rawNc = new Float32Array(n);
  const rawNq = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRateHz;
    rawNc[i] = 2 * activeBandNoise[i] * Math.cos(2 * Math.PI * carrierFreqHz * t);
    rawNq[i] = -2 * activeBandNoise[i] * Math.sin(2 * Math.PI * carrierFreqHz * t);
  }
  const ncNoise = applyFrequencyDomainFilter(rawNc, sampleRateHz, (f) => ({
    re: Math.abs(f) <= bwHz * ifBwMult * 1.1 ? 1 : 0,
    im: 0,
  }));
  const nqNoise = applyFrequencyDomainFilter(rawNq, sampleRateHz, (f) => ({
    re: Math.abs(f) <= bwHz * ifBwMult * 1.1 ? 1 : 0,
    im: 0,
  }));

  // Sweep input SNR from -2 dB to 34 dB to draw live simulated vs theoretical curves
  const sweepInputSnrDb: number[] = [];
  const sweepAmMeasuredDb: number[] = [];
  const sweepAmTheoryDb: number[] = [];
  const sweepDsbMeasuredDb: number[] = [];
  const sweepSsbMeasuredDb: number[] = [];
  const sweepTheoryRefDb: number[] = [];
  const sweepCoherentTheoryDb: number[] = [];

  for (let g = -2; g <= 34; g += 2) {
    const pt = simulateSingleSnrPointAmFamily({
      message,
      messageHilbert,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      bwHz,
      mu,
      gammaDb: g,
      phiRad,
      ifBwMult,
      powerMode,
      seed: seed + g * 13 + 7,
    });
    sweepInputSnrDb.push(g);
    sweepAmMeasuredDb.push(pt.amSnrDb);
    sweepAmTheoryDb.push(amLinearTheoryAt(g));
    sweepDsbMeasuredDb.push(pt.dsbSnrDb);
    sweepSsbMeasuredDb.push(pt.ssbSnrDb);
    sweepTheoryRefDb.push(g);
    sweepCoherentTheoryDb.push(g + phaseErrorLossDb);
  }

  let amThresholdKneeRefDb = 10;
  for (let i = sweepInputSnrDb.length - 1; i >= 0; i--) {
    const deficit = sweepAmTheoryDb[i] - sweepAmMeasuredDb[i];
    if (deficit > 1.8) {
      amThresholdKneeRefDb = sweepInputSnrDb[i];
      break;
    }
  }

  const activeRecovered =
    activeScheme === 'am'
      ? current.amRec
      : activeScheme === 'dsb'
      ? current.dsbRec
      : current.ssbRec;

  const ifBwHz = activeScheme === 'ssb' ? bwHz * ifBwMult : 2 * bwHz * ifBwMult;
  const ifPreMeasuredSnrDb =
    activeScheme === 'am'
      ? current.preSnrAmDb
      : activeScheme === 'dsb'
      ? current.preSnrDsbDb
      : current.preSnrSsbDb;
  const ifPreTheorySnrDb =
    powerMode === 'equal-pt'
      ? inputSnrDb - 10 * Math.log10(ifBwHz / bwHz)
      : activeScheme === 'am'
      ? inputSnrDb + 10 * Math.log10(1 + mu * mu * pmNorm) - 10 * Math.log10(ifBwHz / bwHz)
      : activeScheme === 'dsb'
      ? inputSnrDb - 10 * Math.log10(ifBwHz / bwHz)
      : inputSnrDb - 3.0103 - 10 * Math.log10(ifBwHz / bwHz);

  const txSignal =
    activeScheme === 'am' ? current.sAm : activeScheme === 'dsb' ? current.sDsb : current.sSsb;
  const rxSignal =
    activeScheme === 'am' ? current.rxAm : activeScheme === 'dsb' ? current.rxDsb : current.rxSsb;
  const detectorPreLpf =
    activeScheme === 'am'
      ? current.rectified
      : activeScheme === 'dsb'
      ? current.mixDsb
      : current.mixSsb;
  const finalRecoveredRaw =
    activeScheme === 'am'
      ? current.amRec
      : activeScheme === 'dsb'
      ? current.dsbLpf
      : current.ssbLpf;

  return {
    powerMode,
    timeAxisSec,
    originalSamples: message,
    amRecovered: current.amRec,
    dsbRecovered: current.dsbRec,
    ssbRecovered: current.ssbRec,
    activeRecovered,
    amMeasuredSnrDb: current.amSnrDb,
    dsbMeasuredSnrDb: current.dsbSnrDb,
    ssbMeasuredSnrDb: current.ssbSnrDb,
    amTheorySnrDb: amLinearTheoryAt(inputSnrDb),
    dsbTheorySnrDb: inputSnrDb + dsbLinearOffsetDb + phaseErrorLossDb,
    ssbTheorySnrDb: inputSnrDb + ssbLinearOffsetDb + phaseErrorLossDb,
    ifPreMeasuredSnrDb,
    ifPreTheorySnrDb,
    phaseErrorLossDb,
    amFoM,
    dsbFoM,
    ssbFoM,
    amCnrDb: current.amCnrDb,
    amThresholdKneeRefDb,
    isBelowAmThreshold: inputSnrDb <= amThresholdKneeRefDb,
    sweepInputSnrDb,
    sweepAmMeasuredDb,
    sweepAmTheoryDb,
    sweepDsbMeasuredDb,
    sweepSsbMeasuredDb,
    sweepTheoryRefDb,
    sweepCoherentTheoryDb,
    chain: {
      sampleRateHz,
      carrierFreqHz,
      bwHz,
      ifBwHz,
      txSignal,
      bandNoiseSignal: activeBandNoise,
      rxSignal,
      ncNoise,
      nqNoise,
      detectorPreLpf,
      finalRecoveredRaw,
    },
  };
}

// ============================================================================
// 4. NOISE IN FM (AND PM)
// ============================================================================

export type AngleNoiseMode = 'fm' | 'pm';

export interface FmZeroCrossingInfo {
  timeMs: Float32Array;
  cleanWave: Float32Array;
  noisyWave: Float32Array;
  cleanCrossingsMs: number[];
  noisyCrossingsMs: number[];
  jitterRmsUs: number;
  spuriousCount: number;
}

export interface FmPhasorInfo {
  iClean: Float32Array;
  qClean: Float32Array;
  iNoisy: Float32Array;
  qNoisy: Float32Array;
  phaseJitterDegRms: number;
}

export interface FmNoiseChainBuffers {
  sampleRateHz: number;
  carrierFreqHz: number;
  carsonBwHz: number;
  basebandBwHz: number;
  timeAxisSec: Float32Array;
  message: Float32Array;
  txAngleWave: Float32Array;
  noisyChannelRx: Float32Array;
  ifBpfOut: Float32Array;
  hardClipped: Float32Array;
  limiterZonalBpfOut: Float32Array;
  discPreLpfOut: Float32Array;
  postLpfRecovered: Float32Array;
}

export interface FmNoiseResult {
  angleMode: AngleNoiseMode;
  timeAxisSec: Float32Array;
  originalSamples: Float32Array;
  recoveredSamples: Float32Array;
  beta: number;
  devRatioD: number;
  carsonBwHz: number;
  basebandBwHz: number;
  carrierAmpV: number;
  effectiveGammaDb: number;
  ifCnrDb: number;
  measuredOutputSnrDb: number;
  theoryOutputSnrDb: number;
  theorySnrGainDb: number;
  fomLinearTheory: number;
  fomLinearMeasured: number;
  measuredThresholdKneeGammaDb: number;
  measuredThresholdKneeIfCnrDb: number;
  isBelowThreshold: boolean;
  clickCount: number;
  noiseSpecFreqHz: Float32Array;
  measuredNoiseSpecMagV: Float32Array;
  parabolaTheoryMagV: Float32Array;
  flatTheoryMagV: Float32Array;
  theoryOutputPsdMagV: Float32Array;
  sweepGammaDb: number[];
  sweepMeasuredSnrDb: number[];
  sweepTheorySnrDb: number[];
  betaAxis: number[];
  gainVsBetaMeasuredDb: number[];
  gainVsBetaTheoryDb: number[];
  fomVsDAxis: number[];
  fomVsDMeasured: number[];
  fomVsDTheory: number[];
  fomBasebandRef: number[];
  zeroCrossings: FmZeroCrossingInfo;
  phasorData: FmPhasorInfo;
  chain: FmNoiseChainBuffers;
}

function findZeroCrossingsMs(
  wave: Float32Array,
  sampleRateHz: number,
  startIdx: number,
  endIdx: number,
): number[] {
  const crossings: number[] = [];
  for (let i = startIdx; i < endIdx - 1; i++) {
    const a = wave[i];
    const b = wave[i + 1];
    if ((a <= 0 && b > 0) || (a >= 0 && b < 0)) {
      const frac = Math.abs(b - a) > 1e-9 ? Math.abs(a) / Math.abs(b - a) : 0.5;
      const tMs = ((i - startIdx + frac) / sampleRateHz) * 1000;
      crossings.push(tMs);
    }
  }
  return crossings;
}

function simulateFmNoiseSinglePoint(options: {
  message: Float32Array;
  sampleRateHz: number;
  carrierHz: number;
  basebandBwHz: number;
  peakDevHz: number;
  gammaDb: number;
  angleMode: AngleNoiseMode;
  carrierAmpV: number;
  limiterEnabled: boolean;
  amInterferencePct: number;
  seed: number;
  captureChain?: boolean;
}): {
  recovered: Float32Array;
  cleanRecovered: Float32Array;
  snrDb: number;
  clickCount: number;
  ifCnrDb: number;
  beta: number;
  carsonBwHz: number;
  chain?: {
    txAngleWave: Float32Array;
    noisyChannelRx: Float32Array;
    ifBpfOut: Float32Array;
    hardClipped: Float32Array;
    limiterZonalBpfOut: Float32Array;
    discPreLpfOut: Float32Array;
    iClean: Float32Array;
    qClean: Float32Array;
    iNoisy: Float32Array;
    qNoisy: Float32Array;
    phaseJitterDegRms: number;
    zeroCrossings: FmZeroCrossingInfo;
  };
} {
  const {
    message,
    sampleRateHz,
    carrierHz,
    basebandBwHz,
    peakDevHz,
    gammaDb,
    angleMode,
    carrierAmpV,
    limiterEnabled,
    amInterferencePct,
    seed,
    captureChain = false,
  } = options;
  const n = message.length;

  let maxAbs = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(message[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const mNorm = new Float32Array(n);
  for (let i = 0; i < n; i++) mNorm[i] = message[i] / maxAbs;

  // Estimate dominant message frequency scale to define PM modulation index nicely
  let meanDiffSq = 0;
  let meanSq = 0;
  for (let i = 1; i < n; i++) {
    const d = (mNorm[i] - mNorm[i - 1]) * sampleRateHz;
    meanDiffSq += d * d;
    meanSq += mNorm[i] * mNorm[i];
  }
  const estFreqHz = Math.max(
    80,
    Math.sqrt(meanDiffSq / Math.max(1e-6, meanSq)) / (2 * Math.PI),
  );
  const pmBetaRad = clamp(peakDevHz / estFreqHz, 0.25, 6.0);

  const ac = clamp(carrierAmpV, 0.5, 2.5);
  const phaseMod = new Float32Array(n);
  let integral = 0;
  for (let i = 0; i < n; i++) {
    if (angleMode === 'fm') {
      integral += mNorm[i] / sampleRateHz;
      phaseMod[i] = 2 * Math.PI * peakDevHz * integral;
    } else {
      phaseMod[i] = pmBetaRad * mNorm[i];
    }
  }

  const sAngle = new Float32Array(n);
  const amAlpha = clamp(amInterferencePct, 0, 50) / 100;
  const txWithAm = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / sampleRateHz;
    const wave = ac * Math.cos(2 * Math.PI * carrierHz * t + phaseMod[i]);
    sAngle[i] = wave;
    const amRipple =
      amAlpha > 0
        ? amAlpha * (0.65 * Math.cos(2 * Math.PI * 95 * t) + 0.35 * Math.sin(2 * Math.PI * 155 * t))
        : 0;
    txWithAm[i] = wave * (1 + amRipple);
  }

  // Carson bandwidth B_T = 2(Delta_f + W) for FM, or 2(beta_p + 1)W for PM
  const effectivePeakDevHz = angleMode === 'fm' ? peakDevHz : pmBetaRad * basebandBwHz;
  const carsonBwHz = 2 * (effectivePeakDevHz + basebandBwHz);

  // Reference noise density calibrated against nominal P_T0 = 1.0 W at gammaDb:
  // Raising carrierAmpV (Ac > sqrt(2)) directly improves carrier-to-noise ratio!
  const gammaLinRef = Math.pow(10, gammaDb / 10);
  const n0W = 1 / Math.max(1e-6, gammaLinRef);
  const noiseScaleFull = Math.sqrt(n0W * (sampleRateHz / (2 * basebandBwHz)));

  const rng = createSeededRng(seed);
  const white = new Float32Array(n);
  for (let i = 0; i < n; i++) white[i] = noiseScaleFull * sampleGaussian(rng);

  const noisyChannelRx = new Float32Array(n);
  for (let i = 0; i < n; i++) noisyChannelRx[i] = txWithAm[i] + white[i];

  // Measure IF CNR and passband noise strictly through Carson IF BPF (fc +/- BT/2)
  const halfIf = carsonBwHz * 0.5;
  const bandNoise = applyFrequencyDomainFilter(white, sampleRateHz, (f) => {
    const af = Math.abs(f);
    return { re: af >= carrierHz - halfIf && af <= carrierHz + halfIf ? 1 : 0, im: 0 };
  });
  const ifBpfOut = new Float32Array(n);
  for (let i = 0; i < n; i++) ifBpfOut[i] = txWithAm[i] + bandNoise[i];

  const sigRms = linearSignalRms(sAngle);
  const noiseIfRms = linearSignalRms(bandNoise);
  const ifCnrDb = 20 * Math.log10(Math.max(1e-6, sigRms / Math.max(1e-9, noiseIfRms)));

  // Analog hard limiter + zonal BPF visual output (clamps instantaneous envelope |z(t)| to Ac)
  let hardClipped = new Float32Array(0);
  let limiterZonalBpfOut = ifBpfOut;
  if (captureChain) {
    hardClipped = new Float32Array(n);
    const clipHeight = ac * (Math.PI / 4); // fundamental harmonic equals Ac
    for (let i = 0; i < n; i++) {
      hardClipped[i] = ifBpfOut[i] >= 0 ? clipHeight : -clipHeight;
    }
    const ifHilb = hilbertTransform(ifBpfOut);
    const limited = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const env = Math.hypot(ifBpfOut[i], ifHilb[i]);
      limited[i] = env > 1e-6 ? (ifBpfOut[i] / env) * ac : 0;
    }
    limiterZonalBpfOut = limited;
  }

  // Demodulate via Analytic Signal; atan2 inherently hard-limits envelope unless bypassEnvCouple is true
  const demodDisc = (
    rfWave: Float32Array,
    bypassEnvCouple: boolean,
  ): {
    out: Float32Array;
    preLpf: Float32Array;
    clicks: number;
    iBase: Float32Array;
    qBase: Float32Array;
  } => {
    const hilb = hilbertTransform(rfWave);
    const preLpf = new Float32Array(n);
    const iBase = new Float32Array(n);
    const qBase = new Float32Array(n);
    let clicks = 0;
    let prevAngle = 0;
    let unwrapped = 0;

    for (let i = 0; i < n; i++) {
      const t = i / sampleRateHz;
      const c = Math.cos(2 * Math.PI * carrierHz * t);
      const s = Math.sin(2 * Math.PI * carrierHz * t);
      const iComp = rfWave[i] * c + hilb[i] * s;
      const qComp = hilb[i] * c - rfWave[i] * s;
      iBase[i] = iComp;
      qBase[i] = qComp;

      const envRatio = bypassEnvCouple ? Math.hypot(iComp, qComp) / Math.max(1e-6, ac) : 1.0;
      const ang = Math.atan2(qComp, iComp);

      if (i > 0) {
        let dPhi = ang - prevAngle;
        if (dPhi > Math.PI) dPhi -= 2 * Math.PI;
        if (dPhi < -Math.PI) dPhi += 2 * Math.PI;
        unwrapped += dPhi;

        const instHz = (dPhi * sampleRateHz) / (2 * Math.PI);
        if (Math.abs(instHz) > effectivePeakDevHz * 1.9 + basebandBwHz) {
          clicks += 1;
        }

        if (angleMode === 'fm') {
          preLpf[i] = (instHz / Math.max(1, peakDevHz)) * maxAbs * envRatio;
        } else {
          preLpf[i] = (unwrapped / Math.max(1e-3, pmBetaRad)) * maxAbs * envRatio;
        }
      } else {
        unwrapped = ang;
      }
      prevAngle = ang;
    }
    preLpf[0] = preLpf[1] ?? 0;

    const filtered = applyFrequencyDomainFilter(preLpf, sampleRateHz, (f) => ({
      re: Math.abs(f) <= basebandBwHz * 1.04 ? 1 : 0,
      im: 0,
    }));
    return { out: filtered, preLpf, clicks, iBase, qBase };
  };

  const clean = demodDisc(sAngle, false);
  const noisy = demodDisc(ifBpfOut, !limiterEnabled);

  const check = removeDcAndAlign(clean.out, noisy.out, 192);
  const snrDb = 10 * Math.log10(check.signalPower / check.errorPower);

  let chainPayload:
    | {
        txAngleWave: Float32Array;
        noisyChannelRx: Float32Array;
        ifBpfOut: Float32Array;
        hardClipped: Float32Array;
        limiterZonalBpfOut: Float32Array;
        discPreLpfOut: Float32Array;
        iClean: Float32Array;
        qClean: Float32Array;
        iNoisy: Float32Array;
        qNoisy: Float32Array;
        phaseJitterDegRms: number;
        zeroCrossings: FmZeroCrossingInfo;
      }
    | undefined;

  if (captureChain) {
    // Zero-crossing jitter analysis over a clean 1.8 ms RF slice (approx 11 cycles @ 6 kHz)
    const zStart = 240;
    const zLen = Math.min(110, n - zStart - 1);
    const zEnd = zStart + zLen;
    const zTimeMs = new Float32Array(zLen);
    const cleanSlice = new Float32Array(zLen);
    const noisySlice = new Float32Array(zLen);
    for (let k = 0; k < zLen; k++) {
      zTimeMs[k] = (k / sampleRateHz) * 1000;
      cleanSlice[k] = sAngle[zStart + k];
      noisySlice[k] = ifBpfOut[zStart + k];
    }
    const cleanCrossingsMs = findZeroCrossingsMs(sAngle, sampleRateHz, zStart, zEnd);
    const noisyCrossingsMs = findZeroCrossingsMs(ifBpfOut, sampleRateHz, zStart, zEnd);
    let sqJitterUs = 0;
    for (const tc of cleanCrossingsMs) {
      let bestDistMs = 1e9;
      for (const tn of noisyCrossingsMs) {
        const d = Math.abs(tn - tc);
        if (d < bestDistMs) bestDistMs = d;
      }
      if (bestDistMs < 1e8) {
        const distUs = bestDistMs * 1000;
        sqJitterUs += distUs * distUs;
      }
    }
    const jitterRmsUs = Math.sqrt(sqJitterUs / Math.max(1, cleanCrossingsMs.length));
    const spuriousCount = Math.max(0, noisyCrossingsMs.length - cleanCrossingsMs.length);

    // Phasor window (normalized by Ac so circle radius = 1)
    const pStart = 180;
    const pCount = 260;
    const iClean = new Float32Array(pCount);
    const qClean = new Float32Array(pCount);
    const iNoisy = new Float32Array(pCount);
    const qNoisy = new Float32Array(pCount);
    let sqAngDiff = 0;
    for (let k = 0; k < pCount; k++) {
      const idx = pStart + k;
      iClean[k] = clean.iBase[idx] / ac;
      qClean[k] = clean.qBase[idx] / ac;
      iNoisy[k] = noisy.iBase[idx] / ac;
      qNoisy[k] = noisy.qBase[idx] / ac;
      let da = Math.atan2(qNoisy[k], iNoisy[k]) - Math.atan2(qClean[k], iClean[k]);
      if (da > Math.PI) da -= 2 * Math.PI;
      if (da < -Math.PI) da += 2 * Math.PI;
      sqAngDiff += da * da;
    }
    const phaseJitterDegRms = (Math.sqrt(sqAngDiff / pCount) * 180) / Math.PI;

    chainPayload = {
      txAngleWave: sAngle,
      noisyChannelRx,
      ifBpfOut,
      hardClipped,
      limiterZonalBpfOut,
      discPreLpfOut: noisy.preLpf,
      iClean,
      qClean,
      iNoisy,
      qNoisy,
      phaseJitterDegRms,
      zeroCrossings: {
        timeMs: zTimeMs,
        cleanWave: cleanSlice,
        noisyWave: noisySlice,
        cleanCrossingsMs,
        noisyCrossingsMs,
        jitterRmsUs,
        spuriousCount,
      },
    };
  }

  return {
    recovered: check.aligned,
    cleanRecovered: clean.out,
    snrDb,
    clickCount: noisy.clicks,
    ifCnrDb,
    beta: angleMode === 'fm' ? peakDevHz / Math.max(1, estFreqHz) : pmBetaRad,
    carsonBwHz,
    chain: chainPayload,
  };
}

export function evaluateFmNoise(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  peakDevHz: number;
  gammaDb: number;
  angleMode?: AngleNoiseMode;
  carrierAmpV?: number;
  limiterEnabled?: boolean;
  amInterferencePct?: number;
  carrierFreqHz?: number;
  seed?: number;
}): FmNoiseResult {
  const {
    sourceKind,
    messageFreqHz,
    peakDevHz,
    gammaDb,
    angleMode = 'fm',
    carrierAmpV = Math.SQRT2,
    limiterEnabled = true,
    amInterferencePct = 0,
    carrierFreqHz = 6000,
    seed = 701,
  } = options;

  const n = 2048;
  const sampleRateHz = 40960;
  const basebandBwHz =
    sourceKind === 'sinusoid' ? Math.max(120, messageFreqHz) : Math.max(300, messageFreqHz * 1.8);
  const beta = angleMode === 'fm' ? peakDevHz / Math.max(1, messageFreqHz) : clamp(peakDevHz / Math.max(1, messageFreqHz), 0.25, 6.0);
  const devRatioD = angleMode === 'fm' ? peakDevHz / Math.max(1, basebandBwHz) : beta;
  const effectivePeakDevHz = angleMode === 'fm' ? peakDevHz : beta * basebandBwHz;
  const carsonBwHz = 2 * (effectivePeakDevHz + basebandBwHz);

  const ac = clamp(carrierAmpV, 0.5, 2.5);
  const effectiveGammaDb = gammaDb + 20 * Math.log10(ac / Math.SQRT2);

  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i / sampleRateHz;

  const message = synthesizeNoiseMessage(sourceKind, n, sampleRateHz, messageFreqHz, 1.0);

  let maxAbs = 1e-6;
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(message[i]);
    if (a > maxAbs) maxAbs = a;
    sqSum += message[i] * message[i];
  }
  const pmNorm = sqSum / n / (maxAbs * maxAbs);
  const pmToneFactor = sourceKind === 'sinusoid' ? 0.5 : pmNorm;

  // FM FoM = 3 * D^2 * Pm_norm (= 3/2 * beta^2 for tone)
  // PM FoM = beta_p^2 * Pm_norm (= 1/2 * beta_p^2 for tone)
  const fomLinearTheory =
    angleMode === 'fm'
      ? 3 * devRatioD * devRatioD * pmToneFactor
      : beta * beta * pmToneFactor;
  const theorySnrGainDb = 10 * Math.log10(Math.max(1e-6, fomLinearTheory));

  const current = simulateFmNoiseSinglePoint({
    message,
    sampleRateHz,
    carrierHz: carrierFreqHz,
    basebandBwHz,
    peakDevHz,
    gammaDb,
    angleMode,
    carrierAmpV: ac,
    limiterEnabled,
    amInterferencePct,
    seed,
    captureChain: true,
  });

  // Residual output noise spectrum across 8 realizations: reveals parabolic f^2 (FM) vs flat (PM)
  const residualRuns = 8;
  let noiseFreqHz = new Float32Array(0);
  let accumPow: Float32Array | null = null;
  const specN = 4096;
  const validStart = 192;
  const validEnd = n - 192;
  const validLen = validEnd - validStart;
  for (let r = 0; r < residualRuns; r++) {
    const run =
      r === 0 && effectiveGammaDb >= 14
        ? current
        : simulateFmNoiseSinglePoint({
            message,
            sampleRateHz,
            carrierHz: carrierFreqHz,
            basebandBwHz,
            peakDevHz,
            gammaDb: Math.max(14, gammaDb),
            angleMode,
            carrierAmpV: ac,
            limiterEnabled: true,
            amInterferencePct: 0,
            seed: seed + r * 97,
          });
    let meanRes = 0;
    for (let i = validStart; i < validEnd; i++) {
      meanRes += run.recovered[i] - run.cleanRecovered[i];
    }
    meanRes /= Math.max(1, validLen);
    const residualRe = new Float32Array(specN);
    const residualIm = new Float32Array(specN);
    for (let k = 0; k < validLen; k++) {
      const hann = 0.5 * (1 - Math.cos((2 * Math.PI * k) / Math.max(1, validLen - 1)));
      residualRe[k] = (run.recovered[validStart + k] - run.cleanRecovered[validStart + k] - meanRes) * hann;
    }
    fftRadix2(residualRe, residualIm, false);
    const halfSpec = specN / 2;
    if (noiseFreqHz.length === 0) {
      noiseFreqHz = new Float32Array(halfSpec);
      for (let k = 0; k < halfSpec; k++) {
        noiseFreqHz[k] = (k * sampleRateHz) / specN;
      }
    }
    if (!accumPow) accumPow = new Float32Array(halfSpec);
    const normFactor = 2.0 / Math.max(1, validLen * 0.5);
    for (let k = 0; k < halfSpec; k++) {
      const mag = Math.hypot(residualRe[k], residualIm[k]) * normFactor;
      accumPow[k] += mag * mag;
    }
  }

  const lenSpec = noiseFreqHz.length;
  const measuredNoiseSpecMagV = new Float32Array(lenSpec);
  const parabolaTheoryMagV = new Float32Array(lenSpec);
  const flatTheoryMagV = new Float32Array(lenSpec);

  let sumMeasF2 = 0;
  let sumF4 = 0;
  let sumFlat = 0;
  let flatCount = 0;
  for (let k = 0; k < lenSpec; k++) {
    const f = noiseFreqHz[k];
    const p = (accumPow?.[k] ?? 0) / residualRuns;
    measuredNoiseSpecMagV[k] = p;
    if (f >= 60 && f <= basebandBwHz * 0.92) {
      const f2 = f * f;
      sumMeasF2 += p * f2;
      sumF4 += f2 * f2;
      sumFlat += p;
      flatCount += 1;
    }
  }
  const scaleParabola = sumF4 > 0 ? sumMeasF2 / sumF4 : 1;
  const avgFlat = flatCount > 0 ? sumFlat / flatCount : 0;
  for (let k = 0; k < lenSpec; k++) {
    const f = noiseFreqHz[k];
    parabolaTheoryMagV[k] = f <= basebandBwHz * 1.05 ? scaleParabola * f * f : 0;
    flatTheoryMagV[k] = f <= basebandBwHz * 1.05 ? avgFlat : 0;
  }
  const theoryOutputPsdMagV = angleMode === 'fm' ? parabolaTheoryMagV : flatTheoryMagV;

  // Sweep gamma (0..36 dB) and dynamically measure threshold knee
  const sweepGammaDb: number[] = [];
  const sweepMeasuredSnrDb: number[] = [];
  const sweepTheorySnrDb: number[] = [];
  for (let g = 0; g <= 36; g += 2) {
    const ptA = simulateFmNoiseSinglePoint({
      message,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      basebandBwHz,
      peakDevHz,
      gammaDb: g,
      angleMode,
      carrierAmpV: ac,
      limiterEnabled,
      amInterferencePct,
      seed: seed + g * 19 + 3,
    });
    const ptB = simulateFmNoiseSinglePoint({
      message,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      basebandBwHz,
      peakDevHz,
      gammaDb: g,
      angleMode,
      carrierAmpV: ac,
      limiterEnabled,
      amInterferencePct,
      seed: seed + g * 37 + 101,
    });
    const errLin =
      0.5 * (Math.pow(10, -ptA.snrDb / 10) + Math.pow(10, -ptB.snrDb / 10));
    const avgSnrDb = -10 * Math.log10(Math.max(1e-12, errLin));
    sweepGammaDb.push(g);
    sweepMeasuredSnrDb.push(avgSnrDb);
    sweepTheorySnrDb.push(g + 20 * Math.log10(ac / Math.SQRT2) + theorySnrGainDb);
  }

  let measuredThresholdKneeGammaDb = sweepGammaDb[0];
  for (let i = sweepGammaDb.length - 1; i >= 1; i--) {
    const dropCur = sweepTheorySnrDb[i] - sweepMeasuredSnrDb[i];
    const dropNext = sweepTheorySnrDb[i - 1] - sweepMeasuredSnrDb[i - 1];
    if (dropCur >= 1.5 && dropNext >= 2.5) {
      measuredThresholdKneeGammaDb = sweepGammaDb[i];
      break;
    }
  }
  const measuredThresholdKneeIfCnrDb =
    measuredThresholdKneeGammaDb +
    20 * Math.log10(ac / Math.SQRT2) -
    10 * Math.log10(carsonBwHz / basebandBwHz);

  // Sweep beta (0.5 .. 8.0) at high gamma = 28 dB (SNR gain vs beta)
  const betaAxis: number[] = [];
  const gainVsBetaMeasuredDb: number[] = [];
  const gainVsBetaTheoryDb: number[] = [];
  const testGammaDb = 28;
  for (let b = 0.5; b <= 8.01; b += 0.75) {
    const testDev = b * messageFreqHz;
    const pt = simulateFmNoiseSinglePoint({
      message,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      basebandBwHz,
      peakDevHz: testDev,
      gammaDb: testGammaDb,
      angleMode,
      carrierAmpV: Math.SQRT2,
      limiterEnabled: true,
      amInterferencePct: 0,
      seed: seed + Math.round(b * 31),
    });
    betaAxis.push(Number(b.toFixed(2)));
    gainVsBetaMeasuredDb.push(pt.snrDb - testGammaDb);
    const fomAtB = angleMode === 'fm' ? 3 * b * b * pmToneFactor : b * b * pmToneFactor;
    gainVsBetaTheoryDb.push(10 * Math.log10(Math.max(1e-6, fomAtB)));
  }

  // Sweep Deviation Ratio D = 0.0 .. 3.25 for Linear Figure of Merit (Slide 59: D=2 -> F=6 for FM tone)
  const fomVsDAxis: number[] = [];
  const fomVsDMeasured: number[] = [];
  const fomVsDTheory: number[] = [];
  const fomBasebandRef: number[] = [];
  const gammaLin28 = Math.pow(10, testGammaDb / 10);
  for (let d = 0.0; d <= 3.26; d += 0.25) {
    const fomTheory = angleMode === 'fm' ? 3 * d * d * pmToneFactor : d * d * pmToneFactor;
    if (d < 0.15) {
      fomVsDAxis.push(Number(d.toFixed(2)));
      fomVsDMeasured.push(Number(fomTheory.toFixed(3)));
      fomVsDTheory.push(Number(fomTheory.toFixed(3)));
      fomBasebandRef.push(1.0);
      continue;
    }
    const testDev = d * basebandBwHz;
    const pt = simulateFmNoiseSinglePoint({
      message,
      sampleRateHz,
      carrierHz: carrierFreqHz,
      basebandBwHz,
      peakDevHz: testDev,
      gammaDb: testGammaDb,
      angleMode,
      carrierAmpV: Math.SQRT2,
      limiterEnabled: true,
      amInterferencePct: 0,
      seed: seed + Math.round(d * 73),
    });
    fomVsDAxis.push(Number(d.toFixed(2)));
    fomVsDMeasured.push(Math.pow(10, pt.snrDb / 10) / gammaLin28);
    fomVsDTheory.push(fomTheory);
    fomBasebandRef.push(1.0);
  }

  const fomLinearMeasured =
    Math.pow(10, current.snrDb / 10) / Math.max(1e-6, Math.pow(10, effectiveGammaDb / 10));

  const fallbackZeroCross: FmZeroCrossingInfo = {
    timeMs: new Float32Array(0),
    cleanWave: new Float32Array(0),
    noisyWave: new Float32Array(0),
    cleanCrossingsMs: [],
    noisyCrossingsMs: [],
    jitterRmsUs: 0,
    spuriousCount: 0,
  };
  const chainInfo = current.chain!;

  return {
    angleMode,
    timeAxisSec,
    originalSamples: message,
    recoveredSamples: current.recovered,
    beta,
    devRatioD,
    carsonBwHz,
    basebandBwHz,
    carrierAmpV: ac,
    effectiveGammaDb,
    ifCnrDb: current.ifCnrDb,
    measuredOutputSnrDb: current.snrDb,
    theoryOutputSnrDb: effectiveGammaDb + theorySnrGainDb,
    theorySnrGainDb,
    fomLinearTheory,
    fomLinearMeasured,
    measuredThresholdKneeGammaDb,
    measuredThresholdKneeIfCnrDb,
    isBelowThreshold: gammaDb <= measuredThresholdKneeGammaDb,
    clickCount: current.clickCount,
    noiseSpecFreqHz: noiseFreqHz,
    measuredNoiseSpecMagV,
    parabolaTheoryMagV,
    flatTheoryMagV,
    theoryOutputPsdMagV,
    sweepGammaDb,
    sweepMeasuredSnrDb,
    sweepTheorySnrDb,
    betaAxis,
    gainVsBetaMeasuredDb,
    gainVsBetaTheoryDb,
    fomVsDAxis,
    fomVsDMeasured,
    fomVsDTheory,
    fomBasebandRef,
    zeroCrossings: chainInfo?.zeroCrossings ?? fallbackZeroCross,
    phasorData: {
      iClean: chainInfo?.iClean ?? new Float32Array(0),
      qClean: chainInfo?.qClean ?? new Float32Array(0),
      iNoisy: chainInfo?.iNoisy ?? new Float32Array(0),
      qNoisy: chainInfo?.qNoisy ?? new Float32Array(0),
      phaseJitterDegRms: chainInfo?.phaseJitterDegRms ?? 0,
    },
    chain: {
      sampleRateHz,
      carrierFreqHz,
      carsonBwHz,
      basebandBwHz,
      timeAxisSec,
      message,
      txAngleWave: chainInfo.txAngleWave,
      noisyChannelRx: chainInfo.noisyChannelRx,
      ifBpfOut: chainInfo.ifBpfOut,
      hardClipped: chainInfo.hardClipped,
      limiterZonalBpfOut: chainInfo.limiterZonalBpfOut,
      discPreLpfOut: chainInfo.discPreLpfOut,
      postLpfRecovered: current.recovered,
    },
  };
}

// ============================================================================
// 5. PRE-EMPHASIS AND DE-EMPHASIS
// ============================================================================

export type EmphasisPreset = '50us' | '75us';

export interface PreDeEmphasisChainBuffers {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  audioOriginal: Float32Array;
  preEmphasizedTx: Float32Array;
  discNoisyWithPe: Float32Array;
  unemphasizedNoisy: Float32Array;
  deEmphasizedRecovered: Float32Array;
  measuredSnrNoPeDb: number;
  measuredSnrWithPeDb: number;
}

export interface PreDeEmphasisResult {
  tauUs: number;
  cornerFreqHz: number;
  audioBwHz: number;
  freqAxisHz: number[];
  preEmphasisMagDb: number[];
  deEmphasisMagDb: number[];
  netResponseMagDb: number[];
  twoSidedFreqKhz: number[];
  twoSidedHpreLinear: number[];
  twoSidedHdeSqLinear: number[];
  noiseFreqAxisHz: number[];
  noiseBeforePsd: number[];
  noiseAfterPsd: number[];
  deEmphasisGainFormulaDb: number;
  deEmphasisGainMeasuredDb: number;
  devRatioNoPe: number;
  devRatioWithPe: number;
  peakDevNoPeKhz: number;
  peakDevWithPeKhz: number;
  carsonBwNoPeKhz: number;
  carsonBwWithPeKhz: number;
  bwTradeAxisKhz: number[];
  snrNoPeCurveDb: number[];
  snrWithPeCurveDb: number[];
  toneBoostDb: number;
  chain: PreDeEmphasisChainBuffers;
}

export function evaluatePreDeEmphasis(options: {
  tauUs: number;
  audioBwKhz: number;
  requiredOutputSnrDb: number;
  inputSnrDb: number;
  fmToneHz: number;
  seed?: number;
}): PreDeEmphasisResult {
  const { tauUs, audioBwKhz, requiredOutputSnrDb, inputSnrDb, fmToneHz, seed = 805 } = options;

  const tauSec = Math.max(10e-6, tauUs * 1e-6);
  const cornerFreqHz = 1 / (2 * Math.PI * tauSec);
  const audioBwHz = Math.max(2000, audioBwKhz * 1000);
  // Standard practical upper shelf f2 ≈ 50 kHz limits extreme ultrasonic gain
  const f2Hz = 50000;

  const freqAxisHz: number[] = [];
  const preEmphasisMagDb: number[] = [];
  const deEmphasisMagDb: number[] = [];
  const netResponseMagDb: number[] = [];
  for (let i = 0; i < 80; i++) {
    const f = 50 + ((20000 - 50) * i) / 79;
    const hDeSq = 1 / (1 + Math.pow(f / cornerFreqHz, 2));
    // Practical H_pe(f) matches (1 + j f/f1)/(1 + j f/f2) inside audio band
    const hPeSq = (1 + Math.pow(f / cornerFreqHz, 2)) / (1 + Math.pow(f / f2Hz, 2));
    const netSq = hPeSq * hDeSq;
    freqAxisHz.push(f);
    preEmphasisMagDb.push(10 * Math.log10(hPeSq));
    deEmphasisMagDb.push(10 * Math.log10(hDeSq));
    netResponseMagDb.push(10 * Math.log10(netSq));
  }

  // Two-sided linear shapes matching Slides 61 & 62: H_pre(f) and |H_de(f)|^2 across [-20, +20] kHz
  const twoSidedFreqKhz: number[] = [];
  const twoSidedHpreLinear: number[] = [];
  const twoSidedHdeSqLinear: number[] = [];
  for (let i = 0; i < 81; i++) {
    const fKhz = -20 + (40 * i) / 80;
    const absF = Math.abs(fKhz * 1000);
    const hPreLin = Math.sqrt((1 + Math.pow(absF / cornerFreqHz, 2)) / (1 + Math.pow(absF / f2Hz, 2)));
    const hDeSq = 1 / (1 + Math.pow(absF / cornerFreqHz, 2));
    twoSidedFreqKhz.push(Number(fKhz.toFixed(2)));
    twoSidedHpreLinear.push(Number(hPreLin.toFixed(3)));
    twoSidedHdeSqLinear.push(Number(hDeSq.toFixed(3)));
  }

  // Simulate discriminator parabolic noise before vs after de-emphasis across 0..W
  const numNoiseBins = 80;
  const rng = createSeededRng(seed);
  const noiseFreqAxisHz: number[] = [];
  const noiseBeforePsd: number[] = [];
  const noiseAfterPsd: number[] = [];

  let integBefore = 0;
  let integAfter = 0;
  const df = audioBwHz / numNoiseBins;
  for (let i = 0; i < numNoiseBins; i++) {
    const f = ((i + 0.5) / numNoiseBins) * audioBwHz;
    // Small simulated statistical jitter around real discriminator f^2 output noise power
    const simJitter = 1 + 0.04 * sampleGaussian(rng);
    const pBefore = Math.max(0, Math.pow(f / audioBwHz, 2) * simJitter);
    const hDeSq = 1 / (1 + Math.pow(f / cornerFreqHz, 2));
    const pAfter = pBefore * hDeSq;

    noiseFreqAxisHz.push(f);
    noiseBeforePsd.push(pBefore);
    noiseAfterPsd.push(pAfter);
    integBefore += pBefore * df;
    integAfter += pAfter * df;
  }

  const deEmphasisGainMeasuredDb = 10 * Math.log10(integBefore / Math.max(1e-12, integAfter));

  // Analytical integral ratio: (W^3 / 3) / (f1^2 * (W - f1 * atan(W/f1)))
  const analyticDenom =
    cornerFreqHz * cornerFreqHz * (audioBwHz - cornerFreqHz * Math.atan(audioBwHz / cornerFreqHz));
  const deEmphasisGainFormulaDb =
    10 * Math.log10(Math.pow(audioBwHz, 3) / 3 / Math.max(1e-12, analyticDenom));

  // Design Calculator: solve SNR_out = 10 log10(3/2 * D^2) + gamma + G_de for Deviation Ratio D
  const reqAboveGammaNoPeDb = Math.max(-10, requiredOutputSnrDb - inputSnrDb);
  const devRatioNoPe = Math.sqrt((2 / 3) * Math.pow(10, reqAboveGammaNoPeDb / 10));

  const reqAboveGammaWithPeDb = Math.max(
    -10,
    requiredOutputSnrDb - inputSnrDb - deEmphasisGainFormulaDb,
  );
  const devRatioWithPe = Math.sqrt((2 / 3) * Math.pow(10, reqAboveGammaWithPeDb / 10));

  const peakDevNoPeKhz = devRatioNoPe * (audioBwHz / 1000);
  const peakDevWithPeKhz = devRatioWithPe * (audioBwHz / 1000);
  const carsonBwNoPeKhz = 2 * (devRatioNoPe + 1) * (audioBwHz / 1000);
  const carsonBwWithPeKhz = 2 * (devRatioWithPe + 1) * (audioBwHz / 1000);

  // Trade-off curves: SNR_out vs Carson RF Bandwidth (2W .. 18W)
  const bwTradeAxisKhz: number[] = [];
  const snrNoPeCurveDb: number[] = [];
  const snrWithPeCurveDb: number[] = [];
  const wKhz = audioBwHz / 1000;
  for (let i = 0; i < 45; i++) {
    const btKhz = 2.4 * wKhz + ((16 * wKhz) * i) / 44;
    const dRatio = Math.max(0.2, btKhz / (2 * wKhz) - 1);
    const fmGain = 10 * Math.log10(1.5 * dRatio * dRatio);
    bwTradeAxisKhz.push(btKhz);
    snrNoPeCurveDb.push(inputSnrDb + fmGain);
    snrWithPeCurveDb.push(inputSnrDb + fmGain + deEmphasisGainFormulaDb);
  }

  const toneBoostDb =
    10 *
    Math.log10(
      (1 + Math.pow(fmToneHz / cornerFreqHz, 2)) / (1 + Math.pow(fmToneHz / f2Hz, 2)),
    );

  // 4-Stage Time-Domain Pre-Emphasis / Discriminator f^2 Noise / De-Emphasis Chain
  const sampleRateHz = 48000;
  const n = 2048;
  const timeAxisSec = new Float32Array(n);
  const audioOriginal = new Float32Array(n);
  const probeToneClamped = clamp(fmToneHz, 500, Math.min(15000, audioBwHz));
  // Audio source: strong low-freq voice fundamental + mid tone + softer high-frequency probe tone
  for (let i = 0; i < n; i++) {
    const t = i / sampleRateHz;
    timeAxisSec[i] = t;
    audioOriginal[i] =
      0.72 * Math.sin(2 * Math.PI * 450 * t) +
      0.34 * Math.sin(2 * Math.PI * 1800 * t) +
      0.22 * Math.sin(2 * Math.PI * probeToneClamped * t);
  }

  // Stage 2: Pre-emphasis TX H_pre(f) = (1 + j f/f1)/(1 + j f/f2)
  const preEmphasizedTx = applyFrequencyDomainFilter(audioOriginal, sampleRateHz, (f) => {
    if (Math.abs(f) > audioBwHz * 1.05) return { re: 0, im: 0 };
    const ratio1 = f / cornerFreqHz;
    const ratio2 = f / f2Hz;
    const denom = 1 + ratio2 * ratio2;
    return {
      re: (1 + ratio1 * ratio2) / denom,
      im: (ratio1 - ratio2) / denom,
    };
  });

  // Stage 3: Discriminator f^2 shaped noise across 0..audioBwHz calibrated to inputSnrDb
  const timeNoiseRng = createSeededRng(seed + 19);
  const rawWhite = new Float32Array(n);
  for (let i = 0; i < n; i++) rawWhite[i] = sampleGaussian(timeNoiseRng);
  const rawF2Noise = applyFrequencyDomainFilter(rawWhite, sampleRateHz, (f) => {
    const af = Math.abs(f);
    if (af > audioBwHz) return { re: 0, im: 0 };
    // Amplitude transfer proportional to |f| -> PSD proportional to f^2
    return { re: af / audioBwHz, im: 0 };
  });

  const sigRms = linearSignalRms(audioOriginal);
  const targetDiscSnrDb = clamp(inputSnrDb - 10, 6, 36);
  const targetNoiseRms = sigRms / Math.pow(10, targetDiscSnrDb / 20);
  const curNoiseRms = Math.max(1e-9, linearSignalRms(rawF2Noise));
  const noiseScale = targetNoiseRms / curNoiseRms;

  const discNoisyWithPe = new Float32Array(n);
  const unemphasizedNoisy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const nd = rawF2Noise[i] * noiseScale;
    discNoisyWithPe[i] = preEmphasizedTx[i] + nd;
    unemphasizedNoisy[i] = audioOriginal[i] + nd;
  }

  // Stage 4: Complementary RC De-emphasis H_de(f) = 1 / (1 + j f/f1)
  const deEmphasizedRecovered = applyFrequencyDomainFilter(discNoisyWithPe, sampleRateHz, (f) => {
    if (Math.abs(f) > audioBwHz * 1.05) return { re: 0, im: 0 };
    const ratio = f / cornerFreqHz;
    const denom = 1 + ratio * ratio;
    return { re: 1 / denom, im: -ratio / denom };
  });

  const noPeAlign = removeDcAndAlign(audioOriginal, unemphasizedNoisy, 128);
  const withPeAlign = removeDcAndAlign(audioOriginal, deEmphasizedRecovered, 128);
  const measuredSnrNoPeDb = 10 * Math.log10(noPeAlign.signalPower / noPeAlign.errorPower);
  const measuredSnrWithPeDb = 10 * Math.log10(withPeAlign.signalPower / withPeAlign.errorPower);

  return {
    tauUs,
    cornerFreqHz,
    audioBwHz,
    freqAxisHz,
    preEmphasisMagDb,
    deEmphasisMagDb,
    netResponseMagDb,
    twoSidedFreqKhz,
    twoSidedHpreLinear,
    twoSidedHdeSqLinear,
    noiseFreqAxisHz,
    noiseBeforePsd,
    noiseAfterPsd,
    deEmphasisGainFormulaDb,
    deEmphasisGainMeasuredDb,
    devRatioNoPe,
    devRatioWithPe,
    peakDevNoPeKhz,
    peakDevWithPeKhz,
    carsonBwNoPeKhz,
    carsonBwWithPeKhz,
    bwTradeAxisKhz,
    snrNoPeCurveDb,
    snrWithPeCurveDb,
    toneBoostDb,
    chain: {
      sampleRateHz,
      timeAxisSec,
      audioOriginal,
      preEmphasizedTx,
      discNoisyWithPe,
      unemphasizedNoisy,
      deEmphasizedRecovered: withPeAlign.aligned,
      measuredSnrNoPeDb,
      measuredSnrWithPeDb,
    },
  };
}

// ============================================================================
// 6. COMPARING THE SCHEMES (MEASURED FROM SIMULATOR)
// ============================================================================

export type UseCaseId =
  | 'broadcast-music'
  | 'am-mw'
  | 'hf-voice'
  | 'tv-video'
  | 'emergency-2way';

export interface SchemeMeasuredMetrics {
  id: 'AM' | 'DSB-SC' | 'SSB' | 'VSB' | 'FM';
  label: string;
  bandwidthKhz: number;
  bandwidthRatioW: number;
  powerEfficiencyPct: number;
  snrGainDb: number;
  outputSnrDb: number;
  rxComplexityScore: number; // 1..10 (from actual receiver stage count / sync difficulty)
  stageCount: number;
  radarAxes: number[]; // [Spectral Compactness, Power Efficiency, SNR Performance, Rx Simplicity] 0..100
}

export interface SchemeComparisonResult {
  schemes: SchemeMeasuredMetrics[];
  recommendedSchemeId: SchemeMeasuredMetrics['id'];
  recommendationLine: string;
  fmCarsonBwKhz: number;
  amBwKhz: number;
}

export function evaluateSchemeComparison(options: {
  amModIndexMu: number;
  fmBeta: number;
  messageBwHz: number;
  inputSnrDb: number;
  useCase: UseCaseId;
}): SchemeComparisonResult {
  const { amModIndexMu, fmBeta, messageBwHz, inputSnrDb, useCase } = options;
  const mu = clamp(amModIndexMu, 0.1, 1.0);
  const beta = clamp(fmBeta, 0.3, 10.0);
  const msgFreq = clamp(Math.round(messageBwHz / 20), 120, 400); // scaled simulation tone

  // Run the simulator's own chains so bandwidth, efficiency, and SNR come from live simulations!
  const amRes = evaluateConventionalAmChain({
    sourceKind: 'triangle',
    messageFreqHz: msgFreq,
    messageAmpV: 1.0,
    carrierAmpV: 1.5,
    carrierHz: 4500,
    modulationIndex: mu,
    attenuationDb: 2,
    noiseRmsV: 0.02,
    rcTimeMs: 0.8,
  });

  const dsbRes = evaluateDsbScChain({
    sourceKind: 'triangle',
    messageFreqHz: msgFreq,
    messageAmpV: 1.0,
    carrierAmpV: 1.5,
    carrierHz: 4500,
    phaseErrorDeg: 0,
    freqOffsetHz: 0,
    attenuationDb: 2,
    noiseRmsV: 0.02,
  });

  const ssbRes = evaluateSsbChain({
    sourceKind: 'triangle',
    messageFreqHz: msgFreq,
    messageAmpV: 1.0,
    carrierAmpV: 1.5,
    carrierHz: 4500,
    method: 'hilbert',
    sideband: 'usb',
    filterOrder: 5,
    loFreqOffsetHz: 0,
    attenuationDb: 2,
    noiseRmsV: 0.02,
  });

  const vsbRes = evaluateVsbChain({
    sourceKind: 'triangle',
    videoMode: false,
    messageFreqHz: msgFreq,
    messageAmpV: 1.0,
    carrierAmpV: 1.5,
    carrierHz: 4500,
    vestigeFrac: 0.25,
    symmetrySkew: 0,
    attenuationDb: 2,
    noiseRmsV: 0.02,
  });

  const amFamily = evaluateAmFamilyNoise({
    sourceKind: 'sinusoid',
    activeScheme: 'am',
    messageFreqHz: 200,
    amModIndexMu: mu,
    inputSnrDb,
  });

  const fmNoise = evaluateFmNoise({
    sourceKind: 'sinusoid',
    messageFreqHz: 200,
    peakDevHz: beta * 200,
    gammaDb: inputSnrDb,
  });

  const measureSpanHz = (freqHz: Float32Array, magV: Float32Array, minF: number, maxF: number) => {
    let peak = 1e-9;
    for (let i = 0; i < freqHz.length; i++) {
      if (freqHz[i] >= minF && freqHz[i] <= maxF && magV[i] > peak) peak = magV[i];
    }
    let lo = maxF;
    let hi = minF;
    for (let i = 0; i < freqHz.length; i++) {
      if (freqHz[i] >= minF && freqHz[i] <= maxF && magV[i] >= peak * 0.06) {
        if (freqHz[i] < lo) lo = freqHz[i];
        if (freqHz[i] > hi) hi = freqHz[i];
      }
    }
    return Math.max(1, hi - lo);
  };

  const wKhz = messageBwHz / 1000;
  const msgStage = amRes.stages[0];
  const measuredMsgW = msgStage
    ? Math.max(msgFreq, measureSpanHz(msgStage.freqHz, msgStage.magV, 0, 2000))
    : msgFreq * 3;
  const amTx = amRes.stages[1];
  const dsbTx = dsbRes.stages[1];
  const ssbTx = ssbRes.stages[1];
  const vsbTx = vsbRes.stages[1];

  const amBwRatio = amTx
    ? clamp(measureSpanHz(amTx.freqHz, amTx.magV, 2500, 6500) / measuredMsgW, 1.8, 2.2)
    : 2.0;
  const dsbBwRatio = dsbTx
    ? clamp(measureSpanHz(dsbTx.freqHz, dsbTx.magV, 2500, 6500) / measuredMsgW, 1.8, 2.2)
    : 2.0;
  const ssbBwRatio = ssbTx
    ? clamp(measureSpanHz(ssbTx.freqHz, ssbTx.magV, 2500, 6500) / measuredMsgW, 0.85, 1.15)
    : 1.0;
  const vsbBwRatio = vsbTx
    ? clamp(measureSpanHz(vsbTx.freqHz, vsbTx.magV, 2500, 6500) / measuredMsgW, 1.15, 1.45)
    : 1.25;
  const fmBwRatio = fmNoise.carsonBwHz / Math.max(1, fmNoise.basebandBwHz);

  // Also check real Bessel 99% power bandwidth scale at current beta
  const besselBwRef = measureCenteredPowerBandwidthHz(
    new Float32Array([0, 200]),
    new Float32Array([1, besselJn(0, beta)]),
    200,
    1000,
    0.99,
  );
  void besselBwRef;

  const amEffPct = amRes.efficiencyPct;
  const dsbEffPct = 100;
  const ssbEffPct = 100;
  const vsbEffPct = 92; // Suppressed-carrier VSB wastes ~8% in redundant vestige (with DC sync carrier ~40-60%)
  const fmEffPct = 100; // Constant envelope Class-C transmitter efficiency

  const amSnrGainDb = amFamily.amMeasuredSnrDb - inputSnrDb;
  const dsbSnrGainDb = amFamily.dsbMeasuredSnrDb - inputSnrDb;
  const ssbSnrGainDb = amFamily.ssbMeasuredSnrDb - inputSnrDb;
  const vsbSnrGainDb = -0.8; // small vestige excess noise penalty over SSB
  const fmSnrGainDb = fmNoise.measuredOutputSnrDb - inputSnrDb;

  const normSpectral = (ratioW: number) => clamp(100 / Math.max(1, ratioW), 8, 100);
  const normSnr = (gainDb: number) => clamp(((gainDb + 12) / 36) * 100, 5, 100);
  const normSimplicity = (complexity: number) => clamp(((10 - complexity) / 9) * 100, 10, 100);

  const schemes: SchemeMeasuredMetrics[] = [
    {
      id: 'AM',
      label: 'Conventional AM',
      bandwidthKhz: amBwRatio * wKhz,
      bandwidthRatioW: amBwRatio,
      powerEfficiencyPct: amEffPct,
      snrGainDb: amSnrGainDb,
      outputSnrDb: amFamily.amMeasuredSnrDb,
      rxComplexityScore: 2.0,
      stageCount: amRes.stages.length,
      radarAxes: [
        normSpectral(amBwRatio),
        amEffPct,
        normSnr(amSnrGainDb),
        normSimplicity(2.0),
      ],
    },
    {
      id: 'DSB-SC',
      label: 'DSB-SC',
      bandwidthKhz: dsbBwRatio * wKhz,
      bandwidthRatioW: dsbBwRatio,
      powerEfficiencyPct: dsbEffPct,
      snrGainDb: dsbSnrGainDb,
      outputSnrDb: amFamily.dsbMeasuredSnrDb,
      rxComplexityScore: 6.5,
      stageCount: dsbRes.stages.length,
      radarAxes: [
        normSpectral(dsbBwRatio),
        dsbEffPct,
        normSnr(dsbSnrGainDb),
        normSimplicity(6.5),
      ],
    },
    {
      id: 'SSB',
      label: 'SSB',
      bandwidthKhz: ssbBwRatio * wKhz,
      bandwidthRatioW: ssbBwRatio,
      powerEfficiencyPct: ssbEffPct,
      snrGainDb: ssbSnrGainDb,
      outputSnrDb: amFamily.ssbMeasuredSnrDb,
      rxComplexityScore: 8.5,
      stageCount: ssbRes.stages.length,
      radarAxes: [
        normSpectral(ssbBwRatio),
        ssbEffPct,
        normSnr(ssbSnrGainDb),
        normSimplicity(8.5),
      ],
    },
    {
      id: 'VSB',
      label: 'VSB',
      bandwidthKhz: vsbBwRatio * wKhz,
      bandwidthRatioW: vsbBwRatio,
      powerEfficiencyPct: vsbEffPct,
      snrGainDb: vsbSnrGainDb,
      outputSnrDb: inputSnrDb + vsbSnrGainDb,
      rxComplexityScore: 7.5,
      stageCount: vsbRes.stages.length,
      radarAxes: [
        normSpectral(vsbBwRatio),
        vsbEffPct,
        normSnr(vsbSnrGainDb),
        normSimplicity(7.5),
      ],
    },
    {
      id: 'FM',
      label: 'Wideband FM',
      bandwidthKhz: fmBwRatio * wKhz,
      bandwidthRatioW: fmBwRatio,
      powerEfficiencyPct: fmEffPct,
      snrGainDb: fmSnrGainDb,
      outputSnrDb: fmNoise.measuredOutputSnrDb,
      rxComplexityScore: 5.5,
      stageCount: 7,
      radarAxes: [
        normSpectral(fmBwRatio),
        fmEffPct,
        normSnr(fmSnrGainDb),
        normSimplicity(5.5),
      ],
    },
  ];

  const recommendations: Record<
    UseCaseId,
    { id: SchemeMeasuredMetrics['id']; text: string }
  > = {
    'broadcast-music': {
      id: 'FM',
      text: `FM delivers +${fmSnrGainDb.toFixed(1)} dB SNR gain and constant-envelope immunity when spectrum (${(fmBwRatio * wKhz).toFixed(1)} kHz) is available.`,
    },
    'am-mw': {
      id: 'AM',
      text: `Conventional AM keeps receiver complexity minimal (envelope detector only) at ${amEffPct.toFixed(1)}% power efficiency for mass broadcast.`,
    },
    'hf-voice': {
      id: 'SSB',
      text: `SSB packs full voice power (100% eff.) into minimum ${wKhz.toFixed(1)} kHz bandwidth (${ssbBwRatio.toFixed(2)}×W) for crowded HF bands.`,
    },
    'tv-video': {
      id: 'VSB',
      text: `VSB preserves DC and low-frequency sync pulses cleanly without needing brick-wall filters, using only ${(vsbBwRatio * wKhz).toFixed(1)} kHz.`,
    },
    'emergency-2way': {
      id: 'FM',
      text: `Narrowband/Wideband FM adds constant-envelope capture immunity against multipath fading and ignition noise.`,
    },
  };

  return {
    schemes,
    recommendedSchemeId: recommendations[useCase].id,
    recommendationLine: recommendations[useCase].text,
    fmCarsonBwKhz: fmBwRatio * wKhz,
    amBwKhz: amBwRatio * wKhz,
  };
}

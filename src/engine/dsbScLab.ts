import {
  computeHilbertTransform,
  fillGaussianNoise,
  planSampleRateHz,
} from './dsp';
import {
  applyFrequencyDomainFilter,
  computeSamplePowerW,
} from './fundamentals';
import {
  buildSourceSamples,
  computeStageSpectrum,
  type AmSourceKind,
  type DsbModulatorType,
} from './amplitudeModulation';

export type DsbDemodMethod = 'coherent' | 'squaring' | 'costas';
export type DsbPhaseMode = 'constant' | 'time-varying';
export type DsbCostasInitMode = 'normal' | 'large-phase' | 'freq-offset' | 'phase-hit' | 'unlocked';

export interface DsbLabParams {
  // Message Source (Part 2 & Part 13)
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  dcOffsetV: number;
  messagePhaseDeg: number;
  messageBandwidthHz: number;
  customAudioSamples?: Float32Array | null;
  customAudioSampleRateHz?: number;

  // Transmitter Generation (Part 4 & Part 13)
  modulatorType: DsbModulatorType;
  carrierAmpV: number;
  carrierHz: number;
  modSensitivityKm: number;
  txOutputGain: number;

  // Product Modulator specifics
  productCarrierLeakageV: number;
  productNonlinearityA2: number;
  productNonlinearityA3: number;

  // Balanced AM Modulator specifics (2 parallel branches, Slide 48)
  branchGain: number;
  upperBranchGain: number;
  lowerBranchGain: number;
  carrierDistImbalancePct: number;
  messageInversionErrorPct: number;
  branchRelPhaseDeg: number;

  // Diode Ring Modulator specifics (4-diode ring + transformers + BPF, Slide 48)
  carrierDriveAmpV: number;
  diodeThresholdV: number;
  diodeMismatchPct: number;
  transformerImbalancePct: number;
  ringBpfBandwidthHz: number;

  // Channel & Receiver Preparation (Part 6)
  attenuationDb: number;
  noiseRmsV: number;
  interfererAmpV: number;
  interfererFreqHz: number;
  channelFreqOffsetHz: number;
  channelPhaseDisturbDeg: number;
  rxBpfCenterHz: number;
  rxBpfBandwidthHz: number;

  // Receiver / Demodulation Method (Part 7)
  demodMethod: DsbDemodMethod;

  // Method A: Coherent Product Detector (Part 8)
  loAmpV: number;
  loPhaseErrorDeg: number;
  loFreqOffsetHz: number;
  loPhaseMode: DsbPhaseMode;
  phaseJitterAmpDeg: number;
  phaseJitterRateHz: number;
  lpfCutoffHz: number;
  lpfOrder: 2 | 4 | 6 | 8;
  dcRemoval: boolean;
  outputGain: number;

  // Method B: Squaring Loop (Part 9, Slide 55)
  squarerInputGain: number;
  sqBpfBandwidthHz: number;
  sqBpfOffsetHz: number;
  limiterThresholdV: number;
  divideByTwoPhaseInvert: boolean;

  // Method C: Costas Loop (Part 10, Slide 56)
  costasInitFreqErrHz: number;
  costasInitPhaseDeg: number;
  costasFreeRunningFreqHz: number;
  costasVcoSensitivityHzPerV: number;
  costasPhaseDetectorGain: number;
  costasLoopBwHz: number;
  costasDampingZeta: number;
  costasInitMode: DsbCostasInitMode;
  costasDisturbPhaseDeg: number;
  costasDisturbFreqHz: number;
  costasDisturbAtFrac: number;
  costasFlipPolarity: boolean;

  seed?: number;
}

export const DEFAULT_DSB_LAB_PARAMS: DsbLabParams = {
  sourceKind: 'sinusoid',
  messageFreqHz: 140,
  messageAmpV: 1.0,
  dcOffsetV: 0.0,
  messagePhaseDeg: 0,
  messageBandwidthHz: 600,
  customAudioSamples: null,

  modulatorType: 'balanced',
  carrierAmpV: 1.5,
  carrierHz: 3500,
  modSensitivityKm: 1.0,
  txOutputGain: 1.0,

  productCarrierLeakageV: 0,
  productNonlinearityA2: 0,
  productNonlinearityA3: 0,

  branchGain: 1.0,
  upperBranchGain: 1.0,
  lowerBranchGain: 1.0,
  carrierDistImbalancePct: 0,
  messageInversionErrorPct: 0,
  branchRelPhaseDeg: 0,

  carrierDriveAmpV: 2.0,
  diodeThresholdV: 0.0,
  diodeMismatchPct: 0,
  transformerImbalancePct: 0,
  ringBpfBandwidthHz: 1400,

  attenuationDb: 2.0,
  noiseRmsV: 0.03,
  interfererAmpV: 0.0,
  interfererFreqHz: 4900,
  channelFreqOffsetHz: 0,
  channelPhaseDisturbDeg: 0,
  rxBpfCenterHz: 3500,
  rxBpfBandwidthHz: 1600,

  demodMethod: 'coherent',

  loAmpV: 2.0,
  loPhaseErrorDeg: 0,
  loFreqOffsetHz: 0,
  loPhaseMode: 'constant',
  phaseJitterAmpDeg: 25,
  phaseJitterRateHz: 24,
  lpfCutoffHz: 500,
  lpfOrder: 4,
  dcRemoval: true,
  outputGain: 1.0,

  squarerInputGain: 1.0,
  sqBpfBandwidthHz: 450,
  sqBpfOffsetHz: 0,
  limiterThresholdV: 0.15,
  divideByTwoPhaseInvert: false,

  costasInitFreqErrHz: 12,
  costasInitPhaseDeg: 45,
  costasFreeRunningFreqHz: 3488,
  costasVcoSensitivityHzPerV: 45,
  costasPhaseDetectorGain: 1.0,
  costasLoopBwHz: 50,
  costasDampingZeta: 0.707,
  costasInitMode: 'normal',
  costasDisturbPhaseDeg: 0,
  costasDisturbFreqHz: 0,
  costasDisturbAtFrac: 0.45,
  costasFlipPolarity: false,

  seed: 202,
};

export interface ComplexEnvelopeData {
  iEnv: Float32Array;
  qEnv: Float32Array;
  magEnv: Float32Array;
  phaseRadEnv: Float32Array;
  zeroCrossingTimesSec: number[];
}

export interface SquaringLoopData {
  squarerIn: Float32Array;
  squarerOut: Float32Array;
  squarerSpecFreqHz: Float32Array;
  squarerSpecMagV: Float32Array;
  bpf2fcOut: Float32Array;
  bpf2fcSpecMagV: Float32Array;
  limiterOut: Float32Array;
  dividedOut: Float32Array;
  recoveredCarrier: Float32Array;
  recoveredCarrierSpecMagV: Float32Array;
  meanSquareMessage: number;
  tone2fcSnrDb: number;
  phaseJitterRmsDeg: number;
  phaseAmbiguity180: boolean;
  status: 'locked' | 'degraded' | 'failed';
  statusReason: string;
}

export interface CostasLoopData {
  loI: Float32Array;
  loQ: Float32Array;
  mixedI: Float32Array;
  mixedQ: Float32Array;
  lpfI: Float32Array;
  lpfQ: Float32Array;
  discriminator: Float32Array;
  loopFilterOut: Float32Array;
  vcoControlV: Float32Array;
  vcoFreqHz: Float32Array;
  phaseErrorDeg: Float32Array;
  recoveredCarrier: Float32Array;
  recoveredMessage: Float32Array;
  lockStatus: 'locked-0' | 'locked-180' | 'acquiring' | 'unlocked';
  lockLabel: string;
  finalPhaseErrDeg: number;
  finalFreqErrHz: number;
  settlingTimeMs: number | null;
  hasUsableSignal: boolean;
  is180Inverted: boolean;
  stableEquilibriaDeg: number[];
  unstableEquilibriaDeg: number[];
}

export interface MethodComparisonRow {
  id: string;
  name: string;
  carrierSuppressionDb?: number;
  outputGainRatio?: number;
  recoveredNrmsePct?: number;
  postSnrDb?: number;
  recoveryStatus?: string;
}

export interface EnvelopeFailureDemo {
  idealAbsEnvelope: Float32Array;
  diodeRcEnvelopeOut: Float32Array;
  coherentOut: Float32Array;
  envelopeNrmsePct: number;
  coherentNrmsePct: number;
}

export interface DsbLabResult {
  sampleRateHz: number;
  sampleCount: number;
  timeAxisSec: Float32Array;
  freqHz: Float32Array;

  // Source & Intro
  messageSamples: Float32Array;
  messageSpecMagV: Float32Array;
  carrierSamples: Float32Array;
  carrierSpecMagV: Float32Array;
  introIdealDsbSamples: Float32Array;
  introIdealDsbSpecMagV: Float32Array;
  effectiveMsgBwHz: number;
  theoreticalSingleToneSbAmpV: number;
  complexEnvelope: ComplexEnvelopeData;

  // Transmitter / Generation Signals
  invertedMessageSamples: Float32Array;
  txBranchUpperCarrierSamples: Float32Array;
  txBranchLowerCarrierSamples: Float32Array;
  txBranchPlusSamples: Float32Array;
  txBranchMinusSamples: Float32Array;
  ringSwitchSamples: Float32Array;
  ringRawSamples: Float32Array;
  ringRawSpecMagV: Float32Array;
  ringBpfMagResponse: Float32Array;
  txOutputSamples: Float32Array;
  txOutputSpecMagV: Float32Array;

  // Channel & Rx Preparation
  channelNoisySamples: Float32Array;
  channelPreBpfSpecMagV: Float32Array;
  rxBpfMagResponse: Float32Array;
  rxFilteredSamples: Float32Array;
  rxFilteredSpecMagV: Float32Array;
  noiseSpectralDensityV2PerHz: number;
  predetectionSnrDb: number;
  residualCarrierPresenceDb: number;

  // Receiver Active Path (selected method)
  activeLoSamples: Float32Array;
  activeLoSpecMagV: Float32Array;
  activeMixedPreLpfSamples: Float32Array;
  activeMixedPreLpfSpecMagV: Float32Array;
  activePostLpfSamples: Float32Array;
  activeRecoveredSamples: Float32Array;
  activeRecoveredSpecMagV: Float32Array;
  activeAlignedRefSamples: Float32Array;
  lpfDelaySec: number;

  // Coherent Detector specific (also always available for fair comparison)
  coherentLoSamples: Float32Array;
  coherentMixedSamples: Float32Array;
  coherentRecoveredSamples: Float32Array;
  beatingEnvelopeUpper: Float32Array;
  beatingEnvelopeLower: Float32Array;
  signFlipsPerSec: number;

  // Carrier Recovery Engines
  squaringLoop: SquaringLoopData;
  costasLoop: CostasLoopData;

  // Envelope Failure & Comparison
  envelopeFailure: EnvelopeFailureDemo;
  generationComparison: MethodComparisonRow[];
  demodulationComparison: MethodComparisonRow[];

  // Performance Metrics (Part 14)
  metrics: {
    transmissionBwHz: number;
    carrierSuppressionDbc: number;
    totalTxPowerW: number;
    theoreticalTxPowerW: number;
    rxSignalPowerW: number;
    predetectionSnrDb: number;
    postdetectionSnrDb: number;
    theoreticalPostSnrDb: number;
    gainNormalizedNrmsePct: number;
    gainExactNrmsePct: number;
    recoveredGainRatio: number;
    expectedNominalGainRatio: number;
    dcResidualV: number;
    loFreqErrorHz: number;
    loPhaseErrorDeg: number;
    carrierRecoveryStatus: string;
  };
}

/**
 * Compute DC group delay (in seconds) of an N-th order Butterworth lowpass filter.
 */
export function computeButterworthGroupDelaySec(cutoffHz: number, order: 2 | 4 | 6 | 8): number {
  const wc = 2 * Math.PI * Math.max(20, cutoffHz);
  let sum = 0;
  const pairs = order / 2;
  for (let k = 0; k < pairs; k++) {
    const angle = ((2 * k + 1) * Math.PI) / (2 * order);
    sum += 2 * Math.sin(angle);
  }
  return sum / wc;
}

/**
 * Causal cascaded N-th order Butterworth IIR lowpass filter (order 2, 4, 6, 8).
 */
export function applyCausalButterworthLowpass(
  input: Float32Array,
  sampleRateHz: number,
  cutoffHz: number,
  order: 2 | 4 | 6 | 8 = 4,
): Float32Array {
  const n = input.length;
  const fc = Math.max(20, Math.min(cutoffHz, sampleRateHz * 0.42));
  const k = Math.tan((Math.PI * fc) / sampleRateHz);
  const k2 = k * k;
  const pairs = order / 2;

  let current = new Float32Array(input);
  for (let s = 0; s < pairs; s++) {
    const theta = ((2 * s + 1) * Math.PI) / (2 * order);
    // Pole damping factor = sin(theta) for pole angle measured from jw-axis
    const damp = 2 * Math.sin(theta);
    const norm = 1 / (1 + damp * k + k2);
    const b0 = k2 * norm;
    const b1 = 2 * b0;
    const b2 = b0;
    const a1 = 2 * (k2 - 1) * norm;
    const a2 = (1 - damp * k + k2) * norm;

    const next = new Float32Array(n);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < n; i++) {
      const x0 = current[i];
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      next[i] = y0;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
    }
    current = next;
  }
  return current;
}

function wrapToPi(rad: number): number {
  let x = (rad + Math.PI) % (2 * Math.PI);
  if (x < 0) x += 2 * Math.PI;
  return x - Math.PI;
}

function shiftSignalAnalyticOffset(
  signal: Float32Array,
  sampleRateHz: number,
  freqOffsetHz: number,
  phaseOffsetDeg: number,
): Float32Array {
  if (Math.abs(freqOffsetHz) < 1e-6 && Math.abs(phaseOffsetDeg) < 1e-6) {
    return new Float32Array(signal);
  }
  const n = signal.length;
  const hilbert = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(signal, hilbert, wRe, wIm);

  const out = new Float32Array(n);
  const dt = 1 / sampleRateHz;
  const phiRad = (phaseOffsetDeg * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const arg = 2 * Math.PI * freqOffsetHz * (i * dt) + phiRad;
    out[i] = signal[i] * Math.cos(arg) - hilbert[i] * Math.sin(arg);
  }
  return out;
}

function shiftReferenceByDelay(
  signal: Float32Array,
  sampleRateHz: number,
  delaySec: number,
): Float32Array {
  const n = signal.length;
  const out = new Float32Array(n);
  const delaySamples = Math.max(0, delaySec * sampleRateHz);
  for (let i = 0; i < n; i++) {
    const idx = i - delaySamples;
    if (idx <= 0) {
      out[i] = signal[0];
    } else {
      const i0 = Math.min(n - 1, Math.floor(idx));
      const i1 = Math.min(n - 1, i0 + 1);
      const frac = idx - i0;
      out[i] = signal[i0] * (1 - frac) + signal[i1] * frac;
    }
  }
  return out;
}

function computeCarrierSuppressionDbc(
  samples: Float32Array,
  sampleRateHz: number,
  carrierHz: number,
  msgBwHz: number,
): { suppressionDbc: number; carrierPowerW: number; sidebandPowerW: number } {
  const spec = computeStageSpectrum(samples, sampleRateHz);
  let fcPow = 0;
  let sbPow = 0;
  for (let k = 0; k < spec.freqHz.length; k++) {
    const f = spec.freqHz[k];
    const p = 0.5 * spec.magV[k] * spec.magV[k];
    if (Math.abs(f - carrierHz) <= 22) {
      fcPow += p;
    } else if (Math.abs(f - carrierHz) <= Math.max(250, msgBwHz * 1.6)) {
      sbPow += p;
    }
  }
  const suppressionDbc = Math.min(
    75,
    10 * Math.log10(Math.max(1e-12, sbPow) / Math.max(1e-12, fcPow)),
  );
  return { suppressionDbc, carrierPowerW: fcPow, sidebandPowerW: sbPow };
}

function computeRecoveryMetrics(
  recovered: Float32Array,
  alignedRef: Float32Array,
  expectedGain: number,
  startIdx: number,
): {
  gainNormalizedNrmsePct: number;
  gainExactNrmsePct: number;
  recoveredGainRatio: number;
  dcResidualV: number;
} {
  const n = Math.min(recovered.length, alignedRef.length);
  const sIdx = Math.min(n - 16, Math.max(0, startIdx));
  let count = 0;
  let meanRec = 0;
  let meanRef = 0;
  for (let i = sIdx; i < n; i++) {
    meanRec += recovered[i];
    meanRef += alignedRef[i];
    count++;
  }
  meanRec /= Math.max(1, count);
  meanRef /= Math.max(1, count);

  let varRec = 0;
  let varRef = 0;
  let errExactSq = 0;
  for (let i = sIdx; i < n; i++) {
    const recAc = recovered[i] - meanRec;
    const refAc = alignedRef[i] - meanRef;
    varRec += recAc * recAc;
    varRef += refAc * refAc;
    const diffExact = recovered[i] - expectedGain * alignedRef[i];
    errExactSq += diffExact * diffExact;
  }

  const refRms = Math.sqrt(varRef / Math.max(1, count));
  const recRms = Math.sqrt(varRec / Math.max(1, count));
  const gainRatio = refRms > 1e-6 ? recRms / refRms : 0;

  const expectedRms = Math.max(1e-6, Math.abs(expectedGain) * refRms);
  const gainExactNrmsePct = Math.min(
    250,
    (Math.sqrt(errExactSq / Math.max(1, count)) / expectedRms) * 100,
  );

  // If recRms is tiny (e.g. quadrature null 90 deg), waveform recovery fails completely -> 100% shape error
  const refUnitRms = Math.max(1e-6, refRms);
  let gainNormalizedNrmsePct = 100;
  if (recRms > expectedRms * 0.02) {
    let unitErrSq = 0;
    const scaleToRef = refUnitRms / recRms;
    for (let i = sIdx; i < n; i++) {
      const e = (recovered[i] - meanRec) * scaleToRef - (alignedRef[i] - meanRef);
      unitErrSq += e * e;
    }
    gainNormalizedNrmsePct = Math.min(
      250,
      (Math.sqrt(unitErrSq / Math.max(1, count)) / refUnitRms) * 100,
    );
  }

  return {
    gainNormalizedNrmsePct,
    gainExactNrmsePct,
    recoveredGainRatio: gainRatio,
    dcResidualV: meanRec,
  };
}

function synthesizeModulatorTx(options: {
  modType: DsbModulatorType;
  params: DsbLabParams;
  rawMsg: Float32Array;
  invMsg: Float32Array;
  timeAxisSec: Float32Array;
  sampleRateHz: number;
  msgBwHz: number;
}): {
  txBranchUpperCarrier: Float32Array;
  txBranchLowerCarrier: Float32Array;
  txBranchPlus: Float32Array;
  txBranchMinus: Float32Array;
  ringSwitch: Float32Array;
  ringRaw: Float32Array;
  ringBpfMagResponse: Float32Array;
  txOutput: Float32Array;
} {
  const { modType, params, rawMsg, invMsg, timeAxisSec, sampleRateHz, msgBwHz } = options;
  const n = rawMsg.length;
  const wc = 2 * Math.PI * params.carrierHz;
  const ac = params.carrierAmpV;
  const km = params.modSensitivityKm;
  const txGain = params.txOutputGain;

  const txBranchUpperCarrier = new Float32Array(n);
  const txBranchLowerCarrier = new Float32Array(n);
  const txBranchPlus = new Float32Array(n);
  const txBranchMinus = new Float32Array(n);
  const ringSwitch = new Float32Array(n);
  const ringRaw = new Float32Array(n);
  const productOut = new Float32Array(n);
  const balancedOut = new Float32Array(n);

  const distImb = params.carrierDistImbalancePct / 100;
  const relPhaseRad = (params.branchRelPhaseDeg * Math.PI) / 180;
  const halfAc = 0.5 * ac * params.branchGain;

  const vDriveAmp = Math.max(0.1, params.carrierDriveAmpV);
  const vTh = Math.max(0, params.diodeThresholdV);
  const epsEdge = Math.max(0.02, 0.035 * vDriveAmp);
  const diodeMis = params.diodeMismatchPct / 100;
  const xfMis = params.transformerImbalancePct / 100;

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const cosC = Math.cos(wc * t);

    // 1. Balanced AM branches (Slide 48)
    const cUpper = (1 + 0.5 * distImb) * cosC;
    const cLower = (1 - 0.5 * distImb) * Math.cos(wc * t + relPhaseRad);
    txBranchUpperCarrier[i] = ac * cUpper;
    txBranchLowerCarrier[i] = ac * cLower;

    const sPlus = halfAc * params.upperBranchGain * (1 + km * rawMsg[i]) * cUpper;
    const sMinus = halfAc * params.lowerBranchGain * (1 + km * invMsg[i]) * cLower;
    txBranchPlus[i] = sPlus;
    txBranchMinus[i] = sMinus;
    balancedOut[i] = (sPlus - sMinus) * txGain;

    // 2. Diode Ring Modulator (4-diode ring + transformers, Slide 48)
    const vDrive = vDriveAmp * cosC;
    const posOn = 0.5 * (1 + Math.tanh((vDrive - vTh) / epsEdge));
    const negOn = 0.5 * (1 + Math.tanh((-vDrive - vTh) / epsEdge));
    const q = (1 + 0.5 * diodeMis) * posOn - (1 - 0.5 * diodeMis) * negOn;
    ringSwitch[i] = q;

    const ringCore = (Math.PI / 4) * ac * km * rawMsg[i] * q;
    const xfMsgLeak = (Math.PI / 4) * ac * km * xfMis * 0.35 * rawMsg[i];
    const diodeCarrierLeak = ac * (diodeMis * 0.45 + xfMis * 0.3) * cosC;
    ringRaw[i] = (ringCore + xfMsgLeak + diodeCarrierLeak) * txGain;

    // 3. Product Modulator (Slide 48 multiplier)
    const linProd = ac * km * (rawMsg[i] + params.productCarrierLeakageV) * cosC;
    const nlTerm =
      params.productNonlinearityA2 * linProd * linProd +
      params.productNonlinearityA3 * linProd * linProd * linProd;
    productOut[i] = (linProd + nlTerm) * txGain;
  }

  const ringBpfHalfBw = Math.max(250, params.ringBpfBandwidthHz / 2, msgBwHz * 1.15);
  const ringBpfSpec = computeStageSpectrum(ringRaw, sampleRateHz);
  const ringBpfMagResponse = new Float32Array(ringBpfSpec.freqHz.length);
  for (let k = 0; k < ringBpfSpec.freqHz.length; k++) {
    const f = ringBpfSpec.freqHz[k];
    const d = Math.abs(f - params.carrierHz) / ringBpfHalfBw;
    ringBpfMagResponse[k] = 1 / Math.sqrt(1 + Math.pow(d, 8));
  }

  const ringFilteredOut = applyFrequencyDomainFilter(ringRaw, sampleRateHz, (f) => {
    const d = Math.abs(Math.abs(f) - params.carrierHz) / ringBpfHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  });

  const txOutput =
    modType === 'balanced'
      ? balancedOut
      : modType === 'ring'
      ? ringFilteredOut
      : productOut;

  return {
    txBranchUpperCarrier,
    txBranchLowerCarrier,
    txBranchPlus,
    txBranchMinus,
    ringSwitch,
    ringRaw,
    ringBpfMagResponse,
    txOutput,
  };
}

function runSquaringLoop(options: {
  rxFiltered: Float32Array;
  rxSigAfterBpf: Float32Array;
  messageSamples: Float32Array;
  carrierHz: number;
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  msgBwHz: number;
  squarerInputGain: number;
  sqBpfBandwidthHz: number;
  sqBpfOffsetHz: number;
  limiterThresholdV: number;
  divideByTwoPhaseInvert: boolean;
  loAmpV: number;
  lpfCutoffHz: number;
  lpfOrder: 2 | 4 | 6 | 8;
  dcRemoval: boolean;
  outputGain: number;
}): {
  squaringLoop: SquaringLoopData;
  mixedPreLpf: Float32Array;
  postLpf: Float32Array;
  recovered: Float32Array;
} {
  const {
    rxFiltered,
    rxSigAfterBpf,
    messageSamples,
    carrierHz,
    sampleRateHz,
    timeAxisSec,
    msgBwHz,
    squarerInputGain,
    sqBpfBandwidthHz,
    sqBpfOffsetHz,
    limiterThresholdV,
    divideByTwoPhaseInvert,
    loAmpV,
    lpfCutoffHz,
    lpfOrder,
    dcRemoval,
    outputGain,
  } = options;

  const n = rxFiltered.length;
  const meanSquareMessage = computeSamplePowerW(messageSamples);
  const squarerIn = new Float32Array(n);
  const squarerOut = new Float32Array(n);
  const squarerSigOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = rxFiltered[i] * squarerInputGain;
    const vs = rxSigAfterBpf[i] * squarerInputGain;
    squarerIn[i] = v;
    squarerOut[i] = v * v;
    squarerSigOnly[i] = vs * vs;
  }

  const squarerSpec = computeStageSpectrum(squarerOut, sampleRateHz);
  const target2fc = 2 * carrierHz + sqBpfOffsetHz;
  const halfBw2fc = Math.max(40, sqBpfBandwidthHz / 2);

  const bpf2fcFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - target2fc) / halfBw2fc;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const bpf2fcOut = applyFrequencyDomainFilter(squarerOut, sampleRateHz, bpf2fcFn);
  const bpf2fcSigOnly = applyFrequencyDomainFilter(squarerSigOnly, sampleRateHz, bpf2fcFn);
  const bpf2fcNoiseOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    bpf2fcNoiseOnly[i] = bpf2fcOut[i] - bpf2fcSigOnly[i];
  }
  const bpf2fcSpec = computeStageSpectrum(bpf2fcOut, sampleRateHz);

  // Compute exact SNR at 2fc BPF output using signal-only vs noise+interferer difference
  const pSig2fc = computeSamplePowerW(bpf2fcSigOnly);
  const pNoise2fc = Math.max(1e-12, computeSamplePowerW(bpf2fcNoiseOnly));
  const tone2fcSnrDb = 10 * Math.log10(Math.max(1e-12, pSig2fc) / pNoise2fc);
  const rms2fc = Math.sqrt(computeSamplePowerW(bpf2fcOut));

  // Hard/soft limiter
  const limThresh = Math.max(0.01, limiterThresholdV);
  const limiterOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    limiterOut[i] = Math.tanh(bpf2fcOut[i] / limThresh);
  }

  // Hilbert instantaneous phase extraction on limiter output -> divide by 2
  const limHilbert = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(limiterOut, limHilbert, wRe, wIm);

  const dividedOut = new Float32Array(n);
  const recoveredCarrier = new Float32Array(n);
  const phaseSignOffset = divideByTwoPhaseInvert ? Math.PI : 0;

  let prevPhase2 = Math.atan2(limHilbert[0], limiterOut[0]);
  let unwrapped2 = prevPhase2;
  const phaseResiduals: number[] = [];

  // Acquisition validity check: requires nonzero message power + usable 2fc signal above threshold & noise
  const usable2fc =
    meanSquareMessage > 1e-4 &&
    rms2fc >= limThresh * 0.12 &&
    tone2fcSnrDb > 2.0;

  for (let i = 0; i < n; i++) {
    const rawPh = Math.atan2(limHilbert[i], limiterOut[i]);
    const diff = wrapToPi(rawPh - prevPhase2);
    unwrapped2 += diff;
    prevPhase2 = rawPh;

    const recoveredPh = 0.5 * unwrapped2 + phaseSignOffset;
    const unitCos = Math.cos(recoveredPh);
    dividedOut[i] = unitCos >= 0 ? 1 : -1;

    // If signal/2fc is too weak to lock, carrier collapses into low-level noise/random drift
    if (usable2fc) {
      recoveredCarrier[i] = loAmpV * unitCos;
    } else {
      recoveredCarrier[i] = loAmpV * 0.15 * unitCos;
    }

    if (i > Math.floor(n * 0.25)) {
      const idealPh = 2 * Math.PI * carrierHz * timeAxisSec[i] + phaseSignOffset;
      const errModPi = wrapToPi((recoveredPh - idealPh) * 2) * 0.5;
      phaseResiduals.push((errModPi * 180) / Math.PI);
    }
  }

  const phaseJitterRmsDeg =
    phaseResiduals.length > 0
      ? Math.sqrt(
          phaseResiduals.reduce((acc, v) => acc + v * v, 0) / phaseResiduals.length,
        )
      : 90;

  const recSpec = computeStageSpectrum(recoveredCarrier, sampleRateHz);

  // Feed recovered carrier into coherent product detector
  const mixedPreLpf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mixedPreLpf[i] = rxFiltered[i] * recoveredCarrier[i];
  }
  const postLpf = applyCausalButterworthLowpass(mixedPreLpf, sampleRateHz, lpfCutoffHz, lpfOrder);
  const recovered = new Float32Array(n);
  let mean = 0;
  if (dcRemoval) {
    for (let i = 0; i < n; i++) mean += postLpf[i];
    mean /= Math.max(1, n);
  }
  for (let i = 0; i < n; i++) {
    recovered[i] = (postLpf[i] - mean) * outputGain;
  }

  let status: 'locked' | 'degraded' | 'failed' = 'locked';
  let statusReason = divideByTwoPhaseInvert
    ? '2fc tone locked (÷2 in 180° inverted ambiguity state).'
    : '2fc tone extracted cleanly and locked at fc.';
  if (meanSquareMessage <= 1e-4) {
    status = 'failed';
    statusReason = 'Mean-square E[m²(t)] ≈ 0: no 2fc spectral line can be formed.';
  } else if (Math.abs(sqBpfOffsetHz) > halfBw2fc) {
    status = 'failed';
    statusReason = `2fc BPF mis-tuned by ${sqBpfOffsetHz} Hz beyond ±${halfBw2fc.toFixed(0)} Hz passband.`;
  } else if (rms2fc < limThresh * 0.12) {
    status = 'failed';
    statusReason = 'Received signal too weak to drive the squaring-loop limiter.';
  } else if (tone2fcSnrDb <= 2.0) {
    status = 'failed';
    statusReason = `2fc SNR (${tone2fcSnrDb.toFixed(1)} dB) buried under squaring noise.`;
  } else if (phaseJitterRmsDeg > 18 || tone2fcSnrDb < 8.0 || msgBwHz * 2 > carrierHz) {
    status = 'degraded';
    statusReason = `Partial / noisy lock (2fc SNR ${tone2fcSnrDb.toFixed(1)} dB, jitter ${phaseJitterRmsDeg.toFixed(1)}° rms).`;
  }

  return {
    squaringLoop: {
      squarerIn,
      squarerOut,
      squarerSpecFreqHz: squarerSpec.freqHz,
      squarerSpecMagV: squarerSpec.magV,
      bpf2fcOut,
      bpf2fcSpecMagV: bpf2fcSpec.magV,
      limiterOut,
      dividedOut,
      recoveredCarrier,
      recoveredCarrierSpecMagV: recSpec.magV,
      meanSquareMessage,
      tone2fcSnrDb,
      phaseJitterRmsDeg,
      phaseAmbiguity180: divideByTwoPhaseInvert,
      status,
      statusReason,
    },
    mixedPreLpf,
    postLpf,
    recovered,
  };
}

function runCostasLoop(options: {
  rxFiltered: Float32Array;
  params: DsbLabParams;
  sampleRateHz: number;
  timeAxisSec: Float32Array;
}): {
  costasLoop: CostasLoopData;
  mixedPreLpf: Float32Array;
  postLpf: Float32Array;
  recovered: Float32Array;
} {
  const { rxFiltered, params, sampleRateHz, timeAxisSec } = options;
  const n = rxFiltered.length;
  const dt = 1 / sampleRateHz;

  let initFreqErrHz = params.costasInitFreqErrHz;
  let initPhaseDeg = params.costasInitPhaseDeg;
  if (params.costasInitMode === 'large-phase') {
    initPhaseDeg = 78;
  } else if (params.costasInitMode === 'freq-offset') {
    initFreqErrHz = 28;
  } else if (params.costasInitMode === 'unlocked') {
    initFreqErrHz = 110;
    initPhaseDeg = 85;
  }
  const initPhaseOffsetRad = (initPhaseDeg * Math.PI) / 180 + (params.costasFlipPolarity ? Math.PI : 0);

  const rxPower = computeSamplePowerW(rxFiltered);
  const hasUsableSignal = rxPower > 1e-5;

  // Arm causal 2nd-order Butterworth LPF to strip 2fc product in real-time inside loop
  const armCutoffHz = Math.max(
    60,
    Math.min(params.carrierHz * 0.65, params.lpfCutoffHz),
  );
  const kArm = Math.tan((Math.PI * armCutoffHz) / sampleRateHz);
  const normArm = 1 / (1 + Math.SQRT2 * kArm + kArm * kArm);
  const b0Arm = kArm * kArm * normArm;
  const b1Arm = 2 * b0Arm;
  const b2Arm = b0Arm;
  const a1Arm = 2 * (kArm * kArm - 1) * normArm;
  const a2Arm = (1 - Math.SQRT2 * kArm + kArm * kArm) * normArm;

  let ix1 = 0, ix2 = 0, iy1 = 0, iy2 = 0;
  let qx1 = 0, qx2 = 0, qy1 = 0, qy2 = 0;

  // 2nd-order PI loop filter constants mapped cleanly to physical (loopBwHz, zeta, Kv, Kd)
  const zeta = Math.max(0.15, params.costasDampingZeta);
  const omegaN = 2 * Math.PI * Math.max(5, params.costasLoopBwHz);
  const kvHzPerV = Math.max(5, params.costasVcoSensitivityHzPerV);
  const kvRadPerSecPerV = 2 * Math.PI * kvHzPerV;
  const kd = Math.max(0.05, params.costasPhaseDetectorGain);

  // Nominal discriminator slope around equilibrium: E[I*Q] = 0.25 * E[r^2] * A_LO^2 * sin(2 * phi_e)
  // Small-angle linear slope d/d(phi_e) at 0 is 0.5 * rxPower * loAmp^2
  const expectedRxPower = Math.max(1e-4, rxPower);
  const loAmp = Math.max(0.2, params.loAmpV);
  const kSlopeRad = 0.5 * expectedRxPower * loAmp * loAmp * (hasUsableSignal ? 1 : 0.01);
  const kp = (2 * zeta * omegaN) / Math.max(1e-3, kd * kSlopeRad * kvRadPerSecPerV);
  const ki = (omegaN * omegaN) / Math.max(1e-3, kd * kSlopeRad * kvRadPerSecPerV);

  const loI = new Float32Array(n);
  const loQ = new Float32Array(n);
  const mixedI = new Float32Array(n);
  const mixedQ = new Float32Array(n);
  const lpfI = new Float32Array(n);
  const lpfQ = new Float32Array(n);
  const discriminator = new Float32Array(n);
  const loopFilterOut = new Float32Array(n);
  const vcoControlV = new Float32Array(n);
  const vcoFreqHz = new Float32Array(n);
  const phaseErrorDeg = new Float32Array(n);
  const recoveredCarrier = new Float32Array(n);
  const recoveredMessage = new Float32Array(n);

  const fFreeHz = params.carrierHz - initFreqErrHz;
  let thetaVco = -initPhaseOffsetRad;
  let integrator = 0;

  // Track discrete reference carrier phase and shift actual RF input starting at disturbSample
  const rxFreqHz = params.carrierHz + params.channelFreqOffsetHz;
  const chPhaseRad = (params.channelPhaseDisturbDeg * Math.PI) / 180;
  const disturbSample = Math.max(20, Math.min(n - 20, Math.round(n * params.costasDisturbAtFrac)));
  const stepPhaseRad =
    ((params.costasInitMode === 'phase-hit' && Math.abs(params.costasDisturbPhaseDeg) < 1
      ? 60
      : params.costasDisturbPhaseDeg) *
      Math.PI) /
    180;
  const stepFreqHz = params.costasDisturbFreqHz;

  const hasDisturbance = Math.abs(stepPhaseRad) > 1e-5 || Math.abs(stepFreqHz) > 1e-5;
  let rxDisturbed = rxFiltered;
  if (hasDisturbance) {
    const rxHilbert = new Float32Array(n);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeHilbertTransform(rxFiltered, rxHilbert, wRe, wIm);
    rxDisturbed = new Float32Array(rxFiltered);
    for (let i = disturbSample; i < n; i++) {
      const tSinceDist = (i - disturbSample) * dt;
      const arg = stepPhaseRad + 2 * Math.PI * stepFreqHz * tSinceDist;
      rxDisturbed[i] = rxFiltered[i] * Math.cos(arg) - rxHilbert[i] * Math.sin(arg);
    }
  }

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const distActive = i >= disturbSample ? 1 : 0;
    const tSinceDist = distActive ? (i - disturbSample) * dt : 0;
    const thetaRxRef =
      2 * Math.PI * rxFreqHz * t +
      chPhaseRad +
      distActive * (stepPhaseRad + 2 * Math.PI * stepFreqHz * tSinceDist);

    const iLoSample = loAmp * Math.cos(thetaVco);
    const qLoSample = -loAmp * Math.sin(thetaVco);
    loI[i] = iLoSample;
    loQ[i] = qLoSample;
    recoveredCarrier[i] = iLoSample;

    const rSample = rxDisturbed[i];
    const mixI = rSample * iLoSample;
    const mixQ = rSample * qLoSample;
    mixedI[i] = mixI;
    mixedQ[i] = mixQ;

    const outI = b0Arm * mixI + b1Arm * ix1 + b2Arm * ix2 - a1Arm * iy1 - a2Arm * iy2;
    ix2 = ix1;
    ix1 = mixI;
    iy2 = iy1;
    iy1 = outI;

    const outQ = b0Arm * mixQ + b1Arm * qx1 + b2Arm * qx2 - a1Arm * qy1 - a2Arm * qy2;
    qx2 = qx1;
    qx1 = mixQ;
    qy2 = qy1;
    qy1 = outQ;

    lpfI[i] = outI;
    lpfQ[i] = outQ;

    const disc = kd * outI * outQ;
    discriminator[i] = disc;

    integrator += ki * disc * dt;
    // Anti-windup rail ±5 V
    const maxV = 5.0;
    integrator = Math.max(-maxV, Math.min(maxV, integrator));
    const vCtrl = Math.max(-maxV, Math.min(maxV, kp * disc + integrator));
    loopFilterOut[i] = vCtrl;
    vcoControlV[i] = vCtrl;

    const instFreq = fFreeHz + kvHzPerV * vCtrl;
    vcoFreqHz[i] = instFreq;

    const phiErrRad = wrapToPi(thetaRxRef - thetaVco);
    phaseErrorDeg[i] = (phiErrRad * 180) / Math.PI;

    recoveredMessage[i] = outI * params.outputGain;

    thetaVco += 2 * Math.PI * instFreq * dt;
  }

  if (params.dcRemoval) {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += recoveredMessage[i];
    mean /= Math.max(1, n);
    for (let i = 0; i < n; i++) recoveredMessage[i] -= mean;
  }

  // Real mathematical lock criterion over final 20% window
  const tailStart = Math.floor(n * 0.8);
  let meanModPiDeg = 0;
  let meanFreqErr = 0;
  let signedWrapSum = 0;
  let cnt = 0;
  for (let i = tailStart; i < n; i++) {
    const phiRad = (phaseErrorDeg[i] * Math.PI) / 180;
    // Distance to closest stable equilibrium (0 or ±π)
    const errModPi = Math.abs(wrapToPi(2 * phiRad)) * 0.5;
    meanModPiDeg += (errModPi * 180) / Math.PI;
    const distRefFreq = rxFreqHz + (i >= disturbSample ? stepFreqHz : 0);
    meanFreqErr += Math.abs(vcoFreqHz[i] - distRefFreq);
    signedWrapSum += Math.abs(phiRad);
    cnt++;
  }
  meanModPiDeg /= Math.max(1, cnt);
  meanFreqErr /= Math.max(1, cnt);
  const is180Inverted = (signedWrapSum / Math.max(1, cnt)) > Math.PI / 2;

  // Estimate settling time (first index after which error stays < 10 deg mod 180)
  let settlingTimeMs: number | null = null;
  if (hasUsableSignal && meanModPiDeg < 12 && meanFreqErr < 3.0) {
    let lastExceedIdx = -1;
    for (let i = 0; i < n; i++) {
      const phiRad = (phaseErrorDeg[i] * Math.PI) / 180;
      const errModPiDeg = (Math.abs(wrapToPi(2 * phiRad)) * 0.5 * 180) / Math.PI;
      if (errModPiDeg > 10) lastExceedIdx = i;
    }
    settlingTimeMs =
      lastExceedIdx < n - 10 ? timeAxisSec[Math.max(0, lastExceedIdx + 1)] * 1000 : null;
  }

  let lockStatus: CostasLoopData['lockStatus'] = 'unlocked';
  let lockLabel = 'Unlocked (out of pull-in range)';
  if (!hasUsableSignal) {
    lockStatus = 'unlocked';
    lockLabel = 'Unlocked (no usable received signal)';
  } else if (meanModPiDeg < 10 && meanFreqErr < 2.8) {
    lockStatus = is180Inverted ? 'locked-180' : 'locked-0';
    lockLabel = is180Inverted
      ? 'Locked (180° inverted equilibrium)'
      : 'Locked (0° in-phase equilibrium)';
  } else if (meanModPiDeg < 30 && meanFreqErr < 10) {
    lockStatus = 'acquiring';
    lockLabel = 'Acquiring / Marginal tracking';
  }

  // Final-window steady-state averages (last ~8 ms) to reject 2fm sinusoidal modulation ripple
  const avgStart = Math.max(0, n - Math.round(0.008 * sampleRateHz));
  let sumFinalPhase = 0;
  let sumFinalFreq = 0;
  let avgCnt = 0;
  for (let i = avgStart; i < n; i++) {
    sumFinalPhase += phaseErrorDeg[i];
    const distRefFreq = rxFreqHz + (i >= disturbSample ? stepFreqHz : 0);
    sumFinalFreq += vcoFreqHz[i] - distRefFreq;
    avgCnt++;
  }
  const avgFinalPhaseDeg = sumFinalPhase / Math.max(1, avgCnt);
  const avgFinalFreqErrHz = sumFinalFreq / Math.max(1, avgCnt);

  return {
    costasLoop: {
      loI,
      loQ,
      mixedI,
      mixedQ,
      lpfI,
      lpfQ,
      discriminator,
      loopFilterOut,
      vcoControlV,
      vcoFreqHz,
      phaseErrorDeg,
      recoveredCarrier,
      recoveredMessage,
      lockStatus,
      lockLabel,
      finalPhaseErrDeg: avgFinalPhaseDeg,
      finalFreqErrHz: avgFinalFreqErrHz,
      settlingTimeMs,
      hasUsableSignal,
      is180Inverted,
      stableEquilibriaDeg: [0, 180, -180],
      unstableEquilibriaDeg: [90, -90],
    },
    mixedPreLpf: mixedI,
    postLpf: lpfI,
    recovered: recoveredMessage,
  };
}

export function evaluateDsbScLab(partialParams?: Partial<DsbLabParams>): DsbLabResult {
  const params: DsbLabParams = {
    ...DEFAULT_DSB_LAB_PARAMS,
    ...(partialParams ?? {}),
  };

  // Pick Fs comfortably above 5*fc or 2*(fc + maxMsgBw) so harmonics up to 3fc/5fc are unaliased
  const maxFcFactor = params.carrierHz * 5.6;
  const sampleRateHz = planSampleRateHz(
    Math.max(maxFcFactor, params.carrierHz + params.messageFreqHz * 5, 16000),
    4,
    65536,
  );
  const sampleCount = 8192;
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) timeAxisSec[i] = i * dt;

  // 1. Baseband message m(t) with optional DC offset and phase
  const { samples: baseMsgZeroMean, bandwidthHz: autoBwHz } = buildSourceSamples({
    sourceKind: params.sourceKind,
    sampleCount,
    sampleRateHz,
    messageFreqHz: params.messageFreqHz,
    messageAmpV: params.messageAmpV,
    customAudioSamples: params.customAudioSamples ?? null,
    customAudioSampleRateHz: params.customAudioSampleRateHz,
    audioBandwidthHz: params.messageBandwidthHz,
    cosineSinusoid: true,
  });

  const messageSamples = new Float32Array(sampleCount);
  const msgPhaseRad = (params.messagePhaseDeg * Math.PI) / 180;
  if (params.sourceKind === 'sinusoid') {
    const omegaM = 2 * Math.PI * params.messageFreqHz;
    for (let i = 0; i < sampleCount; i++) {
      messageSamples[i] =
        params.messageAmpV * Math.cos(omegaM * timeAxisSec[i] + msgPhaseRad) + params.dcOffsetV;
    }
  } else {
    // Circular phase shift for periodic non-sinusoidal shapes if phase != 0
    const shiftSamples = Math.round(
      ((params.messagePhaseDeg / 360) * sampleRateHz) / Math.max(10, params.messageFreqHz),
    );
    for (let i = 0; i < sampleCount; i++) {
      const idx = ((i - shiftSamples) % sampleCount + sampleCount) % sampleCount;
      messageSamples[i] = baseMsgZeroMean[idx] + params.dcOffsetV;
    }
  }

  const effectiveMsgBwHz =
    params.sourceKind === 'audio-file' ? params.messageBandwidthHz : autoBwHz;

  const msgInvGain = 1 - params.messageInversionErrorPct / 100;
  const invertedMessageSamples = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    invertedMessageSamples[i] = -msgInvGain * messageSamples[i];
  }

  const carrierSamples = new Float32Array(sampleCount);
  const introIdealDsbSamples = new Float32Array(sampleCount);
  const iEnv = new Float32Array(sampleCount);
  const qEnv = new Float32Array(sampleCount);
  const magEnv = new Float32Array(sampleCount);
  const phaseRadEnv = new Float32Array(sampleCount);
  const zeroCrossingTimesSec: number[] = [];

  const wc = 2 * Math.PI * params.carrierHz;
  const acKm = params.carrierAmpV * params.modSensitivityKm;
  for (let i = 0; i < sampleCount; i++) {
    const t = timeAxisSec[i];
    const c = Math.cos(wc * t);
    carrierSamples[i] = params.carrierAmpV * c;
    introIdealDsbSamples[i] = acKm * messageSamples[i] * c;

    // Ideal analytic DSB-SC complex envelope has Q=0 and I = Ac*km*m(t)
    const iVal = acKm * messageSamples[i];
    iEnv[i] = iVal;
    qEnv[i] = 0;
    magEnv[i] = Math.abs(iVal);
    phaseRadEnv[i] = iVal >= 0 ? 0 : Math.PI;
    if (
      i > 0 &&
      ((messageSamples[i - 1] >= 0 && messageSamples[i] < 0) ||
        (messageSamples[i - 1] < 0 && messageSamples[i] >= 0))
    ) {
      zeroCrossingTimesSec.push(t);
    }
  }

  const msgSpec = computeStageSpectrum(messageSamples, sampleRateHz);
  const carSpec = computeStageSpectrum(carrierSamples, sampleRateHz);
  const introSpec = computeStageSpectrum(introIdealDsbSamples, sampleRateHz);

  // 2. Transmitter Synthesis across all 3 architectures (for active TX & fair comparison)
  const activeTx = synthesizeModulatorTx({
    modType: params.modulatorType,
    params,
    rawMsg: messageSamples,
    invMsg: invertedMessageSamples,
    timeAxisSec,
    sampleRateHz,
    msgBwHz: effectiveMsgBwHz,
  });

  const txOutputSpec = computeStageSpectrum(activeTx.txOutput, sampleRateHz);
  const ringRawSpec = computeStageSpectrum(activeTx.ringRaw, sampleRateHz);

  // Complex envelope of actual TX output via Hilbert demodulation around fc
  const txHilbert = new Float32Array(sampleCount);
  const hwRe = new Float32Array(sampleCount);
  const hwIm = new Float32Array(sampleCount);
  computeHilbertTransform(activeTx.txOutput, txHilbert, hwRe, hwIm);
  for (let i = 0; i < sampleCount; i++) {
    const ph = wc * timeAxisSec[i];
    const cp = Math.cos(ph);
    const sp = Math.sin(ph);
    const iVal = activeTx.txOutput[i] * cp + txHilbert[i] * sp;
    const qVal = -activeTx.txOutput[i] * sp + txHilbert[i] * cp;
    iEnv[i] = iVal;
    qEnv[i] = qVal;
    magEnv[i] = Math.hypot(iVal, qVal);
    phaseRadEnv[i] = Math.atan2(qVal, iVal);
  }

  // 3. Channel + Pre-detection Receiver BPF (Part 6)
  const attenLinear = Math.pow(10, -params.attenuationDb / 20);
  const shiftedSig = shiftSignalAnalyticOffset(
    activeTx.txOutput,
    sampleRateHz,
    params.channelFreqOffsetHz,
    params.channelPhaseDisturbDeg,
  );
  const channelSigOnly = new Float32Array(sampleCount);
  const noiseVec = new Float32Array(sampleCount);
  fillGaussianNoise(noiseVec, params.noiseRmsV, params.seed ?? 202, 0);
  const interfererVec = new Float32Array(sampleCount);
  const channelNoisySamples = new Float32Array(sampleCount);

  for (let i = 0; i < sampleCount; i++) {
    const s = shiftedSig[i] * attenLinear;
    const interf =
      params.interfererAmpV * Math.cos(2 * Math.PI * params.interfererFreqHz * timeAxisSec[i]);
    channelSigOnly[i] = s;
    interfererVec[i] = interf;
    channelNoisySamples[i] = s + noiseVec[i] + interf;
  }

  const rxBpfHalfBw = Math.max(150, params.rxBpfBandwidthHz / 2);
  const rxBpfCenter = params.rxBpfCenterHz;
  const rxBpfFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - rxBpfCenter) / rxBpfHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rxBpfMagResponse = new Float32Array(msgSpec.freqHz.length);
  for (let k = 0; k < msgSpec.freqHz.length; k++) {
    rxBpfMagResponse[k] = rxBpfFn(msgSpec.freqHz[k]).re;
  }

  const rxFilteredSamples = applyFrequencyDomainFilter(channelNoisySamples, sampleRateHz, rxBpfFn);
  const rxSigAfterBpf = applyFrequencyDomainFilter(channelSigOnly, sampleRateHz, rxBpfFn);
  const rxNoiseIntAfterBpf = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    rxNoiseIntAfterBpf[i] = rxFilteredSamples[i] - rxSigAfterBpf[i];
  }

  const rxSigPower = computeSamplePowerW(rxSigAfterBpf);
  const rxNoiseIntPower = Math.max(1e-12, computeSamplePowerW(rxNoiseIntAfterBpf));
  const predetectionSnrDb = 10 * Math.log10(Math.max(1e-12, rxSigPower) / rxNoiseIntPower);
  const noiseSpectralDensityV2PerHz =
    (params.noiseRmsV * params.noiseRmsV) / (sampleRateHz * 0.5);

  const chPreBpfSpec = computeStageSpectrum(channelNoisySamples, sampleRateHz);
  const rxFilteredSpec = computeStageSpectrum(rxFilteredSamples, sampleRateHz);

  // 4. Demodulation Path A: Ideal Coherent Product Detector
  const loPhaseRad = (params.loPhaseErrorDeg * Math.PI) / 180;
  const jitterRadAmp = (params.phaseJitterAmpDeg * Math.PI) / 180;
  const coherentLoSamples = new Float32Array(sampleCount);
  const coherentMixedSamples = new Float32Array(sampleCount);
  const beatingEnvelopeUpper = new Float32Array(sampleCount);
  const beatingEnvelopeLower = new Float32Array(sampleCount);

  const nominalScale =
    0.5 *
    acKm *
    params.txOutputGain *
    attenLinear *
    params.loAmpV *
    params.outputGain;

  for (let i = 0; i < sampleCount; i++) {
    const t = timeAxisSec[i];
    const dynPhase =
      params.loPhaseMode === 'time-varying'
        ? loPhaseRad + jitterRadAmp * Math.sin(2 * Math.PI * params.phaseJitterRateHz * t)
        : loPhaseRad;
    const arg = 2 * Math.PI * (params.carrierHz + params.loFreqOffsetHz) * t + dynPhase;
    const loVal = params.loAmpV * Math.cos(arg);
    coherentLoSamples[i] = loVal;
    coherentMixedSamples[i] = rxFilteredSamples[i] * loVal;

    const netDf = params.loFreqOffsetHz - params.channelFreqOffsetHz;
    const netPhi = dynPhase - (params.channelPhaseDisturbDeg * Math.PI) / 180;
    const beat = nominalScale * params.messageAmpV * Math.cos(2 * Math.PI * netDf * t + netPhi);
    beatingEnvelopeUpper[i] = beat;
    beatingEnvelopeLower[i] = -beat;
  }

  const coherentPostLpf = applyCausalButterworthLowpass(
    coherentMixedSamples,
    sampleRateHz,
    params.lpfCutoffHz,
    params.lpfOrder,
  );
  const coherentRecoveredSamples = new Float32Array(sampleCount);
  let cohMean = 0;
  if (params.dcRemoval) {
    for (let i = 0; i < sampleCount; i++) cohMean += coherentPostLpf[i];
    cohMean /= Math.max(1, sampleCount);
  }
  for (let i = 0; i < sampleCount; i++) {
    coherentRecoveredSamples[i] = (coherentPostLpf[i] - cohMean) * params.outputGain;
  }

  // 5. Demodulation Path B: Squaring Loop
  const sqRes = runSquaringLoop({
    rxFiltered: rxFilteredSamples,
    rxSigAfterBpf,
    messageSamples,
    carrierHz: params.carrierHz,
    sampleRateHz,
    timeAxisSec,
    msgBwHz: effectiveMsgBwHz,
    squarerInputGain: params.squarerInputGain,
    sqBpfBandwidthHz: params.sqBpfBandwidthHz,
    sqBpfOffsetHz: params.sqBpfOffsetHz,
    limiterThresholdV: params.limiterThresholdV,
    divideByTwoPhaseInvert: params.divideByTwoPhaseInvert,
    loAmpV: params.loAmpV,
    lpfCutoffHz: params.lpfCutoffHz,
    lpfOrder: params.lpfOrder,
    dcRemoval: params.dcRemoval,
    outputGain: params.outputGain,
  });

  // 6. Demodulation Path C: Costas Loop
  const costasRes = runCostasLoop({
    rxFiltered: rxFilteredSamples,
    params,
    sampleRateHz,
    timeAxisSec,
  });

  // Select Active Demodulator Path
  const activeLoSamples =
    params.demodMethod === 'squaring'
      ? sqRes.squaringLoop.recoveredCarrier
      : params.demodMethod === 'costas'
      ? costasRes.costasLoop.recoveredCarrier
      : coherentLoSamples;
  const activeMixedPreLpfSamples =
    params.demodMethod === 'squaring'
      ? sqRes.mixedPreLpf
      : params.demodMethod === 'costas'
      ? costasRes.mixedPreLpf
      : coherentMixedSamples;
  const activePostLpfSamples =
    params.demodMethod === 'squaring'
      ? sqRes.postLpf
      : params.demodMethod === 'costas'
      ? costasRes.postLpf
      : coherentPostLpf;
  const activeRecoveredSamples =
    params.demodMethod === 'squaring'
      ? sqRes.recovered
      : params.demodMethod === 'costas'
      ? costasRes.recovered
      : coherentRecoveredSamples;

  const activeLoSpec = computeStageSpectrum(activeLoSamples, sampleRateHz);
  const activeMixSpec = computeStageSpectrum(activeMixedPreLpfSamples, sampleRateHz);
  const activeRecSpec = computeStageSpectrum(activeRecoveredSamples, sampleRateHz);

  // Align Reference with Known LPF Group Delay for Recovery Metrics (Part 14)
  const effectiveLpfOrder: 2 | 4 | 6 | 8 = params.demodMethod === 'costas' ? 2 : params.lpfOrder;
  const effectiveLpfCutoffHz =
    params.demodMethod === 'costas'
      ? Math.max(60, Math.min(params.carrierHz * 0.65, params.lpfCutoffHz))
      : params.lpfCutoffHz;
  const lpfDelaySec = computeButterworthGroupDelaySec(effectiveLpfCutoffHz, effectiveLpfOrder);
  const activeAlignedRefSamples = shiftReferenceByDelay(messageSamples, sampleRateHz, lpfDelaySec);
  const lpfSettleIdx = Math.min(
    Math.floor(sampleCount * 0.35),
    Math.max(32, Math.round(3.5 * lpfDelaySec * sampleRateHz)),
  );
  const settleIdx =
    params.demodMethod === 'costas'
      ? Math.max(lpfSettleIdx, Math.floor(sampleCount * 0.6))
      : lpfSettleIdx;

  // Evaluate coherent signal vs noise components through exact LPF for true Postdetection SNR
  const sigMixed = new Float32Array(sampleCount);
  const noiseMixed = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    sigMixed[i] = rxSigAfterBpf[i] * activeLoSamples[i];
    noiseMixed[i] = rxNoiseIntAfterBpf[i] * activeLoSamples[i];
  }
  const sigDemodLpf = applyCausalButterworthLowpass(
    sigMixed,
    sampleRateHz,
    params.lpfCutoffHz,
    params.lpfOrder,
  );
  const noiseDemodLpf = applyCausalButterworthLowpass(
    noiseMixed,
    sampleRateHz,
    params.lpfCutoffHz,
    params.lpfOrder,
  );
  const postSigW = computeSamplePowerW(sigDemodLpf.subarray(settleIdx));
  const postNoiseW = Math.max(1e-12, computeSamplePowerW(noiseDemodLpf.subarray(settleIdx)));
  const postdetectionSnrDb = 10 * Math.log10(Math.max(1e-12, postSigW) / postNoiseW);

  const cosPhiNet =
    params.demodMethod === 'coherent'
      ? Math.cos(((params.loPhaseErrorDeg - params.channelPhaseDisturbDeg) * Math.PI) / 180)
      : 1;
  const theoreticalPostSnrDb =
    predetectionSnrDb +
    10 * Math.log10(Math.max(1e-6, (params.rxBpfBandwidthHz / Math.max(40, effectiveMsgBwHz)) * (cosPhiNet * cosPhiNet)));

  const recMetrics = computeRecoveryMetrics(
    activeRecoveredSamples,
    activeAlignedRefSamples,
    nominalScale,
    settleIdx,
  );

  // Carrier suppression measurement
  const suppStats = computeCarrierSuppressionDbc(
    activeTx.txOutput,
    sampleRateHz,
    params.carrierHz,
    effectiveMsgBwHz,
  );

  // Envelope detector failure demo (Part 16)
  const idealAbsEnvelope = new Float32Array(sampleCount);
  const diodeRcEnvelopeOut = new Float32Array(sampleCount);
  const envInputSig = activeTx.txOutput;
  // Standard RC envelope discharge time constant (~1 / sqrt(fc * fm))
  const rcSec = 1 / Math.sqrt(Math.max(1, params.carrierHz * params.messageFreqHz));
  const decayFactor = Math.exp(-dt / rcSec);
  let capV = 0;
  let envMean = 0;
  for (let i = 0; i < sampleCount; i++) {
    idealAbsEnvelope[i] = acKm * params.txOutputGain * Math.abs(messageSamples[i]);
    const rectV = Math.max(0, envInputSig[i]);
    capV = rectV > capV ? rectV : capV * decayFactor;
    diodeRcEnvelopeOut[i] = capV;
    envMean += capV;
  }
  envMean /= sampleCount;
  const diodeRcAc = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    diodeRcAc[i] = diodeRcEnvelopeOut[i] - envMean;
  }
  const cohDelaySec = computeButterworthGroupDelaySec(params.lpfCutoffHz, params.lpfOrder);
  const cohAlignedRefSamples =
    effectiveLpfOrder === params.lpfOrder && effectiveLpfCutoffHz === params.lpfCutoffHz
      ? activeAlignedRefSamples
      : shiftReferenceByDelay(messageSamples, sampleRateHz, cohDelaySec);
  const cohSettleIdx = Math.min(
    Math.floor(sampleCount * 0.35),
    Math.max(32, Math.round(3.5 * cohDelaySec * sampleRateHz)),
  );

  const envFailMetrics = computeRecoveryMetrics(
    diodeRcAc,
    messageSamples,
    acKm * params.txOutputGain,
    cohSettleIdx,
  );
  const cohCompareMetrics = computeRecoveryMetrics(
    coherentRecoveredSamples,
    cohAlignedRefSamples,
    nominalScale,
    cohSettleIdx,
  );

  // Fair Comparisons across all 3 generation and 3 demodulation methods (Part 15)
  const txCompProduct = synthesizeModulatorTx({
    modType: 'product',
    params,
    rawMsg: messageSamples,
    invMsg: invertedMessageSamples,
    timeAxisSec,
    sampleRateHz,
    msgBwHz: effectiveMsgBwHz,
  });
  const txCompBalanced = synthesizeModulatorTx({
    modType: 'balanced',
    params,
    rawMsg: messageSamples,
    invMsg: invertedMessageSamples,
    timeAxisSec,
    sampleRateHz,
    msgBwHz: effectiveMsgBwHz,
  });
  const txCompRing = synthesizeModulatorTx({
    modType: 'ring',
    params,
    rawMsg: messageSamples,
    invMsg: invertedMessageSamples,
    timeAxisSec,
    sampleRateHz,
    msgBwHz: effectiveMsgBwHz,
  });

  const generationComparison: MethodComparisonRow[] = [
    {
      id: 'product',
      name: 'Product Modulator',
      carrierSuppressionDb: computeCarrierSuppressionDbc(
        txCompProduct.txOutput,
        sampleRateHz,
        params.carrierHz,
        effectiveMsgBwHz,
      ).suppressionDbc,
    },
    {
      id: 'balanced',
      name: 'Balanced AM Modulator',
      carrierSuppressionDb: computeCarrierSuppressionDbc(
        txCompBalanced.txOutput,
        sampleRateHz,
        params.carrierHz,
        effectiveMsgBwHz,
      ).suppressionDbc,
    },
    {
      id: 'ring',
      name: 'Diode Ring + BPF',
      carrierSuppressionDb: computeCarrierSuppressionDbc(
        txCompRing.txOutput,
        sampleRateHz,
        params.carrierHz,
        effectiveMsgBwHz,
      ).suppressionDbc,
    },
  ];

  const sqCompareMetrics = computeRecoveryMetrics(
    sqRes.recovered,
    cohAlignedRefSamples,
    nominalScale,
    cohSettleIdx,
  );
  const cosCompareMetrics = computeRecoveryMetrics(
    costasRes.recovered,
    shiftReferenceByDelay(
      messageSamples,
      sampleRateHz,
      computeButterworthGroupDelaySec(
        Math.max(60, Math.min(params.carrierHz * 0.65, params.lpfCutoffHz)),
        2,
      ),
    ),
    nominalScale,
    Math.floor(sampleCount * 0.6),
  );

  const demodulationComparison: MethodComparisonRow[] = [
    {
      id: 'coherent',
      name: 'Ideal / Coherent Product',
      outputGainRatio: cohCompareMetrics.recoveredGainRatio,
      recoveredNrmsePct: cohCompareMetrics.gainNormalizedNrmsePct,
      recoveryStatus: `Manual LO (Δφ=${params.loPhaseErrorDeg}°, Δf=${params.loFreqOffsetHz} Hz)`,
    },
    {
      id: 'squaring',
      name: 'Squaring Loop (r² → 2fc → ÷2)',
      outputGainRatio: sqCompareMetrics.recoveredGainRatio,
      recoveredNrmsePct: sqCompareMetrics.gainNormalizedNrmsePct,
      recoveryStatus: sqRes.squaringLoop.statusReason,
    },
    {
      id: 'costas',
      name: 'Costas Loop (I/Q Feedback)',
      outputGainRatio: cosCompareMetrics.recoveredGainRatio,
      recoveredNrmsePct: cosCompareMetrics.gainNormalizedNrmsePct,
      recoveryStatus: costasRes.costasLoop.lockLabel,
    },
  ];

  const carrierRecoveryStatus =
    params.demodMethod === 'squaring'
      ? sqRes.squaringLoop.status === 'locked'
        ? params.divideByTwoPhaseInvert
          ? 'Locked (180° inverted)'
          : 'Locked (0° ref)'
        : sqRes.squaringLoop.status === 'degraded'
        ? 'Degraded 2fc lock'
        : 'Acquisition failed'
      : params.demodMethod === 'costas'
      ? costasRes.costasLoop.lockLabel
      : Math.abs(params.loFreqOffsetHz - params.channelFreqOffsetHz) > 0.25
      ? `Manual LO beating (Δf=${(params.loFreqOffsetHz - params.channelFreqOffsetHz).toFixed(1)} Hz)`
      : `Manual LO (Δφ=${params.loPhaseErrorDeg}°)`;

  const msgPower = computeSamplePowerW(messageSamples);
  const theoreticalTxPowerW =
    0.5 * acKm * acKm * params.txOutputGain * params.txOutputGain * msgPower;
  const totalTxPowerW = computeSamplePowerW(activeTx.txOutput);

  return {
    sampleRateHz,
    sampleCount,
    timeAxisSec,
    freqHz: msgSpec.freqHz,

    messageSamples,
    messageSpecMagV: msgSpec.magV,
    carrierSamples,
    carrierSpecMagV: carSpec.magV,
    introIdealDsbSamples,
    introIdealDsbSpecMagV: introSpec.magV,
    effectiveMsgBwHz,
    theoreticalSingleToneSbAmpV: 0.5 * acKm * params.messageAmpV,
    complexEnvelope: {
      iEnv,
      qEnv,
      magEnv,
      phaseRadEnv,
      zeroCrossingTimesSec,
    },

    invertedMessageSamples,
    txBranchUpperCarrierSamples: activeTx.txBranchUpperCarrier,
    txBranchLowerCarrierSamples: activeTx.txBranchLowerCarrier,
    txBranchPlusSamples: activeTx.txBranchPlus,
    txBranchMinusSamples: activeTx.txBranchMinus,
    ringSwitchSamples: activeTx.ringSwitch,
    ringRawSamples: activeTx.ringRaw,
    ringRawSpecMagV: ringRawSpec.magV,
    ringBpfMagResponse: activeTx.ringBpfMagResponse,
    txOutputSamples: activeTx.txOutput,
    txOutputSpecMagV: txOutputSpec.magV,

    channelNoisySamples,
    channelPreBpfSpecMagV: chPreBpfSpec.magV,
    rxBpfMagResponse,
    rxFilteredSamples,
    rxFilteredSpecMagV: rxFilteredSpec.magV,
    noiseSpectralDensityV2PerHz,
    predetectionSnrDb,
    residualCarrierPresenceDb: suppStats.suppressionDbc,

    activeLoSamples,
    activeLoSpecMagV: activeLoSpec.magV,
    activeMixedPreLpfSamples,
    activeMixedPreLpfSpecMagV: activeMixSpec.magV,
    activePostLpfSamples,
    activeRecoveredSamples,
    activeRecoveredSpecMagV: activeRecSpec.magV,
    activeAlignedRefSamples,
    lpfDelaySec,

    coherentLoSamples,
    coherentMixedSamples,
    coherentRecoveredSamples,
    beatingEnvelopeUpper,
    beatingEnvelopeLower,
    signFlipsPerSec: 2 * Math.abs(params.loFreqOffsetHz - params.channelFreqOffsetHz),

    squaringLoop: sqRes.squaringLoop,
    costasLoop: costasRes.costasLoop,

    envelopeFailure: {
      idealAbsEnvelope,
      diodeRcEnvelopeOut,
      coherentOut: coherentRecoveredSamples,
      envelopeNrmsePct: envFailMetrics.gainNormalizedNrmsePct,
      coherentNrmsePct: cohCompareMetrics.gainNormalizedNrmsePct,
    },
    generationComparison,
    demodulationComparison,

    metrics: {
      transmissionBwHz: 2 * effectiveMsgBwHz,
      carrierSuppressionDbc: suppStats.suppressionDbc,
      totalTxPowerW,
      theoreticalTxPowerW,
      rxSignalPowerW: rxSigPower,
      predetectionSnrDb,
      postdetectionSnrDb,
      theoreticalPostSnrDb,
      gainNormalizedNrmsePct: recMetrics.gainNormalizedNrmsePct,
      gainExactNrmsePct: recMetrics.gainExactNrmsePct,
      recoveredGainRatio: recMetrics.recoveredGainRatio,
      expectedNominalGainRatio: nominalScale,
      dcResidualV: recMetrics.dcResidualV,
      loFreqErrorHz:
        params.demodMethod === 'costas'
          ? costasRes.costasLoop.finalFreqErrHz
          : params.loFreqOffsetHz - params.channelFreqOffsetHz,
      loPhaseErrorDeg:
        params.demodMethod === 'costas'
          ? costasRes.costasLoop.finalPhaseErrDeg
          : params.demodMethod === 'squaring'
          ? params.divideByTwoPhaseInvert
            ? 180
            : sqRes.squaringLoop.phaseJitterRmsDeg
          : params.loPhaseErrorDeg,
      carrierRecoveryStatus,
    },
  };
}

import type { LevelStagePoint } from '../components/plots/LevelDiagramPlot';

export const C_LIGHT_MPS = 299_792_458;

export interface ChannelLinkBudgetParams {
  // Transmitter & Antennas
  txPowerDbm: number;
  txGainDbi: number;
  rxGainDbi: number;

  // A. Antenna and cable losses
  txCableAttenDbPerM: number; // nominal α at 100 MHz (or direct if frequencyScaling=false)
  rxCableAttenDbPerM: number;
  txCableLengthM: number;
  rxCableLengthM: number;
  txConnectorLossDb: number;
  rxConnectorLossDb: number;
  antennaMismatchLossDb: number;
  cableFreqScalingEnabled: boolean;

  // B. Free-space path loss
  distanceKm: number;
  carrierFreqMhz: number;

  // C. Atmospheric and terrain effects
  atmosphericLossDb: number;
  rainLossDb: number;
  vegetationLossDb: number;
  buildingLossDb: number;
  terrainLossDb: number;

  // D. Multipath fading and shadowing
  multipathSeverity: number; // 0 (pure LOS) to 0.95 (severe deep fades)
  shadowingLossDb: number; // large-scale shadowing loss (dB)
  channelVariationHz: number; // Doppler / fading rate (Hz)
  multipathTimeSec: number; // evaluation timestamp t (s)

  // E. Interference and manmade noise
  interferenceEnabled: boolean;
  externalInterferenceDbm: number;
  manmadeNoiseEnabled: boolean;
  manmadeNoiseDbm: number;
  interferenceVariationDb: number;

  // 3. Receiver Noise Floor
  bandwidthKhz: number;
  rxNoiseFigureDb: number;

  // 4. Receiver Sensitivity & Link Margin
  rxSensitivityDbm: number;
  requiredMarginDb: number;
}

export const INITIAL_CHANNEL_PARAMS: ChannelLinkBudgetParams = {
  txPowerDbm: 30,
  txGainDbi: 6,
  rxGainDbi: 6,

  txCableAttenDbPerM: 0.08,
  rxCableAttenDbPerM: 0.08,
  txCableLengthM: 15,
  rxCableLengthM: 12,
  txConnectorLossDb: 0.5,
  rxConnectorLossDb: 0.5,
  antennaMismatchLossDb: 0.4,
  cableFreqScalingEnabled: true,

  distanceKm: 10,
  carrierFreqMhz: 100,

  atmosphericLossDb: 0.3,
  rainLossDb: 1.2,
  vegetationLossDb: 1.5,
  buildingLossDb: 2.0,
  terrainLossDb: 1.0,

  multipathSeverity: 0.35,
  shadowingLossDb: 3.0,
  channelVariationHz: 1.2,
  multipathTimeSec: 0,

  interferenceEnabled: true,
  externalInterferenceDbm: -108,
  manmadeNoiseEnabled: true,
  manmadeNoiseDbm: -115,
  interferenceVariationDb: 2.5,

  bandwidthKhz: 200,
  rxNoiseFigureDb: 4.5,

  rxSensitivityDbm: -95,
  requiredMarginDb: 10,
};

export interface WaterfallStep {
  id: string;
  label: string;
  shortLabel: string;
  deltaDb: number; // positive for gain, negative for loss, 0 for initial Pt reference
  startDbm: number;
  endDbm: number;
  kind: 'base' | 'gain' | 'loss' | 'total';
  category: 'tx' | 'cable' | 'antenna' | 'fspl' | 'environment' | 'fading' | 'rx';
}

export interface ChainStageNode {
  id: string;
  name: string;
  deltaDb: number;
  powerDbm: number;
  detail: string;
}

export interface LossBreakdownItem {
  id: string;
  label: string;
  lossDb: number;
  sharePct: number;
  category: 'cable' | 'fspl' | 'environment' | 'fading';
}

export interface MultipathWaveSample {
  timeSec: number;
  directNorm: number;
  groundNorm: number;
  buildingNorm: number;
  combinedAmpNorm: number;
  fadingDeltaDb: number;
  rxPowerDbm: number;
}

export type LinkStatusKind = 'reliable' | 'marginal' | 'outage';

export interface ChannelLinkBudgetEvaluation {
  params: ChannelLinkBudgetParams;

  // Cable & Connector (A)
  cableFreqScaleFactor: number;
  effectiveTxAlphaDbPerM: number;
  effectiveRxAlphaDbPerM: number;
  txCableLossDb: number;
  rxCableLossDb: number;
  totalCableOnlyLossDb: number;
  totalConnectorAndMismatchLossDb: number;
  totalCableAndConnectorLossDb: number;
  cableSweepFreqMhz: number[];
  cableSweepTxAlphaDbPerM: number[];
  cableSweepRxAlphaDbPerM: number[];
  cableSweepLenM: number[];
  rxPowerVsCableLenDbm: number[];

  // Free-Space Path Loss (B)
  wavelengthM: number;
  fsplExactDb: number;
  fsplPracticalDb: number;
  fsplDoubleDistanceDb: number;
  doubleDistanceStepDb: number;
  eirpDbm: number;
  fsplSweepDistKm: number[];
  fsplVsDistDb: number[];
  rxPowerVsDistDbm: number[];
  noisePlusIntVsDistDbm: number[];
  fsplSweepFreqMhz: number[];
  fsplVsFreqDb: number[];

  // Atmospheric & Terrain (C)
  environmentalLossDb: number;
  rxPowerWithoutEnvDbm: number;
  rxPowerWithEnvDbm: number;

  // Multipath Fading & Shadowing (D)
  groundReflectionCoeff: number;
  buildingReflectionCoeff: number;
  instantaneousMultipathGainDb: number; // + during constructive, - during destructive
  instantaneousMultipathLossDb: number; // -instantaneousMultipathGainDb
  multipathMaxConstructiveDb: number;
  multipathMaxDeepFadeDb: number;
  multipathTimeAxisSec: number[];
  multipathRxPowerSeriesDbm: number[];
  multipathStaticSeriesDbm: number[];
  multipathEnvelopeNorm: number[];
  multipathDirectWave: number[];
  multipathGroundWave: number[];
  multipathBuildingWave: number[];
  multipathCombinedWave: number[];

  // Totals & Link Budget (2)
  totalGainDb: number;
  staticChannelLossDb: number; // all static losses including shadowing, excluding time-varying multipath
  totalChannelLossDb: number; // staticChannelLossDb + instantaneousMultipathLossDb
  rxPowerStaticDbm: number; // Pr without time-varying multipath
  rxPowerDbm: number; // final Pr including instantaneous multipath
  rxPowerMinFadeDbm: number; // worst-case destructive fade Pr
  rxPowerMaxPeakDbm: number; // best-case constructive peak Pr
  largestLossItem: LossBreakdownItem;
  lossBreakdown: LossBreakdownItem[];
  waterfallSteps: WaterfallStep[];
  waterfallStages: LevelStagePoint[];
  chainNodes: ChainStageNode[];

  // Noise & Interference (E & 3)
  thermalNoiseDbm: number;
  thermalNoiseMw: number;
  manmadeNoiseDbmEffective: number;
  manmadeNoiseMw: number;
  interferenceInstantaneousDbm: number;
  interferenceMw: number;
  combinedNoisePlusInterferenceDbm: number;
  combinedNoisePlusInterferenceMw: number;
  snrDb: number;
  sinrDb: number;
  bwSweepKhz: number[];
  thermalNoiseVsBwDbm: number[];
  rxNoiseVsBwDbm: number[];
  combinedNoiseVsBwDbm: number[];
  interferenceSweepDbm: number[];
  snrFlatVsIntDb: number[];
  sinrVsIntDb: number[];

  // Receiver Sensitivity & Margin (4)
  linkMarginDb: number; // Pr - Psens
  staticLinkMarginDb: number; // Pr_static - Psens
  requiredPowerDbm: number; // Psens + M
  excessMarginDb: number; // Pr - (Psens + M)
  staticExcessMarginDb: number;
  linkStatus: LinkStatusKind;
  staticLinkStatus: LinkStatusKind;

  // Sync mapping for demonstration chains
  mappedChainAttenDb: number;
  mappedChainNoiseRmsV: number;
}

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function dbmToMw(dbm: number): number {
  return Math.pow(10, dbm / 10);
}

export function mwToDbm(mw: number): number {
  return 10 * Math.log10(Math.max(1e-24, mw));
}

/**
 * Physical skin-effect (sqrt(f)) + dielectric (f) cable attenuation scaling relative to f_ref = 100 MHz.
 * At f = 100 MHz, the scaling factor is identically 1.000000.
 */
export function computeCableFreqScaleFactor(freqMhz: number, enabled: boolean): number {
  if (!enabled) return 1;
  const fRatio = Math.max(0.01, freqMhz / 100);
  return 0.85 * Math.sqrt(fRatio) + 0.15 * fRatio;
}

/**
 * Computes 3-ray multipath phasor sum (Direct + Ground Reflection + Building Reflection)
 * at timestamp tSec. Returns linear complex sum magnitude relative to LOS amplitude = 1.
 */
export function computeMultipathPhasorAtTime(
  severity: number,
  variationHz: number,
  tSec: number,
): {
  rhoG: number;
  rhoB: number;
  phiGRad: number;
  phiBRad: number;
  direct: number;
  ground: number;
  building: number;
  combinedEnvelope: number;
  fadingGainDb: number;
} {
  const s = clamp(severity, 0, 0.95);
  // Reflection magnitudes: ground up to 0.62, building up to 0.36 (sum <= 0.931 so deep fades >20 dB occur near s=0.95)
  const rhoG = 0.62 * s;
  const rhoB = 0.36 * s;

  const rate = Math.max(0.05, variationHz);
  // Incommensurate Doppler frequencies so constructive peaks and deep destructive fades naturally appear
  const phiGRad = 2 * Math.PI * rate * tSec;
  const phiBRad = 2 * Math.PI * (rate * 1.6180339) * tSec + 1.15;

  const re = 1 + rhoG * Math.cos(phiGRad) + rhoB * Math.cos(phiBRad);
  const im = rhoG * Math.sin(phiGRad) + rhoB * Math.sin(phiBRad);
  const combinedEnvelope = Math.max(0.03, Math.hypot(re, im));
  const fadingGainDb = 20 * Math.log10(combinedEnvelope);

  // Instantaneous carrier snapshot (for wave superposition plot using relative carrier phase)
  const carrierPhase = 2 * Math.PI * 3.0 * tSec;
  const direct = Math.cos(carrierPhase);
  const ground = rhoG * Math.cos(carrierPhase - phiGRad);
  const building = rhoB * Math.cos(carrierPhase - phiBRad);

  return {
    rhoG,
    rhoB,
    phiGRad,
    phiBRad,
    direct,
    ground,
    building,
    combinedEnvelope,
    fadingGainDb,
  };
}

export function evaluateFullChannelLinkBudget(
  rawParams: ChannelLinkBudgetParams,
): ChannelLinkBudgetEvaluation {
  const params: ChannelLinkBudgetParams = {
    ...rawParams,
    txPowerDbm: clamp(rawParams.txPowerDbm, -20, 60),
    txGainDbi: clamp(rawParams.txGainDbi, -10, 40),
    rxGainDbi: clamp(rawParams.rxGainDbi, -10, 40),
    txCableAttenDbPerM: clamp(rawParams.txCableAttenDbPerM, 0, 2),
    rxCableAttenDbPerM: clamp(rawParams.rxCableAttenDbPerM, 0, 2),
    txCableLengthM: clamp(rawParams.txCableLengthM, 0, 300),
    rxCableLengthM: clamp(rawParams.rxCableLengthM, 0, 300),
    txConnectorLossDb: clamp(rawParams.txConnectorLossDb, 0, 10),
    rxConnectorLossDb: clamp(rawParams.rxConnectorLossDb, 0, 10),
    antennaMismatchLossDb: clamp(rawParams.antennaMismatchLossDb, 0, 15),
    distanceKm: clamp(rawParams.distanceKm, 0.05, 500),
    carrierFreqMhz: clamp(rawParams.carrierFreqMhz, 10, 10000),
    atmosphericLossDb: clamp(rawParams.atmosphericLossDb, 0, 30),
    rainLossDb: clamp(rawParams.rainLossDb, 0, 40),
    vegetationLossDb: clamp(rawParams.vegetationLossDb, 0, 40),
    buildingLossDb: clamp(rawParams.buildingLossDb, 0, 50),
    terrainLossDb: clamp(rawParams.terrainLossDb, 0, 50),
    multipathSeverity: clamp(rawParams.multipathSeverity, 0, 0.95),
    shadowingLossDb: clamp(rawParams.shadowingLossDb, 0, 40),
    channelVariationHz: clamp(rawParams.channelVariationHz, 0.05, 10),
    multipathTimeSec: Number.isFinite(rawParams.multipathTimeSec) ? rawParams.multipathTimeSec : 0,
    externalInterferenceDbm: clamp(rawParams.externalInterferenceDbm, -170, 0),
    manmadeNoiseDbm: clamp(rawParams.manmadeNoiseDbm, -170, 0),
    interferenceVariationDb: clamp(rawParams.interferenceVariationDb, 0, 20),
    bandwidthKhz: clamp(rawParams.bandwidthKhz, 0.5, 20000),
    rxNoiseFigureDb: clamp(rawParams.rxNoiseFigureDb, 0, 25),
    rxSensitivityDbm: clamp(rawParams.rxSensitivityDbm, -150, -20),
    requiredMarginDb: clamp(rawParams.requiredMarginDb, 0, 40),
  };

  // A. Cable and Connector Losses
  const cableFreqScaleFactor = computeCableFreqScaleFactor(
    params.carrierFreqMhz,
    params.cableFreqScalingEnabled,
  );
  const effectiveTxAlphaDbPerM = params.txCableAttenDbPerM * cableFreqScaleFactor;
  const effectiveRxAlphaDbPerM = params.rxCableAttenDbPerM * cableFreqScaleFactor;
  const txCableLossDb = effectiveTxAlphaDbPerM * params.txCableLengthM;
  const rxCableLossDb = effectiveRxAlphaDbPerM * params.rxCableLengthM;
  const totalCableOnlyLossDb = txCableLossDb + rxCableLossDb;
  const totalConnectorAndMismatchLossDb =
    params.txConnectorLossDb + params.rxConnectorLossDb + params.antennaMismatchLossDb;
  const totalCableAndConnectorLossDb = totalCableOnlyLossDb + totalConnectorAndMismatchLossDb;

  const cableSweepFreqMhz: number[] = [];
  const cableSweepTxAlphaDbPerM: number[] = [];
  const cableSweepRxAlphaDbPerM: number[] = [];
  for (let i = 0; i < 48; i++) {
    const f = 30 + ((3000 - 30) * i) / 47;
    const scale = computeCableFreqScaleFactor(f, params.cableFreqScalingEnabled);
    cableSweepFreqMhz.push(f);
    cableSweepTxAlphaDbPerM.push(params.txCableAttenDbPerM * scale);
    cableSweepRxAlphaDbPerM.push(params.rxCableAttenDbPerM * scale);
  }

  // B. Free-Space Path Loss
  const freqHz = params.carrierFreqMhz * 1e6;
  const wavelengthM = C_LIGHT_MPS / freqHz;
  const distM = params.distanceKm * 1000;
  const fsplExactDb = 20 * Math.log10((4 * Math.PI * distM) / wavelengthM);
  const fsplPracticalDb =
    32.44 + 20 * Math.log10(params.carrierFreqMhz) + 20 * Math.log10(params.distanceKm);
  const fsplDoubleDistanceDb = 20 * Math.log10((4 * Math.PI * (distM * 2)) / wavelengthM);
  const doubleDistanceStepDb = fsplDoubleDistanceDb - fsplExactDb;

  // C. Atmospheric & Terrain
  const environmentalLossDb =
    params.atmosphericLossDb +
    params.rainLossDb +
    params.vegetationLossDb +
    params.buildingLossDb +
    params.terrainLossDb;

  // D. Multipath Fading & Shadowing
  const mpNow = computeMultipathPhasorAtTime(
    params.multipathSeverity,
    params.channelVariationHz,
    params.multipathTimeSec,
  );
  const instantaneousMultipathGainDb = mpNow.fadingGainDb;
  const instantaneousMultipathLossDb = -instantaneousMultipathGainDb;

  const maxConstructiveLinear = 1 + mpNow.rhoG + mpNow.rhoB;
  const minDestructiveLinear = Math.max(0.03, 1 - mpNow.rhoG - mpNow.rhoB);
  const multipathMaxConstructiveDb = 20 * Math.log10(maxConstructiveLinear);
  const multipathMaxDeepFadeDb = -20 * Math.log10(minDestructiveLinear);

  // Total Gains & Losses (zero double counting)
  const totalGainDb = params.txGainDbi + params.rxGainDbi;
  const staticChannelLossDb =
    totalCableAndConnectorLossDb +
    fsplExactDb +
    environmentalLossDb +
    params.shadowingLossDb;
  const totalChannelLossDb = staticChannelLossDb + instantaneousMultipathLossDb;

  const eirpDbm =
    params.txPowerDbm - txCableLossDb - params.txConnectorLossDb + params.txGainDbi;

  const rxPowerStaticDbm =
    params.txPowerDbm + totalGainDb - staticChannelLossDb;
  const rxPowerDbm =
    params.txPowerDbm + totalGainDb - totalChannelLossDb;
  const rxPowerMinFadeDbm = rxPowerStaticDbm - multipathMaxDeepFadeDb;
  const rxPowerMaxPeakDbm = rxPowerStaticDbm + multipathMaxConstructiveDb;

  // Received Power vs Total Cable Length sweep (keeping alpha fixed at current effective alphas)
  const cableSweepLenM: number[] = [];
  const rxPowerVsCableLenDbm: number[] = [];
  const avgEffectiveAlpha = 0.5 * (effectiveTxAlphaDbPerM + effectiveRxAlphaDbPerM);
  const nonCableStaticLoss =
    totalConnectorAndMismatchLossDb +
    fsplExactDb +
    environmentalLossDb +
    params.shadowingLossDb +
    instantaneousMultipathLossDb;
  for (let i = 0; i <= 40; i++) {
    const totalLen = i * 5; // 0 to 200 m
    cableSweepLenM.push(totalLen);
    rxPowerVsCableLenDbm.push(
      params.txPowerDbm + totalGainDb - (avgEffectiveAlpha * totalLen + nonCableStaticLoss),
    );
  }

  // E & 3. Noise & Interference (combined strictly in linear power units!)
  const bwHz = params.bandwidthKhz * 1000;
  const thermalNoiseDbm = -174 + 10 * Math.log10(bwHz) + params.rxNoiseFigureDb;
  const thermalNoiseMw = dbmToMw(thermalNoiseDbm);

  const manmadeNoiseDbmEffective = params.manmadeNoiseEnabled ? params.manmadeNoiseDbm : -Infinity;
  const manmadeNoiseMw = params.manmadeNoiseEnabled ? dbmToMw(params.manmadeNoiseDbm) : 0;

  // Time-varying external interference modulation
  const intOscDb =
    params.interferenceEnabled && params.interferenceVariationDb > 0
      ? 0.5 * params.interferenceVariationDb * Math.sin(2 * Math.PI * 0.85 * params.multipathTimeSec)
      : 0;
  const interferenceInstantaneousDbm = params.interferenceEnabled
    ? params.externalInterferenceDbm + intOscDb
    : -Infinity;
  const interferenceMw = params.interferenceEnabled
    ? dbmToMw(interferenceInstantaneousDbm)
    : 0;

  const combinedNoisePlusInterferenceMw = thermalNoiseMw + manmadeNoiseMw + interferenceMw;
  const combinedNoisePlusInterferenceDbm = mwToDbm(combinedNoisePlusInterferenceMw);

  const snrDb = rxPowerDbm - thermalNoiseDbm;
  const sinrDb = rxPowerDbm - combinedNoisePlusInterferenceDbm;

  // Without environmental loss comparison
  const rxPowerWithoutEnvDbm = rxPowerDbm + environmentalLossDb;
  const rxPowerWithEnvDbm = rxPowerDbm;

  // FSPL sweeps
  const fsplSweepDistKm: number[] = [];
  const fsplVsDistDb: number[] = [];
  const rxPowerVsDistDbm: number[] = [];
  const noisePlusIntVsDistDbm: number[] = [];
  const otherLossesWithoutFspl = totalChannelLossDb - fsplExactDb;
  for (let i = 0; i < 60; i++) {
    const dKm = 0.2 + ((100 - 0.2) * i) / 59;
    const fsplD = 20 * Math.log10((4 * Math.PI * (dKm * 1000)) / wavelengthM);
    fsplSweepDistKm.push(dKm);
    fsplVsDistDb.push(fsplD);
    rxPowerVsDistDbm.push(params.txPowerDbm + totalGainDb - (fsplD + otherLossesWithoutFspl));
    noisePlusIntVsDistDbm.push(combinedNoisePlusInterferenceDbm);
  }

  const fsplSweepFreqMhz: number[] = [];
  const fsplVsFreqDb: number[] = [];
  for (let i = 0; i < 60; i++) {
    const fMhz = 30 + ((3000 - 30) * i) / 59;
    const lam = C_LIGHT_MPS / (fMhz * 1e6);
    fsplSweepFreqMhz.push(fMhz);
    fsplVsFreqDb.push(20 * Math.log10((4 * Math.PI * distM) / lam));
  }

  // Multipath time series over 4.0 s window
  const multipathTimeAxisSec: number[] = [];
  const multipathRxPowerSeriesDbm: number[] = [];
  const multipathStaticSeriesDbm: number[] = [];
  const multipathEnvelopeNorm: number[] = [];
  const multipathDirectWave: number[] = [];
  const multipathGroundWave: number[] = [];
  const multipathBuildingWave: number[] = [];
  const multipathCombinedWave: number[] = [];
  const numTimePts = 120;
  for (let i = 0; i < numTimePts; i++) {
    const t = (4.0 * i) / (numTimePts - 1);
    const mp = computeMultipathPhasorAtTime(
      params.multipathSeverity,
      params.channelVariationHz,
      t,
    );
    multipathTimeAxisSec.push(t);
    multipathStaticSeriesDbm.push(rxPowerStaticDbm);
    multipathRxPowerSeriesDbm.push(rxPowerStaticDbm + mp.fadingGainDb);
    multipathEnvelopeNorm.push(mp.combinedEnvelope);
    multipathDirectWave.push(mp.direct);
    multipathGroundWave.push(mp.ground);
    multipathBuildingWave.push(mp.building);
    multipathCombinedWave.push(mp.direct + mp.ground + mp.building);
  }

  // Bandwidth sweep (1 kHz to 5000 kHz)
  const bwSweepKhz: number[] = [];
  const thermalNoiseVsBwDbm: number[] = [];
  const rxNoiseVsBwDbm: number[] = [];
  const combinedNoiseVsBwDbm: number[] = [];
  for (let i = 0; i < 50; i++) {
    const bk = 1 * Math.pow(5000 / 1, i / 49);
    const ktb = -174 + 10 * Math.log10(bk * 1000);
    const rxN = ktb + params.rxNoiseFigureDb;
    const combMw = dbmToMw(rxN) + manmadeNoiseMw + interferenceMw;
    bwSweepKhz.push(bk);
    thermalNoiseVsBwDbm.push(ktb);
    rxNoiseVsBwDbm.push(rxN);
    combinedNoiseVsBwDbm.push(mwToDbm(combMw));
  }

  // Interference sweep (-150 dBm to -50 dBm)
  const interferenceSweepDbm: number[] = [];
  const snrFlatVsIntDb: number[] = [];
  const sinrVsIntDb: number[] = [];
  for (let i = 0; i < 50; i++) {
    const iDbm = -150 + (100 * i) / 49;
    const combMw = thermalNoiseMw + manmadeNoiseMw + dbmToMw(iDbm);
    interferenceSweepDbm.push(iDbm);
    snrFlatVsIntDb.push(snrDb);
    sinrVsIntDb.push(rxPowerDbm - mwToDbm(combMw));
  }

  // Transmission Chain Nodes (exact requested sequence)
  // Transmitter -> TX Cable -> TX Connector -> TX Antenna -> Wireless Channel -> RX Antenna -> RX Cable -> RX Connector -> Receiver
  // Note: Antenna mismatch loss sits at the antenna-feedline interface (TX Antenna / RX Antenna) with zero double counting.
  const pTxOut = params.txPowerDbm;
  const pAfterTxCable = pTxOut - txCableLossDb;
  const pAfterTxConn = pAfterTxCable - params.txConnectorLossDb;
  const pAfterTxAnt = pAfterTxConn + params.txGainDbi - params.antennaMismatchLossDb;
  const channelPropagationLossDb =
    fsplExactDb +
    environmentalLossDb +
    params.shadowingLossDb +
    instantaneousMultipathLossDb;
  const pAfterChannel = pAfterTxAnt - channelPropagationLossDb;
  const pAfterRxAnt = pAfterChannel + params.rxGainDbi;
  const pAfterRxCable = pAfterRxAnt - rxCableLossDb;
  const pAfterRxConn = pAfterRxCable - params.rxConnectorLossDb; // Receiver input Pr!

  const chainNodes: ChainStageNode[] = [
    {
      id: 'tx',
      name: 'Transmitter',
      deltaDb: params.txPowerDbm,
      powerDbm: pTxOut,
      detail: `Pt = ${params.txPowerDbm.toFixed(2)} dBm`,
    },
    {
      id: 'tx-cable',
      name: 'TX Cable',
      deltaDb: -txCableLossDb,
      powerDbm: pAfterTxCable,
      detail: `${params.txCableLengthM.toFixed(1)} m × ${effectiveTxAlphaDbPerM.toFixed(3)} dB/m`,
    },
    {
      id: 'tx-conn',
      name: 'TX Connector',
      deltaDb: -params.txConnectorLossDb,
      powerDbm: pAfterTxConn,
      detail: `Insertion loss −${params.txConnectorLossDb.toFixed(2)} dB`,
    },
    {
      id: 'tx-ant',
      name: 'TX Antenna',
      deltaDb: params.txGainDbi - params.antennaMismatchLossDb,
      powerDbm: pAfterTxAnt,
      detail: `Gt +${params.txGainDbi.toFixed(1)} dBi, mismatch −${params.antennaMismatchLossDb.toFixed(2)} dB`,
    },
    {
      id: 'channel',
      name: 'Wireless Channel',
      deltaDb: -channelPropagationLossDb,
      powerDbm: pAfterChannel,
      detail: `FSPL + Env + Shadow + Multipath`,
    },
    {
      id: 'rx-ant',
      name: 'RX Antenna',
      deltaDb: params.rxGainDbi,
      powerDbm: pAfterRxAnt,
      detail: `Gr +${params.rxGainDbi.toFixed(1)} dBi`,
    },
    {
      id: 'rx-cable',
      name: 'RX Cable',
      deltaDb: -rxCableLossDb,
      powerDbm: pAfterRxCable,
      detail: `${params.rxCableLengthM.toFixed(1)} m × ${effectiveRxAlphaDbPerM.toFixed(3)} dB/m`,
    },
    {
      id: 'rx-conn',
      name: 'RX Connector',
      deltaDb: -params.rxConnectorLossDb,
      powerDbm: pAfterRxConn,
      detail: `Insertion loss −${params.rxConnectorLossDb.toFixed(2)} dB`,
    },
    {
      id: 'rx',
      name: 'Receiver',
      deltaDb: 0,
      powerDbm: rxPowerDbm,
      detail: `Pr = ${rxPowerDbm.toFixed(2)} dBm`,
    },
  ];

  // Full Waterfall Steps (every gain and loss explicitly independent and matching Pr identically)
  const rawSteps: Array<{
    id: string;
    label: string;
    shortLabel: string;
    deltaDb: number;
    kind: WaterfallStep['kind'];
    category: WaterfallStep['category'];
  }> = [
    { id: 'pt', label: 'TX Power (Pt)', shortLabel: 'Pt', deltaDb: params.txPowerDbm, kind: 'base', category: 'tx' },
    { id: 'tx-cable', label: 'TX Cable Loss', shortLabel: 'TX Cbl', deltaDb: -txCableLossDb, kind: 'loss', category: 'cable' },
    { id: 'tx-conn', label: 'TX Connector Loss', shortLabel: 'TX Con', deltaDb: -params.txConnectorLossDb, kind: 'loss', category: 'cable' },
    { id: 'mismatch', label: 'Antenna Mismatch', shortLabel: 'Mism', deltaDb: -params.antennaMismatchLossDb, kind: 'loss', category: 'antenna' },
    { id: 'gt', label: 'TX Antenna Gain (Gt)', shortLabel: 'Gt', deltaDb: params.txGainDbi, kind: 'gain', category: 'antenna' },
    { id: 'fspl', label: 'Free-Space Path Loss', shortLabel: 'FSPL', deltaDb: -fsplExactDb, kind: 'loss', category: 'fspl' },
    { id: 'env', label: 'Atm & Terrain Loss', shortLabel: 'Env', deltaDb: -environmentalLossDb, kind: 'loss', category: 'environment' },
    { id: 'shadow', label: 'Shadowing Loss', shortLabel: 'Shad', deltaDb: -params.shadowingLossDb, kind: 'loss', category: 'fading' },
    {
      id: 'multipath',
      label: instantaneousMultipathGainDb >= 0 ? 'Multipath Gain (t)' : 'Multipath Fade (t)',
      shortLabel: 'MP(t)',
      deltaDb: instantaneousMultipathGainDb,
      kind: instantaneousMultipathGainDb >= 0 ? 'gain' : 'loss',
      category: 'fading',
    },
    { id: 'gr', label: 'RX Antenna Gain (Gr)', shortLabel: 'Gr', deltaDb: params.rxGainDbi, kind: 'gain', category: 'antenna' },
    { id: 'rx-cable', label: 'RX Cable Loss', shortLabel: 'RX Cbl', deltaDb: -rxCableLossDb, kind: 'loss', category: 'cable' },
    { id: 'rx-conn', label: 'RX Connector Loss', shortLabel: 'RX Con', deltaDb: -params.rxConnectorLossDb, kind: 'loss', category: 'cable' },
  ];

  const waterfallSteps: WaterfallStep[] = [];
  const waterfallStages: LevelStagePoint[] = [];
  let runningDbm = 0;
  for (const st of rawSteps) {
    const startDbm = st.kind === 'base' ? 0 : runningDbm;
    const endDbm = st.kind === 'base' ? st.deltaDb : runningDbm + st.deltaDb;
    waterfallSteps.push({
      ...st,
      startDbm,
      endDbm,
    });
    runningDbm = endDbm;
    waterfallStages.push({
      stageName: st.shortLabel,
      signalDbm: endDbm,
      noiseFloorDbm: st.id === 'rx-conn' ? combinedNoisePlusInterferenceDbm : thermalNoiseDbm,
    });
  }
  waterfallSteps.push({
    id: 'pr',
    label: 'Received Power (Pr)',
    shortLabel: 'Pr',
    deltaDb: rxPowerDbm,
    startDbm: 0,
    endDbm: rxPowerDbm,
    kind: 'total',
    category: 'rx',
  });

  // Loss Breakdown (for identifying largest contributor among positive attenuation terms)
  const rawLossItems: Array<{
    id: string;
    label: string;
    lossDb: number;
    category: LossBreakdownItem['category'];
  }> = [
    { id: 'fspl', label: 'Free-Space Path Loss', lossDb: fsplExactDb, category: 'fspl' },
    { id: 'tx-cable', label: 'TX Cable Loss', lossDb: txCableLossDb, category: 'cable' },
    { id: 'rx-cable', label: 'RX Cable Loss', lossDb: rxCableLossDb, category: 'cable' },
    {
      id: 'conn-mismatch',
      label: 'Connectors & Mismatch',
      lossDb: totalConnectorAndMismatchLossDb,
      category: 'cable',
    },
    { id: 'atm', label: 'Atmospheric Absorption', lossDb: params.atmosphericLossDb, category: 'environment' },
    { id: 'rain', label: 'Rain Attenuation', lossDb: params.rainLossDb, category: 'environment' },
    { id: 'veg', label: 'Vegetation / Foliage', lossDb: params.vegetationLossDb, category: 'environment' },
    { id: 'bldg', label: 'Building Obstruction', lossDb: params.buildingLossDb, category: 'environment' },
    { id: 'terrain', label: 'Terrain Loss', lossDb: params.terrainLossDb, category: 'environment' },
    { id: 'shadow', label: 'Shadowing Loss', lossDb: params.shadowingLossDb, category: 'fading' },
    {
      id: 'multipath',
      label: 'Multipath Fading Loss',
      lossDb: Math.max(0, instantaneousMultipathLossDb),
      category: 'fading',
    },
  ];
  const positiveLossSum = Math.max(
    1e-9,
    rawLossItems.reduce((acc, item) => acc + Math.max(0, item.lossDb), 0),
  );
  const lossBreakdown: LossBreakdownItem[] = rawLossItems.map((item) => ({
    ...item,
    sharePct: (Math.max(0, item.lossDb) / positiveLossSum) * 100,
  }));
  let largestLossItem = lossBreakdown[0];
  for (const item of lossBreakdown) {
    if (item.lossDb > largestLossItem.lossDb) largestLossItem = item;
  }

  // 4. Receiver Sensitivity & Link Margin
  const linkMarginDb = rxPowerDbm - params.rxSensitivityDbm;
  const staticLinkMarginDb = rxPowerStaticDbm - params.rxSensitivityDbm;
  const requiredPowerDbm = params.rxSensitivityDbm + params.requiredMarginDb;
  const excessMarginDb = rxPowerDbm - requiredPowerDbm;
  const staticExcessMarginDb = rxPowerStaticDbm - requiredPowerDbm;

  const classifyStatus = (pr: number): LinkStatusKind => {
    if (pr >= requiredPowerDbm) return 'reliable';
    if (pr >= params.rxSensitivityDbm) return 'marginal';
    return 'outage';
  };

  // Sync mapping for existing demonstration chains
  const mappedChainAttenDb = Number(
    clamp(Math.max(0.5, (totalChannelLossDb - 88) * 0.28), 0, 20).toFixed(1),
  );
  const rxSignalV = Math.pow(10, -mappedChainAttenDb / 20);
  const rawNoiseV = rxSignalV / Math.pow(10, clamp(sinrDb, -6, 48) / 20);
  const mappedChainNoiseRmsV = Number(clamp(rawNoiseV, 0.002, 0.85).toFixed(4));

  return {
    params,
    cableFreqScaleFactor,
    effectiveTxAlphaDbPerM,
    effectiveRxAlphaDbPerM,
    txCableLossDb,
    rxCableLossDb,
    totalCableOnlyLossDb,
    totalConnectorAndMismatchLossDb,
    totalCableAndConnectorLossDb,
    cableSweepFreqMhz,
    cableSweepTxAlphaDbPerM,
    cableSweepRxAlphaDbPerM,
    cableSweepLenM,
    rxPowerVsCableLenDbm,
    wavelengthM,
    fsplExactDb,
    fsplPracticalDb,
    fsplDoubleDistanceDb,
    doubleDistanceStepDb,
    eirpDbm,
    fsplSweepDistKm,
    fsplVsDistDb,
    rxPowerVsDistDbm,
    noisePlusIntVsDistDbm,
    fsplSweepFreqMhz,
    fsplVsFreqDb,
    environmentalLossDb,
    rxPowerWithoutEnvDbm,
    rxPowerWithEnvDbm,
    groundReflectionCoeff: mpNow.rhoG,
    buildingReflectionCoeff: mpNow.rhoB,
    instantaneousMultipathGainDb,
    instantaneousMultipathLossDb,
    multipathMaxConstructiveDb,
    multipathMaxDeepFadeDb,
    multipathTimeAxisSec,
    multipathRxPowerSeriesDbm,
    multipathStaticSeriesDbm,
    multipathEnvelopeNorm,
    multipathDirectWave,
    multipathGroundWave,
    multipathBuildingWave,
    multipathCombinedWave,
    totalGainDb,
    staticChannelLossDb,
    totalChannelLossDb,
    rxPowerStaticDbm,
    rxPowerDbm,
    rxPowerMinFadeDbm,
    rxPowerMaxPeakDbm,
    largestLossItem,
    lossBreakdown,
    waterfallSteps,
    waterfallStages,
    chainNodes,
    thermalNoiseDbm,
    thermalNoiseMw,
    manmadeNoiseDbmEffective,
    manmadeNoiseMw,
    interferenceInstantaneousDbm,
    interferenceMw,
    combinedNoisePlusInterferenceDbm,
    combinedNoisePlusInterferenceMw,
    snrDb,
    sinrDb,
    bwSweepKhz,
    thermalNoiseVsBwDbm,
    rxNoiseVsBwDbm,
    combinedNoiseVsBwDbm,
    interferenceSweepDbm,
    snrFlatVsIntDb,
    sinrVsIntDb,
    linkMarginDb,
    staticLinkMarginDb,
    requiredPowerDbm,
    excessMarginDb,
    staticExcessMarginDb,
    linkStatus: classifyStatus(rxPowerDbm),
    staticLinkStatus: classifyStatus(rxPowerStaticDbm),
    mappedChainAttenDb,
    mappedChainNoiseRmsV,
  };
}

export interface ParameterChangeExplanation {
  key: keyof ChannelLinkBudgetParams;
  label: string;
  unit: string;
  prevValueFormatted: string;
  newValueFormatted: string;
  physicalEffect: string;
  equationTex: string;
  deltaRxPowerDb: number;
  deltaNoisePlusIntDb: number;
  deltaSnrDb: number;
  deltaSinrDb: number;
  deltaMarginDb: number;
  verdict: 'improved' | 'degraded' | 'neutral';
  summarySentence: string;
}

export const PARAMETER_METADATA: Record<
  keyof ChannelLinkBudgetParams,
  {
    label: string;
    unit: string;
    format: (v: number | boolean) => string;
    equationTex: string;
    physicalEffectUp: string;
    physicalEffectDown: string;
  }
> = {
  txPowerDbm: {
    label: 'Transmit Power (Pt)',
    unit: 'dBm',
    format: (v) => `${Number(v).toFixed(1)} dBm`,
    equationTex: 'P_r = P_t + G_t + G_r - L_{\\text{total}}',
    physicalEffectUp: 'Increasing transmit power injects more RF energy at the transmitter output, shifting every downstream stage upward.',
    physicalEffectDown: 'Decreasing transmit power lowers the RF power entering the feedline, reducing received power and margin dB-for-dB.',
  },
  txGainDbi: {
    label: 'TX Antenna Gain (Gt)',
    unit: 'dBi',
    format: (v) => `${Number(v).toFixed(1)} dBi`,
    equationTex: '\\text{EIRP} = P_t - L_{\\text{tx,cbl}} - L_{\\text{tx,con}} + G_t',
    physicalEffectUp: 'Higher TX antenna directivity concentrates radiated energy toward the receiver, increasing EIRP and received power.',
    physicalEffectDown: 'Lower TX antenna gain spreads radiated energy over a wider angle, reducing EIRP and received power.',
  },
  rxGainDbi: {
    label: 'RX Antenna Gain (Gr)',
    unit: 'dBi',
    format: (v) => `${Number(v).toFixed(1)} dBi`,
    equationTex: 'P_r = P_t + G_t + G_r - L_{\\text{total}}',
    physicalEffectUp: 'Higher RX antenna gain increases effective capture area, collecting more power from the incident wavefront.',
    physicalEffectDown: 'Lower RX antenna gain reduces effective aperture, capturing less power from the arriving wavefront.',
  },
  txCableAttenDbPerM: {
    label: 'TX Cable Attenuation (α_tx)',
    unit: 'dB/m',
    format: (v) => `${Number(v).toFixed(3)} dB/m`,
    equationTex: 'L_{\\text{cable,tx}} = \\alpha_{\\text{tx}}(f) \\cdot L_{\\text{tx}}',
    physicalEffectUp: 'Higher TX cable attenuation dissipates more RF energy as heat inside the coax before reaching the antenna.',
    physicalEffectDown: 'Lower TX cable attenuation reduces feedline resistive and dielectric losses before radiation.',
  },
  rxCableAttenDbPerM: {
    label: 'RX Cable Attenuation (α_rx)',
    unit: 'dB/m',
    format: (v) => `${Number(v).toFixed(3)} dB/m`,
    equationTex: 'L_{\\text{cable,rx}} = \\alpha_{\\text{rx}}(f) \\cdot L_{\\text{rx}}',
    physicalEffectUp: 'Higher RX cable attenuation weakens the already small received signal between antenna and receiver input.',
    physicalEffectDown: 'Lower RX cable attenuation preserves more received antenna signal into the receiver front-end.',
  },
  txCableLengthM: {
    label: 'TX Cable Length (L_tx)',
    unit: 'm',
    format: (v) => `${Number(v).toFixed(1)} m`,
    equationTex: 'L_{\\text{cable,tx}} = \\alpha_{\\text{tx}}(f) \\cdot L_{\\text{tx}}',
    physicalEffectUp: 'Lengthening the TX feedline adds proportionate conductor and dielectric attenuation, lowering radiated EIRP.',
    physicalEffectDown: 'Shortening the TX feedline reduces cable loss and delivers more power to the transmitting antenna.',
  },
  rxCableLengthM: {
    label: 'RX Cable Length (L_rx)',
    unit: 'm',
    format: (v) => `${Number(v).toFixed(1)} m`,
    equationTex: 'L_{\\text{cable,rx}} = \\alpha_{\\text{rx}}(f) \\cdot L_{\\text{rx}}',
    physicalEffectUp: 'Lengthening the RX feedline attenuates the weak received signal before it reaches the receiver LNA.',
    physicalEffectDown: 'Shortening the RX feedline preserves received signal power and directly improves link margin.',
  },
  txConnectorLossDb: {
    label: 'TX Connector Loss',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{total}} = \\dots + L_{\\text{conn,tx}} + L_{\\text{conn,rx}} + L_{\\text{mismatch}}',
    physicalEffectUp: 'Increased TX connector insertion loss converts more transmitter energy into local contact heat and reflection.',
    physicalEffectDown: 'Improved TX connector quality reduces insertion loss at the feedline joints.',
  },
  rxConnectorLossDb: {
    label: 'RX Connector Loss',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{total}} = \\dots + L_{\\text{conn,tx}} + L_{\\text{conn,rx}} + L_{\\text{mismatch}}',
    physicalEffectUp: 'Higher RX connector loss reduces the signal delivered from the coax to the receiver port.',
    physicalEffectDown: 'Lower RX connector loss improves signal transfer into the receiver input.',
  },
  antennaMismatchLossDb: {
    label: 'Antenna Mismatch Loss',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{mismatch}} = -10\\log_{10}(1 - |\\Gamma|^2)',
    physicalEffectUp: 'Impedance mismatch (higher VSWR) reflects power back toward the source instead of radiating it.',
    physicalEffectDown: 'Better impedance matching (lower VSWR) transfers more forward power into the antenna.',
  },
  cableFreqScalingEnabled: {
    label: 'Cable Frequency Scaling',
    unit: '',
    format: (v) => (v ? 'Enabled' : 'Disabled'),
    equationTex: '\\alpha(f) = \\alpha_{100}\\left(0.85\\sqrt{f/100} + 0.15(f/100)\\right)',
    physicalEffectUp: 'Enabled skin-effect and dielectric frequency scaling for coaxial cable attenuation relative to 100 MHz.',
    physicalEffectDown: 'Disabled frequency scaling; cable attenuation uses the raw α value directly.',
  },
  distanceKm: {
    label: 'Link Distance (R)',
    unit: 'km',
    format: (v) => `${Number(v).toFixed(2)} km`,
    equationTex: '\\text{FSPL} = 20\\log_{10}\\!\\left(\\frac{4\\pi R}{\\lambda}\\right)',
    physicalEffectUp: 'Increasing distance spreads wavefront energy over a larger sphere (surface area ∝ R²), increasing free-space path loss.',
    physicalEffectDown: 'Reducing distance shrinks spherical wavefront spreading, lowering free-space path loss.',
  },
  carrierFreqMhz: {
    label: 'Carrier Frequency (fc)',
    unit: 'MHz',
    format: (v) => `${Number(v).toFixed(0)} MHz`,
    equationTex: '\\text{FSPL} = 32.44 + 20\\log_{10}(f_{\\text{MHz}}) + 20\\log_{10}(R_{\\text{km}})',
    physicalEffectUp: 'Higher frequency shrinks wavelength λ = c/f (smaller RX capture area) and raises cable skin/dielectric loss.',
    physicalEffectDown: 'Lower frequency lengthens wavelength λ = c/f, reducing FSPL and coaxial cable attenuation.',
  },
  atmosphericLossDb: {
    label: 'Atmospheric Absorption',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{env}} = L_{\\text{atm}} + L_{\\text{rain}} + L_{\\text{veg}} + L_{\\text{bldg}} + L_{\\text{terrain}}',
    physicalEffectUp: 'Greater atmospheric gas absorption (O₂/H₂O molecular resonance) dissipates more wave energy along the path.',
    physicalEffectDown: 'Lower atmospheric absorption allows more signal energy to reach the receiver.',
  },
  rainLossDb: {
    label: 'Rain Attenuation',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{env}} = L_{\\text{atm}} + L_{\\text{rain}} + L_{\\text{veg}} + L_{\\text{bldg}} + L_{\\text{terrain}}',
    physicalEffectUp: 'Heavier rain scatters and absorbs RF energy via water droplets, attenuating the received signal.',
    physicalEffectDown: 'Lighter rain reduces droplet scattering and absorption along the propagation path.',
  },
  vegetationLossDb: {
    label: 'Vegetation / Foliage Loss',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{env}} = L_{\\text{atm}} + L_{\\text{rain}} + L_{\\text{veg}} + L_{\\text{bldg}} + L_{\\text{terrain}}',
    physicalEffectUp: 'Denser foliage absorbs and scatters radio waves through moisture-laden leaves and branches.',
    physicalEffectDown: 'Reduced foliage obstruction allows cleaner propagation toward the receiver.',
  },
  buildingLossDb: {
    label: 'Building Obstruction Loss',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{env}} = L_{\\text{atm}} + L_{\\text{rain}} + L_{\\text{veg}} + L_{\\text{bldg}} + L_{\\text{terrain}}',
    physicalEffectUp: 'Greater building penetration/diffraction blockage sharply attenuates the direct propagation wavefront.',
    physicalEffectDown: 'Reduced building obstruction restores path clearance and lifts received power.',
  },
  terrainLossDb: {
    label: 'Terrain-Related Loss',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{env}} = L_{\\text{atm}} + L_{\\text{rain}} + L_{\\text{veg}} + L_{\\text{bldg}} + L_{\\text{terrain}}',
    physicalEffectUp: 'Greater terrain ridge diffraction (Fresnel-zone intrusion) increases propagation loss.',
    physicalEffectDown: 'Better Fresnel-zone terrain clearance reduces diffraction loss.',
  },
  multipathSeverity: {
    label: 'Multipath Fading Severity',
    unit: '',
    format: (v) => `${(Number(v) * 100).toFixed(0)}%`,
    equationTex: 'E_{\\text{rx}}(t) = E_0\\!\\left(1 + \\rho_g e^{-j\\phi_g(t)} + \\rho_b e^{-j\\phi_b(t)}\\right)',
    physicalEffectUp: 'Stronger reflected paths create deeper destructive interference nulls and wider signal-strength swings over time.',
    physicalEffectDown: 'Weaker reflected waves reduce destructive cancellation and stabilize received signal amplitude.',
  },
  shadowingLossDb: {
    label: 'Shadowing Loss',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(2)} dB`,
    equationTex: 'L_{\\text{static}} = \\dots + L_{\\text{shadow}}',
    physicalEffectUp: 'Higher large-scale shadowing loss shifts the entire local-mean received power downward behind major obstacles.',
    physicalEffectDown: 'Lower shadowing loss restores the local-mean signal level across the link.',
  },
  channelVariationHz: {
    label: 'Channel Variation Rate',
    unit: 'Hz',
    format: (v) => `${Number(v).toFixed(2)} Hz`,
    equationTex: '\\phi_k(t) = 2\\pi f_{D,k} t',
    physicalEffectUp: 'Faster Doppler phase evolution causes the multipath envelope to fluctuate more rapidly between peaks and fades.',
    physicalEffectDown: 'Slower channel variation reduces the rate of constructive/destructive fading transitions.',
  },
  multipathTimeSec: {
    label: 'Evaluation Time (t)',
    unit: 's',
    format: (v) => `${Number(v).toFixed(2)} s`,
    equationTex: 'P_r(t) = P_{r,\\text{static}} + 20\\log_{10}|E_{\\text{rx}}(t)/E_0|',
    physicalEffectUp: 'Advancing time shifts the relative phases of reflected multipath rays, changing instantaneous constructive/destructive gain.',
    physicalEffectDown: 'Stepping back in time inspects an earlier multipath phase alignment.',
  },
  interferenceEnabled: {
    label: 'External Interference',
    unit: '',
    format: (v) => (v ? 'Enabled' : 'Disabled'),
    equationTex: '(N+I)_{\\text{mW}} = N_{\\text{th,mW}} + N_{\\text{mm,mW}} + I_{\\text{ext,mW}}',
    physicalEffectUp: 'Enabled external co-channel interference, adding unwanted power to the effective noise floor.',
    physicalEffectDown: 'Disabled external interference, removing external transmitter power from (N+I).',
  },
  externalInterferenceDbm: {
    label: 'External Interference Power',
    unit: 'dBm',
    format: (v) => `${Number(v).toFixed(1)} dBm`,
    equationTex: '\\text{SINR} = P_r - 10\\log_{10}\\!\\left(10^{N/10} + 10^{I/10}\\right)',
    physicalEffectUp: 'Stronger external transmitter interference raises the combined (N+I) floor in linear power units and degrades SINR.',
    physicalEffectDown: 'Weaker external interference lowers the combined (N+I) floor and improves SINR.',
  },
  manmadeNoiseEnabled: {
    label: 'Manmade Noise',
    unit: '',
    format: (v) => (v ? 'Enabled' : 'Disabled'),
    equationTex: '(N+I)_{\\text{mW}} = N_{\\text{th,mW}} + N_{\\text{mm,mW}} + I_{\\text{ext,mW}}',
    physicalEffectUp: 'Enabled urban/industrial manmade noise contribution to the receiver noise floor.',
    physicalEffectDown: 'Disabled manmade noise contribution.',
  },
  manmadeNoiseDbm: {
    label: 'Manmade Noise Power',
    unit: 'dBm',
    format: (v) => `${Number(v).toFixed(1)} dBm`,
    equationTex: '(N+I)_{\\text{mW}} = N_{\\text{th,mW}} + N_{\\text{mm,mW}} + I_{\\text{ext,mW}}',
    physicalEffectUp: 'Higher electrical equipment noise raises the effective noise floor and reduces post-detection SINR.',
    physicalEffectDown: 'Lower manmade noise decreases the combined noise-plus-interference floor.',
  },
  interferenceVariationDb: {
    label: 'Interference Variation',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(1)} dB`,
    equationTex: 'I(t) = I_0 + \\Delta I(t)',
    physicalEffectUp: 'Wider interference fluctuation causes larger time-varying drops in SINR when interfering bursts peak.',
    physicalEffectDown: 'Narrower interference variation stabilizes the noise-plus-interference floor.',
  },
  bandwidthKhz: {
    label: 'Receiver Bandwidth (B)',
    unit: 'kHz',
    format: (v) => `${Number(v).toFixed(1)} kHz`,
    equationTex: 'N = -174 + 10\\log_{10}(B_{\\text{Hz}}) + NF',
    physicalEffectUp: 'Widening receiver bandwidth admits more integrated white thermal noise power (kTB), raising N and lowering SNR.',
    physicalEffectDown: 'Narrowing receiver bandwidth rejects out-of-band thermal noise, lowering N and boosting SNR.',
  },
  rxNoiseFigureDb: {
    label: 'Receiver Noise Figure (NF)',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(1)} dB`,
    equationTex: 'N = -174 + 10\\log_{10}(B_{\\text{Hz}}) + NF',
    physicalEffectUp: 'A noisier receiver front-end adds internal thermal noise (higher NF), raising the noise floor dB-for-dB.',
    physicalEffectDown: 'A lower-noise receiver front-end preserves SNR closer to the ideal thermal kTB limit.',
  },
  rxSensitivityDbm: {
    label: 'Receiver Sensitivity (Psens)',
    unit: 'dBm',
    format: (v) => `${Number(v).toFixed(1)} dBm`,
    equationTex: '\\text{Margin} = P_r - P_{\\text{sens}}',
    physicalEffectUp: 'A less sensitive receiver (higher threshold dBm) demands more received power, shrinking link margin.',
    physicalEffectDown: 'A more sensitive receiver (lower threshold dBm) can decode weaker signals, increasing link margin.',
  },
  requiredMarginDb: {
    label: 'Required Link Margin (M)',
    unit: 'dB',
    format: (v) => `${Number(v).toFixed(1)} dB`,
    equationTex: 'P_r \\ge P_{\\text{sens}} + M',
    physicalEffectUp: 'Requiring a larger safety margin raises the minimum acceptable received power threshold.',
    physicalEffectDown: 'Lowering the required safety margin reduces excess-margin headroom needed for link reliability.',
  },
};

export function explainParameterChange(
  key: keyof ChannelLinkBudgetParams,
  prevEval: ChannelLinkBudgetEvaluation,
  nextEval: ChannelLinkBudgetEvaluation,
): ParameterChangeExplanation {
  const meta = PARAMETER_METADATA[key];
  const prevVal = prevEval.params[key];
  const nextVal = nextEval.params[key];

  const isUp =
    typeof prevVal === 'boolean'
      ? Boolean(nextVal) && !prevVal
      : Number(nextVal) >= Number(prevVal);

  const physicalEffect = isUp ? meta.physicalEffectUp : meta.physicalEffectDown;

  const deltaRxPowerDb = nextEval.rxPowerDbm - prevEval.rxPowerDbm;
  const deltaNoisePlusIntDb =
    nextEval.combinedNoisePlusInterferenceDbm - prevEval.combinedNoisePlusInterferenceDbm;
  const deltaSnrDb = nextEval.snrDb - prevEval.snrDb;
  const deltaSinrDb = nextEval.sinrDb - prevEval.sinrDb;
  const deltaMarginDb = nextEval.linkMarginDb - prevEval.linkMarginDb;

  // Determine overall link health direction:
  // If key is requiredMarginDb, check excessMarginDb; otherwise combine SINR and Margin changes.
  const scoreDelta =
    key === 'requiredMarginDb'
      ? nextEval.excessMarginDb - prevEval.excessMarginDb
      : deltaSinrDb + deltaMarginDb;
  const verdict: ParameterChangeExplanation['verdict'] =
    Math.abs(scoreDelta) < 0.005
      ? 'neutral'
      : scoreDelta > 0
      ? 'improved'
      : 'degraded';

  const fmtDelta = (v: number, unit = 'dB') => `${v >= 0 ? '+' : ''}${v.toFixed(2)} ${unit}`;
  const summarySentence = `${meta.label} changed from ${meta.format(prevVal)} to ${meta.format(
    nextVal,
  )}: Pr shifted by ${fmtDelta(deltaRxPowerDb)}, (N+I) by ${fmtDelta(
    deltaNoisePlusIntDb,
  )}, SINR by ${fmtDelta(deltaSinrDb)}, and link margin by ${fmtDelta(deltaMarginDb)}.`;

  return {
    key,
    label: meta.label,
    unit: meta.unit,
    prevValueFormatted: meta.format(prevVal),
    newValueFormatted: meta.format(nextVal),
    physicalEffect,
    equationTex: meta.equationTex,
    deltaRxPowerDb,
    deltaNoisePlusIntDb,
    deltaSnrDb,
    deltaSinrDb,
    deltaMarginDb,
    verdict,
    summarySentence,
  };
}

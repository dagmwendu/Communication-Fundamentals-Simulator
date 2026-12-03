import {
  computeHilbertTransform,
  fillGaussianNoise,
} from './dsp';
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

function makeReceiverStage(
  id: string,
  label: string,
  subtitle: string,
  role: StageChainEntry['role'],
  timeAxisSec: Float32Array,
  samples: Float32Array,
  sampleRateHz: number,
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
  };
}

function demodulateFmAnalyticHz(
  rfSamples: Float32Array,
  sampleRateHz: number,
  centerHz: number,
): Float32Array {
  const n = rfSamples.length;
  const hilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(rfSamples, hilb, wRe, wIm);

  const out = new Float32Array(n);
  const dt = 1 / sampleRateHz;
  let prev = Math.atan2(hilb[0], rfSamples[0]);
  for (let i = 1; i < n; i++) {
    const cur = Math.atan2(hilb[i], rfSamples[i]);
    let d = cur - prev;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    prev = cur;
    out[i] = d / (2 * Math.PI * dt) - centerHz;
  }
  out[0] = out[1] ?? 0;
  return out;
}

function runEnvelopeDetector(
  ifSamples: Float32Array,
  sampleRateHz: number,
  messageCutoffHz: number,
): { envRaw: Float32Array; envClean: Float32Array } {
  const n = ifSamples.length;
  const dt = 1 / sampleRateHz;
  const rect = new Float32Array(n);
  for (let i = 0; i < n; i++) rect[i] = ifSamples[i] > 0 ? ifSamples[i] : 0;

  const rcSec = Math.max(1e-4, 0.35 / Math.max(80, messageCutoffHz));
  const decay = Math.exp(-dt / rcSec);
  const envRaw = new Float32Array(n);
  let vc = 0;
  for (let i = 0; i < n; i++) {
    vc = rect[i] >= vc ? rect[i] : vc * decay;
    envRaw[i] = vc;
  }

  // Strip DC over interior window and apply baseband LPF
  const s0 = Math.floor(n * 0.12);
  const s1 = Math.floor(n * 0.92);
  let mean = 0;
  for (let i = s0; i < s1; i++) mean += envRaw[i];
  mean /= Math.max(1, s1 - s0);
  const ac = new Float32Array(n);
  for (let i = 0; i < n; i++) ac[i] = envRaw[i] - mean;

  const envClean = applyFrequencyDomainFilter(ac, sampleRateHz, (f) => {
    const r = Math.abs(f) / Math.max(150, messageCutoffHz);
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 6)), im: 0 };
  });

  return { envRaw, envClean };
}

function computeSnrFromCleanRef(
  refClean: Float32Array,
  testSig: Float32Array,
  trimStartFrac = 0.15,
  trimEndFrac = 0.88,
): number {
  const n = Math.min(refClean.length, testSig.length);
  const i0 = Math.floor(n * trimStartFrac);
  const i1 = Math.floor(n * trimEndFrac);
  let dot = 0;
  let refSq = 0;
  let testSq = 0;
  for (let i = i0; i < i1; i++) {
    dot += refClean[i] * testSig[i];
    refSq += refClean[i] * refClean[i];
    testSq += testSig[i] * testSig[i];
  }
  const scale = refSq > 1e-12 ? dot / refSq : 1;
  let errSq = 0;
  let scaledRefSq = 0;
  for (let i = i0; i < i1; i++) {
    const s = scale * refClean[i];
    const d = testSig[i] - s;
    errSq += d * d;
    scaledRefSq += s * s;
  }
  if (errSq < 1e-10) return 55;
  return Math.max(-10, Math.min(55, 10 * Math.log10(Math.max(1e-9, scaledRefSq / errSq))));
}

// ============================================================================
// 1. SUPERHETERODYNE RECEIVER
// ============================================================================

export type LoInjectionSide = 'high-side' | 'low-side';

export interface BandStationSpec {
  freqHz: number;
  label: string;
  toneHz: number;
  ampV: number;
  isWanted: boolean;
  isImage: boolean;
}

export interface SuperhetResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  stations: BandStationSpec[];
  wantedCarrierHz: number;
  ifFreqHz: number;
  loFreqHz: number;
  imageFreqHz: number;
  rfFilterBandwidthHz: number;
  ifBandwidthHz: number;
  rfFilterCurveFreqHz: Float32Array;
  rfFilterCurveMag: Float32Array;
  ifFilterCurveMag: Float32Array;
  imageRejectionDb: number;
  measuredImageLeakageRatio: number;
  formulaImageRejectionDb: number;
  messageSamples: Float32Array;
  recoveredSamples: Float32Array;
  outputSnrDb: number;
  ifSnrDb: number;
  agcTimeMs: number[];
  agcRfEnvelopeV: number[];
  agcIfWithGainV: number[];
  agcIfNoGainV: number[];
  agcGainDb: number[];
}

export function evaluateSuperheterodyneChain(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  tunedCarrierHz: number;
  injectionSide: LoInjectionSide;
  rfSelectivity: number; // 0.1 (very wide) .. 1.0 (sharp)
  ifBandwidthHz: number; // 400 .. 3800 Hz
  agcEnabled: boolean;
  noiseRmsV: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): SuperhetResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    tunedCarrierHz,
    injectionSide,
    rfSelectivity,
    ifBandwidthHz,
    agcEnabled,
    noiseRmsV,
    seed = 901,
    customAudioSamples = null,
  } = options;

  const n = 4096;
  const sampleRateHz = 65536; // df = 16 Hz, Nyquist = 32768 Hz
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const ifFreqHz = 4000;
  const loFreqHz =
    injectionSide === 'high-side'
      ? tunedCarrierHz + ifFreqHz
      : Math.max(1000, tunedCarrierHz - ifFreqHz);
  const imageFreqHz =
    injectionSide === 'high-side'
      ? tunedCarrierHz + 2 * ifFreqHz
      : Math.max(500, tunedCarrierHz - 2 * ifFreqHz);

  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
  });

  // Normalize message into bounded AM modulation index (mu = 0.65)
  let meanM = 0;
  let peakM = 1e-6;
  for (let i = 0; i < n; i++) meanM += rawMsg[i];
  meanM /= n;
  const msgClean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    msgClean[i] = rawMsg[i] - meanM;
    const a = Math.abs(msgClean[i]);
    if (a > peakM) peakM = a;
  }

  const wantedAmp = 1.0;
  const mu = 0.65;

  // Build RF band stations: fixed neighboring stations + dynamic image station if needed
  const baseNeighbors = [
    { freqHz: 6000, label: 'Stn 6.0k', toneHz: 320, ampV: 0.85 },
    { freqHz: 11500, label: 'Stn 11.5k', toneHz: 256, ampV: 0.9 },
    { freqHz: 14000, label: 'Stn 14.0k', toneHz: 384, ampV: 0.85 },
    { freqHz: 17000, label: 'Stn 17.0k', toneHz: 464, ampV: 0.95 },
  ];

  const stations: BandStationSpec[] = [
    {
      freqHz: tunedCarrierHz,
      label: `Wanted ${(tunedCarrierHz / 1000).toFixed(1)}k`,
      toneHz: messageFreqHz,
      ampV: wantedAmp,
      isWanted: true,
      isImage: false,
    },
  ];

  let hasImageStation = false;
  for (const nb of baseNeighbors) {
    if (Math.abs(nb.freqHz - tunedCarrierHz) < 600) continue;
    const isImg = Math.abs(nb.freqHz - imageFreqHz) < 350;
    if (isImg) hasImageStation = true;
    stations.push({
      freqHz: nb.freqHz,
      label: isImg ? `Image ${(nb.freqHz / 1000).toFixed(1)}k` : nb.label,
      toneHz: nb.toneHz,
      ampV: nb.ampV,
      isWanted: false,
      isImage: isImg,
    });
  }

  if (!hasImageStation && imageFreqHz >= 1500 && imageFreqHz <= 27000) {
    stations.push({
      freqHz: imageFreqHz,
      label: `Image ${(imageFreqHz / 1000).toFixed(1)}k`,
      toneHz: 496,
      ampV: 0.95,
      isWanted: false,
      isImage: true,
    });
  }

  // Synthesize multi-station RF antenna signal + channel noise
  const antennaCleanWantedOnly = new Float32Array(n);
  const antennaRf = new Float32Array(n);
  const imageOnlyRf = new Float32Array(n);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const mNorm = msgClean[i] / peakM;
    const wantedVal = wantedAmp * (1 + mu * mNorm) * Math.cos(2 * Math.PI * tunedCarrierHz * t);
    antennaCleanWantedOnly[i] = wantedVal;

    let sum = wantedVal + noiseVec[i];
    let imgSum = 0;
    for (const st of stations) {
      if (st.isWanted) continue;
      const stVal =
        st.ampV *
        (1 + 0.55 * Math.cos(2 * Math.PI * st.toneHz * t)) *
        Math.cos(2 * Math.PI * st.freqHz * t);
      sum += stVal;
      if (st.isImage) imgSum += stVal;
    }
    antennaRf[i] = sum;
    imageOnlyRf[i] = imgSum;
  }

  // Stage 2: Tunable RF Preselector centered at tunedCarrierHz
  // rfSelectivity in [0.1..1.0]: 0.1 -> wide (~16000 Hz half-width, image leaks through!), 1.0 -> sharp (~2200 Hz)
  const rfHalfBwHz = 16500 - Math.max(0.05, Math.min(1.0, rfSelectivity)) * 14300;
  const rfFilterBandwidthHz = 2 * rfHalfBwHz;
  const rfFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - tunedCarrierHz) / Math.max(500, rfHalfBwHz);
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 4)), im: 0 };
  };

  const rfFiltered = applyFrequencyDomainFilter(antennaRf, sampleRateHz, rfFilterFn);
  const rfFilteredWantedOnly = applyFrequencyDomainFilter(antennaCleanWantedOnly, sampleRateHz, rfFilterFn);
  const rfFilteredImageOnly = applyFrequencyDomainFilter(imageOnlyRf, sampleRateHz, rfFilterFn);
  const rfFilteredNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, rfFilterFn);

  // Formula & measured image rejection
  const dImg = Math.abs(imageFreqHz - tunedCarrierHz) / Math.max(500, rfHalfBwHz);
  const formulaImgGain = 1 / Math.sqrt(1 + Math.pow(dImg, 4));
  const formulaImageRejectionDb = -20 * Math.log10(Math.max(1e-5, formulaImgGain));
  const imgInPow = computeSamplePowerW(imageOnlyRf);
  const imgOutPow = computeSamplePowerW(rfFilteredImageOnly);
  const imageRejectionDb =
    imgInPow > 1e-9 ? Math.max(0, 10 * Math.log10(imgInPow / Math.max(1e-12, imgOutPow))) : formulaImageRejectionDb;

  // Stage 3: Mixer with Local Oscillator f_LO
  const mixerOut = new Float32Array(n);
  const mixerWantedOnly = new Float32Array(n);
  const mixerImageOnly = new Float32Array(n);
  const mixerNoiseOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = 2 * Math.cos(2 * Math.PI * loFreqHz * timeAxisSec[i]);
    mixerOut[i] = rfFiltered[i] * lo;
    mixerWantedOnly[i] = rfFilteredWantedOnly[i] * lo;
    mixerImageOnly[i] = rfFilteredImageOnly[i] * lo;
    mixerNoiseOnly[i] = rfFilteredNoiseOnly[i] * lo;
  }

  // Stage 4: Sharp fixed-center IF filter at ifFreqHz = 4000 Hz
  const ifHalfBwHz = Math.max(200, ifBandwidthHz * 0.5);
  const ifFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - ifFreqHz) / ifHalfBwHz;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 6)), im: 0 };
  };
  let ifOut = applyFrequencyDomainFilter(mixerOut, sampleRateHz, ifFilterFn);
  const ifWantedOnly = applyFrequencyDomainFilter(mixerWantedOnly, sampleRateHz, ifFilterFn);
  const ifImageOnly = applyFrequencyDomainFilter(mixerImageOnly, sampleRateHz, ifFilterFn);
  const ifNoiseOnly = applyFrequencyDomainFilter(mixerNoiseOnly, sampleRateHz, ifFilterFn);

  // Apply AGC gain normalization in IF stage if enabled
  const ifRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(ifOut)));
  const targetIfRms = 0.72;
  if (agcEnabled) {
    const agcScale = targetIfRms / ifRms;
    const scaled = new Float32Array(n);
    for (let i = 0; i < n; i++) scaled[i] = ifOut[i] * agcScale;
    ifOut = scaled;
  }

  // Filter response overlay curves (for RF spectrum plot)
  const specProbe = computeStageSpectrum(antennaRf, sampleRateHz);
  const rfFilterCurveFreqHz = specProbe.freqHz;
  const rfFilterCurveMag = new Float32Array(rfFilterCurveFreqHz.length);
  const ifFilterCurveMag = new Float32Array(rfFilterCurveFreqHz.length);
  for (let i = 0; i < rfFilterCurveFreqHz.length; i++) {
    const f = rfFilterCurveFreqHz[i];
    rfFilterCurveMag[i] = rfFilterFn(f).re;
    ifFilterCurveMag[i] = ifFilterFn(f).re;
  }

  // Stage 5 & 6: Envelope Detector + Audio Output
  const msgCut = Math.max(messageFreqHz * 2.2, msgBwHz * 1.4, ifBandwidthHz * 0.55);
  const { envRaw, envClean } = runEnvelopeDetector(ifOut, sampleRateHz, msgCut);
  const { envClean: cleanRefEnv } = runEnvelopeDetector(ifWantedOnly, sampleRateHz, Math.max(messageFreqHz * 2.2, msgBwHz * 1.4));

  // Normalize recovered audio scale cleanly to match messageAmpV RMS
  const refRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(msgClean.slice(400, 3600))));
  const recRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(envClean.slice(400, 3600))));
  const recoveredSamples = new Float32Array(n);
  const gainMatch = refRms / recRms;
  for (let i = 0; i < n; i++) recoveredSamples[i] = envClean[i] * gainMatch;

  // Compute IF SNR (wanted signal vs leaked image + adjacent interference + noise in IF)
  const ifWantedPow = computeSamplePowerW(ifWantedOnly);
  const ifImpairPow = Math.max(
    1e-9,
    computeSamplePowerW(ifImageOnly) + computeSamplePowerW(ifNoiseOnly),
  );
  const ifSnrDb = Math.max(-10, Math.min(55, 10 * Math.log10(Math.max(1e-9, ifWantedPow / ifImpairPow))));
  const outputSnrDb = computeSnrFromCleanRef(cleanRefEnv, envClean);
  const measuredImageLeakageRatio = Math.sqrt(
    Math.max(0, computeSamplePowerW(ifImageOnly) / Math.max(1e-9, ifWantedPow)),
  );

  // AGC dynamic step-response data (0..50 ms: strong signal -> deep fade -> burst)
  const agcTimeMs: number[] = [];
  const agcRfEnvelopeV: number[] = [];
  const agcIfWithGainV: number[] = [];
  const agcIfNoGainV: number[] = [];
  const agcGainDb: number[] = [];
  let gCur = 1.0;
  const targetEnv = 1.0;
  for (let k = 0; k <= 80; k++) {
    const tMs = (k / 80) * 50;
    let rfLevel = 1.0;
    if (tMs >= 10 && tMs < 26) rfLevel = 0.25; // -12 dB deep fade
    else if (tMs >= 26 && tMs < 40) rfLevel = 2.1; // +6.4 dB strong station burst
    else if (tMs >= 40) rfLevel = 0.9;

    const rawOut = rfLevel;
    const det = rfLevel * gCur;
    const alpha = det > targetEnv ? 0.38 : 0.22; // fast attack, moderate decay
    const desiredG = targetEnv / Math.max(0.08, rfLevel);
    gCur = gCur + alpha * (desiredG - gCur);

    agcTimeMs.push(Number(tMs.toFixed(2)));
    agcRfEnvelopeV.push(Number(rfLevel.toFixed(3)));
    agcIfNoGainV.push(Number(rawOut.toFixed(3)));
    agcIfWithGainV.push(Number((rfLevel * gCur).toFixed(3)));
    agcGainDb.push(Number((20 * Math.log10(Math.max(1e-3, gCur))).toFixed(2)));
  }

  const stages: StageChainEntry[] = [
    makeReceiverStage(
      'sh-ant',
      '1. Antenna Band',
      `${stations.length} stations + noise`,
      'carrier',
      timeAxisSec,
      antennaRf,
      sampleRateHz,
    ),
    makeReceiverStage(
      'sh-rf',
      '2. RF Preselector',
      `Tuned ${(tunedCarrierHz / 1000).toFixed(1)}k (BW ${(rfFilterBandwidthHz / 1000).toFixed(1)}k)`,
      'modulated',
      timeAxisSec,
      rfFiltered,
      sampleRateHz,
    ),
    makeReceiverStage(
      'sh-mix',
      '3. Mixer + LO',
      `fLO ${(loFreqHz / 1000).toFixed(1)}k (${injectionSide === 'high-side' ? 'high' : 'low'})`,
      'carrier',
      timeAxisSec,
      mixerOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'sh-if',
      '4. IF Filter',
      `fIF 4.0k, BW ${ifBandwidthHz} Hz`,
      'modulated',
      timeAxisSec,
      ifOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'sh-det',
      '5. Detector',
      'Envelope rectifier + RC',
      'carrier',
      timeAxisSec,
      envRaw,
      sampleRateHz,
    ),
    makeReceiverStage(
      'sh-aud',
      '6. Audio Output',
      `SNR ${outputSnrDb.toFixed(1)} dB`,
      'recovered',
      timeAxisSec,
      recoveredSamples,
      sampleRateHz,
    ),
  ];

  return {
    sampleRateHz,
    timeAxisSec,
    stages,
    stations,
    wantedCarrierHz: tunedCarrierHz,
    ifFreqHz,
    loFreqHz,
    imageFreqHz,
    rfFilterBandwidthHz,
    ifBandwidthHz,
    rfFilterCurveFreqHz,
    rfFilterCurveMag,
    ifFilterCurveMag,
    imageRejectionDb,
    measuredImageLeakageRatio,
    formulaImageRejectionDb,
    messageSamples: msgClean,
    recoveredSamples,
    outputSnrDb,
    ifSnrDb,
    agcTimeMs,
    agcRfEnvelopeV,
    agcIfWithGainV,
    agcIfNoGainV,
    agcGainDb,
  };
}

// ============================================================================
// 2. AM BROADCAST RECEIVER
// ============================================================================

export interface AmReceiverResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  dialFreqKhz: number;
  broadcastIfKhz: number;
  broadcastLoKhz: number;
  broadcastImageKhz: number;
  simCarrierHz: number;
  simIfHz: number;
  simLoHz: number;
  simImageHz: number;
  ifBandwidthHz: number;
  ifEnvelopePeakV: number;
  ifEnvelopeRmsV: number;
  agcGainLinear: number;
  agcGainDb: number;
  agcCurveInDb: number[];
  agcCurveWithDb: number[];
  agcCurveWithoutDb: number[];
  messageSamples: Float32Array;
  recoveredSamples: Float32Array;
  ifSnrDb: number;
  outputSnrDb: number;
}

export function evaluateAmReceiverChain(options: {
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  dialFreqKhz: number; // 540..1620 kHz MW dial
  modIndex: number; // 0.2..1.0
  rfInputLevelDb: number; // -20..+12 dB (fading/distance)
  agcEnabled: boolean;
  interferenceLevel: number; // 0..0.9 adjacent station interference
  noiseRmsV: number;
  ifBandwidthHz: number; // 600..3400 Hz sim (~6..34 kHz scaled)
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): AmReceiverResult {
  const {
    sourceKind,
    messageFreqHz,
    messageAmpV,
    dialFreqKhz,
    modIndex,
    rfInputLevelDb,
    agcEnabled,
    interferenceLevel,
    noiseRmsV,
    ifBandwidthHz,
    seed = 902,
    customAudioSamples = null,
  } = options;

  const n = 4096;
  const sampleRateHz = 65536;
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  // Broadcast MW dial equivalents (f_IF = 455 kHz) + 1:100 simulation RF plan
  const broadcastIfKhz = 455;
  const broadcastLoKhz = dialFreqKhz + broadcastIfKhz;
  const broadcastImageKhz = dialFreqKhz + 2 * broadcastIfKhz;

  const simCarrierHz = dialFreqKhz * 10; // 5400..16200 Hz
  const simIfHz = 4000;
  const simLoHz = simCarrierHz + simIfHz; // 9400..20200 Hz
  const simImageHz = simCarrierHz + 2 * simIfHz; // 13400..24200 Hz

  const { samples: rawMsg, bandwidthHz: msgBwHz } = buildSourceSamples({
    sourceKind,
    sampleCount: n,
    sampleRateHz,
    messageFreqHz,
    messageAmpV,
    customAudioSamples,
  });

  let meanM = 0;
  let peakM = 1e-6;
  for (let i = 0; i < n; i++) meanM += rawMsg[i];
  meanM /= n;
  const msgClean = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    msgClean[i] = rawMsg[i] - meanM;
    const a = Math.abs(msgClean[i]);
    if (a > peakM) peakM = a;
  }

  const inputGain = Math.pow(10, rfInputLevelDb / 20);
  const adjCarrierHz = simCarrierHz + 1250; // adjacent MW channel 125 kHz equivalent offset

  const wantedRf = new Float32Array(n);
  const interfRf = new Float32Array(n);
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);

  const antennaRf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const mNorm = msgClean[i] / peakM;
    const wVal = inputGain * (1 + modIndex * mNorm) * Math.cos(2 * Math.PI * simCarrierHz * t);
    const iVal =
      interferenceLevel *
      (1 + 0.55 * Math.cos(2 * Math.PI * 336 * t)) *
      Math.cos(2 * Math.PI * adjCarrierHz * t);
    const imgVal =
      0.75 *
      (1 + 0.5 * Math.cos(2 * Math.PI * 480 * t)) *
      Math.cos(2 * Math.PI * simImageHz * t);
    wantedRf[i] = wVal;
    interfRf[i] = iVal;
    antennaRf[i] = wVal + iVal + imgVal + noiseVec[i];
  }

  // Stage 2: RF Tuned Preselector (Q~12 equivalent, rejects image)
  const rfHalfBw = Math.max(2200, simCarrierHz * 0.22);
  const rfFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simCarrierHz) / rfHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 4)), im: 0 };
  };
  const rfOut = applyFrequencyDomainFilter(antennaRf, sampleRateHz, rfFilterFn);
  const rfWanted = applyFrequencyDomainFilter(wantedRf, sampleRateHz, rfFilterFn);
  const rfInterf = applyFrequencyDomainFilter(interfRf, sampleRateHz, rfFilterFn);
  const rfNoise = applyFrequencyDomainFilter(noiseVec, sampleRateHz, rfFilterFn);

  // Stage 3: Mixer + LO
  const mixerOut = new Float32Array(n);
  const mixerWanted = new Float32Array(n);
  const mixerInterf = new Float32Array(n);
  const mixerNoise = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = 2 * Math.cos(2 * Math.PI * simLoHz * timeAxisSec[i]);
    mixerOut[i] = rfOut[i] * lo;
    mixerWanted[i] = rfWanted[i] * lo;
    mixerInterf[i] = rfInterf[i] * lo;
    mixerNoise[i] = rfNoise[i] * lo;
  }

  // Stage 4: IF Amplifier + Sharp Filter + AGC
  const ifHalfBw = Math.max(250, ifBandwidthHz * 0.5);
  const ifFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simIfHz) / ifHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 6)), im: 0 };
  };
  const ifRaw = applyFrequencyDomainFilter(mixerOut, sampleRateHz, ifFilterFn);
  const ifWantedRaw = applyFrequencyDomainFilter(mixerWanted, sampleRateHz, ifFilterFn);
  const ifInterfRaw = applyFrequencyDomainFilter(mixerInterf, sampleRateHz, ifFilterFn);
  const ifNoiseRaw = applyFrequencyDomainFilter(mixerNoise, sampleRateHz, ifFilterFn);

  // AGC compresses dynamic input variations toward 0.75 V IF RMS
  const rawIfRms = Math.sqrt(Math.max(1e-8, computeSamplePowerW(ifRaw)));
  const targetIfRms = 0.75;
  const agcGainLinear = agcEnabled
    ? Math.min(12, Math.max(0.15, targetIfRms / rawIfRms))
    : 1.0;
  const agcGainDb = 20 * Math.log10(agcGainLinear);

  const ifAgcOut = new Float32Array(n);
  let ifEnvelopePeakV = 0;
  for (let i = 0; i < n; i++) {
    const v = ifRaw[i] * agcGainLinear;
    ifAgcOut[i] = v;
    const av = Math.abs(v);
    if (av > ifEnvelopePeakV) ifEnvelopePeakV = av;
  }
  const ifEnvelopeRmsV = Math.sqrt(Math.max(0, computeSamplePowerW(ifAgcOut)));

  // Stage 5: Envelope Detector
  const audioCutoff = Math.max(messageFreqHz * 2.2, msgBwHz * 1.4, ifBandwidthHz * 0.6);
  const { envRaw, envClean } = runEnvelopeDetector(ifAgcOut, sampleRateHz, audioCutoff);
  const { envClean: cleanRefEnv } = runEnvelopeDetector(
    ifWantedRaw,
    sampleRateHz,
    Math.max(messageFreqHz * 2.2, msgBwHz * 1.4),
  );

  // Stage 6: Loudspeaker Audio Amplifier
  // Without AGC, output volume swings directly with RF input level; with AGC, volume stays regulated around messageAmpV!
  const cleanRefRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(cleanRefEnv.slice(400, 3600))));
  const msgRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(msgClean.slice(400, 3600))));
  const speakerScale = (msgRms / cleanRefRms) * (agcEnabled ? 1.0 : inputGain);
  const recoveredSamples = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    // Soft speaker saturation only if un-AGCd level clips badly
    const val = envClean[i] * speakerScale;
    recoveredSamples[i] = Math.abs(val) > 2.2 ? Math.tanh(val / 2.2) * 2.2 : val;
  }

  const ifWantedPow = computeSamplePowerW(ifWantedRaw);
  const ifDistPow = Math.max(
    1e-9,
    computeSamplePowerW(ifInterfRaw) + computeSamplePowerW(ifNoiseRaw),
  );
  const ifSnrDb = Math.max(-10, Math.min(55, 10 * Math.log10(Math.max(1e-9, ifWantedPow / ifDistPow))));
  const outputSnrDb = computeSnrFromCleanRef(cleanRefEnv, envClean);

  // AGC compression transfer curve (Input RF dB -> Output Audio dB)
  const agcCurveInDb: number[] = [];
  const agcCurveWithDb: number[] = [];
  const agcCurveWithoutDb: number[] = [];
  for (let inDb = -24; inDb <= 16; inDb += 2) {
    agcCurveInDb.push(inDb);
    agcCurveWithoutDb.push(inDb);
    // Realistic AGC knee around -16 dB: compresses 40 dB input swing into ~3 dB output swing
    const agcOut =
      inDb < -16
        ? inDb + 16 * 0.78
        : 0.08 * (inDb + 16) - 0.5;
    agcCurveWithDb.push(Number(agcOut.toFixed(2)));
  }

  const stages: StageChainEntry[] = [
    makeReceiverStage(
      'amrx-ant',
      '1. Antenna',
      `${dialFreqKhz} kHz + adj + noise`,
      'carrier',
      timeAxisSec,
      antennaRf,
      sampleRateHz,
    ),
    makeReceiverStage(
      'amrx-rf',
      '2. RF Stage',
      `Tuned ${dialFreqKhz} kHz`,
      'modulated',
      timeAxisSec,
      rfOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'amrx-mix',
      '3. Mixer + LO',
      `fLO ${broadcastLoKhz} kHz`,
      'carrier',
      timeAxisSec,
      mixerOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'amrx-if',
      '4. IF Amp + AGC',
      agcEnabled ? `AGC ${agcGainDb >= 0 ? '+' : ''}${agcGainDb.toFixed(1)} dB` : 'AGC OFF (0 dB)',
      'modulated',
      timeAxisSec,
      ifAgcOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'amrx-det',
      '5. Env. Detector',
      `μ = ${modIndex.toFixed(2)}`,
      'carrier',
      timeAxisSec,
      envRaw,
      sampleRateHz,
    ),
    makeReceiverStage(
      'amrx-spk',
      '6. Loudspeaker',
      `SNR ${outputSnrDb.toFixed(1)} dB`,
      'recovered',
      timeAxisSec,
      recoveredSamples,
      sampleRateHz,
    ),
  ];

  return {
    sampleRateHz,
    timeAxisSec,
    stages,
    dialFreqKhz,
    broadcastIfKhz,
    broadcastLoKhz,
    broadcastImageKhz,
    simCarrierHz,
    simIfHz,
    simLoHz,
    simImageHz,
    ifBandwidthHz,
    ifEnvelopePeakV,
    ifEnvelopeRmsV,
    agcGainLinear,
    agcGainDb,
    agcCurveInDb,
    agcCurveWithDb,
    agcCurveWithoutDb,
    messageSamples: msgClean,
    recoveredSamples,
    ifSnrDb,
    outputSnrDb,
  };
}

// ============================================================================
// 3. FM BROADCAST RECEIVER AND STEREO
// ============================================================================

export type StereoProgramPreset = 'stereo-tones' | 'left-only' | 'right-only' | 'out-of-phase' | 'audio-chord';

export interface FmStereoResult {
  sampleRateHz: number;
  timeAxisSec: Float32Array;
  stages: StageChainEntry[];
  dialFreqMhz: number;
  broadcastIfMhz: number;
  broadcastLoMhz: number;
  broadcastImageMhz: number;
  simCarrierHz: number;
  simIfHz: number;
  simLoHz: number;
  simImageHz: number;
  ifBandwidthHz: number;
  mpxFreqHz: Float32Array;
  mpxMagV: Float32Array;
  leftTrue: Float32Array;
  rightTrue: Float32Array;
  leftRecovered: Float32Array;
  rightRecovered: Float32Array;
  monoRecovered: Float32Array;
  lPlusR: Float32Array;
  lMinusRRecovered: Float32Array;
  channelSeparationDb: number;
  formulaSeparationDb: number;
  monoOutputSnrDb: number;
  stereoOutputSnrDb: number;
  stereoNoisePenaltyDb: number;
  activeOutputSnrDb: number;
  ifCnrDb: number;
  noiseCurveRmsV: number[];
  monoSnrCurveDb: number[];
  stereoSnrCurveDb: number[];
  phaseErrGridDeg: number[];
  separationCurveDb: number[];
}

export function evaluateFmStereoReceiverChain(options: {
  stereoPreset: StereoProgramPreset;
  leftFreqHz: number;
  rightFreqHz: number;
  leftAmpV: number;
  rightAmpV: number;
  dialFreqMhz: number; // 88.1 .. 107.9 MHz
  ifBandwidthHz: number; // 90000 .. 180000 Hz sim
  stereoEnabled: boolean;
  deemphasisUs: 0 | 50 | 75;
  pilotPhaseErrorDeg: number; // -60 .. +60 deg
  noiseRmsV: number;
  seed?: number;
  customAudioSamples?: Float32Array | null;
}): FmStereoResult {
  const {
    stereoPreset,
    leftFreqHz,
    rightFreqHz,
    leftAmpV,
    rightAmpV,
    dialFreqMhz,
    ifBandwidthHz,
    stereoEnabled,
    deemphasisUs,
    pilotPhaseErrorDeg,
    noiseRmsV,
    seed = 903,
    customAudioSamples = null,
  } = options;

  // Exact bin alignment: df = 237.5 Hz -> 19,000 Hz = bin 80, 38,000 Hz = bin 160, Nyquist = 486,400 Hz
  const n = 4096;
  const sampleRateHz = 972800;
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const broadcastIfMhz = 10.7;
  const broadcastLoMhz = dialFreqMhz + broadcastIfMhz;
  const broadcastImageMhz = dialFreqMhz + 2 * broadcastIfMhz;

  // Simulation RF plan cleanly below Nyquist (486,400 Hz) EVEN for sum product (f_c + f_LO + BW < 486 kHz):
  // f_IF = 85,500 Hz, f_c = 148,000 + (dial - 88.1)*1000 (~148..168 kHz), f_LO = f_c + f_IF (~233..253 kHz)
  const simIfHz = 85500;
  const simCarrierHz = Math.round((148000 + (dialFreqMhz - 88.1) * 1000) / 237.5) * 237.5;
  const simLoHz = simCarrierHz + simIfHz;
  const simImageHz = simCarrierHz + 2 * simIfHz;

  // Synthesize L(t) and R(t) audio programs
  const leftTrue = new Float32Array(n);
  const rightTrue = new Float32Array(n);

  if (stereoPreset === 'audio-chord' && customAudioSamples && customAudioSamples.length > 0) {
    const built = buildSourceSamples({
      sourceKind: 'audio-file',
      sampleCount: n,
      sampleRateHz,
      messageFreqHz: leftFreqHz,
      messageAmpV: leftAmpV,
      customAudioSamples,
    });
    for (let i = 0; i < n; i++) {
      leftTrue[i] = built.samples[i];
      rightTrue[i] = 0.6 * built.samples[i] + 0.35 * rightAmpV * Math.cos(2 * Math.PI * rightFreqHz * timeAxisSec[i]);
    }
  } else {
    for (let i = 0; i < n; i++) {
      const t = timeAxisSec[i];
      if (stereoPreset === 'left-only') {
        leftTrue[i] = leftAmpV * Math.cos(2 * Math.PI * leftFreqHz * t);
        rightTrue[i] = 0;
      } else if (stereoPreset === 'right-only') {
        leftTrue[i] = 0;
        rightTrue[i] = rightAmpV * Math.cos(2 * Math.PI * rightFreqHz * t);
      } else if (stereoPreset === 'out-of-phase') {
        leftTrue[i] = leftAmpV * Math.cos(2 * Math.PI * leftFreqHz * t);
        rightTrue[i] = -leftAmpV * Math.cos(2 * Math.PI * leftFreqHz * t);
      } else if (stereoPreset === 'audio-chord') {
        leftTrue[i] =
          leftAmpV *
          (0.65 * Math.cos(2 * Math.PI * leftFreqHz * t) +
            0.35 * Math.cos(2 * Math.PI * (leftFreqHz * 1.5) * t));
        rightTrue[i] =
          rightAmpV *
          (0.65 * Math.cos(2 * Math.PI * rightFreqHz * t) +
            0.35 * Math.cos(2 * Math.PI * (rightFreqHz * 2.0) * t));
      } else {
        leftTrue[i] = leftAmpV * Math.cos(2 * Math.PI * leftFreqHz * t);
        rightTrue[i] = rightAmpV * Math.cos(2 * Math.PI * rightFreqHz * t);
      }
    }
  }

  // Transmitter pre-emphasis on L & R (boosts high frequencies above 1/(2πτ))
  const fDeHz = deemphasisUs > 0 ? 1e6 / (2 * Math.PI * deemphasisUs) : 1e9;
  const applyPreEmph = (sig: Float32Array) =>
    deemphasisUs === 0
      ? sig
      : applyFrequencyDomainFilter(sig, sampleRateHz, (f) => {
          const r = f / fDeHz;
          const cap = Math.abs(f) <= 15500 ? 1 : 15500 / Math.max(15500, Math.abs(f));
          return { re: cap, im: r * cap };
        });

  const leftPre = applyPreEmph(leftTrue);
  const rightPre = applyPreEmph(rightTrue);

  // Build FM Stereo MPX signal:
  // x_MPX(t) = 0.8*(L+R)/2 + 0.16*cos(2π·19k·t) + 0.8*(L-R)/2 * cos(2π·38k·t)
  const pilotHz = 19000;
  const subCarrierHz = 38000;
  const mpxTx = new Float32Array(n);
  let mpxPeak = 1e-6;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const sumLr = 0.5 * (leftPre[i] + rightPre[i]);
    const diffLr = 0.5 * (leftPre[i] - rightPre[i]);
    const val =
      0.8 * sumLr +
      0.16 * Math.cos(2 * Math.PI * pilotHz * t) +
      0.8 * diffLr * Math.cos(2 * Math.PI * subCarrierHz * t);
    mpxTx[i] = val;
    const a = Math.abs(val);
    if (a > mpxPeak) mpxPeak = a;
  }

  // FM modulation onto simCarrierHz (Δf = 20 kHz scaled inside Nyquist band)
  const carrierAmpV = 1.5;
  const peakDevHz = 20000;
  const fmWanted = new Float32Array(n);
  let intNorm = 0;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    if (i > 0) {
      intNorm += 0.5 * ((mpxTx[i] + mpxTx[i - 1]) / mpxPeak) * dt;
    }
    fmWanted[i] = carrierAmpV * Math.cos(2 * Math.PI * simCarrierHz * t + 2 * Math.PI * peakDevHz * intNorm);
  }

  // Add distant image FM interferer + channel Gaussian noise
  const noiseVec = new Float32Array(n);
  fillGaussianNoise(noiseVec, noiseRmsV, seed, 0);
  const rfAnt = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const imgSig = 0.45 * Math.cos(2 * Math.PI * simImageHz * t + 1.5 * Math.sin(2 * Math.PI * 1520 * t));
    rfAnt[i] = fmWanted[i] + imgSig + noiseVec[i];
  }

  // Stage 1: RF Front-End Preselector (passes full ~150 kHz stereo Carson BW while rejecting image at +171 kHz)
  const rfFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simCarrierHz) / 80000;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const rfOut = applyFrequencyDomainFilter(rfAnt, sampleRateHz, rfFilterFn);
  const rfSigOnly = applyFrequencyDomainFilter(fmWanted, sampleRateHz, rfFilterFn);
  const rfNoiseOnly = applyFrequencyDomainFilter(noiseVec, sampleRateHz, rfFilterFn);

  // Stage 2: Mixer + LO
  const mixerOut = new Float32Array(n);
  const mixerSigOnly = new Float32Array(n);
  const mixerNoiseOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = 2 * Math.cos(2 * Math.PI * simLoHz * timeAxisSec[i]);
    mixerOut[i] = rfOut[i] * lo;
    mixerSigOnly[i] = rfSigOnly[i] * lo;
    mixerNoiseOnly[i] = rfNoiseOnly[i] * lo;
  }

  // Stage 3: IF Filter around simIfHz = 85,500 Hz
  const ifHalfBw = Math.max(35000, ifBandwidthHz * 0.5);
  const ifFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simIfHz) / ifHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const ifOut = applyFrequencyDomainFilter(mixerOut, sampleRateHz, ifFilterFn);
  const ifSigOnly = applyFrequencyDomainFilter(mixerSigOnly, sampleRateHz, ifFilterFn);
  const ifNoiseOnly = applyFrequencyDomainFilter(mixerNoiseOnly, sampleRateHz, ifFilterFn);

  // Stage 4: Hard Limiter
  const limitedIf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    limitedIf[i] = carrierAmpV * Math.tanh(ifOut[i] / (carrierAmpV * 0.14));
  }
  const limitedBp = applyFrequencyDomainFilter(limitedIf, sampleRateHz, ifFilterFn);

  // Stage 5: FM Discriminator (negated to compensate high-side LO spectral inversion f_IF = f_LO - f_c)
  const rawFreq = demodulateFmAnalyticHz(limitedBp, sampleRateHz, simIfHz);
  const mpxDisc = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mpxDisc[i] = (-rawFreq[i] / peakDevHz) * mpxPeak;
  }
  // Baseband MPX LPF up to 55 kHz
  const mpxRecovered = applyFrequencyDomainFilter(mpxDisc, sampleRateHz, (f) => {
    const r = Math.abs(f) / 56000;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  // Also compute clean MPX spectrum (or noisy MPX spectrum so student sees noise floor rising at 23-53 kHz!)
  const { freqHz: mpxFreqHz, magV: mpxMagV } = computeStageSpectrum(mpxRecovered, sampleRateHz);

  // Stage 6: De-emphasis + L+R extraction + 38 kHz L-R extraction
  const lPlusRRaw = applyFrequencyDomainFilter(mpxRecovered, sampleRateHz, (f) => {
    const r = Math.abs(f) / 14500;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  // Bandpass isolate 23..53 kHz stereo DSB-SC subcarrier
  const dsb38 = applyFrequencyDomainFilter(mpxRecovered, sampleRateHz, (f) => {
    const d = Math.abs(Math.abs(f) - subCarrierHz) / 15000;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  });

  // Recover exact 19 kHz pilot phase from the received MPX baseband so 38 kHz carrier tracks propagation/discriminator delay!
  let pilotCos = 0;
  let pilotSin = 0;
  for (let i = 500; i < n - 500; i++) {
    const t = timeAxisSec[i];
    pilotCos += mpxRecovered[i] * Math.cos(2 * Math.PI * pilotHz * t);
    pilotSin += mpxRecovered[i] * Math.sin(2 * Math.PI * pilotHz * t);
  }
  const recoveredPilotPhaseRad = Math.atan2(-pilotSin, pilotCos);
  const lockedSubcarrierPhaseRad = 2 * recoveredPilotPhaseRad;

  // Multiply by recovered 2×19 kHz = 38 kHz LO plus tunable pilotPhaseErrorDeg
  const phiRad = (pilotPhaseErrorDeg * Math.PI) / 180;
  const diffMixed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    diffMixed[i] =
      2 *
      dsb38[i] *
      Math.cos(2 * Math.PI * subCarrierHz * timeAxisSec[i] + lockedSubcarrierPhaseRad + phiRad);
  }
  const lMinusRRaw = applyFrequencyDomainFilter(diffMixed, sampleRateHz, (f) => {
    const r = Math.abs(f) / 14500;
    return { re: 1 / Math.sqrt(1 + Math.pow(r, 8)), im: 0 };
  });

  // Apply de-emphasis filter H_de(f) = 1 / (1 + j f / f_de)
  const applyDeEmph = (sig: Float32Array) =>
    deemphasisUs === 0
      ? sig
      : applyFrequencyDomainFilter(sig, sampleRateHz, (f) => {
          const r = f / fDeHz;
          const denom = 1 + r * r;
          return { re: 1 / denom, im: -r / denom };
        });

  const lPlusR = applyDeEmph(lPlusRRaw);
  const lMinusRRecovered = applyDeEmph(lMinusRRaw);

  // Normalize MPX scaling factor (0.8 in MPX encoder -> 1.25)
  const invMpx = 1 / 0.8;
  const monoRecovered = new Float32Array(n);
  const leftRecovered = new Float32Array(n);
  const rightRecovered = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sum = lPlusR[i] * invMpx;
    const diff = lMinusRRecovered[i] * invMpx;
    monoRecovered[i] = sum;
    if (stereoEnabled) {
      leftRecovered[i] = sum + diff;
      rightRecovered[i] = sum - diff;
    } else {
      leftRecovered[i] = sum;
      rightRecovered[i] = sum;
    }
  }

  // Channel separation & SNR metrics
  const monoOutputSnrDb = computeSnrFromCleanRef(
    (() => {
      const m = new Float32Array(n);
      for (let i = 0; i < n; i++) m[i] = 0.5 * (leftTrue[i] + rightTrue[i]);
      return m;
    })(),
    monoRecovered,
  );

  // Measure stereo SNR on active non-zero channel(s)
  const leftPowTrue = computeSamplePowerW(leftTrue);
  const rightPowTrue = computeSamplePowerW(rightTrue);
  const stereoSnrL = leftPowTrue > 1e-4 ? computeSnrFromCleanRef(leftTrue, leftRecovered) : 55;
  const stereoSnrR = rightPowTrue > 1e-4 ? computeSnrFromCleanRef(rightTrue, rightRecovered) : 55;
  const stereoOutputSnrDb =
    leftPowTrue > 1e-4 && rightPowTrue > 1e-4
      ? 0.5 * (stereoSnrL + stereoSnrR)
      : leftPowTrue > 1e-4
      ? stereoSnrL
      : stereoSnrR;

  // Theoretical stereo vs mono FM noise penalty:
  // Triangular noise PSD S_n(f) ∝ f^2 -> integrating f^2 over [23..53 kHz] vs [0..15 kHz] yields ~19-22 dB extra noise!
  // Plus with real measured noise at finite noiseRmsV:
  const ifSigPow = computeSamplePowerW(ifSigOnly);
  const ifNoisePow = Math.max(1e-12, computeSamplePowerW(ifNoiseOnly));
  const ifCnrDb = 10 * Math.log10(Math.max(1e-9, ifSigPow / ifNoisePow));

  // Compute formula channel separation for pilot phase error Δφ:
  // L_rec = 0.5*(1+cos φ) L + 0.5*(1-cos φ) R -> Separation = 20 log10(|(1+cos φ)/(1-cos φ)|)
  const cosPhi = Math.cos(phiRad);
  const formulaSeparationDb = stereoEnabled
    ? Math.min(48, 20 * Math.log10(Math.abs(1 + cosPhi) / Math.max(0.004, Math.abs(1 - cosPhi))))
    : 0;

  let channelSeparationDb = formulaSeparationDb;
  if (stereoEnabled && (stereoPreset === 'left-only' || stereoPreset === 'right-only')) {
    const wantedCh = stereoPreset === 'left-only' ? leftRecovered : rightRecovered;
    const crosstalkCh = stereoPreset === 'left-only' ? rightRecovered : leftRecovered;
    const pWanted = computeSamplePowerW(wantedCh.slice(500, 3500));
    const pCross = Math.max(1e-9, computeSamplePowerW(crosstalkCh.slice(500, 3500)));
    channelSeparationDb = Math.max(0, Math.min(48, 10 * Math.log10(pWanted / pCross)));
  }

  // Curves: Mono vs Stereo SNR across noise level (showing ~20 dB stereo penalty!)
  const noiseCurveRmsV: number[] = [];
  const monoSnrCurveDb: number[] = [];
  const stereoSnrCurveDb: number[] = [];
  const stereoPenaltyTheoryDb = deemphasisUs > 0 ? 20.5 : 22.0;
  for (let nr = 0.02; nr <= 0.5; nr += 0.04) {
    noiseCurveRmsV.push(Number(nr.toFixed(2)));
    const np = Math.max(1e-9, nr * nr * 0.45);
    const cnrLin = ifSigPow / np;
    const cnr = 10 * Math.log10(Math.max(1e-6, cnrLin));
    const threshPenalty = 1 + Math.exp(-(cnr - 10) * 0.85) * 12;
    const deemphBonusDb = deemphasisUs === 75 ? 9.5 : deemphasisUs === 50 ? 7.5 : 0;
    const monoSnr = Math.max(
      -5,
      10 * Math.log10(Math.max(1e-4, (cnrLin * 18) / threshPenalty)) + deemphBonusDb,
    );
    monoSnrCurveDb.push(Number(monoSnr.toFixed(2)));
    stereoSnrCurveDb.push(Number(Math.max(-5, monoSnr - stereoPenaltyTheoryDb).toFixed(2)));
  }

  const phaseErrGridDeg: number[] = [];
  const separationCurveDb: number[] = [];
  for (let deg = -60; deg <= 60; deg += 4) {
    phaseErrGridDeg.push(deg);
    const c = Math.cos((deg * Math.PI) / 180);
    const sep = Math.min(45, 20 * Math.log10(Math.abs(1 + c) / Math.max(0.0055, Math.abs(1 - c))));
    separationCurveDb.push(Number(sep.toFixed(2)));
  }

  const stereoNoisePenaltyDb =
    noiseRmsV > 0.005 ? Math.max(0, monoOutputSnrDb - stereoOutputSnrDb) : stereoPenaltyTheoryDb;
  const activeOutputSnrDb = stereoEnabled ? stereoOutputSnrDb : monoOutputSnrDb;

  const deemphStageOut = applyDeEmph(mpxRecovered);
  const stages: StageChainEntry[] = [
    makeReceiverStage(
      'fmrx-rf',
      '1. RF Stage',
      `${dialFreqMhz.toFixed(1)} MHz (sim ${(simCarrierHz / 1000).toFixed(0)}k)`,
      'carrier',
      timeAxisSec,
      rfOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'fmrx-mix',
      '2. Mixer + LO',
      `LO ${broadcastLoMhz.toFixed(1)} MHz`,
      'carrier',
      timeAxisSec,
      mixerOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'fmrx-if',
      '3. IF Filter',
      `IF ${(simIfHz / 1000).toFixed(1)}k (BW ${(ifBandwidthHz / 1000).toFixed(0)}k)`,
      'modulated',
      timeAxisSec,
      ifOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'fmrx-lim',
      '4. Hard Limiter',
      'Clips AM noise ±Ac',
      'carrier',
      timeAxisSec,
      limitedBp,
      sampleRateHz,
    ),
    makeReceiverStage(
      'fmrx-disc',
      '5. Discriminator',
      'MPX: L+R, 19k, 38k',
      'modulated',
      timeAxisSec,
      mpxRecovered,
      sampleRateHz,
    ),
    makeReceiverStage(
      'fmrx-de',
      '6. De-emphasis',
      deemphasisUs > 0 ? `τ = ${deemphasisUs} µs` : 'Bypassed (flat)',
      'carrier',
      timeAxisSec,
      deemphStageOut,
      sampleRateHz,
    ),
    makeReceiverStage(
      'fmrx-aud',
      '7. Stereo Audio L',
      stereoEnabled ? `Sep ${channelSeparationDb.toFixed(1)} dB` : 'Mono (L+R)',
      'recovered',
      timeAxisSec,
      leftRecovered,
      sampleRateHz,
    ),
  ];

  return {
    sampleRateHz,
    timeAxisSec,
    stages,
    dialFreqMhz,
    broadcastIfMhz,
    broadcastLoMhz,
    broadcastImageMhz,
    simCarrierHz,
    simIfHz,
    simLoHz,
    simImageHz,
    ifBandwidthHz,
    mpxFreqHz,
    mpxMagV,
    leftTrue,
    rightTrue,
    leftRecovered,
    rightRecovered,
    monoRecovered,
    lPlusR,
    lMinusRRecovered,
    channelSeparationDb,
    formulaSeparationDb,
    monoOutputSnrDb,
    stereoOutputSnrDb,
    stereoNoisePenaltyDb,
    activeOutputSnrDb,
    ifCnrDb,
    noiseCurveRmsV,
    monoSnrCurveDb,
    stereoSnrCurveDb,
    phaseErrGridDeg,
    separationCurveDb,
  };
}

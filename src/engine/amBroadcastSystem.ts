import { computeHilbertTransform, fillGaussianNoise } from './dsp';
import { computeStageSpectrum } from './amplitudeModulation';
import { applyFrequencyDomainFilter, computeSamplePowerW } from './fundamentals';
import {
  applySimpleButterworthLp,
  buildAntennaPolarPattern,
  buildAudiblePreviewBuffer,
  buildTopicAccountEntries,
  C_LIGHT_M_S,
  computeLinkAndFriisCascade,
  evaluateBeforeAfterComparison,
  K_BOLTZMANN,
  measureStageStats,
  synthesizeProgramSignal,
  type EndToEndMediaSource,
  type EndToEndStageData,
  type EndToEndSystemResult,
  type StageDescriptor,
} from './endToEndShared';

export type AmRegionPreset = 'itu-r2-10khz' | 'itu-r1-9khz';
export type AmLoInjection = 'high-side' | 'low-side';
export type AmTimeOfDay = 'day' | 'night';

export interface AmBroadcastParams {
  regionPreset: AmRegionPreset;
  sourceKind: EndToEndMediaSource;
  followSignalTone: boolean;
  toneFreqHz: number;
  messageAmpV: number;
  audioBandwidthHz: number;
  audioLimiterMode: 'normal' | 'experimental-overmod';
  modIndex: number; // target modulation index ka * Am
  txCarrierKhz: number; // 530..1700 kHz
  carrierFreqErrorPpm: number; // -2000..+2000 ppm
  txPowerKw: number; // 0.5..100 kW
  txFeederLossDb: number;
  txAntennaGainDbi: number;
  distanceKm: number; // 2..280 km
  timeOfDay: AmTimeOfDay;
  fadingDepthDb: number; // 0..14 dB
  envNoiseLevel: number; // 1..10 atmospheric + man-made noise scale
  interfererEnabled: boolean;
  interfererOffsetKhz: number; // 0 (co-channel) or 9/10/18/20 kHz adjacent
  interfererLevelDbRel: number; // -30..+6 dB rel to wanted
  rxDialKhz: number;
  rxAntennaGainDbi: number;
  rxFeederLossDb: number;
  rxSelectivity: number; // 0.15..1.0
  rxLoInjection: AmLoInjection;
  rxIfKhz: number; // editable typical 455 kHz (350..600 kHz)
  rxIfBandwidthKhz: number; // 4..24 kHz
  agcEnabled: boolean;
  envelopeRcUs: number; // 15..1800 us
  audioVolumeGain: number; // 0.3..2.0
  customAudioSamples?: Float32Array | null;
}

export const DEFAULT_AM_BROADCAST_PARAMS: AmBroadcastParams = {
  regionPreset: 'itu-r2-10khz',
  sourceKind: 'music',
  followSignalTone: false,
  toneFreqHz: 640,
  messageAmpV: 1.0,
  audioBandwidthHz: 5000,
  audioLimiterMode: 'normal',
  modIndex: 0.72,
  txCarrierKhz: 1000,
  carrierFreqErrorPpm: 0,
  txPowerKw: 25,
  txFeederLossDb: 0.8,
  txAntennaGainDbi: 1.8,
  distanceKm: 35,
  timeOfDay: 'day',
  fadingDepthDb: 2.0,
  envNoiseLevel: 2.5,
  interfererEnabled: true,
  interfererOffsetKhz: 10,
  interfererLevelDbRel: -6,
  rxDialKhz: 1000,
  rxAntennaGainDbi: 0.0,
  rxFeederLossDb: 0.5,
  rxSelectivity: 0.78,
  rxLoInjection: 'high-side',
  rxIfKhz: 455,
  rxIfBandwidthKhz: 10,
  agcEnabled: true,
  envelopeRcUs: 220,
  audioVolumeGain: 1.0,
  customAudioSamples: null,
};

export const AM_STAGE_DESCRIPTORS: StageDescriptor[] = [
  {
    index: 1,
    id: 'am-stage-1',
    shortLabel: 'Message Source',
    title: '1. Message Source',
    section: 'source',
    purpose: 'Generates the original acoustic information signal (speech, music, uploaded audio, or test tone).',
    relatedTopics: [
      { topicId: 'communication-system', role: 'direct', note: 'Information source at the start of the end-to-end communication model.' },
      { topicId: 'signals-and-spectra', role: 'direct', note: 'Pairs acoustic time waveform with baseband magnitude spectrum.' },
    ],
  },
  {
    index: 2,
    id: 'am-stage-2',
    shortLabel: 'Microphone',
    title: '2. Microphone Transducer',
    section: 'source',
    purpose: 'Converts air pressure variations p(t) into an electrical baseband voltage m_mic(t).',
    relatedTopics: [
      { topicId: 'communication-system', role: 'supporting', note: 'Input transducer mapping physical message into an electrical signal.' },
    ],
  },
  {
    index: 3,
    id: 'am-stage-3',
    shortLabel: 'Audio Processing',
    title: '3. Audio Processing & Limiter',
    section: 'transmitter',
    purpose: 'Band-limits audio to half the MW channel spacing and controls peak excursions to prevent over-modulation.',
    relatedTopics: [
      { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Restricts baseband energy to fit within half the allocated MW channel.' },
      { topicId: 'systems-and-filters', role: 'direct', note: 'Lowpass LTI filtering removes out-of-band energy before modulation.' },
      { topicId: 'fourier-series', role: 'supporting', note: 'Shows harmonic content before and after spectral truncation.' },
    ],
  },
  {
    index: 4,
    id: 'am-stage-4',
    shortLabel: 'Carrier Oscillator',
    title: '4. Carrier Oscillator',
    section: 'transmitter',
    purpose: 'Generates a stable high-frequency sinusoidal carrier at the assigned MW broadcast frequency.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'Provides the RF carrier needed for practical antenna sizing and FDM.' },
    ],
  },
  {
    index: 5,
    id: 'am-stage-5',
    shortLabel: 'AM Modulator + PA',
    title: '5. AM Modulator & RF Power Amplifier',
    section: 'transmitter',
    purpose: 'Embeds message onto carrier envelope and amplifies to broadcast power.',
    relatedTopics: [
      { topicId: 'conventional-am', role: 'direct', note: 'Envelope modulation, sidebands fc ± fm, power efficiency η, and over-modulation.' },
    ],
  },
  {
    index: 6,
    id: 'am-stage-6',
    shortLabel: 'TX Filter & Feeder',
    title: '6. Transmitter Filter & Feeder',
    section: 'transmitter',
    purpose: 'Suppresses RF harmonics/spurious out-of-band emissions and models coax feeder attenuation.',
    relatedTopics: [
      { topicId: 'systems-and-filters', role: 'supporting', note: 'Bandpass harmonic cleanup before antenna radiation.' },
      { topicId: 'channel-link-budget', role: 'supporting', note: 'Accounts for transmitter feeder loss in the power budget.' },
    ],
  },
  {
    index: 7,
    id: 'am-stage-7',
    shortLabel: 'TX Antenna',
    title: '7. Transmitting Antenna',
    section: 'transmitter',
    purpose: 'Radiates RF electromagnetic waves efficiently; baseband 5 kHz audio would need a ~15 km quarter-wave tower.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'Translating 5 kHz audio to 1000 kHz shrinks λ/4 antenna from 15 km to ~75 m.' },
      { topicId: 'channel-link-budget', role: 'direct', note: 'Adds TX antenna gain to establish radiated ERP.' },
    ],
  },
  {
    index: 8,
    id: 'am-stage-8',
    shortLabel: 'MW Propagation',
    title: '8. Propagation Channel (MW Ground + Sky-Wave)',
    section: 'channel',
    purpose: 'Models medium-wave ground-wave attenuation, day/night sky-wave reflection, fading, noise, and interference.',
    relatedTopics: [
      { topicId: 'channel-link-budget', role: 'direct', note: 'Evaluates path loss and received field strength over distance.' },
      { topicId: 'random-signals-noise', role: 'direct', note: 'Adds atmospheric & man-made Gaussian channel noise.' },
    ],
  },
  {
    index: 9,
    id: 'am-stage-9',
    shortLabel: 'RX Antenna',
    title: '9. Receiving Antenna (Multi-Station Band)',
    section: 'receiver',
    purpose: 'Captures all medium-wave stations simultaneously (FDM), plus noise and image signals.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'Demonstrates frequency-division multiplexing of simultaneous stations.' },
      { topicId: 'signals-and-spectra', role: 'direct', note: 'Spectrum clearly separates stations along the frequency axis.' },
    ],
  },
  {
    index: 10,
    id: 'am-stage-10',
    shortLabel: 'RF Front End',
    title: '10. RF Front End (Preselector + LNA)',
    section: 'receiver',
    purpose: 'Selects tuned RF band to suppress the image frequency before mixing and sets receiver Noise Figure.',
    relatedTopics: [
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'RF preselector suppresses the image station before the mixer.' },
      { topicId: 'thermal-noise-figure', role: 'direct', note: 'First-stage LNA gain & noise figure dominate Friis cascaded NF.' },
      { topicId: 'systems-and-filters', role: 'supporting', note: 'Bandpass preselector transfer function.' },
    ],
  },
  {
    index: 11,
    id: 'am-stage-11',
    shortLabel: 'Mixer & LO',
    title: '11. Mixer & Local Oscillator',
    section: 'receiver',
    purpose: 'Translates the selected RF station to a fixed Intermediate Frequency (IF) for sharp filtering.',
    relatedTopics: [
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Explains high/low injection, difference translation, and image frequency.' },
      { topicId: 'am-broadcast-receiver', role: 'direct', note: 'Standard 455 kHz MW broadcast superheterodyne conversion.' },
    ],
  },
  {
    index: 12,
    id: 'am-stage-12',
    shortLabel: 'IF Filter & Amp',
    title: '12. IF Filter & Amplifier',
    section: 'receiver',
    purpose: 'Provides steep fixed-frequency selectivity to reject adjacent channels and out-of-band noise.',
    relatedTopics: [
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Adjacent-channel selectivity achieved at fixed IF.' },
      { topicId: 'systems-and-filters', role: 'direct', note: 'Narrow bandpass frequency selectivity.' },
      { topicId: 'thermal-noise-figure', role: 'supporting', note: 'Defines noise bandwidth and later-stage NF contribution.' },
    ],
  },
  {
    index: 13,
    id: 'am-stage-13',
    shortLabel: 'AGC Loop',
    title: '13. Automatic Gain Control (AGC Feedback Loop)',
    section: 'receiver',
    purpose: 'Feedback control loop sensing detected signal strength to hold IF amplitude steady across fading and station distance.',
    relatedTopics: [
      { topicId: 'am-broadcast-receiver', role: 'direct', note: 'Explains how AGC prevents audio volume swings during fading or station changes.' },
    ],
  },
  {
    index: 14,
    id: 'am-stage-14',
    shortLabel: 'Envelope Detector',
    title: '14. Envelope Detector (Diode + RC + DC Block)',
    section: 'receiver',
    purpose: 'Extracts the baseband message from the positive AM envelope without a local carrier oscillator.',
    relatedTopics: [
      { topicId: 'conventional-am', role: 'direct', note: 'Diode rectifier, RC tracking bound, diagonal clipping, and over-modulation failure.' },
      { topicId: 'noise-in-am-dsb-ssb', role: 'direct', note: 'Pre- vs post-detection SNR and envelope detector threshold effect.' },
      { topicId: 'hilbert-complex-envelope', role: 'supporting', note: 'Relates real positive envelope to |a(t)| = sqrt(I² + Q²).' },
    ],
  },
  {
    index: 15,
    id: 'am-stage-15',
    shortLabel: 'Audio Amplifier',
    title: '15. Audio Amplifier',
    section: 'destination',
    purpose: 'Removes residual RF ripple via audio LPF and amplifies recovered baseband voltage to speaker drive level.',
    relatedTopics: [
      { topicId: 'am-broadcast-receiver', role: 'direct', note: 'Final baseband amplification stage driving the listener transducer.' },
      { topicId: 'systems-and-filters', role: 'supporting', note: 'Post-detection audio lowpass filtering.' },
    ],
  },
  {
    index: 16,
    id: 'am-stage-16',
    shortLabel: 'Loudspeaker',
    title: '16. Loudspeaker (Destination)',
    section: 'destination',
    purpose: 'Converts recovered electrical voltage back into audible acoustic sound waves at the listener.',
    relatedTopics: [
      { topicId: 'communication-system', role: 'direct', note: 'Final destination transducer completing the end-to-end communication chain.' },
      { topicId: 'comparing-schemes', role: 'direct', note: 'Evaluates recovered AM quality against noise and modulation efficiency.' },
    ],
  },
];

export const AM_OTHER_SYSTEM_TOPIC_MAP: Record<
  string,
  { systemName: string; roleDescription: string }
> = {
  'dsb-sc': {
    systemName: 'FM Radio Broadcast and Stereo (Stage 4 & 15) / HF SSB',
    roleDescription:
      'Suppressed-carrier DSB-SC modulates the 38 kHz L−R stereo subcarrier in FM Stereo rather than MW AM broadcast.',
  },
  ssb: {
    systemName: 'HF Voice Radio (SSB) — Part 2',
    roleDescription:
      'Single-sideband suppressed-carrier voice is used for long-range HF aeronautical/maritime links rather than MW AM broadcast.',
  },
  vsb: {
    systemName: 'Analog Television Broadcast — Part 2',
    roleDescription:
      'Vestigial sideband shapes analog TV video carriers while preserving low-frequency DC and sync pulses.',
  },
  'pm-and-fm': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 5 & 14)',
    roleDescription:
      'Constant-envelope angle modulation governs VHF FM broadcast rather than linear amplitude envelope broadcast.',
  },
  'fm-spectrum-bandwidth': {
    systemName: 'FM Radio Broadcast and Stereo (Stage 5)',
    roleDescription:
      'Bessel sidebands and Carson rule describe angle-modulated spectra rather than double-sideband AM.',
  },
  'fm-generation': {
    systemName: 'FM Radio Broadcast and Stereo (Stage 5)',
    roleDescription:
      'Direct VCO and Indirect Armstrong frequency multiplication generate FM rather than AM.',
  },
  'fm-demodulation': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 13 & 14)',
    roleDescription:
      'Hard limiter, discriminator slope, and PLL recover frequency deviation in FM receivers.',
  },
  'fm-broadcast-receiver-stereo': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 10–17)',
    roleDescription:
      '10.7 MHz FM superheterodyne receiver with limiter, 19 kHz pilot lock, and stereo matrix.',
  },
  'noise-in-fm': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 13–14)',
    roleDescription:
      'Parabolic f² noise PSD and FM threshold knee describe angle-modulated demodulation noise.',
  },
  'pre-emphasis-de-emphasis': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 3 & 16)',
    roleDescription:
      '50 μs / 75 μs pre-emphasis and de-emphasis counter triangular FM noise, not flat MW AM noise.',
  },
  'audio-video-system': {
    systemName: 'Whole System Media Pipeline (Audio & Video)',
    roleDescription:
      'Side-by-side media pipeline comparing AM, DSB-SC, SSB, VSB, and FM on audio and video clips.',
  },
  'rtl-sdr': {
    systemName: 'Real Signals (RTL-SDR Receiver)',
    roleDescription:
      'Shows live WebUSB or recorded IQ RF captures running through a real digital mixer and envelope/FM demodulator.',
  },
};

function mapRealKhzToSimHz(freqKhz: number): number {
  // Maps MW band 530..1700 kHz into 14,500..22,000 Hz simulation RF band (f_c + f_LO <= 53.5 kHz < 65.5 kHz Nyquist)
  const clamped = Math.max(400, Math.min(2200, freqKhz));
  return 14500 + ((clamped - 530) / (1700 - 530)) * 7500;
}

export function evaluateAmBroadcastSystem(
  params: AmBroadcastParams = DEFAULT_AM_BROADCAST_PARAMS,
): EndToEndSystemResult {
  const n = 8192;
  const sampleRateHz = 131072; // df = 16 Hz, duration = 62.5 ms, Nyquist = 65,536 Hz
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const channelSpacingKhz = params.regionPreset === 'itu-r1-9khz' ? 9 : 10;
  const effectiveAudioBwHz = Math.min(params.audioBandwidthHz, (channelSpacingKhz * 1000) / 2);

  // --------------------------------------------------------------------------
  // STAGE 1: Message Source (Acoustic Speech / Music / Tone, Pa)
  // --------------------------------------------------------------------------
  const acousticPa = synthesizeProgramSignal({
    sourceKind: params.sourceKind,
    followSignalTone: params.followSignalTone,
    sampleCount: n,
    sampleRateHz,
    toneFreqHz: params.toneFreqHz,
    amplitudeV: params.messageAmpV * 0.85,
    channel: 'mono',
    customSamples: params.customAudioSamples,
  });

  // --------------------------------------------------------------------------
  // STAGE 2: Microphone (Acoustic Pa -> Electrical Baseband m_mic(t) in V)
  // --------------------------------------------------------------------------
  const micSensitivityVPerPa = 1.18;
  const micV = new Float32Array(n);
  for (let i = 0; i < n; i++) micV[i] = acousticPa[i] * micSensitivityVPerPa;

  // --------------------------------------------------------------------------
  // STAGE 3: Audio Processing (LPF + Compression + Limiter / Overmod Check)
  // --------------------------------------------------------------------------
  const lpAudio = applySimpleButterworthLp(micV, sampleRateHz, effectiveAudioBwHz, 6);
  let lpMean = 0;
  for (let i = 0; i < n; i++) lpMean += lpAudio[i];
  lpMean /= n;
  const zeroMeanLp = new Float32Array(n);
  let peakRaw = 1e-6;
  for (let i = 0; i < n; i++) {
    zeroMeanLp[i] = lpAudio[i] - lpMean;
    const a = Math.abs(zeroMeanLp[i]);
    if (a > peakRaw) peakRaw = a;
  }

  const processedAudio = new Float32Array(n);
  let peakProc = 1e-6;
  for (let i = 0; i < n; i++) {
    const x = zeroMeanLp[i] / peakRaw;
    const comp =
      params.sourceKind === 'test-tone' || params.followSignalTone
        ? x
        : Math.tanh(1.35 * x) / Math.tanh(1.35);
    const val = comp * params.messageAmpV;
    processedAudio[i] = val;
    if (Math.abs(val) > peakProc) peakProc = Math.abs(val);
  }

  const effectiveMu =
    params.audioLimiterMode === 'normal'
      ? Math.min(0.95, Math.max(0.05, params.modIndex))
      : Math.max(0.05, params.modIndex);
  const isOvermodulated = effectiveMu > 1.0 + 1e-4;

  // --------------------------------------------------------------------------
  // STAGE 4: Carrier Oscillator
  // --------------------------------------------------------------------------
  const realTxCarrierKhz = params.txCarrierKhz * (1 + params.carrierFreqErrorPpm * 1e-6);
  const simTxCarrierHz = mapRealKhzToSimHz(realTxCarrierKhz);
  const acV = 1.4;
  const carrierWave = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    carrierWave[i] = acV * Math.cos(2 * Math.PI * simTxCarrierHz * timeAxisSec[i]);
  }

  // --------------------------------------------------------------------------
  // STAGE 5: AM Modulator + RF Power Amplifier
  // --------------------------------------------------------------------------
  const modWave = new Float32Array(n);
  const txUpperEnv = new Float32Array(n);
  const txLowerEnv = new Float32Array(n);
  const mNormArr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const mNorm = processedAudio[i] / Math.max(1e-6, peakProc);
    mNormArr[i] = mNorm;
    const factor = 1 + effectiveMu * mNorm;
    modWave[i] = factor * carrierWave[i];
    txUpperEnv[i] = acV * factor;
    txLowerEnv[i] = -acV * factor;
  }

  const mNormRmsSq = computeSamplePowerW(mNormArr);
  const pcFormulaW = 0.5 * acV * acV;
  const ptFormulaW = pcFormulaW * (1 + effectiveMu * effectiveMu * mNormRmsSq);
  const ptMeasuredW = computeSamplePowerW(modWave);
  const amEfficiencyPct =
    ((effectiveMu * effectiveMu * mNormRmsSq) / (1 + effectiveMu * effectiveMu * mNormRmsSq)) * 100;
  const txPowerDbm = 10 * Math.log10(Math.max(0.1, params.txPowerKw) * 1e6);

  // --------------------------------------------------------------------------
  // STAGE 6: Transmitter Filter & Feeder
  // --------------------------------------------------------------------------
  const txFeederGain = Math.pow(10, -params.txFeederLossDb / 20);
  const txFilterHalfBw = Math.max(2200, effectiveAudioBwHz * 0.9);
  const txFiltered = applyFrequencyDomainFilter(modWave, sampleRateHz, (f) => {
    const d = Math.abs(Math.abs(f) - simTxCarrierHz) / (txFilterHalfBw * 1.4);
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  });
  for (let i = 0; i < n; i++) txFiltered[i] *= txFeederGain;

  // --------------------------------------------------------------------------
  // STAGE 7: Transmitting Antenna
  // --------------------------------------------------------------------------
  const lambdaM = C_LIGHT_M_S / (Math.max(100, realTxCarrierKhz) * 1000);
  const quarterWaveM = lambdaM / 4;
  const erpKw = params.txPowerKw * Math.pow(10, (params.txAntennaGainDbi - params.txFeederLossDb) / 10);
  const txAntVoltGain = Math.pow(10, params.txAntennaGainDbi / 20);
  const txAntennaWave = new Float32Array(n);
  for (let i = 0; i < n; i++) txAntennaWave[i] = txFiltered[i] * txAntVoltGain;
  const txPolar = buildAntennaPolarPattern('vertical-monopole', 1);

  // --------------------------------------------------------------------------
  // STAGE 8: Propagation Channel (MW Ground-Wave + Day/Night Sky-Wave)
  // --------------------------------------------------------------------------
  const freqMhz = Math.max(0.5, realTxCarrierKhz / 1000);
  const groundWaveAttenPerKm = 0.18 + 0.24 * Math.pow(freqMhz, 1.35);
  const distKm = Math.max(1, params.distanceKm);
  const groundWaveLossDb =
    20 * Math.log10((4 * Math.PI * distKm * 1000) / lambdaM) + groundWaveAttenPerKm * distKm;
  const skyWaveLossDb =
    params.timeOfDay === 'day'
      ? groundWaveLossDb + 46
      : 20 * Math.log10((4 * Math.PI * Math.sqrt(distKm * distKm + 220 * 220) * 1000) / lambdaM) + 6.5;

  const gwPow = Math.pow(10, -groundWaveLossDb / 10);
  const swPow = Math.pow(10, -skyWaveLossDb / 10);
  const effectivePathLossDb = -10 * Math.log10(Math.max(1e-18, gwPow + swPow)) + params.fadingDepthDb;

  const rxBandHz = Math.max(2000, params.rxIfBandwidthKhz * 1000);
  const ktbRxDbm = 10 * Math.log10(K_BOLTZMANN * 290 * rxBandHz * 1000);
  const externalMwNoiseDbm = ktbRxDbm + 18 + params.envNoiseLevel * 3.2;

  const rxLnaGainDb = 16;
  const rxLnaNfDb = 3.2;
  const mixerGainDb = -6.0;
  const mixerNfDb = 6.5;
  const ifAmpGainDb = 42;
  const ifAmpNfDb = 4.5;

  const linkCalc = computeLinkAndFriisCascade({
    initialPowerDbm: txPowerDbm,
    bandwidthHz: rxBandHz,
    rfCascadeStartIdx: 5, // RX Front End -> Mixer -> IF Amp
    stages: [
      { stageName: 'TX Out', gainDb: 0, nfDb: 0, note: `${params.txPowerKw.toFixed(1)} kW RF PA` },
      { stageName: 'TX Feeder', gainDb: -params.txFeederLossDb, nfDb: 0, note: 'Feeder + matching loss' },
      { stageName: 'TX Ant', gainDb: params.txAntennaGainDbi, nfDb: 0, note: `λ/4 ≈ ${quarterWaveM.toFixed(1)} m` },
      {
        stageName: 'MW Channel',
        gainDb: -effectivePathLossDb,
        nfDb: 0,
        externalNoiseDbm: externalMwNoiseDbm,
        note: params.timeOfDay === 'night' ? 'Ground + sky-wave (night)' : 'Ground-wave (daytime)',
      },
      {
        stageName: 'RX Ant',
        gainDb: params.rxAntennaGainDbi - params.rxFeederLossDb,
        nfDb: 0,
        note: 'RX antenna + feeder',
      },
      { stageName: 'RF Front', gainDb: rxLnaGainDb - 1.5, nfDb: rxLnaNfDb, note: 'Preselector + LNA' },
      { stageName: 'Mixer', gainDb: mixerGainDb, nfDb: mixerNfDb, note: 'Superhet mixer + LO' },
      { stageName: 'IF Amp', gainDb: ifAmpGainDb, nfDb: ifAmpNfDb, note: `IF BW ${params.rxIfBandwidthKhz} kHz` },
    ],
  });

  const rxPortSnrDb = linkCalc.finalSnrDb;
  const refRxRmsV = Math.max(0.08, Math.min(2.4, 0.85 * Math.pow(10, (rxPortSnrDb - 30) / 40)));
  const wantedTxRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(txAntennaWave)));
  const channelSignalScale = refRxRmsV / wantedTxRms;
  const channelNoiseRmsV = refRxRmsV / Math.pow(10, Math.max(-6, Math.min(50, rxPortSnrDb)) / 20);

  const channelWanted = new Float32Array(n);
  const channelNoise = new Float32Array(n);
  fillGaussianNoise(channelNoise, channelNoiseRmsV, 701, 0);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const fadeDip =
      params.fadingDepthDb > 0.5
        ? 1 - 0.18 * Math.min(1, params.fadingDepthDb / 10) * (1 - Math.cos(2 * Math.PI * 32 * t))
        : 1;
    channelWanted[i] = txAntennaWave[i] * channelSignalScale * fadeDip;
  }

  // Multi-station band + interfering station + image station
  const simRxTunedHz = mapRealKhzToSimHz(params.rxDialKhz);
  const simIfHz = Math.max(6000, Math.min(11500, 9500 * (params.rxIfKhz / 455)));
  const simLoHz =
    params.rxLoInjection === 'high-side'
      ? simRxTunedHz + simIfHz
      : Math.max(3500, simRxTunedHz - simIfHz);
  const simImageHz =
    params.rxLoInjection === 'high-side'
      ? simRxTunedHz + 2 * simIfHz
      : Math.max(1200, simRxTunedHz - 2 * simIfHz);

  const realLoKhz =
    params.rxLoInjection === 'high-side'
      ? params.rxDialKhz + params.rxIfKhz
      : Math.max(50, params.rxDialKhz - params.rxIfKhz);
  const realImageKhz =
    params.rxLoInjection === 'high-side'
      ? params.rxDialKhz + 2 * params.rxIfKhz
      : Math.max(50, params.rxDialKhz - 2 * params.rxIfKhz);

  // Scale interferer offset proportionally to real channel spacing (e.g., 10 kHz -> ~4600 Hz sim offset)
  const simInterfOffsetHz =
    (params.interfererOffsetKhz / Math.max(1, channelSpacingKhz)) * Math.max(3800, effectiveAudioBwHz * 0.92);
  const simInterfCarrierHz = simTxCarrierHz + simInterfOffsetHz;
  const interfAmpV = params.interfererEnabled
    ? refRxRmsV * Math.SQRT2 * Math.pow(10, params.interfererLevelDbRel / 20)
    : 0;

  const bgStation1Hz = simRxTunedHz - 7800; // Distant lower-band MW station cleanly outside IF
  const bgStation2Hz = simRxTunedHz + 13500; // Distant upper-band MW station cleanly outside IF & away from f_LO

  const channelOut = new Float32Array(n);
  const rxAntSignal = new Float32Array(n);
  const rxAntGainScale = Math.pow(10, (params.rxAntennaGainDbi - params.rxFeederLossDb) / 20);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const bg1 =
      0.55 * refRxRmsV * (1 + 0.5 * Math.cos(2 * Math.PI * 336 * t)) * Math.cos(2 * Math.PI * bgStation1Hz * t);
    const bg2 =
      0.48 * refRxRmsV * (1 + 0.45 * Math.cos(2 * Math.PI * 448 * t)) * Math.cos(2 * Math.PI * bgStation2Hz * t);
    const imgSt =
      0.52 * refRxRmsV * (1 + 0.5 * Math.cos(2 * Math.PI * 512 * t)) * Math.cos(2 * Math.PI * simImageHz * t);
    const interf =
      interfAmpV > 0
        ? interfAmpV * (1 + 0.55 * Math.cos(2 * Math.PI * 384 * t)) * Math.cos(2 * Math.PI * simInterfCarrierHz * t)
        : 0;

    const ch = channelWanted[i] + interf + bg1 + bg2 + imgSt + channelNoise[i];
    channelOut[i] = ch;
    rxAntSignal[i] = ch * rxAntGainScale;
  }

  // --------------------------------------------------------------------------
  // STAGE 9: Receiving Antenna (rxAntSignal)
  // --------------------------------------------------------------------------
  // STAGE 10: RF Front End (Preselector + LNA)
  // --------------------------------------------------------------------------
  const rfHalfBwHz = 5200 - Math.max(0.1, Math.min(1.0, params.rxSelectivity)) * 4100;
  const rfFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simRxTunedHz) / Math.max(300, rfHalfBwHz);
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 6)), im: 0 };
  };
  const lnaVoltGain = Math.pow(10, (rxLnaGainDb - 1.5) / 20);
  const rfFiltered = applyFrequencyDomainFilter(rxAntSignal, sampleRateHz, rfFilterFn);
  const rfWantedOnly = applyFrequencyDomainFilter(channelWanted, sampleRateHz, rfFilterFn);
  const rfNoiseOnly = applyFrequencyDomainFilter(channelNoise, sampleRateHz, rfFilterFn);
  const rfFrontEndOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rfFrontEndOut[i] = rfFiltered[i] * lnaVoltGain;
    rfWantedOnly[i] *= rxAntGainScale * lnaVoltGain;
    rfNoiseOnly[i] *= rxAntGainScale * lnaVoltGain;
  }

  const dImg = Math.abs(simImageHz - simRxTunedHz) / Math.max(300, rfHalfBwHz);
  const imageRejectionDb = Math.max(0, 20 * Math.log10(Math.sqrt(1 + Math.pow(dImg, 6))));

  // --------------------------------------------------------------------------
  // STAGE 11: Mixer & Local Oscillator
  // --------------------------------------------------------------------------
  const mixerVoltGain = Math.pow(10, mixerGainDb / 20);
  const mixerOut = new Float32Array(n);
  const mixerWanted = new Float32Array(n);
  const mixerNoise = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = 2 * mixerVoltGain * Math.cos(2 * Math.PI * simLoHz * timeAxisSec[i]);
    mixerOut[i] = rfFrontEndOut[i] * lo;
    mixerWanted[i] = rfWantedOnly[i] * lo;
    mixerNoise[i] = rfNoiseOnly[i] * lo;
  }

  // --------------------------------------------------------------------------
  // STAGE 12: IF Filter & Amplifier
  // --------------------------------------------------------------------------
  // Real 4..24 kHz IF BW maps cleanly onto our audio sidebands (10 kHz IF -> ±2400 Hz or ±4200 Hz sim BW)
  const simIfBwHz = Math.max(1600, Math.min(8200, (params.rxIfBandwidthKhz / 10) * 4200));
  const ifHalfBwHz = simIfBwHz * 0.5;
  const ifFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simIfHz) / Math.max(250, ifHalfBwHz);
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 6)), im: 0 };
  };
  const ifFiltered = applyFrequencyDomainFilter(mixerOut, sampleRateHz, ifFilterFn);
  const ifWantedRaw = applyFrequencyDomainFilter(mixerWanted, sampleRateHz, ifFilterFn);
  const ifNoiseRaw = applyFrequencyDomainFilter(mixerNoise, sampleRateHz, ifFilterFn);

  // Normalize IF baseline before AGC feedback loop
  const ifRawRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(ifFiltered)));
  const ifWantedPow = computeSamplePowerW(ifWantedRaw);
  const ifImpairPow = Math.max(1e-10, computeSamplePowerW(ifFiltered) - ifWantedPow + computeSamplePowerW(ifNoiseRaw));
  const ifSnrDb = Math.max(-10, Math.min(55, 10 * Math.log10(Math.max(1e-9, ifWantedPow / ifImpairPow))));

  // --------------------------------------------------------------------------
  // STAGE 13: AGC (True Dynamic Feedback Control Loop)
  // --------------------------------------------------------------------------
  const agcOut = new Float32Array(n);
  const agcWantedOnly = new Float32Array(n);
  const agcControlVoltage = new Float32Array(n);
  const agcGainHistory = new Float32Array(n);
  const targetIfEnvV = 1.1;
  const initEnvEst = Math.max(0.08, ifRawRms * Math.SQRT2);
  let gAgc = params.agcEnabled ? Math.max(0.08, Math.min(18, targetIfEnvV / initEnvEst)) : 1.0;
  let vAgc = params.agcEnabled ? Math.max(-1.5, Math.min(2.5, -Math.log(Math.max(0.05, gAgc * initEnvEst / targetIfEnvV)) / 1.1)) : 0.0;
  const loopAlpha = 0.004;

  let envSensed = initEnvEst;
  for (let i = 0; i < n; i++) {
    const rawSample = ifFiltered[i];
    const absIn = Math.abs(rawSample);
    envSensed = 0.997 * envSensed + 0.003 * (absIn * 1.57);

    if (params.agcEnabled) {
      const sensedOut = envSensed * gAgc;
      const err = sensedOut - targetIfEnvV;
      vAgc = Math.max(-1.5, Math.min(2.5, vAgc + loopAlpha * err));
      const desiredGain = Math.max(0.08, Math.min(18, Math.exp(-1.1 * vAgc) * (targetIfEnvV / Math.max(0.08, envSensed))));
      gAgc = 0.995 * gAgc + 0.005 * desiredGain;
    } else {
      vAgc = 0;
      gAgc = 1.0;
    }
    agcControlVoltage[i] = vAgc;
    agcGainHistory[i] = gAgc;
    agcOut[i] = rawSample * gAgc;
    agcWantedOnly[i] = ifWantedRaw[i] * gAgc;
  }
  const agcMeanGainDb = 20 * Math.log10(Math.max(1e-3, agcGainHistory[Math.floor(n * 0.75)] ?? 1));

  // --------------------------------------------------------------------------
  // STAGE 14: Envelope Detector (Rectifier -> RC Charge/Discharge -> DC Block)
  // --------------------------------------------------------------------------
  const rectOut = new Float32Array(n);
  for (let i = 0; i < n; i++) rectOut[i] = agcOut[i] > 0 ? agcOut[i] : 0;

  // Map nominal 220 us RC to ~0.12 ms in simulation IF (7000 Hz -> 143 us period, well inside <= 219 us bound):
  const rcSimSec = (params.envelopeRcUs / 220) * 0.00012;
  const decay = Math.exp(-dt / Math.max(1e-6, rcSimSec));
  const rcEnvOut = new Float32Array(n);
  let vc = 0;
  for (let i = 0; i < n; i++) {
    vc = rectOut[i] >= vc ? rectOut[i] : vc * decay;
    rcEnvOut[i] = vc;
  }

  // DC blocking capacitor + post-detector audio filter
  let dcMean = 0;
  const s0 = Math.floor(n * 0.12);
  const s1 = Math.floor(n * 0.9);
  for (let i = s0; i < s1; i++) dcMean += rcEnvOut[i];
  dcMean /= Math.max(1, s1 - s0);
  const dcBlocked = new Float32Array(n);
  for (let i = 0; i < n; i++) dcBlocked[i] = rcEnvOut[i] - dcMean;

  // Sinusoidal RC bound in simulation Hz for clear diagnostic comparison
  const fmRef = params.followSignalTone || params.sourceKind === 'test-tone' ? params.toneFreqHz : 1200;
  const rcMaxUs =
    effectiveMu < 0.99
      ? (Math.sqrt(Math.max(0.01, 1 - effectiveMu * effectiveMu)) /
          (2 * Math.PI * Math.max(0.05, effectiveMu) * fmRef)) *
        1e6 *
        0.55
      : 40;
  const rcMinUs = 75; // ripple threshold for MW carrier suppression

  // --------------------------------------------------------------------------
  // STAGE 15: Audio Amplifier
  // --------------------------------------------------------------------------
  // Steep post-detector audio LPF removes IF carrier ripple while letting small-RC regime show audible ripple below cutoff
  const postLpCutHz = params.envelopeRcUs < 70 ? 11000 : Math.min(5200, Math.max(3600, effectiveAudioBwHz));
  const audioPostLp = applySimpleButterworthLp(dcBlocked, sampleRateHz, postLpCutHz, 10);
  const audioAmpOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const val = audioPostLp[i] * params.audioVolumeGain;
    // Realistic speaker amp supply rail saturation if AGC is OFF and signal is huge
    audioAmpOut[i] = Math.abs(val) > 2.6 ? Math.tanh(val / 2.6) * 2.6 : val;
  }

  // --------------------------------------------------------------------------
  // STAGE 16: Loudspeaker (Electrical V -> Acoustic Pressure Pa)
  // --------------------------------------------------------------------------
  const speakerSensitivityPaPerV = 0.88;
  const speakerAcousticOut = new Float32Array(n);
  for (let i = 0; i < n; i++) speakerAcousticOut[i] = audioAmpOut[i] * speakerSensitivityPaPerV;

  // Complex envelope & IQ of transmitted RF vs received IF
  const iqHilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(modWave, iqHilb, wRe, wIm);
  const iqI = new Float32Array(n);
  const iqQ = new Float32Array(n);
  const iqEnv = new Float32Array(n);
  const iqPhase = new Float32Array(n);
  let iqMaxRange = 0.5;
  for (let i = 0; i < n; i++) {
    const ph = 2 * Math.PI * simTxCarrierHz * timeAxisSec[i];
    const cosP = Math.cos(ph);
    const sinP = Math.sin(ph);
    const re = modWave[i] * cosP + iqHilb[i] * sinP;
    const im = iqHilb[i] * cosP - modWave[i] * sinP;
    iqI[i] = re;
    iqQ[i] = im;
    const amp = Math.hypot(re, im);
    iqEnv[i] = amp;
    iqPhase[i] = Math.atan2(im, re);
    if (amp > iqMaxRange) iqMaxRange = amp;
  }

  // Before-and-After comparison (original acoustic message vs recovered acoustic output)
  const beforeAfter = evaluateBeforeAfterComparison({
    timeAxisSec,
    originalMono: acousticPa,
    recoveredMono: speakerAcousticOut,
    sampleRateHz,
    specMaxFreqHz: 6000,
    inputSnrDb: rxPortSnrDb,
    ifSnrDb,
    explanationNote: isOvermodulated
      ? 'Envelope over-modulation (μ > 1) causes carrier phase reversals that the diode rectifier folds over, creating severe harmonic distortion.'
      : params.envelopeRcUs > 650
      ? 'Large RC time constant causes diagonal clipping on falling envelope slopes.'
      : params.envelopeRcUs < 70
      ? 'Small RC time constant leaves high-frequency IF carrier ripple on the recovered audio.'
      : 'Alignment removes only constant gain, DC bias, and fixed filter propagation delay; residual error reflects real channel noise, interference, and envelope distortion.',
  });

  // Helper to build stage spectrum cleanly
  const specOf = (sig: Float32Array) => computeStageSpectrum(sig, sampleRateHz);

  const s1Spec = specOf(acousticPa);
  const s2Spec = specOf(micV);
  const s3Spec = specOf(processedAudio);
  const s4Spec = specOf(carrierWave);
  const s5Spec = specOf(modWave);
  const s6Spec = specOf(txFiltered);
  const s7Spec = specOf(txAntennaWave);
  const s8Spec = specOf(channelOut);
  const s9Spec = specOf(rxAntSignal);
  const s10Spec = specOf(rfFrontEndOut);
  const s11Spec = specOf(mixerOut);
  const s12Spec = specOf(ifFiltered);
  const s13Spec = specOf(agcOut);
  const s14Spec = specOf(rcEnvOut);
  const s15Spec = specOf(audioAmpOut);
  const s16Spec = specOf(speakerAcousticOut);

  const stages: EndToEndStageData[] = [
    {
      index: 1,
      id: 'am-stage-1',
      shortLabel: 'Message Source',
      title: '1. Message Source',
      section: 'source',
      purpose: 'Generates the original acoustic information signal (speech, music, uploaded audio, or test tone).',
      inputSignalName: 'Program content / voice',
      operationPerformed: 'Acoustic wave generation m_acoustic(t)',
      outputSignalName: 'Acoustic pressure p(t) [Pa]',
      formulaTex: 'm_{\\text{src}}(t) = p(t), \\quad B_m \\approx ' + (effectiveAudioBwHz / 1000).toFixed(1) + '\\text{ kHz}',
      measurements: [
        { label: 'RMS level', value: measureStageStats(acousticPa).rmsV.toFixed(3), unit: 'Pa' },
        { label: 'Peak amplitude', value: measureStageStats(acousticPa).peakV.toFixed(3), unit: 'Pa' },
        { label: 'Nominal BW', value: (effectiveAudioBwHz / 1000).toFixed(1), unit: 'kHz' },
      ],
      relatedTopics: [
        { topicId: 'communication-system', role: 'direct', note: 'Information source at the start of the end-to-end communication model.' },
        { topicId: 'signals-and-spectra', role: 'direct', note: 'Pairs acoustic time waveform with baseband magnitude spectrum.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Acoustic m(t)', role: 'message', samples: acousticPa }],
      freqHz: s1Spec.freqHz,
      specTraces: [{ label: '|M(f)|', role: 'message', magValues: s1Spec.magV }],
      specMaxFreqHz: 6000,
    },
    {
      index: 2,
      id: 'am-stage-2',
      shortLabel: 'Microphone',
      title: '2. Microphone Transducer',
      section: 'source',
      purpose: 'Converts air pressure variations p(t) into an electrical baseband voltage m_mic(t).',
      inputSignalName: 'Acoustic pressure p(t) [Pa]',
      operationPerformed: 'Linear acoustic-to-electrical transduction',
      outputSignalName: 'Electrical voltage v_mic(t) [V]',
      formulaTex: 'v_{\\text{mic}}(t) = S_{\\text{mic}} \\cdot p(t), \\quad S_{\\text{mic}} = 1.18\\text{ V/Pa}',
      measurements: [
        { label: 'Sensitivity', value: micSensitivityVPerPa.toFixed(2), unit: 'V/Pa' },
        { label: 'Output RMS', value: measureStageStats(micV).rmsV.toFixed(3), unit: 'V' },
      ],
      relatedTopics: [
        { topicId: 'communication-system', role: 'supporting', note: 'Input transducer mapping physical message into an electrical signal.' },
      ],
      builtInTheoryNote:
        'A microphone diaphragm moves in proportion to sound pressure, producing an analog electrical voltage ready for filtering and amplification.',
      timeAxisSec,
      timeTraces: [{ label: 'v_mic(t)', role: 'message', samples: micV }],
      freqHz: s2Spec.freqHz,
      specTraces: [{ label: '|V_mic(f)|', role: 'message', magValues: s2Spec.magV }],
      specMaxFreqHz: 6000,
    },
    {
      index: 3,
      id: 'am-stage-3',
      shortLabel: 'Audio Processing',
      title: '3. Audio Processing & Limiter',
      section: 'transmitter',
      purpose: 'Band-limits audio to half the MW channel spacing and controls peak excursions to prevent over-modulation.',
      inputSignalName: 'v_mic(t) [V]',
      operationPerformed: `LPF (${(effectiveAudioBwHz / 1000).toFixed(1)} kHz) + compression + peak limiter (${params.audioLimiterMode})`,
      outputSignalName: 'Processed baseband m(t) [V]',
      formulaTex: `m(t) = \\text{LPF}_{${(effectiveAudioBwHz / 1000).toFixed(1)}\\text{kHz}}\\{\\tanh(\\alpha v_{\\text{mic}}(t))\\}`,
      measurements: [
        { label: 'Audio LPF', value: (effectiveAudioBwHz / 1000).toFixed(1), unit: 'kHz' },
        { label: 'Channel spacing', value: String(channelSpacingKhz), unit: 'kHz' },
        { label: 'Limiter mode', value: params.audioLimiterMode === 'normal' ? 'Protected' : 'Bypassed', unit: '' },
      ],
      relatedTopics: [
        { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Restricts baseband energy to fit within half the allocated MW channel.' },
        { topicId: 'systems-and-filters', role: 'direct', note: 'Lowpass LTI filtering removes out-of-band energy before modulation.' },
        { topicId: 'fourier-series', role: 'supporting', note: 'Shows harmonic content before and after spectral truncation.' },
      ],
      warnings:
        params.audioLimiterMode === 'experimental-overmod' && effectiveMu > 1
          ? ['Experimental over-modulation enabled: peaks exceed 100% modulation (μ > 1).']
          : undefined,
      timeAxisSec,
      timeTraces: [{ label: 'Processed m(t)', role: 'message', samples: processedAudio }],
      freqHz: s3Spec.freqHz,
      specTraces: [{ label: '|M_proc(f)|', role: 'message', magValues: s3Spec.magV }],
      specMaxFreqHz: 6500,
      bandwidthBracketHz: [0, effectiveAudioBwHz],
    },
    {
      index: 4,
      id: 'am-stage-4',
      shortLabel: 'Carrier Oscillator',
      title: '4. Carrier Oscillator',
      section: 'transmitter',
      purpose: 'Generates a stable high-frequency sinusoidal carrier at the assigned MW broadcast frequency.',
      inputSignalName: 'Crystal reference',
      operationPerformed: 'RF carrier synthesis with optional ppm drift',
      outputSignalName: 'c(t) = A_c cos(2π f_c t)',
      formulaTex: `c(t) = A_c \\cos(2\\pi f_c t), \\quad f_c = ${realTxCarrierKhz.toFixed(2)}\\text{ kHz}`,
      measurements: [
        { label: 'Real f_c', value: realTxCarrierKhz.toFixed(2), unit: 'kHz' },
        { label: 'Sim f_c', value: (simTxCarrierHz / 1000).toFixed(2), unit: 'kHz' },
        { label: 'Freq offset', value: String(params.carrierFreqErrorPpm), unit: 'ppm' },
      ],
      relatedTopics: [
        { topicId: 'why-modulate', role: 'direct', note: 'Provides the RF carrier needed for practical antenna sizing and FDM.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Carrier c(t)', role: 'carrier', samples: carrierWave }],
      timeWindowSamples: 260,
      freqHz: s4Spec.freqHz,
      specTraces: [{ label: '|C(f)|', role: 'carrier', magValues: s4Spec.magV }],
      specMaxFreqHz: 34000,
    },
    {
      index: 5,
      id: 'am-stage-5',
      shortLabel: 'AM Modulator + PA',
      title: '5. AM Modulator & RF Power Amplifier',
      section: 'transmitter',
      purpose: 'Embeds message onto carrier envelope and amplifies to broadcast power.',
      inputSignalName: 'm(t) and c(t)',
      operationPerformed: 'Full-carrier AM modulation + linear RF power amplification',
      outputSignalName: 's(t) = A_c[1 + k_a m(t)]cos(2π f_c t)',
      formulaTex: `s(t) = A_c[1 + \\mu m_n(t)]\\cos(2\\pi f_c t), \\quad \\mu = ${effectiveMu.toFixed(2)},\\; P_T = P_C(1 + \\tfrac{\\mu^2}{2})`,
      measurements: [
        { label: 'Mod index μ', value: effectiveMu.toFixed(2), unit: '' },
        { label: 'TX RF Power', value: params.txPowerKw.toFixed(1), unit: 'kW' },
        { label: 'Power eff. η', value: amEfficiencyPct.toFixed(1), unit: '%' },
        { label: 'Formula vs Meas PT', value: `${ptFormulaW.toFixed(2)} / ${ptMeasuredW.toFixed(2)}`, unit: 'W(sim)' },
      ],
      relatedTopics: [
        { topicId: 'conventional-am', role: 'direct', note: 'Envelope modulation, sidebands fc ± fm, power efficiency η, and over-modulation.' },
      ],
      warnings: isOvermodulated
        ? [`Over-modulation (μ = ${effectiveMu.toFixed(2)} > 1): phase reversals occur when 1 + μ·m_n(t) < 0.`]
        : undefined,
      timeAxisSec,
      timeTraces: [{ label: 'AM RF s(t)', role: 'modulated', samples: modWave }],
      envelopeUpper: txUpperEnv,
      envelopeLower: txLowerEnv,
      timeWindowSamples: 2800,
      freqHz: s5Spec.freqHz,
      specTraces: [{ label: '|S(f)|', role: 'modulated', magValues: s5Spec.magV }],
      specMaxFreqHz: 34000,
      bandwidthBracketHz: [simTxCarrierHz - effectiveAudioBwHz, simTxCarrierHz + effectiveAudioBwHz],
    },
    {
      index: 6,
      id: 'am-stage-6',
      shortLabel: 'TX Filter & Feeder',
      title: '6. Transmitter Filter & Feeder',
      section: 'transmitter',
      purpose: 'Suppresses RF harmonics/spurious out-of-band emissions and models coax feeder attenuation.',
      inputSignalName: 'PA output s(t)',
      operationPerformed: 'Bandpass harmonic filtering + feeder attenuation',
      outputSignalName: 'Feeder output s_feed(t)',
      formulaTex: `P_{\\text{feed}} = P_T - L_{\\text{feed}}, \\quad L_{\\text{feed}} = ${params.txFeederLossDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Feeder loss', value: params.txFeederLossDb.toFixed(1), unit: 'dB' },
        { label: 'Out power', value: (txPowerDbm - params.txFeederLossDb).toFixed(1), unit: 'dBm' },
      ],
      relatedTopics: [
        { topicId: 'systems-and-filters', role: 'supporting', note: 'Bandpass harmonic cleanup before antenna radiation.' },
        { topicId: 'channel-link-budget', role: 'supporting', note: 'Accounts for transmitter feeder loss in the power budget.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'TX Filter Out', role: 'modulated', samples: txFiltered }],
      timeWindowSamples: 2800,
      freqHz: s6Spec.freqHz,
      specTraces: [{ label: '|S_feed(f)|', role: 'modulated', magValues: s6Spec.magV }],
      specMaxFreqHz: 34000,
    },
    {
      index: 7,
      id: 'am-stage-7',
      shortLabel: 'TX Antenna',
      title: '7. Transmitting Antenna',
      section: 'transmitter',
      purpose: 'Radiates RF electromagnetic waves efficiently; baseband 5 kHz audio would need a ~15 km quarter-wave tower.',
      inputSignalName: 'Feeder current',
      operationPerformed: 'Radiation at λ/4 vertical monopole + directional gain',
      outputSignalName: 'Radiated EM wave (ERP)',
      formulaTex: `\\lambda = \\frac{c}{f_c} = ${lambdaM.toFixed(1)}\\text{ m}, \\quad h_{\\lambda/4} = ${quarterWaveM.toFixed(1)}\\text{ m}`,
      measurements: [
        { label: 'Wavelength λ', value: lambdaM.toFixed(1), unit: 'm' },
        { label: 'Quarter-wave', value: quarterWaveM.toFixed(1), unit: 'm' },
        { label: 'TX Gain', value: params.txAntennaGainDbi.toFixed(1), unit: 'dBi' },
        { label: 'ERP', value: erpKw.toFixed(1), unit: 'kW' },
      ],
      relatedTopics: [
        { topicId: 'why-modulate', role: 'direct', note: 'Translating 5 kHz audio to 1000 kHz shrinks λ/4 antenna from 15 km to ~75 m.' },
        { topicId: 'channel-link-budget', role: 'direct', note: 'Adds TX antenna gain to establish radiated ERP.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Radiated RF', role: 'modulated', samples: txAntennaWave }],
      timeWindowSamples: 2800,
      freqHz: s7Spec.freqHz,
      specTraces: [{ label: '|E_rad(f)|', role: 'modulated', magValues: s7Spec.magV }],
      specMaxFreqHz: 34000,
      extraVisualKind: 'polar-antenna',
      extraVisualData: {
        title: 'TX Antenna Horizontal Radiation Pattern (Azimuth)',
        anglesRad: txPolar.anglesRad,
        radii: txPolar.radii,
      },
    },
    {
      index: 8,
      id: 'am-stage-8',
      shortLabel: 'MW Propagation',
      title: '8. Propagation Channel (MW Ground + Sky-Wave)',
      section: 'channel',
      purpose: 'Models medium-wave ground-wave attenuation, day/night sky-wave reflection, fading, noise, and interference.',
      inputSignalName: 'Radiated RF wave',
      operationPerformed: `Ground-wave (${freqMhz.toFixed(2)} MHz) + ${params.timeOfDay} sky-wave + AWGN + interference`,
      outputSignalName: 'Field at RX location',
      formulaTex: `L_{\\text{ch}} = -10\\log_{10}(10^{-L_{\\text{gw}}/10} + 10^{-L_{\\text{sw}}/10}) + L_{\\text{fade}} = ${effectivePathLossDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Distance', value: String(distKm), unit: 'km' },
        { label: 'Ground-wave', value: groundWaveLossDb.toFixed(1), unit: 'dB' },
        { label: 'Sky-wave', value: skyWaveLossDb.toFixed(1), unit: 'dB' },
        { label: 'Effective loss', value: effectivePathLossDb.toFixed(1), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'channel-link-budget', role: 'direct', note: 'Evaluates path loss and received field strength over distance.' },
        { topicId: 'random-signals-noise', role: 'direct', note: 'Adds atmospheric & man-made Gaussian channel noise.' },
      ],
      warnings:
        params.timeOfDay === 'night'
          ? ['Nighttime propagation: D-layer disappears, strengthening long-distance sky-wave signals (and distant interferers).']
          : undefined,
      timeAxisSec,
      timeTraces: [{ label: 'Channel RF + Noise', role: 'noise', samples: channelOut }],
      timeWindowSamples: 2800,
      freqHz: s8Spec.freqHz,
      specTraces: [{ label: '|R_ch(f)|', role: 'noise', magValues: s8Spec.magV }],
      specMaxFreqHz: 36000,
    },
    {
      index: 9,
      id: 'am-stage-9',
      shortLabel: 'RX Antenna',
      title: '9. Receiving Antenna (Multi-Station Band)',
      section: 'receiver',
      purpose: 'Captures all medium-wave stations simultaneously (FDM), plus noise and image signals.',
      inputSignalName: 'Multi-station EM field',
      operationPerformed: 'Wideband capture + RX feeder coupling',
      outputSignalName: 'r_ant(t) [all stations + noise]',
      formulaTex: `r_{\\text{ant}}(t) = \\sum_{k} s_k(t) + n(t) \\quad (\\text{FDM across 530–1700 kHz})`,
      measurements: [
        { label: 'RX Ant Gain', value: params.rxAntennaGainDbi.toFixed(1), unit: 'dBi' },
        { label: 'Band stations', value: params.interfererEnabled ? 'Wanted + Adj + 2 BG + Img' : 'Wanted + 2 BG + Img', unit: '' },
      ],
      relatedTopics: [
        { topicId: 'why-modulate', role: 'direct', note: 'Demonstrates frequency-division multiplexing of simultaneous stations.' },
        { topicId: 'signals-and-spectra', role: 'direct', note: 'Spectrum clearly separates stations along the frequency axis.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'RX Antenna r_ant(t)', role: 'carrier', samples: rxAntSignal }],
      timeWindowSamples: 2800,
      freqHz: s9Spec.freqHz,
      specTraces: [{ label: '|R_ant(f)|', role: 'carrier', magValues: s9Spec.magV }],
      specMaxFreqHz: 36000,
    },
    {
      index: 10,
      id: 'am-stage-10',
      shortLabel: 'RF Front End',
      title: '10. RF Front End (Preselector + LNA)',
      section: 'receiver',
      purpose: 'Selects tuned RF band to suppress the image frequency before mixing and sets receiver Noise Figure.',
      inputSignalName: 'r_ant(t)',
      operationPerformed: `Tuned RF filter (${params.rxDialKhz} kHz) + LNA (NF ${rxLnaNfDb} dB)`,
      outputSignalName: 'r_RF(t)',
      formulaTex: `F_{\\text{tot}} = F_1 + \\frac{F_2 - 1}{G_1} + \\cdots = ${linkCalc.totalCascadeNfDb.toFixed(2)}\\text{ dB}`,
      measurements: [
        { label: 'Tuned Dial', value: String(params.rxDialKhz), unit: 'kHz' },
        { label: 'Image Rej.', value: imageRejectionDb.toFixed(1), unit: 'dB' },
        { label: 'Cascade NF', value: linkCalc.totalCascadeNfDb.toFixed(2), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'superheterodyne-receiver', role: 'direct', note: 'RF preselector suppresses the image station before the mixer.' },
        { topicId: 'thermal-noise-figure', role: 'direct', note: 'First-stage LNA gain & noise figure dominate Friis cascaded NF.' },
        { topicId: 'systems-and-filters', role: 'supporting', note: 'Bandpass preselector transfer function.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'RF Front End Out', role: 'modulated', samples: rfFrontEndOut }],
      timeWindowSamples: 2800,
      freqHz: s10Spec.freqHz,
      specTraces: [{ label: '|R_RF(f)|', role: 'modulated', magValues: s10Spec.magV }],
      specMaxFreqHz: 36000,
    },
    {
      index: 11,
      id: 'am-stage-11',
      shortLabel: 'Mixer & LO',
      title: '11. Mixer & Local Oscillator',
      section: 'receiver',
      purpose: 'Translates the selected RF station to a fixed Intermediate Frequency (IF) for sharp filtering.',
      inputSignalName: 'r_RF(t) and LO',
      operationPerformed: `${params.rxLoInjection === 'high-side' ? 'High-side' : 'Low-side'} LO mixing (f_IF = |f_LO - f_RF|)`,
      outputSignalName: 'Mixer products (f_IF and f_LO + f_RF)',
      formulaTex: `f_{\\text{LO}} = ${realLoKhz.toFixed(0)}\\text{ kHz},\\; f_{\\text{IF}} = ${params.rxIfKhz}\\text{ kHz},\\; f_{\\text{img}} = ${realImageKhz.toFixed(0)}\\text{ kHz}`,
      measurements: [
        { label: 'Real f_LO', value: realLoKhz.toFixed(0), unit: 'kHz' },
        { label: 'Real f_IF', value: String(params.rxIfKhz), unit: 'kHz' },
        { label: 'Real f_img', value: realImageKhz.toFixed(0), unit: 'kHz' },
      ],
      relatedTopics: [
        { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Explains high/low injection, difference translation, and image frequency.' },
        { topicId: 'am-broadcast-receiver', role: 'direct', note: 'Standard 455 kHz MW broadcast superheterodyne conversion.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Mixer Output', role: 'carrier', samples: mixerOut }],
      timeWindowSamples: 2000,
      freqHz: s11Spec.freqHz,
      specTraces: [{ label: '|R_mix(f)|', role: 'carrier', magValues: s11Spec.magV }],
      specMaxFreqHz: 52000,
    },
    {
      index: 12,
      id: 'am-stage-12',
      shortLabel: 'IF Filter & Amp',
      title: '12. IF Filter & Amplifier',
      section: 'receiver',
      purpose: 'Provides steep fixed-frequency selectivity to reject adjacent channels and out-of-band noise.',
      inputSignalName: 'Mixer output',
      operationPerformed: `Sharp IF bandpass (${params.rxIfBandwidthKhz} kHz) + ${ifAmpGainDb} dB gain`,
      outputSignalName: 'r_IF(t) centered at IF',
      formulaTex: `f_{\\text{IF}} = ${params.rxIfKhz}\\text{ kHz}, \\quad B_{\\text{IF}} = ${params.rxIfBandwidthKhz}\\text{ kHz}, \\quad \\text{SNR}_{\\text{IF}} = ${ifSnrDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'IF BW', value: String(params.rxIfBandwidthKhz), unit: 'kHz' },
        { label: 'IF SNR', value: ifSnrDb.toFixed(1), unit: 'dB' },
        { label: 'IF Amp Gain', value: String(ifAmpGainDb), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Adjacent-channel selectivity achieved at fixed IF.' },
        { topicId: 'systems-and-filters', role: 'direct', note: 'Narrow bandpass frequency selectivity.' },
        { topicId: 'thermal-noise-figure', role: 'supporting', note: 'Defines noise bandwidth and later-stage NF contribution.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'IF Filtered', role: 'modulated', samples: ifFiltered }],
      timeWindowSamples: 1400,
      freqHz: s12Spec.freqHz,
      specTraces: [{ label: '|R_IF(f)|', role: 'modulated', magValues: s12Spec.magV }],
      specMaxFreqHz: 14000,
      bandwidthBracketHz: [simIfHz - ifHalfBwHz, simIfHz + ifHalfBwHz],
    },
    {
      index: 13,
      id: 'am-stage-13',
      shortLabel: 'AGC Loop',
      title: '13. Automatic Gain Control (AGC Feedback Loop)',
      section: 'receiver',
      purpose: 'Feedback control loop sensing detected signal strength to hold IF amplitude steady across fading and station distance.',
      inputSignalName: 'r_IF(t) + detected envelope V_det(t)',
      operationPerformed: params.agcEnabled
        ? 'Closed-loop feedback: V_det -> lowpass V_AGC(t) -> regulates RF/IF gain G_AGC(t)'
        : 'AGC disabled (open-loop unity gain — output swings with fading)',
      outputSignalName: 'Stabilized IF r_AGC(t)',
      formulaTex: `V_{\\text{AGC}}[n] = V_{\\text{AGC}}[n-1] + \\alpha(E_{\\text{det}} - E_{\\text{ref}}), \\quad G_{\\text{AGC}} = ${agcMeanGainDb >= 0 ? '+' : ''}${agcMeanGainDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'AGC State', value: params.agcEnabled ? 'ON (Closed Loop)' : 'OFF (Open)', unit: '' },
        { label: 'Mean Loop Gain', value: `${agcMeanGainDb >= 0 ? '+' : ''}${agcMeanGainDb.toFixed(1)}`, unit: 'dB' },
        { label: 'Output RMS', value: measureStageStats(agcOut).rmsV.toFixed(3), unit: 'V' },
      ],
      relatedTopics: [
        { topicId: 'am-broadcast-receiver', role: 'direct', note: 'Explains how AGC prevents audio volume swings during fading or station changes.' },
      ],
      builtInTheoryNote:
        'AGC is a closed-loop feedback system, not a linear filter: it rectifies/integrates the IF level into a slow control voltage V_AGC(t) that dynamically scales RF/IF amplifier gain.',
      timeAxisSec,
      timeTraces: [
        { label: 'IF Out (post-AGC)', role: 'modulated', samples: agcOut },
        { label: 'IF In (pre-AGC)', role: 'carrier', samples: ifFiltered, dashed: true },
      ],
      timeWindowSamples: 1400,
      freqHz: s13Spec.freqHz,
      specTraces: [{ label: '|R_AGC(f)|', role: 'modulated', magValues: s13Spec.magV }],
      specMaxFreqHz: 14000,
      extraVisualKind: 'agc-loop',
      extraVisualData: {
        timeAxisSec,
        controlVoltage: agcControlVoltage,
        gainHistory: agcGainHistory,
      },
    },
    {
      index: 14,
      id: 'am-stage-14',
      shortLabel: 'Envelope Detector',
      title: '14. Envelope Detector (Diode + RC + DC Block)',
      section: 'receiver',
      purpose: 'Extracts the baseband message from the positive AM envelope without a local carrier oscillator.',
      inputSignalName: 'Stabilized IF r_AGC(t)',
      operationPerformed: `Half-wave diode -> RC peak hold (RC = ${params.envelopeRcUs} μs) -> DC block`,
      outputSignalName: 'Detected envelope m̂_det(t)',
      formulaTex: `\\frac{1}{f_c} \\ll RC \\le \\frac{\\sqrt{1 - \\mu^2}}{2\\pi\\mu f_m} \\quad (\\text{sinusoid bound; speech/music need tighter margin})`,
      measurements: [
        { label: 'RC constant', value: String(params.envelopeRcUs), unit: 'μs' },
        { label: 'Sinusoid max RC', value: rcMaxUs.toFixed(0), unit: 'μs' },
        { label: 'Det regime', value: params.envelopeRcUs < 70 ? 'Ripple' : params.envelopeRcUs > 650 ? 'Diag. Clip' : 'Tracked', unit: '' },
      ],
      relatedTopics: [
        { topicId: 'conventional-am', role: 'direct', note: 'Diode rectifier, RC tracking bound, diagonal clipping, and over-modulation failure.' },
        { topicId: 'noise-in-am-dsb-ssb', role: 'direct', note: 'Pre- vs post-detection SNR and envelope detector threshold effect.' },
        { topicId: 'hilbert-complex-envelope', role: 'supporting', note: 'Relates real positive envelope to |a(t)| = sqrt(I² + Q²).' },
      ],
      warnings: isOvermodulated
        ? ['Over-modulation fold-over: envelope detection cannot track negative excursions (1 + μ m(t) < 0).']
        : params.envelopeRcUs > 650
        ? ['RC too large: capacitor discharges slower than falling envelope slopes (diagonal clipping).']
        : params.envelopeRcUs < 70
        ? ['RC too small: capacitor drops between IF carrier peaks, leaking carrier ripple into audio.']
        : undefined,
      timeAxisSec,
      timeTraces: [
        { label: 'RC Envelope', role: 'recovered', samples: rcEnvOut },
        { label: 'Half-wave Diode', role: 'carrier', samples: rectOut, dashed: true },
      ],
      timeWindowSamples: 1400,
      freqHz: s14Spec.freqHz,
      specTraces: [{ label: '|Env(f)|', role: 'recovered', magValues: s14Spec.magV }],
      specMaxFreqHz: 12000,
    },
    {
      index: 15,
      id: 'am-stage-15',
      shortLabel: 'Audio Amplifier',
      title: '15. Audio Amplifier',
      section: 'destination',
      purpose: 'Removes residual RF ripple via audio LPF and amplifies recovered baseband voltage to speaker drive level.',
      inputSignalName: 'DC-blocked envelope m̂_det(t)',
      operationPerformed: `Audio LPF + Volume gain (${params.audioVolumeGain.toFixed(2)}×)`,
      outputSignalName: 'Speaker drive v_spk(t) [V]',
      formulaTex: `v_{\\text{spk}}(t) = G_{\\text{vol}} \\cdot \\text{LPF}\\{v_{\\text{env}}(t) - \\overline{v_{\\text{env}}}\\}`,
      measurements: [
        { label: 'Volume gain', value: params.audioVolumeGain.toFixed(2), unit: '×' },
        { label: 'Drive RMS', value: measureStageStats(audioAmpOut).rmsV.toFixed(3), unit: 'V' },
      ],
      relatedTopics: [
        { topicId: 'am-broadcast-receiver', role: 'direct', note: 'Final baseband amplification stage driving the listener transducer.' },
        { topicId: 'systems-and-filters', role: 'supporting', note: 'Post-detection audio lowpass filtering.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Audio Amp Out', role: 'recovered', samples: audioAmpOut }],
      freqHz: s15Spec.freqHz,
      specTraces: [{ label: '|V_spk(f)|', role: 'recovered', magValues: s15Spec.magV }],
      specMaxFreqHz: 6000,
    },
    {
      index: 16,
      id: 'am-stage-16',
      shortLabel: 'Loudspeaker',
      title: '16. Loudspeaker (Destination)',
      section: 'destination',
      purpose: 'Converts recovered electrical voltage back into audible acoustic sound waves at the listener.',
      inputSignalName: 'v_spk(t) [V]',
      operationPerformed: 'Electro-acoustic transduction',
      outputSignalName: 'Recovered acoustic pressure p̂(t) [Pa]',
      formulaTex: `\\text{SNR}_{\\text{out}} = ${beforeAfter.outputSnrDb.toFixed(1)}\\text{ dB}, \\quad \\text{Distortion} = ${beforeAfter.distortionPct.toFixed(1)}\\%`,
      measurements: [
        { label: 'Output SNR', value: beforeAfter.outputSnrDb.toFixed(1), unit: 'dB' },
        { label: 'Distortion', value: beforeAfter.distortionPct.toFixed(1), unit: '%' },
        { label: 'Correlation', value: beforeAfter.correlation.toFixed(3), unit: '' },
      ],
      relatedTopics: [
        { topicId: 'communication-system', role: 'direct', note: 'Final destination transducer completing the end-to-end communication chain.' },
        { topicId: 'comparing-schemes', role: 'direct', note: 'Evaluates recovered AM quality against noise and modulation efficiency.' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Recovered Sound', role: 'recovered', samples: speakerAcousticOut },
        { label: 'Original Source', role: 'theory', samples: acousticPa, dashed: true },
      ],
      freqHz: s16Spec.freqHz,
      specTraces: [
        { label: '|P̂(f)| Recovered', role: 'recovered', magValues: s16Spec.magV },
        { label: '|P(f)| Original', role: 'theory', magValues: s1Spec.magV, dashed: true },
      ],
      specMaxFreqHz: 6000,
    },
  ];

  const topicAccount = buildTopicAccountEntries(stages, AM_OTHER_SYSTEM_TOPIC_MAP);

  return {
    systemId: 'am-broadcast',
    systemTitle: 'AM Radio Broadcast',
    realCarrierLabel: `${realTxCarrierKhz.toFixed(1)} kHz MW`,
    realChannelSpacingLabel: `${channelSpacingKhz} kHz (${params.regionPreset === 'itu-r1-9khz' ? 'ITU R1/R3' : 'ITU R2'})`,
    realIfLabel: `${params.rxIfKhz} kHz (${params.rxLoInjection === 'high-side' ? 'High' : 'Low'}-side LO)`,
    realModulationSummary: `AM μ = ${effectiveMu.toFixed(2)}, η = ${amEfficiencyPct.toFixed(1)}%, B_T ≈ ${((2 * effectiveAudioBwHz) / 1000).toFixed(1)} kHz`,
    simSampleRateHz: sampleRateHz,
    simDurationMs: Number(((n / sampleRateHz) * 1000).toFixed(2)),
    stages,
    linkLevels: linkCalc.nodes,
    inputThermalNoiseDbm: linkCalc.inputThermalNoiseDbm,
    totalCascadeNfDb: linkCalc.totalCascadeNfDb,
    finalRfSnrDb: linkCalc.finalSnrDb,
    demodOutputSnrDb: beforeAfter.outputSnrDb,
    propagationModelNote:
      'Educational Medium-Wave propagation model: combines distance- and frequency-dependent ground-wave attenuation with a daytime D-layer absorbed vs nighttime E/F-layer reflected sky-wave path, plus atmospheric/man-made ambient noise and Friis receiver NF cascade.',
    beforeAfter,
    iqView: {
      timeAxisSec,
      iSamples: iqI,
      qSamples: iqQ,
      amplitudeEnv: iqEnv,
      phaseRad: iqPhase,
      maxRangeV: iqMaxRange * 1.15,
      summaryNote:
        'For AM, the complex envelope a(t) = I(t) + jQ(t) stays near the real axis (Q ≈ 0 when carrier phase error is zero), and |a(t)| = √(I²+Q²) equals Ac|1 + μ m(t)|.',
    },
    topicAccount,
    audioPlaybackSampleRateHz: 44100,
    originalAudioLeft: buildAudiblePreviewBuffer(acousticPa, sampleRateHz, 44100, 1.6),
    recoveredAudioLeft: buildAudiblePreviewBuffer(speakerAcousticOut, sampleRateHz, 44100, 1.6),
  };
}

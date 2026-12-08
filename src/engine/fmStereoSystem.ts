import { computeHilbertTransform, fillGaussianNoise } from './dsp';
import { computeStageSpectrum } from './amplitudeModulation';
import { besselJn } from './angleModulation';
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

export type FmRegionPreset = 'americas-75us-200khz' | 'europe-50us-100khz';
export type FmTxArchitecture = 'direct-vco' | 'armstrong-indirect';
export type FmDemodMethod = 'discriminator' | 'pll';
export type FmLoInjection = 'high-side' | 'low-side';
export type FmStereoProgramMode = 'stereo-music' | 'mono-speech' | 'left-only' | 'right-only' | 'audio-file';

export interface FmStereoParams {
  regionPreset: FmRegionPreset;
  programMode: FmStereoProgramMode;
  followSignalTone: boolean;
  toneFreqLeftHz: number;
  toneFreqRightHz: number;
  messageAmpV: number;
  stereoEnabled: boolean;
  emphasisUs: 0 | 50 | 75;
  txArchitecture: FmTxArchitecture;
  armstrongMultiplierN: number; // 4..24 for indirect FM
  txCarrierMhz: number; // 87.5..108.0 MHz
  peakDeviationKhz: number; // 15..75 kHz
  txPowerKw: number; // 0.5..100 kW
  txFeederLossDb: number;
  txAntennaGainDbi: number;
  distanceKm: number; // 1..150 km
  terrainShadowLossDb: number; // 0..28 dB terrain/building diffraction
  multipathDepthDb: number; // 0..14 dB
  envNoiseLevel: number; // 1..10
  interfererEnabled: boolean;
  interfererOffsetKhz: number; // 0 or 100/200 kHz
  interfererLevelDbRel: number;
  rxDialMhz: number;
  rxAntennaGainDbi: number;
  rxFeederLossDb: number;
  rxSelectivity: number;
  rxLoInjection: FmLoInjection;
  rxIfMhz: number; // editable typical 10.7 MHz
  rxIfBandwidthKhz: number; // 90..280 kHz
  limiterEnabled: boolean;
  demodMethod: FmDemodMethod;
  phaseError38kDeg: number; // -60..+60 deg
  audioVolumeGain: number;
  customAudioLeft?: Float32Array | null;
  customAudioRight?: Float32Array | null;
}

export const DEFAULT_FM_STEREO_PARAMS: FmStereoParams = {
  regionPreset: 'americas-75us-200khz',
  programMode: 'stereo-music',
  followSignalTone: false,
  toneFreqLeftHz: 950,
  toneFreqRightHz: 1425,
  messageAmpV: 1.0,
  stereoEnabled: true,
  emphasisUs: 75,
  txArchitecture: 'direct-vco',
  armstrongMultiplierN: 12,
  txCarrierMhz: 98.1,
  peakDeviationKhz: 75,
  txPowerKw: 50,
  txFeederLossDb: 1.2,
  txAntennaGainDbi: 3.0,
  distanceKm: 28,
  terrainShadowLossDb: 4.0,
  multipathDepthDb: 2.0,
  envNoiseLevel: 2.2,
  interfererEnabled: true,
  interfererOffsetKhz: 200,
  interfererLevelDbRel: -10,
  rxDialMhz: 98.1,
  rxAntennaGainDbi: 2.15,
  rxFeederLossDb: 0.8,
  rxSelectivity: 0.8,
  rxLoInjection: 'high-side',
  rxIfMhz: 10.7,
  rxIfBandwidthKhz: 200,
  limiterEnabled: true,
  demodMethod: 'discriminator',
  phaseError38kDeg: 0,
  audioVolumeGain: 1.0,
  customAudioLeft: null,
  customAudioRight: null,
};

export const FM_STAGE_DESCRIPTORS: StageDescriptor[] = [
  {
    index: 1,
    id: 'fm-stage-1',
    shortLabel: 'Studio Source L/R',
    title: '1. Studio Audio Source (Left & Right)',
    section: 'source',
    purpose: 'Supplies independent Left and Right acoustic stereo program channels.',
    relatedTopics: [
      { topicId: 'communication-system', role: 'direct', note: 'Dual-channel information source at origin of FM stereo chain.' },
      { topicId: 'signals-and-spectra', role: 'direct', note: 'Time waveforms and baseband spectra of Left and Right channels.' },
    ],
  },
  {
    index: 2,
    id: 'fm-stage-2',
    shortLabel: 'Microphones L/R',
    title: '2. Microphones (Left & Right)',
    section: 'source',
    purpose: 'Transduces Left and Right acoustic pressure waves into matched electrical voltages.',
    relatedTopics: [
      { topicId: 'communication-system', role: 'supporting', note: 'Dual input transducers feeding studio audio processing.' },
    ],
  },
  {
    index: 3,
    id: 'fm-stage-3',
    shortLabel: 'Pre-emphasis L/R',
    title: '3. Audio Processing & Pre-emphasis (15 kHz LPF + τ)',
    section: 'transmitter',
    purpose: 'Band-limits L & R to 15 kHz and boosts high audio frequencies so receiver de-emphasis can attenuate parabolic f² FM noise.',
    relatedTopics: [
      { topicId: 'pre-emphasis-de-emphasis', role: 'direct', note: 'Applies 50/75 μs high-frequency boost before multiplexing.' },
      { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Strict 15 kHz baseband cutoff preserves guard band around 19 kHz pilot.' },
      { topicId: 'systems-and-filters', role: 'supporting', note: 'First-order high-shelf pre-emphasis filter transfer function.' },
    ],
  },
  {
    index: 4,
    id: 'fm-stage-4',
    shortLabel: 'Stereo MPX Encoder',
    title: '4. Stereo Multiplex (MPX) Encoder',
    section: 'transmitter',
    purpose: 'Combines L+R mono baseband, 19 kHz pilot tone, and DSB-SC suppressed-carrier L−R on 38 kHz for backward-compatible mono + stereo.',
    relatedTopics: [
      { topicId: 'dsb-sc', role: 'direct', note: 'L−R modulates 38 kHz as true suppressed-carrier DSB-SC (no 38 kHz carrier peak).' },
      { topicId: 'why-modulate', role: 'direct', note: 'Frequency-multiplexes L+R, 19 kHz pilot, and 23–53 kHz DSB-SC inside one composite signal.' },
      { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: 'Standard Zenith-GE stereo MPX composite spectrum.' },
    ],
  },
  {
    index: 5,
    id: 'fm-stage-5',
    shortLabel: 'FM Exciter',
    title: '5. FM Exciter (Direct VCO / Indirect Armstrong)',
    section: 'transmitter',
    purpose: 'Translates MPX voltage into instantaneous carrier frequency deviation with constant envelope.',
    relatedTopics: [
      { topicId: 'pm-and-fm', role: 'direct', note: 'Instantaneous frequency fi(t) = fc + kf·m(t) and constant amplitude Ac.' },
      { topicId: 'fm-spectrum-bandwidth', role: 'direct', note: 'Bessel Jn(β) sidebands and Carson bandwidth 2(Δf + W_mpx).' },
      { topicId: 'fm-generation', role: 'direct', note: 'Direct VCO modulation vs Indirect Armstrong NBFM + frequency multiplier.' },
    ],
  },
  {
    index: 6,
    id: 'fm-stage-6',
    shortLabel: 'Class-C PA + Filter',
    title: '6. RF Power Amplifier, Harmonic Filter & Feeder',
    section: 'transmitter',
    purpose: 'Amplifies FM with a highly efficient nonlinear Class-C PA (constant envelope avoids AM distortion) and strips harmonics.',
    relatedTopics: [
      { topicId: 'pm-and-fm', role: 'direct', note: 'Constant envelope lets nonlinear high-efficiency Class-C PAs operate distortion-free.' },
      { topicId: 'systems-and-filters', role: 'supporting', note: 'Harmonic filter cleans PA saturation harmonics.' },
      { topicId: 'channel-link-budget', role: 'supporting', note: 'Includes transmitter feeder loss in link budget.' },
    ],
  },
  {
    index: 7,
    id: 'fm-stage-7',
    shortLabel: 'TX Antenna',
    title: '7. Transmitting Antenna (VHF FM)',
    section: 'transmitter',
    purpose: 'Radiates VHF FM waves efficiently via compact half-wave (~1.5 m) dipole/bay elements.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'At ~98 MHz, a half-wave dipole is only ~1.5 m long.' },
      { topicId: 'channel-link-budget', role: 'direct', note: 'Adds TX antenna gain to yield ERP.' },
    ],
  },
  {
    index: 8,
    id: 'fm-stage-8',
    shortLabel: 'VHF Propagation',
    title: '8. Propagation Channel (VHF LOS + Terrain + Multipath)',
    section: 'channel',
    purpose: 'Models VHF line-of-sight spreading, terrain shadowing, multipath fading, noise, and interference.',
    relatedTopics: [
      { topicId: 'channel-link-budget', role: 'direct', note: 'Computes VHF free-space path loss and terrain link margin.' },
      { topicId: 'random-signals-noise', role: 'direct', note: 'Injects additive Gaussian channel noise.' },
    ],
  },
  {
    index: 9,
    id: 'fm-stage-9',
    shortLabel: 'RX Antenna',
    title: '9. Receiving Antenna (87.5–108 MHz Band)',
    section: 'receiver',
    purpose: 'Captures all VHF FM broadcast stations (FDM), noise, and image signals at the receiver.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'Shows multiple FM channels separated across 87.5–108 MHz.' },
      { topicId: 'signals-and-spectra', role: 'direct', note: 'Multi-station wideband RF spectrum.' },
    ],
  },
  {
    index: 10,
    id: 'fm-stage-10',
    shortLabel: 'RF Front End',
    title: '10. RF Front End (Tuned BPF + VHF LNA)',
    section: 'receiver',
    purpose: 'Amplifies weak VHF signals with low noise figure while rejecting image frequencies 21.4 MHz away.',
    relatedTopics: [
      { topicId: 'thermal-noise-figure', role: 'direct', note: 'First-stage LNA noise figure sets VHF receiver sensitivity.' },
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Suppresses f_img = f_c ± 21.4 MHz before mixing.' },
    ],
  },
  {
    index: 11,
    id: 'fm-stage-11',
    shortLabel: 'Mixer & LO',
    title: '11. Mixer & Local Oscillator (10.7 MHz Superhet)',
    section: 'receiver',
    purpose: 'Down-converts the tuned FM station to the standard 10.7 MHz IF.',
    relatedTopics: [
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'LO tracking and image relationship for 10.7 MHz VHF IF.' },
      { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: 'Standard 10.7 MHz FM broadcast front-end conversion.' },
    ],
  },
  {
    index: 12,
    id: 'fm-stage-12',
    shortLabel: 'IF Filter & Amp',
    title: '12. IF Filter & Amplifier (10.7 MHz)',
    section: 'receiver',
    purpose: 'Isolates the wanted FM channel’s Carson bandwidth from adjacent stations and wideband noise.',
    relatedTopics: [
      { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: '10.7 MHz IF bandpass selectivity sized for stereo Carson BW.' },
      { topicId: 'systems-and-filters', role: 'direct', note: 'Bandpass filter trade-off between adjacent rejection and FM sideband clipping.' },
    ],
  },
  {
    index: 13,
    id: 'fm-stage-13',
    shortLabel: 'Amplitude Limiter',
    title: '13. Hard Amplitude Limiter',
    section: 'receiver',
    purpose: 'Strips envelope amplitude variations and AM noise spikes while preserving FM zero-crossings; breaks down below ~10 dB CNR threshold.',
    relatedTopics: [
      { topicId: 'fm-demodulation', role: 'direct', note: 'Hard limiting isolates angle modulation from amplitude interference.' },
      { topicId: 'noise-in-fm', role: 'direct', note: 'Explains why limiting removes AM noise above threshold yet fails when noise phase-captures below ~10 dB CNR.' },
    ],
  },
  {
    index: 14,
    id: 'fm-stage-14',
    shortLabel: 'FM Demodulator',
    title: '14. FM Demodulator (Discriminator / PLL)',
    section: 'receiver',
    purpose: 'Converts instantaneous frequency deviation Δf(t) back into the composite MPX voltage; output noise PSD grows parabolically as f².',
    relatedTopics: [
      { topicId: 'fm-demodulation', role: 'direct', note: 'Compares frequency discriminator against closed-loop PLL frequency tracking.' },
      { topicId: 'noise-in-fm', role: 'direct', note: 'Explains parabolic f² noise PSD causing higher noise in the 23–53 kHz stereo band.' },
      { topicId: 'hilbert-complex-envelope', role: 'direct', note: 'Analytic phase differentiation extracts instantaneous frequency deviation.' },
    ],
  },
  {
    index: 15,
    id: 'fm-stage-15',
    shortLabel: 'Stereo Decoder',
    title: '15. Stereo Decoder (19 kHz Lock + 38 kHz L−R + Matrix)',
    section: 'receiver',
    purpose: 'Locks onto the 19 kHz pilot, doubles to regenerate 38 kHz, synchronously demodulates L−R, and separates L and R via sum/difference matrix.',
    relatedTopics: [
      { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: 'Pilot phase lock, 38 kHz DSB-SC synchronous detection, and L/R separation matrix.' },
      { topicId: 'dsb-sc', role: 'direct', note: 'Demonstrates cos(φ) attenuation and crosstalk from subcarrier phase error.' },
    ],
  },
  {
    index: 16,
    id: 'fm-stage-16',
    shortLabel: 'De-emphasis L/R',
    title: '16. De-emphasis Network (τ)',
    section: 'receiver',
    purpose: 'Applies the inverse lowpass H_de(f) = 1/(1 + j f/fc) to restore flat audio while cutting high-frequency triangular FM noise.',
    relatedTopics: [
      { topicId: 'pre-emphasis-de-emphasis', role: 'direct', note: 'Restores flat signal response while suppressing high-frequency FM noise.' },
      { topicId: 'systems-and-filters', role: 'supporting', note: 'First-order RC lowpass de-emphasis pole.' },
    ],
  },
  {
    index: 17,
    id: 'fm-stage-17',
    shortLabel: 'Stereo Speakers L/R',
    title: '17. Audio Amplifiers & Stereo Loudspeakers (L & R)',
    section: 'destination',
    purpose: 'Amplifies and reproduces independent Left and Right recovered stereo audio channels for the listener.',
    relatedTopics: [
      { topicId: 'communication-system', role: 'direct', note: 'Stereo destination transducers completing the end-to-end broadcast system.' },
      { topicId: 'comparing-schemes', role: 'direct', note: 'Contrasts WBFM SNR improvement against bandwidth expansion.' },
    ],
  },
];

export const FM_OTHER_SYSTEM_TOPIC_MAP: Record<
  string,
  { systemName: string; roleDescription: string }
> = {
  'conventional-am': {
    systemName: 'AM Radio Broadcast (Stages 5 & 14)',
    roleDescription: 'Full-carrier envelope modulation is used in MW AM broadcast rather than constant-envelope FM.',
  },
  ssb: {
    systemName: 'HF Voice Radio (SSB) — Part 2',
    roleDescription: 'Single-sideband voice minimizes HF bandwidth rather than using wideband FM deviation.',
  },
  vsb: {
    systemName: 'Analog Television Broadcast — Part 2',
    roleDescription: 'Vestigial sideband carries analog TV luminance video while FM carries TV audio.',
  },
  'am-broadcast-receiver': {
    systemName: 'AM Radio Broadcast (Stages 9–16)',
    roleDescription: '455 kHz MW AM receiver with AGC and diode envelope detector (replaced here by 10.7 MHz FM limiter/discriminator).',
  },
  'noise-in-am-dsb-ssb': {
    systemName: 'AM Radio Broadcast (Stage 14) / HF SSB',
    roleDescription: 'Envelope threshold and synchronous DSB/SSB noise figure of merit apply to amplitude modulation schemes.',
  },
  'audio-video-system': {
    systemName: 'Whole System Media Pipeline (Audio & Video)',
    roleDescription: 'Interactive side-by-side comparison of AM/DSB-SC/SSB/VSB/FM across real audio and scanline video.',
  },
  'rtl-sdr': {
    systemName: 'Real Signals (RTL-SDR Receiver)',
    roleDescription: 'Live WebUSB & recorded 88–108 MHz FM broadcast signals showing the 19 kHz pilot and arctangent demodulator.',
  },
};

function mapRealFmMhzToSimHz(freqMhz: number): number {
  // Maps 87.5..108.0 MHz onto 210,000..255,000 Hz cleanly below 972,800 Hz Nyquist (1,945,600 Hz sample rate)
  const clamped = Math.max(85, Math.min(112, freqMhz));
  const raw = 210000 + ((clamped - 87.5) / (108 - 87.5)) * 45000;
  return Math.round(raw / 118.75) * 118.75;
}

function demodulateFmDiscriminator(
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

function demodulateFmPll(
  rfSamples: Float32Array,
  sampleRateHz: number,
  centerHz: number,
  invertPolarity: boolean,
): Float32Array {
  // Complex-baseband 2nd-order PLL operating on analytic IF envelope (zero 2*f_IF ripple)
  const n = rfSamples.length;
  const hilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(rfSamples, hilb, wRe, wIm);

  const dt = 1 / sampleRateHz;
  const out = new Float32Array(n);

  // Natural bandwidth wn ~ 2*pi*110 kHz tracks 53 kHz MPX cleanly without steady-state lag
  const wn = 2 * Math.PI * 110000;
  const zeta = 0.72;
  const kp = 2 * zeta * wn;
  const ki = wn * wn;

  let vcoPhase = 0;
  let integrator = 0;
  for (let i = 0; i < n; i++) {
    const carrierAng = 2 * Math.PI * centerHz * (i * dt);
    // Analytic baseband I + jQ relative to centerHz
    const c = Math.cos(carrierAng);
    const s = Math.sin(carrierAng);
    const iBb = rfSamples[i] * c + hilb[i] * s;
    const qBb = hilb[i] * c - rfSamples[i] * s;

    // Complex phase detector error: arg( (I + jQ) * e^{-j*vcoPhase} )
    const cv = Math.cos(vcoPhase);
    const sv = Math.sin(vcoPhase);
    const rotI = iBb * cv + qBb * sv;
    const rotQ = qBb * cv - iBb * sv;
    const phaseErr = Math.atan2(rotQ, rotI);

    integrator += ki * phaseErr * dt;
    const freqRadPerSec = kp * phaseErr + integrator;
    vcoPhase += freqRadPerSec * dt;
    const freqOffsetHz = freqRadPerSec / (2 * Math.PI);
    out[i] = invertPolarity ? -freqOffsetHz : freqOffsetHz;
  }
  return out;
}

export function evaluateFmStereoSystem(
  params: FmStereoParams = DEFAULT_FM_STEREO_PARAMS,
): EndToEndSystemResult {
  // Exact bin spacing df = 118.75 Hz -> 19,000 Hz = bin 160, 38,000 Hz = bin 320, Nyquist = 972,800 Hz
  const n = 16384;
  const sampleRateHz = 1945600;
  const dt = 1 / sampleRateHz;
  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

  const channelSpacingKhz = params.regionPreset === 'europe-50us-100khz' ? 100 : 200;
  const mpxMaxAudioHz = 15000;
  const pilotHz = 19000;
  const subCarrierHz = 38000;

  // --------------------------------------------------------------------------
  // STAGE 1: Studio Source (Independent Left & Right Channels)
  // --------------------------------------------------------------------------
  const srcKind: EndToEndMediaSource =
    params.followSignalTone
      ? 'test-tone'
      : params.programMode === 'audio-file'
      ? 'audio-file'
      : params.programMode === 'mono-speech'
      ? 'speech'
      : 'music';

  const leftAcoustic = new Float32Array(n);
  const rightAcoustic = new Float32Array(n);

  if (params.programMode === 'left-only') {
    const l = synthesizeProgramSignal({
      sourceKind: 'test-tone',
      followSignalTone: true,
      sampleCount: n,
      sampleRateHz,
      toneFreqHz: params.toneFreqLeftHz,
      amplitudeV: params.messageAmpV,
      channel: 'left',
    });
    leftAcoustic.set(l);
  } else if (params.programMode === 'right-only') {
    const r = synthesizeProgramSignal({
      sourceKind: 'test-tone',
      followSignalTone: true,
      sampleCount: n,
      sampleRateHz,
      toneFreqHz: params.toneFreqRightHz,
      amplitudeV: params.messageAmpV,
      channel: 'right',
    });
    rightAcoustic.set(r);
  } else {
    const l = synthesizeProgramSignal({
      sourceKind: srcKind,
      followSignalTone: params.followSignalTone,
      sampleCount: n,
      sampleRateHz,
      toneFreqHz: params.toneFreqLeftHz,
      amplitudeV: params.messageAmpV,
      channel: 'left',
      customSamples: params.customAudioLeft,
    });
    const r =
      params.programMode === 'mono-speech' && !params.followSignalTone
        ? l
        : synthesizeProgramSignal({
            sourceKind: srcKind,
            followSignalTone: params.followSignalTone,
            sampleCount: n,
            sampleRateHz,
            toneFreqHz: params.toneFreqRightHz,
            amplitudeV: params.messageAmpV,
            channel: 'right',
            customSamples: params.customAudioRight ?? params.customAudioLeft,
          });
    leftAcoustic.set(l);
    rightAcoustic.set(r);
  }

  // --------------------------------------------------------------------------
  // STAGE 2: Microphones (L & R Acoustic Pa -> Electrical V)
  // --------------------------------------------------------------------------
  const micGain = 1.1;
  const leftMicV = new Float32Array(n);
  const rightMicV = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    leftMicV[i] = leftAcoustic[i] * micGain;
    rightMicV[i] = rightAcoustic[i] * micGain;
  }

  // --------------------------------------------------------------------------
  // STAGE 3: Audio Processing & Pre-emphasis (15 kHz LPF + Limiter + 50/75 us)
  // --------------------------------------------------------------------------
  const fEmphHz = params.emphasisUs > 0 ? 1e6 / (2 * Math.PI * params.emphasisUs) : 1e9;
  const applyPreEmph = (sig: Float32Array) => {
    const lp = applySimpleButterworthLp(sig, sampleRateHz, mpxMaxAudioHz, 8);
    if (params.emphasisUs === 0) return lp;
    return applyFrequencyDomainFilter(lp, sampleRateHz, (f) => {
      const r = f / fEmphHz;
      // Gentle ultrasonic cap above 18 kHz prevents unbounded numerical noise boost
      const cap = Math.abs(f) <= 16500 ? 1 : 16500 / Math.max(16500, Math.abs(f));
      return { re: cap, im: r * cap };
    });
  };

  const leftPre = applyPreEmph(leftMicV);
  const rightPre = applyPreEmph(rightMicV);

  // --------------------------------------------------------------------------
  // STAGE 4: Stereo Multiplex (MPX) Encoder
  // --------------------------------------------------------------------------
  // x_MPX(t) = 0.45*(L+R) + 0.09*cos(2π·19k·t) + 0.45*(L-R)*cos(2π·38k·t)
  // Zero 38 kHz carrier! Pilot only present when stereoEnabled is true.
  const mpxSignal = new Float32Array(n);
  const sumLrSignal = new Float32Array(n);
  const diffSubcarrierSignal = new Float32Array(n);
  let mpxPeak = 1e-6;
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const sumLr = 0.5 * (leftPre[i] + rightPre[i]);
    const diffLr = 0.5 * (leftPre[i] - rightPre[i]);
    sumLrSignal[i] = 0.9 * sumLr;
    const sc = params.stereoEnabled ? 0.9 * diffLr * Math.cos(2 * Math.PI * subCarrierHz * t) : 0;
    diffSubcarrierSignal[i] = sc;
    const pilot = params.stereoEnabled ? 0.14 * Math.cos(2 * Math.PI * pilotHz * t) : 0;
    const v = 0.9 * sumLr + pilot + sc;
    mpxSignal[i] = v;
    if (Math.abs(v) > mpxPeak) mpxPeak = Math.abs(v);
  }

  // Verify 38 kHz suppressed carrier in MPX spectrum
  const mpxSpec = computeStageSpectrum(mpxSignal, sampleRateHz);
  const bin19k = Math.round(pilotHz / (sampleRateHz / n));
  const bin38k = Math.round(subCarrierHz / (sampleRateHz / n));
  const pilotMag = mpxSpec.magV[bin19k] ?? 0;
  const subCarrierLeakMag = mpxSpec.magV[bin38k] ?? 0;

  // --------------------------------------------------------------------------
  // STAGE 5: FM Exciter / Modulator (Direct VCO vs Indirect Armstrong)
  // --------------------------------------------------------------------------
  const simTxCarrierHz = mapRealFmMhzToSimHz(params.txCarrierMhz);
  // Scaled simulation deviation so Carson spectrum stays comfortably inside [30k .. 280k Hz]
  const simPeakDevHz = Math.max(4800, Math.min(26000, params.peakDeviationKhz * 320));
  const carrierAmpV = 1.5;

  const fmModulated = new Float32Array(n);
  const instFreqOffsetHz = new Float32Array(n);

  // Normalized MPX integral for instantaneous phase
  let phaseIntegral = 0;
  const armstrongN = Math.max(4, Math.min(24, Math.round(params.armstrongMultiplierN)));
  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const mNorm = mpxSignal[i] / Math.max(1e-6, mpxPeak);
    if (i > 0) {
      const mPrev = mpxSignal[i - 1] / Math.max(1e-6, mpxPeak);
      phaseIntegral += 0.5 * (mNorm + mPrev) * dt;
    }
    const targetPhaseRad = 2 * Math.PI * simPeakDevHz * phaseIntegral;

    if (params.txArchitecture === 'armstrong-indirect') {
      // Indirect Armstrong synthesis:
      // 1) NBFM modulator runs at very small phase index Δφ_nb <= 0.25 rad (via ×M_total multiplier chain)
      // 2) Nonlinear frequency-multiplier chain (×6 × armstrongN) scales carrier and phase deviation to WBFM
      const totalMult = armstrongN * 12;
      const narrowPhi = targetPhaseRad / totalMult;
      const phiReconstructed = totalMult * Math.atan2(narrowPhi, 1);
      fmModulated[i] = carrierAmpV * Math.cos(2 * Math.PI * simTxCarrierHz * t + phiReconstructed);
      instFreqOffsetHz[i] = simPeakDevHz * (mNorm / (1 + narrowPhi * narrowPhi));
    } else {
      fmModulated[i] = carrierAmpV * Math.cos(2 * Math.PI * simTxCarrierHz * t + targetPhaseRad);
      instFreqOffsetHz[i] = simPeakDevHz * mNorm;
    }
  }

  const mpxTopFreqKhz = params.stereoEnabled ? 53 : 15;
  const carsonBwKhz = 2 * (params.peakDeviationKhz + mpxTopFreqKhz);
  const toneRefHz = params.toneFreqLeftHz;
  const betaTone = params.peakDeviationKhz / Math.max(0.1, toneRefHz / 1000);
  const betaMpx = params.peakDeviationKhz / mpxTopFreqKhz;

  // Bessel spectral bars J_n(betaTone) for Stage 5 visualization
  const besselOrders: number[] = [];
  const besselMags: number[] = [];
  const maxBesselOrder = Math.min(12, Math.max(5, Math.ceil(betaMpx * 4 + 4)));
  for (let k = -maxBesselOrder; k <= maxBesselOrder; k++) {
    besselOrders.push(k);
    besselMags.push(Math.abs(besselJn(k, Math.min(14, betaMpx * 3.5))));
  }

  // --------------------------------------------------------------------------
  // STAGE 6: RF Power Amplifier (Class-C Saturated Constant-Envelope) + Feeder
  // --------------------------------------------------------------------------
  const txFeederGain = Math.pow(10, -params.txFeederLossDb / 20);
  // Nonlinear Class-C saturation clips peaks cleanly, then harmonic BPF keeps fundamental carrier!
  const saturatedPa = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    saturatedPa[i] = 1.45 * Math.tanh(fmModulated[i] * 1.8);
  }
  const txFilterHalfBw = 110000;
  const txFiltered = applyFrequencyDomainFilter(saturatedPa, sampleRateHz, (f) => {
    const d = Math.abs(Math.abs(f) - simTxCarrierHz) / txFilterHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  });
  for (let i = 0; i < n; i++) txFiltered[i] *= txFeederGain;

  const txPowerDbm = 10 * Math.log10(Math.max(0.1, params.txPowerKw) * 1e6);

  // --------------------------------------------------------------------------
  // STAGE 7: Transmitting Antenna (VHF Half-Wave Dipole / Bay)
  // --------------------------------------------------------------------------
  const lambdaM = C_LIGHT_M_S / (Math.max(30, params.txCarrierMhz) * 1e6);
  const halfWaveM = lambdaM / 2;
  const erpKw = params.txPowerKw * Math.pow(10, (params.txAntennaGainDbi - params.txFeederLossDb) / 10);
  const txAntVoltGain = Math.pow(10, params.txAntennaGainDbi / 20);
  const txAntennaWave = new Float32Array(n);
  for (let i = 0; i < n; i++) txAntennaWave[i] = txFiltered[i] * txAntVoltGain;
  const txPolar = buildAntennaPolarPattern('half-wave-dipole', 1);

  // --------------------------------------------------------------------------
  // STAGE 8: Propagation Channel (VHF LOS FSPL + Terrain Shadowing + Multipath)
  // --------------------------------------------------------------------------
  const distKm = Math.max(0.5, params.distanceKm);
  const fsplDb = 20 * Math.log10((4 * Math.PI * distKm * 1000) / lambdaM);
  const effectivePathLossDb = fsplDb + params.terrainShadowLossDb + params.multipathDepthDb;

  const rxBandHz = Math.max(40000, params.rxIfBandwidthKhz * 1000);
  const ktbRxDbm = 10 * Math.log10(K_BOLTZMANN * 290 * rxBandHz * 1000);
  const externalVhfNoiseDbm = ktbRxDbm + 4 + params.envNoiseLevel * 2.2;

  const rxLnaGainDb = 18;
  const rxLnaNfDb = 2.0;
  const mixerGainDb = -6.5;
  const mixerNfDb = 7.0;
  const ifAmpGainDb = 44;
  const ifAmpNfDb = 4.0;

  const linkCalc = computeLinkAndFriisCascade({
    initialPowerDbm: txPowerDbm,
    bandwidthHz: rxBandHz,
    rfCascadeStartIdx: 5,
    stages: [
      { stageName: 'TX Out', gainDb: 0, nfDb: 0, note: `${params.txPowerKw.toFixed(1)} kW Class-C PA` },
      { stageName: 'TX Feeder', gainDb: -params.txFeederLossDb, nfDb: 0, note: 'Coax / combiner loss' },
      { stageName: 'TX Ant', gainDb: params.txAntennaGainDbi, nfDb: 0, note: `λ/2 ≈ ${halfWaveM.toFixed(2)} m` },
      {
        stageName: 'VHF Channel',
        gainDb: -effectivePathLossDb,
        nfDb: 0,
        externalNoiseDbm: externalVhfNoiseDbm,
        note: `FSPL ${fsplDb.toFixed(1)} + terrain ${params.terrainShadowLossDb.toFixed(1)} dB`,
      },
      {
        stageName: 'RX Ant',
        gainDb: params.rxAntennaGainDbi - params.rxFeederLossDb,
        nfDb: 0,
        note: 'Dipole/whip + coax',
      },
      { stageName: 'RF Front', gainDb: rxLnaGainDb, nfDb: rxLnaNfDb, note: 'VHF bandpass + LNA' },
      { stageName: 'Mixer', gainDb: mixerGainDb, nfDb: mixerNfDb, note: 'Superhet 10.7 MHz mixer' },
      { stageName: 'IF Amp', gainDb: ifAmpGainDb, nfDb: ifAmpNfDb, note: `IF BW ${params.rxIfBandwidthKhz} kHz` },
    ],
  });

  const rxPortSnrDb = linkCalc.finalSnrDb;
  const refRxRmsV = Math.max(0.08, Math.min(2.2, 0.9 * Math.pow(10, (rxPortSnrDb - 30) / 42)));
  const wantedTxRms = Math.sqrt(Math.max(1e-9, computeSamplePowerW(txAntennaWave)));
  const channelSignalScale = refRxRmsV / wantedTxRms;
  const channelNoiseRmsV = refRxRmsV / Math.pow(10, Math.max(-4, Math.min(50, rxPortSnrDb)) / 20);

  const channelWanted = new Float32Array(n);
  const channelNoise = new Float32Array(n);
  fillGaussianNoise(channelNoise, channelNoiseRmsV, 808, 0);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const multipathDip =
      params.multipathDepthDb > 0.5
        ? 1 - 0.22 * Math.min(1, params.multipathDepthDb / 12) * (1 - Math.cos(2 * Math.PI * 240 * t))
        : 1;
    channelWanted[i] = txAntennaWave[i] * channelSignalScale * multipathDip;
  }

  // Multi-station VHF FM band + optional interferer + image
  const simRxTunedHz = mapRealFmMhzToSimHz(params.rxDialMhz);
  const simIfHz = Math.round((125000 * (params.rxIfMhz / 10.7)) / 118.75) * 118.75;
  const simLoHz =
    params.rxLoInjection === 'high-side'
      ? simRxTunedHz + simIfHz
      : Math.max(40000, simRxTunedHz - simIfHz);
  const simImageHz =
    params.rxLoInjection === 'high-side'
      ? simRxTunedHz + 2 * simIfHz
      : Math.max(15000, simRxTunedHz - 2 * simIfHz);

  const realLoMhz =
    params.rxLoInjection === 'high-side'
      ? params.rxDialMhz + params.rxIfMhz
      : Math.max(10, params.rxDialMhz - params.rxIfMhz);
  const realImageMhz =
    params.rxLoInjection === 'high-side'
      ? params.rxDialMhz + 2 * params.rxIfMhz
      : Math.max(10, params.rxDialMhz - 2 * params.rxIfMhz);

  const simInterfCarrierHz =
    simTxCarrierHz + (params.interfererOffsetKhz / Math.max(50, channelSpacingKhz)) * 125000;
  const interfAmpV = params.interfererEnabled
    ? refRxRmsV * Math.SQRT2 * Math.pow(10, params.interfererLevelDbRel / 20)
    : 0;

  // Out-of-band FM station placed well outside tuned RF & IF passbands (560 kHz < 972.8 kHz Nyquist)
  const bgFm1Hz = simRxTunedHz + 330000;
  const channelOut = new Float32Array(n);
  const rxAntSignal = new Float32Array(n);
  const rxAntScale = Math.pow(10, (params.rxAntennaGainDbi - params.rxFeederLossDb) / 20);

  for (let i = 0; i < n; i++) {
    const t = timeAxisSec[i];
    const bg1 =
      0.5 * refRxRmsV * Math.cos(2 * Math.PI * bgFm1Hz * t + 2.2 * Math.sin(2 * Math.PI * 1425 * t));
    const imgFm =
      0.4 * refRxRmsV * Math.cos(2 * Math.PI * simImageHz * t + 1.8 * Math.sin(2 * Math.PI * 1900 * t));
    const interf =
      interfAmpV > 0
        ? interfAmpV * Math.cos(2 * Math.PI * simInterfCarrierHz * t + 2.5 * Math.sin(2 * Math.PI * 1187.5 * t))
        : 0;
    const ch = channelWanted[i] + interf + bg1 + imgFm + channelNoise[i];
    channelOut[i] = ch;
    rxAntSignal[i] = ch * rxAntScale;
  }

  // --------------------------------------------------------------------------
  // STAGE 9: Receiving Antenna -> STAGE 10: RF Front End
  // --------------------------------------------------------------------------
  const rfHalfBwHz = 135000 - Math.max(0.1, Math.min(1.0, params.rxSelectivity)) * 45000;
  const rfFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simRxTunedHz) / Math.max(60000, rfHalfBwHz);
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const lnaGainLin = Math.pow(10, rxLnaGainDb / 20);
  const rfOut = applyFrequencyDomainFilter(rxAntSignal, sampleRateHz, rfFilterFn);
  const rfWanted = applyFrequencyDomainFilter(channelWanted, sampleRateHz, rfFilterFn);
  const rfNoise = applyFrequencyDomainFilter(channelNoise, sampleRateHz, rfFilterFn);
  for (let i = 0; i < n; i++) {
    rfOut[i] *= lnaGainLin;
    rfWanted[i] *= rxAntScale * lnaGainLin;
    rfNoise[i] *= rxAntScale * lnaGainLin;
  }
  const dImg = Math.abs(simImageHz - simRxTunedHz) / Math.max(60000, rfHalfBwHz);
  const imageRejectionDb = Math.max(0, 20 * Math.log10(Math.sqrt(1 + Math.pow(dImg, 8))));

  // --------------------------------------------------------------------------
  // STAGE 11: Mixer & Local Oscillator
  // --------------------------------------------------------------------------
  const mixerVoltGain = Math.pow(10, mixerGainDb / 20);
  const mixerOut = new Float32Array(n);
  const mixerWanted = new Float32Array(n);
  const mixerNoise = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const lo = 2 * mixerVoltGain * Math.cos(2 * Math.PI * simLoHz * timeAxisSec[i]);
    mixerOut[i] = rfOut[i] * lo;
    mixerWanted[i] = rfWanted[i] * lo;
    mixerNoise[i] = rfNoise[i] * lo;
  }

  // --------------------------------------------------------------------------
  // STAGE 12: IF Filter & Amplifier
  // --------------------------------------------------------------------------
  // Scale real IF BW (90..280 kHz) onto our sim FM bandwidth (~70..235 kHz)
  const simIfBwHz = Math.max(60000, Math.min(235000, params.rxIfBandwidthKhz * 960));
  const ifHalfBw = simIfBwHz * 0.5;
  const ifFilterFn = (f: number) => {
    const d = Math.abs(Math.abs(f) - simIfHz) / ifHalfBw;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 8)), im: 0 };
  };
  const ifOut = applyFrequencyDomainFilter(mixerOut, sampleRateHz, ifFilterFn);
  const ifWantedOnly = applyFrequencyDomainFilter(mixerWanted, sampleRateHz, ifFilterFn);
  const ifNoiseOnly = applyFrequencyDomainFilter(mixerNoise, sampleRateHz, ifFilterFn);

  const ifWantedPow = computeSamplePowerW(ifWantedOnly);
  const ifNoisePow = Math.max(1e-12, computeSamplePowerW(ifNoiseOnly));
  const ifCnrDb = Math.max(-10, Math.min(55, 10 * Math.log10(ifWantedPow / ifNoisePow)));
  const belowThreshold = ifCnrDb < 10.5;

  // --------------------------------------------------------------------------
  // STAGE 13: Amplitude Limiter
  // --------------------------------------------------------------------------
  const limTargetV = Math.sqrt(Math.max(1e-8, ifWantedPow)) * Math.SQRT2;
  const limitedRaw = new Float32Array(n);
  if (params.limiterEnabled) {
    for (let i = 0; i < n; i++) {
      limitedRaw[i] = limTargetV * Math.tanh(ifOut[i] / Math.max(1e-4, limTargetV * 0.16));
    }
  } else {
    limitedRaw.set(ifOut);
  }
  const limiterOut = params.limiterEnabled
    ? applyFrequencyDomainFilter(limitedRaw, sampleRateHz, ifFilterFn)
    : limitedRaw;

  // --------------------------------------------------------------------------
  // STAGE 14: FM Demodulator (Discriminator vs PLL)
  // --------------------------------------------------------------------------
  const invertHighSide = params.rxLoInjection === 'high-side';
  const rawFreqDev =
    params.demodMethod === 'pll'
      ? demodulateFmPll(limiterOut, sampleRateHz, simIfHz, invertHighSide)
      : demodulateFmDiscriminator(limiterOut, sampleRateHz, simIfHz);

  const mpxDisc = new Float32Array(n);
  const signPol = params.demodMethod === 'discriminator' && invertHighSide ? -1 : 1;
  for (let i = 0; i < n; i++) {
    mpxDisc[i] = ((signPol * rawFreqDev[i]) / simPeakDevHz) * mpxPeak;
  }
  const mpxRecovered = applySimpleButterworthLp(mpxDisc, sampleRateHz, 56000, 8);
  const mpxRecSpec = computeStageSpectrum(mpxRecovered, sampleRateHz);

  // Measure high-frequency noise boost across 23..53 kHz vs 0..15 kHz in recovered MPX
  // --------------------------------------------------------------------------
  // STAGE 15: Stereo Decoder (19 kHz Pilot Lock -> 38 kHz Regen -> L/R Matrix)
  // --------------------------------------------------------------------------
  const lPlusRPre = applySimpleButterworthLp(mpxRecovered, sampleRateHz, 15400, 12);

  // Brickwall-style 22.5..53.5 kHz subcarrier bandpass completely rejects 0..15k mono and 19k pilot
  const dsb38 = applyFrequencyDomainFilter(mpxRecovered, sampleRateHz, (f) => {
    const af = Math.abs(f);
    if (af < 21500 || af > 54500) return { re: 0, im: 0 };
    const d = Math.abs(af - subCarrierHz) / 15500;
    return { re: 1 / Math.sqrt(1 + Math.pow(d, 10)), im: 0 };
  });

  // Track exact 19 kHz pilot phase from received MPX
  let pilotCos = 0;
  let pilotSin = 0;
  for (let i = 600; i < n - 600; i++) {
    const t = timeAxisSec[i];
    pilotCos += mpxRecovered[i] * Math.cos(2 * Math.PI * pilotHz * t);
    pilotSin += mpxRecovered[i] * Math.sin(2 * Math.PI * pilotHz * t);
  }
  const lockedPilotPhase = Math.atan2(-pilotSin, pilotCos);
  const phiErrRad = (params.phaseError38kDeg * Math.PI) / 180;
  const subCarrierPhase = 2 * lockedPilotPhase + phiErrRad;

  const diffMixed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    diffMixed[i] = 2 * dsb38[i] * Math.cos(2 * Math.PI * subCarrierHz * timeAxisSec[i] + subCarrierPhase);
  }
  const lMinusRPre = applySimpleButterworthLp(diffMixed, sampleRateHz, 15400, 12);

  const invMpx = 1 / 0.9;
  const leftPreDec = new Float32Array(n);
  const rightPreDec = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sum = lPlusRPre[i] * invMpx;
    const diff = lMinusRPre[i] * invMpx;
    if (params.stereoEnabled) {
      leftPreDec[i] = sum + diff;
      rightPreDec[i] = sum - diff;
    } else {
      leftPreDec[i] = sum;
      rightPreDec[i] = sum;
    }
  }

  // Formula stereo channel separation from 38 kHz phase error
  const cosPhi = Math.cos(phiErrRad);
  const formulaSeparationDb = params.stereoEnabled
    ? Math.min(48, 20 * Math.log10(Math.abs(1 + cosPhi) / Math.max(0.004, Math.abs(1 - cosPhi))))
    : 0;

  // --------------------------------------------------------------------------
  // STAGE 16: De-emphasis Network (L & R, 50 / 75 / 0 us)
  // --------------------------------------------------------------------------
  const applyDeEmph = (sig: Float32Array) =>
    params.emphasisUs === 0
      ? sig
      : applyFrequencyDomainFilter(sig, sampleRateHz, (f) => {
          const r = f / fEmphHz;
          const denom = 1 + r * r;
          return { re: 1 / denom, im: -r / denom };
        });

  const leftDeEmph = applyDeEmph(leftPreDec);
  const rightDeEmph = applyDeEmph(rightPreDec);
  const leftPreDecSpec = computeStageSpectrum(leftPreDec, sampleRateHz);
  const leftDeEmphSpec = computeStageSpectrum(leftDeEmph, sampleRateHz);

  // --------------------------------------------------------------------------
  // STAGE 17: Audio Amplifiers & Loudspeakers (L & R)
  // --------------------------------------------------------------------------
  const spkScale = params.audioVolumeGain * (1 / micGain);
  const leftOut = new Float32Array(n);
  const rightOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    leftOut[i] = leftDeEmph[i] * spkScale;
    rightOut[i] = rightDeEmph[i] * spkScale;
  }

  // Measure actual stereo separation on L-only or R-only, else formula value adjusted for noise
  let measuredSeparationDb = formulaSeparationDb;
  if (params.stereoEnabled && (params.programMode === 'left-only' || params.programMode === 'right-only')) {
    const wantedCh = params.programMode === 'left-only' ? leftOut : rightOut;
    const crossCh = params.programMode === 'left-only' ? rightOut : leftOut;
    const pw = computeSamplePowerW(wantedCh.slice(800, n - 800));
    const pc = Math.max(1e-9, computeSamplePowerW(crossCh.slice(800, n - 800)));
    measuredSeparationDb = Math.max(0, Math.min(48, 10 * Math.log10(pw / pc)));
  }

  // Complex envelope & I/Q of modulated FM RF wave (constant envelope radius!)
  const iqHilb = new Float32Array(n);
  const wRe = new Float32Array(n);
  const wIm = new Float32Array(n);
  computeHilbertTransform(fmModulated, iqHilb, wRe, wIm);
  const iqI = new Float32Array(n);
  const iqQ = new Float32Array(n);
  const iqEnv = new Float32Array(n);
  const iqPhase = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ph = 2 * Math.PI * simTxCarrierHz * timeAxisSec[i];
    const c = Math.cos(ph);
    const s = Math.sin(ph);
    const re = fmModulated[i] * c + iqHilb[i] * s;
    const im = iqHilb[i] * c - fmModulated[i] * s;
    iqI[i] = re;
    iqQ[i] = im;
    iqEnv[i] = Math.hypot(re, im);
    iqPhase[i] = Math.atan2(im, re);
  }

  // Before-and-after L & R comparison
  const beforeAfter = evaluateBeforeAfterComparison({
    timeAxisSec,
    originalMono: params.programMode === 'right-only' ? rightAcoustic : leftAcoustic,
    recoveredMono: params.programMode === 'right-only' ? rightOut : leftOut,
    originalRight: params.stereoEnabled ? rightAcoustic : undefined,
    recoveredRight: params.stereoEnabled ? rightOut : undefined,
    sampleRateHz,
    specMaxFreqHz: 18000,
    inputSnrDb: ifCnrDb,
    ifSnrDb: ifCnrDb,
    explanationNote: belowThreshold
      ? `Pre-detection CNR (${ifCnrDb.toFixed(1)} dB) is near/below FM threshold (~10.5 dB), causing noise clicks and steep SNR drop.`
      : params.rxIfBandwidthKhz < 130
      ? 'Narrow IF filter clips outer FM Carson sidebands, introducing audible harmonic distortion.'
      : params.stereoEnabled && Math.abs(params.phaseError38kDeg) > 5
      ? `38 kHz subcarrier phase error (${params.phaseError38kDeg}°) causes L↔R stereo crosstalk (separation ${measuredSeparationDb.toFixed(1)} dB).`
      : 'FM demodulates above threshold cleanly; constant-envelope limiting rejects amplitude noise while de-emphasis attenuates triangular f² noise.',
  });

  const specOf = (sig: Float32Array) => computeStageSpectrum(sig, sampleRateHz);

  const s1L = specOf(leftAcoustic);
  const s1R = specOf(rightAcoustic);
  const s2 = specOf(leftMicV);
  const s3 = specOf(leftPre);
  const s5 = specOf(fmModulated);
  const s6 = specOf(txFiltered);
  const s7 = specOf(txAntennaWave);
  const s8 = specOf(channelOut);
  const s9 = specOf(rxAntSignal);
  const s10 = specOf(rfOut);
  const s11 = specOf(mixerOut);
  const s12 = specOf(ifOut);
  const s13 = specOf(limiterOut);
  const s15L = specOf(leftPreDec);
  const s16L = specOf(leftDeEmph);
  const s17L = specOf(leftOut);
  const s17R = specOf(rightOut);

  const stages: EndToEndStageData[] = [
    {
      index: 1,
      id: 'fm-stage-1',
      shortLabel: 'Studio Source L/R',
      title: '1. Studio Audio Source (Left & Right)',
      section: 'source',
      purpose: 'Supplies independent Left and Right acoustic stereo program channels.',
      inputSignalName: 'Studio stereo program',
      operationPerformed: 'Independent L(t) and R(t) audio synthesis',
      outputSignalName: 'L(t) and R(t) acoustic signals [Pa]',
      formulaTex: 'm_L(t),\\; m_R(t), \\quad B_a = 15\\text{ kHz per channel}',
      measurements: [
        { label: 'Left RMS', value: measureStageStats(leftAcoustic).rmsV.toFixed(3), unit: 'Pa' },
        { label: 'Right RMS', value: measureStageStats(rightAcoustic).rmsV.toFixed(3), unit: 'Pa' },
        { label: 'Mode', value: params.stereoEnabled ? 'Stereo' : 'Mono', unit: '' },
      ],
      relatedTopics: [
        { topicId: 'communication-system', role: 'direct', note: 'Dual-channel information source at origin of FM stereo chain.' },
        { topicId: 'signals-and-spectra', role: 'direct', note: 'Time waveforms and baseband spectra of Left and Right channels.' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Left L(t)', role: 'message', samples: leftAcoustic },
        { label: 'Right R(t)', role: 'carrier', samples: rightAcoustic, dashed: true },
      ],
      freqHz: s1L.freqHz,
      specTraces: [
        { label: '|L(f)|', role: 'message', magValues: s1L.magV },
        { label: '|R(f)|', role: 'carrier', magValues: s1R.magV, dashed: true },
      ],
      specMaxFreqHz: 18000,
    },
    {
      index: 2,
      id: 'fm-stage-2',
      shortLabel: 'Microphones L/R',
      title: '2. Microphones (Left & Right)',
      section: 'source',
      purpose: 'Transduces Left and Right acoustic pressure waves into matched electrical voltages.',
      inputSignalName: 'L(t), R(t) [Pa]',
      operationPerformed: 'Dual-channel acoustic-to-electrical conversion',
      outputSignalName: 'v_L(t), v_R(t) [V]',
      formulaTex: `v_{L,R}(t) = ${micGain.toFixed(2)} \\cdot p_{L,R}(t)`,
      measurements: [
        { label: 'L Output RMS', value: measureStageStats(leftMicV).rmsV.toFixed(3), unit: 'V' },
        { label: 'R Output RMS', value: measureStageStats(rightMicV).rmsV.toFixed(3), unit: 'V' },
      ],
      relatedTopics: [
        { topicId: 'communication-system', role: 'supporting', note: 'Dual input transducers feeding studio audio processing.' },
      ],
      builtInTheoryNote:
        'Matched Left and Right microphone channels preserve inter-channel amplitude and phase differences needed for stereo imaging.',
      timeAxisSec,
      timeTraces: [
        { label: 'v_L(t)', role: 'message', samples: leftMicV },
        { label: 'v_R(t)', role: 'carrier', samples: rightMicV, dashed: true },
      ],
      freqHz: s2.freqHz,
      specTraces: [{ label: '|V_L(f)|', role: 'message', magValues: s2.magV }],
      specMaxFreqHz: 18000,
    },
    {
      index: 3,
      id: 'fm-stage-3',
      shortLabel: 'Pre-emphasis L/R',
      title: '3. Audio Processing & Pre-emphasis (15 kHz LPF + τ)',
      section: 'transmitter',
      purpose: 'Band-limits L & R to 15 kHz and boosts high audio frequencies so receiver de-emphasis can attenuate parabolic f² FM noise.',
      inputSignalName: 'v_L(t), v_R(t)',
      operationPerformed: `15 kHz LPF + ${params.emphasisUs > 0 ? `${params.emphasisUs} μs pre-emphasis (fc = ${(fEmphHz / 1000).toFixed(2)} kHz)` : 'Flat (pre-emphasis OFF)'}`,
      outputSignalName: 'L_pre(t), R_pre(t)',
      formulaTex:
        params.emphasisUs > 0
          ? `H_{\\text{pre}}(f) = 1 + j\\frac{f}{f_c}, \\quad f_c = \\frac{1}{2\\pi\\tau} = ${(fEmphHz / 1000).toFixed(2)}\\text{ kHz}\\;(\\tau=${params.emphasisUs}\\,\\mu\\text{s})`
          : 'H_{\\text{pre}}(f) = 1 \\; (\\text{bypassed})',
      measurements: [
        { label: 'Time constant τ', value: params.emphasisUs > 0 ? `${params.emphasisUs}` : 'OFF', unit: params.emphasisUs > 0 ? 'μs' : '' },
        { label: 'Region standard', value: params.regionPreset === 'europe-50us-100khz' ? '50 μs EU/AF' : '75 μs US/KR', unit: '' },
        { label: 'Audio cutoff', value: '15.0', unit: 'kHz' },
      ],
      relatedTopics: [
        { topicId: 'pre-emphasis-de-emphasis', role: 'direct', note: 'Applies 50/75 μs high-frequency boost before multiplexing.' },
        { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Strict 15 kHz baseband cutoff preserves guard band around 19 kHz pilot.' },
        { topicId: 'systems-and-filters', role: 'supporting', note: 'First-order high-shelf pre-emphasis filter transfer function.' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'L_pre(t)', role: 'message', samples: leftPre },
        { label: 'L_raw(t)', role: 'theory', samples: leftMicV, dashed: true },
      ],
      freqHz: s3.freqHz,
      specTraces: [
        { label: '|L_pre(f)|', role: 'message', magValues: s3.magV },
        { label: '|L_raw(f)|', role: 'theory', magValues: s2.magV, dashed: true },
      ],
      specMaxFreqHz: 18000,
    },
    {
      index: 4,
      id: 'fm-stage-4',
      shortLabel: 'Stereo MPX Encoder',
      title: '4. Stereo Multiplex (MPX) Encoder',
      section: 'transmitter',
      purpose: 'Combines L+R mono baseband, 19 kHz pilot tone, and DSB-SC suppressed-carrier L−R on 38 kHz for backward-compatible mono + stereo.',
      inputSignalName: 'L_pre(t) and R_pre(t)',
      operationPerformed: params.stereoEnabled
        ? '0.45(L+R) [0–15 kHz] + 19 kHz pilot + 0.45(L−R)cos(2π·38k·t) [23–53 kHz]'
        : 'Mono baseband 0.45(L+R) only (no pilot, no 38 kHz subcarrier)',
      outputSignalName: 'Composite x_MPX(t)',
      formulaTex:
        'x_{\\text{MPX}}(t) = 0.45(L+R) + p_{19}\\cos(2\\pi\\cdot 19\\text{k}\\cdot t) + 0.45(L-R)\\cos(2\\pi\\cdot 38\\text{k}\\cdot t)',
      measurements: [
        { label: '19 kHz pilot', value: pilotMag.toFixed(3), unit: 'V' },
        { label: '38 kHz carrier', value: subCarrierLeakMag.toFixed(4), unit: 'V (suppressed)' },
        { label: 'MPX top freq', value: String(mpxTopFreqKhz), unit: 'kHz' },
      ],
      relatedTopics: [
        { topicId: 'dsb-sc', role: 'direct', note: 'L−R modulates 38 kHz as true suppressed-carrier DSB-SC (no 38 kHz carrier peak).' },
        { topicId: 'why-modulate', role: 'direct', note: 'Frequency-multiplexes L+R, 19 kHz pilot, and 23–53 kHz DSB-SC inside one composite signal.' },
        { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: 'Standard Zenith-GE stereo MPX composite spectrum.' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Composite MPX', role: 'modulated', samples: mpxSignal },
        { label: 'L+R Mono', role: 'message', samples: sumLrSignal, dashed: true },
      ],
      timeWindowSamples: 2200,
      freqHz: mpxSpec.freqHz,
      specTraces: [{ label: '|X_MPX(f)|', role: 'modulated', magValues: mpxSpec.magV }],
      specMaxFreqHz: 60000,
      bandwidthBracketHz: [0, mpxTopFreqKhz * 1000],
      specAnnotations: params.stereoEnabled
        ? [
            { x: 7500, y: pilotMag * 1.4, label: 'L+R (0–15k)' },
            { x: 19000, y: pilotMag, label: '19k Pilot' },
            { x: 38000, y: pilotMag * 0.9, label: '38k DSB-SC (no carrier)' },
          ]
        : [{ x: 7500, y: pilotMag + 0.2, label: 'Mono L+R (0–15k)' }],
    },
    {
      index: 5,
      id: 'fm-stage-5',
      shortLabel: 'FM Exciter',
      title: `5. FM Exciter (${params.txArchitecture === 'armstrong-indirect' ? 'Indirect Armstrong' : 'Direct VCO'})`,
      section: 'transmitter',
      purpose: 'Translates MPX voltage into instantaneous carrier frequency deviation with constant envelope.',
      inputSignalName: 'Composite x_MPX(t)',
      operationPerformed:
        params.txArchitecture === 'armstrong-indirect'
          ? `Indirect Armstrong: NBFM (β_nb) -> ×${armstrongN} frequency multiplier -> Δf = ${params.peakDeviationKhz} kHz`
          : `Direct VCO: f_i(t) = f_c + k_f x_MPX(t), Δf = ${params.peakDeviationKhz} kHz`,
      outputSignalName: 'Constant-envelope FM s(t)',
      formulaTex: `s(t) = A_c\\cos\\!\\left(2\\pi f_c t + 2\\pi k_f\\!\\int\\!x_{\\text{MPX}}\\right),\\; B_{\\text{Carson}} = 2(\\Delta f + W_{\\text{mpx}}) = ${carsonBwKhz.toFixed(0)}\\text{ kHz}`,
      measurements: [
        { label: 'Peak Δf', value: String(params.peakDeviationKhz), unit: 'kHz' },
        { label: 'MPX β = Δf/W', value: betaMpx.toFixed(2), unit: '' },
        { label: 'Carson BW', value: carsonBwKhz.toFixed(0), unit: 'kHz' },
        { label: 'Channel spacing', value: String(channelSpacingKhz), unit: 'kHz' },
      ],
      relatedTopics: [
        { topicId: 'pm-and-fm', role: 'direct', note: 'Instantaneous frequency fi(t) = fc + kf·m(t) and constant amplitude Ac.' },
        { topicId: 'fm-spectrum-bandwidth', role: 'direct', note: 'Bessel Jn(β) sidebands and Carson bandwidth 2(Δf + W_mpx).' },
        { topicId: 'fm-generation', role: 'direct', note: 'Direct VCO modulation vs Indirect Armstrong NBFM + frequency multiplier.' },
      ],
      warnings:
        carsonBwKhz > channelSpacingKhz
          ? [
              `Carson BW (${carsonBwKhz.toFixed(0)} kHz) exceeds ${channelSpacingKhz} kHz channel spacing — broadcast allocations space high-power transmitters across alternate channels.`,
            ]
          : undefined,
      timeAxisSec,
      timeTraces: [{ label: 'FM Carrier s(t)', role: 'modulated', samples: fmModulated }],
      timeWindowSamples: 1200,
      freqHz: s5.freqHz,
      specTraces: [{ label: '|S_FM(f)|', role: 'modulated', magValues: s5.magV }],
      specMinFreqHz: 140000,
      specMaxFreqHz: 330000,
      bandwidthBracketHz: [simTxCarrierHz - (simPeakDevHz + mpxTopFreqKhz * 400), simTxCarrierHz + (simPeakDevHz + mpxTopFreqKhz * 400)],
      extraVisualKind: 'bessel-bars',
      extraVisualData: {
        orders: besselOrders,
        mags: besselMags,
        beta: betaMpx,
        betaTone,
      },
    },
    {
      index: 6,
      id: 'fm-stage-6',
      shortLabel: 'Class-C PA + Filter',
      title: '6. RF Power Amplifier, Harmonic Filter & Feeder',
      section: 'transmitter',
      purpose: 'Amplifies FM with a highly efficient nonlinear Class-C PA (constant envelope avoids AM distortion) and strips harmonics.',
      inputSignalName: 'Exciter FM s(t)',
      operationPerformed: `Nonlinear saturating PA + harmonic BPF + ${params.txFeederLossDb.toFixed(1)} dB feeder`,
      outputSignalName: 'Feeder RF s_feed(t)',
      formulaTex: `P_{\\text{feed}} = P_T - L_{\\text{feed}}, \\quad |s(t)| = A_c\\;(\\text{constant envelope})`,
      measurements: [
        { label: 'TX Power', value: params.txPowerKw.toFixed(1), unit: 'kW' },
        { label: 'Feeder loss', value: params.txFeederLossDb.toFixed(1), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'pm-and-fm', role: 'direct', note: 'Constant envelope lets nonlinear high-efficiency Class-C PAs operate distortion-free.' },
        { topicId: 'systems-and-filters', role: 'supporting', note: 'Harmonic filter cleans PA saturation harmonics.' },
        { topicId: 'channel-link-budget', role: 'supporting', note: 'Includes transmitter feeder loss in link budget.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'PA + Filter Out', role: 'modulated', samples: txFiltered }],
      timeWindowSamples: 1200,
      freqHz: s6.freqHz,
      specTraces: [{ label: '|S_feed(f)|', role: 'modulated', magValues: s6.magV }],
      specMinFreqHz: 140000,
      specMaxFreqHz: 330000,
    },
    {
      index: 7,
      id: 'fm-stage-7',
      shortLabel: 'TX Antenna',
      title: '7. Transmitting Antenna (VHF FM)',
      section: 'transmitter',
      purpose: 'Radiates VHF FM waves efficiently via compact half-wave (~1.5 m) dipole/bay elements.',
      inputSignalName: 'Feeder RF',
      operationPerformed: `VHF dipole array (${params.txAntennaGainDbi.toFixed(1)} dBi)`,
      outputSignalName: 'Radiated VHF EM wave',
      formulaTex: `\\lambda = \\frac{c}{f_c} = ${lambdaM.toFixed(2)}\\text{ m}, \\quad L_{\\lambda/2} = ${halfWaveM.toFixed(2)}\\text{ m}`,
      measurements: [
        { label: 'Wavelength λ', value: lambdaM.toFixed(2), unit: 'm' },
        { label: 'Half-wave', value: halfWaveM.toFixed(2), unit: 'm' },
        { label: 'ERP', value: erpKw.toFixed(1), unit: 'kW' },
      ],
      relatedTopics: [
        { topicId: 'why-modulate', role: 'direct', note: 'At ~98 MHz, a half-wave dipole is only ~1.5 m long.' },
        { topicId: 'channel-link-budget', role: 'direct', note: 'Adds TX antenna gain to yield ERP.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Radiated VHF', role: 'modulated', samples: txAntennaWave }],
      timeWindowSamples: 1200,
      freqHz: s7.freqHz,
      specTraces: [{ label: '|E_rad(f)|', role: 'modulated', magValues: s7.magV }],
      specMinFreqHz: 140000,
      specMaxFreqHz: 330000,
      extraVisualKind: 'polar-antenna',
      extraVisualData: {
        title: 'Half-Wave Dipole E-Plane Pattern',
        anglesRad: txPolar.anglesRad,
        radii: txPolar.radii,
      },
    },
    {
      index: 8,
      id: 'fm-stage-8',
      shortLabel: 'VHF Propagation',
      title: '8. Propagation Channel (VHF LOS + Terrain + Multipath)',
      section: 'channel',
      purpose: 'Models VHF line-of-sight spreading, terrain shadowing, multipath fading, noise, and interference.',
      inputSignalName: 'Radiated VHF wave',
      operationPerformed: `FSPL (${fsplDb.toFixed(1)} dB) + terrain (${params.terrainShadowLossDb.toFixed(1)} dB) + multipath + AWGN`,
      outputSignalName: 'Signal at RX location',
      formulaTex: `L_{\\text{ch}} = \\text{FSPL}(d,f_c) + L_{\\text{terrain}} + L_{\\text{mp}} = ${effectivePathLossDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Distance', value: String(distKm), unit: 'km' },
        { label: 'FSPL', value: fsplDb.toFixed(1), unit: 'dB' },
        { label: 'Total loss', value: effectivePathLossDb.toFixed(1), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'channel-link-budget', role: 'direct', note: 'Computes VHF free-space path loss and terrain link margin.' },
        { topicId: 'random-signals-noise', role: 'direct', note: 'Injects additive Gaussian channel noise.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'VHF Channel + Noise', role: 'noise', samples: channelOut }],
      timeWindowSamples: 1200,
      freqHz: s8.freqHz,
      specTraces: [{ label: '|R_ch(f)|', role: 'noise', magValues: s8.magV }],
      specMinFreqHz: 120000,
      specMaxFreqHz: 620000,
    },
    {
      index: 9,
      id: 'fm-stage-9',
      shortLabel: 'RX Antenna',
      title: '9. Receiving Antenna (87.5–108 MHz Band)',
      section: 'receiver',
      purpose: 'Captures all VHF FM broadcast stations (FDM), noise, and image signals at the receiver.',
      inputSignalName: 'Multi-station VHF field',
      operationPerformed: 'Wideband VHF reception + coax feeder loss',
      outputSignalName: 'r_ant(t)',
      formulaTex: 'r_{\\text{ant}}(t) = \\sum_k s_{\\text{FM},k}(t) + n(t)',
      measurements: [
        { label: 'RX Ant Gain', value: params.rxAntennaGainDbi.toFixed(2), unit: 'dBi' },
        { label: 'Feeder loss', value: params.rxFeederLossDb.toFixed(1), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'why-modulate', role: 'direct', note: 'Shows multiple FM channels separated across 87.5–108 MHz.' },
        { topicId: 'signals-and-spectra', role: 'direct', note: 'Multi-station wideband RF spectrum.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'RX Antenna r_ant(t)', role: 'carrier', samples: rxAntSignal }],
      timeWindowSamples: 1200,
      freqHz: s9.freqHz,
      specTraces: [{ label: '|R_ant(f)|', role: 'carrier', magValues: s9.magV }],
      specMinFreqHz: 120000,
      specMaxFreqHz: 620000,
    },
    {
      index: 10,
      id: 'fm-stage-10',
      shortLabel: 'RF Front End',
      title: '10. RF Front End (Tuned BPF + VHF LNA)',
      section: 'receiver',
      purpose: 'Amplifies weak VHF signals with low noise figure while rejecting image frequencies 21.4 MHz away.',
      inputSignalName: 'r_ant(t)',
      operationPerformed: `Tuned preselector (${params.rxDialMhz.toFixed(1)} MHz) + LNA (NF ${rxLnaNfDb} dB)`,
      outputSignalName: 'r_RF(t)',
      formulaTex: `\\text{NF}_{\\text{tot}} = ${linkCalc.totalCascadeNfDb.toFixed(2)}\\text{ dB}, \\quad \\text{Image Rej.} = ${imageRejectionDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Tuned Dial', value: params.rxDialMhz.toFixed(1), unit: 'MHz' },
        { label: 'Cascade NF', value: linkCalc.totalCascadeNfDb.toFixed(2), unit: 'dB' },
        { label: 'Image Rej.', value: imageRejectionDb.toFixed(1), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'thermal-noise-figure', role: 'direct', note: 'First-stage LNA noise figure sets VHF receiver sensitivity.' },
        { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Suppresses f_img = f_c ± 21.4 MHz before mixing.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'RF Front End Out', role: 'modulated', samples: rfOut }],
      timeWindowSamples: 1200,
      freqHz: s10.freqHz,
      specTraces: [{ label: '|R_RF(f)|', role: 'modulated', magValues: s10.magV }],
      specMinFreqHz: 120000,
      specMaxFreqHz: 620000,
    },
    {
      index: 11,
      id: 'fm-stage-11',
      shortLabel: 'Mixer & LO',
      title: '11. Mixer & Local Oscillator (10.7 MHz Superhet)',
      section: 'receiver',
      purpose: 'Down-converts the tuned FM station to the standard 10.7 MHz IF.',
      inputSignalName: 'r_RF(t) and LO',
      operationPerformed: `${params.rxLoInjection === 'high-side' ? 'High-side' : 'Low-side'} LO mixing`,
      outputSignalName: 'Mixer products (10.7 MHz IF + sum)',
      formulaTex: `f_{\\text{LO}} = ${realLoMhz.toFixed(2)}\\text{ MHz},\\; f_{\\text{IF}} = ${params.rxIfMhz.toFixed(1)}\\text{ MHz},\\; f_{\\text{img}} = ${realImageMhz.toFixed(2)}\\text{ MHz}`,
      measurements: [
        { label: 'Real f_LO', value: realLoMhz.toFixed(2), unit: 'MHz' },
        { label: 'Real f_IF', value: params.rxIfMhz.toFixed(1), unit: 'MHz' },
        { label: 'Real f_img', value: realImageMhz.toFixed(2), unit: 'MHz' },
      ],
      relatedTopics: [
        { topicId: 'superheterodyne-receiver', role: 'direct', note: 'LO tracking and image relationship for 10.7 MHz VHF IF.' },
        { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: 'Standard 10.7 MHz FM broadcast front-end conversion.' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Mixer Output', role: 'carrier', samples: mixerOut }],
      timeWindowSamples: 1000,
      freqHz: s11.freqHz,
      specTraces: [{ label: '|R_mix(f)|', role: 'carrier', magValues: s11.magV }],
      specMinFreqHz: 20000,
      specMaxFreqHz: 680000,
    },
    {
      index: 12,
      id: 'fm-stage-12',
      shortLabel: 'IF Filter & Amp',
      title: '12. IF Filter & Amplifier (10.7 MHz)',
      section: 'receiver',
      purpose: 'Isolates the wanted FM channel’s Carson bandwidth from adjacent stations and wideband noise.',
      inputSignalName: 'Mixer output',
      operationPerformed: `Ceramic/SAW IF bandpass (${params.rxIfBandwidthKhz} kHz) + ${ifAmpGainDb} dB gain`,
      outputSignalName: 'r_IF(t)',
      formulaTex: `B_{\\text{IF}} = ${params.rxIfBandwidthKhz}\\text{ kHz vs } B_{\\text{Carson}} = ${carsonBwKhz.toFixed(0)}\\text{ kHz},\\; \\text{CNR}_{\\text{IF}} = ${ifCnrDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'IF BW', value: String(params.rxIfBandwidthKhz), unit: 'kHz' },
        { label: 'IF CNR', value: ifCnrDb.toFixed(1), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: '10.7 MHz IF bandpass selectivity sized for stereo Carson BW.' },
        { topicId: 'systems-and-filters', role: 'direct', note: 'Bandpass filter trade-off between adjacent rejection and FM sideband clipping.' },
      ],
      warnings:
        params.rxIfBandwidthKhz < 130
          ? ['IF bandwidth is narrower than FM stereo Carson spectrum — outer sidebands clip and cause harmonic distortion.']
          : undefined,
      timeAxisSec,
      timeTraces: [{ label: 'IF Filtered', role: 'modulated', samples: ifOut }],
      timeWindowSamples: 1200,
      freqHz: s12.freqHz,
      specTraces: [{ label: '|R_IF(f)|', role: 'modulated', magValues: s12.magV }],
      specMinFreqHz: 20000,
      specMaxFreqHz: 245000,
      bandwidthBracketHz: [simIfHz - ifHalfBw, simIfHz + ifHalfBw],
    },
    {
      index: 13,
      id: 'fm-stage-13',
      shortLabel: 'Amplitude Limiter',
      title: '13. Hard Amplitude Limiter',
      section: 'receiver',
      purpose: 'Strips envelope amplitude variations and AM noise spikes while preserving FM zero-crossings; breaks down below ~10 dB CNR threshold.',
      inputSignalName: 'r_IF(t)',
      operationPerformed: params.limiterEnabled
        ? 'Hard clipping ±Ac + IF bandpass harmonic cleanup'
        : 'Limiter bypassed (envelope ripples leak into detector)',
      outputSignalName: 'Constant-amplitude IF r_lim(t)',
      formulaTex: 'r_{\\text{lim}}(t) = A_{\\text{lim}}\\,\\text{sgn}[r_{\\text{IF}}(t)] \\;\\text{(filtered to } f_{\\text{IF}}\\text{)}',
      measurements: [
        { label: 'Limiter', value: params.limiterEnabled ? 'ON' : 'Bypassed', unit: '' },
        { label: 'Pre-det CNR', value: ifCnrDb.toFixed(1), unit: 'dB' },
        { label: 'Regime', value: belowThreshold ? 'Below threshold!' : 'Above threshold', unit: '' },
      ],
      relatedTopics: [
        { topicId: 'fm-demodulation', role: 'direct', note: 'Hard limiting isolates angle modulation from amplitude interference.' },
        { topicId: 'noise-in-fm', role: 'direct', note: 'Explains why limiting removes AM noise above threshold yet fails when noise phase-captures below ~10 dB CNR.' },
      ],
      warnings: belowThreshold
        ? [`CNR (${ifCnrDb.toFixed(1)} dB) is below the ~10.5 dB FM threshold: limiting cannot remove phase-reversal clicks!`]
        : undefined,
      timeAxisSec,
      timeTraces: [
        { label: 'Limiter Out', role: 'modulated', samples: limiterOut },
        { label: 'IF Input', role: 'noise', samples: ifOut, dashed: true },
      ],
      timeWindowSamples: 1000,
      freqHz: s13.freqHz,
      specTraces: [{ label: '|R_lim(f)|', role: 'modulated', magValues: s13.magV }],
      specMinFreqHz: 20000,
      specMaxFreqHz: 245000,
    },
    {
      index: 14,
      id: 'fm-stage-14',
      shortLabel: 'FM Demodulator',
      title: `14. FM Demodulator (${params.demodMethod === 'pll' ? 'Phase-Locked Loop' : 'Quadrature Discriminator'})`,
      section: 'receiver',
      purpose: 'Converts instantaneous frequency deviation Δf(t) back into the composite MPX voltage; output noise PSD grows parabolically as f².',
      inputSignalName: 'r_lim(t)',
      operationPerformed:
        params.demodMethod === 'pll'
          ? '2nd-order Phase-Locked Loop tracking instantaneous frequency'
          : 'Hilbert quadrature / arctangent discriminator dθ/dt',
      outputSignalName: 'Recovered MPX x̂_MPX(t)',
      formulaTex: `\\hat{x}_{\\text{MPX}}(t) \\propto \\frac{1}{2\\pi}\\frac{d\\theta}{dt} - f_{\\text{IF}}, \\quad S_{n,\\text{demod}}(f) \\propto f^2`,
      measurements: [
        { label: 'Detector', value: params.demodMethod === 'pll' ? 'PLL' : 'Discriminator', unit: '' },
        { label: 'Out SNR (L)', value: beforeAfter.outputSnrDb.toFixed(1), unit: 'dB' },
      ],
      relatedTopics: [
        { topicId: 'fm-demodulation', role: 'direct', note: 'Compares frequency discriminator against closed-loop PLL frequency tracking.' },
        { topicId: 'noise-in-fm', role: 'direct', note: 'Explains parabolic f² noise PSD causing higher noise in the 23–53 kHz stereo band.' },
        { topicId: 'hilbert-complex-envelope', role: 'direct', note: 'Analytic phase differentiation extracts instantaneous frequency deviation.' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Recovered MPX', role: 'recovered', samples: mpxRecovered },
        { label: 'TX MPX Ref', role: 'theory', samples: mpxSignal, dashed: true },
      ],
      timeWindowSamples: 2200,
      freqHz: mpxRecSpec.freqHz,
      specTraces: [{ label: '|X̂_MPX(f)|', role: 'recovered', magValues: mpxRecSpec.magV }],
      specMaxFreqHz: 60000,
    },
    {
      index: 15,
      id: 'fm-stage-15',
      shortLabel: 'Stereo Decoder',
      title: '15. Stereo Decoder (19 kHz Lock + 38 kHz L−R + Matrix)',
      section: 'receiver',
      purpose: 'Locks onto the 19 kHz pilot, doubles to regenerate 38 kHz, synchronously demodulates L−R, and separates L and R via sum/difference matrix.',
      inputSignalName: 'Recovered x̂_MPX(t)',
      operationPerformed: params.stereoEnabled
        ? `19 kHz lock -> ×2 = 38 kHz (Δφ = ${params.phaseError38kDeg}°) -> matrix L, R`
        : 'Mono mode: outputs L+R identically to L and R',
      outputSignalName: 'L_pre(t) and R_pre(t)',
      formulaTex: `L = \\tfrac{1}{2}[(L+R)+(L-R)\\cos\\phi], \\quad \\text{Sep}(\\phi) = 20\\log_{10}\\left|\\frac{1+\\cos\\phi}{1-\\cos\\phi}\\right| = ${measuredSeparationDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: '38 kHz φ err', value: String(params.phaseError38kDeg), unit: 'deg' },
        { label: 'Separation', value: params.stereoEnabled ? measuredSeparationDb.toFixed(1) : '0.0 (Mono)', unit: params.stereoEnabled ? 'dB' : '' },
      ],
      relatedTopics: [
        { topicId: 'fm-broadcast-receiver-stereo', role: 'direct', note: 'Pilot phase lock, 38 kHz DSB-SC synchronous detection, and L/R separation matrix.' },
        { topicId: 'dsb-sc', role: 'direct', note: 'Demonstrates cos(φ) attenuation and crosstalk from subcarrier phase error.' },
      ],
      warnings:
        params.stereoEnabled && Math.abs(params.phaseError38kDeg) > 10
          ? [`Subcarrier phase error (${params.phaseError38kDeg}°) reduces stereo channel separation to ${measuredSeparationDb.toFixed(1)} dB.`]
          : undefined,
      timeAxisSec,
      timeTraces: [
        { label: 'Decoded L (pre-deemph)', role: 'recovered', samples: leftPreDec },
        { label: 'Decoded R (pre-deemph)', role: 'carrier', samples: rightPreDec, dashed: true },
      ],
      freqHz: s15L.freqHz,
      specTraces: [{ label: '|L_dec(f)|', role: 'recovered', magValues: s15L.magV }],
      specMaxFreqHz: 18000,
    },
    {
      index: 16,
      id: 'fm-stage-16',
      shortLabel: 'De-emphasis L/R',
      title: `16. De-emphasis Network (${params.emphasisUs > 0 ? `${params.emphasisUs} μs` : 'Bypassed'})`,
      section: 'receiver',
      purpose: 'Applies the inverse lowpass H_de(f) = 1/(1 + j f/fc) to restore flat audio while cutting high-frequency triangular FM noise.',
      inputSignalName: 'Decoded L_pre(t), R_pre(t)',
      operationPerformed:
        params.emphasisUs > 0
          ? `1st-order LPF τ = ${params.emphasisUs} μs (fc = ${(fEmphHz / 1000).toFixed(2)} kHz)`
          : 'De-emphasis bypassed (flat)',
      outputSignalName: 'De-emphasized L_audio(t), R_audio(t)',
      formulaTex:
        params.emphasisUs > 0
          ? `H_{\\text{de}}(f) = \\frac{1}{1 + j(f/f_c)}, \\quad |H_{\\text{de}}|^2 = \\frac{1}{1 + (f/f_c)^2}`
          : 'H_{\\text{de}}(f) = 1 \\; (\\text{bypassed})',
      measurements: [
        { label: 'De-emphasis τ', value: params.emphasisUs > 0 ? String(params.emphasisUs) : 'OFF', unit: params.emphasisUs > 0 ? 'μs' : '' },
        { label: 'Corner fc', value: params.emphasisUs > 0 ? (fEmphHz / 1000).toFixed(2) : '—', unit: params.emphasisUs > 0 ? 'kHz' : '' },
      ],
      relatedTopics: [
        { topicId: 'pre-emphasis-de-emphasis', role: 'direct', note: 'Restores flat signal response while suppressing high-frequency FM noise.' },
        { topicId: 'systems-and-filters', role: 'supporting', note: 'First-order RC lowpass de-emphasis pole.' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'After De-emphasis (L)', role: 'recovered', samples: leftDeEmph },
        { label: 'Before De-emphasis (L)', role: 'noise', samples: leftPreDec, dashed: true },
      ],
      freqHz: leftDeEmphSpec.freqHz,
      specTraces: [
        { label: '|L_after(f)|', role: 'recovered', magValues: leftDeEmphSpec.magV },
        { label: '|L_before(f)|', role: 'noise', magValues: leftPreDecSpec.magV, dashed: true },
      ],
      specMaxFreqHz: 18000,
    },
    {
      index: 17,
      id: 'fm-stage-17',
      shortLabel: 'Stereo Speakers L/R',
      title: '17. Audio Amplifiers & Stereo Loudspeakers (L & R)',
      section: 'destination',
      purpose: 'Amplifies and reproduces independent Left and Right recovered stereo audio channels for the listener.',
      inputSignalName: 'L_audio(t), R_audio(t)',
      operationPerformed: `Dual audio power amplifiers (${params.audioVolumeGain.toFixed(2)}×) -> L/R loudspeakers`,
      outputSignalName: 'Recovered Left & Right acoustic sound',
      formulaTex: `\\text{SNR}_L = ${beforeAfter.outputSnrDb.toFixed(1)}\\text{ dB},\\; ${
        beforeAfter.rightOutputSnrDb !== undefined ? `\\text{SNR}_R = ${beforeAfter.rightOutputSnrDb.toFixed(1)}\\text{ dB},\\;` : ''
      }\\text{Sep} = ${measuredSeparationDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Left SNR', value: beforeAfter.outputSnrDb.toFixed(1), unit: 'dB' },
        {
          label: 'Right SNR',
          value: beforeAfter.rightOutputSnrDb !== undefined ? beforeAfter.rightOutputSnrDb.toFixed(1) : beforeAfter.outputSnrDb.toFixed(1),
          unit: 'dB',
        },
        { label: 'Stereo Sep.', value: params.stereoEnabled ? measuredSeparationDb.toFixed(1) : 'Mono', unit: params.stereoEnabled ? 'dB' : '' },
      ],
      relatedTopics: [
        { topicId: 'communication-system', role: 'direct', note: 'Stereo destination transducers completing the end-to-end broadcast system.' },
        { topicId: 'comparing-schemes', role: 'direct', note: 'Contrasts WBFM SNR improvement against bandwidth expansion.' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Recovered Left', role: 'recovered', samples: leftOut },
        { label: 'Recovered Right', role: 'carrier', samples: rightOut, dashed: true },
      ],
      freqHz: s17L.freqHz,
      specTraces: [
        { label: '|L̂(f)|', role: 'recovered', magValues: s17L.magV },
        { label: '|R̂(f)|', role: 'carrier', magValues: s17R.magV, dashed: true },
      ],
      specMaxFreqHz: 18000,
    },
  ];

  const topicAccount = buildTopicAccountEntries(stages, FM_OTHER_SYSTEM_TOPIC_MAP);

  return {
    systemId: 'fm-broadcast-stereo',
    systemTitle: 'FM Radio Broadcast and Stereo',
    realCarrierLabel: `${params.txCarrierMhz.toFixed(1)} MHz VHF`,
    realChannelSpacingLabel: `${channelSpacingKhz} kHz (${params.regionPreset === 'europe-50us-100khz' ? '50 μs EU/AF' : '75 μs Americas/KR'})`,
    realIfLabel: `${params.rxIfMhz.toFixed(1)} MHz (${params.rxLoInjection === 'high-side' ? 'High' : 'Low'}-side LO)`,
    realModulationSummary: `FM Δf = ${params.peakDeviationKhz} kHz, Carson BW = ${carsonBwKhz.toFixed(0)} kHz (${params.stereoEnabled ? 'Stereo MPX' : 'Mono'})`,
    simSampleRateHz: sampleRateHz,
    simDurationMs: Number(((n / sampleRateHz) * 1000).toFixed(2)),
    stages,
    linkLevels: linkCalc.nodes,
    inputThermalNoiseDbm: linkCalc.inputThermalNoiseDbm,
    totalCascadeNfDb: linkCalc.totalCascadeNfDb,
    finalRfSnrDb: linkCalc.finalSnrDb,
    demodOutputSnrDb: beforeAfter.outputSnrDb,
    propagationModelNote:
      'Educational VHF FM propagation model: combines free-space path loss (FSPL) with user-configurable terrain/building diffraction loss and multipath fading, plus VHF ambient noise and Friis receiver NF cascade.',
    beforeAfter,
    iqView: {
      timeAxisSec,
      iSamples: iqI,
      qSamples: iqQ,
      amplitudeEnv: iqEnv,
      phaseRad: iqPhase,
      maxRangeV: carrierAmpV * 1.25,
      summaryNote:
        'For constant-envelope FM, I(t)² + Q(t)² = Ac² stays on a circle of constant radius Ac while the phase angle θ(t) rotates at rate Δf(t) = kf·x_MPX(t).',
    },
    topicAccount,
    audioPlaybackSampleRateHz: 44100,
    originalAudioLeft: buildAudiblePreviewBuffer(leftAcoustic, sampleRateHz, 44100, 1.6),
    recoveredAudioLeft: buildAudiblePreviewBuffer(leftOut, sampleRateHz, 44100, 1.6),
    originalAudioRight: buildAudiblePreviewBuffer(rightAcoustic, sampleRateHz, 44100, 1.6),
    recoveredAudioRight: buildAudiblePreviewBuffer(rightOut, sampleRateHz, 44100, 1.6),
  };
}

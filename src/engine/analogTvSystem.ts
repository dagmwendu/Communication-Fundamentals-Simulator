import { fillGaussianNoise } from './dsp';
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
  hilbertTransformArray,
  measureStageStats,
  synthesizeProgramSignal,
  type EndToEndMediaSource,
  type EndToEndStageData,
  type EndToEndSystemResult,
  type StageDescriptor,
} from './endToEndShared';

export type TvStandardId = 'system-m-6mhz' | 'system-bg-7mhz' | 'system-l-8mhz';
export type TvSceneKind = 'bars-resolution' | 'test-card' | 'broadcast-tower';
export type TvLoInjection = 'high-side' | 'low-side';
export type TvDetectorMode = 'envelope' | 'synchronous';

export interface TvStandardProfile {
  id: TvStandardId;
  label: string;
  regionLabel: string;
  linesPerFrame: number;
  frameRateHz: number;
  lineFreqHz: number;
  linePeriodUs: number;
  channelBandwidthMhz: number;
  defaultVideoBandwidthMhz: number;
  defaultVsbVestigeMhz: number;
  defaultSoundOffsetMhz: number;
  defaultSoundDeviationKhz: number;
  polarity: 'negative' | 'positive';
  defaultPictureCarrierMhz: number;
  defaultIfPictureMhz: number;
}

export const TV_STANDARD_PROFILES: Record<TvStandardId, TvStandardProfile> = {
  'system-m-6mhz': {
    id: 'system-m-6mhz',
    label: 'System M (NTSC-like · 6 MHz)',
    regionLabel: 'Americas / Japan / South Korea',
    linesPerFrame: 525,
    frameRateHz: 29.97,
    lineFreqHz: 15734,
    linePeriodUs: 63.56,
    channelBandwidthMhz: 6.0,
    defaultVideoBandwidthMhz: 4.2,
    defaultVsbVestigeMhz: 0.75,
    defaultSoundOffsetMhz: 4.5,
    defaultSoundDeviationKhz: 25,
    polarity: 'negative',
    defaultPictureCarrierMhz: 67.25,
    defaultIfPictureMhz: 45.75,
  },
  'system-bg-7mhz': {
    id: 'system-bg-7mhz',
    label: 'System B/G (PAL-like · 7 MHz)',
    regionLabel: 'Europe / Africa / ITU-R1',
    linesPerFrame: 625,
    frameRateHz: 25.0,
    lineFreqHz: 15625,
    linePeriodUs: 64.0,
    channelBandwidthMhz: 7.0,
    defaultVideoBandwidthMhz: 5.0,
    defaultVsbVestigeMhz: 0.75,
    defaultSoundOffsetMhz: 5.5,
    defaultSoundDeviationKhz: 50,
    polarity: 'negative',
    defaultPictureCarrierMhz: 175.25,
    defaultIfPictureMhz: 38.9,
  },
  'system-l-8mhz': {
    id: 'system-l-8mhz',
    label: 'System L (Positive Mod · 8 MHz)',
    regionLabel: 'France / Positive-Modulation Profile',
    linesPerFrame: 625,
    frameRateHz: 25.0,
    lineFreqHz: 15625,
    linePeriodUs: 64.0,
    channelBandwidthMhz: 8.0,
    defaultVideoBandwidthMhz: 6.0,
    defaultVsbVestigeMhz: 1.25,
    defaultSoundOffsetMhz: 6.5,
    defaultSoundDeviationKhz: 50,
    polarity: 'positive',
    defaultPictureCarrierMhz: 184.0,
    defaultIfPictureMhz: 38.9,
  },
};

export interface AnalogTvParams {
  standardId: TvStandardId;
  sceneKind: TvSceneKind;
  audioSourceKind: EndToEndMediaSource;
  followSignalTone: boolean;
  toneFreqHz: number;
  channelBandwidthMhz: number;
  videoBandwidthMhz: number;
  pictureCarrierMhz: number;
  soundOffsetMhz: number;
  vsbVestigeMhz: number;
  soundDeviationKhz: number;
  txPowerKw: number;
  txFeederLossDb: number;
  txAntennaGainDbi: number;
  distanceKm: number;
  noiseLevel: number; // 0.5..12
  echoDelayUs: number; // 0..14 us
  echoAmplitude: number; // 0..0.65
  interfererEnabled: boolean;
  interfererLevelDbRel: number;
  rxDialMhz: number;
  rxAntennaGainDbi: number;
  rxFeederLossDb: number;
  rxLoInjection: TvLoInjection;
  rxIfPictureMhz: number;
  rxIfBandwidthMhz: number;
  pictureDetectorMode: TvDetectorMode;
  customAudioSamples?: Float32Array | null;
}

export const DEFAULT_ANALOG_TV_PARAMS: AnalogTvParams = {
  standardId: 'system-bg-7mhz',
  sceneKind: 'test-card',
  audioSourceKind: 'speech',
  followSignalTone: false,
  toneFreqHz: 680,
  channelBandwidthMhz: 7.0,
  videoBandwidthMhz: 5.0,
  pictureCarrierMhz: 175.25,
  soundOffsetMhz: 5.5,
  vsbVestigeMhz: 0.75,
  soundDeviationKhz: 50,
  txPowerKw: 40,
  txFeederLossDb: 1.4,
  txAntennaGainDbi: 4.5,
  distanceKm: 24,
  noiseLevel: 1.8,
  echoDelayUs: 4.5,
  echoAmplitude: 0.28,
  interfererEnabled: false,
  interfererLevelDbRel: -12,
  rxDialMhz: 175.25,
  rxAntennaGainDbi: 4.0,
  rxFeederLossDb: 1.2,
  rxLoInjection: 'high-side',
  rxIfPictureMhz: 38.9,
  rxIfBandwidthMhz: 6.2,
  pictureDetectorMode: 'envelope',
  customAudioSamples: null,
};

export const TV_FRAME_W = 96;
export const TV_TOTAL_LINES = 64;
export const TV_VBLANK_LINES = 4;
export const TV_FRAME_H = TV_TOTAL_LINES - TV_VBLANK_LINES; // 60 active rows
const SAMPLES_PER_LINE = 256;
const SIM_N = TV_TOTAL_LINES * SAMPLES_PER_LINE; // 16384 exact power of 2
const SIM_FS = 4_915_200; // 4.9152 MHz -> df = 300 Hz, Nyquist = 2457.6 kHz
const SIM_HZ_PER_MHZ = 125_000; // 1 MHz real RF offset = 125 kHz simulation offset

export const TV_STAGE_DESCRIPTORS: StageDescriptor[] = [
  {
    index: 1,
    id: 'tv-stage-1',
    shortLabel: 'Scene & Sound',
    title: '1. Original Scene and Sound',
    section: 'source',
    purpose: 'Presents the 2D optical scene and accompanying program audio before electrical capture.',
    relatedTopics: [
      { topicId: 'communication-system', role: 'direct', note: 'Dual picture + audio information source at origin of broadcast.' },
      { topicId: 'audio-video-system', role: 'direct', note: 'Same visual + audio program pipeline extended to full VSB+FM broadcast.' },
    ],
  },
  {
    index: 2,
    id: 'tv-stage-2',
    shortLabel: 'TV Camera',
    title: '2. Television Camera (Optical-to-Electrical)',
    section: 'source',
    purpose: 'Converts spatial brightness and contrast into raw electrical luminance voltage and baseband spectrum.',
    relatedTopics: [
      { topicId: 'signals-and-spectra', role: 'direct', note: 'Relates spatial scene contrast to baseband amplitude and frequency content.' },
    ],
  },
  {
    index: 3,
    id: 'tv-stage-3',
    shortLabel: 'Scan & Sync',
    title: '3. Scanning and Synchronization Generator',
    section: 'source',
    purpose: 'Serializes the 2D raster line-by-line into a 1D composite video waveform with H-sync, V-sync, and blanking porches.',
    relatedTopics: [
      { topicId: 'fourier-series', role: 'direct', note: 'Periodic line and frame sync pulses generate line-frequency harmonics f_H.' },
      { topicId: 'audio-video-system', role: 'direct', note: '1D raster scanline encoding with horizontal sync tips and blanking.' },
    ],
  },
  {
    index: 4,
    id: 'tv-stage-4',
    shortLabel: 'Video Processing',
    title: '4. Video Bandwidth Limiting & Sync Conditioning',
    section: 'transmitter',
    purpose: 'Limits video spectrum to standard W_video while preserving sync-tip polarity and DC black reference.',
    relatedTopics: [
      { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Shows how cutting high video frequencies blurs sharp edges and fine bars.' },
      { topicId: 'systems-and-filters', role: 'direct', note: 'Low-pass video shaping prior to VSB modulation.' },
    ],
  },
  {
    index: 5,
    id: 'tv-stage-5',
    shortLabel: 'VSB Picture Mod',
    title: '5. Picture Modulator: Vestigial-Sideband AM (VSB-AM)',
    section: 'transmitter',
    purpose: 'Modulates composite video onto the picture carrier and carves one asymmetric vestigial sideband.',
    relatedTopics: [
      { topicId: 'vsb', role: 'direct', note: 'Compromise between DSB bandwidth and SSB low-frequency/DC video preservation.' },
      { topicId: 'conventional-am', role: 'direct', note: 'Retains residual carrier and positive/negative modulation polarity for envelope reception.' },
      { topicId: 'why-modulate', role: 'supporting', note: 'Places video energy inside the assigned VHF/UHF channel.' },
    ],
  },
  {
    index: 6,
    id: 'tv-stage-6',
    shortLabel: 'FM Sound TX',
    title: '6. Television Sound Transmitter (Mic → Audio → FM)',
    section: 'transmitter',
    purpose: 'Generates a separate constant-envelope FM sound carrier offset cleanly above the picture carrier.',
    relatedTopics: [
      { topicId: 'pm-and-fm', role: 'direct', note: 'Instantaneous frequency deviation Δf_sound carries TV audio independently.' },
      { topicId: 'fm-generation', role: 'direct', note: 'VCO sound modulator operating at standard sound intercarrier offset.' },
      { topicId: 'fm-spectrum-bandwidth', role: 'supporting', note: 'Sound FM sidebands stay well below adjacent channel guard band.' },
    ],
  },
  {
    index: 7,
    id: 'tv-stage-7',
    shortLabel: 'RF Combiner & PA',
    title: '7. RF Channel Combiner & Power Amplifier',
    section: 'transmitter',
    purpose: 'Diplexes the VSB picture carrier and FM sound carrier into one standard 6/7/8 MHz channel mask.',
    relatedTopics: [
      { topicId: 'signals-and-spectra', role: 'direct', note: 'Composite RF channel showing picture carrier, VSB skirt, and sound carrier.' },
      { topicId: 'fourier-transform-bandwidth', role: 'direct', note: 'Verifies total channel occupancy against the regional TV channel mask.' },
    ],
  },
  {
    index: 8,
    id: 'tv-stage-8',
    shortLabel: 'TX Antenna',
    title: '8. Transmitting Antenna (VHF/UHF Broadcast)',
    section: 'transmitter',
    purpose: 'Radiates combined picture and sound carriers horizontally using VHF/UHF dipole array geometry.',
    relatedTopics: [
      { topicId: 'why-modulate', role: 'direct', note: 'At 67–184 MHz VHF, half-wave dipole elements shrink to 0.8–2.2 m.' },
      { topicId: 'channel-link-budget', role: 'direct', note: 'TX antenna gain boosts radiated ERP across coverage area.' },
    ],
  },
  {
    index: 9,
    id: 'tv-stage-9',
    shortLabel: 'TV Channel',
    title: '9. Propagation Channel (Attenuation, Noise & Multipath Ghost)',
    section: 'channel',
    purpose: 'Applies path loss, thermal/ambient RF snow noise, adjacent interference, and delayed multipath echo causing ghosts.',
    relatedTopics: [
      { topicId: 'channel-link-budget', role: 'direct', note: 'Computes VHF/UHF line-of-sight attenuation over distance.' },
      { topicId: 'random-signals-noise', role: 'direct', note: 'Additive RF noise translates visibly into raster snow speckles.' },
    ],
  },
  {
    index: 10,
    id: 'tv-stage-10',
    shortLabel: 'RX Tuner',
    title: '10. Receive Antenna & RF Tuner',
    section: 'receiver',
    purpose: 'Captures weak broadcast RF energy, selects the desired TV channel, and sets front-end LNA noise figure.',
    relatedTopics: [
      { topicId: 'thermal-noise-figure', role: 'direct', note: 'First-stage tuner LNA noise figure controls snowy fringe threshold.' },
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'Preselector rejects image and out-of-band broadcast channels.' },
    ],
  },
  {
    index: 11,
    id: 'tv-stage-11',
    shortLabel: 'Mixer & LO',
    title: '11. Mixer and Local Oscillator (Superheterodyne IF)',
    section: 'receiver',
    purpose: 'Translates both picture and sound carriers together to fixed television intermediate frequencies.',
    relatedTopics: [
      { topicId: 'superheterodyne-receiver', role: 'direct', note: 'High-side LO flips f_IF_sound below f_IF_pic while keeping exact intercarrier spacing.' },
    ],
  },
  {
    index: 12,
    id: 'tv-stage-12',
    shortLabel: 'IF & VSB Filter',
    title: '12. IF Amplification & VSB Nyquist Shaping Filter',
    section: 'receiver',
    purpose: 'Applies the complementary Nyquist vestigial slope around f_IF_pic and isolates the sound intercarrier.',
    relatedTopics: [
      { topicId: 'vsb', role: 'direct', note: 'Combined TX × RX vestigial response satisfies H(+δ) + H(−δ) = 1.' },
      { topicId: 'systems-and-filters', role: 'direct', note: 'IF SAW bandpass shaping prevents color/sound beats in video.' },
    ],
  },
  {
    index: 13,
    id: 'tv-stage-13',
    shortLabel: 'Picture Detector',
    title: '13. Picture Detector & Sync Separator',
    section: 'receiver',
    purpose: 'Demodulates the VSB picture carrier (envelope or synchronous), inverts negative mod, and separates sync pulses.',
    relatedTopics: [
      { topicId: 'noise-in-am-dsb-ssb', role: 'direct', note: 'Envelope vs coherent detection noise behavior on VSB residual carrier.' },
      { topicId: 'hilbert-complex-envelope', role: 'supporting', note: 'Quadrature VSB component causes slight envelope distortion avoided by synchronous detection.' },
    ],
  },
  {
    index: 14,
    id: 'tv-stage-14',
    shortLabel: 'Picture Display',
    title: '14. Picture Reconstruction & Display',
    section: 'destination',
    purpose: 'Synchronizes on horizontal/vertical sync pulses and reconstructs the 2D scene showing snow and multipath ghosts.',
    relatedTopics: [
      { topicId: 'audio-video-system', role: 'direct', note: 'Line-by-line 1D signal rebuilt into visible 2D frame with PSNR quality check.' },
      { topicId: 'comparing-schemes', role: 'supporting', note: 'Contrasts VSB picture fidelity against DSB and SSB.' },
    ],
  },
  {
    index: 15,
    id: 'tv-stage-15',
    shortLabel: 'Sound Receiver',
    title: '15. Television Sound Receiver (IF → FM Demod → Speaker)',
    section: 'destination',
    purpose: 'Extracts the separate FM sound carrier, limits amplitude noise, demodulates audio, and drives the speaker.',
    relatedTopics: [
      { topicId: 'fm-demodulation', role: 'direct', note: 'FM limiter + discriminator isolates sound from video amplitude modulation.' },
      { topicId: 'noise-in-fm', role: 'direct', note: 'Explains why TV audio stays clear even when picture starts showing snow.' },
    ],
  },
];

export const TV_OTHER_SYSTEM_TOPIC_MAP: Record<string, { systemName: string; roleDescription: string }> = {
  'dsb-sc': {
    systemName: 'FM Radio Stereo (Stage 4) / HF SSB (Stage 3)',
    roleDescription: 'Suppressed-carrier DSB-SC carries FM stereo L−R and forms the balanced modulator in HF SSB, whereas TV video retains a carrier.',
  },
  ssb: {
    systemName: 'HF Voice Radio (SSB)',
    roleDescription: 'Pure single-sideband removes all carrier and second sideband, which would distort low-frequency video pedestals and sync pulses.',
  },
  'am-broadcast-receiver': {
    systemName: 'AM Radio Broadcast (Stages 9–16)',
    roleDescription: 'MW AM receivers use 455 kHz IF and symmetric DSB envelope detectors rather than wideband VSB Nyquist IF shaping.',
  },
  'fm-broadcast-receiver-stereo': {
    systemName: 'FM Radio Broadcast and Stereo',
    roleDescription: 'VHF stereo multiplex with 19 kHz pilot is used in FM radio rather than standard mono TV intercarrier sound.',
  },
  'pre-emphasis-de-emphasis': {
    systemName: 'FM Radio Broadcast and Stereo (Stages 3 & 16)',
    roleDescription: 'While broadcast TV sound also uses pre-emphasis in hardware, this simulator models pre/de-emphasis interactively in FM Stereo.',
  },
  'rtl-sdr': {
    systemName: 'Real Signals (RTL-SDR)',
    roleDescription: 'An RTL-SDR (2.4 MS/s) is narrower than a full 6–8 MHz TV channel, though it can inspect narrowband FM/AM carriers.',
  },
};

export function generateTvTestFrame(scene: TvSceneKind): Float32Array {
  const frame = new Float32Array(TV_FRAME_W * TV_FRAME_H);

  for (let y = 0; y < TV_FRAME_H; y++) {
    const ny = y / (TV_FRAME_H - 1);
    for (let x = 0; x < TV_FRAME_W; x++) {
      const nx = x / (TV_FRAME_W - 1);
      let lum = 0.2;

      if (scene === 'bars-resolution') {
        if (y < TV_FRAME_H * 0.56) {
          // 7 vertical luminance bars (descending brightness)
          const barIdx = Math.min(6, Math.floor(nx * 7));
          lum = 0.94 - barIdx * 0.135;
        } else if (y < TV_FRAME_H * 0.78) {
          // Smooth luminance ramp
          lum = 0.08 + 0.86 * nx;
        } else {
          // Multi-frequency horizontal resolution grating (coarse -> ~3.3 MHz fine stripes)
          const zone = Math.floor(nx * 4);
          const periodPx = zone === 0 ? 12 : zone === 1 ? 8 : zone === 2 ? 6 : 4;
          lum = Math.floor(x / (periodPx / 2)) % 2 === 0 ? 0.92 : 0.1;
        }
      } else if (scene === 'test-card') {
        // Dark gray background grid + central circle + crosshairs + step bars + fine patch
        const isGrid = x % 12 === 0 || y % 10 === 0;
        lum = isGrid ? 0.42 : 0.18;

        const dx = (x - TV_FRAME_W * 0.5) / (TV_FRAME_H * 0.42);
        const dy = (y - TV_FRAME_H * 0.5) / (TV_FRAME_H * 0.42);
        const r = Math.hypot(dx, dy);

        if (Math.abs(r - 1.0) < 0.065) {
          lum = 0.95; // crisp outer ring
        } else if (r < 0.92) {
          if (Math.abs(y - TV_FRAME_H * 0.5) < 1.2 || Math.abs(x - TV_FRAME_W * 0.5) < 1.2) {
            lum = 0.95; // crosshair
          } else if (y < TV_FRAME_H * 0.38) {
            // Step grayscale inside upper half of circle
            lum = 0.2 + 0.72 * Math.floor(nx * 5) / 4;
          } else if (y > TV_FRAME_H * 0.62) {
            // 2.5 MHz resolution bars inside bottom of circle
            lum = Math.floor(x / 4) % 2 === 0 ? 0.9 : 0.15;
          } else {
            lum = 0.52;
          }
        }
        // Corner white calibration squares
        if ((x >= 5 && x <= 14 && y >= 5 && y <= 13) || (x >= TV_FRAME_W - 15 && x <= TV_FRAME_W - 6 && y >= 5 && y <= 13)) {
          lum = 0.96;
        }
      } else {
        // Broadcast tower & mountain horizon landscape
        lum = 0.85 - 0.32 * ny; // bright sky gradient
        const ridge = 0.62 + 0.14 * Math.sin(nx * 7.2 + 0.5) + 0.06 * Math.cos(nx * 19);
        if (ny > ridge) {
          lum = 0.22 + 0.08 * Math.sin(nx * 14);
        }
        if (ny > 0.8) {
          lum = (Math.floor(x / 6) + Math.floor(y / 3)) % 2 === 0 ? 0.34 : 0.24;
        }
        // High-contrast broadcast tower silhouette + beacon + bright station banner block
        const towerX = Math.floor(TV_FRAME_W * 0.72);
        const distT = Math.abs(x - towerX);
        const halfW = 0.6 + Math.max(0, (ny - 0.18) * 5.2);
        if (ny >= 0.18 && ny <= 0.82 && distT <= halfW) {
          lum = (y % 4 === 0 && distT < halfW * 0.7) ? 0.82 : 0.08;
        }
        if (ny >= 0.13 && ny < 0.19 && distT <= 1.8) lum = 0.98;
        // High-contrast station ID plaque on left
        if (x >= 10 && x <= 38 && y >= 10 && y <= 20) {
          lum = x >= 12 && x <= 36 && y >= 12 && y <= 18 && x % 4 < 2 ? 0.96 : 0.1;
        }
      }

      frame[y * TV_FRAME_W + x] = Math.max(0.02, Math.min(0.98, lum));
    }
  }
  return frame;
}

function encodeFrameToCompositeVideo(
  frame: Float32Array,
  followSignalTone: boolean,
  toneFreqSimHz: number,
): { video1D: Float32Array; sampleLineIdeal: Float32Array } {
  const video1D = new Float32Array(SIM_N);
  const syncLevel = -0.35;
  const blankLevel = 0.0;

  for (let line = 0; line < TV_TOTAL_LINES; line++) {
    const base = line * SAMPLES_PER_LINE;
    const isVBlank = line < TV_VBLANK_LINES;
    const rowIdx = Math.max(0, Math.min(TV_FRAME_H - 1, line - TV_VBLANK_LINES));

    for (let s = 0; s < SAMPLES_PER_LINE; s++) {
      if (isVBlank) {
        // Serrated vertical sync pulses on lines 0..1, blanking on 2..3
        if (line < 2) {
          video1D[base + s] = s < 110 || (s >= 128 && s < 238) ? syncLevel : blankLevel;
        } else {
          video1D[base + s] = s < 20 ? syncLevel : blankLevel;
        }
        continue;
      }

      if (s < 20) {
        video1D[base + s] = syncLevel; // Horizontal sync pulse
      } else if (s < 36) {
        video1D[base + s] = blankLevel; // Back porch
      } else if (s < 228) {
        // Active video (192 samples mapping smoothly across 96 pixels)
        if (followSignalTone) {
          const t = (base + s) / SIM_FS;
          video1D[base + s] = 0.5 + 0.38 * Math.cos(2 * Math.PI * toneFreqSimHz * t);
        } else {
          const pxPos = ((s - 36) / 192) * (TV_FRAME_W - 1);
          const p0 = Math.floor(pxPos);
          const p1 = Math.min(TV_FRAME_W - 1, p0 + 1);
          const frac = pxPos - p0;
          const lum = frame[rowIdx * TV_FRAME_W + p0] * (1 - frac) + frame[rowIdx * TV_FRAME_W + p1] * frac;
          video1D[base + s] = 0.06 + 0.9 * lum;
        }
      } else {
        video1D[base + s] = blankLevel; // Front porch
      }
    }
  }

  const midLine = Math.floor(TV_TOTAL_LINES / 2);
  const sampleLineIdeal = video1D.subarray(midLine * SAMPLES_PER_LINE, (midLine + 1) * SAMPLES_PER_LINE).slice();
  return { video1D, sampleLineIdeal };
}

function decodeCompositeVideoToFrame(video1D: Float32Array): Float32Array {
  const out = new Float32Array(TV_FRAME_W * TV_FRAME_H);
  for (let row = 0; row < TV_FRAME_H; row++) {
    const lineBase = (row + TV_VBLANK_LINES) * SAMPLES_PER_LINE;
    for (let x = 0; x < TV_FRAME_W; x++) {
      const sCenter = 36 + (x / (TV_FRAME_W - 1)) * 191;
      const s0 = Math.min(227, Math.max(36, Math.floor(sCenter)));
      const s1 = Math.min(227, s0 + 1);
      const frac = sCenter - s0;
      const v = video1D[lineBase + s0] * (1 - frac) + video1D[lineBase + s1] * frac;
      const lum = (v - 0.06) / 0.9;
      out[row * TV_FRAME_W + x] = Math.max(0, Math.min(1, lum));
    }
  }
  return out;
}

export interface AnalogTvExtendedResult extends EndToEndSystemResult {
  originalFrame: Float32Array;
  recoveredFrame: Float32Array;
  diffFrame: Float32Array;
  frameWidth: number;
  frameHeight: number;
  psnrDb: number;
  incompatibilityWarnings: string[];
  lineTimeAxisUs: Float32Array;
  idealLineSamples: Float32Array;
  recoveredLineSamples: Float32Array;
  vsbCurveData: {
    offsetMhz: number[];
    txResp: number[];
    rxResp: number[];
    combinedResp: number[];
    nyquistSum: number[];
  };
}

export function evaluateAnalogTvSystem(params: AnalogTvParams): AnalogTvExtendedResult {
  const profile = TV_STANDARD_PROFILES[params.standardId];
  const simFs = SIM_FS;
  const n = SIM_N;

  const timeAxisSec = new Float32Array(n);
  for (let i = 0; i < n; i++) timeAxisSec[i] = i / simFs;

  const lineTimeAxisUs = new Float32Array(SAMPLES_PER_LINE);
  for (let s = 0; s < SAMPLES_PER_LINE; s++) {
    lineTimeAxisUs[s] = (s / (SAMPLES_PER_LINE - 1)) * profile.linePeriodUs;
  }

  // Compatibility checks against selected standard
  const incompatibilityWarnings: string[] = [];
  if (params.videoBandwidthMhz >= params.soundOffsetMhz - 0.35) {
    incompatibilityWarnings.push(
      `Video bandwidth (${params.videoBandwidthMhz.toFixed(1)} MHz) encroaches on sound carrier offset (+${params.soundOffsetMhz.toFixed(1)} MHz) — luminance/sound beat interference will occur.`,
    );
  }
  if (params.videoBandwidthMhz + params.vsbVestigeMhz + 0.5 > params.channelBandwidthMhz) {
    incompatibilityWarnings.push(
      `VSB span (${(params.videoBandwidthMhz + params.vsbVestigeMhz).toFixed(2)} MHz) exceeds channel mask (${params.channelBandwidthMhz.toFixed(1)} MHz).`,
    );
  }
  if (params.rxIfBandwidthMhz < params.videoBandwidthMhz + 0.3) {
    incompatibilityWarnings.push(
      `Receiver IF bandwidth (${params.rxIfBandwidthMhz.toFixed(1)} MHz) is narrower than transmitted video (${params.videoBandwidthMhz.toFixed(1)} MHz) — edge detail will blur.`,
    );
  }
  if (Math.abs(params.rxDialMhz - params.pictureCarrierMhz) > 0.2) {
    incompatibilityWarnings.push(
      `Tuner (${params.rxDialMhz.toFixed(2)} MHz) is detuned from picture carrier (${params.pictureCarrierMhz.toFixed(2)} MHz) by ${(params.rxDialMhz - params.pictureCarrierMhz).toFixed(2)} MHz.`,
    );
  }

  // Stage 1 & 2: Visual Scene & Camera
  const originalFrame = generateTvTestFrame(params.sceneKind);
  const toneSimHz = SAMPLES_PER_LINE * (SIM_FS / SAMPLES_PER_LINE) * 0.002 + Math.max(400, params.toneFreqHz) * 80;
  const { video1D: rawScanVideo, sampleLineIdeal } = encodeFrameToCompositeVideo(
    originalFrame,
    params.followSignalTone,
    toneSimHz,
  );

  // Camera raw brightness (pure active luminance without sync pulses)
  const cameraActiveOnly = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    cameraActiveOnly[i] = Math.max(0, rawScanVideo[i]);
  }

  // Stage 4: Video Bandwidth Limiting (preserve sync edge nicely unless extreme)
  const videoBwSimHz = Math.max(80_000, params.videoBandwidthMhz * SIM_HZ_PER_MHZ);
  const videoProcessed = applySimpleButterworthLp(rawScanVideo, simFs, videoBwSimHz, 6);

  // Stage 5: VSB Picture Modulator
  // Picture carrier placement in sim band
  const simTxPicHz = 1_050_000;
  const detuneSimHz = Math.max(-450_000, Math.min(450_000, (params.pictureCarrierMhz - params.rxDialMhz) * SIM_HZ_PER_MHZ));
  const simPicChannelHz = simTxPicHz + detuneSimHz;

  // Compute envelope according to Negative or Positive modulation standard
  const amEnvelope = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-0.4, Math.min(1.05, videoProcessed[i]));
    if (profile.polarity === 'negative') {
      // Sync tip (-0.35) -> 1.00; Blanking (0) -> 0.74; White (+1.0) -> 0.14 residual carrier
      const norm = (v + 0.35) / 1.35; // 0 at sync, 1 at white
      amEnvelope[i] = Math.max(0.12, 1.0 - 0.86 * norm);
    } else {
      // Positive mod (System L): Sync tip (-0.35) -> 0.08; Blanking (0) -> 0.30; White (+1.0) -> 1.00
      const norm = (v + 0.35) / 1.35;
      amEnvelope[i] = Math.max(0.06, 0.08 + 0.92 * norm);
    }
  }

  const dsbPicture = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    dsbPicture[i] = amEnvelope[i] * Math.cos(2 * Math.PI * simPicChannelHz * timeAxisSec[i]);
  }

  // TX VSB asymmetric shaping filter: flat across [-vestige .. +videoBw], smooth roll-off beyond -vestige
  const vestigeSimHz = Math.max(40_000, params.vsbVestigeMhz * SIM_HZ_PER_MHZ);
  const txVsbTiltSpanHz = Math.max(25_000, vestigeSimHz * 0.45);
  const txVsbGain = (fAbs: number): number => {
    const d = fAbs - simPicChannelHz;
    if (d >= -vestigeSimHz && d <= videoBwSimHz * 1.02) return 1.0;
    if (d < -vestigeSimHz && d > -(vestigeSimHz + txVsbTiltSpanHz)) {
      const u = (d - (-(vestigeSimHz + txVsbTiltSpanHz))) / txVsbTiltSpanHz;
      return 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, u))));
    }
    if (d > videoBwSimHz * 1.02 && d < videoBwSimHz * 1.18) {
      const u = 1 - (d - videoBwSimHz * 1.02) / (videoBwSimHz * 0.16);
      return 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, u))));
    }
    return 0.0;
  };
  const txVsbPicture = applyFrequencyDomainFilter(dsbPicture, simFs, (f) => ({
    re: txVsbGain(Math.abs(f)),
    im: 0,
  }));

  // Stage 6: Television Sound Transmitter (Mic -> Audio -> FM at +soundOffset)
  const audioSimRateScale = 44100; // target Web Audio playback sample rate
  const audioSynthRateHz = simFs / 8; // 614.4 kHz: keeps 680 Hz tone at 5.44 kHz & speech < 12 kHz inside simFs without pitch shift in playback
  const audioOrigSim = synthesizeProgramSignal({
    sourceKind: params.followSignalTone ? 'test-tone' : params.audioSourceKind,
    followSignalTone: params.followSignalTone,
    sampleCount: n,
    sampleRateHz: audioSynthRateHz,
    toneFreqHz: params.toneFreqHz,
    amplitudeV: 0.9,
    customSamples: params.customAudioSamples,
  });
  const soundDevSimHz = Math.max(8_000, (params.soundDeviationKhz / 1000) * SIM_HZ_PER_MHZ * 3.5);
  const simTxSoundHz = simPicChannelHz + params.soundOffsetMhz * SIM_HZ_PER_MHZ;
  const fmSoundTx = new Float32Array(n);
  let phaseAcc = 0;
  const dt = 1 / simFs;
  for (let i = 0; i < n; i++) {
    phaseAcc += 2 * Math.PI * (simTxSoundHz + soundDevSimHz * audioOrigSim[i]) * dt;
    fmSoundTx[i] = 0.34 * Math.cos(phaseAcc); // TV sound typically ~-10 dB below peak sync picture carrier
  }

  // Stage 7: RF Channel Combiner + PA
  const rfCombined = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    rfCombined[i] = txVsbPicture[i] + fmSoundTx[i];
  }

  // Stage 8: TX Antenna
  const lambdaM = C_LIGHT_M_S / (params.pictureCarrierMhz * 1e6);
  const txPolar = buildAntennaPolarPattern('half-wave-dipole', 1.0);
  const txAntGainLin = Math.pow(10, params.txAntennaGainDbi / 20);
  const txRadiated = new Float32Array(n);
  for (let i = 0; i < n; i++) txRadiated[i] = rfCombined[i] * txAntGainLin;

  // Stage 9: Propagation Channel (LOS FSPL + Noise "Snow" + Multipath Delayed Echo "Ghost" + Optional Adj Interferer)
  const fsplDb = 32.45 + 20 * Math.log10(Math.max(0.5, params.distanceKm)) + 20 * Math.log10(params.pictureCarrierMhz);
  const extraUrbanLossDb = Math.max(0, (params.distanceKm - 8) * 0.14);
  const totalPathLossDb = fsplDb + extraUrbanLossDb;

  // Link budget & Friis NF cascade
  const txPowerDbm = 10 * Math.log10(params.txPowerKw * 1e6);
  const tvLinkBwHz = params.rxIfBandwidthMhz * 1e6;
  const linkCascade = computeLinkAndFriisCascade({
    initialPowerDbm: txPowerDbm,
    bandwidthHz: tvLinkBwHz,
    rfCascadeStartIdx: 4,
    stages: [
      { stageName: 'TX Combiner', gainDb: 0, nfDb: 0, note: 'VSB Picture + FM Sound diplexed' },
      { stageName: 'TX Feeder', gainDb: -params.txFeederLossDb, nfDb: params.txFeederLossDb, note: 'Tower coax loss' },
      { stageName: 'TX Antenna', gainDb: params.txAntennaGainDbi, nfDb: 0, note: 'VHF/UHF dipole bay' },
      { stageName: 'TV Channel', gainDb: -totalPathLossDb, nfDb: 0, externalNoiseDbm: -102 + params.noiseLevel * 2.1, note: 'LOS + multipath + ambient RF noise' },
      { stageName: 'RX Antenna', gainDb: params.rxAntennaGainDbi, nfDb: 0, note: 'Rooftop Yagi / dipole' },
      { stageName: 'RX Tuner LNA', gainDb: 18.0, nfDb: 3.8, note: 'VHF/UHF tuner front end' },
      { stageName: 'Mixer & LO', gainDb: -6.0, nfDb: 6.5, note: 'Superheterodyne conversion' },
      { stageName: 'IF & VSB SAW', gainDb: 46.0, nfDb: 4.5, note: 'Nyquist VSB + sound trap' },
    ],
  });

  // Construct RF Channel Output with real time-delayed ghost echo + AWGN snow noise + interferer
  const rxPreGain = 1.0 / Math.max(0.5, Math.sqrt(params.distanceKm / 12));
  const delaySamples = Math.max(0, Math.round((params.echoDelayUs / profile.linePeriodUs) * SAMPLES_PER_LINE));
  const noiseSigma = 0.028 * params.noiseLevel * Math.sqrt(Math.max(0.5, params.distanceKm / 18));
  const noiseBuf = new Float32Array(n);
  fillGaussianNoise(noiseBuf, noiseSigma, 419);

  // Adjacent TV channel carrier (e.g. -6/-7 MHz below)
  const adjOffsetSimHz = (params.channelBandwidthMhz - 0.5) * SIM_HZ_PER_MHZ;
  const adjAmp = params.interfererEnabled ? 0.55 * Math.pow(10, params.interfererLevelDbRel / 20) : 0;

  // Align echo carrier phase smoothly so delayed envelope reflects cleanly in both negative & positive profiles
  const echoPhaseFactor = delaySamples > 0 ? Math.cos(2 * Math.PI * simPicChannelHz * (delaySamples / simFs)) : 1;
  const echoPolarityFix = Math.abs(echoPhaseFactor) > 0.25 ? Math.sign(echoPhaseFactor) : 1;

  const rfChannelOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const direct = rfCombined[i] * rxPreGain;
    let echo = 0;
    if (delaySamples > 0 && params.echoAmplitude > 0.005) {
      const srcIdx = i - delaySamples;
      if (srcIdx >= 0) {
        // Delayed RF copy; scale sign gently so constructive ghost always demonstrates displaced image reliably
        echo = params.echoAmplitude * echoPolarityFix * rfCombined[srcIdx] * rxPreGain;
      }
    }
    const adj = adjAmp > 0 ? adjAmp * rxPreGain * Math.cos(2 * Math.PI * (simPicChannelHz - adjOffsetSimHz) * timeAxisSec[i]) : 0;
    rfChannelOut[i] = direct + echo + adj + noiseBuf[i];
  }

  // Stage 10: Receive Antenna & RF Tuner Preselector
  const rxTunerBpf = applyFrequencyDomainFilter(rfChannelOut, simFs, (f) => {
    const af = Math.abs(f);
    const chLow = simTxPicHz - vestigeSimHz * 1.4;
    const chHigh = simTxPicHz + (params.soundOffsetMhz + 0.35) * SIM_HZ_PER_MHZ;
    if (af >= chLow && af <= chHigh) return { re: 1, im: 0 };
    const dist = af < chLow ? chLow - af : af - chHigh;
    const atten = 1 / Math.sqrt(1 + Math.pow(dist / 90_000, 6));
    return { re: atten, im: 0 };
  });

  // Stage 11: Mixer & Local Oscillator -> IF
  const simIfPicHz = params.rxLoInjection === 'high-side' ? 950_000 : 380_000;
  const simLoHz = params.rxLoInjection === 'high-side' ? simTxPicHz + simIfPicHz : simTxPicHz - simIfPicHz;
  const mixed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    mixed[i] = rxTunerBpf[i] * 2.0 * Math.cos(2 * Math.PI * simLoHz * timeAxisSec[i]);
  }
  const simIfSoundHz =
    params.rxLoInjection === 'high-side'
      ? simIfPicHz - params.soundOffsetMhz * SIM_HZ_PER_MHZ
      : simIfPicHz + params.soundOffsetMhz * SIM_HZ_PER_MHZ;

  // Stage 12: IF Amplification & Nyquist VSB Shaping Filter + Sound Trap (picture path)
  const rxNyquistSpanSimHz = vestigeSimHz;
  const soundOffsetSimHz = params.soundOffsetMhz * SIM_HZ_PER_MHZ;
  const soundTrapActive = params.videoBandwidthMhz < params.soundOffsetMhz - 0.15;
  const rxVideoUpperGuardSimHz = soundTrapActive
    ? Math.max(120_000, soundOffsetSimHz - Math.max(32_000, soundDevSimHz * 1.8))
    : soundOffsetSimHz + 60_000;
  const rxVideoMaxSimHz = Math.min(
    videoBwSimHz * 1.02,
    params.rxIfBandwidthMhz * SIM_HZ_PER_MHZ * 0.88,
    rxVideoUpperGuardSimHz,
  );
  const rxUpperRollSpanHz = soundTrapActive
    ? Math.max(12_000, Math.min(40_000, soundOffsetSimHz - rxVideoMaxSimHz - 18_000))
    : 70_000;

  const rxVsbGainRelPic = (dPicSigned: number): number => {
    // dPicSigned > 0 means towards full original USB (i.e. below f_IF_pic in high-side, above in low-side)
    if (dPicSigned < -rxNyquistSpanSimHz) return 0;
    let baseGain = 0;
    if (dPicSigned <= rxNyquistSpanSimHz) {
      baseGain = 0.5 + 0.5 * (dPicSigned / rxNyquistSpanSimHz);
    } else if (dPicSigned <= rxVideoMaxSimHz) {
      baseGain = 1.0;
    } else if (dPicSigned <= rxVideoMaxSimHz + rxUpperRollSpanHz) {
      const u = 1 - (dPicSigned - rxVideoMaxSimHz) / Math.max(1, rxUpperRollSpanHz);
      baseGain = 0.5 * (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, u))));
    }
    if (baseGain > 0 && soundTrapActive) {
      const distSound = Math.abs(dPicSigned - soundOffsetSimHz);
      const trapHalf = Math.max(36_000, soundDevSimHz * 1.9);
      if (distSound < trapHalf) {
        const notch = Math.pow(distSound / trapHalf, 4);
        baseGain *= Math.max(0.002, notch);
      }
    }
    return baseGain;
  };

  const ifPictureShaped = applyFrequencyDomainFilter(mixed, simFs, (f) => {
    const af = Math.abs(f);
    // Only keep IF picture passband around simIfPicHz
    const dSigned = params.rxLoInjection === 'high-side' ? simIfPicHz - af : af - simIfPicHz;
    return { re: rxVsbGainRelPic(dSigned), im: 0 };
  });

  // Build Nyquist response curves for Stage 5 / 12 visualization
  const vsbCurveData = {
    offsetMhz: [] as number[],
    txResp: [] as number[],
    rxResp: [] as number[],
    combinedResp: [] as number[],
    nyquistSum: [] as number[],
  };
  for (let k = -20; k <= 60; k++) {
    const offMhz = k * 0.1;
    const offSim = offMhz * SIM_HZ_PER_MHZ;
    const txG = txVsbGain(simPicChannelHz + offSim);
    const rxG = rxVsbGainRelPic(offSim);
    const comb = txG * rxG;
    const txOpp = txVsbGain(simPicChannelHz - offSim);
    const rxOpp = rxVsbGainRelPic(-offSim);
    vsbCurveData.offsetMhz.push(Number(offMhz.toFixed(2)));
    vsbCurveData.txResp.push(Number(txG.toFixed(3)));
    vsbCurveData.rxResp.push(Number(rxG.toFixed(3)));
    vsbCurveData.combinedResp.push(Number(comb.toFixed(3)));
    vsbCurveData.nyquistSum.push(Number((comb + txOpp * rxOpp).toFixed(3)));
  }

  // Stage 13: Picture Detector (Envelope vs Synchronous) + Sync Separator
  const recoveredEnvRaw = new Float32Array(n);
  if (params.pictureDetectorMode === 'envelope') {
    const hil = hilbertTransformArray(ifPictureShaped);
    for (let i = 0; i < n; i++) {
      recoveredEnvRaw[i] = Math.hypot(ifPictureShaped[i], hil[i]);
    }
  } else {
    // Synchronous product detection using locally locked IF picture carrier
    const syncRefPhaseShift = 0;
    for (let i = 0; i < n; i++) {
      recoveredEnvRaw[i] = ifPictureShaped[i] * 2.0 * Math.cos(2 * Math.PI * simIfPicHz * timeAxisSec[i] + syncRefPhaseShift);
    }
  }
  const envFiltered = applySimpleButterworthLp(recoveredEnvRaw, simFs, Math.min(videoBwSimHz * 1.05, rxVideoMaxSimHz), 8);

  // Calibrate black/sync scale honestly from non-zero-noise mean & peak-to-peak across clean reference ratio
  // Measure mean & scale across active blanking/sync region without erasing snow or ghosting
  const envSortedSlice = envFiltered.subarray(TV_VBLANK_LINES * SAMPLES_PER_LINE, n);
  let meanEnv = 0;
  for (let i = 0; i < envSortedSlice.length; i++) meanEnv += envSortedSlice[i];
  meanEnv /= Math.max(1, envSortedSlice.length);

  let meanIdealEnv = 0;
  for (let i = TV_VBLANK_LINES * SAMPLES_PER_LINE; i < n; i++) meanIdealEnv += amEnvelope[i];
  meanIdealEnv /= Math.max(1, n - TV_VBLANK_LINES * SAMPLES_PER_LINE);

  const envGainCorrection = meanEnv > 1e-4 ? meanIdealEnv / meanEnv : 1;
  const recoveredVideo1D = new Float32Array(n);
  const separatedSync = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const envEst = envFiltered[i] * envGainCorrection;
    let vid: number;
    if (profile.polarity === 'negative') {
      const norm = (1.0 - envEst) / 0.86;
      vid = norm * 1.35 - 0.35;
    } else {
      const norm = (envEst - 0.08) / 0.92;
      vid = norm * 1.35 - 0.35;
    }
    recoveredVideo1D[i] = vid;
    separatedSync[i] = vid < -0.16 ? -0.35 : 0.0;
  }

  // Stage 14: Picture Reconstruction & PSNR
  const recoveredFrame = decodeCompositeVideoToFrame(recoveredVideo1D);
  const diffFrame = new Float32Array(originalFrame.length);
  let mse = 0;
  for (let k = 0; k < originalFrame.length; k++) {
    const d = recoveredFrame[k] - originalFrame[k];
    diffFrame[k] = Math.min(1, Math.abs(d) * 2.2);
    mse += d * d;
  }
  mse = Math.max(1e-6, mse / originalFrame.length);
  const psnrDb = Math.min(48, 10 * Math.log10(1.0 / mse));

  const midLine = Math.floor(TV_TOTAL_LINES / 2);
  const recoveredLineSamples = recoveredVideo1D.subarray(midLine * SAMPLES_PER_LINE, (midLine + 1) * SAMPLES_PER_LINE).slice();

  // Stage 15: Television Sound Receiver (IF -> Limiter -> FM Discriminator -> Audio)
  const soundIfBwSimHz = Math.max(76_000, soundDevSimHz * 3.2 + 44_000);
  const soundIfBpf = applyFrequencyDomainFilter(mixed, simFs, (f) => {
    const dist = Math.abs(Math.abs(f) - simIfSoundHz);
    if (dist <= soundIfBwSimHz * 0.5) return { re: 1, im: 0 };
    const ratio = dist / (soundIfBwSimHz * 0.55);
    return { re: 1 / Math.sqrt(1 + Math.pow(ratio, 8)), im: 0 };
  });

  // Limiter + Analytic FM discriminator
  const soundAnalyticQ = hilbertTransformArray(soundIfBpf);
  const soundLimitedI = new Float32Array(n);
  const soundLimitedQ = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const mag = Math.hypot(soundIfBpf[i], soundAnalyticQ[i]);
    if (mag > 1e-6) {
      soundLimitedI[i] = soundIfBpf[i] / mag;
      soundLimitedQ[i] = soundAnalyticQ[i] / mag;
    }
  }
  const soundDemodRaw = new Float32Array(n);
  const dirSign = params.rxLoInjection === 'high-side' ? -1 : 1;
  for (let i = 1; i < n; i++) {
    const re = soundLimitedI[i] * soundLimitedI[i - 1] + soundLimitedQ[i] * soundLimitedQ[i - 1];
    const im = soundLimitedQ[i] * soundLimitedI[i - 1] - soundLimitedI[i] * soundLimitedQ[i - 1];
    const dPhi = Math.atan2(im, re);
    const fInst = (dPhi * simFs) / (2 * Math.PI);
    soundDemodRaw[i] = (dirSign * (fInst - simIfSoundHz)) / Math.max(1, soundDevSimHz);
  }
  soundDemodRaw[0] = soundDemodRaw[1];
  const soundRecovered = applySimpleButterworthLp(soundDemodRaw, simFs, 24_000, 6);

  // Audio before/after comparison
  const soundComparison = evaluateBeforeAfterComparison({
    timeAxisSec,
    originalMono: audioOrigSim,
    recoveredMono: soundRecovered,
    sampleRateHz: simFs,
    specMaxFreqHz: 24_000,
    inputSnrDb: linkCascade.nodes[4]?.snrDb ?? 25,
    ifSnrDb: linkCascade.finalSnrDb,
    explanationNote:
      'TV sound rides on an independent FM intercarrier (+4.5 to +6.5 MHz), using limiting to stay clear even as snow appears on the AM/VSB picture.',
  });

  // Spectra for all 15 stages
  const s2 = computeStageSpectrum(cameraActiveOnly, simFs);
  const s3 = computeStageSpectrum(rawScanVideo, simFs);
  const s4 = computeStageSpectrum(videoProcessed, simFs);
  const s5 = computeStageSpectrum(txVsbPicture, simFs);
  const s6 = computeStageSpectrum(fmSoundTx, simFs);
  const s7 = computeStageSpectrum(rfCombined, simFs);
  const s8 = computeStageSpectrum(txRadiated, simFs);
  const s9 = computeStageSpectrum(rfChannelOut, simFs);
  const s10 = computeStageSpectrum(rxTunerBpf, simFs);
  const s11 = computeStageSpectrum(mixed, simFs);
  const s12 = computeStageSpectrum(ifPictureShaped, simFs);
  const s13 = computeStageSpectrum(recoveredVideo1D, simFs);
  const s15 = computeStageSpectrum(soundRecovered, simFs);

  // Complex envelope I/Q for VSB RF picture signal around simPicChannelHz
  const hilPic = hilbertTransformArray(txVsbPicture);
  const iEnv = new Float32Array(n);
  const qEnv = new Float32Array(n);
  const ampEnv = new Float32Array(n);
  const phEnv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const theta = 2 * Math.PI * simPicChannelHz * timeAxisSec[i];
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    iEnv[i] = txVsbPicture[i] * c + hilPic[i] * s;
    qEnv[i] = hilPic[i] * c - txVsbPicture[i] * s;
    ampEnv[i] = Math.hypot(iEnv[i], qEnv[i]);
    phEnv[i] = Math.atan2(qEnv[i], iEnv[i]);
  }

  const stageDetails: Array<Omit<EndToEndStageData, keyof StageDescriptor>> = [
    {
      // 1
      inputSignalName: 'Visual scene + audio',
      operationPerformed: `${TV_FRAME_W}×${TV_FRAME_H} scene & ${params.audioSourceKind} audio`,
      outputSignalName: '2D scene + program sound',
      formulaTex: `I(x,y) \\in [0, 1],\\; a(t)\\;\\text{audio}`,
      measurements: [
        { label: 'Standard', value: profile.id === 'system-m-6mhz' ? 'System M' : profile.id === 'system-bg-7mhz' ? 'System B/G' : 'System L' },
        { label: 'Lines / fps', value: `${profile.linesPerFrame} / ${profile.frameRateHz}` },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Original Audio a(t)', role: 'message', samples: audioOrigSim }],
      timeWindowSamples: 3200,
      freqHz: s2.freqHz,
      specTraces: [{ label: '|M_vid(f)|', role: 'message', magValues: s2.magV }],
      specMaxFreqHz: 900_000,
      extraVisualKind: 'tv-frame-pair',
      extraVisualData: {
        mode: 'source',
        originalFrame,
        recoveredFrame: originalFrame,
        diffFrame,
        width: TV_FRAME_W,
        height: TV_FRAME_H,
        psnrDb: 48,
      },
    },
    {
      // 2
      inputSignalName: 'Optical image I(x,y)',
      operationPerformed: 'Photoelectric luminance conversion',
      outputSignalName: 'Raw camera voltage v_cam(t)',
      formulaTex: `v_{\\text{cam}}(t) = K_{\\text{opt}} \\cdot L(x(t), y(t))`,
      measurements: [
        { label: 'RMS Voltage', value: measureStageStats(cameraActiveOnly).rmsV.toFixed(3), unit: 'V' },
        { label: 'Peak White', value: '0.96', unit: 'V' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Camera Luminance v_cam(t)', role: 'message', samples: cameraActiveOnly }],
      timeWindowSamples: SAMPLES_PER_LINE * 3,
      freqHz: s2.freqHz,
      specTraces: [{ label: '|V_cam(f)|', role: 'message', magValues: s2.magV }],
      specMaxFreqHz: 900_000,
    },
    {
      // 3
      inputSignalName: 'Camera voltage v_cam(t)',
      operationPerformed: `Line scan + H/V sync pulses (${profile.linePeriodUs.toFixed(1)} μs/line)`,
      outputSignalName: 'Composite baseband video v_comp(t)',
      formulaTex: `f_H = ${profile.lineFreqHz}\\text{ Hz},\\; T_H = ${profile.linePeriodUs.toFixed(2)}\\,\\mu\\text{s}`,
      measurements: [
        { label: 'Line rate f_H', value: `${(profile.lineFreqHz / 1000).toFixed(2)}`, unit: 'kHz' },
        { label: 'Sync tip', value: '-0.35', unit: 'V' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Composite Video + Sync', role: 'message', samples: rawScanVideo }],
      timeWindowSamples: SAMPLES_PER_LINE * 4,
      freqHz: s3.freqHz,
      specTraces: [{ label: '|V_comp(f)|', role: 'message', magValues: s3.magV }],
      specMaxFreqHz: 900_000,
      extraVisualKind: 'tv-scanline',
      extraVisualData: {
        title: `1D Horizontal Scanline (${profile.linePeriodUs.toFixed(1)} μs with H-Sync & Blanking)`,
        xAxisUs: lineTimeAxisUs,
        idealLine: sampleLineIdeal,
      },
    },
    {
      // 4
      inputSignalName: 'Composite video v_comp(t)',
      operationPerformed: `Video LPF at W_v = ${params.videoBandwidthMhz.toFixed(1)} MHz`,
      outputSignalName: 'Bandlimited video v_LP(t)',
      formulaTex: `W_{\\text{video}} = ${params.videoBandwidthMhz.toFixed(1)}\\text{ MHz} \\implies N_{\\text{harmonics}} \\approx ${Math.floor((params.videoBandwidthMhz * 1e6) / profile.lineFreqHz)}`,
      measurements: [
        { label: 'Video BW', value: params.videoBandwidthMhz.toFixed(1), unit: 'MHz' },
        { label: 'Polarity', value: profile.polarity === 'negative' ? 'Negative' : 'Positive' },
      ],
      warnings: incompatibilityWarnings.length > 0 ? incompatibilityWarnings : undefined,
      timeAxisSec,
      timeTraces: [
        { label: 'Bandlimited v_LP(t)', role: 'modulated', samples: videoProcessed },
        { label: 'Raw Video', role: 'theory', samples: rawScanVideo, dashed: true },
      ],
      timeWindowSamples: SAMPLES_PER_LINE * 3,
      freqHz: s4.freqHz,
      specTraces: [{ label: '|V_LP(f)|', role: 'modulated', magValues: s4.magV }],
      specMaxFreqHz: 950_000,
    },
    {
      // 5
      inputSignalName: 'Bandlimited video v_LP(t)',
      operationPerformed: `${profile.polarity} VSB-AM mod + −${params.vsbVestigeMhz.toFixed(2)} MHz vestige filter`,
      outputSignalName: 'VSB Picture RF s_VSB(t)',
      formulaTex: `s_{\\text{VSB}}(t) = \\big[A_c e_{\\text{pol}}(v(t))\\big]\\cos(2\\pi f_{\\text{pic}}t) * h_{\\text{VSB}}(t)`,
      measurements: [
        { label: 'Picture f_pic', value: params.pictureCarrierMhz.toFixed(2), unit: 'MHz' },
        { label: 'Vestige', value: `−${params.vsbVestigeMhz.toFixed(2)}`, unit: 'MHz' },
        { label: 'Mod polarity', value: profile.polarity },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'VSB Picture RF', role: 'modulated', samples: txVsbPicture }],
      timeWindowSamples: 900,
      freqHz: s5.freqHz,
      specTraces: [{ label: '|S_VSB(f)|', role: 'modulated', magValues: s5.magV }],
      specMinFreqHz: 750_000,
      specMaxFreqHz: 1_950_000,
      bandwidthBracketHz: [simPicChannelHz - vestigeSimHz, simPicChannelHz + videoBwSimHz],
      extraVisualKind: 'vsb-nyquist',
      extraVisualData: vsbCurveData,
    },
    {
      // 6
      inputSignalName: 'Program audio a(t)',
      operationPerformed: `FM mod at +${params.soundOffsetMhz.toFixed(1)} MHz (Δf = ±${params.soundDeviationKhz} kHz)`,
      outputSignalName: 'FM Sound RF s_snd(t)',
      formulaTex: `f_{\\text{sound}} = f_{\\text{pic}} + ${params.soundOffsetMhz.toFixed(1)}\\text{ MHz},\\; \\Delta f = \\pm${params.soundDeviationKhz}\\text{ kHz}`,
      measurements: [
        { label: 'Sound carrier', value: (params.pictureCarrierMhz + params.soundOffsetMhz).toFixed(2), unit: 'MHz' },
        { label: 'Deviation', value: `±${params.soundDeviationKhz}`, unit: 'kHz' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'FM Sound Carrier', role: 'carrier', samples: fmSoundTx }],
      timeWindowSamples: 600,
      freqHz: s6.freqHz,
      specTraces: [{ label: '|S_sound(f)|', role: 'carrier', magValues: s6.magV }],
      specMinFreqHz: 1_400_000,
      specMaxFreqHz: 2_100_000,
    },
    {
      // 7
      inputSignalName: 's_VSB(t) + s_sound(t)',
      operationPerformed: `Diplexer + Linear PA (${params.txPowerKw} kW) inside ${params.channelBandwidthMhz.toFixed(1)} MHz mask`,
      outputSignalName: 'Combined TV channel RF',
      formulaTex: `s_{\\text{TV}}(t) = s_{\\text{VSB}}(t) + s_{\\text{FM,snd}}(t),\\; B_{\\text{ch}} = ${params.channelBandwidthMhz.toFixed(1)}\\text{ MHz}`,
      measurements: [
        { label: 'Channel BW', value: params.channelBandwidthMhz.toFixed(1), unit: 'MHz' },
        { label: 'TX Power', value: params.txPowerKw.toFixed(0), unit: 'kW' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Combined TV Channel RF', role: 'modulated', samples: rfCombined }],
      timeWindowSamples: 900,
      freqHz: s7.freqHz,
      specTraces: [{ label: '|S_TV(f)|', role: 'modulated', magValues: s7.magV }],
      specMinFreqHz: 750_000,
      specMaxFreqHz: 2_100_000,
      bandwidthBracketHz: [simPicChannelHz - vestigeSimHz * 1.2, simTxSoundHz + 50_000],
    },
    {
      // 8
      inputSignalName: 'Combined TV RF',
      operationPerformed: `VHF/UHF antenna array (+${params.txAntennaGainDbi.toFixed(1)} dBi)`,
      outputSignalName: 'Radiated TV EM wave',
      formulaTex: `\\lambda = \\frac{c}{f_{\\text{pic}}} = ${lambdaM.toFixed(2)}\\text{ m},\\; L_{\\lambda/2} = ${(lambdaM / 2).toFixed(2)}\\text{ m}`,
      measurements: [
        { label: 'Wavelength λ', value: lambdaM.toFixed(2), unit: 'm' },
        { label: 'Half-wave', value: (lambdaM / 2).toFixed(2), unit: 'm' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Radiated TV Wave', role: 'modulated', samples: txRadiated }],
      timeWindowSamples: 900,
      freqHz: s8.freqHz,
      specTraces: [{ label: '|E_rad(f)|', role: 'modulated', magValues: s8.magV }],
      specMinFreqHz: 750_000,
      specMaxFreqHz: 2_100_000,
      extraVisualKind: 'polar-antenna',
      extraVisualData: {
        title: 'Broadcast Dipole Radiation Pattern',
        anglesRad: txPolar.anglesRad,
        radii: txPolar.radii,
      },
    },
    {
      // 9
      inputSignalName: 'Radiated TV wave',
      operationPerformed: `Path loss (${totalPathLossDb.toFixed(1)} dB) + Snow noise + Echo (${params.echoDelayUs.toFixed(1)} μs, α=${params.echoAmplitude.toFixed(2)})`,
      outputSignalName: 'Noisy + multipath RF',
      formulaTex: `r(t) = a_0 s_{\\text{TV}}(t) + \\alpha s_{\\text{TV}}(t - \\tau_{\\text{echo}}) + n(t)`,
      measurements: [
        { label: 'Ghost delay', value: params.echoDelayUs.toFixed(1), unit: 'μs' },
        { label: 'Ghost shift', value: ((params.echoDelayUs / profile.linePeriodUs) * TV_FRAME_W).toFixed(1), unit: 'px' },
        { label: 'Noise scale', value: params.noiseLevel.toFixed(1) },
      ],
      builtInTheoryNote:
        'Educational propagation model: multipath adds a physical delayed RF copy s(t−τ_echo), creating a displaced horizontal ghost; AWGN produces speckled raster snow.',
      timeAxisSec,
      timeTraces: [{ label: 'Channel RX + Echo + Noise', role: 'noise', samples: rfChannelOut }],
      timeWindowSamples: 900,
      freqHz: s9.freqHz,
      specTraces: [{ label: '|R_ch(f)|', role: 'noise', magValues: s9.magV }],
      specMinFreqHz: 750_000,
      specMaxFreqHz: 2_100_000,
    },
    {
      // 10
      inputSignalName: 'Incoming RF field',
      operationPerformed: `Channel ${params.rxDialMhz.toFixed(2)} MHz tuner BPF + LNA (NF = 3.8 dB)`,
      outputSignalName: 'Tuned TV RF',
      formulaTex: `f_{\\text{tune}} = ${params.rxDialMhz.toFixed(2)}\\text{ MHz},\\; F_{\\text{LNA}} = 3.8\\text{ dB}`,
      measurements: [
        { label: 'Tuned RF', value: params.rxDialMhz.toFixed(2), unit: 'MHz' },
        { label: 'RX Power', value: (linkCascade.nodes[4]?.signalDbm ?? -60).toFixed(1), unit: 'dBm' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Tuner Output', role: 'modulated', samples: rxTunerBpf }],
      timeWindowSamples: 900,
      freqHz: s10.freqHz,
      specTraces: [{ label: '|R_tuner(f)|', role: 'modulated', magValues: s10.magV }],
      specMinFreqHz: 750_000,
      specMaxFreqHz: 2_100_000,
    },
    {
      // 11
      inputSignalName: 'Tuned TV RF',
      operationPerformed: `${params.rxLoInjection === 'high-side' ? 'High-side' : 'Low-side'} LO mixing to IF`,
      outputSignalName: 'TV IF (Pic + Sound)',
      formulaTex:
        params.rxLoInjection === 'high-side'
          ? `f_{\\text{IF,pic}} = f_{\\text{LO}} - f_{\\text{pic}},\\; f_{\\text{IF,snd}} = f_{\\text{IF,pic}} - ${params.soundOffsetMhz.toFixed(1)}\\text{ MHz}`
          : `f_{\\text{IF,pic}} = f_{\\text{pic}} - f_{\\text{LO}},\\; f_{\\text{IF,snd}} = f_{\\text{IF,pic}} + ${params.soundOffsetMhz.toFixed(1)}\\text{ MHz}`,
      measurements: [
        { label: 'IF Picture', value: params.rxIfPictureMhz.toFixed(2), unit: 'MHz' },
        {
          label: 'IF Sound',
          value: (params.rxLoInjection === 'high-side'
            ? params.rxIfPictureMhz - params.soundOffsetMhz
            : params.rxIfPictureMhz + params.soundOffsetMhz
          ).toFixed(2),
          unit: 'MHz',
        },
        {
          label: 'Image f_img',
          value: (params.rxLoInjection === 'high-side'
            ? params.rxDialMhz + 2 * params.rxIfPictureMhz
            : Math.abs(params.rxDialMhz - 2 * params.rxIfPictureMhz)
          ).toFixed(1),
          unit: 'MHz',
        },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'Mixer IF Output', role: 'carrier', samples: mixed }],
      timeWindowSamples: 900,
      freqHz: s11.freqHz,
      specTraces: [{ label: '|R_mix(f)|', role: 'carrier', magValues: s11.magV }],
      specMinFreqHz: 100_000,
      specMaxFreqHz: 1_550_000,
    },
    {
      // 12
      inputSignalName: 'Mixed IF spectrum',
      operationPerformed: 'IF SAW Nyquist VSB slope (0.5 at f_IF_pic) + sound trap',
      outputSignalName: 'Nyquist-shaped VSB IF',
      formulaTex: `H_{\\text{tot}}(f_c + \\delta) + H_{\\text{tot}}(f_c - \\delta) = 1`,
      measurements: [
        { label: 'IF BW', value: params.rxIfBandwidthMhz.toFixed(1), unit: 'MHz' },
        { label: 'Carrier weight', value: '0.50 (−6 dB)' },
      ],
      timeAxisSec,
      timeTraces: [{ label: 'VSB IF Shaped', role: 'modulated', samples: ifPictureShaped }],
      timeWindowSamples: 900,
      freqHz: s12.freqHz,
      specTraces: [{ label: '|R_IF,VSB(f)|', role: 'modulated', magValues: s12.magV }],
      specMinFreqHz: 150_000,
      specMaxFreqHz: 1_300_000,
      extraVisualKind: 'vsb-nyquist',
      extraVisualData: vsbCurveData,
    },
    {
      // 13
      inputSignalName: 'Nyquist-shaped VSB IF',
      operationPerformed: `${params.pictureDetectorMode === 'envelope' ? 'Envelope detection' : 'Synchronous coherent detection'} + sync separator`,
      outputSignalName: 'Recovered video + H/V sync',
      formulaTex:
        params.pictureDetectorMode === 'envelope'
          ? `\\hat{v}(t) \\propto |r_{\\text{IF}}(t)| \\;(\\text{uses residual carrier})`
          : `\\hat{v}(t) = \\text{LPF}\\{2 r_{\\text{IF}}(t)\\cos(2\\pi f_{\\text{IF}}t)\\}`,
      measurements: [
        { label: 'Detector', value: params.pictureDetectorMode },
        { label: 'Detected RMS', value: measureStageStats(recoveredVideo1D).rmsV.toFixed(3), unit: 'V' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Recovered Video', role: 'recovered', samples: recoveredVideo1D },
        { label: 'Separated Sync', role: 'theory', samples: separatedSync, dashed: true },
      ],
      timeWindowSamples: SAMPLES_PER_LINE * 3,
      freqHz: s13.freqHz,
      specTraces: [{ label: '|V_rec(f)|', role: 'recovered', magValues: s13.magV }],
      specMaxFreqHz: 900_000,
      extraVisualKind: 'tv-scanline',
      extraVisualData: {
        title: 'Recovered vs Ideal 1D Scanline (Snow & Ghost Echo Visible)',
        xAxisUs: lineTimeAxisUs,
        idealLine: sampleLineIdeal,
        recoveredLine: recoveredLineSamples,
      },
    },
    {
      // 14
      inputSignalName: 'Recovered video + sync',
      operationPerformed: `Raster reconstruction (${TV_FRAME_W}×${TV_FRAME_H})`,
      outputSignalName: 'Displayed picture (with snow & ghosts)',
      formulaTex: `\\text{PSNR} = 10\\log_{10}\\!\\left(\\frac{1}{\\text{MSE}}\\right) = ${psnrDb.toFixed(1)}\\text{ dB}`,
      measurements: [
        { label: 'Picture PSNR', value: psnrDb.toFixed(1), unit: 'dB' },
        { label: 'Echo shift', value: ((params.echoDelayUs / profile.linePeriodUs) * TV_FRAME_W).toFixed(1), unit: 'px' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Recovered Line Stream', role: 'recovered', samples: recoveredVideo1D },
        { label: 'Original Line Stream', role: 'message', samples: rawScanVideo, dashed: true },
      ],
      timeWindowSamples: SAMPLES_PER_LINE * 3,
      freqHz: s13.freqHz,
      specTraces: [{ label: '|V_disp(f)|', role: 'recovered', magValues: s13.magV }],
      specMaxFreqHz: 900_000,
      extraVisualKind: 'tv-frame-pair',
      extraVisualData: {
        mode: 'compare',
        originalFrame,
        recoveredFrame,
        diffFrame,
        width: TV_FRAME_W,
        height: TV_FRAME_H,
        psnrDb,
      },
    },
    {
      // 15
      inputSignalName: 'Sound IF intercarrier',
      operationPerformed: 'Sound IF BPF → Hard Limiter → FM Discriminator → Speaker',
      outputSignalName: 'Recovered TV program audio',
      formulaTex: `\\hat{a}(t) = \\frac{1}{2\\pi k_f}\\frac{d}{dt}\\arg\\!\\big(r_{\\text{snd}}^+(t)\\big)`,
      measurements: [
        { label: 'Sound Out SNR', value: soundComparison.outputSnrDb.toFixed(1), unit: 'dB' },
        { label: 'Deviation', value: `±${params.soundDeviationKhz}`, unit: 'kHz' },
      ],
      timeAxisSec,
      timeTraces: [
        { label: 'Recovered TV Sound', role: 'recovered', samples: soundRecovered },
        { label: 'Original Sound', role: 'message', samples: audioOrigSim, dashed: true },
      ],
      timeWindowSamples: 3200,
      freqHz: s15.freqHz,
      specTraces: [{ label: '|A_rec(f)|', role: 'recovered', magValues: s15.magV }],
      specMaxFreqHz: 18_000,
    },
  ];

  const stages: EndToEndStageData[] = TV_STAGE_DESCRIPTORS.map((desc, idx) => ({
    ...desc,
    ...stageDetails[idx],
  }));

  const topicAccount = buildTopicAccountEntries(stages, TV_OTHER_SYSTEM_TOPIC_MAP);

  return {
    systemId: 'analog-tv',
    systemTitle: 'Analog Television Broadcast',
    realCarrierLabel: `${params.pictureCarrierMhz.toFixed(2)} MHz (Pic) / ${(params.pictureCarrierMhz + params.soundOffsetMhz).toFixed(2)} MHz (Snd)`,
    realChannelSpacingLabel: `${params.channelBandwidthMhz.toFixed(1)} MHz channel`,
    realIfLabel: `${params.rxIfPictureMhz.toFixed(2)} MHz Pic IF`,
    realModulationSummary: `VSB-AM Picture (${profile.polarity}) + FM Sound (+${params.soundOffsetMhz.toFixed(1)} MHz)`,
    simSampleRateHz: simFs,
    simDurationMs: (n / simFs) * 1000,
    stages,
    linkLevels: linkCascade.nodes,
    inputThermalNoiseDbm: linkCascade.inputThermalNoiseDbm,
    totalCascadeNfDb: linkCascade.totalCascadeNfDb,
    finalRfSnrDb: linkCascade.finalSnrDb,
    demodOutputSnrDb: soundComparison.outputSnrDb,
    propagationModelNote:
      'Educational VHF/UHF TV propagation & scaled RF model: carrier frequencies and bandwidths are scaled proportionally into the 4.9152 MHz simulation grid (1 MHz = 125 kHz sim) while retaining exact 64-line timing, asymmetric VSB Nyquist shaping, RF delayed-echo ghosting, and physical dBm/Friis NF calculations.',
    beforeAfter: soundComparison,
    iqView: {
      timeAxisSec,
      iSamples: iEnv,
      qSamples: qEnv,
      amplitudeEnv: ampEnv,
      phaseRad: phEnv,
      maxRangeV: 1.5,
      summaryNote:
        'Because VSB suppresses most of the lower sideband while keeping the upper sideband, the complex envelope g(t) = I(t) + jQ(t) acquires a Hilbert-like quadrature component Q(t) orthogonal to the real picture envelope I(t).',
    },
    topicAccount,
    audioPlaybackSampleRateHz: audioSimRateScale,
    originalAudioLeft: buildAudiblePreviewBuffer(audioOrigSim, audioSynthRateHz, audioSimRateScale),
    recoveredAudioLeft: buildAudiblePreviewBuffer(soundRecovered, audioSynthRateHz, audioSimRateScale),
    originalFrame,
    recoveredFrame,
    diffFrame,
    frameWidth: TV_FRAME_W,
    frameHeight: TV_FRAME_H,
    psnrDb,
    incompatibilityWarnings,
    lineTimeAxisUs,
    idealLineSamples: sampleLineIdeal,
    recoveredLineSamples,
    vsbCurveData,
  };
}

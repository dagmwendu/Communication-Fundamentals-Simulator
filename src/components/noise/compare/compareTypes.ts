import type { SignalRole } from '../../../constants/palette';
import type {
  NoiseFairnessBasis,
  SchemeId,
  TradeoffMessageKind,
  TxNormalizationMode,
} from '../../../engine/schemesTradeoffLab';

export interface SchemeMeta {
  id: SchemeId;
  shortLabel: string;
  fullName: string;
  role: SignalRole;
  keyDistinction: string;
}

export const SCHEME_META: SchemeMeta[] = [
  {
    id: 'AM',
    shortLabel: 'Conv. AM',
    fullName: 'Conventional AM (DSB + Carrier)',
    role: 'carrier',
    keyDistinction: 'Envelope detectable; carries unmodulated carrier power',
  },
  {
    id: 'DSB-SC',
    shortLabel: 'DSB-SC',
    fullName: 'Double-Sideband Suppressed Carrier',
    role: 'modulated',
    keyDistinction: '100% sideband power; requires phase-locked LO',
  },
  {
    id: 'SSB-SC',
    shortLabel: 'SSB-SC',
    fullName: 'Single-Sideband Suppressed Carrier',
    role: 'message',
    keyDistinction: 'Minimum RF width W; sensitive to Δf & low-freq cutoff',
  },
  {
    id: 'VSB',
    shortLabel: 'VSB',
    fullName: 'Vestigial Sideband',
    role: 'theory',
    keyDistinction: 'Preserves DC/low-freq pulses via complementary vestige',
  },
  {
    id: 'FM',
    shortLabel: 'FM',
    fullName: 'Frequency Modulation',
    role: 'recovered',
    keyDistinction: 'Constant envelope; Δf fixed by kf·Am with SNR gain',
  },
  {
    id: 'PM',
    shortLabel: 'PM',
    fullName: 'Analog Phase Modulation',
    role: 'noise',
    keyDistinction: 'Constant envelope; Δf scales with βp·fm (dm/dt)',
  },
];

export const MESSAGE_OPTIONS: Array<{ id: TradeoffMessageKind; label: string }> = [
  { id: 'sinusoid', label: 'Sinusoid' },
  { id: 'speech-audio', label: 'Speech-like' },
  { id: 'multi-tone', label: 'Multi-tone' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'square-pulse', label: 'Square / Pulse' },
  { id: 'audio-file', label: 'Uploaded Audio' },
];

export const TX_NORM_OPTIONS: Array<{ id: TxNormalizationMode; label: string; summary: string }> = [
  {
    id: 'equal-avg-power',
    label: 'Equal Avg TX Power',
    summary: 'Fixes P_T across all 6 schemes (fair power-budget comparison).',
  },
  {
    id: 'equal-peak-amp',
    label: 'Equal Peak Envelope',
    summary: 'Fixes peak RF amplitude (constant-envelope FM/PM gain avg power advantage).',
  },
  {
    id: 'equal-rx-power',
    label: 'Equal Rx Power',
    summary: 'Equalizes post-fading received signal power into demodulator.',
  },
  {
    id: 'equal-bw',
    label: 'Equal Channel BW',
    summary: 'Caps FM/PM deviation so Carson BW fits inside available channel.',
  },
];

export const NOISE_BASIS_OPTIONS: Array<{ id: NoiseFairnessBasis; label: string; summary: string }> = [
  {
    id: 'same-n0',
    label: 'Same Noise PSD N₀',
    summary: 'Standard RF comparison: wider RF passbands admit proportionally more noise N₀·B.',
  },
  {
    id: 'same-noise-power',
    label: 'Same Pre-Detection Noise',
    summary: 'Fixes total pre-detection noise power to isolate baseband demodulator behavior.',
  },
  {
    id: 'same-rx-power',
    label: 'Same Received Signal Power',
    summary: 'Matches post-fading Rx power against N₀·W reference.',
  },
];

export function formatKhz(khz: number): string {
  if (!Number.isFinite(khz)) return '—';
  if (khz >= 100) return `${khz.toFixed(0)} kHz`;
  if (khz >= 10) return `${khz.toFixed(1)} kHz`;
  return `${khz.toFixed(2)} kHz`;
}

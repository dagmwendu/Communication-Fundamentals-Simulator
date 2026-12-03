import type { SignalRole } from '../constants/palette';

export type SignalWaveform = 'sinusoid' | 'triangle' | 'pulse' | 'sum-of-tones';

export interface ToneComponent {
  frequencyHz: number;
  amplitudeV: number;
  phaseDeg: number;
}

export interface SourceParams {
  waveform: SignalWaveform;
  frequencyHz: number;
  amplitudeV: number;
  dcOffsetV: number;
  dutyCycle: number; // 0.05 to 0.95 for pulse
  symmetry: number;  // 0.05 to 0.95 for triangle
  tones: ToneComponent[];
}

export type BlockType = 'source' | 'gain' | 'channel';

export interface SourceBlockConfig {
  id: string;
  label: string;
  type: 'source';
  role: SignalRole;
  params: SourceParams;
}

export interface GainBlockConfig {
  id: string;
  label: string;
  type: 'gain';
  role: SignalRole;
  gainLinear: number;
  phaseShiftDeg: number;
}

export interface ChannelBlockConfig {
  id: string;
  label: string;
  type: 'channel';
  role: SignalRole;
  attenuationDb: number;
  noiseRmsV: number;
  seed: number;
}

export type EngineBlockConfig = SourceBlockConfig | GainBlockConfig | ChannelBlockConfig;

export interface StageMetrics {
  rmsV: number;
  peakV: number;
  powerW: number;        // 1-ohm normalized power V^2
  powerDbm50Ohm: number; // dBm across 50-ohm load
  dominantFreqHz: number;
  dominantMagV: number;
  bandwidth99Hz: number;
  snrDb: number | null;
}

export interface StageOutput {
  blockId: string;
  label: string;
  role: SignalRole;
  sampleRateHz: number;
  timeSamples: Float32Array;
  hilbertSamples: Float32Array;
  timeAxisSec: Float32Array;
  spectrumFreqHz: Float32Array;
  spectrumMagV: Float32Array;
  spectrumDbFS: Float32Array;
  metrics: StageMetrics;
}

export interface GraphEvaluationResult {
  stages: StageOutput[];
  sampleRateHz: number;
  fftSize: number;
  simTimeSec: number;
}

export interface WorkerCommand {
  type: 'configure' | 'start' | 'stop' | 'step';
  blocks?: EngineBlockConfig[];
  sampleCount?: number;
  simTimeSec?: number;
  playing?: boolean;
}

export interface WorkerFrameMessage {
  type: 'frame';
  result: GraphEvaluationResult;
}

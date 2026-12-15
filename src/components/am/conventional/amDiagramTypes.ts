import type { ReactNode } from 'react';
import type { SignalRole } from '../../../constants/palette';
import type { PlotAnnotation } from '../../plots/plotCanvasUtils';

export type AmDiagramKind =
  | 'tx-square-law'
  | 'tx-switching'
  | 'tx-direct'
  | 'rx-envelope'
  | 'rx-coherent';

export type AmViewMode = 'schematic' | 'functional' | 'analysis';

export type AmDemodulatorMethod = 'envelope' | 'coherent';

export interface AmWaveTrace {
  label: string;
  role: SignalRole;
  samples: Float32Array;
  dashed?: boolean;
}

export interface AmSpecTrace {
  label: string;
  role: SignalRole;
  magValues: Float32Array;
  dashed?: boolean;
}

export interface AmNodeStat {
  label: string;
  value: string;
}

export interface AmInspectedNode {
  id: string;
  shortTag: string;
  title: string;
  statusLabel?: string;
  statusTone?: 'nominal' | 'warning' | 'error';
  purpose: string;
  physicalOperation: string;
  changeSummary: string;
  equationTex: string;
  derivationTex?: string;
  variableNotes?: string;
  activeParamsText: string;
  defaultTimeView: 'rf' | 'baseband';
  inputLabel: string;
  outputLabel: string;
  inputTraces: AmWaveTrace[];
  outputTraces: AmWaveTrace[];
  envelopeUpper?: Float32Array;
  envelopeLower?: Float32Array;
  inputFreqHz?: Float32Array;
  inputSpecTraces?: AmSpecTrace[];
  outputFreqHz?: Float32Array;
  outputSpecTraces?: AmSpecTrace[];
  specMinFreqHz?: number;
  specMaxFreqHz: number;
  bandwidthBracketHz?: [number, number];
  specAnnotations?: PlotAnnotation[];
  inputStats: AmNodeStat[];
  outputStats: AmNodeStat[];
  extraVisual?: ReactNode;
}

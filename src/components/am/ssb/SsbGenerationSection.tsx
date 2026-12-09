import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { computeStageSpectrum } from '../../../engine/amplitudeModulation';
import type { SsbGenMethod, SsbLabParams, SsbLabResult } from '../../../engine/ssbLab';
import { SpectrumPlot } from '../../plots';
import { SsbNodeInspector } from './SsbNodeInspector';
import { SsbSchematicCanvas } from './SsbSchematicCanvas';
import {
  getActiveTxDiagramKind,
  getDiagramNodeOrder,
  type SsbInspectedNode,
} from './ssbTypes';

export interface SsbGenerationSectionProps {
  params: SsbLabParams;
  lab: SsbLabResult;
  nodeCatalog: Record<string, SsbInspectedNode>;
  onUpdate: (patch: Partial<SsbLabParams>) => void;
}

const GEN_METHODS: Array<{ id: SsbGenMethod; title: string; subtitle: string }> = [
  { id: 'filter', title: 'Gen I · Filtering', subtitle: 'DSB-SC → Band-Pass Filter (+ Low-IF)' },
  { id: 'hilbert', title: 'Gen II · Phase-Shift', subtitle: '−90° Hilbert + Quadrature Cancellation' },
  { id: 'weaver', title: 'Gen III · Weaver', subtitle: '2-Stage Quadrature Frequency Translation' },
];

export function SsbGenerationSection({
  params,
  lab,
  nodeCatalog,
  onUpdate,
}: SsbGenerationSectionProps) {
  const diagramKind = getActiveTxDiagramKind(params);
  const nodeOrder = useMemo(() => getDiagramNodeOrder(diagramKind), [diagramKind]);
  const [selectedTxNodeId, setSelectedTxNodeId] = useState<string>(nodeOrder[nodeOrder.length - 1]);
  const [flowPlaying, setFlowPlaying] = useState(false);

  // Keep selected node valid whenever user switches TX architecture or Direct vs Low-IF
  useEffect(() => {
    if (!nodeOrder.includes(selectedTxNodeId)) {
      setSelectedTxNodeId(nodeOrder[nodeOrder.length - 1]);
    }
  }, [nodeOrder, selectedTxNodeId]);

  useEffect(() => {
    if (!flowPlaying) return;
    const id = window.setInterval(() => {
      setSelectedTxNodeId((cur) => {
        const idx = nodeOrder.indexOf(cur);
        return nodeOrder[(idx + 1) % nodeOrder.length];
      });
    }, 1500);
    return () => window.clearInterval(id);
  }, [flowPlaying, nodeOrder]);

  // Scale |H_BPF(f)| to match DSB spectral peak height for crystal-clear overlay
  const { scaledBpfMag, dsbPeakV, activeFc } = useMemo(() => {
    const fcEff = params.method === 'weaver' ? lab.weaverEffectiveCarrierHz : params.carrierHz;
    let peak = 0.1;
    for (let i = 0; i < lab.dsbMagV.length; i++) {
      if (lab.dsbMagV[i] > peak) peak = lab.dsbMagV[i];
    }
    const scaled = new Float32Array(lab.filterBpfMag.length);
    for (let i = 0; i < scaled.length; i++) {
      scaled[i] = lab.filterBpfMag[i] * peak;
    }
    return { scaledBpfMag: scaled, dsbPeakV: peak, activeFc: fcEff };
  }, [lab.dsbMagV, lab.filterBpfMag, lab.weaverEffectiveCarrierHz, params.carrierHz, params.method]);

  // Weaver intermediate spectra for educational visualization
  const weaverIntermediate = useMemo(() => {
    if (params.method !== 'weaver') return null;
    const sr = lab.sampleRateHz;
    return {
      mix1I: computeStageSpectrum(lab.weaverMix1ISamples, sr),
      lpfI: computeStageSpectrum(lab.weaverLpfISamples, sr),
      mix2I: computeStageSpectrum(lab.weaverMix2ISamples, sr),
    };
  }, [
    params.method,
    lab.sampleRateHz,
    lab.weaverMix1ISamples,
    lab.weaverLpfISamples,
    lab.weaverMix2ISamples,
  ]);

  const activeNode = nodeCatalog[selectedTxNodeId] ?? nodeCatalog[nodeOrder[nodeOrder.length - 1]];
  const stepIdx = Math.max(0, nodeOrder.indexOf(selectedTxNodeId));
  const rfLow = Math.max(0, activeFc - Math.max(1500, lab.messageBwHz * 1.9));
  const rfHigh = activeFc + Math.max(1500, lab.messageBwHz * 1.9);

  // Live contextual explanation of current TX controls
  const liveExplanation = useMemo(() => {
    if (params.method === 'filter') {
      const ratioPct =
        params.filterTopology === 'low-if'
          ? (params.filterTransitionBwHz / Math.max(1, params.lowIfHz)) * 100
          : (params.filterTransitionBwHz / Math.max(1, params.carrierHz)) * 100;
      return lab.unwantedSuppressionDb < 20
        ? `Poor filter selectivity (ΔB = ${params.filterTransitionBwHz} Hz, Order ${params.filterOrder}) allows unwanted-sideband energy to leak across the carrier edge (${lab.unwantedSuppressionDb.toFixed(1)} dB rejection).`
        : `${params.filterTopology === 'low-if' ? 'Low-IF filtering + up-conversion' : 'Direct SSB BPF'} (ΔB = ${params.filterTransitionBwHz} Hz, relative edge ${ratioPct.toFixed(2)}%, Order ${params.filterOrder}) achieves ${lab.unwantedSuppressionDb.toFixed(1)} dB unwanted-sideband rejection.`;
    }
    if (params.method === 'hilbert') {
      const errActive =
        Math.abs(params.hilbertPhaseErrorDeg) > 1 ||
        Math.abs(params.carrierQuadPhaseErrorDeg) > 1 ||
        Math.abs(params.iChannelGain - params.qChannelGain) > 0.02;
      return errActive
        ? `Amplitude/phase imbalance (gI=${params.iChannelGain.toFixed(2)}, gQ=${params.qChannelGain.toFixed(2)}, δφ_H=${params.hilbertPhaseErrorDeg}°, δθ_c=${params.carrierQuadPhaseErrorDeg}°) degrades sideband cancellation to ${lab.unwantedSuppressionDb.toFixed(1)} dB.`
        : `${params.hilbertMode === 'fir' ? `${params.hilbertFirTaps}-tap FIR` : 'Ideal FFT'} −90° Hilbert I/Q arms cancel the opposite sideband cleanly (${lab.unwantedSuppressionDb.toFixed(1)} dB) without any steep RF bandpass filter.`;
    }
    const idealTone =
      params.sideband === 'usb'
        ? activeFc + params.messageFreqHz
        : Math.max(0, activeFc - params.messageFreqHz);
    return `Weaver folds m(t) around f1 = ${params.weaverF1Hz} Hz through symmetric ${params.weaverLpfCutoffHz} Hz LPFs and translates via f2 = ${lab.weaverEffectiveF2Hz.toFixed(0)} Hz (for a ${params.messageFreqHz} Hz tone, ${params.sideband.toUpperCase()} lands at ${idealTone.toFixed(0)} Hz; suppression = ${lab.unwantedSuppressionDb.toFixed(1)} dB).`;
  }, [params, lab, activeFc]);

  return (
    <section
      id="ssb-generation"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Header + 3 Generation Methods + Sideband Selector */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1 max-w-2xl">
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION 2 · SSB TRANSMITTER GENERATION ARCHITECTURES
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Filtering, Phase-Shift (Hilbert), and Weaver SSB Generators
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Switch between all three architectures, adjust every stage parameter, and inspect individual transmitter blocks independently from the receiver.
          </p>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => onUpdate({ sideband: 'usb' })}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
              params.sideband === 'usb'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            USB
          </button>
          <button
            type="button"
            onClick={() => onUpdate({ sideband: 'lsb' })}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
              params.sideband === 'lsb'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            LSB
          </button>
        </div>
      </div>

      {/* Method Selector Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {GEN_METHODS.map((m) => {
          const active = params.method === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onUpdate({ method: m.id })}
              className={`text-left rounded-md px-3.5 py-2.5 border transition-colors ${
                active
                  ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)] text-[var(--text-primary)]'
                  : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <div className="text-xs font-semibold text-[var(--text-primary)]">{m.title}</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{m.subtitle}</div>
            </button>
          );
        })}
      </div>

      {/* Animated TX Signal Flow Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2">
        <div className="text-xs text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">TX Signal-Flow Stepper: </span>
          Stage {stepIdx + 1} of {nodeOrder.length} — <span className="font-mono text-[var(--accent-primary)]">{activeNode?.shortTag}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setFlowPlaying(false);
              setSelectedTxNodeId(nodeOrder[(stepIdx - 1 + nodeOrder.length) % nodeOrder.length]);
            }}
            className="p-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Step back transmitter stage"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFlowPlaying((p) => !p)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            {flowPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{flowPlaying ? 'Pause' : 'Play Flow'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setFlowPlaying(false);
              setSelectedTxNodeId(nodeOrder[(stepIdx + 1) % nodeOrder.length]);
            }}
            className="p-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Step forward transmitter stage"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFlowPlaying(false);
              setSelectedTxNodeId(nodeOrder[0]);
            }}
            className="p-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Reset transmitter step"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* TX Schematic */}
      <SsbSchematicCanvas
        kind={diagramKind}
        selectedNodeId={selectedTxNodeId}
        onSelectNode={(id) => {
          setFlowPlaying(false);
          setSelectedTxNodeId(id);
        }}
        params={params}
        lab={lab}
        titleLabel={
          params.method === 'filter'
            ? params.filterTopology === 'low-if'
              ? 'Gen I · Low-IF Filtering + Up-Conversion Block Diagram'
              : 'Gen I · Direct Filtering Method Block Diagram'
            : params.method === 'weaver'
            ? 'Gen III · Weaver 2-Stage Quadrature Block Diagram (Educational Architecture)'
            : 'Gen II · Phase-Shift (Hilbert I/Q) Block Diagram'
        }
      />

      {/* Method-Specific Parameter Controls & Live Response Visualization */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
          {/* Shared Carrier Controls */}
          <div className="grid grid-cols-2 gap-3 pb-2.5 border-b border-[var(--border-hairline)]">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Carrier fc</span>
                <span className="font-mono tabular-nums font-medium">{params.carrierHz} Hz</span>
              </div>
              <input
                type="range"
                min={2500}
                max={6500}
                step={250}
                value={params.carrierHz}
                onChange={(e) => onUpdate({ carrierHz: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Amplitude Ac</span>
                <span className="font-mono tabular-nums font-medium">{params.carrierAmpV.toFixed(2)} V</span>
              </div>
              <input
                type="range"
                min={0.8}
                max={2.5}
                step={0.1}
                value={params.carrierAmpV}
                onChange={(e) => onUpdate({ carrierAmpV: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </div>

          {params.method === 'filter' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Filtering Architecture &amp; Skirt Controls
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdate({
                      filterTopology: 'low-if',
                      lowIfHz: 1100,
                      upConvAutoTrack: true,
                      filterTransitionBwHz: 140,
                      filterOrder: 6,
                      filterStopbandAttenDb: 65,
                      filterPassbandRippleDb: 0.1,
                      messageFreqHz: 300,
                      sourceKind: 'audio-chord',
                    })
                  }
                  className="px-2 py-1 text-[11px] font-medium rounded border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/20"
                >
                  Lecture 455 kHz vs 9 MHz Preset
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdate({ filterTopology: 'direct' })}
                  className={`px-2 py-1.5 text-xs font-medium rounded border transition-colors ${
                    params.filterTopology === 'direct'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  Direct SSB Filtering
                </button>
                <button
                  type="button"
                  onClick={() => onUpdate({ filterTopology: 'low-if' })}
                  className={`px-2 py-1.5 text-xs font-medium rounded border transition-colors ${
                    params.filterTopology === 'low-if'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  Low-IF + Up-Converter
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Center Offset</span>
                    <span className="font-mono tabular-nums">{params.filterCenterOffsetHz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={-250}
                    max={250}
                    step={25}
                    value={params.filterCenterOffsetHz}
                    onChange={(e) => onUpdate({ filterCenterOffsetHz: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Passband Width</span>
                    <span className="font-mono tabular-nums">{params.filterPassbandWidthHz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={300}
                    max={3500}
                    step={50}
                    value={params.filterPassbandWidthHz}
                    onChange={(e) => onUpdate({ filterPassbandWidthHz: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Transition BW</span>
                    <span className="font-mono tabular-nums">{params.filterTransitionBwHz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={800}
                    step={20}
                    value={params.filterTransitionBwHz}
                    onChange={(e) => onUpdate({ filterTransitionBwHz: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Filter Order N</span>
                    <span className="font-mono tabular-nums">Order {params.filterOrder}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={params.filterOrder}
                    onChange={(e) => onUpdate({ filterOrder: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Stopband Atten</span>
                    <span className="font-mono tabular-nums">{params.filterStopbandAttenDb} dB</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={80}
                    step={5}
                    value={params.filterStopbandAttenDb}
                    onChange={(e) => onUpdate({ filterStopbandAttenDb: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Passband Ripple</span>
                    <span className="font-mono tabular-nums">{params.filterPassbandRippleDb.toFixed(1)} dB</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    step={0.1}
                    value={params.filterPassbandRippleDb}
                    onChange={(e) => onUpdate({ filterPassbandRippleDb: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>

              {params.filterTopology === 'low-if' && (
                <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--text-primary)]">Low-IF &amp; Up-Converter</span>
                    <label className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={params.upConvAutoTrack}
                        onChange={(e) => onUpdate({ upConvAutoTrack: e.target.checked })}
                        className="accent-[var(--accent-primary)]"
                      />
                      <span>Auto f_up = fc − f_IF</span>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Low-IF f_IF</span>
                        <span className="font-mono tabular-nums">{params.lowIfHz} Hz</span>
                      </div>
                      <input
                        type="range"
                        min={600}
                        max={2200}
                        step={100}
                        value={params.lowIfHz}
                        onChange={(e) => onUpdate({ lowIfHz: Number(e.target.value) })}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[var(--text-secondary)]">Up-Conv LO</span>
                        <span className="font-mono tabular-nums">
                          {params.upConvAutoTrack ? Math.max(200, params.carrierHz - params.lowIfHz) : params.upConvOscHz} Hz
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1500}
                        max={5500}
                        step={100}
                        disabled={params.upConvAutoTrack}
                        value={params.upConvAutoTrack ? Math.max(200, params.carrierHz - params.lowIfHz) : params.upConvOscHz}
                        onChange={(e) => onUpdate({ upConvOscHz: Number(e.target.value) })}
                        className="w-full accent-[var(--accent-primary)] disabled:opacity-50"
                      />
                    </label>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-surface)] px-2.5 py-1.5 rounded border border-[var(--border-hairline)]">
                    Lecture scaling (600 Hz transition): 455 kHz IF → {(lab.sharpness455kRatio * 100).toFixed(3)}% vs 9 MHz RF → {(lab.sharpness9MRatio * 100).toFixed(4)}% (≈20× easier Q at IF!)
                  </div>
                </div>
              )}
            </div>
          )}

          {params.method === 'hilbert' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Phase-Shift Hilbert &amp; I/Q Balance
                </span>
                <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => onUpdate({ hilbertMode: 'ideal-fft' })}
                    className={`px-2 py-0.5 text-[11px] rounded ${
                      params.hilbertMode === 'ideal-fft'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Ideal FFT
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdate({ hilbertMode: 'fir' })}
                    className={`px-2 py-0.5 text-[11px] rounded ${
                      params.hilbertMode === 'fir'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    FIR Taps
                  </button>
                </div>
              </div>

              {params.hilbertMode === 'fir' && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Windowed FIR Hilbert Length</span>
                    <span className="font-mono tabular-nums">{params.hilbertFirTaps} taps</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={127}
                    step={2}
                    value={params.hilbertFirTaps}
                    onChange={(e) => onUpdate({ hilbertFirTaps: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Hilbert Error δφ_H</span>
                    <span className="font-mono tabular-nums">{params.hilbertPhaseErrorDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={params.hilbertPhaseErrorDeg}
                    onChange={(e) => onUpdate({ hilbertPhaseErrorDeg: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Carrier Quad δθ_c</span>
                    <span className="font-mono tabular-nums">{params.carrierQuadPhaseErrorDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={params.carrierQuadPhaseErrorDeg}
                    onChange={(e) => onUpdate({ carrierQuadPhaseErrorDeg: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">I Branch Gain gI</span>
                    <span className="font-mono tabular-nums">{params.iChannelGain.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.25}
                    step={0.02}
                    value={params.iChannelGain}
                    onChange={(e) => onUpdate({ iChannelGain: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Q Branch Gain gQ</span>
                    <span className="font-mono tabular-nums">{params.qChannelGain.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.75}
                    max={1.25}
                    step={0.02}
                    value={params.qChannelGain}
                    onChange={(e) => onUpdate({ qChannelGain: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>
            </div>
          )}

          {params.method === 'weaver' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">
                  Weaver Two-Stage Oscillators &amp; LPFs
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={params.weaverAutoF2}
                    onChange={(e) => onUpdate({ weaverAutoF2: e.target.checked })}
                    className="accent-[var(--accent-primary)]"
                  />
                  <span>Auto f2 = fc ± f1</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">OSC 1 (f1)</span>
                    <span className="font-mono tabular-nums">{params.weaverF1Hz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={200}
                    max={1500}
                    step={25}
                    value={params.weaverF1Hz}
                    onChange={(e) => onUpdate({ weaverF1Hz: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">OSC 2 (f2)</span>
                    <span className="font-mono tabular-nums">{lab.weaverEffectiveF2Hz.toFixed(0)} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={3000}
                    max={6500}
                    step={50}
                    disabled={params.weaverAutoF2}
                    value={lab.weaverEffectiveF2Hz}
                    onChange={(e) => onUpdate({ weaverF2Hz: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)] disabled:opacity-50"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">LPF Cutoff</span>
                    <span className="font-mono tabular-nums">{params.weaverLpfCutoffHz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={150}
                    max={1500}
                    step={20}
                    value={params.weaverLpfCutoffHz}
                    onChange={(e) => onUpdate({ weaverLpfCutoffHz: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">LPF Order</span>
                    <span className="font-mono tabular-nums">Order {params.weaverLpfOrder}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={params.weaverLpfOrder}
                    onChange={(e) => onUpdate({ weaverLpfOrder: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">I/Q Gain Imbal.</span>
                    <span className="font-mono tabular-nums">{params.weaverIqGainImbalancePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={params.weaverIqGainImbalancePct}
                    onChange={(e) => onUpdate({ weaverIqGainImbalancePct: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Quad Phase Err</span>
                    <span className="font-mono tabular-nums">{params.weaverQuadPhaseErrorDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={-25}
                    max={25}
                    step={1}
                    value={params.weaverQuadPhaseErrorDeg}
                    onChange={(e) => onUpdate({ weaverQuadPhaseErrorDeg: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>
            </div>
          )}

          {/* TX Power & Suppression Live Metrics */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-hairline)] text-center">
            <div className="rounded bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-hairline)]">
              <div className="text-[10px] text-[var(--text-muted)]">Desired SB</div>
              <div className="font-mono text-xs font-semibold text-[var(--text-primary)]">
                {lab.desiredSidebandPowerW.toFixed(3)} W
              </div>
            </div>
            <div className="rounded bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-hairline)]">
              <div className="text-[10px] text-[var(--text-muted)]">Unwanted Leak</div>
              <div className="font-mono text-xs font-semibold text-amber-600 dark:text-amber-400">
                {lab.unwantedLeakPowerW.toExponential(1)} W
              </div>
            </div>
            <div className="rounded bg-[var(--bg-surface)] px-2 py-1.5 border border-[var(--border-hairline)]">
              <div className="text-[10px] text-[var(--text-muted)]">Rejection</div>
              <div className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {lab.unwantedSuppressionDb.toFixed(1)} dB
              </div>
            </div>
          </div>
        </div>

        {/* Live Method-Specific Diagnostic Plots */}
        <div className="xl:col-span-7 space-y-3">
          {params.method === 'filter' && (
            <SpectrumPlot
              title={`|H_BPF(f)| Overlaid on DSB & ${params.sideband.toUpperCase()}`}
              freqHz={lab.freqHz}
              traces={[
                { label: '|S_DSB(f)| input', role: 'carrier', magValues: lab.dsbMagV, dashed: true },
                { label: `|S_${params.sideband.toUpperCase()}(f)| out`, role: 'modulated', magValues: lab.activeSsbMagV },
                { label: 'Scaled |H_BPF(f)|', role: 'recovered', magValues: scaledBpfMag },
              ]}
              minFreqHz={rfLow}
              maxFreqHz={rfHigh}
              annotations={[
                { x: activeFc, y: dsbPeakV * 0.25, label: `fc=${activeFc}` },
                { x: lab.filterEffectiveCenterHz, y: dsbPeakV * 0.92, label: `BPF Center` },
              ]}
              height={240}
            />
          )}

          {params.method === 'hilbert' && (
            <SpectrumPlot
              title={`Phase-Shift Ideal Reference vs Actual ${params.sideband.toUpperCase()} Spectrum`}
              freqHz={lab.freqHz}
              traces={[
                { label: 'Ideal SSB Ref', role: 'theory', magValues: lab.phIdealRefMagV, dashed: true },
                { label: `Actual ${params.sideband.toUpperCase()}`, role: 'modulated', magValues: lab.activeSsbMagV },
              ]}
              minFreqHz={rfLow}
              maxFreqHz={rfHigh}
              annotations={[
                { x: activeFc, y: dsbPeakV * 0.25, label: `fc=${activeFc}` },
              ]}
              height={240}
            />
          )}

          {params.method === 'weaver' && weaverIntermediate && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <SpectrumPlot
                title="Weaver Stage 1: Mix 1 & Baseband LPF"
                freqHz={lab.freqHz}
                traces={[
                  { label: '|Mix 1 I| (|f−f1|, f+f1)', role: 'carrier', magValues: weaverIntermediate.mix1I.magV, dashed: true },
                  { label: '|LPF I| (Folded)', role: 'theory', magValues: weaverIntermediate.lpfI.magV },
                ]}
                minFreqHz={0}
                maxFreqHz={Math.max(1500, params.weaverF1Hz + lab.messageBwHz + 400)}
                height={200}
              />
              <SpectrumPlot
                title={`Weaver Stage 2: Mix 2 & Final ${params.sideband.toUpperCase()}`}
                freqHz={lab.freqHz}
                traces={[
                  { label: '|Mix 2 I|', role: 'carrier', magValues: weaverIntermediate.mix2I.magV, dashed: true },
                  { label: `|S_${params.sideband.toUpperCase()}|`, role: 'modulated', magValues: lab.activeSsbMagV },
                ]}
                minFreqHz={rfLow}
                maxFreqHz={rfHigh}
                height={200}
              />
            </div>
          )}

          {/* Contextual Live Explanation */}
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text-primary)]">Live Generator Insight: </span>
            {liveExplanation}
          </div>
        </div>
      </div>

      {/* Selected TX Block Detailed Inspector */}
      <SsbNodeInspector node={activeNode} lab={lab} />
    </section>
  );
}

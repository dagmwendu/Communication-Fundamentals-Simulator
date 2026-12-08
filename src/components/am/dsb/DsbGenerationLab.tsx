import { useState } from 'react';
import { computeStageSpectrum, type DsbModulatorType } from '../../../engine/amplitudeModulation';
import type { DsbLabParams, DsbLabResult } from '../../../engine/dsbScLab';
import { SpectrumPlot, TimePlot } from '../../plots';
import { DsbNodeInspector } from './DsbNodeInspector';
import { DsbSchematicCanvas, type SchematicDiagramKind } from './DsbSchematicCanvas';
import type { DsbInspectedNode } from './dsbTypes';

export interface DsbGenerationLabProps {
  params: DsbLabParams;
  lab: DsbLabResult;
  nodeCatalog: Record<string, DsbInspectedNode>;
  onUpdate: (patch: Partial<DsbLabParams>) => void;
}

const MODULATOR_TABS: Array<{ id: DsbModulatorType; label: string; desc: string }> = [
  { id: 'product', label: 'Product Modulator', desc: 'Slide 48 · Direct analog multiplier m(t) × c(t)' },
  { id: 'balanced', label: 'Balanced AM Modulator', desc: 'Slide 48 · Two parallel AM branches (+m / −m) + Subtractor' },
  { id: 'ring', label: 'Diode Ring Modulator', desc: 'Slide 48 · 4-Diode ring + Transformers + Bandpass filter @ fc' },
];

export function DsbGenerationLab({
  params,
  lab,
  nodeCatalog,
  onUpdate,
}: DsbGenerationLabProps) {
  const [viewMode, setViewMode] = useState<'schematic' | 'functional' | 'analysis'>('schematic');
  const [selectedTxNodeByMod, setSelectedTxNodeByMod] = useState<Record<DsbModulatorType, string>>({
    product: 'prod-mult',
    balanced: 'bal-sub',
    ring: 'ring-bridge',
  });

  const activeNodeId = selectedTxNodeByMod[params.modulatorType];
  const inspectedNode = nodeCatalog[activeNodeId] ?? null;

  const setSelectedNode = (id: string) => {
    setSelectedTxNodeByMod((prev) => ({ ...prev, [params.modulatorType]: id }));
  };

  const schematicKind: SchematicDiagramKind =
    params.modulatorType === 'balanced'
      ? 'tx-balanced'
      : params.modulatorType === 'ring'
      ? 'tx-ring'
      : 'tx-product';

  const rfSliceLen = Math.min(lab.sampleCount, Math.round(lab.sampleRateHz * 0.008));
  const rfTime = lab.timeAxisSec.slice(0, rfSliceLen);
  const fullSliceLen = Math.min(lab.sampleCount, Math.round(lab.sampleRateHz * 0.032));
  const fullTime = lab.timeAxisSec.slice(0, fullSliceLen);
  const fc = params.carrierHz;

  return (
    <section
      id="dsb-section-b"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION B · DSB-SC GENERATION LABORATORY
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            Transmitter Modulator Architectures &amp; Carrier Suppression
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {MODULATOR_TABS.find((t) => t.id === params.modulatorType)?.desc}
          </p>
        </div>

        {/* Modulator Selector */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            {MODULATOR_TABS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onUpdate({ modulatorType: m.id })}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors ${
                  params.modulatorType === m.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Two-Zone Sandbox: Contextual TX Controls (Left 4 cols) + Visual Stage (Right 8 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Contextual Transmitter Controls ONLY */}
        <div className="xl:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Transmitter Parameters ({MODULATOR_TABS.find((t) => t.id === params.modulatorType)?.label})
            </h3>
            <span className="font-mono text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
              {lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc
            </span>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-medium">{params.carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3.0}
              step={0.1}
              value={params.carrierAmpV}
              onChange={(e) => onUpdate({ carrierAmpV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Modulation sensitivity km</span>
              <span className="font-mono tabular-nums font-medium">{params.modSensitivityKm.toFixed(2)} V⁻¹</span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.0}
              step={0.05}
              value={params.modSensitivityKm}
              onChange={(e) => onUpdate({ modSensitivityKm: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">TX output gain</span>
              <span className="font-mono tabular-nums font-medium">{params.txOutputGain.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.0}
              step={0.05}
              value={params.txOutputGain}
              onChange={(e) => onUpdate({ txOutputGain: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          {/* Product-Specific Controls */}
          {params.modulatorType === 'product' && (
            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Carrier leakage offset</span>
                  <span className="font-mono tabular-nums font-medium">{params.productCarrierLeakageV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.5}
                  step={0.02}
                  value={params.productCarrierLeakageV}
                  onChange={(e) => onUpdate({ productCarrierLeakageV: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">2nd-order nonlinearity a2</span>
                  <span className="font-mono tabular-nums font-medium">{params.productNonlinearityA2.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.25}
                  step={0.01}
                  value={params.productNonlinearityA2}
                  onChange={(e) => onUpdate({ productNonlinearityA2: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">3rd-order nonlinearity a3</span>
                  <span className="font-mono tabular-nums font-medium">{params.productNonlinearityA3.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.2}
                  step={0.01}
                  value={params.productNonlinearityA3}
                  onChange={(e) => onUpdate({ productNonlinearityA3: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}

          {/* Balanced AM Modulator Controls */}
          {params.modulatorType === 'balanced' && (
            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                  Dual-Branch Balance Controls
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdate({
                      branchGain: 1.0,
                      upperBranchGain: 1.0,
                      lowerBranchGain: 1.0,
                      carrierDistImbalancePct: 0,
                      messageInversionErrorPct: 0,
                      branchRelPhaseDeg: 0,
                    })
                  }
                  className="px-2 py-0.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  Ideal balance
                </button>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Upper AM gain g+</span>
                  <span className="font-mono tabular-nums font-medium">{params.upperBranchGain.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.25}
                  step={0.01}
                  value={params.upperBranchGain}
                  onChange={(e) => onUpdate({ upperBranchGain: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Lower AM gain g−</span>
                  <span className="font-mono tabular-nums font-medium">{params.lowerBranchGain.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.25}
                  step={0.01}
                  value={params.lowerBranchGain}
                  onChange={(e) => onUpdate({ lowerBranchGain: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Carrier split imbalance</span>
                  <span className="font-mono tabular-nums font-medium">{params.carrierDistImbalancePct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={params.carrierDistImbalancePct}
                  onChange={(e) => onUpdate({ carrierDistImbalancePct: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Message inversion error</span>
                  <span className="font-mono tabular-nums font-medium">{params.messageInversionErrorPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={params.messageInversionErrorPct}
                  onChange={(e) => onUpdate({ messageInversionErrorPct: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Relative branch phase Δθ</span>
                  <span className="font-mono tabular-nums font-medium">{params.branchRelPhaseDeg.toFixed(1)}°</span>
                </div>
                <input
                  type="range"
                  min={-25}
                  max={25}
                  step={0.5}
                  value={params.branchRelPhaseDeg}
                  onChange={(e) => onUpdate({ branchRelPhaseDeg: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}

          {/* Diode Ring Modulator Controls */}
          {params.modulatorType === 'ring' && (
            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-[11px] font-semibold text-[var(--text-primary)]">
                  Ring Switching Model (Simplified Idealized Bridge)
                </span>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Carrier drive V_drive</span>
                  <span className="font-mono tabular-nums font-medium">{params.carrierDriveAmpV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={3.5}
                  step={0.1}
                  value={params.carrierDriveAmpV}
                  onChange={(e) => onUpdate({ carrierDriveAmpV: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Switching threshold V_th</span>
                  <span className="font-mono tabular-nums font-medium">{params.diodeThresholdV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.0}
                  step={0.05}
                  value={params.diodeThresholdV}
                  onChange={(e) => onUpdate({ diodeThresholdV: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Diode mismatch</span>
                  <span className="font-mono tabular-nums font-medium">{params.diodeMismatchPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={params.diodeMismatchPct}
                  onChange={(e) => onUpdate({ diodeMismatchPct: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Transformer imbalance</span>
                  <span className="font-mono tabular-nums font-medium">{params.transformerImbalancePct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={0.5}
                  value={params.transformerImbalancePct}
                  onChange={(e) => onUpdate({ transformerImbalancePct: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Post-ring BPF bandwidth</span>
                  <span className="font-mono tabular-nums font-medium">{params.ringBpfBandwidthHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={500}
                  max={3000}
                  step={100}
                  value={params.ringBpfBandwidthHz}
                  onChange={(e) => onUpdate({ ringBpfBandwidthHz: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}
        </div>

        {/* Right Stage: 3-Way View Toggle (Circuit Schematic | Functional Block Diagram | Signal Analysis) */}
        <div className="xl:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              {(
                [
                  { id: 'schematic', label: 'Circuit Schematic' },
                  { id: 'functional', label: 'Functional Block Diagram' },
                  { id: 'analysis', label: 'Signal Analysis' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    viewMode === tab.id
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
              Suppression: <span className="text-[var(--text-primary)] font-semibold">{lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc</span>
              {' · '}
              TX Power: <span className="text-[var(--text-primary)] font-semibold">{lab.metrics.totalTxPowerW.toFixed(3)} W</span>
            </div>
          </div>

          {viewMode === 'schematic' && (
            <DsbSchematicCanvas
              kind={schematicKind}
              selectedNodeId={activeNodeId}
              onSelectNode={setSelectedNode}
              params={params}
              lab={lab}
              viewModeLabel={
                params.modulatorType === 'ring'
                  ? 'Circuit Schematic · Four-Diode Ring + Transformers T1/T2 + BPF'
                  : params.modulatorType === 'balanced'
                  ? 'Engineering Topology · Parallel Balanced AM Branches (+m / −m)'
                  : 'Engineering Symbol · Analog Product Multiplier'
              }
            />
          )}

          {viewMode === 'functional' && (
            <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Functional Signal-Flow Map (Click any block to inspect node)
              </div>
              {params.modulatorType === 'balanced' ? (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 items-center text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedNode('bal-msg')}
                    className={`p-3 rounded border text-left transition-colors ${
                      activeNodeId === 'bal-msg'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold text-[var(--text-primary)]">1. Input Split</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">+m(t) &amp; −m(t)</div>
                  </button>
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => setSelectedNode('bal-up')}
                      className={`w-full p-2.5 rounded border text-left transition-colors ${
                        activeNodeId === 'bal-up'
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      <div className="font-semibold text-[var(--text-primary)]">2a. Upper AM (+m)</div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)]">s+(t) = Ab[1+km·m]cos</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedNode('bal-lo')}
                      className={`w-full p-2.5 rounded border text-left transition-colors ${
                        activeNodeId === 'bal-lo'
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      <div className="font-semibold text-[var(--text-primary)]">2b. Lower AM (−m)</div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)]">s−(t) = Ab[1−km·m]cos</div>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedNode('bal-car')}
                    className={`p-3 rounded border text-left transition-colors ${
                      activeNodeId === 'bal-car'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold text-[var(--text-primary)]">Shared Carrier</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">fc = {fc} Hz · Δθ={params.branchRelPhaseDeg}°</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNode('bal-sub')}
                    className={`p-3 rounded border text-left transition-colors ${
                      activeNodeId === 'bal-sub'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold text-[var(--text-primary)]">3. Subtractor (−)</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">
                      s+ − s− · {lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc
                    </div>
                  </button>
                </div>
              ) : params.modulatorType === 'ring' ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedNode('ring-t1')}
                    className={`p-3 rounded border text-left ${
                      activeNodeId === 'ring-t1'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold">1. Transformer T1 &amp; Drive</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">m(t) &amp; Vdrive cos(ωct)</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNode('ring-bridge')}
                    className={`p-3 rounded border text-left ${
                      activeNodeId === 'ring-bridge'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold">2. Ring Switch m(t)·q(t)</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">Generates fc, 3fc, 5fc</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNode('ring-bpf')}
                    className={`p-3 rounded border text-left ${
                      activeNodeId === 'ring-bpf'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold">3. T2 + BPF @ fc</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">Rejects 3fc, 5fc harmonics</div>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedNode('prod-msg')}
                    className={`p-3 rounded border text-left ${
                      activeNodeId === 'prod-msg'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold">1. Message Source</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">m(t) + leak</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNode('prod-car')}
                    className={`p-3 rounded border text-left ${
                      activeNodeId === 'prod-car'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold">2. RF Carrier Oscillator</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">Ac cos(2πfct)</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNode('prod-mult')}
                    className={`p-3 rounded border text-left ${
                      activeNodeId === 'prod-mult'
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="font-semibold">3. Analog Multiplier (×)</div>
                    <div className="font-mono text-[11px] text-[var(--text-muted)] mt-0.5">s(t) · {lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc</div>
                  </button>
                </div>
              )}
            </div>
          )}

          {viewMode === 'analysis' && (
            <div className="space-y-3">
              {params.modulatorType === 'balanced' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <TimePlot
                    title="m(t) vs Inverted −m(t)"
                    timeAxisSec={fullTime}
                    traces={[
                      { label: '+m(t)', role: 'message', samples: lab.messageSamples.slice(0, fullSliceLen) },
                      { label: '−m(t)', role: 'carrier', samples: lab.invertedMessageSamples.slice(0, fullSliceLen), dashed: true },
                    ]}
                    height={175}
                  />
                  <TimePlot
                    title="Branches: s+(t) & s−(t)"
                    timeAxisSec={rfTime}
                    traces={[
                      { label: 'Upper s+(t)', role: 'theory', samples: lab.txBranchPlusSamples.slice(0, rfSliceLen) },
                      { label: 'Lower s−(t)', role: 'carrier', samples: lab.txBranchMinusSamples.slice(0, rfSliceLen), dashed: true },
                    ]}
                    height={175}
                  />
                  <TimePlot
                    title="Difference s+(t) − s−(t)"
                    timeAxisSec={fullTime}
                    traces={[
                      { label: 'DSB-SC s(t)', role: 'modulated', samples: lab.txOutputSamples.slice(0, fullSliceLen) },
                    ]}
                    height={175}
                  />
                  <SpectrumPlot
                    title="Branch |S+(f)| vs Subtracted |S_DSB(f)|"
                    freqHz={lab.freqHz}
                    traces={[
                      { label: '|S+(f)| (carrier present)', role: 'carrier', magValues: computeStageSpectrum(lab.txBranchPlusSamples, lab.sampleRateHz).magV, dashed: true },
                      { label: '|S_DSB(f)| (carrier canceled)', role: 'modulated', magValues: lab.txOutputSpecMagV },
                    ]}
                    minFreqHz={Math.max(0, fc - 1500)}
                    maxFreqHz={fc + 1500}
                    height={175}
                  />
                </div>
              )}

              {params.modulatorType === 'ring' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <TimePlot
                    title="Switching q(t) & Raw v_ring(t)"
                    timeAxisSec={rfTime}
                    traces={[
                      { label: 'v_ring(t)', role: 'modulated', samples: lab.ringRawSamples.slice(0, rfSliceLen) },
                      { label: 'Switch q(t)', role: 'carrier', samples: lab.ringSwitchSamples.slice(0, rfSliceLen), dashed: true },
                    ]}
                    height={175}
                  />
                  <SpectrumPlot
                    title="Pre-BPF Spectrum (fc, 3fc, 5fc)"
                    freqHz={lab.freqHz}
                    traces={[
                      { label: 'Pre-BPF |V_ring(f)|', role: 'carrier', magValues: lab.ringRawSpecMagV },
                      { label: 'Post-BPF |S_DSB(f)|', role: 'modulated', magValues: lab.txOutputSpecMagV },
                    ]}
                    minFreqHz={0}
                    maxFreqHz={Math.min(lab.sampleRateHz * 0.48, fc * 5.3)}
                    height={175}
                  />
                  <SpectrumPlot
                    title="Ring Bandpass Filter |H_BPF(f)|"
                    freqHz={lab.freqHz}
                    traces={[{ label: '|H_BPF(f)|', role: 'theory', magValues: lab.ringBpfMagResponse }]}
                    yUnitLabel="gain"
                    yLabelOverride="Filter Gain"
                    minFreqHz={0}
                    maxFreqHz={Math.min(lab.sampleRateHz * 0.48, fc * 3.5)}
                    height={175}
                  />
                  <TimePlot
                    title="Filtered Output s_DSB(t)"
                    timeAxisSec={fullTime}
                    traces={[
                      { label: 's_DSB(t)', role: 'modulated', samples: lab.txOutputSamples.slice(0, fullSliceLen) },
                      { label: 'm(t)', role: 'message', samples: lab.messageSamples.slice(0, fullSliceLen), dashed: true },
                    ]}
                    height={175}
                  />
                </div>
              )}

              {params.modulatorType === 'product' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <TimePlot
                    title="Product Output s(t) vs Envelope"
                    timeAxisSec={fullTime}
                    traces={[
                      { label: 's_DSB(t)', role: 'modulated', samples: lab.txOutputSamples.slice(0, fullSliceLen) },
                      { label: 'm(t)', role: 'message', samples: lab.messageSamples.slice(0, fullSliceLen), dashed: true },
                    ]}
                    height={185}
                  />
                  <SpectrumPlot
                    title="Product Modulator |S_DSB(f)|"
                    freqHz={lab.freqHz}
                    traces={[{ label: '|S_DSB(f)|', role: 'modulated', magValues: lab.txOutputSpecMagV }]}
                    minFreqHz={0}
                    maxFreqHz={Math.max(fc * 2.2, fc + 2500)}
                    bandwidthBracketHz={[Math.max(0, fc - lab.effectiveMsgBwHz), fc + lab.effectiveMsgBwHz]}
                    height={185}
                  />
                </div>
              )}
            </div>
          )}

          {/* Unified Clickable Node Inspector for Section B */}
          <DsbNodeInspector
            node={inspectedNode}
            timeAxisSec={lab.timeAxisSec}
            freqHz={lab.freqHz}
            sampleRateHz={lab.sampleRateHz}
          />
        </div>
      </div>
    </section>
  );
}

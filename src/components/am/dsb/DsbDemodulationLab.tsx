import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Pause, Play, RotateCw, Zap } from 'lucide-react';
import {
  computeStageSpectrum,
} from '../../../engine/amplitudeModulation';
import type {
  DsbCostasInitMode,
  DsbDemodMethod,
  DsbLabParams,
  DsbLabResult,
} from '../../../engine/dsbScLab';
import {
  IQPlot,
  OriginalVsRecoveredPlot,
  PolarPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../../plots';
import { DsbNodeInspector } from './DsbNodeInspector';
import { DsbSchematicCanvas, type SchematicDiagramKind } from './DsbSchematicCanvas';
import type { DsbInspectedNode } from './dsbTypes';

export interface DsbDemodulationLabProps {
  params: DsbLabParams;
  lab: DsbLabResult;
  nodeCatalog: Record<string, DsbInspectedNode>;
  onUpdate: (patch: Partial<DsbLabParams>) => void;
}

const DEMOD_TABS: Array<{ id: DsbDemodMethod; label: string; subtitle: string }> = [
  { id: 'coherent', label: 'A · Coherent Product Detector', subtitle: 'Manual synchronized LO · Independent Phase & Frequency Error experiments' },
  { id: 'squaring', label: 'B · Squaring-Loop Recovery', subtitle: 'Slide 55 · r(t) → (·)² → BPF@2fc → Limiter → ÷2 → Product Detector' },
  { id: 'costas', label: 'C · Costas-Loop I/Q Recovery', subtitle: 'Slide 56 · Parallel I/Q feedback arms · Real numerical loop acquisition' },
];

const PHASE_PRESET_DEGS = [0, 20, 45, 60, 90, 120, 180];

const RF_BAND_OPTIONS = [
  { label: '1 MHz (AM)', freqHz: 1e6 },
  { label: '10 MHz (SW)', freqHz: 10e6 },
  { label: '100 MHz (VHF)', freqHz: 100e6 },
];

const COSTAS_INIT_MODES: Array<{ id: DsbCostasInitMode; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'large-phase', label: 'Large φ' },
  { id: 'freq-offset', label: 'Δf Offset' },
  { id: 'phase-hit', label: 'Phase Hit' },
  { id: 'unlocked', label: 'Out of Lock' },
];

export function DsbDemodulationLab({
  params,
  lab,
  nodeCatalog,
  onUpdate,
}: DsbDemodulationLabProps) {
  const [selectedRxNodeByMethod, setSelectedRxNodeByMethod] = useState<
    Record<DsbDemodMethod, string>
  >({
    coherent: 'coh-lpf',
    squaring: 'sq-div2',
    costas: 'cos-lpf-i',
  });
  const [rfBandIdx, setRfBandIdx] = useState(1);
  const [oscPpm, setOscPpm] = useState(10);

  // Costas animated acquisition cursor (0.04 -> 1.0 across the real numerical trajectory)
  const [costasPlaying, setCostasPlaying] = useState(false);
  const [costasCursor, setCostasCursor] = useState(1.0);

  useEffect(() => {
    if (!costasPlaying) return;
    const id = window.setInterval(() => {
      setCostasCursor((prev) => {
        const next = prev + 0.025;
        if (next >= 1) {
          setCostasPlaying(false);
          return 1.0;
        }
        return next;
      });
    }, 45);
    return () => window.clearInterval(id);
  }, [costasPlaying]);

  const activeNodeId = selectedRxNodeByMethod[params.demodMethod];
  const inspectedNode = nodeCatalog[activeNodeId] ?? null;

  const setSelectedNode = (id: string) => {
    setSelectedRxNodeByMethod((prev) => ({ ...prev, [params.demodMethod]: id }));
  };

  const schematicKind: SchematicDiagramKind =
    params.demodMethod === 'squaring'
      ? 'rx-squaring'
      : params.demodMethod === 'costas'
      ? 'rx-costas'
      : 'rx-coherent';

  const rfCenterHz = RF_BAND_OPTIONS[rfBandIdx].freqHz;
  const oscDriftHz = rfCenterHz * oscPpm * 1e-6;
  const cosPhiScale = Math.cos((params.loPhaseErrorDeg * Math.PI) / 180);

  const phaseCurves = useMemo(() => {
    const anglesRad: number[] = [];
    const radii: number[] = [];
    for (let deg = 0; deg <= 360; deg += 4) {
      const r = (deg * Math.PI) / 180;
      anglesRad.push(r);
      radii.push(Math.abs(Math.cos(r)));
    }
    const degAxis: number[] = [];
    const cosCurve: number[] = [];
    for (let d = 0; d <= 180; d += 5) {
      degAxis.push(d);
      cosCurve.push(Math.cos((d * Math.PI) / 180));
    }
    return { anglesRad, radii, degAxis, cosCurve };
  }, []);

  // Downsampled Costas trajectory arrays sliced cleanly up to costasCursor
  const costasTrajectory = useMemo(() => {
    const endIdx = Math.max(32, Math.floor(costasCursor * lab.sampleCount));
    const stride = Math.max(1, Math.floor(endIdx / 260));
    const tMs: number[] = [];
    const phiErr: number[] = [];
    const vcoFreq: number[] = [];
    for (let i = 0; i < endIdx; i += stride) {
      tMs.push(lab.timeAxisSec[i] * 1000);
      phiErr.push(lab.costasLoop.phaseErrorDeg[i]);
      vcoFreq.push(lab.costasLoop.vcoFreqHz[i]);
    }
    const maxTimeMs = (lab.timeAxisSec[lab.sampleCount - 1] ?? 0.125) * 1000;
    return { tMs, phiErr, vcoFreq, maxTimeMs, endIdx };
  }, [costasCursor, lab]);

  const sqSpecs = useMemo(() => {
    return {
      lim: computeStageSpectrum(lab.squaringLoop.limiterOut, lab.sampleRateHz),
    };
  }, [lab.squaringLoop.limiterOut, lab.sampleRateHz]);

  const rfLen = Math.min(lab.sampleCount, Math.round(lab.sampleRateHz * 0.008));
  const rfTime = lab.timeAxisSec.slice(0, rfLen);
  const fullLen = lab.sampleCount;
  const fc = params.carrierHz;

  return (
    <section
      id="dsb-section-d"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      {/* Header + 3 Demodulation Method Tabs */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION D · DSB-SC DEMODULATION &amp; CARRIER RECOVERY LABORATORY
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            {DEMOD_TABS.find((t) => t.id === params.demodMethod)?.label}
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {DEMOD_TABS.find((t) => t.id === params.demodMethod)?.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          {DEMOD_TABS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onUpdate({ demodMethod: m.id })}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors ${
                params.demodMethod === m.id
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Two-Zone Demodulator Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Contextual Controls strictly for active Demod Method + Common Baseband Filter */}
        <div className="xl:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          {/* METHOD A CONTROLS */}
          {params.demodMethod === 'coherent' && (
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
                Coherent Product Detector &amp; LO Error Experiments
              </h3>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">LO amplitude A_LO</span>
                  <span className="font-mono tabular-nums font-medium">
                    {params.loAmpV.toFixed(2)} V (scale {(0.5 * params.loAmpV).toFixed(2)}×)
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={4.0}
                  step={0.1}
                  value={params.loAmpV}
                  onChange={(e) => onUpdate({ loAmpV: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              {/* Independent LO Phase Error + Presets */}
              <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)] font-medium">LO Phase Error φ</span>
                  <span className="font-mono tabular-nums font-semibold">
                    {params.loPhaseErrorDeg}° (cos φ = {cosPhiScale.toFixed(2)})
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={180}
                  step={5}
                  value={params.loPhaseErrorDeg}
                  onChange={(e) => onUpdate({ loPhaseErrorDeg: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {PHASE_PRESET_DEGS.map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => onUpdate({ loPhaseErrorDeg: deg })}
                      className={`px-1.5 py-0.5 text-[10px] font-mono rounded border transition-colors ${
                        params.loPhaseErrorDeg === deg
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>

                {/* Constant vs Time-Varying Phase Error */}
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  {(
                    [
                      { id: 'constant', label: 'Constant φ' },
                      { id: 'time-varying', label: 'Time-Varying φ(t)' },
                    ] as const
                  ).map((pm) => (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => onUpdate({ loPhaseMode: pm.id })}
                      className={`px-2 py-1 text-[11px] font-medium rounded border ${
                        params.loPhaseMode === pm.id
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {pm.label}
                    </button>
                  ))}
                </div>

                {params.loPhaseMode === 'time-varying' && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[var(--text-muted)]">Jitter Δφ_jit</span>
                        <span className="font-mono">{params.phaseJitterAmpDeg}°</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={85}
                        step={5}
                        value={params.phaseJitterAmpDeg}
                        onChange={(e) => onUpdate({ phaseJitterAmpDeg: Number(e.target.value) })}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-[var(--text-muted)]">Rate</span>
                        <span className="font-mono">{params.phaseJitterRateHz} Hz</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={60}
                        step={1}
                        value={params.phaseJitterRateHz}
                        onChange={(e) => onUpdate({ phaseJitterRateHz: Number(e.target.value) })}
                        className="w-full accent-[var(--accent-primary)]"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Independent LO Frequency Error + Oscillator ppm Calculator */}
              <div className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)] font-medium">LO Frequency Offset Δf</span>
                    <span className="font-mono tabular-nums font-semibold">
                      {params.loFreqOffsetHz >= 0 ? '+' : ''}
                      {params.loFreqOffsetHz} Hz ({lab.signFlipsPerSec}/s)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={params.loFreqOffsetHz}
                    onChange={(e) => onUpdate({ loFreqOffsetHz: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5 space-y-2">
                  <div className="flex justify-between text-[11px]">
                    <span className="font-medium text-[var(--text-primary)]">RF Crystal Drift (ppm → Hz)</span>
                    <span className="font-mono font-semibold text-[var(--accent-primary)]">
                      ±{oscDriftHz.toFixed(1)} Hz
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {RF_BAND_OPTIONS.map((b, i) => (
                      <button
                        key={b.label}
                        type="button"
                        onClick={() => setRfBandIdx(i)}
                        className={`px-1 py-0.5 text-[10px] rounded border ${
                          rfBandIdx === i
                            ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                            : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={100}
                    step={1}
                    value={oscPpm}
                    onChange={(e) => setOscPpm(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate({
                        loFreqOffsetHz: Math.min(30, Math.max(1, Math.round(oscDriftHz))),
                      })
                    }
                    className="w-full px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                  >
                    Inject ±{Math.min(30, Math.max(1, Math.round(oscDriftHz)))} Hz as LO Δf
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* METHOD B CONTROLS (SQUARING LOOP) */}
          {params.demodMethod === 'squaring' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Squaring Loop Controls (2fc → ÷2)
                </h3>
                <span
                  className={`text-[11px] font-mono font-semibold ${
                    lab.squaringLoop.status === 'failed'
                      ? 'text-red-700 dark:text-red-400'
                      : lab.squaringLoop.status === 'degraded'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {lab.squaringLoop.status.toUpperCase()}
                </span>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Squaring input gain</span>
                  <span className="font-mono tabular-nums font-medium">{params.squarerInputGain.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={2.5}
                  step={0.1}
                  value={params.squarerInputGain}
                  onChange={(e) => onUpdate({ squarerInputGain: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">2fc BPF bandwidth</span>
                  <span className="font-mono tabular-nums font-medium">{params.sqBpfBandwidthHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={120}
                  max={1500}
                  step={20}
                  value={params.sqBpfBandwidthHz}
                  onChange={(e) => onUpdate({ sqBpfBandwidthHz: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">2fc BPF center tuning error</span>
                  <span className="font-mono tabular-nums font-medium">
                    {params.sqBpfOffsetHz >= 0 ? '+' : ''}
                    {params.sqBpfOffsetHz} Hz
                  </span>
                </div>
                <input
                  type="range"
                  min={-600}
                  max={600}
                  step={25}
                  value={params.sqBpfOffsetHz}
                  onChange={(e) => onUpdate({ sqBpfOffsetHz: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Limiter threshold V_lim</span>
                  <span className="font-mono tabular-nums font-medium">{params.limiterThresholdV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1.2}
                  step={0.05}
                  value={params.limiterThresholdV}
                  onChange={(e) => onUpdate({ limiterThresholdV: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 cursor-pointer">
                <div>
                  <span className="block text-xs font-medium text-[var(--text-primary)]">
                    Divide-by-two 180° phase flip
                  </span>
                  <span className="block text-[10px] text-[var(--text-muted)]">
                    Demonstrates ±π lock state inverting m̂(t)
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={params.divideByTwoPhaseInvert}
                  onChange={(e) => onUpdate({ divideByTwoPhaseInvert: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
              </label>

              <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5 text-[11px] space-y-1">
                <div className="font-mono text-[var(--text-primary)]">
                  E[m²(t)] = {lab.squaringLoop.meanSquareMessage.toFixed(3)} V² · 2fc SNR = {lab.squaringLoop.tone2fcSnrDb.toFixed(1)} dB
                </div>
                <div className="text-[var(--text-secondary)]">{lab.squaringLoop.statusReason}</div>
              </div>
            </div>
          )}

          {/* METHOD C CONTROLS (COSTAS LOOP) */}
          {params.demodMethod === 'costas' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Costas I/Q Loop Controls
                </h3>
                <span
                  className={`text-[11px] font-mono font-semibold ${
                    lab.costasLoop.lockStatus === 'locked-0'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : lab.costasLoop.lockStatus === 'unlocked'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {lab.costasLoop.lockStatus.toUpperCase()}
                </span>
              </div>

              {/* Action Buttons: Start Acquisition, Pause, Reset, Disturb Phase, Disturb Frequency, Replay */}
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (costasCursor >= 0.98) setCostasCursor(0.05);
                    setCostasPlaying(true);
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white"
                >
                  <Play className="h-3 w-3" />
                  <span>Acquire</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCostasPlaying(false)}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                >
                  <Pause className="h-3 w-3" />
                  <span>Pause</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCostasPlaying(false);
                    setCostasCursor(1.0);
                    onUpdate({
                      costasInitFreqErrHz: 12,
                      costasInitPhaseDeg: 45,
                      costasVcoSensitivityHzPerV: 45,
                      costasPhaseDetectorGain: 1.0,
                      costasLoopBwHz: 50,
                      costasDampingZeta: 0.707,
                      costasInitMode: 'normal',
                      costasDisturbPhaseDeg: 0,
                      costasDisturbFreqHz: 0,
                      costasFlipPolarity: false,
                    });
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onUpdate({
                      costasDisturbPhaseDeg: params.costasDisturbPhaseDeg === 0 ? 55 : 0,
                    });
                    setCostasCursor(0.05);
                    setCostasPlaying(true);
                  }}
                  className={`inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[10px] font-medium rounded border ${
                    Math.abs(params.costasDisturbPhaseDeg) > 0
                      ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Zap className="h-3 w-3" />
                  <span>{params.costasDisturbPhaseDeg !== 0 ? 'Clear φ Hit' : 'Disturb φ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdate({
                      costasDisturbFreqHz: params.costasDisturbFreqHz === 0 ? 15 : 0,
                    });
                    setCostasCursor(0.05);
                    setCostasPlaying(true);
                  }}
                  className={`inline-flex items-center justify-center gap-1 px-1.5 py-1 text-[10px] font-medium rounded border ${
                    Math.abs(params.costasDisturbFreqHz) > 0
                      ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  }`}
                >
                  <Zap className="h-3 w-3" />
                  <span>{params.costasDisturbFreqHz !== 0 ? 'Clear Δf Hit' : 'Disturb Δf'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCostasCursor(0.05);
                    setCostasPlaying(true);
                  }}
                  className="px-1.5 py-1 text-[10px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                >
                  Replay Acq
                </button>
              </div>

              {/* Initial loop state preset selector */}
              <div>
                <span className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Initial Loop State Preset
                </span>
                <div className="flex flex-wrap gap-1">
                  {COSTAS_INIT_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdate({ costasInitMode: m.id })}
                      className={`px-2 py-0.5 text-[10px] font-medium rounded border ${
                        params.costasInitMode === m.id
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Initial LO Δf (f_free={(fc - params.costasInitFreqErrHz).toFixed(0)} Hz)</span>
                  <span className="font-mono tabular-nums font-medium">{params.costasInitFreqErrHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={-60}
                  max={60}
                  step={1}
                  value={params.costasInitFreqErrHz}
                  onChange={(e) =>
                    onUpdate({
                      costasInitFreqErrHz: Number(e.target.value),
                      costasFreeRunningFreqHz: fc - Number(e.target.value),
                    })
                  }
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Initial LO phase Δφ₀</span>
                  <span className="font-mono tabular-nums font-medium">{params.costasInitPhaseDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-85}
                  max={85}
                  step={5}
                  value={params.costasInitPhaseDeg}
                  onChange={(e) => onUpdate({ costasInitPhaseDeg: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Loop filter bandwidth B_L</span>
                  <span className="font-mono tabular-nums font-medium">{params.costasLoopBwHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={130}
                  step={5}
                  value={params.costasLoopBwHz}
                  onChange={(e) => onUpdate({ costasLoopBwHz: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Loop damping factor ζ</span>
                  <span className="font-mono tabular-nums font-medium">{params.costasDampingZeta.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={1.8}
                  step={0.05}
                  value={params.costasDampingZeta}
                  onChange={(e) => onUpdate({ costasDampingZeta: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">VCO Kv</span>
                    <span className="font-mono">{params.costasVcoSensitivityHzPerV} Hz/V</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={90}
                    step={5}
                    value={params.costasVcoSensitivityHzPerV}
                    onChange={(e) => onUpdate({ costasVcoSensitivityHzPerV: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-muted)]">PD Kd</span>
                    <span className="font-mono">{params.costasPhaseDetectorGain.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.0}
                    step={0.1}
                    value={params.costasPhaseDetectorGain}
                    onChange={(e) => onUpdate({ costasPhaseDetectorGain: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>

              <label className="flex items-center justify-between gap-2 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-1.5 cursor-pointer">
                <span className="text-xs text-[var(--text-primary)]">
                  Start near 180° inverted equilibrium
                </span>
                <input
                  type="checkbox"
                  checked={params.costasFlipPolarity}
                  onChange={(e) => onUpdate({ costasFlipPolarity: e.target.checked })}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}

          {/* Shared Baseband Lowpass Filter, DC Removal, Output Gain Controls */}
          <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-2.5">
            <h4 className="text-xs font-semibold text-[var(--text-primary)]">
              Post-Detector LPF &amp; Output Stage
            </h4>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">LPF cutoff frequency</span>
                <span className="font-mono tabular-nums font-medium">{params.lpfCutoffHz} Hz</span>
              </div>
              <input
                type="range"
                min={100}
                max={2500}
                step={25}
                value={params.lpfCutoffHz}
                onChange={(e) => onUpdate({ lpfCutoffHz: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2 items-center">
              <div>
                <span className="block text-[11px] text-[var(--text-secondary)] mb-1">LPF Order</span>
                <div className="grid grid-cols-4 gap-1">
                  {([2, 4, 6, 8] as const).map((ord) => (
                    <button
                      key={ord}
                      type="button"
                      onClick={() => onUpdate({ lpfOrder: ord })}
                      className={`py-1 text-[11px] font-mono rounded border ${
                        params.lpfOrder === ord
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {ord}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Output gain</span>
                  <span className="font-mono">{params.outputGain.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={2.5}
                  step={0.05}
                  value={params.outputGain}
                  onChange={(e) => onUpdate({ outputGain: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>

            <label className="flex items-center justify-between text-xs cursor-pointer">
              <span className="text-[var(--text-secondary)]">Remove baseband DC offset</span>
              <input
                type="checkbox"
                checked={params.dcRemoval}
                onChange={(e) => onUpdate({ dcRemoval: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
            </label>
          </div>
        </div>

        {/* Right: Clickable Circuit Diagram + Active Node Inspector + Method-Specific Lab Visuals */}
        <div className="xl:col-span-8 space-y-4">
          <DsbSchematicCanvas
            kind={schematicKind}
            selectedNodeId={activeNodeId}
            onSelectNode={setSelectedNode}
            params={params}
            lab={lab}
            viewModeLabel={
              params.demodMethod === 'costas'
                ? 'Costas Loop Two-Branch I/Q Closed Feedback Topology (Slide 56)'
                : params.demodMethod === 'squaring'
                ? 'Squaring-Loop Carrier Recovery → Coherent Product Detector (Slide 55)'
                : 'Coherent / Synchronous Product Detector Topology'
            }
          />

          <DsbNodeInspector
            node={inspectedNode}
            timeAxisSec={lab.timeAxisSec}
            freqHz={lab.freqHz}
            sampleRateHz={lab.sampleRateHz}
          />

          {/* METHOD A VISUALS */}
          {params.demodMethod === 'coherent' && (
            <div className="space-y-4">
              <OriginalVsRecoveredPlot
                title="Coherent Product Output (Aligned with LPF Delay)"
                timeAxisSec={lab.timeAxisSec}
                originalSamples={lab.activeAlignedRefSamples}
                recoveredSamples={lab.activeRecoveredSamples}
                height={195}
              />

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <TimePlot
                  title="Pre-LPF Mixer (Baseband + 2fc) vs LPF"
                  timeAxisSec={rfTime}
                  traces={[
                    { label: 'Pre-LPF v_mix(t)', role: 'carrier', samples: lab.activeMixedPreLpfSamples.slice(0, rfLen) },
                    { label: 'Post-LPF m̂(t)', role: 'recovered', samples: lab.activeRecoveredSamples.slice(0, rfLen) },
                  ]}
                  height={190}
                />
                <TimePlot
                  title="Frequency-Offset Beating cos(2πΔft + φ)"
                  timeAxisSec={lab.timeAxisSec}
                  traces={[
                    { label: 'Recovered m̂(t)', role: 'recovered', samples: lab.activeRecoveredSamples },
                  ]}
                  envelopeUpper={lab.beatingEnvelopeUpper}
                  envelopeLower={lab.beatingEnvelopeLower}
                  height={190}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <PolarPlot
                  title="Polar Gain |cos(Δφ)|"
                  anglesRad={phaseCurves.anglesRad}
                  radii={phaseCurves.radii}
                  maxRadius={1}
                  unitLabel="gain"
                  height={200}
                />
                <TheoryCurvePlot
                  title="Coherent Amplitude Scale cos(φ)"
                  xLabel="Phase Error φ (deg)"
                  yLabel="Scale Factor"
                  xUnit="°"
                  yUnit="×"
                  series={[
                    {
                      label: 'cos(φ)',
                      role: 'theory',
                      x: phaseCurves.degAxis,
                      y: phaseCurves.cosCurve,
                      dashed: true,
                    },
                  ]}
                  xRange={[0, 180]}
                  yRange={[-1.1, 1.1]}
                  kneeAnnotation={{
                    x: params.loPhaseErrorDeg,
                    y: cosPhiScale,
                    label: `${cosPhiScale.toFixed(2)}× @ ${params.loPhaseErrorDeg}°`,
                  }}
                  height={200}
                />
              </div>
            </div>
          )}

          {/* METHOD B VISUALS (SQUARING LOOP ALL 8 INTERNAL SIGNALS) */}
          {params.demodMethod === 'squaring' && (
            <div className="space-y-4">
              <div
                className={`rounded-md border px-3.5 py-2.5 flex items-start gap-2.5 text-xs ${
                  lab.squaringLoop.status === 'failed'
                    ? 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                    : lab.squaringLoop.status === 'degraded'
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {lab.squaringLoop.status === 'locked' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <div>
                  <span className="font-semibold">
                    Squaring Loop Acquisition ({lab.squaringLoop.status.toUpperCase()}):{' '}
                  </span>
                  <span>
                    {lab.squaringLoop.statusReason} Note: requires nonzero message power E[m²(t)] &gt; 0 to generate the 2fc carrier component.
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <TimePlot
                  title="1-2. Received r(t) & Squared r²(t)"
                  timeAxisSec={rfTime}
                  traces={[
                    { label: 'Squared r²(t)', role: 'carrier', samples: lab.squaringLoop.squarerOut.slice(0, rfLen) },
                    { label: 'Received r(t)', role: 'modulated', samples: lab.squaringLoop.squarerIn.slice(0, rfLen), dashed: true },
                  ]}
                  height={175}
                />
                <SpectrumPlot
                  title="3. Squared Spectrum |R²(f)| (m² & 2fc)"
                  freqHz={lab.squaringLoop.squarerSpecFreqHz}
                  traces={[
                    { label: '|R²(f)|', role: 'carrier', magValues: lab.squaringLoop.squarerSpecMagV },
                  ]}
                  minFreqHz={0}
                  maxFreqHz={Math.min(lab.sampleRateHz * 0.48, fc * 2.45)}
                  height={175}
                />
                <TimePlot
                  title="4-5. 2fc BPF Out & Limiter Out"
                  timeAxisSec={rfTime}
                  traces={[
                    { label: '2fc BPF v_2fc(t)', role: 'modulated', samples: lab.squaringLoop.bpf2fcOut.slice(0, rfLen) },
                    { label: 'Limiter v_lim(t)', role: 'theory', samples: lab.squaringLoop.limiterOut.slice(0, rfLen), dashed: true },
                  ]}
                  height={175}
                />
                <TimePlot
                  title="6-7. ÷2 Output & Recovered Carrier c_rec(t)"
                  timeAxisSec={rfTime}
                  traces={[
                    { label: 'Recovered Carrier fc', role: 'recovered', samples: lab.squaringLoop.recoveredCarrier.slice(0, rfLen) },
                    { label: '÷2 Square Wave', role: 'carrier', samples: lab.squaringLoop.dividedOut.slice(0, rfLen), dashed: true },
                  ]}
                  height={175}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                <SpectrumPlot
                  title="8. Recovered Carrier Spectrum |C_rec(f)|"
                  freqHz={lab.freqHz}
                  traces={[
                    { label: '|C_rec(f)| @ fc', role: 'recovered', magValues: lab.squaringLoop.recoveredCarrierSpecMagV },
                    { label: '|V_lim(f)| @ 2fc', role: 'carrier', magValues: sqSpecs.lim.magV, dashed: true },
                  ]}
                  minFreqHz={0}
                  maxFreqHz={Math.min(lab.sampleRateHz * 0.48, fc * 2.3)}
                  height={185}
                />
                <TimePlot
                  title="Recovered Message m̂(t) vs Reference"
                  timeAxisSec={lab.timeAxisSec.slice(0, Math.min(fullLen, Math.round(lab.sampleRateHz * 0.045)))}
                  traces={[
                    { label: 'Recovered m̂(t)', role: 'recovered', samples: lab.activeRecoveredSamples.slice(0, Math.min(fullLen, Math.round(lab.sampleRateHz * 0.045))) },
                    { label: 'Aligned m(t)', role: 'theory', samples: lab.activeAlignedRefSamples.slice(0, Math.min(fullLen, Math.round(lab.sampleRateHz * 0.045))), dashed: true },
                  ]}
                  height={185}
                />
              </div>
            </div>
          )}

          {/* METHOD C VISUALS (COSTAS LOOP TRAJECTORIES & LOCK DYNAMICS) */}
          {params.demodMethod === 'costas' && (
            <div className="space-y-4">
              <div
                className={`rounded-md border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
                  lab.costasLoop.lockStatus === 'locked-0'
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : lab.costasLoop.lockStatus === 'unlocked'
                    ? 'bg-red-500/10 border-red-500/40 text-red-700 dark:text-red-300'
                    : 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {lab.costasLoop.lockStatus === 'locked-0' ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                  )}
                  <span>
                    <span className="font-semibold">{lab.costasLoop.lockLabel}</span> · Settling:{' '}
                    {lab.costasLoop.settlingTimeMs !== null
                      ? `${lab.costasLoop.settlingTimeMs.toFixed(1)} ms`
                      : 'Not settled'}
                  </span>
                </div>
                <span className="font-mono text-[11px]">
                  Stable equilibria: 0°, ±180° (180° flips m̂) · Unstable: ±90° (slope &lt; 0)
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <TheoryCurvePlot
                  title="Phase Error φ_e(t) vs Acquisition Time"
                  xLabel="Time (ms)"
                  yLabel="Phase Error (deg)"
                  xUnit="ms"
                  yUnit="°"
                  series={[
                    {
                      label: 'φ_e(t)',
                      role: 'modulated',
                      x: costasTrajectory.tMs,
                      y: costasTrajectory.phiErr,
                    },
                  ]}
                  xRange={[0, costasTrajectory.maxTimeMs]}
                  yRange={[-185, 185]}
                  kneeAnnotation={{
                    x: costasTrajectory.tMs[costasTrajectory.tMs.length - 1] ?? 0,
                    y: costasTrajectory.phiErr[costasTrajectory.phiErr.length - 1] ?? 0,
                    label: `${(costasTrajectory.phiErr[costasTrajectory.phiErr.length - 1] ?? 0).toFixed(1)}°`,
                  }}
                  height={200}
                />
                <TheoryCurvePlot
                  title="VCO Instantaneous Frequency f_vco(t)"
                  xLabel="Time (ms)"
                  yLabel="VCO Freq (Hz)"
                  xUnit="ms"
                  yUnit="Hz"
                  series={[
                    {
                      label: 'f_vco(t)',
                      role: 'recovered',
                      x: costasTrajectory.tMs,
                      y: costasTrajectory.vcoFreq,
                    },
                  ]}
                  xRange={[0, costasTrajectory.maxTimeMs]}
                  yRange={[
                    fc - Math.max(40, Math.abs(params.costasInitFreqErrHz) + 25),
                    fc + Math.max(40, Math.abs(params.costasInitFreqErrHz) + 25),
                  ]}
                  kneeAnnotation={{
                    x: costasTrajectory.tMs[costasTrajectory.tMs.length - 1] ?? 0,
                    y: costasTrajectory.vcoFreq[costasTrajectory.vcoFreq.length - 1] ?? fc,
                    label: `${(costasTrajectory.vcoFreq[costasTrajectory.vcoFreq.length - 1] ?? fc).toFixed(1)} Hz`,
                  }}
                  height={200}
                />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <IQPlot
                  title="Costas Baseband I/Q Arm Trajectory"
                  inPhase={lab.costasLoop.lpfI.slice(0, costasTrajectory.endIdx)}
                  quadrature={lab.costasLoop.lpfQ.slice(0, costasTrajectory.endIdx)}
                  role="recovered"
                  maxRangeV={Math.max(1.5, params.messageAmpV * params.carrierAmpV * 1.4)}
                  height={205}
                />
                <TimePlot
                  title="I-Arm, Q-Arm & Discriminator e ∝ I·Q"
                  timeAxisSec={lab.timeAxisSec.slice(0, costasTrajectory.endIdx)}
                  traces={[
                    { label: 'I(t) → m̂(t)', role: 'recovered', samples: lab.costasLoop.lpfI.slice(0, costasTrajectory.endIdx) },
                    { label: 'Q(t) → 0', role: 'carrier', samples: lab.costasLoop.lpfQ.slice(0, costasTrajectory.endIdx), dashed: true },
                    { label: 'Disc e(t)', role: 'modulated', samples: lab.costasLoop.discriminator.slice(0, costasTrajectory.endIdx) },
                  ]}
                  height={205}
                />
              </div>

              <OriginalVsRecoveredPlot
                title="Costas-Loop Recovered Message vs Original Reference"
                timeAxisSec={lab.timeAxisSec}
                originalSamples={lab.activeAlignedRefSamples}
                recoveredSamples={lab.costasLoop.recoveredMessage}
                height={190}
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

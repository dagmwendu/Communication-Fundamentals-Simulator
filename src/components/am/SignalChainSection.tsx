import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Layers, Maximize2, Pause, Play } from 'lucide-react';
import { getPlotPalette, type SignalRole } from '../../constants/palette';
import type { StageChainEntry } from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import { SpectrumPlot, TimePlot } from '../plots';

function MiniWaveCanvas({
  samples,
  role,
  phaseShiftFrac = 0,
}: {
  samples: Float32Array;
  role: SignalRole;
  phaseShiftFrac?: number;
}) {
  const theme = useSimulatorStore((s) => s.theme);
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const palette = getPlotPalette(theme);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = palette.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const len = Math.min(samples.length, 480);
    const startOffset =
      samples.length > len
        ? Math.floor((phaseShiftFrac % 1) * Math.max(1, samples.length - len))
        : 0;
    let peak = 1e-3;
    for (let i = 0; i < len; i++) {
      const a = Math.abs(samples[startOffset + i] ?? 0);
      if (a > peak) peak = a;
    }

    ctx.strokeStyle = palette[role];
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < len; i += 2) {
      const x = (i / Math.max(1, len - 1)) * w;
      const y = h / 2 - ((samples[startOffset + i] ?? 0) / (peak * 1.15)) * (h * 0.42);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, [samples, role, theme, phaseShiftFrac]);

  return (
    <canvas
      ref={ref}
      width={120}
      height={38}
      className="w-full h-9 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]"
    />
  );
}

function MiniSpectrumCanvas({
  freqHz,
  magV,
  maxFreqHz,
  role,
}: {
  freqHz: Float32Array;
  magV: Float32Array;
  maxFreqHz: number;
  role: SignalRole;
}) {
  const theme = useSimulatorStore((s) => s.theme);
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const palette = getPlotPalette(theme);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    let peak = 1e-4;
    const len = Math.min(freqHz.length, magV.length);
    for (let i = 0; i < len; i++) {
      if (freqHz[i] > maxFreqHz) break;
      if (magV[i] > peak) peak = magV[i];
    }

    ctx.strokeStyle = palette[role];
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < len; i++) {
      const f = freqHz[i];
      if (f > maxFreqHz) break;
      const x = (f / Math.max(1, maxFreqHz)) * w;
      const y = h - 3 - (magV[i] / (peak * 1.15)) * (h - 6);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  }, [freqHz, magV, maxFreqHz, role, theme]);

  return (
    <canvas
      ref={ref}
      width={120}
      height={38}
      className="w-full h-9 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]"
    />
  );
}

export interface SignalChainSectionProps {
  title: string;
  stages: StageChainEntry[];
  maxSpecFreqHz: number;
  defaultSelectedId?: string;
  defaultShowAllStages?: boolean;
  /** Optional controlled stage ID for two-way sync (e.g. with 3D model) */
  selectedId?: string;
  /** Optional callback invoked when user selects a stage card */
  onSelectStage?: (stageId: string) => void;
}

export function SignalChainSection({
  title,
  stages,
  maxSpecFreqHz,
  defaultSelectedId,
  defaultShowAllStages = false,
  selectedId: controlledSelectedId,
  onSelectStage,
}: SignalChainSectionProps) {
  const [internalSelectedId, setInternalSelectedId] = useState<string>(
    defaultSelectedId ?? stages[1]?.id ?? stages[0]?.id ?? '',
  );
  const activeSelectedId = controlledSelectedId ?? internalSelectedId;
  const setSelectedId = (id: string) => {
    if (controlledSelectedId === undefined) {
      setInternalSelectedId(id);
    }
    onSelectStage?.(id);
  };
  const [showAllStages, setShowAllStages] = useState(defaultShowAllStages);
  const [flowAnimating, setFlowAnimating] = useState(false);
  const [flowTick, setFlowTick] = useState(0);

  useEffect(() => {
    if (!stages.some((s) => s.id === activeSelectedId) && stages.length > 0) {
      setSelectedId(defaultSelectedId && stages.some((s) => s.id === defaultSelectedId) ? defaultSelectedId : stages[0].id);
    }
  }, [stages, activeSelectedId, defaultSelectedId]);

  useEffect(() => {
    if (!flowAnimating || stages.length === 0) return;
    const id = window.setInterval(() => {
      setFlowTick((prev) => {
        const next = prev + 1;
        const idx = next % stages.length;
        setSelectedId(stages[idx].id);
        return next;
      });
    }, 1150);
    return () => window.clearInterval(id);
  }, [flowAnimating, stages]);

  const activeStage = stages.find((s) => s.id === activeSelectedId) ?? stages[0];
  if (!activeStage) return null;

  const gridColsClass =
    stages.length >= 8
      ? 'xl:grid-cols-8'
      : stages.length === 7
      ? 'xl:grid-cols-7'
      : stages.length === 5
      ? 'xl:grid-cols-5'
      : 'xl:grid-cols-6';

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Click any stage to inspect its waveform, spectrum, equation, and explanation—or view every stage output together.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setFlowAnimating((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              flowAnimating
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            {flowAnimating ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pause flow</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Animate chain flow</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowAllStages((v) => !v)}
            aria-pressed={showAllStages}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              showAllStages
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showAllStages ? 'Single stage view' : `All ${stages.length} stage plots`}</span>
          </button>
        </div>
      </div>

      {/* Stage-by-stage thumbnails */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 ${gridColsClass} gap-2`}>
        {stages.map((st, idx) => {
          const isSelected = st.id === activeStage.id;
          return (
            <div key={st.id} className="flex items-stretch gap-1">
              <button
                type="button"
                onClick={() => {
                  setFlowAnimating(false);
                  setSelectedId(st.id);
                }}
                aria-pressed={isSelected}
                className={`flex-1 min-w-0 text-left rounded-lg border p-2.5 transition-all cursor-pointer space-y-2 ${
                  isSelected
                    ? 'bg-[var(--bg-surface-muted)] border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)]/60 border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/50'
                }`}
              >
                <div className="flex items-start justify-between gap-1">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {st.label}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)] truncate">
                      {st.subtitle}
                    </div>
                  </div>
                  <Maximize2
                    className={`h-3 w-3 shrink-0 mt-0.5 ${
                      isSelected ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-[var(--text-muted)] flex justify-between">
                    <span>Time</span>
                    <span className="font-mono tabular-nums">{st.rmsV.toFixed(2)} V</span>
                  </div>
                  <MiniWaveCanvas
                    samples={st.timeSamples}
                    role={st.role}
                    phaseShiftFrac={flowAnimating ? (flowTick * 0.12 + idx * 0.05) % 1 : 0}
                  />
                </div>

                <div className="space-y-1">
                  <div className="text-[10px] text-[var(--text-muted)] flex justify-between">
                    <span>Spectrum</span>
                    <span className="font-mono tabular-nums">{st.powerW.toFixed(2)} W</span>
                  </div>
                  <MiniSpectrumCanvas
                    freqHz={st.freqHz}
                    magV={st.magV}
                    maxFreqHz={maxSpecFreqHz}
                    role={st.role}
                  />
                </div>
              </button>

              {idx < stages.length - 1 && (
                <div
                  className={`hidden xl:flex items-center justify-center transition-colors ${
                    isSelected ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Enlarged Selected Stage Explanation & Plots */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            Active stage: {activeStage.label} · {activeStage.subtitle}
          </div>
          <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
            RMS: {activeStage.rmsV.toFixed(3)} V · Power (1 Ω): {activeStage.powerW.toFixed(3)} W
          </div>
        </div>

        {(activeStage.explanation || activeStage.formulaTex || activeStage.keyInsight) && (
          <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
            <div className="lg:col-span-7 space-y-1">
              {activeStage.explanation && (
                <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                  {activeStage.explanation}
                </p>
              )}
              {activeStage.keyInsight && (
                <p className="text-[11px] font-medium text-[var(--accent-primary)]">
                  {activeStage.keyInsight}
                </p>
              )}
            </div>
            {activeStage.formulaTex && (
              <div className="lg:col-span-5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 overflow-x-auto text-xs">
                <MathFormula tex={activeStage.formulaTex} />
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title={`${activeStage.label} — Time`}
            timeAxisSec={activeStage.timeAxisSec}
            traces={[
              {
                label: activeStage.label,
                role: activeStage.role,
                samples: activeStage.timeSamples,
              },
            ]}
            envelopeUpper={activeStage.envelopeUpper}
            envelopeLower={activeStage.envelopeLower}
            height={235}
          />
          <SpectrumPlot
            title={`${activeStage.label} — Spectrum`}
            freqHz={activeStage.freqHz}
            traces={[
              {
                label: `|${activeStage.label}|`,
                role: activeStage.role,
                magValues: activeStage.magV,
              },
            ]}
            maxFreqHz={maxSpecFreqHz}
            height={235}
          />
        </div>
      </div>

      {/* All Stages Full Graphical Matrix */}
      {showAllStages && (
        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              All Stage Outputs (Time Waveform, Magnitude Spectrum &amp; Detailed Explanation)
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Every stage updates live with your sliders
            </span>
          </div>

          <div className="space-y-4">
            {stages.map((st, idx) => (
              <div
                key={`all-${st.id}`}
                className={`rounded-lg border p-3.5 space-y-3 transition-colors ${
                  st.id === activeStage.id
                    ? 'bg-[var(--bg-surface-muted)]/70 border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)]/35 border-[var(--border-hairline)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-semibold text-[var(--accent-primary)]">
                      Stage {idx + 1}
                    </span>
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {st.label}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      · {st.subtitle}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                    RMS {st.rmsV.toFixed(3)} V · P = {st.powerW.toFixed(3)} W
                  </div>
                </div>

                {(st.explanation || st.formulaTex) && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center">
                    <div className="lg:col-span-7 space-y-0.5">
                      {st.explanation && (
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {st.explanation}
                        </p>
                      )}
                      {st.keyInsight && (
                        <p className="text-[11px] font-medium text-[var(--accent-primary)]">
                          {st.keyInsight}
                        </p>
                      )}
                    </div>
                    {st.formulaTex && (
                      <div className="lg:col-span-5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5 overflow-x-auto text-xs">
                        <MathFormula tex={st.formulaTex} />
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <TimePlot
                    title={`${idx + 1}. ${st.label} (Time)`}
                    timeAxisSec={st.timeAxisSec}
                    traces={[{ label: st.label, role: st.role, samples: st.timeSamples }]}
                    envelopeUpper={st.envelopeUpper}
                    envelopeLower={st.envelopeLower}
                    height={175}
                  />
                  <SpectrumPlot
                    title={`${idx + 1}. ${st.label} (Spectrum)`}
                    freqHz={st.freqHz}
                    traces={[{ label: `|${st.label}|`, role: st.role, magValues: st.magV }]}
                    maxFreqHz={maxSpecFreqHz}
                    height={175}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

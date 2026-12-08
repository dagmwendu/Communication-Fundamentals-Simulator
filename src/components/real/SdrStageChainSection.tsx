import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Layers, Maximize2, Pause, Play } from 'lucide-react';
import { getPlotPalette, type SignalRole } from '../../constants/palette';
import type { FirFilterDesign, SdrStageEntry } from '../../engine/rtlSdr';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import { BodePlot, SpectrumPlot, TimePlot } from '../plots';

function MiniWave({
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
      height={34}
      className="w-full h-8 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)]"
    />
  );
}

export interface SdrStageChainSectionProps {
  stages: SdrStageEntry[];
  firDesign: FirFilterDesign;
  sampleRateHz: number;
  decimatedRateHz: number;
}

/**
 * Complete 9-stage causal RTL-SDR receiver chain viewer using strictly honest
 * normalized Full-Scale (FS) and dBFS units (zero fake Volts or Watts).
 */
export function SdrStageChainSection({
  stages,
  firDesign,
  sampleRateHz,
  decimatedRateHz,
}: SdrStageChainSectionProps) {
  const [selectedId, setSelectedId] = useState<string>(stages[3]?.id ?? stages[0]?.id ?? '');
  const [showAllStages, setShowAllStages] = useState(false);
  const [flowAnimating, setFlowAnimating] = useState(false);
  const [flowTick, setFlowTick] = useState(0);

  useEffect(() => {
    if (!stages.some((s) => s.id === selectedId) && stages.length > 0) {
      setSelectedId(stages[0].id);
    }
  }, [stages, selectedId]);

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

  const activeStage = stages.find((s) => s.id === selectedId) ?? stages[0];
  if (!activeStage) return null;

  const isTwoSided = activeStage.stageNumber === 1 || activeStage.stageNumber === 2 || activeStage.stageNumber === 4;
  const specMinHz = isTwoSided ? -(sampleRateHz / 2) : 0;
  const specMaxHz = isTwoSided
    ? sampleRateHz / 2
    : activeStage.stageNumber === 3
    ? Math.min(250_000, sampleRateHz / 2)
    : activeStage.stageNumber >= 7
    ? Math.min(60_000, decimatedRateHz / 2)
    : Math.min(120_000, decimatedRateHz / 2);

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Complete 9-Stage RTL-SDR Receiver Signal Chain
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Inspect every stage from antenna wave coupling to soundcard output. All uncalibrated measurements use normalized Full-Scale (FS) and dBFS units.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="sdr-animate-chain-btn"
            onClick={() => setFlowAnimating((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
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
                <span>Animate receiver flow</span>
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="sdr-all-stages-btn"
            onClick={() => setShowAllStages((v) => !v)}
            aria-pressed={showAllStages}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              showAllStages
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showAllStages ? 'Single stage inspector' : `Show all ${stages.length} stage plots`}</span>
          </button>
        </div>
      </div>

      {/* 9 Stage Selector Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {stages.map((st, idx) => {
          const isSelected = st.id === activeStage.id;
          return (
            <div key={st.id} className="flex items-stretch gap-1">
              <button
                type="button"
                data-testid={`sdr-stage-card-${st.stageNumber}`}
                onClick={() => {
                  setFlowAnimating(false);
                  setSelectedId(st.id);
                }}
                aria-pressed={isSelected}
                className={`flex-1 min-w-0 text-left rounded-lg border p-2.5 transition-all cursor-pointer space-y-1.5 ${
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
                    <div className="text-[10px] text-[var(--text-muted)] truncate">{st.subtitle}</div>
                  </div>
                  <Maximize2
                    className={`h-3 w-3 shrink-0 mt-0.5 ${
                      isSelected ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                </div>

                <div className="text-[10px] text-[var(--text-muted)] flex justify-between font-mono tabular-nums">
                  <span>RMS: {st.rmsNormFS.toFixed(3)} FS</span>
                  <span>Peak: {st.peakDbFS.toFixed(1)} dBFS</span>
                </div>

                <MiniWave
                  samples={st.timeSamples}
                  role={st.role}
                  phaseShiftFrac={flowAnimating ? (flowTick * 0.14 + idx * 0.06) % 1 : 0}
                />
              </button>

              {idx < stages.length - 1 && (idx + 1) % 3 !== 0 && (
                <div
                  className={`hidden lg:flex items-center justify-center ${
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

      {/* Detailed Stage Inspector */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-[var(--text-primary)]">
            Active stage: {activeStage.label} · {activeStage.subtitle}
          </div>
          <div className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
            Fs in: {(activeStage.inputRateHz / 1e3).toFixed(1)} kSPS → Fs out:{' '}
            {(activeStage.outputRateHz / 1e3).toFixed(1)} kSPS · Peak {activeStage.peakDbFS.toFixed(1)} dBFS
          </div>
        </div>

        <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-7 space-y-1">
            <p className="text-xs text-[var(--text-primary)] leading-relaxed">
              {activeStage.explanation}
            </p>
            <p className="text-[11px] font-medium text-[var(--accent-primary)]">
              {activeStage.keyInsight}
            </p>
          </div>
          <div className="lg:col-span-5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-3 py-2 overflow-x-auto text-xs">
            <MathFormula tex={activeStage.formulaTex} />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title={`${activeStage.label} — Waveform (${activeStage.timeUnit})`}
            timeAxisSec={activeStage.timeAxisSec}
            traces={[
              {
                label: activeStage.label,
                role: activeStage.role,
                samples: activeStage.timeSamples,
              },
            ]}
            yLabelOverride={`Normalized (${activeStage.timeUnit})`}
            yUnitLabel={activeStage.timeUnit}
            height={230}
            testId="sdr-active-stage-time"
          />

          {activeStage.stageNumber === 5 ? (
            <BodePlot
              title={`FIR Channel Anti-Aliasing Filter Response (${firDesign.taps.length} taps)`}
              freqHz={firDesign.freqHz}
              magnitudeDb={firDesign.magnitudeDb}
              phaseDeg={firDesign.phaseDeg}
              cutoffHz={firDesign.cutoffHz}
              height={230}
              testId="sdr-fir-bode"
            />
          ) : (
            <SpectrumPlot
              title={`${activeStage.label} — Spectrum (${activeStage.specUnit})`}
              freqHz={activeStage.freqHz}
              traces={[
                {
                  label: activeStage.label,
                  role: activeStage.role,
                  magValues: activeStage.magDbFS,
                },
              ]}
              yUnit="dBFS"
              minFreqHz={specMinHz}
              maxFreqHz={specMaxHz}
              height={230}
              testId="sdr-active-stage-spec"
            />
          )}
        </div>
      </div>

      {showAllStages && (
        <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            All 9 Stage Outputs (Live DSP Cascade)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {stages.map((st) => (
              <div
                key={`mat-${st.id}`}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]/40 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">{st.label}</span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    Peak {st.peakDbFS.toFixed(1)} dBFS
                  </span>
                </div>
                <TimePlot
                  title={st.subtitle}
                  timeAxisSec={st.timeAxisSec}
                  traces={[{ label: st.label, role: st.role, samples: st.timeSamples }]}
                  yLabelOverride={`Amplitude (${st.timeUnit})`}
                  yUnitLabel={st.timeUnit}
                  showLegend={false}
                  height={155}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import { BodePlot, SpectrumPlot, TimePlot } from '../../plots';
import type { WbfmPipelineResult, WbfmStageEntry } from '../../../engine/rtlSdrLab';

export interface WbfmStageInspectorProps {
  pipeline: WbfmPipelineResult | null;
  selectedStageId: string;
  onSelectStage: (id: string) => void;
  sourceMode: 'live' | 'recorded';
}

function statusClasses(status: WbfmStageEntry['status']): string {
  switch (status) {
    case 'active':
      return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    case 'bypassed':
      return 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300';
    case 'disabled':
      return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300';
    default:
      return 'border-slate-500/40 bg-slate-500/10 text-slate-600 dark:text-slate-300';
  }
}

export function WbfmStageInspector({
  pipeline,
  selectedStageId,
  onSelectStage,
  sourceMode,
}: WbfmStageInspectorProps) {
  if (!pipeline) {
    return (
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-center space-y-1.5">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Shared 10-Stage WBFM Receiver Chain
        </h3>
        <p className="text-xs text-[var(--text-muted)]">
          Waiting for genuine complex I/Q samples ({sourceMode === 'live' ? 'stream from rtl_sdr_local' : 'load fm_102_1_iq.cfile'}). Once data arrives, click any stage to inspect its waveform, spectrum, or filter response.
        </p>
      </div>
    );
  }

  const activeStage = pipeline.stages.find((s) => s.id === selectedStageId) ?? pipeline.stages[0];

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Shared 10-Stage WBFM Receiver Chain (Clickable Stage Inspector)
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
          Input: {(pipeline.inputSampleRateHz / 1e3).toFixed(1)} kS/s · {pipeline.iqSamples.toLocaleString()} samples
        </span>
      </div>

      {/* Horizontal clickable stage chain */}
      <div className="flex flex-wrap gap-1.5">
        {pipeline.stages.map((st) => {
          const isSelected = st.id === activeStage.id;
          return (
            <button
              key={st.id}
              type="button"
              data-testid={`wbfm-stage-${st.id}`}
              onClick={() => onSelectStage(st.id)}
              className={`px-2.5 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 text-[var(--text-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/50'
              }`}
            >
              <div className="text-[10px] font-mono text-[var(--text-muted)]">
                {st.order}. {st.status.toUpperCase()}
              </div>
              <div className="text-xs font-medium whitespace-nowrap">{st.title}</div>
            </button>
          );
        })}
      </div>

      {/* Selected Stage Details */}
      <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                Stage {activeStage.order}: {activeStage.title}
              </h4>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${statusClasses(activeStage.status)}`}>
                {activeStage.statusLabel}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-1">{activeStage.purpose}</p>
          </div>
          <code className="px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] font-mono text-[var(--text-primary)]">
            {activeStage.formula}
          </code>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          {activeStage.sampleRateInHz !== null && (
            <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[10px] text-[var(--text-muted)]">Fs In → Out</div>
              <div className="text-[var(--text-primary)]">
                {(activeStage.sampleRateInHz / 1e3).toFixed(1)} → {((activeStage.sampleRateOutHz ?? activeStage.sampleRateInHz) / 1e3).toFixed(1)} kS/s
              </div>
            </div>
          )}
          {activeStage.metrics.map((m, i) => (
            <div key={i} className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[10px] text-[var(--text-muted)]">{m.label}</div>
              <div className="text-[var(--text-primary)]">{m.value}</div>
            </div>
          ))}
        </div>

        {/* Plots for the selected stage */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {activeStage.timeAxisSec && activeStage.timeTraces && activeStage.timeTraces.length > 0 && (
            <TimePlot
              title={`${activeStage.title} — Time Domain`}
              timeAxisSec={activeStage.timeAxisSec}
              traces={activeStage.timeTraces.map((tr, idx) => ({
                label: tr.label,
                role: idx === 0 ? 'message' : 'carrier',
                samples: tr.samples,
              }))}
              yUnitLabel={activeStage.id === 'fm_discriminator' ? 'kHz' : 'amp'}
              height={220}
            />
          )}

          {activeStage.spectrum && (
            <SpectrumPlot
              title={`${activeStage.title} — Spectrum`}
              freqHz={activeStage.spectrum.freqHz}
              traces={[
                {
                  label: activeStage.title,
                  role: 'modulated',
                  magValues: activeStage.spectrum.magDb,
                },
              ]}
              yUnit="dBFS"
              minFreqHz={activeStage.spectrum.freqHz[0] < 0 ? -Math.min(activeStage.spectrumMaxFreqHz ?? 120_000, Math.abs(activeStage.spectrum.freqHz[0])) : 0}
              maxFreqHz={activeStage.spectrumMaxFreqHz ?? activeStage.spectrum.freqHz[activeStage.spectrum.freqHz.length - 1]}
              height={220}
            />
          )}

          {activeStage.bodeResponse && (
            <BodePlot
              title={`${activeStage.title} — Magnitude Response`}
              freqHz={activeStage.bodeResponse.freqHz}
              magnitudeDb={activeStage.bodeResponse.magDb}
              cutoffHz={activeStage.bodeResponse.cutoffHz}
              height={220}
            />
          )}
        </div>
      </div>
    </div>
  );
}

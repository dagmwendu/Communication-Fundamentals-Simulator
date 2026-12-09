import { useMemo } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { computeStageSpectrum } from '../../../engine/amplitudeModulation';
import { MathFormula } from '../../MathBlock';
import { SpectrumPlot } from '../../plots/SpectrumPlot';
import { SyncedWaveformPlot } from './SyncedWaveformPlot';
import type {
  AngleIntroParams,
  AngleIntroResult,
  HighlightQuantity,
  IntroWaveformKind,
} from '../../../engine/angleIntroLab';

export type ZoomPreset = 'carrier-cycles' | 'message-periods' | 'full-window';

export interface SynchronizedSevenPlotsLabProps {
  params: AngleIntroParams;
  simData: AngleIntroResult;
  cursorIdx: number;
  onCursorIdxChange: (idx: number) => void;
  zoomPreset: ZoomPreset;
  onZoomPresetChange: (z: ZoomPreset) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onResetCursor: () => void;
  highlightQty: HighlightQuantity;
  onClearHighlight: () => void;
  onWaveformSelect?: (wf: IntroWaveformKind) => void;
}

const WAVEFORM_GUIDE: Record<IntroWaveformKind, { title: string; detail: string }> = {
  sinusoid: {
    title: 'Single-Tone Cosine Message m(t) = Am cos(2πfm t)',
    detail:
      'FM instantaneous frequency fi,FM(t) = fc + kfAm cos(2πfmt) stays in phase with m(t), while PM instantaneous frequency fi,PM(t) = fc − kpAmfm sin(2πfmt) is shifted by 90° because frequency follows dm/dt.',
  },
  triangle: {
    title: 'Triangular Waveform (Constant ± Slope Segments)',
    detail:
      'FM frequency tracks the rising and falling linear ramps smoothly. PM frequency deviation tracks dm/dt, creating crisp positive and negative flat plateaus that flip abruptly at each triangle corner!',
  },
  square: {
    title: 'Square Wave with Finite Rise/Fall Transitions',
    detail:
      'FM frequency jumps cleanly between two levels (+kfAm and −kfAm). PM phase steps between ±kpAm while PM frequency returns to fc on flat plateaus and concentrates into narrow pulses during the finite transitions.',
  },
  'rect-pulse': {
    title: 'Unipolar Rectangular Pulse (Finite Edges + Nonzero Pulse Area)',
    detail:
      'While the pulse is active, FM shifts to fc + kfAm and returns to fc when it ends—accumulating persistent phase ΔφFM during the pulse. PM produces a positive frequency transient on rise, flat fc on top, and negative transient on fall.',
  },
  'pulse-train': {
    title: 'Periodic Unipolar Pulse Train (DC Component → Continuous Phase Ramp)',
    detail:
      'Because this pulse train has positive DC mean, integrating m(t) adds a continuous staircase + upward phase ramp in FM φFM(t), while PM frequency pulses only at rising and falling edges.',
  },
  sawtooth: {
    title: 'Sawtooth Ramp with Finite Reset Time',
    detail:
      'FM frequency rises linearly along the ramp and drops during reset. PM maintains a steady positive frequency plateau during the upward ramp and spikes strongly negative across the rapid finite reset edge.',
  },
  'multi-tone': {
    title: 'Multi-Tone Composite Message (3 Cosine Harmonics)',
    detail:
      'Because angle modulation sits inside cos(ψ), FM and PM responses are nonlinear functions of the multi-tone sum—inspect both time waveforms, instantaneous deviations, and baseband spectrum below.',
  },
  audio: {
    title: 'Real/Synthesized Audio Signal (Time-Varying Envelope & Harmonics)',
    detail:
      'Real audio waveforms combine multiple changing frequencies and amplitudes: PM emphasizes higher-frequency audio details (dm/dt), while FM reflects instantaneous signal amplitude across the same observation window.',
  },
};

export function SynchronizedSevenPlotsLab({
  params,
  simData,
  cursorIdx,
  onCursorIdxChange,
  zoomPreset,
  onZoomPresetChange,
  isPlaying,
  onTogglePlay,
  onResetCursor,
  highlightQty,
  onClearHighlight,
}: SynchronizedSevenPlotsLabProps) {
  const { metrics } = simData;
  const durationMs = simData.durationSec * 1000;
  const cursorT = simData.timeAxisSec[cursorIdx] ?? 0;
  const cursorTimeMs = cursorT * 1000;

  const xRangeMs = useMemo<[number, number]>(() => {
    if (zoomPreset === 'full-window') return [0, durationMs];
    if (zoomPreset === 'message-periods') {
      const twoPeriodsMs = Math.min(durationMs, (2.5 / Math.max(20, params.messageFreqHz)) * 1000);
      return [0, Math.max(4, twoPeriodsMs)];
    }
    // 'carrier-cycles': center ~8 carrier cycles around cursor (or start if cursor near 0)
    const spanMs = Math.min(durationMs, (10 / Math.max(500, params.carrierHz)) * 1000);
    const half = spanMs * 0.5;
    const center = Math.max(half, Math.min(durationMs - half, cursorTimeMs));
    return [Math.max(0, center - half), Math.min(durationMs, center + half)];
  }, [zoomPreset, durationMs, params.messageFreqHz, params.carrierHz, cursorTimeMs]);

  // Baseband message spectrum for multi-tone / audio inspection
  const msgSpectrum = useMemo(() => {
    return computeStageSpectrum(simData.messageSamples, simData.sampleRateHz);
  }, [simData]);

  const highlightPhase = highlightQty === 'phase-dev' || highlightQty === 'max-phase';
  const highlightFreq = highlightQty === 'inst-freq' || highlightQty === 'freq-dev' || highlightQty === 'max-freq';
  const isEdgeWaveform =
    params.waveform === 'square' ||
    params.waveform === 'rect-pulse' ||
    params.waveform === 'pulse-train' ||
    params.waveform === 'sawtooth';

  const curM = simData.messageSamples[cursorIdx] ?? 0;
  const curPhiFm = simData.fmPhiRad[cursorIdx] ?? 0;
  const curPhiPm = simData.pmPhiRad[cursorIdx] ?? 0;
  const curFiFm = simData.fmInstFreqHz[cursorIdx] ?? params.carrierHz;
  const curFiPm = simData.pmInstFreqHz[cursorIdx] ?? params.carrierHz;
  const curSFm = simData.fmCarrier[cursorIdx] ?? 0;
  const curSPm = simData.pmCarrier[cursorIdx] ?? 0;

  return (
    <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            5 &amp; 6 · Synchronized 7-Plot Waveform &amp; Single-Tone / Multi-Shape Lab
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Active waveform: <strong className="text-[var(--text-primary)]">{WAVEFORM_GUIDE[params.waveform].title}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {highlightQty !== 'none' && (
            <button
              type="button"
              onClick={onClearHighlight}
              className="px-2.5 py-1 text-[11px] font-medium rounded border border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--bg-surface-muted)]"
            >
              Clear row highlight ({highlightQty})
            </button>
          )}

          {/* Synchronized Zoom Mode */}
          <div className="flex items-center gap-1 rounded-md bg-[var(--bg-surface-muted)] p-1 border border-[var(--border-hairline)]" role="group" aria-label="Time display zoom">
            {(
              [
                { id: 'carrier-cycles', label: 'Carrier cycles' },
                { id: 'message-periods', label: 'Message periods' },
                { id: 'full-window', label: 'Full window' },
              ] as const
            ).map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => onZoomPresetChange(z.id)}
                aria-pressed={zoomPreset === z.id}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  zoomPreset === z.id
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Single-Tone Derivation + Live Calculation Card OR Waveform Behavior Card */}
      {params.waveform === 'sinusoid' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-1.5 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">Single-Tone FM Equations</div>
            <div className="space-y-1 text-[var(--text-primary)]">
              <MathFormula tex={`s_{\\text{FM}}(t)=A_c\\cos[2\\pi f_c t + \\beta_f\\sin(2\\pi f_m t)]`} />
              <div className="pt-0.5"><MathFormula tex={`f_{i,\\text{FM}}(t)=f_c + k_f A_m\\cos(2\\pi f_m t),\\; \\Delta f_{\\text{FM}} = k_f A_m`} /></div>
              <div className="pt-0.5"><MathFormula tex={`\\phi_{\\text{FM}}(t)=\\beta_f\\sin(2\\pi f_m t),\\; \\Delta\\phi_{\\text{FM}} = \\beta_f = \\frac{\\Delta f_{\\text{FM}}}{f_m}`} /></div>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-1.5 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">Single-Tone PM Equations</div>
            <div className="space-y-1 text-[var(--text-primary)]">
              <MathFormula tex={`s_{\\text{PM}}(t)=A_c\\cos[2\\pi f_c t + \\beta_p\\cos(2\\pi f_m t)]`} />
              <div className="pt-0.5"><MathFormula tex={`f_{i,\\text{PM}}(t)=f_c - k_p A_m f_m\\sin(2\\pi f_m t),\\; \\Delta f_{\\text{PM}} = k_p A_m f_m`} /></div>
              <div className="pt-0.5"><MathFormula tex={`\\phi_{\\text{PM}}(t)=\\beta_p\\cos(2\\pi f_m t),\\; \\Delta\\phi_{\\text{PM}} = \\beta_p = k_p A_m`} /></div>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">Live Single-Tone Calculation Panel</div>
            <div className="space-y-1.5 font-mono tabular-nums text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Am, fm:</span>
                <span className="text-[var(--text-primary)] whitespace-nowrap">{params.messageAmpV.toFixed(2)} V · {params.messageFreqHz} Hz</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">kf, kp:</span>
                <span className="text-[var(--text-primary)] whitespace-nowrap">{params.kfHzPerV} Hz/V · {params.kpRadPerV.toFixed(2)} rad/V</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">βf = kfAm/fm:</span>
                <span className="text-sky-700 dark:text-sky-400 font-semibold whitespace-nowrap">{(metrics.fmBetaSingleTone ?? 0).toFixed(3)} rad</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">βp = kpAm:</span>
                <span className="text-[var(--accent-primary)] font-semibold whitespace-nowrap">{(metrics.pmBetaSingleTone ?? 0).toFixed(3)} rad</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Δf (FM / PM):</span>
                <span className="text-[var(--text-primary)] whitespace-nowrap">{metrics.fmPeakFreqDevHz.toFixed(0)} / {metrics.pmPeakFreqDevHz.toFixed(0)} Hz</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)]">Δφ (FM / PM):</span>
                <span className="text-[var(--text-primary)] whitespace-nowrap">{metrics.fmPeakPhaseDevRad.toFixed(2)} / {metrics.pmPeakPhaseDevRad.toFixed(2)} rad</span>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-1.5 text-xs text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-primary)]">{WAVEFORM_GUIDE[params.waveform].title}</span>
            {isEdgeWaveform && (
              <span className="font-mono text-[11px] text-[var(--accent-primary)] font-medium">
                Modeled finite rise/fall time: {simData.effectiveRiseFallMs.toFixed(2)} ms
              </span>
            )}
          </div>
          <p>{WAVEFORM_GUIDE[params.waveform].detail}</p>
          {isEdgeWaveform && (
            <p className="text-[11px] text-[var(--text-muted)]">
              Numerical derivative note: An ideal step discontinuity would produce a Dirac impulse (&infin;) in <span className="font-mono">dm/dt</span>; modeling a finite bandwidth transition ({simData.effectiveRiseFallMs.toFixed(2)} ms raised-cosine edge) keeps frequency deviation finite and realistic ({metrics.pmPeakFreqDevHz.toFixed(0)} Hz peak).
            </p>
          )}
        </div>
      )}

      {/* Shared Synchronized Time Cursor Bar */}
      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{isPlaying ? 'Pause cursor' : 'Animate cursor'}</span>
            </button>
            <button
              type="button"
              onClick={onResetCursor}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>t=0</span>
            </button>
            <span className="text-xs font-mono font-semibold text-[var(--text-primary)]">
              Cursor t* = {cursorTimeMs.toFixed(2)} ms
            </span>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums">
            <span>m={curM.toFixed(2)}V</span>
            <span className="text-sky-700 dark:text-sky-400">φFM={curPhiFm.toFixed(2)}r</span>
            <span className="text-[var(--accent-primary)]">φPM={curPhiPm.toFixed(2)}r</span>
            <span className="text-sky-700 dark:text-sky-400">fi,FM={curFiFm.toFixed(0)}Hz</span>
            <span className="text-[var(--accent-primary)]">fi,PM={curFiPm.toFixed(0)}Hz</span>
            <span>sFM={curSFm.toFixed(2)}V</span>
            <span>sPM={curSPm.toFixed(2)}V</span>
          </div>
        </div>

        <label className="block">
          <span className="sr-only">Shared time cursor position across all synchronized graphs</span>
          <input
            type="range"
            min={0}
            max={simData.sampleCount - 1}
            step={1}
            value={cursorIdx}
            onChange={(e) => onCursorIdxChange(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      </div>

      {/* ALL 7 SYNCHRONIZED GRAPHS */}
      <div className="space-y-4">
        {/* 1. Input m(t) */}
        <SyncedWaveformPlot
          title="1. Input Message Signal m(t)"
          timeAxisSec={simData.timeAxisSec}
          traces={[{ label: 'm(t)', role: 'message', samples: simData.messageSamples }]}
          xRangeMs={xRangeMs}
          yLabel="Amplitude (V)"
          yUnit="V"
          referenceHorizontalVal={0}
          cursorTimeMs={cursorTimeMs}
          height={180}
          testId="sync-plot-message"
        />

        {/* 2 & 3. FM vs PM Phase Deviation */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SyncedWaveformPlot
            title="2. FM Phase Deviation φFM(t) = 2πkf ∫m(τ)dτ"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'φFM(t) (rad)', role: 'modulated', samples: simData.fmPhiRad }]}
            xRangeMs={xRangeMs}
            yLabel="Phase Dev (rad)"
            yUnit="rad"
            referenceHorizontalVal={0}
            cursorTimeMs={cursorTimeMs}
            highlighted={highlightPhase}
            height={195}
            testId="sync-plot-fm-phi"
          />
          <SyncedWaveformPlot
            title="3. PM Phase Deviation φPM(t) = kp · m(t)"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'φPM(t) (rad)', role: 'carrier', samples: simData.pmPhiRad }]}
            xRangeMs={xRangeMs}
            yLabel="Phase Dev (rad)"
            yUnit="rad"
            referenceHorizontalVal={0}
            cursorTimeMs={cursorTimeMs}
            highlighted={highlightPhase}
            height={195}
            testId="sync-plot-pm-phi"
          />
        </div>

        {/* 4 & 5. FM vs PM Instantaneous Frequency */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SyncedWaveformPlot
            title="4. FM Instantaneous Frequency fi,FM(t) = fc + kf · m(t)"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'fi,FM(t) (Hz)', role: 'modulated', samples: simData.fmInstFreqHz }]}
            xRangeMs={xRangeMs}
            yLabel="Inst. Freq (Hz)"
            yUnit="Hz"
            referenceHorizontalVal={params.carrierHz}
            referenceHorizontalLabel={`fc = ${params.carrierHz} Hz`}
            shadeAroundReference
            cursorTimeMs={cursorTimeMs}
            highlighted={highlightFreq}
            height={200}
            testId="sync-plot-fm-fi"
          />
          <SyncedWaveformPlot
            title="5. PM Instantaneous Frequency fi,PM(t) = fc + (kp/2π) dm/dt"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'fi,PM(t) (Hz)', role: 'carrier', samples: simData.pmInstFreqHz }]}
            xRangeMs={xRangeMs}
            yLabel="Inst. Freq (Hz)"
            yUnit="Hz"
            referenceHorizontalVal={params.carrierHz}
            referenceHorizontalLabel={`fc = ${params.carrierHz} Hz`}
            shadeAroundReference
            cursorTimeMs={cursorTimeMs}
            highlighted={highlightFreq}
            height={200}
            testId="sync-plot-pm-fi"
          />
        </div>

        {/* 6 & 7. FM vs PM Modulated Carriers */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SyncedWaveformPlot
            title="6. FM Carrier sFM(t) = Ac cos[ψFM(t)]"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'sFM(t)', role: 'modulated', samples: simData.fmCarrier }]}
            envelopeUpper={simData.constEnvUpper}
            envelopeLower={simData.constEnvLower}
            xRangeMs={xRangeMs}
            yLabel="Amplitude (V)"
            yUnit="V"
            cursorTimeMs={cursorTimeMs}
            height={205}
            testId="sync-plot-fm-carrier"
          />
          <SyncedWaveformPlot
            title="7. PM Carrier sPM(t) = Ac cos[ψPM(t)]"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'sPM(t)', role: 'carrier', samples: simData.pmCarrier }]}
            envelopeUpper={simData.constEnvUpper}
            envelopeLower={simData.constEnvLower}
            xRangeMs={xRangeMs}
            yLabel="Amplitude (V)"
            yUnit="V"
            cursorTimeMs={cursorTimeMs}
            height={205}
            testId="sync-plot-pm-carrier"
          />
        </div>

        {/* Baseband spectrum for multi-tone / audio (and available as extra insight) */}
        {(params.waveform === 'multi-tone' || params.waveform === 'audio') && (
          <SpectrumPlot
            title="Baseband Message Spectrum |M(f)| (Computed from Actual Simulated Samples)"
            freqHz={msgSpectrum.freqHz}
            traces={[{ label: '|M(f)|', role: 'message', magValues: msgSpectrum.magV }]}
            minFreqHz={0}
            maxFreqHz={Math.max(1200, params.messageFreqHz * 4.5)}
            height={195}
          />
        )}
      </div>
    </section>
  );
}

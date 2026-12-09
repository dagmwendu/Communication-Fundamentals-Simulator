import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, Pause, Play, RotateCcw } from 'lucide-react';
import { MathFormula } from '../../MathBlock';
import { SyncedWaveformPlot } from './SyncedWaveformPlot';
import {
  evaluateFmPmEquivDemo,
  type AngleIntroParams,
  type AngleIntroResult,
  type FmPmDemoMode,
  type IntroWaveformKind,
} from '../../../engine/angleIntroLab';
import { useSimulatorStore } from '../../../store/useSimulatorStore';

export interface FmPmEquivalenceVisualizationsProps {
  params: AngleIntroParams;
  simData?: AngleIntroResult;
  cursorIdx?: number;
  onCursorIdxChange?: (idx: number) => void;
}

type EquivZoomMode = 'message' | 'carrier' | 'full';

interface DemoControlState {
  waveform: IntroWaveformKind;
  messageFreqHz: number;
  messageAmpV: number;
  dutyCycle: number;
  riseFallMs: number;
  zoomMode: EquivZoomMode;
  showOverlay: boolean;
  cursorIdx: number;
  isPlaying: boolean;
}

const DEMO_WAVEFORMS: Array<{ id: IntroWaveformKind; label: string; shortLabel: string }> = [
  { id: 'square', label: 'Square', shortLabel: 'Square' },
  { id: 'triangle', label: 'Triangle', shortLabel: 'Triangle' },
  { id: 'sinusoid', label: 'Sinusoid', shortLabel: 'Sine' },
  { id: 'pulse-train', label: 'Pulse train', shortLabel: 'Pulse' },
  { id: 'sawtooth', label: 'Sawtooth', shortLabel: 'Sawtooth' },
  { id: 'multi-tone', label: 'Multi-tone', shortLabel: 'Multi' },
  { id: 'audio', label: 'Audio', shortLabel: 'Audio' },
];

function createDefaultDemoState(mode: FmPmDemoMode): DemoControlState {
  if (mode === 'fm-from-pm') {
    return {
      waveform: 'square',
      messageFreqHz: 160,
      messageAmpV: 1.0,
      dutyCycle: 0.5,
      riseFallMs: 0.4,
      zoomMode: 'message',
      showOverlay: true,
      cursorIdx: 420,
      isPlaying: false,
    };
  }
  return {
    waveform: 'triangle',
    messageFreqHz: 160,
    messageAmpV: 1.0,
    dutyCycle: 0.35,
    riseFallMs: 0.4,
    zoomMode: 'message',
    showOverlay: true,
    cursorIdx: 420,
    isPlaying: false,
  };
}

interface SingleEquivDemoCardProps {
  mode: FmPmDemoMode;
  sharedParams: AngleIntroParams;
  resetCounter: number;
}

function SingleEquivDemoCard({ mode, sharedParams, resetCounter }: SingleEquivDemoCardProps) {
  const isFmFromPm = mode === 'fm-from-pm';
  const [state, setState] = useState<DemoControlState>(() => createDefaultDemoState(mode));

  const updateState = useCallback((patch: Partial<DemoControlState>) => {
    setState((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleReset = useCallback(() => {
    setState(createDefaultDemoState(mode));
  }, [mode]);

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter, handleReset]);

  const demoData = useMemo(
    () =>
      evaluateFmPmEquivDemo({
        mode,
        waveform: state.waveform,
        messageFreqHz: state.messageFreqHz,
        messageAmpV: state.messageAmpV,
        dutyCycle: state.dutyCycle,
        riseFallMs: state.riseFallMs,
        carrierHz: sharedParams.carrierHz,
        carrierAmpV: sharedParams.carrierAmpV,
        initialPhaseDeg: sharedParams.initialPhaseDeg,
        kfHzPerV: sharedParams.kfHzPerV,
        kpRadPerV: sharedParams.kpRadPerV,
        audioBandwidthHz: sharedParams.audioBandwidthHz,
        customAudioSamples: sharedParams.customAudioSamples,
        customAudioSampleRateHz: sharedParams.customAudioSampleRateHz,
      }),
    [mode, state, sharedParams],
  );

  // Local play/pause loop advancing shared time cursor across all 3 plots in this demo
  useEffect(() => {
    if (!state.isPlaying) return;
    const step = Math.max(12, Math.round(demoData.sampleCount / 220));
    const id = window.setInterval(() => {
      setState((prev) => ({
        ...prev,
        cursorIdx: (prev.cursorIdx + step) % demoData.sampleCount,
      }));
    }, 45);
    return () => window.clearInterval(id);
  }, [state.isPlaying, demoData.sampleCount]);

  // Scale transformed baseband samples cleanly for axis readability (V·ms for integral, V/ms for derivative)
  const transformedScaled = useMemo(() => {
    const out = new Float32Array(demoData.transformedSamples.length);
    if (isFmFromPm) {
      for (let i = 0; i < out.length; i++) out[i] = demoData.transformedSamples[i] * 1000;
    } else {
      for (let i = 0; i < out.length; i++) out[i] = demoData.transformedSamples[i] / 1000;
    }
    return out;
  }, [demoData.transformedSamples, isFmFromPm]);

  const safeCursorIdx = Math.min(state.cursorIdx, Math.max(0, demoData.sampleCount - 1));
  const cursorTimeMs = (demoData.timeAxisSec[safeCursorIdx] ?? 0) * 1000;
  const durationMs = demoData.durationSec * 1000;

  const xRangeMs = useMemo<[number, number]>(() => {
    if (state.zoomMode === 'full') {
      return [0, durationMs];
    }
    if (state.zoomMode === 'carrier') {
      const span = Math.min(durationMs, Math.max(1.2, (5 / Math.max(200, sharedParams.carrierHz)) * 1000));
      const start = Math.max(0, Math.min(durationMs - span, cursorTimeMs - span * 0.5));
      return [start, Math.min(durationMs, start + span)];
    }
    // Show ~2.2 message cycles so repeating triangle / square-derivative patterns are unmistakable
    const span = Math.min(durationMs, Math.max(6, (2.2 / Math.max(20, state.messageFreqHz)) * 1000));
    return [0, span];
  }, [state.zoomMode, state.messageFreqHz, durationMs, sharedParams.carrierHz, cursorTimeMs]);

  const curM = demoData.messageSamples[safeCursorIdx] ?? 0;
  const curTrans = transformedScaled[safeCursorIdx] ?? 0;
  const curPhi = demoData.equivPhiRad[safeCursorIdx] ?? 0;

  const kpEqRadPerVs = 2 * Math.PI * sharedParams.kfHzPerV;
  const kfEqHzPerV = sharedParams.kpRadPerV / (2 * Math.PI);

  const shapeMeta = DEMO_WAVEFORMS.find((w) => w.id === state.waveform) ?? DEMO_WAVEFORMS[0];
  const supportsDuty = state.waveform === 'square' || state.waveform === 'pulse-train';
  const usesFiniteEdge =
    state.waveform === 'square' || state.waveform === 'pulse-train' || state.waveform === 'sawtooth';

  const testPrefix = isFmFromPm ? 'eq1-fm-from-pm' : 'eq2-pm-from-fm';

  return (
    <div
      data-testid={`${testPrefix}-card`}
      className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2.5"
    >
      {/* Header + Playback Controls + RMS Equivalence Telemetry */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-[var(--text-primary)]">
            {isFmFromPm ? '1. FM from a PM Modulator' : '2. PM from an FM Modulator'}
          </span>
          <span
            data-testid={`${testPrefix}-err`}
            className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400"
            title="Normalized RMS difference between indirect RF output and direct reference RF waveform"
          >
            err {demoData.rfOverlapRmsErrPct.toFixed(3)}%
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => updateState({ isPlaying: !state.isPlaying })}
            aria-label={isFmFromPm ? 'Play or pause FM from PM cursor' : 'Play or pause PM from FM cursor'}
            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border transition-colors ${
              state.isPlaying
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:bg-[var(--bg-canvas)]'
            }`}
          >
            {state.isPlaying ? <Pause className="h-3 w-3" aria-hidden="true" /> : <Play className="h-3 w-3" aria-hidden="true" />}
            <span>{state.isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            aria-label={isFmFromPm ? 'Reset FM from PM demo' : 'Reset PM from FM demo'}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Live Signal Flow Strip */}
      <div className="flex flex-wrap items-center gap-1 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2 py-1.5 font-mono text-[10px] text-[var(--text-primary)]">
        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] whitespace-nowrap">
          {shapeMeta.shortLabel} m(t)
        </span>
        <ArrowRight className="h-3 w-3 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
        <span
          className={`px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] font-semibold whitespace-nowrap ${
            isFmFromPm
              ? 'border border-sky-600/40 text-sky-700 dark:text-sky-400'
              : 'border border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
          }`}
        >
          {isFmFromPm ? 'Integrator' : 'Differentiator'}
        </span>
        <ArrowRight className="h-3 w-3 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] whitespace-nowrap">
          {isFmFromPm ? '∫m(t)dt' : 'dm(t)/dt'}
        </span>
        <ArrowRight className="h-3 w-3 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
        <span
          className={`px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] font-semibold whitespace-nowrap ${
            isFmFromPm
              ? 'border border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
              : 'border border-sky-600/40 text-sky-700 dark:text-sky-400'
          }`}
        >
          {isFmFromPm ? 'PM Modulator' : 'FM Modulator'}
        </span>
        <ArrowRight className="h-3 w-3 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] font-semibold whitespace-nowrap">
          {isFmFromPm ? 'FM Signal' : 'PM Signal'}
        </span>
      </div>

      {/* Per-Demo Waveform Selector & Sliders */}
      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5 space-y-2">
        <div
          className="grid grid-cols-4 gap-1"
          role="group"
          aria-label={isFmFromPm ? 'FM from PM waveform selector' : 'PM from FM waveform selector'}
        >
          {DEMO_WAVEFORMS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                const nextDuty =
                  opt.id === 'square' ? 0.5 : opt.id === 'pulse-train' ? 0.35 : state.dutyCycle;
                updateState({ waveform: opt.id, dutyCycle: nextDuty });
              }}
              aria-pressed={state.waveform === opt.id}
              className={`px-1.5 py-1 text-[10px] font-medium rounded border transition-colors truncate ${
                state.waveform === opt.id
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          <label className="block space-y-0.5">
            <div className="flex justify-between text-[10px]">
              <span className="text-[var(--text-secondary)]">Amplitude Am</span>
              <span className="font-mono tabular-nums font-medium">{state.messageAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.6}
              step={0.05}
              value={state.messageAmpV}
              onChange={(e) => updateState({ messageAmpV: Number(e.target.value) })}
              aria-label={isFmFromPm ? 'FM from PM message amplitude' : 'PM from FM message amplitude'}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[10px]">
              <span className="text-[var(--text-secondary)]">Freq / rate fm</span>
              <span className="font-mono tabular-nums font-medium">{state.messageFreqHz} Hz</span>
            </div>
            <input
              type="range"
              min={60}
              max={420}
              step={10}
              value={state.messageFreqHz}
              onChange={(e) => updateState({ messageFreqHz: Number(e.target.value) })}
              aria-label={isFmFromPm ? 'FM from PM message frequency' : 'PM from FM message frequency'}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          {supportsDuty && (
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-[var(--text-secondary)]">Duty cycle</span>
                <span className="font-mono tabular-nums font-medium">{Math.round(state.dutyCycle * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={0.8}
                step={0.05}
                value={state.dutyCycle}
                onChange={(e) => updateState({ dutyCycle: Number(e.target.value) })}
                aria-label={isFmFromPm ? 'FM from PM pulse duty cycle' : 'PM from FM pulse duty cycle'}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          {usesFiniteEdge && (
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px]">
                <span className="text-[var(--text-secondary)]">Rise / fall tr</span>
                <span className="font-mono tabular-nums font-medium">{state.riseFallMs.toFixed(2)} ms</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1.5}
                step={0.05}
                value={state.riseFallMs}
                onChange={(e) => updateState({ riseFallMs: Number(e.target.value) })}
                aria-label={isFmFromPm ? 'FM from PM edge rise/fall time' : 'PM from FM edge rise/fall time'}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}
        </div>

        {/* Zoom + Overlay + Edge/DC Approximation Indicators */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border-hairline)]">
          <div
            className="flex items-center gap-0.5 rounded bg-[var(--bg-surface-muted)] p-0.5 border border-[var(--border-hairline)]"
            role="group"
            aria-label={isFmFromPm ? 'FM from PM time zoom' : 'PM from FM time zoom'}
          >
            {(
              [
                { id: 'message', label: 'Msg' },
                { id: 'carrier', label: 'Carrier' },
                { id: 'full', label: 'Full' },
              ] as const
            ).map((z) => (
              <button
                key={z.id}
                type="button"
                onClick={() => updateState({ zoomMode: z.id })}
                aria-pressed={state.zoomMode === z.id}
                className={`px-1.5 py-0.5 text-[10px] font-medium rounded transition-colors ${
                  state.zoomMode === z.id
                    ? 'bg-[var(--accent-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[var(--text-primary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={state.showOverlay}
              onChange={(e) => updateState({ showOverlay: e.target.checked })}
              aria-label={isFmFromPm ? 'Overlay direct FM reference' : 'Overlay direct PM reference'}
              className="accent-[var(--accent-primary)]"
            />
            <span>{isFmFromPm ? 'Overlay Direct FM' : 'Overlay Direct PM'}</span>
          </label>
        </div>

        {(usesFiniteEdge || (isFmFromPm && demoData.hasDcDrift)) && (
          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
            {usesFiniteEdge && (
              <span className="text-[var(--text-secondary)]">
                Finite edge approx (tr = {demoData.effectiveRiseFallMs.toFixed(2)} ms, avoids ∞ impulse)
              </span>
            )}
            {isFmFromPm && demoData.hasDcDrift && (
              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                Nonzero mean ({demoData.messageDcV.toFixed(2)} V) → integral drifts
              </span>
            )}
          </div>
        )}
      </div>

      {/* Equation & Consistent Sensitivity Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-primary)] bg-[var(--bg-surface)] rounded px-2.5 py-1.5 border border-[var(--border-hairline)]">
        {isFmFromPm ? (
          <>
            <MathFormula tex={`\\phi(t)=k_p\\!\\int_{t_0}^{t} m(\\tau)\\,d\\tau`} />
            <span className="font-mono text-[10px] text-[var(--text-secondary)]">
              kp = 2πkf = {kpEqRadPerVs.toFixed(0)} rad/(V·s)
            </span>
          </>
        ) : (
          <>
            <MathFormula tex={`u(t)=\\frac{dm(t)}{dt},\\; k_f=\\frac{k_p}{2\\pi}`} />
            <span className="font-mono text-[10px] text-[var(--text-secondary)]">
              kf={kfEqHzPerV.toFixed(3)} cyc/V, φ0={demoData.initialPhaseOffsetRad.toFixed(2)}r
            </span>
          </>
        )}
      </div>

      {/* Synchronized Time Cursor Scrubber */}
      <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
          <span className="font-semibold text-[var(--text-primary)]">
            t* = {cursorTimeMs.toFixed(2)} ms
          </span>
          <div className="flex flex-wrap gap-x-2.5 text-[var(--text-secondary)]">
            <span>m={curM.toFixed(2)} V</span>
            <span className={isFmFromPm ? 'text-sky-700 dark:text-sky-400' : 'text-[var(--accent-primary)]'}>
              {isFmFromPm ? `∫m=${curTrans.toFixed(2)} V·ms` : `dm/dt=${curTrans.toFixed(2)} V/ms`}
            </span>
            <span>φ={curPhi.toFixed(2)} r</span>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, demoData.sampleCount - 1)}
          step={1}
          value={safeCursorIdx}
          onChange={(e) => updateState({ isPlaying: false, cursorIdx: Number(e.target.value) })}
          aria-label={isFmFromPm ? 'Shared cursor for FM from PM plots' : 'Shared cursor for PM from FM plots'}
          className="w-full accent-[var(--accent-primary)]"
        />
      </div>

      {/* Three Synchronized Plots */}
      <div className="space-y-2.5">
        <SyncedWaveformPlot
          title="1. Input Message m(t)"
          timeAxisSec={demoData.timeAxisSec}
          traces={[{ label: 'm(t)', role: 'message', samples: demoData.messageSamples }]}
          xRangeMs={xRangeMs}
          yLabel="Amp (V)"
          yUnit="V"
          cursorTimeMs={cursorTimeMs}
          height={120}
          testId={`${testPrefix}-msg`}
        />
        <SyncedWaveformPlot
          title={isFmFromPm ? '2. ∫m(t)dt (Baseband)' : '2. dm(t)/dt (Baseband)'}
          timeAxisSec={demoData.timeAxisSec}
          traces={[
            {
              label: isFmFromPm ? '∫m(t)dt' : 'dm/dt',
              role: isFmFromPm ? 'theory' : 'recovered',
              samples: transformedScaled,
            },
          ]}
          xRangeMs={xRangeMs}
          yLabel={isFmFromPm ? 'V·ms' : 'V/ms'}
          yUnit={isFmFromPm ? 'V·ms' : 'V/ms'}
          cursorTimeMs={cursorTimeMs}
          height={125}
          testId={isFmFromPm ? `${testPrefix}-int` : `${testPrefix}-deriv`}
        />
        <SyncedWaveformPlot
          title={isFmFromPm ? '3. PM(∫m) RF Output' : '3. FM(dm/dt) RF Output'}
          timeAxisSec={demoData.timeAxisSec}
          traces={
            state.showOverlay
              ? [
                  {
                    label: isFmFromPm ? 'PM(∫m) RF' : 'FM(dm/dt) RF',
                    role: isFmFromPm ? 'carrier' : 'modulated',
                    samples: demoData.equivCarrier,
                  },
                  {
                    label: isFmFromPm ? 'Direct FM Ref' : 'Direct PM Ref',
                    role: isFmFromPm ? 'modulated' : 'carrier',
                    samples: demoData.directCarrier,
                    dashed: true,
                  },
                ]
              : [
                  {
                    label: isFmFromPm ? 'PM(∫m) RF' : 'FM(dm/dt) RF',
                    role: isFmFromPm ? 'carrier' : 'modulated',
                    samples: demoData.equivCarrier,
                  },
                ]
          }
          xRangeMs={xRangeMs}
          yRange={[-sharedParams.carrierAmpV * 1.25, sharedParams.carrierAmpV * 1.25]}
          yLabel="RF (V)"
          yUnit="V"
          cursorTimeMs={cursorTimeMs}
          height={140}
          testId={`${testPrefix}-rf`}
        />
      </div>

      {/* Compact Explanation */}
      <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
        {isFmFromPm ? (
          <>
            <strong className="text-[var(--text-primary)]">FM from PM:</strong> Integrating the message
            before PM makes its phase follow the integral, producing FM.
          </>
        ) : (
          <>
            <strong className="text-[var(--text-primary)]">PM from FM:</strong> Differentiating the
            message before FM makes its accumulated phase follow the original message, producing PM.
          </>
        )}
      </p>
    </div>
  );
}

export function FmPmEquivalenceVisualizations({ params }: FmPmEquivalenceVisualizationsProps) {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  return (
    <div className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          FM from PM &amp; PM from FM
        </h3>
        <span className="text-[11px] text-[var(--text-muted)]">
          Shared carrier: fc = {params.carrierHz} Hz, Ac = {params.carrierAmpV.toFixed(2)} V, θ0 = {params.initialPhaseDeg}°
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SingleEquivDemoCard mode="fm-from-pm" sharedParams={params} resetCounter={resetCounter} />
        <SingleEquivDemoCard mode="pm-from-fm" sharedParams={params} resetCounter={resetCounter} />
      </div>
    </div>
  );
}

import { Camera, Pause, Play, RotateCcw } from 'lucide-react';
import { MathFormula } from '../../MathBlock';
import { AnglePhasorCanvas } from './AnglePhasorCanvas';
import { SyncedWaveformPlot } from './SyncedWaveformPlot';
import type {
  AngleIntroParams,
  AngleIntroResult,
} from '../../../engine/angleIntroLab';

export type SweepTarget = 'kf' | 'kp' | 'am' | 'fm';

export interface ParameterSnapshot {
  label: string;
  params: AngleIntroParams;
  fmPeakFreqDevHz: number;
  pmPeakFreqDevHz: number;
  fmPeakPhaseDevRad: number;
  pmPeakPhaseDevRad: number;
  fmBetaSingleTone: number | null;
  pmBetaSingleTone: number | null;
  fmBwHz: number;
  pmBwHz: number;
}

export interface ConstantEnvelopeAndSweepSectionProps {
  params: AngleIntroParams;
  simData: AngleIntroResult;
  cursorIdx: number;
  isPlaying: boolean;
  speedMultiplier: number;
  onTogglePlay: () => void;
  onResetCursor: () => void;
  onUpdateParams: (patch: Partial<AngleIntroParams>) => void;
  sweepTarget: SweepTarget;
  onSweepTargetChange: (t: SweepTarget) => void;
  isSweeping: boolean;
  onToggleSweep: () => void;
  snapshot: ParameterSnapshot | null;
  onCaptureSnapshot: () => void;
  onClearSnapshot: () => void;
}

export function ConstantEnvelopeAndSweepSection({
  params,
  simData,
  cursorIdx,
  isPlaying,
  speedMultiplier,
  onTogglePlay,
  onResetCursor,
  onUpdateParams,
  sweepTarget,
  onSweepTargetChange,
  isSweeping,
  onToggleSweep,
  snapshot,
  onCaptureSnapshot,
  onClearSnapshot,
}: ConstantEnvelopeAndSweepSectionProps) {
  const cursorT = simData.timeAxisSec[cursorIdx] ?? 0;
  const cursorTimeMs = cursorT * 1000;
  const refAngleRad = simData.unmodPsiRad[cursorIdx] ?? 0;
  const visualRefAngleRad =
    2 * Math.PI * 2.5 * (cursorT / Math.max(1e-6, simData.durationSec)) +
    (params.initialPhaseDeg * Math.PI) / 180;
  const amRadiusV = Math.abs(simData.amEnvUpper[cursorIdx] ?? params.carrierAmpV);

  const viewSpanMs = Math.min(
    simData.durationSec * 1000,
    Math.max(8, (2.2 / Math.max(40, params.messageFreqHz)) * 1000),
  );
  const envRangeMs: [number, number] = [0, viewSpanMs];

  return (
    <div className="space-y-5">
      {/* SECTION 8: Constant Envelope — What Changes in FM and PM? */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              8 · Constant Envelope — What Changes in FM and PM?
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Compare non-overmodulated conventional AM against FM and PM driven by the exact same message <span className="font-mono">m(t)</span> and carrier <span className="font-mono">(fc, Ac)</span>.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <span className="text-[var(--text-secondary)]">AM depth μ:</span>
            <input
              type="range"
              min={0.15}
              max={0.9}
              step={0.05}
              value={params.amDepthMu}
              onChange={(e) => onUpdateParams({ amDepthMu: Number(e.target.value) })}
              className="w-24 accent-[var(--accent-primary)]"
              aria-label="AM modulation index mu"
            />
            <span className="font-mono tabular-nums font-medium">{params.amDepthMu.toFixed(2)}</span>
          </label>
        </div>

        {/* Synchronized AM, FM, PM Waveforms with Envelope Guides */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <SyncedWaveformPlot
            title="AM: Envelope Tracks m(t)"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'sAM(t)', role: 'message', samples: simData.amCarrier }]}
            envelopeUpper={simData.amEnvUpper}
            envelopeLower={simData.amEnvLower}
            xRangeMs={envRangeMs}
            yRange={[-params.carrierAmpV * 2.05, params.carrierAmpV * 2.05]}
            yLabel="Amplitude (V)"
            yUnit="V"
            cursorTimeMs={cursorTimeMs}
            height={195}
            testId="const-env-am-plot"
          />
          <SyncedWaveformPlot
            title={`FM: Constant ±${params.carrierAmpV.toFixed(2)} V`}
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'sFM(t)', role: 'modulated', samples: simData.fmCarrier }]}
            envelopeUpper={simData.constEnvUpper}
            envelopeLower={simData.constEnvLower}
            xRangeMs={envRangeMs}
            yRange={[-params.carrierAmpV * 2.05, params.carrierAmpV * 2.05]}
            yLabel="Amplitude (V)"
            yUnit="V"
            cursorTimeMs={cursorTimeMs}
            height={195}
            testId="const-env-fm-plot"
          />
          <SyncedWaveformPlot
            title={`PM: Constant ±${params.carrierAmpV.toFixed(2)} V`}
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'sPM(t)', role: 'carrier', samples: simData.pmCarrier }]}
            envelopeUpper={simData.constEnvUpper}
            envelopeLower={simData.constEnvLower}
            xRangeMs={envRangeMs}
            yRange={[-params.carrierAmpV * 2.05, params.carrierAmpV * 2.05]}
            yLabel="Amplitude (V)"
            yUnit="V"
            cursorTimeMs={cursorTimeMs}
            height={195}
            testId="const-env-pm-plot"
          />
        </div>

        {/* 3-Mode Synchronized Animated Rotating Phasors */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <AnglePhasorCanvas
            title="AM Phasor: Changing Radius"
            mode="am"
            carrierAmpV={params.carrierAmpV}
            amRadiusV={amRadiusV}
            refAngleRad={refAngleRad}
            visualRefAngleRad={visualRefAngleRad}
            phiRad={0}
            instFreqHz={params.carrierHz}
            carrierHz={params.carrierHz}
            cursorTimeMs={cursorTimeMs}
            isPlaying={isPlaying}
            speedMultiplier={speedMultiplier}
            onTogglePlay={onTogglePlay}
            onResetCursor={onResetCursor}
            compact
          />
          <AnglePhasorCanvas
            title="FM Phasor: Changing Angular Velocity"
            mode="fm"
            carrierAmpV={params.carrierAmpV}
            refAngleRad={refAngleRad}
            visualRefAngleRad={visualRefAngleRad}
            phiRad={simData.fmPhiRad[cursorIdx] ?? 0}
            instFreqHz={simData.fmInstFreqHz[cursorIdx] ?? params.carrierHz}
            carrierHz={params.carrierHz}
            cursorTimeMs={cursorTimeMs}
            isPlaying={isPlaying}
            speedMultiplier={speedMultiplier}
            onTogglePlay={onTogglePlay}
            onResetCursor={onResetCursor}
            compact
          />
          <AnglePhasorCanvas
            title="PM Phasor: Changing Angular Displacement"
            mode="pm"
            carrierAmpV={params.carrierAmpV}
            refAngleRad={refAngleRad}
            visualRefAngleRad={visualRefAngleRad}
            phiRad={simData.pmPhiRad[cursorIdx] ?? 0}
            instFreqHz={simData.pmInstFreqHz[cursorIdx] ?? params.carrierHz}
            carrierHz={params.carrierHz}
            cursorTimeMs={cursorTimeMs}
            isPlaying={isPlaying}
            speedMultiplier={speedMultiplier}
            onTogglePlay={onTogglePlay}
            onResetCursor={onResetCursor}
            compact
          />
        </div>

        {/* AM vs FM/PM Constant-Envelope Comparison Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-semibold">Property</th>
                <th className="py-2 px-3 font-semibold">AM (sAM(t))</th>
                <th className="py-2 pl-3 font-semibold">FM / PM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)]">
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">Ideal carrier amplitude</td>
                <td className="py-1.5 px-3">Varies with message ({simData.metrics.amMinEnvelopeV.toFixed(2)}–{simData.metrics.amPeakEnvelopeV.toFixed(2)} V)</td>
                <td className="py-1.5 pl-3 text-emerald-700 dark:text-emerald-400 font-medium">Constant at Ac = {params.carrierAmpV.toFixed(2)} V</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">Envelope</td>
                <td className="py-1.5 px-3">Carries message information (visual envelope guide above)</td>
                <td className="py-1.5 pl-3">Constant (ripple {Math.max(simData.metrics.fmEnvelopeRipplePct, simData.metrics.pmEnvelopeRipplePct).toFixed(2)}%)</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">Instantaneous frequency</td>
                <td className="py-1.5 px-3">Normally remains fixed at fc = {params.carrierHz} Hz</td>
                <td className="py-1.5 pl-3">Varies with modulation (zero crossings shift)</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">Phase deviation</td>
                <td className="py-1.5 px-3">Zero in conventional non-overmodulated AM</td>
                <td className="py-1.5 pl-3">Varies continuously with m(t) or ∫m(τ)dτ</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">Information representation</td>
                <td className="py-1.5 px-3">Envelope amplitude</td>
                <td className="py-1.5 pl-3">Angle / instantaneous frequency / phase</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 9: Increase the Modulation — What Changes? (Separate Independent Sliders + Play Sweep + Before/After) */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-2.5">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              9 · Increase the Modulation — What Changes?
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Each parameter is controlled independently—FM and PM obey distinct mathematical sensitivity laws.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-1">
              <span className="text-[11px] text-[var(--text-muted)] px-1.5">Sweep:</span>
              {(['kf', 'kp', 'am', 'fm'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onSweepTargetChange(t)}
                  aria-pressed={sweepTarget === t}
                  className={`px-2 py-0.5 text-[11px] font-mono rounded ${
                    sweepTarget === t
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {t === 'am' ? 'Am' : t}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleSweep}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                isSweeping
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              }`}
            >
              {isSweeping ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
              <span>{isSweeping ? 'Pause Sweep' : 'Play Sweep'}</span>
            </button>
            <button
              type="button"
              onClick={onCaptureSnapshot}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Before Snapshot</span>
            </button>
          </div>
        </div>

        {/* 6 Independent Parameter Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">FM sensitivity kf</span>
              <span className="font-mono tabular-nums text-sky-700 dark:text-sky-400 font-semibold">{params.kfHzPerV} Hz/V</span>
            </div>
            <input
              type="range"
              min={0}
              max={1500}
              step={40}
              value={params.kfHzPerV}
              onChange={(e) => onUpdateParams({ kfHzPerV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">
              Increases ΔfFM = kfAm &amp; βf without changing PM.
            </div>
          </label>

          <label className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">PM sensitivity kp</span>
              <span className="font-mono tabular-nums text-[var(--accent-primary)] font-semibold">{params.kpRadPerV.toFixed(1)} rad/V</span>
            </div>
            <input
              type="range"
              min={0}
              max={5.0}
              step={0.2}
              value={params.kpRadPerV}
              onChange={(e) => onUpdateParams({ kpRadPerV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">
              Increases ΔφPM = kpAm &amp; ΔfPM without changing FM.
            </div>
          </label>

          <label className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">Message amplitude Am</span>
              <span className="font-mono tabular-nums font-semibold">{params.messageAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.6}
              step={0.05}
              value={params.messageAmpV}
              onChange={(e) => onUpdateParams({ messageAmpV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">
              Scales deviations &amp; indices in BOTH FM and PM.
            </div>
          </label>

          <label className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">Message frequency fm</span>
              <span className="font-mono tabular-nums font-semibold">{params.messageFreqHz} Hz</span>
            </div>
            <input
              type="range"
              min={60}
              max={420}
              step={10}
              value={params.messageFreqHz}
              onChange={(e) => onUpdateParams({ messageFreqHz: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">
              Key difference! FM holds Δf constant; PM scales Δf linearly with fm.
            </div>
          </label>

          <label className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-semibold">{params.carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={2500}
              max={7000}
              step={250}
              value={params.carrierHz}
              onChange={(e) => onUpdateParams({ carrierHz: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">
              Shifts carrier center without altering Δf or Δφ.
            </div>
          </label>

          <label className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-semibold">{params.carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={params.carrierAmpV}
              onChange={(e) => onUpdateParams({ carrierAmpV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">
              Sets constant envelope radius ±Ac without altering phase/frequency.
            </div>
          </label>
        </div>

        {/* Dynamic fm Divergence Insight Card */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-1">
            <div className="font-semibold text-sky-700 dark:text-sky-400">
              FM Response as fm Changes (Fixed Am = {params.messageAmpV.toFixed(2)} V, kf = {params.kfHzPerV} Hz/V)
            </div>
            <div className="text-[var(--text-primary)]">
              <MathFormula tex={`\\Delta f_{\\text{FM}} = k_f A_m = ${simData.metrics.fmPeakFreqDevHz.toFixed(0)}\\text{ Hz (Constant)},\\quad \\beta_f = \\frac{\\Delta f_{\\text{FM}}}{f_m} ${simData.metrics.fmBetaSingleTone !== null ? `= ${simData.metrics.fmBetaSingleTone.toFixed(2)}\\;(\\propto 1/f_m)` : '\\text{ (single-tone)}'}`} />
            </div>
            <p className="text-[var(--text-secondary)]">
              Raising message frequency <span className="font-mono">fm</span> leaves FM peak frequency deviation <span className="font-mono">ΔfFM</span> untouched, so the carrier spends less time per half-cycle and phase swing <span className="font-mono">βf</span> shrinks.
            </p>
          </div>

          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-1">
            <div className="font-semibold text-[var(--accent-primary)]">
              PM Response as fm Changes (Fixed Am = {params.messageAmpV.toFixed(2)} V, kp = {params.kpRadPerV.toFixed(2)} rad/V)
            </div>
            <div className="text-[var(--text-primary)]">
              <MathFormula tex={`\\Delta\\phi_{\\text{PM}} = k_p A_m = ${simData.metrics.pmPeakPhaseDevRad.toFixed(2)}\\text{ rad (Constant)},\\quad \\Delta f_{\\text{PM}} ${simData.metrics.isSingleTone ? '= k_p A_m f_m' : '\\propto \\max|dm/dt|'} = ${simData.metrics.pmPeakFreqDevHz.toFixed(0)}\\text{ Hz}`} />
            </div>
            <p className="text-[var(--text-secondary)]">
              Raising message frequency <span className="font-mono">fm</span> keeps PM phase deviation <span className="font-mono">βp</span> constant, so faster oscillation steepens <span className="font-mono">dm/dt</span> and boosts <span className="font-mono">ΔfPM</span> linearly!
            </p>
          </div>
        </div>

        {/* Before / After Snapshot Comparison */}
        {snapshot && (
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--accent-primary)] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Before vs After Comparison ({snapshot.label})
              </span>
              <button
                type="button"
                onClick={onClearSnapshot}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Clear snapshot</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
              <div>
                <div className="font-sans text-[10px] text-[var(--text-muted)]">FM Δf (Hz)</div>
                <div>{snapshot.fmPeakFreqDevHz.toFixed(0)} &rarr; <strong>{simData.metrics.fmPeakFreqDevHz.toFixed(0)}</strong></div>
              </div>
              <div>
                <div className="font-sans text-[10px] text-[var(--text-muted)]">PM Δf (Hz)</div>
                <div>{snapshot.pmPeakFreqDevHz.toFixed(0)} &rarr; <strong>{simData.metrics.pmPeakFreqDevHz.toFixed(0)}</strong></div>
              </div>
              <div>
                <div className="font-sans text-[10px] text-[var(--text-muted)]">FM Peak φ (rad)</div>
                <div>{snapshot.fmPeakPhaseDevRad.toFixed(2)} &rarr; <strong>{simData.metrics.fmPeakPhaseDevRad.toFixed(2)}</strong></div>
              </div>
              <div>
                <div className="font-sans text-[10px] text-[var(--text-muted)]">PM Peak φ (rad)</div>
                <div>{snapshot.pmPeakPhaseDevRad.toFixed(2)} &rarr; <strong>{simData.metrics.pmPeakPhaseDevRad.toFixed(2)}</strong></div>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { SyncedWaveformPlot } from './SyncedWaveformPlot';
import { AnglePhasorCanvas } from './AnglePhasorCanvas';
import type { AngleIntroParams, AngleIntroResult } from '../../../engine/angleIntroLab';

export interface DeviationMeaningSectionProps {
  params: AngleIntroParams;
  simData: AngleIntroResult;
  cursorIdx: number;
  isPlaying: boolean;
  speedMultiplier: number;
  onTogglePlay: () => void;
  onResetCursor: () => void;
}

export function DeviationMeaningSection({
  params,
  simData,
  cursorIdx,
  isPlaying,
  speedMultiplier,
  onTogglePlay,
  onResetCursor,
}: DeviationMeaningSectionProps) {
  const [inspectMode, setInspectMode] = useState<'fm' | 'pm'>('pm');

  const cursorT = simData.timeAxisSec[cursorIdx] ?? 0;
  const cursorTimeMs = cursorT * 1000;
  const durationMs = simData.durationSec * 1000;

  // Magnified ~6 carrier cycles around cursor for peak displacement, cycle crowding/spacing, and zero crossings
  const cycleSpanMs = Math.min(durationMs, (6.5 / Math.max(800, params.carrierHz)) * 1000);
  const magWindowMs = useMemo<[number, number]>(() => {
    const half = cycleSpanMs * 0.5;
    const center = Math.max(half, Math.min(durationMs - half, cursorTimeMs));
    return [Math.max(0, center - half), Math.min(durationMs, center + half)];
  }, [cycleSpanMs, durationMs, cursorTimeMs]);

  const activeCarrier = inspectMode === 'fm' ? simData.fmCarrier : simData.pmCarrier;
  const activePhi = inspectMode === 'fm' ? simData.fmPhiRad : simData.pmPhiRad;
  const activeInstFreq = inspectMode === 'fm' ? simData.fmInstFreqHz : simData.pmInstFreqHz;
  const activeZeroCrossings =
    inspectMode === 'fm' ? simData.fmZeroCrossingsSec : simData.pmZeroCrossingsSec;

  // Find a positive reference carrier peak inside magWindowMs and corresponding modulated carrier peak
  const peakGuide = useMemo(() => {
    const dt = simData.dtSec;
    const iStart = Math.max(2, Math.floor((magWindowMs[0] / 1000) / dt));
    const iEnd = Math.min(simData.sampleCount - 3, Math.floor((magWindowMs[1] / 1000) / dt));
    const mid = Math.floor((iStart + iEnd) * 0.5);

    let bestRefIdx = -1;
    let bestDist = Infinity;
    for (let i = iStart; i <= iEnd; i++) {
      if (
        simData.unmodulatedCarrier[i] >= simData.unmodulatedCarrier[i - 1] &&
        simData.unmodulatedCarrier[i] >= simData.unmodulatedCarrier[i + 1] &&
        simData.unmodulatedCarrier[i] > params.carrierAmpV * 0.8
      ) {
        const d = Math.abs(i - mid);
        if (d < bestDist) {
          bestDist = d;
          bestRefIdx = i;
        }
      }
    }
    if (bestRefIdx < 0) return null;

    let bestModIdx = -1;
    let bestModDist = Infinity;
    const halfCycleSamples = Math.max(2, Math.round((0.5 / Math.max(500, params.carrierHz)) / dt));
    const sLo = Math.max(2, bestRefIdx - halfCycleSamples);
    const sHi = Math.min(simData.sampleCount - 3, bestRefIdx + halfCycleSamples);
    for (let i = sLo; i <= sHi; i++) {
      if (
        activeCarrier[i] >= activeCarrier[i - 1] &&
        activeCarrier[i] >= activeCarrier[i + 1] &&
        activeCarrier[i] > params.carrierAmpV * 0.8
      ) {
        const d = Math.abs(i - bestRefIdx);
        if (d < bestModDist) {
          bestModDist = d;
          bestModIdx = i;
        }
      }
    }
    if (bestModIdx < 0) return null;
    const tRef = simData.timeAxisSec[bestRefIdx];
    const tMod = simData.timeAxisSec[bestModIdx];
    const dtMs = (tMod - tRef) * 1000;
    const phiEquiv = activePhi[bestRefIdx] ?? 0;
    return {
      tRefSec: tRef,
      tModSec: tMod,
      yPeak: params.carrierAmpV,
      dtMs,
      phiEquiv,
      label: `Δt=${dtMs >= 0 ? '+' : ''}${dtMs.toFixed(3)}ms (φ≈${phiEquiv.toFixed(2)}rad)`,
    };
  }, [simData, activeCarrier, activePhi, magWindowMs, params.carrierAmpV, params.carrierHz]);

  // Zero-crossing row signals (plot reference vs modulated as clean markers on a baseline plot)
  const zeroTrackDummy = useMemo(() => {
    const arr = new Float32Array(simData.sampleCount);
    return arr;
  }, [simData.sampleCount]);

  const maxPosDev =
    inspectMode === 'fm' ? simData.metrics.fmMaxPosFreqDevHz : simData.metrics.pmMaxPosFreqDevHz;
  const maxNegDev =
    inspectMode === 'fm' ? simData.metrics.fmMaxNegFreqDevHz : simData.metrics.pmMaxNegFreqDevHz;
  const curInstFreq = activeInstFreq[cursorIdx] ?? params.carrierHz;
  const curPhi = activePhi[cursorIdx] ?? 0;

  return (
    <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
        <div>
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            7 · What Does Deviation Actually Mean?
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Inspect physical peak timing displacement, positive/negative frequency swings around <span className="font-mono">fc</span>, cycle crowding/stretching, and zero-crossing shifts.
          </p>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Deviation view target">
          <button
            type="button"
            onClick={() => setInspectMode('pm')}
            aria-pressed={inspectMode === 'pm'}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              inspectMode === 'pm'
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
            }`}
          >
            Inspect PM Deviation
          </button>
          <button
            type="button"
            onClick={() => setInspectMode('fm')}
            aria-pressed={inspectMode === 'fm'}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              inspectMode === 'fm'
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
            }`}
          >
            Inspect FM Deviation
          </button>
        </div>
      </div>

      {/* A. Phase Deviation: Peak Displacement + Phasor Angle Difference */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-2">
          <SyncedWaveformPlot
            title={`A. Phase Deviation (${inspectMode.toUpperCase()}): Modulated vs Unmodulated Reference Peaks`}
            timeAxisSec={simData.timeAxisSec}
            traces={[
              {
                label: 'Unmodulated c(t)',
                role: 'noise',
                samples: simData.unmodulatedCarrier,
                dashed: true,
              },
              {
                label: `${inspectMode.toUpperCase()} Carrier`,
                role: inspectMode === 'fm' ? 'modulated' : 'carrier',
                samples: activeCarrier,
              },
            ]}
            xRangeMs={magWindowMs}
            yRange={[-params.carrierAmpV * 1.48, params.carrierAmpV * 1.48]}
            yLabel="Amplitude (V)"
            yUnit="V"
            cursorTimeMs={cursorTimeMs}
            peakDisplacementGuide={peakGuide}
            height={230}
            testId="deviation-phase-peaks-plot"
          />
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-xs text-[var(--text-secondary)] flex flex-wrap justify-between gap-2">
            <span>
              {inspectMode === 'pm'
                ? 'In PM, peak displacement follows m(t) directly (positive φ pulls peaks earlier; negative φ pushes peaks later).'
                : 'In FM, phase displacement accumulates through the area integral φFM(t) = 2πkf ∫m(τ)dτ.'}
            </span>
            {peakGuide && (
              <span className="font-mono text-[var(--text-primary)] font-medium">
                Peak shift: Δt = {peakGuide.dtMs >= 0 ? '+' : ''}{peakGuide.dtMs.toFixed(3)} ms · φ = {peakGuide.phiEquiv.toFixed(2)} rad ({((peakGuide.phiEquiv * 180) / Math.PI).toFixed(0)}°)
              </span>
            )}
          </div>
        </div>

        <div className="lg:col-span-4">
          <AnglePhasorCanvas
            title={`Phase Angle Difference φ(t*)`}
            mode={inspectMode}
            carrierAmpV={params.carrierAmpV}
            refAngleRad={simData.unmodPsiRad[cursorIdx] ?? 0}
            visualRefAngleRad={
              2 * Math.PI * 2.5 * (cursorT / Math.max(1e-6, simData.durationSec)) +
              (params.initialPhaseDeg * Math.PI) / 180
            }
            phiRad={curPhi}
            instFreqHz={curInstFreq}
            carrierHz={params.carrierHz}
            cursorTimeMs={cursorTimeMs}
            isPlaying={isPlaying}
            speedMultiplier={speedMultiplier}
            onTogglePlay={onTogglePlay}
            onResetCursor={onResetCursor}
            compact
          />
        </div>
      </div>

      {/* B. Frequency Deviation Shaded Above/Below fc */}
      <div className="space-y-2">
        <SyncedWaveformPlot
          title={`B. Frequency Deviation (${inspectMode.toUpperCase()}): fi(t) Above & Below Nominal fc = ${params.carrierHz} Hz`}
          timeAxisSec={simData.timeAxisSec}
          traces={[
            {
              label: `fi,${inspectMode.toUpperCase()}(t)`,
              role: inspectMode === 'fm' ? 'modulated' : 'carrier',
              samples: activeInstFreq,
            },
          ]}
          referenceHorizontalVal={params.carrierHz}
          referenceHorizontalLabel={`Nominal fc = ${params.carrierHz} Hz`}
          shadeAroundReference
          yLabel="Inst. Frequency (Hz)"
          yUnit="Hz"
          cursorTimeMs={cursorTimeMs}
          height={210}
          testId="deviation-freq-shading-plot"
        />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 flex justify-between">
            <span className="font-sans text-[var(--text-secondary)]">Max +Δf (above fc):</span>
            <span className="text-sky-700 dark:text-sky-400 font-semibold">
              +{maxPosDev.toFixed(0)} Hz ({(maxPosDev / 1000).toFixed(2)} kHz)
            </span>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 flex justify-between">
            <span className="font-sans text-[var(--text-secondary)]">Max −Δf (below fc):</span>
            <span className="text-amber-700 dark:text-amber-400 font-semibold">
              {maxNegDev.toFixed(0)} Hz ({(maxNegDev / 1000).toFixed(2)} kHz)
            </span>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 flex justify-between">
            <span className="font-sans text-[var(--text-secondary)]">Cursor fi(t*):</span>
            <span className="text-[var(--text-primary)] font-semibold">
              {curInstFreq.toFixed(0)} Hz ({(curInstFreq - params.carrierHz) >= 0 ? '+' : ''}{(curInstFreq - params.carrierHz).toFixed(0)} Hz)
            </span>
          </div>
        </div>
      </div>

      {/* C & D. Magnified Cycle Spacing & Zero-Crossing Timing Visualization */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SyncedWaveformPlot
          title={`C. Carrier-Cycle Spacing (${inspectMode.toUpperCase()} Crowding vs Stretching)`}
          timeAxisSec={simData.timeAxisSec}
          traces={[
            {
              label: `${inspectMode.toUpperCase()} (fi=${curInstFreq.toFixed(0)}Hz)`,
              role: inspectMode === 'fm' ? 'modulated' : 'carrier',
              samples: activeCarrier,
            },
            {
              label: 'Ref unmodulated',
              role: 'noise',
              samples: simData.unmodulatedCarrier,
              dashed: true,
            },
          ]}
          xRangeMs={magWindowMs}
          yLabel="Amplitude (V)"
          yUnit="V"
          cursorTimeMs={cursorTimeMs}
          height={200}
          testId="deviation-cycle-spacing-plot"
        />

        <div className="space-y-1.5">
          <SyncedWaveformPlot
            title={`D. Rising Zero-Crossing Instants (${inspectMode.toUpperCase()} vs Reference)`}
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'Zero baseline', role: 'noise', samples: zeroTrackDummy, dashed: true }]}
            xRangeMs={magWindowMs}
            yRange={[-0.8, 0.8]}
            yLabel="Track"
            yUnit=""
            zeroCrossingMarks={[
              {
                timesSec: simData.refZeroCrossingsSec,
                colorRole: 'noise',
                rowOffsetFrac: 0.35,
                label: 'Ref ZC (uniform)',
              },
              {
                timesSec: activeZeroCrossings,
                colorRole: inspectMode === 'fm' ? 'modulated' : 'carrier',
                rowOffsetFrac: -0.35,
                label: `${inspectMode.toUpperCase()} ZC (modulated)`,
              },
            ]}
            cursorTimeMs={cursorTimeMs}
            height={200}
            testId="deviation-zero-crossings-plot"
          />
          <div className="text-[11px] text-[var(--text-secondary)] px-1 flex justify-between">
            <span>Top dots = uniform reference zero crossings; Bottom dots = modulated carrier zero crossings.</span>
          </div>
        </div>
      </div>
    </section>
  );
}

import { memo, useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import type { DsbLabParams, DsbLabResult } from '../../../engine/dsbScLab';
import { MathFormula } from '../../MathBlock';
import { SpectrumPlot, TimePlot } from '../../plots';

export interface DsbIntroSectionProps {
  params: DsbLabParams;
  lab: DsbLabResult;
  onUpdate: (patch: Partial<DsbLabParams>) => void;
}

const PhaseReversalCursorBar = memo(function PhaseReversalCursorBar({
  tSlice,
  mSlice,
}: {
  tSlice: Float32Array;
  mSlice: Float32Array;
}) {
  const [phaseAnimPlaying, setPhaseAnimPlaying] = useState(false);
  const [cursorFrac, setCursorFrac] = useState(0.25);

  useEffect(() => {
    if (!phaseAnimPlaying) return;
    const id = window.setInterval(() => {
      setCursorFrac((prev) => (prev + 0.018) % 1);
    }, 100);
    return () => window.clearInterval(id);
  }, [phaseAnimPlaying]);

  const sliceLen = mSlice.length;
  const curIdx = Math.min(Math.max(0, sliceLen - 1), Math.floor(cursorFrac * sliceLen));
  const curM = mSlice[curIdx] ?? 0;
  const curSignFlipped = curM < 0;
  const curTimeMs = (tSlice[curIdx] ?? 0) * 1000;

  return (
    <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 flex flex-wrap items-center justify-between gap-2">
      <div className="space-y-0.5 text-xs">
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span className="text-[var(--text-muted)]">t = {curTimeMs.toFixed(2)} ms</span>
          <span className="text-[var(--text-primary)] font-medium">
            m(t) = {curM >= 0 ? '+' : ''}
            {curM.toFixed(2)} V
          </span>
        </div>
        <div
          className={`text-xs font-semibold ${
            curSignFlipped
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {curSignFlipped
            ? 'RF Carrier Phase: 180° Inverted (−cos 2πfct)'
            : 'RF Carrier Phase: 0° In-Phase (+cos 2πfct)'}
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setPhaseAnimPlaying((p) => !p)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
        >
          {phaseAnimPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          <span>{phaseAnimPlaying ? 'Pause' : 'Play'}</span>
        </button>
        <button
          type="button"
          onClick={() => setCursorFrac(0)}
          className="p-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-label="Restart phase reversal cursor"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
});

export function DsbIntroSection({ params, lab, onUpdate }: DsbIntroSectionProps) {
  // Show ~2.2 message cycles so m(t) zero-crossings and 180 deg RF phase flips are crystal clear
  const { tSlice, mSlice, cSlice, sSlice, envScaledSlice } = useMemo(() => {
    const twoCyclesSec = Math.min(
      lab.timeAxisSec[lab.timeAxisSec.length - 1] ?? 0.02,
      Math.max(0.01, 2.2 / Math.max(40, params.messageFreqHz)),
    );
    const sliceLen = Math.max(
      120,
      Math.min(lab.sampleCount, Math.round(twoCyclesSec * lab.sampleRateHz)),
    );
    const m = lab.messageSamples.slice(0, sliceLen);
    const scale = params.carrierAmpV * params.modSensitivityKm;
    const scaled = new Float32Array(sliceLen);
    for (let i = 0; i < sliceLen; i++) scaled[i] = m[i] * scale;
    return {
      tSlice: lab.timeAxisSec.slice(0, sliceLen),
      mSlice: m,
      cSlice: lab.carrierSamples.slice(0, sliceLen),
      sSlice: lab.introIdealDsbSamples.slice(0, sliceLen),
      envScaledSlice: scaled,
    };
  }, [lab, params.messageFreqHz, params.carrierAmpV, params.modSensitivityKm]);

  const fc = params.carrierHz;
  const fm = params.messageFreqHz;
  const sbAmpV = lab.theoreticalSingleToneSbAmpV;

  return (
    <section
      id="dsb-section-a"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Header + Compact Mathematical Model */}
      <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1 max-w-2xl">
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION A · DSB-SC INTRODUCTION
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Suppressed-Carrier Multiplication &amp; 180° Phase Reversals
          </h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Multiplying a zero-mean message directly by the carrier translates M(f) to{' '}
            <span className="font-mono text-[var(--text-primary)]">fc ± fm</span> with zero
            wasted discrete carrier power at <span className="font-mono text-[var(--text-primary)]">fc</span>.
          </p>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3.5 py-2.5 text-xs space-y-1.5 overflow-x-auto">
          <div className="font-mono text-[11px] text-[var(--text-muted)]">
            Message m(t) × Carrier Ac cos(2πfct) → DSB-SC s(t)
          </div>
          <MathFormula
            tex={`s(t) = A_c k_m m(t)\\cos(2\\pi f_c t) = ${sbAmpV.toFixed(2)}\\left[\\cos(2\\pi(f_c+f_m)t) + \\cos(2\\pi(f_c-f_m)t)\\right]`}
          />
        </div>
      </div>

      {/* Direct Intro Controls (fm, Am, fc) + Phase-Reversal Animated Explainer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3">
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Message fm</span>
              <span className="font-mono tabular-nums font-medium">{fm} Hz</span>
            </div>
            <input
              type="range"
              min={60}
              max={450}
              step={10}
              value={fm}
              onChange={(e) => onUpdate({ messageFreqHz: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Amplitude Am</span>
              <span className="font-mono tabular-nums font-medium">{params.messageAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.5}
              step={0.05}
              value={params.messageAmpV}
              onChange={(e) => onUpdate({ messageAmpV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier fc</span>
              <span className="font-mono tabular-nums font-medium">{fc} Hz</span>
            </div>
            <input
              type="range"
              min={2500}
              max={6500}
              step={250}
              value={fc}
              onChange={(e) => {
                const nextFc = Number(e.target.value);
                onUpdate({ carrierHz: nextFc, rxBpfCenterHz: nextFc });
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        {/* Isolated Phase-Reversal Explainer Bar */}
        <PhaseReversalCursorBar tSlice={tSlice} mSlice={mSlice} />
      </div>

      {/* 3 Synchronized Time Plots + Compact Spectrum Identifying LSB, Suppressed Carrier, USB */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <TimePlot
          title="1. Message m(t)"
          timeAxisSec={tSlice}
          traces={[{ label: 'm(t)', role: 'message', samples: mSlice }]}
          height={175}
        />
        <TimePlot
          title="2. Carrier Ac cos(2πfct)"
          timeAxisSec={tSlice}
          traces={[{ label: 'c(t)', role: 'carrier', samples: cSlice }]}
          height={175}
        />
        <TimePlot
          title="3. DSB-SC s(t) (180° Flips)"
          timeAxisSec={tSlice}
          traces={[
            { label: 's(t)', role: 'modulated', samples: sSlice },
            { label: '±Ac km m(t)', role: 'message', samples: envScaledSlice, dashed: true },
          ]}
          height={175}
        />
        <SpectrumPlot
          title="Ideal DSB-SC Spectrum"
          freqHz={lab.freqHz}
          traces={[{ label: '|S_DSB(f)|', role: 'modulated', magValues: lab.introIdealDsbSpecMagV }]}
          minFreqHz={Math.max(0, fc - 1350)}
          maxFreqHz={fc + 1350}
          annotations={[
            { x: Math.max(0, fc - fm), y: sbAmpV, label: `LSB ${fc - fm}` },
            { x: fc, y: sbAmpV * 0.2, label: `fc nulled` },
            { x: fc + fm, y: sbAmpV, label: `USB ${fc + fm}` },
          ]}
          height={175}
        />
      </div>
    </section>
  );
}

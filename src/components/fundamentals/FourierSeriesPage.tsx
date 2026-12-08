import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Pause,
  Play,
  RotateCcw,
  StepBack,
  StepForward,
} from 'lucide-react';
import {
  DEFAULT_FS_CONFIG,
  DEFAULT_USER_HARMONICS,
  evaluateAdvancedFourierSeries,
  evaluateIdealPeriodicSample,
  findMaxOrderForNonzeroCount,
  PERIODIC_SIGNAL_CATALOG,
  type FourierSeriesConfig,
  type PeriodicSignalType,
  type SymmetrySelection,
  type UserHarmonicSpec,
} from '../../engine/fourierSeriesAdvanced';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, TimePlot } from '../plots';
import type { BarDatum } from '../plots/BarChartPlot';

type RepresentationMode = 'complex' | 'trigonometric';
type AnimationSpeed = 'slow' | 'medium' | 'fast';

function buildSparklinePath(type: PeriodicSignalType): string {
  const cfg: FourierSeriesConfig = { ...DEFAULT_FS_CONFIG, signalType: type };
  const pts: string[] = [];
  const w = 44;
  const h = 16;
  const samples = 36;
  const ys: number[] = [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < samples; i++) {
    const u = i / (samples - 1);
    const y = evaluateIdealPeriodicSample(cfg, u);
    ys.push(y);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(1e-3, maxY - minY);
  for (let i = 0; i < samples; i++) {
    const px = ((i / (samples - 1)) * (w - 4) + 2).toFixed(1);
    const norm = (ys[i] - minY) / span;
    const py = (h - 2 - norm * (h - 4)).toFixed(1);
    pts.push(`${i === 0 ? 'M' : 'L'}${px},${py}`);
  }
  return pts.join(' ');
}

const CORE_SHORT_LABELS: Partial<Record<PeriodicSignalType, string>> = {
  'dc': 'DC signal',
  'sine': 'Sine wave',
  'cosine': 'Cosine wave',
  'square': 'Square wave',
  'triangle': 'Triangle wave',
  'sawtooth': 'Sawtooth wave',
  'pulse-train': 'Pulse train',
  'half-wave-rect': 'Half-wave rect',
  'full-wave-rect': 'Full-wave rect',
};

const SPARKLINES: Record<PeriodicSignalType, string> = PERIODIC_SIGNAL_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = buildSparklinePath(item.id);
    return acc;
  },
  {} as Record<PeriodicSignalType, string>,
);

export function FourierSeriesPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [signalType, setSignalType] = useState<PeriodicSignalType>('square');
  const [f0Hz, setF0Hz] = useState(100);
  const [amplitudeV, setAmplitudeV] = useState(1.0);
  const [dcOffsetV, setDcOffsetV] = useState(0);
  const [phaseOffsetDeg, setPhaseOffsetDeg] = useState(0);
  const [dutyCycle, setDutyCycle] = useState(0.35);
  const [pulsePosFrac, setPulsePosFrac] = useState(0);
  const [symmetry, setSymmetry] = useState<SymmetrySelection>('default');
  const [clipLevelFrac, setClipLevelFrac] = useState(0.65);
  const [riseFrac, setRiseFrac] = useState(0.15);
  const [maxOrderN, setMaxOrderN] = useState(7);
  const [userHarmonics, setUserHarmonics] = useState<UserHarmonicSpec[]>(DEFAULT_USER_HARMONICS);

  const [representation, setRepresentation] = useState<RepresentationMode>('complex');
  const [showMoreSignals, setShowMoreSignals] = useState(false);
  const [showProgressiveOverlay, setShowProgressiveOverlay] = useState(true);
  const [showErrorTrace, setShowErrorTrace] = useState(false);
  const [showCoeffTable, setShowCoeffTable] = useState(false);
  const [animating, setAnimating] = useState(false);
  const [animSpeed, setAnimSpeed] = useState<AnimationSpeed>('medium');

  const handleReset = () => {
    setSignalType('square');
    setF0Hz(100);
    setAmplitudeV(1.0);
    setDcOffsetV(0);
    setPhaseOffsetDeg(0);
    setDutyCycle(0.35);
    setPulsePosFrac(0);
    setSymmetry('default');
    setClipLevelFrac(0.65);
    setRiseFrac(0.15);
    setMaxOrderN(7);
    setUserHarmonics(DEFAULT_USER_HARMONICS);
    setRepresentation('complex');
    setShowProgressiveOverlay(true);
    setShowErrorTrace(false);
    setAnimating(false);
    setAnimSpeed('medium');
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!animating) return;
    const ms = animSpeed === 'fast' ? 140 : animSpeed === 'slow' ? 480 : 280;
    const id = setInterval(() => {
      setMaxOrderN((n) => (n >= 39 ? 1 : n + 1));
    }, ms);
    return () => clearInterval(id);
  }, [animating, animSpeed]);

  const activeCatalog = useMemo(
    () => PERIODIC_SIGNAL_CATALOG.find((c) => c.id === signalType) ?? PERIODIC_SIGNAL_CATALOG[3],
    [signalType],
  );

  const fsConfig = useMemo<FourierSeriesConfig>(
    () => ({
      signalType,
      f0Hz,
      amplitudeV,
      dcOffsetV,
      phaseOffsetDeg,
      dutyCycle,
      pulseWidthFrac: dutyCycle,
      pulsePosFrac,
      symmetry,
      maxOrderN,
      clipLevelFrac,
      riseFrac,
      userHarmonics,
      sampleCount: 1024,
      cycles: 2,
    }),
    [
      signalType,
      f0Hz,
      amplitudeV,
      dcOffsetV,
      phaseOffsetDeg,
      dutyCycle,
      pulsePosFrac,
      symmetry,
      maxOrderN,
      clipLevelFrac,
      riseFrac,
      userHarmonics,
    ],
  );

  const simData = useMemo(() => evaluateAdvancedFourierSeries(fsConfig), [fsConfig]);

  const stepNonzero = (delta: 1 | -1) => {
    setAnimating(false);
    const nextK = Math.max(1, simData.retainedNonzeroCount + delta);
    if (delta < 0 && simData.retainedNonzeroCount <= 1) {
      setMaxOrderN(1);
      return;
    }
    const nextN = findMaxOrderForNonzeroCount(fsConfig, nextK, 60);
    setMaxOrderN(Math.min(45, Math.max(1, nextN)));
  };

  const handleSelectNonzeroK = (targetK: number) => {
    setAnimating(false);
    const neededN = findMaxOrderForNonzeroCount(fsConfig, targetK, 60);
    setMaxOrderN(Math.min(45, Math.max(1, neededN)));
  };

  // Build magnitude & phase bars respecting Complex (two-sided conjugate symmetric) vs Trigonometric (one-sided 2|c_n|)
  const { magBars, phaseBars, powerBars } = useMemo(() => {
    if (representation === 'complex') {
      const mBars: BarDatum[] = simData.twoSidedSpectrum.map((c) => ({
        label: c.n === 0 ? '0' : `${c.n}`,
        value: c.cnMag,
        role: Math.abs(c.n) <= maxOrderN ? 'modulated' : 'theory',
      }));
      const pBars: BarDatum[] = simData.twoSidedSpectrum.map((c) => ({
        label: c.n === 0 ? '0' : `${c.n}`,
        value: c.phaseDeg ?? 0,
        role: Math.abs(c.n) <= maxOrderN ? 'carrier' : 'theory',
      }));
      const powBars: BarDatum[] = simData.displayRows
        .filter((r) => r.n <= Math.min(13, simData.displayRows.length - 1))
        .map((r) => ({
          label: r.n === 0 ? 'DC' : `${r.n}`,
          value: r.pairPowerW,
          role: r.activeInPartialSum ? 'modulated' : 'theory',
        }));
      return { magBars: mBars, phaseBars: pBars, powerBars: powBars };
    }

    // Trigonometric one-sided amplitude 2|c_n| for n>=1 (explicitly distinguished from |c_n|)
    const mBars: BarDatum[] = simData.displayRows.map((r) => ({
      label: r.n === 0 ? 'a0' : `${r.n}`,
      value: r.oneSidedAmp,
      role: r.activeInPartialSum ? 'message' : 'theory',
    }));
    const pBars: BarDatum[] = simData.displayRows.map((r) => ({
      label: r.n === 0 ? 'a0' : `${r.n}`,
      value: r.phaseDeg ?? 0,
      role: r.activeInPartialSum ? 'carrier' : 'theory',
    }));
    const powBars: BarDatum[] = simData.displayRows
      .filter((r) => r.n <= Math.min(13, simData.displayRows.length - 1))
      .map((r) => ({
        label: r.n === 0 ? 'DC' : `${r.n}`,
        value: r.pairPowerW,
        role: r.activeInPartialSum ? 'message' : 'theory',
      }));
    return { magBars: mBars, phaseBars: pBars, powerBars: powBars };
  }, [representation, simData, maxOrderN]);

  const handleExportCsv = () => {
    const header = [
      'n',
      'freq_Hz',
      'Re_cn',
      'Im_cn',
      'mag_cn',
      'phase_deg',
      'an',
      'bn',
      'one_sided_amp_2_cn',
      'pair_power_W',
      'power_share_pct',
      'active_in_partial_sum',
    ].join(',');
    const lines = simData.displayRows.map((r) =>
      [
        r.n,
        r.freqHz.toFixed(2),
        r.reCn.toFixed(6),
        r.imCn.toFixed(6),
        r.cnMag.toFixed(6),
        r.phaseDeg === null ? '' : r.phaseDeg.toFixed(2),
        r.an.toFixed(6),
        r.bn.toFixed(6),
        r.oneSidedAmp.toFixed(6),
        r.pairPowerW.toFixed(6),
        r.powerSharePct.toFixed(3),
        r.activeInPartialSum ? '1' : '0',
      ].join(','),
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fourier-series-${signalType}-N${maxOrderN}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const readouts: ReadoutItem[] = [
    {
      id: 'partial-power',
      label: `Retained harmonic power (N_max = ${maxOrderN}, K = ${simData.retainedNonzeroCount})`,
      measured: simData.partialFreqPowerW.toFixed(4),
      formula: Number.isFinite(simData.referenceTotalPowerW)
        ? simData.referenceTotalPowerW.toFixed(4)
        : '∞ (ideal δ)',
      unit: 'W',
      definition: 'Parseval sum ∑|cn|² vs exact periodic power',
      matchesFormula: Number.isFinite(simData.referenceTotalPowerW)
        ? simData.capturedPct >= 95
        : null,
      toleranceNote: Number.isFinite(simData.referenceTotalPowerW)
        ? `${simData.capturedPct.toFixed(2)}% captured (tail ${simData.remainingTailPowerW.toFixed(4)} W)`
        : 'Ideal impulse train has infinite total power',
    },
    {
      id: 'time-vs-parseval',
      label: 'Time integral power vs Parseval ref',
      measured: Number.isFinite(simData.timeDomainPowerW)
        ? simData.timeDomainPowerW.toFixed(4)
        : '∞',
      formula: Number.isFinite(simData.referenceTotalPowerW)
        ? simData.referenceTotalPowerW.toFixed(4)
        : '∞',
      unit: 'W',
      definition: `Numerical grid diff = ${simData.numericalDiscrepancyW.toExponential(2)} W`,
      matchesFormula: Number.isFinite(simData.referenceTotalPowerW)
        ? simData.numericalDiscrepancyW < 0.01
        : null,
    },
    {
      id: 'gibbs',
      label: simData.hasDiscontinuity ? 'Measured Gibbs jump overshoot' : 'Max synthesis RMS error',
      measured: simData.hasDiscontinuity
        ? simData.gibbsOvershootPct.toFixed(2)
        : (simData.rmsErrorV * 1000).toFixed(2),
      formula: simData.hasDiscontinuity
        ? simData.isIdealization
          ? 'N/A'
          : '~8.95 (N→∞)'
        : '0.00',
      unit: simData.hasDiscontinuity ? '%' : 'mV',
      definition: simData.hasDiscontinuity
        ? `Overshoot ${simData.gibbsOvershootPct.toFixed(2)}% / Undershoot ${simData.gibbsUndershootPct.toFixed(2)}% of Δ=${simData.gibbsJumpStepV.toFixed(2)}V`
        : 'Continuous waveform converges smoothly with 0 Gibbs ringing',
      matchesFormula: simData.hasDiscontinuity
        ? simData.isIdealization
          ? null
          : Math.abs(simData.gibbsOvershootPct - 8.95) < 2.4
        : simData.rmsErrorV < 0.05,
    },
    {
      id: 'dc-and-fund',
      label: 'DC c₀ & max active frequency',
      measured: `${simData.c0.toFixed(3)} V`,
      formula: `${(simData.effectiveMaxOrderN * f0Hz).toFixed(0)} Hz`,
      unit: '',
      definition: `T₀ = ${simData.periodSec * 1000 >= 1 ? `${(simData.periodSec * 1000).toFixed(2)} ms` : `${(simData.periodSec * 1e6).toFixed(0)} μs`} · highest nonzero n = ${simData.effectiveMaxOrderN}`,
      matchesFormula: true,
    },
  ];

  const observations = useMemo(() => {
    const list: string[] = [];
    if (simData.hasDiscontinuity && !simData.isIdealization) {
      list.push(
        `Because ${activeCatalog.name.toLowerCase()} contains step discontinuities, harmonic amplitudes roll off slowly as 1/n: N_max = ${maxOrderN} (${simData.retainedNonzeroCount} nonzero AC terms) captures ${simData.capturedPct.toFixed(2)}% of Parseval power with ${simData.gibbsOvershootPct.toFixed(2)}% measured Gibbs overshoot (approaching ~8.95% as N → ∞).`,
      );
    } else if (simData.isIdealization) {
      list.push(
        `The periodic impulse train is a mathematical idealization: every harmonic n has equal magnitude |c_n| = ${amplitudeV.toFixed(2)} V (no decay), so the series never reaches finite energy and partial sums sharpen into a narrower sinc-like peak as N grows.`,
      );
    } else {
      list.push(
        `Because ${activeCatalog.name.toLowerCase()} is continuous (or bandlimited), harmonics decay rapidly: ${simData.retainedNonzeroCount} active term(s) up to n = ${simData.effectiveMaxOrderN} already capture ${simData.capturedPct.toFixed(2)}% of signal power with zero Gibbs ringing (RMS error ${(simData.rmsErrorV * 1000).toFixed(2)} mV).`,
      );
    }
    list.push(
      `Distinction check: harmonic order cap Nₘₐₓ = ${maxOrderN} retains ${simData.retainedNonzeroCount} nonzero AC harmonic(s) up to order ${simData.effectiveMaxOrderN} (${(simData.effectiveMaxOrderN * f0Hz).toFixed(0)} Hz). Switching between Complex (|cₙ| = ${simData.rows[1]?.cnMag.toFixed(3) ?? '0.000'} V at ±nf₀) and Trigonometric (2|cₙ| = ${simData.rows[1]?.oneSidedAmp.toFixed(3) ?? '0.000'} V) halves vs doubles line heights while preserving total Parseval power.`,
    );
    list.push(
      `Real-valued signal symmetry forces conjugate pairs c₋ₙ = cₙ* in the two-sided spectrum; adding a phase offset of ${phaseOffsetDeg}° rotates ∠cₙ linearly by n·(${phaseOffsetDeg}°) without altering |cₙ| or power.`,
    );
    return list;
  }, [simData, activeCatalog.name, maxOrderN, amplitudeV, f0Hz, phaseOffsetDeg]);

  const coreSignals = PERIODIC_SIGNAL_CATALOG.filter((s) => s.isCore);
  const extraSignals = PERIODIC_SIGNAL_CATALOG.filter((s) => !s.isCore);

  const synthTraces = useMemo(() => {
    const traces: Array<{ label: string; role: 'theory' | 'carrier' | 'modulated' | 'message' | 'recovered' | 'noise'; samples: Float32Array; dashed?: boolean }> = [
      { label: 'Ideal x(t)', role: 'theory', samples: simData.idealSamples, dashed: true },
    ];
    if (showProgressiveOverlay) {
      if (simData.nonzeroOrders.length > 2) {
        traces.push({ label: '1st harmonic', role: 'carrier', samples: simData.h1Samples });
      }
      if (simData.nonzeroOrders.length > 3) {
        traces.push({ label: 'First 2 nonzero', role: 'modulated', samples: simData.firstTwoSamples });
      }
    }
    traces.push({
      label: `Partial sum (N_max=${maxOrderN})`,
      role: 'message',
      samples: simData.partialSamples,
    });
    if (showErrorTrace) {
      traces.push({
        label: 'Error x(t)−x_N(t)',
        role: 'noise',
        samples: simData.errorSamples,
      });
    }
    return traces;
  }, [simData, showProgressiveOverlay, showErrorTrace, maxOrderN]);

  const visualsAndControls = (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Control Column */}
        <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Signal gallery & synthesis
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => stepNonzero(-1)}
                title="Step backward one nonzero harmonic"
                className="p-1.5 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                aria-label="Step backward one harmonic"
              >
                <StepBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setAnimating((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
              >
                {animating ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span>{animating ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => stepNonzero(1)}
                title="Step forward one nonzero harmonic"
                className="p-1.5 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                aria-label="Step forward one harmonic"
              >
                <StepForward className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnimating(false);
                  setMaxOrderN(1);
                }}
                title="Reset harmonic order to N = 1"
                className="p-1.5 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
                aria-label="Reset harmonic order to 1"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Core Textbook Signals Gallery */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Core textbook signals
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {coreSignals.map((item) => {
                const active = signalType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.name}
                    onClick={() => setSignalType(item.id)}
                    className={`p-1.5 text-left rounded-md border transition-colors ${
                      active
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/40'
                    }`}
                  >
                    <svg viewBox="0 0 44 16" className="w-full h-4 mb-1" aria-hidden="true">
                      <path
                        d={SPARKLINES[item.id]}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                    </svg>
                    <div className="text-[11px] font-medium leading-tight truncate">
                      {CORE_SHORT_LABELS[item.id] ?? item.name}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible MORE SIGNAL TYPES */}
          <div className="border border-[var(--border-hairline)] rounded-md overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMoreSignals((v) => !v)}
              aria-expanded={showMoreSignals}
              className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
            >
              <span>MORE SIGNAL TYPES ({extraSignals.length})</span>
              {showMoreSignals ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
            {showMoreSignals && (
              <div className="p-2 grid grid-cols-2 gap-1.5 bg-[var(--bg-surface)]">
                {extraSignals.map((item) => {
                  const active = signalType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSignalType(item.id)}
                      className={`p-1.5 text-left rounded border transition-colors ${
                        active
                          ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium truncate">{item.name}</span>
                        {item.isIdealization && (
                          <span className="text-[9px] font-mono px-1 rounded bg-amber-500/20 text-amber-600 dark:text-amber-300">
                            Ideal
                          </span>
                        )}
                      </div>
                      <div className={`text-[10px] font-mono truncate ${active ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                        {item.formulaLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Harmonic order N_max vs Retained nonzero K */}
          <div className="p-3 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-primary)]">
                Max harmonic order N<sub>max</sub>
              </span>
              <span className="font-mono tabular-nums font-semibold">{maxOrderN}</span>
            </div>
            <input
              type="range"
              min={1}
              max={45}
              step={1}
              value={maxOrderN}
              onChange={(e) => {
                setAnimating(false);
                setMaxOrderN(Number(e.target.value));
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
              <span>Retained nonzero AC terms K:</span>
              <div className="flex items-center gap-1">
                {[1, 2, 4, 8, 12].map((kPreset) => (
                  <button
                    key={kPreset}
                    type="button"
                    onClick={() => handleSelectNonzeroK(kPreset)}
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                      simData.retainedNonzeroCount === kPreset
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                    }`}
                  >
                    K={kPreset}
                  </button>
                ))}
              </div>
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
              Active nonzero AC terms: {simData.retainedNonzeroCount} · highest nonzero n = {simData.effectiveMaxOrderN}
            </div>
          </div>

          {/* Fundamental frequency f0 & Period T0 */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">f₀ (Hz)</span>
                <span className="font-mono tabular-nums font-medium">{f0Hz}</span>
              </div>
              <input
                type="range"
                min={25}
                max={500}
                step={25}
                value={f0Hz}
                onChange={(e) => setF0Hz(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Period T₀</span>
                <span className="font-mono tabular-nums font-medium">{(1000 / f0Hz).toFixed(2)} ms</span>
              </div>
              <input
                type="range"
                min={2}
                max={40}
                step={1}
                value={Math.round(1000 / f0Hz)}
                onChange={(e) => setF0Hz(Math.max(25, Math.min(500, Math.round(1000 / Number(e.target.value)))))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </div>

          {/* Amplitude, DC Offset, Phase Offset */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Amplitude A</span>
                <span className="font-mono tabular-nums font-medium">{amplitudeV.toFixed(2)} V</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.1}
                value={amplitudeV}
                onChange={(e) => setAmplitudeV(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">DC offset</span>
                <span className="font-mono tabular-nums font-medium">{dcOffsetV.toFixed(2)} V</span>
              </div>
              <input
                type="range"
                min={-1.0}
                max={1.0}
                step={0.1}
                value={dcOffsetV}
                onChange={(e) => setDcOffsetV(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Phase φ₀</span>
                <span className="font-mono tabular-nums font-medium">{phaseOffsetDeg}°</span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={15}
                value={phaseOffsetDeg}
                onChange={(e) => setPhaseOffsetDeg(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="block text-xs text-[var(--text-secondary)]">Symmetry preset</span>
              <select
                value={symmetry}
                onChange={(e) => setSymmetry(e.target.value as SymmetrySelection)}
                className="w-full px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)]"
              >
                <option value="default">Canonical textbook</option>
                <option value="even">Even align (cos)</option>
                <option value="odd">Odd align (sin)</option>
              </select>
            </label>
          </div>

          {/* Signal-dependent controls */}
          {(activeCatalog.supportsDuty || activeCatalog.supportsPulsePos) && (
            <div className="grid grid-cols-2 gap-2.5">
              {activeCatalog.supportsDuty && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Duty / width</span>
                    <span className="font-mono tabular-nums font-medium">{Math.round(dutyCycle * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={0.85}
                    step={0.05}
                    value={dutyCycle}
                    onChange={(e) => setDutyCycle(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}
              {activeCatalog.supportsPulsePos && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Pulse pos</span>
                    <span className="font-mono tabular-nums font-medium">{pulsePosFrac.toFixed(2)} T₀</span>
                  </div>
                  <input
                    type="range"
                    min={-0.35}
                    max={0.35}
                    step={0.05}
                    value={pulsePosFrac}
                    onChange={(e) => setPulsePosFrac(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}
            </div>
          )}

          {activeCatalog.supportsClip && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Clipping threshold</span>
                <span className="font-mono tabular-nums font-medium">{Math.round(clipLevelFrac * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={0.95}
                step={0.05}
                value={clipLevelFrac}
                onChange={(e) => setClipLevelFrac(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          {activeCatalog.supportsRise && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Rise / fall edge frac</span>
                <span className="font-mono tabular-nums font-medium">{riseFrac.toFixed(2)} T₀</span>
              </div>
              <input
                type="range"
                min={0.04}
                max={0.35}
                step={0.02}
                value={riseFrac}
                onChange={(e) => setRiseFrac(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          {signalType === 'user-defined' && (
            <div className="p-2.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] space-y-2">
              <div className="text-xs font-medium text-[var(--text-primary)]">Custom harmonics (aₙ, bₙ)</div>
              {userHarmonics.map((uh, idx) => (
                <div key={uh.n} className="grid grid-cols-3 gap-1.5 items-center text-[11px] font-mono">
                  <span>n = {uh.n}</span>
                  <input
                    type="number"
                    step={0.1}
                    value={uh.an}
                    onChange={(e) => {
                      const next = [...userHarmonics];
                      next[idx] = { ...uh, an: Number(e.target.value) || 0 };
                      setUserHarmonics(next);
                    }}
                    className="px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                    aria-label={`a_${uh.n}`}
                  />
                  <input
                    type="number"
                    step={0.1}
                    value={uh.bn}
                    onChange={(e) => {
                      const next = [...userHarmonics];
                      next[idx] = { ...uh, bn: Number(e.target.value) || 0 };
                      setUserHarmonics(next);
                    }}
                    className="px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
                    aria-label={`b_${uh.n}`}
                  />
                </div>
              ))}
            </div>
          )}

          {/* Representation + Display toggles */}
          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Series representation</span>
              <div className="inline-flex rounded border border-[var(--border-hairline)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setRepresentation('complex')}
                  className={`px-2 py-1 text-[11px] font-medium ${
                    representation === 'complex'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                  }`}
                >
                  Complex cₙ
                </button>
                <button
                  type="button"
                  onClick={() => setRepresentation('trigonometric')}
                  className={`px-2 py-1 text-[11px] font-medium ${
                    representation === 'trigonometric'
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                  }`}
                >
                  Trig aₙ, bₙ
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showProgressiveOverlay}
                  onChange={(e) => setShowProgressiveOverlay(e.target.checked)}
                />
                <span>Show h₁ / partial steps</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showErrorTrace}
                  onChange={(e) => setShowErrorTrace(e.target.checked)}
                />
                <span>Show error x−x_N</span>
              </label>
              <select
                value={animSpeed}
                onChange={(e) => setAnimSpeed(e.target.value as AnimationSpeed)}
                aria-label="Animation speed"
                className="px-2 py-0.5 text-[11px] rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value="slow">Speed: Slow</option>
                <option value="medium">Speed: Med</option>
                <option value="fast">Speed: Fast</option>
              </select>
            </div>
          </div>
        </div>

        {/* Right Charts Area */}
        <div className="xl:col-span-8 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title={`Harmonic Synthesis (N_max=${maxOrderN}, K=${simData.retainedNonzeroCount} nonzero)`}
              timeAxisSec={simData.timeAxisSec}
              traces={synthTraces}
              height={255}
            />
            <TimePlot
              title={
                simData.hasDiscontinuity
                  ? `Gibbs Zoom (${simData.gibbsOvershootPct.toFixed(2)}% overshoot)`
                  : 'Transition Region & Error Trace'
              }
              timeAxisSec={simData.zoomTimeSec}
              traces={[
                { label: 'Ideal', role: 'theory', samples: simData.zoomIdeal, dashed: true },
                { label: `Partial N=${maxOrderN}`, role: 'recovered', samples: simData.zoomPartial },
                { label: 'Error', role: 'noise', samples: simData.zoomError },
              ]}
              height={255}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <BarChartPlot
              title={
                representation === 'complex'
                  ? '|cₙ| Spec'
                  : '2|cₙ| Spec'
              }
              xLabel={`Harmonic order n (×${f0Hz} Hz)`}
              yLabel={representation === 'complex' ? '|cₙ| (V)' : 'Amplitude (V)'}
              yUnit="V"
              bars={magBars}
              height={230}
            />
            <BarChartPlot
              title="Phase (°)"
              xLabel="Harmonic order n"
              yLabel="Phase (°)"
              yUnit="°"
              bars={phaseBars}
              height={230}
            />
            <BarChartPlot
              title="Power (W)"
              xLabel="Order n (DC + ±n pair)"
              yLabel="Power (W)"
              yUnit="W"
              bars={powerBars}
              height={230}
            />
          </div>
        </div>
      </div>

      {/* Parseval Verification + Numerical Coefficients Inspector */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Parseval balance & coefficient breakdown
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              DC power |c₀|² = {simData.dcPowerW.toFixed(4)} W · Fundamental 2|c₁|² = {simData.fundamentalPowerW.toFixed(4)} W · Retained ∑|cₙ|² = {simData.partialFreqPowerW.toFixed(4)} W · Remaining tail = {simData.remainingTailPowerW.toFixed(4)} W
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCoeffTable((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
            >
              <span>{showCoeffTable ? 'Hide table' : 'Inspect coefficients'}</span>
              {showCoeffTable ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {showCoeffTable && (
          <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-md">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                <tr>
                  <th className="px-2.5 py-1.5">n</th>
                  <th className="px-2.5 py-1.5">f (Hz)</th>
                  <th className="px-2.5 py-1.5">Re&#123;cₙ&#125;</th>
                  <th className="px-2.5 py-1.5">Im&#123;cₙ&#125;</th>
                  <th className="px-2.5 py-1.5">|cₙ|</th>
                  <th className="px-2.5 py-1.5">∠cₙ (°)</th>
                  <th className="px-2.5 py-1.5">aₙ</th>
                  <th className="px-2.5 py-1.5">bₙ</th>
                  <th className="px-2.5 py-1.5">1-sided</th>
                  <th className="px-2.5 py-1.5">Power %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {simData.displayRows.slice(0, 20).map((r) => (
                  <tr
                    key={r.n}
                    className={r.activeInPartialSum ? '' : 'opacity-50'}
                  >
                    <td className="px-2.5 py-1 font-semibold">{r.n}</td>
                    <td className="px-2.5 py-1">{r.freqHz.toFixed(0)}</td>
                    <td className="px-2.5 py-1">{r.reCn.toFixed(4)}</td>
                    <td className="px-2.5 py-1">{r.imCn.toFixed(4)}</td>
                    <td className="px-2.5 py-1">{r.cnMag.toFixed(4)}</td>
                    <td className="px-2.5 py-1">{r.phaseDeg === null ? '—' : `${r.phaseDeg.toFixed(1)}°`}</td>
                    <td className="px-2.5 py-1">{r.an.toFixed(4)}</td>
                    <td className="px-2.5 py-1">{r.bn.toFixed(4)}</td>
                    <td className="px-2.5 py-1">{r.oneSidedAmp.toFixed(4)}</td>
                    <td className="px-2.5 py-1">{r.powerSharePct.toFixed(2)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Fourier series"
      note="Periodic signals decompose into discrete spectral lines at nf₀. Toggle between two-sided complex coefficients (conjugate symmetric c₋ₙ = cₙ*) and one-sided trigonometric harmonics (2|cₙ|) while tracking Parseval power and dynamic Gibbs ringing."
      formulas={
        representation === 'complex'
          ? [
              { label: 'Synthesis', tex: 'x(t) = \\sum_{n=-N}^{N} c_n e^{j2\\pi n f_0 t}' },
              { label: 'Coefficients', tex: 'c_n = \\frac{1}{T_0}\\int_0^{T_0} x(t) e^{-j2\\pi n f_0 t}\\,dt' },
              { label: 'Parseval', tex: 'P = \\sum_{n=-\\infty}^{\\infty} |c_n|^2' },
            ]
          : [
              { label: 'Trig sum', tex: 'x(t) = a_0 + \\sum_{n=1}^{N}\\left[a_n\\cos(n\\omega_0 t)+b_n\\sin(n\\omega_0 t)\\right]' },
              { label: '1-sided link', tex: 'a_n=2\\mathrm{Re}\\{c_n\\},\\;b_n=-2\\mathrm{Im}\\{c_n\\},\\;A_n=2|c_n|' },
              { label: 'Parseval', tex: 'P = a_0^2 + \\frac{1}{2}\\sum_{n=1}^{\\infty}(a_n^2+b_n^2)' },
            ]
      }
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import {
  synthesizeFourierPartialSum,
  type PeriodicSeriesWaveform,
} from '../../engine/fundamentals';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, TimePlot } from '../plots';
import type { BarDatum } from '../plots/BarChartPlot';

export function FourierSeriesPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [waveform, setWaveform] = useState<PeriodicSeriesWaveform>('square');
  const [harmonicCount, setHarmonicCount] = useState(7);
  const [f0Hz, setF0Hz] = useState(100);
  const [amplitudeV, setAmplitudeV] = useState(1.0);
  const [dutyCycle, setDutyCycle] = useState(0.3);
  const [animating, setAnimating] = useState(false);

  const handleReset = () => {
    setWaveform('square');
    setHarmonicCount(7);
    setF0Hz(100);
    setAmplitudeV(1.0);
    setDutyCycle(0.3);
    setAnimating(false);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!animating) return;
    const id = setInterval(() => {
      setHarmonicCount((n) => (n >= 35 ? 1 : n + 1));
    }, 280);
    return () => clearInterval(id);
  }, [animating]);

  const simData = useMemo(() => {
    const res = synthesizeFourierPartialSum(
      waveform,
      amplitudeV,
      dutyCycle,
      f0Hz,
      harmonicCount,
      1024,
      2,
    );

    // Zoomed window centered around first jump discontinuity for Gibbs overshoot inspection
    const zoomCount = 240;
    const edgeIdx = waveform === 'pulse' ? Math.round(512 * (dutyCycle / 2)) : 256;
    const zoomStart = Math.max(0, edgeIdx - Math.floor(zoomCount / 2));
    const zoomEnd = Math.min(1024, zoomStart + zoomCount);
    const zoomLen = zoomEnd - zoomStart;
    const zoomTime = new Float32Array(zoomLen);
    const zoomIdeal = new Float32Array(zoomLen);
    const zoomPartial = new Float32Array(zoomLen);
    for (let i = 0; i < zoomLen; i++) {
      zoomTime[i] = res.timeAxisSec[zoomStart + i];
      zoomIdeal[i] = res.idealSamples[zoomStart + i];
      zoomPartial[i] = res.partialSamples[zoomStart + i];
    }

    // Line spectrum magnitude & phase bars (up to 15 harmonics or harmonicCount)
    const displayMax = Math.max(11, Math.min(21, harmonicCount));
    const fullSeries = synthesizeFourierPartialSum(
      waveform,
      amplitudeV,
      dutyCycle,
      f0Hz,
      displayMax,
      64,
      1,
    );

    const magBars: BarDatum[] = fullSeries.harmonics.map((h) => ({
      label: h.n === 0 ? 'DC' : `${h.n}`,
      value: h.cnMag,
      role: h.n <= harmonicCount ? 'modulated' : 'theory',
    }));

    const phaseBars: BarDatum[] = fullSeries.harmonics.map((h) => ({
      label: h.n === 0 ? 'DC' : `${h.n}`,
      value: Math.abs(h.phaseDeg),
      role: h.n <= harmonicCount ? 'carrier' : 'theory',
    }));

    const capturedPct =
      res.totalTheoryPowerW > 0 ? (res.partialPowerW / res.totalTheoryPowerW) * 100 : 100;

    const powerBars: BarDatum[] = [
      { label: `First ${harmonicCount}`, value: capturedPct, theoryValue: 100, role: 'modulated' },
      { label: 'Truncated tail', value: Math.max(0, 100 - capturedPct), role: 'noise' },
    ];

    return {
      ...res,
      zoomTime,
      zoomIdeal,
      zoomPartial,
      magBars,
      phaseBars,
      powerBars,
      capturedPct,
    };
  }, [waveform, amplitudeV, dutyCycle, f0Hz, harmonicCount]);

  const readouts: ReadoutItem[] = [
    {
      id: 'partial-power',
      label: `Power in first ${harmonicCount} harmonics`,
      measured: simData.partialPowerW.toFixed(4),
      formula: simData.totalTheoryPowerW.toFixed(4),
      unit: 'W',
      definition: 'Parseval sum ∑|cn|² vs exact waveform power',
      matchesFormula: simData.capturedPct >= 95,
      toleranceNote: `${simData.capturedPct.toFixed(1)}% of total`,
    },
    {
      id: 'captured',
      label: 'Parseval power captured',
      measured: simData.capturedPct.toFixed(2),
      formula: '100.00',
      unit: '%',
      matchesFormula: simData.capturedPct >= 97,
      toleranceNote: 'Add harmonics to approach 100%',
    },
    {
      id: 'gibbs',
      label: 'Gibbs jump overshoot',
      measured: simData.gibbsOvershootPct.toFixed(2),
      formula: waveform === 'triangle' ? '0.00' : '8.95',
      unit: '%',
      definition: 'Overshoot relative to jump step height',
      matchesFormula:
        waveform === 'triangle'
          ? simData.gibbsOvershootPct < 0.5
          : Math.abs(simData.gibbsOvershootPct - 8.95) < 2.2,
    },
    {
      id: 'max-freq',
      label: 'Highest active harmonic',
      measured: (harmonicCount * f0Hz).toFixed(0),
      formula: `${harmonicCount} × ${f0Hz}`,
      unit: 'Hz',
      matchesFormula: true,
    },
  ];

  const observations = [
    waveform === 'triangle'
      ? `Triangle harmonics decay as 1/n² so N = ${harmonicCount} already captures ${simData.capturedPct.toFixed(2)}% of Parseval power with zero Gibbs ringing.`
      : `Square/pulse harmonics decay slowly as 1/n; summing N = ${harmonicCount} terms leaves ~${simData.gibbsOvershootPct.toFixed(1)}% Gibbs overshoot near the discontinuity.`,
    `Raising fundamental frequency f0 = ${f0Hz} Hz spreads the discrete spectral lines proportionally to multiples n·${f0Hz} Hz.`,
    `Parseval's theorem holds at every N: summing |cn|² across active harmonics equals the time-domain average power ${simData.partialPowerW.toFixed(3)} W.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Harmonic synthesis
          </h2>
          <button
            type="button"
            onClick={() => setAnimating((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
          >
            {animating ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{animating ? 'Pause' : 'Animate N'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(['square', 'triangle', 'pulse'] as PeriodicSeriesWaveform[]).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWaveform(w)}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                waveform === w
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {w === 'pulse' ? 'Pulse train' : w.charAt(0).toUpperCase() + w.slice(1)}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Harmonic count N</span>
            <span className="font-mono tabular-nums font-medium">{harmonicCount}</span>
          </div>
          <input
            type="range"
            min={1}
            max={35}
            step={1}
            value={harmonicCount}
            onChange={(e) => {
              setAnimating(false);
              setHarmonicCount(Number(e.target.value));
            }}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Fundamental f0</span>
            <span className="font-mono tabular-nums font-medium">{f0Hz} Hz</span>
          </div>
          <input
            type="range"
            min={50}
            max={500}
            step={25}
            value={f0Hz}
            onChange={(e) => setF0Hz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Amplitude A</span>
            <span className="font-mono tabular-nums font-medium">{amplitudeV.toFixed(2)} V</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.1}
            value={amplitudeV}
            onChange={(e) => setAmplitudeV(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        {waveform === 'pulse' && (
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Duty cycle</span>
              <span className="font-mono tabular-nums font-medium">{Math.round(dutyCycle * 100)} %</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.8}
              step={0.05}
              value={dutyCycle}
              onChange={(e) => setDutyCycle(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        )}
      </div>

      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title={`Partial Sum x_N(t) vs Ideal (N = ${harmonicCount})`}
            timeAxisSec={simData.timeAxisSec}
            traces={[
              { label: 'Ideal x(t)', role: 'theory', samples: simData.idealSamples, dashed: true },
              { label: `Partial sum N=${harmonicCount}`, role: 'message', samples: simData.partialSamples },
            ]}
            height={250}
          />
          <TimePlot
            title="Gibbs Phenomenon Zoom Near Transition"
            timeAxisSec={simData.zoomTime}
            traces={[
              { label: 'Ideal step', role: 'theory', samples: simData.zoomIdeal, dashed: true },
              { label: `Partial sum N=${harmonicCount}`, role: 'recovered', samples: simData.zoomPartial },
            ]}
            height={250}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <BarChartPlot
            title="Spectrum |cn|"
            xLabel={`Harmonic index n (×${f0Hz} Hz)`}
            yLabel="Amplitude |cn| (V)"
            yUnit="V"
            bars={simData.magBars}
            height={230}
          />
          <BarChartPlot
            title="Phase |∠cn| (°)"
            xLabel="Harmonic index n"
            yLabel="Phase magnitude (°)"
            yUnit="°"
            bars={simData.phaseBars}
            height={230}
          />
          <BarChartPlot
            title="Power Captured (%)"
            xLabel="Harmonic budget"
            yLabel="Share of total power (%)"
            yUnit="%"
            bars={simData.powerBars}
            height={230}
          />
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Fourier series"
      note="Periodic waveforms decompose into discrete harmonics at integer multiples of f0. Adding harmonics converges toward the target shape while Parseval's relation balances total power across time and spectrum."
      formulas={[
        { label: 'Synthesis', tex: 'x(t) = \\sum_{n=-\\infty}^{\\infty} c_n e^{j2\\pi n f_0 t}' },
        { label: 'Coefficients', tex: 'c_n = \\frac{1}{T_0}\\int_0^{T_0} x(t) e^{-j2\\pi n f_0 t}\\,dt' },
        { label: 'Parseval', tex: 'P = \\sum_{n=-\\infty}^{\\infty} |c_n|^2' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

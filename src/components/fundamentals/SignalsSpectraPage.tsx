import { useEffect, useMemo, useState } from 'react';
import { computeOneSidedSpectrum, planSampleRateHz, synthesizeSource } from '../../engine/dsp';
import {
  computePeriodicTonePower,
  computeSampleEnergyJ,
  computeSamplePowerW,
  measureBandwidthFromSpectrum,
  type BandwidthDefinition,
} from '../../engine/fundamentals';
import type { SignalWaveform, ToneComponent } from '../../engine/types';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { SpectrumPlot, TimePlot, Tone3DViewPlot } from '../plots';
import type { ToneLayer } from '../plots/Tone3DViewPlot';

export function SignalsSpectraPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [waveform, setWaveform] = useState<SignalWaveform>('sum-of-tones');
  const [aperiodicMode, setAperiodicMode] = useState(false);
  const [f1Hz, setF1Hz] = useState(150);
  const [a1V, setA1V] = useState(1.0);
  const [f2Hz, setF2Hz] = useState(350);
  const [a2V, setA2V] = useState(0.6);
  const [dcOffsetV, setDcOffsetV] = useState(0.25);
  const [bwDef, setBwDef] = useState<BandwidthDefinition>('99pct');

  const handleReset = () => {
    setWaveform('sum-of-tones');
    setAperiodicMode(false);
    setF1Hz(150);
    setA1V(1.0);
    setF2Hz(350);
    setA2V(0.6);
    setDcOffsetV(0.25);
    setBwDef('99pct');
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  const simData = useMemo(() => {
    const n = 1024;
    const maxF = Math.max(f1Hz, f2Hz) * (waveform === 'triangle' || waveform === 'pulse' ? 7 : 1);
    const fs = planSampleRateHz(maxF, 16, 8192);
    const dt = 1 / fs;
    const timeAxisSec = new Float32Array(n);
    const samples = new Float32Array(n);

    const tones: ToneComponent[] = [
      { frequencyHz: f1Hz, amplitudeV: a1V, phaseDeg: 0 },
      { frequencyHz: f2Hz, amplitudeV: a2V, phaseDeg: 0 },
    ];

    if (aperiodicMode) {
      // Single finite-energy Gaussian-windowed burst centered at mid-window
      const tCenter = (n * dt) / 2;
      const sigma = 0.008;
      for (let i = 0; i < n; i++) {
        const t = i * dt;
        timeAxisSec[i] = t;
        const env = Math.exp(-0.5 * Math.pow((t - tCenter) / sigma, 2));
        samples[i] =
          env *
          (dcOffsetV +
            a1V * Math.cos(2 * Math.PI * f1Hz * (t - tCenter)) +
            (waveform === 'sum-of-tones' ? a2V * Math.cos(2 * Math.PI * f2Hz * (t - tCenter)) : 0));
      }
    } else if (waveform === 'sum-of-tones') {
      for (let i = 0; i < n; i++) {
        const t = i * dt;
        timeAxisSec[i] = t;
        samples[i] =
          dcOffsetV +
          a1V * Math.cos(2 * Math.PI * f1Hz * t) +
          a2V * Math.cos(2 * Math.PI * f2Hz * t);
      }
    } else {
      for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;
      synthesizeSource(
        samples,
        fs,
        {
          waveform,
          frequencyHz: f1Hz,
          amplitudeV: a1V,
          dcOffsetV,
          dutyCycle: 0.4,
          symmetry: 0.5,
          tones,
        },
        0,
      );
    }

    const bins = n >> 1;
    const freqHz = new Float32Array(bins);
    const magV = new Float32Array(bins);
    const dbScratch = new Float32Array(bins);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeOneSidedSpectrum(samples, fs, freqHz, magV, dbScratch, wRe, wIm);

    const measuredPowerW = computeSamplePowerW(samples);
    const measuredEnergyJ = computeSampleEnergyJ(samples, fs);
    const measuredRmsV = Math.sqrt(measuredPowerW);
    const occupiedBwHz = measureBandwidthFromSpectrum(freqHz, magV, bwDef);

    let theoryPowerW = measuredPowerW;
    if (!aperiodicMode) {
      if (waveform === 'sinusoid') {
        theoryPowerW = dcOffsetV * dcOffsetV + 0.5 * a1V * a1V;
      } else if (waveform === 'sum-of-tones') {
        theoryPowerW = computePeriodicTonePower(dcOffsetV, tones);
      } else if (waveform === 'triangle') {
        theoryPowerW = dcOffsetV * dcOffsetV + (a1V * a1V) / 3;
      } else {
        theoryPowerW = dcOffsetV * dcOffsetV + a1V * a1V;
      }
    } else {
      theoryPowerW = 0; // true aperiodic signal over infinite time has P = 0
    }

    const toneLayers: ToneLayer[] =
      waveform === 'sum-of-tones'
        ? [
            { label: `${f1Hz} Hz`, frequencyHz: f1Hz, amplitudeV: a1V, phaseDeg: 0, role: 'carrier' },
            { label: `${f2Hz} Hz`, frequencyHz: f2Hz, amplitudeV: a2V, phaseDeg: 0, role: 'modulated' },
          ]
        : [{ label: `${f1Hz} Hz`, frequencyHz: f1Hz, amplitudeV: a1V, phaseDeg: 0, role: 'carrier' }];

    return {
      fs,
      timeAxisSec,
      samples,
      freqHz,
      magV,
      measuredPowerW,
      measuredEnergyJ,
      measuredRmsV,
      theoryPowerW,
      occupiedBwHz,
      toneLayers,
    };
  }, [waveform, aperiodicMode, f1Hz, a1V, f2Hz, a2V, dcOffsetV, bwDef]);

  const readouts: ReadoutItem[] = [
    {
      id: 'power',
      label: aperiodicMode ? 'Window Avg Power (E / T_win)' : 'Average Signal Power P',
      measured: simData.measuredPowerW.toFixed(3),
      formula: aperiodicMode ? '0.000' : simData.theoryPowerW.toFixed(3),
      unit: 'W',
      definition: '1 Ω normalized load: A0² + ½∑Ak²',
      matchesFormula: aperiodicMode
        ? null
        : Math.abs(simData.measuredPowerW - simData.theoryPowerW) <= Math.max(0.03, simData.theoryPowerW * 0.04),
    },
    {
      id: 'energy',
      label: aperiodicMode ? 'Pulse Total Energy E' : 'Energy over Capture Window',
      measured: (simData.measuredEnergyJ * 1000).toFixed(2),
      formula: (simData.measuredPowerW * (1024 / simData.fs) * 1000).toFixed(2),
      unit: 'mJ',
      definition: aperiodicMode ? 'Finite energy signal (P → 0 as T → ∞)' : 'Power signal (E grows with window)',
      matchesFormula: true,
    },
    {
      id: 'rms',
      label: 'RMS Amplitude',
      measured: simData.measuredRmsV.toFixed(3),
      formula: Math.sqrt(simData.theoryPowerW || simData.measuredPowerW).toFixed(3),
      unit: 'V',
      matchesFormula: aperiodicMode
        ? null
        : Math.abs(simData.measuredRmsV - Math.sqrt(simData.theoryPowerW)) < 0.03,
    },
    {
      id: 'bw',
      label: `Bandwidth (${bwDef})`,
      measured: simData.occupiedBwHz.toFixed(1),
      formula: (waveform === 'sum-of-tones' ? Math.max(f1Hz, f2Hz) : f1Hz).toFixed(1),
      unit: 'Hz',
      matchesFormula: null,
    },
  ];

  const observations = [
    aperiodicMode
      ? 'Windowing into a single pulse spreads discrete lines into a continuous spectral lobe with finite energy.'
      : `Periodic ${waveform} produces sharp lines at integer multiples of ${f1Hz} Hz; DC offset ${dcOffsetV.toFixed(2)} V appears at 0 Hz.`,
    waveform === 'sum-of-tones'
      ? `In the 3D view, the ${f1Hz} Hz and ${f2Hz} Hz sinusoids stand behind the composite waveform at their respective frequency planes.`
      : `Increasing DC offset from 0 V shifts the time waveform vertically and raises total power by A0² = ${(dcOffsetV * dcOffsetV).toFixed(2)} W.`,
    `Total normalized power P = ${simData.measuredPowerW.toFixed(3)} W splits cleanly across DC and each spectral tone.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
          Signal controls
        </h2>

        <div className="grid grid-cols-2 gap-1.5">
          {(['sum-of-tones', 'sinusoid', 'triangle', 'pulse'] as SignalWaveform[]).map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWaveform(w)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                waveform === w
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {w === 'sum-of-tones' ? 'Sum of tones' : w.charAt(0).toUpperCase() + w.slice(1)}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setAperiodicMode(false)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              !aperiodicMode
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
            }`}
          >
            Periodic (Power)
          </button>
          <button
            type="button"
            onClick={() => setAperiodicMode(true)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              aperiodicMode
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
            }`}
          >
            Aperiodic (Energy)
          </button>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Tone 1 frequency f1</span>
            <span className="font-mono tabular-nums font-medium">{f1Hz} Hz</span>
          </div>
          <input
            type="range"
            min={50}
            max={600}
            step={10}
            value={f1Hz}
            onChange={(e) => setF1Hz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Tone 1 amplitude A1</span>
            <span className="font-mono tabular-nums font-medium">{a1V.toFixed(2)} V</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={2.0}
            step={0.05}
            value={a1V}
            onChange={(e) => setA1V(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        {waveform === 'sum-of-tones' && (
          <>
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Tone 2 frequency f2</span>
                <span className="font-mono tabular-nums font-medium">{f2Hz} Hz</span>
              </div>
              <input
                type="range"
                min={100}
                max={900}
                step={10}
                value={f2Hz}
                onChange={(e) => setF2Hz(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Tone 2 amplitude A2</span>
                <span className="font-mono tabular-nums font-medium">{a2V.toFixed(2)} V</span>
              </div>
              <input
                type="range"
                min={0}
                max={2.0}
                step={0.05}
                value={a2V}
                onChange={(e) => setA2V(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </>
        )}

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">DC offset A0</span>
            <span className="font-mono tabular-nums font-medium">{dcOffsetV.toFixed(2)} V</span>
          </div>
          <input
            type="range"
            min={-1.0}
            max={1.0}
            step={0.05}
            value={dcOffsetV}
            onChange={(e) => setDcOffsetV(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div>
          <span className="block text-xs text-[var(--text-secondary)] mb-1.5">Bandwidth definition</span>
          <div className="grid grid-cols-3 gap-1">
            {(['3dB', '90pct', '99pct'] as BandwidthDefinition[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setBwDef(d)}
                className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                  bwDef === d
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {d === '3dB' ? '3 dB' : d === '90pct' ? '90% P' : '99% P'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Time Waveform x(t)"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'x(t)', role: 'message', samples: simData.samples }]}
            height={250}
          />
          <SpectrumPlot
            title="Magnitude Spectrum |X(f)|"
            freqHz={simData.freqHz}
            traces={[{ label: '|X(f)|', role: 'modulated', magValues: simData.magV }]}
            maxFreqHz={1600}
            bandwidthBracketHz={[0, simData.occupiedBwHz]}
            height={250}
          />
        </div>

        <Tone3DViewPlot
          title="3D Time-Frequency Decomposition (Tones Behind Composite Waveform)"
          dcOffsetV={dcOffsetV}
          tones={simData.toneLayers}
          durationMs={20}
          maxFreqHz={1000}
          height={290}
        />
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Signals and spectra"
      note="A signal has dual representations in time and frequency. Periodic waveforms repeat indefinitely with finite average power, whereas localized pulses decay with finite total energy."
      formulas={[
        { label: 'Sum of tones', tex: 'x(t) = A_0 + \\sum_{k=1}^{K} A_k \\cos(2\\pi f_k t + \\phi_k)' },
        { label: 'Power', tex: 'P = A_0^2 + \\frac{1}{2}\\sum_{k=1}^{K} A_k^2' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

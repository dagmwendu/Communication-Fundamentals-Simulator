import { useEffect, useMemo, useState } from 'react';
import { computeOneSidedSpectrum, planSampleRateHz } from '../../engine/dsp';
import {
  applyFrequencyDomainFilter,
  computeSamplePowerW,
  evaluateFilterAtFrequency,
  type FilterKind,
} from '../../engine/fundamentals';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BodePlot, OriginalVsRecoveredPlot, SpectrumPlot, TheoryCurvePlot, TimePlot } from '../plots';

export function SystemsFiltersPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [filterKind, setFilterKind] = useState<FilterKind>('lowpass');
  const [cutoffHz, setCutoffHz] = useState(900);
  const [centerHz, setCenterHz] = useState(1400);
  const [order, setOrder] = useState(3);
  const [ampTilt, setAmpTilt] = useState(0.5);
  const [phaseDistortion, setPhaseDistortion] = useState(1.2);
  const [pulseRateHz, setPulseRateHz] = useState(250);

  const handleReset = () => {
    setFilterKind('lowpass');
    setCutoffHz(900);
    setCenterHz(1400);
    setOrder(3);
    setAmpTilt(0.5);
    setPhaseDistortion(1.2);
    setPulseRateHz(250);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  const simData = useMemo(() => {
    const fs = planSampleRateHz(3500, 8, 16384);
    const n = 1024;
    const dt = 1 / fs;
    const timeAxisSec = new Float32Array(n);
    for (let i = 0; i < n; i++) timeAxisSec[i] = i * dt;

    // 1. Bode & group delay curve over [0, 3500 Hz]
    const bodeFreq: number[] = [];
    const magDb: number[] = [];
    const phaseDeg: number[] = [];
    const groupDelayMs: number[] = [];
    const flatDelayMs: number[] = [];
    const dfGrid = 25;

    for (let f = 0; f <= 3500; f += dfGrid) {
      const p = evaluateFilterAtFrequency(
        filterKind,
        f,
        cutoffHz,
        order,
        centerHz,
        ampTilt,
        phaseDistortion,
      );
      const pPrev = evaluateFilterAtFrequency(
        filterKind,
        Math.max(0, f - 5),
        cutoffHz,
        order,
        centerHz,
        ampTilt,
        phaseDistortion,
      );
      const pNext = evaluateFilterAtFrequency(
        filterKind,
        f + 5,
        cutoffHz,
        order,
        centerHz,
        ampTilt,
        phaseDistortion,
      );
      const dPhase = pNext.phaseRad - pPrev.phaseRad;
      const df = f < 5 ? 5 : 10;
      const gdMs = (-dPhase / (2 * Math.PI * df)) * 1000;

      bodeFreq.push(f);
      magDb.push(Math.max(-60, p.magDb));
      phaseDeg.push(p.phaseDeg);
      groupDelayMs.push(Math.max(-2, Math.min(8, gdMs)));
      flatDelayMs.push(0.8);
    }

    // 2. Single Gaussian-edged pulse for amplitude-only vs phase-only distortion comparison
    const singlePulse = new Float32Array(n);
    const tMid = (n * dt) / 2;
    const pulseTau = 0.0009;
    for (let i = 0; i < n; i++) {
      const u = (timeAxisSec[i] - tMid) / pulseTau;
      singlePulse[i] = Math.exp(-0.5 * u * u);
    }

    // Amplitude-only distorted pulse (ideal linear delay 0.8 ms + filter magnitude |H(f)|)
    const ampDistortedPulse = applyFrequencyDomainFilter(singlePulse, fs, (f) => {
      const ev = evaluateFilterAtFrequency(filterKind, f, cutoffHz, order, centerHz, ampTilt, 0);
      const idealLinPhase = -2 * Math.PI * f * 0.0008;
      return {
        re: ev.mag * Math.cos(idealLinPhase),
        im: ev.mag * Math.sin(idealLinPhase),
      };
    });

    // Phase-only distorted pulse (unit magnitude |H(f)|=1 + nonlinear cubic phase distortion)
    const phaseDistortedPulse = applyFrequencyDomainFilter(singlePulse, fs, (f) => {
      const ev = evaluateFilterAtFrequency(
        filterKind,
        f,
        cutoffHz,
        order,
        centerHz,
        0,
        phaseDistortion,
      );
      return {
        re: Math.cos(ev.phaseRad),
        im: Math.sin(ev.phaseRad),
      };
    });

    // Full linear system response H(f) on a periodic pulse train (demonstrates bandwidth smearing)
    const pulseTrainIn = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const ph = ((timeAxisSec[i] * pulseRateHz) % 1 + 1) % 1;
      pulseTrainIn[i] = ph < 0.22 ? 1.0 : 0.0;
    }
    const pulseTrainOut = applyFrequencyDomainFilter(pulseTrainIn, fs, (f) => {
      const ev = evaluateFilterAtFrequency(
        filterKind,
        f,
        cutoffHz,
        order,
        centerHz,
        ampTilt,
        phaseDistortion,
      );
      return {
        re: ev.mag * Math.cos(ev.phaseRad),
        im: ev.mag * Math.sin(ev.phaseRad),
      };
    });

    // Spectra of input vs output pulse train
    const bins = n >> 1;
    const specFreq = new Float32Array(bins);
    const inMag = new Float32Array(bins);
    const outMag = new Float32Array(bins);
    const dbScratch = new Float32Array(bins);
    const wRe = new Float32Array(n);
    const wIm = new Float32Array(n);
    computeOneSidedSpectrum(pulseTrainIn, fs, specFreq, inMag, dbScratch, wRe, wIm);
    computeOneSidedSpectrum(pulseTrainOut, fs, specFreq, outMag, dbScratch, wRe, wIm);

    // Check Y(f) = H(f)X(f) at the fundamental pulseRateHz
    const fundIdx = Math.max(1, Math.round((pulseRateHz / fs) * n));
    const measuredGainAtF0 = inMag[fundIdx] > 1e-6 ? outMag[fundIdx] / inMag[fundIdx] : 0;
    const theoryAtF0 = evaluateFilterAtFrequency(
      filterKind,
      pulseRateHz,
      cutoffHz,
      order,
      centerHz,
      ampTilt,
      phaseDistortion,
    ).mag;

    const inPowerW = computeSamplePowerW(pulseTrainIn);
    const outPowerW = computeSamplePowerW(pulseTrainOut);
    const maxGd = Math.max(...groupDelayMs);
    const minGd = Math.min(...groupDelayMs);

    return {
      timeAxisSec,
      bodeFreq,
      magDb,
      phaseDeg,
      groupDelayMs,
      flatDelayMs,
      singlePulse,
      ampDistortedPulse,
      phaseDistortedPulse,
      pulseTrainIn,
      pulseTrainOut,
      specFreq,
      inMag,
      outMag,
      measuredGainAtF0,
      theoryAtF0,
      inPowerW,
      outPowerW,
      groupDelaySpreadMs: maxGd - minGd,
    };
  }, [filterKind, cutoffHz, order, centerHz, ampTilt, phaseDistortion, pulseRateHz]);

  const readouts: ReadoutItem[] = [
    {
      id: 'transfer-gain',
      label: `Gain |Y(f0)| / |X(f0)| at ${pulseRateHz} Hz`,
      measured: simData.measuredGainAtF0.toFixed(3),
      formula: simData.theoryAtF0.toFixed(3),
      unit: 'V/V',
      definition: '|H(f0)| predicted from Bode response',
      matchesFormula: Math.abs(simData.measuredGainAtF0 - simData.theoryAtF0) <= 0.06,
    },
    {
      id: 'power-ratio',
      label: 'Output / Input Power',
      measured: ((simData.outPowerW / Math.max(1e-6, simData.inPowerW)) * 100).toFixed(1),
      formula: `${simData.outPowerW.toFixed(3)} / ${simData.inPowerW.toFixed(3)}`,
      unit: '%',
      definition: 'Energy transmitted through |H(f)|²',
      matchesFormula: null,
    },
    {
      id: 'gd-spread',
      label: 'Group Delay Variation Δτg',
      measured: simData.groupDelaySpreadMs.toFixed(2),
      formula: '0.00',
      unit: 'ms',
      definition: 'Distortionless target has Δτg = 0',
      matchesFormula: simData.groupDelaySpreadMs < 0.35,
      toleranceNote: 'Non-constant delay disperses edges',
    },
    {
      id: 'cutoff',
      label: filterKind === 'bandpass' ? 'Passband Width B' : 'Filter Cutoff fc',
      measured: cutoffHz.toFixed(0),
      formula: cutoffHz.toFixed(0),
      unit: 'Hz',
      definition: filterKind === 'bandpass' ? `Centered at ${centerHz} Hz` : `Order n = ${order}`,
      matchesFormula: true,
    },
  ];

  const observations = [
    `Multiplying X(f) by H(f) scales the fundamental tone at ${pulseRateHz} Hz by |H(${pulseRateHz} Hz)| = ${simData.theoryAtF0.toFixed(2)} and attenuates higher harmonics.`,
    cutoffHz < pulseRateHz * 2.5
      ? `Narrowing bandwidth to ${cutoffHz} Hz smears adjacent pulses together in the pulse train because sharp edges require higher harmonics.`
      : `Bandwidth ${cutoffHz} Hz passes multiple pulse-train harmonics, keeping individual pulses crisp.`,
    `Amplitude distortion reduces peak height symmetrically while nonlinear phase distortion (β = ${phaseDistortion.toFixed(1)}) skews the pulse asymmetrically with trailing ripples.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
          Filter & distortion controls
        </h2>

        <div className="grid grid-cols-3 gap-1.5">
          {(['lowpass', 'bandpass', 'custom'] as FilterKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilterKind(k)}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                filterKind === k
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {k === 'lowpass' ? 'Low-pass' : k === 'bandpass' ? 'Band-pass' : 'Custom'}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">
              {filterKind === 'bandpass' ? 'Passband width B' : 'Cutoff bandwidth fc'}
            </span>
            <span className="font-mono tabular-nums font-medium">{cutoffHz} Hz</span>
          </div>
          <input
            type="range"
            min={150}
            max={2500}
            step={50}
            value={cutoffHz}
            onChange={(e) => setCutoffHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        {filterKind === 'bandpass' && (
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Center frequency f0</span>
              <span className="font-mono tabular-nums font-medium">{centerHz} Hz</span>
            </div>
            <input
              type="range"
              min={500}
              max={2200}
              step={50}
              value={centerHz}
              onChange={(e) => setCenterHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        )}

        {filterKind === 'custom' && (
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Passband amplitude tilt</span>
              <span className="font-mono tabular-nums font-medium">{ampTilt.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={-0.6}
              max={1.0}
              step={0.1}
              value={ampTilt}
              onChange={(e) => setAmpTilt(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        )}

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Filter order n</span>
            <span className="font-mono tabular-nums font-medium">{order}</span>
          </div>
          <input
            type="range"
            min={1}
            max={6}
            step={1}
            value={order}
            onChange={(e) => setOrder(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Nonlinear phase distortion β</span>
            <span className="font-mono tabular-nums font-medium">{phaseDistortion.toFixed(1)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={3.5}
            step={0.1}
            value={phaseDistortion}
            onChange={(e) => setPhaseDistortion(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Pulse-train rate</span>
            <span className="font-mono tabular-nums font-medium">{pulseRateHz} Hz</span>
          </div>
          <input
            type="range"
            min={100}
            max={600}
            step={25}
            value={pulseRateHz}
            onChange={(e) => setPulseRateHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      </div>

      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <BodePlot
            title="Filter Frequency Response H(f)"
            freqHz={simData.bodeFreq}
            magnitudeDb={simData.magDb}
            phaseDeg={simData.phaseDeg}
            cutoffHz={filterKind === 'bandpass' ? centerHz : cutoffHz}
            height={235}
          />
          <TheoryCurvePlot
            title="Group Delay τg(f) vs Distortionless Constant"
            xLabel="Frequency (Hz)"
            yLabel="Group delay (ms)"
            xUnit="Hz"
            yUnit="ms"
            series={[
              { label: 'Actual τg(f)', role: 'modulated', x: simData.bodeFreq, y: simData.groupDelayMs },
              {
                label: 'Distortionless (0.8 ms)',
                role: 'theory',
                x: simData.bodeFreq,
                y: simData.flatDelayMs,
                dashed: true,
              },
            ]}
            xRange={[0, 3500]}
            yRange={[-1, 6]}
            height={235}
          />
        </div>

        <SpectrumPlot
          title="Spectrum Multiplication Y(f) = H(f)X(f)"
          freqHz={simData.specFreq}
          traces={[
            { label: 'Input |X(f)|', role: 'message', magValues: simData.inMag, dashed: true },
            { label: 'Output |Y(f)|', role: 'recovered', magValues: simData.outMag },
          ]}
          maxFreqHz={3000}
          height={220}
        />

        <OriginalVsRecoveredPlot
          title="Pulse Train Smearing Under Limited Bandwidth"
          timeAxisSec={simData.timeAxisSec}
          originalSamples={simData.pulseTrainIn}
          recoveredSamples={simData.pulseTrainOut}
          height={225}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Amplitude Distortion Only (Linear Phase)"
            timeAxisSec={simData.timeAxisSec}
            traces={[
              { label: 'Input pulse', role: 'theory', samples: simData.singlePulse, dashed: true },
              { label: 'Amplitude-filtered', role: 'modulated', samples: simData.ampDistortedPulse },
            ]}
            yRangeV={[-0.4, 1.3]}
            height={220}
          />
          <TimePlot
            title="Phase Distortion Only (Flat |H(f)| = 1)"
            timeAxisSec={simData.timeAxisSec}
            traces={[
              { label: 'Input pulse', role: 'theory', samples: simData.singlePulse, dashed: true },
              { label: 'Phase-dispersed', role: 'recovered', samples: simData.phaseDistortedPulse },
            ]}
            yRangeV={[-0.4, 1.3]}
            height={220}
          />
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Systems and filters"
      note="A linear time-invariant filter shapes a signal by multiplying its spectrum by H(f). Distortionless transmission requires flat passband gain and constant group delay; violating either smears pulses."
      formulas={[
        { label: 'LTI output', tex: 'Y(f)=H(f)X(f)' },
        { label: 'Distortionless', tex: 'H(f)=K e^{-j2\\pi f t_d}' },
        { label: 'Group delay', tex: '\\tau_g(f)=-\\frac{1}{2\\pi}\\frac{d\\angle H(f)}{df}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

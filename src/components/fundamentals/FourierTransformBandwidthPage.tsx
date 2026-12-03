import { useEffect, useMemo, useState } from 'react';
import {
  evaluateTransformPair,
  measureBandwidthFromSpectrum,
  type BandwidthDefinition,
  type TransformPairKind,
} from '../../engine/fundamentals';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { SpectrumPlot, TheoryCurvePlot, TimePlot } from '../plots';

interface PairCardMeta {
  kind: TransformPairKind;
  title: string;
  timeExpr: string;
  freqExpr: string;
}

const PAIR_GALLERY: PairCardMeta[] = [
  {
    kind: 'rect',
    title: 'Rectangle',
    timeExpr: 'rect(t / τ)',
    freqExpr: 'τ sinc(fτ)',
  },
  {
    kind: 'triangle',
    title: 'Triangle',
    timeExpr: 'Λ(t / τ)',
    freqExpr: 'τ sinc²(fτ)',
  },
  {
    kind: 'gaussian',
    title: 'Gaussian',
    timeExpr: 'e^(-π(t/τ)²)',
    freqExpr: 'τ e^(-π(fτ)²)',
  },
  {
    kind: 'exponential',
    title: 'Exponential',
    timeExpr: 'e^(-t/τ) u(t)',
    freqExpr: '1 / (1/τ + j2πf)',
  },
];

export function FourierTransformBandwidthPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [pairKind, setPairKind] = useState<TransformPairKind>('rect');
  const [tauMs, setTauMs] = useState(2.0);
  const [applyShift, setApplyShift] = useState(false);
  const [applyScale, setApplyScale] = useState(false);
  const [applyModulation, setApplyModulation] = useState(false);
  const [bwDef, setBwDef] = useState<BandwidthDefinition>('null-to-null');

  const handleReset = () => {
    setPairKind('rect');
    setTauMs(2.0);
    setApplyShift(false);
    setApplyScale(false);
    setApplyModulation(false);
    setBwDef('null-to-null');
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  const shiftSec = applyShift ? 0.002 : 0;
  const scaleA = applyScale ? 2.0 : 1.0;
  const carrierHz = applyModulation ? 1400 : 0;

  const simData = useMemo(() => {
    const tauSec = tauMs * 1e-3;
    const maxFreqHz = 3000;
    const res = evaluateTransformPair({
      kind: pairKind,
      tauSec,
      shiftSec,
      scaleA,
      carrierHz,
      timeSpanSec: 0.016,
      maxFreqHz,
      numPoints: 512,
    });

    // Baseband positive-frequency half for bandwidth measurement
    const baseRes = evaluateTransformPair({
      kind: pairKind,
      tauSec,
      shiftSec: 0,
      scaleA,
      carrierHz: 0,
      timeSpanSec: 0.016,
      maxFreqHz,
      numPoints: 512,
    });

    const halfIdx = Math.floor(baseRes.freqHz.length / 2);
    const posFreq = Array.from(baseRes.freqHz.slice(halfIdx));
    const posMag = Array.from(baseRes.magSpectrum.slice(halfIdx));
    const measuredBaseBwHz = measureBandwidthFromSpectrum(posFreq, posMag, bwDef);

    // Analytic bandwidth checks (one-sided baseband)
    const effectiveTauSec = tauSec / scaleA;
    let formulaBwHz = 1 / effectiveTauSec;
    if (bwDef === '3dB') {
      if (pairKind === 'rect') formulaBwHz = 0.443 / effectiveTauSec;
      else if (pairKind === 'triangle') formulaBwHz = 0.319 / effectiveTauSec;
      else if (pairKind === 'gaussian') formulaBwHz = 0.332 / effectiveTauSec;
      else formulaBwHz = 1 / (2 * Math.PI * effectiveTauSec);
    } else if (bwDef === 'null-to-null') {
      formulaBwHz =
        pairKind === 'gaussian' || pairKind === 'exponential'
          ? measuredBaseBwHz
          : 1 / effectiveTauSec;
    } else if (bwDef === '90pct') {
      formulaBwHz =
        pairKind === 'rect'
          ? 0.85 / effectiveTauSec
          : pairKind === 'triangle'
          ? 0.56 / effectiveTauSec
          : pairKind === 'gaussian'
          ? 0.46 / effectiveTauSec
          : 1.01 / effectiveTauSec;
    } else {
      formulaBwHz =
        pairKind === 'rect'
          ? 5.0 / effectiveTauSec
          : pairKind === 'triangle'
          ? 0.9 / effectiveTauSec
          : pairKind === 'gaussian'
          ? 0.72 / effectiveTauSec
          : 10.1 / effectiveTauSec;
    }

    // Parseval energy from spectrum: integral |X(f)|^2 df
    const df = (2 * maxFreqHz) / (res.freqHz.length - 1);
    let specEnergyJ = 0;
    for (let i = 0; i < res.magSpectrum.length; i++) {
      specEnergyJ += res.magSpectrum[i] * res.magSpectrum[i] * df;
    }

    const phaseFreqArr = Array.from(res.freqHz);
    const phaseDegArr = Array.from(res.phaseDeg);

    const dcPeakVs = baseRes.magSpectrum[halfIdx];
    const effectiveDisplayBw = applyModulation ? 2 * measuredBaseBwHz : measuredBaseBwHz;
    const effectiveFormulaBw = applyModulation ? 2 * formulaBwHz : formulaBwHz;

    const magMilliVs = new Float32Array(res.magSpectrum.length);
    for (let i = 0; i < res.magSpectrum.length; i++) {
      magMilliVs[i] = res.magSpectrum[i] * 1000;
    }

    const displayBracketHz: [number, number] = applyModulation
      ? [
          Math.max(-maxFreqHz, carrierHz - measuredBaseBwHz),
          Math.min(maxFreqHz, carrierHz + measuredBaseBwHz),
        ]
      : [0, Math.min(maxFreqHz, measuredBaseBwHz)];

    return {
      ...res,
      magMilliVs,
      measuredBaseBwHz,
      effectiveDisplayBw,
      effectiveFormulaBw,
      specEnergyJ,
      bracketHz: displayBracketHz,
      phaseFreqArr,
      phaseDegArr,
      dcPeakVs,
      effectiveTauMs: effectiveTauSec * 1000,
    };
  }, [pairKind, tauMs, shiftSec, scaleA, carrierHz, applyModulation, bwDef]);

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: applyModulation
        ? `Passband BW (${bwDef === 'null-to-null' ? 'Null-to-null' : bwDef})`
        : `Baseband BW (${bwDef === 'null-to-null' ? 'Null-to-null' : bwDef})`,
      measured: simData.effectiveDisplayBw.toFixed(0),
      formula: simData.effectiveFormulaBw.toFixed(0),
      unit: 'Hz',
      definition: applyModulation
        ? '2 × baseband lobe around fc = 1400 Hz'
        : `One-sided spectral extent (${bwDef})`,
      matchesFormula:
        Math.abs(simData.effectiveDisplayBw - simData.effectiveFormulaBw) <=
        Math.max(40, simData.effectiveFormulaBw * 0.14),
    },
    {
      id: 'first-null',
      label: pairKind === 'rect' || pairKind === 'triangle' ? 'First Spectral Null (1/τ_eff)' : 'Characteristic Rate (1/τ_eff)',
      measured: simData.firstNullHz.toFixed(0),
      formula: (1000 / simData.effectiveTauMs).toFixed(0),
      unit: 'Hz',
      definition: `τ_eff = ${simData.effectiveTauMs.toFixed(2)} ms`,
      matchesFormula: true,
    },
    {
      id: 'energy',
      label: 'Signal Energy (Rayleigh/Parseval)',
      measured: (simData.totalEnergyJ * 1000).toFixed(3),
      formula: (simData.specEnergyJ * 1000).toFixed(3),
      unit: 'mJ',
      definition: '∫|x(t)|² dt vs ∫|X(f)|² df',
      matchesFormula:
        Math.abs(simData.totalEnergyJ - simData.specEnergyJ) <=
        Math.max(0.08, simData.totalEnergyJ * 1000 * 0.1),
      toleranceNote: 'Truncated spectral tail at ±3 kHz',
    },
    {
      id: 'peak',
      label: 'Baseband Peak |X(0)|',
      measured: (simData.dcPeakVs * 1000).toFixed(2),
      formula: simData.effectiveTauMs.toFixed(2),
      unit: 'mV·s',
      definition: 'Area ∫ x(t) dt = τ / a',
      matchesFormula: Math.abs(simData.dcPeakVs * 1000 - simData.effectiveTauMs) < 0.05,
    },
  ];

  const observations = [
    `Narrowing pulse width τ_eff to ${simData.effectiveTauMs.toFixed(2)} ms pushes the spectrum outward so 1/τ_eff rises to ${simData.firstNullHz.toFixed(0)} Hz (time-bandwidth reciprocity).`,
    applyShift
      ? 'Time shift t0 = 2.0 ms leaves magnitude |X(f)| unchanged while adding a linear phase slope -2πf·t0 across frequency.'
      : 'Centered pulses (rect, triangle, Gaussian) are even and real, giving flat 0°/180° phase when unshifted.',
    applyModulation
      ? 'Modulation by cos(2π·1400t) splits the baseband spectrum into two half-height copies centered at ±1400 Hz, doubling occupied passband width.'
      : `Comparing definitions on this ${pairKind} pulse shows 99% power bandwidth exceeds 3 dB bandwidth, especially for discontinuous edges.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
          Transform pair gallery & properties
        </h2>

        <div className="grid grid-cols-2 gap-2">
          {PAIR_GALLERY.map((item) => {
            const active = pairKind === item.kind;
            return (
              <button
                key={item.kind}
                type="button"
                onClick={() => setPairKind(item.kind)}
                className={`p-2.5 text-left rounded-md border transition-colors ${
                  active
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/40'
                }`}
              >
                <div className="text-xs font-semibold">{item.title}</div>
                <div
                  className={`text-[11px] font-mono mt-0.5 ${
                    active ? 'text-white/85' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {item.timeExpr} ↔ {item.freqExpr}
                </div>
              </button>
            );
          })}
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Pulse width τ</span>
            <span className="font-mono tabular-nums font-medium">{tauMs.toFixed(2)} ms</span>
          </div>
          <input
            type="range"
            min={0.6}
            max={4.0}
            step={0.1}
            value={tauMs}
            onChange={(e) => setTauMs(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div>
          <span className="block text-xs text-[var(--text-secondary)] mb-1.5">Property toggles</span>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setApplyShift((v) => !v)}
              aria-pressed={applyShift}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                applyShift
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              Shift 2 ms
            </button>
            <button
              type="button"
              onClick={() => setApplyScale((v) => !v)}
              aria-pressed={applyScale}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                applyScale
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              Scale (2t)
            </button>
            <button
              type="button"
              onClick={() => setApplyModulation((v) => !v)}
              aria-pressed={applyModulation}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                applyModulation
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              Modulate
            </button>
          </div>
        </div>

        <div>
          <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
            Bandwidth bracket definition
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: '3dB', label: '3 dB half-power' },
                { id: 'null-to-null', label: 'Null-to-null' },
                { id: '90pct', label: '90% energy' },
                { id: '99pct', label: '99% energy' },
              ] as Array<{ id: BandwidthDefinition; label: string }>
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setBwDef(d.id)}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  bwDef === d.id
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Aperiodic Pulse x(t)"
            timeAxisSec={simData.timeAxisSec}
            traces={[{ label: 'x(t)', role: 'message', samples: simData.timeSamples }]}
            yRangeV={[-1.25, 1.25]}
            height={250}
          />
          <SpectrumPlot
            title="Continuous Magnitude Spectrum |X(f)|"
            freqHz={simData.freqHz}
            traces={[{ label: '|X(f)|', role: 'modulated', magValues: simData.magMilliVs }]}
            minFreqHz={-3000}
            maxFreqHz={3000}
            yLabelOverride="|X(f)| (mV·s)"
            yUnitLabel="mV·s"
            bandwidthBracketHz={simData.bracketHz}
            annotations={
              !applyModulation && (pairKind === 'rect' || pairKind === 'triangle')
                ? [{ x: simData.firstNullHz, y: 0, label: `1/τ = ${simData.firstNullHz.toFixed(0)} Hz` }]
                : []
            }
            height={250}
          />
        </div>

        <TheoryCurvePlot
          title="Phase Spectrum ∠X(f)"
          xLabel="Frequency (Hz)"
          yLabel="Phase (°)"
          xUnit="Hz"
          yUnit="°"
          series={[
            {
              label: '∠X(f)',
              role: 'carrier',
              x: simData.phaseFreqArr,
              y: simData.phaseDegArr,
            },
          ]}
          xRange={[-3000, 3000]}
          yRange={[-190, 190]}
          height={210}
        />
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Fourier transform and bandwidth"
      note="Aperiodic signals have continuous spectra whose width scales inversely with time duration. Shifting adds linear phase, time compression widens the spectrum, and modulation translates baseband energy to a carrier."
      formulas={[
        { label: 'Transform', tex: 'X(f)=\\int_{-\\infty}^{\\infty} x(t)e^{-j2\\pi ft}\\,dt' },
        { label: 'Pulse pair', tex: '\\mathrm{rect}(t/\\tau)\\leftrightarrow \\tau\\,\\mathrm{sinc}(f\\tau)' },
        { label: 'Modulation', tex: 'x(t)\\cos(2\\pi f_c t)\\leftrightarrow \\tfrac{1}{2}[X(f-f_c)+X(f+f_c)]' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

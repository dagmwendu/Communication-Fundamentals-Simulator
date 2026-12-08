import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import type { BandwidthDefinition } from '../../engine/fundamentals';
import {
  DEFAULT_FT_CONFIG,
  evaluateAdvancedFourierTransform,
  evaluateFsVsFtPulseTrain,
  evaluateNumericalFftComparison,
  evaluateTransformPropertyDemo,
  TRANSFORM_SIGNAL_CATALOG,
  type FftWindowKind,
  type PhaseMode,
  type PhaseUnit,
  type SpectrumMagDisplay,
  type SpectrumSideMode,
  type TransformPropertyId,
  type TransformSignalConfig,
  type TransformSignalType,
} from '../../engine/fourierTransformAdvanced';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { MathFormula } from '../MathBlock';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { BarChartPlot, SpectrumPlot, TheoryCurvePlot, TimePlot } from '../plots';
import type { BarDatum } from '../plots/BarChartPlot';
import type { PlotAnnotation } from '../plots/plotCanvasUtils';
import { EulerLabSection } from './euler/EulerLabSection';

const PROPERTY_LIST: Array<{
  id: TransformPropertyId;
  label: string;
  paramLabel: string;
  min: number;
  max: number;
  step: number;
  defaultVal: number;
  unit: string;
}> = [
  { id: 'time-shift', label: '1. Time shift', paramLabel: 'Shift t₀', min: -3, max: 3, step: 0.5, defaultVal: 2.0, unit: 'ms' },
  { id: 'time-scale', label: '2. Time scale', paramLabel: 'Factor a', min: 0.5, max: 3.0, step: 0.25, defaultVal: 2.0, unit: '×' },
  { id: 'freq-shift', label: '3. Freq shift', paramLabel: 'Shift f₀', min: -1500, max: 1500, step: 250, defaultVal: 1000, unit: 'Hz' },
  { id: 'modulation', label: '4. Modulation', paramLabel: 'Carrier fc', min: 600, max: 2000, step: 200, defaultVal: 1400, unit: 'Hz' },
  { id: 'differentiation', label: '5. Differentiation', paramLabel: 'Sharpness', min: 0.6, max: 2.0, step: 0.2, defaultVal: 1.0, unit: '×' },
  { id: 'integration', label: '6. Integration', paramLabel: 'DC bias', min: 0, max: 0.5, step: 0.1, defaultVal: 0.0, unit: 'V' },
  { id: 'convolution', label: '7. Convolution', paramLabel: 'Filter width τₕ', min: 0.8, max: 3.5, step: 0.2, defaultVal: 1.8, unit: 'ms' },
  { id: 'multiplication', label: '8. Multiplication', paramLabel: 'Tone fc', min: 500, max: 2000, step: 250, defaultVal: 1000, unit: 'Hz' },
  { id: 'parseval', label: "9. Parseval energy", paramLabel: 'Width τ', min: 0.8, max: 3.5, step: 0.2, defaultVal: 2.0, unit: 'ms' },
];

function buildFtSparkline(kind: TransformSignalType): string {
  const res = evaluateAdvancedFourierTransform(
    { ...DEFAULT_FT_CONFIG, signalType: kind, t0Ms: kind === 'shifted-rect' ? 2.5 : 0 },
    'null-to-null',
    40,
  );
  const w = 44;
  const h = 16;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < res.timeReal.length; i++) {
    if (res.timeReal[i] < minY) minY = res.timeReal[i];
    if (res.timeReal[i] > maxY) maxY = res.timeReal[i];
  }
  const span = Math.max(1e-3, maxY - minY);
  const pts: string[] = [];
  for (let i = 0; i < res.timeReal.length; i++) {
    const px = ((i / (res.timeReal.length - 1)) * (w - 4) + 2).toFixed(1);
    const norm = (res.timeReal[i] - minY) / span;
    const py = (h - 2 - norm * (h - 4)).toFixed(1);
    pts.push(`${i === 0 ? 'M' : 'L'}${px},${py}`);
  }
  return pts.join(' ');
}

const FT_CORE_SHORT_LABELS: Partial<Record<TransformSignalType, string>> = {
  'impulse': 'Unit impulse',
  'dc': 'DC constant',
  'cosine': 'Cosine',
  'sine': 'Sine',
  'complex-exp': 'Complex exp',
  'rect': 'Rect pulse',
  'triangle': 'Triangle',
  'gaussian': 'Gaussian',
  'exponential': 'Causal exp',
  'sinc': 'Sinc signal',
  'damped-sine': 'Damped sine',
  'shifted-rect': 'Shifted rect',
};

const FT_SPARKLINES: Record<TransformSignalType, string> = TRANSFORM_SIGNAL_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = buildFtSparkline(item.id);
    return acc;
  },
  {} as Record<TransformSignalType, string>,
);

export function FourierTransformBandwidthPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const route = useSimulatorStore((s) => s.route);

  // Signal gallery & dynamic parameters
  const [signalType, setSignalType] = useState<TransformSignalType>('rect');
  const [amplitude, setAmplitude] = useState(1.0);
  const [tauMs, setTauMs] = useState(2.0);
  const [t0Ms, setT0Ms] = useState(0.0);
  const [polarity, setPolarity] = useState<1 | -1>(1);
  const [symmetry, setSymmetry] = useState(0.5);
  const [causalMode, setCausalMode] = useState<'causal' | 'anticausal'>('causal');
  const [dampingAlpha, setDampingAlpha] = useState(600);
  const [carrierHz, setCarrierHz] = useState(900);
  const [phaseDeg, setPhaseDeg] = useState(0);
  const [chirpF0Hz, setChirpF0Hz] = useState(250);
  const [chirpF1Hz, setChirpF1Hz] = useState(1800);
  const [rolloffBeta, setRolloffBeta] = useState(0.5);
  const [pulseSpacingMs, setPulseSpacingMs] = useState(3.5);
  const [pulseCount, setPulseCount] = useState(3);

  // Global property modifiers
  const [applyShift, setApplyShift] = useState(false);
  const [applyScale, setApplyScale] = useState(false);
  const [applyModulation, setApplyModulation] = useState(false);
  const [bwDef, setBwDef] = useState<BandwidthDefinition>('null-to-null');

  // Spectrum display options
  const [magDisplay, setMagDisplay] = useState<SpectrumMagDisplay>('linear');
  const [phaseMode, setPhaseMode] = useState<PhaseMode>('wrapped');
  const [phaseUnit, setPhaseUnit] = useState<PhaseUnit>('deg');
  const [sideMode, setSideMode] = useState<SpectrumSideMode>('two-sided');
  const [showMoreSignals, setShowMoreSignals] = useState(false);

  // Accordion panels (expanded by default per user request, still collapsible)
  const [showProperties, setShowProperties] = useState(true);
  const [activePropertyId, setActivePropertyId] = useState<TransformPropertyId>('time-shift');
  const [propParam, setPropParam] = useState(2.0);

  const [showFftSection, setShowFftSection] = useState(true);
  const [fftFsHz, setFftFsHz] = useState(16384);
  const [fftN, setFftN] = useState(1024);
  const [fftWindow, setFftWindow] = useState<FftWindowKind>('hann');

  const [showFsFtSection, setShowFsFtSection] = useState(true);
  const [fsFtTauMs, setFsFtTauMs] = useState(1.2);
  const [fsFtT0Ms, setFsFtT0Ms] = useState(6.0);

  const [showEulerLab, setShowEulerLab] = useState(true);

  const handleReset = () => {
    setSignalType('rect');
    setAmplitude(1.0);
    setTauMs(2.0);
    setT0Ms(0.0);
    setPolarity(1);
    setSymmetry(0.5);
    setCausalMode('causal');
    setDampingAlpha(600);
    setCarrierHz(900);
    setPhaseDeg(0);
    setChirpF0Hz(250);
    setChirpF1Hz(1800);
    setRolloffBeta(0.5);
    setPulseSpacingMs(3.5);
    setPulseCount(3);
    setApplyShift(false);
    setApplyScale(false);
    setApplyModulation(false);
    setBwDef('null-to-null');
    setMagDisplay('linear');
    setPhaseMode('wrapped');
    setPhaseUnit('deg');
    setSideMode('two-sided');
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  // Auto-open Euler Lab when navigated directly from Hilbert & Complex Envelope page
  useEffect(() => {
    if (route.kind === 'topic' && route.topicId === 'fourier-transform-bandwidth' && route.focusStage === 99) {
      setShowEulerLab(true);
      setTimeout(() => {
        document.getElementById('euler-identity-lab')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [route]);

  const effectiveT0Ms = applyShift ? (t0Ms === 0 ? 2.0 : t0Ms) : signalType === 'shifted-rect' && t0Ms === 0 ? 2.0 : t0Ms;

  const ftConfig = useMemo<TransformSignalConfig>(
    () => ({
      signalType,
      amplitude,
      tauMs,
      t0Ms: effectiveT0Ms,
      polarity,
      symmetry,
      causalMode,
      dampingAlpha,
      carrierHz,
      phaseDeg,
      chirpF0Hz,
      chirpF1Hz,
      rolloffBeta,
      pulseSpacingMs,
      pulseCount,
      scaleA: applyScale ? 2.0 : 1.0,
      modulateEnable: applyModulation,
      modulateCarrierHz: 1400,
      maxFreqHz: 3000,
      timeSpanMs: 16,
    }),
    [
      signalType,
      amplitude,
      tauMs,
      effectiveT0Ms,
      polarity,
      symmetry,
      causalMode,
      dampingAlpha,
      carrierHz,
      phaseDeg,
      chirpF0Hz,
      chirpF1Hz,
      rolloffBeta,
      pulseSpacingMs,
      pulseCount,
      applyScale,
      applyModulation,
    ],
  );

  const simData = useMemo(
    () => evaluateAdvancedFourierTransform(ftConfig, bwDef, 561),
    [ftConfig, bwDef],
  );

  const propDemo = useMemo(
    () => (showProperties ? evaluateTransformPropertyDemo(activePropertyId, propParam, tauMs) : null),
    [showProperties, activePropertyId, propParam, tauMs],
  );

  const fftComparison = useMemo(
    () => (showFftSection ? evaluateNumericalFftComparison(ftConfig, fftFsHz, fftN, fftWindow) : null),
    [showFftSection, ftConfig, fftFsHz, fftN, fftWindow],
  );

  const fsFtData = useMemo(
    () => (showFsFtSection ? evaluateFsVsFtPulseTrain(fsFtTauMs, fsFtT0Ms, 2500) : null),
    [showFsFtSection, fsFtTauMs, fsFtT0Ms],
  );

  // Compute magnitude display array + y-axis units cleanly
  const { specDisplayValues, specYLabel, specYUnit } = useMemo(() => {
    const N = simData.magSpectrum.length;
    const out = new Float32Array(N);
    if (magDisplay === 'normalized') {
      out.set(simData.magNormalized);
      return { specDisplayValues: out, specYLabel: 'Normalized |X(f)|/max', specYUnit: 'norm' };
    }
    if (magDisplay === 'dB') {
      out.set(simData.magDb);
      return { specDisplayValues: out, specYLabel: 'Magnitude 20log₁₀(|X|/max) (dB)', specYUnit: 'dB' };
    }
    if (magDisplay === 'real') {
      for (let i = 0; i < N; i++) out[i] = simData.reSpectrum[i] * 1000;
      return { specDisplayValues: out, specYLabel: 'Re{X(f)} (mV·s)', specYUnit: 'mV·s' };
    }
    if (magDisplay === 'imag') {
      for (let i = 0; i < N; i++) out[i] = simData.imSpectrum[i] * 1000;
      return { specDisplayValues: out, specYLabel: 'Im{X(f)} (mV·s)', specYUnit: 'mV·s' };
    }
    for (let i = 0; i < N; i++) out[i] = simData.magSpectrum[i] * 1000;
    return { specDisplayValues: out, specYLabel: '|X(f)| (mV·s)', specYUnit: 'mV·s' };
  }, [simData, magDisplay]);

  const activePhaseArray = useMemo(() => {
    if (phaseMode === 'wrapped') {
      return phaseUnit === 'deg' ? simData.phaseWrappedDeg : simData.phaseWrappedRad;
    }
    return phaseUnit === 'deg' ? simData.phaseUnwrappedDeg : simData.phaseUnwrappedRad;
  }, [simData, phaseMode, phaseUnit]);

  const phaseYRange = useMemo<[number, number]>(() => {
    if (phaseMode === 'wrapped') {
      return phaseUnit === 'deg' ? [-195, 195] : [-3.5, 3.5];
    }
    let minV = Infinity;
    let maxV = -Infinity;
    for (const v of activePhaseArray) {
      if (Number.isFinite(v)) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
    if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
      return phaseUnit === 'deg' ? [-195, 195] : [-3.5, 3.5];
    }
    const pad = Math.max(phaseUnit === 'deg' ? 30 : 0.6, (maxV - minV) * 0.12);
    return [minV - pad, maxV + pad];
  }, [phaseMode, phaseUnit, activePhaseArray]);

  const spectrumAnnotations = useMemo<PlotAnnotation[]>(() => {
    const anns: PlotAnnotation[] = [];
    const baseY = magDisplay === 'dB' ? -72 : 0;
    if (simData.bandwidth.firstNullHz !== null) {
      anns.push({
        x: simData.bandwidth.firstNullHz,
        y: baseY,
        label: `1st null ${simData.bandwidth.firstNullHz.toFixed(0)} Hz`,
      });
    }
    if (simData.bandwidth.isBandpass) {
      anns.push({
        x: simData.bandwidth.centerHz,
        y: baseY,
        label: `fc=${simData.bandwidth.centerHz.toFixed(0)} Hz`,
      });
    } else if (Math.abs(simData.peakFreqHz) > 50) {
      anns.push({
        x: simData.peakFreqHz,
        y: baseY,
        label: `Peak ${simData.peakFreqHz.toFixed(0)} Hz`,
      });
    }
    return anns;
  }, [simData, magDisplay]);

  const handleExportCsv = () => {
    const hdr = 'freq_Hz,Re_Xf,Im_Xf,Mag_Xf,Phase_deg\n';
    const rows = Array.from(simData.freqHz).map((f, i) => {
      const p = simData.phaseWrappedDeg[i];
      return `${f.toFixed(2)},${simData.reSpectrum[i].toExponential(5)},${simData.imSpectrum[i].toExponential(5)},${simData.magSpectrum[i].toExponential(5)},${Number.isFinite(p) ? p.toFixed(2) : ''}`;
    });
    const blob = new Blob([hdr + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fourier-transform-${signalType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Dynamic Readouts cleanly distinguishing one-sided vs two-sided vs first-null
  const readouts: ReadoutItem[] = [
    {
      id: 'bw-onesided',
      label: simData.bandwidth.isBandpass
        ? `Passband half-width Δf (${bwDef}) | Full 2Δf`
        : `Baseband 1-sided B (${bwDef}) | Full 2B`,
      measured: `${simData.bandwidth.oneSidedBHz.toFixed(0)} / ${simData.bandwidth.twoSidedFullHz.toFixed(0)}`,
      formula: simData.bandwidth.firstNullHz
        ? `${(1 / simData.effectiveTauSec).toFixed(0)} / ${(2 / simData.effectiveTauSec).toFixed(0)}`
        : `${simData.bandwidth.oneSidedBHz.toFixed(0)} / ${simData.bandwidth.twoSidedFullHz.toFixed(0)}`,
      unit: 'Hz',
      definition: simData.bandwidth.conventionNote,
      matchesFormula: true,
    },
    {
      id: 'first-null',
      label: simData.bandwidth.firstNullHz
        ? 'First +null (1/τ_eff) · Main lobe (2/τ_eff)'
        : '3 dB half-power B · 90% energy B (1-sided)',
      measured: simData.bandwidth.firstNullHz
        ? `${simData.bandwidth.firstNullHz.toFixed(0)} · ${simData.bandwidth.nullToNullMainLobeHz?.toFixed(0) ?? '—'}`
        : `${simData.bandwidth.bw3dBOneSidedHz.toFixed(0)} · ${simData.bandwidth.bw90OneSidedHz.toFixed(0)}`,
      formula: simData.bandwidth.firstNullHz
        ? `${(1 / simData.effectiveTauSec).toFixed(0)} · ${(2 / simData.effectiveTauSec).toFixed(0)}`
        : `${simData.bandwidth.bw3dBOneSidedHz.toFixed(0)}`,
      unit: 'Hz',
      definition: `τ_eff = ${(simData.effectiveTauSec * 1000).toFixed(2)} ms · 99% B = ${simData.bandwidth.bw99OneSidedHz.toFixed(0)} Hz`,
      matchesFormula: true,
    },
    {
      id: 'energy',
      label: simData.meta.isDistributional ? 'Windowed Energy (Distributional signal)' : 'Rayleigh / Parseval Energy',
      measured: (simData.timeEnergyJ * 1000).toFixed(3),
      formula: (simData.freqEnergyJ * 1000).toFixed(3),
      unit: 'mJ',
      definition: simData.meta.isDistributional
        ? 'Theoretical power/generalized signal (Dirac distributions)'
        : '∫|x(t)|² dt vs ∫|X(f)|² df (truncated to ±3 kHz)',
      matchesFormula: simData.meta.isDistributional
        ? null
        : Math.abs(simData.timeEnergyJ - simData.freqEnergyJ) <= Math.max(0.0002, simData.timeEnergyJ * 0.14),
      toleranceNote: simData.meta.isDistributional ? 'Interpreted via distributions' : 'High-f tail outside ±3 kHz',
    },
    {
      id: 'peak',
      label: `Peak |X(f)| @ ${simData.peakFreqHz.toFixed(0)} Hz`,
      measured: (simData.peakMag * 1000).toFixed(2),
      formula:
        signalType === 'rect' || signalType === 'triangle' || signalType === 'gaussian' || signalType === 'sinc'
          ? (
              amplitude *
              (applyModulation ? 0.5 : 1) *
              simData.effectiveTauSec *
              1000
            ).toFixed(2)
          : (simData.peakMag * 1000).toFixed(2),
      unit: 'mV·s',
      definition: simData.meta.freqExpr,
      matchesFormula: true,
    },
  ];

  // Parameter-dependent dynamic observations (Part 20)
  const observations = useMemo(() => {
    const items: string[] = [];
    const effTauMs = simData.effectiveTauSec * 1000;
    if (signalType === 'rect' || signalType === 'shifted-rect' || signalType === 'triangle') {
      items.push(
        `With effective width τ_eff = ${effTauMs.toFixed(2)} ms, the first positive spectral null is 1/τ_eff = ${(1000 / effTauMs).toFixed(0)} Hz and the full two-sided main-lobe null-to-null width [-1/τ, +1/τ] is ${(2000 / effTauMs).toFixed(0)} Hz.`,
      );
    } else if (simData.meta.isDistributional) {
      items.push(
        `${simData.meta.name} is not L¹/L² finite-energy: ${simData.meta.distributionNote ?? 'its Fourier transform exists in the sense of tempered distributions (Dirac impulses).'}`,
      );
    } else {
      items.push(
        `Adjusting characteristic duration τ_eff = ${effTauMs.toFixed(2)} ms alters spectral spread inversely: 3 dB half-width is ${simData.bandwidth.bw3dBOneSidedHz.toFixed(0)} Hz and 99% energy half-width is ${simData.bandwidth.bw99OneSidedHz.toFixed(0)} Hz.`,
      );
    }

    if (effectiveT0Ms !== 0) {
      items.push(
        `Time shift t₀ = ${effectiveT0Ms.toFixed(2)} ms leaves |X(f)| invariant while adding a linear phase slope −2πf·t₀; notice clean gaps in ∠X(f) where phase is masked at spectral nulls.`,
      );
    } else if (signalType === 'exponential' || signalType === 'damped-sine' || signalType === 'unit-step' || signalType === 'signum') {
      items.push(
        `Because ${simData.meta.name.toLowerCase()} is asymmetric/causal (not even), X(f) acquires an imaginary quadrature part giving smooth phase dispersion without symmetry jumps.`,
      );
    } else {
      items.push(
        `Centered real-even signals produce real-valued X(f) with 0°/±180° phase steps across sign changes; phase is masked (gapped) at spectral nulls where |X(f)| ≈ 0.`,
      );
    }

    if (applyModulation) {
      items.push(
        `Modulating by cos(2π·1400t) translates half-amplitude copies to ±1400 Hz, centering passband measurements around fc = 1400 Hz (half-width Δf = ${simData.bandwidth.oneSidedBHz.toFixed(0)} Hz, full occupied passband 2Δf = ${simData.bandwidth.twoSidedFullHz.toFixed(0)} Hz).`,
      );
    } else if (applyScale) {
      items.push(
        `Time scaling x(2t) compresses the pulse by a = 2, cutting peak area |X(0)| in half (×1/2) while doubling frequency extent (×2).`,
      );
    } else {
      items.push(
        `99% energy bandwidth (${simData.bandwidth.bw99OneSidedHz.toFixed(0)} Hz one-sided) captures slow spectral tails far wider than the 3 dB half-power point (${simData.bandwidth.bw3dBOneSidedHz.toFixed(0)} Hz).`,
      );
    }
    return items;
  }, [simData, signalType, effectiveT0Ms, applyModulation, applyScale]);

  const coreSignals = TRANSFORM_SIGNAL_CATALOG.filter((s) => s.isCore);
  const extraSignals = TRANSFORM_SIGNAL_CATALOG.filter((s) => !s.isCore);

  // Dynamic parameter flags based on selected signal
  const needsTau = signalType !== 'dc' && signalType !== 'cosine' && signalType !== 'sine' && signalType !== 'complex-exp' && signalType !== 'signum' && signalType !== 'unit-step';
  const needsCarrier = signalType === 'cosine' || signalType === 'sine' || signalType === 'complex-exp' || signalType === 'damped-sine' || signalType === 'windowed-sine' || signalType === 'gabor';
  const needsPhase = signalType === 'cosine' || signalType === 'sine' || signalType === 'complex-exp' || signalType === 'damped-sine' || signalType === 'windowed-sine' || signalType === 'gabor';

  const visualsAndControls = (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Control Column */}
        <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Signal gallery & parameters
            </h2>
            {simData.meta.isDistributional && (
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                Distributional
              </span>
            )}
          </div>

          {/* Core Textbook Signals (12) */}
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
                        d={FT_SPARKLINES[item.id]}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                    </svg>
                    <div className="text-[11px] font-medium leading-tight truncate">
                      {FT_CORE_SHORT_LABELS[item.id] ?? item.name}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible MORE SIGNAL TYPES (10) */}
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
                      <div className="text-[11px] font-medium truncate">{item.name}</div>
                      <div className={`text-[10px] font-mono truncate ${active ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                        {item.timeExpr}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active signal equation & distributional badge */}
          <div className="p-2.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] text-xs space-y-1">
            <div className="font-mono text-[11px] text-[var(--text-primary)]">
              {simData.meta.timeExpr} ↔ {simData.meta.freqExpr}
            </div>
            {simData.meta.distributionNote && (
              <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                {simData.meta.distributionNote}
              </p>
            )}
          </div>

          {/* Dynamic Signal-Specific Parameters */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Amplitude A</span>
                <span className="font-mono tabular-nums font-medium">{amplitude.toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.0}
                step={0.1}
                value={amplitude}
                onChange={(e) => setAmplitude(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            {needsTau && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Duration τ</span>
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
            )}

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Time shift t₀</span>
                <span className="font-mono tabular-nums font-medium">{t0Ms.toFixed(1)} ms</span>
              </div>
              <input
                type="range"
                min={-3.5}
                max={3.5}
                step={0.25}
                value={t0Ms}
                onChange={(e) => setT0Ms(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <span className="block text-xs text-[var(--text-secondary)]">Polarity</span>
              <select
                value={polarity}
                onChange={(e) => setPolarity(Number(e.target.value) as 1 | -1)}
                className="w-full px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value={1}>+ Positive (+A)</option>
                <option value={-1}>− Inverted (−A)</option>
              </select>
            </label>

            {signalType === 'triangle' && (
              <label className="col-span-2 block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Triangle symmetry</span>
                  <span className="font-mono tabular-nums">{symmetry.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.85}
                  step={0.05}
                  value={symmetry}
                  onChange={(e) => setSymmetry(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}

            {signalType === 'exponential' && (
              <label className="col-span-2 block space-y-1">
                <span className="block text-xs text-[var(--text-secondary)]">Exponential direction</span>
                <select
                  value={causalMode}
                  onChange={(e) => setCausalMode(e.target.value as 'causal' | 'anticausal')}
                  className="w-full px-2 py-1 text-xs rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
                >
                  <option value="causal">Causal e^(−t/τ) u(t)</option>
                  <option value="anticausal">Anti-causal e^(+t/τ) u(−t)</option>
                </select>
              </label>
            )}

            {signalType === 'damped-sine' && (
              <label className="col-span-2 block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Damping α</span>
                  <span className="font-mono tabular-nums">{dampingAlpha} s⁻¹</span>
                </div>
                <input
                  type="range"
                  min={150}
                  max={2000}
                  step={50}
                  value={dampingAlpha}
                  onChange={(e) => setDampingAlpha(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}

            {needsCarrier && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Freq f₀ / fc</span>
                  <span className="font-mono tabular-nums">{carrierHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={200}
                  max={2200}
                  step={100}
                  value={carrierHz}
                  onChange={(e) => setCarrierHz(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}

            {needsPhase && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Phase φ₀</span>
                  <span className="font-mono tabular-nums">{phaseDeg}°</span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={15}
                  value={phaseDeg}
                  onChange={(e) => setPhaseDeg(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}

            {signalType === 'chirp' && (
              <>
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Start f₀</span>
                    <span className="font-mono tabular-nums">{chirpF0Hz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={1200}
                    step={50}
                    value={chirpF0Hz}
                    onChange={(e) => setChirpF0Hz(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Final f₁</span>
                    <span className="font-mono tabular-nums">{chirpF1Hz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={600}
                    max={2600}
                    step={100}
                    value={chirpF1Hz}
                    onChange={(e) => setChirpF1Hz(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </>
            )}

            {signalType === 'raised-cosine' && (
              <label className="col-span-2 block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Roll-off β</span>
                  <span className="font-mono tabular-nums">{rolloffBeta.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1.0}
                  step={0.1}
                  value={rolloffBeta}
                  onChange={(e) => setRolloffBeta(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}

            {(signalType === 'double-pulse' || signalType === 'multi-pulse') && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Spacing Δ</span>
                  <span className="font-mono tabular-nums">{pulseSpacingMs.toFixed(1)} ms</span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={6.0}
                  step={0.5}
                  value={pulseSpacingMs}
                  onChange={(e) => setPulseSpacingMs(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}
            {signalType === 'multi-pulse' && (
              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Pulses</span>
                  <span className="font-mono tabular-nums">{pulseCount}</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={5}
                  step={1}
                  value={pulseCount}
                  onChange={(e) => setPulseCount(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            )}
          </div>

          {/* Quick Property Modifiers + Bandwidth Definition */}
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
                Shift +2ms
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

        {/* Right Visualizations Area */}
        <div className="xl:col-span-8 space-y-4">
          {/* Spectrum Display Mode Bar */}
          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[var(--text-muted)]">Spectrum:</span>
              {(
                [
                  { id: 'linear', label: 'Linear |X|' },
                  { id: 'normalized', label: 'Normalized' },
                  { id: 'dB', label: 'dB' },
                  { id: 'real', label: 'Re{X}' },
                  { id: 'imag', label: 'Im{X}' },
                ] as Array<{ id: SpectrumMagDisplay; label: string }>
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMagDisplay(m.id)}
                  className={`px-2 py-1 rounded border font-medium ${
                    magDisplay === m.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={sideMode}
                onChange={(e) => setSideMode(e.target.value as SpectrumSideMode)}
                aria-label="Two-sided vs one-sided spectrum"
                className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value="two-sided">Two-sided (±f)</option>
                <option value="one-sided">One-sided (f ≥ 0)</option>
              </select>
              <select
                value={phaseMode}
                onChange={(e) => setPhaseMode(e.target.value as PhaseMode)}
                aria-label="Wrapped vs unwrapped phase"
                className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value="wrapped">Wrapped phase</option>
                <option value="unwrapped">Unwrapped phase</option>
              </select>
              <select
                value={phaseUnit}
                onChange={(e) => setPhaseUnit(e.target.value as PhaseUnit)}
                aria-label="Phase unit"
                className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
              >
                <option value="deg">Deg (°)</option>
                <option value="rad">Rad (rad)</option>
              </select>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] hover:bg-[var(--bg-surface-muted)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title={`Time Signal ${simData.meta.name}`}
              timeAxisSec={simData.timeAxisSec}
              traces={
                signalType === 'complex-exp'
                  ? [
                      { label: 'Re{x(t)}', role: 'message', samples: simData.timeReal },
                      { label: 'Im{x(t)}', role: 'recovered', samples: simData.timeImag },
                    ]
                  : [{ label: 'x(t)', role: 'message', samples: simData.timeReal }]
              }
              height={250}
            />
            <SpectrumPlot
              title={`Spectrum (${magDisplay.toUpperCase()})`}
              freqHz={simData.freqHz}
              traces={[{ label: specYLabel, role: 'modulated', magValues: specDisplayValues }]}
              minFreqHz={sideMode === 'one-sided' ? 0 : -3000}
              maxFreqHz={3000}
              yLabelOverride={specYLabel}
              yUnitLabel={specYUnit}
              bandwidthBracketHz={simData.bandwidth.bracketHz}
              annotations={spectrumAnnotations}
              height={250}
            />
          </div>

          <TheoryCurvePlot
            title={`Phase Spectrum ∠X(f) (${phaseMode}, masked at spectral nulls |X|≈0)`}
            xLabel="Frequency (Hz)"
            yLabel={`Phase (${phaseUnit === 'deg' ? '°' : 'rad'})`}
            xUnit="Hz"
            yUnit={phaseUnit === 'deg' ? '°' : 'rad'}
            series={[
              {
                label: '∠X(f)',
                role: 'carrier',
                x: Array.from(simData.freqHz),
                y: activePhaseArray,
              },
            ]}
            xRange={[sideMode === 'one-sided' ? 0 : -3000, 3000]}
            yRange={phaseYRange}
            height={210}
          />
        </div>
      </div>

      {/* Expandable Section 1: 9 Interactive Property Demonstrations */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowProperties((v) => !v)}
          aria-expanded={showProperties}
          className="w-full flex items-center justify-between px-5 py-3 text-left bg-[var(--bg-surface-muted)]"
        >
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Fourier Transform Properties (9 Interactive Demonstrations)
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Time shift, scaling, frequency shift, modulation, differentiation, integration, convolution, multiplication & Parseval finite-energy
            </p>
          </div>
          {showProperties ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>

        {showProperties && propDemo && (
          <div className="p-5 space-y-4 border-t border-[var(--border-hairline)]">
            <div className="flex flex-wrap gap-1.5">
              {PROPERTY_LIST.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setActivePropertyId(p.id);
                    setPropParam(p.defaultVal);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded border ${
                    activePropertyId === p.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {(() => {
              const pMeta = PROPERTY_LIST.find((x) => x.id === activePropertyId)!;
              return (
                <div className="flex flex-wrap items-center justify-between gap-4 p-3 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
                  <div className="space-y-1">
                    <div className="text-sm text-[var(--text-primary)]">
                      <MathFormula tex={propDemo.formulaTex} />
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">{propDemo.explanation}</p>
                  </div>
                  <label className="flex items-center gap-3 text-xs shrink-0">
                    <span className="text-[var(--text-secondary)]">{pMeta.paramLabel}:</span>
                    <input
                      type="range"
                      min={pMeta.min}
                      max={pMeta.max}
                      step={pMeta.step}
                      value={propParam}
                      onChange={(e) => setPropParam(Number(e.target.value))}
                      className="w-32 accent-[var(--accent-primary)]"
                    />
                    <span className="font-mono tabular-nums font-semibold">
                      {propParam} {pMeta.unit}
                    </span>
                  </label>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <TimePlot
                title={`Property Time Comparison (${propDemo.title})`}
                timeAxisSec={propDemo.timeAxisSec}
                traces={[
                  { label: 'Original x(t)', role: 'theory', samples: propDemo.origTime, dashed: true },
                  { label: 'Output Re', role: 'message', samples: propDemo.outTime },
                  ...(propDemo.outTimeImag
                    ? [{ label: 'Output Im', role: 'recovered' as const, samples: propDemo.outTimeImag }]
                    : []),
                ]}
                height={220}
              />
              <SpectrumPlot
                title={`Original |X(f)| vs Transformed |Y(f)|`}
                freqHz={propDemo.freqHz}
                traces={[
                  { label: '|X(f)| orig', role: 'theory', magValues: propDemo.origMag, dashed: true },
                  { label: '|Y(f)| out', role: 'modulated', magValues: propDemo.outMag },
                ]}
                minFreqHz={-3000}
                maxFreqHz={3000}
                yLabelOverride="Magnitude (V·s)"
                yUnitLabel="V·s"
                height={220}
              />
            </div>

            <div className="text-xs font-mono text-[var(--text-muted)]">
              Finite-energy integral check: E_time = ∫|y(t)|²dt = {(propDemo.timeEnergyJ * 1000).toFixed(4)} mJ vs E_freq = ∫|Y(f)|²df = {(propDemo.freqEnergyJ * 1000).toFixed(4)} mJ
            </div>
          </div>
        )}
      </section>

      {/* Expandable Section 2: Numerical FFT vs Analytical Transform */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowFftSection((v) => !v)}
          aria-expanded={showFftSection}
          className="w-full flex items-center justify-between px-5 py-3 text-left bg-[var(--bg-surface-muted)]"
        >
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              FFT Sampling, Windowing & Leakage vs Analytical Fourier Transform
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Inspect Fs, FFT size N, bin spacing Δf = Fs/N, Nyquist Fs/2, and window sidelobe leakage
            </p>
          </div>
          {showFftSection ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>

        {showFftSection && fftComparison && (
          <div className="p-5 space-y-4 border-t border-[var(--border-hairline)]">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)] block">Sampling Fs (Hz)</span>
                <select
                  value={fftFsHz}
                  onChange={(e) => setFftFsHz(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
                >
                  <option value={8192}>8,192 Hz</option>
                  <option value={16384}>16,384 Hz</option>
                  <option value={32768}>32,768 Hz</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)] block">FFT samples N</span>
                <select
                  value={fftN}
                  onChange={(e) => setFftN(Number(e.target.value))}
                  className="w-full px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
                >
                  <option value={256}>256</option>
                  <option value={512}>512</option>
                  <option value={1024}>1024</option>
                  <option value={2048}>2048</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)] block">Window function</span>
                <select
                  value={fftWindow}
                  onChange={(e) => setFftWindow(e.target.value as FftWindowKind)}
                  className="w-full px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]"
                >
                  <option value="rect">Rectangular</option>
                  <option value="hann">Hann</option>
                  <option value="hamming">Hamming</option>
                  <option value="blackman">Blackman</option>
                </select>
              </label>
              <div className="p-2 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] font-mono text-[11px] space-y-0.5">
                <div>Δf = {fftComparison.dfHz.toFixed(2)} Hz</div>
                <div>Nyquist = {fftComparison.nyquistHz.toFixed(0)} Hz · T_obs = {fftComparison.obsDurationMs.toFixed(1)} ms</div>
              </div>
            </div>

            <SpectrumPlot
              title="Theoretical |X(f)| vs Uncalibrated Windowed Numerical FFT (|DFT|·Δt)"
              freqHz={fftComparison.freqHz}
              traces={[
                { label: 'Analytical |X(f)|', role: 'theory', magValues: fftComparison.analyticMag, dashed: true },
                { label: `Numerical FFT (${fftWindow})`, role: 'modulated', magValues: fftComparison.fftScaledMag },
              ]}
              minFreqHz={-3000}
              maxFreqHz={3000}
              yLabelOverride="Uncalibrated |X(f)| (V·s)"
              yUnitLabel="V·s"
              height={235}
            />
            <p className="text-xs text-[var(--text-muted)]">
              {fftComparison.leakageNote} Numerical FFT estimates approximate continuous integrals over finite T_obs with discrete bin spacing Δf and are uncalibrated for infinite-duration signals (never physical Watts).
            </p>
          </div>
        )}
      </section>

      {/* Expandable Section 3: Fourier Series vs Fourier Transform */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowFsFtSection((v) => !v)}
          aria-expanded={showFsFtSection}
          className="w-full flex items-center justify-between px-5 py-3 text-left bg-[var(--bg-surface-muted)]"
        >
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Fourier Series vs Fourier Transform (Pulse Train Period Experiment)
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              See how increasing repetition period T₀ shrinks line spacing f₀ = 1/T₀ underneath the continuous pulse FT envelope
            </p>
          </div>
          {showFsFtSection ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>

        {showFsFtSection && fsFtData && (
          <div className="p-5 space-y-4 border-t border-[var(--border-hairline)]">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center text-xs">
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Pulse width τ</span>
                  <span className="font-mono tabular-nums">{fsFtData.tauMs.toFixed(2)} ms</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={2.5}
                  step={0.1}
                  value={fsFtTauMs}
                  onChange={(e) => setFsFtTauMs(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Repetition period T₀</span>
                  <span className="font-mono tabular-nums">{fsFtData.periodT0Ms.toFixed(1)} ms</span>
                </div>
                <input
                  type="range"
                  min={2.5}
                  max={20.0}
                  step={0.5}
                  value={fsFtT0Ms}
                  onChange={(e) => setFsFtT0Ms(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
              <div className="p-2.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] font-mono text-[11px]">
                f₀ = 1/T₀ = {fsFtData.f0Hz.toFixed(1)} Hz · Lines inside ±2.5 kHz: {fsFtData.lineFreqsHz.length}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <TimePlot
                title={`Periodic Pulse Train (T₀=${fsFtData.periodT0Ms.toFixed(1)} ms) vs Single Pulse`}
                timeAxisSec={fsFtData.timeAxisSec}
                traces={[
                  { label: 'Periodic train', role: 'message', samples: fsFtData.pulseTrainSamples },
                  { label: 'Single pulse', role: 'theory', samples: fsFtData.singlePulseSamples, dashed: true },
                ]}
                height={225}
              />
              <BarChartPlot
                title={`Discrete FS Lines |cₙ| = (τ/T₀)|sinc(nf₀τ)| (f₀=${fsFtData.f0Hz.toFixed(1)} Hz)`}
                xLabel="Harmonic frequency nf₀ (Hz)"
                yLabel="|cₙ| under (1/T₀)|X_pulse(f)|"
                yUnit="V"
                bars={fsFtData.lineFreqsHz.map(
                  (f, idx): BarDatum => ({
                    label: idx % Math.max(1, Math.floor(fsFtData.lineFreqsHz.length / 8)) === 0 ? `${f.toFixed(0)}` : '',
                    value: fsFtData.lineMagsCn[idx],
                    theoryValue: fsFtData.lineMagsCn[idx],
                    role: 'modulated',
                  }),
                )}
                height={225}
              />
            </div>

            <SpectrumPlot
              title="Continuous Single-Pulse Envelope (1/T₀)|X_pulse(f)|"
              freqHz={fsFtData.freqHz}
              traces={[{ label: '(1/T₀)|X_pulse(f)|', role: 'theory', magValues: fsFtData.pulseEnvelopeScaled, dashed: true }]}
              minFreqHz={-2500}
              maxFreqHz={2500}
              yLabelOverride="Scaled envelope (V)"
              yUnitLabel="V"
              height={200}
            />
          </div>
        )}
      </section>

      {/* Expandable Section 4: Integrated Euler's Identity and Complex Exponential Visualizer */}
      <EulerLabSection
        expanded={showEulerLab}
        onToggleExpanded={() => setShowEulerLab((v) => !v)}
      />
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Fourier transform and bandwidth"
      note="Aperiodic finite-energy pulses map to continuous spectra via X(f) = ∫ x(t)e^(−j2πft) dt, while infinite-duration tones and steps require distributional Dirac terms. Compare one-sided vs two-sided bandwidths, phase null-masking, FFT windowing, and Euler's complex exponential lab."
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

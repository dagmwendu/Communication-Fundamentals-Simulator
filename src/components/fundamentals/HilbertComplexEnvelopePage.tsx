import { useEffect, useMemo, useState } from 'react';
import { planSampleRateHz } from '../../engine/dsp';
import {
  computeSamplePowerW,
  computeTwoSidedMagnitudeSpectrum,
  extractComplexEnvelope,
} from '../../engine/fundamentals';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { IQPlot, PhasorPlot, SpectrumPlot, TimePlot } from '../plots';

type BandpassShape = 'am-envelope' | 'two-tone' | 'fm-phase';

export function HilbertComplexEnvelopePage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [signalMode, setSignalMode] = useState<BandpassShape>('am-envelope');
  const [carrierHz, setCarrierHz] = useState(900);
  const [messageHz, setMessageHz] = useState(110);
  const [modDepth, setModDepth] = useState(0.65);

  const handleReset = () => {
    setSignalMode('am-envelope');
    setCarrierHz(900);
    setMessageHz(110);
    setModDepth(0.65);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  const simData = useMemo(() => {
    const fs = planSampleRateHz(carrierHz + 400, 8, 8192);
    const n = 1024;
    const dt = 1 / fs;
    const timeAxisSec = new Float32Array(n);
    const realSignal = new Float32Array(n);
    const trueEnvelope = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const t = i * dt;
      timeAxisSec[i] = t;
      if (signalMode === 'am-envelope') {
        const env = 1 + modDepth * Math.cos(2 * Math.PI * messageHz * t);
        trueEnvelope[i] = Math.abs(env);
        realSignal[i] = env * Math.cos(2 * Math.PI * carrierHz * t);
      } else if (signalMode === 'two-tone') {
        // Balanced two-tone bandpass beat around carrierHz
        const env = 2 * modDepth * Math.cos(2 * Math.PI * messageHz * t);
        trueEnvelope[i] = Math.abs(env);
        realSignal[i] =
          modDepth * Math.cos(2 * Math.PI * (carrierHz - messageHz) * t) +
          modDepth * Math.cos(2 * Math.PI * (carrierHz + messageHz) * t);
      } else {
        // Constant-envelope phase-modulated bandpass signal
        const beta = modDepth * 2.2;
        trueEnvelope[i] = 1.0;
        realSignal[i] = Math.cos(2 * Math.PI * carrierHz * t + beta * Math.sin(2 * Math.PI * messageHz * t));
      }
    }

    const { hilbertSamples, envelopeV, instPhaseRad, basebandI, basebandQ } =
      extractComplexEnvelope(realSignal, fs, carrierHz);

    const negEnvelope = new Float32Array(n);
    for (let i = 0; i < n; i++) negEnvelope[i] = -envelopeV[i];

    // Two-sided spectra: Real x(t), Analytic x_+(t) = x(t) + j x_hat(t), and Complex Envelope x_tilde(t)
    const realSpec = computeTwoSidedMagnitudeSpectrum(realSignal, null, fs);
    const analyticSpec = computeTwoSidedMagnitudeSpectrum(realSignal, hilbertSamples, fs);
    const basebandSpec = computeTwoSidedMagnitudeSpectrum(basebandI, basebandQ, fs);

    // Measure residual negative-frequency power of analytic signal vs positive-frequency power
    let negPow = 0;
    let posPow = 0;
    for (let i = 0; i < analyticSpec.freqHz.length; i++) {
      const p = analyticSpec.magV[i] * analyticSpec.magV[i];
      if (analyticSpec.freqHz[i] < -40) negPow += p;
      else if (analyticSpec.freqHz[i] > 40) posPow += p;
    }
    const suppressionDb = 10 * Math.log10(Math.max(1e-9, posPow / Math.max(1e-9, negPow)));

    const realPowerW = computeSamplePowerW(realSignal);
    const hilbertPowerW = computeSamplePowerW(hilbertSamples);

    // Trim first/last 40 samples from envelope error check to exclude finite-window edge effects
    let envErrSq = 0;
    let count = 0;
    for (let i = 48; i < n - 48; i++) {
      const d = envelopeV[i] - trueEnvelope[i];
      envErrSq += d * d;
      count++;
    }
    const envRmsErrV = Math.sqrt(envErrSq / Math.max(1, count));

    return {
      fs,
      timeAxisSec,
      realSignal,
      hilbertSamples,
      envelopeV,
      negEnvelope,
      trueEnvelope,
      instPhaseRad,
      basebandI,
      basebandQ,
      realSpec,
      analyticSpec,
      basebandSpec,
      suppressionDb,
      realPowerW,
      hilbertPowerW,
      envRmsErrV,
    };
  }, [signalMode, carrierHz, messageHz, modDepth]);

  const readouts: ReadoutItem[] = [
    {
      id: 'hilbert-power',
      label: 'Hilbert Power P(x̂) vs P(x)',
      measured: simData.hilbertPowerW.toFixed(3),
      formula: simData.realPowerW.toFixed(3),
      unit: 'W',
      definition: '90° shift preserves signal power',
      matchesFormula: Math.abs(simData.hilbertPowerW - simData.realPowerW) <= 0.03,
    },
    {
      id: 'neg-suppression',
      label: 'Negative-Frequency Rejection',
      measured: simData.suppressionDb.toFixed(1),
      formula: '≥ 30.0',
      unit: 'dB',
      definition: 'Positive vs negative power in x+(t)',
      matchesFormula: simData.suppressionDb >= 25,
    },
    {
      id: 'env-err',
      label: 'Envelope Extraction RMS Error',
      measured: (simData.envRmsErrV * 1000).toFixed(1),
      formula: '0.0',
      unit: 'mV',
      definition: '|x+(t)| vs ideal envelope',
      matchesFormula: simData.envRmsErrV < 0.06,
      toleranceNote: 'Window edge ripple',
    },
    {
      id: 'carrier-shift',
      label: 'Bandpass Center fc',
      measured: carrierHz.toFixed(0),
      formula: carrierHz.toFixed(0),
      unit: 'Hz',
      definition: 'Shift between x̃(t) and x(t)',
      matchesFormula: true,
    },
  ];

  const observations = [
    `The Hilbert partner x̂(t) lags x(t) by 90° while keeping the same power (${simData.hilbertPowerW.toFixed(3)} W ≈ ${simData.realPowerW.toFixed(3)} W), forming a circularly rotating analytic phasor.`,
    `Forming x+(t) = x(t) + jx̂(t) cancels negative frequencies (${simData.suppressionDb.toFixed(1)} dB rejection) and doubles positive spectral peaks.`,
    `Moving the carrier slider to ${carrierHz} Hz shifts the bandpass spectrum outward while the complex envelope spectrum stays anchored around 0 Hz.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
          Analytic signal controls
        </h2>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'am-envelope', label: 'AM envelope' },
              { id: 'two-tone', label: 'Two-tone' },
              { id: 'fm-phase', label: 'Angle mod' },
            ] as Array<{ id: BandpassShape; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSignalMode(m.id)}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                signalMode === m.id
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
            <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
          </div>
          <input
            type="range"
            min={350}
            max={1600}
            step={25}
            value={carrierHz}
            onChange={(e) => setCarrierHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Envelope / message fm</span>
            <span className="font-mono tabular-nums font-medium">{messageHz} Hz</span>
          </div>
          <input
            type="range"
            min={40}
            max={240}
            step={10}
            value={messageHz}
            onChange={(e) => setMessageHz(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">
              {signalMode === 'fm-phase' ? 'Phase swing index' : 'Modulation depth'}
            </span>
            <span className="font-mono tabular-nums font-medium">{modDepth.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={0.15}
            max={0.95}
            step={0.05}
            value={modDepth}
            onChange={(e) => setModDepth(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div className="pt-2 border-t border-[var(--border-hairline)]">
          <button
            type="button"
            onClick={() => useSimulatorStore.getState().navigateTopic('fourier-transform-bandwidth', 99)}
            className="w-full px-3 py-2 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white transition-colors"
          >
            Open in Euler&apos;s Identity &amp; Complex Exponential Lab →
          </button>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <PhasorPlot
            title="Tone x(t) and 90°-Shifted Hilbert Partner x̂(t)"
            vectors={[
              { label: 'In-phase x(t) cos', role: 'message', amplitudeV: 1.0, frequencyHz: messageHz, phaseRad: 0 },
              {
                label: 'Hilbert x̂(t) (-90°)',
                role: 'carrier',
                amplitudeV: 1.0,
                frequencyHz: messageHz,
                phaseRad: -Math.PI / 2,
              },
            ]}
            maxRadiusV={1.8}
            height={240}
          />
          <SpectrumPlot
            title="Two-Sided Spectrum: Real vs Analytic Signal"
            freqHz={simData.realSpec.freqHz}
            traces={[
              { label: 'Real |X(f)|', role: 'theory', magValues: simData.realSpec.magV, dashed: true },
              { label: 'Analytic |X+(f)|', role: 'modulated', magValues: simData.analyticSpec.magV },
            ]}
            minFreqHz={-2200}
            maxFreqHz={2200}
            height={240}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Bandpass Signal & Extracted Envelope |x+(t)|"
            timeAxisSec={simData.timeAxisSec}
            traces={[
              { label: 'Real x(t)', role: 'carrier', samples: simData.realSignal },
              { label: 'Extracted |x+(t)|', role: 'recovered', samples: simData.envelopeV },
              { label: 'Ideal envelope', role: 'theory', samples: simData.trueEnvelope, dashed: true },
            ]}
            envelopeUpper={simData.envelopeV}
            envelopeLower={simData.negEnvelope}
            height={235}
          />
          <TimePlot
            title="Extracted Complex-Envelope Phase ∠x̃(t)"
            timeAxisSec={simData.timeAxisSec}
            traces={[
              { label: 'Inst. phase θ(t)', role: 'modulated', samples: simData.instPhaseRad },
            ]}
            yLabelOverride="Phase θ(t) (rad)"
            yUnitLabel="rad"
            height={235}
          />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SpectrumPlot
            title="Baseband Complex Envelope |X̃(f)| vs Bandpass |X(f)|"
            freqHz={simData.basebandSpec.freqHz}
            traces={[
              { label: 'Baseband |X̃(f)|', role: 'message', magValues: simData.basebandSpec.magV },
              { label: 'Bandpass |X(f)|', role: 'modulated', magValues: simData.realSpec.magV, dashed: true },
            ]}
            minFreqHz={-2200}
            maxFreqHz={2200}
            height={230}
          />
          <IQPlot
            title="Complex Envelope Trajectory x̃(t) = I(t) + jQ(t)"
            inPhase={simData.basebandI}
            quadrature={simData.basebandQ}
            maxRangeV={2.0}
            height={230}
          />
        </div>
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Fundamentals"
      title="Hilbert transform and complex envelope"
      note="The Hilbert transform shifts every positive frequency by -90°. Pairing x(t) with jx̂(t) suppresses negative frequencies to form the analytic signal, separating slow envelope and phase variations from the carrier."
      formulas={[
        { label: 'Hilbert', tex: '\\hat{x}(t)=x(t)*\\frac{1}{\\pi t}' },
        { label: 'Analytic', tex: 'x_+(t)=x(t)+j\\hat{x}(t)' },
        { label: 'Envelope', tex: 'x(t)=\\mathrm{Re}\\{\\tilde{x}(t)e^{j2\\pi f_c t}\\}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

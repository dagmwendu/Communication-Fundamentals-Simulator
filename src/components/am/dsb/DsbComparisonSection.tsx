import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import type { DsbLabParams, DsbLabResult } from '../../../engine/dsbScLab';
import { MathFormula } from '../../MathBlock';
import {
  IQPlot,
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TimePlot,
} from '../../plots';

export interface DsbComparisonSectionProps {
  params: DsbLabParams;
  lab: DsbLabResult;
  onUpdate: (patch: Partial<DsbLabParams>) => void;
}

const PHASE_ERROR_REFERENCE = [
  { phi: '0°', cosPhi: '+1.000', lossDb: '0.00 dB', effect: 'Exact coherent recovery' },
  { phi: '20°', cosPhi: '+0.940', lossDb: '−0.54 dB', effect: 'Minor attenuation' },
  { phi: '45°', cosPhi: '+0.707', lossDb: '−3.01 dB', effect: 'Half-power attenuation' },
  { phi: '60°', cosPhi: '+0.500', lossDb: '−6.02 dB', effect: '6 dB SNR/amplitude loss' },
  { phi: '90°', cosPhi: '0.000', lossDb: '−∞ (Null)', effect: 'Quadrature null (zero output)' },
  { phi: '120°', cosPhi: '−0.500', lossDb: '−6.02 dB', effect: 'Inverted polarity + 6 dB loss' },
  { phi: '180°', cosPhi: '−1.000', lossDb: '0.00 dB (Inv)', effect: 'Full amplitude, 180° inverted' },
];

export function DsbComparisonSection({
  params,
  lab,
  onUpdate,
}: DsbComparisonSectionProps) {
  const [showIqPlane, setShowIqPlane] = useState(true);

  const fc = params.carrierHz;
  const fm = params.messageFreqHz;
  const isSingleTone = params.sourceKind === 'sinusoid';
  const sbAmpV = lab.theoreticalSingleToneSbAmpV * params.txOutputGain;

  const sidebandMarkers = useMemo(() => {
    if (isSingleTone) {
      return [
        { x: Math.max(0, fc - fm), y: sbAmpV, label: `LSB ${fc - fm} Hz` },
        {
          x: fc,
          y: sbAmpV * 0.25,
          label:
            lab.metrics.carrierSuppressionDbc >= 45
              ? `fc=${fc} (suppressed)`
              : `fc=${fc} (${lab.metrics.carrierSuppressionDbc.toFixed(0)} dBc)`,
        },
        { x: fc + fm, y: sbAmpV, label: `USB ${fc + fm} Hz` },
      ];
    }
    return [
      {
        x: Math.max(0, fc - lab.effectiveMsgBwHz * 0.5),
        y: sbAmpV * 0.7,
        label: `LSB Band`,
      },
      { x: fc, y: sbAmpV * 0.25, label: `fc=${fc} (suppressed)` },
      {
        x: fc + lab.effectiveMsgBwHz * 0.5,
        y: sbAmpV * 0.7,
        label: `USB Band`,
      },
    ];
  }, [isSingleTone, fc, fm, sbAmpV, lab.metrics.carrierSuppressionDbc, lab.effectiveMsgBwHz]);

  // 2.4 message cycles for crisp phase-reversal & complex-envelope inspection
  const revWindowSec = Math.min(
    lab.timeAxisSec[lab.timeAxisSec.length - 1] ?? 0.03,
    Math.max(0.012, 2.4 / Math.max(40, params.messageFreqHz)),
  );
  const revLen = Math.max(120, Math.min(lab.sampleCount, Math.round(revWindowSec * lab.sampleRateHz)));
  const revTime = lab.timeAxisSec.slice(0, revLen);

  // Convert complex envelope phase from radians into normalized degrees [-180..180]
  const phaseDegSlice = useMemo(() => {
    const out = new Float32Array(revLen);
    for (let i = 0; i < revLen; i++) {
      out[i] = (lab.complexEnvelope.phaseRadEnv[i] * 180) / Math.PI;
    }
    return out;
  }, [lab.complexEnvelope.phaseRadEnv, revLen]);

  // Comparison window for Envelope Detector failure demo
  const envLen = Math.min(lab.sampleCount, Math.round(lab.sampleRateHz * 0.04));
  const envTime = lab.timeAxisSec.slice(0, envLen);

  const txGenMap = Object.fromEntries(lab.generationComparison.map((r) => [r.id, r]));
  const rxDemodMap = Object.fromEntries(lab.demodulationComparison.map((r) => [r.id, r]));

  return (
    <section
      id="dsb-section-e"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION E · SPECTRAL ANALYSIS, PHASE REVERSAL, COMPARISONS &amp; ENVELOPE FAILURE
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            Sideband Movement, Carrier Suppression, Complex Envelope &amp; Method Trade-offs
          </h2>
        </div>

        {/* Quick Sideband Movement Experiment Control */}
        <div className="flex flex-wrap items-center gap-3 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-xs">
          <span className="text-[var(--text-secondary)]">Sweep fm:</span>
          <input
            type="range"
            min={60}
            max={500}
            step={10}
            value={params.messageFreqHz}
            onChange={(e) => onUpdate({ messageFreqHz: Number(e.target.value) })}
            className="w-32 accent-[var(--accent-primary)]"
            aria-label="Sweep message frequency fm for sideband movement"
          />
          <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
            {fm} Hz → {fc - fm} / {fc + fm} Hz
          </span>
        </div>
      </div>

      {/* Part 12A, 12B, 12E: Sideband Movement, Carrier Suppression & End-to-End Spectra */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            1. Sideband Translation, Carrier Suppression ({lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc) &amp; Multi-Stage Spectra
          </h3>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            Zero-mean DSB-SC places 0 W at fc; imperfection leaks carrier line back at {fc} Hz
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SpectrumPlot
            title="Sideband Movement & Carrier Suppression (Ideal vs Active TX)"
            freqHz={lab.freqHz}
            traces={[
              {
                label: 'Active TX |S(f)|',
                role: 'modulated',
                magValues: lab.txOutputSpecMagV,
              },
              {
                label: 'Ideal Suppressed (Ref)',
                role: 'theory',
                magValues: lab.introIdealDsbSpecMagV,
                dashed: true,
              },
            ]}
            minFreqHz={Math.max(0, fc - 1500)}
            maxFreqHz={fc + 1500}
            bandwidthBracketHz={[Math.max(0, fc - lab.effectiveMsgBwHz), fc + lab.effectiveMsgBwHz]}
            annotations={sidebandMarkers}
            height={210}
          />
          <SpectrumPlot
            title="End-to-End Spectrum Transformation (M(f) → S(f) → V_mix(f) → M̂(f))"
            freqHz={lab.freqHz}
            traces={[
              { label: '|M(f)| Original', role: 'message', magValues: lab.messageSpecMagV },
              { label: '|C(f)| Carrier', role: 'carrier', magValues: lab.carrierSpecMagV, dashed: true },
              { label: '|V_mix(f)| (0 + 2fc)', role: 'noise', magValues: lab.activeMixedPreLpfSpecMagV, dashed: true },
              { label: '|M̂(f)| Recovered', role: 'recovered', magValues: lab.activeRecoveredSpecMagV },
            ]}
            minFreqHz={0}
            maxFreqHz={Math.min(lab.sampleRateHz * 0.48, fc * 2.3)}
            height={210}
          />
        </div>
      </div>

      {/* Part 12C & 12D: Time-Domain Phase Reversal & Optional Complex-Envelope I/Q View */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              2. Time-Domain 180° Phase Reversal &amp; Complex Envelope z(t) = I(t) + jQ(t)
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              As m(t) passes through 0 V ({lab.complexEnvelope.zeroCrossingTimesSec.length} crossings in window),
              the RF carrier reverses polarity by 180° and the complex envelope traverses (0, 0).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowIqPlane((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            {showIqPlane ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showIqPlane ? 'Hide I/Q Plane' : 'Show I/Q Plane'}</span>
          </button>
        </div>

        <div className={`grid grid-cols-1 gap-4 ${showIqPlane ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
          <TimePlot
            title="RF s(t) & Complex |z(t)|"
            timeAxisSec={revTime}
            traces={[
              { label: 'DSB-SC s(t)', role: 'modulated', samples: lab.txOutputSamples.slice(0, revLen) },
              { label: '|z(t)| Envelope', role: 'carrier', samples: lab.complexEnvelope.magEnv.slice(0, revLen) },
              {
                label: 'm(t) scaled',
                role: 'message',
                samples: lab.messageSamples.slice(0, revLen).map((v) => v * params.carrierAmpV * params.modSensitivityKm),
                dashed: true,
              },
            ]}
            height={200}
          />
          <TimePlot
            title="Phase ∠z(t) (180° Flips)"
            timeAxisSec={revTime}
            traces={[
              { label: 'Phase ∠z(t) (°)', role: 'theory', samples: phaseDegSlice },
            ]}
            yRangeV={[-195, 195]}
            yLabelOverride="Phase (deg)"
            yUnitLabel="°"
            height={200}
          />
          {showIqPlane && (
            <IQPlot
              title="Complex Envelope I/Q Plane"
              inPhase={lab.complexEnvelope.iEnv.slice(0, revLen)}
              quadrature={lab.complexEnvelope.qEnv.slice(0, revLen)}
              role="modulated"
              maxRangeV={Math.max(1.5, params.messageAmpV * params.carrierAmpV * 1.35)}
              height={200}
            />
          )}
        </div>
      </div>

      {/* Part 16: Envelope Detector Failure Comparison */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-3">
        <div className="rounded-md bg-amber-500/10 border border-amber-500/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 max-w-3xl">
            <AlertTriangle className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <div className="font-semibold text-amber-800 dark:text-amber-300">
                Why Conventional Envelope Detection Fails for DSB-SC
              </div>
              <p className="text-[var(--text-secondary)]">
                A diode envelope detector responds only to <span className="font-mono font-semibold text-[var(--text-primary)]">|m(t)|</span>,
                rectifying away the negative half-cycles of bipolar speech/waveforms. Envelope error here is{' '}
                <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                  {lab.envelopeFailure.envelopeNrmsePct.toFixed(1)}%
                </span>{' '}
                vs coherent detection error{' '}
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {lab.envelopeFailure.coherentNrmsePct.toFixed(1)}%
                </span>.
              </p>
            </div>
          </div>
          <div className="bg-[var(--bg-surface)] rounded px-3 py-1.5 border border-[var(--border-hairline)] text-xs">
            <MathFormula tex="\text{Envelope}(t) \propto |m(t)| \neq m(t)" />
          </div>
        </div>

        <div className="space-y-4">
          <TimePlot
            title="DSB-SC RF Waveform vs Full-Wave |m(t)| Rectified Envelope"
            timeAxisSec={envTime}
            traces={[
              { label: 'DSB-SC s(t)', role: 'modulated', samples: lab.txOutputSamples.slice(0, envLen) },
              { label: 'Envelope ∝ |m(t)|', role: 'carrier', samples: lab.envelopeFailure.idealAbsEnvelope.slice(0, envLen) },
              { label: 'Original m(t)', role: 'message', samples: lab.messageSamples.slice(0, envLen), dashed: true },
            ]}
            height={190}
          />
          <OriginalVsRecoveredPlot
            title="Diode Envelope"
            timeAxisSec={envTime}
            originalSamples={lab.activeAlignedRefSamples.slice(0, envLen)}
            recoveredSamples={lab.envelopeFailure.diodeRcEnvelopeOut.slice(0, envLen)}
            height={190}
          />
        </div>
      </div>

      {/* Part 15: Fair Side-by-Side Comparison Tables + Phase Reference Table */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-4">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          3. Fair Method Comparisons (Same Source &amp; Channel Conditions) &amp; Phase-Error Reference
        </h3>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* Generation Comparison Table */}
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 overflow-x-auto">
            <div className="text-xs font-semibold text-[var(--text-primary)] mb-2">
              Generation Methods Compared (BT = {lab.metrics.transmissionBwHz.toFixed(0)} Hz)
            </div>
            <table className="w-full text-[11px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-1.5 pr-2 font-medium">Method</th>
                  <th className="py-1.5 px-2 font-medium">Stages</th>
                  <th className="py-1.5 px-2 font-medium">Supp. (dBc)</th>
                  <th className="py-1.5 px-2 font-medium">Imbalance</th>
                  <th className="py-1.5 pl-2 font-medium">Trade-off</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)]">
                <tr>
                  <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
                    Product Multiplier
                  </td>
                  <td className="py-1.5 px-2 font-mono">1 (×)</td>
                  <td className="py-1.5 px-2 font-mono tabular-nums font-semibold">
                    {txGenMap['product']?.carrierSuppressionDb?.toFixed(1) ?? '—'}
                  </td>
                  <td className="py-1.5 px-2">DC offset / NL</td>
                  <td className="py-1.5 pl-2">Simple linear model; IC offset sensitive</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
                    Balanced AM (±)
                  </td>
                  <td className="py-1.5 px-2 font-mono">3 (2 AM + −)</td>
                  <td className="py-1.5 px-2 font-mono tabular-nums font-semibold">
                    {txGenMap['balanced']?.carrierSuppressionDb?.toFixed(1) ?? '—'}
                  </td>
                  <td className="py-1.5 px-2">Gain/phase arm match</td>
                  <td className="py-1.5 pl-2">Cancels strong AM carriers via symmetry</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
                    Diode Ring + BPF
                  </td>
                  <td className="py-1.5 px-2 font-mono">3 (T1 + Ring + BPF)</td>
                  <td className="py-1.5 px-2 font-mono tabular-nums font-semibold">
                    {txGenMap['ring']?.carrierSuppressionDb?.toFixed(1) ?? '—'}
                  </td>
                  <td className="py-1.5 px-2">Diode/xfmr match</td>
                  <td className="py-1.5 pl-2">High isolation; needs BPF to cut 3fc/5fc</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Demodulation Comparison Table */}
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 overflow-x-auto">
            <div className="text-xs font-semibold text-[var(--text-primary)] mb-2">
              Demodulation &amp; Recovery Methods (Predetection SNR = {lab.predetectionSnrDb.toFixed(1)} dB)
            </div>
            <table className="w-full text-[11px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                  <th className="py-1.5 pr-2 font-medium">Method</th>
                  <th className="py-1.5 px-2 font-medium">Gain</th>
                  <th className="py-1.5 px-2 font-medium">NRMSE</th>
                  <th className="py-1.5 px-2 font-medium">180° Amb.</th>
                  <th className="py-1.5 pl-2 font-medium">Live Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)]">
                <tr>
                  <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
                    Coherent Product
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">
                    {rxDemodMap['coherent']?.outputGainRatio?.toFixed(2) ?? '—'}×
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">
                    {rxDemodMap['coherent']?.recoveredNrmsePct?.toFixed(1) ?? '—'}%
                  </td>
                  <td className="py-1.5 px-2">Manual LO</td>
                  <td className="py-1.5 pl-2">{rxDemodMap['coherent']?.recoveryStatus}</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
                    Squaring Loop
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">
                    {rxDemodMap['squaring']?.outputGainRatio?.toFixed(2) ?? '—'}×
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">
                    {rxDemodMap['squaring']?.recoveredNrmsePct?.toFixed(1) ?? '—'}%
                  </td>
                  <td className="py-1.5 px-2">Yes (±π ÷2)</td>
                  <td className="py-1.5 pl-2">{rxDemodMap['squaring']?.recoveryStatus}</td>
                </tr>
                <tr>
                  <td className="py-1.5 pr-2 font-medium text-[var(--text-primary)]">
                    Costas I/Q Loop
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">
                    {rxDemodMap['costas']?.outputGainRatio?.toFixed(2) ?? '—'}×
                  </td>
                  <td className="py-1.5 px-2 font-mono tabular-nums">
                    {rxDemodMap['costas']?.recoveredNrmsePct?.toFixed(1) ?? '—'}%
                  </td>
                  <td className="py-1.5 px-2">Yes (0°/180°)</td>
                  <td className="py-1.5 pl-2">{rxDemodMap['costas']?.recoveryStatus}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Preserved Phase-Error Reference Table */}
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              LO Phase Error Reference Table: y(t) ∝ m(t) cos(φ)
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>0° maximizes recovered SNR (+3 dB coherent gain over envelope detection)</span>
            </span>
          </div>
          <table className="w-full text-[11px] font-mono border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)] text-left">
                <th className="py-1.5 pr-3">Phase Error φ</th>
                <th className="py-1.5 px-3">Amplitude cos(φ)</th>
                <th className="py-1.5 px-3">Power Gain (dB)</th>
                <th className="py-1.5 pl-3 font-sans">Observed Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {PHASE_ERROR_REFERENCE.map((row) => (
                <tr key={row.phi} className="text-[var(--text-secondary)]">
                  <td className="py-1.5 pr-3 font-semibold text-[var(--text-primary)]">{row.phi}</td>
                  <td className="py-1.5 px-3 tabular-nums">{row.cosPhi}</td>
                  <td className="py-1.5 px-3 tabular-nums">{row.lossDb}</td>
                  <td className="py-1.5 pl-3 font-sans">{row.effect}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

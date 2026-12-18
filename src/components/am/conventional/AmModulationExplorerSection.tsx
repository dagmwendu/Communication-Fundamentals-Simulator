import { MathFormula } from '../../MathBlock';
import { SpectrumPlot, TimePlot } from '../../plots';
import type { ConventionalAmLabResult } from '../../../engine/conventionalAmLab';
import { AmModulationEnvelopePlot } from './AmModulationEnvelopePlot';

export interface AmModulationExplorerSectionProps {
  labData: ConventionalAmLabResult;
  modulationIndex: number;
  onModulationIndexChange: (mu: number) => void;
  carrierHz: number;
  carrierAmpV: number;
  messageFreqHz: number;
  messageAmpV: number;
}

const MU_PRESETS: Array<{
  mu: number;
  tag: string;
  preserved?: boolean;
}> = [
  { mu: 0.0, tag: 'Unmodulated' },
  { mu: 0.25, tag: 'Undermod.', preserved: true },
  { mu: 0.5, tag: '50% mod.' },
  { mu: 0.64, tag: 'Broadcast', preserved: true },
  { mu: 1.0, tag: '100% mod.', preserved: true },
  { mu: 1.2, tag: 'Overmod.', preserved: true },
  { mu: 2.0, tag: 'Severe (2.0)' },
];

const REGIME_TABLE = [
  { range: 'μ = 0', label: 'Unmodulated carrier', note: 'Psb = 0 W; envelope = Ac constant' },
  { range: '0 < μ < 1', label: 'Undermodulation', note: 'Positive envelope; clean diode detection' },
  { range: 'μ = 1', label: '100% modulation', note: 'Envelope touches 0 V; max tone η = 33.33%' },
  { range: '1 < μ ≤ 2', label: 'Overmodulation', note: 'E(t) < 0 flips carrier 180°; diode distorts' },
];

export function AmModulationExplorerSection({
  labData,
  modulationIndex,
  onModulationIndexChange,
  carrierHz,
  carrierAmpV,
  messageFreqHz,
  messageAmpV,
}: AmModulationExplorerSectionProps) {
  const { chain, regime } = labData;
  const activeMu = chain.effectiveMu;
  const acEff = chain.effectiveCarrierAmp;
  const sbPeakV = (activeMu * acEff) / 2;

  const envSlice = Math.min(
    labData.timeAxisSec.length,
    Math.round(labData.sampleRateHz * Math.min(0.036, Math.max(0.018, 3.2 / Math.max(40, messageFreqHz)))),
  );
  const rfSlice = Math.min(labData.timeAxisSec.length, Math.round(labData.sampleRateHz * 0.006));
  const specSpan = Math.max(1200, chain.messageBwHz * 2.2, messageFreqHz * 9);

  const handleNumericChange = (raw: string) => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return;
    onModulationIndexChange(Math.max(0, Math.min(2, Number(parsed.toFixed(2)))));
  };

  return (
    <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
      {/* Header & Regime Badge */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Conventional AM Fundamentals &amp; Continuous Modulation Index Explorer
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
            Conventional AM models <span className="font-mono">s(t) = Ac[1 + μ·m(t)]cos(2πfct)</span> where signed modulation factor{' '}
            <span className="font-mono">E(t) = Ac[1 + μ·m(t)]</span> must stay ≥ 0 for distortionless diode envelope detection.
          </p>
        </div>
        <div
          data-testid="am-regime-badge"
          className={`text-xs font-mono px-2.5 py-1 rounded border shrink-0 font-semibold ${
            regime.id === 'overmodulation'
              ? 'bg-amber-500/12 border-amber-500/50 text-amber-700 dark:text-amber-300'
              : regime.id === 'unmodulated'
              ? 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
              : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          μ = {activeMu.toFixed(2)} · {regime.label}
        </div>
      </div>

      {/* Equations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
        <div className="rounded bg-[var(--bg-surface-muted)] px-3 py-2 overflow-x-auto">
          <MathFormula tex="s(t)=A_c[1+\mu m(t)]\cos(2\pi f_c t),\quad E(t)=A_c[1+\mu m(t)]" />
        </div>
        <div className="rounded bg-[var(--bg-surface-muted)] px-3 py-2 overflow-x-auto">
          <MathFormula tex="E_{\max}=A_c(1+\mu),\quad E_{\min}=A_c(1-\mu),\quad |E_{\text{obs}}(t)|=A_c|1+\mu m(t)|" />
        </div>
      </div>

      {/* Continuous Modulation Index Control (Slider + Numeric Input + Presets) */}
      <div className="rounded-md bg-[var(--bg-surface-muted)]/60 border border-[var(--border-hairline)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Continuous Modulation Index Control (μ = 0.00 to 2.00)
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Updates modulated waveform, envelopes, zero crossings, detector behavior, spectrum, power &amp; efficiency live.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-mono text-[var(--text-secondary)]">
              <span>μ =</span>
              <input
                type="number"
                data-testid="am-mu-input"
                min={0}
                max={2}
                step={0.01}
                value={Number(modulationIndex.toFixed(2))}
                onChange={(e) => handleNumericChange(e.target.value)}
                className="w-20 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono tabular-nums text-xs"
              />
            </label>
          </div>
        </div>

        <input
          type="range"
          data-testid="am-mu-slider"
          min={0}
          max={2}
          step={0.01}
          value={modulationIndex}
          onChange={(e) => onModulationIndexChange(Number(e.target.value))}
          className="w-full accent-[var(--accent-primary)]"
        />

        <div className="grid grid-cols-3 sm:grid-cols-7 gap-1.5">
          {MU_PRESETS.map((preset) => {
            const isActive = Math.abs(activeMu - preset.mu) < 0.015;
            return (
              <button
                key={preset.mu}
                type="button"
                data-testid={`am-mu-preset-${preset.mu.toFixed(2)}`}
                onClick={() => onModulationIndexChange(preset.mu)}
                className={`text-left rounded border px-2 py-1.5 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className="text-[11px] font-mono font-semibold">μ={preset.mu.toFixed(2)}</div>
                <div
                  className={`text-[9.5px] truncate ${
                    isActive ? 'text-white/90' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {preset.tag}
                </div>
              </button>
            );
          })}
        </div>

        {/* Dynamic Envelope & Operating Condition Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px] font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[10px] text-[var(--text-muted)] font-sans">Envelope Max Emax</div>
            <div className="font-semibold text-[var(--text-primary)]">{labData.envelopeMaxV.toFixed(2)} V</div>
          </div>
          <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[10px] text-[var(--text-muted)] font-sans">Signed Emin / |E|min</div>
            <div
              className={`font-semibold ${
                labData.envelopeMinSignedV < -1e-4
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-[var(--text-primary)]'
              }`}
            >
              {labData.envelopeMinSignedV.toFixed(2)} V / {labData.envelopeMinMagV.toFixed(2)} V
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[10px] text-[var(--text-muted)] font-sans">Zero Crossings / Inv.</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {labData.zeroCrossingTimesSec.length} ({labData.envelopeMetrics.hasInversionDistortion ? 'Phase flip 180°' : 'None'})
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[10px] text-[var(--text-muted)] font-sans">Efficiency η (Active)</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {labData.power.efficiencyPct.toFixed(2)}%
            </div>
          </div>
        </div>

        <div className="text-[11px] text-[var(--text-secondary)] bg-[var(--bg-surface)] rounded px-3 py-2 border border-[var(--border-hairline)]">
          <strong className="text-[var(--text-primary)]">
            {regime.label} ({regime.rangeLabel}):
          </strong>{' '}
          {labData.waveform === 'pulse' && labData.pulsePolarity === 'unipolar' && activeMu > 1
            ? 'For a unipolar [0, 1] pulse, m(t) ≥ 0 keeps E(t) = Ac[1 + μ·m(t)] ≥ Ac > 0 without phase reversal even though μ > 1; switch to Bipolar (±1) or Sinusoid/Square/Triangle to observe overmodulation inversion.'
            : regime.description}
        </div>
      </div>

      {/* Primary Modulation & Envelope Visualization */}
      <AmModulationEnvelopePlot
        title={`Modulated RF s(t) = Ac[1 + μ·m(t)]cos(2πfct) & Envelope (μ = ${activeMu.toFixed(2)})`}
        timeAxisSec={labData.timeAxisSec.slice(0, envSlice)}
        amSignal={labData.amSignalExact.slice(0, envSlice)}
        signedEnvelope={labData.signedEnvelope.slice(0, envSlice)}
        upperEnvelopeMag={labData.upperEnvelopeMag.slice(0, envSlice)}
        lowerEnvelopeMag={labData.lowerEnvelopeMag.slice(0, envSlice)}
        inversionMask={labData.inversionMask.slice(0, envSlice)}
        zeroCrossingTimesSec={labData.zeroCrossingTimesSec}
        envelopeMaxV={labData.envelopeMaxV}
        envelopeMinSignedV={labData.envelopeMinSignedV}
        mu={activeMu}
        height={260}
        testId="am-envelope-explorer-plot"
      />

      {/* Synchronized Message, Carrier, Multi-mu Comparison & Multi-Harmonic RF Spectrum */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TimePlot
          title="Normalized Message m_n(t) vs Unmodulated Carrier c(t)"
          timeAxisSec={labData.timeAxisSec.slice(0, rfSlice)}
          traces={[
            { label: 'Carrier c(t) = Ac cos(2πfct)', role: 'carrier', samples: labData.carrierReference.slice(0, rfSlice) },
            { label: 'Normalized m_n(t)', role: 'message', samples: labData.messageNormalized.slice(0, rfSlice) },
          ]}
          height={205}
        />

        <TimePlot
          title="Envelope Comparison Across μ = 0.5, 1.0, 1.2, 2.0 (Signed E(t))"
          timeAxisSec={labData.timeAxisSec.slice(0, envSlice)}
          traces={[
            { label: 'μ=0.5 (Under)', role: 'message', samples: labData.multiMuComparison[0].signedEnv.slice(0, envSlice) },
            { label: 'μ=1.0 (100%)', role: 'modulated', samples: labData.multiMuComparison[1].signedEnv.slice(0, envSlice) },
            { label: 'μ=1.2 (Over)', role: 'carrier', samples: labData.multiMuComparison[2].signedEnv.slice(0, envSlice), dashed: true },
            { label: 'μ=2.0 (Severe)', role: 'recovered', samples: labData.multiMuComparison[3].signedEnv.slice(0, envSlice), dashed: true },
          ]}
          height={205}
        />
      </div>

      <SpectrumPlot
        title={`RF Carrier & Multi-Harmonic Sideband Spectrum |S(f)| (fc = ${carrierHz} Hz, μ = ${activeMu.toFixed(2)})`}
        freqHz={labData.rfSpectrumFreqHz}
        traces={[{ label: '|S_AM(f)|', role: 'modulated', magValues: labData.rfSpectrumMagV }]}
        minFreqHz={Math.max(0, carrierHz - specSpan)}
        maxFreqHz={carrierHz + specSpan}
        bandwidthBracketHz={[Math.max(0, carrierHz - chain.messageBwHz), carrierHz + chain.messageBwHz]}
        annotations={[
          { x: carrierHz, y: acEff * 0.9, label: `fc (${acEff.toFixed(2)}V)` },
        ]}
        height={215}
      />

      {/* Operating Condition Classification Reference & Symbol Summary */}
      <details className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]/50 px-3 py-2 text-xs">
        <summary className="cursor-pointer font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
          Operating Regimes, Symbols &amp; Power Summary (R = {chain.loadResistanceOhm} Ω, Ac_eff = {acEff.toFixed(2)} V)
        </summary>
        <div className="mt-2 pt-2 border-t border-[var(--border-hairline)] grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] text-[var(--text-secondary)]">
          <div className="space-y-1">
            {REGIME_TABLE.map((row) => (
              <div key={row.range} className="flex justify-between gap-2 border-b border-[var(--border-hairline)]/60 pb-0.5">
                <span className="font-mono font-semibold text-[var(--text-primary)]">{row.range}</span>
                <span>{row.label}: {row.note}</span>
              </div>
            ))}
          </div>
          <div className="space-y-1 font-mono">
            <div>Pc = {labData.power.carrierPowerW.toFixed(4)} W (Pc_eff = {labData.power.effectiveCarrierPowerW.toFixed(4)} W)</div>
            <div>PUSB = {labData.power.usbPowerW.toFixed(4)} W, PLSB = {labData.power.lsbPowerW.toFixed(4)} W</div>
            <div>Psb = {labData.power.sidebandPowerW.toFixed(4)} W, Pt = {labData.power.totalPowerW.toFixed(4)} W</div>
            <div>Sideband peak (tone) = μAc/2 = {sbPeakV.toFixed(3)} V · Am = {messageAmpV.toFixed(2)} V · Ac = {carrierAmpV.toFixed(2)} V</div>
          </div>
        </div>
      </details>
    </section>
  );
}

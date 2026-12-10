import { ArrowRight } from 'lucide-react';
import type {
  ArmstrongLabResult,
  DirectVcoResult,
  GenerationMethodComparisonRow,
  PllDirectFmResult,
} from '../../../engine/fmGenLab';
import { MathFormula } from '../../MathBlock';

export interface GenerationComparisonSectionProps {
  rows: GenerationMethodComparisonRow[];
  armstrong: ArmstrongLabResult;
  directVco: DirectVcoResult;
  pll: PllDirectFmResult;
  messageFreqHz: number;
  onSyncDirectToArmstrong: () => void;
  onOpenSpectrumTopic: () => void;
}

export function GenerationComparisonSection({
  rows,
  armstrong,
  directVco,
  pll,
  messageFreqHz,
  onSyncDirectToArmstrong,
  onOpenSpectrumTopic,
}: GenerationComparisonSectionProps) {
  return (
    <section
      id="fmgen-comparison"
      aria-labelledby="fmgen-comparison-heading"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-xs font-medium text-[var(--accent-primary)]">
            Cross-Method Engineering Comparison &amp; Bandwidth Summary
          </div>
          <h2 id="fmgen-comparison-heading" className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">
            Direct Method vs Indirect (Armstrong) Method &amp; Final PA Bandwidth
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onSyncDirectToArmstrong}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors whitespace-nowrap shrink-0"
          >
            Match Direct VCO to Armstrong (fc={armstrong.finalFormulaFcHz} Hz, Δf={armstrong.finalFormulaDevHz} Hz)
          </button>
          <button
            type="button"
            onClick={onOpenSpectrumTopic}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[var(--accent-primary)] text-white hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <span>Open FM Spectrum &amp; Bandwidth</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Comparison Matrix */}
      <div className="overflow-x-auto rounded border border-[var(--border-hairline)]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
              <th className="py-2 px-3 font-medium">Architecture</th>
              <th className="py-2 px-2.5 font-medium">Achieved fc</th>
              <th className="py-2 px-2.5 font-medium">Deviation Δf &amp; β</th>
              <th className="py-2 px-2.5 font-medium">Carson BW</th>
              <th className="py-2 px-2.5 font-medium">Carrier Stability</th>
              <th className="py-2 px-2.5 font-medium">Linearity &amp; Loop Tradeoff</th>
              <th className="py-2 px-3 font-medium">Phase Noise &amp; Stages</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {rows.map((r) => (
              <tr key={r.method} className="hover:bg-[var(--bg-surface-muted)]/50">
                <td className="py-2 px-3 font-semibold text-[var(--text-primary)] whitespace-nowrap">{r.method}</td>
                <td className="py-2 px-2.5 font-mono tabular-nums">{r.achievedFcHz.toFixed(0)} Hz</td>
                <td className="py-2 px-2.5 font-mono tabular-nums">
                  {r.achievedDevHz.toFixed(0)} Hz · β={r.beta.toFixed(2)}
                </td>
                <td className="py-2 px-2.5 font-mono tabular-nums">{r.carsonBwHz.toFixed(0)} Hz</td>
                <td className="py-2 px-2.5 text-[var(--text-secondary)]">{r.carrierStability}</td>
                <td className="py-2 px-2.5 text-[var(--text-secondary)]">{r.linearityBehavior}</td>
                <td className="py-2 px-3 text-[var(--text-secondary)]">
                  <div>{r.phaseNoiseImpact}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">{r.complexitySummary}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bandwidth & PA Output Verification Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
          <div className="text-[var(--text-muted)]">Carson&apos;s Rule Transmission Bandwidth</div>
          <div className="text-sm font-mono font-semibold text-[var(--text-primary)] tabular-nums">
            Armstrong BT = {armstrong.carsonBwHz.toFixed(0)} Hz · VCO BT = {directVco.carsonBwHz.toFixed(0)} Hz
          </div>
          <MathFormula tex="B_T = 2(\Delta f + f_{m,\max}) = 2(\Delta f + W)" />
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
          <div className="text-[var(--text-muted)]">Message Rate Invariance Across Multipliers</div>
          <div className="text-sm font-mono font-semibold text-[var(--text-primary)] tabular-nums">
            fm = {messageFreqHz} Hz constant (Stage 1 → ×{armstrong.totalMultFactor} PA)
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Multipliers scale carrier fc and deviation Δf (hence β), while modulating frequency fm stays strictly unchanged.
          </p>
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
          <div className="text-[var(--text-muted)]">Class-C PA &amp; Carrier Drift Snapshot</div>
          <div className="text-sm font-mono font-semibold text-[var(--text-primary)] tabular-nums">
            PA P_out = {armstrong.paPowerW.toFixed(2)} W · PLL err = {pll.finalFreqErrorHz.toFixed(1)} Hz
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Ideal PA amplifies RF power without altering fc, Δf, or β due to FM&apos;s constant envelope.
          </p>
        </div>
      </div>
    </section>
  );
}

import { MathFormula } from '../../MathBlock';
import { AnglePhasorCanvas } from './AnglePhasorCanvas';
import { FmPmEquivalenceVisualizations } from './FmPmEquivalenceVisualizations';
import type {
  AngleIntroParams,
  AngleIntroResult,
  HighlightQuantity,
  PhasorCarrierMode,
} from '../../../engine/angleIntroLab';

export interface AngleConceptAndTheorySectionProps {
  params: AngleIntroParams;
  simData: AngleIntroResult;
  cursorIdx: number;
  onCursorIdxChange: (idx: number) => void;
  phasorMode: PhasorCarrierMode;
  onPhasorModeChange: (m: PhasorCarrierMode) => void;
  isPlaying: boolean;
  speedMultiplier: number;
  onTogglePlay: () => void;
  onResetCursor: () => void;
  onSpeedChange: (speed: number) => void;
  highlightQty: HighlightQuantity;
  onToggleHighlightQty: (q: HighlightQuantity) => void;
}

export function AngleConceptAndTheorySection({
  params,
  simData,
  cursorIdx,
  onCursorIdxChange,
  phasorMode,
  onPhasorModeChange,
  isPlaying,
  speedMultiplier,
  onTogglePlay,
  onResetCursor,
  onSpeedChange,
  highlightQty,
  onToggleHighlightQty,
}: AngleConceptAndTheorySectionProps) {
  const { metrics } = simData;
  const cursorT = simData.timeAxisSec[cursorIdx] ?? 0;
  const cursorTimeMs = cursorT * 1000;
  const refAngleRad = simData.unmodPsiRad[cursorIdx] ?? 0;
  const visualRefAngleRad =
    2 * Math.PI * 2.5 * (cursorT / Math.max(1e-6, simData.durationSec)) +
    (params.initialPhaseDeg * Math.PI) / 180;
  const activePhiRad =
    phasorMode === 'fm'
      ? simData.fmPhiRad[cursorIdx] ?? 0
      : phasorMode === 'pm'
      ? simData.pmPhiRad[cursorIdx] ?? 0
      : 0;
  const activeInstFreqHz =
    phasorMode === 'fm'
      ? simData.fmInstFreqHz[cursorIdx] ?? params.carrierHz
      : phasorMode === 'pm'
      ? simData.pmInstFreqHz[cursorIdx] ?? params.carrierHz
      : params.carrierHz;

  const comparisonRows: Array<{
    id: HighlightQuantity;
    quantity: string;
    pmFormula: string;
    pmLive: string;
    fmFormula: string;
    fmLive: string;
  }> = [
    {
      id: 'phase-dev',
      quantity: 'Phase deviation φ(t)',
      pmFormula: 'k_p\\,m(t)',
      pmLive: `${(simData.pmPhiRad[cursorIdx] ?? 0).toFixed(2)} rad`,
      fmFormula: '2\\pi k_f\\!\\int_{t_0}^{t} m(\\tau)\\,d\\tau + \\phi_0',
      fmLive: `${(simData.fmPhiRad[cursorIdx] ?? 0).toFixed(2)} rad`,
    },
    {
      id: 'inst-freq',
      quantity: 'Instantaneous frequency fi(t)',
      pmFormula: 'f_c + \\frac{k_p}{2\\pi}\\frac{dm(t)}{dt}',
      pmLive: `${(simData.pmInstFreqHz[cursorIdx] ?? params.carrierHz).toFixed(0)} Hz`,
      fmFormula: 'f_c + k_f\\,m(t)',
      fmLive: `${(simData.fmInstFreqHz[cursorIdx] ?? params.carrierHz).toFixed(0)} Hz`,
    },
    {
      id: 'freq-dev',
      quantity: 'Frequency deviation fd(t) = fi(t) − fc',
      pmFormula: '\\frac{k_p}{2\\pi}\\frac{dm(t)}{dt}',
      pmLive: `${(simData.pmFreqDevHz[cursorIdx] ?? 0) >= 0 ? '+' : ''}${(simData.pmFreqDevHz[cursorIdx] ?? 0).toFixed(0)} Hz`,
      fmFormula: 'k_f\\,m(t)',
      fmLive: `${(simData.fmFreqDevHz[cursorIdx] ?? 0) >= 0 ? '+' : ''}${(simData.fmFreqDevHz[cursorIdx] ?? 0).toFixed(0)} Hz`,
    },
    {
      id: 'max-phase',
      quantity: 'Maximum phase deviation Δφ',
      pmFormula: 'k_p \\max|m(t)|',
      pmLive: `${metrics.pmPeakPhaseDevRad.toFixed(2)} rad (${((metrics.pmPeakPhaseDevRad * 180) / Math.PI).toFixed(0)}°)`,
      fmFormula: '\\max_{t\\in W} |\\phi_{\\text{FM}}(t) - \\phi_0|',
      fmLive: `${metrics.fmPeakPhaseDevRad.toFixed(2)} rad${metrics.isSingleTone ? ` (= βf = ${metrics.fmBetaSingleTone?.toFixed(2)})` : ' (window)'}`,
    },
    {
      id: 'max-freq',
      quantity: 'Maximum frequency deviation Δf',
      pmFormula: '\\frac{k_p}{2\\pi}\\max\\left|\\frac{dm}{dt}\\right|',
      pmLive: `${metrics.pmPeakFreqDevHz.toFixed(0)} Hz`,
      fmFormula: 'k_f \\max|m(t)|',
      fmLive: `${metrics.fmPeakFreqDevHz.toFixed(0)} Hz`,
    },
  ];

  return (
    <div className="space-y-5">
      {/* SECTION 1: Understanding FM and PM + Rotating Phasor */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            1 · Understanding Frequency Modulation (FM) and Phase Modulation (PM)
          </h2>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            Angle modulation modifies ψ(t), not ideal amplitude Ac
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-7 space-y-3 text-sm text-[var(--text-secondary)]">
            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Start with the unmodulated carrier
              </div>
              <div className="text-sm text-[var(--text-primary)]">
                <MathFormula tex={`c(t) = A_c \\cos(2\\pi f_c t + \\theta_0)`} />
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[var(--text-secondary)] pt-1">
                <li>
                  <strong className="text-[var(--text-primary)]">Ac</strong> = {params.carrierAmpV.toFixed(2)} V (constant phasor length)
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">fc</strong> = {params.carrierHz} Hz (carrier rate)
                </li>
                <li>
                  <strong className="text-[var(--text-primary)]">θ0</strong> = {params.initialPhaseDeg}° (initial phase)
                </li>
              </ul>
            </div>

            <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                General angle-modulated signal &amp; central instantaneous frequency rate law
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2 items-center text-[var(--text-primary)]">
                <MathFormula tex={`s(t) = A_c\\cos[\\psi(t)],\\quad \\psi(t) = 2\\pi f_c t + \\theta_0 + \\phi(t)`} />
                <MathFormula tex={`f_i(t) = \\frac{1}{2\\pi}\\frac{d\\psi(t)}{dt} = f_c + \\frac{1}{2\\pi}\\frac{d\\phi(t)}{dt}`} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Total Instantaneous Phase ψ(t)
                  </div>
                  <p className="mt-0.5 text-[var(--text-secondary)]">
                    Complete angle inside cosine: unmodulated carrier phase <span className="font-mono">2πfc t + θ0</span> plus modulation offset.
                  </p>
                </div>
                <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-2.5">
                  <div className="font-semibold text-[var(--accent-primary)]">
                    Phase Deviation φ(t)
                  </div>
                  <p className="mt-0.5 text-[var(--text-secondary)]">
                    Extra angular shift caused solely by <span className="font-mono">m(t)</span>—never confuse <span className="font-mono">φ(t)</span> with total angle <span className="font-mono">ψ(t)</span>!
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <AnglePhasorCanvas
              mode={phasorMode}
              onModeChange={onPhasorModeChange}
              carrierAmpV={params.carrierAmpV}
              refAngleRad={refAngleRad}
              visualRefAngleRad={visualRefAngleRad}
              phiRad={activePhiRad}
              instFreqHz={activeInstFreqHz}
              carrierHz={params.carrierHz}
              cursorTimeMs={cursorTimeMs}
              isPlaying={isPlaying}
              speedMultiplier={speedMultiplier}
              onTogglePlay={onTogglePlay}
              onResetCursor={onResetCursor}
              onSpeedChange={onSpeedChange}
            />
          </div>
        </div>
      </section>

      {/* SECTIONS 2 & 3: Dedicated PM and FM Learning Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* SECTION 2: Phase Modulation (PM) */}
        <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              2 · Phase Modulation (PM)
            </h2>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              kp = {params.kpRadPerV.toFixed(2)} rad/V
            </span>
          </div>

          <p className="text-xs font-medium text-[var(--text-primary)]">
            In PM, instantaneous phase deviation is directly proportional to the message signal m(t).
          </p>

          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1.5 text-xs text-[var(--text-primary)]">
            <div>
              <MathFormula tex={`\\phi_{\\text{PM}}(t) = k_p\\,m(t),\\quad s_{\\text{PM}}(t)=A_c\\cos[2\\pi f_c t + k_p\\,m(t)]`} />
            </div>
            <div>
              <MathFormula tex={`f_{i,\\text{PM}}(t) = f_c + \\frac{k_p}{2\\pi}\\frac{dm(t)}{dt},\\quad f_{d,\\text{PM}}(t) = \\frac{k_p}{2\\pi}\\frac{dm(t)}{dt}`} />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1">
              <MathFormula tex={`\\Delta\\phi_{\\text{PM}} = k_p \\max|m(t)| = ${metrics.pmPeakPhaseDevRad.toFixed(2)}\\text{ rad}`} />
              <MathFormula tex={`\\Delta f_{\\text{PM}} = \\frac{k_p}{2\\pi}\\max\\left|\\frac{dm}{dt}\\right| = ${metrics.pmPeakFreqDevHz.toFixed(0)}\\text{ Hz}`} />
            </div>
          </div>

          <ul className="space-y-1 text-xs text-[var(--text-secondary)] list-disc pl-4">
            <li>PM phase deviation tracks <span className="font-mono text-[var(--text-primary)]">m(t)</span> directly; frequency deviation tracks message slope <span className="font-mono text-[var(--text-primary)]">dm/dt</span>.</li>
            <li>Large positive slope raises <span className="font-mono">fi(t) &gt; fc</span>; negative slope drops <span className="font-mono">fi(t) &lt; fc</span>.</li>
            <li>On constant message plateaus (<span className="font-mono">dm/dt = 0</span>), <span className="font-mono">fi(t)</span> returns to <span className="font-mono">fc</span> even while the carrier holds a constant phase offset!</li>
            <li>
              {metrics.isSingleTone
                ? `Single-tone PM modulation index βp = kp·Am = ${metrics.pmBetaSingleTone?.toFixed(2)} rad (maximum phase deviation).`
                : 'General waveform active: peak ΔφPM = kp max|m(t)| applies cleanly; ΔfPM depends on the waveform slope.'}
            </li>
          </ul>
        </section>

        {/* SECTION 3: Frequency Modulation (FM) */}
        <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              3 · Frequency Modulation (FM)
            </h2>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              kf = {params.kfHzPerV.toFixed(0)} Hz/V
            </span>
          </div>

          <p className="text-xs font-medium text-[var(--text-primary)]">
            In FM, instantaneous frequency deviation is directly proportional to the message signal m(t).
          </p>

          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1.5 text-xs text-[var(--text-primary)]">
            <div>
              <MathFormula tex={`f_{i,\\text{FM}}(t) = f_c + k_f\\,m(t),\\quad f_{d,\\text{FM}}(t) = k_f\\,m(t)`} />
            </div>
            <div>
              <MathFormula tex={`\\phi_{\\text{FM}}(t) = 2\\pi k_f \\!\\int_{t_0}^{t} m(\\tau)\\,d\\tau + \\phi_0,\\quad s_{\\text{FM}}(t)=A_c\\cos[2\\pi f_c t + \\phi_{\\text{FM}}(t)]`} />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1">
              <MathFormula tex={`\\Delta f_{\\text{FM}} = k_f \\max|m(t)| = ${metrics.fmPeakFreqDevHz.toFixed(0)}\\text{ Hz}`} />
              <MathFormula
                tex={
                  metrics.isSingleTone
                    ? `\\beta_f = \\frac{\\Delta f_{\\text{FM}}}{f_m} = ${(metrics.fmBetaSingleTone ?? 0).toFixed(2)}`
                    : `\\Delta\\phi_{\\text{FM}} = \\max_{W}|\\phi_{\\text{FM}}-\\phi_0| = ${metrics.fmPeakPhaseDevRad.toFixed(2)}\\text{ rad}`
                }
              />
            </div>
          </div>

          <ul className="space-y-1 text-xs text-[var(--text-secondary)] list-disc pl-4">
            <li>FM frequency tracks <span className="font-mono text-[var(--text-primary)]">m(t)</span>: positive <span className="font-mono">m(t)</span> shifts <span className="font-mono">fi &gt; fc</span>, negative shifts <span className="font-mono">fi &lt; fc</span>, zero gives <span className="font-mono">fi = fc</span>.</li>
            <li>FM phase deviation equals accumulated message area (<span className="font-mono">t0 = 0, φ0 = 0</span>) over time.</li>
            <li>
              {metrics.hasDcComponent
                ? `DC component detected (mean = ${metrics.messageDcV.toFixed(2)} V): integrating DC creates a continuous phase ramp corresponding to a persistent carrier frequency offset kf·DC.`
                : 'Zero-mean message: phase deviation oscillates periodically without unbounded phase-ramp drift.'}
            </li>
            <li>
              {metrics.isSingleTone
                ? `Single-tone FM index βf = ΔfFM / fm = ${(metrics.fmBetaSingleTone ?? 0).toFixed(2)} applies strictly to pure sinusoids.`
                : 'Non-sinusoidal message: βf = Δf/fm is a single-tone formula only—use window ΔφFM or deviation ratio D = Δf/W instead.'}
            </li>
          </ul>
        </section>
      </div>

      {/* SECTION 4: Major Interactive FM vs PM Comparison & Equivalence */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            4 · Interactive Comparison: FM vs PM (Same Input m(t), Ac, fc)
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Click any row below to highlight that quantity in the synchronized plots
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-semibold">Quantity (Click to Highlight)</th>
                <th className="py-2 px-3 font-semibold">PM Formula &amp; Live Value</th>
                <th className="py-2 pl-3 font-semibold">FM Formula &amp; Live Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {comparisonRows.map((row) => {
                const isSelected = highlightQty === row.id;
                return (
                  <tr
                    key={row.id}
                    className={
                      isSelected
                        ? 'bg-[var(--bg-surface-muted)] ring-1 ring-inset ring-[var(--accent-primary)]'
                        : 'hover:bg-[var(--bg-surface-muted)] transition-colors'
                    }
                  >
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => onToggleHighlightQty(row.id)}
                        aria-pressed={isSelected}
                        className={`text-left font-medium underline-offset-2 hover:underline ${
                          isSelected ? 'text-[var(--accent-primary)] font-semibold' : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {row.quantity}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 space-y-0.5">
                      <div className="text-[var(--text-primary)]">
                        <MathFormula tex={row.pmFormula} />
                      </div>
                      <div className="font-mono text-[11px] text-[var(--accent-primary)] font-semibold">
                        {row.pmLive}
                      </div>
                    </td>
                    <td className="py-2.5 pl-3 space-y-0.5">
                      <div className="text-[var(--text-primary)]">
                        <MathFormula tex={row.fmFormula} />
                      </div>
                      <div className="font-mono text-[11px] text-sky-700 dark:text-sky-400 font-semibold">
                        {row.fmLive}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <FmPmEquivalenceVisualizations
          params={params}
          simData={simData}
          cursorIdx={cursorIdx}
          onCursorIdxChange={onCursorIdxChange}
        />
      </section>
    </div>
  );
}

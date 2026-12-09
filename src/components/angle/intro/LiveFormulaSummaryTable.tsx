import type { AngleIntroParams, AngleIntroResult } from '../../../engine/angleIntroLab';

export interface LiveFormulaSummaryTableProps {
  params: AngleIntroParams;
  simData: AngleIntroResult;
}

export function LiveFormulaSummaryTable({ params, simData }: LiveFormulaSummaryTableProps) {
  const { metrics } = simData;
  const isSine = metrics.isSingleTone;

  return (
    <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2">
        <h2 className="text-sm font-bold text-[var(--text-primary)]">
          12 · Separate FM &amp; PM Numerical Summary (Computed from Simulated Waveform)
        </h2>
        <span className="text-[11px] font-mono text-[var(--text-muted)]">
          {isSine
            ? 'Single-tone sinusoid active (β formulas valid)'
            : `Arbitrary ${params.waveform} active (window-integrated / slope-derived)`}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
              <th className="py-2 pr-3 font-semibold">Quantity</th>
              <th className="py-2 px-3 font-semibold">FM Value &amp; Unit</th>
              <th className="py-2 pl-3 font-semibold">PM Value &amp; Unit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
            <tr>
              <td className="py-2 pr-3 font-sans font-medium text-[var(--text-primary)]">Sensitivity</td>
              <td className="py-2 px-3 text-sky-700 dark:text-sky-400">
                kf = {params.kfHzPerV.toFixed(0)} Hz/V ({(params.kfHzPerV / 1000).toFixed(2)} kHz/V)
              </td>
              <td className="py-2 pl-3 text-[var(--accent-primary)]">
                kp = {params.kpRadPerV.toFixed(2)} rad/V ({((params.kpRadPerV * 180) / Math.PI).toFixed(1)} deg/V)
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-sans font-medium text-[var(--text-primary)]">
                Peak phase deviation Δφ
              </td>
              <td className="py-2 px-3">
                {metrics.fmPeakPhaseDevRad.toFixed(2)} rad ({((metrics.fmPeakPhaseDevRad * 180) / Math.PI).toFixed(0)}°)
                <span className="block font-sans text-[10px] text-[var(--text-muted)]">
                  {isSine ? 'Single-tone βf = ΔfFM / fm' : 'Numeric max |φFM(t) − φ0| over window'}
                </span>
              </td>
              <td className="py-2 pl-3">
                {metrics.pmPeakPhaseDevRad.toFixed(2)} rad ({((metrics.pmPeakPhaseDevRad * 180) / Math.PI).toFixed(0)}°)
                <span className="block font-sans text-[10px] text-[var(--text-muted)]">
                  kp · max|m(t)|
                </span>
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-sans font-medium text-[var(--text-primary)]">
                Peak frequency deviation Δf
              </td>
              <td className="py-2 px-3">
                {metrics.fmPeakFreqDevHz.toFixed(0)} Hz ({(metrics.fmPeakFreqDevHz / 1000).toFixed(2)} kHz)
                <span className="block font-sans text-[10px] text-[var(--text-muted)]">
                  kf · max|m(t)|
                </span>
              </td>
              <td className="py-2 pl-3">
                {metrics.pmPeakFreqDevHz.toFixed(0)} Hz ({(metrics.pmPeakFreqDevHz / 1000).toFixed(2)} kHz)
                <span className="block font-sans text-[10px] text-[var(--text-muted)]">
                  {isSine
                    ? 'Single-tone kp·Am·fm'
                    : '(kp/2π)·max|dm/dt| over window'}
                </span>
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-sans font-medium text-[var(--text-primary)]">
                Single-tone modulation index
              </td>
              <td className="py-2 px-3">
                {isSine && metrics.fmBetaSingleTone !== null
                  ? `βf = ${metrics.fmBetaSingleTone.toFixed(2)}`
                  : `N/A (non-sinusoid; window D ≈ ${(metrics.fmPeakFreqDevHz / Math.max(1, metrics.messageBwHz)).toFixed(2)})`}
              </td>
              <td className="py-2 pl-3">
                {isSine && metrics.pmBetaSingleTone !== null
                  ? `βp = ${metrics.pmBetaSingleTone.toFixed(2)} rad`
                  : `N/A (non-sinusoid; Δφ = ${metrics.pmPeakPhaseDevRad.toFixed(2)} rad)`}
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3 font-sans font-medium text-[var(--text-primary)]">
                Ideal envelope amplitude
              </td>
              <td className="py-2 px-3 text-emerald-700 dark:text-emerald-400">
                Ac = {metrics.fmIdealEnvelopeV.toFixed(2)} V (meas {metrics.fmMeasuredPeakV.toFixed(2)} V)
              </td>
              <td className="py-2 pl-3 text-emerald-700 dark:text-emerald-400">
                Ac = {metrics.pmIdealEnvelopeV.toFixed(2)} V (meas {metrics.pmMeasuredPeakV.toFixed(2)} V)
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

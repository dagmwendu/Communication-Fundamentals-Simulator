import { useMemo } from 'react';
import { Activity, Cpu, ShieldAlert, Zap } from 'lucide-react';
import type { TradeoffLabResult } from '../../../engine/schemesTradeoffLab';
import { BarChartPlot, RadarPlot, TheoryCurvePlot } from '../../plots';

interface TradeoffAnalyticsSectionProps {
  result: TradeoffLabResult;
}

export function TradeoffAnalyticsSection({ result }: TradeoffAnalyticsSectionProps) {
  const { schemes, params, bestCandidateId } = result;

  const radarSeries = useMemo(
    () =>
      schemes.map((s) => ({
        id: s.id,
        label: s.id,
        role: s.role,
        values: s.radarAxes,
      })),
    [schemes],
  );

  const bwBars = useMemo(
    () =>
      schemes.map((s) => ({
        label: s.id,
        value: Number(s.bandwidthRatioW.toFixed(2)),
        role: s.role,
      })),
    [schemes],
  );

  const effBars = useMemo(
    () =>
      schemes.map((s) => ({
        label: s.id,
        value: Number(s.infoBearingPowerPct.toFixed(1)),
        role: s.role,
      })),
    [schemes],
  );

  const snrBars = useMemo(
    () =>
      schemes.map((s) => ({
        label: s.id,
        value: Number(Math.max(-2, s.measuredOutputSnrDb).toFixed(1)),
        theoryValue: Number(Math.max(0, params.inputSnrDb).toFixed(1)),
        role: s.role,
      })),
    [schemes, params.inputSnrDb],
  );

  const complexityBars = useMemo(
    () =>
      schemes.map((s) => ({
        label: s.id,
        value: Number(s.complexity.totalScore.toFixed(1)),
        role: s.role,
      })),
    [schemes],
  );

  const sweepSeries = useMemo(
    () =>
      schemes.map((s) => ({
        label: s.id,
        role: s.role,
        x: result.sweepInputSnrDb,
        y: s.sweepOutputSnrDb,
      })),
    [result.sweepInputSnrDb, schemes],
  );

  const fmScheme = schemes.find((s) => s.id === 'FM')!;
  const fmKneePoint = useMemo(() => {
    if (fmScheme.exceedsChannelBw) return undefined;
    // Locate first sweep point where FM crosses above threshold knee (~11 dB)
    const idx = result.sweepInputSnrDb.findIndex((g) => g >= 11);
    const k = idx >= 0 ? idx : 1;
    const yVal = fmScheme.sweepOutputSnrDb[k] ?? 10;
    if (yVal < 4) return undefined;
    return {
      x: result.sweepInputSnrDb[k],
      y: yVal,
      label: 'FM Threshold Knee (~11 dB)',
    };
  }, [fmScheme.exceedsChannelBw, fmScheme.sweepOutputSnrDb, result.sweepInputSnrDb]);

  return (
    <div className="space-y-4">
      {/* Preserved Radar + 4 Core Bar Charts */}
      <section
        aria-label="Multi-axis radar and core bar metrics"
        className="space-y-4"
      >
        <RadarPlot
          title={`Multi-Axis Performance Trade-Off (${bestCandidateId} Highlighted)`}
          axes={['Spectral Compact', 'Info Power Eff', 'SNR Robustness', 'Rx Simplicity', 'Fidelity']}
          series={radarSeries}
          highlightedId={bestCandidateId}
          height={330}
          testId="schemes-radar-plot"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <BarChartPlot
            title="RF Bandwidth Ratio (BT / W)"
            xLabel="Modulation Scheme"
            yLabel="Expansion Ratio"
            yUnit="×W"
            bars={bwBars}
            showLegend={false}
            height={240}
            testId="schemes-bandwidth-bars"
          />

          <BarChartPlot
            title="Info-Bearing TX Power Share (%)"
            xLabel="Modulation Scheme"
            yLabel="Sideband Useful Share"
            yUnit="%"
            bars={effBars}
            showLegend={false}
            height={240}
            testId="schemes-efficiency-bars"
          />

          <BarChartPlot
            title={`Measured Output SNR (γ = ${params.inputSnrDb} dB dashed)`}
            xLabel="Modulation Scheme"
            yLabel="Output SNR"
            yUnit="dB"
            bars={snrBars}
            height={240}
            testId="schemes-snr-bars"
          />

          <BarChartPlot
            title="Rx Complexity Score (1–10)"
            xLabel="Modulation Scheme"
            yLabel="Complexity Index"
            yUnit="pts"
            bars={complexityBars}
            showLegend={false}
            height={240}
            testId="schemes-complexity-bars"
          />
        </div>
      </section>

      {/* Two-Part Power Efficiency (A vs B) */}
      <section
        aria-label="Two-part power efficiency analysis"
        className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Two-Part Power Efficiency · (A) Info-Bearing Share vs (B) PA Compatibility
            </h3>
          </div>
          <span className="text-xs font-mono text-[var(--text-muted)]">
            PA Mode: {params.paMode === 'linear' ? 'Linear Class-A/AB' : `Saturating Class-C (${params.paBackoffDb} dB back-off)`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-left text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-medium">Scheme</th>
                <th className="py-2 pr-3 font-medium">TX Avg / Peak</th>
                <th className="py-2 pr-3 font-medium">Carrier vs Sideband (Part A)</th>
                <th className="py-2 pr-3 font-medium">PA Requirement (Part B)</th>
                <th className="py-2 font-medium text-right">PA Distortion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
              {schemes.map((s) => (
                <tr key={s.id} className="hover:bg-[var(--bg-surface-muted)]/60">
                  <td className="py-2 pr-3 font-sans font-semibold text-[var(--text-primary)] whitespace-nowrap">
                    {s.shortLabel}
                  </td>
                  <td className="py-2 pr-3 text-[var(--text-secondary)] whitespace-nowrap">
                    {s.txAvgPowerW.toFixed(1)} W / {s.txPeakPowerW.toFixed(1)} W
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <div className="w-20 h-2 rounded bg-[var(--bg-surface-muted)] overflow-hidden flex shrink-0">
                        <div
                          className="h-full bg-[var(--accent-primary)]"
                          style={{ width: `${Math.min(100, Math.max(0, s.infoBearingPowerPct))}%` }}
                        />
                      </div>
                      <span className="text-[var(--text-primary)]">
                        {s.infoBearingPowerPct.toFixed(0)}% info
                      </span>
                    </div>
                  </td>
                  <td className="py-2 pr-3 font-sans text-[var(--text-secondary)]">
                    {s.paRequirementLabel}
                  </td>
                  <td
                    className={`py-2 text-right font-semibold whitespace-nowrap ${
                      s.paClippingDistortionPct > 5
                        ? 'text-red-500'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {s.paClippingDistortionPct.toFixed(1)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Noise Sweep + Threshold Knees + Fairness Assumptions */}
      <section
        aria-label="SNR sweep curves and channel robustness"
        className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Measured Output SNR vs Input Reference SNR γ (4–34 dB Sweep)
            </h3>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            {params.noiseBasis.replace(/-/g, ' ')} · {params.txNormMode.replace(/-/g, ' ')}
          </span>
        </div>

        <TheoryCurvePlot
          title="Live Demodulator Output SNR Sweep (Exposing FM & AM Threshold Knees)"
          xLabel="Input Reference SNR γ (dB)"
          yLabel="Measured Output SNR (dB)"
          xUnit="dB"
          yUnit="dB"
          xRange={[4, 34]}
          yRange={[-4, 48]}
          series={sweepSeries}
          kneeAnnotation={fmKneePoint}
          height={275}
          testId="snr-sweep-curve-plot"
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
              Fairness & Theoretical Assumptions
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">{result.fairnessNote}</p>
            <p className="text-[11px] font-mono text-[var(--text-muted)]">
              FM Theory: {fmScheme.theoryOutputSnrDb.toFixed(1)} dB ({fmScheme.theoryAssumptions})
            </p>
          </div>

          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-1">
            <div className="font-semibold text-[var(--text-primary)]">
              FM vs PM Frequency Sensitivity Check
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              FM Δf<sub>FM</sub> = k<sub>f</sub>·A<sub>m</sub> = <span className="font-mono">{fmScheme.fmPeakDevKhz.toFixed(1)} kHz</span> (β = {fmScheme.fmBeta.toFixed(2)}, independent of f<sub>m</sub>).
              PM Δf<sub>PM</sub> = (k<sub>p</sub>/2π)·max|dm/dt| = <span className="font-mono">{schemes.find((s) => s.id === 'PM')!.pmPeakDevKhz.toFixed(1)} kHz</span> (β<sub>p</sub> = {schemes.find((s) => s.id === 'PM')!.pmBetaRad.toFixed(2)} rad, proportional to f<sub>m</sub>).
            </p>
          </div>
        </div>
      </section>

      {/* Receiver Complexity & Sync Factor Breakdown */}
      <section
        aria-label="Receiver complexity breakdown"
        className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3"
      >
        <div className="flex items-center gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <Cpu className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Transparent Receiver Complexity Breakdown (1–10 Scale)
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-left text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-medium">Scheme</th>
                <th className="py-2 pr-3 font-medium">Carrier Sync</th>
                <th className="py-2 pr-3 font-medium">Filter Sharpness</th>
                <th className="py-2 pr-3 font-medium">Phase/Freq Sens.</th>
                <th className="py-2 pr-3 font-medium">Hardware / Power</th>
                <th className="py-2 pr-3 font-medium">Total</th>
                <th className="py-2 font-medium">Primary Requirement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
              {schemes.map((s) => (
                <tr key={s.id} className="hover:bg-[var(--bg-surface-muted)]/60">
                  <td className="py-2 pr-3 font-sans font-semibold text-[var(--text-primary)] whitespace-nowrap">
                    {s.shortLabel}
                  </td>
                  <td className="py-2 pr-3 text-[var(--text-secondary)] whitespace-nowrap">
                    {s.complexity.carrierSync.toFixed(1)}
                  </td>
                  <td className="py-2 pr-3 text-[var(--text-secondary)] whitespace-nowrap">
                    {s.complexity.filterSelectivity.toFixed(1)}
                  </td>
                  <td className="py-2 pr-3 text-[var(--text-secondary)] whitespace-nowrap">
                    {s.complexity.phaseFreqSensitivity.toFixed(1)}
                  </td>
                  <td className="py-2 pr-3 text-[var(--text-secondary)] whitespace-nowrap">
                    {s.complexity.hardwareAndPower.toFixed(1)}
                  </td>
                  <td className="py-2 pr-3 font-semibold text-[var(--text-primary)] whitespace-nowrap">
                    {s.complexity.totalScore.toFixed(1)} / 10
                  </td>
                  <td className="py-2 font-sans text-[var(--text-secondary)]">
                    {s.complexity.mainRequirement}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

import { MathFormula } from '../../MathBlock';
import { BarChartPlot, TheoryCurvePlot } from '../../plots';
import type {
  ConventionalAmLabResult,
  ConventionalAmWaveform,
  ModulationSweepData,
  PulsePolarity,
} from '../../../engine/conventionalAmLab';

export interface AmPowerEfficiencySectionProps {
  labData: ConventionalAmLabResult;
  modSweep: ModulationSweepData;
  waveform: ConventionalAmWaveform;
  pulseDutyCycle: number;
  pulsePolarity: PulsePolarity;
  loadResistanceOhm: number;
  onLoadResistanceChange: (r: number) => void;
}

export function AmPowerEfficiencySection({
  labData,
  modSweep,
  waveform,
  pulseDutyCycle,
  pulsePolarity,
  loadResistanceOhm,
  onLoadResistanceChange,
}: AmPowerEfficiencySectionProps) {
  const { power: p, momentsFormula: mF, chain } = labData;
  const activeMu = chain.effectiveMu;
  const clampedMu = Math.max(0, Math.min(2, activeMu));

  const useMilliwatts = p.totalPowerW < 0.5 && p.fftTotalPowerW < 0.5;
  const barScale = useMilliwatts ? 1000 : 1;
  const barUnit = useMilliwatts ? 'mW' : 'W';
  const scaledMaxPower = Math.max(...modSweep.powerTotalW, p.totalPowerW, p.fftTotalPowerW) * barScale;
  const maxPowerY = useMilliwatts
    ? Math.max(10, Math.ceil((scaledMaxPower * 1.22) / 10) * 10)
    : Math.max(0.5, Math.ceil(scaledMaxPower * 1.22 * 10) / 10);
  const maxDistY = Math.max(
    65,
    Math.ceil(Math.max(...modSweep.envDistortionPct, 10) * 1.15 / 10) * 10,
  );

  const etaCurveSeries = [
    { label: 'Sinusoid (μ²/(2+μ²))', role: 'modulated' as const, x: modSweep.muAxis, y: modSweep.etaSinusoidPct },
    { label: 'Sym. Square (μ²/(1+μ²))', role: 'carrier' as const, x: modSweep.muAxis, y: modSweep.etaSquarePct, dashed: true },
    { label: 'Triangle (μ²/(3+μ²))', role: 'message' as const, x: modSweep.muAxis, y: modSweep.etaTrianglePct, dashed: true },
    ...(waveform === 'pulse'
      ? [
          {
            label: `Active Pulse (${pulsePolarity === 'bipolar' ? 'Bipolar' : 'Unipolar'} D=${(pulseDutyCycle * 100).toFixed(0)}%)`,
            role: 'recovered' as const,
            x: modSweep.muAxis,
            y: modSweep.etaActiveWaveformPct,
          },
        ]
      : []),
  ];

  const powerTotalScaled = modSweep.powerTotalW.map((v) => v * barScale);
  const powerCarrierScaled = modSweep.powerCarrierW.map((v) => v * barScale);
  const powerSidebandScaled = modSweep.powerSidebandW.map((v) => v * barScale);
  const powerUsbScaled = modSweep.powerUsbW.map((v) => v * barScale);

  const barData = [
    {
      label: 'Pc_eff',
      value: p.fftCarrierPowerW * barScale,
      theoryValue: p.effectiveCarrierPowerW * barScale,
      role: 'carrier' as const,
    },
    {
      label: 'PUSB',
      value: p.fftUsbPowerW * barScale,
      theoryValue: p.usbPowerW * barScale,
      role: 'recovered' as const,
    },
    {
      label: 'PLSB',
      value: p.fftLsbPowerW * barScale,
      theoryValue: p.lsbPowerW * barScale,
      role: 'message' as const,
    },
    {
      label: 'Psb',
      value: p.fftSidebandPowerW * barScale,
      theoryValue: p.sidebandPowerW * barScale,
      role: 'theory' as const,
    },
    {
      label: 'Total Pt',
      value: p.fftTotalPowerW * barScale,
      theoryValue: p.totalPowerW * barScale,
      role: 'modulated' as const,
    },
  ];

  return (
    <section
      id="am-power-efficiency-section"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      {/* Header & R Selector */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            POWER DISTRIBUTION, FFT CONSERVATION &amp; MODULATION EFFICIENCY (μ ∈ [0, 2])
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            RF Power Distribution, Sideband Symmetry &amp; Transmission Efficiency
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
            Verifies exact analytical formulas against time-domain integration and Hann-windowed ENBW-calibrated FFT power (ENBW = {p.fftEnbw.toFixed(3)}).
            Upper and lower sidebands remain symmetric (<span className="font-mono">PUSB = PLSB = Psb / 2</span>) across single tones and multi-harmonic waveforms.
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[11px] text-[var(--text-secondary)] font-mono">R =</span>
          {[1, 10, 50, 75].map((rVal) => (
            <button
              key={rVal}
              type="button"
              data-testid={`am-power-r-${rVal}`}
              onClick={() => onLoadResistanceChange(rVal)}
              className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                loadResistanceOhm === rVal
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {rVal} Ω
            </button>
          ))}
        </div>
      </div>

      {/* Exact Equations: Zero-Mean vs General Nonzero-Mean Pulse */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
        <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 overflow-x-auto space-y-1">
          <div className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
            {p.zeroMeanFormulaValid
              ? 'Zero-Mean Waveform (m̄ = 0): Sidebands & Carrier Decouple Cleanly'
              : 'General Nonzero-Mean Pulse (m̄ ≠ 0): Carrier Shifts to Pc(1 + μm̄)²'}
          </div>
          <MathFormula
            tex={
              p.zeroMeanFormulaValid
                ? 'P_c=\\frac{A_c^2}{2R},\\quad P_{\\text{sb}}=\\mu^2 E[m^2]P_c,\\quad P_t=P_c\\big(1+\\mu^2 E[m^2]\\big),\\quad \\eta=\\frac{P_{\\text{sb}}}{P_t}'
                : 'P_{c,\\text{eff}}=P_c(1+\\mu\\bar{m})^2,\\quad P_{\\text{sb}}=\\mu^2\\sigma_m^2 P_c,\\quad P_t=P_c\\big(1+2\\mu\\bar{m}+\\mu^2 E[m^2]\\big)'
            }
          />
        </div>
        <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 overflow-x-auto space-y-1">
          <div className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
            Active Normalized Moments ({waveform}{waveform === 'pulse' ? `, ${pulsePolarity}, D=${(pulseDutyCycle * 100).toFixed(0)}%` : ''})
          </div>
          <div className="grid grid-cols-4 gap-2 pt-1 font-mono text-[11px] tabular-nums text-[var(--text-primary)]">
            <div>m̄ = {mF.mean.toFixed(3)}</div>
            <div>RMS = {mF.rms.toFixed(3)}</div>
            <div>E[m²] = {mF.meanSquare.toFixed(3)}</div>
            <div>σ² = {mF.variance.toFixed(3)}</div>
          </div>
          <div className="text-[10.5px] text-[var(--text-muted)] font-mono">
            Tone max (μ=1): Sine 33.33%, Square 50.00%, Triangle 25.00% · At μ=2: 66.67%, 80.00%, 57.14%
          </div>
        </div>
      </div>

      {/* Summary Metric Cards + BarChartPlot + Quantitative Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-6 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
                <th className="py-2 px-3 font-medium">Quantity (R={p.loadResistanceOhm} Ω)</th>
                <th className="py-2 px-2 font-medium">Theory Exact</th>
                <th className="py-2 px-2 font-medium">FFT Measured</th>
                <th className="py-2 px-2 font-medium">Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] font-mono text-[11px] tabular-nums">
              <tr>
                <td className="py-1.5 px-3 font-sans text-[var(--text-secondary)]">Unmodulated Carrier Pc</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.carrierPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-muted)]">—</td>
                <td className="py-1.5 px-2 text-[var(--text-muted)]">—</td>
              </tr>
              <tr>
                <td className="py-1.5 px-3 font-sans text-[var(--text-secondary)]">RF Carrier Power Pc_eff</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.effectiveCarrierPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.fftCarrierPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-muted)]">
                  {Math.abs(p.fftCarrierPowerW - p.effectiveCarrierPowerW).toFixed(4)}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 px-3 font-sans text-[var(--text-secondary)]">Upper Sideband PUSB</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.usbPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.fftUsbPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-muted)]">
                  {Math.abs(p.fftUsbPowerW - p.usbPowerW).toFixed(4)}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 px-3 font-sans text-[var(--text-secondary)]">Lower Sideband PLSB</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.lsbPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.fftLsbPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-muted)]">
                  {Math.abs(p.fftLsbPowerW - p.lsbPowerW).toFixed(4)}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 px-3 font-sans text-[var(--text-secondary)]">Total Sideband Psb</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.sidebandPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.fftSidebandPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-muted)]">
                  {Math.abs(p.fftSidebandPowerW - p.sidebandPowerW).toFixed(4)}
                </td>
              </tr>
              <tr className="bg-[var(--bg-surface)]/70 font-semibold">
                <td className="py-1.5 px-3 font-sans text-[var(--text-primary)]">Total Transmitted Pt</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.totalPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-primary)]">{p.fftTotalPowerW.toFixed(4)} W</td>
                <td className="py-1.5 px-2 text-[var(--text-secondary)]">
                  Time: {p.timeDomainTotalPowerW.toFixed(4)} W
                </td>
              </tr>
              <tr className="bg-[var(--bg-surface)]/70 font-semibold">
                <td className="py-1.5 px-3 font-sans text-[var(--text-primary)]">Efficiency η = Psb / Pt</td>
                <td className="py-1.5 px-2 text-[var(--accent-primary)]">{p.efficiencyPct.toFixed(2)}%</td>
                <td className="py-1.5 px-2 text-[var(--accent-primary)]">{p.fftEfficiencyPct.toFixed(2)}%</td>
                <td className="py-1.5 px-2 text-[var(--text-muted)]">
                  {Math.abs(p.fftEfficiencyPct - p.efficiencyPct).toFixed(2)}%
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-6">
          <BarChartPlot
            title={`Measured FFT Power vs Analytical Theory (μ = ${activeMu.toFixed(2)}, R = ${p.loadResistanceOhm} Ω)`}
            xLabel="Power component"
            yLabel={`Power (${barUnit})`}
            yUnit={barUnit}
            bars={barData}
            height={235}
            testId="am-power-bar-chart"
          />
        </div>
      </div>

      {/* Continuous Sweep Curves vs Modulation Index mu in [0, 2] */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TheoryCurvePlot
          title="Transmission Efficiency η(μ) Across μ ∈ [0, 2] by Waveform"
          xLabel="Modulation index μ"
          yLabel="Efficiency η (%)"
          xUnit=""
          yUnit="%"
          series={etaCurveSeries}
          xRange={[0, 2]}
          yRange={[0, 88]}
          kneeAnnotation={{
            x: clampedMu,
            y: p.efficiencyPct,
            label: `η = ${p.efficiencyPct.toFixed(1)}%`,
          }}
          height={230}
          testId="am-eta-sweep-plot"
        />

        <TheoryCurvePlot
          title={`AM Power Budget Components vs μ ∈ [0, 2] (R = ${p.loadResistanceOhm} Ω)`}
          xLabel="Modulation index μ"
          yLabel={`Power (${barUnit})`}
          xUnit=""
          yUnit={barUnit}
          series={[
            { label: 'Total Pt(μ)', role: 'modulated', x: modSweep.muAxis, y: powerTotalScaled },
            { label: 'Carrier Pc_eff(μ)', role: 'carrier', x: modSweep.muAxis, y: powerCarrierScaled, dashed: true },
            { label: 'Sidebands Psb(μ)', role: 'recovered', x: modSweep.muAxis, y: powerSidebandScaled },
            { label: 'USB / LSB each', role: 'message', x: modSweep.muAxis, y: powerUsbScaled, dashed: true },
          ]}
          xRange={[0, 2]}
          yRange={[0, maxPowerY]}
          kneeAnnotation={{
            x: clampedMu,
            y: p.totalPowerW * barScale,
            label: `Pt = ${(p.totalPowerW * barScale).toFixed(useMilliwatts ? 1 : 2)} ${barUnit}`,
          }}
          height={230}
          testId="am-power-sweep-plot"
        />

        <TheoryCurvePlot
          title="Detector Waveform Correlation ρ vs μ ∈ [0, 2] (Envelope vs Coherent)"
          xLabel="Modulation index μ"
          yLabel="Correlation ρ"
          xUnit=""
          yUnit=""
          series={[
            { label: 'Envelope Detector ρ', role: 'modulated', x: modSweep.muAxis, y: modSweep.envCorrelation },
            { label: 'Coherent Detector ρ', role: 'recovered', x: modSweep.muAxis, y: modSweep.cohCorrelation, dashed: true },
          ]}
          xRange={[0, 2]}
          yRange={[-0.05, 1.1]}
          shadedTail={{ xStart: 1.0, xEnd: 2.0, label: 'Overmodulation (μ > 1)' }}
          kneeAnnotation={{
            x: clampedMu,
            y: labData.envelopeMetrics.idealCorrelation,
            label: `Env ρ = ${labData.envelopeMetrics.idealCorrelation.toFixed(3)}`,
          }}
          height={225}
          testId="am-detector-corr-sweep-plot"
        />

        <TheoryCurvePlot
          title="Detector RMS Distortion % vs μ ∈ [0, 2] (Envelope Folds Above μ = 1)"
          xLabel="Modulation index μ"
          yLabel="RMS Distortion (%)"
          xUnit=""
          yUnit="%"
          series={[
            { label: 'Envelope Distortion %', role: 'noise', x: modSweep.muAxis, y: modSweep.envDistortionPct },
            { label: 'Coherent Distortion %', role: 'recovered', x: modSweep.muAxis, y: modSweep.cohDistortionPct, dashed: true },
          ]}
          xRange={[0, 2]}
          yRange={[0, maxDistY]}
          shadedTail={{ xStart: 1.0, xEnd: 2.0, label: 'Folding distortion' }}
          kneeAnnotation={{
            x: clampedMu,
            y: labData.envelopeMetrics.idealDistortionPct,
            label: `Env dist = ${labData.envelopeMetrics.idealDistortionPct.toFixed(1)}%`,
          }}
          height={225}
          testId="am-detector-dist-sweep-plot"
        />
      </div>
    </section>
  );
}

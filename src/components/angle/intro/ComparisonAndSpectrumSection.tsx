import { ArrowRight } from 'lucide-react';
import { SpectrumPlot } from '../../plots/SpectrumPlot';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import type { AngleIntroParams, AngleIntroResult } from '../../../engine/angleIntroLab';

export interface ComparisonAndSpectrumSectionProps {
  params: AngleIntroParams;
  simData: AngleIntroResult;
}

export function ComparisonAndSpectrumSection({
  params,
  simData,
}: ComparisonAndSpectrumSectionProps) {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);
  const { metrics } = simData;

  const spanHalfHz = Math.max(
    1800,
    params.messageFreqHz * 5,
    Math.max(metrics.fmBwHz, metrics.pmBwHz) * 0.75,
  );
  const minF = Math.max(0, params.carrierHz - spanHalfHz);
  const maxF = Math.min(simData.sampleRateHz * 0.48, params.carrierHz + spanHalfHz);

  return (
    <div className="space-y-5">
      {/* SECTION 10: Balanced AM vs FM vs PM Comparison */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="border-b border-[var(--border-hairline)] pb-2.5">
          <h2 className="text-base font-bold text-[var(--text-primary)]">
            10 · AM versus FM versus PM — Trade-offs &amp; Engineering Comparison
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Neither scheme is universally superior; practical RF links trade transmitter power efficiency and noise immunity against occupied bandwidth and receiver complexity.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-1.5">
            <h3 className="font-semibold text-[var(--text-primary)]">Conventional AM Trade-offs</h3>
            <ul className="space-y-1 text-[var(--text-secondary)] list-disc pl-4">
              <li>Envelope directly carries the message waveform (<span className="font-mono">Ac[1 + μmn(t)]</span>).</li>
              <li>Simpler generation and low-cost envelope detection, plus compact <span className="font-mono">2W</span> transmission bandwidth.</li>
              <li>Additive amplitude noise directly corrupts the information-bearing envelope.</li>
              <li>Varying envelope requires linear RF amplification and wastes steady power in the unmodulated carrier.</li>
            </ul>
          </div>

          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-1.5">
            <h3 className="font-semibold text-[var(--text-primary)]">FM and PM Trade-offs</h3>
            <ul className="space-y-1 text-[var(--text-secondary)] list-disc pl-4">
              <li>Ideal constant envelope (<span className="font-mono">Ac</span>) allows high-efficiency nonlinear (Class-C) RF power amplifiers.</li>
              <li>Amplitude fluctuations from fading/interference can be hard-limited before frequency/phase detection, improving SNR above threshold.</li>
              <li>Information is encoded in angle timing rather than the visible envelope.</li>
              <li>Generally consumes wider RF bandwidth as deviation rises, and requires more involved angle demodulation.</li>
            </ul>
          </div>
        </div>

        {/* 7-Aspect Visual Comparison Summary */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2 pr-3 font-semibold">Aspect</th>
                <th className="py-2 px-3 font-semibold">AM</th>
                <th className="py-2 px-3 font-semibold">FM</th>
                <th className="py-2 pl-3 font-semibold">PM</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)]">
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">1. Envelope behavior</td>
                <td className="py-1.5 px-3">Tracks m(t) ({metrics.amMinEnvelopeV.toFixed(2)}–{metrics.amPeakEnvelopeV.toFixed(2)} V)</td>
                <td className="py-1.5 px-3">Constant Ac = {params.carrierAmpV.toFixed(2)} V</td>
                <td className="py-1.5 pl-3">Constant Ac = {params.carrierAmpV.toFixed(2)} V</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">2. Carrier-cycle spacing</td>
                <td className="py-1.5 px-3">Uniform at fc</td>
                <td className="py-1.5 px-3">Crowds &amp; stretches with m(t)</td>
                <td className="py-1.5 pl-3">Crowds &amp; stretches with dm/dt</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">3. Phasor movement</td>
                <td className="py-1.5 px-3">Varying radius, steady angular rate</td>
                <td className="py-1.5 px-3">Fixed radius Ac, varying angular velocity</td>
                <td className="py-1.5 pl-3">Fixed radius Ac, varying angular displacement</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">4. Instantaneous phase φ(t)</td>
                <td className="py-1.5 px-3">0 rad</td>
                <td className="py-1.5 px-3">2πkf ∫m(τ)dτ (max {metrics.fmPeakPhaseDevRad.toFixed(2)} rad)</td>
                <td className="py-1.5 pl-3">kp m(t) (max {metrics.pmPeakPhaseDevRad.toFixed(2)} rad)</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">5. Instantaneous freq fi(t)</td>
                <td className="py-1.5 px-3">fc ({params.carrierHz} Hz)</td>
                <td className="py-1.5 px-3">fc + kf m(t) (±{metrics.fmPeakFreqDevHz.toFixed(0)} Hz)</td>
                <td className="py-1.5 pl-3">fc + (kp/2π)dm/dt (±{metrics.pmPeakFreqDevHz.toFixed(0)} Hz)</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">6. Qualitative 98% FFT width</td>
                <td className="py-1.5 px-3 font-mono">{metrics.amBwHz.toFixed(0)} Hz</td>
                <td className="py-1.5 px-3 font-mono">{metrics.fmBwHz.toFixed(0)} Hz</td>
                <td className="py-1.5 pl-3 font-mono">{metrics.pmBwHz.toFixed(0)} Hz</td>
              </tr>
              <tr>
                <td className="py-1.5 pr-3 font-medium text-[var(--text-primary)]">7. Transmitted amplitude / power</td>
                <td className="py-1.5 px-3">Varies with μ (carrier + sidebands)</td>
                <td className="py-1.5 px-3">Constant Pt = Ac²/2 = {(0.5 * params.carrierAmpV ** 2).toFixed(2)} W</td>
                <td className="py-1.5 pl-3">Constant Pt = Ac²/2 = {(0.5 * params.carrierAmpV ** 2).toFixed(2)} W</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="text-xs text-[var(--text-secondary)] italic">
          Key nuance: Although FM and PM are both forms of angle modulation, they do not respond identically to the same message waveform <span className="font-mono">m(t)</span>—their phase and frequency roles are related by integration and differentiation.
        </p>
      </section>

      {/* SECTION 11: Qualitative Spectrum Visualization + Internal Navigation Link */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-2.5">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)]">
              11 · Qualitative Spectrum Comparison (FFT of Simulated Signals)
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Notice how increasing <span className="font-mono">kf</span>, <span className="font-mono">kp</span>, or <span className="font-mono">Am</span> spreads angle-modulated energy into wider sidebands compared to AM&apos;s simple <span className="font-mono">fc ± fm</span> pair.
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigateTopic('fm-spectrum-bandwidth')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-[var(--accent-primary)] text-white hover:opacity-90 transition-opacity"
          >
            <span>Open FM Spectrum and Bandwidth (Bessel &amp; Carson)</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SpectrumPlot
            title={`1. Unmodulated Carrier (Single Line @ ${params.carrierHz} Hz)`}
            freqHz={simData.specFreqHz}
            traces={[{ label: '|C(f)|', role: 'noise', magValues: simData.specUnmodMagV }]}
            minFreqHz={minF}
            maxFreqHz={maxF}
            height={185}
            testId="spec-qual-unmod"
          />
          <SpectrumPlot
            title={`2. AM Spectrum (Carrier + 1 Sideband Pair, 98% BW ≈ ${metrics.amBwHz.toFixed(0)} Hz)`}
            freqHz={simData.specFreqHz}
            traces={[{ label: '|S_AM(f)|', role: 'message', magValues: simData.specAmMagV }]}
            minFreqHz={minF}
            maxFreqHz={maxF}
            height={185}
            testId="spec-qual-am"
          />
          <SpectrumPlot
            title={`3. FM Spectrum (Spreads with kf·Am, 98% BW ≈ ${metrics.fmBwHz.toFixed(0)} Hz)`}
            freqHz={simData.specFreqHz}
            traces={[{ label: '|S_FM(f)|', role: 'modulated', magValues: simData.specFmMagV }]}
            minFreqHz={minF}
            maxFreqHz={maxF}
            height={195}
            testId="spec-qual-fm"
          />
          <SpectrumPlot
            title={`4. PM Spectrum (Spreads with kp·Am·fm, 98% BW ≈ ${metrics.pmBwHz.toFixed(0)} Hz)`}
            freqHz={simData.specFreqHz}
            traces={[{ label: '|S_PM(f)|', role: 'carrier', magValues: simData.specPmMagV }]}
            minFreqHz={minF}
            maxFreqHz={maxF}
            height={195}
            testId="spec-qual-pm"
          />
        </div>
      </section>
    </div>
  );
}

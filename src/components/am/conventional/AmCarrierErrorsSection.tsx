import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  evaluateConventionalAmCarrierErrorsLab,
  type ConventionalAmWaveform,
  type PulsePolarity,
} from '../../../engine/conventionalAmLab';
import { MathFormula } from '../../MathBlock';
import { SpectrumPlot, TimePlot } from '../../plots';

export interface AmCarrierErrorsSectionProps {
  sourceKind: ConventionalAmWaveform;
  pulseDutyCycle?: number;
  pulsePolarity?: PulsePolarity;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  carrierHz: number;
  modulationIndex: number;
  rcTimeMs: number;
  customAudioSamples: Float32Array | null;
  customAudioSampleRateHz?: number;
  audioBandwidthHz: number;
}

export function AmCarrierErrorsSection({
  sourceKind,
  pulseDutyCycle = 0.35,
  pulsePolarity = 'bipolar',
  messageFreqHz,
  messageAmpV,
  carrierAmpV,
  carrierHz,
  modulationIndex,
  rcTimeMs,
  customAudioSamples,
  customAudioSampleRateHz,
  audioBandwidthHz,
}: AmCarrierErrorsSectionProps) {
  const [phaseOffsetDeg, setPhaseOffsetDeg] = useState(0);
  const [freqOffsetHz, setFreqOffsetHz] = useState(0);

  const errData = useMemo(
    () =>
      evaluateConventionalAmCarrierErrorsLab({
        waveform: sourceKind,
        pulseDutyCycle,
        pulsePolarity,
        messageFreqHz,
        messageAmpV,
        carrierAmpV,
        carrierHz,
        modulationIndex,
        rcTimeMs,
        phaseOffsetDeg,
        freqOffsetHz,
        customAudioSamples,
        customAudioSampleRateHz,
        audioBandwidthHz,
      }),
    [
      sourceKind,
      pulseDutyCycle,
      pulsePolarity,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      modulationIndex,
      rcTimeMs,
      phaseOffsetDeg,
      freqOffsetHz,
      customAudioSamples,
      customAudioSampleRateHz,
      audioBandwidthHz,
    ],
  );

  const scaledBpf = useMemo(() => {
    let peak = 0.2;
    for (let i = 0; i < errData.idealSpecMagV.length; i++) {
      if (errData.idealSpecMagV[i] > peak) peak = errData.idealSpecMagV[i];
    }
    const out = new Float32Array(errData.rxBpfMagResponse.length);
    for (let i = 0; i < out.length; i++) out[i] = errData.rxBpfMagResponse[i] * peak * 0.9;
    return out;
  }, [errData.rxBpfMagResponse, errData.idealSpecMagV]);

  const rfSlice = Math.min(errData.timeAxisSec.length, Math.round(errData.sampleRateHz * 0.004));
  const envSlice = Math.min(errData.timeAxisSec.length, Math.round(errData.sampleRateHz * 0.032));

  const specSpan = Math.max(1600, errData.rxBpfHalfBwHz * 2.5 + Math.abs(freqOffsetHz) * 1.15);

  return (
    <section
      id="am-carrier-errors-section"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION C · RECEPTION IMPAIRMENTS (SEPARATE FROM AM MODULATION)
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            Carrier Phase and Frequency Errors — Effects on Conventional AM Reception
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
            Ideal conventional AM varies only carrier amplitude. The offsets <span className="font-mono">φ</span> and{' '}
            <span className="font-mono">Δf</span> below are receiver/channel carrier mismatches (not FM/PM modulation).
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setPhaseOffsetDeg(0);
            setFreqOffsetHz(0);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Zero errors</span>
        </button>
      </div>

      {/* Equation + Continuous Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2.5 text-xs overflow-x-auto space-y-1">
          <MathFormula tex="r(t) = A_c\![1 + \mu m_n(t)]\cos\!\big(2\pi(f_c + \Delta f)t + \varphi\big)" />
          <div className="text-[10.5px] text-[var(--text-muted)]">
            Received carrier: <span className="font-mono text-[var(--text-primary)]">{carrierHz + freqOffsetHz} Hz</span> ·
            Phase: <span className="font-mono text-[var(--text-primary)]">{phaseOffsetDeg}°</span> ·
            cos(φ) = <span className="font-mono text-[var(--text-primary)]">{errData.cohPhaseTheoryCos.toFixed(2)}</span>
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <label className="block space-y-1 rounded-md bg-[var(--bg-surface-muted)]/60 border border-[var(--border-hairline)] px-3 py-2">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier phase offset φ</span>
              <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">{phaseOffsetDeg}°</span>
            </div>
            <input
              type="range"
              data-testid="am-err-phase-slider"
              min={0}
              max={360}
              step={5}
              value={phaseOffsetDeg}
              onChange={(e) => setPhaseOffsetDeg(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
              <span>0°</span>
              <button type="button" onClick={() => setPhaseOffsetDeg(60)} className="hover:text-[var(--accent-primary)] cursor-pointer">60°</button>
              <button type="button" onClick={() => setPhaseOffsetDeg(90)} className="hover:text-[var(--accent-primary)] cursor-pointer">90°</button>
              <button type="button" onClick={() => setPhaseOffsetDeg(180)} className="hover:text-[var(--accent-primary)] cursor-pointer">180°</button>
              <span>360°</span>
            </div>
          </label>

          <label className="block space-y-1 rounded-md bg-[var(--bg-surface-muted)]/60 border border-[var(--border-hairline)] px-3 py-2">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Frequency offset Δf</span>
              <span className="font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                {freqOffsetHz > 0 ? `+${freqOffsetHz}` : freqOffsetHz} Hz
              </span>
            </div>
            <input
              type="range"
              data-testid="am-err-freq-slider"
              min={-1200}
              max={1200}
              step={20}
              value={freqOffsetHz}
              onChange={(e) => setFreqOffsetHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
              <span>−1.2k</span>
              <button type="button" onClick={() => setFreqOffsetHz(0)} className="hover:text-[var(--accent-primary)] cursor-pointer">0</button>
              <button type="button" onClick={() => setFreqOffsetHz(80)} className="hover:text-[var(--accent-primary)] cursor-pointer">+80</button>
              <button type="button" onClick={() => setFreqOffsetHz(800)} className="hover:text-[var(--accent-primary)] cursor-pointer">+800</button>
              <span>+1.2k</span>
            </div>
          </label>
        </div>
      </div>

      {/* Synchronized Plots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TimePlot
          title={`Phase-Shifted RF vs Original (φ = ${phaseOffsetDeg}°)`}
          timeAxisSec={errData.timeAxisSec.slice(0, rfSlice)}
          traces={[
            { label: 'Original AM', role: 'carrier', samples: errData.originalAmSamples.slice(0, rfSlice), dashed: true },
            { label: `Shifted r(t) (φ=${phaseOffsetDeg}°)`, role: 'modulated', samples: errData.phaseShiftRxSamples.slice(0, rfSlice) },
          ]}
          envelopeUpper={errData.originalEnvelope.slice(0, rfSlice)}
          height={195}
        />

        <SpectrumPlot
          title={`Shifted AM Spectrum & Fixed Rx BPF (Δf = ${freqOffsetHz >= 0 ? '+' : ''}${freqOffsetHz} Hz)`}
          freqHz={errData.freqHz}
          traces={[
            { label: 'Original |S(f)|', role: 'carrier', magValues: errData.idealSpecMagV, dashed: true },
            { label: 'Shifted |R(f)|', role: 'modulated', magValues: errData.shiftedSpecMagV },
            { label: '|H_Rx(f)| BPF', role: 'theory', magValues: scaledBpf, dashed: true },
          ]}
          minFreqHz={Math.max(0, carrierHz - specSpan)}
          maxFreqHz={carrierHz + specSpan}
          height={195}
        />

        <TimePlot
          title="Envelope Detector: Ideal vs Phase/Freq Offset"
          timeAxisSec={errData.timeAxisSec.slice(0, envSlice)}
          traces={[
            { label: 'Ideal env out', role: 'theory', samples: errData.envOutIdeal.slice(0, envSlice), dashed: true },
            { label: 'With φ & Δf (filtered)', role: 'recovered', samples: errData.envOutFreqOffset.slice(0, envSlice) },
          ]}
          height={195}
        />

        <TimePlot
          title="Coherent Detector: Ideal vs Phase/Freq Offset"
          timeAxisSec={errData.timeAxisSec.slice(0, envSlice)}
          traces={[
            { label: 'Ideal coh out', role: 'theory', samples: errData.cohOutIdeal.slice(0, envSlice), dashed: true },
            { label: 'With φ & Δf (coherent)', role: 'noise', samples: errData.cohOutFreqOffset.slice(0, envSlice) },
          ]}
          height={195}
        />
      </div>

      {/* Compact Comparison Summary Table */}
      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)]">
              <th className="py-2 px-3 font-medium">Reception Metric</th>
              <th className="py-2 px-3 font-medium">Diode Envelope Detector</th>
              <th className="py-2 px-3 font-medium">Coherent (Synchronous) Detector</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] font-mono text-[11.5px]">
            <tr>
              <td className="py-1.5 px-3 font-sans text-[var(--text-secondary)]">Phase Offset φ = {phaseOffsetDeg}°</td>
              <td className="py-1.5 px-3 text-emerald-700 dark:text-emerald-400">
                {errData.envPhaseAmpRatio.toFixed(2)}× (insensitive)
              </td>
              <td className="py-1.5 px-3 text-[var(--text-primary)]">
                {errData.cohPhaseAmpRatio.toFixed(2)}× (theory cos φ = {errData.cohPhaseTheoryCos.toFixed(2)})
              </td>
            </tr>
            <tr>
              <td className="py-1.5 px-3 font-sans text-[var(--text-secondary)]">Frequency Offset Δf = {freqOffsetHz} Hz</td>
              <td className="py-1.5 px-3 text-[var(--text-primary)]">
                {errData.envFreqAmpRatio.toFixed(2)}× amplitude ({errData.passbandRetentionPct.toFixed(0)}% in Rx BPF)
              </td>
              <td className="py-1.5 px-3 text-[var(--text-primary)]">
                Corr r = {errData.cohFreqCorr.toFixed(2)} {Math.abs(freqOffsetHz) > 0 ? '(time-varying cos(2πΔft) beat)' : '(locked)'}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

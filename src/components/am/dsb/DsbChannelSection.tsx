import { ArrowRight } from 'lucide-react';
import type { DsbLabParams, DsbLabResult } from '../../../engine/dsbScLab';
import { SpectrumPlot, TimePlot } from '../../plots';

export interface DsbChannelSectionProps {
  params: DsbLabParams;
  lab: DsbLabResult;
  onUpdate: (patch: Partial<DsbLabParams>) => void;
}

export function DsbChannelSection({ params, lab, onUpdate }: DsbChannelSectionProps) {
  const fullLen = Math.min(lab.sampleCount, Math.round(lab.sampleRateHz * 0.032));
  const tSlice = lab.timeAxisSec.slice(0, fullLen);
  const maxSpecHz = Math.max(params.carrierHz * 2.1, params.interfererFreqHz + 900);

  return (
    <section
      id="dsb-section-c"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      {/* Header + Channel Pipeline Diagram */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION C · TRANSMISSION CHANNEL &amp; RECEIVER PREPARATION
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
            Channel Impairments, Interference &amp; Pre-Detection Receiver BPF
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[var(--text-secondary)]">
            <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              Tx DSB-SC s(t)
            </span>
            <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" />
            <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              −{params.attenuationDb.toFixed(1)} dB + AWGN + Int
            </span>
            <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" />
            <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              Rx BPF ({params.rxBpfBandwidthHz} Hz @ {params.rxBpfCenterHz} Hz)
            </span>
            <ArrowRight className="h-3 w-3 text-[var(--text-muted)]" />
            <span className="px-2 py-0.5 rounded bg-[var(--accent-primary)]/10 border border-[var(--accent-primary)]/30 text-[var(--accent-primary)] font-semibold">
              r(t) · Predetect SNR = {lab.predetectionSnrDb.toFixed(1)} dB
            </span>
          </div>
        </div>

        <div className="text-right font-mono text-xs tabular-nums space-y-0.5">
          <div className="text-[var(--text-muted)]">
            Noise PSD N₀:{' '}
            <span className="text-[var(--text-primary)] font-medium">
              {lab.noiseSpectralDensityV2PerHz.toExponential(2)} V²/Hz
            </span>
          </div>
          <div className="text-[var(--text-muted)]">
            Residual Carrier Ratio:{' '}
            <span className="text-[var(--text-primary)] font-medium">
              {lab.residualCarrierPresenceDb.toFixed(1)} dBc (Suppressed-carrier SNR mode)
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Contextual Channel & Rx BPF Controls */}
        <div className="xl:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-3">
          <h3 className="text-xs font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Channel &amp; Receiver Front-End Controls
          </h3>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation</span>
              <span className="font-mono tabular-nums font-medium">{params.attenuationDb.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={0}
              max={18}
              step={0.5}
              value={params.attenuationDb}
              onChange={(e) => onUpdate({ attenuationDb: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">AWGN noise σ_n</span>
              <span className="font-mono tabular-nums font-medium">{params.noiseRmsV.toFixed(3)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.25}
              step={0.01}
              value={params.noiseRmsV}
              onChange={(e) => onUpdate({ noiseRmsV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Interfering tone amplitude A_i</span>
              <span className="font-mono tabular-nums font-medium">{params.interfererAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={2.0}
              step={0.05}
              value={params.interfererAmpV}
              onChange={(e) => onUpdate({ interfererAmpV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Interfering frequency f_i</span>
              <span className="font-mono tabular-nums font-medium">{params.interfererFreqHz} Hz</span>
            </div>
            <input
              type="range"
              min={1500}
              max={9500}
              step={100}
              value={params.interfererFreqHz}
              onChange={(e) => onUpdate({ interfererFreqHz: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Channel frequency drift Δf_ch</span>
                <span className="font-mono tabular-nums font-medium">
                  {params.channelFreqOffsetHz >= 0 ? '+' : ''}
                  {params.channelFreqOffsetHz} Hz
                </span>
              </div>
              <input
                type="range"
                min={-25}
                max={25}
                step={1}
                value={params.channelFreqOffsetHz}
                onChange={(e) => onUpdate({ channelFreqOffsetHz: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Channel phase shift Δφ_ch</span>
                <span className="font-mono tabular-nums font-medium">{params.channelPhaseDisturbDeg}°</span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={5}
                value={params.channelPhaseDisturbDeg}
                onChange={(e) => onUpdate({ channelPhaseDisturbDeg: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-primary)]">Receiver BPF</span>
              <button
                type="button"
                onClick={() => onUpdate({ rxBpfCenterHz: params.carrierHz })}
                className="px-2 py-0.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Center on fc
              </button>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">BPF center frequency</span>
                <span className="font-mono tabular-nums font-medium">{params.rxBpfCenterHz} Hz</span>
              </div>
              <input
                type="range"
                min={1800}
                max={7500}
                step={50}
                value={params.rxBpfCenterHz}
                onChange={(e) => onUpdate({ rxBpfCenterHz: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">BPF bandwidth</span>
                <span className="font-mono tabular-nums font-medium">{params.rxBpfBandwidthHz} Hz</span>
              </div>
              <input
                type="range"
                min={400}
                max={3600}
                step={100}
                value={params.rxBpfBandwidthHz}
                onChange={(e) => onUpdate({ rxBpfBandwidthHz: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          </div>
        </div>

        {/* 6 Plots: TX Wave, Noisy RX Wave, Pre-BPF Spec, BPF Response, Post-BPF Wave, Post-BPF Spec */}
        <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <TimePlot
            title="1. Transmitted s_DSB(t)"
            timeAxisSec={tSlice}
            traces={[{ label: 'Tx s(t)', role: 'modulated', samples: lab.txOutputSamples.slice(0, fullLen) }]}
            height={175}
          />
          <TimePlot
            title="2. Noisy Pre-BPF Channel Wave"
            timeAxisSec={tSlice}
            traces={[{ label: 'Channel raw', role: 'noise', samples: lab.channelNoisySamples.slice(0, fullLen) }]}
            height={175}
          />
          <SpectrumPlot
            title="3. Spectrum Before Rx BPF"
            freqHz={lab.freqHz}
            traces={[{ label: '|R_raw(f)|', role: 'noise', magValues: lab.channelPreBpfSpecMagV }]}
            minFreqHz={0}
            maxFreqHz={maxSpecHz}
            height={175}
          />
          <SpectrumPlot
            title="4. Receiver BPF Response |H(f)|"
            freqHz={lab.freqHz}
            traces={[{ label: '|H_BPF(f)|', role: 'theory', magValues: lab.rxBpfMagResponse }]}
            yUnitLabel="gain"
            yLabelOverride="Filter Gain"
            minFreqHz={0}
            maxFreqHz={maxSpecHz}
            height={175}
          />
          <TimePlot
            title="5. Filtered Received r(t)"
            timeAxisSec={tSlice}
            traces={[{ label: 'Post-BPF r(t)', role: 'modulated', samples: lab.rxFilteredSamples.slice(0, fullLen) }]}
            height={175}
          />
          <SpectrumPlot
            title="6. Spectrum After Rx BPF"
            freqHz={lab.freqHz}
            traces={[
              { label: '|R(f)| post-BPF', role: 'modulated', magValues: lab.rxFilteredSpecMagV },
              { label: '|R_raw(f)| pre-BPF', role: 'noise', magValues: lab.channelPreBpfSpecMagV, dashed: true },
            ]}
            minFreqHz={0}
            maxFreqHz={maxSpecHz}
            bandwidthBracketHz={[
              Math.max(0, params.rxBpfCenterHz - params.rxBpfBandwidthHz / 2),
              params.rxBpfCenterHz + params.rxBpfBandwidthHz / 2,
            ]}
            height={175}
          />
        </div>
      </div>
    </section>
  );
}

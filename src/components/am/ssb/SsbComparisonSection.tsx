import { useMemo, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import type { SsbLabParams, SsbLabResult } from '../../../engine/ssbLab';
import { SpectrumPlot, TimePlot } from '../../plots';

export interface SsbComparisonSectionProps {
  params: SsbLabParams;
  lab: SsbLabResult;
}

interface SnapshotBaseline {
  label: string;
  suppressionDb: number;
  outputSnrDb: number;
  nrmsePct: number;
  measuredBwHz: number;
  recoveredMagV: Float32Array;
  activeSsbMagV: Float32Array;
}

export function SsbComparisonSection({ params, lab }: SsbComparisonSectionProps) {
  const [spectrumMode, setSpectrumMode] = useState<'one-sided' | 'two-sided'>('one-sided');
  const [timeZoom, setTimeZoom] = useState<'rf' | 'full'>('rf');
  const [baseline, setBaseline] = useState<SnapshotBaseline | null>(null);

  const activeFc = params.method === 'weaver' ? lab.weaverEffectiveCarrierHz : params.carrierHz;
  const wHz = lab.messageBwHz;
  const rfSpan = Math.max(1500, wHz * 1.9);

  const freqAxis = spectrumMode === 'one-sided' ? lab.freqHz : lab.twoSidedFreqHz;
  const msgMag = spectrumMode === 'one-sided' ? lab.msgMagV : lab.twoSidedMsgMagV;
  const dsbMag = spectrumMode === 'one-sided' ? lab.dsbMagV : lab.twoSidedDsbMagV;
  const usbMag = spectrumMode === 'one-sided' ? lab.usbMagV : lab.twoSidedUsbMagV;
  const lsbMag = spectrumMode === 'one-sided' ? lab.lsbMagV : lab.twoSidedLsbMagV;
  const rxMag = spectrumMode === 'one-sided' ? lab.rxBpfMagV : lab.twoSidedRxBpfMagV;
  const recMag = spectrumMode === 'one-sided' ? lab.recoveredMagV : lab.twoSidedRecoveredMagV;

  const rfMinHz = spectrumMode === 'one-sided' ? Math.max(0, activeFc - rfSpan) : -(activeFc + rfSpan);
  const rfMaxHz = activeFc + rfSpan;
  const baseMinHz = spectrumMode === 'one-sided' ? 0 : -Math.max(1200, wHz * 1.6);
  const baseMaxHz = Math.max(3600, wHz * 1.6 + Math.abs(params.loFreqOffsetHz));

  const sliceCount =
    timeZoom === 'rf'
      ? Math.min(lab.sampleCount, Math.round(lab.sampleRateHz * 0.008))
      : Math.min(lab.sampleCount, Math.round(lab.sampleRateHz * 0.024));
  const tSlice = useMemo(() => lab.timeAxisSec.slice(0, sliceCount), [lab.timeAxisSec, sliceCount]);

  const handleCaptureBaseline = () => {
    setBaseline({
      label: `${params.method.toUpperCase()} · ${params.sideband.toUpperCase()}`,
      suppressionDb: lab.unwantedSuppressionDb,
      outputSnrDb: lab.outputSnrDb,
      nrmsePct: lab.rxOutputNrmsePct,
      measuredBwHz: lab.measuredRxBandwidthHz,
      recoveredMagV: new Float32Array(lab.recoveredMagV),
      activeSsbMagV: new Float32Array(lab.activeSsbMagV),
    });
  };

  return (
    <section
      id="ssb-comparison"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1 max-w-2xl">
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION 4 · METHOD COMPARISON &amp; SYSTEM PERFORMANCE
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Full 6-Stage Spectrum View, Synchronized Waveforms, Before/After Lab &amp; Cross-Method Metrics
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setSpectrumMode('one-sided')}
              className={`px-2 py-1 text-[11px] font-medium rounded ${
                spectrumMode === 'one-sided'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              One-Sided (f ≥ 0)
            </button>
            <button
              type="button"
              onClick={() => setSpectrumMode('two-sided')}
              className={`px-2 py-1 text-[11px] font-medium rounded ${
                spectrumMode === 'two-sided'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Two-Sided (±f)
            </button>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setTimeZoom('rf')}
              className={`px-2 py-1 text-[11px] font-medium rounded ${
                timeZoom === 'rf'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              RF Cycles (8 ms)
            </button>
            <button
              type="button"
              onClick={() => setTimeZoom('full')}
              className={`px-2 py-1 text-[11px] font-medium rounded ${
                timeZoom === 'full'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Message Cycles (24 ms)
            </button>
          </div>
        </div>
      </div>

      {/* Compact Power & Bandwidth Performance Summary Panel */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5">
          <div className="text-[10px] text-[var(--text-muted)]">Message BW W</div>
          <div className="font-mono text-sm font-semibold text-[var(--text-primary)]">
            {lab.messageBwHz.toFixed(0)} Hz
          </div>
          <div className="text-[10px] text-[var(--text-secondary)]">SSB BW = W</div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5">
          <div className="text-[10px] text-[var(--text-muted)]">DSB-SC BW 2W</div>
          <div className="font-mono text-sm font-semibold text-[var(--text-primary)]">
            {lab.dsbBandwidthHz.toFixed(0)} Hz
          </div>
          <div className="text-[10px] text-emerald-700 dark:text-emerald-400">2× wider than SSB</div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5">
          <div className="text-[10px] text-[var(--text-muted)]">P_SSB = (Ac²/4)Pm</div>
          <div className="font-mono text-sm font-semibold text-[var(--text-primary)]">
            {lab.txPowerW.toFixed(3)} W
          </div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            Formula {lab.formulaSsbPowerW.toFixed(3)} W
          </div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5">
          <div className="text-[10px] text-[var(--text-muted)]">P_DSB = (Ac²/2)Pm</div>
          <div className="font-mono text-sm font-semibold text-[var(--text-primary)]">
            {lab.formulaDsbPowerW.toFixed(3)} W
          </div>
          <div className="text-[10px] text-emerald-700 dark:text-emerald-400">50% TX power saved</div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5">
          <div className="text-[10px] text-[var(--text-muted)]">Sideband Rejection</div>
          <div className="font-mono text-sm font-semibold text-[var(--accent-primary)]">
            {lab.unwantedSuppressionDb.toFixed(1)} dB
          </div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            Carrier {lab.carrierSuppressionDbc.toFixed(0)} dBc
          </div>
        </div>
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5">
          <div className="text-[10px] text-[var(--text-muted)]">Rx Output SNR</div>
          <div className="font-mono text-sm font-semibold text-[var(--text-primary)]">
            {lab.outputSnrDb >= 90 ? '> 90' : lab.outputSnrDb.toFixed(1)} dB
          </div>
          <div className="text-[10px] text-[var(--text-secondary)]">
            NRMSE {lab.rxOutputNrmsePct.toFixed(1)}%
          </div>
        </div>
      </div>

      {/* 6-Spectrum Comparison Grid */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          Six-Stage Spectrum Comparison ({spectrumMode === 'two-sided' ? 'Two-Sided ±f' : 'One-Sided f ≥ 0'})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          <SpectrumPlot
            title="1. Message |M(f)|"
            freqHz={freqAxis}
            traces={[{ label: '|M(f)|', role: 'message', magValues: msgMag }]}
            minFreqHz={baseMinHz}
            maxFreqHz={baseMaxHz}
            height={145}
          />
          <SpectrumPlot
            title="2. DSB-SC (fc ± W)"
            freqHz={freqAxis}
            traces={[{ label: '|S_DSB(f)|', role: 'carrier', magValues: dsbMag }]}
            minFreqHz={rfMinHz}
            maxFreqHz={rfMaxHz}
            height={145}
          />
          <SpectrumPlot
            title="3. SSB USB (fc to fc+W)"
            freqHz={freqAxis}
            traces={[{ label: '|S_USB(f)|', role: 'modulated', magValues: usbMag }]}
            minFreqHz={rfMinHz}
            maxFreqHz={rfMaxHz}
            height={145}
          />
          <SpectrumPlot
            title="4. SSB LSB (fc−W to fc)"
            freqHz={freqAxis}
            traces={[{ label: '|S_LSB(f)|', role: 'theory', magValues: lsbMag }]}
            minFreqHz={rfMinHz}
            maxFreqHz={rfMaxHz}
            height={145}
          />
          <SpectrumPlot
            title="5. Received Signal (Post Rx BPF)"
            freqHz={freqAxis}
            traces={[{ label: '|R_BPF(f)|', role: 'noise', magValues: rxMag }]}
            minFreqHz={rfMinHz}
            maxFreqHz={rfMaxHz}
            height={145}
          />
          <SpectrumPlot
            title="6. Recovered Message |M̂_rx(f)|"
            freqHz={freqAxis}
            traces={[
              { label: '|M̂_rx(f)|', role: 'recovered', magValues: recMag },
              { label: '|M(f)| orig', role: 'message', magValues: msgMag, dashed: true },
            ]}
            minFreqHz={baseMinHz}
            maxFreqHz={baseMaxHz}
            height={145}
          />
        </div>
      </div>

      {/* Synchronized Time-Domain Waveforms */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          Synchronized Time-Domain Waveforms ({timeZoom === 'rf' ? '8 ms RF Cycles' : '24 ms Envelope / Message'})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          <TimePlot
            title="Message m(t) & Hilbert m̂(t)"
            timeAxisSec={tSlice}
            traces={[
              { label: 'm(t)', role: 'message', samples: lab.messageSamples.slice(0, sliceCount) },
              { label: 'm̂(t)', role: 'carrier', samples: lab.hilbertUsedSamples.slice(0, sliceCount), dashed: true },
            ]}
            height={150}
          />
          <TimePlot
            title={`DSB-SC vs Active SSB (${params.sideband.toUpperCase()})`}
            timeAxisSec={tSlice}
            traces={[
              { label: 'DSB-SC', role: 'theory', samples: lab.dsbScSamples.slice(0, sliceCount), dashed: true },
              { label: `SSB ${params.sideband.toUpperCase()}`, role: 'modulated', samples: lab.activeSsbSamples.slice(0, sliceCount) },
            ]}
            height={150}
          />
          <TimePlot
            title="Rx Signal vs Recovered m̂_rx(t)"
            timeAxisSec={tSlice}
            traces={[
              { label: 'Recovered m̂_rx', role: 'recovered', samples: lab.recoveredSamples.slice(0, sliceCount) },
              { label: 'Original m(t)', role: 'message', samples: lab.messageSamples.slice(0, sliceCount), dashed: true },
            ]}
            height={150}
          />
        </div>
      </div>

      {/* Before / After Parameter Comparison Lab */}
      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Before / After Parameter Comparison Lab
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Capture a baseline snapshot, change any TX/filter/I-Q/BFO parameter above, and compare both configurations side-by-side.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCaptureBaseline}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white hover:opacity-90"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{baseline ? 'Update Baseline' : 'Capture Baseline'}</span>
            </button>
            {baseline && (
              <button
                type="button"
                onClick={() => setBaseline(null)}
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {baseline ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
            <div className="lg:col-span-4 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 space-y-2 text-xs">
              <div className="font-semibold text-[var(--text-primary)]">
                Baseline ({baseline.label}) vs Current
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-[var(--text-secondary)]">Sideband Rejection:</span>
                <span>
                  {baseline.suppressionDb.toFixed(1)} → {lab.unwantedSuppressionDb.toFixed(1)} dB
                </span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-[var(--text-secondary)]">Rx Output SNR:</span>
                <span>
                  {baseline.outputSnrDb >= 90 ? '>90' : baseline.outputSnrDb.toFixed(1)} →{' '}
                  {lab.outputSnrDb >= 90 ? '>90' : lab.outputSnrDb.toFixed(1)} dB
                </span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-[var(--text-secondary)]">Waveform NRMSE:</span>
                <span>
                  {baseline.nrmsePct.toFixed(1)}% → {lab.rxOutputNrmsePct.toFixed(1)}%
                </span>
              </div>
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-[var(--text-secondary)]">98% Occupied BW:</span>
                <span>
                  {baseline.measuredBwHz.toFixed(0)} → {lab.measuredRxBandwidthHz.toFixed(0)} Hz
                </span>
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3">
              <SpectrumPlot
                title="TX SSB Spectrum: Baseline vs Current"
                freqHz={lab.freqHz}
                traces={[
                  { label: 'Baseline TX', role: 'theory', magValues: baseline.activeSsbMagV, dashed: true },
                  { label: 'Current TX', role: 'modulated', magValues: lab.activeSsbMagV },
                ]}
                minFreqHz={Math.max(0, activeFc - rfSpan)}
                maxFreqHz={activeFc + rfSpan}
                height={155}
              />
              <SpectrumPlot
                title="Recovered Audio: Baseline vs Current"
                freqHz={lab.freqHz}
                traces={[
                  { label: 'Baseline Rx', role: 'theory', magValues: baseline.recoveredMagV, dashed: true },
                  { label: 'Current Rx', role: 'recovered', magValues: lab.recoveredMagV },
                ]}
                minFreqHz={0}
                maxFreqHz={baseMaxHz}
                height={155}
              />
            </div>
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">
            No snapshot captured yet — click <span className="font-medium text-[var(--text-primary)]">Capture Baseline</span> to lock the current TX &amp; RX spectra before adjusting parameters.
          </div>
        )}
      </div>

      {/* Fair Cross-Method Comparison Table (All 3 Methods on Identical Source & Channel) */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          Fair Cross-Method Comparison (Identical Message Source, Channel Attenuation, Noise &amp; Coherent Rx)
        </h3>
        <div className="overflow-x-auto rounded-md border border-[var(--border-hairline)]">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
              <tr>
                <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">TX Architecture</th>
                <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">Sideband Rejection</th>
                <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">Carrier Supp.</th>
                <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">Occupied BW</th>
                <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">Rx Output SNR</th>
                <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">Key Hardware Trade-off</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {lab.methodComparison.map((row) => {
                const isActive = row.method === params.method;
                return (
                  <tr
                    key={row.method}
                    className={isActive ? 'bg-[var(--accent-primary)]/10 font-medium' : ''}
                  >
                    <td className="px-3 py-2 text-[var(--text-primary)]">
                      {row.label} {isActive ? ' (Active)' : ''}
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--accent-primary)]">
                      {row.unwantedSuppressionDb.toFixed(1)} dB
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">
                      {row.carrierSuppressionDbc.toFixed(1)} dBc
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">
                      {row.occupiedBwHz.toFixed(0)} Hz
                    </td>
                    <td className="px-3 py-2 font-mono text-[var(--text-secondary)]">
                      {row.rxOutputSnrDb >= 90 ? '> 90' : row.rxOutputSnrDb.toFixed(1)} dB
                    </td>
                    <td className="px-3 py-2 text-[var(--text-secondary)]">{row.complexityNote}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

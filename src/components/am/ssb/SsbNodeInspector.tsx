import { useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { SsbLabResult } from '../../../engine/ssbLab';
import { MathFormula } from '../../MathBlock';
import { OriginalVsRecoveredPlot, SpectrumPlot, TheoryCurvePlot, TimePlot } from '../../plots';
import type { SsbInspectedNode } from './ssbTypes';

export interface SsbNodeInspectorProps {
  node: SsbInspectedNode | null;
  lab: SsbLabResult;
}

export function SsbNodeInspector({ node, lab }: SsbNodeInspectorProps) {
  const [ioView, setIoView] = useState<'both' | 'output' | 'input'>('both');
  const [timeZoom, setTimeZoom] = useState<'auto' | 'rf' | 'full'>('auto');

  if (!node) return null;

  const effectiveZoom = timeZoom === 'auto' ? node.defaultTimeView : timeZoom;
  const rfSamples = Math.min(lab.timeAxisSec.length, Math.round(lab.sampleRateHz * 0.008));
  const sliceCount = effectiveZoom === 'rf' ? rfSamples : lab.timeAxisSec.length;
  const slicedTime = lab.timeAxisSec.slice(0, sliceCount);

  return (
    <div
      data-testid={`ssb-inspector-${node.id}`}
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5 pb-2.5 border-b border-[var(--border-hairline)]">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
              BLOCK INSPECTOR · {node.shortTag}
            </span>
            {node.statusLabel && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                  node.statusTone === 'warning'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {node.statusTone === 'warning' ? (
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{node.statusLabel}</span>
              </span>
            )}
          </div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{node.title}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            {(['both', 'output', 'input'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setIoView(mode)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  ioView === mode
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {mode === 'both' ? 'In + Out' : mode === 'output' ? 'Output' : 'Input'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'rf', label: 'RF Zoom (8 ms)' },
                { id: 'full', label: 'Full Window' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTimeZoom(opt.id)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  timeZoom === opt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Operation & Equation */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <div className="lg:col-span-7 space-y-1 text-xs">
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Purpose: </span>
            <span className="text-[var(--text-secondary)]">{node.purpose}</span>
          </div>
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Operation: </span>
            <span className="text-[var(--text-secondary)]">{node.physicalOperation}</span>
          </div>
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Active settings: </span>
            <span className="font-mono text-[11px] text-[var(--accent-primary)]">
              {node.adjustableParamsText}
            </span>
          </div>
        </div>
        <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 overflow-x-auto text-xs">
          <div className="text-[10px] text-[var(--text-muted)] mb-1">Block Equation</div>
          <MathFormula tex={node.equationTex} />
        </div>
      </div>

      {(ioView === 'input' || ioView === 'both') && (
        <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text-primary)]">
              INPUT · {node.inputLabel}
            </span>
            <div className="flex flex-wrap gap-3 font-mono tabular-nums text-[11px] text-[var(--text-secondary)]">
              {node.inputStats.map((st) => (
                <span key={st.label}>
                  <span className="text-[var(--text-muted)]">{st.label}: </span>
                  <span className="font-medium text-[var(--text-primary)]">{st.value}</span>
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <TimePlot
              title={`Input Time: ${node.shortTag}`}
              timeAxisSec={slicedTime}
              traces={node.inputTraces.map((tr) => ({
                ...tr,
                samples: tr.samples.slice(0, sliceCount),
              }))}
              height={175}
            />
            <SpectrumPlot
              title={`Input Spectrum: ${node.shortTag}`}
              freqHz={lab.freqHz}
              traces={node.inputSpecTraces}
              minFreqHz={node.specMinFreqHz ?? 0}
              maxFreqHz={node.specMaxFreqHz}
              height={175}
            />
          </div>
        </div>
      )}

      {(ioView === 'output' || ioView === 'both') && (
        <div className="pt-2.5 border-t border-[var(--border-hairline)] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-semibold text-[var(--text-primary)]">
                OUTPUT · {node.outputLabel}
              </span>
              <span className="ml-2 text-[var(--text-secondary)]">
                — {node.transformationExplanation}
              </span>
            </div>
            <div className="flex flex-wrap gap-3 font-mono tabular-nums text-[11px] text-[var(--text-secondary)]">
              {(node.outputStats ?? []).map((st) => (
                <span key={st.label}>
                  <span className="text-[var(--text-muted)]">{st.label}: </span>
                  <span className="font-medium text-[var(--text-primary)]">{st.value}</span>
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            <TimePlot
              title={`Output Time: ${node.shortTag}`}
              timeAxisSec={slicedTime}
              traces={node.outputTraces.map((tr) => ({
                ...tr,
                samples: tr.samples.slice(0, sliceCount),
              }))}
              height={180}
            />
            <SpectrumPlot
              title={`Output Spectrum: ${node.shortTag}`}
              freqHz={lab.freqHz}
              traces={node.outputSpecTraces}
              minFreqHz={node.specMinFreqHz ?? 0}
              maxFreqHz={node.specMaxFreqHz}
              height={180}
            />
          </div>

          {node.extraKind === 'hilbert-phase' && (
            <TheoryCurvePlot
              title="Ideal Hilbert Phase Shift −90° sgn(f)"
              xLabel="Normalized Frequency f / W"
              yLabel="Phase (deg)"
              xUnit=""
              yUnit="°"
              series={[
                {
                  label: '−90° sgn(f)',
                  role: 'modulated',
                  x: [-3, -2, -1, -0.1, 0.1, 1, 2, 3],
                  y: [90, 90, 90, 90, -90, -90, -90, -90],
                },
              ]}
              xRange={[-3, 3]}
              yRange={[-120, 120]}
              kneeAnnotation={{ x: 1.5, y: -90, label: '−90° (f > 0), |H| = 1' }}
              height={175}
            />
          )}

          {node.extraKind === 'if-sharpness' && (
            <TheoryCurvePlot
              title="Lecture Low-IF Fractional Transition Ratio log10(600 Hz / fc)"
              xLabel="log10(Carrier / IF Frequency in Hz)"
              yLabel="log10(600 / fc)"
              xUnit=""
              yUnit=""
              series={[
                {
                  label: '600 Hz / fc',
                  role: 'carrier',
                  x: lab.ifSharpnessFreqHz.map((f) => Math.log10(f)),
                  y: lab.ifSharpnessRatio.map((r) => Math.log10(r)),
                },
              ]}
              xRange={[4, 8]}
              yRange={[-5.5, -1]}
              kneeAnnotation={{
                x: Math.log10(4.55e5),
                y: Math.log10(lab.sharpness455kRatio),
                label: `455 kHz IF (${(lab.sharpness455kRatio * 100).toFixed(3)}%) vs 9 MHz (${(lab.sharpness9MRatio * 100).toFixed(4)}%)`,
              }}
              height={175}
            />
          )}

          {node.extraKind === 'orig-vs-rec' && (
            <OriginalVsRecoveredPlot
              title="Message vs Recovered Overlay"
              timeAxisSec={slicedTime}
              originalSamples={lab.messageSamples.slice(0, sliceCount)}
              recoveredSamples={lab.recoveredSamples.slice(0, sliceCount)}
              height={180}
            />
          )}
        </div>
      )}
    </div>
  );
}

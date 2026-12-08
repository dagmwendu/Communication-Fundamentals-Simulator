import { useState } from 'react';
import { AlertTriangle, CheckCircle2, XOctagon } from 'lucide-react';
import { MathFormula } from '../../MathBlock';
import { SpectrumPlot, TimePlot } from '../../plots';
import type { DsbInspectedNode } from './dsbTypes';

export interface DsbNodeInspectorProps {
  node: DsbInspectedNode | null;
  timeAxisSec: Float32Array;
  freqHz: Float32Array;
  sampleRateHz: number;
}

export function DsbNodeInspector({
  node,
  timeAxisSec,
  freqHz,
  sampleRateHz,
}: DsbNodeInspectorProps) {
  const [ioView, setIoView] = useState<'output' | 'input' | 'both'>('both');
  const [timeZoom, setTimeZoom] = useState<'auto' | 'rf' | 'full'>('auto');

  if (!node) return null;

  const effectiveZoom = timeZoom === 'auto' ? node.defaultTimeView : timeZoom;
  const rfSamples = Math.min(timeAxisSec.length, Math.round(sampleRateHz * 0.008));
  const sliceCount = effectiveZoom === 'rf' ? rfSamples : timeAxisSec.length;
  const slicedTime = timeAxisSec.slice(0, sliceCount);

  return (
    <div
      data-testid={`dsb-inspector-${node.id}`}
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Inspector Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
              NODE INSPECTOR · {node.shortTag}
            </span>
            {node.statusLabel && (
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                  node.statusTone === 'error'
                    ? 'text-red-700 dark:text-red-400'
                    : node.statusTone === 'warning'
                    ? 'text-amber-700 dark:text-amber-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {node.statusTone === 'error' ? (
                  <XOctagon className="h-3.5 w-3.5" aria-hidden="true" />
                ) : node.statusTone === 'warning' ? (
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
            {(
              [
                { id: 'both', label: 'In + Out' },
                { id: 'output', label: 'Output' },
                { id: 'input', label: 'Input' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setIoView(opt.id)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  ioView === opt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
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

      {/* OPERATION Band: Purpose, Equation, Physical Operation, Adjustable Parameters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        <div className="lg:col-span-7 space-y-1.5 text-xs">
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Purpose: </span>
            <span className="text-[var(--text-secondary)]">{node.purpose}</span>
          </div>
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Physical operation: </span>
            <span className="text-[var(--text-secondary)]">{node.physicalOperation}</span>
          </div>
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Active parameters: </span>
            <span className="font-mono text-[11px] text-[var(--accent-primary)]">
              {node.adjustableParamsText}
            </span>
          </div>
        </div>
        <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 overflow-x-auto text-xs">
          <div className="text-[10px] font-medium text-[var(--text-muted)] mb-1">
            Mathematical Model
          </div>
          <MathFormula tex={node.equationTex} />
        </div>
      </div>

      {/* INPUT Band */}
      {(ioView === 'input' || ioView === 'both') && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              INPUT · {node.inputLabel}
            </span>
            <div className="flex flex-wrap gap-3 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
              {node.inputStats.map((st) => (
                <span key={st.label}>
                  <span className="text-[var(--text-muted)]">{st.label}: </span>
                  <span className="font-medium text-[var(--text-primary)]">{st.value}</span>
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title={`Input Time: ${node.shortTag}`}
              timeAxisSec={slicedTime}
              traces={node.inputTraces.map((tr) => ({
                ...tr,
                samples: tr.samples.slice(0, sliceCount),
              }))}
              height={185}
            />
            <SpectrumPlot
              title={`Input Spectrum: ${node.shortTag}`}
              freqHz={freqHz}
              traces={node.inputSpecTraces}
              minFreqHz={node.specMinFreqHz ?? 0}
              maxFreqHz={node.specMaxFreqHz}
              height={185}
            />
          </div>
        </div>
      )}

      {/* OUTPUT Band */}
      {(ioView === 'output' || ioView === 'both') && (
        <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                OUTPUT · {node.outputLabel}
              </span>
              <span className="ml-2 text-xs text-[var(--text-secondary)]">
                — {node.transformationExplanation}
              </span>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
              {node.outputStats.map((st) => (
                <span key={st.label}>
                  <span className="text-[var(--text-muted)]">{st.label}: </span>
                  <span className="font-medium text-[var(--text-primary)]">{st.value}</span>
                </span>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <TimePlot
              title={`Output Time: ${node.shortTag}`}
              timeAxisSec={slicedTime}
              traces={node.outputTraces.map((tr) => ({
                ...tr,
                samples: tr.samples.slice(0, sliceCount),
              }))}
              height={195}
            />
            <SpectrumPlot
              title={`Output Spectrum: ${node.shortTag}`}
              freqHz={freqHz}
              traces={node.outputSpecTraces}
              minFreqHz={node.specMinFreqHz ?? 0}
              maxFreqHz={node.specMaxFreqHz}
              bandwidthBracketHz={node.bandwidthBracketHz}
              height={195}
            />
          </div>
        </div>
      )}
    </div>
  );
}

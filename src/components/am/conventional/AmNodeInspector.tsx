import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronUp, XOctagon } from 'lucide-react';
import { MathFormula } from '../../MathBlock';
import { SpectrumPlot, TimePlot } from '../../plots';
import type { AmInspectedNode } from './amDiagramTypes';

export interface AmNodeInspectorProps {
  node: AmInspectedNode | null;
  timeAxisSec: Float32Array;
  sampleRateHz: number;
  onClose: () => void;
}

export function AmNodeInspector({
  node,
  timeAxisSec,
  sampleRateHz,
  onClose,
}: AmNodeInspectorProps) {
  const [timeZoom, setTimeZoom] = useState<'auto' | 'rf' | 'baseband'>('auto');

  if (!node) return null;

  const effectiveZoom = timeZoom === 'auto' ? node.defaultTimeView : timeZoom;
  const rfSlice = Math.min(timeAxisSec.length, Math.round(sampleRateHz * 0.0065));
  const bbSlice = Math.min(timeAxisSec.length, Math.round(sampleRateHz * 0.032));
  const sliceCount = effectiveZoom === 'rf' ? rfSlice : bbSlice;
  const slicedTime = timeAxisSec.slice(0, sliceCount);

  return (
    <div
      data-testid={`am-inspector-${node.id}`}
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--accent-primary)]/45 p-4 sm:p-5 space-y-4 shadow-sm"
    >
      {/* Header + Collapse Button */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
              BLOCK INSPECTOR · {node.shortTag}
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
                ['auto', 'Auto'],
                ['rf', 'RF Zoom'],
                ['baseband', 'Envelope'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTimeZoom(k)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                  timeZoom === k
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="am-inspector-close"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Compact Purpose + Formula + Active Params */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
        <div className="lg:col-span-7 space-y-1.5 text-xs">
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Purpose: </span>
            <span className="text-[var(--text-secondary)]">{node.purpose}</span>
          </div>
          <div>
            <span className="font-semibold text-[var(--text-primary)]">Operation: </span>
            <span className="text-[var(--text-secondary)]">{node.physicalOperation}</span>
          </div>
          <div>
            <span className="font-semibold text-[var(--text-primary)]">What changed: </span>
            <span className="text-[var(--text-secondary)]">{node.changeSummary}</span>
          </div>
          <div className="pt-0.5 text-[11px] font-mono text-[var(--accent-primary)]">
            {node.activeParamsText}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-xs space-y-1.5 overflow-x-auto">
          <div className="text-[10px] font-medium text-[var(--text-muted)]">Essential Equation</div>
          <MathFormula tex={node.equationTex} />
          {node.variableNotes && (
            <div className="text-[10.5px] text-[var(--text-muted)] leading-snug">{node.variableNotes}</div>
          )}
          {node.derivationTex && (
            <details className="pt-1 border-t border-[var(--border-hairline)]">
              <summary className="cursor-pointer text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
                Show expanded derivation
              </summary>
              <div className="mt-1.5 overflow-x-auto">
                <MathFormula tex={node.derivationTex} />
              </div>
            </details>
          )}
        </div>
      </div>

      {/* INPUT Waveform & Spectrum */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">INPUT · {node.inputLabel}</span>
          <div className="flex flex-wrap gap-3 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
            {node.inputStats.map((st) => (
              <span key={st.label}>
                <span className="text-[var(--text-muted)]">{st.label}: </span>
                <span className="font-medium text-[var(--text-primary)]">{st.value}</span>
              </span>
            ))}
          </div>
        </div>
        <div className={`grid grid-cols-1 gap-4 ${node.inputFreqHz && node.inputSpecTraces ? 'lg:grid-cols-2' : ''}`}>
          <TimePlot
            title="Input Waveform"
            timeAxisSec={slicedTime}
            traces={node.inputTraces.map((tr) => ({ ...tr, samples: tr.samples.slice(0, sliceCount) }))}
            height={185}
          />
          {node.inputFreqHz && node.inputSpecTraces && (
            <SpectrumPlot
              title="Input Spectrum"
              freqHz={node.inputFreqHz}
              traces={node.inputSpecTraces}
              minFreqHz={node.specMinFreqHz ?? 0}
              maxFreqHz={node.specMaxFreqHz}
              height={185}
            />
          )}
        </div>
      </div>

      {/* OUTPUT Waveform & Spectrum */}
      <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">OUTPUT · {node.outputLabel}</span>
          <div className="flex flex-wrap gap-3 text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
            {node.outputStats.map((st) => (
              <span key={st.label}>
                <span className="text-[var(--text-muted)]">{st.label}: </span>
                <span className="font-medium text-[var(--text-primary)]">{st.value}</span>
              </span>
            ))}
          </div>
        </div>
        <div className={`grid grid-cols-1 gap-4 ${node.outputFreqHz && node.outputSpecTraces ? 'lg:grid-cols-2' : ''}`}>
          <TimePlot
            title="Output Waveform"
            timeAxisSec={slicedTime}
            traces={node.outputTraces.map((tr) => ({ ...tr, samples: tr.samples.slice(0, sliceCount) }))}
            envelopeUpper={node.envelopeUpper?.slice(0, sliceCount)}
            envelopeLower={node.envelopeLower?.slice(0, sliceCount)}
            height={195}
          />
          {node.outputFreqHz && node.outputSpecTraces && (
            <SpectrumPlot
              title="Output Spectrum"
              freqHz={node.outputFreqHz}
              traces={node.outputSpecTraces}
              minFreqHz={node.specMinFreqHz ?? 0}
              maxFreqHz={node.specMaxFreqHz}
              bandwidthBracketHz={node.bandwidthBracketHz}
              annotations={node.specAnnotations}
              height={195}
            />
          )}
        </div>
      </div>

      {/* Extra Characteristic / Transfer / Design-Window Visual */}
      {node.extraVisual && (
        <div className="pt-3 border-t border-[var(--border-hairline)]">{node.extraVisual}</div>
      )}
    </div>
  );
}

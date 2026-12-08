import { type ReactNode, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, Pause, Play } from 'lucide-react';
import type { SignalRole } from '../../constants/palette';
import { MathFormula } from '../MathBlock';
import { SpectrumPlot, TimePlot } from '../plots';

export type BlockSectionKind = 'modulator' | 'channel' | 'demodulator';

export interface BlockPlotTrace {
  label: string;
  role: SignalRole;
  samples: Float32Array;
  dashed?: boolean;
}

export interface BlockSpecTrace {
  label: string;
  role: SignalRole;
  magValues: Float32Array;
  dashed?: boolean;
}

export interface BlockFlowNode {
  id: string;
  section: BlockSectionKind;
  /** Short hardware block title inside the interactive schematic */
  diagramTitle: string;
  /** Concise mathematical operation / transfer label inside the schematic block */
  diagramSymbol: string;
  /** Wire label exiting this block */
  outputWireLabel: string;
  /** Detailed card heading */
  blockTitle: string;
  /** Short unboxed input-to-output descriptor */
  ioSummary: string;
  /** Plain-language explanation of how this block works */
  explanation: string;
  /** Optional structured 3-question pedagogy: Enters / Operation / Time & Freq changes */
  entersText?: string;
  operationText?: string;
  changesText?: string;
  /** Optional expandable mathematical derivation */
  derivationTex?: string;
  /** Live diagnostic showing the effect of the user's tunable parameters */
  liveEffectNote: string;
  /** Optional explicit semantic status (text always accompanies state) */
  statusLabel?: string;
  statusTone?: 'nominal' | 'warning' | 'error';
  /** Exact KaTeX equation of the block output */
  formulaTex: string;
  /** Time-domain samples and traces */
  timeAxisSec: Float32Array;
  timeTraces: BlockPlotTrace[];
  /** Distinct sample slice counts for RF-cycle clarity vs full envelope view */
  rfSliceCount?: number;
  basebandSliceCount?: number;
  defaultZoom?: 'rf' | 'baseband';
  /** Custom titles (keep <= 26 chars so 2-col headings never truncate) */
  timePlotTitle?: string;
  specPlotTitle?: string;
  envelopeUpper?: Float32Array;
  envelopeLower?: Float32Array;
  /** Frequency-domain spectrum data */
  freqHz: Float32Array;
  specTraces: BlockSpecTrace[];
  specMinFreqHz?: number;
  specMaxFreqHz: number;
  bandwidthBracketHz?: [number, number];
  specAnnotations?: { x: number; y: number; label: string }[];
  /** Optional transfer curve / diagnostic plot rendered inside this block */
  extraVisual?: ReactNode;
  secondaryVisual?: ReactNode;
}

export interface BlockFlowExplorerProps {
  title: string;
  subtitle: string;
  blocks: BlockFlowNode[];
  defaultSelectedId?: string;
}

function sliceFloat32(arr: Float32Array | undefined, count: number): Float32Array | undefined {
  if (!arr) return undefined;
  return count < arr.length ? arr.slice(0, count) : arr;
}

function SchematicRow({
  label,
  nodes,
  activeId,
  onSelect,
  flowAnimating,
}: {
  label: string;
  nodes: BlockFlowNode[];
  activeId: string;
  onSelect: (id: string) => void;
  flowAnimating: boolean;
}) {
  if (nodes.length === 0) return null;
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
        {label}
      </div>
      <div className="flex flex-wrap items-center gap-y-2 gap-x-1">
        {nodes.map((node, idx) => {
          const isActive = node.id === activeId;
          const isWarn = node.statusTone === 'warning' || node.statusTone === 'error';
          return (
            <div key={node.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelect(node.id)}
                className={`text-left rounded-md border px-2 py-1.5 transition-all cursor-pointer min-w-[96px] ${
                  isActive
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] shadow-sm'
                    : isWarn
                    ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-400/70 text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div
                  className={`text-[10px] font-mono ${
                    isActive ? 'text-white/85' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {node.diagramTitle}
                </div>
                <div className="text-[11px] font-semibold font-mono leading-snug mt-0.5">
                  {node.diagramSymbol}
                </div>
              </button>

              <div className="flex items-center gap-0.5 px-0.5">
                <span
                  className={`text-[10px] font-mono tabular-nums transition-colors ${
                    isActive && flowAnimating
                      ? 'text-[var(--accent-primary)] font-semibold'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  {node.outputWireLabel}
                </span>
                {idx < nodes.length - 1 && (
                  <ArrowRight
                    className={`h-3 w-3 shrink-0 transition-transform ${
                      isActive && flowAnimating
                        ? 'text-[var(--accent-primary)] translate-x-0.5'
                        : 'text-[var(--text-muted)]'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BlockFlowExplorer({
  title,
  subtitle,
  blocks,
  defaultSelectedId,
}: BlockFlowExplorerProps) {
  const [sectionFilter, setSectionFilter] = useState<'all' | 'modulator' | 'demodulator'>('all');
  const [zoomMode, setZoomMode] = useState<'auto' | 'rf' | 'baseband'>('auto');
  const [selectedId, setSelectedId] = useState<string>(defaultSelectedId ?? blocks[0]?.id ?? '');
  const [flowAnimating, setFlowAnimating] = useState(false);

  const visibleBlocks = blocks.filter((b) => {
    if (sectionFilter === 'modulator') return b.section === 'modulator';
    if (sectionFilter === 'demodulator') return b.section === 'channel' || b.section === 'demodulator';
    return true;
  });

  useEffect(() => {
    if (visibleBlocks.length > 0 && !visibleBlocks.some((b) => b.id === selectedId)) {
      setSelectedId(visibleBlocks[0].id);
    }
  }, [visibleBlocks, selectedId]);

  useEffect(() => {
    if (!flowAnimating || visibleBlocks.length === 0) return;
    const id = window.setInterval(() => {
      setSelectedId((prev) => {
        const idx = visibleBlocks.findIndex((b) => b.id === prev);
        const nextIdx = idx < 0 ? 0 : (idx + 1) % visibleBlocks.length;
        return visibleBlocks[nextIdx].id;
      });
    }, 1500);
    return () => window.clearInterval(id);
  }, [flowAnimating, visibleBlocks]);

  const handleSchematicSelect = (id: string) => {
    setFlowAnimating(false);
    setSelectedId(id);
    const targetSection = blocks.find((b) => b.id === id)?.section;
    if (
      sectionFilter === 'modulator' &&
      targetSection &&
      targetSection !== 'modulator'
    ) {
      setSectionFilter('all');
    } else if (sectionFilter === 'demodulator' && targetSection === 'modulator') {
      setSectionFilter('all');
    }
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`block-card-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const modNodes = blocks.filter((b) => b.section === 'modulator');
  const demodNodes = blocks.filter((b) => b.section === 'channel' || b.section === 'demodulator');

  return (
    <div className="space-y-4">
      {/* Interactive Circuit Block Diagram + Filter & Zoom Controls */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              {(
                [
                  { id: 'all', label: 'All Blocks' },
                  { id: 'modulator', label: 'Modulator' },
                  { id: 'demodulator', label: 'Demodulator' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSectionFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    sectionFilter === tab.id
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
              {(
                [
                  { id: 'auto', label: 'Auto Zoom' },
                  { id: 'rf', label: 'RF Cycles' },
                  { id: 'baseband', label: 'Full Window' },
                ] as const
              ).map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setZoomMode(z.id)}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    zoomMode === z.id
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {z.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setFlowAnimating((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                flowAnimating
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
              }`}
            >
              {flowAnimating ? (
                <>
                  <Pause className="h-3 w-3" aria-hidden="true" />
                  <span>Pause flow</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>Animate flow</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
          <SchematicRow
            label="Transmitter / Modulator Signal Flow (Click any block to inspect)"
            nodes={modNodes}
            activeId={selectedId}
            onSelect={handleSchematicSelect}
            flowAnimating={flowAnimating}
          />
          <SchematicRow
            label="Channel & Receiver / Demodulator Signal Flow"
            nodes={demodNodes}
            activeId={selectedId}
            onSelect={handleSchematicSelect}
            flowAnimating={flowAnimating}
          />
        </div>
      </div>

      {/* Detailed Block-by-Block Signal Output Cards */}
      <div className="space-y-4">
        {visibleBlocks.map((block, index) => {
          const isSelected = block.id === selectedId;
          const prevBlock = index > 0 ? visibleBlocks[index - 1] : null;
          const showTxHeading = index === 0 && block.section === 'modulator';
          const showRxHeading =
            block.section !== 'modulator' &&
            (!prevBlock || prevBlock.section === 'modulator');

          const activeZoom = zoomMode === 'auto' ? (block.defaultZoom ?? 'baseband') : zoomMode;
          const totalLen = block.timeAxisSec.length;
          const sliceCount =
            activeZoom === 'rf'
              ? Math.min(totalLen, block.rfSliceCount ?? Math.min(totalLen, 360))
              : Math.min(totalLen, block.basebandSliceCount ?? totalLen);

          const slicedTime = block.timeAxisSec.slice(0, sliceCount);
          const slicedTraces = block.timeTraces.map((tr) => ({
            ...tr,
            samples: tr.samples.slice(0, sliceCount),
          }));

          return (
            <div key={block.id} className="space-y-2.5">
              {showTxHeading && (
                <div className="flex items-center justify-between px-1 pt-1">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    Part A · Modulator Block-by-Block Outputs
                  </h3>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Every wire from m(t) and carrier to transmitted RF wave
                  </span>
                </div>
              )}
              {showRxHeading && (
                <div className="flex items-center justify-between px-1 pt-2">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    Part B · Channel &amp; Demodulator Block-by-Block Outputs
                  </h3>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Every block from received RF to recovered message m̂(t)
                  </span>
                </div>
              )}

              <section
                id={`block-card-${block.id}`}
                onClick={() => {
                  setFlowAnimating(false);
                  setSelectedId(block.id);
                }}
                className={`rounded-lg bg-[var(--bg-surface)] border p-4 sm:p-5 space-y-3.5 transition-colors ${
                  isSelected
                    ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/40'
                    : 'border-[var(--border-hairline)]'
                }`}
              >
                {/* Block Heading & IO Summary */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-[var(--accent-primary)] tabular-nums">
                        Block {index + 1}
                      </span>
                      <span className="text-xs text-[var(--text-muted)]">·</span>
                      <h4 className="text-sm font-semibold text-[var(--text-primary)]">
                        {block.blockTitle}
                      </h4>
                    </div>
                    <div className="text-xs font-mono text-[var(--text-muted)] mt-0.5">
                      {block.ioSummary}
                    </div>
                  </div>

                  {block.statusLabel && (
                    <div
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        block.statusTone === 'error'
                          ? 'text-red-700 dark:text-red-400'
                          : block.statusTone === 'warning'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {block.statusTone === 'warning' || block.statusTone === 'error' ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{block.statusLabel}</span>
                    </div>
                  )}
                </div>

                {/* Explanation + Formula Band */}
                <div className="pt-2.5 border-t border-[var(--border-hairline)] grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
                  <div className="lg:col-span-7 space-y-1.5">
                    {block.entersText || block.operationText || block.changesText ? (
                      <dl className="text-xs text-[var(--text-secondary)] space-y-1 leading-relaxed">
                        {block.entersText && (
                          <div>
                            <dt className="inline font-semibold text-[var(--text-primary)]">Enters: </dt>
                            <dd className="inline">{block.entersText}</dd>
                          </div>
                        )}
                        {block.operationText && (
                          <div>
                            <dt className="inline font-semibold text-[var(--text-primary)]">Operation: </dt>
                            <dd className="inline">{block.operationText}</dd>
                          </div>
                        )}
                        {block.changesText && (
                          <div>
                            <dt className="inline font-semibold text-[var(--text-primary)]">Time &amp; Freq Effect: </dt>
                            <dd className="inline">{block.changesText}</dd>
                          </div>
                        )}
                      </dl>
                    ) : (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {block.explanation}
                      </p>
                    )}
                    <p className="text-xs font-medium text-[var(--accent-primary)]">
                      {block.liveEffectNote}
                    </p>
                  </div>
                  <div className="lg:col-span-5 space-y-1.5">
                    <div className="rounded bg-[var(--bg-surface-muted)] px-3 py-2 overflow-x-auto text-xs">
                      <MathFormula tex={block.formulaTex} />
                    </div>
                    {block.derivationTex && (
                      <details className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]/60 px-2.5 py-1.5 text-xs">
                        <summary className="cursor-pointer text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] select-none">
                          Show step-by-step derivation
                        </summary>
                        <div className="mt-1.5 overflow-x-auto pt-1.5 border-t border-[var(--border-hairline)]">
                          <MathFormula tex={block.derivationTex} />
                        </div>
                      </details>
                    )}
                  </div>
                </div>

                {/* Block Time & Frequency Plots */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <TimePlot
                    title={block.timePlotTitle ?? `Output Time: ${block.outputWireLabel}`}
                    timeAxisSec={slicedTime}
                    traces={slicedTraces}
                    envelopeUpper={sliceFloat32(block.envelopeUpper, sliceCount)}
                    envelopeLower={sliceFloat32(block.envelopeLower, sliceCount)}
                    height={205}
                  />
                  <SpectrumPlot
                    title={block.specPlotTitle ?? `Spectrum: |${block.outputWireLabel}|`}
                    freqHz={block.freqHz}
                    traces={block.specTraces}
                    minFreqHz={block.specMinFreqHz ?? 0}
                    maxFreqHz={block.specMaxFreqHz}
                    bandwidthBracketHz={block.bandwidthBracketHz}
                    annotations={block.specAnnotations}
                    height={205}
                  />
                </div>

                {/* Optional Characteristic / Transfer Curve / Recovery Visual */}
                {(block.extraVisual || block.secondaryVisual) && (
                  <div
                    className={`grid grid-cols-1 ${
                      block.extraVisual && block.secondaryVisual ? 'lg:grid-cols-2' : ''
                    } gap-4 pt-1`}
                  >
                    {block.extraVisual}
                    {block.secondaryVisual}
                  </div>
                )}
              </section>
            </div>
          );
        })}
      </div>
    </div>
  );
}

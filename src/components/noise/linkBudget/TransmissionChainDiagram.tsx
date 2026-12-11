import { ArrowRight } from 'lucide-react';
import type { ChainStageNode } from '../../../engine/channelLinkBudget';

export interface TransmissionChainDiagramProps {
  nodes: ChainStageNode[];
}

export function TransmissionChainDiagram({ nodes }: TransmissionChainDiagramProps) {
  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          End-to-End Transmission Chain Power Flow
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)]">
          Signal power (dBm) &amp; stage delta (dB) at every stage
        </span>
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex items-stretch gap-1.5 min-w-full">
          {nodes.map((node, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === nodes.length - 1;
            const isGain = !isFirst && !isLast && node.deltaDb > 0.001;
            const isLoss = !isFirst && !isLast && node.deltaDb < -0.001;
            const deltaColor = isGain
              ? 'text-emerald-700 dark:text-emerald-400'
              : isLoss
              ? 'text-rose-700 dark:text-rose-400'
              : 'text-[var(--text-muted)]';

            return (
              <div key={node.id} className="flex items-center gap-1.5 shrink-0">
                <div
                  className={`w-[126px] rounded-md border p-2.5 flex flex-col justify-between ${
                    isFirst || isLast
                      ? 'bg-[var(--bg-surface-muted)] border-[var(--accent-primary)]/50'
                      : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)]'
                  }`}
                >
                  <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                    {node.name}
                  </div>
                  <div className="mt-1 text-sm font-bold font-mono tabular-nums text-[var(--text-primary)]">
                    {node.powerDbm.toFixed(2)} <span className="text-[10px] font-normal text-[var(--text-muted)]">dBm</span>
                  </div>
                  <div className={`mt-0.5 text-[11px] font-mono tabular-nums font-semibold ${deltaColor}`}>
                    {isFirst
                      ? `Out: ${node.deltaDb.toFixed(1)} dBm`
                      : isLast
                      ? 'Final RX Input'
                      : `${node.deltaDb >= 0 ? '+' : ''}${node.deltaDb.toFixed(2)} dB`}
                  </div>
                  <div className="mt-1 text-[10px] text-[var(--text-muted)] leading-tight">
                    {node.detail}
                  </div>
                </div>
                {idx < nodes.length - 1 && (
                  <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

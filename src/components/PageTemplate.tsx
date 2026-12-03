import type { ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, RotateCcw } from 'lucide-react';
import { MathFormula } from './MathBlock';

export interface FormulaItem {
  label?: string;
  tex: string;
}

export interface ReadoutItem {
  id: string;
  label: string;
  measured: string;
  formula: string;
  unit: string;
  definition?: string;
  matchesFormula: boolean | null;
  toleranceNote?: string;
}

export interface PageTemplateProps {
  groupLabel: string;
  title: string;
  /** Short note (target <= 60 words) */
  note: string;
  formulas?: FormulaItem[];
  /** Interactive visuals paired with parameter sliders */
  visualsAndControls: ReactNode;
  /** Optional stage-by-stage chain section (for modulation/demodulation/system topics) */
  chainSection?: ReactNode;
  /** Two or three updating one-line observations */
  observations: string[];
  /** Measured vs formula readouts */
  readouts: ReadoutItem[];
  onResetPage: () => void;
}

/**
 * Standard ordered page layout shared across all simulator topics:
 * 1. Note card (<= 60 words) + KaTeX formulas
 * 2. Interactive visuals with sliders beside them
 * 3. Stage-by-stage chain section (where relevant)
 * 4. Two or three updating "what to notice" lines
 * 5. Key readouts (measured vs formula + matches formula tick)
 * 6. Small Reset-this-page button
 */
export function PageTemplate({
  groupLabel,
  title,
  note,
  formulas = [],
  visualsAndControls,
  chainSection,
  observations,
  readouts,
  onResetPage,
}: PageTemplateProps) {
  return (
    <div className="max-w-7xl mx-auto py-6 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* 1. Short Note Card + Key Formulas */}
      <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 sm:p-6">
        <div className="text-xs text-[var(--text-muted)]">{groupLabel}</div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)] mt-1">
          {title}
        </h1>
        <div className="mt-3 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <p className="text-sm leading-relaxed text-[var(--text-secondary)] max-w-2xl">
            {note}
          </p>
          {formulas.length > 0 && (
            <div className="flex flex-wrap gap-4 items-center bg-[var(--bg-surface-muted)] rounded-md px-4 py-3 border border-[var(--border-hairline)]">
              {formulas.map((f, idx) => (
                <div key={idx} className="text-sm text-[var(--text-primary)]">
                  {f.label && (
                    <span className="text-xs text-[var(--text-muted)] mr-2">{f.label}:</span>
                  )}
                  <MathFormula tex={f.tex} />
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2. Interactive Visuals with Controls */}
      <section aria-label="Interactive visualizations and parameters">
        {visualsAndControls}
      </section>

      {/* 3. Stage-by-Stage Chain Section */}
      {chainSection && (
        <section aria-label="Stage-by-stage signal chain">
          {chainSection}
        </section>
      )}

      {/* 4. Updating Observations ("What to notice") */}
      {observations.length > 0 && (
        <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            What to notice
          </h2>
          <ul className="mt-2.5 space-y-1.5 text-sm text-[var(--text-secondary)]">
            {observations.map((line, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span className="font-mono text-xs text-[var(--accent-primary)] mt-0.5 tabular-nums">
                  {i + 1}.
                </span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 5. Key Readouts (Measured vs Formula) */}
      {readouts.length > 0 && (
        <section className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3">
            Key readouts
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {readouts.map((r) => (
              <div
                key={r.id}
                className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5"
              >
                <div className="text-xs text-[var(--text-muted)]">{r.label}</div>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="text-xl font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                    {r.measured}
                  </span>
                  <span className="text-xs font-mono text-[var(--text-muted)]">{r.unit}</span>
                </div>
                <div className="mt-1.5 text-xs text-[var(--text-secondary)] font-mono tabular-nums">
                  Formula: {r.formula} {r.unit}
                </div>
                {r.definition && (
                  <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                    {r.definition}
                  </div>
                )}
                {r.matchesFormula !== null && (
                  <div
                    className={`mt-2 inline-flex items-center gap-1 text-[11px] font-medium ${
                      r.matchesFormula
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {r.matchesFormula ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Matches formula</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{r.toleranceNote ?? 'Differs from ideal formula'}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 6. Reset-this-page */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={onResetPage}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset this page</span>
        </button>
      </div>
    </div>
  );
}

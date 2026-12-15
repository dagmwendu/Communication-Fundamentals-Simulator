import { AlertTriangle, Award, CheckCircle2, XCircle } from 'lucide-react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import type { PriorityWeights, SchemeId, TradeoffLabResult } from '../../../engine/schemesTradeoffLab';

interface RequirementsChallengeSectionProps {
  result: TradeoffLabResult;
  onSelectInspector: (id: SchemeId) => void;
  onUpdateWeights: (patch: Partial<PriorityWeights>) => void;
}

function StatusLabel({ tag }: { tag: 'PASS' | 'CONSTRAINED' | 'FAIL' }) {
  if (tag === 'PASS') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>PASS</span>
      </span>
    );
  }
  if (tag === 'CONSTRAINED') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>CONSTRAINED</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-red-600 dark:text-red-400 whitespace-nowrap">
      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>FAIL</span>
    </span>
  );
}

export function RequirementsChallengeSection({
  result,
  onSelectInspector,
  onUpdateWeights,
}: RequirementsChallengeSectionProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const palette = getPlotPalette(theme);
  const { schemes, rankedSchemeIds, bestCandidateId, params } = result;

  const rankedSchemes = rankedSchemeIds.map(
    (id) => schemes.find((s) => s.id === id)!,
  );
  const bestScheme = rankedSchemes[0];

  return (
    <section
      aria-label="Which Modulation Scheme Would You Choose?"
      data-testid="requirements-challenge-panel"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Which Modulation Scheme Would You Choose? (Live Constraints Matrix)
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Every verdict below is calculated from the live RF simulation against active bandwidth ({params.requirements.maxRfBandwidthKhz} kHz), SNR (≥ {params.requirements.minOutputSnrDb} dB), fidelity (≥ {params.requirements.minFidelityPct}%), sync ({params.requirements.syncAvailable ? 'available' : 'no sync'}), and Rx complexity (≤ {params.requirements.maxRxComplexity}) constraints.
          </p>
        </div>

        <div className="text-right shrink-0">
          <div className="text-[11px] font-mono text-[var(--text-muted)]">Top Candidate</div>
          <div className="text-sm font-mono font-bold text-[var(--accent-primary)]" data-testid="best-candidate-id">
            {bestCandidateId} ({bestScheme.weightedScore.toFixed(0)}/100)
          </div>
        </div>
      </div>

      {/* Dynamic Engineering Decision Explanation */}
      <div
        data-testid="dynamic-recommendation-banner"
        className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--accent-primary)]/40 p-3 text-xs text-[var(--text-primary)] leading-relaxed"
      >
        <span className="font-semibold text-[var(--accent-primary)]">
          Live Engineering Verdict ({bestScheme.shortLabel}):{' '}
        </span>
        <span className="text-[var(--text-secondary)]">{result.dynamicExplanation}</span>
      </div>

      {/* Pass / Constrained / Fail Matrix */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse" data-testid="requirements-matrix-table">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-left text-[var(--text-muted)]">
              <th className="py-2 pr-3 font-medium">Rank & Scheme</th>
              <th className="py-2 pr-3 font-medium">Bandwidth</th>
              <th className="py-2 pr-3 font-medium">Output Quality</th>
              <th className="py-2 pr-3 font-medium">Power / PA / Fading</th>
              <th className="py-2 pr-3 font-medium">Rx Complexity</th>
              <th className="py-2 pr-3 font-medium">Requirements Met?</th>
              <th className="py-2 font-medium text-right">Score</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            {rankedSchemes.map((s, idx) => {
              const bwCheck = s.requirementChecks[0];
              const snrCheck = s.requirementChecks[1];
              const fidCheck = s.requirementChecks[2];
              const rxCheck = s.requirementChecks[3];
              const pwrCheck = s.requirementChecks[4];
              const isWinner = s.id === bestCandidateId;

              return (
                <tr
                  key={s.id}
                  data-testid={`matrix-row-${s.id}`}
                  onClick={() => onSelectInspector(s.id)}
                  className={`cursor-pointer transition-colors ${
                    isWinner
                      ? 'bg-[var(--accent-primary)]/8 hover:bg-[var(--accent-primary)]/14'
                      : 'hover:bg-[var(--bg-surface-muted)]/60'
                  }`}
                >
                  <td className="py-2.5 pr-3 align-top">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">#{idx + 1}</span>
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: palette[s.role] }}
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-[var(--text-primary)] whitespace-nowrap">
                        {s.shortLabel}
                      </span>
                    </div>
                  </td>

                  <td className="py-2.5 pr-3 font-mono tabular-nums align-top whitespace-nowrap">
                    <div className={bwCheck.passed ? 'text-[var(--text-primary)]' : 'text-red-500 font-semibold'}>
                      {bwCheck.actualText}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">{bwCheck.limitText}</div>
                  </td>

                  <td className="py-2.5 pr-3 font-mono tabular-nums align-top whitespace-nowrap">
                    <div className={snrCheck.passed && fidCheck.passed ? 'text-[var(--text-primary)]' : 'text-red-500 font-semibold'}>
                      {snrCheck.actualText} · {fidCheck.actualText}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {snrCheck.limitText}, {fidCheck.limitText}
                    </div>
                  </td>

                  <td className="py-2.5 pr-3 font-mono tabular-nums align-top whitespace-nowrap">
                    <div className={pwrCheck.passed ? 'text-[var(--text-primary)]' : 'text-amber-600 dark:text-amber-400 font-semibold'}>
                      {pwrCheck.actualText}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      PA dist {s.paClippingDistortionPct.toFixed(1)}%
                    </div>
                  </td>

                  <td className="py-2.5 pr-3 font-mono tabular-nums align-top whitespace-nowrap">
                    <div className={rxCheck.passed ? 'text-[var(--text-primary)]' : 'text-red-500 font-semibold'}>
                      {rxCheck.actualText}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">{rxCheck.limitText}</div>
                  </td>

                  <td className="py-2.5 pr-3 align-top space-y-1">
                    <StatusLabel tag={s.statusTag} />
                    <div className="text-[11px] text-[var(--text-secondary)] max-w-[260px]">
                      {s.failureSummary}
                    </div>
                  </td>

                  <td className="py-2.5 text-right font-mono tabular-nums font-semibold align-top whitespace-nowrap text-[var(--text-primary)]">
                    {s.weightedScore.toFixed(0)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Inline Quick Priority Weights Bar */}
      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            Priority Weights (Adjust importance to re-rank schemes without altering physical measurements)
          </span>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">
            Ranked order: {rankedSchemeIds.join(' > ')}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          {(
            [
              ['bandwidth', 'Bandwidth'],
              ['power', 'Power Eff.'],
              ['noise', 'Noise & Fade'],
              ['rxSimplicity', 'Rx Simplicity'],
              ['fidelity', 'Fidelity'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">{label}</span>
                <span className="font-mono tabular-nums font-medium">{params.weights[key]}/10</span>
              </div>
              <input
                type="range"
                aria-label={`Priority ${label}`}
                data-testid={`quick-weight-${key}`}
                min={0}
                max={10}
                step={1}
                value={params.weights[key]}
                onChange={(e) => onUpdateWeights({ [key]: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

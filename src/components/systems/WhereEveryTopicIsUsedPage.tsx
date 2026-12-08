import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Compass, Layers, Search } from 'lucide-react';
import {
  REAL_LIFE_SYSTEM_DEFINITIONS,
  buildReverseTopicExplorer,
  buildTopicIntegrationMatrix,
  type RealLifeSystemId,
  type TopicCoverageStatus,
} from '../../engine/realLifeSystemsRegistry';
import { useSimulatorStore } from '../../store/useSimulatorStore';

const STATUS_STYLE: Record<TopicCoverageStatus, { label: string; badgeClass: string }> = {
  direct: {
    label: 'Direct',
    badgeClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  supporting: {
    label: 'Supporting',
    badgeClass: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  'not-central': {
    label: 'Not central',
    badgeClass: 'bg-zinc-500/10 text-[var(--text-muted)] border-[var(--border-hairline)]',
  },
};

export function WhereEveryTopicIsUsedPage() {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TopicCoverageStatus>('all');
  const [selectedSystemFilter, setSelectedSystemFilter] = useState<'all' | RealLifeSystemId>('all');

  const matrix = useMemo(() => buildTopicIntegrationMatrix(), []);
  const reverseStages = useMemo(() => buildReverseTopicExplorer(), []);

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return matrix.rows.filter((row) => {
      if (statusFilter !== 'all' && row.overallClassification !== statusFilter) return false;
      if (!q) return true;
      return (
        row.topicTitle.toLowerCase().includes(q) ||
        row.groupLabel.toLowerCase().includes(q) ||
        row.topicId.toLowerCase().includes(q)
      );
    });
  }, [matrix.rows, searchText, statusFilter]);

  const filteredReverseStages = useMemo(() => {
    if (selectedSystemFilter === 'all') return reverseStages;
    return reverseStages.filter((st) => st.systemId === selectedSystemFilter);
  }, [reverseStages, selectedSystemFilter]);

  return (
    <div className="max-w-7xl mx-auto py-6 pb-20 lg:pb-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* HEADER */}
      <section className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 sm:p-6 space-y-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[var(--accent-primary)]">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Real-life communication systems · Complete Syllabus Audit</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Where Every Topic Is Used
          </h1>
          <p className="text-sm text-[var(--text-secondary)] max-w-3xl leading-relaxed">
            Dynamically maps all {matrix.summary.totalExistingTopics} course syllabus modules across AM Radio Broadcast, FM Radio Broadcast and Stereo, Analog Television Broadcast, and HF Voice Radio (SSB). Click any stage chip to open that system centered on that block, or click any topic to review its theory module.
          </p>
        </div>

        {/* DYNAMIC COVERAGE SUMMARY CARDS */}
        <div
          data-testid="topic-map-summary"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
        >
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              TOTAL EXISTING TOPICS
            </div>
            <div className="mt-1 text-2xl font-mono font-bold text-[var(--text-primary)]">
              {matrix.summary.totalExistingTopics}
            </div>
          </div>

          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
              DIRECTLY USED
            </div>
            <div className="mt-1 text-2xl font-mono font-bold text-emerald-700 dark:text-emerald-300">
              {matrix.summary.directlyUsedCount}
            </div>
          </div>

          <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
              SUPPORTING THEORY
            </div>
            <div className="mt-1 text-2xl font-mono font-bold text-sky-700 dark:text-sky-300">
              {matrix.summary.supportingTheoryCount}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              NOT CENTRAL
            </div>
            <div className="mt-1 text-2xl font-mono font-bold text-[var(--text-secondary)]">
              {matrix.summary.notCentralCount}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/5 p-3 col-span-2 sm:col-span-1">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
              TOTAL ACCOUNTED FOR
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-lg font-mono font-bold text-[var(--text-primary)]">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>
                {matrix.summary.totalAccountedFor} of {matrix.summary.totalExistingTopics}
              </span>
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">topics accounted for</div>
          </div>
        </div>
      </section>

      {/* TOPIC INVENTORY MATRIX */}
      <section
        aria-label="Topic integration matrix"
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Cross-System Topic Integration Matrix
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Every syllabus module in the left sidebar verified against all four practical broadcast &amp; radio transceivers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="h-3.5 w-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Filter topic or group..."
                aria-label="Filter syllabus topics"
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>

            <div className="flex flex-wrap gap-1 text-xs">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'direct', label: 'Directly used' },
                  { id: 'supporting', label: 'Supporting' },
                  { id: 'not-central', label: 'Not central' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md border cursor-pointer transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] font-medium'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table data-testid="topic-matrix-table" className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                <th className="py-2.5 pr-3 font-semibold min-w-[210px]">Course Topic</th>
                {REAL_LIFE_SYSTEM_DEFINITIONS.map((sys) => (
                  <th key={sys.systemId} className="py-2.5 px-2.5 font-semibold min-w-[205px]">
                    <button
                      type="button"
                      onClick={() => navigateTopic(sys.topicId)}
                      className="text-left hover:text-[var(--accent-primary)] cursor-pointer"
                    >
                      <div>{sys.title}</div>
                      <div className="text-[10px] font-normal text-[var(--text-muted)]">
                        {sys.carrierBandLabel}
                      </div>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filteredRows.map((row) => {
                const overallBadge = STATUS_STYLE[row.overallClassification];
                return (
                  <tr key={row.topicId} data-testid={`matrix-row-${row.topicId}`} className="align-top">
                    <td className="py-3 pr-3 space-y-1">
                      <button
                        type="button"
                        onClick={() => navigateTopic(row.topicId)}
                        className="text-left font-semibold text-[var(--text-primary)] hover:text-[var(--accent-primary)] cursor-pointer flex items-center gap-1"
                      >
                        <span>{row.topicTitle}</span>
                        <ArrowRight className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
                      </button>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] text-[var(--text-muted)]">{row.groupLabel}</span>
                        <span
                          className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${overallBadge.badgeClass}`}
                        >
                          {overallBadge.label}
                        </span>
                      </div>
                    </td>

                    {REAL_LIFE_SYSTEM_DEFINITIONS.map((sys) => {
                      const cell = row.cells[sys.systemId];
                      const stStyle = STATUS_STYLE[cell.status];
                      return (
                        <td key={sys.systemId} className="py-3 px-2.5 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded border ${stStyle.badgeClass}`}
                            >
                              {stStyle.label}
                            </span>
                            {cell.stageNumbers.map((sNum) => (
                              <button
                                key={sNum}
                                type="button"
                                data-testid={`jump-${row.topicId}-${sys.systemId}-s${sNum}`}
                                onClick={() => navigateTopic(sys.topicId, sNum)}
                                title={`Open ${sys.title} directly on Stage ${sNum}`}
                                className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] text-[var(--accent-primary)] hover:border-[var(--accent-primary)] cursor-pointer"
                              >
                                St {sNum}
                              </button>
                            ))}
                          </div>
                          <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
                            {cell.note}
                          </p>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* REVERSE TOPIC EXPLORER */}
      <section
        aria-label="Reverse topic explorer"
        className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Layers className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>ALL SYSTEM STAGES AND THEIR RELATED THEORY ({filteredReverseStages.length} Stages)</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Reverse Topic Explorer: start from any real transmitter or receiver block and jump straight to the course theory explaining it.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setSelectedSystemFilter('all')}
              className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                selectedSystemFilter === 'all'
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] font-medium'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              All Systems ({reverseStages.length})
            </button>
            {REAL_LIFE_SYSTEM_DEFINITIONS.map((sys) => (
              <button
                key={sys.systemId}
                type="button"
                onClick={() => setSelectedSystemFilter(sys.systemId)}
                className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                  selectedSystemFilter === sys.systemId
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] font-medium'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {sys.shortName} ({sys.stages.length})
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredReverseStages.map((st) => (
            <div
              key={`${st.systemId}-${st.stageId}`}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-2 flex flex-col justify-between"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-muted)]">
                    {st.systemShortName} · {st.section}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateTopic(st.systemTopicId, st.stageIndex)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
                  >
                    <span>Open Stage {st.stageIndex}</span>
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
                <div className="text-xs sm:text-sm font-semibold text-[var(--text-primary)]">
                  {st.stageTitle}
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{st.purpose}</p>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[var(--border-hairline)]">
                {st.topics.map((tp) => (
                  <button
                    key={tp.topicId}
                    type="button"
                    onClick={() => navigateTopic(tp.topicId)}
                    title={tp.note}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)] cursor-pointer"
                  >
                    <span>{tp.topicTitle}</span>
                    <span className="text-[9px] font-mono text-[var(--text-muted)]">
                      ({tp.role})
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

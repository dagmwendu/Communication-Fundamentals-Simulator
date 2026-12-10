import { useState } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import commsSyllabusDiagramImg from '../assets/images/comms_syllabus_diagram_1796919127715.jpg';
import { ALL_TOPICS, PROJECT_DETAILS, TOPIC_GROUPS } from '../constants/topics';
import { useSimulatorStore } from '../store/useSimulatorStore';

function GroupDiagramIcon({ groupId }: { groupId: string }) {
  switch (groupId) {
    case 'fundamentals':
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <path
            d="M 2 12 Q 6 3, 10 12 T 18 12 T 26 12 T 34 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <line x1="2" y1="12" x2="34" y2="12" stroke="currentColor" strokeOpacity="0.3" strokeWidth="1" />
        </svg>
      );
    case 'amplitude-modulation':
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <path
            d="M 2 6 Q 10 2, 18 6 T 34 6 M 2 18 Q 10 22, 18 18 T 34 18"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.25"
            strokeDasharray="2 2"
          />
          <path
            d="M 2 12 L 5 6 L 8 18 L 11 5 L 14 19 L 17 12 L 20 7 L 23 17 L 26 5 L 29 19 L 32 12 L 34 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'angle-modulation':
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <path
            d="M 2 12 Q 5 4, 8 12 T 14 12 C 15.5 4, 16.5 20, 18 12 C 19.2 4, 20.2 20, 21.5 12 C 22.8 4, 23.8 20, 25 12 Q 29.5 4, 34 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'receivers':
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <rect x="3" y="6" width="9" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="20" cy="12" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M 17.5 9.5 L 22.5 14.5 M 22.5 9.5 L 17.5 14.5" stroke="currentColor" strokeWidth="1.25" />
          <line x1="12" y1="12" x2="15.5" y2="12" stroke="currentColor" strokeWidth="1.5" />
          <line x1="24.5" y1="12" x2="28" y2="12" stroke="currentColor" strokeWidth="1.5" />
          <rect x="28" y="7" width="6" height="10" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'noise-and-link':
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <path d="M 3 19 L 9 13 L 15 16 L 21 8 L 27 11 L 33 5" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="3" y1="19" x2="33" y2="19" stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.2" />
        </svg>
      );
    case 'whole-system':
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <rect x="3" y="4" width="22" height="15" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <line x1="6" y1="8.5" x2="22" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
          <line x1="6" y1="12" x2="19" y2="12" stroke="currentColor" strokeWidth="1.2" />
          <line x1="6" y1="15.5" x2="15" y2="15.5" stroke="currentColor" strokeWidth="1.2" />
          <path d="M 28 7 C 31 9, 31 15, 28 17 M 31 5 C 35 8, 35 16, 31 19" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'real-life-systems':
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <path d="M 18 6 L 13 21 M 18 6 L 23 21 M 14.5 16 L 21.5 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="18" cy="5.5" r="1.5" fill="currentColor" />
          <path d="M 13 3.5 C 10.5 6, 10.5 10, 13 12.5 M 23 3.5 C 25.5 6, 25.5 10, 23 12.5" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 36 24" className="h-5 w-8 shrink-0 text-[var(--accent-primary)]" aria-hidden="true">
          <rect x="4" y="8" width="16" height="8" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <rect x="20" y="10" width="4" height="4" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M 24 12 L 29 12 M 29 6 L 29 18" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function HomePage() {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);
  const [imgError, setImgError] = useState(false);

  const firstTopic = ALL_TOPICS[0];

  const panoramaStages = [
    { label: 'Baseband & Fourier', groupId: 'fundamentals' },
    { label: 'AM / DSB / SSB / VSB', groupId: 'amplitude-modulation' },
    { label: 'FM & PM Angle', groupId: 'angle-modulation' },
    { label: 'Superhet Receivers', groupId: 'receivers' },
    { label: 'Noise & Link SNR', groupId: 'noise-and-link' },
    { label: 'Audio, TV & Systems', groupId: 'real-life-systems' },
    { label: 'RTL-SDR Signals', groupId: 'real-signals' },
  ];

  return (
    <div className="max-w-6xl mx-auto py-6 sm:py-8 px-4 sm:px-6 lg:px-8 space-y-6">
      {/* Hero Header */}
      <section className="relative rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 sm:p-8 shadow-xs overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(2,132,199,0.10)_0%,transparent_70%)] dark:bg-[radial-gradient(circle,rgba(56,189,248,0.12)_0%,transparent_70%)]"
        />

        <div className="relative flex flex-col md:flex-row md:items-center gap-6 md:gap-8">
          <div className="shrink-0 self-start md:self-center">
            <div className="p-2 rounded-full bg-white border border-[var(--border-hairline)] shadow-sm">
              <img
                src={PROJECT_DETAILS.logoPath}
                alt="Addis Ababa University logo"
                referrerPolicy="no-referrer"
                className="h-22 w-22 sm:h-24 sm:w-24 rounded-full object-contain"
              />
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="space-y-1.5">
              <p className="text-xs sm:text-sm font-medium text-[var(--accent-primary)]">
                {PROJECT_DETAILS.university} · {PROJECT_DETAILS.college}
              </p>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[var(--text-primary)] text-balance">
                {PROJECT_DETAILS.simulatorName}
              </h1>
              <p className="text-sm sm:text-[15px] text-[var(--text-secondary)] leading-relaxed max-w-2xl">
                {PROJECT_DETAILS.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => navigateTopic(firstTopic.id)}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-lg bg-[var(--accent-primary)] text-white shadow-sm hover:bg-[var(--accent-hover)] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Start</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>

              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] font-mono tabular-nums">
                <span>{PROJECT_DETAILS.course}</span>
                <span aria-hidden="true">·</span>
                <span>{TOPIC_GROUPS.length} topic groups</span>
                <span aria-hidden="true">·</span>
                <span>{ALL_TOPICS.length} interactive modules</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Topic Panorama Picture */}
      <section
        aria-labelledby="topics-panorama-heading"
        className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden shadow-xs"
      >
        <div className="px-5 sm:px-6 py-3.5 border-b border-[var(--border-hairline)] flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="topics-panorama-heading" className="text-base font-semibold text-[var(--text-primary)]">
            Signal Flow &amp; Course Topics Visual Map
          </h2>
          <span className="text-xs text-[var(--text-muted)]">
            Baseband signals through modulation, receivers, noise links, real systems &amp; SDR
          </span>
        </div>

        <div className="bg-[#f6f9fb] dark:bg-[#0B1220]">
          {!imgError ? (
            <img
              src={commsSyllabusDiagramImg}
              alt="Clean technical schematic diagram spanning baseband waveforms, Fourier spectrum spikes, AM and FM modulated waves, RF mixer and antenna tower, noise constellations, television scanlines, and an RTL-SDR USB receiver"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-auto max-h-[420px] object-cover object-center block dark:invert dark:hue-rotate-180 dark:brightness-95 dark:contrast-105"
            />
          ) : (
            <div className="px-6 py-12 flex flex-col items-center justify-center gap-2 text-center text-[var(--text-secondary)]">
              <GroupDiagramIcon groupId="amplitude-modulation" />
              <span className="text-sm font-medium">
                Signal Processing, Modulation, Receivers &amp; Real-World Systems Overview
              </span>
            </div>
          )}
        </div>

        {/* Clickable panorama stage strip aligned to visual flow */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 border-t border-[var(--border-hairline)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-hairline)]">
          {panoramaStages.map((stage, idx) => {
            const firstInGroup = TOPIC_GROUPS.find((g) => g.id === stage.groupId)?.topics[0];
            return (
              <button
                key={stage.groupId}
                type="button"
                onClick={() => firstInGroup && navigateTopic(firstInGroup.id)}
                className="px-3 py-2.5 text-left hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer group last:col-span-2 sm:last:col-span-4 lg:last:col-span-1"
              >
                <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                  0{idx + 1}
                </div>
                <div className="text-xs font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition-colors truncate">
                  {stage.label}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Complete Interactive Topic Directory Grid */}
      <section aria-labelledby="all-topics-heading" className="space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
          <h2 id="all-topics-heading" className="text-base font-semibold text-[var(--text-primary)]">
            All Simulation Topics
          </h2>
          <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
            Click any topic to open its interactive laboratory
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {TOPIC_GROUPS.map((group, groupIdx) => (
            <div
              key={group.id}
              className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 flex flex-col gap-3"
            >
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
                <div className="min-w-0">
                  <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                    0{groupIdx + 1} · {group.topics.length} {group.topics.length === 1 ? 'topic' : 'topics'}
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] leading-snug mt-0.5">
                    {group.label}
                  </h3>
                </div>
                <GroupDiagramIcon groupId={group.id} />
              </div>

              <ul className="space-y-1 flex-1">
                {group.topics.map((topic) => (
                  <li key={topic.id}>
                    <button
                      type="button"
                      onClick={() => navigateTopic(topic.id)}
                      className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left text-xs text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors cursor-pointer group"
                    >
                      <span className="leading-snug">{topic.title}</span>
                      <ChevronRight
                        className="h-3.5 w-3.5 shrink-0 opacity-40 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
                        aria-hidden="true"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

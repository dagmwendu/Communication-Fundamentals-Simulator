import {
  ArrowRight,
  BookOpen,
  Calendar,
  FileText,
  GraduationCap,
} from 'lucide-react';
import { ALL_TOPICS, PROJECT_DETAILS } from '../constants/topics';
import { useSimulatorStore } from '../store/useSimulatorStore';

export function HomePage() {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);

  const firstTopic = ALL_TOPICS[0];

  const metaCards = [
    {
      label: 'Course',
      value: PROJECT_DETAILS.course,
      Icon: BookOpen,
    },
    {
      label: 'Assignment',
      value: PROJECT_DETAILS.assignment,
      Icon: FileText,
    },
    {
      label: 'Instructor',
      value: PROJECT_DETAILS.instructor,
      Icon: GraduationCap,
    },
    {
      label: 'Submission Date',
      value: PROJECT_DETAILS.submissionDate,
      Icon: Calendar,
      mono: true,
    },
  ];

  return (
    <div className="max-w-5xl mx-auto py-8 sm:py-10 px-4 sm:px-6 lg:px-10 space-y-6">
      {/* Main Hero Card */}
      <section className="relative rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 sm:p-8 lg:p-10 shadow-xs overflow-hidden">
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
                className="h-24 w-24 sm:h-28 sm:w-28 rounded-full object-contain"
              />
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-4">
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

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => navigateTopic(firstTopic.id)}
                className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-lg bg-[var(--accent-primary)] text-white shadow-sm hover:bg-[var(--accent-hover)] hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>Start</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Course & Assignment Cards */}
      <section aria-label="Course information" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {metaCards.map(({ label, value, Icon, mono }) => (
          <div
            key={label}
            className="group rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 transition-all hover:border-[var(--accent-primary)]/40 hover:shadow-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-muted)]">
                {label}
              </span>
              <div className="p-2 rounded-lg bg-[var(--bg-surface-muted)] text-[var(--accent-primary)] transition-colors group-hover:bg-[var(--accent-primary)] group-hover:text-white">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>
            <div
              className={`mt-3 text-sm font-semibold text-[var(--text-primary)] leading-snug ${
                mono ? 'font-mono tabular-nums' : ''
              }`}
            >
              {value}
            </div>
          </div>
        ))}
      </section>

      {/* Submitted By Cards */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 sm:p-7">
        <div className="flex items-baseline justify-between gap-2 pb-4 border-b border-[var(--border-hairline)]">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Submitted By
          </h2>
          <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
            {PROJECT_DETAILS.students.length} members
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {PROJECT_DETAILS.students.map((student) => (
            <div
              key={student.id}
              className="group rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 transition-all hover:bg-[var(--bg-surface)] hover:border-[var(--accent-primary)]/50 hover:-translate-y-0.5 hover:shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold tabular-nums text-[var(--accent-primary)]">
                  0{student.no}
                </span>
              </div>
              <div className="mt-2.5 text-sm font-semibold text-[var(--text-primary)] leading-snug">
                {student.name}
              </div>
              <div className="mt-1 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                {student.id}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

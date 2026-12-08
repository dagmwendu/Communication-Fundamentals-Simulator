import { ArrowLeft, ArrowRight, Clock } from 'lucide-react';
import { ALL_TOPICS, getGroupByTopicId, getTopicById } from '../constants/topics';
import { useSimulatorStore } from '../store/useSimulatorStore';

interface TopicPlaceholderPageProps {
  topicId: string;
}

export function TopicPlaceholderPage({ topicId }: TopicPlaceholderPageProps) {
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);

  const topic = getTopicById(topicId);
  const group = getGroupByTopicId(topicId);

  if (!topic) {
    return null;
  }

  const currentIdx = ALL_TOPICS.findIndex((t) => t.id === topicId);
  const prevTopic = currentIdx > 0 ? ALL_TOPICS[currentIdx - 1] : null;
  const nextTopic =
    currentIdx >= 0 && currentIdx < ALL_TOPICS.length - 1 ? ALL_TOPICS[currentIdx + 1] : null;

  return (
    <div className="max-w-4xl mx-auto py-8 sm:py-10 px-4 sm:px-6 lg:px-10 space-y-6">
      <header className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 sm:p-8 space-y-2.5 shadow-xs">
        <div className="text-xs font-medium text-[var(--accent-primary)]">
          {group?.label ?? 'Topic'} · {currentIdx + 1} / {ALL_TOPICS.length}
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
          {topic.title}
        </h1>
        <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
          {topic.summary}
        </p>
      </header>

      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 sm:p-8 shadow-xs space-y-6">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-xl bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] text-[var(--accent-primary)] shrink-0">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {group?.id === 'real-life-systems' ? 'Reserved for Part 2' : 'Coming soon'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-xl">
              {group?.id === 'real-life-systems'
                ? 'This end-to-end real-life communication system page is reserved for Part 2 of the extension. AM Radio Broadcast and FM Radio Broadcast and Stereo are already live in this section.'
                : 'This topic module will be added next with KaTeX notes, parameter sliders, and live stage-by-stage plots.'}
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-end gap-3">

          <div className="flex items-center gap-2">
            {prevTopic && (
              <button
                type="button"
                onClick={() => navigateTopic(prevTopic.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]/50 transition-all cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Previous</span>
              </button>
            )}
            {nextTopic && (
              <button
                type="button"
                onClick={() => navigateTopic(nextTopic.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]/50 transition-all cursor-pointer"
              >
                <span>Next topic</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

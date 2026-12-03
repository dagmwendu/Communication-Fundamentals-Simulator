import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useSimulatorStore } from '../store/useSimulatorStore';

const HELP_POINTS = [
  {
    title: 'Choose a topic',
    detail: 'Use the left sidebar to browse topics from signal fundamentals to receivers and noise.',
  },
  {
    title: 'Tune parameters live',
    detail: 'Move sliders for signal waveform, frequency, amplitude, or channel noise and watch every stage respond immediately.',
  },
  {
    title: 'Inspect every plot',
    detail: 'Scroll to zoom, drag to pan, click to place measurement markers, hover for exact readouts, or export any plot as PNG.',
  },
  {
    title: 'Compare theory and measurement',
    detail: 'Check dashed theory overlays and readouts with the "matches formula" indicator next to each measured value.',
  },
  {
    title: 'Listen and reset anytime',
    detail: 'Use Play/Pause to audition original or processed audio, Reset this page for local defaults, or Reset all in the sidebar.',
  },
];

export function HelpDialog() {
  const helpOpen = useSimulatorStore((s) => s.helpOpen);
  const setHelpOpen = useSimulatorStore((s) => s.setHelpOpen);

  useEffect(() => {
    if (!helpOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHelpOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpOpen, setHelpOpen]);

  if (!helpOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) setHelpOpen(false);
      }}
    >
      <div className="w-full max-w-lg rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-6 text-[var(--text-primary)] shadow-lg">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[var(--border-hairline)]">
          <div>
            <h2 id="help-dialog-title" className="text-lg font-semibold">
              Quick simulator guide
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Five essentials for exploring analog communication systems
            </p>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            aria-label="Close help"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ol className="mt-4 space-y-3">
          {HELP_POINTS.map((item, idx) => (
            <li key={item.title} className="flex gap-3 text-sm leading-relaxed">
              <span className="font-mono text-xs font-semibold text-[var(--accent-primary)] pt-0.5 shrink-0 tabular-nums">
                0{idx + 1}.
              </span>
              <div>
                <span className="font-medium text-[var(--text-primary)]">{item.title}: </span>
                <span className="text-[var(--text-secondary)]">{item.detail}</span>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            className="px-4 py-2 text-xs font-medium rounded-md bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-hover)] transition-colors"
          >
            Close guide
          </button>
        </div>
      </div>
    </div>
  );
}

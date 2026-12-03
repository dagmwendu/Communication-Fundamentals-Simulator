import { HelpCircle, Menu, Moon, RotateCcw, Sun, X } from 'lucide-react';
import { PROJECT_DETAILS, TOPIC_GROUPS } from '../constants/topics';
import { useSimulatorStore } from '../store/useSimulatorStore';

export function Sidebar() {
  const route = useSimulatorStore((s) => s.route);
  const theme = useSimulatorStore((s) => s.theme);
  const mobileNavOpen = useSimulatorStore((s) => s.mobileNavOpen);
  const navigateHome = useSimulatorStore((s) => s.navigateHome);
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);
  const setMobileNavOpen = useSimulatorStore((s) => s.setMobileNavOpen);
  const setHelpOpen = useSimulatorStore((s) => s.setHelpOpen);
  const toggleTheme = useSimulatorStore((s) => s.toggleTheme);
  const resetAll = useSimulatorStore((s) => s.resetAll);

  const sidebarInner = (
    <div className="flex h-full flex-col bg-[var(--bg-surface)] border-r border-[var(--border-hairline)] text-[var(--text-primary)]">
      {/* University Logo & Simulator Brand */}
      <div className="px-4 py-4 border-b border-[var(--border-hairline)]">
        <button
          type="button"
          onClick={navigateHome}
          className="flex w-full items-center gap-3 text-left rounded-md p-1 -m-1 hover:bg-[var(--bg-surface-muted)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          <img
            src={PROJECT_DETAILS.logoPath}
            alt="Addis Ababa University crest"
            className="h-10 w-10 shrink-0 rounded-full object-contain bg-white p-0.5 border border-[var(--border-hairline)]"
          />
          <div className="min-w-0">
            <div className="text-sm font-semibold leading-tight text-[var(--text-primary)]">
              {PROJECT_DETAILS.simulatorName}
            </div>
            <div className="text-xs text-[var(--text-muted)] truncate mt-0.5">
              ECEG-3174 · AAU
            </div>
          </div>
        </button>
      </div>

      {/* Topic Groups */}
      <nav
        aria-label="Course topics"
        className="flex-1 overflow-y-auto px-3 py-3 space-y-5"
      >
        <div>
          <button
            type="button"
            onClick={navigateHome}
            aria-current={route.kind === 'home' ? 'page' : undefined}
            className={`w-full flex items-center justify-between px-2.5 py-2 text-sm rounded-md transition-colors text-left ${
              route.kind === 'home'
                ? 'bg-[var(--accent-primary)] text-white font-medium'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>Home</span>
          </button>
        </div>

        {TOPIC_GROUPS.map((group) => (
          <div key={group.id}>
            <h2 className="px-2.5 mb-1.5 text-xs font-semibold text-[var(--text-muted)] tracking-wide">
              {group.label}
            </h2>
            <ul className="space-y-0.5">
              {group.topics.map((topic) => {
                const active = route.kind === 'topic' && route.topicId === topic.id;
                return (
                  <li key={topic.id}>
                    <button
                      type="button"
                      onClick={() => navigateTopic(topic.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full text-left px-2.5 py-1.5 text-[13px] leading-snug rounded-md transition-colors ${
                        active
                          ? 'bg-[var(--accent-primary)] text-white font-medium'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {topic.title}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Sidebar Bottom Utilities */}
      <div className="p-3 border-t border-[var(--border-hairline)] space-y-1.5">
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
          >
            <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Help</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>
        <button
          type="button"
          onClick={resetAll}
          className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Reset all</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile drawer trigger (only visible below lg; no top banner or toolbar) */}
      <button
        type="button"
        onClick={() => setMobileNavOpen(true)}
        aria-label="Open topics menu"
        aria-expanded={mobileNavOpen}
        className="lg:hidden fixed bottom-4 right-4 z-40 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[var(--accent-primary)] text-white shadow-md text-xs font-medium"
      >
        <Menu className="h-4 w-4" aria-hidden="true" />
        <span>Topics</span>
      </button>

      {/* Desktop static left sidebar */}
      <aside className="hidden lg:block w-68 shrink-0 h-screen sticky top-0">
        {sidebarInner}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileNavOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Topics navigation"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setMobileNavOpen(false);
          }}
        >
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full">
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close topics menu"
              className="absolute top-3 right-3 z-20 p-1.5 rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            {sidebarInner}
          </div>
        </div>
      )}
    </>
  );
}

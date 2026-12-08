import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { MathFormula } from '../../MathBlock';
import { Euler2DCanvas } from './Euler2DCanvas';
import { Euler3DHelixCanvas } from './Euler3DHelixCanvas';
import { EulerCommsLab } from './EulerCommsLab';

export type EulerLabTab = '2d' | '3d' | 'comms';

export interface EulerLabSectionProps {
  expanded: boolean;
  onToggleExpanded: () => void;
}

export function EulerLabSection({ expanded, onToggleExpanded }: EulerLabSectionProps) {
  const [activeTab, setActiveTab] = useState<EulerLabTab>('2d');

  return (
    <section
      id="euler-identity-lab"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden"
    >
      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={expanded}
        className="w-full flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-left bg-[var(--bg-surface-muted)] hover:bg-[var(--bg-surface-muted)]/80 transition-colors"
      >
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-[var(--text-primary)]">
            EULER&apos;S IDENTITY AND COMPLEX EXPONENTIAL VISUALIZER
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Interactive 2D complex plane, rotatable 3D helix H(t)=(A cos φ, A sin φ, t), and AM / DSB-SC / FM / PM / I-Q modulation trajectories
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden sm:block text-xs text-[var(--text-primary)]">
            <MathFormula tex="z(t)=A(t)e^{j\phi(t)}=A(t)\cos\phi(t)+jA(t)\sin\phi(t)" />
          </div>
          {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </div>
      </button>

      {expanded && (
        <div className="p-5 space-y-4 border-t border-[var(--border-hairline)]">
          {/* Subtabs: 2D Complex Plane | 3D Helix | Communication Applications */}
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-hairline)] pb-3">
            {(
              [
                { id: '2d', label: '2D Complex Plane' },
                { id: '3d', label: '3D Helix' },
                { id: 'comms', label: 'Communication Applications' },
              ] as Array<{ id: EulerLabTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === '2d' && <Euler2DCanvas />}
          {activeTab === '3d' && <Euler3DHelixCanvas />}
          {activeTab === 'comms' && <EulerCommsLab />}
        </div>
      )}
    </section>
  );
}

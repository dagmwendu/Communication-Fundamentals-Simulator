import { MathFormula } from '../../MathBlock';
import { TheoryCurvePlot, TimePlot } from '../../plots';
import type {
  ConventionalAmLabResult,
  PhaseSweepData,
} from '../../../engine/conventionalAmLab';

export interface AmDetectorComparisonSectionProps {
  labData: ConventionalAmLabResult;
  phaseSweep: PhaseSweepData;
  coherentPhaseErrorDeg: number;
  onCoherentPhaseErrorChange: (deg: number) => void;
  carrierHz: number;
  messageFreqHz: number;
  rcTimeMs: number;
  noiseRmsV: number;
}

const PHI_PRESETS = [-90, 0, 30, 60, 90, 180];

export function AmDetectorComparisonSection({
  labData,
  phaseSweep,
  coherentPhaseErrorDeg,
  onCoherentPhaseErrorChange,
  carrierHz,
  messageFreqHz,
  rcTimeMs,
  noiseRmsV,
}: AmDetectorComparisonSectionProps) {
  const { envelopeMetrics: envM, coherentMetrics: cohM, chain } = labData;
  const activeMu = chain.effectiveMu;

  const envSlice = Math.min(
    labData.timeAxisSec.length,
    Math.round(labData.sampleRateHz * Math.min(0.036, Math.max(0.018, 3.2 / Math.max(40, messageFreqHz)))),
  );
  const rfSlice = Math.min(
    labData.timeAxisSec.length,
    Math.max(48, Math.round(labData.sampleRateHz * (5 / Math.max(500, carrierHz)))),
  );

  const handlePhiInput = (raw: string) => {
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    onCoherentPhaseErrorChange(Math.max(-180, Math.min(180, Math.round(val))));
  };

  return (
    <section
      id="am-detector-deepdive-section"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      <div className="border-b border-[var(--border-hairline)] pb-3">
        <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
          ENVELOPE VS COHERENT DETECTION · PHASE ERROR &amp; OVERMODULATION LAB
        </div>
        <h2 className="text-base font-semibold text-[var(--text-primary)] mt-0.5">
          Envelope Detector vs. Coherent Detector with Carrier Phase Error φ
        </h2>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
          Compare passive envelope rectification <span className="font-mono">Ac|1 + μ·m(t)|</span> (which distorts when{' '}
          <span className="font-mono">μ &gt; 1</span>) against synchronous coherent detection{' '}
          <span className="font-mono">lo(t) = cos(ωct + φ)</span> (which stays linear for <span className="font-mono">μ &gt; 1</span> but scales by{' '}
          <span className="font-mono">cos(φ)</span>).
        </p>
      </div>

      {/* Part A: Envelope Detector Performance vs Modulation Index */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            1. Envelope Detector Behavior at μ = {activeMu.toFixed(2)} (RC = {rcTimeMs.toFixed(2)} ms)
          </h3>
          <span
            className={`text-[11px] font-mono px-2 py-0.5 rounded border ${
              envM.isUnmodulated
                ? 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-secondary)]'
                : envM.hasInversionDistortion
                ? 'bg-amber-500/12 border-amber-500/50 text-amber-700 dark:text-amber-300'
                : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {envM.isUnmodulated
              ? 'μ = 0: No message in envelope'
              : envM.hasInversionDistortion
              ? `Rectification folding distortion (${envM.idealDistortionPct.toFixed(1)}%)`
              : `Clean envelope tracking (ρ = ${envM.idealCorrelation.toFixed(3)})`}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Rectified Peak / Min</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {envM.envelopePeakV.toFixed(2)} / {envM.envelopeMinV.toFixed(2)} V
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Recovered Amp (Ideal)</div>
            <div className="font-semibold text-[var(--text-primary)]">{envM.idealRecoveredAmpV.toFixed(3)} V</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Recovered Amp (RC)</div>
            <div className="font-semibold text-[var(--text-primary)]">{envM.rcRecoveredAmpV.toFixed(3)} V</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Ideal NMSE / Dist.</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {envM.isUnmodulated ? 'N/A' : `${envM.idealNmse.toFixed(4)} (${envM.idealDistortionPct.toFixed(1)}%)`}
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">RC NMSE / Dist.</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {envM.isUnmodulated ? 'N/A' : `${envM.rcNmse.toFixed(4)} (${envM.rcDistortionPct.toFixed(1)}%)`}
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Correlation (Ideal / RC)</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {envM.isUnmodulated ? '0.000' : `${envM.idealCorrelation.toFixed(3)} / ${envM.rcCorrelation.toFixed(3)}`}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="Rectified Envelope E_rec(t) = Ac|1+μm| vs RC Output v_RC(t)"
            timeAxisSec={labData.timeAxisSec.slice(0, envSlice)}
            traces={[
              { label: 'Ideal |E(t)|', role: 'carrier', samples: labData.idealRectifiedEnvelope.slice(0, envSlice) },
              { label: `RC out (τ=${rcTimeMs.toFixed(2)}ms)`, role: 'recovered', samples: labData.rcDetectorEnvelope.slice(0, envSlice), dashed: true },
            ]}
            height={200}
          />
          <TimePlot
            title="Envelope Recovered (DC Removed) vs Normalized m(t)"
            timeAxisSec={labData.timeAxisSec.slice(0, envSlice)}
            traces={[
              { label: 'Original m_n(t)', role: 'theory', samples: labData.messageNormalized.slice(0, envSlice), dashed: true },
              { label: 'Ideal Env. Recovered', role: 'modulated', samples: labData.idealEnvRecoveredNormalized.slice(0, envSlice) },
              { label: 'RC Env. Recovered', role: 'recovered', samples: labData.rcEnvRecoveredNormalized.slice(0, envSlice) },
            ]}
            height={200}
          />
        </div>
      </div>

      {/* Part B: Coherent Detector with Phase Error Control */}
      <div className="pt-4 border-t border-[var(--border-hairline)] space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              2. Coherent Detector with Local Oscillator Phase Error φ (Constant Phase Mismatch, Δf = 0)
            </h3>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              Notice that even when <span className="font-mono">μ &gt; 1</span> causes envelope inversion, coherent detection recovers the signed message linearly without folding distortion!
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs font-mono text-[var(--text-secondary)]">
              <span>φ =</span>
              <input
                type="number"
                data-testid="am-coh-phi-input"
                min={-180}
                max={180}
                step={1}
                value={coherentPhaseErrorDeg}
                onChange={(e) => handlePhiInput(e.target.value)}
                className="w-20 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-mono tabular-nums text-xs"
              />
              <span>°</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 text-xs overflow-x-auto space-y-1">
            <MathFormula tex="v_{\text{LPF}}(t)=\frac{A_c}{2}[1+\mu m(t)]\cos\varphi,\quad v_{\text{rec}}(t)=\frac{A_c\mu}{2}m(t)\cos\varphi" />
          </div>
          <div className="lg:col-span-7 space-y-2 rounded bg-[var(--bg-surface-muted)]/60 border border-[var(--border-hairline)] px-3 py-2.5">
            <input
              type="range"
              data-testid="am-coh-phi-slider"
              min={-180}
              max={180}
              step={1}
              value={coherentPhaseErrorDeg}
              onChange={(e) => onCoherentPhaseErrorChange(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="flex flex-wrap gap-1.5">
              {PHI_PRESETS.map((deg) => {
                const active = coherentPhaseErrorDeg === deg;
                return (
                  <button
                    key={deg}
                    type="button"
                    data-testid={`am-coh-phi-preset-${deg}`}
                    onClick={() => onCoherentPhaseErrorChange(deg)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    {deg}°
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Coherent Phase Error Quantitative Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Phase Error φ</div>
            <div className="font-semibold text-[var(--text-primary)]">{coherentPhaseErrorDeg}°</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">cos(φ) / |cos(φ)|</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {cohM.cosPhi.toFixed(3)} / {cohM.absCosPhi.toFixed(3)}
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Amplitude Loss</div>
            <div className="font-semibold text-[var(--text-primary)]">{cohM.amplitudeLossPct.toFixed(1)}%</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Amp (Meas / Theory)</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {cohM.measuredRecoveredAmpV.toFixed(3)} / {cohM.theoreticalRecoveredAmpV.toFixed(3)} V
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Correlation ρ</div>
            <div
              className={`font-semibold ${
                cohM.isQuadratureNull
                  ? 'text-amber-600 dark:text-amber-400'
                  : cohM.isPhaseInverted
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {cohM.correlation.toFixed(3)} {cohM.isQuadratureNull ? '(Null)' : cohM.isPhaseInverted ? '(Inv.)' : ''}
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] px-2.5 py-1.5 border border-[var(--border-hairline)]">
            <div className="text-[10px] font-sans text-[var(--text-muted)]">Output SNR</div>
            <div className="font-semibold text-[var(--text-primary)]">
              {noiseRmsV > 1e-6 ? `${cohM.outputSnrDb.toFixed(1)} dB` : '∞ (Noise=0)'}
            </div>
          </div>
        </div>

        {/* All 7 Coherent Signals Simultaneously + Phase Error Curve */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="RF Received Carrier r(t) vs Local Oscillator lo(t) = cos(ωct + φ)"
            timeAxisSec={labData.timeAxisSec.slice(0, rfSlice)}
            traces={[
              { label: 'Received AM r(t)', role: 'modulated', samples: labData.rxSignalForLab.slice(0, rfSlice) },
              { label: `LO cos(ωct + ${coherentPhaseErrorDeg}°)`, role: 'carrier', samples: labData.loWaveform.slice(0, rfSlice), dashed: true },
            ]}
            height={200}
          />
          <TimePlot
            title="Coherent Post-LPF Before vs After DC Removal"
            timeAxisSec={labData.timeAxisSec.slice(0, envSlice)}
            traces={[
              { label: 'Pre-DC v_LPF(t)', role: 'carrier', samples: labData.coherentPreDcPhi.slice(0, envSlice), dashed: true },
              { label: 'Post-DC v_rec(t; φ)', role: 'recovered', samples: labData.coherentPostDcPhi.slice(0, envSlice) },
            ]}
            height={200}
          />
          <TimePlot
            title="Original m(t), Sync (φ=0°) Output & Phase-Error Output (φ)"
            timeAxisSec={labData.timeAxisSec.slice(0, envSlice)}
            traces={[
              { label: 'Original m_n(t)', role: 'theory', samples: labData.messageNormalized.slice(0, envSlice), dashed: true },
              { label: 'Sync Coherent (φ=0°, norm)', role: 'message', samples: labData.coherentPostDcSync.slice(0, envSlice) },
              { label: `Phase-Error Coherent (φ=${coherentPhaseErrorDeg}°)`, role: 'recovered', samples: labData.coherentPostDcPhi.slice(0, envSlice) },
            ]}
            height={205}
          />
          <TheoryCurvePlot
            title="Coherent Phase-Error Gain cos(φ) & Relative Amplitude |cos(φ)|"
            xLabel="Phase error φ (deg)"
            yLabel="Gain factor"
            xUnit="°"
            yUnit=""
            series={[
              { label: 'Signed cos(φ)', role: 'recovered', x: phaseSweep.phiDegAxis, y: phaseSweep.signedCosPhi },
              { label: 'Relative |cos(φ)|', role: 'modulated', x: phaseSweep.phiDegAxis, y: phaseSweep.absCosPhi, dashed: true },
            ]}
            xRange={[-180, 180]}
            yRange={[-1.15, 1.15]}
            kneeAnnotation={{
              x: coherentPhaseErrorDeg,
              y: cohM.cosPhi,
              label: `φ=${coherentPhaseErrorDeg}° (${cohM.cosPhi.toFixed(2)})`,
            }}
            height={205}
          />
        </div>
      </div>
    </section>
  );
}

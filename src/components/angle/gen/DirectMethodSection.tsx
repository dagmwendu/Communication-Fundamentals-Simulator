import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { AmSourceKind } from '../../../engine/amplitudeModulation';
import type { AngleMode } from '../../../engine/angleModulation';
import type {
  DirectPmResult,
  DirectVcoResult,
  NarrowbandAngleResult,
  PllDirectFmResult,
} from '../../../engine/fmGenLab';
import { MathFormula } from '../../MathBlock';
import { SpectrumPlot, TimePlot } from '../../plots';

export type DirectSubMethod = 'vco' | 'pm' | 'pll' | 'narrowband';

export interface DirectMethodSectionProps {
  activeSubMethod: DirectSubMethod;
  onSelectSubMethod: (m: DirectSubMethod) => void;
  sourceKind: AmSourceKind;
  messageFreqHz: number;
  messageAmpV: number;
  carrierAmpV: number;
  // VCO params
  vcoFcHz: number;
  onVcoFcChange: (v: number) => void;
  vcoKfHzPerV: number;
  onVcoKfChange: (v: number) => void;
  vcoTuneOffsetV: number;
  onVcoTuneOffsetChange: (v: number) => void;
  vcoMaxDevLimitHz: number;
  onVcoMaxDevLimitChange: (v: number) => void;
  vcoPaGain: number;
  onVcoPaGainChange: (v: number) => void;
  // PM params
  pmKpRadPerV: number;
  onPmKpChange: (v: number) => void;
  // PLL params
  pllFRefHz: number;
  onPllFRefChange: (v: number) => void;
  pllDivN: number;
  onPllDivNChange: (v: number) => void;
  pllFreeOffsetHz: number;
  onPllFreeOffsetChange: (v: number) => void;
  pllDisturbanceHz: number;
  onPllDisturbanceChange: (v: number) => void;
  pllLoopBwHz: number;
  onPllLoopBwChange: (v: number) => void;
  pllDamping: number;
  onPllDampingChange: (v: number) => void;
  pllGainScale: number;
  onPllGainScaleChange: (v: number) => void;
  // Narrowband params
  nbAngleMode: AngleMode;
  onNbAngleModeChange: (m: AngleMode) => void;
  nbCarrierHz: number;
  onNbCarrierChange: (v: number) => void;
  nbBeta: number;
  onNbBetaChange: (v: number) => void;
  // Results computed by parent
  vcoRes: DirectVcoResult;
  pmRes: DirectPmResult;
  pllRes: PllDirectFmResult;
  nbRes: NarrowbandAngleResult;
}

const DIRECT_TABS: Array<{ id: DirectSubMethod; label: string; shortNote: string }> = [
  { id: 'vco', label: 'Wideband VCO', shortNote: 'Direct frequency modulation via VCO tuning input' },
  { id: 'pm', label: 'Direct PM', shortNote: 'Variable phase shifter driven directly by m(t)' },
  { id: 'pll', label: 'PLL around VCO', shortNote: 'Closed feedback loop around VCO stabilizing carrier fc' },
  { id: 'narrowband', label: 'Narrowband (β ≪ 1)', shortNote: 'Quadrature synthesis foundation for Armstrong TX' },
];

export function DirectMethodSection(props: DirectMethodSectionProps) {
  const {
    activeSubMethod,
    onSelectSubMethod,
    messageFreqHz,
    vcoFcHz,
    onVcoFcChange,
    vcoKfHzPerV,
    onVcoKfChange,
    vcoTuneOffsetV,
    onVcoTuneOffsetChange,
    vcoMaxDevLimitHz,
    onVcoMaxDevLimitChange,
    vcoPaGain,
    onVcoPaGainChange,
    pmKpRadPerV,
    onPmKpChange,
    pllFRefHz,
    onPllFRefChange,
    pllDivN,
    onPllDivNChange,
    pllFreeOffsetHz,
    onPllFreeOffsetChange,
    pllDisturbanceHz,
    onPllDisturbanceChange,
    pllLoopBwHz,
    onPllLoopBwChange,
    pllDamping,
    onPllDampingChange,
    pllGainScale,
    onPllGainScaleChange,
    nbAngleMode,
    onNbAngleModeChange,
    nbCarrierHz,
    onNbCarrierChange,
    nbBeta,
    onNbBetaChange,
    vcoRes,
    pmRes,
    pllRes,
    nbRes,
  } = props;

  const [selectedVcoBlock, setSelectedVcoBlock] = useState<'cond' | 'vco' | 'pa'>('vco');
  const [selectedPllBlock, setSelectedPllBlock] = useState<'ref' | 'pd' | 'lpf' | 'sum' | 'vco' | 'div'>('lpf');
  const [selectedNbBlock, setSelectedNbBlock] = useState<'phase' | 'quad' | 'sum'>('sum');

  const rfCountVco = Math.min(vcoRes.timeAxisSec.length, Math.round(vcoRes.sampleRateHz * 0.008));
  const fullCountVco = Math.min(vcoRes.timeAxisSec.length, Math.round(vcoRes.sampleRateHz * 0.028));

  const rfCountPm = Math.min(pmRes.timeAxisSec.length, Math.round(pmRes.sampleRateHz * 0.008));
  const fullCountPm = Math.min(pmRes.timeAxisSec.length, Math.round(pmRes.sampleRateHz * 0.025));

  const fullCountPll = pllRes.timeAxisSec.length;
  const rfCountNb = Math.min(nbRes.timeAxisSec.length, Math.round(nbRes.sampleRateHz * 0.008));
  const fullCountNb = Math.min(nbRes.timeAxisSec.length, Math.round(nbRes.sampleRateHz * 0.026));

  const lockStatusMeta = (() => {
    switch (pllRes.lockState) {
      case 'locked':
        return {
          label: 'Locked',
          cls: 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30',
          icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
        };
      case 'disturbance':
        return {
          label: 'Responding to disturbance',
          cls: 'text-amber-700 dark:text-amber-400 border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30',
          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
        };
      case 'acquiring':
        return {
          label: 'Acquiring lock',
          cls: 'text-sky-700 dark:text-sky-400 border-sky-500/40 bg-sky-50/70 dark:bg-sky-950/30',
          icon: <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
        };
      default:
        return {
          label: 'Unlocked',
          cls: 'text-rose-700 dark:text-rose-400 border-rose-500/40 bg-rose-50/70 dark:bg-rose-950/30',
          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />,
        };
    }
  })();

  return (
    <section
      id="fmgen-method-a"
      aria-labelledby="fmgen-method-a-heading"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      {/* Header & Sub-Method Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[var(--accent-primary)]">
            Method A · Direct Generation Architectures
          </div>
          <h2 id="fmgen-method-a-heading" className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">
            Direct FM, Direct PM, PLL-Stabilized VCO &amp; Narrowband Angle
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {DIRECT_TABS.find((t) => t.id === activeSubMethod)?.shortNote}
          </p>
        </div>

        <div className="flex flex-wrap xl:flex-nowrap shrink-0 gap-1 p-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          {DIRECT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectSubMethod(tab.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                activeSubMethod === tab.id
                  ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 1. DIRECT WIDEBAND VCO                                                */}
      {/* ===================================================================== */}
      {activeSubMethod === 'vco' && (
        <div className="space-y-4">
          {/* Interactive Block Diagram */}
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Direct Wideband VCO Signal Path (Click any block)
              </span>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <MathFormula tex="f_i(t) = f_c + k_f\,m(t),\;\Delta f = k_f A_m" />
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-xs font-medium ${
                    vcoRes.isClipped
                      ? 'text-amber-700 dark:text-amber-400 border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30'
                      : 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30'
                  }`}
                >
                  {vcoRes.isClipped ? (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>VCO Clipped ({vcoRes.clippedSamplesPct.toFixed(1)}% saturated)</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Linear VCO Tuning</span>
                    </>
                  )}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="px-2.5 py-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono">
                <div className="text-[10px] text-[var(--text-muted)]">Input</div>
                <div className="font-semibold">m(t) @ {messageFreqHz} Hz</div>
              </div>
              <span className="text-[var(--text-muted)] font-mono">→</span>
              <button
                type="button"
                onClick={() => setSelectedVcoBlock('cond')}
                className={`px-3 py-2 rounded border text-left transition-colors ${
                  selectedVcoBlock === 'cond'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className={`text-[10px] font-mono ${selectedVcoBlock === 'cond' ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                  Conditioning / Offset
                </div>
                <div className="font-mono font-semibold">kf={vcoKfHzPerV} Hz/V, +{vcoTuneOffsetV.toFixed(2)}V</div>
              </button>
              <span className="text-[var(--text-muted)] font-mono">→</span>
              <button
                type="button"
                onClick={() => setSelectedVcoBlock('vco')}
                className={`px-3 py-2 rounded border text-left transition-colors ${
                  selectedVcoBlock === 'vco'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className={`text-[10px] font-mono ${selectedVcoBlock === 'vco' ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                  Wideband VCO
                </div>
                <div className="font-mono font-semibold">fc={vcoFcHz} Hz (±{vcoMaxDevLimitHz} rail)</div>
              </button>
              <span className="text-[var(--text-muted)] font-mono">→</span>
              <button
                type="button"
                onClick={() => setSelectedVcoBlock('pa')}
                className={`px-3 py-2 rounded border text-left transition-colors ${
                  selectedVcoBlock === 'pa'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className={`text-[10px] font-mono ${selectedVcoBlock === 'pa' ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                  RF Power Amp
                </div>
                <div className="font-mono font-semibold">Gain {vcoPaGain.toFixed(1)}× → {vcoRes.paPowerW.toFixed(2)} W</div>
              </button>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              {selectedVcoBlock === 'cond'
                ? `Conditioning adds DC tuning bias (${vcoTuneOffsetV.toFixed(2)} V) and scales deviation sensitivity kf = ${vcoKfHzPerV} Hz/V before the VCO varactor.`
                : selectedVcoBlock === 'vco'
                ? `VCO integrates instantaneous frequency fi(t) = fc + kf·v_tune(t). Ideal Δf = ${vcoRes.idealDeltaFHz.toFixed(0)} Hz; actual Δf = ${vcoRes.actualDeltaFHz.toFixed(0)} Hz (β = ${vcoRes.beta.toFixed(2)}).`
                : `Power Amplifier raises RF amplitude (${vcoPaGain.toFixed(1)}×) without shifting fc (${vcoFcHz} Hz), Δf (${vcoRes.actualDeltaFHz.toFixed(0)} Hz), or β (${vcoRes.beta.toFixed(2)}).`}
            </p>
          </div>

          {/* Controls + Plots */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
              <div className="text-xs font-semibold text-[var(--text-primary)] pb-1.5 border-b border-[var(--border-hairline)]">
                Direct VCO Controls
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Carrier fc</span>
                  <span className="font-mono tabular-nums font-medium">{vcoFcHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={2000}
                  max={8000}
                  step={100}
                  value={vcoFcHz}
                  onChange={(e) => onVcoFcChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">VCO sensitivity kf</span>
                  <span className="font-mono tabular-nums font-medium">{vcoKfHzPerV} Hz/V</span>
                </div>
                <input
                  type="range"
                  min={100}
                  max={1400}
                  step={25}
                  value={vcoKfHzPerV}
                  onChange={(e) => onVcoKfChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">VCO tuning limit (±rail)</span>
                  <span className="font-mono tabular-nums font-medium">±{vcoMaxDevLimitHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={300}
                  max={1800}
                  step={50}
                  value={vcoMaxDevLimitHz}
                  onChange={(e) => onVcoMaxDevLimitChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Tuning DC offset</span>
                  <span className="font-mono tabular-nums font-medium">
                    {vcoTuneOffsetV >= 0 ? '+' : ''}
                    {vcoTuneOffsetV.toFixed(2)} V
                  </span>
                </div>
                <input
                  type="range"
                  min={-0.6}
                  max={0.6}
                  step={0.05}
                  value={vcoTuneOffsetV}
                  onChange={(e) => onVcoTuneOffsetChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">PA amplitude gain</span>
                  <span className="font-mono tabular-nums font-medium">{vcoPaGain.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={2.4}
                  step={0.1}
                  value={vcoPaGain}
                  onChange={(e) => onVcoPaGainChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)] font-sans">Δf (ideal / actual)</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {vcoRes.idealDeltaFHz.toFixed(0)} / {vcoRes.actualDeltaFHz.toFixed(0)} Hz
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-muted)] font-sans">β &amp; Carson BW</div>
                  <div className="font-semibold text-[var(--text-primary)]">
                    {vcoRes.beta.toFixed(2)} · {vcoRes.carsonBwHz.toFixed(0)} Hz
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <TimePlot
                title="Baseband m(t) & Tuning Voltage"
                timeAxisSec={vcoRes.timeAxisSec.slice(0, fullCountVco)}
                traces={[
                  { label: 'v_tune(t)', role: 'carrier', samples: vcoRes.tuningVoltageSamples.slice(0, fullCountVco) },
                  { label: 'm(t)', role: 'message', samples: vcoRes.messageSamples.slice(0, fullCountVco), dashed: true },
                ]}
                height={215}
              />
              <TimePlot
                title="Instantaneous Freq fi(t)"
                timeAxisSec={vcoRes.timeAxisSec.slice(0, fullCountVco)}
                traces={[
                  { label: 'Actual fi(t)', role: 'modulated', samples: vcoRes.actualInstFreqHz.slice(0, fullCountVco) },
                  { label: 'Ideal unclamped', role: 'theory', samples: vcoRes.idealInstFreqHz.slice(0, fullCountVco), dashed: true },
                ]}
                yUnitLabel="Hz"
                yLabelOverride="Freq (Hz)"
                height={215}
              />
              <TimePlot
                title="VCO vs PA RF Output"
                timeAxisSec={vcoRes.timeAxisSec.slice(0, rfCountVco)}
                traces={[
                  { label: `PA Out (${vcoPaGain.toFixed(1)}×)`, role: 'modulated', samples: vcoRes.paRfSamples.slice(0, rfCountVco) },
                  { label: 'VCO Out', role: 'carrier', samples: vcoRes.vcoRfSamples.slice(0, rfCountVco), dashed: true },
                ]}
                height={215}
              />
              <SpectrumPlot
                title="Direct VCO RF Spectrum"
                freqHz={vcoRes.vcoSpectrumFreqHz}
                traces={[
                  { label: '|S_PA(f)|', role: 'modulated', magValues: vcoRes.paSpectrumMagV },
                  { label: '|S_VCO(f)|', role: 'carrier', magValues: vcoRes.vcoSpectrumMagV, dashed: true },
                ]}
                minFreqHz={Math.max(0, vcoFcHz - Math.max(1800, vcoRes.carsonBwHz * 0.85))}
                maxFreqHz={vcoFcHz + Math.max(1800, vcoRes.carsonBwHz * 0.85)}
                bandwidthBracketHz={[
                  Math.max(0, vcoFcHz - vcoRes.carsonBwHz / 2),
                  vcoFcHz + vcoRes.carsonBwHz / 2,
                ]}
                height={215}
              />
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. DIRECT PM USING A VARIABLE PHASE SHIFTER                           */}
      {/* ===================================================================== */}
      {activeSubMethod === 'pm' && (
        <div className="space-y-4">
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Direct PM Topology: Variable Phase Shifter Driven by m(t)
              </span>
              <MathFormula tex="s_{\text{PM}}(t)=A_c\cos[2\pi f_c t + k_p m(t)],\quad f_i(t)=f_c+\frac{k_p}{2\pi}\frac{dm}{dt}" />
            </div>

            {/* Conceptual SVG Variable Phase Shifter Diagram */}
            <svg
              viewBox="0 0 760 112"
              className="w-full h-auto max-h-28 text-[var(--text-primary)]"
              role="img"
              aria-label="Direct PM variable phase shifter block diagram"
            >
              <rect x="12" y="14" width="135" height="38" rx="6" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
              <text x="80" y="30" textAnchor="middle" fontSize="10" fill="var(--text-muted)">Baseband Message</text>
              <text x="80" y="44" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-primary)">m(t) @ {messageFreqHz} Hz</text>

              <line x1="147" y1="33" x2="188" y2="33" stroke="currentColor" strokeWidth="1.5" />
              <polygon points="188,29 196,33 188,37" fill="currentColor" />

              <rect x="196" y="14" width="145" height="38" rx="6" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
              <text x="268" y="30" textAnchor="middle" fontSize="10" fill="var(--text-muted)">Phase Sensitivity</text>
              <text x="268" y="44" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--accent-primary)">kp = {pmKpRadPerV.toFixed(2)} rad/V</text>

              <path d="M 341 33 L 408 33 L 408 42" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <polygon points="404,42 408,50 412,42" fill="currentColor" />
              <text x="378" y="26" fontSize="10" fill="var(--text-muted)">φ(t)=kp m(t)</text>

              <rect x="12" y="64" width="175" height="38" rx="6" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
              <text x="99" y="80" textAnchor="middle" fontSize="10" fill="var(--text-muted)">Fixed RF Carrier Osc</text>
              <text x="99" y="94" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-primary)">Ac cos(2π·{vcoFcHz}·t)</text>

              <line x1="187" y1="83" x2="322" y2="83" stroke="currentColor" strokeWidth="1.5" />
              <polygon points="322,79 330,83 322,87" fill="currentColor" />

              <rect x="330" y="52" width="190" height="50" rx="6" fill="var(--bg-surface)" stroke="var(--accent-primary)" strokeWidth="1.5" />
              <text x="425" y="72" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--text-primary)">Variable Phase Shifter</text>
              <text x="425" y="89" textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                Δφ = ±{pmRes.peakPhaseDevRad.toFixed(2)} rad (±{pmRes.peakPhaseDevDeg.toFixed(0)}°)
              </text>

              <line x1="520" y1="77" x2="575" y2="77" stroke="currentColor" strokeWidth="1.5" />
              <polygon points="575,73 583,77 575,81" fill="currentColor" />

              <rect x="583" y="54" width="164" height="46" rx="6" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
              <text x="665" y="72" textAnchor="middle" fontSize="10" fill="var(--text-muted)">Direct PM Output</text>
              <text x="665" y="88" textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--text-primary)">
                Δf_eq ≈ {pmRes.equivalentDeltaFHz.toFixed(0)} Hz
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
              <div className="text-xs font-semibold text-[var(--text-primary)] pb-1.5 border-b border-[var(--border-hairline)]">
                Direct PM Controls
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Carrier fc</span>
                  <span className="font-mono tabular-nums font-medium">{vcoFcHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={2000}
                  max={8000}
                  step={100}
                  value={vcoFcHz}
                  onChange={(e) => onVcoFcChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Phase sensitivity kp</span>
                  <span className="font-mono tabular-nums font-medium">{pmKpRadPerV.toFixed(2)} rad/V</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={5.0}
                  step={0.1}
                  value={pmKpRadPerV}
                  onChange={(e) => onPmKpChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5 text-xs">
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-[var(--text-secondary)] font-sans">Peak Phase Δφ:</span>
                  <span className="font-semibold">
                    {pmRes.peakPhaseDevRad.toFixed(2)} rad ({pmRes.peakPhaseDevDeg.toFixed(1)}°)
                  </span>
                </div>
                <div className="flex justify-between font-mono tabular-nums">
                  <span className="text-[var(--text-secondary)] font-sans">Eq. Freq Dev Δf:</span>
                  <span className="font-semibold">{pmRes.equivalentDeltaFHz.toFixed(0)} Hz</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] pt-1">
                  Notice how PM instantaneous frequency follows dm/dt (90° ahead of m(t) for sinusoids), whereas FM frequency tracks m(t) directly.
                </p>
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <TimePlot
                title="Phase Shift φ(t) vs m(t)"
                timeAxisSec={pmRes.timeAxisSec.slice(0, fullCountPm)}
                traces={[
                  { label: 'φ(t) (rad)', role: 'carrier', samples: pmRes.phaseDeviationRad.slice(0, fullCountPm) },
                  { label: 'm(t) (V)', role: 'message', samples: pmRes.messageSamples.slice(0, fullCountPm), dashed: true },
                ]}
                yUnitLabel="rad/V"
                height={215}
              />
              <TimePlot
                title="Inst Freq: PM vs FM Ref"
                timeAxisSec={pmRes.timeAxisSec.slice(0, fullCountPm)}
                traces={[
                  { label: 'PM fi(t) ∝ dm/dt', role: 'modulated', samples: pmRes.pmInstFreqHz.slice(0, fullCountPm) },
                  { label: 'FM fi(t) ∝ m(t)', role: 'theory', samples: pmRes.fmEqInstFreqHz.slice(0, fullCountPm), dashed: true },
                ]}
                yUnitLabel="Hz"
                yLabelOverride="Freq (Hz)"
                height={215}
              />
              <TimePlot
                title="Direct PM vs FM RF Wave"
                timeAxisSec={pmRes.timeAxisSec.slice(0, rfCountPm)}
                traces={[
                  { label: 's_PM(t)', role: 'modulated', samples: pmRes.pmRfSamples.slice(0, rfCountPm) },
                  { label: 's_FM ref(t)', role: 'theory', samples: pmRes.fmRefSamples.slice(0, rfCountPm), dashed: true },
                ]}
                height={215}
              />
              <SpectrumPlot
                title="Direct PM vs FM Spectrum"
                freqHz={pmRes.pmSpectrumFreqHz}
                traces={[
                  { label: '|S_PM(f)|', role: 'modulated', magValues: pmRes.pmSpectrumMagV },
                  { label: '|S_FM(f)|', role: 'theory', magValues: pmRes.fmRefSpectrumMagV, dashed: true },
                ]}
                minFreqHz={Math.max(0, vcoFcHz - Math.max(1800, pmRes.carsonBwHz * 0.85))}
                maxFreqHz={vcoFcHz + Math.max(1800, pmRes.carsonBwHz * 0.85)}
                height={215}
              />
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 3. STABILIZED DIRECT FM USING A PLL FEEDBACK LOOP AROUND THE VCO      */}
      {/* ===================================================================== */}
      {activeSubMethod === 'pll' && (
        <div className="space-y-4">
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Closed-Loop Behavioral PLL Feedback Around VCO (Click any loop block)
                </span>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Control-loop behavioral model: crystal reference stabilizes fc = N·f_ref = {pllRes.targetCenterHz} Hz while m(t) enters after the loop filter.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-medium ${lockStatusMeta.cls}`}
                >
                  {lockStatusMeta.icon}
                  <span>{lockStatusMeta.label}</span>
                </span>
                {pllRes.isModulationCancelled && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded border border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 text-xs font-medium">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Loop BW cancels m(t) (−{pllRes.modAttenDb.toFixed(1)} dB)</span>
                  </span>
                )}
              </div>
            </div>

            {/* Interactive SVG Closed Feedback Loop Topology AROUND the VCO */}
            <div className="overflow-x-auto">
              <div className="min-w-[680px]">
                <svg
                  viewBox="0 0 820 205"
                  className="w-full h-auto max-h-56 text-[var(--text-primary)]"
                  role="img"
                  aria-label="PLL feedback loop around VCO schematic"
                >
                  {/* Top Forward Row: Crystal -> PD(+) -> Loop Filter -> Σ(+) -> VCO -> Split -> PA */}
                  {/* Crystal Ref */}
                  <g onClick={() => setSelectedPllBlock('ref')} className="cursor-pointer">
                    <rect
                      x="12"
                      y="22"
                      width="102"
                      height="44"
                      rx="6"
                      fill={selectedPllBlock === 'ref' ? 'var(--accent-primary)' : 'var(--bg-surface)'}
                      stroke={selectedPllBlock === 'ref' ? 'var(--accent-primary)' : 'var(--border-hairline)'}
                    />
                    <text x="63" y="39" textAnchor="middle" fontSize="10" fill={selectedPllBlock === 'ref' ? '#fff' : 'var(--text-muted)'}>
                      Crystal Ref
                    </text>
                    <text x="63" y="55" textAnchor="middle" fontSize="11" fontWeight="700" fill={selectedPllBlock === 'ref' ? '#fff' : 'var(--text-primary)'}>
                      f_ref = {pllFRefHz} Hz
                    </text>
                  </g>

                  <line x1="114" y1="44" x2="144" y2="44" stroke="currentColor" strokeWidth="1.5" />
                  <polygon points="144,40 152,44 144,48" fill="currentColor" />
                  <text x="142" y="37" fontSize="10" fill="var(--text-muted)">+</text>

                  {/* Phase Detector */}
                  <g onClick={() => setSelectedPllBlock('pd')} className="cursor-pointer">
                    <rect
                      x="152"
                      y="22"
                      width="112"
                      height="44"
                      rx="6"
                      fill={selectedPllBlock === 'pd' ? 'var(--accent-primary)' : 'var(--bg-surface)'}
                      stroke={selectedPllBlock === 'pd' ? 'var(--accent-primary)' : 'var(--border-hairline)'}
                    />
                    <text x="208" y="39" textAnchor="middle" fontSize="10" fill={selectedPllBlock === 'pd' ? '#fff' : 'var(--text-muted)'}>
                      Phase Detector
                    </text>
                    <text x="208" y="55" textAnchor="middle" fontSize="11" fontWeight="700" fill={selectedPllBlock === 'pd' ? '#fff' : 'var(--text-primary)'}>
                      Δθ Error
                    </text>
                  </g>

                  <line x1="264" y1="44" x2="294" y2="44" stroke="currentColor" strokeWidth="1.5" />
                  <polygon points="294,40 302,44 294,48" fill="currentColor" />

                  {/* Loop Filter */}
                  <g onClick={() => setSelectedPllBlock('lpf')} className="cursor-pointer">
                    <rect
                      x="302"
                      y="22"
                      width="114"
                      height="44"
                      rx="6"
                      fill={selectedPllBlock === 'lpf' ? 'var(--accent-primary)' : 'var(--bg-surface)'}
                      stroke={selectedPllBlock === 'lpf' ? 'var(--accent-primary)' : 'var(--border-hairline)'}
                    />
                    <text x="359" y="39" textAnchor="middle" fontSize="10" fill={selectedPllBlock === 'lpf' ? '#fff' : 'var(--text-muted)'}>
                      Loop Filter (PI)
                    </text>
                    <text x="359" y="55" textAnchor="middle" fontSize="11" fontWeight="700" fill={selectedPllBlock === 'lpf' ? '#fff' : 'var(--text-primary)'}>
                      BW = {pllLoopBwHz} Hz
                    </text>
                  </g>

                  <line x1="416" y1="44" x2="452" y2="44" stroke="currentColor" strokeWidth="1.5" />
                  <polygon points="452,40 460,44 452,48" fill="currentColor" />
                  <text x="433" y="36" textAnchor="middle" fontSize="9.5" fill="var(--text-muted)">v_corr</text>

                  {/* Summing Node Σ AFTER Loop Filter */}
                  <g onClick={() => setSelectedPllBlock('sum')} className="cursor-pointer">
                    <circle
                      cx="478"
                      cy="44"
                      r="18"
                      fill={selectedPllBlock === 'sum' ? 'var(--accent-primary)' : 'var(--bg-surface)'}
                      stroke={selectedPllBlock === 'sum' ? 'var(--accent-primary)' : 'var(--accent-primary)'}
                      strokeWidth="1.8"
                    />
                    <text x="478" y="48" textAnchor="middle" fontSize="14" fontWeight="700" fill={selectedPllBlock === 'sum' ? '#fff' : 'var(--text-primary)'}>
                      Σ
                    </text>
                  </g>

                  {/* Message Injection into Σ from top */}
                  <rect x="428" y="84" width="100" height="28" rx="4" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
                  <text x="478" y="102" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="var(--accent-primary)">
                    Message m(t)
                  </text>
                  <line x1="478" y1="84" x2="478" y2="68" stroke="var(--accent-primary)" strokeWidth="1.6" />
                  <polygon points="474,70 478,62 482,70" fill="var(--accent-primary)" />

                  <line x1="496" y1="44" x2="534" y2="44" stroke="currentColor" strokeWidth="1.5" />
                  <polygon points="534,40 542,44 534,48" fill="currentColor" />
                  <text x="516" y="36" textAnchor="middle" fontSize="9.5" fill="var(--text-muted)">v_tune</text>

                  {/* VCO */}
                  <g onClick={() => setSelectedPllBlock('vco')} className="cursor-pointer">
                    <rect
                      x="542"
                      y="22"
                      width="124"
                      height="44"
                      rx="6"
                      fill={selectedPllBlock === 'vco' ? 'var(--accent-primary)' : 'var(--bg-surface)'}
                      stroke={selectedPllBlock === 'vco' ? 'var(--accent-primary)' : 'var(--border-hairline)'}
                    />
                    <text x="604" y="39" textAnchor="middle" fontSize="10" fill={selectedPllBlock === 'vco' ? '#fff' : 'var(--text-muted)'}>
                      Direct VCO
                    </text>
                    <text x="604" y="55" textAnchor="middle" fontSize="11" fontWeight="700" fill={selectedPllBlock === 'vco' ? '#fff' : 'var(--text-primary)'}>
                      fc→{pllRes.targetCenterHz} Hz
                    </text>
                  </g>

                  {/* Split node after VCO -> Branch 1 (PA -> FM Out) & Branch 2 (÷N Feedback) */}
                  <line x1="666" y1="44" x2="720" y2="44" stroke="currentColor" strokeWidth="1.5" />
                  <circle cx="695" cy="44" r="3.5" fill="var(--accent-primary)" />
                  <polygon points="720,40 728,44 720,48" fill="currentColor" />

                  <rect x="728" y="22" width="80" height="44" rx="6" fill="var(--bg-surface)" stroke="var(--border-hairline)" />
                  <text x="768" y="39" textAnchor="middle" fontSize="10" fill="var(--text-muted)">PA Output</text>
                  <text x="768" y="55" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--text-primary)">s_FM(t)</text>

                  {/* Branch 2 Feedback: down from split -> ÷N Divider -> left to PD (-) */}
                  <path d="M 695 44 L 695 162 L 435 162" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <polygon points="435,158 427,162 435,166" fill="currentColor" />

                  <g onClick={() => setSelectedPllBlock('div')} className="cursor-pointer">
                    <rect
                      x="307"
                      y="140"
                      width="120"
                      height="44"
                      rx="6"
                      fill={selectedPllBlock === 'div' ? 'var(--accent-primary)' : 'var(--bg-surface)'}
                      stroke={selectedPllBlock === 'div' ? 'var(--accent-primary)' : 'var(--border-hairline)'}
                    />
                    <text x="367" y="157" textAnchor="middle" fontSize="10" fill={selectedPllBlock === 'div' ? '#fff' : 'var(--text-muted)'}>
                      Feedback Divider
                    </text>
                    <text x="367" y="173" textAnchor="middle" fontSize="11" fontWeight="700" fill={selectedPllBlock === 'div' ? '#fff' : 'var(--text-primary)'}>
                      ÷{pllDivN} ({pllRes.targetCenterHz}→{pllFRefHz})
                    </text>
                  </g>

                  <path d="M 307 162 L 208 162 L 208 74" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <polygon points="204,74 208,66 212,74" fill="currentColor" />
                  <text x="218" y="80" fontSize="11" fontWeight="700" fill="var(--text-muted)">−</text>
                </svg>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span>
                {selectedPllBlock === 'ref' && `Crystal Reference runs at stable f_ref = ${pllFRefHz} Hz.`}
                {selectedPllBlock === 'pd' && `Phase Detector compares Crystal Ref (+) against ÷${pllDivN} VCO feedback (−). Tail Δθ = ${pllRes.finalPhaseErrorDeg.toFixed(1)}°.`}
                {selectedPllBlock === 'lpf' && `Loop Filter (BW = ${pllLoopBwHz} Hz, ζ = ${pllDamping.toFixed(2)}) smooths PD error into slow center-frequency correction v_corr.`}
                {selectedPllBlock === 'sum' && `Summing node Σ injects m(t) AFTER the loop filter so fast modulation passes straight to the VCO when loop BW ≪ fm (${messageFreqHz} Hz).`}
                {selectedPllBlock === 'vco' && `VCO drifts initially by ${pllFreeOffsetHz >= 0 ? '+' : ''}${pllFreeOffsetHz} Hz (+ step ${pllDisturbanceHz} Hz at ${pllRes.disturbanceTimeMs.toFixed(1)} ms); closed loop pulls final error to ${pllRes.finalFreqErrorHz.toFixed(1)} Hz.`}
                {selectedPllBlock === 'div' && `÷${pllDivN} divider scales VCO frequency down to ${pllFRefHz} Hz so the PD tracks carrier center without crystal drift.`}
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onPllLoopBwChange(25);
                    onPllGainScaleChange(1.0);
                    onPllFreeOffsetChange(240);
                    onPllDisturbanceChange(140);
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                >
                  Preset: Stable Drift Rejection
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPllLoopBwChange(Math.max(200, Math.round(messageFreqHz * 1.6)));
                    onPllGainScaleChange(1.0);
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
                >
                  Experiment: Loop BW Too Wide
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-[var(--text-primary)] pb-1.5 border-b border-[var(--border-hairline)]">
                PLL Loop Controls
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Ref f_ref</span>
                    <span className="font-mono tabular-nums font-medium">{pllFRefHz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={300}
                    max={900}
                    step={50}
                    value={pllFRefHz}
                    onChange={(e) => onPllFRefChange(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Divider ÷N</span>
                    <span className="font-mono tabular-nums font-medium">÷{pllDivN}</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={14}
                    step={1}
                    value={pllDivN}
                    onChange={(e) => onPllDivNChange(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Free-running VCO offset</span>
                  <span className="font-mono tabular-nums font-medium">
                    {pllFreeOffsetHz >= 0 ? '+' : ''}
                    {pllFreeOffsetHz} Hz
                  </span>
                </div>
                <input
                  type="range"
                  min={-500}
                  max={500}
                  step={20}
                  value={pllFreeOffsetHz}
                  onChange={(e) => onPllFreeOffsetChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Step drift disturbance (45% t)</span>
                  <span className="font-mono tabular-nums font-medium">
                    {pllDisturbanceHz >= 0 ? '+' : ''}
                    {pllDisturbanceHz} Hz
                  </span>
                </div>
                <input
                  type="range"
                  min={-400}
                  max={400}
                  step={20}
                  value={pllDisturbanceHz}
                  onChange={(e) => onPllDisturbanceChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Loop filter BW</span>
                  <span className="font-mono tabular-nums font-medium">{pllLoopBwHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={280}
                  step={4}
                  value={pllLoopBwHz}
                  onChange={(e) => onPllLoopBwChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Damping ζ</span>
                    <span className="font-mono tabular-nums font-medium">{pllDamping.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.35}
                    max={1.6}
                    step={0.05}
                    value={pllDamping}
                    onChange={(e) => onPllDampingChange(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-[var(--text-secondary)]">Loop gain</span>
                    <span className="font-mono tabular-nums font-medium">{pllGainScale.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.0}
                    step={0.1}
                    value={pllGainScale}
                    onChange={(e) => onPllGainScaleChange(Number(e.target.value))}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              </div>

              <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)] font-sans">Tail Freq Error</div>
                  <div className="font-semibold">{pllRes.finalFreqErrorHz.toFixed(1)} Hz</div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-muted)] font-sans">Mod Cancellation</div>
                  <div className="font-semibold">{pllRes.modCancellationPct.toFixed(1)}%</div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <TimePlot
                title="Crystal Ref vs ÷N VCO Feedback"
                timeAxisSec={pllRes.timeAxisSec.slice(0, Math.min(fullCountPll, Math.round(pllRes.sampleRateHz * 0.015)))}
                traces={[
                  { label: `÷${pllDivN} VCO`, role: 'carrier', samples: pllRes.dividedVcoSamples.slice(0, Math.min(fullCountPll, Math.round(pllRes.sampleRateHz * 0.015))) },
                  { label: `Ref ${pllFRefHz}Hz`, role: 'theory', samples: pllRes.refCrystalSamples.slice(0, Math.min(fullCountPll, Math.round(pllRes.sampleRateHz * 0.015))), dashed: true },
                ]}
                height={210}
              />
              <TimePlot
                title="Phase Error & PD Output"
                timeAxisSec={pllRes.timeAxisSec}
                traces={[
                  { label: 'Phase Err Δθ (rad)', role: 'noise', samples: pllRes.phaseErrorRad },
                  { label: 'PD Out', role: 'carrier', samples: pllRes.pdOutputSamples, dashed: true },
                ]}
                yUnitLabel="rad/V"
                height={210}
              />
              <TimePlot
                title="Loop Correction, m(t) & Σ Tune"
                timeAxisSec={pllRes.timeAxisSec}
                traces={[
                  { label: 'Σ v_tune (Hz)', role: 'modulated', samples: pllRes.combinedTuneHz },
                  { label: 'Loop v_corr (Hz)', role: 'noise', samples: pllRes.loopCorrectionHz },
                  { label: 'Message kf·m(t)', role: 'message', samples: pllRes.messageTuneHz, dashed: true },
                ]}
                yUnitLabel="Hz"
                yLabelOverride="Freq Tune (Hz)"
                height={210}
              />
              <TimePlot
                title="Stabilized VCO Freq f_VCO(t)"
                timeAxisSec={pllRes.timeAxisSec}
                traces={[
                  { label: 'VCO f_inst(t)', role: 'recovered', samples: pllRes.vcoInstFreqHz },
                ]}
                yUnitLabel="Hz"
                yLabelOverride="Freq (Hz)"
                height={210}
              />
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. NARROWBAND ANGLE MODULATOR (β1 ≪ 1 QUADRATURE)                     */}
      {/* ===================================================================== */}
      {activeSubMethod === 'narrowband' && (
        <div className="space-y-4">
          <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Narrowband Angle Modulator (Foundation for Indirect FM)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <MathFormula tex="s_{\text{NB}}(t)\approx A_c\cos\omega_c t - A_c\sin\omega_c t\cdot\phi(t)" />
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-xs font-medium ${
                    nbRes.isSmallAngleValid
                      ? 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'text-amber-700 dark:text-amber-400 border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30'
                  }`}
                >
                  {nbRes.isSmallAngleValid ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Small-Angle Valid (β1={nbRes.beta1.toFixed(2)}, ripple {nbRes.envelopeRipplePct.toFixed(1)}%)</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Small-Angle Broken (β1={nbRes.beta1.toFixed(2)} &gt; 0.35, AM swell {nbRes.envelopeRipplePct.toFixed(1)}%)</span>
                    </>
                  )}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSelectedNbBlock('phase')}
                className={`px-3 py-2 rounded border text-left transition-colors ${
                  selectedNbBlock === 'phase'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className={`text-[10px] font-mono ${selectedNbBlock === 'phase' ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                  {nbAngleMode === 'fm' ? 'Integrator ∫m dt' : 'PM Direct Bypass'}
                </div>
                <div className="font-mono font-semibold">φ(t) peak = {nbRes.beta1.toFixed(2)} rad</div>
              </button>
              <span className="text-[var(--text-muted)] font-mono">→</span>
              <button
                type="button"
                onClick={() => setSelectedNbBlock('quad')}
                className={`px-3 py-2 rounded border text-left transition-colors ${
                  selectedNbBlock === 'quad'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className={`text-[10px] font-mono ${selectedNbBlock === 'quad' ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                  90° Quad Multiplier
                </div>
                <div className="font-mono font-semibold">φ(t) × Ac sin(ωc t)</div>
              </button>
              <span className="text-[var(--text-muted)] font-mono">→</span>
              <button
                type="button"
                onClick={() => setSelectedNbBlock('sum')}
                className={`px-3 py-2 rounded border text-left transition-colors ${
                  selectedNbBlock === 'sum'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className={`text-[10px] font-mono ${selectedNbBlock === 'sum' ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
                  Combiner (cos − Quad)
                </div>
                <div className="font-mono font-semibold">s_NB @ {nbCarrierHz} Hz</div>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
              <div className="text-xs font-semibold text-[var(--text-primary)] pb-1.5 border-b border-[var(--border-hairline)]">
                Narrowband Controls
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(['fm', 'pm'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onNbAngleModeChange(m)}
                    className={`px-2 py-1.5 text-xs font-medium rounded border transition-colors ${
                      nbAngleMode === m
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                    }`}
                  >
                    {m === 'fm' ? 'FM (Integrator)' : 'PM (Bypass)'}
                  </button>
                ))}
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Crystal carrier f1</span>
                  <span className="font-mono tabular-nums font-medium">{nbCarrierHz} Hz</span>
                </div>
                <input
                  type="range"
                  min={1500}
                  max={5000}
                  step={100}
                  value={nbCarrierHz}
                  onChange={(e) => onNbCarrierChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-[var(--text-secondary)]">Small-angle index β1</span>
                  <span className="font-mono tabular-nums font-medium">{nbBeta.toFixed(2)} rad</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1.35}
                  step={0.05}
                  value={nbBeta}
                  onChange={(e) => onNbBetaChange(Number(e.target.value))}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <TimePlot
                title={selectedNbBlock === 'phase' ? 'Phase Angle φ(t) vs m(t)' : 'Quad Product pQ(t) vs φ(t)'}
                timeAxisSec={nbRes.timeAxisSec.slice(0, fullCountNb)}
                traces={
                  selectedNbBlock === 'phase'
                    ? [
                        { label: 'φ(t) (rad)', role: 'carrier', samples: nbRes.phiSamples.slice(0, fullCountNb) },
                        { label: 'm(t)', role: 'message', samples: nbRes.messageSamples.slice(0, fullCountNb), dashed: true },
                      ]
                    : [
                        { label: 'Quad Ac sin(ωct)φ(t)', role: 'theory', samples: nbRes.quadProductSamples.slice(0, fullCountNb) },
                      ]
                }
                height={210}
              />
              <TimePlot
                title="s_NB(t) & AM Swell Envelope"
                timeAxisSec={nbRes.timeAxisSec.slice(0, rfCountNb)}
                traces={[
                  { label: 's_NB(t) sum', role: 'modulated', samples: nbRes.nbOutputSamples.slice(0, rfCountNb) },
                  { label: 'Exact cos(ωct+φ)', role: 'theory', samples: nbRes.exactOutputSamples.slice(0, rfCountNb), dashed: true },
                ]}
                envelopeUpper={nbRes.envelopeSamples.slice(0, rfCountNb)}
                height={210}
              />
              <div className="md:col-span-2">
                <SpectrumPlot
                  title="Narrowband Angle Spectrum vs Exact Constant-Envelope FM"
                  freqHz={nbRes.nbSpectrumFreqHz}
                  traces={[
                    { label: '|S_NB(f)|', role: 'modulated', magValues: nbRes.nbSpectrumMagV },
                    { label: '|S_exact(f)|', role: 'theory', magValues: nbRes.exactSpectrumMagV, dashed: true },
                  ]}
                  minFreqHz={Math.max(0, nbCarrierHz - 1400)}
                  maxFreqHz={nbCarrierHz + 1400}
                  height={205}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

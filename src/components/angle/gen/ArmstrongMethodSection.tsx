import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Sparkles } from 'lucide-react';
import type { AngleMode } from '../../../engine/angleModulation';
import {
  solveArmstrongTargets,
  type ArmstrongArrangement,
  type ArmstrongLabResult,
  type ArmstrongTargetSolution,
  type MultiplierStageResult,
} from '../../../engine/fmGenLab';
import { MathFormula } from '../../MathBlock';
import { BarChartPlot, SpectrumPlot, TimePlot } from '../../plots';

export type ArmstrongBlockId = 'nb' | 'pre-mult' | 'mixer' | 'post-mult' | 'pa';

export interface ArmstrongMethodSectionProps {
  armstrong: ArmstrongLabResult;
  arrangement: ArmstrongArrangement;
  onArrangementChange: (arr: ArmstrongArrangement) => void;
  angleMode: AngleMode;
  onAngleModeChange: (m: AngleMode) => void;
  messageFreqHz: number;
  f1Hz: number;
  onF1Change: (v: number) => void;
  deltaF1Hz: number;
  onDeltaF1Change: (v: number) => void;
  preMultN: number;
  onPreMultNChange: (v: number) => void;
  postMultN: number;
  onPostMultNChange: (v: number) => void;
  preHarmonicSelect: number;
  onPreHarmonicSelectChange: (v: number) => void;
  preBpfCenterOffsetHz: number;
  onPreBpfCenterOffsetChange: (v: number) => void;
  preBpfBwHz: number;
  onPreBpfBwChange: (v: number) => void;
  preBpfOrder: number;
  onPreBpfOrderChange: (v: number) => void;
  postHarmonicSelect: number;
  onPostHarmonicSelectChange: (v: number) => void;
  postBpfCenterOffsetHz: number;
  onPostBpfCenterOffsetChange: (v: number) => void;
  postBpfBwHz: number;
  onPostBpfBwChange: (v: number) => void;
  postBpfOrder: number;
  onPostBpfOrderChange: (v: number) => void;
  fLoHz: number;
  onFLoChange: (v: number) => void;
  mixerSign: 'sum' | 'diff';
  onMixerSignChange: (s: 'sum' | 'diff') => void;
  mixerBpfBwHz: number;
  onMixerBpfBwChange: (v: number) => void;
  mixerNonIdealEnabled: boolean;
  onMixerNonIdealChange: (v: boolean) => void;
  paGain: number;
  onPaGainChange: (v: number) => void;
  targetFcHz: number;
  onTargetFcChange: (v: number) => void;
  onApplySolution: (sol: ArmstrongTargetSolution) => void;
}

function MultiplierDeepLab({
  title,
  stage,
  selectedHarmonic,
  onSelectHarmonic,
  bpfOffsetHz,
  onBpfOffsetChange,
  bpfBwHz,
  onBpfBwChange,
  bpfOrder,
  onBpfOrderChange,
  timeAxisSec,
  rfCount,
  phaseNoiseComparison,
}: {
  title: string;
  stage: MultiplierStageResult;
  selectedHarmonic: number;
  onSelectHarmonic: (k: number) => void;
  bpfOffsetHz: number;
  onBpfOffsetChange: (v: number) => void;
  bpfBwHz: number;
  onBpfBwChange: (v: number) => void;
  bpfOrder: number;
  onBpfOrderChange: (v: number) => void;
  timeAxisSec: Float32Array;
  rfCount: number;
  phaseNoiseComparison: ArmstrongLabResult['phaseNoiseComparison'];
}) {
  const harmonicChoices = [1, 2, 3, 4, 5, 6];
  const wrongHarmonic = selectedHarmonic !== stage.nominalN;
  const maxNlSpec = Math.max(
    stage.inputFcHz * 5.5,
    selectedHarmonic * stage.inputFcHz + 1200,
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-1.5">
            <span className="text-xs font-semibold text-[var(--text-primary)]">{title}</span>
            <span className="text-[11px] font-mono text-[var(--accent-primary)]">
              +20log10({selectedHarmonic}) = +{stage.phaseNoiseRiseDb.toFixed(1)} dB
            </span>
          </div>

          <div>
            <div className="text-xs text-[var(--text-secondary)] mb-1.5">
              Select Harmonic Isolated by Tuned BPF (k·fin)
            </div>
            <div className="grid grid-cols-6 gap-1">
              {harmonicChoices.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onSelectHarmonic(k)}
                  className={`py-1.5 text-xs font-mono font-medium rounded border transition-colors ${
                    selectedHarmonic === k
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                  }`}
                >
                  ×{k}
                </button>
              ))}
            </div>
            {wrongHarmonic && (
              <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Tuned to k={selectedHarmonic} instead of nominal ×{stage.nominalN}: output shifted to{' '}
                  {stage.measuredOutputFcHz.toFixed(0)} Hz!
                </span>
              </div>
            )}
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">BPF Center Tuning Offset</span>
              <span className="font-mono tabular-nums font-medium">
                {bpfOffsetHz >= 0 ? '+' : ''}
                {bpfOffsetHz} Hz
              </span>
            </div>
            <input
              type="range"
              min={-Math.round(stage.inputFcHz * 0.8)}
              max={Math.round(stage.inputFcHz * 0.8)}
              step={20}
              value={bpfOffsetHz}
              onChange={(e) => onBpfOffsetChange(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">BPF Passband Width</span>
              <span className="font-mono tabular-nums font-medium">{bpfBwHz} Hz</span>
            </div>
            <input
              type="range"
              min={180}
              max={Math.max(900, Math.round(stage.inputFcHz * 1.6))}
              step={20}
              value={bpfBwHz}
              onChange={(e) => onBpfBwChange(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">BPF Order</span>
              <span className="font-mono tabular-nums font-medium">Order {bpfOrder}</span>
            </div>
            <input
              type="range"
              min={2}
              max={8}
              step={2}
              value={bpfOrder}
              onChange={(e) => onBpfOrderChange(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="pt-2 border-t border-[var(--border-hairline)] grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
            <div>
              <div className="text-[11px] text-[var(--text-muted)] font-sans">Measured fc_out</div>
              <div className="font-semibold">{stage.measuredOutputFcHz.toFixed(0)} Hz</div>
            </div>
            <div>
              <div className="text-[11px] text-[var(--text-muted)] font-sans">Measured Δf_out</div>
              <div className="font-semibold">{stage.measuredOutputDevHz.toFixed(0)} Hz</div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <SpectrumPlot
            title="Nonlinear Harmonic Comb (Pre-BPF)"
            freqHz={stage.nonlinearFreqHz}
            traces={[
              { label: 'Class-C Harmonics', role: 'theory', magValues: stage.nonlinearMagV },
              { label: 'BPF Output', role: 'modulated', magValues: stage.filteredMagV },
            ]}
            minFreqHz={0}
            maxFreqHz={maxNlSpec}
            bandwidthBracketHz={[
              Math.max(0, stage.bpfCenterHz - stage.bpfBwHz / 2),
              stage.bpfCenterHz + stage.bpfBwHz / 2,
            ]}
            height={210}
          />
          <TimePlot
            title="Nonlinear Pulse vs Filtered RF"
            timeAxisSec={timeAxisSec.slice(0, rfCount)}
            traces={[
              { label: `Filtered (k=${selectedHarmonic})`, role: 'modulated', samples: stage.filteredSamples.slice(0, rfCount) },
              { label: 'Nonlinear Pulse', role: 'theory', samples: stage.nonlinearSamples.slice(0, rfCount), dashed: true },
            ]}
            height={210}
          />
        </div>
      </div>

      {/* Phase-Noise Comparison across ×3, ×10, ×75 */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
        {phaseNoiseComparison.map((item) => (
          <div
            key={item.n}
            className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-2.5 space-y-1"
          >
            <div className="flex items-center justify-between font-mono font-semibold text-[var(--text-primary)]">
              <span>{item.label}</span>
              <span className="text-[var(--accent-primary)]">+{item.riseDb.toFixed(1)} dB</span>
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">{item.practicalNote}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ArmstrongMethodSection(props: ArmstrongMethodSectionProps) {
  const {
    armstrong,
    arrangement,
    onArrangementChange,
    angleMode,
    onAngleModeChange,
    messageFreqHz,
    f1Hz,
    onF1Change,
    deltaF1Hz,
    onDeltaF1Change,
    preMultN,
    onPreMultNChange,
    postMultN,
    onPostMultNChange,
    preHarmonicSelect,
    onPreHarmonicSelectChange,
    preBpfCenterOffsetHz,
    onPreBpfCenterOffsetChange,
    preBpfBwHz,
    onPreBpfBwChange,
    preBpfOrder,
    onPreBpfOrderChange,
    postHarmonicSelect,
    onPostHarmonicSelectChange,
    postBpfCenterOffsetHz,
    onPostBpfCenterOffsetChange,
    postBpfBwHz,
    onPostBpfBwChange,
    postBpfOrder,
    onPostBpfOrderChange,
    fLoHz,
    onFLoChange,
    mixerSign,
    onMixerSignChange,
    mixerBpfBwHz,
    onMixerBpfBwChange,
    mixerNonIdealEnabled,
    onMixerNonIdealChange,
    paGain,
    onPaGainChange,
    targetFcHz,
    onTargetFcChange,
    onApplySolution,
  } = props;

  const [selectedBlock, setSelectedBlock] = useState<ArmstrongBlockId>('mixer');
  const [toleranceHz, setToleranceHz] = useState(25);

  const effectiveSelectedBlock: ArmstrongBlockId =
    arrangement === 'post-only' && selectedBlock === 'pre-mult' ? 'mixer' : selectedBlock;

  const rfCount = Math.min(
    armstrong.timeAxisSec.length,
    Math.round(armstrong.sampleRateHz * 0.008),
  );

  const solver = useMemo(
    () =>
      solveArmstrongTargets({
        f1Hz,
        deltaF1Hz,
        fLoHz,
        targetFcHz,
        toleranceHz,
        arrangement,
        maxMult: 12,
      }),
    [f1Hz, deltaF1Hz, fLoHz, targetFcHz, toleranceHz, arrangement],
  );

  const activeBlockSummary = (() => {
    switch (effectiveSelectedBlock) {
      case 'nb':
        return {
          title: 'Block 1 · Crystal-Controlled Narrowband Angle Modulator',
          formula:
            angleMode === 'fm'
              ? 's_1(t)=A_c\\cos\\!\\left(2\\pi f_1 t + 2\\pi\\Delta f_1\\!\\int m(\\tau)d\\tau\\right)'
              : 's_1(t)=A_c\\cos\\!\\left(2\\pi f_1 t + \\beta_1 m_{\\text{norm}}(t)\\right)',
          io: `In: m(t) @ ${messageFreqHz} Hz → Out: s1(t) @ fc1 = ${armstrong.f1Hz} Hz, Δf1 = ${armstrong.deltaF1Hz} Hz, β1 = ${armstrong.beta1.toFixed(2)}`,
          note: armstrong.isSmallAngleValid
            ? 'Crystal oscillator locks f1 cleanly while small β1 preserves linear modulation.'
            : `Warning: β1 = ${armstrong.beta1.toFixed(2)} exceeds small-angle limit (0.35); quadrature NBFM approximation develops AM distortion.`,
        };
      case 'pre-mult':
        return {
          title: `Block 2 · Pre-Mixer Frequency Multiplier (Nominal ×${armstrong.effectivePreN}, Selected k=${preHarmonicSelect})`,
          formula: `\\theta_{\\text{pre}}(t) = ${preHarmonicSelect}\\cdot[2\\pi f_1 t + \\phi_1(t)] \\implies f_A=${armstrong.preMult.measuredOutputFcHz.toFixed(0)}\\text{ Hz},\\;\\Delta f_A=${armstrong.preMult.measuredOutputDevHz.toFixed(0)}\\text{ Hz}`,
          io: `In: fc1=${f1Hz} Hz, Δf1=${deltaF1Hz} Hz → Out: fc=${armstrong.preMult.measuredOutputFcHz.toFixed(0)} Hz, Δf=${armstrong.preMult.measuredOutputDevHz.toFixed(0)} Hz (fm unchanged = ${messageFreqHz} Hz)`,
          note: 'Nonlinear class-C shaping creates harmonics k·f1; BPF isolates the chosen harmonic, multiplying BOTH fc and Δf (and β) without altering fm.',
        };
      case 'mixer':
        return {
          title: `Block 3 · LO Frequency Mixer & Sideband BPF (${mixerSign === 'sum' ? 'Sum' : 'Difference'})`,
          formula: `f_{\\text{mix}} = |f_{\\text{in}} ${mixerSign === 'sum' ? '+' : '-'} f_{\\text{LO}}| = ${armstrong.mixerSelectedFcHz}\\text{ Hz},\\quad \\Delta f_{\\text{mix}} = \\Delta f_{\\text{in}}`,
          io: `In: RF @ ${armstrong.preMult.measuredOutputFcHz.toFixed(0)} Hz + LO @ ${fLoHz} Hz → Out: fc=${armstrong.mixerSelectedFcHz} Hz, Δf=${armstrong.mixerMeasuredDevHz.toFixed(0)} Hz (UNCHANGED!)`,
          note: 'Unlike a multiplier, mixing translates carrier frequency via f_in ± f_LO while leaving deviation Δf and β strictly invariant.',
        };
      case 'post-mult':
        return {
          title: `Block 4 · Post-Mixer Frequency Multiplier (Nominal ×${armstrong.effectivePostN}, Selected k=${postHarmonicSelect})`,
          formula: `f_c = ${postHarmonicSelect}\\cdot f_{\\text{mix}} = ${armstrong.finalFormulaFcHz}\\text{ Hz},\\quad \\Delta f_{\\text{out}} = ${armstrong.totalMultFactor}\\Delta f_1 = ${armstrong.finalFormulaDevHz}\\text{ Hz}`,
          io: `In: fc=${armstrong.mixerSelectedFcHz} Hz, Δf=${armstrong.mixerMeasuredDevHz.toFixed(0)} Hz → Out: fc=${armstrong.finalMeasuredFcHz.toFixed(0)} Hz, Δf=${armstrong.finalMeasuredDevHz.toFixed(0)} Hz, β=${armstrong.finalBeta.toFixed(2)}`,
          note: 'Post-mixer multiplier boosts the carrier to final RF band AND scales Δf and β to full wideband FM deviation.',
        };
      case 'pa':
        return {
          title: `Block 5 · Class-C RF Power Amplifier (${paGain.toFixed(1)}× Amplitude Gain)`,
          formula: 's_{\\text{PA}}(t) = G_{\\text{PA}}\\cdot s_{\\text{FM}}(t),\\quad P_{\\text{out}} \\propto G_{\\text{PA}}^2',
          io: `In: fc=${armstrong.finalMeasuredFcHz.toFixed(0)} Hz, Δf=${armstrong.finalMeasuredDevHz.toFixed(0)} Hz → Out: ${armstrong.paPowerW.toFixed(2)} W (+${armstrong.paPowerGainDb.toFixed(1)} dB), fc/Δf/β unchanged`,
          note: 'Because FM/PM has constant envelope, efficient nonlinear Class-C amplification boosts output power without distorting modulation.',
        };
    }
  })();

  const blockButtons: Array<{
    id: ArmstrongBlockId;
    step: string;
    label: string;
    detail: string;
    hidden?: boolean;
  }> = [
    {
      id: 'nb',
      step: 'Stage 1',
      label: 'Crystal NB Mod',
      detail: `f1=${f1Hz} Hz, Δf=${deltaF1Hz} Hz`,
    },
    {
      id: 'pre-mult',
      step: 'Stage 2',
      label: `Pre-Mult ×${preHarmonicSelect}`,
      detail: `fc=${(f1Hz * preHarmonicSelect).toFixed(0)}, Δf=${(deltaF1Hz * preHarmonicSelect).toFixed(0)}`,
      hidden: arrangement === 'post-only',
    },
    {
      id: 'mixer',
      step: arrangement === 'post-only' ? 'Stage 2' : 'Stage 3',
      label: `Mixer (${mixerSign === 'sum' ? '+' : '−'}LO)`,
      detail: `fc=${armstrong.mixerSelectedFcHz}, Δf=${(deltaF1Hz * (arrangement === 'post-only' ? 1 : preHarmonicSelect)).toFixed(0)}`,
    },
    {
      id: 'post-mult',
      step: arrangement === 'post-only' ? 'Stage 3' : 'Stage 4',
      label: `Post-Mult ×${postHarmonicSelect}`,
      detail: `fc=${armstrong.finalFormulaFcHz}, Δf=${armstrong.finalFormulaDevHz}`,
    },
    {
      id: 'pa',
      step: arrangement === 'post-only' ? 'Stage 4' : 'Stage 5',
      label: `PA (${paGain.toFixed(1)}×)`,
      detail: `${armstrong.paPowerW.toFixed(2)} W · BT=${armstrong.carsonBwHz.toFixed(0)} Hz`,
    },
  ];

  return (
    <section
      id="fmgen-method-b"
      aria-labelledby="fmgen-method-b-heading"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-5"
    >
      {/* Header & Arrangement Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div>
          <div className="text-xs font-medium text-[var(--accent-primary)]">
            Method B · Indirect Method — Armstrong Modulator
          </div>
          <h2 id="fmgen-method-b-heading" className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">
            Crystal NBFM → Harmonic Multipliers → LO Mixer → Class-C PA
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Click any block in the pipeline below to inspect its signals, formulas, harmonic filtering, or mixer sidebands.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 p-1 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
          {(
            [
              { id: 'pre-post', label: 'Arrangement A (Pre ×N1 → Mix → Post ×N2)' },
              { id: 'post-only', label: 'Arrangement B (Mix → Post ×N)' },
              { id: 'custom', label: 'Custom (Any N1, N2 ≥ 1)' },
            ] as const
          ).map((arr) => (
            <button
              key={arr.id}
              type="button"
              onClick={() => onArrangementChange(arr.id)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                arrangement === arr.id
                  ? 'bg-[var(--accent-primary)] text-white shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {arr.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Clickable Block Pipeline */}
      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {blockButtons
            .filter((b) => !b.hidden)
            .map((blk, idx, arr) => {
              const active = effectiveSelectedBlock === blk.id;
              return (
                <div key={blk.id} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedBlock(blk.id)}
                    className={`px-3 py-2 rounded-md border text-left transition-all ${
                      active
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)] shadow-sm'
                        : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]'
                    }`}
                  >
                    <div
                      className={`text-[10px] font-mono ${
                        active ? 'text-white/85' : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {blk.step}
                    </div>
                    <div className="text-xs font-semibold font-mono">{blk.label}</div>
                    <div
                      className={`text-[10px] font-mono tabular-nums mt-0.5 ${
                        active ? 'text-white/90' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {blk.detail}
                    </div>
                  </button>
                  {idx < arr.length - 1 && (
                    <span className="text-xs font-mono text-[var(--text-muted)]" aria-hidden="true">
                      →
                    </span>
                  )}
                </div>
              );
            })}
        </div>

        {/* Inspected Block Summary Strip */}
        <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              {activeBlockSummary.title}
            </h3>
            <div className="text-xs text-[var(--text-primary)]">
              <MathFormula tex={activeBlockSummary.formula} />
            </div>
          </div>
          <div className="text-xs font-mono text-[var(--text-secondary)]">{activeBlockSummary.io}</div>
          <p className="text-xs text-[var(--text-muted)]">{activeBlockSummary.note}</p>
        </div>
      </div>

      {/* Contextual Deep-Dive Workspace for Selected Armstrong Block */}
      {effectiveSelectedBlock === 'nb' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-primary)] pb-1.5 border-b border-[var(--border-hairline)]">
              Crystal NB Modulator Controls
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['fm', 'pm'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onAngleModeChange(m)}
                  className={`px-2 py-1.5 text-xs font-medium rounded border transition-colors ${
                    angleMode === m
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                  }`}
                >
                  {m === 'fm' ? 'FM (Integrator)' : 'PM (Direct φ)'}
                </button>
              ))}
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Crystal carrier f1</span>
                <span className="font-mono tabular-nums font-medium">{f1Hz} Hz</span>
              </div>
              <input
                type="range"
                min={250}
                max={900}
                step={25}
                value={f1Hz}
                onChange={(e) => onF1Change(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Initial deviation Δf1</span>
                <span className="font-mono tabular-nums font-medium">{deltaF1Hz} Hz</span>
              </div>
              <input
                type="range"
                min={15}
                max={90}
                step={5}
                value={deltaF1Hz}
                onChange={(e) => onDeltaF1Change(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <div
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium ${
                armstrong.isSmallAngleValid
                  ? 'text-emerald-700 dark:text-emerald-400 border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30'
                  : 'text-amber-700 dark:text-amber-400 border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/30'
              }`}
            >
              {armstrong.isSmallAngleValid ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                β1 = {armstrong.beta1.toFixed(2)} ({armstrong.isSmallAngleValid ? 'Small-angle valid' : 'High β1 > 0.35'})
              </span>
            </div>
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <TimePlot
              title="Stage 1 · Crystal NB Wave s1(t)"
              timeAxisSec={armstrong.timeAxisSec.slice(0, rfCount * 2)}
              traces={[
                { label: `s1(t) @ ${f1Hz} Hz`, role: 'carrier', samples: armstrong.nbModSamples.slice(0, rfCount * 2) },
                { label: 'm(t)', role: 'message', samples: armstrong.messageSamples.slice(0, rfCount * 2), dashed: true },
              ]}
              height={215}
            />
            <SpectrumPlot
              title="Stage 1 · NBFM Spectrum |S1(f)|"
              freqHz={armstrong.nbModFreqHz}
              traces={[{ label: '|S1(f)|', role: 'carrier', magValues: armstrong.nbModMagV }]}
              minFreqHz={0}
              maxFreqHz={f1Hz * 2.4 + 400}
              height={215}
            />
          </div>
        </div>
      )}

      {effectiveSelectedBlock === 'pre-mult' && (
        <MultiplierDeepLab
          title={`Pre-Mixer Multiplier (Nominal ×${preMultN})`}
          stage={armstrong.preMult}
          selectedHarmonic={preHarmonicSelect}
          onSelectHarmonic={onPreHarmonicSelectChange}
          bpfOffsetHz={preBpfCenterOffsetHz}
          onBpfOffsetChange={onPreBpfCenterOffsetChange}
          bpfBwHz={preBpfBwHz}
          onBpfBwChange={onPreBpfBwChange}
          bpfOrder={preBpfOrder}
          onBpfOrderChange={onPreBpfOrderChange}
          timeAxisSec={armstrong.timeAxisSec}
          rfCount={rfCount}
          phaseNoiseComparison={armstrong.phaseNoiseComparison}
        />
      )}

      {effectiveSelectedBlock === 'mixer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-primary)] pb-1.5 border-b border-[var(--border-hairline)]">
              LO Mixer &amp; Sideband BPF Controls
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Local Oscillator f_LO</span>
                <span className="font-mono tabular-nums font-medium">{fLoHz} Hz</span>
              </div>
              <input
                type="range"
                min={600}
                max={3600}
                step={100}
                value={fLoHz}
                onChange={(e) => onFLoChange(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onMixerSignChange('sum')}
                className={`px-2 py-1.5 text-xs font-medium rounded border transition-colors ${
                  mixerSign === 'sum'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Sum ({armstrong.mixerSumFcHz} Hz)
              </button>
              <button
                type="button"
                onClick={() => onMixerSignChange('diff')}
                className={`px-2 py-1.5 text-xs font-medium rounded border transition-colors ${
                  mixerSign === 'diff'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Diff ({armstrong.mixerDiffFcHz} Hz)
              </button>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Mixer BPF Bandwidth</span>
                <span className="font-mono tabular-nums font-medium">{mixerBpfBwHz} Hz</span>
              </div>
              <input
                type="range"
                min={250}
                max={1600}
                step={50}
                value={mixerBpfBwHz}
                onChange={(e) => onMixerBpfBwChange(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>

            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={mixerNonIdealEnabled}
                onChange={(e) => onMixerNonIdealChange(e.target.checked)}
                className="accent-[var(--accent-primary)]"
              />
              <span>Include nonideal LO leakage &amp; 2nd-order spurs</span>
            </label>

            {armstrong.isDiffSidebandInverted && (
              <div className="flex items-start gap-1.5 text-[11px] text-sky-700 dark:text-sky-400">
                <Info className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Difference mode with f_in &lt; f_LO flips sideband polarity around fc while Δf magnitude stays unchanged.
                </span>
              </div>
            )}
            {armstrong.isDiffFoldoverRisk && (
              <div className="flex items-start gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Difference frequency ({armstrong.mixerDiffFcHz} Hz) is close to DC/baseband foldover!
                </span>
              </div>
            )}
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <SpectrumPlot
              title="Mixer Pre-BPF: Sum & Diff Clusters"
              freqHz={armstrong.mixerPreBpfFreqHz}
              traces={[
                { label: 'Pre-BPF (Sum + Diff)', role: 'theory', magValues: armstrong.mixerPreBpfMagV },
                { label: 'Selected BPF', role: 'carrier', magValues: armstrong.mixerOutMagV },
              ]}
              minFreqHz={0}
              maxFreqHz={armstrong.mixerSumFcHz + 1200}
              bandwidthBracketHz={[
                Math.max(0, armstrong.mixerSelectedFcHz - mixerBpfBwHz / 2),
                armstrong.mixerSelectedFcHz + mixerBpfBwHz / 2,
              ]}
              height={215}
            />
            <TimePlot
              title="Mixer Pre-BPF vs Selected Output"
              timeAxisSec={armstrong.timeAxisSec.slice(0, rfCount)}
              traces={[
                { label: `Selected (${armstrong.mixerSelectedFcHz} Hz)`, role: 'carrier', samples: armstrong.mixerOutSamples.slice(0, rfCount) },
                { label: 'Pre-BPF Product', role: 'theory', samples: armstrong.mixerPreBpfSamples.slice(0, rfCount), dashed: true },
              ]}
              height={215}
            />
          </div>
        </div>
      )}

      {effectiveSelectedBlock === 'post-mult' && (
        <MultiplierDeepLab
          title={`Post-Mixer Multiplier (Nominal ×${postMultN})`}
          stage={armstrong.postMult}
          selectedHarmonic={postHarmonicSelect}
          onSelectHarmonic={onPostHarmonicSelectChange}
          bpfOffsetHz={postBpfCenterOffsetHz}
          onBpfOffsetChange={onPostBpfCenterOffsetChange}
          bpfBwHz={postBpfBwHz}
          onBpfBwChange={onPostBpfBwChange}
          bpfOrder={postBpfOrder}
          onBpfOrderChange={onPostBpfOrderChange}
          timeAxisSec={armstrong.timeAxisSec}
          rfCount={rfCount}
          phaseNoiseComparison={armstrong.phaseNoiseComparison}
        />
      )}

      {effectiveSelectedBlock === 'pa' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-4 rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3.5 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-primary)] pb-1.5 border-b border-[var(--border-hairline)]">
              Class-C Power Amplifier Controls
            </div>
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">PA Voltage Gain</span>
                <span className="font-mono tabular-nums font-medium">{paGain.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={1.0}
                max={2.5}
                step={0.1}
                value={paGain}
                onChange={(e) => onPaGainChange(Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans text-[var(--text-secondary)]">Output RF Power:</span>
                <span className="font-semibold">{armstrong.paPowerW.toFixed(2)} W (+{armstrong.paPowerGainDb.toFixed(1)} dB)</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[var(--text-secondary)]">Carson BW (2(Δf+W)):</span>
                <span className="font-semibold">{armstrong.carsonBwHz.toFixed(0)} Hz</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-[var(--text-secondary)]">Measured 99% BW:</span>
                <span className="font-semibold">{armstrong.measuredBw99Hz.toFixed(0)} Hz</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <TimePlot
              title="PA Input vs Amplified Output"
              timeAxisSec={armstrong.timeAxisSec.slice(0, rfCount)}
              traces={[
                { label: `PA Output (${paGain.toFixed(1)}×)`, role: 'modulated', samples: armstrong.paOutSamples.slice(0, rfCount) },
                { label: 'PA Input (Post-Mult)', role: 'carrier', samples: armstrong.postMult.filteredSamples.slice(0, rfCount), dashed: true },
              ]}
              height={215}
            />
            <SpectrumPlot
              title="Final Wideband Spectrum & Carson BW"
              freqHz={armstrong.paOutFreqHz}
              traces={[
                { label: '|S_PA(f)|', role: 'modulated', magValues: armstrong.paOutMagV },
                { label: '|S_in(f)|', role: 'carrier', magValues: armstrong.postMult.filteredMagV, dashed: true },
              ]}
              minFreqHz={Math.max(0, armstrong.finalMeasuredFcHz - Math.max(1800, armstrong.carsonBwHz * 0.85))}
              maxFreqHz={armstrong.finalMeasuredFcHz + Math.max(1800, armstrong.carsonBwHz * 0.85)}
              bandwidthBracketHz={[
                Math.max(0, armstrong.finalMeasuredFcHz - armstrong.carsonBwHz / 2),
                armstrong.finalMeasuredFcHz + armstrong.carsonBwHz / 2,
              ]}
              height={215}
            />
          </div>
        </div>
      )}

      {/* Design Your Own Armstrong FM Transmitter: Controls + Stage Table + Target Solver */}
      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Design Your Own Armstrong FM Transmitter &amp; Target-Frequency Solver
            </h3>
          </div>
          <span className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
            N_total = {armstrong.totalMultFactor}× · fc = {armstrong.finalFormulaFcHz} Hz · Δf = {armstrong.finalFormulaDevHz} Hz · β = {armstrong.finalBeta.toFixed(2)}
          </span>
        </div>

        {/* Quick Multiplier & LO Parameter Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {arrangement !== 'post-only' && (
            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--text-secondary)]">Pre-Mixer Mult N1</span>
                <span className="font-mono tabular-nums font-medium">×{preMultN}</span>
              </div>
              <input
                type="range"
                min={arrangement === 'pre-post' ? 2 : 1}
                max={6}
                step={1}
                value={preMultN}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onPreMultNChange(val);
                  onPreHarmonicSelectChange(val);
                }}
                className="w-full accent-[var(--accent-primary)]"
              />
            </label>
          )}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">
                {arrangement === 'post-only' ? 'Post-Mixer Mult N' : 'Post-Mixer Mult N2'}
              </span>
              <span className="font-mono tabular-nums font-medium">×{postMultN}</span>
            </div>
            <input
              type="range"
              min={arrangement === 'pre-post' ? 2 : 1}
              max={8}
              step={1}
              value={postMultN}
              onChange={(e) => {
                const val = Number(e.target.value);
                onPostMultNChange(val);
                onPostHarmonicSelectChange(val);
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Mixer LO f_LO</span>
              <span className="font-mono tabular-nums font-medium">{fLoHz} Hz</span>
            </div>
            <input
              type="range"
              min={600}
              max={3600}
              step={100}
              value={fLoHz}
              onChange={(e) => onFLoChange(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Crystal NBFM f1 / Δf1</span>
              <span className="font-mono tabular-nums font-medium">{f1Hz} / {deltaF1Hz} Hz</span>
            </div>
            <input
              type="range"
              min={15}
              max={90}
              step={5}
              value={deltaF1Hz}
              onChange={(e) => onDeltaF1Change(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        {/* Live Stage-by-Stage Scaling Table + Visual Bar Chart */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-7 overflow-x-auto rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)] bg-[var(--bg-surface-muted)]">
                  <th className="py-2 px-2.5 font-sans font-medium">Stage</th>
                  <th className="py-2 px-2 font-sans font-medium">fc</th>
                  <th className="py-2 px-2 font-sans font-medium">Δf</th>
                  <th className="py-2 px-2 font-sans font-medium">β</th>
                  <th className="py-2 px-2 font-sans font-medium">fm</th>
                  <th className="py-2 px-2 font-sans font-medium">Carson BW</th>
                  <th className="py-2 px-2.5 font-sans font-medium">PN Rise</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {armstrong.stageTable.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--bg-surface-muted)]/60">
                    <td className="py-1.5 px-2.5 font-sans font-medium text-[var(--text-primary)]">{row.name}</td>
                    <td className="py-1.5 px-2">{row.carrierHz.toFixed(0)} Hz</td>
                    <td className="py-1.5 px-2 text-[var(--accent-primary)] font-semibold">{row.deltaFHz.toFixed(0)} Hz</td>
                    <td className="py-1.5 px-2">{row.beta.toFixed(2)}</td>
                    <td className="py-1.5 px-2">{row.fmHz.toFixed(0)} Hz</td>
                    <td className="py-1.5 px-2">{row.carsonBwHz.toFixed(0)} Hz</td>
                    <td className="py-1.5 px-2.5">+{row.phaseNoiseRiseDb.toFixed(1)} dB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="xl:col-span-5">
            <BarChartPlot
              title="Deviation Δf Across Armstrong Stages"
              xLabel="Stage"
              yLabel="Δf (Hz)"
              yUnit="Hz"
              bars={armstrong.stageTable.map((row) => ({
                label: row.name.replace(/^\d+\.\s*/, ''),
                value: row.deltaFHz,
                role: row.id === 'mixer' ? 'carrier' : 'modulated',
              }))}
              height={195}
            />
          </div>
        </div>

        {/* Interactive Target-Frequency Solver */}
        <div className="rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h4 className="text-xs font-semibold text-[var(--text-primary)]">
                Target-Frequency Integer Multiplier Solver
              </h4>
              <p className="text-[11px] text-[var(--text-muted)]">
                Finds exact integer (N_pre, N_post) pairs within 1..12 reaching target fc from f1={f1Hz} Hz &amp; f_LO={fLoHz} Hz.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5">
                <span className="text-[var(--text-secondary)]">Target fc (Hz):</span>
                <input
                  type="number"
                  min={500}
                  max={60000}
                  step={50}
                  value={targetFcHz}
                  onChange={(e) => onTargetFcChange(Math.max(500, Number(e.target.value) || 500))}
                  className="w-24 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-mono tabular-nums"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span className="text-[var(--text-secondary)]">Tol (±Hz):</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  step={5}
                  value={toleranceHz}
                  onChange={(e) => setToleranceHz(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-mono tabular-nums"
                />
              </label>
            </div>
          </div>

          <div
            className={`flex items-center gap-2 text-xs font-medium ${
              solver.exactMatchFound
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {solver.exactMatchFound ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{solver.diagnostic}</span>
          </div>

          {solver.solutions.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {solver.solutions.map((sol, idx) => (
                <div
                  key={`${sol.preMultN}-${sol.mixerSign}-${sol.postMultN}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2.5 py-2 text-xs font-mono tabular-nums"
                >
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">
                      ×{sol.preMultN} → {sol.mixerSign === 'sum' ? '+' : '−'}LO → ×{sol.postMultN}
                    </div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      fc={sol.finalFcHz} Hz (err {sol.errorHz} Hz) · Δf={sol.outputDevHz} Hz
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onApplySolution(sol)}
                    className="px-2 py-1 text-[11px] font-sans font-medium rounded bg-[var(--accent-primary)] text-white hover:opacity-90 shrink-0"
                  >
                    Apply
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

import { memo, useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import type { SidebandChoice } from '../../../engine/amplitudeModulation';
import type { SsbLabParams, SsbLabResult } from '../../../engine/ssbLab';
import { MathFormula } from '../../MathBlock';
import { SpectrumPlot, TimePlot } from '../../plots';

export interface SsbConceptIntroProps {
  params: SsbLabParams;
  lab: SsbLabResult;
  onUpdate: (patch: Partial<SsbLabParams>) => void;
}

const SidebandAnimationControl = memo(function SidebandAnimationControl({
  morph,
  setMorph,
  sideband,
  methodLabel,
}: {
  morph: number;
  setMorph: (val: number | ((prev: number) => number)) => void;
  sideband: SidebandChoice;
  methodLabel: string;
}) {
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setMorph((prev) => (prev >= 1 ? 0 : Math.min(1, +(prev + 0.08).toFixed(2))));
    }, 160);
    return () => window.clearInterval(id);
  }, [playing, setMorph]);

  const removedPct = Math.round(morph * 100);
  const unwantedLabel = sideband === 'usb' ? 'Lower Sideband (LSB)' : 'Upper Sideband (USB)';

  return (
    <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
      <div className="text-xs space-y-0.5">
        <div className="font-semibold text-[var(--text-primary)]">
          Sideband Removal / Cancellation Progress: {removedPct}% ({methodLabel})
        </div>
        <div className="text-[11px] text-[var(--text-secondary)]">
          {removedPct === 0
            ? `Stage 2 state: full DSB-SC (both USB & LSB present, BW = 2W).`
            : removedPct < 100
            ? `Attenuating ${unwantedLabel} (${removedPct}% removed)...`
            : `Stage 3 complete: only ${sideband.toUpperCase()} remains (BW = W, half of DSB-SC!).`}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          <span>{playing ? 'Pause' : 'Animate'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setMorph((prev) => (prev >= 1 ? 0 : Math.min(1, +(prev + 0.25).toFixed(2))));
          }}
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <StepForward className="h-3 w-3" />
          <span>Step</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setPlaying(false);
            setMorph(1);
          }}
          className="p-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-label="Reset to full SSB output"
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
});

export function SsbConceptIntro({ params, lab, onUpdate }: SsbConceptIntroProps) {
  const [spectrumMode, setSpectrumMode] = useState<'one-sided' | 'two-sided'>('one-sided');
  const [morph, setMorph] = useState<number>(1);

  const {
    tSlice,
    mSlice,
    dsbSlice,
    ssbAnimSlice,
    animOneSidedMag,
    animTwoSidedMag,
  } = useMemo(() => {
    const winSec = Math.min(
      lab.timeAxisSec[lab.timeAxisSec.length - 1] ?? 0.02,
      Math.max(0.01, 2.2 / Math.max(80, params.messageFreqHz)),
    );
    const len = Math.max(120, Math.min(lab.sampleCount, Math.round(winSec * lab.sampleRateHz)));
    const aDsb = lab.dsbScSamples;
    const aSsb = lab.activeSsbSamples;
    const mixedWave = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      // Scale SSB by 2 only when showing transition from DSB-SC (amplitude Ac) -> 0.5*Ac*m_SSB*2 vs actual: keep physical amplitudes!
      mixedWave[i] = (1 - morph) * aDsb[i] + morph * aSsb[i];
    }

    const oneMag = new Float32Array(lab.dsbMagV.length);
    for (let i = 0; i < oneMag.length; i++) {
      oneMag[i] = (1 - morph) * lab.dsbMagV[i] + morph * lab.activeSsbMagV[i];
    }
    const twoMag = new Float32Array(lab.twoSidedDsbMagV.length);
    for (let i = 0; i < twoMag.length; i++) {
      twoMag[i] = (1 - morph) * lab.twoSidedDsbMagV[i] + morph * lab.twoSidedActiveSsbMagV[i];
    }

    return {
      tSlice: lab.timeAxisSec.slice(0, len),
      mSlice: lab.messageSamples.slice(0, len),
      dsbSlice: aDsb.slice(0, len),
      ssbAnimSlice: mixedWave,
      animOneSidedMag: oneMag,
      animTwoSidedMag: twoMag,
    };
  }, [lab, morph, params.messageFreqHz]);

  const fc = params.method === 'weaver' ? lab.weaverEffectiveCarrierHz : params.carrierHz;
  const wHz = lab.messageBwHz;
  const spanHz = Math.max(900, wHz * 1.9);
  const sbLabel = params.sideband.toUpperCase();
  const methodLabel =
    params.method === 'filter'
      ? 'Band-Pass Filtering'
      : params.method === 'weaver'
      ? 'Weaver Quadrature Translation'
      : 'Phase-Shift Cancellation';

  const freqAxis = spectrumMode === 'one-sided' ? lab.freqHz : lab.twoSidedFreqHz;
  const msgSpec = spectrumMode === 'one-sided' ? lab.msgMagV : lab.twoSidedMsgMagV;
  const dsbSpec = spectrumMode === 'one-sided' ? lab.dsbMagV : lab.twoSidedDsbMagV;
  const ssbSpec = animOneSidedMag;
  const ssbSpecActive = spectrumMode === 'one-sided' ? ssbSpec : animTwoSidedMag;

  const rfMinHz = spectrumMode === 'one-sided' ? Math.max(0, fc - spanHz) : -(fc + spanHz);
  const rfMaxHz = fc + spanHz;
  const msgMinHz = spectrumMode === 'one-sided' ? 0 : -Math.max(800, wHz * 1.8);
  const msgMaxHz = Math.max(800, wHz * 1.8);

  const dsbPeakV = useMemo(() => {
    let p = 0.05;
    for (let i = 0; i < dsbSpec.length; i++) if (dsbSpec[i] > p) p = dsbSpec[i];
    return p;
  }, [dsbSpec]);

  return (
    <section
      id="ssb-concept"
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 sm:p-5 space-y-4"
    >
      {/* Title & Live USB/LSB + Spectrum Mode Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-hairline)]">
        <div className="space-y-1 max-w-2xl">
          <div className="text-[11px] font-mono font-semibold text-[var(--accent-primary)]">
            SECTION 1 · SSB CONCEPT
          </div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Understanding Single Sideband Suppressed Carrier (SSB-SC)
          </h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            Because a real message spectrum M(f) is symmetric, both upper and lower sidebands of DSB-SC carry identical information.
            Removing one sideband cuts required RF bandwidth in half from <span className="font-mono text-[var(--text-primary)]">2W</span> to{' '}
            <span className="font-mono text-[var(--text-primary)]">W</span> while keeping the carrier suppressed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => onUpdate({ sideband: 'usb' })}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                params.sideband === 'usb'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              USB (fc to fc+W)
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ sideband: 'lsb' })}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                params.sideband === 'lsb'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              LSB (fc−W to fc)
            </button>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setSpectrumMode('one-sided')}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                spectrumMode === 'one-sided'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              One-Sided (f ≥ 0)
            </button>
            <button
              type="button"
              onClick={() => setSpectrumMode('two-sided')}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors ${
                spectrumMode === 'two-sided'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Two-Sided (±f)
            </button>
          </div>
        </div>
      </div>

      {/* Animation Controls */}
      <SidebandAnimationControl
        morph={morph}
        setMorph={setMorph}
        sideband={params.sideband}
        methodLabel={methodLabel}
      />

      {/* 3 Synchronized Stages */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Stage 1: Baseband */}
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Stage 1 · Baseband Message
            </span>
            <span className="font-mono text-[11px] text-[var(--accent-primary)]">
              W = {wHz.toFixed(0)} Hz
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            fm = {params.messageFreqHz} Hz, Am = {params.messageAmpV.toFixed(2)} V
          </div>
          <TimePlot
            title="m(t) Time"
            timeAxisSec={tSlice}
            traces={[{ label: 'm(t)', role: 'message', samples: mSlice }]}
            height={145}
          />
          <SpectrumPlot
            title="|M(f)| Spectrum"
            freqHz={freqAxis}
            traces={[{ label: '|M(f)|', role: 'message', magValues: msgSpec }]}
            minFreqHz={msgMinHz}
            maxFreqHz={msgMaxHz}
            bandwidthBracketHz={[0, wHz]}
            height={150}
          />
        </div>

        {/* Stage 2: DSB-SC */}
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Stage 2 · DSB-SC Intermediate
            </span>
            <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
              BW = 2W = {(2 * wHz).toFixed(0)} Hz
            </span>
          </div>
          <div className="text-[11px] overflow-x-auto">
            <MathFormula tex={`s_{\\text{DSB-SC}}(t) = A_c m(t)\\cos(2\\pi f_c t)`} />
          </div>
          <TimePlot
            title="s_DSB-SC(t) Time"
            timeAxisSec={tSlice}
            traces={[{ label: 's_DSB-SC(t)', role: 'carrier', samples: dsbSlice }]}
            height={145}
          />
          <SpectrumPlot
            title="|S_DSB(f)| (fc nulled)"
            freqHz={freqAxis}
            traces={[{ label: '|S_DSB(f)|', role: 'carrier', magValues: dsbSpec }]}
            minFreqHz={rfMinHz}
            maxFreqHz={rfMaxHz}
            bandwidthBracketHz={[Math.max(0, fc - wHz), fc + wHz]}
            annotations={[
              { x: Math.max(0, fc - wHz), y: dsbPeakV * 0.85, label: `fc−W (${(fc - wHz).toFixed(0)})` },
              { x: fc, y: dsbPeakV * 0.25, label: `fc (suppressed)` },
              { x: fc + wHz, y: dsbPeakV * 0.85, label: `fc+W (${(fc + wHz).toFixed(0)})` },
            ]}
            height={150}
          />
        </div>

        {/* Stage 3: SSB-SC */}
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Stage 3 · SSB-SC ({sbLabel}) Output
            </span>
            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
              BW = W = {wHz.toFixed(0)} Hz
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">
            {params.sideband === 'usb'
              ? `Keeps USB (${fc.toFixed(0)} → ${(fc + wHz).toFixed(0)} Hz); removes LSB.`
              : `Keeps LSB (${Math.max(0, fc - wHz).toFixed(0)} → ${fc.toFixed(0)} Hz); removes USB.`}
          </div>
          <TimePlot
            title={`s_${sbLabel}(t) Time`}
            timeAxisSec={tSlice}
            traces={[{ label: `s_${sbLabel}(t)`, role: 'modulated', samples: ssbAnimSlice }]}
            height={145}
          />
          <SpectrumPlot
            title={`|S_${sbLabel}(f)| (${spectrumMode === 'two-sided' ? '±f' : 'f ≥ 0'})`}
            freqHz={freqAxis}
            traces={[
              { label: `|S_${sbLabel}(f)|`, role: 'modulated', magValues: ssbSpecActive },
              { label: 'DSB Ref', role: 'carrier', magValues: dsbSpec, dashed: true },
            ]}
            minFreqHz={rfMinHz}
            maxFreqHz={rfMaxHz}
            bandwidthBracketHz={
              params.sideband === 'usb' ? [fc, fc + wHz] : [Math.max(0, fc - wHz), fc]
            }
            annotations={
              spectrumMode === 'two-sided'
                ? [
                    { x: -(params.sideband === 'usb' ? fc + wHz : fc - wHz), y: dsbPeakV * 0.78, label: '−f mirror' },
                    { x: fc, y: dsbPeakV * 0.22, label: 'fc' },
                    { x: params.sideband === 'usb' ? fc + wHz : Math.max(0, fc - wHz), y: dsbPeakV * 0.78, label: sbLabel },
                  ]
                : [
                    { x: fc, y: dsbPeakV * 0.22, label: 'fc' },
                    {
                      x: params.sideband === 'usb' ? fc + wHz : Math.max(0, fc - wHz),
                      y: dsbPeakV * 0.8,
                      label: params.sideband === 'usb' ? 'fc+W' : 'fc−W',
                    },
                  ]
            }
            height={150}
          />
        </div>
      </div>

      {/* Introductory DSB-SC vs SSB-SC Comparison Table */}
      <div className="overflow-x-auto rounded-md border border-[var(--border-hairline)]">
        <table className="w-full text-xs text-left border-collapse">
          <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
            <tr>
              <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">Property</th>
              <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)]">DSB-SC</th>
              <th className="px-3 py-2 font-semibold border-b border-[var(--border-hairline)] text-[var(--accent-primary)]">
                SSB-SC (Active: {sbLabel})
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)]">
            <tr>
              <td className="px-3 py-1.5 font-medium text-[var(--text-primary)]">Transmitted sidebands</td>
              <td className="px-3 py-1.5 text-[var(--text-secondary)]">Two (LSB + USB)</td>
              <td className="px-3 py-1.5 font-medium text-[var(--text-primary)]">One ({sbLabel} only)</td>
            </tr>
            <tr>
              <td className="px-3 py-1.5 font-medium text-[var(--text-primary)]">Ideal bandwidth</td>
              <td className="px-3 py-1.5 font-mono text-[var(--text-secondary)]">2W = {(2 * wHz).toFixed(0)} Hz</td>
              <td className="px-3 py-1.5 font-mono font-medium text-emerald-700 dark:text-emerald-400">
                W = {wHz.toFixed(0)} Hz (50% saved)
              </td>
            </tr>
            <tr>
              <td className="px-3 py-1.5 font-medium text-[var(--text-primary)]">Carrier</td>
              <td className="px-3 py-1.5 text-[var(--text-secondary)]">Suppressed ({lab.carrierSuppressionDbc.toFixed(0)} dBc)</td>
              <td className="px-3 py-1.5 text-[var(--text-primary)]">Suppressed ({lab.carrierSuppressionDbc.toFixed(0)} dBc)</td>
            </tr>
            <tr>
              <td className="px-3 py-1.5 font-medium text-[var(--text-primary)]">Main advantage</td>
              <td className="px-3 py-1.5 text-[var(--text-secondary)]">Simpler generation (single multiplier)</td>
              <td className="px-3 py-1.5 text-[var(--text-primary)]">2× better spectral bandwidth efficiency</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

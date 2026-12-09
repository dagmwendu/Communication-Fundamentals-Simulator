import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_ANGLE_INTRO_PARAMS,
  evaluateAngleIntroLab,
  type AngleIntroParams,
  type HighlightQuantity,
  type PhasorCarrierMode,
} from '../../engine/angleIntroLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { AngleConceptAndTheorySection } from './intro/AngleConceptAndTheorySection';
import { AngleSourceControlPanel } from './intro/AngleSourceControlPanel';
import { ComparisonAndSpectrumSection } from './intro/ComparisonAndSpectrumSection';
import {
  ConstantEnvelopeAndSweepSection,
  type ParameterSnapshot,
  type SweepTarget,
} from './intro/ConstantEnvelopeAndSweepSection';
import { DeviationMeaningSection } from './intro/DeviationMeaningSection';
import { LiveFormulaSummaryTable } from './intro/LiveFormulaSummaryTable';
import {
  SynchronizedSevenPlotsLab,
  type ZoomPreset,
} from './intro/SynchronizedSevenPlotsLab';

export function PhaseFrequencyModulationPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);

  const [params, setParams] = useState<AngleIntroParams>(() => ({
    ...DEFAULT_ANGLE_INTRO_PARAMS,
  }));
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [phasorMode, setPhasorMode] = useState<PhasorCarrierMode>('fm');
  const [highlightQty, setHighlightQty] = useState<HighlightQuantity>('none');
  const [zoomPreset, setZoomPreset] = useState<ZoomPreset>('message-periods');

  // Shared animation & cursor state (paused by default for crisp initial inspection)
  const [cursorIdx, setCursorIdx] = useState(512);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);

  // Interactive modulation sweep state (Section 9)
  const [sweepTarget, setSweepTarget] = useState<SweepTarget>('fm');
  const [isSweeping, setIsSweeping] = useState(false);

  // Before / After parameter snapshot
  const [snapshot, setSnapshot] = useState<ParameterSnapshot | null>(null);

  // Web Audio playback state for m(t)
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSrcRef = useRef<AudioBufferSourceNode | null>(null);

  const stopAudio = useCallback(() => {
    try {
      audioSrcRef.current?.stop();
    } catch {
      // ignore if already stopped
    }
    audioSrcRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setIsPlayingAudio(false);
  }, []);

  const updateParams = useCallback((patch: Partial<AngleIntroParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleReset = useCallback(() => {
    stopAudio();
    setParams({ ...DEFAULT_ANGLE_INTRO_PARAMS });
    setAudioFileName(null);
    setPhasorMode('fm');
    setHighlightQty('none');
    setZoomPreset('message-periods');
    setCursorIdx(512);
    setIsPlaying(false);
    setSpeedMultiplier(1);
    setSweepTarget('fm');
    setIsSweeping(false);
    setSnapshot(null);
  }, [stopAudio]);

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter, handleReset]);

  useEffect(() => {
    return () => stopAudio();
  }, [stopAudio]);

  const simData = useMemo(() => evaluateAngleIntroLab(params), [params]);

  // Cursor animation loop (only runs when user presses Play)
  useEffect(() => {
    if (!isPlaying) return;
    const stepSamples = Math.max(8, Math.round(32 * speedMultiplier));
    const id = window.setInterval(() => {
      setCursorIdx((prev) => (prev + stepSamples) % simData.sampleCount);
    }, 45);
    return () => window.clearInterval(id);
  }, [isPlaying, speedMultiplier, simData.sampleCount]);

  // Parameter sweep loop (Section 9 Play Sweep)
  useEffect(() => {
    if (!isSweeping) return;
    const id = window.setInterval(() => {
      setParams((prev) => {
        if (sweepTarget === 'kf') {
          const next = prev.kfHzPerV + 80;
          return { ...prev, kfHzPerV: next > 1480 ? 120 : next };
        }
        if (sweepTarget === 'kp') {
          const next = Number((prev.kpRadPerV + 0.2).toFixed(1));
          return { ...prev, kpRadPerV: next > 4.8 ? 0.4 : next };
        }
        if (sweepTarget === 'am') {
          const next = Number((prev.messageAmpV + 0.08).toFixed(2));
          return { ...prev, messageAmpV: next > 1.55 ? 0.25 : next };
        }
        const next = prev.messageFreqHz + 20;
        return { ...prev, messageFreqHz: next > 400 ? 80 : next };
      });
    }, 110);
    return () => window.clearInterval(id);
  }, [isSweeping, sweepTarget]);

  const handleToggleAudio = useCallback(() => {
    if (isPlayingAudio) {
      stopAudio();
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;

    // Resample 2.5 s playable loop from simData.messageSamples at context sample rate
    const outSr = ctx.sampleRate;
    const outLen = Math.round(outSr * 2.5);
    const buf = ctx.createBuffer(1, outLen, outSr);
    const ch = buf.getChannelData(0);
    const src = simData.messageSamples;
    const srcLen = src.length;
    let peak = 1e-6;
    for (let i = 0; i < srcLen; i++) {
      const a = Math.abs(src[i]);
      if (a > peak) peak = a;
    }
    const gainScale = 0.25 / peak;
    for (let i = 0; i < outLen; i++) {
      const t = i / outSr;
      const srcPos = (t * simData.sampleRateHz) % srcLen;
      const idx = Math.floor(srcPos);
      ch[i] = src[idx] * gainScale;
    }

    const node = ctx.createBufferSource();
    node.buffer = buf;
    node.onended = () => {
      setIsPlayingAudio(false);
    };
    node.connect(ctx.destination);
    node.start();
    audioSrcRef.current = node;
    setIsPlayingAudio(true);
  }, [isPlayingAudio, simData.messageSamples, simData.sampleRateHz, stopAudio]);

  const handleCaptureSnapshot = useCallback(() => {
    setSnapshot({
      label: `${params.waveform}, fm=${params.messageFreqHz}Hz, Am=${params.messageAmpV.toFixed(1)}V, kf=${params.kfHzPerV}, kp=${params.kpRadPerV.toFixed(1)}`,
      params: { ...params },
      fmPeakFreqDevHz: simData.metrics.fmPeakFreqDevHz,
      pmPeakFreqDevHz: simData.metrics.pmPeakFreqDevHz,
      fmPeakPhaseDevRad: simData.metrics.fmPeakPhaseDevRad,
      pmPeakPhaseDevRad: simData.metrics.pmPeakPhaseDevRad,
      fmBetaSingleTone: simData.metrics.fmBetaSingleTone,
      pmBetaSingleTone: simData.metrics.pmBetaSingleTone,
      fmBwHz: simData.metrics.fmBwHz,
      pmBwHz: simData.metrics.pmBwHz,
    });
  }, [params, simData.metrics]);

  const handleToggleHighlightQty = useCallback((q: HighlightQuantity) => {
    setHighlightQty((prev) => (prev === q ? 'none' : q));
  }, []);

  const { metrics } = simData;

  // Separate FM & PM Key Readouts (Section 12)
  const readouts: ReadoutItem[] = [
    {
      id: 'fm-freq-dev',
      label: 'FM Peak Freq Deviation ΔfFM',
      measured: metrics.fmPeakFreqDevHz.toFixed(0),
      formula: (params.kfHzPerV * metrics.messagePeakV).toFixed(0),
      unit: 'Hz',
      definition: `kf=${params.kfHzPerV} Hz/V · max|m|=${metrics.messagePeakV.toFixed(2)} V`,
      matchesFormula: Math.abs(metrics.fmPeakFreqDevHz - params.kfHzPerV * metrics.messagePeakV) < 2,
    },
    {
      id: 'pm-freq-dev',
      label: 'PM Peak Freq Deviation ΔfPM',
      measured: metrics.pmPeakFreqDevHz.toFixed(0),
      formula: metrics.isSingleTone
        ? (params.kpRadPerV * params.messageAmpV * params.messageFreqHz).toFixed(0)
        : metrics.pmPeakFreqDevHz.toFixed(0),
      unit: 'Hz',
      definition: metrics.isSingleTone
        ? 'Single-tone kp·Am·fm'
        : '(kp/2π)·max|dm/dt| over window',
      matchesFormula: metrics.isSingleTone
        ? Math.abs(metrics.pmPeakFreqDevHz - params.kpRadPerV * params.messageAmpV * params.messageFreqHz) <=
          Math.max(8, metrics.pmPeakFreqDevHz * 0.03)
        : null,
    },
    {
      id: 'fm-pm-phase',
      label: 'Peak Phase Dev Δφ (FM / PM)',
      measured: `${metrics.fmPeakPhaseDevRad.toFixed(2)} / ${metrics.pmPeakPhaseDevRad.toFixed(2)}`,
      formula: metrics.isSingleTone
        ? `${(metrics.fmBetaSingleTone ?? 0).toFixed(2)} / ${(metrics.pmBetaSingleTone ?? 0).toFixed(2)}`
        : `${metrics.fmPeakPhaseDevRad.toFixed(2)} / ${(params.kpRadPerV * metrics.messagePeakV).toFixed(2)}`,
      unit: 'rad',
      definition: metrics.isSingleTone
        ? 'Single-tone βf = ΔfFM/fm vs βp = kp·Am'
        : 'FM integral over window vs kp·max|m|',
      matchesFormula: metrics.isSingleTone
        ? Math.abs(metrics.fmPeakPhaseDevRad - (metrics.fmBetaSingleTone ?? 0)) < 0.05 &&
          Math.abs(metrics.pmPeakPhaseDevRad - (metrics.pmBetaSingleTone ?? 0)) < 0.05
        : null,
    },
    {
      id: 'const-envelope',
      label: 'Ideal Constant Envelope Ac',
      measured: `${metrics.fmMeasuredPeakV.toFixed(2)} / ${metrics.pmMeasuredPeakV.toFixed(2)}`,
      formula: `${params.carrierAmpV.toFixed(2)} / ${params.carrierAmpV.toFixed(2)}`,
      unit: 'V',
      definition: `FM ripple ${metrics.fmEnvelopeRipplePct.toFixed(2)}%, PM ripple ${metrics.pmEnvelopeRipplePct.toFixed(2)}%`,
      matchesFormula:
        metrics.fmEnvelopeRipplePct < 3.5 && metrics.pmEnvelopeRipplePct < 3.5,
    },
  ];

  const observations = [
    metrics.isSingleTone
      ? `On m(t) = Am cos(2πfm t), FM instantaneous frequency tracks +cos(2πfm t) in phase (ΔfFM = ${metrics.fmPeakFreqDevHz.toFixed(0)} Hz), while PM tracks −sin(2πfm t) (shifted 90°, ΔfPM = ${metrics.pmPeakFreqDevHz.toFixed(0)} Hz).`
      : `On ${params.waveform}, FM frequency tracks m(t) directly while PM frequency tracks dm/dt (finite rise/fall = ${simData.effectiveRiseFallMs.toFixed(2)} ms avoids infinite impulse artifacts).`,
    `Constant envelope verified: FM and PM stay locked at ±Ac = ±${params.carrierAmpV.toFixed(2)} V while information is carried solely in zero-crossing timing and phase angle ψ(t) = 2πfc t + θ0 + φ(t).`,
    `Equivalence & sweeping insight: FM(m(t)) matches PM(∫m) within ${metrics.fmEqPmIntegralErrPct.toFixed(3)}%; changing message frequency fm keeps ΔfFM constant while scaling ΔfPM linearly.`,
  ];

  const visualsAndControls = (
    <div className="space-y-6">
      {/* Top Workspace: Controls beside Introductory Concept, Phasor, PM/FM Theory, Comparison & 7 Synchronized Plots */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-3 xl:sticky xl:top-4">
          <AngleSourceControlPanel
            params={params}
            onUpdateParams={updateParams}
            audioFileName={audioFileName}
            onAudioFileLoaded={(samples, sampleRate, name) => {
              setAudioFileName(name);
              updateParams({
                waveform: 'audio',
                customAudioSamples: samples,
                customAudioSampleRateHz: sampleRate,
              });
            }}
            isPlayingAudio={isPlayingAudio}
            onToggleAudio={handleToggleAudio}
            onCaptureSnapshot={handleCaptureSnapshot}
            onReset={handleReset}
          />
        </div>

        <div className="xl:col-span-9 space-y-6">
          <AngleConceptAndTheorySection
            params={params}
            simData={simData}
            cursorIdx={cursorIdx}
            onCursorIdxChange={(idx) => {
              setIsPlaying(false);
              setCursorIdx(idx);
            }}
            phasorMode={phasorMode}
            onPhasorModeChange={setPhasorMode}
            isPlaying={isPlaying}
            speedMultiplier={speedMultiplier}
            onTogglePlay={() => setIsPlaying((v) => !v)}
            onResetCursor={() => {
              setIsPlaying(false);
              setCursorIdx(0);
            }}
            onSpeedChange={setSpeedMultiplier}
            highlightQty={highlightQty}
            onToggleHighlightQty={handleToggleHighlightQty}
          />

          <SynchronizedSevenPlotsLab
            params={params}
            simData={simData}
            cursorIdx={cursorIdx}
            onCursorIdxChange={(idx) => {
              setIsPlaying(false);
              setCursorIdx(idx);
            }}
            zoomPreset={zoomPreset}
            onZoomPresetChange={setZoomPreset}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((v) => !v)}
            onResetCursor={() => {
              setIsPlaying(false);
              setCursorIdx(0);
            }}
            highlightQty={highlightQty}
            onClearHighlight={() => setHighlightQty('none')}
          />
        </div>
      </div>

      {/* Full-Width Deep Visual Explorations (Sections 7–12) */}
      <DeviationMeaningSection
        params={params}
        simData={simData}
        cursorIdx={cursorIdx}
        isPlaying={isPlaying}
        speedMultiplier={speedMultiplier}
        onTogglePlay={() => setIsPlaying((v) => !v)}
        onResetCursor={() => {
          setIsPlaying(false);
          setCursorIdx(0);
        }}
      />

      <ConstantEnvelopeAndSweepSection
        params={params}
        simData={simData}
        cursorIdx={cursorIdx}
        isPlaying={isPlaying}
        speedMultiplier={speedMultiplier}
        onTogglePlay={() => setIsPlaying((v) => !v)}
        onResetCursor={() => {
          setIsPlaying(false);
          setCursorIdx(0);
        }}
        onUpdateParams={updateParams}
        sweepTarget={sweepTarget}
        onSweepTargetChange={setSweepTarget}
        isSweeping={isSweeping}
        onToggleSweep={() => setIsSweeping((v) => !v)}
        snapshot={snapshot}
        onCaptureSnapshot={handleCaptureSnapshot}
        onClearSnapshot={() => setSnapshot(null)}
      />

      <ComparisonAndSpectrumSection params={params} simData={simData} />

      <LiveFormulaSummaryTable params={params} simData={simData} />
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Angle modulation"
      title="Phase and frequency modulation"
      note="Understand visually and mathematically what FM and PM do to a constant-amplitude carrier: distinguish total instantaneous phase ψ(t) from phase deviation φ(t), compare instantaneous frequency vs message slope and integral, and inspect cycle spacing and zero-crossing timing."
      formulas={[
        { label: 'Carrier', tex: 's(t)=A_c\\cos[\\psi(t)]' },
        { label: 'Phase', tex: '\\psi(t)=2\\pi f_c t+\\theta_0+\\phi(t)' },
        { label: 'FM', tex: '\\phi_{\\text{FM}}(t)=2\\pi k_f\\!\\int m(\\tau)\\,d\\tau,\\; f_{i,\\text{FM}}=f_c+k_f m(t)' },
        { label: 'PM', tex: '\\phi_{\\text{PM}}(t)=k_p m(t),\\; f_{i,\\text{PM}}=f_c+\\frac{k_p}{2\\pi}\\frac{dm}{dt}' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

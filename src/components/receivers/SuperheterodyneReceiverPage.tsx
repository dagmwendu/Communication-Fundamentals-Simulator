import { useEffect, useMemo, useState } from 'react';
import { Pause, Play, RotateCw } from 'lucide-react';
import {
  evaluateSuperheterodyneChain,
  type LoInjectionSide,
} from '../../engine/receivers';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TheoryCurvePlot,
} from '../plots';
import { SignalChainSection } from '../am/SignalChainSection';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';

const DEFAULTS = {
  sourceKind: 'sinusoid' as AmSourceKind,
  messageFreqHz: 240,
  messageAmpV: 1.0,
  tunedCarrierHz: 9000,
  injectionSide: 'high-side' as LoInjectionSide,
  rfSelectivity: 0.35, // deliberately moderate-wide initially so image partial leakage & improvement are immediately tunable!
  ifBandwidthHz: 1400,
  agcEnabled: true,
  noiseRmsV: 0.02,
};

export function SuperheterodyneReceiverPage() {
  const [sourceKind, setSourceKind] = useState<AmSourceKind>(DEFAULTS.sourceKind);
  const [messageFreqHz, setMessageFreqHz] = useState(DEFAULTS.messageFreqHz);
  const [messageAmpV, setMessageAmpV] = useState(DEFAULTS.messageAmpV);
  const [tunedCarrierHz, setTunedCarrierHz] = useState(DEFAULTS.tunedCarrierHz);
  const [injectionSide, setInjectionSide] = useState<LoInjectionSide>(DEFAULTS.injectionSide);
  const [rfSelectivity, setRfSelectivity] = useState(DEFAULTS.rfSelectivity);
  const [ifBandwidthHz, setIfBandwidthHz] = useState(DEFAULTS.ifBandwidthHz);
  const [agcEnabled, setAgcEnabled] = useState(DEFAULTS.agcEnabled);
  const [noiseRmsV, setNoiseRmsV] = useState(DEFAULTS.noiseRmsV);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  // AGC fade/burst animation state
  const [agcAnimating, setAgcAnimating] = useState(false);
  const [agcProgress, setAgcProgress] = useState(1);

  useEffect(() => {
    if (!agcAnimating) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dtSec = Math.min(0.05, (now - last) / 1000);
      last = now;
      setAgcProgress((prev) => {
        const next = prev + dtSec * 0.28;
        if (next >= 1) {
          setAgcAnimating(false);
          return 1;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [agcAnimating]);

  const simData = useMemo(
    () =>
      evaluateSuperheterodyneChain({
        sourceKind,
        messageFreqHz,
        messageAmpV,
        tunedCarrierHz,
        injectionSide,
        rfSelectivity,
        ifBandwidthHz,
        agcEnabled,
        noiseRmsV,
        customAudioSamples: customAudio?.samples ?? null,
      }),
    [
      sourceKind,
      messageFreqHz,
      messageAmpV,
      tunedCarrierHz,
      injectionSide,
      rfSelectivity,
      ifBandwidthHz,
      agcEnabled,
      noiseRmsV,
      customAudio,
    ],
  );

  const { playingTarget, togglePlay, stop } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb: 2,
    noiseRmsV: noiseRmsV + simData.measuredImageLeakageRatio * 0.45,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const handleReset = () => {
    stop();
    setSourceKind(DEFAULTS.sourceKind);
    setMessageFreqHz(DEFAULTS.messageFreqHz);
    setMessageAmpV(DEFAULTS.messageAmpV);
    setTunedCarrierHz(DEFAULTS.tunedCarrierHz);
    setInjectionSide(DEFAULTS.injectionSide);
    setRfSelectivity(DEFAULTS.rfSelectivity);
    setIfBandwidthHz(DEFAULTS.ifBandwidthHz);
    setAgcEnabled(DEFAULTS.agcEnabled);
    setNoiseRmsV(DEFAULTS.noiseRmsV);
    setAgcAnimating(false);
    setAgcProgress(1);
  };

  const antStage = simData.stages[0];
  const rfStage = simData.stages[1];
  const mixerStage = simData.stages[2];
  const ifStage = simData.stages[3];

  // Scaled RF preselector overlay curve for visual clarity on the Antenna vs RF spectrum
  const scaledRfFilter = useMemo(() => {
    const out = new Float32Array(simData.rfFilterCurveMag.length);
    for (let i = 0; i < out.length; i++) out[i] = simData.rfFilterCurveMag[i] * 1.15;
    return out;
  }, [simData.rfFilterCurveMag]);

  const agcSlice = useMemo(() => {
    const end = Math.max(4, Math.round(simData.agcTimeMs.length * agcProgress));
    return {
      t: simData.agcTimeMs.slice(0, end),
      rf: simData.agcRfEnvelopeV.slice(0, end),
      withAgc: simData.agcIfWithGainV.slice(0, end),
      noAgc: simData.agcIfNoGainV.slice(0, end),
      curGainDb: simData.agcGainDb[Math.max(0, end - 1)] ?? 0,
    };
  }, [simData, agcProgress]);

  const imgLeakPct = Math.min(100, simData.measuredImageLeakageRatio * 100);
  const formulaLoHz =
    injectionSide === 'high-side'
      ? tunedCarrierHz + simData.ifFreqHz
      : Math.max(1000, tunedCarrierHz - simData.ifFreqHz);
  const formulaImgHz =
    injectionSide === 'high-side'
      ? tunedCarrierHz + 2 * simData.ifFreqHz
      : Math.max(500, tunedCarrierHz - 2 * simData.ifFreqHz);

  const readouts: ReadoutItem[] = [
    {
      id: 'tuned-fc',
      label: 'Tuned Frequency fc (LO)',
      measured: `${tunedCarrierHz}`,
      formula: `${tunedCarrierHz} (LO ${formulaLoHz})`,
      unit: 'Hz',
      definition: `${injectionSide === 'high-side' ? 'High-side' : 'Low-side'} LO shifts fc to fixed fIF = ${simData.ifFreqHz} Hz`,
      matchesFormula: simData.loFreqHz === formulaLoHz,
    },
    {
      id: 'image-freq',
      label: 'Image Frequency / Rejection',
      measured: `${simData.imageFreqHz} Hz (${simData.imageRejectionDb.toFixed(1)} dB)`,
      formula: `${formulaImgHz} Hz (${simData.formulaImageRejectionDb.toFixed(1)} dB)`,
      unit: '',
      definition: `f_img = fc ${injectionSide === 'high-side' ? '+' : '−'} 2·fIF; ${imgLeakPct.toFixed(0)}% image amplitude at IF`,
      matchesFormula: Math.abs(simData.imageRejectionDb - simData.formulaImageRejectionDb) < 3.5,
      toleranceNote: 'Multi-station spectral overlap shifts effective rejection',
    },
    {
      id: 'if-bw',
      label: 'Bandwidth at the IF',
      measured: `${ifBandwidthHz}`,
      formula: `${ifBandwidthHz}`,
      unit: 'Hz',
      definition: '6th-order sharp IF passband centered at fixed 4000 Hz',
      matchesFormula: true,
    },
    {
      id: 'out-snr',
      label: 'Output SNR',
      measured: `${simData.outputSnrDb.toFixed(1)}`,
      formula: `${simData.ifSnrDb.toFixed(1)}`,
      unit: 'dB',
      definition: `Audio SNR vs IF SNR (signal vs leaked image + noise in ${ifBandwidthHz} Hz IF BW)`,
      matchesFormula: Math.abs(simData.outputSnrDb - simData.ifSnrDb) < 6.5,
      toleranceNote: 'Envelope detector tracks IF carrier + image interference',
    },
  ];

  const observations = [
    `Tuning to fc = ${tunedCarrierHz} Hz slides the local oscillator to fLO = ${simData.loFreqHz} Hz (${injectionSide}), placing the wanted station cleanly at fixed fIF = ${simData.ifFreqHz} Hz.`,
    rfSelectivity < 0.55
      ? `Wide RF selectivity (${(simData.rfFilterBandwidthHz / 1000).toFixed(1)} kHz BW) lets the image station at ${simData.imageFreqHz} Hz leak through (${imgLeakPct.toFixed(0)}% amplitude) right onto fIF = ${simData.ifFreqHz} Hz!`
      : `Sharp RF selectivity (${simData.imageRejectionDb.toFixed(1)} dB image rejection) suppresses the ${simData.imageFreqHz} Hz image station before the mixer ever sees it.`,
    `In the gain-control step response, a −12 dB RF fade and +6.4 dB station burst are compressed back to a steady 1.0 V IF envelope (${agcSlice.curGainDb >= 0 ? '+' : ''}${agcSlice.curGainDb.toFixed(1)} dB AGC gain).`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4">
        <SignalSourceCard
          sourceKind={sourceKind}
          onSourceKindChange={setSourceKind}
          messageFreqHz={messageFreqHz}
          onMessageFreqChange={setMessageFreqHz}
          messageAmpV={messageAmpV}
          onMessageAmpChange={setMessageAmpV}
          playingTarget={playingTarget}
          onTogglePlay={togglePlay}
          onAudioFileLoaded={(samples, sampleRate, name) =>
            setCustomAudio({ samples, sampleRate, name })
          }
          audioFileName={customAudio?.name ?? null}
          freqMinHz={120}
          freqMaxHz={440}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Superheterodyne tuning &amp; RF/IF
            </h2>
            <span className="text-[11px] font-mono text-[var(--accent-primary)] shrink-0 whitespace-nowrap">
              fIF = 4.0 kHz
            </span>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Tuning dial (fc)</span>
              <span className="font-mono tabular-nums font-medium">{tunedCarrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={injectionSide === 'low-side' ? 9500 : 6500}
              max={15000}
              step={500}
              value={tunedCarrierHz}
              onChange={(e) => setTunedCarrierHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
              <span>fLO: {simData.loFreqHz} Hz</span>
              <span>fimg: {simData.imageFreqHz} Hz</span>
            </div>
          </label>

          <div>
            <span className="block text-xs text-[var(--text-secondary)] mb-1.5">
              LO injection side
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setInjectionSide('high-side')}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  injectionSide === 'high-side'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                High-side (fc + fIF)
              </button>
              <button
                type="button"
                onClick={() => {
                  setInjectionSide('low-side');
                  if (tunedCarrierHz < 9500) setTunedCarrierHz(14000);
                }}
                className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  injectionSide === 'low-side'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Low-side (fc − fIF)
              </button>
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">RF preselector selectivity</span>
              <span className="font-mono tabular-nums font-medium">
                {rfSelectivity < 0.45 ? 'Wide' : rfSelectivity > 0.75 ? 'Sharp' : 'Medium'} ({(simData.rfFilterBandwidthHz / 1000).toFixed(1)} kHz)
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1.0}
              step={0.05}
              value={rfSelectivity}
              onChange={(e) => setRfSelectivity(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">IF filter bandwidth</span>
              <span className="font-mono tabular-nums font-medium">{ifBandwidthHz} Hz</span>
            </div>
            <input
              type="range"
              min={500}
              max={3600}
              step={100}
              value={ifBandwidthHz}
              onChange={(e) => setIfBandwidthHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="flex items-center justify-between pt-0.5">
            <span className="text-xs text-[var(--text-secondary)]">Automatic gain control (AGC)</span>
            <button
              type="button"
              onClick={() => setAgcEnabled((v) => !v)}
              className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors ${
                agcEnabled
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {agcEnabled ? 'AGC ON' : 'AGC OFF'}
            </button>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel noise σn</span>
              <span className="font-mono tabular-nums font-medium">{noiseRmsV.toFixed(3)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.15}
              step={0.005}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        {/* Multi-station RF Band & Image Frequency Leakage */}
        <SpectrumPlot
          title="RF Band, Sliding LO & Image Leakage"
          freqHz={antStage.freqHz}
          traces={[
            { label: 'Antenna band', role: 'carrier', magValues: antStage.magV },
            { label: 'After RF filter', role: 'modulated', magValues: rfStage.magV },
            { label: 'RF passband shape', role: 'theory', magValues: scaledRfFilter, dashed: true },
          ]}
          minFreqHz={0}
          maxFreqHz={26000}
          bandwidthBracketHz={[
            Math.max(0, tunedCarrierHz - simData.rfFilterBandwidthHz / 2),
            Math.min(26000, tunedCarrierHz + simData.rfFilterBandwidthHz / 2),
          ]}
          annotations={[
            { x: tunedCarrierHz, y: 1.0, label: `fc=${(tunedCarrierHz / 1000).toFixed(1)}k` },
            { x: simData.loFreqHz, y: 0.45, label: `fLO=${(simData.loFreqHz / 1000).toFixed(1)}k` },
            { x: simData.imageFreqHz, y: 0.92, label: `IMG=${(simData.imageFreqHz / 1000).toFixed(1)}k` },
          ]}
          height={235}
        />

        {/* Mixer -> Fixed IF Landing + Gain Control Animation */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SpectrumPlot
            title="Mixer Output at Fixed fIF"
            freqHz={mixerStage.freqHz}
            traces={[
              { label: 'Mixer products', role: 'carrier', magValues: mixerStage.magV },
              { label: 'Sharp IF output', role: 'modulated', magValues: ifStage.magV },
            ]}
            minFreqHz={0}
            maxFreqHz={16000}
            bandwidthBracketHz={[
              Math.max(0, simData.ifFreqHz - ifBandwidthHz / 2),
              simData.ifFreqHz + ifBandwidthHz / 2,
            ]}
            annotations={[
              { x: simData.ifFreqHz, y: 0.85, label: `fIF=${(simData.ifFreqHz / 1000).toFixed(1)}k` },
            ]}
            height={225}
          />

          <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                AGC Fade &amp; Burst Stabilization
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (agcProgress >= 0.99) setAgcProgress(0.06);
                    setAgcAnimating((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
                >
                  {agcAnimating ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      <span>Animate</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAgcProgress(0.06);
                    setAgcAnimating(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  <span>Replay</span>
                </button>
              </div>
            </div>
            <TheoryCurvePlot
              title="AGC IF Level vs Input"
              xLabel="Time (ms)"
              yLabel="Envelope (V)"
              xUnit="ms"
              yUnit="V"
              series={[
                { label: 'AGC IF output', role: 'recovered', x: agcSlice.t, y: agcSlice.withAgc },
                { label: 'Without AGC', role: 'noise', x: agcSlice.t, y: agcSlice.noAgc, dashed: true },
              ]}
              xRange={[0, 50]}
              yRange={[0, 2.5]}
              kneeAnnotation={{
                x: agcSlice.t[Math.max(0, agcSlice.t.length - 1)] ?? 0,
                y: agcSlice.withAgc[Math.max(0, agcSlice.withAgc.length - 1)] ?? 1,
                label: `Gain ${agcSlice.curGainDb >= 0 ? '+' : ''}${agcSlice.curGainDb.toFixed(1)} dB`,
              }}
              height={185}
            />
          </div>
        </div>

        <OriginalVsRecoveredPlot
          title="Original vs Recovered Audio"
          timeAxisSec={simData.timeAxisSec.slice(0, 1400)}
          originalSamples={simData.messageSamples.slice(0, 1400)}
          recoveredSamples={simData.recoveredSamples.slice(0, 1400)}
          height={200}
        />
      </div>
    </div>
  );

  const chainSection = (
    <SignalChainSection
      title="Whole Superheterodyne Chain (Antenna → RF Filter → Mixer + LO → IF Filter → Detector → Audio)"
      stages={simData.stages}
      maxSpecFreqHz={24000}
      defaultSelectedId="sh-mix"
    />
  );

  return (
    <PageTemplate
      groupLabel="Receivers"
      title="Superheterodyne receiver"
      note="Every tuned station is mixed down to one fixed intermediate frequency (fIF) so a single sharp filter selects the channel. Without strong RF preselection, the image station also converts onto fIF."
      formulas={[
        { label: 'LO', tex: 'f_{\\text{LO}} = f_c \\pm f_{\\text{IF}}' },
        { label: 'Image', tex: 'f_{\\text{img}} = f_c \\pm 2f_{\\text{IF}}' },
        { label: 'IF', tex: 'f_{\\text{IF}} = |f_{\\text{RF}} - f_{\\text{LO}}|' },
      ]}
      visualsAndControls={visualsAndControls}
      chainSection={chainSection}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

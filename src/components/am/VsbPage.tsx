import { useEffect, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  computeStageSpectrum,
  evaluateVsbChain,
  type AmSourceKind,
} from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  TheoryCurvePlot,
} from '../plots';
import { BlockFlowExplorer, type BlockFlowNode } from './BlockFlowExplorer';
import { SignalSourceCard } from './SignalSourceCard';
import { useChainAudio } from './useChainAudio';

export function VsbPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [sourceKind, setSourceKind] = useState<AmSourceKind>('pulse');
  const [videoMode, setVideoMode] = useState(true);
  const [messageFreqHz, setMessageFreqHz] = useState(140);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.5);
  const [carrierHz, setCarrierHz] = useState(4800);
  const [vestigeFrac, setVestigeFrac] = useState(0.22);
  const [symmetrySkew, setSymmetrySkew] = useState(0.0);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.03);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setSourceKind('pulse');
    setVideoMode(true);
    setMessageFreqHz(140);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.5);
    setCarrierHz(4800);
    setVestigeFrac(0.22);
    setSymmetrySkew(0.0);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.03);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  const simData = useMemo(() => {
    return evaluateVsbChain({
      sourceKind,
      videoMode,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      vestigeFrac,
      symmetrySkew,
      attenuationDb,
      noiseRmsV,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    sourceKind,
    videoMode,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    vestigeFrac,
    symmetrySkew,
    attenuationDb,
    noiseRmsV,
    customAudio,
  ]);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    clippingSeverity: Math.abs(symmetrySkew) * 0.9,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const intermediateSpecs = useMemo(() => {
    const sr = simData.sampleRateHz;
    return {
      carrierSpec: computeStageSpectrum(simData.carrierSamples, sr),
      dsbSpec: computeStageSpectrum(simData.dsbPreFilterSamples, sr),
    };
  }, [simData.carrierSamples, simData.dsbPreFilterSamples, simData.sampleRateHz]);

  const msgStage = simData.stages[0];
  const modStage = simData.stages[1];
  const chStage = simData.stages[2];
  const mixStage = simData.stages[3];
  const outStage = simData.stages[4];

  const inFormulaRange =
    simData.transmissionBwHz >= simData.formulaBwRangeHz[0] * 0.96 &&
    simData.transmissionBwHz <= simData.formulaBwRangeHz[1] * 1.12;
  const oddSymmetryHolds = simData.symmetryMaxErrorPct < 2.5;

  const rfSliceCount = Math.min(msgStage.timeAxisSec.length, Math.round(simData.sampleRateHz * 0.0065));
  const fullSliceCount = Math.min(msgStage.timeAxisSec.length, 1200);
  const msgBwApproxHz = simData.transmissionBwHz / (1 + vestigeFrac);
  const vestigeHz = simData.transmissionBwHz - msgBwApproxHz;

  const blocks: BlockFlowNode[] = useMemo(() => {
    return [
      {
        id: 'vsb-inputs',
        section: 'modulator',
        diagramTitle: 'Block 1 · Sources',
        diagramSymbol: videoMode ? 'm+DC & cos' : 'm(t) & Ac cos',
        outputWireLabel: 'm(t), c(t)',
        blockTitle: 'Message m(t) (with Video DC Pedestal) & Carrier c(t)',
        ioSummary: `Baseband W ≈ ${msgBwApproxHz.toFixed(0)} Hz${videoMode ? ' + DC pedestal' : ''}, Carrier fc = ${carrierHz} Hz`,
        explanation:
          'Television & wideband pulse messages contain strong DC and very low-frequency energy that brick-wall SSB filters would slice off. Starting with m(t) and c(t), we preserve DC cleanly via a shaped vestigial filter.',
        liveEffectNote: videoMode
          ? `Video sync pulse + DC pedestal enabled (W ≈ ${msgBwApproxHz.toFixed(0)} Hz) feeding multiplier with Ac = ${carrierAmpV.toFixed(2)} V at fc = ${carrierHz} Hz.`
          : `Zero-mean message (W ≈ ${msgBwApproxHz.toFixed(0)} Hz) with carrier Ac = ${carrierAmpV.toFixed(2)} V at fc = ${carrierHz} Hz.`,
        statusLabel: videoMode ? 'DC pedestal active' : 'Baseband ready',
        statusTone: 'nominal',
        formulaTex: 'm(t),\\quad c(t)=A_c\\cos(2\\pi f_c t)',
        timeAxisSec: msgStage.timeAxisSec,
        timeTraces: [
          { label: 'Carrier c(t)', role: 'carrier', samples: simData.carrierSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Inputs: m(t) & Carrier c(t)',
        specPlotTitle: 'Input Spectra: |M|, |C|',
        freqHz: msgStage.freqHz,
        specTraces: [
          { label: '|M(f)| (with DC)', role: 'message', magValues: msgStage.magV },
          { label: '|C(f)| (fc)', role: 'carrier', magValues: intermediateSpecs.carrierSpec.magV },
        ],
        specMaxFreqHz: carrierHz + 1800,
      },
      {
        id: 'vsb-dsb',
        section: 'modulator',
        diagramTitle: 'Block 2 · Multiplier',
        diagramSymbol: 'm(t) × c(t)',
        outputWireLabel: 's_DSB(t)',
        blockTitle: 'Product Modulator Output s_DSB(t) (Pre-Filter)',
        ioSummary: 'Inputs: m(t), c(t) → Product Multiplier (×) → Output: s_DSB(t)',
        explanation:
          'Shifts m(t) symmetrically to both sidebands (fc − W to fc + W), requiring 2W bandwidth before the asymmetric VSB shaping filter trims the lower sideband.',
        liveEffectNote: `Pre-filter DSB-SC occupies 2W ≈ ${(2 * msgBwApproxHz).toFixed(0)} Hz centered on fc = ${carrierHz} Hz.`,
        statusLabel: 'Full 2W pre-filter',
        statusTone: 'nominal',
        formulaTex: 's_{\\text{DSB}}(t) = A_c m(t)\\cos(2\\pi f_c t)',
        timeAxisSec: msgStage.timeAxisSec,
        timeTraces: [
          { label: 'DSB-SC Pre-Filter', role: 'carrier', samples: simData.dsbPreFilterSamples },
          { label: 'Message m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Pre-Filter DSB-SC Output',
        specPlotTitle: 'DSB-SC Spectrum |S_DSB|',
        freqHz: intermediateSpecs.dsbSpec.freqHz,
        specTraces: [
          { label: '|S_DSB(f)| (fc ± W)', role: 'carrier', magValues: intermediateSpecs.dsbSpec.magV },
        ],
        specMinFreqHz: Math.max(0, carrierHz - 1800),
        specMaxFreqHz: carrierHz + 1800,
        bandwidthBracketHz: [Math.max(0, carrierHz - msgBwApproxHz), carrierHz + msgBwApproxHz],
      },
      {
        id: 'vsb-mod',
        section: 'modulator',
        diagramTitle: 'Block 3 · VSB Filter',
        diagramSymbol: `H_VSB (fv=${(vestigeFrac * 100).toFixed(0)}%)`,
        outputWireLabel: 's_VSB(t)',
        blockTitle: 'Vestigial-Sideband Shaping Filter Output s_VSB(t)',
        ioSummary: `Input: s_DSB(t) → Asymmetric Filter H_VSB(f) → Output: s_VSB(t) (BT = ${simData.transmissionBwHz.toFixed(0)} Hz)`,
        explanation:
          'Passes the full upper sideband plus a smooth partial lower vestige of width fv, rejecting frequencies below fc − fv. As long as H(fc−f) + H(fc+f) = 1 across the vestige, the missing upper-edge weight is exactly compensated by the lower vestige.',
        liveEffectNote: oddSymmetryHolds
          ? `Odd symmetry holds (error ${simData.symmetryMaxErrorPct.toFixed(1)}%): BT = W + fv = ${simData.transmissionBwHz.toFixed(0)} Hz.`
          : `SYMMETRY SKEW (${symmetrySkew >= 0 ? '+' : ''}${symmetrySkew.toFixed(2)}): error reaches ${simData.symmetryMaxErrorPct.toFixed(1)}%, distorting DC & pulse edges!`,
        statusLabel: oddSymmetryHolds
          ? `Odd symmetry OK`
          : `Skew error ${simData.symmetryMaxErrorPct.toFixed(1)}%`,
        statusTone: oddSymmetryHolds ? 'nominal' : 'warning',
        formulaTex: 'H(f_c - f) + H(f_c + f) = 1,\\quad B_T = W + f_v',
        timeAxisSec: modStage.timeAxisSec,
        timeTraces: [
          { label: 'VSB s_VSB(t)', role: 'modulated', samples: simData.vsbModSamples },
          { label: 'DSB Pre-Filter', role: 'theory', samples: simData.dsbPreFilterSamples, dashed: true },
        ],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'VSB Modulated s_VSB(t)',
        specPlotTitle: 'VSB vs DSB-SC Spectrum',
        freqHz: modStage.freqHz,
        specTraces: [
          { label: '|S_VSB(f)|', role: 'modulated', magValues: modStage.magV },
          { label: '|S_DSB(f)|', role: 'theory', magValues: intermediateSpecs.dsbSpec.magV, dashed: true },
        ],
        specMinFreqHz: Math.max(0, carrierHz - 1800),
        specMaxFreqHz: carrierHz + 1800,
        bandwidthBracketHz: [Math.max(0, carrierHz - vestigeHz), carrierHz + msgBwApproxHz],
        extraVisual: (
          <TheoryCurvePlot
            title="VSB Filter H_VSB(f)"
            xLabel="Frequency (Hz)"
            yLabel="Filter Gain |H(f)|"
            xUnit="Hz"
            yUnit=""
            series={[
              {
                label: '|H_VSB(f)|',
                role: 'modulated',
                x: simData.filterFreqHz,
                y: simData.filterMag,
              },
            ]}
            xRange={[
              simData.filterFreqHz[0] ?? carrierHz - 1000,
              simData.filterFreqHz[simData.filterFreqHz.length - 1] ?? carrierHz + 1200,
            ]}
            yRange={[0, 1.15]}
            kneeAnnotation={{
              x: carrierHz,
              y:
                simData.filterMag[
                  simData.filterFreqHz.findIndex((f) => f >= carrierHz)
                ] ?? 0.5,
              label: `H(fc)=${(
                simData.filterMag[simData.filterFreqHz.findIndex((f) => f >= carrierHz)] ?? 0.5
              ).toFixed(2)}`,
            }}
            height={200}
          />
        ),
        secondaryVisual: (
          <TheoryCurvePlot
            title="Odd Symmetry H(−)+H(+)"
            xLabel="Offset f from fc (Hz)"
            yLabel="Complementary Sum"
            xUnit="Hz"
            yUnit=""
            series={[
              {
                label: 'H(fc−f) + H(fc+f)',
                role: oddSymmetryHolds ? 'recovered' : 'noise',
                x: simData.sumCheckFreqHz,
                y: simData.foldedSum,
              },
              {
                label: 'Ideal 1.0',
                role: 'theory',
                x: simData.sumCheckFreqHz,
                y: simData.idealUnity,
                dashed: true,
              },
            ]}
            xRange={[0, simData.sumCheckFreqHz[simData.sumCheckFreqHz.length - 1] ?? 200]}
            yRange={[0, 1.8]}
            height={200}
          />
        ),
      },
      {
        id: 'vsb-ch',
        section: 'channel',
        diagramTitle: 'Channel + Rx BPF',
        diagramSymbol: `-${attenuationDb.toFixed(0)}dB + n(t)`,
        outputWireLabel: 'r(t)',
        blockTitle: 'Channel & Receiver Passband Filter r(t)',
        ioSummary: `Input: s_VSB(t) → −${attenuationDb.toFixed(1)} dB, σn=${noiseRmsV.toFixed(2)} V → Output: r(t)`,
        explanation:
          'Applies channel path attenuation and additive noise, then passes the [fc − fv, fc + W] VSB band to the synchronous mixer.',
        liveEffectNote:
          noiseRmsV > 1e-6
            ? `Channel SNR = ${simData.channelSnrDb.toFixed(1)} dB in passband W + fv = ${simData.transmissionBwHz.toFixed(0)} Hz.`
            : 'Noise-free channel.',
        formulaTex: 'r(t) = \\alpha\\,s_{\\text{VSB}}(t) + n_{\\text{BPF}}(t)',
        timeAxisSec: chStage.timeAxisSec,
        timeTraces: [{ label: 'Received VSB r(t)', role: 'noise', samples: simData.rxRfSamples }],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Received VSB r(t)',
        specPlotTitle: 'Received Spectrum |R(f)|',
        freqHz: chStage.freqHz,
        specTraces: [{ label: '|R(f)|', role: 'noise', magValues: chStage.magV }],
        specMinFreqHz: Math.max(0, carrierHz - 1800),
        specMaxFreqHz: carrierHz + 1800,
      },
      {
        id: 'vsb-mix',
        section: 'demodulator',
        diagramTitle: 'Demod 1 · Mixer',
        diagramSymbol: 'r(t) × 4cos(ωct)',
        outputWireLabel: 'v_mix(t)',
        blockTitle: 'Coherent LO Mixer Output v_mix(t) (Baseband & 2fc)',
        ioSummary: 'Inputs: r(t), Sync LO 4cos(2πfct) → Mixer (×) → Output: v_mix(t)',
        explanation:
          'Down-converts both the full upper sideband and the lower vestige to baseband, where complementary frequencies fold onto each other and sum via H(fc−f)+H(fc+f) = 1, plus a 2fc image term.',
        liveEffectNote: `Pre-LPF spectrum visibly shows BOTH the folded baseband around 0 Hz AND the double-frequency 2fc term near ${carrierHz * 2} Hz.`,
        statusLabel: 'Folded vestige + 2fc',
        statusTone: 'nominal',
        formulaTex: 'v_{\\text{mix}}(t)=\\frac{4}{A_c\\alpha}r(t)\\cos(2\\pi f_c t)',
        timeAxisSec: mixStage.timeAxisSec,
        timeTraces: [{ label: 'Mixer out v_mix(t)', role: 'carrier', samples: simData.mixedPreLpfSamples }],
        rfSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'rf',
        timePlotTitle: 'Pre-LPF Mixer v_mix(t)',
        specPlotTitle: 'Mixer (0 Hz & 2fc)',
        freqHz: mixStage.freqHz,
        specTraces: [
          { label: 'Pre-LPF |V_mix(f)|', role: 'carrier', magValues: mixStage.magV },
          { label: 'Post-LPF |M̂(f)|', role: 'recovered', magValues: outStage.magV },
        ],
        specMaxFreqHz: carrierHz * 2.3,
      },
      {
        id: 'vsb-out',
        section: 'demodulator',
        diagramTitle: 'Demod 2 · LPF',
        diagramSymbol: 'LPF → m̂(t)',
        outputWireLabel: 'm̂(t)',
        blockTitle: 'Low-Pass Filter Output m̂(t) (DC Pedestal & Pulse Recovery)',
        ioSummary: 'Input: v_mix(t) → Baseband LPF (rejects 2fc) → Output: m̂(t)',
        explanation:
          'Removes the 2fc product term. If odd symmetry around fc holds (skew = 0), both the pulse transitions and the DC pedestal match the original message cleanly.',
        liveEffectNote: oddSymmetryHolds
          ? 'Exact pulse & DC pedestal recovery verified (odd symmetry error < 2.5%).'
          : `Filter skew (${symmetrySkew >= 0 ? '+' : ''}${symmetrySkew.toFixed(2)}) upsets H(fc)=0.5, tilting/shifting the recovered DC pedestal and pulse baseline!`,
        statusLabel: oddSymmetryHolds ? 'DC pedestal faithful' : 'Baseline distorted',
        statusTone: oddSymmetryHolds ? 'nominal' : 'warning',
        formulaTex: '\\hat{M}(f) \\propto M(f)\\!\\left[H(f_c-f)+H(f_c+f)\\right]',
        timeAxisSec: outStage.timeAxisSec,
        timeTraces: [
          { label: 'Recovered m̂(t)', role: 'recovered', samples: simData.recoveredSamples },
          { label: 'Original m(t)', role: 'message', samples: simData.messageSamples, dashed: true },
        ],
        rfSliceCount: fullSliceCount,
        basebandSliceCount: fullSliceCount,
        defaultZoom: 'baseband',
        timePlotTitle: 'Recovered m̂(t) vs m(t)',
        specPlotTitle: 'LPF Spectrum |M̂(f)|',
        freqHz: outStage.freqHz,
        specTraces: [
          { label: '|M̂(f)|', role: 'recovered', magValues: outStage.magV },
          { label: '|M(f)| orig', role: 'message', magValues: msgStage.magV, dashed: true },
        ],
        specMaxFreqHz: Math.max(900, simData.transmissionBwHz * 2),
        extraVisual: (
          <OriginalVsRecoveredPlot
            title="VSB DC"
            timeAxisSec={msgStage.timeAxisSec.slice(0, fullSliceCount)}
            originalSamples={simData.messageSamples.slice(0, fullSliceCount)}
            recoveredSamples={simData.recoveredSamples.slice(0, fullSliceCount)}
            height={200}
          />
        ),
      },
    ];
  }, [
    simData,
    intermediateSpecs,
    msgStage,
    modStage,
    chStage,
    mixStage,
    outStage,
    videoMode,
    carrierHz,
    carrierAmpV,
    vestigeFrac,
    symmetrySkew,
    oddSymmetryHolds,
    attenuationDb,
    noiseRmsV,
    rfSliceCount,
    fullSliceCount,
    msgBwApproxHz,
    vestigeHz,
  ]);

  const readouts: ReadoutItem[] = [
    {
      id: 'bw',
      label: 'VSB Bandwidth BT = W + fv',
      measured: simData.transmissionBwHz.toFixed(0),
      formula: `${simData.formulaBwRangeHz[0].toFixed(0)}–${simData.formulaBwRangeHz[1].toFixed(0)}`,
      unit: 'Hz',
      definition: `Vestige fv = ${(vestigeFrac * 100).toFixed(0)}% of W (~1.1W to 1.25W)`,
      matchesFormula: inFormulaRange,
      toleranceNote: !inFormulaRange ? `Vestige fraction is ${(vestigeFrac * 100).toFixed(0)}% of W` : undefined,
    },
    {
      id: 'power',
      label: 'Transmitted VSB Power',
      measured: simData.totalTxPowerW.toFixed(3),
      formula: simData.totalTxPowerW.toFixed(3),
      unit: 'W',
      definition: 'Passband RMS² across vestige + upper sideband',
      matchesFormula: null,
    },
    {
      id: 'snr',
      label: 'Coherent VSB Output SNR',
      measured: noiseRmsV > 1e-6 ? simData.outputSnrDb.toFixed(1) : '∞',
      formula: noiseRmsV > 1e-6 ? simData.channelSnrDb.toFixed(1) : '∞',
      unit: 'dB',
      definition: 'Baseband SNR vs channel SNR in passband W + fv',
      matchesFormula: null,
    },
    {
      id: 'symmetry',
      label: 'Vestigial Symmetry Error',
      measured: simData.symmetryMaxErrorPct.toFixed(1),
      formula: '0.0',
      unit: '%',
      definition: 'Max |H(fc − f) + H(fc + f) − 1| across vestige (index 1.00)',
      matchesFormula: oddSymmetryHolds,
      toleranceNote: !oddSymmetryHolds ? 'Asymmetric filter distorts DC & low-f pulse' : undefined,
    },
  ];

  const observations = [
    oddSymmetryHolds
      ? `H(fc − f) + H(fc + f) = 1.0 holds within ${simData.symmetryMaxErrorPct.toFixed(1)}%: the partial lower vestige complements the attenuated upper edge so DC pedestals recover cleanly.`
      : `Filter symmetry skew (${symmetrySkew >= 0 ? '+' : ''}${symmetrySkew.toFixed(2)}) creates a ${simData.symmetryMaxErrorPct.toFixed(1)}% complementary error around fc, visibly distorting the recovered pulse and DC pedestal.`,
    `A gradual vestige of ${(vestigeFrac * 100).toFixed(0)}% W yields BT = ${simData.transmissionBwHz.toFixed(0)} Hz—saving nearly half the spectrum vs DSB-SC without requiring an unrealizable brick-wall filter.`,
    videoMode
      ? `Video-like sync pulse + DC pedestal stays faithful across coherent VSB detection whenever odd symmetry around fc = ${carrierHz} Hz is preserved.`
      : `Switch back to the video pulse preset at any time to verify DC pedestal preservation across the vestigial rolloff.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4 xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto xl:pr-1">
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
          videoMode={videoMode}
          onVideoModeChange={setVideoMode}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              VSB Filter Shape &amp; Channel
            </h2>
            {Math.abs(symmetrySkew) > 0.01 && (
              <button
                type="button"
                onClick={() => setSymmetrySkew(0)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--accent-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Restore odd symmetry</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setVestigeFrac(0.22);
                setSymmetrySkew(0);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Ideal VSB
            </button>
            <button
              type="button"
              onClick={() => setSymmetrySkew(-0.45)}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Skew −0.45
            </button>
            <button
              type="button"
              onClick={() => {
                setVestigeFrac(0.35);
                setSymmetrySkew(0);
              }}
              className="px-1.5 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Wide 35% W
            </button>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Vestige width fv / W</span>
              <span className="font-mono tabular-nums font-medium">
                {(vestigeFrac * 100).toFixed(0)}% W
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={0.35}
              step={0.01}
              value={vestigeFrac}
              onChange={(e) => setVestigeFrac(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Filter symmetry skew around fc</span>
              <span
                className={`font-mono tabular-nums font-medium ${
                  oddSymmetryHolds ? '' : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {symmetrySkew >= 0 ? '+' : ''}
                {symmetrySkew.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={-0.6}
              max={0.6}
              step={0.05}
              value={symmetrySkew}
              onChange={(e) => setSymmetrySkew(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
              <span className="font-mono tabular-nums font-medium">{carrierHz} Hz</span>
            </div>
            <input
              type="range"
              min={3000}
              max={7500}
              step={250}
              value={carrierHz}
              onChange={(e) => setCarrierHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-medium">{carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.8}
              max={2.5}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation</span>
              <span className="font-mono tabular-nums font-medium">{attenuationDb.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={0}
              max={15}
              step={0.5}
              value={attenuationDb}
              onChange={(e) => setAttenuationDb(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel noise σn</span>
              <span className="font-mono tabular-nums font-medium">{noiseRmsV.toFixed(3)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.2}
              step={0.01}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-5">
        <BlockFlowExplorer
          title="VSB Block Pipeline: Product Modulator → Odd-Symmetric VSB Filter → Coherent Detector"
          subtitle="Click any block in the schematic or inspect sequentially: input DC pedestal, DSB-SC pre-filter, VSB rolloff & odd-symmetry verification, coherent 2fc mixer, and LPF baseband output."
          blocks={blocks}
          defaultSelectedId="vsb-mod"
        />
      </div>
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Amplitude modulation"
      title="VSB"
      note="Inspect every block output of Vestigial-Sideband modulation and coherent demodulation—keeping one sideband plus a small shaped vestige to save bandwidth while preserving video pulses and DC pedestals via odd symmetry around fc."
      formulas={[
        { label: 'Bandwidth', tex: 'B_T\\approx (1.1\\text{ to }1.25)\\,W' },
        { label: 'Odd Symmetry', tex: 'H(f_c-f)+H(f_c+f)=1' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

import { useEffect, useMemo, useState } from 'react';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import {
  evaluateFmGenerationChain,
  type AngleMode,
  type FmGeneratorPath,
} from '../../engine/angleModulation';
import {
  evaluateArmstrongLab,
  evaluateDirectPmLab,
  evaluateDirectVcoLab,
  evaluateDirectVsIndirectComparison,
  evaluateNarrowbandAngleLab,
  evaluatePllDirectFmLab,
  type ArmstrongArrangement,
  type ArmstrongTargetSolution,
} from '../../engine/fmGenLab';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import { OriginalVsRecoveredPlot } from '../plots';
import {
  ArmstrongMethodSection,
  DirectMethodSection,
  GenerationComparisonSection,
  type DirectSubMethod,
} from './gen';

export function FmGenerationPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);
  const navigateTopic = useSimulatorStore((s) => s.navigateTopic);

  // Shared Message Source State
  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [messageFreqHz, setMessageFreqHz] = useState(150);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV] = useState(1.5);
  const [audioBandwidthHz, setAudioBandwidthHz] = useState(900);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  // Active laboratory focus (keeps top quick-nav synced with Section A & B)
  const [activeFocusMethod, setActiveFocusMethod] = useState<'direct' | 'armstrong'>('armstrong');
  const [directSubMethod, setDirectSubMethod] = useState<DirectSubMethod>('vco');

  // --- Method A (Direct) State ---
  const [vcoFcHz, setVcoFcHz] = useState(4500);
  const [vcoKfHzPerV, setVcoKfHzPerV] = useState(450);
  const [vcoTuneOffsetV, setVcoTuneOffsetV] = useState(0);
  const [vcoMaxDevLimitHz, setVcoMaxDevLimitHz] = useState(1100);
  const [vcoPaGain, setVcoPaGain] = useState(1.4);

  const [pmKpRadPerV, setPmKpRadPerV] = useState(2.4);

  const [pllFRefHz, setPllFRefHz] = useState(500);
  const [pllDivN, setPllDivN] = useState(9);
  const [pllFreeOffsetHz, setPllFreeOffsetHz] = useState(220);
  const [pllDisturbanceHz, setPllDisturbanceHz] = useState(0);
  const [pllLoopBwHz, setPllLoopBwHz] = useState(25);
  const [pllDamping, setPllDamping] = useState(0.85);
  const [pllGainScale, setPllGainScale] = useState(1.0);

  const [nbAngleMode, setNbAngleMode] = useState<AngleMode>('fm');
  const [nbCarrierHz, setNbCarrierHz] = useState(3200);
  const [nbBeta, setNbBeta] = useState(0.22);

  // --- Method B (Indirect Armstrong) State ---
  const [arrangement, setArrangement] = useState<ArmstrongArrangement>('pre-post');
  const [armAngleMode, setArmAngleMode] = useState<AngleMode>('fm');
  const [f1Hz, setF1Hz] = useState(400);
  const [deltaF1Hz, setDeltaF1Hz] = useState(35);
  const [preMultN, setPreMultN] = useState(3);
  const [postMultN, setPostMultN] = useState(2);
  const [preHarmonicSelect, setPreHarmonicSelect] = useState(3);
  const [preBpfCenterOffsetHz, setPreBpfCenterOffsetHz] = useState(0);
  const [preBpfBwHz, setPreBpfBwHz] = useState(380);
  const [preBpfOrder, setPreBpfOrder] = useState(6);
  const [postHarmonicSelect, setPostHarmonicSelect] = useState(2);
  const [postBpfCenterOffsetHz, setPostBpfCenterOffsetHz] = useState(0);
  const [postBpfBwHz, setPostBpfBwHz] = useState(760);
  const [postBpfOrder, setPostBpfOrder] = useState(6);
  const [fLoHz, setFLoHz] = useState(1800);
  const [mixerSign, setMixerSign] = useState<'sum' | 'diff'>('sum');
  const [mixerBpfBwHz, setMixerBpfBwHz] = useState(550);
  const [mixerNonIdealEnabled, setMixerNonIdealEnabled] = useState(false);
  const [paGain, setPaGain] = useState(1.5);
  const [targetFcHz, setTargetFcHz] = useState(6000);

  // Channel & RX Verification Parameters (preserved from original page)
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.02);

  const handleReset = () => {
    setSourceKind('sinusoid');
    setMessageFreqHz(150);
    setMessageAmpV(1.0);
    setAudioBandwidthHz(900);
    setActiveFocusMethod('armstrong');
    setDirectSubMethod('vco');

    setVcoFcHz(4500);
    setVcoKfHzPerV(450);
    setVcoTuneOffsetV(0);
    setVcoMaxDevLimitHz(1100);
    setVcoPaGain(1.4);
    setPmKpRadPerV(2.4);
    setPllFRefHz(500);
    setPllDivN(9);
    setPllFreeOffsetHz(220);
    setPllDisturbanceHz(0);
    setPllLoopBwHz(25);
    setPllDamping(0.85);
    setPllGainScale(1.0);
    setNbAngleMode('fm');
    setNbCarrierHz(3200);
    setNbBeta(0.22);

    setArrangement('pre-post');
    setArmAngleMode('fm');
    setF1Hz(400);
    setDeltaF1Hz(35);
    setPreMultN(3);
    setPostMultN(2);
    setPreHarmonicSelect(3);
    setPreBpfCenterOffsetHz(0);
    setPreBpfBwHz(380);
    setPreBpfOrder(6);
    setPostHarmonicSelect(2);
    setPostBpfCenterOffsetHz(0);
    setPostBpfBwHz(760);
    setPostBpfOrder(6);
    setFLoHz(1800);
    setMixerSign('sum');
    setMixerBpfBwHz(550);
    setMixerNonIdealEnabled(false);
    setPaGain(1.5);
    setTargetFcHz(6000);

    setAttenuationDb(2.0);
    setNoiseRmsV(0.02);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  // --- Method A Evaluations ---
  const vcoRes = useMemo(
    () =>
      evaluateDirectVcoLab({
        sourceKind,
        messageFreqHz,
        messageAmpV,
        carrierHz: vcoFcHz,
        carrierAmpV,
        kfHzPerV: vcoKfHzPerV,
        vcoTuneOffsetV,
        vcoMaxDevLimitHz,
        paGain: vcoPaGain,
        customAudioSamples: customAudio?.samples ?? null,
        customAudioSampleRateHz: customAudio?.sampleRate,
        audioBandwidthHz,
      }),
    [
      sourceKind,
      messageFreqHz,
      messageAmpV,
      vcoFcHz,
      carrierAmpV,
      vcoKfHzPerV,
      vcoTuneOffsetV,
      vcoMaxDevLimitHz,
      vcoPaGain,
      customAudio,
      audioBandwidthHz,
    ],
  );

  const pmRes = useMemo(
    () =>
      evaluateDirectPmLab({
        sourceKind,
        messageFreqHz,
        messageAmpV,
        carrierHz: vcoFcHz,
        carrierAmpV,
        kpRadPerV: pmKpRadPerV,
        customAudioSamples: customAudio?.samples ?? null,
        customAudioSampleRateHz: customAudio?.sampleRate,
        audioBandwidthHz,
      }),
    [
      sourceKind,
      messageFreqHz,
      messageAmpV,
      vcoFcHz,
      carrierAmpV,
      pmKpRadPerV,
      customAudio,
      audioBandwidthHz,
    ],
  );

  const pllRes = useMemo(
    () =>
      evaluatePllDirectFmLab({
        sourceKind,
        messageFreqHz,
        messageAmpV,
        carrierAmpV,
        fRefHz: pllFRefHz,
        divN: pllDivN,
        vcoFreeOffsetHz: pllFreeOffsetHz,
        disturbanceStepHz: pllDisturbanceHz,
        kfHzPerV: vcoKfHzPerV,
        loopBwHz: pllLoopBwHz,
        loopDamping: pllDamping,
        loopGainScale: pllGainScale,
        customAudioSamples: customAudio?.samples ?? null,
        customAudioSampleRateHz: customAudio?.sampleRate,
        audioBandwidthHz,
      }),
    [
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      pllFRefHz,
      pllDivN,
      pllFreeOffsetHz,
      pllDisturbanceHz,
      vcoKfHzPerV,
      pllLoopBwHz,
      pllDamping,
      pllGainScale,
      customAudio,
      audioBandwidthHz,
    ],
  );

  const nbRes = useMemo(
    () =>
      evaluateNarrowbandAngleLab({
        sourceKind,
        angleMode: nbAngleMode,
        messageFreqHz,
        messageAmpV,
        carrierHz: nbCarrierHz,
        carrierAmpV,
        beta1: nbBeta,
        customAudioSamples: customAudio?.samples ?? null,
        customAudioSampleRateHz: customAudio?.sampleRate,
        audioBandwidthHz,
      }),
    [
      sourceKind,
      nbAngleMode,
      messageFreqHz,
      messageAmpV,
      nbCarrierHz,
      carrierAmpV,
      nbBeta,
      customAudio,
      audioBandwidthHz,
    ],
  );

  // --- Method B Evaluation ---
  const armstrongRes = useMemo(
    () =>
      evaluateArmstrongLab({
        sourceKind,
        angleMode: armAngleMode,
        arrangement,
        messageFreqHz,
        messageAmpV,
        carrierAmpV,
        f1Hz,
        deltaF1Hz,
        preMultN,
        postMultN,
        preHarmonicSelect,
        preBpfCenterOffsetHz,
        preBpfBwHz,
        preBpfOrder,
        postHarmonicSelect,
        postBpfCenterOffsetHz,
        postBpfBwHz,
        postBpfOrder,
        fLoHz,
        mixerSign,
        mixerBpfBwHz,
        mixerNonIdealEnabled,
        paGain,
        customAudioSamples: customAudio?.samples ?? null,
        customAudioSampleRateHz: customAudio?.sampleRate,
        audioBandwidthHz,
      }),
    [
      sourceKind,
      armAngleMode,
      arrangement,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      f1Hz,
      deltaF1Hz,
      preMultN,
      postMultN,
      preHarmonicSelect,
      preBpfCenterOffsetHz,
      preBpfBwHz,
      preBpfOrder,
      postHarmonicSelect,
      postBpfCenterOffsetHz,
      postBpfBwHz,
      postBpfOrder,
      fLoHz,
      mixerSign,
      mixerBpfBwHz,
      mixerNonIdealEnabled,
      paGain,
      customAudio,
      audioBandwidthHz,
    ],
  );

  // Preserved channel & receiver discriminator verification for Audio Monitor + Recovered Waveform check
  const generatorPathForChannel: FmGeneratorPath =
    activeFocusMethod === 'armstrong'
      ? 'armstrong'
      : directSubMethod === 'narrowband'
      ? 'narrowband'
      : 'vco';

  const channelRxData = useMemo(
    () =>
      evaluateFmGenerationChain({
        sourceKind,
        generatorPath: generatorPathForChannel,
        angleMode: activeFocusMethod === 'armstrong' ? armAngleMode : nbAngleMode,
        messageFreqHz,
        messageAmpV,
        carrierAmpV,
        nbfmCarrierHz: f1Hz,
        nbfmDevHz: deltaF1Hz,
        multN1: arrangement === 'post-only' ? 1 : preMultN,
        multN2: postMultN,
        mixerLoHz: fLoHz,
        mixerSign,
        vcoNonlinPct: vcoRes.isClipped ? 18 : 0,
        vcoDriftHz: pllFreeOffsetHz,
        loopBwHz: pllLoopBwHz,
        nbBeta,
        attenuationDb,
        noiseRmsV,
        customAudioSamples: customAudio?.samples ?? null,
      }),
    [
      sourceKind,
      generatorPathForChannel,
      activeFocusMethod,
      armAngleMode,
      nbAngleMode,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      f1Hz,
      deltaF1Hz,
      arrangement,
      preMultN,
      postMultN,
      fLoHz,
      mixerSign,
      vcoRes.isClipped,
      pllFreeOffsetHz,
      pllLoopBwHz,
      nbBeta,
      attenuationDb,
      noiseRmsV,
      customAudio,
    ],
  );

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    clippingSeverity:
      activeFocusMethod === 'direct' && directSubMethod === 'vco' && vcoRes.isClipped
        ? 0.45
        : activeFocusMethod === 'direct' && directSubMethod === 'narrowband' && !nbRes.isSmallAngleValid
        ? 0.35
        : 0,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const comparisonRows = useMemo(
    () =>
      evaluateDirectVsIndirectComparison({
        targetFcHz: vcoFcHz,
        targetDeltaFHz: vcoRes.actualDeltaFHz,
        messageFreqHz,
        messageBwHz: armstrongRes.messageBwHz,
        armstrongNTotal: armstrongRes.totalMultFactor,
        armstrongAchievedFcHz: armstrongRes.finalMeasuredFcHz,
        armstrongAchievedDevHz: armstrongRes.finalMeasuredDevHz,
        vcoDriftHz: pllFreeOffsetHz,
        pllResidualErrHz: pllRes.finalFreqErrorHz,
        vcoClipped: vcoRes.isClipped,
      }),
    [
      vcoFcHz,
      vcoRes.actualDeltaFHz,
      vcoRes.isClipped,
      messageFreqHz,
      armstrongRes.messageBwHz,
      armstrongRes.totalMultFactor,
      armstrongRes.finalMeasuredFcHz,
      armstrongRes.finalMeasuredDevHz,
      pllFreeOffsetHz,
      pllRes.finalFreqErrorHz,
    ],
  );

  const handleApplySolverSolution = (sol: ArmstrongTargetSolution) => {
    setArrangement(sol.preMultN === 1 ? 'post-only' : 'pre-post');
    setPreMultN(sol.preMultN);
    setPreHarmonicSelect(sol.preMultN);
    setPostMultN(sol.postMultN);
    setPostHarmonicSelect(sol.postMultN);
    setMixerSign(sol.mixerSign);
    setPreBpfCenterOffsetHz(0);
    setPostBpfCenterOffsetHz(0);
  };

  const handleSyncDirectToArmstrong = () => {
    setVcoFcHz(Math.max(2000, Math.min(8000, armstrongRes.finalFormulaFcHz)));
    const targetKf = Math.round(armstrongRes.finalFormulaDevHz / Math.max(0.2, messageAmpV));
    setVcoKfHzPerV(Math.max(100, Math.min(1400, targetKf)));
    setVcoMaxDevLimitHz(Math.max(1100, Math.round(armstrongRes.finalFormulaDevHz * 1.4)));
  };

  const rxSliceLen = Math.min(channelRxData.timeAxisSec.length, 1100);

  const readouts: ReadoutItem[] = [
    {
      id: 'vco-dev',
      label: 'Direct VCO Deviation Δf',
      measured: vcoRes.actualDeltaFHz.toFixed(0),
      formula: vcoRes.idealDeltaFHz.toFixed(0),
      unit: 'Hz',
      definition: vcoRes.isClipped ? 'VCO rail clipping active' : 'Δf = kf · Am (β=' + vcoRes.beta.toFixed(2) + ')',
      matchesFormula: !vcoRes.isClipped,
      toleranceNote: 'Clipped at VCO limit',
    },
    {
      id: 'pll-err',
      label: 'PLL Feedback Center Error',
      measured: pllRes.finalFreqErrorHz.toFixed(1),
      formula: '0.0',
      unit: 'Hz',
      definition: `State: ${pllRes.lockState} · Target ${pllRes.targetCenterHz} Hz`,
      matchesFormula: pllRes.lockState === 'locked',
      toleranceNote: `PLL ${pllRes.lockState}`,
    },
    {
      id: 'arm-dev',
      label: `Armstrong Output Δf (×${armstrongRes.totalMultFactor})`,
      measured: armstrongRes.finalMeasuredDevHz.toFixed(0),
      formula: armstrongRes.finalFormulaDevHz.toFixed(0),
      unit: 'Hz',
      definition: `fc=${armstrongRes.finalMeasuredFcHz.toFixed(0)} Hz · β=${armstrongRes.finalBeta.toFixed(2)}`,
      matchesFormula:
        Math.abs(armstrongRes.finalMeasuredDevHz - armstrongRes.finalFormulaDevHz) <=
        Math.max(35, armstrongRes.finalFormulaDevHz * 0.2),
      toleranceNote: 'Harmonic/BPF offset active',
    },
    {
      id: 'carson-bw',
      label: 'Armstrong Carson vs 99% BW',
      measured: armstrongRes.measuredBw99Hz.toFixed(0),
      formula: armstrongRes.carsonBwHz.toFixed(0),
      unit: 'Hz',
      definition: `BT = 2(Δf + W), fm=${messageFreqHz} Hz constant`,
      matchesFormula:
        Math.abs(armstrongRes.measuredBw99Hz - armstrongRes.carsonBwHz) <=
        Math.max(250, armstrongRes.carsonBwHz * 0.35),
    },
  ];

  const observations = [
    `Direct VCO modulates frequency linearly via fi(t) = fc + kf·m(t) until rail limits clip it, while Direct PM shifts phase φ(t) = kp·m(t) so fi(t) tracks dm/dt.`,
    `In the PLL-stabilized VCO, m(t) enters AFTER the loop filter: keeping loop BW (${pllLoopBwHz} Hz) far below fm (${messageFreqHz} Hz) rejects ${pllFreeOffsetHz} Hz drift without cancelling modulation (${pllRes.modCancellationPct.toFixed(1)}% loss).`,
    `In the Armstrong chain, nonlinear harmonic multipliers (×${armstrongRes.totalMultFactor}) scale BOTH fc and Δf (and phase noise +${armstrongRes.totalPhaseNoiseRiseDb.toFixed(1)} dB), whereas the LO mixer (${mixerSign === 'sum' ? '+' : '−'}${fLoHz} Hz) translates fc alone with Δf unchanged.`,
  ];

  const visualsAndControls = (
    <div className="space-y-6">
      {/* Shared Source & Channel Bar */}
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
            audioSampleRateHz={customAudio?.sampleRate ?? null}
            audioBandwidthHz={audioBandwidthHz}
            onAudioBandwidthChange={setAudioBandwidthHz}
            effectiveBandwidthHz={armstrongRes.messageBwHz}
            freqMinHz={80}
            freqMaxHz={320}
          />
        </div>

        {/* Method Overview & Channel Discriminator Verification */}
        <div className="xl:col-span-8 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Laboratory Mode &amp; Channel Verification
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Both Method A (Direct) and Method B (Indirect Armstrong) update live from the shared message source on the left.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setActiveFocusMethod('direct');
                  setDirectSubMethod('vco');
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                  activeFocusMethod === 'direct' && directSubMethod === 'vco'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Direct VCO
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveFocusMethod('direct');
                  setDirectSubMethod('pll');
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                  activeFocusMethod === 'direct' && directSubMethod === 'pll'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Direct PLL
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveFocusMethod('direct');
                  setDirectSubMethod('narrowband');
                }}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                  activeFocusMethod === 'direct' && directSubMethod === 'narrowband'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Narrowband
              </button>
              <button
                type="button"
                onClick={() => setActiveFocusMethod('armstrong')}
                className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors ${
                  activeFocusMethod === 'armstrong'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Armstrong
              </button>
            </div>
          </div>

          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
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
                  <span className="text-[var(--text-secondary)]">Channel AWGN σn</span>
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

              <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                RX CNR: {noiseRmsV > 1e-6 ? `${channelRxData.channelSnrDb.toFixed(1)} dB` : '∞ dB'} · Disc SNR:{' '}
                {noiseRmsV > 1e-6 ? `${channelRxData.outputSnrDb.toFixed(1)} dB` : '∞ dB'}
              </div>
            </div>

            <OriginalVsRecoveredPlot
              title="RX Check"
              timeAxisSec={channelRxData.timeAxisSec.slice(0, rxSliceLen)}
              originalSamples={channelRxData.messageSamples.slice(0, rxSliceLen)}
              recoveredSamples={channelRxData.recoveredSamples.slice(0, rxSliceLen)}
              height={195}
            />
          </div>
        </div>
      </div>

      {/* METHOD A: DIRECT METHOD (VCO, PM, PLL FEEDBACK AROUND VCO, NARROWBAND) */}
      <DirectMethodSection
        activeSubMethod={directSubMethod}
        onSelectSubMethod={(m) => {
          setActiveFocusMethod('direct');
          setDirectSubMethod(m);
        }}
        sourceKind={sourceKind}
        messageFreqHz={messageFreqHz}
        messageAmpV={messageAmpV}
        carrierAmpV={carrierAmpV}
        vcoFcHz={vcoFcHz}
        onVcoFcChange={setVcoFcHz}
        vcoKfHzPerV={vcoKfHzPerV}
        onVcoKfChange={setVcoKfHzPerV}
        vcoTuneOffsetV={vcoTuneOffsetV}
        onVcoTuneOffsetChange={setVcoTuneOffsetV}
        vcoMaxDevLimitHz={vcoMaxDevLimitHz}
        onVcoMaxDevLimitChange={setVcoMaxDevLimitHz}
        vcoPaGain={vcoPaGain}
        onVcoPaGainChange={setVcoPaGain}
        pmKpRadPerV={pmKpRadPerV}
        onPmKpChange={setPmKpRadPerV}
        pllFRefHz={pllFRefHz}
        onPllFRefChange={setPllFRefHz}
        pllDivN={pllDivN}
        onPllDivNChange={setPllDivN}
        pllFreeOffsetHz={pllFreeOffsetHz}
        onPllFreeOffsetChange={setPllFreeOffsetHz}
        pllDisturbanceHz={pllDisturbanceHz}
        onPllDisturbanceChange={setPllDisturbanceHz}
        pllLoopBwHz={pllLoopBwHz}
        onPllLoopBwChange={setPllLoopBwHz}
        pllDamping={pllDamping}
        onPllDampingChange={setPllDamping}
        pllGainScale={pllGainScale}
        onPllGainScaleChange={setPllGainScale}
        nbAngleMode={nbAngleMode}
        onNbAngleModeChange={setNbAngleMode}
        nbCarrierHz={nbCarrierHz}
        onNbCarrierChange={setNbCarrierHz}
        nbBeta={nbBeta}
        onNbBetaChange={setNbBeta}
        vcoRes={vcoRes}
        pmRes={pmRes}
        pllRes={pllRes}
        nbRes={nbRes}
      />

      {/* METHOD B: INDIRECT METHOD — ARMSTRONG MODULATOR */}
      <ArmstrongMethodSection
        armstrong={armstrongRes}
        arrangement={arrangement}
        onArrangementChange={(arr) => {
          setActiveFocusMethod('armstrong');
          setArrangement(arr);
          if (arr === 'post-only') {
            setPreMultN(1);
            setPreHarmonicSelect(1);
            if (postMultN < 2) {
              setPostMultN(4);
              setPostHarmonicSelect(4);
            }
          } else if (arr === 'pre-post') {
            if (preMultN < 2) {
              setPreMultN(3);
              setPreHarmonicSelect(3);
            }
            if (postMultN < 2) {
              setPostMultN(2);
              setPostHarmonicSelect(2);
            }
          }
        }}
        angleMode={armAngleMode}
        onAngleModeChange={setArmAngleMode}
        messageFreqHz={messageFreqHz}
        f1Hz={f1Hz}
        onF1Change={setF1Hz}
        deltaF1Hz={deltaF1Hz}
        onDeltaF1Change={setDeltaF1Hz}
        preMultN={preMultN}
        onPreMultNChange={setPreMultN}
        postMultN={postMultN}
        onPostMultNChange={setPostMultN}
        preHarmonicSelect={preHarmonicSelect}
        onPreHarmonicSelectChange={setPreHarmonicSelect}
        preBpfCenterOffsetHz={preBpfCenterOffsetHz}
        onPreBpfCenterOffsetChange={setPreBpfCenterOffsetHz}
        preBpfBwHz={preBpfBwHz}
        onPreBpfBwChange={setPreBpfBwHz}
        preBpfOrder={preBpfOrder}
        onPreBpfOrderChange={setPreBpfOrder}
        postHarmonicSelect={postHarmonicSelect}
        onPostHarmonicSelectChange={setPostHarmonicSelect}
        postBpfCenterOffsetHz={postBpfCenterOffsetHz}
        onPostBpfCenterOffsetChange={setPostBpfCenterOffsetHz}
        postBpfBwHz={postBpfBwHz}
        onPostBpfBwChange={setPostBpfBwHz}
        postBpfOrder={postBpfOrder}
        onPostBpfOrderChange={setPostBpfOrder}
        fLoHz={fLoHz}
        onFLoChange={setFLoHz}
        mixerSign={mixerSign}
        onMixerSignChange={setMixerSign}
        mixerBpfBwHz={mixerBpfBwHz}
        onMixerBpfBwChange={setMixerBpfBwHz}
        mixerNonIdealEnabled={mixerNonIdealEnabled}
        onMixerNonIdealChange={setMixerNonIdealEnabled}
        paGain={paGain}
        onPaGainChange={setPaGain}
        targetFcHz={targetFcHz}
        onTargetFcChange={setTargetFcHz}
        onApplySolution={handleApplySolverSolution}
      />

      {/* CROSS-METHOD COMPARISON & PA BANDWIDTH */}
      <GenerationComparisonSection
        rows={comparisonRows}
        armstrong={armstrongRes}
        directVco={vcoRes}
        pll={pllRes}
        messageFreqHz={messageFreqHz}
        onSyncDirectToArmstrong={handleSyncDirectToArmstrong}
        onOpenSpectrumTopic={() => navigateTopic('fm-spectrum-bandwidth')}
      />
    </div>
  );

  return (
    <PageTemplate
      groupLabel="Angle modulation"
      title="FM generation"
      note="Interactive FM & PM Generation Laboratory contrasting Method A (Direct Wideband VCO, Direct PM Phase Shifter, Closed-Loop PLL Stabilization around VCO, and Narrowband Angle) with Method B (Indirect Armstrong Crystal NBFM, Harmonic Multipliers, LO Mixer, PA, and Target Solver)."
      formulas={[
        { label: 'Direct VCO / PM', tex: 'f_i=f_c+k_f m(t),\\quad \\phi_{\\text{PM}}=k_p m(t)' },
        { label: 'Armstrong', tex: '\\Delta f_{\\text{out}}=N_1 N_2\\Delta f_1,\\; f_{\\text{mix}}=|N_1 f_1\\pm f_{\\text{LO}}|' },
        { label: 'Carson / PN', tex: 'B_T=2(\\Delta f+W),\\; \\Delta L=20\\log_{10}N' },
      ]}
      visualsAndControls={visualsAndControls}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

import { useMemo, useState } from 'react';
import { evaluateAmReceiverChain } from '../../engine/receivers';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  TheoryCurvePlot,
  TimePlot,
} from '../plots';
import { SignalChainSection } from '../am/SignalChainSection';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';

const DEFAULTS = {
  sourceKind: 'audio-chord' as AmSourceKind,
  messageFreqHz: 240,
  messageAmpV: 1.0,
  dialFreqKhz: 990,
  modIndex: 0.7,
  rfInputLevelDb: -10,
  agcEnabled: true,
  interferenceLevel: 0.35,
  noiseRmsV: 0.025,
  ifBandwidthHz: 1800,
};

export function AmBroadcastReceiverPage() {
  const [sourceKind, setSourceKind] = useState<AmSourceKind>(DEFAULTS.sourceKind);
  const [messageFreqHz, setMessageFreqHz] = useState(DEFAULTS.messageFreqHz);
  const [messageAmpV, setMessageAmpV] = useState(DEFAULTS.messageAmpV);
  const [dialFreqKhz, setDialFreqKhz] = useState(DEFAULTS.dialFreqKhz);
  const [modIndex, setModIndex] = useState(DEFAULTS.modIndex);
  const [rfInputLevelDb, setRfInputLevelDb] = useState(DEFAULTS.rfInputLevelDb);
  const [agcEnabled, setAgcEnabled] = useState(DEFAULTS.agcEnabled);
  const [interferenceLevel, setInterferenceLevel] = useState(DEFAULTS.interferenceLevel);
  const [noiseRmsV, setNoiseRmsV] = useState(DEFAULTS.noiseRmsV);
  const [ifBandwidthHz, setIfBandwidthHz] = useState(DEFAULTS.ifBandwidthHz);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const simData = useMemo(
    () =>
      evaluateAmReceiverChain({
        sourceKind,
        messageFreqHz,
        messageAmpV,
        dialFreqKhz,
        modIndex,
        rfInputLevelDb,
        agcEnabled,
        interferenceLevel,
        noiseRmsV,
        ifBandwidthHz,
        customAudioSamples: customAudio?.samples ?? null,
      }),
    [
      sourceKind,
      messageFreqHz,
      messageAmpV,
      dialFreqKhz,
      modIndex,
      rfInputLevelDb,
      agcEnabled,
      interferenceLevel,
      noiseRmsV,
      ifBandwidthHz,
      customAudio,
    ],
  );

  // Audio playback models fading loss when AGC is OFF and adjacent-channel whistle/noise
  const fadeAudioAttenDb = agcEnabled ? 2 : Math.max(0, -rfInputLevelDb + 2);
  const { playingTarget, togglePlay, stop } = useChainAudio({
    sourceKind,
    messageFreqHz,
    messageAmpV,
    attenuationDb: fadeAudioAttenDb,
    noiseRmsV: noiseRmsV + interferenceLevel * 0.14,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const handleReset = () => {
    stop();
    setSourceKind(DEFAULTS.sourceKind);
    setMessageFreqHz(DEFAULTS.messageFreqHz);
    setMessageAmpV(DEFAULTS.messageAmpV);
    setDialFreqKhz(DEFAULTS.dialFreqKhz);
    setModIndex(DEFAULTS.modIndex);
    setRfInputLevelDb(DEFAULTS.rfInputLevelDb);
    setAgcEnabled(DEFAULTS.agcEnabled);
    setInterferenceLevel(DEFAULTS.interferenceLevel);
    setNoiseRmsV(DEFAULTS.noiseRmsV);
    setIfBandwidthHz(DEFAULTS.ifBandwidthHz);
  };

  const antStage = simData.stages[0];
  const rfStage = simData.stages[1];
  const ifStage = simData.stages[3];

  const operatingOutDb = agcEnabled
    ? rfInputLevelDb < -16
      ? rfInputLevelDb + 16 * 0.78
      : 0.08 * (rfInputLevelDb + 16) - 0.5
    : rfInputLevelDb;

  const formulaLoKhz = dialFreqKhz + 455;
  const formulaImageKhz = dialFreqKhz + 910;
  const adjCarrierHz = simData.simCarrierHz + 1250;

  const readouts: ReadoutItem[] = [
    {
      id: 'am-tuned-fc',
      label: 'Tuned Frequency (MW Dial)',
      measured: `${simData.dialFreqKhz}`,
      formula: `${dialFreqKhz} (LO ${formulaLoKhz})`,
      unit: 'kHz',
      definition: `High-side LO = fc + 455 kHz (1:100 sim RF = ${(simData.simCarrierHz / 1000).toFixed(2)} kHz)`,
      matchesFormula: simData.broadcastLoKhz === formulaLoKhz,
    },
    {
      id: 'am-image-freq',
      label: 'Image Frequency',
      measured: `${simData.broadcastImageKhz}`,
      formula: `${formulaImageKhz}`,
      unit: 'kHz',
      definition: `f_img = fc + 2·fIF = ${dialFreqKhz} + 910 kHz (sim ${(simData.simImageHz / 1000).toFixed(1)} kHz)`,
      matchesFormula: simData.broadcastImageKhz === formulaImageKhz,
    },
    {
      id: 'am-if-bw',
      label: 'Bandwidth at the IF',
      measured: `${ifBandwidthHz} Hz`,
      formula: `${(ifBandwidthHz / 100).toFixed(1)} kHz MW`,
      unit: '',
      definition: `Sharp 6th-order IF filter centered at 455 kHz (4.0 kHz sim IF) rejecting adjacent station`,
      matchesFormula: true,
    },
    {
      id: 'am-out-snr',
      label: 'Output SNR',
      measured: `${simData.outputSnrDb.toFixed(1)}`,
      formula: `${simData.ifSnrDb.toFixed(1)}`,
      unit: 'dB',
      definition: `Loudspeaker audio SNR vs pre-detection IF SNR (noise + adjacent interference in ${ifBandwidthHz} Hz IF BW)`,
      matchesFormula: Math.abs(simData.outputSnrDb - simData.ifSnrDb) < 7.5,
      toleranceNote: 'Envelope rectification & adjacent splatter shift baseband SNR',
    },
  ];

  const observations = [
    `Tuning the MW dial to ${dialFreqKhz} kHz tracks fLO = ${formulaLoKhz} kHz so the signal lands at fixed 455 kHz IF; the image sits 910 kHz higher at ${formulaImageKhz} kHz.`,
    agcEnabled
      ? `With AGC ON, a ${rfInputLevelDb >= 0 ? '+' : ''}${rfInputLevelDb} dB RF fade/surge is compensated by ${simData.agcGainDb >= 0 ? '+' : ''}${simData.agcGainDb.toFixed(1)} dB IF gain, holding the IF envelope steady at ${simData.ifEnvelopeRmsV.toFixed(2)} V rms.`
      : `With AGC OFF, the ${rfInputLevelDb >= 0 ? '+' : ''}${rfInputLevelDb} dB RF level passes straight to the detector (${simData.ifEnvelopeRmsV.toFixed(2)} V rms), making the loudspeaker fade or clip.`,
    interferenceLevel > 0.25 && ifBandwidthHz > 2200
      ? `Wide IF bandwidth (${ifBandwidthHz} Hz) lets the adjacent station at +1.25 kHz offset bleed into the IF passband, lowering output SNR to ${simData.outputSnrDb.toFixed(1)} dB.`
      : `Narrowing the IF filter toward 1.4–1.8 kHz cleanly slices away the adjacent station while preserving the AM sidebands.`,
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
          freqMaxHz={420}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              MW AM receiver &amp; AGC
            </h2>
            <span className="text-[11px] font-mono text-[var(--accent-primary)] shrink-0 whitespace-nowrap">
              IF = 455 kHz
            </span>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">MW tuning dial</span>
              <span className="font-mono tabular-nums font-medium">{dialFreqKhz} kHz</span>
            </div>
            <input
              type="range"
              min={540}
              max={1620}
              step={10}
              value={dialFreqKhz}
              onChange={(e) => setDialFreqKhz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
            <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
              <span>LO: {formulaLoKhz} kHz</span>
              <span>Img: {formulaImageKhz} kHz</span>
            </div>
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Modulation index μ</span>
              <span className="font-mono tabular-nums font-medium">{modIndex.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.0}
              step={0.05}
              value={modIndex}
              onChange={(e) => setModIndex(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">RF signal level (fading)</span>
              <span className="font-mono tabular-nums font-medium">
                {rfInputLevelDb >= 0 ? '+' : ''}
                {rfInputLevelDb} dB
              </span>
            </div>
            <input
              type="range"
              min={-20}
              max={12}
              step={1}
              value={rfInputLevelDb}
              onChange={(e) => setRfInputLevelDb(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="flex items-center justify-between pt-0.5">
            <div>
              <span className="block text-xs text-[var(--text-secondary)]">
                Automatic gain control (AGC)
              </span>
              <span className="block text-[10px] font-mono text-[var(--text-muted)]">
                Applied gain: {simData.agcGainDb >= 0 ? '+' : ''}
                {simData.agcGainDb.toFixed(1)} dB
              </span>
            </div>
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
              <span className="text-[var(--text-secondary)]">IF selectivity bandwidth</span>
              <span className="font-mono tabular-nums font-medium">{ifBandwidthHz} Hz</span>
            </div>
            <input
              type="range"
              min={600}
              max={3400}
              step={100}
              value={ifBandwidthHz}
              onChange={(e) => setIfBandwidthHz(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Adjacent interference</span>
              <span className="font-mono tabular-nums font-medium">
                {interferenceLevel.toFixed(2)} V
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.9}
              step={0.05}
              value={interferenceLevel}
              onChange={(e) => setInterferenceLevel(Number(e.target.value))}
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
              max={0.18}
              step={0.005}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        <SpectrumPlot
          title="Antenna RF Band vs Preselector Output"
          freqHz={antStage.freqHz}
          traces={[
            { label: 'Antenna RF + adj + img', role: 'carrier', magValues: antStage.magV },
            { label: 'After RF stage', role: 'modulated', magValues: rfStage.magV },
          ]}
          minFreqHz={0}
          maxFreqHz={26500}
          annotations={[
            { x: simData.simCarrierHz, y: 0.9, label: `fc (${dialFreqKhz}k)` },
            { x: adjCarrierHz, y: 0.65, label: 'Adj' },
            { x: simData.simImageHz, y: 0.5, label: `Img (${formulaImageKhz}k)` },
          ]}
          height={225}
        />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TimePlot
            title="IF Amplifier + AGC Output"
            timeAxisSec={ifStage.timeAxisSec.slice(0, 900)}
            traces={[
              {
                label: agcEnabled ? 'IF with AGC' : 'IF without AGC',
                role: 'modulated',
                samples: ifStage.timeSamples.slice(0, 900),
              },
            ]}
            yRangeV={[-2.6, 2.6]}
            height={225}
          />

          <TheoryCurvePlot
            title="AGC Compression Curve"
            xLabel="Input RF Level (dB)"
            yLabel="Audio Level (dB)"
            xUnit="dB"
            yUnit="dB"
            series={[
              {
                label: 'AGC ON (regulated)',
                role: 'recovered',
                x: simData.agcCurveInDb,
                y: simData.agcCurveWithDb,
              },
              {
                label: 'AGC OFF (1:1 linear)',
                role: 'noise',
                x: simData.agcCurveInDb,
                y: simData.agcCurveWithoutDb,
                dashed: true,
              },
            ]}
            xRange={[-24, 16]}
            yRange={[-24, 16]}
            kneeAnnotation={{
              x: rfInputLevelDb,
              y: operatingOutDb,
              label: `${rfInputLevelDb} -> ${operatingOutDb.toFixed(1)} dB`,
            }}
            height={225}
          />
        </div>

        <OriginalVsRecoveredPlot
          title="Message vs Loudspeaker Audio"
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
      title="Whole AM Broadcast Chain (Antenna → RF Stage → Mixer + LO → IF + AGC → Detector → Loudspeaker)"
      stages={simData.stages}
      maxSpecFreqHz={24000}
      defaultSelectedId="amrx-if"
    />
  );

  return (
    <PageTemplate
      groupLabel="Receivers"
      title="AM broadcast receiver"
      note="A medium-wave AM broadcast receiver tunes 540–1620 kHz down to a fixed 455 kHz IF, uses sharp IF filtering against adjacent channels, and closes an automatic gain control (AGC) loop to keep loudspeaker volume steady across fading."
      formulas={[
        { label: 'MW LO', tex: 'f_{\\text{LO}} = f_c + 455\\text{ kHz}' },
        { label: 'Image', tex: 'f_{\\text{img}} = f_c + 910\\text{ kHz}' },
        {
          label: 'AGC Envelope',
          tex: 'y_{\\text{env}}(t) = G_{\\text{AGC}}\\,A_c[1 + \\mu\\,m_n(t)]',
        },
      ]}
      visualsAndControls={visualsAndControls}
      chainSection={chainSection}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

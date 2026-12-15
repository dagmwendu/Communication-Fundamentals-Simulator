import { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Radio,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  PRESET_DEFINITIONS,
  type FmBandOption,
  type NoiseFairnessBasis,
  type PaLinearityMode,
  type PriorityWeights,
  type SchemeId,
  type TradeoffLabParams,
  type TradeoffLabResult,
  type TradeoffPresetId,
  type TxNormalizationMode,
} from '../../../engine/schemesTradeoffLab';
import { MESSAGE_OPTIONS, NOISE_BASIS_OPTIONS, TX_NORM_OPTIONS } from './compareTypes';

interface ControlGroupsPanelProps {
  params: TradeoffLabParams;
  result: TradeoffLabResult;
  activeInspectorId: SchemeId;
  playingTarget: 'original' | 'recovered' | null;
  audioFileName: string | null;
  onSelectPreset: (id: TradeoffPresetId) => void;
  onUpdateParams: (patch: Partial<TradeoffLabParams>) => void;
  onUpdateRequirements: (patch: Partial<TradeoffLabParams['requirements']>) => void;
  onUpdateWeights: (patch: Partial<PriorityWeights>) => void;
  onToggleAudio: (target: 'original' | 'recovered') => void;
  onAudioFileLoaded: (samples: Float32Array, sampleRate: number, fileName: string) => void;
}

type GroupKey = 'gMsg' | 'gMod' | 'gCh' | 'gRx' | 'gReq';

export function ControlGroupsPanel({
  params,
  result,
  activeInspectorId,
  playingTarget,
  audioFileName,
  onSelectPreset,
  onUpdateParams,
  onUpdateRequirements,
  onUpdateWeights,
  onToggleAudio,
  onAudioFileLoaded,
}: ControlGroupsPanelProps) {
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>({
    gMsg: true,
    gMod: false,
    gCh: false,
    gRx: false,
    gReq: false,
  });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const activePreset = PRESET_DEFINITIONS.find((p) => p.id === params.useCase) ?? PRESET_DEFINITIONS[1];
  const fmResult = result.schemes.find((s) => s.id === 'FM');
  const pmResult = result.schemes.find((s) => s.id === 'PM');

  const toggleGroup = (key: GroupKey) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    try {
      const buf = await file.arrayBuffer();
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(buf);
      const ch0 = decoded.getChannelData(0);
      const maxSamples = Math.min(ch0.length, decoded.sampleRate * 8);
      const sliced = new Float32Array(ch0.slice(0, maxSamples));
      await ctx.close();
      onAudioFileLoaded(sliced, decoded.sampleRate, file.name);
    } catch {
      setUploadError('Could not decode audio file.');
    }
  };

  const fmBetaApprox =
    fmResult?.fmBeta ?? (params.fmKfHzPerV * params.messageAmpV) / Math.max(200, params.messageBwHz);
  const pmBetaApprox = pmResult?.pmBetaRad ?? params.pmKpRadPerV * params.messageAmpV;

  return (
    <div className="space-y-4">
      {/* Direct Live Trade-Off Comparison Parameters */}
      <section
        aria-label="Comparing parameters"
        className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3"
      >
        <div className="flex items-center justify-between pb-2 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              1. Comparing Parameters
            </h2>
          </div>
          <span className="text-[11px] font-mono text-[var(--text-muted)]">Live DSP</span>
        </div>

        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
          Adjust any parameter below to observe how all 6 schemes trade off bandwidth, power efficiency, SNR, fidelity, and receiver complexity simultaneously.
        </p>

        {/* Modulation Indices & Sensitivities */}
        <div className="space-y-2.5 pt-1">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
            Modulation & Deviation
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">AM Modulation Index μ</span>
              <span
                className={`font-mono tabular-nums font-medium whitespace-nowrap ${
                  params.amModIndexMu > 1 ? 'text-red-500' : 'text-[var(--text-primary)]'
                }`}
              >
                {params.amModIndexMu.toFixed(2)}
                {params.amModIndexMu > 1 ? ' (Overmod)' : ''}
              </span>
            </div>
            <input
              type="range"
              aria-label="AM Modulation Index"
              data-testid="slider-am-mu"
              min={0.1}
              max={1.5}
              step={0.05}
              value={params.amModIndexMu}
              onChange={(e) => onUpdateParams({ amModIndexMu: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">
                FM Sensitivity k<sub>f</sub> (β<sub>FM</sub> ≈ {fmBetaApprox.toFixed(2)})
              </span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {(params.fmKfHzPerV / 1000).toFixed(1)} kHz/V
              </span>
            </div>
            <input
              type="range"
              aria-label="FM Deviation Sensitivity"
              data-testid="slider-fm-kf"
              min={1500}
              max={90000}
              step={500}
              value={params.fmKfHzPerV}
              onChange={(e) => onUpdateParams({ fmKfHzPerV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">
                PM Sensitivity k<sub>p</sub> (β<sub>p</sub> = {pmBetaApprox.toFixed(2)}, Δf = {(pmResult?.pmPeakDevKhz ?? 0).toFixed(1)} kHz)
              </span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {params.pmKpRadPerV.toFixed(2)} rad/V
              </span>
            </div>
            <input
              type="range"
              aria-label="PM Sensitivity"
              data-testid="slider-pm-kp"
              min={0.3}
              max={6.0}
              step={0.1}
              value={params.pmKpRadPerV}
              onChange={(e) => onUpdateParams({ pmKpRadPerV: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        {/* Bandwidth & Power */}
        <div className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
            Bandwidth & Transmitter Power
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">Message Bandwidth W</span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {(params.messageBwHz / 1000).toFixed(1)} kHz
              </span>
            </div>
            <input
              type="range"
              aria-label="Message Bandwidth"
              data-testid="slider-message-w"
              min={1000}
              max={20000}
              step={200}
              value={params.messageBwHz}
              onChange={(e) => {
                const nextW = Number(e.target.value);
                onUpdateParams({
                  messageBwHz: nextW,
                  messageToneHz: Math.min(params.messageToneHz, nextW),
                });
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">Fundamental / Tone f<sub>m</sub></span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {(params.messageToneHz / 1000).toFixed(2)} kHz
              </span>
            </div>
            <input
              type="range"
              aria-label="Message Tone Frequency"
              data-testid="slider-tone-fm"
              min={400}
              max={params.messageBwHz}
              step={100}
              value={Math.min(params.messageToneHz, params.messageBwHz)}
              onChange={(e) => onUpdateParams({ messageToneHz: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">Available Channel BW B<sub>ch</sub></span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {params.availableChannelBwKhz.toFixed(1)} kHz
              </span>
            </div>
            <input
              type="range"
              aria-label="Available Channel Bandwidth"
              data-testid="slider-channel-bw"
              min={2}
              max={220}
              step={0.5}
              value={params.availableChannelBwKhz}
              onChange={(e) => onUpdateParams({ availableChannelBwKhz: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">TX Power Limit P<sub>T</sub></span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {params.txPowerWatts.toFixed(1)} W
              </span>
            </div>
            <input
              type="range"
              aria-label="Transmitter Power Limit"
              min={0.2}
              max={50}
              step={0.2}
              value={params.txPowerWatts}
              onChange={(e) => onUpdateParams({ txPowerWatts: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
            <span className="text-[var(--text-secondary)]">PA Linearity</span>
            <div className="flex gap-1">
              {(['linear', 'saturating'] as PaLinearityMode[]).map((pa) => (
                <button
                  key={pa}
                  type="button"
                  onClick={() => onUpdateParams({ paMode: pa })}
                  className={`px-2 py-1 rounded border text-[11px] whitespace-nowrap transition-colors ${
                    params.paMode === pa
                      ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                      : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                  }`}
                >
                  {pa === 'linear' ? 'Linear' : 'Class-C Sat'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Channel Noise, Fading & Receiver Sync */}
        <div className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
            Noise, Fading & Synchronization
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">Input Reference SNR γ</span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {params.inputSnrDb} dB
              </span>
            </div>
            <input
              type="range"
              aria-label="Input Reference SNR"
              data-testid="slider-input-snr"
              min={4}
              max={34}
              step={1}
              value={params.inputSnrDb}
              onChange={(e) => onUpdateParams({ inputSnrDb: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">Flat Fading Depth</span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {params.fadingDepthPct}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Flat Fading Depth"
              min={0}
              max={75}
              step={5}
              value={params.fadingDepthPct}
              onChange={(e) => onUpdateParams({ fadingDepthPct: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">LO Carrier Phase Error φ</span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {params.loPhaseErrorDeg}°
              </span>
            </div>
            <input
              type="range"
              aria-label="LO Phase Error"
              data-testid="slider-lo-phase"
              min={-60}
              max={60}
              step={5}
              value={params.loPhaseErrorDeg}
              onChange={(e) => onUpdateParams({ loPhaseErrorDeg: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">LO Frequency Offset Δf</span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-primary)] whitespace-nowrap">
                {params.loFreqOffsetHz} Hz
              </span>
            </div>
            <input
              type="range"
              aria-label="LO Frequency Offset"
              data-testid="slider-lo-freq"
              min={-120}
              max={120}
              step={5}
              value={params.loFreqOffsetHz}
              onChange={(e) => onUpdateParams({ loFreqOffsetHz: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </section>

      {/* Expandable Detailed Parameter Groups */}
      <section
        aria-label="Detailed laboratory parameters"
        className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)] overflow-hidden"
      >
        <div className="px-4 py-2.5 bg-[var(--bg-surface-muted)] flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            2. Signal, Filter & Fairness Settings
          </h2>
        </div>

        {/* Message Waveform & Audio */}
        <div>
          <button
            type="button"
            onClick={() => toggleGroup('gMsg')}
            className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
          >
            <span>Message Source & Audio</span>
            {openGroups.gMsg ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {openGroups.gMsg && (
            <div className="px-4 pb-3.5 pt-1 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-1.5">
                {MESSAGE_OPTIONS.map((opt) => {
                  const disabled = opt.id === 'audio-file' && !params.customAudioSamples;
                  const active = params.messageKind === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={disabled}
                      onClick={() => onUpdateParams({ messageKind: opt.id })}
                      className={`px-2 py-1.5 rounded border text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)]'
                          : disabled
                            ? 'opacity-45 border-[var(--border-hairline)] text-[var(--text-muted)] cursor-not-allowed'
                            : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileRef}
                  type="file"
                  accept="audio/*"
                  onChange={handleAudioUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)] text-xs text-[var(--text-primary)] whitespace-nowrap"
                >
                  <Upload className="h-3 w-3" aria-hidden="true" />
                  <span>{audioFileName ? 'Replace audio' : 'Upload audio'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleAudio('original')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs whitespace-nowrap ${
                    playingTarget === 'original'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                  }`}
                >
                  {playingTarget === 'original' ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                  <span>Listen m(t)</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleAudio('recovered')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs whitespace-nowrap ${
                    playingTarget === 'recovered'
                      ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                  }`}
                >
                  {playingTarget === 'recovered' ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                  <span>Listen {activeInspectorId}</span>
                </button>
              </div>
              {uploadError && <p className="text-[11px] text-red-500">{uploadError}</p>}

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Message Peak Amplitude A<sub>m</sub></span>
                  <span className="font-mono tabular-nums">{params.messageAmpV.toFixed(2)} V</span>
                </div>
                <input
                  type="range"
                  aria-label="Message Peak Amplitude"
                  min={0.4}
                  max={1.4}
                  step={0.05}
                  value={params.messageAmpV}
                  onChange={(e) => onUpdateParams({ messageAmpV: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 pt-0.5 cursor-pointer">
                <span className="text-[var(--text-secondary)]">Near-DC pedestal / video sync component</span>
                <input
                  type="checkbox"
                  checked={params.videoPedestal}
                  onChange={(e) => onUpdateParams({ videoPedestal: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}
        </div>

        {/* Filter Shapes, FM Mode & PA Back-off */}
        <div>
          <button
            type="button"
            onClick={() => toggleGroup('gMod')}
            className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
          >
            <span>SSB/VSB Filters, FM Mode & Back-off</span>
            {openGroups.gMod ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {openGroups.gMod && (
            <div className="px-4 pb-3.5 pt-1 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">FM Mode</span>
                <div className="flex gap-1">
                  {(['wideband', 'narrowband'] as FmBandOption[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onUpdateParams({ fmBandOption: mode })}
                      className={`px-2 py-1 rounded border text-[11px] font-medium whitespace-nowrap ${
                        params.fmBandOption === mode
                          ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)]'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {mode === 'wideband' ? 'Wideband FM' : 'NBFM (β≤0.45)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-secondary)]">SSB Sideband</span>
                <div className="flex gap-1">
                  {(['usb', 'lsb'] as const).map((sb) => (
                    <button
                      key={sb}
                      type="button"
                      onClick={() => onUpdateParams({ ssbSideband: sb })}
                      className={`px-3 py-1 rounded border text-[11px] font-mono uppercase ${
                        params.ssbSideband === sb
                          ? 'bg-[var(--accent-primary)]/15 border-[var(--accent-primary)] text-[var(--text-primary)] font-semibold'
                          : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {sb}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">SSB Practical Filter Transition Edge</span>
                  <span className="font-mono tabular-nums">{(params.ssbPracticalTransitionFrac * 100).toFixed(0)}% W</span>
                </div>
                <input
                  type="range"
                  aria-label="SSB Practical Transition Edge"
                  min={0}
                  max={0.3}
                  step={0.02}
                  value={params.ssbPracticalTransitionFrac}
                  onChange={(e) => onUpdateParams({ ssbPracticalTransitionFrac: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">VSB Vestige Width f<sub>v</sub> / W</span>
                  <span className="font-mono tabular-nums">{(params.vsbVestigeFrac * 100).toFixed(0)}%</span>
                </div>
                <input
                  type="range"
                  aria-label="VSB Vestige Fraction"
                  min={0.05}
                  max={0.55}
                  step={0.05}
                  value={params.vsbVestigeFrac}
                  onChange={(e) => onUpdateParams({ vsbVestigeFrac: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">VSB Residual Sync Carrier</span>
                  <span className="font-mono tabular-nums">{params.vsbResidualCarrier.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  aria-label="VSB Residual Carrier"
                  min={0}
                  max={0.35}
                  step={0.05}
                  value={params.vsbResidualCarrier}
                  onChange={(e) => onUpdateParams({ vsbResidualCarrier: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              {params.paMode === 'saturating' && (
                <label className="block space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">PA Output Back-off</span>
                    <span className="font-mono tabular-nums">{params.paBackoffDb.toFixed(1)} dB</span>
                  </div>
                  <input
                    type="range"
                    aria-label="PA Backoff"
                    min={0}
                    max={10}
                    step={0.5}
                    value={params.paBackoffDb}
                    onChange={(e) => onUpdateParams({ paBackoffDb: Number(e.target.value) })}
                    className="w-full accent-[var(--accent-primary)]"
                  />
                </label>
              )}
            </div>
          )}
        </div>

        {/* Channel Fairness & Impairments */}
        <div>
          <button
            type="button"
            onClick={() => toggleGroup('gCh')}
            className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
          >
            <span>Fairness Basis & Channel Impairments</span>
            {openGroups.gCh ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {openGroups.gCh && (
            <div className="px-4 pb-3.5 pt-1 space-y-3 text-xs">
              <div className="space-y-1">
                <span className="text-[var(--text-secondary)] block">TX Comparison Normalization</span>
                <select
                  aria-label="TX Comparison Normalization"
                  value={params.txNormMode}
                  onChange={(e) => onUpdateParams({ txNormMode: e.target.value as TxNormalizationMode })}
                  className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {TX_NORM_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {TX_NORM_OPTIONS.find((o) => o.id === params.txNormMode)?.summary}
                </p>
              </div>

              <div className="space-y-1">
                <span className="text-[var(--text-secondary)] block">Noise Fairness Basis</span>
                <select
                  aria-label="Noise Fairness Basis"
                  value={params.noiseBasis}
                  onChange={(e) => onUpdateParams({ noiseBasis: e.target.value as NoiseFairnessBasis })}
                  className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                >
                  {NOISE_BASIS_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {NOISE_BASIS_OPTIONS.find((o) => o.id === params.noiseBasis)?.summary}
                </p>
              </div>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Multiplicative Amplitude Noise</span>
                  <span className="font-mono tabular-nums">{params.ampNoisePct}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Amplitude Noise"
                  min={0}
                  max={35}
                  step={2}
                  value={params.ampNoisePct}
                  onChange={(e) => onUpdateParams({ ampNoisePct: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Frequency-Selective Channel Tilt</span>
                  <span className="font-mono tabular-nums">{params.freqSelectiveTiltDb} dB</span>
                </div>
                <input
                  type="range"
                  aria-label="Frequency Selective Tilt"
                  min={0}
                  max={14}
                  step={1}
                  value={params.freqSelectiveTiltDb}
                  onChange={(e) => onUpdateParams({ freqSelectiveTiltDb: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Impulse Noise Burst Level</span>
                  <span className="font-mono tabular-nums">{params.impulseNoisePct}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Impulse Noise"
                  min={0}
                  max={35}
                  step={2}
                  value={params.impulseNoisePct}
                  onChange={(e) => onUpdateParams({ impulseNoisePct: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <div className="space-y-1.5 pt-0.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-[var(--text-secondary)]">Adjacent-Channel Interferer (ACI)</span>
                  <input
                    type="checkbox"
                    checked={params.aciEnabled}
                    onChange={(e) => onUpdateParams({ aciEnabled: e.target.checked })}
                    className="accent-[var(--accent-primary)]"
                  />
                </label>
                {params.aciEnabled && (
                  <label className="block space-y-1">
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">ACI Power Relative to Carrier</span>
                      <span className="font-mono tabular-nums">{params.aciLevelDb} dBc</span>
                    </div>
                    <input
                      type="range"
                      aria-label="ACI Level"
                      min={-35}
                      max={-6}
                      step={2}
                      value={params.aciLevelDb}
                      onChange={(e) => onUpdateParams({ aciLevelDb: Number(e.target.value) })}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Receiver Details */}
        <div>
          <button
            type="button"
            onClick={() => toggleGroup('gRx')}
            className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
          >
            <span>VSB Symmetry, PM Jitter & FM Limiter</span>
            {openGroups.gRx ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {openGroups.gRx && (
            <div className="px-4 pb-3.5 pt-1 space-y-3 text-xs">
              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">VSB Filter Complement Asymmetry</span>
                  <span className="font-mono tabular-nums">{params.vsbSymmetryError.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  aria-label="VSB Symmetry Error"
                  min={-0.3}
                  max={0.3}
                  step={0.05}
                  value={params.vsbSymmetryError}
                  onChange={(e) => onUpdateParams({ vsbSymmetryError: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">PM Phase-Tracking Jitter Error</span>
                  <span className="font-mono tabular-nums">{params.pmPhaseTrackErrDeg}°</span>
                </div>
                <input
                  type="range"
                  aria-label="PM Phase Tracking Error"
                  min={0}
                  max={40}
                  step={2}
                  value={params.pmPhaseTrackErrDeg}
                  onChange={(e) => onUpdateParams({ pmPhaseTrackErrDeg: Number(e.target.value) })}
                  className="w-full accent-[var(--accent-primary)]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-[var(--text-secondary)]">FM Hard Limiter Enabled</span>
                <input
                  type="checkbox"
                  checked={params.fmLimiterEnabled}
                  onChange={(e) => onUpdateParams({ fmLimiterEnabled: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
              </label>
            </div>
          )}
        </div>

        {/* Application Requirements & Weights */}
        <div>
          <button
            type="button"
            onClick={() => toggleGroup('gReq')}
            className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]"
          >
            <span>Constraint Thresholds & Weights</span>
            {openGroups.gReq ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
          {openGroups.gReq && (
            <div className="px-4 pb-3.5 pt-1 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)] block">Max BW (kHz)</span>
                  <input
                    type="number"
                    min={2}
                    max={250}
                    step={1}
                    value={params.requirements.maxRfBandwidthKhz}
                    onChange={(e) =>
                      onUpdateRequirements({ maxRfBandwidthKhz: Math.max(2, Number(e.target.value)) })
                    }
                    className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)] block">Min SNR<sub>out</sub> (dB)</span>
                  <input
                    type="number"
                    min={0}
                    max={45}
                    step={1}
                    value={params.requirements.minOutputSnrDb}
                    onChange={(e) => onUpdateRequirements({ minOutputSnrDb: Number(e.target.value) })}
                    className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)] block">Max Rx Complexity</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    step={0.5}
                    value={params.requirements.maxRxComplexity}
                    onChange={(e) => onUpdateRequirements({ maxRxComplexity: Number(e.target.value) })}
                    className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2 py-1 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)] block">Min Fidelity (%)</span>
                  <input
                    type="number"
                    min={20}
                    max={99}
                    step={1}
                    value={params.requirements.minFidelityPct}
                    onChange={(e) => onUpdateRequirements({ minFidelityPct: Number(e.target.value) })}
                    className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2 py-1 font-mono"
                  />
                </label>
              </div>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-[var(--text-secondary)]">Coherent carrier sync available at Rx</span>
                <input
                  type="checkbox"
                  checked={params.requirements.syncAvailable}
                  onChange={(e) => onUpdateRequirements({ syncAvailable: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
              </label>

              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-[var(--text-secondary)]">Strict envelope fading tolerance required</span>
                <input
                  type="checkbox"
                  checked={params.requirements.fadingToleranceRequired}
                  onChange={(e) => onUpdateRequirements({ fadingToleranceRequired: e.target.checked })}
                  className="accent-[var(--accent-primary)]"
                />
              </label>

              <div className="pt-1 border-t border-[var(--border-hairline)] space-y-2">
                <span className="font-semibold text-[var(--text-primary)] block">
                  Priority Weights (Re-rank without altering physics)
                </span>
                {(
                  [
                    ['bandwidth', 'Bandwidth efficiency'],
                    ['power', 'Power efficiency'],
                    ['noise', 'Noise & fading immunity'],
                    ['rxSimplicity', 'Receiver simplicity'],
                    ['fidelity', 'Waveform fidelity'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="block space-y-0.5">
                    <div className="flex justify-between">
                      <span className="text-[var(--text-secondary)]">{label}</span>
                      <span className="font-mono tabular-nums">{params.weights[key]} / 10</span>
                    </div>
                    <input
                      type="range"
                      aria-label={label}
                      data-testid={`weight-${key}`}
                      min={0}
                      max={10}
                      step={1}
                      value={params.weights[key]}
                      onChange={(e) => onUpdateWeights({ [key]: Number(e.target.value) })}
                      className="w-full accent-[var(--accent-primary)]"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Application Scenario Starting Profiles */}
      <section
        aria-label="Real-world application presets"
        className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-[var(--accent-primary)] shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              3. Application Profiles
            </h2>
          </div>
          <span className="text-xs font-mono font-semibold text-[var(--accent-primary)] whitespace-nowrap">
            Top pick: {result.bestCandidateId}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5" data-testid="preset-selector-list">
          {PRESET_DEFINITIONS.map((preset) => {
            const active = params.useCase === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`preset-btn-${preset.id}`}
                onClick={() => onSelectPreset(preset.id)}
                className={`w-full text-left px-3 py-2 rounded-md border text-xs transition-colors ${
                  active
                    ? 'bg-[var(--accent-primary)]/12 border-[var(--accent-primary)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-surface-muted)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--accent-primary)]'
                }`}
              >
                <div className={active ? 'font-semibold text-[var(--text-primary)]' : 'font-medium'}>
                  {preset.title}
                </div>
                <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                  {preset.badge}
                </div>
              </button>
            );
          })}
        </div>

        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5 text-xs text-[var(--text-secondary)] leading-relaxed">
          {activePreset.illustrativeNote}
        </div>
      </section>
    </div>
  );
}

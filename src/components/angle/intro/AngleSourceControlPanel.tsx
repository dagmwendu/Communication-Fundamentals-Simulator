import { useRef, useState } from 'react';
import { Camera, RotateCcw, Upload, Volume2, VolumeX } from 'lucide-react';
import type { AngleIntroParams, IntroWaveformKind } from '../../../engine/angleIntroLab';

export interface AngleSourceControlPanelProps {
  params: AngleIntroParams;
  onUpdateParams: (patch: Partial<AngleIntroParams>) => void;
  audioFileName: string | null;
  onAudioFileLoaded: (samples: Float32Array, sampleRate: number, name: string) => void;
  isPlayingAudio: boolean;
  onToggleAudio: () => void;
  onCaptureSnapshot: () => void;
  onReset: () => void;
}

const WAVEFORM_OPTIONS: Array<{ id: IntroWaveformKind; label: string }> = [
  { id: 'sinusoid', label: 'Sinusoidal' },
  { id: 'triangle', label: 'Triangular' },
  { id: 'square', label: 'Square wave' },
  { id: 'rect-pulse', label: 'Rect. pulse' },
  { id: 'pulse-train', label: 'Pulse train' },
  { id: 'sawtooth', label: 'Sawtooth' },
  { id: 'multi-tone', label: 'Multi-tone' },
  { id: 'audio', label: 'Audio signal' },
];

export function AngleSourceControlPanel({
  params,
  onUpdateParams,
  audioFileName,
  onAudioFileLoaded,
  isPlayingAudio,
  onToggleAudio,
  onCaptureSnapshot,
  onReset,
}: AngleSourceControlPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      const maxSamples = Math.min(ch0.length, decoded.sampleRate * 10);
      const sliced = new Float32Array(ch0.slice(0, maxSamples));
      await ctx.close();
      onAudioFileLoaded(sliced, decoded.sampleRate, file.name);
      onUpdateParams({
        waveform: 'audio',
        customAudioSamples: sliced,
        customAudioSampleRateHz: decoded.sampleRate,
      });
    } catch {
      setUploadError('Could not decode audio file.');
    }
  };

  const showRiseFall =
    params.waveform === 'square' ||
    params.waveform === 'rect-pulse' ||
    params.waveform === 'pulse-train' ||
    params.waveform === 'sawtooth';

  return (
    <div className="space-y-4">
      {/* Message Source & Waveform Card */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Message source m(t)
          </h2>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                audioFileName && params.waveform === 'audio'
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
              }`}
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              <span>{audioFileName ? 'Replace WAV' : 'Upload audio'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Message waveform shape">
          {WAVEFORM_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onUpdateParams({ waveform: opt.id })}
              aria-pressed={params.waveform === opt.id}
              className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors text-left ${
                params.waveform === opt.id
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {params.waveform === 'audio' && audioFileName && (
          <div className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-surface-muted)] px-2.5 py-1.5 rounded border border-[var(--border-hairline)] truncate">
            Loaded audio: {audioFileName}
          </div>
        )}
        {uploadError && (
          <div className="text-[11px] text-amber-600 dark:text-amber-400">{uploadError}</div>
        )}

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Message frequency fm</span>
            <span className="font-mono tabular-nums font-medium">{params.messageFreqHz} Hz</span>
          </div>
          <input
            type="range"
            min={60}
            max={420}
            step={10}
            value={params.messageFreqHz}
            onChange={(e) => onUpdateParams({ messageFreqHz: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Message amplitude Am</span>
            <span className="font-mono tabular-nums font-medium">{params.messageAmpV.toFixed(2)} V</span>
          </div>
          <input
            type="range"
            min={0.2}
            max={1.6}
            step={0.05}
            value={params.messageAmpV}
            onChange={(e) => onUpdateParams({ messageAmpV: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        {showRiseFall && (
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Edge rise / fall time (finite bandwidth)</span>
              <span className="font-mono tabular-nums font-medium">{params.riseFallMs.toFixed(2)} ms</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.5}
              step={0.05}
              value={params.riseFallMs}
              onChange={(e) => onUpdateParams({ riseFallMs: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        )}

        {params.waveform === 'pulse-train' && (
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Pulse train duty cycle</span>
              <span className="font-mono tabular-nums font-medium">{Math.round(params.pulseDutyCycle * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={0.75}
              step={0.05}
              value={params.pulseDutyCycle}
              onChange={(e) => onUpdateParams({ pulseDutyCycle: Number(e.target.value) })}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        )}

        <button
          type="button"
          onClick={onToggleAudio}
          className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
            isPlayingAudio
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
          }`}
        >
          {isPlayingAudio ? <VolumeX className="h-3.5 w-3.5" aria-hidden="true" /> : <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{isPlayingAudio ? 'Stop message audio' : 'Listen message m(t)'}</span>
        </button>
      </div>

      {/* Angle Sensitivity & Carrier Parameters Card */}
      <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
          FM/PM sensitivities &amp; carrier
        </h2>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">FM sensitivity kf</span>
            <span className="font-mono tabular-nums font-semibold text-sky-700 dark:text-sky-400">
              {params.kfHzPerV} Hz/V
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1500}
            step={40}
            value={params.kfHzPerV}
            onChange={(e) => onUpdateParams({ kfHzPerV: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">PM sensitivity kp</span>
            <span className="font-mono tabular-nums font-semibold text-[var(--accent-primary)]">
              {params.kpRadPerV.toFixed(1)} rad/V
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={5.0}
            step={0.2}
            value={params.kpRadPerV}
            onChange={(e) => onUpdateParams({ kpRadPerV: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Carrier frequency fc</span>
            <span className="font-mono tabular-nums font-medium">{params.carrierHz} Hz</span>
          </div>
          <input
            type="range"
            min={2500}
            max={7000}
            step={250}
            value={params.carrierHz}
            onChange={(e) => onUpdateParams({ carrierHz: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
            <span className="font-mono tabular-nums font-medium">{params.carrierAmpV.toFixed(2)} V</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.5}
            step={0.1}
            value={params.carrierAmpV}
            onChange={(e) => onUpdateParams({ carrierAmpV: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Initial carrier phase θ0</span>
            <span className="font-mono tabular-nums font-medium">{params.initialPhaseDeg}°</span>
          </div>
          <input
            type="range"
            min={-180}
            max={180}
            step={15}
            value={params.initialPhaseDeg}
            onChange={(e) => onUpdateParams({ initialPhaseDeg: Number(e.target.value) })}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={onCaptureSnapshot}
            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
          >
            <Camera className="h-3 w-3" aria-hidden="true" />
            <span>Save Before</span>
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset defaults</span>
          </button>
        </div>
      </div>
    </div>
  );
}

import { useRef, useState } from 'react';
import { Upload, Volume2, VolumeX } from 'lucide-react';
import type { AmSourceKind } from '../../engine/amplitudeModulation';

export interface SignalSourceCardProps {
  sourceKind: AmSourceKind;
  onSourceKindChange: (kind: AmSourceKind) => void;
  messageFreqHz: number;
  onMessageFreqChange: (hz: number) => void;
  messageAmpV: number;
  onMessageAmpChange: (v: number) => void;
  playingTarget: 'original' | 'recovered' | null;
  onTogglePlay: (target: 'original' | 'recovered') => void;
  onAudioFileLoaded?: (samples: Float32Array, sampleRate: number, fileName: string) => void;
  audioFileName?: string | null;
  audioSampleRateHz?: number | null;
  audioBandwidthHz?: number;
  onAudioBandwidthChange?: (hz: number) => void;
  effectiveBandwidthHz?: number;
  videoMode?: boolean;
  onVideoModeChange?: (val: boolean) => void;
  freqMinHz?: number;
  freqMaxHz?: number;
}

const SOURCE_OPTIONS: Array<{ id: AmSourceKind; label: string }> = [
  { id: 'sinusoid', label: 'Sinusoid' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'audio-chord', label: 'Audio tone' },
];

export function SignalSourceCard({
  sourceKind,
  onSourceKindChange,
  messageFreqHz,
  onMessageFreqChange,
  messageAmpV,
  onMessageAmpChange,
  playingTarget,
  onTogglePlay,
  onAudioFileLoaded,
  audioFileName,
  audioSampleRateHz,
  audioBandwidthHz,
  onAudioBandwidthChange,
  effectiveBandwidthHz,
  videoMode,
  onVideoModeChange,
  freqMinHz = 60,
  freqMaxHz = 450,
}: SignalSourceCardProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onAudioFileLoaded) return;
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
      onSourceKindChange('audio-file');
    } catch {
      setUploadError('Could not decode audio file.');
    }
  };

  const isAudioSource = sourceKind === 'audio-chord' || sourceKind === 'audio-file';

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Signal source
        </h2>
        {onAudioFileLoaded && (
          <>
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
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                sourceKind === 'audio-file'
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
              }`}
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              <span>{audioFileName ? 'Replace audio' : 'Audio file'}</span>
            </button>
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {SOURCE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => {
              onVideoModeChange?.(false);
              onSourceKindChange(opt.id);
            }}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              !videoMode && sourceKind === opt.id
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {onVideoModeChange && (
        <button
          type="button"
          onClick={() => onVideoModeChange(!videoMode)}
          className={`w-full px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
            videoMode
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          Video-like pulse with DC pedestal
        </button>
      )}

      {sourceKind === 'audio-file' && audioFileName && (
        <div className="text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--bg-surface-muted)] px-2.5 py-1.5 rounded border border-[var(--border-hairline)] space-y-1">
          <div className="truncate">Loaded: {audioFileName}</div>
          {audioSampleRateHz && (
            <div className="text-[10px] text-[var(--text-muted)]">
              Input fs = {audioSampleRateHz.toLocaleString()} Hz (real-time anti-aliased slice)
            </div>
          )}
        </div>
      )}
      {uploadError && (
        <div className="text-[11px] text-amber-600 dark:text-amber-400">{uploadError}</div>
      )}

      {sourceKind === 'audio-file' && onAudioBandwidthChange && audioBandwidthHz !== undefined ? (
        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Audio LPF bandwidth W</span>
            <span className="font-mono tabular-nums font-medium">{audioBandwidthHz} Hz</span>
          </div>
          <input
            type="range"
            min={300}
            max={2000}
            step={50}
            value={audioBandwidthHz}
            onChange={(e) => onAudioBandwidthChange(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      ) : (
        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Message frequency fm</span>
            <span className="font-mono tabular-nums font-medium">{messageFreqHz} Hz</span>
          </div>
          <input
            type="range"
            min={freqMinHz}
            max={freqMaxHz}
            step={10}
            value={messageFreqHz}
            onChange={(e) => onMessageFreqChange(Number(e.target.value))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      )}

      <label className="block space-y-1">
        <div className="flex justify-between text-xs">
          <span className="text-[var(--text-secondary)]">Message amplitude Am</span>
          <span className="font-mono tabular-nums font-medium">{messageAmpV.toFixed(2)} V</span>
        </div>
        <input
          type="range"
          min={0.2}
          max={1.5}
          step={0.05}
          value={messageAmpV}
          onChange={(e) => onMessageAmpChange(Number(e.target.value))}
          className="w-full accent-[var(--accent-primary)]"
        />
      </label>

      {effectiveBandwidthHz !== undefined && (
        <div className="text-[11px] font-mono text-[var(--text-muted)] flex justify-between pt-0.5">
          <span>Effective message BW W:</span>
          <span className="text-[var(--text-primary)] font-medium">{effectiveBandwidthHz.toFixed(0)} Hz (BT = {(2 * effectiveBandwidthHz).toFixed(0)} Hz)</span>
        </div>
      )}

      {/* Listen buttons for original & recovered (always clear for audio sources, also available for test tones) */}
      <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>Audio monitor</span>
          <span>{isAudioSource ? 'Audio source active' : 'Tone monitor'}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onTogglePlay('original')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              playingTarget === 'original'
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            {playingTarget === 'original' ? (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Listen original</span>
          </button>
          <button
            type="button"
            onClick={() => onTogglePlay('recovered')}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
              playingTarget === 'recovered'
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)]'
            }`}
          >
            {playingTarget === 'recovered' ? (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Listen recovered</span>
          </button>
        </div>
      </div>
    </div>
  );
}

import { useRef, useState } from 'react';
import { Upload, Volume2, VolumeX } from 'lucide-react';
import type {
  ConventionalAmWaveform,
  PulsePolarity,
  WaveformMoments,
} from '../../../engine/conventionalAmLab';

export interface ConventionalAmSourceCardProps {
  waveform: ConventionalAmWaveform;
  onWaveformChange: (waveform: ConventionalAmWaveform) => void;
  pulseDutyCycle: number;
  onPulseDutyCycleChange: (duty: number) => void;
  pulsePolarity: PulsePolarity;
  onPulsePolarityChange: (polarity: PulsePolarity) => void;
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
  moments: WaveformMoments;
  freqMinHz?: number;
  freqMaxHz?: number;
}

const WAVEFORM_OPTIONS: Array<{ id: ConventionalAmWaveform; label: string }> = [
  { id: 'sinusoid', label: 'Sinusoid' },
  { id: 'square', label: 'Square (±1)' },
  { id: 'triangle', label: 'Triangle (±1)' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'audio-chord', label: 'Audio tone' },
];

export function ConventionalAmSourceCard({
  waveform,
  onWaveformChange,
  pulseDutyCycle,
  onPulseDutyCycleChange,
  pulsePolarity,
  onPulsePolarityChange,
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
  moments,
  freqMinHz = 60,
  freqMaxHz = 450,
}: ConventionalAmSourceCardProps) {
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
      onWaveformChange('audio-file');
    } catch {
      setUploadError('Could not decode audio file.');
    }
  };

  const isAudioSource = waveform === 'audio-chord' || waveform === 'audio-file';

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          Message Source m(t)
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
                waveform === 'audio-file'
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
        {WAVEFORM_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            data-testid={`am-wave-${opt.id}`}
            onClick={() => onWaveformChange(opt.id)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
              waveform === opt.id
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/60'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {waveform === 'pulse' && (
        <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-primary)]">
              Pulse Polarity
            </span>
            <div className="flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5">
              {(
                [
                  { id: 'bipolar', label: 'Bipolar (±1)' },
                  { id: 'unipolar', label: 'Unipolar [0,1]' },
                ] as const
              ).map((pol) => (
                <button
                  key={pol.id}
                  type="button"
                  data-testid={`am-pulse-polarity-${pol.id}`}
                  onClick={() => onPulsePolarityChange(pol.id)}
                  className={`px-1.5 py-0.5 text-[10px] font-medium rounded cursor-pointer ${
                    pulsePolarity === pol.id
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {pol.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--text-secondary)]">
              <span>Duty cycle D (pulse width)</span>
              <span className="font-mono tabular-nums font-medium">
                {(pulseDutyCycle * 100).toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              data-testid="am-pulse-duty-slider"
              min={0.05}
              max={0.95}
              step={0.05}
              value={pulseDutyCycle}
              onChange={(e) => onPulseDutyCycleChange(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      )}

      {/* Normalized waveform moments (exact mean, RMS, E[m^2], variance) */}
      <div className="rounded bg-[var(--bg-surface-muted)]/70 border border-[var(--border-hairline)] px-2.5 py-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10.5px] font-mono tabular-nums text-[var(--text-secondary)]">
        <div>
          Mean m̄: <span className="text-[var(--text-primary)] font-semibold">{moments.mean.toFixed(3)}</span>
        </div>
        <div>
          RMS: <span className="text-[var(--text-primary)] font-semibold">{moments.rms.toFixed(3)}</span>
        </div>
        <div>
          E[m²]: <span className="text-[var(--text-primary)] font-semibold">{moments.meanSquare.toFixed(3)}</span>
        </div>
        <div>
          Var σ²: <span className="text-[var(--text-primary)] font-semibold">{moments.variance.toFixed(3)}</span>
        </div>
      </div>

      {waveform === 'audio-file' && audioFileName && (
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

      {waveform === 'audio-file' && onAudioBandwidthChange && audioBandwidthHz !== undefined ? (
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
          <span>Baseband BW W:</span>
          <span className="text-[var(--text-primary)] font-medium">
            {effectiveBandwidthHz.toFixed(0)} Hz (BT = {(2 * effectiveBandwidthHz).toFixed(0)} Hz)
          </span>
        </div>
      )}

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

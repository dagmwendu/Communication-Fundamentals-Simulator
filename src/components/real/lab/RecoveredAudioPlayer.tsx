import { useMemo } from 'react';
import { Download, Pause, Play, RotateCcw, Square, Volume2 } from 'lucide-react';
import { encodeStereoWav16, type WbfmPipelineResult } from '../../../engine/rtlSdrLab';

export interface RecoveredAudioPlayerProps {
  audio: WbfmPipelineResult['audio'] | null;
  isPlaying: boolean;
  currentTimeSec: number;
  volume: number;
  onVolumeChange: (v: number) => void;
  onPlay: () => void;
  onPause: () => void;
  onStop: () => void;
  onReplay: () => void;
  sourceLabel: string;
}

export function RecoveredAudioPlayer({
  audio,
  isPlaying,
  currentTimeSec,
  volume,
  onVolumeChange,
  onPlay,
  onPause,
  onStop,
  onReplay,
  sourceLabel,
}: RecoveredAudioPlayerProps) {
  const duration = audio?.durationSec ?? 0;
  const pct = duration > 0 ? Math.min(100, (currentTimeSec / duration) * 100) : 0;

  const canPlay = Boolean(audio && audio.left.length > 0);

  const exportFileName = useMemo(() => {
    const clean = sourceLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    return `${clean || 'wbfm'}_recovered.wav`;
  }, [sourceLabel]);

  const handleDownloadWav = () => {
    if (!audio) return;
    const wavBuf = encodeStereoWav16(audio.left, audio.right, audio.sampleRateHz);
    const blob = new Blob([wavBuf], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Volume2 className="w-4 h-4 text-[var(--accent-primary)]" />
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Recovered Audio Output</h3>
          {audio && (
            <span className="px-2 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[10px] font-mono text-[var(--text-secondary)]">
              {audio.isStereo ? 'STEREO' : 'MONO'} · {(audio.sampleRateHz / 1e3).toFixed(1)} kHz
            </span>
          )}
        </div>
        {audio && (
          <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            <span>RMS {audio.rmsDbFs.toFixed(1)} dBFS</span>
            <span>Peak {audio.peakAbs.toFixed(2)}</span>
            {audio.clippedSamples > 0 && (
              <span className="text-amber-600 dark:text-amber-400">
                Clips: {audio.clippedSamples}
              </span>
            )}
          </div>
        )}
      </div>

      {!canPlay ? (
        <div className="rounded border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-3 py-4 text-xs text-[var(--text-muted)] text-center">
          No recovered audio available yet. Load a genuine .cfile recording or stream live I/Q from the local RTL-SDR service.
        </div>
      ) : (
        <div className="space-y-3">
          {/* Progress bar */}
          <div className="space-y-1">
            <div className="h-2 w-full rounded bg-[var(--bg-surface-muted)] overflow-hidden border border-[var(--border-hairline)]">
              <div
                className="h-full bg-[var(--accent-primary)] transition-[width] duration-75"
                style={{ width: `${pct}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
              <span>{currentTimeSec.toFixed(2)} s</span>
              <span>{duration.toFixed(2)} s</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {!isPlaying ? (
                <button
                  type="button"
                  onClick={onPlay}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-primary)] text-white text-xs font-medium hover:opacity-90 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" /> Play
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onPause}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-primary)] text-white text-xs font-medium hover:opacity-90 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" /> Pause
                </button>
              )}
              <button
                type="button"
                onClick={onStop}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-xs font-medium hover:opacity-90 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" /> Stop
              </button>
              <button
                type="button"
                onClick={onReplay}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-xs font-medium hover:opacity-90 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Replay
              </button>
            </div>

            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                <span>Vol</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={volume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  className="w-24 accent-[var(--accent-primary)]"
                />
                <span className="font-mono text-[11px] w-8 text-right tabular-nums">
                  {Math.round(volume * 100)}%
                </span>
              </label>

              <button
                type="button"
                onClick={handleDownloadWav}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-xs font-medium hover:opacity-90 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Export WAV
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

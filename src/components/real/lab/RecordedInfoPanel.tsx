import { useMemo, useRef } from 'react';
import { AlertTriangle, CheckCircle2, FileAudio2, RefreshCw, Upload } from 'lucide-react';
import { BodePlot } from '../../plots';
import {
  reconstructGnuRadioCaptureLpf,
  type CFileStatistics,
  type RecordingMeta,
} from '../../../engine/rtlSdrLab';

export interface RecordedInfoPanelProps {
  meta: RecordingMeta | null;
  metaError: string | null;
  isLoading: boolean;
  fileError: string | null;
  fileWarnings: string[];
  fileStats: CFileStatistics | null;
  loadedSourceLabel: string;
  onRetryFetch: () => void;
  onSelectLocalFile: (file: File) => void;
}

export function RecordedInfoPanel({
  meta,
  metaError,
  isLoading,
  fileError,
  fileWarnings,
  fileStats,
  loadedSourceLabel,
  onRetryFetch,
  onSelectLocalFile,
}: RecordedInfoPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const captureFs = meta?.recording?.hardwareSampleRateHz ?? meta?.channelFilter?.inputSampleRateHz ?? meta?.captureSampleRateHz ?? 2_400_000;
  const recFs = meta?.recording?.fileSampleRateHz ?? meta?.fileSink?.sampleRateHz ?? meta?.recordedSampleRateHz ?? 240_000;
  const cutoffHz = meta?.channelFilter?.cutoffFrequencyHz ?? 100_000;
  const transHz = meta?.channelFilter?.transitionWidthHz ?? 30_000;
  const decim = meta?.channelFilter?.decimation ?? 10;
  const centerFreqHz = meta?.recording?.centerFrequencyHz ?? meta?.centerFreqHz ?? null;
  const gainDb = meta?.recording?.rfGainDb ?? null;
  const ppm = meta?.recording?.ppm ?? null;
  const formatVerification = meta?.recording?.formatVerification ?? null;

  const reconstructedLpf = useMemo(
    () => reconstructGnuRadioCaptureLpf(captureFs, cutoffHz, transHz, decim),
    [captureFs, cutoffHz, transHz, decim],
  );

  // Restrict Bode plot to 0..350 kHz so passband (85 kHz), transition (85-115 kHz), and ±120 kHz alias edge are crystal clear
  const zoomed = useMemo(() => {
    const f: number[] = [];
    const m: number[] = [];
    for (let i = 0; i < reconstructedLpf.freqHz.length; i++) {
      if (reconstructedLpf.freqHz[i] <= 350_000) {
        f.push(reconstructedLpf.freqHz[i]);
        m.push(reconstructedLpf.magnitudeDb[i]);
      }
    }
    return { freqHz: f, magnitudeDb: m };
  }, [reconstructedLpf]);

  return (
    <div className="space-y-4">
      {/* Status & Local Loader */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileAudio2 className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Recorded GNU Radio FM I/Q Source
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRetryFetch}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-xs text-[var(--text-primary)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Reload Server File
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[var(--accent-primary)] text-white text-xs font-medium hover:opacity-90 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Open Local .cfile
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".cfile,.cf32,.iq,.raw,application/octet-stream"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onSelectLocalFile(file);
                e.target.value = '';
              }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {fileStats ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 font-mono text-[10px] font-semibold">
              <CheckCircle2 className="w-3 h-3" /> VALIDATED BINARY I/Q — {loadedSourceLabel}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 font-mono text-[10px] font-semibold">
              <AlertTriangle className="w-3 h-3" /> NO RECORDING BINARY LOADED
            </span>
          )}
          {formatVerification && (
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              status: {formatVerification}
            </span>
          )}
        </div>

        {(metaError || fileError) && (
          <div
            data-testid="recorded-error-banner"
            className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-1">
              {metaError && <div>Metadata error: {metaError}</div>}
              {fileError && <div>{fileError}</div>}
              <div className="text-[11px] opacity-90">
                No synthetic fallback data is generated. Place the genuine <code className="font-mono">fm_102_1_iq.cfile</code> into <code className="font-mono">public/recordings/</code> or select it above with <strong>Open Local .cfile</strong>.
              </div>
            </div>
          </div>
        )}

        {fileWarnings.map((w, i) => (
          <div key={i} className="text-[11px] text-amber-700 dark:text-amber-300">
            Warning: {w}
          </div>
        ))}

        {/* Read-only Capture Metadata */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">RF Center</div>
            <div className="text-[var(--text-primary)]">
              {centerFreqHz !== null ? `${(centerFreqHz / 1e6).toFixed(3)} MHz` : 'Unknown'}
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Capture Rate</div>
            <div className="text-[var(--text-primary)]">{(captureFs / 1e6).toFixed(3)} MS/s</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Recorded Rate</div>
            <div className="text-[var(--text-primary)]">{(recFs / 1e3).toFixed(1)} kS/s (÷{decim})</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Gain / PPM</div>
            <div className="text-[var(--text-primary)]">
              {gainDb !== null ? `${gainDb} dB` : 'Unconfirmed'} /{' '}
              {ppm !== null ? `${ppm}` : 'N/A'}
            </div>
          </div>
        </div>

        {/* Measured Binary Statistics (only shown once a real .cfile is validated!) */}
        {fileStats && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono tabular-nums pt-1">
            <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[var(--text-muted)] text-[10px]">Complex Samples</div>
              <div className="text-[var(--text-primary)]">{fileStats.complexSamples.toLocaleString()}</div>
            </div>
            <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[var(--text-muted)] text-[10px]">Duration</div>
              <div className="text-[var(--text-primary)]">{fileStats.durationSec.toFixed(2)} s</div>
            </div>
            <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[var(--text-muted)] text-[10px]">RMS / DC</div>
              <div className="text-[var(--text-primary)]">
                {fileStats.iqRms.toFixed(3)} / {fileStats.dcMagnitude.toFixed(3)}
              </div>
            </div>
            <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[var(--text-muted)] text-[10px]">Clipped</div>
              <div className="text-[var(--text-primary)]">{fileStats.clippingPct.toFixed(2)}%</div>
            </div>
            <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5 col-span-2 sm:col-span-1">
              <div className="text-[var(--text-muted)] text-[10px]">SHA-256</div>
              <div className="text-[var(--text-primary)] truncate" title={fileStats.sha256Hex}>
                {fileStats.sha256Hex.slice(0, 12)}…
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Capture History & Reconstructed GNU Radio Hamming LPF */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Capture History — Already Applied During GNU Radio Recording (Bypassed Here)
          </h3>
          <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] text-[10px] font-mono text-[var(--text-muted)]">
            NO DOUBLE FILTERING / NO DOUBLE DECIMATION
          </span>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          The file sink sits <strong>after</strong> the complex Hamming LPF (<code className="font-mono">fc = {(cutoffHz / 1e3).toFixed(0)} kHz</code> transition center, <code className="font-mono">tw = {(transHz / 1e3).toFixed(0)} kHz</code>, passband edge <code className="font-mono">{(reconstructedLpf.passbandEdgeHz / 1e3).toFixed(0)} kHz</code>, stopband edge <code className="font-mono">{(reconstructedLpf.stopbandEdgeHz / 1e3).toFixed(0)} kHz</code>) and <code className="font-mono">÷{decim}</code> decimation. Pre-filter waveforms are honestly reported as <em>N/A — completed during capture</em>.
        </p>

        <BodePlot
          title="Reconstructed Capture LPF Response (GNU Radio Hamming firdes.low_pass)"
          freqHz={zoomed.freqHz}
          magnitudeDb={zoomed.magnitudeDb}
          cutoffHz={cutoffHz}
          height={220}
          testId="recorded-lpf-bode"
        />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Tap Count</div>
            <div className="text-[var(--text-primary)]">
              {reconstructedLpf.tapCount} (reconstructed)
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Stopband Atten</div>
            <div className="text-[var(--text-primary)]">-{reconstructedLpf.stopbandAttenDb.toFixed(1)} dB</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">At ±120 kHz Nyquist</div>
            <div className="text-[var(--text-primary)]">
              {reconstructedLpf.attenAtOutputNyquistDb !== null
                ? `${reconstructedLpf.attenAtOutputNyquistDb.toFixed(1)} dB`
                : 'N/A'}
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">.grc Status</div>
            <div className="text-amber-600 dark:text-amber-400">Unavailable</div>
          </div>
        </div>
      </div>
    </div>
  );
}

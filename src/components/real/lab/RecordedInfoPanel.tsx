import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileAudio2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { BodePlot } from '../../plots';
import {
  reconstructGnuRadioCaptureLpf,
  type CFileStatistics,
  type RecordingMeta,
} from '../../../engine/rtlSdrLab';

export interface EditableRecordingParams {
  centerFreqHz: number;
  captureSampleRateHz: number;
  recordedSampleRateHz: number;
  decimation: number;
  gainDb: number | null;
  ppm: number | null;
  lpfCutoffHz: number;
  lpfTransitionHz: number;
}

export interface RecordedInfoPanelProps {
  meta: RecordingMeta | null;
  metaError: string | null;
  isLoading: boolean;
  fileError: string | null;
  fileWarnings: string[];
  fileStats: CFileStatistics | null;
  loadedSourceLabel: string;
  isLocalUpload: boolean;
  params: EditableRecordingParams;
  onParamsChange: (next: EditableRecordingParams) => void;
  onResetParams: () => void;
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
  isLocalUpload,
  params,
  onParamsChange,
  onResetParams,
  onRetryFetch,
  onSelectLocalFile,
}: RecordedInfoPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [editing, setEditing] = useState(false);

  // Automatically open parameter editor when a custom local .cfile is uploaded
  useEffect(() => {
    if (isLocalUpload) setEditing(true);
  }, [isLocalUpload, loadedSourceLabel]);

  const formatVerification = isLocalUpload
    ? 'LOCAL_USER_CFILE_VALIDATED'
    : (meta?.recording?.formatVerification ?? null);

  const reconstructedLpf = useMemo(
    () =>
      reconstructGnuRadioCaptureLpf(
        Math.max(100_000, params.captureSampleRateHz),
        Math.max(5_000, params.lpfCutoffHz),
        Math.max(2_000, params.lpfTransitionHz),
        Math.max(1, params.decimation),
      ),
    [params.captureSampleRateHz, params.lpfCutoffHz, params.lpfTransitionHz, params.decimation],
  );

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

  const update = <K extends keyof EditableRecordingParams>(key: K, val: EditableRecordingParams[K]) => {
    onParamsChange({ ...params, [key]: val });
  };

  const displayDurationSec = fileStats
    ? fileStats.complexSamples / Math.max(1, params.recordedSampleRateHz)
    : null;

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
              data-testid="toggle-edit-rec-params"
              onClick={() => setEditing((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                editing
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] hover:opacity-90'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
              {editing ? 'Done Editing' : 'Edit Parameters'}
            </button>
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
          {isLocalUpload && (
            <span className="font-mono text-[10px] text-[var(--accent-primary)]">
              (custom file parameters saved per file in localStorage)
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

        {/* Summary cards (always reflect the active editable params for this .cfile) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">RF Center</div>
            <div className="text-[var(--text-primary)]">
              {(params.centerFreqHz / 1e6).toFixed(3)} MHz
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Capture Rate</div>
            <div className="text-[var(--text-primary)]">
              {(params.captureSampleRateHz / 1e6).toFixed(3)} MS/s
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Recorded Rate</div>
            <div className="text-[var(--text-primary)]">
              {(params.recordedSampleRateHz / 1e3).toFixed(1)} kS/s (÷{params.decimation})
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Gain / PPM</div>
            <div className="text-[var(--text-primary)]">
              {params.gainDb !== null ? `${params.gainDb} dB` : 'Unconfirmed'} /{' '}
              {params.ppm !== null ? `${params.ppm}` : 'N/A'}
            </div>
          </div>
        </div>

        {/* Editable Per-File Parameters Editor */}
        {editing && (
          <div
            data-testid="recorded-params-editor"
            className="rounded-md border border-[var(--accent-primary)]/40 bg-[var(--bg-surface-muted)] p-3 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Parameters for <code className="font-mono">{loadedSourceLabel}</code>
              </div>
              <button
                type="button"
                onClick={onResetParams}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Reset to Metadata
              </button>
            </div>

            <p className="text-[11px] text-[var(--text-secondary)]">
              Raw <code className="font-mono">.cfile</code> files contain interleaved float32 I/Q with no header. Adjust these values to match how <strong>this specific recording</strong> was captured — changing Recorded Rate immediately re-processes the spectrum, waterfall, PLL, and audio.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">RF Center (MHz)</span>
                <input
                  type="number"
                  data-testid="rec-param-rf-center"
                  step={0.1}
                  min={0.1}
                  max={6000}
                  value={Number((params.centerFreqHz / 1e6).toFixed(4))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v > 0) update('centerFreqHz', v * 1e6);
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Capture Rate (MS/s)</span>
                <input
                  type="number"
                  step={0.05}
                  min={0.1}
                  max={20}
                  value={Number((params.captureSampleRateHz / 1e6).toFixed(3))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 0.1) update('captureSampleRateHz', v * 1e6);
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Recorded Rate (kS/s)</span>
                <input
                  type="number"
                  data-testid="rec-param-rate"
                  step={10}
                  min={20}
                  max={5000}
                  value={Number((params.recordedSampleRateHz / 1e3).toFixed(1))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 20) update('recordedSampleRateHz', v * 1e3);
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Capture Decimation (÷M)</span>
                <input
                  type="number"
                  step={1}
                  min={1}
                  max={64}
                  value={params.decimation}
                  onChange={(e) => {
                    const v = Math.floor(Number(e.target.value));
                    if (Number.isFinite(v) && v >= 1) update('decimation', v);
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">RF Gain (dB, blank = unknown)</span>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={60}
                  value={params.gainDb ?? ''}
                  placeholder="Unknown"
                  onChange={(e) => {
                    if (e.target.value === '') update('gainDb', null);
                    else {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) update('gainDb', v);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">PPM Offset (blank = N/A)</span>
                <input
                  type="number"
                  step={1}
                  min={-200}
                  max={200}
                  value={params.ppm ?? ''}
                  placeholder="N/A"
                  onChange={(e) => {
                    if (e.target.value === '') update('ppm', null);
                    else {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) update('ppm', v);
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Capture LPF Cutoff (kHz)</span>
                <input
                  type="number"
                  step={5}
                  min={5}
                  max={500}
                  value={Number((params.lpfCutoffHz / 1e3).toFixed(1))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 5) update('lpfCutoffHz', v * 1e3);
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">LPF Transition Width (kHz)</span>
                <input
                  type="number"
                  step={5}
                  min={2}
                  max={200}
                  value={Number((params.lpfTransitionHz / 1e3).toFixed(1))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    if (Number.isFinite(v) && v >= 2) update('lpfTransitionHz', v * 1e3);
                  }}
                  className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] font-mono text-[var(--text-primary)]"
                />
              </label>
            </div>
          </div>
        )}

        {/* Measured Binary Statistics (only shown once a real .cfile is validated!) */}
        {fileStats && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono tabular-nums pt-1">
            <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[var(--text-muted)] text-[10px]">Complex Samples</div>
              <div className="text-[var(--text-primary)]">{fileStats.complexSamples.toLocaleString()}</div>
            </div>
            <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
              <div className="text-[var(--text-muted)] text-[10px]">Duration</div>
              <div className="text-[var(--text-primary)]">
                {displayDurationSec !== null ? `${displayDurationSec.toFixed(2)} s` : '—'}
              </div>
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
          The file sink sits <strong>after</strong> the complex Hamming LPF (<code className="font-mono">fc = {(params.lpfCutoffHz / 1e3).toFixed(0)} kHz</code> transition center, <code className="font-mono">tw = {(params.lpfTransitionHz / 1e3).toFixed(0)} kHz</code>, passband edge <code className="font-mono">{(reconstructedLpf.passbandEdgeHz / 1e3).toFixed(0)} kHz</code>, stopband edge <code className="font-mono">{(reconstructedLpf.stopbandEdgeHz / 1e3).toFixed(0)} kHz</code>) and <code className="font-mono">÷{params.decimation}</code> decimation. Pre-filter waveforms are honestly reported as <em>N/A — completed during capture</em>.
        </p>

        <BodePlot
          title="Reconstructed Capture LPF Response (GNU Radio Hamming firdes.low_pass)"
          freqHz={zoomed.freqHz}
          magnitudeDb={zoomed.magnitudeDb}
          cutoffHz={params.lpfCutoffHz}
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
            <div className="text-[var(--text-muted)] text-[10px]">At ±{Math.round(params.captureSampleRateHz / (2 * Math.max(1, params.decimation)) / 1000)} kHz Nyquist</div>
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

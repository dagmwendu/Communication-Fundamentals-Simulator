import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  Trash2,
  Copy,
  Radio,
} from 'lucide-react';
import {
  DEFAULT_LIVE_CONFIG,
  LIVE_ARCHITECTURES,
  validateCustomChain,
  type CustomBlockKind,
  type CustomBlockSpec,
  type FirWindowKind,
  type LiveArchId,
  type LiveFrontEndConfig,
  type LiveFrontEndResult,
  type SavedLabProfile,
} from '../../../engine/rtlSdrLab';
import type {
  ConfigureResponse,
  LocalDeviceCapabilities,
  LocalSdrDevice,
  LocalServiceHealth,
  StreamTelemetry,
} from '../../../engine/rtlSdrLabClient';

export interface LiveControlPanelProps {
  serviceUrl: string;
  onServiceUrlChange: (url: string) => void;
  token: string;
  onTokenChange: (t: string) => void;
  health: LocalServiceHealth | null;
  serviceError: string | null;
  isConnecting: boolean;
  devices: LocalSdrDevice[];
  selectedDeviceIndex: number | null;
  capabilities: LocalDeviceCapabilities | null;
  lastConfigure: ConfigureResponse | null;
  telemetry: StreamTelemetry;
  config: LiveFrontEndConfig;
  onConfigChange: (next: LiveFrontEndConfig) => void;
  frontEndResult: LiveFrontEndResult | null;
  profiles: SavedLabProfile[];
  onSaveProfile: (name: string) => void;
  onLoadProfile: (id: string) => void;
  onDuplicateProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onResetDefault: () => void;
  onCheckService: () => void;
  onSelectDevice: (index: number) => void;
  onApplyConfig: () => void;
  onStartStream: () => void;
  onStopStream: () => void;
}

const BLOCK_TEMPLATES: Record<CustomBlockKind, Omit<CustomBlockSpec, 'id'>> = {
  dc_block: { kind: 'dc_block', label: 'DC Blocker' },
  nco_mix: { kind: 'nco_mix', label: 'NCO + Mixer', freqOffsetHz: 0 },
  lpf_fir: { kind: 'lpf_fir', label: 'Complex LPF FIR', cutoffHz: 100_000, transitionHz: 30_000, window: 'hamming' },
  decimate: { kind: 'decimate', label: 'Decimator', decimation: 10 },
  freq_xlating_fir: { kind: 'freq_xlating_fir', label: 'Freq-Xlating FIR', freqOffsetHz: 0, cutoffHz: 100_000, transitionHz: 30_000, window: 'hamming', decimation: 10 },
  rational_resample: { kind: 'rational_resample', label: 'Rational Resampler', interp: 1, decimation: 10, window: 'hamming' },
  gain: { kind: 'gain', label: 'Complex Gain', gainDb: 0 },
};

export function LiveControlPanel({
  serviceUrl,
  onServiceUrlChange,
  token,
  onTokenChange,
  health,
  serviceError,
  isConnecting,
  devices,
  selectedDeviceIndex,
  capabilities,
  lastConfigure,
  telemetry,
  config,
  onConfigChange,
  frontEndResult,
  profiles,
  onSaveProfile,
  onLoadProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onResetDefault,
  onCheckService,
  onSelectDevice,
  onApplyConfig,
  onStartStream,
  onStopStream,
}: LiveControlPanelProps) {
  const [profileName, setProfileName] = useState('');
  const [newBlockKind, setNewBlockKind] = useState<CustomBlockKind>('lpf_fir');
  const [showComparison, setShowComparison] = useState(false);

  const customValidation = validateCustomChain(config.sampleRateHz, config.customChain);
  const serviceReachable = Boolean(health?.ok);

  const updateField = <K extends keyof LiveFrontEndConfig>(key: K, val: LiveFrontEndConfig[K]) => {
    onConfigChange({ ...config, [key]: val });
  };

  const addCustomBlock = () => {
    const id = `blk_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const tpl = BLOCK_TEMPLATES[newBlockKind];
    updateField('customChain', [...config.customChain, { id, ...tpl }]);
  };

  const updateCustomBlock = (id: string, patch: Partial<CustomBlockSpec>) => {
    updateField(
      'customChain',
      config.customChain.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    );
  };

  const removeCustomBlock = (id: string) => {
    updateField(
      'customChain',
      config.customChain.filter((b) => b.id !== id),
    );
  };

  const sampleRates = capabilities?.supportedSampleRatesHz?.length
    ? capabilities.supportedSampleRatesHz
    : [1_024_000, 1_400_000, 1_800_000, 2_048_000, 2_400_000, 2_560_000];

  const gainSteps = capabilities?.validGainsDb?.length ? capabilities.validGainsDb : null;

  return (
    <div className="space-y-4">
      {/* Local Native Python Service Connection */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Local Native RTL-SDR Service (127.0.0.1)
            </h3>
          </div>
          <span
            data-testid="live-service-status"
            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
              telemetry.streaming
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                : serviceReachable
                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40'
                : 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/40'
            }`}
          >
            {telemetry.streaming
              ? 'STREAMING LIVE I/Q'
              : serviceReachable
              ? 'SERVICE READY'
              : 'DISCONNECTED'}
          </span>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          Browser WebUSB/WinUSB is intentionally disabled. Live hardware control runs strictly through the local Python service (<code className="font-mono">rtl_sdr_local/</code>) bound to loopback <code className="font-mono">127.0.0.1</code> using binary <code className="font-mono">IQB2</code> WebSocket streaming.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          <label className="space-y-1 text-xs">
            <span className="text-[var(--text-muted)]">Service URL (loopback only)</span>
            <input
              type="text"
              value={serviceUrl}
              onChange={(e) => onServiceUrlChange(e.target.value)}
              placeholder="http://127.0.0.1:8765"
              className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-mono text-xs"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[var(--text-muted)]">Session Pairing Token</span>
            <input
              type="password"
              value={token}
              onChange={(e) => onTokenChange(e.target.value)}
              placeholder="Paste X-SDR-Token from terminal"
              className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] font-mono text-xs"
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={onCheckService}
              disabled={isConnecting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--accent-primary)] text-white text-xs font-medium hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isConnecting ? 'animate-spin' : ''}`} />
              Connect / Probe
            </button>
            {!telemetry.streaming ? (
              <button
                type="button"
                onClick={onStartStream}
                disabled={!serviceReachable || selectedDeviceIndex === null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[var(--text-primary)] text-xs font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" /> Start Stream
              </button>
            ) : (
              <button
                type="button"
                onClick={onStopStream}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-rose-600 text-white text-xs font-medium hover:opacity-90 cursor-pointer"
              >
                Stop Stream
              </button>
            )}
          </div>
        </div>

        {serviceError && (
          <div
            data-testid="live-service-error"
            className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{serviceError}</span>
          </div>
        )}

        {health && !health.driverInstalled && (
          <div className="flex items-start gap-2 rounded border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Python service is reachable, but <code className="font-mono">pyrtlsdr</code> / librtlsdr driver is not installed ({health.driverError ?? 'missing driver'}).
            </span>
          </div>
        )}

        {devices.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label className="text-xs text-[var(--text-muted)]">Dongle:</label>
            <select
              value={selectedDeviceIndex ?? ''}
              onChange={(e) => onSelectDevice(Number(e.target.value))}
              className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-xs font-mono text-[var(--text-primary)]"
            >
              {devices.map((d) => (
                <option key={d.index} value={d.index}>
                  #{d.index}: {d.name} {d.serial ? `(SN ${d.serial})` : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onApplyConfig}
              disabled={!serviceReachable || selectedDeviceIndex === null}
              className="px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-xs font-medium text-[var(--text-primary)] hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              Apply Hardware Settings
            </button>
          </div>
        )}

        {lastConfigure?.adjustments && lastConfigure.adjustments.length > 0 && (
          <div className="rounded border border-sky-500/30 bg-sky-500/10 p-2 text-[11px] text-sky-800 dark:text-sky-200 space-y-0.5">
            <div className="font-semibold">Driver-adjusted values:</div>
            {lastConfigure.adjustments.map((adj, idx) => (
              <div key={idx} className="font-mono">• {adj}</div>
            ))}
          </div>
        )}

        {/* Stream Telemetry Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-[11px] font-mono tabular-nums">
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Throughput</div>
            <div className="text-[var(--text-primary)]">{telemetry.throughputMsps.toFixed(2)} MS/s</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Bandwidth</div>
            <div className="text-[var(--text-primary)]">{telemetry.throughputMBps.toFixed(2)} MB/s</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Frames</div>
            <div className="text-[var(--text-primary)]">{telemetry.framesReceived.toLocaleString()}</div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Drops / Gaps</div>
            <div className={telemetry.droppedTotal > 0 || telemetry.sequenceGaps > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-primary)]'}>
              {telemetry.droppedTotal} / {telemetry.sequenceGaps}
            </div>
          </div>
          <div className="rounded bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] px-2.5 py-1.5">
            <div className="text-[var(--text-muted)] text-[10px]">Overflow / Clip</div>
            <div className={telemetry.overflowCount > 0 || telemetry.clippingCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-primary)]'}>
              {telemetry.overflowCount} / {telemetry.clippingCount}
            </div>
          </div>
        </div>
      </div>

      {/* Hardware Tuning Parameters (default starting profile: 102.1 MHz / 2.4 MS/s / 35 dB) */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Live Front-End Operating Parameters
          </h3>
          <button
            type="button"
            onClick={() => onConfigChange(DEFAULT_LIVE_CONFIG)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset 102.1 MHz Profile
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">Center RF Freq (MHz)</span>
            <input
              type="number"
              step={0.1}
              min={24}
              max={1766}
              value={Number((config.centerFreqHz / 1e6).toFixed(3))}
              onChange={(e) => updateField('centerFreqHz', Math.max(24e6, Number(e.target.value) * 1e6))}
              className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">Sample Rate (MS/s)</span>
            <select
              value={config.sampleRateHz}
              onChange={(e) => updateField('sampleRateHz', Number(e.target.value))}
              className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
            >
              {sampleRates.map((sr) => (
                <option key={sr} value={sr}>
                  {(sr / 1e6).toFixed(3)} MS/s
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">
              RF Gain ({config.gainDb.toFixed(1)} dB)
            </span>
            {gainSteps ? (
              <select
                value={config.gainDb}
                onChange={(e) => updateField('gainDb', Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
              >
                {gainSteps.map((g) => (
                  <option key={g} value={g}>{g.toFixed(1)} dB</option>
                ))}
              </select>
            ) : (
              <input
                type="range"
                min={0}
                max={49.6}
                step={0.5}
                value={config.gainDb}
                onChange={(e) => updateField('gainDb', Number(e.target.value))}
                className="w-full accent-[var(--accent-primary)] mt-2"
              />
            )}
          </label>

          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">
              Digital Offset ({(config.digitalOffsetHz / 1e3).toFixed(0)} kHz)
            </span>
            <input
              type="range"
              min={-Math.floor(config.sampleRateHz / 2.2 / 10_000) * 10_000}
              max={Math.floor(config.sampleRateHz / 2.2 / 10_000) * 10_000}
              step={10_000}
              value={config.digitalOffsetHz}
              onChange={(e) => updateField('digitalOffsetHz', Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)] mt-2"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">
              LPF Cutoff ({(config.lpfCutoffHz / 1e3).toFixed(0)} kHz center)
            </span>
            <input
              type="range"
              min={40_000}
              max={200_000}
              step={5_000}
              value={config.lpfCutoffHz}
              onChange={(e) => updateField('lpfCutoffHz', Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)] mt-2"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">
              Transition Width ({(config.lpfTransitionHz / 1e3).toFixed(0)} kHz)
            </span>
            <input
              type="range"
              min={10_000}
              max={80_000}
              step={5_000}
              value={config.lpfTransitionHz}
              onChange={(e) => updateField('lpfTransitionHz', Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)] mt-2"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[var(--text-muted)]">FIR Window</span>
            <select
              value={config.lpfWindow}
              onChange={(e) => updateField('lpfWindow', e.target.value as FirWindowKind)}
              className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
            >
              <option value="hamming">Hamming (53 dB)</option>
              <option value="hann">Hann (44 dB)</option>
              <option value="blackman">Blackman (74 dB)</option>
              <option value="rectangular">Rectangular (21 dB)</option>
            </select>
          </label>

          {config.archId === 'rational-resampler' ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Interp L</span>
                <input
                  type="number"
                  min={1}
                  max={32}
                  value={config.rationalInterp}
                  onChange={(e) => updateField('rationalInterp', Math.max(1, Math.min(32, Number(e.target.value))))}
                  className="w-full px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[var(--text-muted)]">Decim M</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={config.rationalDecim}
                  onChange={(e) => updateField('rationalDecim', Math.max(1, Math.min(64, Number(e.target.value))))}
                  className="w-full px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                />
              </label>
            </div>
          ) : (
            <label className="space-y-1">
              <span className="text-[var(--text-muted)]">Decimation (÷M)</span>
              <input
                type="number"
                min={1}
                max={32}
                value={config.decimation}
                onChange={(e) => updateField('decimation', Math.max(1, Math.min(32, Number(e.target.value))))}
                className="w-full px-2.5 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
              />
            </label>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
          <label className="inline-flex items-center gap-2 text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={config.enableDcBlock}
              onChange={(e) => updateField('enableDcBlock', e.target.checked)}
              className="accent-[var(--accent-primary)]"
            />
            Enable front-end DC blocker
          </label>
          <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
            Predicted baseband out:{' '}
            {config.archId === 'rational-resampler'
              ? ((config.sampleRateHz * config.rationalInterp) / config.rationalDecim / 1e3).toFixed(1)
              : config.archId === 'custom-chain'
              ? (customValidation.predictedOutputRateHz / 1e3).toFixed(1)
              : (config.sampleRateHz / config.decimation / 1e3).toFixed(1)}{' '}
            kS/s
            {frontEndResult && ` · ~${frontEndResult.estimatedMacsPerOutSample} MACs/out`}
          </span>
        </div>
      </div>

      {/* 6 Flexible Live Receiver Architectures */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Flexible Receiver Architecture (6 Real DSP Chains)
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowComparison((v) => !v)}
            className="text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
          >
            {showComparison ? 'Hide Comparison Table' : 'Compare All 6 Architectures'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {LIVE_ARCHITECTURES.map((arch) => {
            const active = config.archId === arch.id;
            return (
              <button
                key={arch.id}
                type="button"
                data-testid={`arch-card-${arch.id}`}
                onClick={() => updateField('archId', arch.id as LiveArchId)}
                className={`text-left rounded-md border p-3 transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] hover:border-[var(--accent-primary)]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">{arch.name}</span>
                  {active && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />}
                </div>
                <div className="mt-1 font-mono text-[10px] text-[var(--accent-primary)]">{arch.chainLabel}</div>
                <p className="mt-1 text-[11px] text-[var(--text-secondary)] leading-snug">{arch.summary}</p>
              </button>
            );
          })}
        </div>

        {showComparison && (
          <div className="overflow-x-auto rounded border border-[var(--border-hairline)]">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Architecture</th>
                  <th className="px-3 py-2 font-medium">Signal Flow</th>
                  <th className="px-3 py-2 font-medium">Relative CPU</th>
                  <th className="px-3 py-2 font-medium">Best Use</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)]">
                {LIVE_ARCHITECTURES.map((a) => (
                  <tr key={a.id} className={config.archId === a.id ? 'bg-[var(--accent-primary)]/5' : ''}>
                    <td className="px-3 py-2 font-semibold text-[var(--text-primary)]">{a.shortName}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{a.chainLabel}</td>
                    <td className="px-3 py-2">{a.relativeCpu}</td>
                    <td className="px-3 py-2">{a.bestFor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Custom Block Chain Builder */}
        {config.archId === 'custom-chain' && (
          <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Custom DSP Chain Builder (Validated Live)
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={newBlockKind}
                  onChange={(e) => setNewBlockKind(e.target.value as CustomBlockKind)}
                  className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)]"
                >
                  {Object.entries(BLOCK_TEMPLATES).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addCustomBlock}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {config.customChain.map((blk, idx) => {
                const rateInfo = customValidation.stageRates[idx];
                return (
                  <div
                    key={blk.id}
                    className="flex flex-wrap items-center gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                  >
                    <span className="font-mono text-[10px] text-[var(--text-muted)] w-5">#{idx + 1}</span>
                    <span className="font-semibold text-[var(--text-primary)] min-w-[120px]">{blk.label}</span>

                    {(blk.kind === 'nco_mix' || blk.kind === 'freq_xlating_fir') && (
                      <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        Offset Hz
                        <input
                          type="number"
                          value={blk.freqOffsetHz ?? 0}
                          onChange={(e) => updateCustomBlock(blk.id, { freqOffsetHz: Number(e.target.value) })}
                          className="w-20 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                        />
                      </label>
                    )}

                    {(blk.kind === 'lpf_fir' || blk.kind === 'freq_xlating_fir') && (
                      <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        fc Hz
                        <input
                          type="number"
                          value={blk.cutoffHz ?? 100_000}
                          onChange={(e) => updateCustomBlock(blk.id, { cutoffHz: Number(e.target.value) })}
                          className="w-20 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                        />
                      </label>
                    )}

                    {blk.kind === 'rational_resample' && (
                      <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        L
                        <input
                          type="number"
                          min={1}
                          max={32}
                          value={blk.interp ?? 1}
                          onChange={(e) => updateCustomBlock(blk.id, { interp: Number(e.target.value) })}
                          className="w-14 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                        />
                      </label>
                    )}

                    {(blk.kind === 'decimate' || blk.kind === 'freq_xlating_fir' || blk.kind === 'rational_resample') && (
                      <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        ÷M
                        <input
                          type="number"
                          min={1}
                          max={64}
                          value={blk.decimation ?? 10}
                          onChange={(e) => updateCustomBlock(blk.id, { decimation: Number(e.target.value) })}
                          className="w-14 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                        />
                      </label>
                    )}

                    {blk.kind === 'gain' && (
                      <label className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        dB
                        <input
                          type="number"
                          value={blk.gainDb ?? 0}
                          onChange={(e) => updateCustomBlock(blk.id, { gainDb: Number(e.target.value) })}
                          className="w-16 px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] font-mono text-[var(--text-primary)]"
                        />
                      </label>
                    )}

                    {rateInfo && (
                      <span className="ml-auto font-mono text-[10px] text-[var(--text-muted)] tabular-nums">
                        {(rateInfo.rateInHz / 1e3).toFixed(0)} → {(rateInfo.rateOutHz / 1e3).toFixed(0)} kS/s
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => removeCustomBlock(blk.id)}
                      className="p-1 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                      aria-label={`Remove ${blk.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            {customValidation.errors.map((err, i) => (
              <div key={i} className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                Error: {err}
              </div>
            ))}
            {customValidation.warnings.map((w, i) => (
              <div key={i} className="text-[11px] text-amber-600 dark:text-amber-400">
                Warning: {w}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Saved Lab Profiles (localStorage only) */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-[var(--text-primary)]">
            Saved Live Profiles (localStorage)
          </h3>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Profile name..."
              className="px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] text-xs text-[var(--text-primary)] w-36"
            />
            <button
              type="button"
              onClick={() => {
                if (!profileName.trim()) return;
                onSaveProfile(profileName.trim());
                setProfileName('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] text-white text-xs font-medium cursor-pointer"
            >
              <Save className="w-3 h-3" /> Save
            </button>
          </div>
        </div>

        {profiles.length === 0 ? (
          <p className="text-[11px] text-[var(--text-muted)]">
            No custom profiles saved yet. Save your active architecture & tuning settings to recall later.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {profiles.map((p) => (
              <div
                key={p.id}
                className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] px-2.5 py-1 text-xs"
              >
                <button
                  type="button"
                  onClick={() => onLoadProfile(p.id)}
                  className="font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)] cursor-pointer"
                >
                  {p.name}
                </button>
                <button
                  type="button"
                  onClick={() => onDuplicateProfile(p.id)}
                  title="Duplicate"
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteProfile(p.id)}
                  title="Delete"
                  className="text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

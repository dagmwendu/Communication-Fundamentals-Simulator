import { useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  DEFAULT_AM_BROADCAST_PARAMS,
  evaluateAmBroadcastSystem,
  type AmBroadcastParams,
  type AmRegionPreset,
} from '../../engine/amBroadcastSystem';
import type { EndToEndMediaSource, TypicalParamBadge } from '../../engine/endToEndShared';
import { EndToEndSystemTemplate } from './EndToEndSystemTemplate';
import { decodeUploadedAudioFile } from './useEndToEndAudio';

export function AmBroadcastSystemPage() {
  const [params, setParams] = useState<AmBroadcastParams>(DEFAULT_AM_BROADCAST_PARAMS);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const result = useMemo(() => evaluateAmBroadcastSystem(params), [params]);

  const applyRegionPreset = (preset: AmRegionPreset) => {
    if (preset === 'itu-r1-9khz') {
      setParams((p) => ({
        ...p,
        regionPreset: 'itu-r1-9khz',
        txCarrierKhz: 999,
        rxDialKhz: 999,
        rxIfBandwidthKhz: 9,
        interfererOffsetKhz: p.interfererOffsetKhz === 0 ? 0 : 9,
      }));
    } else {
      setParams((p) => ({
        ...p,
        regionPreset: 'itu-r2-10khz',
        txCarrierKhz: 1000,
        rxDialKhz: 1000,
        rxIfBandwidthKhz: 10,
        interfererOffsetKhz: p.interfererOffsetKhz === 0 ? 0 : 10,
      }));
    }
  };

  const handleAudioUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadErr(null);
    try {
      const decoded = await decodeUploadedAudioFile(file);
      setUploadedName(decoded.fileName);
      setParams((p) => ({
        ...p,
        sourceKind: 'audio-file',
        followSignalTone: false,
        customAudioSamples: decoded.left,
      }));
    } catch {
      setUploadErr('Could not decode audio file. Try a standard WAV, MP3, or OGG clip.');
    }
  };

  const typicalBadges: TypicalParamBadge[] = [
    {
      label: 'MW Band',
      value: `${params.txCarrierKhz} kHz`,
      note: '530–1700 kHz carrier',
    },
    {
      label: 'Channel Spacing',
      value: params.regionPreset === 'itu-r1-9khz' ? '9 kHz (ITU R1/3)' : '10 kHz (ITU R2)',
      note: 'Regional MW raster',
    },
    {
      label: 'Superhet IF',
      value: `${params.rxIfKhz} kHz`,
      note: 'Standard MW IF',
    },
    {
      label: 'Audio Bandwidth',
      value: `${(params.audioBandwidthHz / 1000).toFixed(1)} kHz`,
      note: `RF BW = ${((2 * params.audioBandwidthHz) / 1000).toFixed(1)} kHz`,
    },
    {
      label: 'Modulation Index μ',
      value: params.modIndex.toFixed(2),
      note: params.audioLimiterMode === 'normal' ? 'Limiter keeps μ ≤ 0.95' : 'Experimental μ allowed',
    },
  ];

  const regionalPresetSlot = (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-1.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        Regional MW Preset
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => applyRegionPreset('itu-r2-10khz')}
          className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
            params.regionPreset === 'itu-r2-10khz'
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          ITU Region 2 (10 kHz)
        </button>
        <button
          type="button"
          onClick={() => applyRegionPreset('itu-r1-9khz')}
          className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
            params.regionPreset === 'itu-r1-9khz'
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          ITU Region 1/3 (9 kHz)
        </button>
      </div>
    </div>
  );

  const controlsSlot = (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* SOURCE CONTROLS */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          1. Source &amp; Limiter
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">Program audio source</span>
          <select
            value={params.sourceKind}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                sourceKind: e.target.value as EndToEndMediaSource,
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="music">Studio Music Chord</option>
            <option value="speech">Broadcast Speech</option>
            <option value="test-tone">Calibrated Single Tone</option>
            <option value="audio-file">
              {uploadedName ? `Uploaded: ${uploadedName}` : 'Uploaded Audio Clip'}
            </option>
          </select>
        </label>

        <div className="flex items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] hover:border-[var(--accent-primary)] cursor-pointer">
            <Upload className="h-3.5 w-3.5 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Upload WAV/MP3</span>
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => void handleAudioUpload(e.target.files?.[0])}
              className="hidden"
            />
          </label>
          {uploadedName && (
            <span className="text-[10px] text-[var(--text-muted)] truncate">{uploadedName}</span>
          )}
        </div>
        {uploadErr && <div className="text-[11px] text-amber-600">{uploadErr}</div>}

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Tone frequency f_m</span>
            <span className="font-mono text-[var(--text-primary)]">{params.toneFreqHz} Hz</span>
          </div>
          <input
            type="range"
            min={250}
            max={2500}
            step={10}
            value={params.toneFreqHz}
            onChange={(e) => setParams((p) => ({ ...p, toneFreqHz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Audio bandwidth W</span>
            <span className="font-mono text-[var(--text-primary)]">
              {(params.audioBandwidthHz / 1000).toFixed(1)} kHz
            </span>
          </div>
          <input
            type="range"
            min={2500}
            max={7500}
            step={250}
            value={params.audioBandwidthHz}
            onChange={(e) => setParams((p) => ({ ...p, audioBandwidthHz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">Modulation peak limiter</span>
          <select
            data-testid="am-limiter-mode"
            value={params.audioLimiterMode}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                audioLimiterMode: e.target.value as 'normal' | 'experimental-overmod',
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="normal">Normal Broadcast Limiter (μ ≤ 0.95)</option>
            <option value="experimental-overmod">Experimental Over-Modulation (μ &gt; 1)</option>
          </select>
        </label>
      </div>

      {/* TRANSMITTER CONTROLS */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          2. Transmitter
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Modulation index μ</span>
            <span className="font-mono text-[var(--text-primary)]">{params.modIndex.toFixed(2)}</span>
          </div>
          <input
            data-testid="am-mod-index-slider"
            type="range"
            min={0.15}
            max={1.45}
            step={0.01}
            value={params.modIndex}
            onChange={(e) => setParams((p) => ({ ...p, modIndex: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">TX Carrier f_c</span>
            <span className="font-mono text-[var(--text-primary)]">{params.txCarrierKhz} kHz</span>
          </div>
          <input
            type="range"
            min={540}
            max={1680}
            step={params.regionPreset === 'itu-r1-9khz' ? 9 : 10}
            value={params.txCarrierKhz}
            onChange={(e) => setParams((p) => ({ ...p, txCarrierKhz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Carrier freq error</span>
            <span className="font-mono text-[var(--text-primary)]">
              {params.carrierFreqErrorPpm >= 0 ? `+${params.carrierFreqErrorPpm}` : params.carrierFreqErrorPpm} ppm
            </span>
          </div>
          <input
            type="range"
            min={-1500}
            max={1500}
            step={50}
            value={params.carrierFreqErrorPpm}
            onChange={(e) => setParams((p) => ({ ...p, carrierFreqErrorPpm: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">TX Power P_T</span>
            <span className="font-mono text-[var(--text-primary)]">{params.txPowerKw} kW</span>
          </div>
          <input
            type="range"
            min={1}
            max={100}
            step={1}
            value={params.txPowerKw}
            onChange={(e) => setParams((p) => ({ ...p, txPowerKw: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">TX Antenna gain</span>
            <span className="font-mono text-[var(--text-primary)]">{params.txAntennaGainDbi.toFixed(1)} dBi</span>
          </div>
          <input
            type="range"
            min={-2}
            max={6}
            step={0.2}
            value={params.txAntennaGainDbi}
            onChange={(e) => setParams((p) => ({ ...p, txAntennaGainDbi: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      </div>

      {/* CHANNEL CONTROLS */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          3. MW Channel &amp; Noise
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Distance d</span>
            <span className="font-mono text-[var(--text-primary)]">{params.distanceKm} km</span>
          </div>
          <input
            type="range"
            min={2}
            max={240}
            step={2}
            value={params.distanceKm}
            onChange={(e) => setParams((p) => ({ ...p, distanceKm: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div className="space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">Propagation regime</span>
          <div className="grid grid-cols-2 gap-1.5">
            {(['day', 'night'] as const).map((tod) => (
              <button
                key={tod}
                type="button"
                onClick={() => setParams((p) => ({ ...p, timeOfDay: tod }))}
                className={`px-2 py-1 rounded text-xs font-medium border cursor-pointer ${
                  params.timeOfDay === tod
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                {tod === 'day' ? 'Day (Ground)' : 'Night (Sky-wave)'}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Fading depth</span>
            <span className="font-mono text-[var(--text-primary)]">{params.fadingDepthDb.toFixed(1)} dB</span>
          </div>
          <input
            type="range"
            min={0}
            max={14}
            step={0.5}
            value={params.fadingDepthDb}
            onChange={(e) => setParams((p) => ({ ...p, fadingDepthDb: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Atmospheric/man-made noise</span>
            <span className="font-mono text-[var(--text-primary)]">{params.envNoiseLevel.toFixed(1)}</span>
          </div>
          <input
            type="range"
            min={1}
            max={10}
            step={0.5}
            value={params.envNoiseLevel}
            onChange={(e) => setParams((p) => ({ ...p, envNoiseLevel: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div className="space-y-1.5 pt-1 border-t border-[var(--border-hairline)]">
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span className="text-[var(--text-secondary)] font-medium">Adjacent/co-channel station</span>
            <input
              type="checkbox"
              checked={params.interfererEnabled}
              onChange={(e) => setParams((p) => ({ ...p, interfererEnabled: e.target.checked }))}
              className="accent-[var(--accent-primary)]"
            />
          </label>
          {params.interfererEnabled && (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={params.interfererOffsetKhz}
                onChange={(e) => setParams((p) => ({ ...p, interfererOffsetKhz: Number(e.target.value) }))}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-1 text-[11px] text-[var(--text-primary)]"
              >
                <option value={0}>0 kHz (Co-ch)</option>
                <option value={params.regionPreset === 'itu-r1-9khz' ? 9 : 10}>
                  +{params.regionPreset === 'itu-r1-9khz' ? 9 : 10} kHz (Adj)
                </option>
                <option value={params.regionPreset === 'itu-r1-9khz' ? 18 : 20}>
                  +{params.regionPreset === 'itu-r1-9khz' ? 18 : 20} kHz (2nd)
                </option>
              </select>
              <select
                value={params.interfererLevelDbRel}
                onChange={(e) => setParams((p) => ({ ...p, interfererLevelDbRel: Number(e.target.value) }))}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-1 text-[11px] text-[var(--text-primary)]"
              >
                <option value={-18}>-18 dB</option>
                <option value={-6}>-6 dB</option>
                <option value={0}>0 dB</option>
                <option value={6}>+6 dB</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* RECEIVER & DEMODULATOR CONTROLS */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          4. Superhet &amp; Detector
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between items-center text-xs">
            <span className="text-[var(--text-secondary)]">RX Dial tuning</span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[var(--text-primary)]">{params.rxDialKhz} kHz</span>
              {params.rxDialKhz !== params.txCarrierKhz && (
                <button
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, rxDialKhz: p.txCarrierKhz }))}
                  className="text-[10px] text-[var(--accent-primary)] underline cursor-pointer"
                >
                  Sync
                </button>
              )}
            </div>
          </div>
          <input
            type="range"
            min={540}
            max={1680}
            step={params.regionPreset === 'itu-r1-9khz' ? 9 : 10}
            value={params.rxDialKhz}
            onChange={(e) => setParams((p) => ({ ...p, rxDialKhz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">LO Injection</span>
            <select
              value={params.rxLoInjection}
              onChange={(e) =>
                setParams((p) => ({
                  ...p,
                  rxLoInjection: e.target.value as 'high-side' | 'low-side',
                }))
              }
              className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
            >
              <option value="high-side">High (f_c + f_IF)</option>
              <option value="low-side">Low (f_c − f_IF)</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">IF (typical 455)</span>
            <input
              type="number"
              min={350}
              max={600}
              step={5}
              value={params.rxIfKhz}
              onChange={(e) =>
                setParams((p) => ({
                  ...p,
                  rxIfKhz: Math.max(350, Math.min(600, Number(e.target.value) || 455)),
                }))
              }
              className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-mono text-[var(--text-primary)]"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">IF Bandwidth</span>
            <span className="font-mono text-[var(--text-primary)]">{params.rxIfBandwidthKhz} kHz</span>
          </div>
          <input
            type="range"
            min={4}
            max={24}
            step={1}
            value={params.rxIfBandwidthKhz}
            onChange={(e) => setParams((p) => ({ ...p, rxIfBandwidthKhz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-[var(--text-secondary)] font-medium">AGC Feedback Loop</span>
          <input
            type="checkbox"
            checked={params.agcEnabled}
            onChange={(e) => setParams((p) => ({ ...p, agcEnabled: e.target.checked }))}
            className="accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Envelope detector RC</span>
            <span className="font-mono text-[var(--text-primary)]">{params.envelopeRcUs} μs</span>
          </div>
          <input
            data-testid="am-rc-slider"
            type="range"
            min={20}
            max={1600}
            step={20}
            value={params.envelopeRcUs}
            onChange={(e) => setParams((p) => ({ ...p, envelopeRcUs: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      </div>
    </div>
  );

  return (
    <EndToEndSystemTemplate
      systemLabel="Medium-Wave AM Broadcast"
      overview="Follows studio voice or music end-to-end through an ITU medium-wave AM broadcast transmitter, daytime ground-wave / nighttime sky-wave propagation channel, and superheterodyne receiver with AGC and diode envelope detection."
      realLifePurpose="Provides wide-area regional and continental audio broadcasting across 530–1700 kHz with simple low-cost envelope-detector receivers."
      whyModulationNeeded="Audio at 300 Hz–5 kHz has wavelengths of 60–1000 km; translating it to ~1 MHz shrinks a quarter-wave monopole tower to ~75 m and lets dozens of stations share the MW band by frequency-division multiplexing."
      typicalBadges={typicalBadges}
      regionalPresetSlot={regionalPresetSlot}
      controlsSlot={controlsSlot}
      followSignalTone={params.followSignalTone}
      onToggleFollowSignal={(next) => setParams((p) => ({ ...p, followSignalTone: next }))}
      onResetDefaults={() => {
        setParams(DEFAULT_AM_BROADCAST_PARAMS);
        setUploadedName(null);
        setUploadErr(null);
      }}
      result={result}
    />
  );
}

import { useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  DEFAULT_FM_STEREO_PARAMS,
  evaluateFmStereoSystem,
  type FmDemodMethod,
  type FmRegionPreset,
  type FmStereoParams,
  type FmStereoProgramMode,
  type FmTxArchitecture,
} from '../../engine/fmStereoSystem';
import type { TypicalParamBadge } from '../../engine/endToEndShared';
import { EndToEndSystemTemplate } from './EndToEndSystemTemplate';
import { decodeUploadedAudioFile } from './useEndToEndAudio';

export function FmStereoSystemPage() {
  const [params, setParams] = useState<FmStereoParams>(DEFAULT_FM_STEREO_PARAMS);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const result = useMemo(() => evaluateFmStereoSystem(params), [params]);

  const applyRegionPreset = (preset: FmRegionPreset) => {
    if (preset === 'europe-50us-100khz') {
      setParams((p) => ({
        ...p,
        regionPreset: 'europe-50us-100khz',
        emphasisUs: 50,
        rxIfBandwidthKhz: 180,
        interfererOffsetKhz: p.interfererOffsetKhz === 0 ? 0 : 100,
      }));
    } else {
      setParams((p) => ({
        ...p,
        regionPreset: 'americas-75us-200khz',
        emphasisUs: 75,
        rxIfBandwidthKhz: 200,
        interfererOffsetKhz: p.interfererOffsetKhz === 0 ? 0 : 200,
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
        programMode: 'audio-file',
        followSignalTone: false,
        customAudioLeft: decoded.left,
        customAudioRight: decoded.right,
      }));
    } catch {
      setUploadErr('Could not decode audio file. Try a standard WAV, MP3, or OGG clip.');
    }
  };

  const typicalBadges: TypicalParamBadge[] = [
    {
      label: 'VHF FM Band',
      value: `${params.txCarrierMhz.toFixed(1)} MHz`,
      note: '87.5–108.0 MHz',
    },
    {
      label: 'Peak Deviation Δf',
      value: `±${params.peakDeviationKhz} kHz`,
      note: 'Carson BW ≈ 180–256 kHz',
    },
    {
      label: 'Pre/De-emphasis',
      value: params.emphasisUs === 0 ? 'Bypassed (0 μs)' : `${params.emphasisUs} μs`,
      note: params.regionPreset === 'europe-50us-100khz' ? 'ITU-R1 50 μs' : 'FCC 75 μs',
    },
    {
      label: 'Stereo Multiplex',
      value: params.stereoEnabled ? '19 kHz Pilot + 38 kHz L−R' : 'Mono (L+R only)',
      note: 'Backwards-compatible MPX',
    },
    {
      label: 'Superhet IF',
      value: `${params.rxIfMhz.toFixed(1)} MHz`,
      note: 'Standard VHF FM IF',
    },
  ];

  const regionalPresetSlot = (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-1.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        Regional FM Preset
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => applyRegionPreset('americas-75us-200khz')}
          className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
            params.regionPreset === 'americas-75us-200khz'
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          Americas / KR (75 μs · 200 kHz)
        </button>
        <button
          type="button"
          onClick={() => applyRegionPreset('europe-50us-100khz')}
          className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
            params.regionPreset === 'europe-50us-100khz'
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          Europe / Africa (50 μs · 100 kHz)
        </button>
      </div>
    </div>
  );

  // Extract stereo separation measurement from Stage 15 if available
  const stage15 = result.stages[14];
  const sepMeas = stage15?.measurements.find((m) => m.label.includes('Sep'));

  const extraComparisonMetrics = [
    ...(sepMeas
      ? [{ label: 'Stereo Separation', value: sepMeas.value, unit: sepMeas.unit }]
      : []),
    ...(result.beforeAfter.rightOutputSnrDb !== undefined
      ? [
          {
            label: 'Right Ch Output SNR',
            value: result.beforeAfter.rightOutputSnrDb.toFixed(1),
            unit: 'dB',
          },
        ]
      : []),
  ];

  const controlsSlot = (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* 1. STUDIO SOURCE & MPX */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          1. Studio L/R &amp; MPX
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">Program mode</span>
          <select
            value={params.programMode}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                programMode: e.target.value as FmStereoProgramMode,
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="stereo-music">Stereo Music (Independent L &amp; R)</option>
            <option value="mono-speech">Mono Speech (L = R)</option>
            <option value="left-only">Left Channel Only (Crosstalk Test)</option>
            <option value="right-only">Right Channel Only (Crosstalk Test)</option>
            <option value="audio-file">
              {uploadedName ? `Uploaded: ${uploadedName}` : 'Uploaded Stereo/Mono Audio'}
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
            <span className="text-[var(--text-secondary)]">Left tone f_L</span>
            <span className="font-mono text-[var(--text-primary)]">{params.toneFreqLeftHz} Hz</span>
          </div>
          <input
            type="range"
            min={350}
            max={4000}
            step={25}
            value={params.toneFreqLeftHz}
            onChange={(e) => setParams((p) => ({ ...p, toneFreqLeftHz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Right tone f_R</span>
            <span className="font-mono text-[var(--text-primary)]">{params.toneFreqRightHz} Hz</span>
          </div>
          <input
            type="range"
            min={350}
            max={4500}
            step={25}
            value={params.toneFreqRightHz}
            onChange={(e) => setParams((p) => ({ ...p, toneFreqRightHz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-[var(--text-secondary)] font-medium">Stereo MPX (19 kHz + 38 kHz)</span>
          <input
            data-testid="fm-stereo-toggle"
            type="checkbox"
            checked={params.stereoEnabled}
            onChange={(e) => setParams((p) => ({ ...p, stereoEnabled: e.target.checked }))}
            className="accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">Pre/De-emphasis τ</span>
          <select
            value={params.emphasisUs}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                emphasisUs: Number(e.target.value) as 0 | 50 | 75,
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value={75}>75 μs (Americas / KR)</option>
            <option value={50}>50 μs (Europe / Africa)</option>
            <option value={0}>0 μs (Bypassed / Flat)</option>
          </select>
        </label>
      </div>

      {/* 2. FM TRANSMITTER */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          2. FM Modulator &amp; PA
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">FM Generation Architecture</span>
          <select
            data-testid="fm-arch-select"
            value={params.txArchitecture}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                txArchitecture: e.target.value as FmTxArchitecture,
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="direct-vco">Direct VCO / Varactor FM</option>
            <option value="armstrong-indirect">Indirect Armstrong (NBFM × N)</option>
          </select>
        </label>

        {params.txArchitecture === 'armstrong-indirect' && (
          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Frequency multiplier N</span>
              <span className="font-mono text-[var(--text-primary)]">×{params.armstrongMultiplierN}</span>
            </div>
            <input
              type="range"
              min={4}
              max={24}
              step={2}
              value={params.armstrongMultiplierN}
              onChange={(e) =>
                setParams((p) => ({ ...p, armstrongMultiplierN: Number(e.target.value) }))
              }
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        )}

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Peak deviation Δf</span>
            <span className="font-mono text-[var(--text-primary)]">±{params.peakDeviationKhz} kHz</span>
          </div>
          <input
            type="range"
            min={15}
            max={75}
            step={5}
            value={params.peakDeviationKhz}
            onChange={(e) => setParams((p) => ({ ...p, peakDeviationKhz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">TX Carrier f_c</span>
            <span className="font-mono text-[var(--text-primary)]">{params.txCarrierMhz.toFixed(1)} MHz</span>
          </div>
          <input
            type="range"
            min={87.5}
            max={107.9}
            step={0.2}
            value={params.txCarrierMhz}
            onChange={(e) => setParams((p) => ({ ...p, txCarrierMhz: Number(e.target.value) }))}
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
      </div>

      {/* 3. VHF CHANNEL */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          3. VHF LOS &amp; Multipath
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Distance d</span>
            <span className="font-mono text-[var(--text-primary)]">{params.distanceKm} km</span>
          </div>
          <input
            type="range"
            min={1}
            max={140}
            step={1}
            value={params.distanceKm}
            onChange={(e) => setParams((p) => ({ ...p, distanceKm: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Terrain shadow loss</span>
            <span className="font-mono text-[var(--text-primary)]">{params.terrainShadowLossDb.toFixed(1)} dB</span>
          </div>
          <input
            type="range"
            min={0}
            max={28}
            step={1}
            value={params.terrainShadowLossDb}
            onChange={(e) => setParams((p) => ({ ...p, terrainShadowLossDb: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Multipath depth</span>
            <span className="font-mono text-[var(--text-primary)]">{params.multipathDepthDb.toFixed(1)} dB</span>
          </div>
          <input
            type="range"
            min={0}
            max={14}
            step={0.5}
            value={params.multipathDepthDb}
            onChange={(e) => setParams((p) => ({ ...p, multipathDepthDb: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">VHF Noise floor scale</span>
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
            <span className="text-[var(--text-secondary)] font-medium">Adjacent FM interferer</span>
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
                <option value={0}>0 kHz (Capture)</option>
                <option value={100}>+100 kHz</option>
                <option value={200}>+200 kHz (Adj)</option>
              </select>
              <select
                value={params.interfererLevelDbRel}
                onChange={(e) => setParams((p) => ({ ...p, interfererLevelDbRel: Number(e.target.value) }))}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-1 text-[11px] text-[var(--text-primary)]"
              >
                <option value={-18}>-18 dB</option>
                <option value={-10}>-10 dB</option>
                <option value={-3}>-3 dB</option>
                <option value={3}>+3 dB</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {/* 4. SUPERHET, DEMODULATOR & STEREO DECODER */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          4. Limiter, Demod &amp; 38 kHz
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between items-center text-xs">
            <span className="text-[var(--text-secondary)]">RX Dial tuning</span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[var(--text-primary)]">{params.rxDialMhz.toFixed(1)} MHz</span>
              {Math.abs(params.rxDialMhz - params.txCarrierMhz) > 0.01 && (
                <button
                  type="button"
                  onClick={() => setParams((p) => ({ ...p, rxDialMhz: p.txCarrierMhz }))}
                  className="text-[10px] text-[var(--accent-primary)] underline cursor-pointer"
                >
                  Sync
                </button>
              )}
            </div>
          </div>
          <input
            type="range"
            min={87.5}
            max={107.9}
            step={0.2}
            value={params.rxDialMhz}
            onChange={(e) => setParams((p) => ({ ...p, rxDialMhz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">Demodulator</span>
            <select
              data-testid="fm-demod-select"
              value={params.demodMethod}
              onChange={(e) =>
                setParams((p) => ({ ...p, demodMethod: e.target.value as FmDemodMethod }))
              }
              className="w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]"
            >
              <option value="discriminator">Discriminator</option>
              <option value="pll">2nd-Order PLL</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--text-secondary)]">IF (typ. 10.7 MHz)</span>
            <input
              type="number"
              min={8.0}
              max={14.0}
              step={0.1}
              value={params.rxIfMhz}
              onChange={(e) =>
                setParams((p) => ({
                  ...p,
                  rxIfMhz: Math.max(8, Math.min(14, Number(e.target.value) || 10.7)),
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
            min={90}
            max={280}
            step={10}
            value={params.rxIfBandwidthKhz}
            onChange={(e) => setParams((p) => ({ ...p, rxIfBandwidthKhz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-[var(--text-secondary)] font-medium">Hard Limiter (Strip AM noise)</span>
          <input
            type="checkbox"
            checked={params.limiterEnabled}
            onChange={(e) => setParams((p) => ({ ...p, limiterEnabled: e.target.checked }))}
            className="accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">38 kHz phase error φ</span>
            <span className="font-mono text-[var(--text-primary)]">{params.phaseError38kDeg}°</span>
          </div>
          <input
            data-testid="fm-phase-error-slider"
            type="range"
            min={-60}
            max={60}
            step={5}
            value={params.phaseError38kDeg}
            onChange={(e) => setParams((p) => ({ ...p, phaseError38kDeg: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      </div>
    </div>
  );

  return (
    <EndToEndSystemTemplate
      systemLabel="VHF FM Broadcast & Stereo Multiplex"
      overview="Traces Left and Right studio audio end-to-end through 50/75 μs pre-emphasis, the 0–53 kHz Stereo MPX composite (L+R, 19 kHz pilot, and 38 kHz L−R DSB-SC), Direct VCO or Armstrong FM modulation, VHF propagation, superheterodyne IF limiting, discriminator/PLL demodulation, pilot-locked stereo matrix decoding, and de-emphasis."
      realLifePurpose="Delivers high-fidelity noise-resistant stereo audio across 87.5–108 MHz with backwards compatibility for monophonic receivers."
      whyModulationNeeded="Translating the 53 kHz stereo multiplex to ~98 MHz allows compact ~1.5 m half-wave dipoles, wide ±75 kHz deviation for wideband FM SNR improvement, and constant-envelope Class-C PA efficiency."
      typicalBadges={typicalBadges}
      regionalPresetSlot={regionalPresetSlot}
      controlsSlot={controlsSlot}
      followSignalTone={params.followSignalTone}
      onToggleFollowSignal={(next) => setParams((p) => ({ ...p, followSignalTone: next }))}
      onResetDefaults={() => {
        setParams(DEFAULT_FM_STEREO_PARAMS);
        setUploadedName(null);
        setUploadErr(null);
      }}
      result={result}
      extraComparisonMetrics={extraComparisonMetrics}
    />
  );
}

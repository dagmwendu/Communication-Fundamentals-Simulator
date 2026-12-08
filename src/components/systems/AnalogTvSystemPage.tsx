import { useMemo, useState } from 'react';
import { AlertTriangle, Upload } from 'lucide-react';
import {
  DEFAULT_ANALOG_TV_PARAMS,
  TV_STANDARD_PROFILES,
  evaluateAnalogTvSystem,
  type AnalogTvParams,
  type TvDetectorMode,
  type TvLoInjection,
  type TvSceneKind,
  type TvStandardId,
} from '../../engine/analogTvSystem';
import type { EndToEndMediaSource, TypicalParamBadge } from '../../engine/endToEndShared';
import { EndToEndSystemTemplate } from './EndToEndSystemTemplate';
import { TvPictureComparisonPanel } from './TvPictureComparisonPanel';
import { decodeUploadedAudioFile } from './useEndToEndAudio';

export function AnalogTvSystemPage() {
  const [params, setParams] = useState<AnalogTvParams>(DEFAULT_ANALOG_TV_PARAMS);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const result = useMemo(() => evaluateAnalogTvSystem(params), [params]);
  const profile = TV_STANDARD_PROFILES[params.standardId];

  const applyStandardPreset = (standardId: TvStandardId) => {
    const prof = TV_STANDARD_PROFILES[standardId];
    setParams((p) => ({
      ...p,
      standardId,
      channelBandwidthMhz: prof.channelBandwidthMhz,
      videoBandwidthMhz: prof.defaultVideoBandwidthMhz,
      vsbVestigeMhz: prof.defaultVsbVestigeMhz,
      soundOffsetMhz: prof.defaultSoundOffsetMhz,
      soundDeviationKhz: prof.defaultSoundDeviationKhz,
      pictureCarrierMhz: prof.defaultPictureCarrierMhz,
      rxDialMhz: prof.defaultPictureCarrierMhz,
      rxIfPictureMhz: prof.defaultIfPictureMhz,
      rxIfBandwidthMhz: Math.min(prof.channelBandwidthMhz - 0.5, prof.defaultVideoBandwidthMhz + prof.defaultVsbVestigeMhz + 0.45),
    }));
  };

  const handleAudioUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadErr(null);
    try {
      const decoded = await decodeUploadedAudioFile(file);
      setUploadedName(decoded.fileName);
      setParams((p) => ({
        ...p,
        audioSourceKind: 'audio-file',
        followSignalTone: false,
        customAudioSamples: decoded.left,
      }));
    } catch {
      setUploadErr('Could not decode audio file. Try a standard WAV, MP3, or OGG clip.');
    }
  };

  const typicalBadges: TypicalParamBadge[] = [
    {
      label: 'Channel Mask',
      value: `${params.channelBandwidthMhz.toFixed(1)} MHz`,
      note: profile.regionLabel,
    },
    {
      label: 'Video BW / Vestige',
      value: `${params.videoBandwidthMhz.toFixed(1)} / −${params.vsbVestigeMhz.toFixed(2)} MHz`,
      note: `${profile.polarity === 'negative' ? 'Negative' : 'Positive'} VSB-AM`,
    },
    {
      label: 'FM Sound Offset',
      value: `+${params.soundOffsetMhz.toFixed(1)} MHz`,
      note: `Δf = ±${params.soundDeviationKhz} kHz`,
    },
    {
      label: 'Raster Standard',
      value: `${profile.linesPerFrame} lines / ${profile.frameRateHz} fps`,
      note: `${profile.linePeriodUs.toFixed(2)} μs per line`,
    },
    {
      label: 'Picture IF Center',
      value: `${params.rxIfPictureMhz.toFixed(2)} MHz`,
      note: `Nyquist slope ±${params.vsbVestigeMhz.toFixed(2)} MHz`,
    },
  ];

  const regionalPresetSlot = (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-1.5">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        Regional TV Standard Profile
      </div>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(TV_STANDARD_PROFILES) as TvStandardId[]).map((id) => {
          const p = TV_STANDARD_PROFILES[id];
          return (
            <button
              key={id}
              type="button"
              data-testid={`tv-preset-${id}`}
              onClick={() => applyStandardPreset(id)}
              className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
                params.standardId === id
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  const controlsSlot = (
    <div className="space-y-4">
      {result.incompatibilityWarnings.length > 0 && (
        <div
          data-testid="tv-compatibility-warnings"
          className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <div className="font-semibold">Custom Parameter Standard Compatibility Warning</div>
            {result.incompatibilityWarnings.map((w, idx) => (
              <div key={idx}>{w}</div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. SCENE & PROGRAM SOUND */}
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
            1. Scene &amp; Sound Source
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-secondary)]">2D Test Scene</span>
            <select
              data-testid="tv-scene-select"
              value={params.sceneKind}
              onChange={(e) => setParams((p) => ({ ...p, sceneKind: e.target.value as TvSceneKind }))}
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="test-card">Broadcast Test Card (Circle &amp; Grid)</option>
              <option value="bars-resolution">Luminance Bars &amp; Fine Gratings</option>
              <option value="broadcast-tower">Tower Silhouette &amp; Horizon</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-secondary)]">Accompanying TV Audio</span>
            <select
              value={params.audioSourceKind}
              onChange={(e) =>
                setParams((p) => ({
                  ...p,
                  audioSourceKind: e.target.value as EndToEndMediaSource,
                }))
              }
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="speech">Studio Announcer Speech</option>
              <option value="music">Broadcast Program Music</option>
              <option value="test-tone">Calibrated Audio Tone</option>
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
          </div>
          {uploadErr && <div className="text-[11px] text-amber-600">{uploadErr}</div>}

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Video BW W_v</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.videoBandwidthMhz.toFixed(1)} MHz
              </span>
            </div>
            <input
              data-testid="tv-video-bw-slider"
              type="range"
              min={1.8}
              max={6.5}
              step={0.1}
              value={params.videoBandwidthMhz}
              onChange={(e) =>
                setParams((p) => ({ ...p, videoBandwidthMhz: Number(e.target.value) }))
              }
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        {/* 2. VSB PICTURE & FM SOUND TX */}
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
            2. VSB Picture &amp; FM Sound TX
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel mask B_ch</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.channelBandwidthMhz.toFixed(1)} MHz
              </span>
            </div>
            <input
              type="range"
              min={5.5}
              max={8.5}
              step={0.5}
              value={params.channelBandwidthMhz}
              onChange={(e) =>
                setParams((p) => ({ ...p, channelBandwidthMhz: Number(e.target.value) }))
              }
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">VSB vestige (−LSB)</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.vsbVestigeMhz.toFixed(2)} MHz
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.05}
              value={params.vsbVestigeMhz}
              onChange={(e) => setParams((p) => ({ ...p, vsbVestigeMhz: Number(e.target.value) }))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Sound intercarrier</span>
              <span className="font-mono text-[var(--text-primary)]">
                +{params.soundOffsetMhz.toFixed(1)} MHz
              </span>
            </div>
            <input
              type="range"
              min={3.5}
              max={7.5}
              step={0.5}
              value={params.soundOffsetMhz}
              onChange={(e) => setParams((p) => ({ ...p, soundOffsetMhz: Number(e.target.value) }))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Picture carrier f_pic</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.pictureCarrierMhz.toFixed(2)} MHz
              </span>
            </div>
            <input
              type="range"
              min={55.25}
              max={211.25}
              step={1.0}
              value={params.pictureCarrierMhz}
              onChange={(e) => {
                const v = Number(e.target.value);
                setParams((p) => ({ ...p, pictureCarrierMhz: v, rxDialMhz: v }));
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        {/* 3. CHANNEL, SNOW & MULTIPATH GHOST */}
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
            3. Propagation, Snow &amp; Ghost
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Distance</span>
              <span className="font-mono text-[var(--text-primary)]">{params.distanceKm} km</span>
            </div>
            <input
              type="range"
              min={2}
              max={95}
              step={1}
              value={params.distanceKm}
              onChange={(e) => setParams((p) => ({ ...p, distanceKm: Number(e.target.value) }))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">RF Noise (Raster Snow)</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.noiseLevel.toFixed(1)}×
              </span>
            </div>
            <input
              data-testid="tv-snow-slider"
              type="range"
              min={0.5}
              max={10.0}
              step={0.1}
              value={params.noiseLevel}
              onChange={(e) => setParams((p) => ({ ...p, noiseLevel: Number(e.target.value) }))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Ghost echo delay</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.echoDelayUs.toFixed(1)} μs
              </span>
            </div>
            <input
              data-testid="tv-ghost-delay-slider"
              type="range"
              min={0}
              max={14}
              step={0.5}
              value={params.echoDelayUs}
              onChange={(e) => setParams((p) => ({ ...p, echoDelayUs: Number(e.target.value) }))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Ghost echo amplitude</span>
              <span className="font-mono text-[var(--text-primary)]">
                {Math.round(params.echoAmplitude * 100)}%
              </span>
            </div>
            <input
              data-testid="tv-ghost-amp-slider"
              type="range"
              min={0}
              max={0.65}
              step={0.05}
              value={params.echoAmplitude}
              onChange={(e) => setParams((p) => ({ ...p, echoAmplitude: Number(e.target.value) }))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        {/* 4. RECEIVER TUNER, IF & PICTURE DETECTOR */}
        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
            4. Tuner, Nyquist IF &amp; Detector
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">RX Tuner Dial</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.rxDialMhz.toFixed(2)} MHz
              </span>
            </div>
            <input
              type="range"
              min={Math.max(50, params.pictureCarrierMhz - 2.5)}
              max={params.pictureCarrierMhz + 2.5}
              step={0.25}
              value={params.rxDialMhz}
              onChange={(e) => setParams((p) => ({ ...p, rxDialMhz: Number(e.target.value) }))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">IF Bandwidth</span>
              <span className="font-mono text-[var(--text-primary)]">
                {params.rxIfBandwidthMhz.toFixed(1)} MHz
              </span>
            </div>
            <input
              type="range"
              min={3.2}
              max={8.2}
              step={0.1}
              value={params.rxIfBandwidthMhz}
              onChange={(e) =>
                setParams((p) => ({ ...p, rxIfBandwidthMhz: Number(e.target.value) }))
              }
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-secondary)]">LO Injection</span>
            <select
              value={params.rxLoInjection}
              onChange={(e) =>
                setParams((p) => ({ ...p, rxLoInjection: e.target.value as TvLoInjection }))
              }
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="high-side">High-side (f_LO &gt; f_pic — inverted IF)</option>
              <option value="low-side">Low-side (f_LO &lt; f_pic — upright IF)</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-secondary)]">Picture Detector</span>
            <select
              data-testid="tv-detector-select"
              value={params.pictureDetectorMode}
              onChange={(e) =>
                setParams((p) => ({ ...p, pictureDetectorMode: e.target.value as TvDetectorMode }))
              }
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="envelope">Envelope Detector (standard residual carrier)</option>
              <option value="synchronous">Synchronous Coherent Detector</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );

  const extraComparisonSlot = (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          Side-by-Side Television Picture Comparison (Original vs Recovered Snow &amp; Ghost)
        </h3>
        <p className="text-xs text-[var(--text-secondary)]">
          Shows how additive RF noise speckles into video snow and delayed multipath reflections produce a horizontally shifted ghost image.
        </p>
      </div>
      <TvPictureComparisonPanel
        mode="compare"
        originalFrame={result.originalFrame}
        recoveredFrame={result.recoveredFrame}
        diffFrame={result.diffFrame}
        width={result.frameWidth}
        height={result.frameHeight}
        psnrDb={result.psnrDb}
        echoDelayUs={params.echoDelayUs}
        echoAmplitude={params.echoAmplitude}
        testIdPrefix="tv-sectiong"
      />
    </div>
  );

  return (
    <EndToEndSystemTemplate
      systemLabel="VSB-AM Video + FM Sound Broadcast"
      overview="Traces a complete 15-stage terrestrial analog television broadcast from a 2D studio scene and microphone through raster scanning, asymmetric Vestigial-Sideband (VSB-AM) video modulation, separate FM intercarrier sound multiplexing, snow/ghost multipath propagation, Nyquist IF shaping, picture sync separation, and TV speaker playback."
      realLifePurpose="Broadcasts moving raster images plus audio inside a tight 6, 7, or 8 MHz VHF/UHF channel while keeping home television receivers affordable with simple envelope detectors and intercarrier FM sound."
      whyModulationNeeded="Unmodulated composite video spans ~0–6 MHz (DC black level to fine detail). Pure SSB destroys low-frequency sync pulses, while full DSB-AM wastes 10–12 MHz per channel. VSB-AM preserves the picture carrier and low video frequencies while trimming one sideband, fitting both picture and FM sound cleanly inside one VHF/UHF allocation."
      typicalBadges={typicalBadges}
      regionalPresetSlot={regionalPresetSlot}
      controlsSlot={controlsSlot}
      followSignalTone={params.followSignalTone}
      onToggleFollowSignal={(next) => setParams((p) => ({ ...p, followSignalTone: next }))}
      onResetDefaults={() => {
        setUploadedName(null);
        setUploadErr(null);
        setParams(DEFAULT_ANALOG_TV_PARAMS);
      }}
      result={result}
      extraComparisonSlot={extraComparisonSlot}
      extraComparisonMetrics={[
        { label: 'Picture PSNR', value: result.psnrDb.toFixed(1), unit: 'dB' },
        {
          label: 'Ghost Shift',
          value: ((params.echoDelayUs / profile.linePeriodUs) * result.frameWidth).toFixed(1),
          unit: 'px',
        },
      ]}
    />
  );
}

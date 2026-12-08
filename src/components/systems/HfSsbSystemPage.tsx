import { useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  DEFAULT_HF_SSB_PARAMS,
  evaluateHfSsbSystem,
  type HfBandPresetId,
  type HfLoInjection,
  type HfPropagationCondition,
  type HfSsbParams,
  type SsbGenMethod,
  type SsbSidebandChoice,
} from '../../engine/hfSsbSystem';
import type { TypicalParamBadge } from '../../engine/endToEndShared';
import { EndToEndSystemTemplate } from './EndToEndSystemTemplate';
import { decodeUploadedAudioFile } from './useEndToEndAudio';

export function HfSsbSystemPage() {
  const [params, setParams] = useState<HfSsbParams>(DEFAULT_HF_SSB_PARAMS);
  const [uploadedName, setUploadedName] = useState<string | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);

  const result = useMemo(() => evaluateHfSsbSystem(params), [params]);

  const applyBandPreset = (preset: HfBandPresetId) => {
    if (preset === '20m-usb-dx') {
      setParams((p) => ({
        ...p,
        bandPreset: preset,
        hfCarrierMhz: 14.2,
        sideband: 'USB',
        distanceKm: 1200,
      }));
    } else if (preset === '40m-lsb-nvis') {
      setParams((p) => ({
        ...p,
        bandPreset: preset,
        hfCarrierMhz: 7.1,
        sideband: 'LSB',
        distanceKm: 450,
      }));
    } else {
      setParams((p) => ({
        ...p,
        bandPreset: preset,
        hfCarrierMhz: 28.4,
        sideband: 'USB',
        distanceKm: 2400,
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
      label: 'HF Band (3–30 MHz)',
      value: `${params.hfCarrierMhz.toFixed(3)} MHz`,
      note: `${params.sideband} (${params.ssbMethod === 'phasing' ? 'Hilbert Phasing' : 'Crystal Filter'})`,
    },
    {
      label: 'Voice Passband',
      value: `0.3–${(params.voiceUpperHz / 1000).toFixed(1)} kHz`,
      note: 'Half of AM bandwidth (~2.7 kHz)',
    },
    {
      label: 'PA Output Power',
      value: `${params.txPowerWatts} W PEP`,
      note: `PA nonlin = ${Math.round(params.paNonlinearity * 100)}%`,
    },
    {
      label: 'Crystal IF Selectivity',
      value: `${params.rxIfMhz.toFixed(2)} MHz / ${params.rxIfBandwidthKhz.toFixed(1)} kHz`,
      note: 'Real receivers vary (455 kHz–70 MHz)',
    },
    {
      label: 'BFO + LO Offset',
      value: `${params.bfoErrorHz >= 0 ? '+' : ''}${params.bfoErrorHz} Hz / ${params.rxErrorPpm} ppm`,
      note: params.agcEnabled ? 'AGC loop active' : 'AGC bypassed',
    },
  ];

  const regionalPresetSlot = (
    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3 space-y-1.5 max-w-md">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        HF Band Convention Preset (Editable)
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          data-testid="hf-preset-20m"
          onClick={() => applyBandPreset('20m-usb-dx')}
          className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
            params.bandPreset === '20m-usb-dx'
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          20m DX (14.200 MHz USB)
        </button>
        <button
          type="button"
          data-testid="hf-preset-40m"
          onClick={() => applyBandPreset('40m-lsb-nvis')}
          className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
            params.bandPreset === '40m-lsb-nvis'
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          40m Regional (7.100 MHz LSB)
        </button>
        <button
          type="button"
          data-testid="hf-preset-10m"
          onClick={() => applyBandPreset('10m-usb-day')}
          className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer transition-colors ${
            params.bandPreset === '10m-usb-day'
              ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
          }`}
        >
          10m Daylight (28.400 MHz USB)
        </button>
      </div>
      <p className="text-[10px] text-[var(--text-muted)] leading-snug">
        Sub-10 MHz LSB vs above-10 MHz USB is an amateur radio convention; maritime/aeronautical/utility services use USB across 3–30 MHz, and band plans vary by ITU region.
      </p>
    </div>
  );

  const controlsSlot = (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
      {/* 1. VOICE SOURCE & AUDIO BANDPASS */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          1. Operator Voice &amp; BPF
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">Voice source</span>
          <select
            value={params.sourceKind}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                sourceKind: e.target.value as 'speech' | 'test-tone' | 'audio-file',
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="speech">Operator Speech (300–3000 Hz)</option>
            <option value="test-tone">Calibrated Single Voice Tone</option>
            <option value="audio-file">
              {uploadedName ? `Uploaded: ${uploadedName}` : 'Uploaded Voice Clip'}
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
            <span className="text-[var(--text-secondary)]">Tone frequency f_m</span>
            <span className="font-mono text-[var(--text-primary)]">{params.toneFreqHz} Hz</span>
          </div>
          <input
            type="range"
            min={350}
            max={2600}
            step={20}
            value={params.toneFreqHz}
            onChange={(e) => setParams((p) => ({ ...p, toneFreqHz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Voice upper cutoff</span>
            <span className="font-mono text-[var(--text-primary)]">{params.voiceUpperHz} Hz</span>
          </div>
          <input
            type="range"
            min={2100}
            max={3600}
            step={100}
            value={params.voiceUpperHz}
            onChange={(e) => setParams((p) => ({ ...p, voiceUpperHz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      </div>

      {/* 2. BALANCED MOD, SSB & LINEAR PA */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          2. SSB Exciter &amp; Linear PA
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-secondary)]">Sideband</span>
            <select
              data-testid="hf-sideband-select"
              value={params.sideband}
              onChange={(e) =>
                setParams((p) => ({ ...p, sideband: e.target.value as SsbSidebandChoice }))
              }
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="USB">USB (Upper)</option>
              <option value="LSB">LSB (Lower)</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--text-secondary)]">SSB Method</span>
            <select
              data-testid="hf-method-select"
              value={params.ssbMethod}
              onChange={(e) =>
                setParams((p) => ({ ...p, ssbMethod: e.target.value as SsbGenMethod }))
              }
              className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)]"
            >
              <option value="phasing">Hilbert Phasing</option>
              <option value="filter">Crystal Filter</option>
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">TX Upconversion LO</span>
          <select
            value={params.txUpInjection}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                txUpInjection: e.target.value as 'sum-noninvert' | 'high-side-invert',
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="sum-noninvert">Sum Mixing (f_LO + f_IF1, Non-inverting)</option>
            <option value="high-side-invert">Difference High-Side (f_LO − f_IF1, Inverting)</option>
          </select>
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">HF Frequency</span>
            <span className="font-mono text-[var(--text-primary)]">
              {params.hfCarrierMhz.toFixed(2)} MHz
            </span>
          </div>
          <input
            data-testid="hf-freq-slider"
            type="range"
            min={3.0}
            max={30.0}
            step={0.1}
            value={params.hfCarrierMhz}
            onChange={(e) => setParams((p) => ({ ...p, hfCarrierMhz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">PA Nonlinearity (IMD)</span>
            <span className="font-mono text-[var(--text-primary)]">
              {Math.round(params.paNonlinearity * 100)}%
            </span>
          </div>
          <input
            data-testid="hf-pa-nonlin-slider"
            type="range"
            min={0}
            max={1.0}
            step={0.05}
            value={params.paNonlinearity}
            onChange={(e) => setParams((p) => ({ ...p, paNonlinearity: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">TX PEP Power</span>
            <span className="font-mono text-[var(--text-primary)]">{params.txPowerWatts} W</span>
          </div>
          <input
            type="range"
            min={10}
            max={1500}
            step={10}
            value={params.txPowerWatts}
            onChange={(e) => setParams((p) => ({ ...p, txPowerWatts: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>
      </div>

      {/* 3. IONOSPHERIC HF CHANNEL */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          3. Ionospheric Sky-Wave Channel
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Path Distance</span>
            <span className="font-mono text-[var(--text-primary)]">{params.distanceKm} km</span>
          </div>
          <input
            type="range"
            min={50}
            max={4000}
            step={50}
            value={params.distanceKm}
            onChange={(e) => setParams((p) => ({ ...p, distanceKm: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">Ionospheric Condition</span>
          <select
            data-testid="hf-prop-condition"
            value={params.propagationCondition}
            onChange={(e) =>
              setParams((p) => ({
                ...p,
                propagationCondition: e.target.value as HfPropagationCondition,
              }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="quiet-good">Quiet / Good (MUF ~32 MHz)</option>
            <option value="moderate-fading">Moderate QSB Fading (MUF ~21 MHz)</option>
            <option value="disturbed-storm">Disturbed Storm (MUF ~11.5 MHz)</option>
          </select>
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Atmospheric HF Static</span>
            <span className="font-mono text-[var(--text-primary)]">
              {params.envNoiseLevel.toFixed(1)}×
            </span>
          </div>
          <input
            type="range"
            min={1.0}
            max={10.0}
            step={0.2}
            value={params.envNoiseLevel}
            onChange={(e) => setParams((p) => ({ ...p, envNoiseLevel: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-[var(--text-secondary)] font-medium">Adjacent SSB Interferer</span>
          <input
            type="checkbox"
            checked={params.interfererEnabled}
            onChange={(e) => setParams((p) => ({ ...p, interfererEnabled: e.target.checked }))}
            className="accent-[var(--accent-primary)]"
          />
        </label>
      </div>

      {/* 4. RECEIVER CRYSTAL IF, BFO & AGC */}
      <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-3.5 space-y-3">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--accent-primary)]">
          4. Crystal IF, BFO &amp; AGC
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">RX IF Center (editable)</span>
            <span className="font-mono text-[var(--text-primary)]">{params.rxIfMhz.toFixed(2)} MHz</span>
          </div>
          <input
            type="number"
            min={0.455}
            max={70}
            step={0.1}
            value={params.rxIfMhz}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 0.455 && v <= 70) {
                setParams((p) => ({ ...p, rxIfMhz: v }));
              }
            }}
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-mono text-[var(--text-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">Crystal IF BW</span>
            <span className="font-mono text-[var(--text-primary)]">
              {params.rxIfBandwidthKhz.toFixed(1)} kHz
            </span>
          </div>
          <input
            data-testid="hf-if-bw-slider"
            type="range"
            min={1.6}
            max={4.0}
            step={0.1}
            value={params.rxIfBandwidthKhz}
            onChange={(e) =>
              setParams((p) => ({ ...p, rxIfBandwidthKhz: Number(e.target.value) }))
            }
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">BFO Frequency Offset</span>
            <span className="font-mono text-[var(--text-primary)]">
              {params.bfoErrorHz >= 0 ? '+' : ''}
              {params.bfoErrorHz} Hz
            </span>
          </div>
          <input
            data-testid="hf-bfo-offset-slider"
            type="range"
            min={-250}
            max={250}
            step={5}
            value={params.bfoErrorHz}
            onChange={(e) => setParams((p) => ({ ...p, bfoErrorHz: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--text-secondary)]">RX LO Drift (ppm)</span>
            <span className="font-mono text-[var(--text-primary)]">{params.rxErrorPpm} ppm</span>
          </div>
          <input
            type="range"
            min={-15}
            max={15}
            step={1}
            value={params.rxErrorPpm}
            onChange={(e) => setParams((p) => ({ ...p, rxErrorPpm: Number(e.target.value) }))}
            className="w-full accent-[var(--accent-primary)]"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs text-[var(--text-secondary)]">RX LO Injection</span>
          <select
            value={params.rxLoInjection}
            onChange={(e) =>
              setParams((p) => ({ ...p, rxLoInjection: e.target.value as HfLoInjection }))
            }
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="low-side">Low-side (f_LO &lt; f_RF)</option>
            <option value="high-side">High-side (f_LO &gt; f_RF — flips sideband)</option>
          </select>
        </label>

        <label className="flex items-center justify-between text-xs cursor-pointer">
          <span className="text-[var(--text-secondary)] font-medium">AGC Feedback Loop</span>
          <input
            data-testid="hf-agc-toggle"
            type="checkbox"
            checked={params.agcEnabled}
            onChange={(e) => setParams((p) => ({ ...p, agcEnabled: e.target.checked }))}
            className="accent-[var(--accent-primary)]"
          />
        </label>
      </div>
    </div>
  );

  return (
    <EndToEndSystemTemplate
      systemLabel="3–30 MHz Ionospheric SSB Voice Link"
      overview="Walks through all 13 stages of a long-range High Frequency (3–30 MHz) Single-Sideband voice transceiver: voice bandpass shaping, balanced DSB-SC modulation, Filter vs Hilbert Phasing SSB selection, upconversion with spectral inversion awareness, Class-AB linear PA IMD splatter, half-wave wire dipole radiation, educational sky-wave ionospheric propagation, narrow crystal IF filtering, coherent BFO product detection, and closed-loop AGC audio recovery."
      realLifePurpose="Enables intercontinental voice communication across hundreds to thousands of kilometers without satellites or repeaters by refracting signals off the ionosphere while crowding maximum channels into narrow ~2.7 kHz allocations."
      whyModulationNeeded="300–3000 Hz audio cannot refract off the ionosphere or radiate efficiently from portable wire antennas (λ/2 at 1 kHz would be 150 km!). Translating only one suppressed-carrier sideband to 3–30 MHz shrinks the half-wave dipole to 5–50 m, doubles spectrum capacity compared to DSB/AM, and puts 100% of RF PEP into voice intelligence rather than a wasted carrier."
      typicalBadges={typicalBadges}
      regionalPresetSlot={regionalPresetSlot}
      controlsSlot={controlsSlot}
      followSignalTone={params.followSignalTone}
      onToggleFollowSignal={(next) => setParams((p) => ({ ...p, followSignalTone: next }))}
      onResetDefaults={() => {
        setUploadedName(null);
        setUploadErr(null);
        setParams(DEFAULT_HF_SSB_PARAMS);
      }}
      result={result}
      extraComparisonMetrics={[
        {
          label: 'Net Pitch Shift',
          value: `${(params.bfoErrorHz + params.rxErrorPpm * params.hfCarrierMhz).toFixed(1)}`,
          unit: 'Hz',
        },
        { label: 'Channel BW', value: params.rxIfBandwidthKhz.toFixed(1), unit: 'kHz' },
      ]}
    />
  );
}

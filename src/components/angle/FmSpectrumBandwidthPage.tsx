import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { getPlotPalette } from '../../constants/palette';
import {
  evaluateFmSpectrumChain,
  type FmPresetId,
} from '../../engine/angleModulation';
import type { AmSourceKind } from '../../engine/amplitudeModulation';
import { useSimulatorStore } from '../../store/useSimulatorStore';
import { PageTemplate, type ReadoutItem } from '../PageTemplate';
import {
  BarChartPlot,
  OriginalVsRecoveredPlot,
  SpectrumPlot,
  type BarDatum,
} from '../plots';
import { SignalChainSection } from '../am/SignalChainSection';
import { SignalSourceCard } from '../am/SignalSourceCard';
import { useChainAudio } from '../am/useChainAudio';

function SpectrumBetaHeatmapCanvas({
  betaRows,
  offsetNorm,
  dbGrid,
  activeBeta,
}: {
  betaRows: number[];
  offsetNorm: number[];
  dbGrid: number[][];
  activeBeta: number;
}) {
  const theme = useSimulatorStore((s) => s.theme);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = getPlotPalette(theme);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, w, h);

    const padL = 56;
    const padR = 72;
    const padT = 18;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const rows = betaRows.length;
    const cols = offsetNorm.length;
    if (rows === 0 || cols === 0) return;

    const cellW = plotW / cols;
    const cellH = plotH / rows;

    const colorAtDb = (db: number) => {
      const t = Math.max(0, Math.min(1, (db + 50) / 50));
      // Perceptual navy -> teal -> lime -> gold ramp
      if (t < 0.35) {
        const u = t / 0.35;
        return `rgb(${Math.round(14 + u * 18)}, ${Math.round(22 + u * 72)}, ${Math.round(48 + u * 96)})`;
      }
      if (t < 0.7) {
        const u = (t - 0.35) / 0.35;
        return `rgb(${Math.round(32 + u * 86)}, ${Math.round(94 + u * 95)}, ${Math.round(144 - u * 44)})`;
      }
      const u = (t - 0.7) / 0.3;
      return `rgb(${Math.round(118 + u * 132)}, ${Math.round(189 + u * 42)}, ${Math.round(100 - u * 66)})`;
    };

    for (let r = 0; r < rows; r++) {
      // r=0 (beta=0) at bottom
      const py = padT + plotH - (r + 1) * cellH;
      const rowData = dbGrid[r];
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = colorAtDb(rowData[c]);
        ctx.fillRect(padL + c * cellW, py, cellW + 0.8, cellH + 0.8);
      }
    }

    // Carson dashed wedge lines: (f - fc)/fm = ±(beta + 1)
    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      for (let b = 0; b <= 8; b += 0.5) {
        const normF = sign * (b + 1);
        const px = padL + ((normF + 10) / 20) * plotW;
        const py = padT + plotH - (b / 8) * plotH;
        if (b === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Active beta horizontal cursor
    const betaClamped = Math.max(0, Math.min(8, activeBeta));
    const curY = padT + plotH - (betaClamped / 8) * plotH;
    ctx.strokeStyle = '#F97316';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(padL, curY);
    ctx.lineTo(padL + plotW, curY);
    ctx.stroke();
    ctx.restore();

    // Frame & Axes labels
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1;
    ctx.strokeRect(padL, padT, plotW, plotH);

    ctx.fillStyle = palette.mutedText;
    ctx.font = '400 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const tick of [-10, -5, 0, 5, 10]) {
      const tx = padL + ((tick + 10) / 20) * plotW;
      ctx.fillText(`${tick >= 0 ? '+' : ''}${tick}fm`, tx, padT + plotH + 5);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const bTick of [0, 2, 4, 6, 8]) {
      const ty = padT + plotH - (bTick / 8) * plotH;
      ctx.fillText(`β=${bTick}`, padL - 6, ty);
    }

    ctx.fillStyle = palette.text;
    ctx.font = '500 11px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Normalized Offset (f − fc) / fm', padL + plotW / 2, h - 13);

    // Compact dB colorbar on right
    const barX = padL + plotW + 12;
    const barW = 12;
    for (let y = 0; y < plotH; y++) {
      const db = -50 + (1 - y / Math.max(1, plotH - 1)) * 50;
      ctx.fillStyle = colorAtDb(db);
      ctx.fillRect(barX, padT + y, barW, 1.5);
    }
    ctx.strokeStyle = palette.axis;
    ctx.strokeRect(barX, padT, barW, plotH);
    ctx.fillStyle = palette.mutedText;
    ctx.font = '400 9px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('0 dB', barX + barW + 4, padT);
    ctx.textBaseline = 'bottom';
    ctx.fillText('-50 dB', barX + barW + 4, padT + plotH);
  }, [betaRows, offsetNorm, dbGrid, activeBeta, theme]);

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
      <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          FM Spectrum vs Modulation Index β Heat Map (Dashed = Carson Wedge)
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)]">
          Active β = {activeBeta.toFixed(2)}
        </span>
      </div>
      <canvas ref={canvasRef} width={660} height={240} className="w-full h-60 block" />
    </div>
  );
}

export function FmSpectrumBandwidthPage() {
  const resetCounter = useSimulatorStore((s) => s.resetCounter);
  const linkChannelSync = useSimulatorStore((s) => s.linkChannelSync);

  const [preset, setPreset] = useState<FmPresetId>('custom');
  const [sourceKind, setSourceKind] = useState<AmSourceKind>('sinusoid');
  const [messageFreqHz, setMessageFreqHz] = useState(250);
  const [messageAmpV, setMessageAmpV] = useState(1.0);
  const [carrierAmpV, setCarrierAmpV] = useState(1.5);
  const [carrierHz, setCarrierHz] = useState(4500);
  const [beta, setBeta] = useState(2.4);
  const [attenuationDb, setAttenuationDb] = useState(() => linkChannelSync?.attenuationDb ?? 2.0);
  const [noiseRmsV, setNoiseRmsV] = useState(() => linkChannelSync?.noiseRmsV ?? 0.02);
  const [animatingBeta, setAnimatingBeta] = useState(false);
  const [customAudio, setCustomAudio] = useState<{
    samples: Float32Array;
    sampleRate: number;
    name: string;
  } | null>(null);

  const handleReset = () => {
    setPreset('custom');
    setSourceKind('sinusoid');
    setMessageFreqHz(250);
    setMessageAmpV(1.0);
    setCarrierAmpV(1.5);
    setCarrierHz(4500);
    setBeta(2.4);
    setAttenuationDb(2.0);
    setNoiseRmsV(0.02);
    setAnimatingBeta(false);
  };

  useEffect(() => {
    if (resetCounter > 0) handleReset();
  }, [resetCounter]);

  useEffect(() => {
    if (!linkChannelSync) return;
    setAttenuationDb(linkChannelSync.attenuationDb);
    setNoiseRmsV(linkChannelSync.noiseRmsV);
  }, [linkChannelSync]);

  useEffect(() => {
    if (!animatingBeta) return;
    const id = window.setInterval(() => {
      setBeta((prev) => {
        const next = prev + 0.1;
        return next > 6.5 ? 0.2 : Number(next.toFixed(2));
      });
    }, 90);
    return () => window.clearInterval(id);
  }, [animatingBeta]);

  const applyPreset = (id: FmPresetId) => {
    setAnimatingBeta(false);
    setPreset(id);
    if (id === 'broadcast-wbfm') {
      // Broadcast Wideband FM: W = 15 kHz, Δf = 75 kHz (β = 5.0), fits 200 kHz channel
      setSourceKind('sinusoid');
      setCarrierHz(140000);
      setMessageFreqHz(15000);
      setBeta(5.0);
    } else if (id === 'twoway-nbfm') {
      // Narrowband Two-Way FM: W = 3 kHz, Δf = 2.5 kHz (β = 0.83), fits 12.5 kHz channel
      setSourceKind('sinusoid');
      setCarrierHz(140000);
      setMessageFreqHz(3000);
      setBeta(0.83);
    } else {
      setCarrierHz(4500);
      setMessageFreqHz(250);
      setBeta(2.4);
    }
  };

  const simData = useMemo(() => {
    const sampleRateOverrideHz = preset === 'custom' ? undefined : 512000;
    return evaluateFmSpectrumChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      beta,
      attenuationDb,
      noiseRmsV,
      sampleRateOverrideHz,
      customAudioSamples: customAudio?.samples ?? null,
    });
  }, [
    preset,
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    beta,
    attenuationDb,
    noiseRmsV,
    customAudio,
  ]);

  const { playingTarget, togglePlay } = useChainAudio({
    sourceKind,
    messageFreqHz: Math.min(1400, messageFreqHz),
    messageAmpV,
    attenuationDb,
    noiseRmsV,
    customAudioBuffer: customAudio?.samples ?? null,
    customSampleRate: customAudio?.sampleRate,
  });

  const besselBars: BarDatum[] = useMemo(() => {
    return simData.besselOrders.map((ord, idx) => ({
      label: ord === 0 ? 'fc' : `${ord > 0 ? '+' : ''}${ord}`,
      value: simData.besselMeasuredMagV[idx],
      theoryValue: simData.besselTheoryMagV[idx],
      role: ord === 0 ? 'carrier' : 'modulated',
    }));
  }, [simData]);

  const nbSpec = useMemo(() => {
    // Compute narrowband spectrum on same axis for stacked comparison
    const len = simData.stages[1].freqHz.length;
    const mags = new Float32Array(len);
    const out = evaluateFmSpectrumChain({
      sourceKind,
      messageFreqHz,
      messageAmpV,
      carrierAmpV,
      carrierHz,
      beta: 0.35,
      attenuationDb,
      noiseRmsV: 0,
      sampleRateOverrideHz: preset === 'custom' ? undefined : 512000,
      customAudioSamples: customAudio?.samples ?? null,
    });
    mags.set(out.stages[1].magV.subarray(0, len));
    return mags;
  }, [
    simData.stages,
    sourceKind,
    messageFreqHz,
    messageAmpV,
    carrierAmpV,
    carrierHz,
    attenuationDb,
    preset,
    customAudio,
  ]);

  const modStage = simData.stages[1];
  const channelLimitHz =
    preset === 'broadcast-wbfm' ? 200000 : preset === 'twoway-nbfm' ? 12500 : null;
  const specSpanHalf = Math.max(messageFreqHz * 6, simData.carsonBwHz * 0.8);

  const readouts: ReadoutItem[] = [
    {
      id: 'beta',
      label: 'Modulation Index β',
      measured: simData.beta.toFixed(2),
      formula: (simData.peakDevHz / Math.max(1, messageFreqHz)).toFixed(2),
      unit: '',
      definition: `β = Δf / fm; J0(β) = ${(simData.j0CarrierAmpV / Math.max(1e-6, carrierAmpV)).toFixed(3)}·Ac`,
      matchesFormula: true,
    },
    {
      id: 'dev',
      label: 'Peak Frequency Deviation Δf',
      measured: simData.peakDevHz.toFixed(0),
      formula: (beta * messageFreqHz).toFixed(0),
      unit: 'Hz',
      definition: 'Δf = β · fm',
      matchesFormula: true,
    },
    {
      id: 'bw',
      label: 'Carson vs Measured 98% / 99% BW',
      measured: `${simData.measured98BwHz.toFixed(0)} / ${simData.measured99BwHz.toFixed(0)}`,
      formula: simData.carsonBwHz.toFixed(0),
      unit: 'Hz',
      definition: channelLimitHz
        ? `Fits ${channelLimitHz.toLocaleString()} Hz channel mask (Carson = 2(Δf + W))`
        : 'BT = 2(Δf + W) vs 98% & 99% power bandwidths',
      matchesFormula:
        channelLimitHz !== null
          ? simData.carsonBwHz <= channelLimitHz
          : Math.abs(simData.measured99BwHz - simData.carsonBwHz) <=
            Math.max(messageFreqHz * 2, simData.carsonBwHz * 0.3),
    },
    {
      id: 'power-snr',
      label: 'Total FM Power / Output SNR',
      measured: `${simData.totalTxPowerW.toFixed(2)} W`,
      formula: `${simData.formulaTxPowerW.toFixed(2)} W`,
      unit: noiseRmsV > 1e-6 ? `(${simData.outputSnrDb.toFixed(1)} dB)` : '(∞ dB)',
      definition: `Pt = Ac²/2; Out SNR vs CNR ${simData.channelSnrDb.toFixed(1)} dB in BT`,
      matchesFormula: Math.abs(simData.totalTxPowerW - simData.formulaTxPowerW) < 0.05,
    },
  ];

  const observations = [
    simData.isAtCarrierNull
      ? `Carrier null reached at β = ${beta.toFixed(2)}: J0(β) collapses near zero, placing 100% of FM power into the sidebands!`
      : `At β = ${beta.toFixed(2)}, carrier line height equals |J0(β)|·Ac = ${simData.j0CarrierAmpV.toFixed(2)} V while sidebands follow |Jn(β)|·Ac.`,
    `Carson's rule predicts BT = ${simData.carsonBwHz.toFixed(0)} Hz; actual 98% power fits inside ${simData.measured98BwHz.toFixed(0)} Hz and 99% inside ${simData.measured99BwHz.toFixed(0)} Hz.`,
    preset === 'broadcast-wbfm'
      ? `Broadcast Wideband FM preset (Δf = 75 kHz, W = 15 kHz) needs 180 kHz Carson width—fitting inside a 200 kHz VHF FM channel with guard bands.`
      : preset === 'twoway-nbfm'
      ? `Narrowband Two-Way FM preset (Δf = 2.5 kHz, W = 3 kHz) uses 11 kHz Carson width—fitting cleanly inside a 12.5 kHz dispatch channel.`
      : `Compare Narrowband FM (β = 0.35, BT ≈ 2W) against Wideband FM (β = ${beta.toFixed(2)}) stacked below on the same frequency span.`,
  ];

  const visualsAndControls = (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      <div className="xl:col-span-4 space-y-4">
        <SignalSourceCard
          sourceKind={sourceKind}
          onSourceKindChange={setSourceKind}
          messageFreqHz={messageFreqHz}
          onMessageFreqChange={(hz) => {
            setPreset('custom');
            setMessageFreqHz(hz);
          }}
          messageAmpV={messageAmpV}
          onMessageAmpChange={setMessageAmpV}
          playingTarget={playingTarget}
          onTogglePlay={togglePlay}
          onAudioFileLoaded={(samples, sampleRate, name) =>
            setCustomAudio({ samples, sampleRate, name })
          }
          audioFileName={customAudio?.name ?? null}
          freqMinHz={preset === 'custom' ? 120 : 1000}
          freqMaxHz={preset === 'custom' ? 500 : 16000}
        />

        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)] pb-2 border-b border-[var(--border-hairline)]">
            Modulation index β &amp; presets
          </h2>

          {/* Saved parameter states */}
          <div className="space-y-1.5">
            <span className="block text-xs text-[var(--text-secondary)]">
              Saved parameter presets
            </span>
            <div className="grid grid-cols-1 gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset('custom')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border text-left transition-colors ${
                  preset === 'custom'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Interactive Tunable (fc = 4.5 kHz, fm = 250 Hz)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('broadcast-wbfm')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border text-left transition-colors ${
                  preset === 'broadcast-wbfm'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Broadcast Wideband FM (200 kHz ch, Δf = 75 kHz)
              </button>
              <button
                type="button"
                onClick={() => applyPreset('twoway-nbfm')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md border text-left transition-colors ${
                  preset === 'twoway-nbfm'
                    ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                    : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                }`}
              >
                Two-Way Narrowband FM (12.5 kHz ch, Δf = 2.5 kHz)
              </button>
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Modulation index β = Δf / fm</span>
              <span className="font-mono tabular-nums font-medium">
                {beta.toFixed(2)} {simData.isAtCarrierNull ? '(J0 null!)' : ''}
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={8.0}
              step={0.05}
              value={beta}
              onChange={(e) => {
                setAnimatingBeta(false);
                setBeta(Number(e.target.value));
              }}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAnimatingBeta(false);
                setBeta(2.4);
              }}
              className="px-2 py-1.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
            >
              Jump to J0 null (2.4)
            </button>
            <button
              type="button"
              onClick={() => setAnimatingBeta((v) => !v)}
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] transition-colors"
            >
              {animatingBeta ? (
                <>
                  <Pause className="h-3 w-3" aria-hidden="true" />
                  <span>Pause β</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>Sweep β</span>
                </>
              )}
            </button>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Carrier amplitude Ac</span>
              <span className="font-mono tabular-nums font-medium">{carrierAmpV.toFixed(2)} V</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={carrierAmpV}
              onChange={(e) => setCarrierAmpV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel attenuation</span>
              <span className="font-mono tabular-nums font-medium">{attenuationDb.toFixed(1)} dB</span>
            </div>
            <input
              type="range"
              min={0}
              max={15}
              step={0.5}
              value={attenuationDb}
              onChange={(e) => setAttenuationDb(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Channel noise σn</span>
              <span className="font-mono tabular-nums font-medium">{noiseRmsV.toFixed(3)} V</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.2}
              step={0.01}
              value={noiseRmsV}
              onChange={(e) => setNoiseRmsV(Number(e.target.value))}
              className="w-full accent-[var(--accent-primary)]"
            />
          </label>
        </div>
      </div>

      <div className="xl:col-span-8 space-y-4">
        {/* Bessel bars & Heat map */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <BarChartPlot
            title="Bessel Sidebands Ac|Jn(β)|"
            xLabel="Sideband Order n (fc + n·fm)"
            yLabel="Line Amplitude (V)"
            yUnit="V"
            bars={besselBars}
            height={240}
          />
          <SpectrumBetaHeatmapCanvas
            betaRows={simData.heatmapBetaRows}
            offsetNorm={simData.heatmapOffsetNorm}
            dbGrid={simData.heatmapDbGrid}
            activeBeta={beta}
          />
        </div>

        {/* Stacked Narrowband vs Wideband FM */}
        <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">
              Narrowband FM (β = 0.35) vs Current FM (β = {beta.toFixed(2)}) — Carson Bracket vs Channel Limit
            </h3>
            {channelLimitHz && (
              <span className="text-[11px] font-mono text-[var(--accent-primary)]">
                Channel limit: {channelLimitHz.toLocaleString()} Hz (Carson: {simData.carsonBwHz.toLocaleString()} Hz)
              </span>
            )}
          </div>
          <SpectrumPlot
            title="1. Narrowband FM Reference (β = 0.35, BT ≈ 2W)"
            freqHz={modStage.freqHz}
            traces={[{ label: 'NBFM |S(f)|', role: 'carrier', magValues: nbSpec }]}
            minFreqHz={Math.max(0, carrierHz - specSpanHalf)}
            maxFreqHz={carrierHz + specSpanHalf}
            bandwidthBracketHz={[
              Math.max(0, carrierHz - messageFreqHz * 1.35),
              carrierHz + messageFreqHz * 1.35,
            ]}
            height={160}
          />
          <SpectrumPlot
            title={`2. Active FM Spectrum (β = ${beta.toFixed(2)}, Carson BT = ${simData.carsonBwHz.toFixed(0)} Hz)`}
            freqHz={modStage.freqHz}
            traces={[{ label: 'FM |S(f)|', role: 'modulated', magValues: modStage.magV }]}
            minFreqHz={Math.max(0, carrierHz - specSpanHalf)}
            maxFreqHz={carrierHz + specSpanHalf}
            bandwidthBracketHz={[
              Math.max(0, carrierHz - simData.carsonBwHz / 2),
              carrierHz + simData.carsonBwHz / 2,
            ]}
            annotations={[
              {
                x: carrierHz,
                y: simData.j0CarrierAmpV,
                label: simData.isAtCarrierNull
                  ? 'Carrier null (J0≈0)'
                  : `J0=${simData.j0CarrierAmpV.toFixed(2)}V`,
              },
            ]}
            height={180}
          />
        </div>

        <OriginalVsRecoveredPlot
          title="Message vs Discriminator Output"
          timeAxisSec={simData.stages[0].timeAxisSec.slice(0, 1200)}
          originalSamples={simData.messageSamples.slice(0, 1200)}
          recoveredSamples={simData.recoveredSamples.slice(0, 1200)}
          height={200}
        />
      </div>
    </div>
  );

  const chainSection = (
    <SignalChainSection
      title="Whole FM Spectrum Stage-by-Stage Chain (Message → FM Modulator → Channel → Limiter & Discriminator → Output)"
      stages={simData.stages}
      maxSpecFreqHz={carrierHz + specSpanHalf}
      defaultSelectedId="fmspec-mod"
    />
  );

  return (
    <PageTemplate
      groupLabel="Angle modulation"
      title="FM spectrum and bandwidth"
      note="A tone-modulated FM wave decomposes into infinite spectral lines at fc ± n·fm whose amplitudes equal Ac|Jn(β)|. As β crosses 2.405, the carrier line vanishes and 98% of power stays inside Carson's bandwidth."
      formulas={[
        { label: 'Index', tex: '\\beta=\\frac{\\Delta f}{f_m}' },
        { label: 'Sidebands', tex: 's(t)=A_c\\sum_{n=-\\infty}^{\\infty} J_n(\\beta)\\cos(2\\pi(f_c+nf_m)t)' },
        { label: 'Carson', tex: 'B_T=2(\\Delta f+W)' },
      ]}
      visualsAndControls={visualsAndControls}
      chainSection={chainSection}
      observations={observations}
      readouts={readouts}
      onResetPage={handleReset}
    />
  );
}

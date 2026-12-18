import { useMemo } from 'react';
import { getPlotPalette } from '../../../constants/palette';
import { PlotFrame } from '../../plots/PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  type PlotLegendItem,
} from '../../plots/plotCanvasUtils';

export interface AmModulationEnvelopePlotProps {
  title: string;
  timeAxisSec: Float32Array;
  amSignal: Float32Array;
  signedEnvelope: Float32Array;
  upperEnvelopeMag: Float32Array;
  lowerEnvelopeMag: Float32Array;
  inversionMask: Uint8Array;
  zeroCrossingTimesSec: number[];
  envelopeMaxV: number;
  envelopeMinSignedV: number;
  mu: number;
  height?: number;
  testId?: string;
}

export function AmModulationEnvelopePlot({
  title,
  timeAxisSec,
  amSignal,
  signedEnvelope,
  upperEnvelopeMag,
  lowerEnvelopeMag,
  inversionMask,
  zeroCrossingTimesSec,
  envelopeMaxV,
  envelopeMinSignedV,
  mu,
  height = 280,
  testId,
}: AmModulationEnvelopePlotProps) {
  const { minMs, maxMs } = useMemo(() => {
    if (timeAxisSec.length === 0) return { minMs: 0, maxMs: 20 };
    const firstMs = timeAxisSec[0] * 1000;
    const lastMs = timeAxisSec[timeAxisSec.length - 1] * 1000;
    return {
      minMs: firstMs,
      maxMs: Math.max(firstMs + 0.5, lastMs),
    };
  }, [timeAxisSec]);

  const yRange = useMemo<[number, number]>(() => {
    let peak = Math.max(1, Math.abs(envelopeMaxV), Math.abs(envelopeMinSignedV));
    for (let i = 0; i < amSignal.length; i++) {
      const a = Math.abs(amSignal[i]);
      if (a > peak) peak = a;
    }
    const pad = Math.ceil(peak * 1.22 * 10) / 10;
    return [-pad, pad];
  }, [amSignal, envelopeMaxV, envelopeMinSignedV]);

  const hasInversion = envelopeMinSignedV < -1e-4;

  return (
    <PlotFrame
      title={title}
      xLabel="Time (ms)"
      yLabel="Amplitude (V)"
      xUnit="ms"
      yUnit="V"
      height={height}
      showLegend
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: minMs,
        xMax: maxMs,
        yMin: yRange[0],
        yMax: yRange[1],
      }}
      renderCanvas={({
        ctx2d,
        width,
        height: h,
        margin,
        viewport,
        markers,
        hover,
        theme,
        showLegend: leg,
      }) => {
        const palette = getPlotPalette(theme);
        const { plotW, plotH, toPx, toPy } = drawCartesianFrame(
          ctx2d,
          width,
          h,
          margin,
          viewport,
          palette,
          'Time (ms)',
          'Amplitude (V)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        const len = Math.min(
          timeAxisSec.length,
          amSignal.length,
          signedEnvelope.length,
          upperEnvelopeMag.length,
          lowerEnvelopeMag.length,
          inversionMask.length,
        );

        // 1. Shade envelope inversion regions (1 + mu*m(t) < 0)
        if (hasInversion && len > 1) {
          ctx2d.fillStyle = theme === 'dark' ? 'rgba(251, 146, 60, 0.16)' : 'rgba(213, 94, 0, 0.12)';
          let inBlock = false;
          let blockStartPx = 0;
          for (let i = 0; i < len; i++) {
            const inv = inversionMask[i] === 1;
            const px = toPx(timeAxisSec[i] * 1000);
            if (inv && !inBlock) {
              inBlock = true;
              blockStartPx = px;
            } else if (!inv && inBlock) {
              ctx2d.fillRect(blockStartPx, margin.top, Math.max(2, px - blockStartPx), plotH);
              inBlock = false;
            }
          }
          if (inBlock) {
            const endPx = toPx(timeAxisSec[len - 1] * 1000);
            ctx2d.fillRect(blockStartPx, margin.top, Math.max(2, endPx - blockStartPx), plotH);
          }
        }

        // 2. Horizontal Emax and Emin reference guides
        const drawRefLine = (val: number, label: string, color: string) => {
          const py = toPy(val);
          if (py < margin.top || py > margin.top + plotH) return;
          ctx2d.save();
          ctx2d.strokeStyle = color;
          ctx2d.globalAlpha = 0.45;
          ctx2d.lineWidth = 1;
          ctx2d.setLineDash([3, 3]);
          ctx2d.beginPath();
          ctx2d.moveTo(margin.left, py);
          ctx2d.lineTo(margin.left + plotW, py);
          ctx2d.stroke();
          ctx2d.font = '600 9.5px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'left';
          const textW = ctx2d.measureText(label).width;
          const placeAbove = val >= 0 && py - 15 >= margin.top;
          const boxY = placeAbove ? py - 14 : Math.min(margin.top + plotH - 13, py + 2);
          ctx2d.globalAlpha = 0.88;
          ctx2d.fillStyle = palette.background;
          ctx2d.fillRect(margin.left + 4, boxY, textW + 6, 12);
          ctx2d.globalAlpha = 0.95;
          ctx2d.fillStyle = color;
          ctx2d.textBaseline = 'top';
          ctx2d.fillText(label, margin.left + 7, boxY + 1);
          ctx2d.restore();
        };

        drawRefLine(envelopeMaxV, `Emax = ${envelopeMaxV.toFixed(2)}V`, palette.carrier);
        if (Math.abs(envelopeMinSignedV - envelopeMaxV) > 0.05) {
          drawRefLine(
            envelopeMinSignedV,
            `Emin = ${envelopeMinSignedV.toFixed(2)}V`,
            hasInversion ? palette.recovered : palette.mutedText,
          );
        }

        // 3. Modulated RF waveform s(t)
        const stride = Math.max(1, Math.floor(len / Math.max(300, plotW * 2)));
        ctx2d.strokeStyle = palette.modulated;
        ctx2d.lineWidth = 1.45;
        ctx2d.beginPath();
        for (let i = 0; i < len; i += stride) {
          const px = toPx(timeAxisSec[i] * 1000);
          const py = toPy(amSignal[i]);
          if (i === 0) ctx2d.moveTo(px, py);
          else ctx2d.lineTo(px, py);
        }
        ctx2d.stroke();

        // 4. Observed RF magnitude envelopes +|E(t)| and -|E(t)|
        ctx2d.strokeStyle = palette.carrier;
        ctx2d.lineWidth = 2.0;
        for (const env of [upperEnvelopeMag, lowerEnvelopeMag]) {
          ctx2d.beginPath();
          for (let i = 0; i < len; i += stride) {
            const px = toPx(timeAxisSec[i] * 1000);
            const py = toPy(env[i]);
            if (i === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.stroke();
        }

        // 5. Signed modulation factor E(t) = Ac[1 + mu*m(t)] (dashed) when distinct from |E(t)|
        if (hasInversion) {
          ctx2d.save();
          ctx2d.strokeStyle = palette.recovered;
          ctx2d.lineWidth = 1.8;
          ctx2d.setLineDash([6, 4]);
          ctx2d.beginPath();
          for (let i = 0; i < len; i += stride) {
            const px = toPx(timeAxisSec[i] * 1000);
            const py = toPy(signedEnvelope[i]);
            if (i === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.stroke();
          ctx2d.restore();
        }

        // 6. Zero-envelope crossing markers
        const yZero = toPy(0);
        ctx2d.fillStyle = palette.recovered;
        ctx2d.strokeStyle = palette.background;
        ctx2d.lineWidth = 1.4;
        for (const tSec of zeroCrossingTimesSec) {
          const tMs = tSec * 1000;
          if (tMs < viewport.xMin || tMs > viewport.xMax) continue;
          const px = toPx(tMs);
          ctx2d.beginPath();
          ctx2d.arc(px, yZero, 4, 0, Math.PI * 2);
          ctx2d.fill();
          ctx2d.stroke();
        }

        ctx2d.restore();

        if (leg) {
          const items: PlotLegendItem[] = [
            { label: `s(t) RF (μ=${mu.toFixed(2)})`, color: palette.modulated },
            { label: '±|E(t)| RF envelope', color: palette.carrier },
          ];
          if (hasInversion) {
            items.push({ label: 'Signed E(t) < 0 (180° flip)', color: palette.recovered, dashed: true });
          }
          drawLegend(ctx2d, items, margin.left + plotW - 8, margin.top + 8, palette);
        }

        drawMarkersAndCrosshair(
          ctx2d,
          margin,
          plotW,
          plotH,
          toPx,
          toPy,
          markers,
          hover,
          'ms',
          'V',
          palette,
        );
      }}
    />
  );
}

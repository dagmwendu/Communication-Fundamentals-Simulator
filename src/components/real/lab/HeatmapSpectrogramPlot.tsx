import { useEffect, useRef } from 'react';
import type { SpectrogramMatrix } from '../../../engine/rtlSdrLab';

export interface HeatmapSpectrogramPlotProps {
  title: string;
  matrix: SpectrogramMatrix | null;
  emptyMessage: string;
  xLabel: string;
  freqOffsetHz?: number;
  freqScale?: number;
  freqUnit?: string;
  minDb?: number;
  maxDb?: number;
  playbackTimeSec?: number | null;
  height?: number;
  testId?: string;
}

/** Smooth perceptual color ramp (dark indigo -> teal -> emerald -> amber -> warm white) */
function sampleColorLut(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  if (x < 0.25) {
    const u = x / 0.25;
    return [Math.round(13 + u * 20), Math.round(18 + u * 58), Math.round(48 + u * 86)];
  }
  if (x < 0.5) {
    const u = (x - 0.25) / 0.25;
    return [Math.round(33 - u * 4), Math.round(76 + u * 96), Math.round(134 + u * 16)];
  }
  if (x < 0.78) {
    const u = (x - 0.5) / 0.28;
    return [Math.round(29 + u * 212), Math.round(172 + u * 46), Math.round(150 - u * 108)];
  }
  const u = (x - 0.78) / 0.22;
  return [Math.round(241 + u * 14), Math.round(218 + u * 30), Math.round(42 + u * 168)];
}

export function HeatmapSpectrogramPlot({
  title,
  matrix,
  emptyMessage,
  xLabel,
  freqOffsetHz = 0,
  freqScale = 1e3,
  freqUnit = 'kHz',
  minDb = -95,
  maxDb = -15,
  playbackTimeSec = null,
  height = 240,
  testId,
}: HeatmapSpectrogramPlotProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(260, Math.floor(rect.width));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isDark = document.documentElement.classList.contains('dark');
      const bg = isDark ? '#0f172a' : '#f8fafc';
      const axisColor = isDark ? '#94a3b8' : '#475569';
      const borderColor = isDark ? '#334155' : '#cbd5e1';

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      const padL = 56;
      const padR = 66;
      const padT = 14;
      const padB = 34;
      const plotW = Math.max(40, width - padL - padR);
      const plotH = Math.max(40, height - padT - padB);

      if (!matrix || matrix.frames === 0 || matrix.bins === 0) {
        ctx.strokeStyle = borderColor;
        ctx.strokeRect(padL, padT, plotW, plotH);
        ctx.fillStyle = axisColor;
        ctx.font = '12px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(emptyMessage, padL + plotW / 2, padT + plotH / 2);
        return;
      }

      // Render matrix to offscreen image (x = frequency bin, y = time frame descending top->bottom)
      const imgW = matrix.bins;
      const imgH = matrix.frames;
      const off = document.createElement('canvas');
      off.width = imgW;
      off.height = imgH;
      const octx = off.getContext('2d');
      if (octx) {
        const img = octx.createImageData(imgW, imgH);
        const span = Math.max(1, maxDb - minDb);
        for (let f = 0; f < imgH; f++) {
          const rowOff = f * imgW;
          for (let b = 0; b < imgW; b++) {
            const db = matrix.dataDb[rowOff + b];
            const t = (db - minDb) / span;
            const [r, g, bl] = sampleColorLut(t);
            const p = (f * imgW + b) * 4;
            img.data[p] = r;
            img.data[p + 1] = g;
            img.data[p + 2] = bl;
            img.data[p + 3] = 255;
          }
        }
        octx.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(off, padL, padT, plotW, plotH);
      }

      // Playback cursor line synced with audio playback time
      if (playbackTimeSec !== null && matrix.timesSec.length > 0) {
        const t0 = matrix.timesSec[0];
        const t1 = matrix.timesSec[matrix.timesSec.length - 1];
        if (t1 > t0) {
          const frac = Math.max(0, Math.min(1, (playbackTimeSec - t0) / (t1 - t0)));
          const cy = padT + frac * plotH;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(padL, cy);
          ctx.lineTo(padL + plotW, cy);
          ctx.stroke();
        }
      }

      // Color bar legend
      const cbX = padL + plotW + 10;
      const cbW = 10;
      for (let y = 0; y < plotH; y++) {
        const t = 1 - y / Math.max(1, plotH - 1);
        const [r, g, b] = sampleColorLut(t);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(cbX, padT + y, cbW, 1.5);
      }
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      ctx.strokeRect(cbX, padT, cbW, plotH);
      ctx.fillStyle = axisColor;
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${maxDb} dB`, cbX + cbW + 4, padT);
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${minDb} dB`, cbX + cbW + 4, padT + plotH);

      // Axes border & ticks
      ctx.strokeStyle = borderColor;
      ctx.strokeRect(padL, padT, plotW, plotH);

      const fMin = (matrix.freqsHz[0] + freqOffsetHz) / freqScale;
      const fMax = (matrix.freqsHz[matrix.freqsHz.length - 1] + freqOffsetHz) / freqScale;
      ctx.fillStyle = axisColor;
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let i = 0; i <= 4; i++) {
        const frac = i / 4;
        const val = fMin + frac * (fMax - fMin);
        const px = padL + frac * plotW;
        const cleanVal = Math.abs(val) < 0.05 ? 0 : val;
        const label = freqScale >= 1e6 ? cleanVal.toFixed(2) : cleanVal.toFixed(0);
        ctx.fillText(label, px, padT + plotH + 5);
      }
      ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
      ctx.fillText(`${xLabel} (${freqUnit})`, padL + plotW / 2, padT + plotH + 19);

      const tMin = matrix.timesSec[0] ?? 0;
      const tMax = matrix.timesSec[matrix.timesSec.length - 1] ?? 0;
      ctx.font = '10px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (let i = 0; i <= 3; i++) {
        const frac = i / 3;
        const tv = tMin + frac * (tMax - tMin);
        const py = padT + frac * plotH;
        ctx.fillText(`${tv.toFixed(2)}s`, padL - 6, py);
      }
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [matrix, emptyMessage, xLabel, freqOffsetHz, freqScale, freqUnit, minDb, maxDb, playbackTimeSec, height]);

  return (
    <div
      ref={wrapRef}
      data-testid={testId}
      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">{title}</h3>
        {matrix && (
          <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
            {matrix.frames} frames × {matrix.bins} bins
          </span>
        )}
      </div>
      <div className="w-full overflow-hidden rounded border border-[var(--border-hairline)]">
        <canvas ref={canvasRef} className="block w-full" />
      </div>
    </div>
  );
}

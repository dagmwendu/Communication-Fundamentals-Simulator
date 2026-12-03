import { useEffect, useMemo, useRef } from 'react';
import { getPlotPalette } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
} from './plotCanvasUtils';

export interface TimeFrequency3DPlotProps {
  title: string;
  freqHz: Float32Array;
  spectrumMagV: Float32Array;
  maxFreqHz?: number;
  sliceCount?: number;
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function TimeFrequency3DPlot({
  title,
  freqHz,
  spectrumMagV,
  maxFreqHz = 2000,
  sliceCount = 24,
  showLegend = true,
  height = 280,
  testId,
}: TimeFrequency3DPlotProps) {
  const historyRef = useRef<Float32Array[]>([]);

  const maxIdx = useMemo(() => {
    for (let i = 0; i < freqHz.length; i++) {
      if (freqHz[i] >= maxFreqHz) return Math.max(16, i);
    }
    return Math.max(16, freqHz.length);
  }, [freqHz, maxFreqHz]);

  useEffect(() => {
    const snapshot = new Float32Array(maxIdx);
    snapshot.set(spectrumMagV.subarray(0, maxIdx));
    const hist = historyRef.current;
    hist.push(snapshot);
    if (hist.length > sliceCount) {
      hist.shift();
    }
  }, [spectrumMagV, maxIdx, sliceCount]);

  return (
    <PlotFrame
      title={title}
      xLabel="Frequency + Time Perspective (Hz)"
      yLabel="Magnitude (V)"
      xUnit="Hz"
      yUnit="V"
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: 0,
        xMax: maxFreqHz,
        yMin: 0,
        yMax: 2.0,
      }}
      renderCanvas={({ ctx2d, width, height: h, margin, viewport, markers, hover, theme, showLegend: leg }) => {
        const palette = getPlotPalette(theme);
        const { plotW, plotH, toPx, toPy } = drawCartesianFrame(
          ctx2d,
          width,
          h,
          margin,
          viewport,
          palette,
          'Frequency + Time Depth (Hz)',
          'Magnitude (V)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        const slices = historyRef.current;
        const count = slices.length;
        // Draw back-to-front 3D ridge slices with oblique perspective offset
        for (let s = 0; s < count; s++) {
          const depthRatio = count > 1 ? s / (count - 1) : 1; // 0 = oldest (back), 1 = newest (front)
          const dx = (1 - depthRatio) * plotW * 0.14;
          const dy = -(1 - depthRatio) * plotH * 0.24;
          const row = slices[s];

          ctx2d.strokeStyle = palette.modulated;
          ctx2d.globalAlpha = 0.22 + depthRatio * 0.78;
          ctx2d.lineWidth = depthRatio > 0.85 ? 2 : 1.1;
          ctx2d.beginPath();

          for (let k = 0; k < row.length; k++) {
            const f = freqHz[k] ?? 0;
            const px = toPx(f) + dx;
            const py = toPy(row[k]) + dy;
            if (k === 0) ctx2d.moveTo(px, py);
            else ctx2d.lineTo(px, py);
          }
          ctx2d.stroke();
        }
        ctx2d.globalAlpha = 1;
        ctx2d.restore();

        if (leg) {
          drawLegend(
            ctx2d,
            [{ label: '3D time-frequency ridge', color: palette.modulated }],
            margin.left + plotW - 8,
            margin.top + 8,
            palette,
          );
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
          'Hz',
          'V',
          palette,
        );
      }}
    />
  );
}

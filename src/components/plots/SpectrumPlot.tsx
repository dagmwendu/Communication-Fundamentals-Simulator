import { useMemo } from 'react';
import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  formatEngineeringNumber,
  getRoleColor,
  type PlotAnnotation,
  type PlotLegendItem,
} from './plotCanvasUtils';

export interface SpectrumTrace {
  label: string;
  role: SignalRole;
  magValues: Float32Array;
  dashed?: boolean;
}

export interface SpectrumPlotProps {
  title: string;
  freqHz: Float32Array;
  traces: SpectrumTrace[];
  yUnit?: 'V' | 'dBFS';
  yLabelOverride?: string;
  yUnitLabel?: string;
  minFreqHz?: number;
  maxFreqHz?: number;
  bandwidthBracketHz?: [number, number];
  annotations?: PlotAnnotation[];
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function SpectrumPlot({
  title,
  freqHz,
  traces,
  yUnit = 'V',
  yLabelOverride,
  yUnitLabel,
  minFreqHz = 0,
  maxFreqHz,
  bandwidthBracketHz,
  annotations = [],
  showLegend = true,
  height = 270,
  testId,
}: SpectrumPlotProps) {
  const defaultMaxHz = useMemo(() => {
    if (maxFreqHz !== undefined) return maxFreqHz;
    if (freqHz.length === 0) return 2000;
    return Math.min(freqHz[freqHz.length - 1], 2000);
  }, [freqHz, maxFreqHz]);

  const defaultYRange = useMemo<[number, number]>(() => {
    if (yUnit === 'dBFS') return [-90, 10];
    let peak = 0;
    for (const tr of traces) {
      for (let i = 0; i < tr.magValues.length; i++) {
        if (tr.magValues[i] > peak) peak = tr.magValues[i];
      }
    }
    if (peak <= 1e-9) return [0, 1];
    const target = peak * 1.25;
    const mag = Math.pow(10, Math.floor(Math.log10(target)));
    const niceMax = Math.ceil((target / mag) * 2) / 2 * mag;
    return [0, niceMax];
  }, [traces, yUnit]);

  const yAxisTitle = yLabelOverride ?? (yUnit === 'dBFS' ? 'Magnitude (dBFS)' : 'Magnitude (V)');
  const effectiveYUnit = yUnitLabel ?? yUnit;

  return (
    <PlotFrame
      title={title}
      xLabel="Frequency (Hz)"
      yLabel={yAxisTitle}
      xUnit="Hz"
      yUnit={effectiveYUnit}
      height={height}
      showLegend={showLegend}
      testId={testId}
      defaultViewport={{
        xMin: minFreqHz,
        xMax: defaultMaxHz,
        yMin: defaultYRange[0],
        yMax: defaultYRange[1],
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
          'Frequency (Hz)',
          yAxisTitle,
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Bandwidth bracket annotation
        if (bandwidthBracketHz) {
          const [f1, f2] = bandwidthBracketHz;
          const x1 = toPx(f1);
          const x2 = toPx(f2);
          const by = margin.top + 14;
          ctx2d.strokeStyle = palette.highlight;
          ctx2d.lineWidth = 1.5;
          ctx2d.beginPath();
          ctx2d.moveTo(x1, by + 6);
          ctx2d.lineTo(x1, by);
          ctx2d.lineTo(x2, by);
          ctx2d.lineTo(x2, by + 6);
          ctx2d.stroke();

          ctx2d.fillStyle = palette.highlight;
          ctx2d.font = '500 10px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'center';
          ctx2d.textBaseline = 'top';
          const rightSafeMargin = leg ? 128 : 46;
          const labelX = Math.max(
            margin.left + 46,
            Math.min(margin.left + plotW - rightSafeMargin, (x1 + x2) / 2),
          );
          ctx2d.fillText(`BW = ${formatEngineeringNumber(f2 - f1)} Hz`, labelX, by + 4);
        }

        const legendItems: PlotLegendItem[] = [];
        for (const tr of traces) {
          const color = getRoleColor(palette, tr.role);
          legendItems.push({ label: tr.label, color, dashed: tr.dashed });

          ctx2d.save();
          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = tr.dashed ? 1.5 : 1.8;
          if (tr.dashed) ctx2d.setLineDash([6, 4]);
          ctx2d.beginPath();

          const len = Math.min(freqHz.length, tr.magValues.length);
          let started = false;
          for (let i = 0; i < len; i++) {
            const f = freqHz[i];
            if (f < viewport.xMin - 50 || f > viewport.xMax + 50) continue;
            const px = toPx(f);
            const py = toPy(tr.magValues[i]);
            if (!started) {
              ctx2d.moveTo(px, py);
              started = true;
            } else {
              ctx2d.lineTo(px, py);
            }
          }
          ctx2d.stroke();
          ctx2d.restore();
        }

        // Peak / null annotations
        for (const ann of annotations) {
          const ax = toPx(ann.x);
          const ay = ann.y !== undefined ? toPy(ann.y) : margin.top + 42;
          const minTop = bandwidthBracketHz ? margin.top + 42 : margin.top + 16;
          const maxBottom = margin.top + plotH - 6;
          const labelY = Math.min(maxBottom, Math.max(minTop, ay - 6));
          ctx2d.fillStyle = ann.color ?? palette.text;
          ctx2d.font = '500 10px "IBM Plex Mono", monospace';
          ctx2d.textAlign = ax < margin.left + plotW * 0.7 ? 'left' : 'right';
          ctx2d.textBaseline = 'bottom';
          const offsetX = ax < margin.left + plotW * 0.7 ? 6 : -6;
          ctx2d.fillText(ann.label, ax + offsetX, labelY);
        }

        ctx2d.restore();

        if (leg) {
          drawLegend(ctx2d, legendItems, margin.left + plotW - 8, margin.top + 8, palette);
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
          effectiveYUnit,
          palette,
        );
      }}
    />
  );
}

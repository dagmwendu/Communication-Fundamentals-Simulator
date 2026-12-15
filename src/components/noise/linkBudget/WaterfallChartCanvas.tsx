import { useMemo } from 'react';
import { getPlotPalette } from '../../../constants/palette';
import type { WaterfallStep } from '../../../engine/channelLinkBudget';
import { PlotFrame } from '../../plots/PlotFrame';
import { drawCartesianFrame, drawMarkersAndCrosshair } from '../../plots/plotCanvasUtils';

export interface WaterfallChartCanvasProps {
  title?: string;
  steps: WaterfallStep[];
  rxPowerDbm: number;
  combinedNoisePlusIntDbm: number;
  rxSensitivityDbm: number;
  requiredPowerDbm: number;
  height?: number;
  testId?: string;
}

export function WaterfallChartCanvas({
  title = 'Interactive Power Link-Budget Waterfall (Pt → Pr)',
  steps,
  rxPowerDbm,
  combinedNoisePlusIntDbm,
  rxSensitivityDbm,
  requiredPowerDbm,
  height = 330,
  testId,
}: WaterfallChartCanvasProps) {
  const { yMin, yMax } = useMemo(() => {
    const vals = [
      rxPowerDbm,
      combinedNoisePlusIntDbm,
      rxSensitivityDbm,
      requiredPowerDbm,
      0,
      ...steps.flatMap((s) => [s.startDbm, s.endDbm]),
    ];
    const minV = Math.floor((Math.min(...vals) - 10) / 10) * 10;
    const maxV = Math.ceil((Math.max(...vals) + 12) / 10) * 10;
    return { yMin: minV, yMax: maxV };
  }, [steps, rxPowerDbm, combinedNoisePlusIntDbm, rxSensitivityDbm, requiredPowerDbm]);

  return (
    <PlotFrame
      title={title}
      xLabel="Link Budget Stage"
      yLabel="Power Level (dBm)"
      xUnit="step"
      yUnit="dBm"
      height={height}
      showLegend={true}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: -0.6,
        xMax: Math.max(1, steps.length - 0.4),
        yMin,
        yMax,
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
          'Link Budget Stage',
          'Power Level (dBm)',
          title,
          { hideXTicks: true },
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Reference horizontal lines: (N+I) floor, Psens, Required (Psens + M)
        const drawHLine = (valDbm: number, color: string, label: string, dash: number[]) => {
          const py = toPy(valDbm);
          if (py < margin.top || py > margin.top + plotH) return;
          ctx2d.save();
          ctx2d.strokeStyle = color;
          ctx2d.lineWidth = 1.4;
          ctx2d.setLineDash(dash);
          ctx2d.beginPath();
          ctx2d.moveTo(margin.left, py);
          ctx2d.lineTo(margin.left + plotW, py);
          ctx2d.stroke();
          ctx2d.setLineDash([]);
          ctx2d.fillStyle = color;
          ctx2d.font = '600 9.5px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'left';
          ctx2d.textBaseline = 'bottom';
          ctx2d.fillText(`${label} (${valDbm.toFixed(1)} dBm)`, margin.left + 6, py - 2);
          ctx2d.restore();
        };

        drawHLine(combinedNoisePlusIntDbm, palette.noise, 'N+I Floor', [5, 3]);
        drawHLine(rxSensitivityDbm, palette.carrier, 'Psens', [3, 3]);
        drawHLine(requiredPowerDbm, palette.theory, 'Psens + M', [7, 3]);

        const barW = Math.max(12, Math.min(42, (plotW / Math.max(1, steps.length)) * 0.62));
        const gainColor = theme === 'dark' ? '#22c55e' : '#16a34a';
        const lossColor = theme === 'dark' ? '#f43f5e' : '#e11d48';
        const baseColor = palette.message;
        const totalColor = rxPowerDbm >= requiredPowerDbm ? palette.modulated : palette.recovered;

        steps.forEach((step, idx) => {
          const cx = toPx(idx);
          const yStart = toPy(step.startDbm);
          const yEnd = toPy(step.endDbm);
          const topY = Math.min(yStart, yEnd);
          const rectH = Math.max(2, Math.abs(yEnd - yStart));

          const fill =
            step.kind === 'base'
              ? baseColor
              : step.kind === 'total'
              ? totalColor
              : step.deltaDb >= 0
              ? gainColor
              : lossColor;

          ctx2d.fillStyle = fill;
          ctx2d.globalAlpha = step.kind === 'base' || step.kind === 'total' ? 0.92 : 0.85;
          ctx2d.fillRect(cx - barW / 2, topY, barW, rectH);
          ctx2d.globalAlpha = 1;

          // Connector dashed line to next step
          if (idx < steps.length - 1 && step.kind !== 'total') {
            const nextCx = toPx(idx + 1);
            ctx2d.strokeStyle = palette.axis;
            ctx2d.lineWidth = 1;
            ctx2d.setLineDash([2, 2]);
            ctx2d.beginPath();
            ctx2d.moveTo(cx + barW / 2, yEnd);
            ctx2d.lineTo(nextCx - barW / 2, yEnd);
            ctx2d.stroke();
            ctx2d.setLineDash([]);
          }

          // Delta / total value label
          ctx2d.fillStyle = palette.text;
          ctx2d.font = '600 9.5px "IBM Plex Mono", monospace';
          ctx2d.textAlign = 'center';
          const deltaLabel =
            step.kind === 'base' || step.kind === 'total'
              ? `${step.endDbm.toFixed(1)}`
              : `${step.deltaDb >= 0 ? '+' : ''}${step.deltaDb.toFixed(1)}`;
          const labelAbove =
            step.kind === 'total'
              ? step.endDbm >= 0
              : step.kind === 'base' || step.deltaDb >= 0;
          const textY = labelAbove ? Math.max(margin.top + 12, topY - 4) : Math.min(margin.top + plotH - 4, topY + rectH + 11);
          ctx2d.textBaseline = 'alphabetic';
          ctx2d.fillText(deltaLabel, cx, textY);
        });

        ctx2d.restore();

        // X-axis labels
        ctx2d.fillStyle = palette.mutedText;
        ctx2d.font = '500 9.5px "IBM Plex Mono", monospace';
        ctx2d.textAlign = 'center';
        ctx2d.textBaseline = 'top';
        steps.forEach((step, idx) => {
          const cx = toPx(idx);
          if (cx >= margin.left - 8 && cx <= margin.left + plotW + 8) {
            ctx2d.fillText(step.shortLabel, cx, margin.top + plotH + 6);
          }
        });

        if (leg) {
          const items = [
            { label: 'TX Base', color: baseColor },
            { label: 'Gain', color: gainColor },
            { label: 'Loss', color: lossColor },
            { label: 'Final Pr', color: totalColor },
          ];
          ctx2d.font = '500 10.5px "DM Sans", system-ui, sans-serif';
          const swatchW = 12;
          const gapItem = 12;
          const itemWidths = items.map((it) => swatchW + 4 + ctx2d.measureText(it.label).width);
          const totalW = itemWidths.reduce((a, b) => a + b, 0) + gapItem * (items.length - 1) + 14;
          const boxH = 22;
          const startX = margin.left + plotW - totalW - 6;
          const startY = margin.top + 6;
          ctx2d.fillStyle = palette.background;
          ctx2d.globalAlpha = 0.9;
          ctx2d.fillRect(startX, startY, totalW, boxH);
          ctx2d.globalAlpha = 1;
          ctx2d.strokeStyle = palette.grid;
          ctx2d.strokeRect(startX + 0.5, startY + 0.5, totalW, boxH);
          let curX = startX + 7;
          items.forEach((it, i) => {
            ctx2d.fillStyle = it.color;
            ctx2d.fillRect(curX, startY + 7, swatchW, 8);
            ctx2d.fillStyle = palette.text;
            ctx2d.textAlign = 'left';
            ctx2d.textBaseline = 'middle';
            ctx2d.fillText(it.label, curX + swatchW + 4, startY + boxH / 2);
            curX += itemWidths[i] + gapItem;
          });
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
          'stage',
          'dBm',
          palette,
        );
      }}
    />
  );
}

import type { SignalPalette, SignalRole } from '../../constants/palette';

export interface PlotMargin {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PlotViewport {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface PlotLegendItem {
  label: string;
  color: string;
  dashed?: boolean;
}

export interface PlotAnnotation {
  x: number;
  y?: number;
  label: string;
  color?: string;
}

export interface PlotMarker {
  x: number;
  y: number;
  label?: string;
}

export function getRoleColor(palette: SignalPalette, role: SignalRole): string {
  return palette[role];
}

export function computeNiceTicks(min: number, max: number, targetCount = 6): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [min];
  const rawStep = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let step = mag;
  if (norm > 5) step = 10 * mag;
  else if (norm > 2) step = 5 * mag;
  else if (norm > 1) step = 2 * mag;

  const first = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = first; v <= max + step * 1e-6; v += step) {
    // Avoid -0
    ticks.push(Math.abs(v) < 1e-12 ? 0 : v);
    if (ticks.length > 30) break;
  }
  return ticks;
}

export function formatEngineeringNumber(val: number): string {
  const abs = Math.abs(val);
  if (abs === 0) return '0';
  if (abs >= 1e6) return `${Number((val / 1e6).toFixed(2))}M`;
  if (abs >= 1e3) return `${Number((val / 1e3).toFixed(2))}k`;
  if (abs >= 10) return Number(val.toFixed(1)).toString();
  if (abs >= 1) return Number(val.toFixed(2)).toString();
  if (abs >= 0.01) return val.toFixed(3);
  return val.toExponential(1);
}

export function drawCartesianFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  margin: PlotMargin,
  viewport: PlotViewport,
  palette: SignalPalette,
  xLabel: string,
  yLabel: string,
  title?: string,
  options?: { hideXTicks?: boolean },
): { plotW: number; plotH: number; toPx: (x: number) => number; toPy: (y: number) => number } {
  const plotW = Math.max(10, width - margin.left - margin.right);
  const plotH = Math.max(10, height - margin.top - margin.bottom);

  const toPx = (x: number) =>
    margin.left + ((x - viewport.xMin) / (viewport.xMax - viewport.xMin || 1)) * plotW;
  const toPy = (y: number) =>
    margin.top + plotH - ((y - viewport.yMin) / (viewport.yMax - viewport.yMin || 1)) * plotH;

  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  if (title) {
    ctx.fillStyle = palette.text;
    ctx.font = '600 12px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const maxTitleW = Math.max(40, width - margin.left - 10);
    let displayTitle = title;
    if (ctx.measureText(displayTitle).width > maxTitleW) {
      while (displayTitle.length > 4 && ctx.measureText(`${displayTitle}…`).width > maxTitleW) {
        displayTitle = displayTitle.slice(0, -1);
      }
      displayTitle = `${displayTitle}…`;
    }
    ctx.fillText(displayTitle, margin.left, 8);
  }

  const xTargetCount = Math.max(3, Math.min(6, Math.floor(plotW / 68)));
  const xTicks = options?.hideXTicks ? [] : computeNiceTicks(viewport.xMin, viewport.xMax, xTargetCount);
  const yTicks = computeNiceTicks(viewport.yMin, viewport.yMax, 5);

  ctx.lineWidth = 1;
  ctx.font = '400 11px "IBM Plex Mono", monospace';

  // Gridlines & ticks (skip crowded x labels while preserving gridlines)
  let lastXLabelRight = -Infinity;
  for (const xt of xTicks) {
    const px = Math.round(toPx(xt)) + 0.5;
    if (px < margin.left || px > margin.left + plotW) continue;
    ctx.strokeStyle = palette.grid;
    ctx.beginPath();
    ctx.moveTo(px, margin.top);
    ctx.lineTo(px, margin.top + plotH);
    ctx.stroke();

    const labelText = formatEngineeringNumber(xt);
    const labelW = ctx.measureText(labelText).width;
    const labelLeft = px - labelW / 2;
    if (labelLeft >= lastXLabelRight + 8) {
      ctx.fillStyle = palette.mutedText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(labelText, px, margin.top + plotH + 6);
      lastXLabelRight = px + labelW / 2;
    }
  }

  for (const yt of yTicks) {
    const py = Math.round(toPy(yt)) + 0.5;
    if (py < margin.top || py > margin.top + plotH) continue;
    ctx.strokeStyle = palette.grid;
    ctx.beginPath();
    ctx.moveTo(margin.left, py);
    ctx.lineTo(margin.left + plotW, py);
    ctx.stroke();

    ctx.fillStyle = palette.mutedText;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatEngineeringNumber(yt), margin.left - 8, py);
  }

  // Zero axes highlight
  if (viewport.yMin < 0 && viewport.yMax > 0) {
    const y0 = Math.round(toPy(0)) + 0.5;
    ctx.strokeStyle = palette.axis;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(margin.left, y0);
    ctx.lineTo(margin.left + plotW, y0);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Plot border
  ctx.strokeStyle = palette.axis;
  ctx.strokeRect(margin.left + 0.5, margin.top + 0.5, plotW, plotH);

  // Axis labels with units
  ctx.fillStyle = palette.text;
  ctx.font = '500 11px "DM Sans", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(xLabel, margin.left + plotW / 2, height - 6);

  ctx.save();
  ctx.translate(10, margin.top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(yLabel, 0, 0);
  ctx.restore();

  return { plotW, plotH, toPx, toPy };
}

export function drawLegend(
  ctx: CanvasRenderingContext2D,
  items: PlotLegendItem[],
  x: number,
  y: number,
  palette: SignalPalette,
): void {
  if (items.length === 0) return;
  ctx.font = '500 11px "DM Sans", system-ui, sans-serif';
  let maxW = 0;
  for (const item of items) {
    const w = ctx.measureText(item.label).width;
    if (w > maxW) maxW = w;
  }
  const boxW = maxW + 38;
  const lineH = 18;
  const boxH = items.length * lineH + 10;
  const startX = x - boxW;

  ctx.fillStyle = palette.background;
  ctx.globalAlpha = 0.88;
  ctx.fillRect(startX, y, boxW, boxH);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = palette.grid;
  ctx.strokeRect(startX + 0.5, y + 0.5, boxW, boxH);

  items.forEach((item, idx) => {
    const iy = y + 14 + idx * lineH;
    ctx.save();
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 2;
    if (item.dashed) ctx.setLineDash([5, 3]);
    ctx.beginPath();
    ctx.moveTo(startX + 8, iy);
    ctx.lineTo(startX + 24, iy);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = palette.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.label, startX + 30, iy);
  });
}

export function drawMarkersAndCrosshair(
  ctx: CanvasRenderingContext2D,
  margin: PlotMargin,
  plotW: number,
  plotH: number,
  toPx: (x: number) => number,
  toPy: (y: number) => number,
  markers: PlotMarker[],
  hover: { px: number; py: number; xVal: number; yVal: number } | null,
  xUnit: string,
  yUnit: string,
  palette: SignalPalette,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(margin.left, margin.top, plotW, plotH);
  ctx.clip();

  for (const m of markers) {
    const mx = toPx(m.x);
    const my = toPy(m.y);
    ctx.strokeStyle = palette.highlight;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, margin.top);
    ctx.lineTo(mx, margin.top + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = palette.highlight;
    ctx.beginPath();
    ctx.arc(mx, my, 4, 0, Math.PI * 2);
    ctx.fill();

    const text =
      m.label ??
      `${formatEngineeringNumber(m.x)} ${xUnit}, ${formatEngineeringNumber(m.y)} ${yUnit}`;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    const tw = ctx.measureText(text).width + 8;
    const lx = Math.min(margin.left + plotW - tw - 4, Math.max(margin.left + 4, mx + 6));
    const ly = Math.max(margin.top + 4, my - 18);
    ctx.fillStyle = palette.background;
    ctx.fillRect(lx, ly, tw, 15);
    ctx.strokeStyle = palette.highlight;
    ctx.strokeRect(lx + 0.5, ly + 0.5, tw, 15);
    ctx.fillStyle = palette.text;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, lx + 4, ly + 7.5);
  }

  if (hover) {
    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(hover.px, margin.top);
    ctx.lineTo(hover.px, margin.top + plotH);
    ctx.moveTo(margin.left, hover.py);
    ctx.lineTo(margin.left + plotW, hover.py);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.restore();
}

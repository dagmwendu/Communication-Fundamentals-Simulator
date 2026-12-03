import { getPlotPalette, type SignalRole } from '../../constants/palette';
import { PlotFrame } from './PlotFrame';
import {
  drawCartesianFrame,
  drawLegend,
  drawMarkersAndCrosshair,
  formatEngineeringNumber,
  getRoleColor,
} from './plotCanvasUtils';

export interface SankeyNode {
  id: string;
  label: string;
  column: number; // 0, 1, 2...
  powerW: number;
  role: SignalRole;
}

export interface SankeyLink {
  fromId: string;
  toId: string;
  powerW: number;
  role: SignalRole;
}

export interface SankeyFlowPlotProps {
  title: string;
  nodes: SankeyNode[];
  links: SankeyLink[];
  showLegend?: boolean;
  height?: number;
  testId?: string;
}

export function SankeyFlowPlot({
  title,
  nodes,
  links,
  showLegend = true,
  height = 270,
  testId,
}: SankeyFlowPlotProps) {
  const maxCols = Math.max(1, ...nodes.map((n) => n.column));
  const totalPowerW = Math.max(
    1e-6,
    nodes.filter((n) => n.column === 0).reduce((acc, n) => acc + n.powerW, 0),
  );

  return (
    <PlotFrame
      title={title}
      xLabel="System Stage"
      yLabel="Power Budget (W)"
      xUnit="stage"
      yUnit="W"
      height={height}
      showLegend={showLegend}
      animate={false}
      testId={testId}
      defaultViewport={{
        xMin: -0.3,
        xMax: maxCols + 0.3,
        yMin: 0,
        yMax: totalPowerW * 1.15,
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
          'System Stage',
          'Power Budget (W)',
          title,
        );

        ctx2d.save();
        ctx2d.beginPath();
        ctx2d.rect(margin.left, margin.top, plotW, plotH);
        ctx2d.clip();

        // Compute vertical node positions per column
        const colBuckets = new Map<number, SankeyNode[]>();
        for (const n of nodes) {
          const list = colBuckets.get(n.column) ?? [];
          list.push(n);
          colBuckets.set(n.column, list);
        }

        const nodeRects = new Map<string, { x: number; y: number; w: number; h: number; centerY: number }>();
        const nodeW = 16;

        for (const [col, list] of colBuckets.entries()) {
          let currentW = totalPowerW * 1.05;
          for (const n of list) {
            const topW = currentW;
            const botW = Math.max(0, currentW - n.powerW);
            const x = toPx(col) - nodeW / 2;
            const yTop = toPy(topW);
            const yBot = toPy(botW);
            const rectH = Math.max(4, yBot - yTop);
            nodeRects.set(n.id, {
              x,
              y: yTop,
              w: nodeW,
              h: rectH,
              centerY: yTop + rectH / 2,
            });
            currentW = botW - totalPowerW * 0.08;
          }
        }

        // Draw curved links
        for (const l of links) {
          const src = nodeRects.get(l.fromId);
          const dst = nodeRects.get(l.toId);
          if (!src || !dst) continue;
          const color = getRoleColor(palette, l.role);
          const x1 = src.x + src.w;
          const x2 = dst.x;
          const midX = (x1 + x2) / 2;
          const thickness = Math.max(2, Math.abs(toPy(0) - toPy(l.powerW)));

          ctx2d.strokeStyle = `${color}66`;
          ctx2d.lineWidth = thickness;
          ctx2d.beginPath();
          ctx2d.moveTo(x1, src.centerY);
          ctx2d.bezierCurveTo(midX, src.centerY, midX, dst.centerY, x2, dst.centerY);
          ctx2d.stroke();
        }

        // Draw nodes & labels
        for (const n of nodes) {
          const r = nodeRects.get(n.id);
          if (!r) continue;
          const color = getRoleColor(palette, n.role);
          ctx2d.fillStyle = color;
          ctx2d.fillRect(r.x, r.y, r.w, r.h);

          ctx2d.fillStyle = palette.text;
          ctx2d.font = '500 10px "DM Sans", system-ui, sans-serif';
          ctx2d.textAlign = n.column === maxCols ? 'right' : 'left';
          ctx2d.textBaseline = 'middle';
          const lx = n.column === maxCols ? r.x - 6 : r.x + r.w + 6;
          ctx2d.fillText(`${n.label} (${formatEngineeringNumber(n.powerW)} W)`, lx, r.centerY);
        }

        ctx2d.restore();

        if (leg) {
          drawLegend(
            ctx2d,
            [
              { label: 'Carrier / Input', color: palette.carrier },
              { label: 'Useful Signal', color: palette.modulated },
              { label: 'Loss / Noise', color: palette.noise },
            ],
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
          'stage',
          'W',
          palette,
        );
      }}
    />
  );
}

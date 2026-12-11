import { useEffect, useRef } from 'react';
import { getPlotPalette } from '../../../constants/palette';
import { computeMultipathPhasorAtTime } from '../../../engine/channelLinkBudget';
import { useSimulatorStore } from '../../../store/useSimulatorStore';

export interface MultipathCanvasProps {
  multipathSeverity: number;
  shadowingLossDb: number;
  channelVariationHz: number;
  multipathTimeSec: number;
}

export function MultipathCanvas({
  multipathSeverity,
  shadowingLossDb,
  channelVariationHz,
  multipathTimeSec,
}: MultipathCanvasProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const propsRef = useRef({
    multipathSeverity,
    shadowingLossDb,
    channelVariationHz,
    multipathTimeSec,
    theme,
  });
  propsRef.current = {
    multipathSeverity,
    shadowingLossDb,
    channelVariationHz,
    multipathTimeSec,
    theme,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const box = containerRef.current;
    if (!canvas || !box) return;

    const draw = () => {
      const p = propsRef.current;
      const palette = getPlotPalette(p.theme);
      const w = Math.max(320, box.clientWidth);
      const h = 250;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      ctx.fillStyle = palette.background;
      ctx.fillRect(0, 0, w, h);

      const groundY = h - 30;
      const txX = 48;
      const rxX = w - 165; // leave space on right for phasor vector diagram
      const antY = groundY - 72;

      // Ground plane
      ctx.strokeStyle = palette.axis;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(10, groundY);
      ctx.lineTo(rxX + 26, groundY);
      ctx.stroke();

      // Reflector building (above direct path, creates Building Reflection path)
      const bldgX = (txX + rxX) * 0.52;
      const bldgTopY = 26;
      const bldgReflectY = bldgTopY + 30;
      ctx.fillStyle = p.theme === 'dark' ? '#334155' : '#cbd5e1';
      ctx.fillRect(bldgX - 24, bldgTopY, 48, 34);
      ctx.strokeStyle = palette.axis;
      ctx.strokeRect(bldgX - 24, bldgTopY, 48, 34);
      ctx.fillStyle = palette.text;
      ctx.font = '600 9px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Reflector', bldgX, bldgTopY + 18);

      // Large-scale Shadowing Obstacle (clearly distinct from multipath!)
      if (p.shadowingLossDb > 0) {
        const shadH = 18 + (Math.min(25, p.shadowingLossDb) / 25) * 76;
        const shadX = (txX + rxX) * 0.32;
        ctx.fillStyle = p.theme === 'dark' ? 'rgba(148,163,184,0.34)' : 'rgba(71,85,105,0.28)';
        ctx.fillRect(shadX - 18, groundY - shadH, 36, shadH);
        ctx.strokeStyle = palette.mutedText;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(shadX - 18, groundY - shadH, 36, shadH);
        ctx.setLineDash([]);
        ctx.fillStyle = palette.mutedText;
        ctx.font = '500 9px "IBM Plex Mono", monospace';
        ctx.fillText(`Shadow -${p.shadowingLossDb.toFixed(1)}dB`, shadX, groundY - shadH - 5);
      }

      const phasor = computeMultipathPhasorAtTime(
        p.multipathSeverity,
        p.channelVariationHz,
        p.multipathTimeSec,
      );

      // Helper to draw oscillating wave along a polyline segment
      const drawRay = (
        points: Array<{ x: number; y: number }>,
        color: string,
        ampScale: number,
        phaseShift: number,
        dashed: boolean,
      ) => {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1.6 : 2.1;
        if (dashed) ctx.setLineDash([5, 3]);
        ctx.beginPath();
        points.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // Draw subtle sine ripple along first segment if ampScale > 0.02
        if (ampScale > 0.02) {
          ctx.globalAlpha = 0.7;
          ctx.lineWidth = 1.4;
          const totalLen = points.reduce((acc, pt, i) => {
            if (i === 0) return 0;
            return acc + Math.hypot(pt.x - points[i - 1].x, pt.y - points[i - 1].y);
          }, 0);
          const steps = 60;
          ctx.beginPath();
          let traveled = 0;
          let segIdx = 0;
          let segStart = points[0];
          let segEnd = points[1];
          let segLen = Math.hypot(segEnd.x - segStart.x, segEnd.y - segStart.y);

          for (let i = 0; i <= steps; i++) {
            const targetD = (i / steps) * totalLen;
            while (segIdx < points.length - 2 && targetD > traveled + segLen) {
              traveled += segLen;
              segIdx += 1;
              segStart = points[segIdx];
              segEnd = points[segIdx + 1];
              segLen = Math.hypot(segEnd.x - segStart.x, segEnd.y - segStart.y);
            }
            const frac = segLen > 0 ? (targetD - traveled) / segLen : 0;
            const bx = segStart.x + frac * (segEnd.x - segStart.x);
            const by = segStart.y + frac * (segEnd.y - segStart.y);
            const nx = -(segEnd.y - segStart.y) / Math.max(1, segLen);
            const ny = (segEnd.x - segStart.x) / Math.max(1, segLen);
            const wave = Math.sin((i / steps) * Math.PI * 10 - p.multipathTimeSec * 8 - phaseShift);
            const offset = wave * 5.5 * ampScale;
            const px = bx + nx * offset;
            const py = by + ny * offset;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
        ctx.restore();
      };

      // 1. Direct Path
      drawRay(
        [
          { x: txX, y: antY },
          { x: rxX, y: antY },
        ],
        palette.message,
        1.0,
        0,
        false,
      );

      // 2. Ground Reflection Path
      if (phasor.rhoG > 0.01) {
        const groundBounceX = (txX + rxX) * 0.5;
        drawRay(
          [
            { x: txX, y: antY },
            { x: groundBounceX, y: groundY },
            { x: rxX, y: antY },
          ],
          palette.carrier,
          phasor.rhoG,
          phasor.phiGRad,
          true,
        );
      }

      // 3. Building Reflection Path
      if (phasor.rhoB > 0.01) {
        drawRay(
          [
            { x: txX, y: antY },
            { x: bldgX, y: bldgReflectY },
            { x: rxX, y: antY },
          ],
          palette.recovered,
          phasor.rhoB,
          phasor.phiBRad,
          true,
        );
      }

      // TX & RX Towers
      const drawTower = (x: number, label: string, color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x, groundY);
        ctx.lineTo(x, antY);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, antY, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, x, groundY + 16);
      };
      drawTower(txX, 'TX', palette.message);
      drawTower(rxX, 'RX', palette.recovered);

      // Live Phasor Diagram on the right side
      const cx = w - 78;
      const cy = 112;
      const scaleR = 32;

      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, scaleR, 0, Math.PI * 2);
      ctx.stroke();

      // Draw phasors head-to-tail: Direct -> Ground -> Building -> Resultant
      const drawVec = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        color: string,
        width = 2,
      ) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x1, y1, 2.5, 0, Math.PI * 2);
        ctx.fill();
      };

      const dX = cx + scaleR;
      const dY = cy;
      drawVec(cx, cy, dX, dY, palette.message, 2);

      const gX = dX + scaleR * phasor.rhoG * Math.cos(-phasor.phiGRad);
      const gY = dY + scaleR * phasor.rhoG * Math.sin(-phasor.phiGRad);
      if (phasor.rhoG > 0.01) drawVec(dX, dY, gX, gY, palette.carrier, 1.8);

      const bX = gX + scaleR * phasor.rhoB * Math.cos(-phasor.phiBRad);
      const bY = gY + scaleR * phasor.rhoB * Math.sin(-phasor.phiBRad);
      if (phasor.rhoB > 0.01) drawVec(gX, gY, bX, bY, palette.recovered, 1.8);

      // Resultant sum vector
      drawVec(cx, cy, bX, bY, palette.modulated, 2.6);

      // Interference regime badge
      const regime =
        phasor.fadingGainDb >= 1.0
          ? 'Constructive Peak'
          : phasor.fadingGainDb <= -6.0
          ? 'Deep Destructive Fade'
          : phasor.fadingGainDb < -0.5
          ? 'Destructive Fade'
          : 'Near LOS';
      const regimeColor =
        phasor.fadingGainDb >= 1.0
          ? palette.modulated
          : phasor.fadingGainDb <= -6.0
          ? palette.noise
          : palette.text;

      ctx.fillStyle = palette.text;
      ctx.font = '600 10px "DM Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Phasor Sum E_rx', cx, 32);
      ctx.fillStyle = regimeColor;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillText(
        `${phasor.fadingGainDb >= 0 ? '+' : ''}${phasor.fadingGainDb.toFixed(2)} dB`,
        cx,
        cy + scaleR + 28,
      );
      ctx.fillText(regime, cx, cy + scaleR + 42);

      // Top Legend
      ctx.font = '500 10px "DM Sans", system-ui, sans-serif';
      ctx.textAlign = 'left';
      const legendItems = [
        { label: 'Direct LOS', color: palette.message },
        { label: 'Ground Refl.', color: palette.carrier },
        { label: 'Building Refl.', color: palette.recovered },
        { label: 'Resultant', color: palette.modulated },
      ];
      let lx = 14;
      for (const item of legendItems) {
        ctx.fillStyle = item.color;
        ctx.fillRect(lx, 12, 10, 3);
        ctx.fillStyle = palette.mutedText;
        ctx.fillText(item.label, lx + 14, 17);
        lx += 88;
      }

      ctx.restore();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(box);
    return () => ro.disconnect();
  }, [multipathSeverity, shadowingLossDb, channelVariationHz, multipathTimeSec, theme]);

  return (
    <div
      ref={containerRef}
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-[var(--border-hairline)]">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          3-Ray Multipath Geometry, Large-Scale Shadowing &amp; Live Phasor Addition
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)]">
          t = {multipathTimeSec.toFixed(2)} s
        </span>
      </div>
      <canvas ref={canvasRef} className="w-full h-[250px] block" />
    </div>
  );
}

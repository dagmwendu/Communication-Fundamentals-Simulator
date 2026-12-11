import { useEffect, useRef } from 'react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';

export interface EnvironmentPropagationCanvasProps {
  atmosphericLossDb: number;
  rainLossDb: number;
  vegetationLossDb: number;
  buildingLossDb: number;
  terrainLossDb: number;
  environmentalLossDb: number;
  rxPowerWithoutEnvDbm: number;
  rxPowerWithEnvDbm: number;
}

export function EnvironmentPropagationCanvas({
  atmosphericLossDb,
  rainLossDb,
  vegetationLossDb,
  buildingLossDb,
  terrainLossDb,
  environmentalLossDb,
  rxPowerWithoutEnvDbm,
  rxPowerWithEnvDbm,
}: EnvironmentPropagationCanvasProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const propsRef = useRef({
    atmosphericLossDb,
    rainLossDb,
    vegetationLossDb,
    buildingLossDb,
    terrainLossDb,
    environmentalLossDb,
    rxPowerWithoutEnvDbm,
    rxPowerWithEnvDbm,
    theme,
  });
  propsRef.current = {
    atmosphericLossDb,
    rainLossDb,
    vegetationLossDb,
    buildingLossDb,
    terrainLossDb,
    environmentalLossDb,
    rxPowerWithoutEnvDbm,
    rxPowerWithEnvDbm,
    theme,
  };

  useEffect(() => {
    let rafId = 0;
    const render = (timeMs: number) => {
      const canvas = canvasRef.current;
      const box = containerRef.current;
      if (canvas && box) {
        const p = propsRef.current;
        const palette = getPlotPalette(p.theme);
        const w = Math.max(300, box.clientWidth);
        const h = 240;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          ctx.fillStyle = palette.background;
          ctx.fillRect(0, 0, w, h);

          const groundY = h - 32;
          const txX = 48;
          const rxX = w - 58;
          const antY = groundY - 76;

          // Atmospheric absorption haze layer
          if (p.atmosphericLossDb > 0) {
            const hazeAlpha = Math.min(0.45, (p.atmosphericLossDb / 15) * 0.42);
            const grad = ctx.createLinearGradient(0, 14, 0, groundY);
            grad.addColorStop(0, `rgba(148, 163, 184, ${hazeAlpha})`);
            grad.addColorStop(1, `rgba(148, 163, 184, ${hazeAlpha * 0.35})`);
            ctx.fillStyle = grad;
            ctx.fillRect(10, 14, w - 20, groundY - 14);
          }

          // Terrain hill profile (scaled by terrainLossDb)
          const hillPeak = (Math.min(30, p.terrainLossDb) / 30) * 86;
          ctx.fillStyle = p.theme === 'dark' ? '#334155' : '#cbd5e1';
          ctx.beginPath();
          ctx.moveTo(10, groundY);
          ctx.lineTo(w * 0.25, groundY);
          ctx.quadraticCurveTo(w * 0.38, groundY - hillPeak, w * 0.50, groundY);
          ctx.lineTo(w - 10, groundY);
          ctx.closePath();
          ctx.fill();

          // Ground line
          ctx.strokeStyle = palette.axis;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(10, groundY);
          ctx.lineTo(w - 10, groundY);
          ctx.stroke();

          // Vegetation / foliage clusters (scaled by vegetationLossDb)
          if (p.vegetationLossDb > 0) {
            const treeH = 18 + Math.min(25, p.vegetationLossDb) * 2.7;
            const treePositions = [w * 0.24, w * 0.30, w * 0.72];
            treePositions.forEach((txPos, idx) => {
              const r = 13 + (idx === 1 ? 5 : 0) + (p.vegetationLossDb / 25) * 8;
              ctx.fillStyle = p.theme === 'dark' ? '#166534' : '#22c55e';
              ctx.globalAlpha = 0.35 + Math.min(0.55, (p.vegetationLossDb / 25) * 0.55);
              ctx.beginPath();
              ctx.arc(txPos, groundY - treeH * 0.65, r, 0, Math.PI * 2);
              ctx.fill();
              ctx.globalAlpha = 1;
              ctx.strokeStyle = p.theme === 'dark' ? '#4d7c0f' : '#15803d';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(txPos, groundY);
              ctx.lineTo(txPos, groundY - treeH * 0.4);
              ctx.stroke();
            });
          }

          // Building obstruction block (scaled by buildingLossDb)
          if (p.buildingLossDb > 0) {
            const bldgW = 34 + (Math.min(35, p.buildingLossDb) / 35) * 22;
            const bldgH = 22 + (Math.min(35, p.buildingLossDb) / 35) * 82;
            const bx = w * 0.58 - bldgW / 2;
            const by = groundY - bldgH;
            ctx.fillStyle = p.theme === 'dark' ? '#475569' : '#64748b';
            ctx.globalAlpha = 0.45 + Math.min(0.5, (p.buildingLossDb / 35) * 0.5);
            ctx.fillRect(bx, by, bldgW, bldgH);
            ctx.globalAlpha = 1;
            ctx.strokeStyle = palette.text;
            ctx.lineWidth = 1.2;
            ctx.strokeRect(bx, by, bldgW, bldgH);

            ctx.fillStyle = palette.text;
            ctx.font = '600 9px "IBM Plex Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(`-${p.buildingLossDb.toFixed(1)}dB`, w * 0.58, Math.max(24, by - 5));
          }

          // Animated falling rain streaks (count/opacity scaled by rainLossDb)
          if (p.rainLossDb > 0) {
            const dropCount = Math.round(8 + (Math.min(25, p.rainLossDb) / 25) * 65);
            const tSec = timeMs / 1000;
            ctx.strokeStyle = p.theme === 'dark' ? '#38bdf8' : '#0284c7';
            ctx.globalAlpha = 0.25 + Math.min(0.6, (p.rainLossDb / 25) * 0.55);
            ctx.lineWidth = 1.2;
            for (let i = 0; i < dropCount; i++) {
              const rx = 70 + ((i * 73) % Math.max(100, w - 140));
              const ry = ((i * 41 + tSec * 190) % (groundY - 22)) + 16;
              ctx.beginPath();
              ctx.moveTo(rx, ry);
              ctx.lineTo(rx - 4, ry + 11);
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
          }

          // Signal beam traveling from TX to RX, visibly weakening across obstacles
          const segments = 24;
          const beamTravel = ((timeMs / 1000) * 1.4) % 1;
          for (let s = 0; s < segments; s++) {
            const f0 = s / segments;
            const f1 = (s + 1) / segments;
            const x0 = txX + f0 * (rxX - txX);
            const x1 = txX + f1 * (rxX - txX);
            // Attenuate stroke width and opacity along the path proportionally to environmentalLossDb
            const attenFrac = Math.min(0.92, p.environmentalLossDb / 55);
            const localStrength = Math.max(0.1, 1 - f1 * attenFrac);
            ctx.strokeStyle = palette.modulated;
            ctx.globalAlpha = 0.2 + 0.78 * localStrength;
            ctx.lineWidth = 1.2 + 3.2 * localStrength;
            ctx.beginPath();
            ctx.moveTo(x0, antY);
            ctx.lineTo(x1, antY);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;

          // Moving RF wave pulse dot
          const pulseX = txX + beamTravel * (rxX - txX);
          const pulseStrength = Math.max(0.15, 1 - beamTravel * Math.min(0.88, p.environmentalLossDb / 55));
          ctx.fillStyle = palette.carrier;
          ctx.globalAlpha = pulseStrength;
          ctx.beginPath();
          ctx.arc(pulseX, antY, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;

          // TX & RX masts
          const drawMast = (x: number, label: string, color: string) => {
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
            ctx.fillText(label, x, antY - 10);
          };
          drawMast(txX, 'TX', palette.message);
          drawMast(rxX, 'RX', palette.recovered);

          // Top summary strip inside canvas
          ctx.fillStyle = palette.text;
          ctx.font = '600 11px "IBM Plex Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(
            `Total Env Loss: -${p.environmentalLossDb.toFixed(1)} dB`,
            14,
            20,
          );
          ctx.textAlign = 'right';
          ctx.fillText(
            `Clear Pr: ${p.rxPowerWithoutEnvDbm.toFixed(1)} dBm → Attenuated Pr: ${p.rxPowerWithEnvDbm.toFixed(1)} dBm`,
            w - 14,
            20,
          );

          // Labels along bottom
          ctx.fillStyle = palette.mutedText;
          ctx.font = '500 10px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`Atm -${p.atmosphericLossDb.toFixed(1)}`, w * 0.16, groundY + 18);
          ctx.fillText(`Veg -${p.vegetationLossDb.toFixed(1)}`, w * 0.31, groundY + 18);
          ctx.fillText(`Terrain -${p.terrainLossDb.toFixed(1)}`, w * 0.45, groundY + 18);
          ctx.fillText(`Bldg -${p.buildingLossDb.toFixed(1)}`, w * 0.62, groundY + 18);
          ctx.fillText(`Rain -${p.rainLossDb.toFixed(1)}`, w * 0.80, groundY + 18);

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      ref={containerRef}
      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-[var(--border-hairline)]">
        <h3 className="text-xs font-semibold text-[var(--text-primary)]">
          Environmental Propagation &amp; Obstruction Simulator
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)]">
          Beam dims proportionally to cumulative environmental loss
        </span>
      </div>
      <canvas ref={canvasRef} className="w-full h-[240px] block" />
    </div>
  );
}

import { useEffect, useRef } from 'react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';

export interface FsplPropagationCanvasProps {
  distanceKm: number;
  carrierFreqMhz: number;
  wavelengthM: number;
  txGainDbi: number;
  rxGainDbi: number;
  fsplDb: number;
  rxPowerDbm: number;
  noisePlusIntDbm: number;
}

export function FsplPropagationCanvas({
  distanceKm,
  carrierFreqMhz,
  wavelengthM,
  txGainDbi,
  rxGainDbi,
  fsplDb,
  rxPowerDbm,
  noisePlusIntDbm,
}: FsplPropagationCanvasProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const propsRef = useRef({
    distanceKm,
    carrierFreqMhz,
    wavelengthM,
    txGainDbi,
    rxGainDbi,
    fsplDb,
    rxPowerDbm,
    noisePlusIntDbm,
    theme,
  });
  propsRef.current = {
    distanceKm,
    carrierFreqMhz,
    wavelengthM,
    txGainDbi,
    rxGainDbi,
    fsplDb,
    rxPowerDbm,
    noisePlusIntDbm,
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
        const h = 235;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
          canvas.width = w * dpr;
          canvas.height = h * dpr;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);

          // Background
          ctx.fillStyle = palette.background;
          ctx.fillRect(0, 0, w, h);

          // Subtle grid
          ctx.strokeStyle = palette.grid;
          ctx.lineWidth = 1;
          for (let gx = 40; gx < w; gx += 40) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, h);
            ctx.stroke();
          }

          // Ground line
          const groundY = h - 34;
          ctx.strokeStyle = palette.axis;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(12, groundY);
          ctx.lineTo(w - 12, groundY);
          ctx.stroke();

          // TX fixed on left, RX moves horizontally with distanceKm (log-compressed)
          const txX = 56;
          const distNorm = Math.min(1, Math.max(0.08, Math.log10(p.distanceKm + 1) / Math.log10(101)));
          const maxRxX = w - 120;
          const minRxX = txX + 100;
          const rxX = minRxX + distNorm * (maxRxX - minRxX);
          const antY = groundY - 68;

          // Draw expanding wavefronts from TX toward RX
          // Wave spacing decreases visually with higher frequency
          const freqNorm = Math.min(1, Math.max(0, Math.log10(p.carrierFreqMhz / 30) / Math.log10(3000 / 30)));
          const ringSpacing = 36 - freqNorm * 22; // 36px at 30MHz -> 14px at 3GHz
          const beamHalfAngle = Math.max(0.18, 0.72 - (p.txGainDbi / 30) * 0.5);
          const maxRadius = Math.max(130, rxX - txX + 32);
          const phaseOffset = ((timeMs / 1000) * 44) % ringSpacing;

          ctx.save();
          ctx.beginPath();
          ctx.rect(12, 8, w - 104, groundY - 8);
          ctx.clip();

          // Antenna beam cone shading
          const coneGrad = ctx.createRadialGradient(txX, antY, 6, txX, antY, maxRadius);
          coneGrad.addColorStop(0, `${palette.modulated}28`);
          coneGrad.addColorStop(1, `${palette.modulated}03`);
          ctx.fillStyle = coneGrad;
          ctx.beginPath();
          ctx.moveTo(txX, antY);
          ctx.arc(txX, antY, maxRadius, -beamHalfAngle, beamHalfAngle);
          ctx.closePath();
          ctx.fill();

          for (let r = phaseOffset; r < maxRadius; r += ringSpacing) {
            if (r < 8) continue;
            const alpha = Math.max(0.08, 1 - r / (maxRadius * 1.05));
            ctx.strokeStyle = palette.modulated;
            ctx.globalAlpha = alpha * 0.85;
            ctx.lineWidth = Math.max(1, 2.2 - (r / maxRadius) * 1.4);
            ctx.beginPath();
            ctx.arc(txX, antY, r, -beamHalfAngle, beamHalfAngle);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
          ctx.restore();

          // Distance arrow
          ctx.strokeStyle = palette.mutedText;
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(txX, groundY + 14);
          ctx.lineTo(rxX, groundY + 14);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = palette.text;
          ctx.font = '600 11px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(
            `R = ${p.distanceKm.toFixed(1)} km · λ = ${p.wavelengthM >= 1 ? p.wavelengthM.toFixed(2) + ' m' : (p.wavelengthM * 100).toFixed(1) + ' cm'}`,
            (txX + rxX) / 2,
            groundY + 26,
          );

          // Draw TX Tower
          const drawTower = (x: number, label: string, sub: string, color: string) => {
            ctx.strokeStyle = color;
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(x - 10, groundY);
            ctx.lineTo(x, antY);
            ctx.lineTo(x + 10, groundY);
            ctx.moveTo(x - 6, groundY - 22);
            ctx.lineTo(x + 6, groundY - 22);
            ctx.moveTo(x - 4, groundY - 44);
            ctx.lineTo(x + 4, groundY - 44);
            ctx.stroke();

            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, antY, 4.5, 0, Math.PI * 2);
            ctx.fill();

            ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(label, x, antY - 20);
            ctx.fillStyle = palette.mutedText;
            ctx.font = '500 10px "IBM Plex Mono", monospace';
            ctx.fillText(sub, x, antY - 8);
          };

          drawTower(txX, 'TX', `+${p.txGainDbi.toFixed(1)} dBi`, palette.message);
          drawTower(rxX, 'RX', `+${p.rxGainDbi.toFixed(1)} dBi`, palette.recovered);

          // Live RSSI Meter on far right
          const meterX = w - 78;
          const meterY = 26;
          const meterW = 24;
          const meterH = groundY - meterY - 12;
          ctx.fillStyle = palette.grid;
          ctx.fillRect(meterX, meterY, meterW, meterH);
          ctx.strokeStyle = palette.axis;
          ctx.lineWidth = 1;
          ctx.strokeRect(meterX, meterY, meterW, meterH);

          // Normalize Prx between -130 dBm and 0 dBm
          const normPrx = Math.min(1, Math.max(0, (p.rxPowerDbm - -130) / 130));
          const fillH = normPrx * meterH;
          const isAboveFloor = p.rxPowerDbm > p.noisePlusIntDbm;
          ctx.fillStyle = isAboveFloor ? palette.modulated : palette.noise;
          ctx.fillRect(meterX + 2, meterY + meterH - fillH, meterW - 4, fillH);

          // Noise floor tick on meter
          const normNoise = Math.min(1, Math.max(0, (p.noisePlusIntDbm - -130) / 130));
          const noiseY = meterY + meterH - normNoise * meterH;
          ctx.strokeStyle = palette.text;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(meterX - 4, noiseY);
          ctx.lineTo(meterX + meterW + 4, noiseY);
          ctx.stroke();

          ctx.fillStyle = palette.text;
          ctx.font = '600 10px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText('RSSI', meterX + meterW / 2, meterY - 8);
          ctx.fillText(`${p.rxPowerDbm.toFixed(1)}`, meterX + meterW / 2, groundY + 14);
          ctx.fillStyle = palette.mutedText;
          ctx.font = '400 9px "IBM Plex Mono", monospace';
          ctx.fillText('dBm', meterX + meterW / 2, groundY + 25);

          // Top status badge
          ctx.fillStyle = palette.text;
          ctx.font = '600 11px "IBM Plex Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(
            `FSPL = ${p.fsplDb.toFixed(2)} dB  (fc = ${p.carrierFreqMhz.toFixed(0)} MHz)`,
            14,
            20,
          );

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
          Animated Free-Space Radio Wave Propagation &amp; RSSI
        </h3>
        <span className="text-[11px] font-mono text-[var(--text-muted)]">
          Spherical spreading ∝ 1/R²
        </span>
      </div>
      <canvas ref={canvasRef} className="w-full h-[235px] block" />
    </div>
  );
}

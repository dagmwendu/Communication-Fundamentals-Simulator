import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { getPlotPalette } from '../../../constants/palette';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import {
  evaluateEulerCommsApplication,
  type EulerCommsAppId,
} from '../../../engine/eulerLab';
import { IQPlot, TimePlot } from '../../plots';

const APPS: Array<{ id: EulerCommsAppId; title: string; subtitle: string }> = [
  { id: 'carrier', title: 'A. Unmodulated Carrier', subtitle: 'Re{Ac e^(j2πfct)}' },
  { id: 'am', title: 'B. Conventional AM', subtitle: 'u(t)=Ac[1+μ m(t)]' },
  { id: 'dsb-sc', title: 'C. DSB-SC', subtitle: '180° zero-cross flip' },
  { id: 'fm', title: 'D. FM', subtitle: 'Const |z|, var ω_i(t)' },
  { id: 'pm', title: 'E. PM', subtitle: 'Const |z|, θ=kp·m(t)' },
  { id: 'iq-hilbert', title: 'F. I/Q & Hilbert', subtitle: 'x̃(t)=I(t)+jQ(t)' },
  { id: 'freq-translation', title: 'G. Freq Translation', subtitle: '½(e^+jωct + e^-jωct)' },
];

export function EulerCommsLab() {
  const theme = useSimulatorStore((s) => s.theme);
  const palette = getPlotPalette(theme);

  const [appId, setAppId] = useState<EulerCommsAppId>('am');
  const [modIndex, setModIndex] = useState(0.7);
  const [messageHz, setMessageHz] = useState(1.5);
  const [carrierHz, setCarrierHz] = useState(18);
  const [amplitudeAc, setAmplitudeAc] = useState(1.0);
  const [playing, setPlaying] = useState(true);
  const [cursorIdx, setCursorIdx] = useState(80);

  const phasorCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const res = useMemo(
    () =>
      evaluateEulerCommsApplication({
        appId,
        carrierHz,
        messageHz,
        modIndex,
        amplitudeAc,
      }),
    [appId, carrierHz, messageHz, modIndex, amplitudeAc],
  );

  const N = res.timeSec.length;
  const idx = Math.max(0, Math.min(N - 1, cursorIdx));

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const tick = (now: number) => {
      acc += now - last;
      last = now;
      const steps = Math.floor(acc / 25);
      if (steps > 0) {
        acc -= steps * 25;
        setCursorIdx((i) => (i + steps) % N);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, N]);

  // Animated phasor canvas showing rotating RF carrier phasor (or counter-rotating +/- fc pair for freq-translation)
  useEffect(() => {
    const canvas = phasorCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = canvas.clientWidth || 300;
    const cssH = canvas.clientHeight || 225;
    if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, cssW, cssH);

    const cx = cssW / 2;
    const cy = cssH / 2;
    const scale = Math.min(cssW, cssH) * 0.34;
    const t = res.timeSec[idx];

    ctx.strokeStyle = palette.axis;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(12, cy);
    ctx.lineTo(cssW - 12, cy);
    ctx.moveTo(cx, 12);
    ctx.lineTo(cx, cssH - 12);
    ctx.stroke();

    ctx.strokeStyle = palette.grid;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, scale * amplitudeAc, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (appId === 'freq-translation') {
      // Counter-rotating +fc and -fc phasors weighted by message amplitude 0.5*x(t)
      const xVal = res.envI[idx];
      const ang = 2 * Math.PI * carrierHz * t * 0.15; // scaled phase rate for legible vector tracking
      const px1 = 0.5 * xVal * Math.cos(ang);
      const py1 = 0.5 * xVal * Math.sin(ang);
      const px2 = 0.5 * xVal * Math.cos(-ang);
      const py2 = 0.5 * xVal * Math.sin(-ang);

      // +fc vector
      ctx.strokeStyle = palette.modulated;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + px1 * scale, cy - py1 * scale);
      ctx.stroke();

      // -fc vector
      ctx.strokeStyle = palette.recovered;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + px2 * scale, cy - py2 * scale);
      ctx.stroke();

      // Real sum on horizontal axis
      ctx.strokeStyle = palette.carrier;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (px1 + px2) * scale, cy);
      ctx.stroke();
    } else {
      // Baseband rotating complex envelope point (I, Q) + full analytic RF phasor
      const iV = res.envI[idx];
      const qV = res.envQ[idx];
      const c = Math.cos(2 * Math.PI * carrierHz * t * 0.25);
      const s = Math.sin(2 * Math.PI * carrierHz * t * 0.25);
      const rfRe = iV * c - qV * s;
      const rfIm = iV * s + qV * c;

      // Envelope circle at current |x̃(t)|
      ctx.strokeStyle = palette.message;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, res.envMag[idx] * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Rotating RF analytic vector
      ctx.strokeStyle = palette.carrier;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + rfRe * scale, cy - rfIm * scale);
      ctx.stroke();

      // Baseband complex envelope vector x̃(t)
      ctx.strokeStyle = palette.modulated;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + iV * scale, cy - qV * scale);
      ctx.stroke();
    }

    ctx.fillStyle = palette.mutedText;
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.fillText(appId === 'freq-translation' ? '±fc phasors → Real sum' : 'Green: x̃(t) · Gold: x+(t)', 10, 14);
    ctx.restore();
  }, [palette, res, idx, appId, carrierHz, amplitudeAc]);

  const negEnvelope = useMemo(() => {
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) out[i] = -res.envMag[i];
    return out;
  }, [res.envMag, N]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
        {APPS.map((a) => (
          <button
            key={a.id}
            type="button"
            onClick={() => setAppId(a.id)}
            className={`p-2 text-left rounded-md border transition-colors ${
              appId === a.id
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface-muted)] text-[var(--text-primary)] border-[var(--border-hairline)]'
            }`}
          >
            <div className="text-[11px] font-semibold leading-tight">{a.title}</div>
            <div className={`text-[10px] font-mono mt-0.5 truncate ${appId === a.id ? 'text-white/80' : 'text-[var(--text-muted)]'}`}>
              {a.subtitle}
            </div>
          </button>
        ))}
      </div>

      {/* Insight banner + Playback/Controls */}
      <div className="rounded-md bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] p-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-1 text-xs">
          <div className="font-semibold text-[var(--text-primary)]">{res.summary}</div>
          <p className="text-[var(--text-secondary)]">{res.keyInsight}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0 text-xs">
          <button
            type="button"
            onClick={() => setPlaying((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 font-medium rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            <span>{playing ? 'Pause' : 'Play'}</span>
          </button>
          <label className="flex items-center gap-2">
            <span className="text-[var(--text-secondary)]">
              {appId === 'am' ? 'Depth μ' : appId === 'iq-hilbert' ? 'Q balance' : 'Index'}
            </span>
            <input
              type="range"
              min={appId === 'iq-hilbert' ? -1.0 : 0.2}
              max={appId === 'am' ? 1.4 : 1.2}
              step={0.1}
              value={modIndex}
              onChange={(e) => setModIndex(Number(e.target.value))}
              className="w-24 accent-[var(--accent-primary)]"
            />
            <span className="font-mono tabular-nums w-9">{modIndex.toFixed(1)}</span>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-[var(--text-secondary)]">fm</span>
            <input
              type="range"
              min={0.5}
              max={3.0}
              step={0.5}
              value={messageHz}
              onChange={(e) => setMessageHz(Number(e.target.value))}
              className="w-20 accent-[var(--accent-primary)]"
            />
            <span className="font-mono tabular-nums w-11">{messageHz.toFixed(1)}Hz</span>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-[var(--text-secondary)]">fc</span>
            <input
              type="range"
              min={10}
              max={28}
              step={2}
              value={carrierHz}
              onChange={(e) => setCarrierHz(Number(e.target.value))}
              className="w-20 accent-[var(--accent-primary)]"
            />
            <span className="font-mono tabular-nums w-10">{carrierHz}Hz</span>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-[var(--text-secondary)]">Ac</span>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.1}
              value={amplitudeAc}
              onChange={(e) => setAmplitudeAc(Number(e.target.value))}
              className="w-16 accent-[var(--accent-primary)]"
            />
            <span className="font-mono tabular-nums w-8">{amplitudeAc.toFixed(1)}</span>
          </label>
        </div>
      </div>

      {/* Plots: Live Phasor + IQ Trajectory + RF Signal + Phase/InstFreq */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface-muted)] p-2">
          <div className="text-xs font-semibold text-[var(--text-primary)] px-1 pb-1">
            Rotating Complex Phasor & Baseband x̃(t)
          </div>
          <canvas
            ref={phasorCanvasRef}
            className="w-full h-[225px] rounded border border-[var(--border-hairline)] block"
          />
        </div>
        <div className="lg:col-span-4">
          <IQPlot
            title="Baseband Complex Envelope x̃(t) = I(t)+jQ(t)"
            inPhase={res.envI}
            quadrature={res.envQ}
            maxRangeV={Math.max(1.5, amplitudeAc * (1 + Math.abs(modIndex)) * 1.1)}
            height={235}
          />
        </div>
        <div className="lg:col-span-4">
          <TimePlot
            title={
              appId === 'fm' || appId === 'pm'
                ? 'RF Signal s(t) & Constant Envelope |x̃(t)|'
                : 'RF Signal s(t), Signed I(t) & Rectified |x̃(t)|'
            }
            timeAxisSec={res.timeSec}
            traces={[
              { label: 'RF s(t)', role: 'carrier', samples: res.rfSignal },
              { label: '|x̃(t)|', role: 'recovered', samples: res.envMag },
              { label: 'Signed I(t)', role: 'message', samples: res.envI, dashed: true },
            ]}
            envelopeUpper={res.envMag}
            envelopeLower={negEnvelope}
            height={235}
          />
        </div>
      </div>

      {/* Angle / Frequency plot comparing FM, PM, and phase reversals */}
      <TimePlot
        title={
          appId === 'fm' || appId === 'pm'
            ? 'Instantaneous Frequency f_i(t) (Hz)'
            : 'Complex Envelope Phase ∠x̃(t) (rad) — Note 180° (π) Jumps on Sign Reversals'
        }
        timeAxisSec={res.timeSec}
        traces={
          appId === 'fm' || appId === 'pm'
            ? [
                { label: 'f_i(t)', role: 'modulated', samples: res.instFreqHz },
              ]
            : [
                { label: '∠x̃(t) (rad)', role: 'modulated', samples: res.envPhaseRad },
                { label: 'Message m(t)', role: 'theory', samples: res.messageT, dashed: true },
              ]
        }
        yLabelOverride={appId === 'fm' || appId === 'pm' ? 'Frequency (Hz)' : 'Phase (rad) / m(t)'}
        yUnitLabel={appId === 'fm' || appId === 'pm' ? 'Hz' : 'rad'}
        height={200}
      />
    </div>
  );
}

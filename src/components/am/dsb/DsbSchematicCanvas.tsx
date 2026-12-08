import { useRef, useState } from 'react';
import { Maximize2, Tag, ZoomIn, ZoomOut } from 'lucide-react';
import type { DsbLabParams, DsbLabResult } from '../../../engine/dsbScLab';

export type SchematicDiagramKind =
  | 'tx-product'
  | 'tx-balanced'
  | 'tx-ring'
  | 'rx-coherent'
  | 'rx-squaring'
  | 'rx-costas';

export interface DsbSchematicCanvasProps {
  kind: SchematicDiagramKind;
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  params: DsbLabParams;
  lab: DsbLabResult;
  viewModeLabel?: string;
}

interface BoxProps {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  subtitle?: string;
  selected: boolean;
  warning?: boolean;
  onSelect: (id: string) => void;
}

function SvgBlock({
  id,
  x,
  y,
  w,
  h,
  title,
  subtitle,
  selected,
  warning,
  onSelect,
}: BoxProps) {
  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onSelect(id);
      }}
      style={{ cursor: 'pointer' }}
      data-testid={`schematic-node-${id}`}
    >
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={7}
        className={
          selected
            ? 'fill-[var(--accent-primary)]/15 stroke-[var(--accent-primary)]'
            : warning
            ? 'fill-amber-500/10 stroke-amber-500'
            : 'fill-[var(--bg-surface)] stroke-[var(--border-strong)] hover:stroke-[var(--accent-primary)]'
        }
        strokeWidth={selected ? 2.4 : 1.5}
      />
      <text
        x={x + w / 2}
        y={y + (subtitle ? h * 0.43 : h * 0.54)}
        textAnchor="middle"
        className="fill-[var(--text-primary)] font-semibold"
        fontSize={12.5}
      >
        {title}
      </text>
      {subtitle && (
        <text
          x={x + w / 2}
          y={y + h * 0.72}
          textAnchor="middle"
          className="fill-[var(--text-secondary)] font-mono"
          fontSize={10.5}
        >
          {subtitle}
        </text>
      )}
    </g>
  );
}

function SvgCircleNode({
  id,
  cx,
  cy,
  r,
  symbol,
  label,
  labelPos = 'bottom',
  selected,
  warning,
  onSelect,
}: {
  id: string;
  cx: number;
  cy: number;
  r: number;
  symbol: string;
  label?: string;
  labelPos?: 'top' | 'bottom';
  selected: boolean;
  warning?: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onSelect(id);
      }}
      style={{ cursor: 'pointer' }}
      data-testid={`schematic-node-${id}`}
    >
      <circle
        cx={cx}
        cy={cy}
        r={r}
        className={
          selected
            ? 'fill-[var(--accent-primary)]/20 stroke-[var(--accent-primary)]'
            : warning
            ? 'fill-amber-500/15 stroke-amber-500'
            : 'fill-[var(--bg-surface)] stroke-[var(--border-strong)] hover:stroke-[var(--accent-primary)]'
        }
        strokeWidth={selected ? 2.4 : 1.6}
      />
      <text
        x={cx}
        y={cy + 5}
        textAnchor="middle"
        className="fill-[var(--text-primary)] font-bold"
        fontSize={16}
      >
        {symbol}
      </text>
      {label && (
        <text
          x={cx}
          y={labelPos === 'top' ? cy - r - 8 : cy + r + 14}
          textAnchor="middle"
          className="fill-[var(--text-secondary)] font-mono"
          fontSize={10.5}
        >
          {label}
        </text>
      )}
    </g>
  );
}

function DiodeSymbol({
  x1,
  y1,
  x2,
  y2,
  label,
  showLabel,
  tPos = 0.5,
  labelDx = 0,
  labelDy = -11,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  showLabel: boolean;
  tPos?: number;
  labelDx?: number;
  labelDy?: number;
}) {
  const mx = x1 + (x2 - x1) * tPos;
  const my = y1 + (y2 - y1) * tPos;
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  return (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth={1.6} />
      <g transform={`translate(${mx}, ${my}) rotate(${angle})`}>
        <polygon points="-7,-6 -7,6 6,0" className="fill-[var(--accent-primary)] stroke-[var(--text-primary)]" strokeWidth={1} />
        <line x1={7} y1={-6} x2={7} y2={6} stroke="currentColor" strokeWidth={1.8} />
      </g>
      {showLabel && (
        <text
          x={mx + labelDx}
          y={my + labelDy}
          textAnchor="middle"
          className="fill-[var(--text-secondary)] font-mono"
          fontSize={10}
        >
          {label}
        </text>
      )}
    </g>
  );
}

export function DsbSchematicCanvas({
  kind,
  selectedNodeId,
  onSelectNode,
  params,
  lab,
  viewModeLabel = 'Circuit / Topology Schematic',
}: DsbSchematicCanvasProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showLabels, setShowLabels] = useState(true);
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
  });

  const resetFit = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current = {
      active: true,
      sx: e.clientX,
      sy: e.clientY,
      px: pan.x,
      py: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = Math.max(-220, Math.min(220, dragRef.current.px + (e.clientX - dragRef.current.sx) / zoom));
    const dy = Math.max(-140, Math.min(140, dragRef.current.py + (e.clientY - dragRef.current.sy) / zoom));
    setPan({ x: dx, y: dy });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const txSupp = `${lab.metrics.carrierSuppressionDbc.toFixed(1)} dBc`;
  const txWarn = lab.metrics.carrierSuppressionDbc < 35;

  return (
    <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] overflow-hidden">
      {/* Diagram Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)]">
        <div className="text-xs font-medium text-[var(--text-primary)]">
          {viewModeLabel}
          <span className="ml-2 text-[11px] font-normal text-[var(--text-muted)]">
            Click any block or node to inspect signals · Drag to pan
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
              showLabels
                ? 'bg-[var(--accent-primary)]/10 border-[var(--accent-primary)]/40 text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
            title="Toggle component and wire labels"
          >
            <Tag className="h-3 w-3" aria-hidden="true" />
            <span>Labels</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
            className="p-1 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Zoom out diagram"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="text-[11px] font-mono tabular-nums px-1 text-[var(--text-muted)]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.65, +(z + 0.15).toFixed(2)))}
            className="p-1 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Zoom in diagram"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={resetFit}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* SVG Canvas */}
      <div className="w-full overflow-hidden select-none text-[var(--text-secondary)]">
        <svg
          viewBox="0 0 820 310"
          className="w-full h-[255px] sm:h-[295px] cursor-grab active:cursor-grabbing"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
        >
          <defs>
            <marker
              id="dsb-arrow"
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <path d="M0,0 L7,3.5 L0,7 z" className="fill-[var(--text-secondary)]" />
            </marker>
            <marker
              id="dsb-arrow-accent"
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <path d="M0,0 L7,3.5 L0,7 z" className="fill-[var(--accent-primary)]" />
            </marker>
          </defs>

          <g transform={`translate(${410 + pan.x}, ${155 + pan.y}) scale(${zoom}) translate(-410, -155)`}>
            {/* ======================== 1. PRODUCT MODULATOR ======================== */}
            {kind === 'tx-product' && (
              <g>
                <SvgBlock
                  id="prod-msg"
                  x={45}
                  y={52}
                  w={175}
                  h={58}
                  title="Message Input m(t)"
                  subtitle={`${params.messageAmpV.toFixed(2)} V @ ${params.messageFreqHz} Hz`}
                  selected={selectedNodeId === 'prod-msg'}
                  onSelect={onSelectNode}
                />
                <SvgBlock
                  id="prod-car"
                  x={45}
                  y={198}
                  w={175}
                  h={58}
                  title="Carrier Oscillator c(t)"
                  subtitle={`${params.carrierAmpV.toFixed(2)} cos(2π·${params.carrierHz}t)`}
                  selected={selectedNodeId === 'prod-car'}
                  onSelect={onSelectNode}
                />

                {/* Wires into Analog Multiplier */}
                <path
                  d="M 220 81 L 345 81 L 345 140 L 404 140"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  markerEnd="url(#dsb-arrow)"
                />
                <path
                  d="M 220 227 L 345 227 L 345 170 L 404 170"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  markerEnd="url(#dsb-arrow)"
                />
                <line
                  x1={476}
                  y1={155}
                  x2={572}
                  y2={155}
                  stroke="currentColor"
                  strokeWidth={2}
                  markerEnd="url(#dsb-arrow-accent)"
                />

                <SvgCircleNode
                  id="prod-mult"
                  cx={440}
                  cy={155}
                  r={34}
                  symbol="×"
                  label={showLabels ? `Analog Multiplier (km=${params.modSensitivityKm.toFixed(1)})` : undefined}
                  selected={selectedNodeId === 'prod-mult'}
                  warning={txWarn}
                  onSelect={onSelectNode}
                />

                <SvgBlock
                  id="prod-mult"
                  x={580}
                  y={122}
                  w={190}
                  h={66}
                  title="DSB-SC Output s(t)"
                  subtitle={`Supp: ${txSupp} · Ac·km·m·cos`}
                  selected={selectedNodeId === 'prod-mult'}
                  warning={txWarn}
                  onSelect={onSelectNode}
                />

                {showLabels && (
                  <>
                    <text x={282} y={71} textAnchor="middle" fontSize={10.5} className="fill-[var(--text-muted)] font-mono">
                      m(t)
                    </text>
                    <text x={282} y={244} textAnchor="middle" fontSize={10.5} className="fill-[var(--text-muted)] font-mono">
                      Ac cos(2πfct)
                    </text>
                    <text x={526} y={145} textAnchor="middle" fontSize={10.5} className="fill-[var(--accent-primary)] font-mono font-medium">
                      s_DSB(t)
                    </text>
                  </>
                )}
              </g>
            )}

            {/* ======================== 2. BALANCED AM MODULATOR (SLIDE 48: 2 PARALLEL BRANCHES) ======================== */}
            {kind === 'tx-balanced' && (
              <g>
                {/* Left Input: Message m(t) + Carrier Oscillator c(t) */}
                <SvgBlock
                  id="bal-msg"
                  x={26}
                  y={42}
                  w={125}
                  h={52}
                  title="Message m(t)"
                  subtitle={`${params.messageAmpV.toFixed(2)}V @ ${params.messageFreqHz}Hz`}
                  selected={selectedNodeId === 'bal-msg'}
                  onSelect={onSelectNode}
                />
                <SvgBlock
                  id="bal-car"
                  x={26}
                  y={140}
                  w={125}
                  h={52}
                  title="Shared Carrier"
                  subtitle={`fc = ${params.carrierHz} Hz`}
                  selected={selectedNodeId === 'bal-car'}
                  onSelect={onSelectNode}
                />

                {/* Splitter node from m(t) to upper +m and lower -1 inverter */}
                <circle cx={196} cy={68} r={4} className="fill-[var(--accent-primary)]" />
                <line x1={151} y1={68} x2={346} y2={68} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <path
                  d="M 196 68 L 196 244 L 222 244"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  markerEnd="url(#dsb-arrow)"
                />

                <SvgCircleNode
                  id="bal-inv"
                  cx={246}
                  cy={244}
                  r={20}
                  symbol="−1"
                  label={showLabels ? 'Inverter (−m)' : undefined}
                  selected={selectedNodeId === 'bal-inv'}
                  onSelect={onSelectNode}
                />
                <line x1={266} y1={244} x2={346} y2={244} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                {/* Shared Carrier split vertically to BOTH AM branches */}
                <circle cx={312} cy={166} r={4} className="fill-[var(--accent-primary)]" />
                <line x1={151} y1={166} x2={312} y2={166} stroke="currentColor" strokeWidth={1.6} strokeDasharray="4 3" />
                <path d="M 312 166 L 312 94 L 346 94" fill="none" stroke="currentColor" strokeWidth={1.6} strokeDasharray="4 3" markerEnd="url(#dsb-arrow)" />
                <path d="M 312 166 L 312 224 L 346 224" fill="none" stroke="currentColor" strokeWidth={1.6} strokeDasharray="4 3" markerEnd="url(#dsb-arrow)" />

                {/* TWO PARALLEL AM BRANCHES (UPPER +m, LOWER -m) */}
                <SvgBlock
                  id="bal-up"
                  x={354}
                  y={42}
                  w={175}
                  h={64}
                  title="AM Modulator (+m)"
                  subtitle={`g+=${params.upperBranchGain.toFixed(2)} · s+(t)`}
                  selected={selectedNodeId === 'bal-up'}
                  onSelect={onSelectNode}
                />
                <SvgBlock
                  id="bal-lo"
                  x={354}
                  y={204}
                  w={175}
                  h={64}
                  title="AM Modulator (−m)"
                  subtitle={`g−=${params.lowerBranchGain.toFixed(2)} · s−(t)`}
                  selected={selectedNodeId === 'bal-lo'}
                  onSelect={onSelectNode}
                />

                {/* Converge into Subtractor (+ / -) */}
                <path d="M 529 74 L 615 74 L 615 132" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <path d="M 529 236 L 615 236 L 615 190" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                <SvgCircleNode
                  id="bal-sub"
                  cx={615}
                  cy={161}
                  r={24}
                  symbol="Σ"
                  label={showLabels ? 's+ − s−' : undefined}
                  selected={selectedNodeId === 'bal-sub'}
                  warning={txWarn}
                  onSelect={onSelectNode}
                />
                <line x1={639} y1={161} x2={682} y2={161} stroke="currentColor" strokeWidth={2} markerEnd="url(#dsb-arrow-accent)" />

                <SvgBlock
                  id="bal-sub"
                  x={688}
                  y={128}
                  w={112}
                  h={66}
                  title="DSB-SC Out"
                  subtitle={`Supp: ${txSupp}`}
                  selected={selectedNodeId === 'bal-sub'}
                  warning={txWarn}
                  onSelect={onSelectNode}
                />

                {showLabels && (
                  <>
                    <text x={274} y={59} textAnchor="middle" fontSize={10.5} className="fill-[var(--text-muted)] font-mono">+m(t)</text>
                    <text x={306} y={235} textAnchor="middle" fontSize={10.5} className="fill-[var(--text-muted)] font-mono">−m(t)</text>
                    <text x={600} y={128} textAnchor="middle" fontSize={12} className="fill-emerald-600 dark:fill-emerald-400 font-bold">+</text>
                    <text x={600} y={202} textAnchor="middle" fontSize={13} className="fill-amber-600 dark:fill-amber-400 font-bold">−</text>
                    <text x={572} y={66} textAnchor="middle" fontSize={10.5} className="fill-[var(--text-muted)] font-mono">s+(t)</text>
                    <text x={572} y={252} textAnchor="middle" fontSize={10.5} className="fill-[var(--text-muted)] font-mono">s−(t)</text>
                  </>
                )}
              </g>
            )}

            {/* ======================== 3. DIODE RING MODULATOR (SLIDE 48: 4 DIODES + T1/T2 + BPF) ======================== */}
            {kind === 'tx-ring' && (
              <g>
                {/* Input m(t) -> T1 Input Transformer */}
                <SvgBlock
                  id="ring-t1"
                  x={22}
                  y={118}
                  w={140}
                  h={72}
                  title="Input XFMR T1"
                  subtitle={`m(t) · Imb ${params.transformerImbalancePct}%`}
                  selected={selectedNodeId === 'ring-t1'}
                  onSelect={onSelectNode}
                />

                {/* T1 Center-tapped coil bars & bridge rails */}
                <line x1={162} y1={134} x2={252} y2={76} stroke="currentColor" strokeWidth={1.7} />
                <line x1={162} y1={174} x2={252} y2={232} stroke="currentColor" strokeWidth={1.7} />

                {/* 4-Diode Ring Bridge Diamond / Square (clickable region) */}
                <g
                  onClick={() => onSelectNode('ring-bridge')}
                  style={{ cursor: 'pointer' }}
                  data-testid="schematic-node-ring-bridge"
                >
                  <rect
                    x={238}
                    y={60}
                    width={174}
                    height={190}
                    rx={12}
                    className={
                      selectedNodeId === 'ring-bridge'
                        ? 'fill-[var(--accent-primary)]/10 stroke-[var(--accent-primary)]'
                        : 'fill-[var(--bg-surface)]/70 stroke-[var(--border-hairline)] hover:stroke-[var(--accent-primary)]'
                    }
                    strokeWidth={selectedNodeId === 'ring-bridge' ? 2.2 : 1.3}
                    strokeDasharray="5 3"
                  />
                  {/* D1 top, D2 right/bottom-cross, D3 bottom, D4 left/top-cross */}
                  <DiodeSymbol x1={256} y1={82} x2={394} y2={82} label="D1" showLabel={showLabels} />
                  <DiodeSymbol x1={394} y1={226} x2={256} y2={226} label="D3" showLabel={showLabels} />
                  <DiodeSymbol x1={256} y1={82} x2={394} y2={226} label="D2" showLabel={showLabels} tPos={0.33} labelDx={12} labelDy={-10} />
                  <DiodeSymbol x1={256} y1={226} x2={394} y2={82} label="D4" showLabel={showLabels} tPos={0.33} labelDx={-14} labelDy={-10} />

                  <circle cx={256} cy={82} r={4} className="fill-[var(--text-primary)]" />
                  <circle cx={394} cy={82} r={4} className="fill-[var(--text-primary)]" />
                  <circle cx={256} cy={226} r={4} className="fill-[var(--text-primary)]" />
                  <circle cx={394} cy={226} r={4} className="fill-[var(--text-primary)]" />

                  {showLabels && (
                    <text x={325} y={246} textAnchor="middle" fontSize={10.5} className="fill-[var(--accent-primary)] font-mono font-medium">
                      4-Diode Ring (Vth={params.diodeThresholdV.toFixed(2)}V)
                    </text>
                  )}
                </g>

                {/* Carrier / LO Drive to Bridge Center Taps */}
                <SvgBlock
                  id="ring-bridge"
                  x={248}
                  y={8}
                  w={154}
                  h={38}
                  title="Carrier LO Drive"
                  subtitle={`${params.carrierDriveAmpV.toFixed(1)}V @ ${params.carrierHz}Hz`}
                  selected={selectedNodeId === 'ring-bridge'}
                  onSelect={onSelectNode}
                />
                <line x1={325} y1={46} x2={325} y2={76} stroke="currentColor" strokeWidth={1.6} strokeDasharray="3 2" markerEnd="url(#dsb-arrow)" />

                {/* T2 Output XFMR -> Pre-BPF v_ring(t) -> BPF @ fc */}
                <line x1={394} y1={82} x2={466} y2={132} stroke="currentColor" strokeWidth={1.7} />
                <line x1={394} y1={226} x2={466} y2={176} stroke="currentColor" strokeWidth={1.7} />

                <SvgBlock
                  id="ring-t1"
                  x={466}
                  y={120}
                  w={105}
                  h={68}
                  title="XFMR T2"
                  subtitle="v_ring(t) ±1"
                  selected={selectedNodeId === 'ring-bridge'}
                  onSelect={() => onSelectNode('ring-bridge')}
                />
                <line x1={571} y1={154} x2={606} y2={154} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="ring-bpf"
                  x={612}
                  y={114}
                  w={186}
                  h={80}
                  title={`BPF @ fc (${params.carrierHz} Hz)`}
                  subtitle={`Strips 3fc, 5fc · ${txSupp}`}
                  selected={selectedNodeId === 'ring-bpf'}
                  warning={txWarn}
                  onSelect={onSelectNode}
                />
              </g>
            )}

            {/* ======================== 4. COHERENT PRODUCT DETECTOR ======================== */}
            {kind === 'rx-coherent' && (
              <g>
                <SvgBlock
                  id="ch-bpf"
                  x={28}
                  y={48}
                  w={170}
                  h={60}
                  title="Received DSB-SC r(t)"
                  subtitle={`SNR ${lab.predetectionSnrDb.toFixed(1)} dB`}
                  selected={selectedNodeId === 'ch-bpf'}
                  onSelect={onSelectNode}
                />
                <SvgBlock
                  id="coh-lo"
                  x={28}
                  y={192}
                  w={170}
                  h={60}
                  title="Local Oscillator LO(t)"
                  subtitle={`A_LO=${params.loAmpV.toFixed(1)}V · Δφ=${params.loPhaseErrorDeg}°, Δf=${params.loFreqOffsetHz}Hz`}
                  selected={selectedNodeId === 'coh-lo'}
                  warning={Math.abs(params.loPhaseErrorDeg - 90) <= 5 || Math.abs(params.loFreqOffsetHz) > 0}
                  onSelect={onSelectNode}
                />

                <path d="M 198 78 L 285 78 L 285 136 L 326 136" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <path d="M 198 222 L 285 222 L 285 170 L 326 170" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                <SvgCircleNode
                  id="coh-mult"
                  cx={360}
                  cy={153}
                  r={30}
                  symbol="×"
                  label={showLabels ? 'Product Mixer' : undefined}
                  selected={selectedNodeId === 'coh-mult'}
                  onSelect={onSelectNode}
                />
                <line x1={390} y1={153} x2={468} y2={153} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="coh-lpf"
                  x={474}
                  y={119}
                  w={150}
                  h={68}
                  title={`LPF (Order ${params.lpfOrder})`}
                  subtitle={`Cutoff ${params.lpfCutoffHz} Hz (kills 2fc)`}
                  selected={selectedNodeId === 'coh-lpf'}
                  onSelect={onSelectNode}
                />
                <line x1={624} y1={153} x2={668} y2={153} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow-accent)" />

                <SvgBlock
                  id="coh-lpf"
                  x={674}
                  y={121}
                  w={124}
                  h={64}
                  title="DC / Gain Out"
                  subtitle={`Gain ${params.outputGain.toFixed(1)}× · m̂(t)`}
                  selected={selectedNodeId === 'coh-lpf'}
                  onSelect={onSelectNode}
                />

                {showLabels && (
                  <text x={428} y={142} textAnchor="middle" fontSize={10} className="fill-[var(--text-muted)] font-mono">
                    v_mix (0 + 2fc)
                  </text>
                )}
              </g>
            )}

            {/* ======================== 5. SQUARING LOOP (SLIDE 55) ======================== */}
            {kind === 'rx-squaring' && (
              <g>
                {/* Incoming r(t) splits top -> product detector, bottom -> squaring recovery */}
                <SvgBlock
                  id="ch-bpf"
                  x={18}
                  y={36}
                  w={136}
                  h={58}
                  title="Received r(t)"
                  subtitle={`SNR ${lab.predetectionSnrDb.toFixed(1)} dB`}
                  selected={selectedNodeId === 'ch-bpf'}
                  onSelect={onSelectNode}
                />
                <circle cx={182} cy={65} r={4} className="fill-[var(--accent-primary)]" />
                <line x1={154} y1={65} x2={434} y2={65} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                {/* Bottom Carrier Recovery Branch: (.)^2 -> BPF@2fc -> Limiter -> div 2 */}
                <path d="M 182 65 L 182 212 L 210 212" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <SvgBlock
                  id="sq-square"
                  x={216}
                  y={180}
                  w={112}
                  h={64}
                  title="Square-Law (·)²"
                  subtitle="r²(t) → 2fc"
                  selected={selectedNodeId === 'sq-square'}
                  onSelect={onSelectNode}
                />
                <line x1={328} y1={212} x2={352} y2={212} stroke="currentColor" strokeWidth={1.7} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="sq-bpf"
                  x={358}
                  y={180}
                  w={120}
                  h={64}
                  title="BPF @ 2fc"
                  subtitle={`BW ${params.sqBpfBandwidthHz}Hz (${lab.squaringLoop.tone2fcSnrDb.toFixed(0)}dB)`}
                  selected={selectedNodeId === 'sq-bpf'}
                  warning={lab.squaringLoop.status !== 'locked'}
                  onSelect={onSelectNode}
                />
                <line x1={478} y1={212} x2={502} y2={212} stroke="currentColor" strokeWidth={1.7} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="sq-lim"
                  x={508}
                  y={180}
                  w={100}
                  h={64}
                  title="Limiter"
                  subtitle={`Vth=${params.limiterThresholdV.toFixed(2)}V`}
                  selected={selectedNodeId === 'sq-lim'}
                  onSelect={onSelectNode}
                />
                <line x1={608} y1={212} x2={632} y2={212} stroke="currentColor" strokeWidth={1.7} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="sq-div2"
                  x={638}
                  y={180}
                  w={128}
                  h={64}
                  title="Divider (÷2)"
                  subtitle={params.divideByTwoPhaseInvert ? '180° flipped (±π)' : 'Recovered fc'}
                  selected={selectedNodeId === 'sq-div2'}
                  warning={lab.squaringLoop.status !== 'locked' || params.divideByTwoPhaseInvert}
                  onSelect={onSelectNode}
                />

                {/* Feed Recovered Carrier back up to Product Detector */}
                <path
                  d="M 702 180 L 702 128 L 464 128 L 464 96"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeDasharray="5 3"
                  markerEnd="url(#dsb-arrow-accent)"
                />

                <SvgCircleNode
                  id="coh-mult"
                  cx={464}
                  cy={65}
                  r={26}
                  symbol="×"
                  label={showLabels ? 'Product Mixer' : undefined}
                  selected={selectedNodeId === 'coh-mult'}
                  onSelect={onSelectNode}
                />
                <line x1={490} y1={65} x2={550} y2={65} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="coh-lpf"
                  x={556}
                  y={33}
                  w={184}
                  h={64}
                  title="LPF + Gain → m̂(t)"
                  subtitle={`Cutoff ${params.lpfCutoffHz} Hz`}
                  selected={selectedNodeId === 'coh-lpf'}
                  onSelect={onSelectNode}
                />

                {showLabels && (
                  <text x={585} y={120} textAnchor="middle" fontSize={10} className="fill-[var(--accent-primary)] font-mono font-medium">
                    Recovered Carrier c_rec(t) @ fc
                  </text>
                )}
              </g>
            )}

            {/* ======================== 6. COSTAS LOOP (SLIDE 56: 2 PARALLEL I/Q FEEDBACK BRANCHES) ======================== */}
            {kind === 'rx-costas' && (
              <g>
                {/* Incoming DSB-SC splits vertically to Upper I and Lower Q */}
                <SvgBlock
                  id="ch-bpf"
                  x={16}
                  y={90}
                  w={112}
                  h={58}
                  title="Received r(t)"
                  subtitle={`SNR ${lab.predetectionSnrDb.toFixed(1)} dB`}
                  selected={selectedNodeId === 'ch-bpf'}
                  onSelect={onSelectNode}
                />
                <circle cx={154} cy={119} r={4} className="fill-[var(--accent-primary)]" />
                <line x1={128} y1={119} x2={154} y2={119} stroke="currentColor" strokeWidth={1.8} />
                <path d="M 154 119 L 154 54 L 204 54" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <path d="M 154 119 L 154 184 L 204 184" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                {/* Upper I Branch */}
                <SvgCircleNode
                  id="cos-mix-i"
                  cx={232}
                  cy={54}
                  r={22}
                  symbol="×"
                  label={showLabels ? 'I-Mixer' : undefined}
                  labelPos="top"
                  selected={selectedNodeId === 'cos-mix-i'}
                  onSelect={onSelectNode}
                />
                <line x1={254} y1={54} x2={316} y2={54} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <SvgBlock
                  id="cos-lpf-i"
                  x={322}
                  y={25}
                  w={150}
                  h={58}
                  title="LPF → I(t) / m̂(t)"
                  subtitle="K m(t) cos(φe)"
                  selected={selectedNodeId === 'cos-lpf-i'}
                  onSelect={onSelectNode}
                />
                {/* Output tap to I-output */}
                <line x1={472} y1={42} x2={690} y2={42} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow-accent)" />
                {showLabels && (
                  <text x={744} y={46} textAnchor="middle" fontSize={11} className="fill-emerald-600 dark:fill-emerald-400 font-semibold font-mono">
                    m̂(t) Output
                  </text>
                )}

                {/* Lower Q Branch */}
                <SvgCircleNode
                  id="cos-mix-q"
                  cx={232}
                  cy={184}
                  r={22}
                  symbol="×"
                  label={showLabels ? 'Q-Mixer' : undefined}
                  selected={selectedNodeId === 'cos-mix-q'}
                  onSelect={onSelectNode}
                />
                <line x1={254} y1={184} x2={316} y2={184} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <SvgBlock
                  id="cos-lpf-q"
                  x={322}
                  y={155}
                  w={150}
                  h={58}
                  title="LPF → Q(t)"
                  subtitle="K m(t) sin(φe)"
                  selected={selectedNodeId === 'cos-lpf-q'}
                  onSelect={onSelectNode}
                />

                {/* Phase Discriminator (I * Q) on the right */}
                <path d="M 472 54 L 544 54 L 544 98" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <path d="M 472 184 L 544 184 L 544 140" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />
                <SvgCircleNode
                  id="cos-disc"
                  cx={544}
                  cy={119}
                  r={22}
                  symbol="×"
                  selected={selectedNodeId === 'cos-disc'}
                  onSelect={onSelectNode}
                />
                {showLabels && (
                  <text x={574} y={108} textAnchor="start" fontSize={10.5} className="fill-[var(--text-secondary)] font-mono">
                    Disc e ∝ I·Q
                  </text>
                )}

                {/* Feedback Return Bottom Chain: Discriminator -> Loop Filter -> VCO -> (-90 deg & 0 deg) */}
                <path d="M 566 119 L 615 119 L 615 266 L 548 266" fill="none" stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="cos-loop"
                  x={410}
                  y={238}
                  w={132}
                  h={54}
                  title="Loop Filter"
                  subtitle={`BW ${params.costasLoopBwHz}Hz · ζ=${params.costasDampingZeta.toFixed(2)}`}
                  selected={selectedNodeId === 'cos-loop'}
                  onSelect={onSelectNode}
                />
                <line x1={410} y1={266} x2={364} y2={266} stroke="currentColor" strokeWidth={1.8} markerEnd="url(#dsb-arrow)" />

                <SvgBlock
                  id="cos-vco"
                  x={226}
                  y={238}
                  w={132}
                  h={54}
                  title="VCO (f_vco)"
                  subtitle={`Kv=${params.costasVcoSensitivityHzPerV} Hz/V`}
                  selected={selectedNodeId === 'cos-vco'}
                  warning={lab.costasLoop.lockStatus !== 'locked-0'}
                  onSelect={onSelectNode}
                />

                {/* VCO Feedback Wires to BOTH Q-Mixer (-90 deg) and I-Mixer (0 deg) */}
                <SvgBlock
                  id="cos-vco"
                  x={276}
                  y={104}
                  w={74}
                  h={34}
                  title="−90°"
                  subtitle="Phase"
                  selected={selectedNodeId === 'cos-vco'}
                  onSelect={onSelectNode}
                />
                {/* VCO Feedback Wires: left wire -> 0° I-Mixer; middle wire -> −90° Phase Shifter -> Q-Mixer */}
                <path
                  d="M 226 265 L 184 265 L 184 96 L 232 96 L 232 82"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.7}
                  strokeDasharray="4 2"
                  markerEnd="url(#dsb-arrow-accent)"
                />
                <path
                  d="M 292 238 L 292 142"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeDasharray="4 2"
                  markerEnd="url(#dsb-arrow)"
                />
                <path
                  d="M 276 121 L 232 121 L 232 158"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeDasharray="4 2"
                  markerEnd="url(#dsb-arrow-accent)"
                />

                {showLabels && (
                  <>
                    <text x={216} y={111} textAnchor="middle" fontSize={9.5} className="fill-[var(--accent-primary)] font-mono">
                      0° I-LO
                    </text>
                    <text x={262} y={149} textAnchor="middle" fontSize={9.5} className="fill-[var(--accent-primary)] font-mono">
                      90° Q-LO
                    </text>
                  </>
                )}
              </g>
            )}
          </g>
        </svg>
      </div>
    </div>
  );
}

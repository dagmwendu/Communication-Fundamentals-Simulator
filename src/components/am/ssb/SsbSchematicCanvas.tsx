import { useRef, useState } from 'react';
import { Maximize2, Tag, ZoomIn, ZoomOut } from 'lucide-react';
import type { SsbLabParams, SsbLabResult } from '../../../engine/ssbLab';
import type { SsbDiagramKind } from './ssbTypes';

export interface SsbSchematicCanvasProps {
  kind: SsbDiagramKind;
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  params: SsbLabParams;
  lab: SsbLabResult;
  titleLabel?: string;
}

function SvgBox({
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
}: {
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
}) {
  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onSelect(id);
      }}
      style={{ cursor: 'pointer' }}
      data-testid={`ssb-node-${id}`}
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
        strokeWidth={selected ? 2.5 : 1.5}
      />
      <text
        x={x + w / 2}
        y={y + (subtitle ? h * 0.42 : h * 0.54)}
        textAnchor="middle"
        className="fill-[var(--text-primary)] font-semibold"
        fontSize={12}
      >
        {title}
      </text>
      {subtitle && (
        <text
          x={x + w / 2}
          y={y + h * 0.73}
          textAnchor="middle"
          className="fill-[var(--text-secondary)] font-mono"
          fontSize={10}
        >
          {subtitle}
        </text>
      )}
    </g>
  );
}

function SvgCircle({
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
      data-testid={`ssb-node-${id}`}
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
        strokeWidth={selected ? 2.5 : 1.6}
      />
      <text
        x={cx}
        y={cy + 5}
        textAnchor="middle"
        className="fill-[var(--text-primary)] font-bold"
        fontSize={15}
      >
        {symbol}
      </text>
      {label && (
        <text
          x={cx}
          y={labelPos === 'top' ? cy - r - 8 : cy + r + 15}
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

function Wire({
  d,
  label,
  lx,
  ly,
  showLabels,
  arrow = true,
  dashed = false,
}: {
  d: string;
  label?: string;
  lx?: number;
  ly?: number;
  showLabels: boolean;
  arrow?: boolean;
  dashed?: boolean;
}) {
  return (
    <g>
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeDasharray={dashed ? '5 4' : undefined}
        markerEnd={arrow ? 'url(#ssb-arrow)' : undefined}
      />
      {showLabels && label && lx !== undefined && ly !== undefined && (
        <text
          x={lx}
          y={ly}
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

export function SsbSchematicCanvas({
  kind,
  selectedNodeId,
  onSelectNode,
  params,
  lab,
  titleLabel,
}: SsbSchematicCanvasProps) {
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

  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const sb = params.sideband.toUpperCase();
  const iqWarn =
    params.method === 'hilbert'
      ? Math.abs(params.hilbertPhaseErrorDeg) > 1 ||
        Math.abs(params.carrierQuadPhaseErrorDeg) > 1 ||
        Math.abs(params.iChannelGain - params.qChannelGain) > 0.02
      : Math.abs(params.weaverIqGainImbalancePct) > 2 ||
        Math.abs(params.weaverQuadPhaseErrorDeg) > 2;

  return (
    <div className="rounded-lg bg-[var(--bg-surface-muted)] border border-[var(--border-hairline)] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            {titleLabel ?? 'Interactive Block Schematic'}
          </span>
          <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
            Click any block to inspect signals &amp; equations
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
              showLabels
                ? 'bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] border-[var(--accent-primary)]/40'
                : 'border-[var(--border-hairline)] text-[var(--text-secondary)]'
            }`}
          >
            <Tag className="h-3 w-3" />
            <span>Labels</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
            className="p-1 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="text-[11px] font-mono tabular-nums w-10 text-center text-[var(--text-secondary)]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
            className="p-1 rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetView}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Maximize2 className="h-3 w-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>
      </div>

      <div
        className="relative w-full overflow-hidden select-none cursor-grab active:cursor-grabbing text-[var(--text-secondary)]"
        style={{ height: kind === 'gen-hilbert' || kind === 'gen-weaver' ? 270 : 225 }}
        onPointerDown={(e) => {
          dragRef.current = {
            active: true,
            sx: e.clientX,
            sy: e.clientY,
            px: pan.x,
            py: pan.y,
          };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current.active) return;
          setPan({
            x: dragRef.current.px + (e.clientX - dragRef.current.sx),
            y: dragRef.current.py + (e.clientY - dragRef.current.sy),
          });
        }}
        onPointerUp={() => {
          dragRef.current.active = false;
        }}
        onPointerLeave={() => {
          dragRef.current.active = false;
        }}
      >
        <svg
          viewBox="0 0 920 250"
          className="w-full h-full"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
        >
          <defs>
            <marker
              id="ssb-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
            </marker>
          </defs>

          {kind === 'gen-filter-direct' && (
            <g>
              <SvgBox
                id="tx-msg"
                x={30}
                y={60}
                w={150}
                h={56}
                title="Message m(t)"
                subtitle={`W = ${lab.messageBwHz.toFixed(0)} Hz`}
                selected={selectedNodeId === 'tx-msg'}
                onSelect={onSelectNode}
              />
              <Wire d="M 180 88 L 280 88" label="m(t)" lx={230} ly={78} showLabels={showLabels} />

              <SvgBox
                id="tx-msg"
                x={240}
                y={168}
                w={140}
                h={48}
                title="Carrier Osc"
                subtitle={`fc = ${params.carrierHz} Hz`}
                selected={selectedNodeId === 'tx-msg'}
                onSelect={onSelectNode}
              />
              <Wire d="M 310 168 L 310 118" label="Ac cos(2πfct)" lx={366} ly={147} showLabels={showLabels} />

              <SvgCircle
                id="tx-mod"
                cx={310}
                cy={88}
                r={26}
                symbol="×"
                label="Product Mod"
                labelPos="top"
                selected={selectedNodeId === 'tx-mod'}
                onSelect={onSelectNode}
              />
              <Wire d="M 336 88 L 465 88" label="s_DSB-SC (fc ± W)" lx={400} ly={76} showLabels={showLabels} />

              <SvgBox
                id="tx-bpf"
                x={465}
                y={58}
                w={205}
                h={60}
                title={`SSB Band-Pass Filter`}
                subtitle={`${sb} · Order ${params.filterOrder}`}
                selected={selectedNodeId === 'tx-bpf'}
                warning={lab.unwantedSuppressionDb < 20}
                onSelect={onSelectNode}
              />
              <Wire d="M 670 88 L 800 88" label={`s_${sb}(t) (BW = W)`} lx={735} ly={76} showLabels={showLabels} />

              <rect
                x={802}
                y={64}
                width={90}
                height={48}
                rx={6}
                className="fill-[var(--accent-primary)]/10 stroke-[var(--accent-primary)]"
                strokeWidth={1.5}
              />
              <text x={847} y={85} textAnchor="middle" className="fill-[var(--text-primary)] font-semibold" fontSize={11.5}>
                {sb} Out
              </text>
              <text x={847} y={102} textAnchor="middle" className="fill-[var(--accent-primary)] font-mono" fontSize={10}>
                {lab.unwantedSuppressionDb.toFixed(1)} dB
              </text>
            </g>
          )}

          {kind === 'gen-filter-lowif' && (
            <g>
              <SvgBox
                id="tx-msg"
                x={20}
                y={62}
                w={120}
                h={52}
                title="Message m(t)"
                subtitle={`W=${lab.messageBwHz.toFixed(0)} Hz`}
                selected={selectedNodeId === 'tx-msg'}
                onSelect={onSelectNode}
              />
              <Wire d="M 140 88 L 204 88" showLabels={showLabels} />

              <SvgCircle
                id="tx-if-mod"
                cx={230}
                cy={88}
                r={24}
                symbol="×"
                label="IF Mod"
                labelPos="top"
                selected={selectedNodeId === 'tx-if-mod'}
                onSelect={onSelectNode}
              />
              <Wire d="M 230 162 L 230 115" label={`f_IF=${params.lowIfHz}`} lx={230} ly={180} showLabels={showLabels} />

              <Wire d="M 254 88 L 325 88" label="DSB @ IF" lx={290} ly={77} showLabels={showLabels} />

              <SvgBox
                id="tx-if-bpf"
                x={325}
                y={58}
                w={165}
                h={60}
                title="Crystal SSB BPF"
                subtitle={`${sb} · Order ${params.filterOrder}`}
                selected={selectedNodeId === 'tx-if-bpf'}
                warning={lab.unwantedSuppressionDb < 20}
                onSelect={onSelectNode}
              />
              <Wire d="M 490 88 L 570 88" label="SSB @ IF" lx={530} ly={77} showLabels={showLabels} />

              <SvgCircle
                id="tx-upconv"
                cx={596}
                cy={88}
                r={24}
                symbol="×"
                label="Up-Mix"
                labelPos="top"
                selected={selectedNodeId === 'tx-upconv'}
                onSelect={onSelectNode}
              />
              <Wire
                d="M 596 162 L 596 115"
                label={`f_up=${params.upConvAutoTrack ? Math.max(200, params.carrierHz - params.lowIfHz) : params.upConvOscHz}`}
                lx={596}
                ly={180}
                showLabels={showLabels}
              />
              <Wire d="M 620 88 L 690 88" showLabels={showLabels} />

              <SvgBox
                id="tx-upconv"
                x={690}
                y={60}
                w={125}
                h={56}
                title="RF Image BPF"
                subtitle={`fc=${lab.filterEffectiveCenterHz.toFixed(0)} Hz`}
                selected={selectedNodeId === 'tx-upconv'}
                onSelect={onSelectNode}
              />
              <Wire d="M 815 88 L 892 88" label={`s_${sb}(t)`} lx={854} ly={76} showLabels={showLabels} />
            </g>
          )}

          {kind === 'gen-hilbert' && (
            <g>
              <SvgBox
                id="tx-msg"
                x={25}
                y={96}
                w={125}
                h={54}
                title="Message m(t)"
                subtitle={`W=${lab.messageBwHz.toFixed(0)} Hz`}
                selected={selectedNodeId === 'tx-msg'}
                onSelect={onSelectNode}
              />

              {/* Split node */}
              <circle cx={195} cy={123} r={4} fill="currentColor" />
              <Wire d="M 150 123 L 195 123" arrow={false} showLabels={showLabels} />

              {/* Branch 1 (top): m(t) straight to I-mixer */}
              <Wire d="M 195 123 L 195 48 L 415 48" label="I branch: m(t)" lx={305} ly={38} showLabels={showLabels} />
              <SvgCircle
                id="tx-iq-mixers"
                cx={442}
                cy={48}
                r={23}
                symbol="×"
                label="Mod 1 (I)"
                labelPos="top"
                selected={selectedNodeId === 'tx-iq-mixers'}
                warning={iqWarn}
                onSelect={onSelectNode}
              />

              {/* Branch 2 (bottom): -90 deg Hilbert -> Q-mixer */}
              <Wire d="M 195 123 L 195 198 L 245 198" arrow={true} showLabels={showLabels} />
              <SvgBox
                id="tx-hilbert"
                x={245}
                y={170}
                w={140}
                h={56}
                title="−90° Hilbert"
                subtitle={params.hilbertMode === 'fir' ? `${params.hilbertFirTaps}-tap FIR` : 'H(f)=−j sgn(f)'}
                selected={selectedNodeId === 'tx-hilbert'}
                warning={Math.abs(params.hilbertPhaseErrorDeg) > 1}
                onSelect={onSelectNode}
              />
              <Wire d="M 385 198 L 415 198" label="m̂(t)" lx={400} ly={218} showLabels={showLabels} />
              <SvgCircle
                id="tx-iq-mixers"
                cx={442}
                cy={198}
                r={23}
                symbol="×"
                label="Mod 2 (Q)"
                labelPos="bottom"
                selected={selectedNodeId === 'tx-iq-mixers'}
                warning={iqWarn}
                onSelect={onSelectNode}
              />

              {/* Carrier & 90 deg Shifter between branches */}
              <SvgBox
                id="tx-msg"
                x={250}
                y={96}
                w={125}
                h={46}
                title="Carrier Osc"
                subtitle={`cos(2π·${params.carrierHz}t)`}
                selected={selectedNodeId === 'tx-msg'}
                onSelect={onSelectNode}
              />
              <Wire d="M 375 119 L 442 119 L 442 74" label="I car" lx={420} ly={96} showLabels={showLabels} />

              <SvgBox
                id="tx-iq-mixers"
                x={390}
                y={128}
                w={104}
                h={34}
                title="−90° Car"
                subtitle={`sin(ωct${params.carrierQuadPhaseErrorDeg ? `+${params.carrierQuadPhaseErrorDeg}°` : ''})`}
                selected={selectedNodeId === 'tx-iq-mixers'}
                warning={Math.abs(params.carrierQuadPhaseErrorDeg) > 1}
                onSelect={onSelectNode}
              />
              <Wire d="M 375 119 L 390 145" arrow={true} showLabels={showLabels} />
              <Wire d="M 442 162 L 442 173" arrow={true} showLabels={showLabels} />

              {/* Combine I & Q */}
              <Wire d="M 465 48 L 620 48 L 620 97" label="I(t)" lx={545} ly={38} showLabels={showLabels} />
              <Wire d="M 465 198 L 620 198 L 620 149" label="Q(t)" lx={545} ly={216} showLabels={showLabels} />

              <SvgCircle
                id="tx-combiner"
                cx={620}
                cy={123}
                r={24}
                symbol={params.sideband === 'usb' ? 'I−Q' : 'I+Q'}
                label={params.sideband === 'usb' ? 'Subtract → USB' : 'Add → LSB'}
                labelPos="bottom"
                selected={selectedNodeId === 'tx-combiner'}
                warning={lab.unwantedSuppressionDb < 22}
                onSelect={onSelectNode}
              />
              <Wire d="M 644 123 L 765 123" label={`s_${sb}(t)`} lx={705} ly={112} showLabels={showLabels} />

              <rect
                x={768}
                y={96}
                width={122}
                height={54}
                rx={6}
                className="fill-[var(--accent-primary)]/10 stroke-[var(--accent-primary)]"
                strokeWidth={1.5}
              />
              <text x={829} y={118} textAnchor="middle" className="fill-[var(--text-primary)] font-semibold" fontSize={11.5}>
                {sb} Out
              </text>
              <text x={829} y={136} textAnchor="middle" className="fill-[var(--accent-primary)] font-mono" fontSize={10}>
                {lab.unwantedSuppressionDb.toFixed(1)} dB rej.
              </text>
            </g>
          )}

          {kind === 'gen-weaver' && (
            <g>
              <SvgBox
                id="tx-msg"
                x={18}
                y={96}
                w={110}
                h={52}
                title="Message m(t)"
                subtitle={`W=${lab.messageBwHz.toFixed(0)} Hz`}
                selected={selectedNodeId === 'tx-msg'}
                onSelect={onSelectNode}
              />
              <circle cx={155} cy={122} r={4} fill="currentColor" />
              <Wire d="M 128 122 L 155 122" arrow={false} showLabels={showLabels} />
              <Wire d="M 155 122 L 155 48 L 212 48" showLabels={showLabels} />
              <Wire d="M 155 122 L 155 196 L 212 196" showLabels={showLabels} />

              {/* Stage 1 Mixers + OSC 1 */}
              <SvgCircle id="tx-w-mix1" cx={234} cy={48} r={20} symbol="×" selected={selectedNodeId === 'tx-w-mix1'} onSelect={onSelectNode} />
              <SvgCircle id="tx-w-mix1" cx={234} cy={196} r={20} symbol="×" selected={selectedNodeId === 'tx-w-mix1'} onSelect={onSelectNode} />
              <rect x={182} y={102} width={104} height={40} rx={5} className="fill-[var(--bg-surface)] stroke-[var(--border-strong)]" strokeWidth={1.2} />
              <text x={234} y={119} textAnchor="middle" className="fill-[var(--text-primary)] font-semibold" fontSize={10.5}>
                OSC 1 (f1={params.weaverF1Hz})
              </text>
              <text x={234} y={134} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>
                cos / −sin
              </text>
              <Wire d="M 234 102 L 234 71" showLabels={showLabels} />
              <Wire d="M 234 142 L 234 173" showLabels={showLabels} />

              {/* LPFs */}
              <Wire d="M 254 48 L 320 48" showLabels={showLabels} />
              <Wire d="M 254 196 L 320 196" showLabels={showLabels} />
              <SvgBox
                id="tx-w-lpf"
                x={320}
                y={24}
                w={120}
                h={48}
                title="LPF (I)"
                subtitle={`${params.weaverLpfCutoffHz} Hz (N=${params.weaverLpfOrder})`}
                selected={selectedNodeId === 'tx-w-lpf'}
                onSelect={onSelectNode}
              />
              <SvgBox
                id="tx-w-lpf"
                x={320}
                y={172}
                w={120}
                h={48}
                title="LPF (Q)"
                subtitle={`${params.weaverLpfCutoffHz} Hz (N=${params.weaverLpfOrder})`}
                selected={selectedNodeId === 'tx-w-lpf'}
                onSelect={onSelectNode}
              />

              {/* Stage 2 Mixers + OSC 2 */}
              <Wire d="M 440 48 L 520 48" showLabels={showLabels} />
              <Wire d="M 440 196 L 520 196" showLabels={showLabels} />
              <SvgCircle
                id="tx-w-mix2"
                cx={542}
                cy={48}
                r={20}
                symbol="×"
                selected={selectedNodeId === 'tx-w-mix2'}
                warning={iqWarn}
                onSelect={onSelectNode}
              />
              <SvgCircle
                id="tx-w-mix2"
                cx={542}
                cy={196}
                r={20}
                symbol="×"
                selected={selectedNodeId === 'tx-w-mix2'}
                warning={iqWarn}
                onSelect={onSelectNode}
              />
              <rect x={484} y={102} width={116} height={40} rx={5} className="fill-[var(--bg-surface)] stroke-[var(--border-strong)]" strokeWidth={1.2} />
              <text x={542} y={119} textAnchor="middle" className="fill-[var(--text-primary)] font-semibold" fontSize={10.5}>
                OSC 2 (f2={lab.weaverEffectiveF2Hz.toFixed(0)})
              </text>
              <text x={542} y={134} textAnchor="middle" className="fill-[var(--text-muted)] font-mono" fontSize={9.5}>
                cos / sin
              </text>
              <Wire d="M 542 102 L 542 71" showLabels={showLabels} />
              <Wire d="M 542 142 L 542 173" showLabels={showLabels} />

              {/* Combiner */}
              <Wire d="M 562 48 L 690 48 L 690 97" label="I2" lx={628} ly={38} showLabels={showLabels} />
              <Wire d="M 562 196 L 690 196 L 690 147" label="Q2" lx={628} ly={212} showLabels={showLabels} />
              <SvgCircle
                id="tx-w-comb"
                cx={690}
                cy={122}
                r={23}
                symbol={params.sideband === 'usb' ? '−' : '+'}
                label={sb}
                labelPos="bottom"
                selected={selectedNodeId === 'tx-w-comb'}
                warning={lab.unwantedSuppressionDb < 20}
                onSelect={onSelectNode}
              />
              <Wire d="M 713 122 L 792 122" label={`s_${sb}(t)`} lx={752} ly={110} showLabels={showLabels} />

              <rect
                x={794}
                y={96}
                width={106}
                height={52}
                rx={6}
                className="fill-[var(--accent-primary)]/10 stroke-[var(--accent-primary)]"
                strokeWidth={1.5}
              />
              <text x={847} y={118} textAnchor="middle" className="fill-[var(--text-primary)] font-semibold" fontSize={11}>
                Weaver {sb}
              </text>
              <text x={847} y={136} textAnchor="middle" className="fill-[var(--accent-primary)] font-mono" fontSize={10}>
                {lab.unwantedSuppressionDb.toFixed(1)} dB
              </text>
            </g>
          )}

          {kind === 'rx-coherent' && (
            <g>
              <SvgBox
                id="rx-ch"
                x={24}
                y={60}
                w={150}
                h={56}
                title="Channel + Noise"
                subtitle={`−${params.attenuationDb.toFixed(1)}dB, σ=${params.noiseRmsV.toFixed(2)}`}
                selected={selectedNodeId === 'rx-ch'}
                warning={lab.channelSnrDb < 14}
                onSelect={onSelectNode}
              />
              <Wire d="M 174 88 L 245 88" label="r_ch(t)" lx={210} ly={77} showLabels={showLabels} />

              <SvgBox
                id="rx-bpf"
                x={245}
                y={60}
                w={165}
                h={56}
                title={`Rx ${sb} BPF`}
                subtitle={`BW=${params.rxBpfBandwidthHz} Hz, N=${params.rxBpfOrder}`}
                selected={selectedNodeId === 'rx-bpf'}
                onSelect={onSelectNode}
              />
              <Wire d="M 410 88 L 490 88" label="r(t) (BW=W)" lx={450} ly={77} showLabels={showLabels} />

              <SvgCircle
                id="rx-prod"
                cx={516}
                cy={88}
                r={26}
                symbol="×"
                label="Product Det."
                labelPos="top"
                selected={selectedNodeId === 'rx-prod'}
                warning={Math.abs(params.loFreqOffsetHz) > 5 || Math.abs(params.loPhaseErrorDeg) > 15}
                onSelect={onSelectNode}
              />

              <SvgBox
                id="rx-prod"
                x={426}
                y={166}
                w={180}
                h={48}
                title="Local Osc (BFO)"
                subtitle={`${lab.effectiveLoFreqHz.toFixed(0)} Hz, φ=${params.loPhaseErrorDeg}°`}
                selected={selectedNodeId === 'rx-prod'}
                warning={Math.abs(params.loFreqOffsetHz) > 5 || Math.abs(params.loPhaseErrorDeg) > 15}
                onSelect={onSelectNode}
              />
              <Wire d="M 516 166 L 516 117" showLabels={showLabels} />

              <Wire d="M 542 88 L 625 88" label="0 & 2fc" lx={584} ly={77} showLabels={showLabels} />

              <SvgBox
                id="rx-lpf"
                x={625}
                y={60}
                w={155}
                h={56}
                title="Baseband LPF"
                subtitle={`fc_LPF = ${params.rxLpfCutoffHz} Hz`}
                selected={selectedNodeId === 'rx-lpf'}
                onSelect={onSelectNode}
              />
              <Wire d="M 780 88 L 832 88" showLabels={showLabels} />

              <rect
                x={832}
                y={64}
                width={74}
                height={48}
                rx={6}
                className="fill-[var(--accent-primary)]/10 stroke-[var(--accent-primary)]"
                strokeWidth={1.5}
              />
              <text x={869} y={85} textAnchor="middle" className="fill-[var(--text-primary)] font-semibold" fontSize={11}>
                m̂_rx(t)
              </text>
              <text x={869} y={102} textAnchor="middle" className="fill-[var(--accent-primary)] font-mono" fontSize={9.5}>
                Audio Out
              </text>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}

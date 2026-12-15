import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Eye, EyeOff, Pause, Play, RotateCcw, Layers, GitBranch } from 'lucide-react';
import { useSimulatorStore } from '../../../store/useSimulatorStore';
import { buildSuperhet3DScene, type Superhet3DSceneHandle } from './buildSuperhet3DScene';
import {
  SUPERHET_COMPONENTS,
  type SuperhetComponentId,
} from './superhetTypes';

// Reusable module-scope math helpers (zero GC inside animation loop)
const _vec3 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3(0.15, 6.45, 11.7);
const _targetLookAt = new THREE.Vector3(0.1, 0.55, -0.05);

function detectSoftwareWebGl(): boolean {
  if (typeof document === 'undefined') return true;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export interface Superhet3DViewerProps {
  selectedComponent: SuperhetComponentId;
  onSelectComponent: (id: SuperhetComponentId) => void;
  agcEnabled: boolean;
  loFreqHz: number;
  ifFreqHz: number;
  tunedCarrierHz: number;
  injectionSide: 'high-side' | 'low-side';
  demodVisualKind: 'envelope' | 'coherent' | 'discriminator' | 'pll';
  demodShortLabel: string;
  demodCompatible: boolean;
}

export function Superhet3DViewer({
  selectedComponent,
  onSelectComponent,
  agcEnabled,
  loFreqHz,
  ifFreqHz,
  tunedCarrierHz,
  injectionSide,
  demodVisualKind,
  demodShortLabel,
  demodCompatible,
}: Superhet3DViewerProps) {
  const theme = useSimulatorStore((s) => s.theme);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Partial<Record<SuperhetComponentId, HTMLButtonElement | null>>>({});

  const [explodedAmount, setExplodedAmount] = useState(0); // 0 = normal, 1 = exploded
  const [showLabels, setShowLabels] = useState(true);
  const [showPaths, setShowPaths] = useState(true);
  const [animateFlow, setAnimateFlow] = useState(true);
  const [hoveredId, setHoveredId] = useState<SuperhetComponentId | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Store latest reactive values in refs so WebGL scene never tears down on UI state changes
  const selectedRef = useRef<SuperhetComponentId>(selectedComponent);
  const hoveredRef = useRef<SuperhetComponentId | null>(hoveredId);
  const explodedRef = useRef<number>(explodedAmount);
  const showLabelsRef = useRef<boolean>(showLabels);
  const showPathsRef = useRef<boolean>(showPaths);
  const animateFlowRef = useRef<boolean>(animateFlow);
  const agcEnabledRef = useRef<boolean>(agcEnabled);
  const demodVisualKindRef = useRef<'envelope' | 'coherent' | 'discriminator' | 'pll'>(demodVisualKind);
  const themeRef = useRef<'light' | 'dark'>(theme);
  const onSelectRef = useRef(onSelectComponent);
  const resetCamFlagRef = useRef(false);
  const wakeRenderRef = useRef<(() => void) | null>(null);

  selectedRef.current = selectedComponent;
  hoveredRef.current = hoveredId;
  explodedRef.current = explodedAmount;
  showLabelsRef.current = showLabels;
  showPathsRef.current = showPaths;
  animateFlowRef.current = animateFlow;
  agcEnabledRef.current = agcEnabled;
  demodVisualKindRef.current = demodVisualKind;
  themeRef.current = theme;
  onSelectRef.current = onSelectComponent;

  useEffect(() => {
    wakeRenderRef.current?.();
  }, [selectedComponent, hoveredId, explodedAmount, showLabels, showPaths, animateFlow, agcEnabled, demodVisualKind, theme]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser. Use the component buttons below to inspect all 8 stages.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(320, container.clientWidth);
    const initH = Math.max(260, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const isDarkInit = themeRef.current === 'dark';
    const bgHex = isDarkInit ? 0x0f172a : 0xeff6fc;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.Fog(bgHex, 14, 28);

    // Mandatory studio environment map for metallic reflections
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.2, 80);
    camera.position.copy(_targetCamPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(_targetLookAt);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.minDistance = 4.2;
    controls.maxDistance = 24;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.update();

    // 3-point warm/cool studio lighting rig (<= 1 shadow caster)
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x334155, isDarkInit ? 0.85 : 1.05);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.0);
    keyLight.position.set(7.5, 11.5, 8.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.85);
    rimLight.position.set(-8, 5.5, -7);
    scene.add(rimLight);

    // Subtle workbench floor plane for contact grounding
    const floorGeo = new THREE.PlaneGeometry(56, 56);
    const floorMat = new THREE.MeshBasicMaterial({
      color: bgHex,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.71;
    scene.add(floor);

    const shadowPlaneGeo = new THREE.PlaneGeometry(14, 7.6);
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d');
    if (sctx) {
      const g = sctx.createRadialGradient(128, 64, 10, 128, 64, 118);
      g.addColorStop(0, 'rgba(15,23,42,0.42)');
      g.addColorStop(1, 'rgba(15,23,42,0)');
      sctx.fillStyle = g;
      sctx.fillRect(0, 0, 256, 128);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const contactShadow = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -0.7;
    scene.add(contactShadow);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const assembly: Superhet3DSceneHandle = buildSuperhet3DScene(isDarkInit, maxAniso, !isSoftwareGl);
    scene.add(assembly.root);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycaster strictly targeting layer 1 hit proxies
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointerNdc = new THREE.Vector2();
    const hitProxies = Object.values(assembly.components).map((c) => c.hitProxy);

    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverTime = 0;

    const getComponentAtEvent = (ev: PointerEvent): SuperhetComponentId | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxies, false);
      if (hits.length === 0) return null;
      return (hits[0].object.userData.componentId as SuperhetComponentId) ?? null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
      renderer.domElement.style.cursor = 'grabbing';
    };

    const onPointerMove = (ev: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;
      const cid = getComponentAtEvent(ev);
      if (cid !== hoveredRef.current) {
        setHoveredId(cid);
      }
      renderer.domElement.style.cursor = cid ? 'pointer' : 'grab';
    };

    const onPointerUp = (ev: PointerEvent) => {
      renderer.domElement.style.cursor = hoveredRef.current ? 'pointer' : 'grab';
      const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      if (dist < 6) {
        const cid = getComponentAtEvent(ev);
        if (cid) {
          onSelectRef.current(cid);
        }
      }
    };

    const onControlStart = () => {
      resetCamFlagRef.current = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    controls.addEventListener('start', onControlStart);

    // ResizeObserver keeps camera crisp on any viewport / drawer toggle
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(240, Math.floor(entry.contentRect.width));
      const h = Math.max(220, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      wakeRenderRef.current?.();
    });
    resizeObserver.observe(container);

    // Animation loop with software-WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    let curExplode = explodedRef.current;
    let flowPhase = 0;
    let lastTickMs = performance.now();
    let activeTheme = isDarkInit;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const updateLabelPositions = (w: number, h: number) => {
      for (const meta of SUPERHET_COMPONENTS) {
        const el = labelRefs.current[meta.id];
        if (!el) continue;
        if (!showLabelsRef.current) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        const comp = assembly.components[meta.id];
        _vec3.copy(comp.labelAnchor).add(comp.group.position).project(camera);
        if (_vec3.z > 1 || _vec3.z < -1) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        const rawPx = (_vec3.x * 0.5 + 0.5) * w;
        const rawPy = (-_vec3.y * 0.5 + 0.5) * h;
        const px = Math.max(46, Math.min(w - 46, rawPx));
        const py = Math.max(58, Math.min(h - 14, rawPy));
        el.style.transform = `translate(-50%, -100%) translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
        el.style.opacity = '1';
        el.style.pointerEvents = 'auto';
      }
    };

    const renderFrame = (dt: number) => {
      // Dynamic light/dark background sync
      const wantDark = themeRef.current === 'dark';
      if (wantDark !== activeTheme) {
        activeTheme = wantDark;
        const c = wantDark ? 0x0f172a : 0xeff6fc;
        (scene.background as THREE.Color).setHex(c);
        if (scene.fog instanceof THREE.Fog) scene.fog.color.setHex(c);
        floorMat.color.setHex(c);
        hemi.intensity = wantDark ? 0.92 : 1.08;
      }

      // Smooth camera reset damping
      if (resetCamFlagRef.current) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 6.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 6.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 6.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 6.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 6.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 6.5, dt);
        if (camera.position.distanceTo(_targetCamPos) < 0.03) {
          camera.position.copy(_targetCamPos);
          controls.target.copy(_targetLookAt);
          resetCamFlagRef.current = false;
        }
      }
      controls.update();

      // Smooth exploded-view separation
      curExplode = THREE.MathUtils.damp(curExplode, explodedRef.current, 7.5, dt);
      if (Math.abs(curExplode - explodedRef.current) < 0.002) {
        curExplode = explodedRef.current;
      }
      assembly.pcbGroup.position.y = -0.18 * curExplode;
      assembly.chassisGroup.position.y = -0.55 * curExplode;
      assembly.rfCanLid.position.y = 1.03 + 0.92 * curExplode;

      const sel = selectedRef.current;
      const hov = hoveredRef.current;
      const dKind = demodVisualKindRef.current;
      assembly.demodVariants.envelope.visible = dKind === 'envelope';
      assembly.demodVariants.coherent.visible = dKind === 'coherent';
      assembly.demodVariants.discriminator.visible = dKind === 'discriminator';
      assembly.demodVariants.pll.visible = dKind === 'pll';

      for (const id of Object.keys(assembly.components) as SuperhetComponentId[]) {
        const comp = assembly.components[id];
        comp.group.position.copy(comp.basePos).addScaledVector(comp.explodeOffset, curExplode);
        const isSel = id === sel;
        const isHov = id === hov;
        const emIntensity = isSel ? 0.2 : isHov ? 0.12 : 0.0;
        const emColor = isSel ? 0x0ea5e9 : 0x94a3b8;
        for (const m of comp.materials) {
          m.emissive.setHex(emIntensity > 0 ? emColor : 0x000000);
          m.emissiveIntensity = emIntensity;
        }
      }

      // Signal paths visibility, highlighting & flowing pulses
      const pathVis = showPathsRef.current;
      if (animateFlowRef.current) {
        flowPhase = (flowPhase + dt * 0.42) % 1;
      }
      for (const p of assembly.paths) {
        const agcActive = p.kind !== 'agc' || agcEnabledRef.current;
        p.tube.visible = pathVis;
        const connectedToSelected = p.from === sel || p.to === sel;
        const tMat = p.tube.material as THREE.MeshStandardMaterial;
        tMat.emissiveIntensity = !agcActive
          ? 0.02
          : connectedToSelected
          ? 0.95
          : 0.18;
        tMat.opacity = agcActive ? (connectedToSelected ? 1.0 : 0.72) : 0.25;
        tMat.transparent = true;

        p.pulses.forEach((pulse, idx) => {
          pulse.visible = pathVis && agcActive && (animateFlowRef.current || connectedToSelected);
          if (!pulse.visible) return;
          const u = (flowPhase + idx / p.pulses.length) % 1;
          p.curve.getPointAt(u, _vec3);
          pulse.position.copy(_vec3);
          pulse.scale.setScalar(connectedToSelected ? 1.25 : 0.9);
        });
      }

      // Indicator LEDs (static brightness shift, never distracting blink)
      assembly.loIndicatorMat.emissiveIntensity = sel === 'local-oscillator' ? 1.5 : 0.85;
      assembly.agcIndicatorMat.emissiveIntensity = agcEnabledRef.current
        ? sel === 'agc-path'
          ? 1.5
          : 0.85
        : 0.08;

      renderer.render(scene, camera);
      updateLabelPositions(container.clientWidth, container.clientHeight);
    };

    const needsContinuousLoop = () =>
      animateFlowRef.current ||
      resetCamFlagRef.current ||
      Math.abs(curExplode - explodedRef.current) > 0.002;

    let loopScheduled = false;
    const scheduleNext = () => {
      if (disposed || loopScheduled) return;
      loopScheduled = true;
      const run = () => {
        loopScheduled = false;
        if (disposed) return;
        const now = performance.now();
        const dt = Math.min(0.08, Math.max(0.001, (now - lastTickMs) / 1000));
        lastTickMs = now;
        renderFrame(dt);
        if (needsContinuousLoop()) {
          if (isSoftwareGl) afterDraw(run);
          else frameId = requestAnimationFrame(run);
        }
      };
      if (isSoftwareGl) afterDraw(run);
      else frameId = requestAnimationFrame(run);
    };

    wakeRenderRef.current = () => {
      scheduleNext();
    };
    controls.addEventListener('change', () => {
      if (!needsContinuousLoop()) {
        scheduleNext();
      }
    });

    // Draw first frame immediately and kick off loop if flow animation active
    renderFrame(0.016);
    if (needsContinuousLoop()) scheduleNext();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      assembly.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      shadowTex.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      wakeRenderRef.current = null;
    };
  }, []);

  const handleResetCamera = () => {
    resetCamFlagRef.current = true;
    wakeRenderRef.current?.();
  };

  return (
    <div className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]/60">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Interactive 3D Superheterodyne Receiver
          </h2>
          <span className="text-[11px] text-[var(--text-muted)]">
            Drag to rotate · Scroll to zoom · Right-drag to pan · Click any block
          </span>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--text-secondary)] shrink-0">
          <span>fS = {(tunedCarrierHz / 1000).toFixed(1)}k</span>
          <span className="text-purple-600 dark:text-purple-400">
            fLO = {(loFreqHz / 1000).toFixed(1)}k ({injectionSide === 'high-side' ? 'H' : 'L'})
          </span>
          <span className="text-teal-600 dark:text-teal-400">
            fIF = {(ifFreqHz / 1000).toFixed(1)}k
          </span>
        </div>
      </div>

      {/* 3D Viewport Area (fits laptop screen comfortably without side cards covering center) */}
      <div className="relative h-[380px] sm:h-[430px] w-full overflow-hidden bg-[#eff6fc] dark:bg-[#0f172a]">
        {webglError ? (
          <div className="flex items-center justify-center h-full px-6 text-center text-sm text-[var(--text-secondary)]">
            {webglError}
          </div>
        ) : (
          <>
            <div ref={mountRef} className="w-full h-full" />

            {/* Projected HTML Labels Overlay (never uses backdrop-blur over WebGL) */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              {SUPERHET_COMPONENTS.map((meta) => {
                const isSel = meta.id === selectedComponent;
                return (
                  <button
                    key={meta.id}
                    type="button"
                    ref={(el) => {
                      labelRefs.current[meta.id] = el;
                    }}
                    onClick={() => onSelectComponent(meta.id)}
                    style={{ opacity: showLabels ? 1 : 0, left: 0, top: 0 }}
                    className={`absolute px-2 py-0.5 rounded text-[10px] font-semibold border shadow-sm whitespace-nowrap transition-colors cursor-pointer ${
                      isSel
                        ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                        : meta.id === 'agc-path'
                        ? 'bg-amber-50/95 dark:bg-amber-950/90 text-amber-800 dark:text-amber-200 border-amber-400'
                        : meta.id === 'local-oscillator'
                        ? 'bg-purple-50/95 dark:bg-purple-950/90 text-purple-800 dark:text-purple-200 border-purple-400'
                        : 'bg-white/95 dark:bg-slate-900/90 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {meta.id === 'detector'
                      ? `Demod · ${demodShortLabel}${demodCompatible ? '' : ' !'}`
                      : meta.shortLabel}
                  </button>
                );
              })}
            </div>

            {/* Minimal Bottom-Left Path Legend (solid translucent bg, zero blur) */}
            {showPaths && (
              <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-x-3 gap-y-1 rounded bg-white/90 dark:bg-slate-900/90 border border-[var(--border-hairline)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-1 rounded-sm bg-sky-600" /> RF
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-1 rounded-sm bg-purple-600" /> LO Branch
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-1 rounded-sm bg-teal-600" /> IF
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-1 rounded-sm bg-green-600" /> Audio
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-1 rounded-sm bg-amber-500" /> AGC Feedback
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Unified Bottom Control Bar (outside WebGL center, zero viewport occlusion) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-muted)]/60">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setExplodedAmount(0)}
              className={`px-2 py-1 rounded font-medium transition-colors ${
                explodedAmount < 0.05
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Normal
            </button>
            <button
              type="button"
              onClick={() => setExplodedAmount(1)}
              className={`px-2 py-1 rounded font-medium transition-colors ${
                explodedAmount > 0.95
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Exploded
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Explode</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={explodedAmount}
              onChange={(e) => setExplodedAmount(Number(e.target.value))}
              aria-label="Exploded view amount"
              className="w-24 accent-[var(--accent-primary)]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            {showLabels ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            <span>{showLabels ? 'Hide labels' : 'Show labels'}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPaths((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"
          >
            <GitBranch className="h-3 w-3" />
            <span>{showPaths ? 'Hide paths' : 'Show paths'}</span>
          </button>
          <button
            type="button"
            onClick={() => setAnimateFlow((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border transition-colors ${
              animateFlow
                ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-primary)] border-[var(--border-hairline)]'
            }`}
          >
            {animateFlow ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{animateFlow ? 'Pause flow' : 'Animate flow'}</span>
          </button>
          <button
            type="button"
            onClick={handleResetCamera}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset camera</span>
          </button>
        </div>
      </div>

      {/* Synchronized Component Quick-Selector Strip (keyboard/touch/a11y parity) */}
      <div className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)] mr-1">
          Inspect:
        </span>
        {SUPERHET_COMPONENTS.map((meta) => {
          const active = meta.id === selectedComponent;
          return (
            <button
              key={meta.id}
              type="button"
              data-testid={`superhet-3d-btn-${meta.id}`}
              aria-pressed={active}
              onClick={() => onSelectComponent(meta.id)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                active
                  ? 'bg-[var(--accent-primary)] text-white border-[var(--accent-primary)]'
                  : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--accent-primary)]/60 hover:text-[var(--text-primary)]'
              }`}
            >
              {meta.id === 'detector' ? `Demod (${demodShortLabel})` : meta.shortLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
}

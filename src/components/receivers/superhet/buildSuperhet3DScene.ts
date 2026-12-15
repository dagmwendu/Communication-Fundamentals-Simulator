import * as THREE from 'three';
import type { SuperhetComponentId } from './superhetTypes';

export interface SignalPathSpec {
  id: string;
  kind: 'rf' | 'lo' | 'if' | 'audio' | 'agc';
  from: SuperhetComponentId;
  to: SuperhetComponentId;
  curve: THREE.CatmullRomCurve3;
  tube: THREE.Mesh;
  baseColor: number;
  pulses: THREE.Mesh[];
}

export interface ComponentAssembly {
  id: SuperhetComponentId;
  group: THREE.Group;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  labelAnchor: THREE.Vector3;
  materials: THREE.MeshStandardMaterial[];
  hitProxy: THREE.Mesh;
}

export interface Superhet3DSceneHandle {
  root: THREE.Group;
  pcbGroup: THREE.Group;
  chassisGroup: THREE.Group;
  components: Record<SuperhetComponentId, ComponentAssembly>;
  paths: SignalPathSpec[];
  rfCanLid: THREE.Mesh;
  loIndicatorMat: THREE.MeshStandardMaterial;
  agcIndicatorMat: THREE.MeshStandardMaterial;
  demodVariants: Record<'envelope' | 'coherent' | 'discriminator' | 'pll', THREE.Group>;
  dispose: () => void;
}

function createPcbSilkscreenTexture(isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich solder-mask green-teal PCB surface
    ctx.fillStyle = isDark ? '#0b3b36' : '#0f5148';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle fiberglass weave grid
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let x = 0; x < canvas.width; x += 16) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }

    // Copper ground plane pours & trace art
    ctx.strokeStyle = 'rgba(56, 189, 148, 0.28)';
    ctx.lineWidth = 4;
    ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

    // Signal-section silkscreen divider lines
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(150, 120);
    ctx.lineTo(150, 460);
    ctx.moveTo(315, 120);
    ctx.lineTo(315, 460);
    ctx.moveTo(490, 120);
    ctx.lineTo(490, 460);
    ctx.moveTo(670, 120);
    ctx.lineTo(670, 460);
    ctx.moveTo(815, 120);
    ctx.lineTo(815, 460);
    ctx.stroke();
    ctx.setLineDash([]);

    // Silkscreen zone labels
    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ANT', 88, 456);
    ctx.fillText('RF PRESEL', 232, 456);
    ctx.fillText('MIXER', 402, 456);
    ctx.fillText('IF STRIP', 580, 456);
    ctx.fillText('DET', 742, 456);
    ctx.fillText('AUDIO / SPKR', 910, 456);

    // Upper LO zone & Lower AGC feedback zone labels
    ctx.fillStyle = 'rgba(216, 180, 254, 0.9)';
    ctx.fillText('LOCAL OSCILLATOR (LO)', 402, 58);

    ctx.fillStyle = 'rgba(252, 211, 77, 0.9)';
    ctx.font = 'bold 17px monospace';
    ctx.fillText('AGC FEEDBACK LOOP (CONTROL VOLTAGE)', 460, 492);

    // Corner mounting pad gold rings
    const pads = [
      [34, 34],
      [canvas.width - 34, 34],
      [34, canvas.height - 34],
      [canvas.width - 34, canvas.height - 34],
    ];
    for (const [px, py] of pads) {
      ctx.fillStyle = '#eab308';
      ctx.beginPath();
      ctx.arc(px, py, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#092421';
      ctx.beginPath();
      ctx.arc(px, py, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scattered micro SMD pad clusters
    ctx.fillStyle = 'rgba(234, 179, 8, 0.45)';
    for (let i = 0; i < 42; i++) {
      const px = 110 + ((i * 73) % 810);
      const py = 160 + ((i * 41) % 210);
      ctx.fillRect(px, py, 8, 5);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSpeakerConeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 256, 256);
    for (let r = 120; r >= 16; r -= 8) {
      ctx.strokeStyle = r % 16 === 0 ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.5)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(128, 128, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMat(
  color: number,
  roughness: number,
  metalness: number,
  extras?: Partial<THREE.MeshStandardMaterialParameters>,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    ...extras,
  });
}

function createCoilMesh(
  radius: number,
  height: number,
  turns: number,
  wireRadius: number,
  mat: THREE.Material,
): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  const segs = turns * 14;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(ang) * radius, t * height, Math.sin(ang) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.Mesh(new THREE.TubeGeometry(curve, segs, wireRadius, 6, false), mat);
}

export function buildSuperhet3DScene(
  isDark: boolean,
  maxAnisotropy: number,
  castShadow: boolean,
): Superhet3DSceneHandle {
  const root = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Shared materials
  const aluminumMat = track(makeMat(0xcbd5e1, 0.28, 0.85));
  const darkMetalMat = track(makeMat(0x334155, 0.42, 0.72));
  const brushedGoldMat = track(makeMat(0xd9a441, 0.25, 0.88));
  const copperMat = track(makeMat(0xc26d38, 0.3, 0.82));
  const ferriteMat = track(makeMat(0x1f2937, 0.78, 0.12));
  const plasticDarkMat = track(makeMat(0x111827, 0.6, 0.08));
  const ceramicYellowMat = track(makeMat(0xeab308, 0.38, 0.08));
  const ceramicBlueMat = track(makeMat(0x0284c7, 0.4, 0.08));
  const icBodyMat = track(makeMat(0x1e293b, 0.55, 0.12));
  const glassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    }),
  );

  // Chassis base (brushed aluminum tray + rubber feet)
  const chassisGroup = new THREE.Group();
  const chassisBase = new THREE.Mesh(track(new THREE.BoxGeometry(11.8, 0.36, 5.9)), darkMetalMat);
  chassisBase.position.set(0, -0.34, 0);
  chassisBase.receiveShadow = true;
  chassisBase.castShadow = castShadow;
  chassisGroup.add(chassisBase);

  const footGeo = track(new THREE.CylinderGeometry(0.28, 0.32, 0.18, 16));
  const footMat = track(makeMat(0x0f172a, 0.9, 0.02));
  for (const [fx, fz] of [
    [-5.3, -2.4],
    [5.3, -2.4],
    [-5.3, 2.4],
    [5.3, 2.4],
  ]) {
    const foot = new THREE.Mesh(footGeo, footMat);
    foot.position.set(fx, -0.61, fz);
    chassisGroup.add(foot);
  }
  root.add(chassisGroup);

  // Main PCB sitting flush on standoffs above chassis
  const pcbGroup = new THREE.Group();
  const pcbTex = track(createPcbSilkscreenTexture(isDark));
  pcbTex.anisotropy = Math.max(1, maxAnisotropy);
  const pcbTopMat = track(makeMat(0xffffff, 0.55, 0.08, { map: pcbTex }));
  const pcbEdgeMat = track(makeMat(0x0b3b36, 0.7, 0.05));
  const pcb = new THREE.Mesh(
    track(new THREE.BoxGeometry(11.2, 0.16, 5.4)),
    [pcbEdgeMat, pcbEdgeMat, pcbTopMat, pcbEdgeMat, pcbEdgeMat, pcbEdgeMat],
  );
  pcb.position.set(0, 0.08, 0);
  pcb.receiveShadow = true;
  pcb.castShadow = castShadow;
  pcbGroup.add(pcb);

  // Brass standoffs between chassis and PCB
  const standoffGeo = track(new THREE.CylinderGeometry(0.11, 0.11, 0.2, 6));
  for (const [sx, sz] of [
    [-5.2, -2.3],
    [5.2, -2.3],
    [-5.2, 2.3],
    [5.2, 2.3],
  ]) {
    const so = new THREE.Mesh(standoffGeo, brushedGoldMat);
    so.position.set(sx, -0.08, sz);
    pcbGroup.add(so);
  }
  root.add(pcbGroup);

  const registerComponent = (
    id: SuperhetComponentId,
    basePos: THREE.Vector3,
    explodeOffset: THREE.Vector3,
    labelAnchor: THREE.Vector3,
    proxySize: [number, number, number],
    proxyCenterY: number,
  ): {
    group: THREE.Group;
    mats: THREE.MeshStandardMaterial[];
    finalize: () => ComponentAssembly;
  } => {
    const group = new THREE.Group();
    group.position.copy(basePos);
    const mats: THREE.MeshStandardMaterial[] = [];

    const hitProxy = new THREE.Mesh(
      track(new THREE.BoxGeometry(...proxySize)),
      track(new THREE.MeshBasicMaterial({ visible: false })),
    );
    hitProxy.position.set(0, proxyCenterY, 0);
    hitProxy.userData.componentId = id;
    hitProxy.layers.set(1);
    group.add(hitProxy);

    root.add(group);
    return {
      group,
      mats,
      finalize: () => ({
        id,
        group,
        basePos: basePos.clone(),
        explodeOffset: explodeOffset.clone(),
        labelAnchor: labelAnchor.clone(),
        materials: mats,
        hitProxy,
      }),
    };
  };

  const trackCompMat = (c: ReturnType<typeof registerComponent>, m: THREE.MeshStandardMaterial) => {
    c.mats.push(m);
    return track(m);
  };

  const addShadows = (mesh: THREE.Mesh) => {
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  };

  // =========================================================================
  // 1. ANTENNA (Left edge, x = -4.6, z = 0.2)
  // =========================================================================
  const antC = registerComponent(
    'antenna',
    new THREE.Vector3(-4.65, 0.16, 0.15),
    new THREE.Vector3(-1.3, 0.75, 0),
    new THREE.Vector3(0.0, 2.38, 0.25),
    [1.1, 3.1, 1.1],
    1.5,
  );
  const antBaseMat = trackCompMat(antC, makeMat(0xd9a441, 0.28, 0.86));
  const antCollar = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.34, 0.22, 16)), antBaseMat));
  antCollar.position.y = 0.11;
  antC.group.add(antCollar);
  const antInsulator = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.22, 0.24, 16)), plasticDarkMat));
  antInsulator.position.y = 0.32;
  antC.group.add(antInsulator);
  const whipMat = trackCompMat(antC, makeMat(0xe2e8f0, 0.18, 0.92));
  const whipLower = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.08, 1.25, 12)), whipMat));
  whipLower.position.y = 1.05;
  antC.group.add(whipLower);
  const whipUpper = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.05, 1.2, 12)), whipMat));
  whipUpper.position.y = 2.25;
  antC.group.add(whipUpper);
  const tipMat = trackCompMat(antC, makeMat(0x0284c7, 0.25, 0.4, { emissive: 0x0369a1, emissiveIntensity: 0.35 }));
  const tipBall = new THREE.Mesh(track(new THREE.SphereGeometry(0.095, 16, 16)), tipMat);
  tipBall.position.y = 2.86;
  antC.group.add(tipBall);
  // Decorative received RF ring halos
  const ringMat = track(makeMat(0x38bdf8, 0.2, 0.2, { emissive: 0x0284c7, emissiveIntensity: 0.5, transparent: true, opacity: 0.45 }));
  for (const r of [0.32, 0.54]) {
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(r, 0.015, 8, 32)), ringMat);
    ring.position.y = 2.86;
    ring.rotation.x = Math.PI / 2;
    antC.group.add(ring);
  }

  // =========================================================================
  // 2. RF PRESELECTOR (x = -2.95, z = 0.15)
  // =========================================================================
  const rfC = registerComponent(
    'rf-preselector',
    new THREE.Vector3(-2.95, 0.16, 0.15),
    new THREE.Vector3(-0.6, 0.95, 0),
    new THREE.Vector3(0, 1.45, 0.15),
    [1.6, 1.5, 1.7],
    0.7,
  );
  const rfPlateMat = trackCompMat(rfC, makeMat(0x0e7490, 0.45, 0.35));
  const rfBase = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.45, 0.12, 1.5)), rfPlateMat));
  rfBase.position.y = 0.06;
  rfC.group.add(rfBase);
  // Open frame shield walls
  const shieldMat = trackCompMat(rfC, makeMat(0xcbd5e1, 0.3, 0.85, { transparent: true, opacity: 0.55 }));
  const rfFrame = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.88, 1.42)), shieldMat);
  rfFrame.position.y = 0.56;
  rfC.group.add(rfFrame);
  // Removable shield lid (lifts up in exploded mode!)
  const rfCanLid = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.46, 0.08, 1.5)), aluminumMat));
  rfCanLid.position.y = 1.03;
  rfC.group.add(rfCanLid);
  // Copper LC tuning coil inside
  const rfCoil = createCoilMesh(0.22, 0.55, 6, 0.032, copperMat);
  rfCoil.position.set(-0.3, 0.16, 0);
  rfC.group.add(rfCoil);
  // Ferrite slug
  const slug = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, 0.62, 12)), ferriteMat);
  slug.position.set(-0.3, 0.42, 0);
  rfC.group.add(slug);
  // Ganged variable capacitor rotor fins
  for (let i = 0; i < 6; i++) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.02, 0.46)), brushedGoldMat);
    fin.position.set(0.32, 0.22 + i * 0.09, 0);
    rfC.group.add(fin);
  }
  const capShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 12)), aluminumMat);
  capShaft.position.set(0.32, 0.56, 0);
  rfC.group.add(capShaft);

  // =========================================================================
  // 3. LOCAL OSCILLATOR (SEPARATE BRANCH behind Mixer! x = -1.0, z = -1.55)
  // =========================================================================
  const loC = registerComponent(
    'local-oscillator',
    new THREE.Vector3(-0.95, 0.16, -1.6),
    new THREE.Vector3(0, 1.15, -0.95),
    new THREE.Vector3(0, 1.32, -0.2),
    [1.8, 1.35, 1.25],
    0.62,
  );
  const loBaseMat = trackCompMat(loC, makeMat(0x6d28d9, 0.45, 0.35));
  const loBase = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.7, 0.12, 1.15)), loBaseMat));
  loBase.position.y = 0.06;
  loC.group.add(loBase);
  // Metallic crystal HC-49 canister
  const xtalMat = trackCompMat(loC, makeMat(0xe2e8f0, 0.18, 0.92));
  const xtalCan = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.55, 0.58, 0.28)), xtalMat));
  xtalCan.position.set(-0.4, 0.41, 0);
  loC.group.add(xtalCan);
  // Toroidal inductor
  const toroid = addShadows(new THREE.Mesh(track(new THREE.TorusGeometry(0.22, 0.09, 12, 24)), ferriteMat));
  toroid.position.set(0.38, 0.35, 0.05);
  toroid.rotation.x = Math.PI / 2;
  loC.group.add(toroid);
  const toroidWrap = new THREE.Mesh(track(new THREE.TorusGeometry(0.22, 0.105, 8, 14, Math.PI * 1.4)), copperMat);
  toroidWrap.position.set(0.38, 0.35, 0.05);
  toroidWrap.rotation.x = Math.PI / 2;
  loC.group.add(toroidWrap);
  // Tuning varactor knob / dial cap
  const loKnob = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.2, 0.24, 18)), darkMetalMat));
  loKnob.position.set(0.38, 0.65, 0.05);
  loC.group.add(loKnob);
  // LO active status LED
  const loIndicatorMat = track(
    makeMat(0xa855f7, 0.2, 0.1, { emissive: 0x9333ea, emissiveIntensity: 0.9 }),
  );
  const loLed = new THREE.Mesh(track(new THREE.SphereGeometry(0.08, 14, 14)), loIndicatorMat);
  loLed.position.set(-0.62, 0.22, 0.38);
  loC.group.add(loLed);

  // =========================================================================
  // 4. MIXER (x = -0.95, z = 0.15) — clearly receives RF (left) + LO (rear)!
  // =========================================================================
  const mixC = registerComponent(
    'mixer',
    new THREE.Vector3(-0.95, 0.16, 0.15),
    new THREE.Vector3(0, 0.85, 0),
    new THREE.Vector3(0, 1.05, 0.55),
    [1.45, 1.25, 1.4],
    0.58,
  );
  const mixBodyMat = trackCompMat(mixC, makeMat(0xbe185d, 0.38, 0.42));
  const mixCan = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.3, 0.66, 1.24)), mixBodyMat));
  mixCan.position.y = 0.33;
  mixC.group.add(mixCan);
  // Top metal shield & balun rings
  const mixTop = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.16, 0.08, 1.1)), aluminumMat));
  mixTop.position.y = 0.7;
  mixC.group.add(mixTop);
  for (const bx of [-0.32, 0.32]) {
    const balun = new THREE.Mesh(track(new THREE.TorusGeometry(0.14, 0.055, 8, 18)), ferriteMat);
    balun.position.set(bx, 0.82, 0);
    balun.rotation.x = Math.PI / 2;
    mixC.group.add(balun);
  }
  // Input port connectors: RF (left), LO (rear)
  const rfPort = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 12)), brushedGoldMat);
  rfPort.rotation.z = Math.PI / 2;
  rfPort.position.set(-0.7, 0.33, 0);
  mixC.group.add(rfPort);
  const loPort = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 12)), brushedGoldMat);
  loPort.rotation.x = Math.PI / 2;
  loPort.position.set(0, 0.33, -0.68);
  mixC.group.add(loPort);

  // =========================================================================
  // 5. IF FILTER & AMPLIFIER (x = 1.1, z = 0.15)
  // =========================================================================
  const ifC = registerComponent(
    'if-filter',
    new THREE.Vector3(1.15, 0.16, 0.15),
    new THREE.Vector3(0.5, 0.95, 0),
    new THREE.Vector3(0, 1.55, 0),
    [2.0, 1.45, 1.55],
    0.68,
  );
  const ifBaseMat = trackCompMat(ifC, makeMat(0x0f766e, 0.48, 0.32));
  const ifBase = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.9, 0.12, 1.42)), ifBaseMat));
  ifBase.position.y = 0.06;
  ifC.group.add(ifBase);
  // 3 classic rectangular IF transformer cans with colored tuning slugs
  for (let i = 0; i < 3; i++) {
    const cx = -0.58 + i * 0.58;
    const canMat = trackCompMat(ifC, makeMat(0xdbeafe, 0.28, 0.85));
    const can = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.86, 0.46)), canMat));
    can.position.set(cx, 0.55, -0.22);
    ifC.group.add(can);
    const slugMat = i === 1 ? ceramicBlueMat : ceramicYellowMat;
    const coreSlug = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 12)), slugMat);
    coreSlug.position.set(cx, 1.0, -0.22);
    ifC.group.add(coreSlug);
  }
  // IF Amplifier DIP-8 IC in front of the cans
  const ifIc = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 0.2, 0.42)), icBodyMat));
  ifIc.position.set(0, 0.22, 0.42);
  ifC.group.add(ifIc);
  for (let p = 0; p < 4; p++) {
    const px = -0.3 + p * 0.2;
    const pinF = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, 0.1, 0.09)), aluminumMat);
    pinF.position.set(px, 0.17, 0.65);
    const pinB = pinF.clone();
    pinB.position.z = 0.19;
    ifC.group.add(pinF, pinB);
  }

  // =========================================================================
  // 6. SELECTABLE DEMODULATOR SUBSYSTEM (x = 3.0, z = 0.15)
  // Swaps hardware module visually for Envelope, Coherent, Discriminator, PLL
  // =========================================================================
  const detC = registerComponent(
    'detector',
    new THREE.Vector3(3.0, 0.16, 0.15),
    new THREE.Vector3(0.95, 0.85, 0),
    new THREE.Vector3(0, 1.38, 0),
    [1.3, 1.25, 1.5],
    0.58,
  );
  const detBaseMat = trackCompMat(detC, makeMat(0xc2410c, 0.45, 0.3));
  const detBase = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.16, 0.12, 1.38)), detBaseMat));
  detBase.position.y = 0.06;
  detC.group.add(detBase);

  // Variant A: Envelope Detector (DO-35 diode + electrolytic cap + bleed resistor)
  const varEnvelope = new THREE.Group();
  const diodeBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.11, 0.56, 12)), glassMat);
  diodeBody.rotation.z = Math.PI / 2;
  diodeBody.position.set(0, 0.32, -0.3);
  varEnvelope.add(diodeBody);
  const diodeBand = new THREE.Mesh(track(new THREE.CylinderGeometry(0.115, 0.115, 0.1, 12)), plasticDarkMat);
  diodeBand.rotation.z = Math.PI / 2;
  diodeBand.position.set(0.15, 0.32, -0.3);
  varEnvelope.add(diodeBand);
  const capMat = trackCompMat(detC, makeMat(0x0369a1, 0.38, 0.25));
  const elecCap = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.22, 0.22, 0.62, 18)), capMat));
  elecCap.position.set(-0.22, 0.43, 0.26);
  varEnvelope.add(elecCap);
  const capTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 18)), aluminumMat);
  capTop.position.set(-0.22, 0.75, 0.26);
  varEnvelope.add(capTop);
  const resBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.08, 0.38, 12)), ceramicYellowMat);
  resBody.rotation.x = Math.PI / 2;
  resBody.position.set(0.28, 0.28, 0.26);
  varEnvelope.add(resBody);
  detC.group.add(varEnvelope);

  // Variant B: Coherent / Product / Squaring Detector (mixer can + BFO crystal + dual trimmer caps)
  const varCoherent = new THREE.Group();
  const cohMixMat = trackCompMat(detC, makeMat(0x6d28d9, 0.38, 0.42));
  const cohMix = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.46, 0.56)), cohMixMat));
  cohMix.position.set(-0.08, 0.35, 0.22);
  varCoherent.add(cohMix);
  const cohTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.66, 0.06, 0.46)), aluminumMat);
  cohTop.position.set(-0.08, 0.6, 0.22);
  varCoherent.add(cohTop);
  const bfoXtal = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.52, 0.24)), aluminumMat));
  bfoXtal.position.set(-0.24, 0.38, -0.36);
  varCoherent.add(bfoXtal);
  for (const cx of [0.22, 0.4]) {
    const trim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 12)), ceramicBlueMat);
    trim.position.set(cx, 0.2, -0.34);
    varCoherent.add(trim);
  }
  varCoherent.visible = false;
  detC.group.add(varCoherent);

  // Variant C: FM Discriminator / Slope RLC / PM Diff-Int (twin transformer cans + limiter IC + coil)
  const varDiscrim = new THREE.Group();
  for (let i = 0; i < 2; i++) {
    const cx = -0.28 + i * 0.56;
    const dCan = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.78, 0.42)), aluminumMat));
    dCan.position.set(cx, 0.51, -0.24);
    varDiscrim.add(dCan);
    const slugM = i === 0 ? ceramicBlueMat : ceramicYellowMat;
    const dSlug = new THREE.Mesh(track(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 12)), slugM);
    dSlug.position.set(cx, 0.92, -0.24);
    varDiscrim.add(dSlug);
  }
  const limIc = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.68, 0.2, 0.36)), icBodyMat));
  limIc.position.set(-0.14, 0.22, 0.36);
  varDiscrim.add(limIc);
  const slopeCoil = createCoilMesh(0.14, 0.42, 5, 0.025, copperMat);
  slopeCoil.position.set(0.36, 0.14, 0.34);
  varDiscrim.add(slopeCoil);
  varDiscrim.visible = false;
  detC.group.add(varDiscrim);

  // Variant D: PLL / Costas Loop Detector (loop IC + VCO toroid + lock LED + loop filter cap)
  const varPll = new THREE.Group();
  const pllIc = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.84, 0.24, 0.5)), icBodyMat));
  pllIc.position.set(-0.08, 0.24, 0.26);
  varPll.add(pllIc);
  const pllToroid = addShadows(new THREE.Mesh(track(new THREE.TorusGeometry(0.2, 0.085, 12, 22)), ferriteMat));
  pllToroid.position.set(-0.18, 0.3, -0.32);
  pllToroid.rotation.x = Math.PI / 2;
  varPll.add(pllToroid);
  const pllWrap = new THREE.Mesh(track(new THREE.TorusGeometry(0.2, 0.095, 8, 12, Math.PI * 1.4)), copperMat);
  pllWrap.position.set(-0.18, 0.3, -0.32);
  pllWrap.rotation.x = Math.PI / 2;
  varPll.add(pllWrap);
  const pllCap = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.14, 0.44, 16)), ceramicBlueMat));
  pllCap.position.set(0.34, 0.34, -0.3);
  varPll.add(pllCap);
  const pllLedMat = track(makeMat(0x22c55e, 0.2, 0.1, { emissive: 0x16a34a, emissiveIntensity: 0.9 }));
  const pllLed = new THREE.Mesh(track(new THREE.SphereGeometry(0.075, 12, 12)), pllLedMat);
  pllLed.position.set(0.4, 0.22, 0.34);
  varPll.add(pllLed);
  varPll.visible = false;
  detC.group.add(varPll);

  const demodVariants = {
    envelope: varEnvelope,
    coherent: varCoherent,
    discriminator: varDiscrim,
    pll: varPll,
  };

  // =========================================================================
  // 7. AUDIO AMPLIFIER & SPEAKER (x = 4.55, z = 0.15)
  // =========================================================================
  const audC = registerComponent(
    'audio-amp',
    new THREE.Vector3(4.55, 0.16, 0.15),
    new THREE.Vector3(1.5, 0.75, 0),
    new THREE.Vector3(0, 1.85, 0),
    [1.6, 1.8, 2.0],
    0.85,
  );
  const audBaseMat = trackCompMat(audC, makeMat(0x15803d, 0.45, 0.3));
  const audBase = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(1.48, 0.12, 1.85)), audBaseMat));
  audBase.position.y = 0.06;
  audC.group.add(audBase);
  // Audio amp finned heatsink
  const hsBase = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 0.56, 0.58)), plasticDarkMat));
  hsBase.position.set(-0.42, 0.4, -0.5);
  audC.group.add(hsBase);
  for (let f = 0; f < 4; f++) {
    const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, 0.56, 0.18)), darkMetalMat);
    fin.position.set(-0.58 + f * 0.11, 0.4, -0.78);
    audC.group.add(fin);
  }
  // Dynamic Loudspeaker cabinet tilted slightly upward
  const spkrGroup = new THREE.Group();
  spkrGroup.position.set(0.1, 0.82, 0.25);
  const spkrFrame = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.68, 0.52, 0.42, 24)), darkMetalMat));
  spkrFrame.rotation.z = -Math.PI / 2;
  spkrGroup.add(spkrFrame);
  const coneTex = track(createSpeakerConeTexture());
  coneTex.anisotropy = Math.max(1, maxAnisotropy);
  const coneMat = trackCompMat(audC, makeMat(0xffffff, 0.72, 0.05, { map: coneTex }));
  const spkrCone = new THREE.Mesh(track(new THREE.ConeGeometry(0.58, 0.24, 24)), coneMat);
  spkrCone.rotation.z = Math.PI / 2;
  spkrCone.position.x = 0.14;
  spkrGroup.add(spkrCone);
  const dustCap = new THREE.Mesh(track(new THREE.SphereGeometry(0.16, 16, 12)), plasticDarkMat);
  dustCap.scale.set(0.55, 1, 1);
  dustCap.position.x = 0.24;
  spkrGroup.add(dustCap);
  const spkrMagnet = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.32, 0.26, 18)), copperMat);
  spkrMagnet.rotation.z = Math.PI / 2;
  spkrMagnet.position.x = -0.28;
  spkrGroup.add(spkrMagnet);
  audC.group.add(spkrGroup);

  // =========================================================================
  // 8. AGC CONTROL PATH MODULE (Feedback loop! x = 0.9, z = 1.78)
  // =========================================================================
  const agcC = registerComponent(
    'agc-path',
    new THREE.Vector3(0.9, 0.16, 1.78),
    new THREE.Vector3(0, 0.8, 0.95),
    new THREE.Vector3(0, 0.35, 0.72),
    [2.6, 0.85, 0.95],
    0.42,
  );
  const agcBaseMat = trackCompMat(agcC, makeMat(0xb45309, 0.42, 0.36));
  const agcBase = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(2.35, 0.14, 0.82)), agcBaseMat));
  agcBase.position.y = 0.07;
  agcC.group.add(agcBase);
  // Loop filter IC + smoothing capacitor + control potentiometer
  const agcIc = addShadows(new THREE.Mesh(track(new THREE.BoxGeometry(0.7, 0.22, 0.42)), icBodyMat));
  agcIc.position.set(-0.52, 0.25, 0);
  agcC.group.add(agcIc);
  const agcCap = addShadows(new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.18, 0.45, 16)), ceramicYellowMat));
  agcCap.position.set(0.25, 0.36, 0);
  agcC.group.add(agcCap);
  const agcIndicatorMat = track(
    makeMat(0xf59e0b, 0.2, 0.1, { emissive: 0xd97706, emissiveIntensity: 0.9 }),
  );
  const agcLed = new THREE.Mesh(track(new THREE.SphereGeometry(0.08, 12, 12)), agcIndicatorMat);
  agcLed.position.set(0.85, 0.24, 0);
  agcC.group.add(agcLed);

  const components: Record<SuperhetComponentId, ComponentAssembly> = {
    antenna: antC.finalize(),
    'rf-preselector': rfC.finalize(),
    'local-oscillator': loC.finalize(),
    mixer: mixC.finalize(),
    'if-filter': ifC.finalize(),
    detector: detC.finalize(),
    'audio-amp': audC.finalize(),
    'agc-path': agcC.finalize(),
  };

  // =========================================================================
  // Signal Paths (distinct colors for RF, LO, IF, Audio, and Amber AGC loop)
  // =========================================================================
  const paths: SignalPathSpec[] = [];
  const makePath = (
    id: string,
    kind: SignalPathSpec['kind'],
    from: SuperhetComponentId,
    to: SuperhetComponentId,
    points: THREE.Vector3[],
    radius: number,
    baseColor: number,
    pulseCount: number,
  ) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeMat = track(
      makeMat(baseColor, 0.3, 0.25, { emissive: baseColor, emissiveIntensity: 0.22 }),
    );
    const tube = new THREE.Mesh(track(new THREE.TubeGeometry(curve, 32, radius, 8, false)), tubeMat);
    root.add(tube);

    const pulseGeo = track(new THREE.SphereGeometry(radius * 2.15, 10, 10));
    const pulseMat = track(
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    const pulses: THREE.Mesh[] = [];
    for (let i = 0; i < pulseCount; i++) {
      const m = new THREE.Mesh(pulseGeo, pulseMat);
      root.add(m);
      pulses.push(m);
    }

    paths.push({ id, kind, from, to, curve, tube, baseColor, pulses });
  };

  makePath(
    'p-ant-rf',
    'rf',
    'antenna',
    'rf-preselector',
    [new THREE.Vector3(-4.4, 0.36, 0.15), new THREE.Vector3(-3.7, 0.36, 0.15)],
    0.048,
    0x0284c7,
    2,
  );
  makePath(
    'p-rf-mix',
    'rf',
    'rf-preselector',
    'mixer',
    [new THREE.Vector3(-2.22, 0.36, 0.15), new THREE.Vector3(-1.62, 0.36, 0.15)],
    0.048,
    0x06b6d4,
    2,
  );
  // SEPARATE LO branch feeding Mixer from the rear!
  makePath(
    'p-lo-mix',
    'lo',
    'local-oscillator',
    'mixer',
    [
      new THREE.Vector3(-0.95, 0.36, -1.02),
      new THREE.Vector3(-0.95, 0.44, -0.78),
      new THREE.Vector3(-0.95, 0.36, -0.5),
    ],
    0.052,
    0xa855f7,
    2,
  );
  makePath(
    'p-mix-if',
    'if',
    'mixer',
    'if-filter',
    [new THREE.Vector3(-0.28, 0.36, 0.15), new THREE.Vector3(0.22, 0.36, 0.15)],
    0.05,
    0x14b8a6,
    2,
  );
  makePath(
    'p-if-det',
    'if',
    'if-filter',
    'detector',
    [new THREE.Vector3(2.1, 0.36, 0.15), new THREE.Vector3(2.5, 0.36, 0.15)],
    0.05,
    0x14b8a6,
    2,
  );
  makePath(
    'p-det-aud',
    'audio',
    'detector',
    'audio-amp',
    [new THREE.Vector3(3.52, 0.36, 0.15), new THREE.Vector3(3.85, 0.36, 0.15)],
    0.05,
    0x22c55e,
    2,
  );
  // Distinct AMBER AGC Feedback Control Loop (Detector -> AGC Loop -> IF Amp & RF Preselector!)
  makePath(
    'p-det-agc',
    'agc',
    'detector',
    'agc-path',
    [
      new THREE.Vector3(3.0, 0.32, 0.8),
      new THREE.Vector3(2.95, 0.32, 1.78),
      new THREE.Vector3(2.08, 0.32, 1.78),
    ],
    0.04,
    0xf59e0b,
    2,
  );
  makePath(
    'p-agc-if',
    'agc',
    'agc-path',
    'if-filter',
    [
      new THREE.Vector3(1.15, 0.32, 1.38),
      new THREE.Vector3(1.15, 0.32, 0.88),
    ],
    0.038,
    0xf59e0b,
    2,
  );
  makePath(
    'p-agc-rf',
    'agc',
    'agc-path',
    'rf-preselector',
    [
      new THREE.Vector3(-0.28, 0.32, 1.78),
      new THREE.Vector3(-2.95, 0.32, 1.78),
      new THREE.Vector3(-2.95, 0.32, 0.9),
    ],
    0.038,
    0xf59e0b,
    3,
  );

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return {
    root,
    pcbGroup,
    chassisGroup,
    components,
    paths,
    rfCanLid,
    loIndicatorMat,
    agcIndicatorMat,
    demodVariants,
    dispose,
  };
}

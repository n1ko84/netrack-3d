import * as THREE from 'three';

/**
 * Procedural 3D Homelab & Networking Hardware Builder.
 * Supports two full visual styles:
 *  - 'pop': Cel-shaded MeshToonMaterial + bold black ink EdgesGeometry outlines + comic speech-bubble labels
 *  - 'minimal': Architectural matte light ceramic/anodized hardware + sleek Swiss minimal HUD pills
 */

let cachedToonGradient = null;

function getToonGradientMap() {
  if (cachedToonGradient) return cachedToonGradient;
  const colors = new Uint8Array([
    105, 105, 105, 255,
    190, 190, 190, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(colors, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  cachedToonGradient = tex;
  return tex;
}

export function createNodeLabelSprite(node, vlanColor = '#38bdf8', visualStyle = 'pop') {
  const canvas = document.createElement('canvas');
  canvas.width = 520;
  canvas.height = 156;
  const ctx = canvas.getContext('2d');
  const isOffline = node.status === 'offline';

  if (visualStyle === 'pop') {
    // Hard black offset comic shadow
    ctx.fillStyle = '#111111';
    ctx.beginPath();
    ctx.roundRect(22, 22, 476, 114, 14);
    ctx.fill();

    // Crisp white comic bubble card
    ctx.fillStyle = isOffline ? '#ffe4e6' : '#ffffff';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(12, 12, 476, 114, 14);
    ctx.fill();
    ctx.stroke();

    // Bold left VLAN pop stripe
    ctx.fillStyle = isOffline ? '#ff2e4c' : vlanColor;
    ctx.fillRect(16, 16, 26, 106);
    ctx.fillStyle = '#111111';
    ctx.fillRect(42, 16, 5, 106);

    // Status comic dot
    ctx.fillStyle = isOffline ? '#ff2e4c' : '#80ff00';
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(74, 52, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#111111';
    ctx.font = 'bold 34px "Space Grotesk", "JetBrains Mono", sans-serif';
    ctx.fillText((node.name || 'device').slice(0, 17), 98, 64);

    ctx.fillStyle = isOffline ? '#be123c' : '#0055cc';
    ctx.font = '700 26px "JetBrains Mono", monospace';
    ctx.fillText(node.ip || '0.0.0.0', 64, 106);

    if (isOffline) {
      ctx.fillStyle = '#ff2e4c';
      ctx.font = '900 22px "Space Grotesk", sans-serif';
      ctx.fillText('DOWN!', 372, 106);
    }
  } else {
    // Architectural Swiss Minimal floating card
    ctx.fillStyle = 'rgba(24, 24, 27, 0.08)';
    ctx.beginPath();
    ctx.roundRect(18, 22, 484, 116, 20);
    ctx.fill();

    ctx.fillStyle = isOffline ? '#fef2f2' : '#ffffff';
    ctx.strokeStyle = isOffline ? '#fca5a5' : '#d4d4d8';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(14, 14, 484, 116, 20);
    ctx.fill();
    ctx.stroke();

    // Subtle VLAN dot
    ctx.fillStyle = isOffline ? '#dc2626' : vlanColor;
    ctx.beginPath();
    ctx.arc(48, 56, 9, 0, Math.PI * 2);
    ctx.fill();

    // Crisp charcoal hostname
    ctx.fillStyle = '#18181b';
    ctx.font = '600 32px "Inter", sans-serif';
    ctx.fillText((node.name || 'device').slice(0, 18), 72, 67);

    // Muted mono IP
    ctx.fillStyle = isOffline ? '#dc2626' : '#52525b';
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillText(node.ip || '0.0.0.0', 72, 105);

    if (isOffline) {
      ctx.fillStyle = '#dc2626';
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.fillText('OFFLINE', 376, 105);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    fog: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.22, 0.66, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function addComicInkOutlines(root) {
  const inkMat = new THREE.LineBasicMaterial({ color: 0x111111 });
  const targets = [];
  root.traverse((child) => {
    if (child.isMesh && !child.userData.noOutline && !child.userData.isHitProxy) {
      targets.push(child);
    }
  });
  for (const mesh of targets) {
    const edges = new THREE.EdgesGeometry(mesh.geometry, 24);
    const lines = new THREE.LineSegments(edges, inkMat);
    lines.userData.isInkEdge = true;
    mesh.add(lines);
  }
}

export function buildHardwareDevice(node, vlanColor = '#38bdf8', showVlanRing = true, visualStyle = 'pop') {
  const root = new THREE.Group();
  root.userData.nodeId = node.id;
  const leds = [];
  const animatedParts = [];

  const isPop = visualStyle === 'pop';
  const isOffline = node.status === 'offline';
  const accentHex = isOffline ? '#dc2626' : vlanColor;
  const gradMap = isPop ? getToonGradientMap() : null;

  const makeMat = (minHex, popHex, opts = {}) => {
    const color = isOffline ? 0xd4d4d8 : isPop ? popHex : minHex;
    if (isPop) {
      return new THREE.MeshToonMaterial({
        color,
        gradientMap: gradMap,
      });
    }
    // Dieter Rams / Architectural matte ceramic & anodized aluminum
    return new THREE.MeshStandardMaterial({
      color,
      metalness: opts.metalness ?? 0.14,
      roughness: opts.roughness ?? 0.62,
    });
  };

  const brushedMetal = makeMat(0xd4d4d8, 0xffffff, { metalness: 0.35, roughness: 0.38 });

  const makeLed = (colorHex, size = 0.045) => {
    const mat = new THREE.MeshStandardMaterial({
      color: isOffline ? 0xdc2626 : colorHex,
      emissive: isOffline ? 0x991b1b : colorHex,
      emissiveIntensity: isOffline ? 0.3 : isPop ? 1.1 : 0.75,
      roughness: 0.3,
    });
    const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat);
    m.userData.noOutline = true;
    leds.push({ mesh: m, baseColor: colorHex, phase: Math.random() * Math.PI * 2 });
    return m;
  };

  let labelY = 1.65;

  if (node.type === 'isp') {
    const globe = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.64, 1),
      new THREE.MeshBasicMaterial({
        color: isPop ? 0x111111 : 0x71717a,
        wireframe: true,
      }),
    );
    globe.position.y = 0.88;
    globe.userData.noOutline = true;
    root.add(globe);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.46, 20, 20),
      makeMat(0xfafaf9, 0xffe600, { roughness: 0.45 }),
    );
    core.position.y = 0.88;
    core.userData.noOutline = true;
    root.add(core);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.036, 12, 40),
      makeMat(0x27272a, 0xff2e88, { roughness: 0.4 }),
    );
    ring.rotation.x = Math.PI * 0.42;
    ring.position.y = 0.88;
    ring.userData.noOutline = true;
    root.add(ring);

    animatedParts.push((t) => {
      globe.rotation.y = t * 0.45;
      ring.rotation.z = -t * 0.6;
    });
    labelY = 2.02;
  } else if (node.type === 'router') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.44, 1.05), makeMat(0xfafafa, 0x00d4ff));
    body.position.y = 0.28;
    root.add(body);

    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.34, 0.06), makeMat(0x27272a, 0x111827));
    frontPlate.position.set(0, 0.28, 0.52);
    root.add(frontPlate);

    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.05, 0.07), makeMat(0xd97706, 0xffe600));
    strip.position.set(0, 0.44, 0.52);
    root.add(strip);

    const portMat = makeMat(0x52525b, 0xffffff);
    for (let i = 0; i < 5; i++) {
      const port = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.04), portMat);
      port.position.set(-0.5 + i * 0.24, 0.23, 0.55);
      port.userData.noOutline = true;
      root.add(port);
      const led = makeLed(i === 0 ? (isPop ? 0xff2e88 : 0xd97706) : (isPop ? 0x80ff00 : 0x10b981), 0.042);
      led.position.set(-0.5 + i * 0.24, 0.33, 0.56);
      root.add(led);
    }

    [-0.62, 0.62].forEach((ax) => {
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 0.95, 10), makeMat(0x3f3f46, 0x111111));
      ant.position.set(ax, 0.82, -0.38);
      ant.rotation.z = ax < 0 ? 0.14 : -0.14;
      root.add(ant);
    });
    labelY = 1.75;
  } else if (node.type === 'switch') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.38, 1.0), makeMat(0xe4e4e7, 0x2563eb));
    body.position.y = 0.24;
    root.add(body);

    [-1.12, 1.12].forEach((ex) => {
      const ear = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.08), makeMat(0x27272a, 0xffe600));
      ear.position.set(ex, 0.24, 0.48);
      root.add(ear);
    });

    const portMat = makeMat(0x27272a, 0x111111);
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.04), portMat);
      p.position.set(-0.82 + i * 0.18, 0.2, 0.5);
      p.userData.noOutline = true;
      root.add(p);
      const led = makeLed(i % 2 === 0 ? (isPop ? 0x80ff00 : 0x10b981) : (isPop ? 0xffe600 : 0x0284c7), 0.036);
      led.position.set(-0.82 + i * 0.18, 0.3, 0.51);
      root.add(led);
    }

    for (let j = 0; j < 2; j++) {
      const sfp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.12, 0.05), makeMat(0x71717a, 0xffffff));
      sfp.position.set(0.68 + j * 0.22, 0.22, 0.5);
      sfp.userData.noOutline = true;
      root.add(sfp);
      const sfpLed = makeLed(isPop ? 0xff2e88 : 0x0284c7, 0.04);
      sfpLed.position.set(0.68 + j * 0.22, 0.32, 0.51);
      root.add(sfpLed);
    }
    labelY = 1.48;
  } else if (node.type === 'proxmox') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.88, 1.35), makeMat(0x27272a, 0xff6b00));
    body.position.y = 0.48;
    root.add(body);

    const pveBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.06, 0.05), makeMat(0xea580c, 0xffe600));
    pveBar.position.set(0, 0.84, 0.67);
    root.add(pveBar);

    const bayMat = makeMat(0x3f3f46, 0xfff8e1);
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 2; col++) {
        const bay = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.26, 0.06), bayMat);
        bay.position.set(-0.42 + col * 0.72, 0.28 + row * 0.32, 0.67);
        root.add(bay);
        const led = makeLed(isPop ? 0x00d4ff : 0x10b981, 0.044);
        led.position.set(-0.66 + col * 0.72, 0.28 + row * 0.32, 0.71);
        root.add(led);
      }
    }

    const pwr = makeLed(isPop ? 0x80ff00 : 0x10b981, 0.072);
    pwr.position.set(0.68, 0.6, 0.69);
    root.add(pwr);
    labelY = 1.78;
  } else if (node.type === 'pihole') {
    const caseBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 0.88), makeMat(0x27272a, 0x111111));
    caseBase.position.y = 0.09;
    root.add(caseBase);

    const pcb = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.09, 0.78), makeMat(0x16a34a, 0x22e568));
    pcb.position.y = 0.21;
    root.add(pcb);

    const heatsink = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.32), makeMat(0x18181b, 0xff2e88));
    heatsink.position.set(-0.1, 0.34, 0.02);
    root.add(heatsink);

    for (let i = 0; i < 3; i++) {
      const port = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, 0.18), brushedMetal);
      port.position.set(0.44, 0.32, -0.24 + i * 0.24);
      root.add(port);
    }

    const gpio = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.08), makeMat(0xd4a017, 0xffe600));
    gpio.position.set(-0.14, 0.29, -0.29);
    root.add(gpio);

    const redLed = makeLed(0xef4444, 0.05);
    redLed.position.set(-0.42, 0.28, 0.28);
    root.add(redLed);
    const grnLed = makeLed(0x10b981, 0.05);
    grnLed.position.set(-0.3, 0.28, 0.28);
    root.add(grnLed);
    labelY = 1.44;
  } else if (node.type === 'nas') {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.12, 1.15), makeMat(0xe4e4e7, 0x9333ea));
    tower.position.y = 0.6;
    root.add(tower);

    const bayMat = makeMat(0x3f3f46, 0xffffff);
    for (let i = 0; i < 4; i++) {
      const sled = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.76, 0.06), bayMat);
      sled.position.set(-0.36 + i * 0.24, 0.56, 0.57);
      root.add(sled);
      const led = makeLed(isPop ? 0xff2e88 : 0x7c3aed, 0.044);
      led.position.set(-0.36 + i * 0.24, 0.9, 0.6);
      root.add(led);
    }

    const lcd = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.15, 0.05), makeMat(0x18181b, 0xffe600));
    lcd.position.set(0, 1.04, 0.58);
    root.add(lcd);
    labelY = 1.94;
  } else if (node.type === 'ap') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.76, 0.2, 32), makeMat(0xffffff, 0xffffff));
    disc.position.y = 0.14;
    root.add(disc);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 12, 36), makeMat(0x0284c7, 0xff2e88));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.25;
    ring.userData.noOutline = true;
    root.add(ring);

    const signalRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.018, 8, 36),
      new THREE.MeshBasicMaterial({ color: isPop ? '#ff2e88' : '#71717a', transparent: true, opacity: 0.45 }),
    );
    signalRing.rotation.x = Math.PI / 2;
    signalRing.position.y = 0.32;
    signalRing.userData.noOutline = true;
    root.add(signalRing);

    animatedParts.push((t) => {
      const s = 0.85 + ((t * 0.55) % 0.65);
      signalRing.scale.set(s, s, 1);
      signalRing.material.opacity = isOffline ? 0 : Math.max(0, 0.55 - ((t * 0.55) % 0.65) * 0.85);
    });
    labelY = 1.44;
  } else {
    const monitorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.82, 0.09), makeMat(0xfafafa, 0xffffff));
    monitorFrame.position.set(-0.18, 0.72, -0.1);
    root.add(monitorFrame);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 0.68), makeMat(0x18181b, 0x00d4ff));
    screen.position.set(-0.18, 0.72, -0.04);
    screen.userData.noOutline = true;
    root.add(screen);

    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.34, 0.12), makeMat(0xd4d4d8, 0x111111));
    stand.position.set(-0.18, 0.22, -0.14);
    root.add(stand);

    const standFoot = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.06, 0.36), makeMat(0xd4d4d8, 0xffe600));
    standFoot.position.set(-0.18, 0.05, -0.1);
    root.add(standFoot);

    const pcTower = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.86, 0.78), makeMat(0x27272a, 0xff2e88));
    pcTower.position.set(0.76, 0.45, -0.04);
    root.add(pcTower);

    const rgbStrip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), makeMat(0x059669, 0xffe600));
    rgbStrip.position.set(0.76, 0.45, 0.36);
    root.add(rgbStrip);

    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.06, 0.3), makeMat(0xe4e4e7, 0xffe600));
    kb.position.set(-0.18, 0.06, 0.42);
    root.add(kb);
    labelY = 1.78;
  }

  if (isPop) {
    addComicInkOutlines(root);
  }

  // VLAN halo ring underneath every node
  const vlanRing = new THREE.Mesh(
    new THREE.RingGeometry(0.96, isPop ? 1.12 : 1.05, 36),
    new THREE.MeshBasicMaterial({
      color: isOffline ? '#dc2626' : vlanColor,
      side: THREE.DoubleSide,
      transparent: !isPop,
      opacity: isPop ? (showVlanRing ? 1 : 0.22) : showVlanRing ? 0.55 : 0.14,
    }),
  );
  vlanRing.rotation.x = -Math.PI / 2;
  vlanRing.position.y = 0.025;
  vlanRing.userData.noOutline = true;
  root.add(vlanRing);

  if (isPop && showVlanRing) {
    const outerInk = new THREE.Mesh(
      new THREE.RingGeometry(1.12, 1.17, 36),
      new THREE.MeshBasicMaterial({ color: 0x111111, side: THREE.DoubleSide }),
    );
    outerInk.rotation.x = -Math.PI / 2;
    outerInk.position.y = 0.022;
    outerInk.userData.noOutline = true;
    root.add(outerInk);
  }

  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 1.5, 1.6),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitProxy.position.y = 0.65;
  hitProxy.userData.nodeId = node.id;
  hitProxy.userData.isHitProxy = true;
  root.add(hitProxy);

  const label = createNodeLabelSprite(node, vlanColor, visualStyle);
  label.position.set(0, labelY + 0.22, 0);
  root.add(label);

  root.userData.leds = leds;
  root.userData.animatedParts = animatedParts;
  root.userData.hitProxy = hitProxy;

  return root;
}

import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildHardwareDevice } from '../three/hardwareModels';

const CAMERA_PRESETS = {
  iso: { pos: new THREE.Vector3(8.5, 7.6, 10.6), target: new THREE.Vector3(0, 0.4, 0.6) },
  top: { pos: new THREE.Vector3(0, 14.5, 0.1), target: new THREE.Vector3(0, 0, 0.6) },
  front: { pos: new THREE.Vector3(0, 3.8, 12.6), target: new THREE.Vector3(0, 0.6, 0.2) },
  rack: { pos: new THREE.Vector3(-6.2, 4.4, 9.8), target: new THREE.Vector3(0, 0.5, 1.4) },
};

function disposeSubtree(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        for (const val of Object.values(m)) {
          if (val && val.isTexture) val.dispose();
        }
        m.dispose();
      }
    }
  });
}

const TopologyViewport3D = forwardRef(function TopologyViewport3D(
  {
    nodes,
    links,
    vlans,
    selectedNodeId,
    visualStyle = 'pop', // 'pop' | 'noc'
    interactionMode, // 'select' | 'move' | 'link'
    linkSourceId,
    showVlanRings,
    animatePackets,
    activeTrace, // { id, hops: [...], linkIds: [...] }
    onSelectNode,
    onMoveNode,
    onLinkNodes,
  },
  ref,
) {
  const containerRef = useRef(null);
  const engineRef = useRef(null);

  // Keep latest callbacks & mode accessible inside DOM pointer handlers without recreating renderer
  const stateRef = useRef({
    interactionMode,
    linkSourceId,
    onSelectNode,
    onMoveNode,
    onLinkNodes,
    animatePackets,
  });

  useEffect(() => {
    stateRef.current = {
      interactionMode,
      linkSourceId,
      onSelectNode,
      onMoveNode,
      onLinkNodes,
      animatePackets,
    };
  }, [interactionMode, linkSourceId, onSelectNode, onMoveNode, onLinkNodes, animatePackets]);

  useImperativeHandle(ref, () => ({
    snapCamera(presetKey) {
      const engine = engineRef.current;
      const preset = CAMERA_PRESETS[presetKey];
      if (!engine || !preset) return;
      engine.camLerp = {
        pos: preset.pos.clone(),
        target: preset.target.clone(),
      };
    },
    capturePng() {
      const engine = engineRef.current;
      if (!engine) return null;
      engine.renderer.render(engine.scene, engine.camera);
      return engine.renderer.domElement.toDataURL('image/png');
    },
  }));

  // 1. Initialize Three.js WebGLRenderer, Scene, Lighting, Floor Grid & Interaction once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 560, false);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080d18);
    scene.fog = new THREE.FogExp2(0x080d18, 0.024);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.72;

    const camera = new THREE.PerspectiveCamera(
      44,
      (container.clientWidth || 800) / (container.clientHeight || 560),
      0.1,
      120,
    );
    camera.position.copy(CAMERA_PRESETS.iso.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 4;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.target.copy(CAMERA_PRESETS.iso.target);

    // Studio NOC Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.95);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(8, 12, 8);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x38bdf8, 1.25);
    rim.position.set(-9, 6, -8);
    scene.add(rim);

    // Sleek dark technical floor + dual grids
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0b1222,
      roughness: 0.75,
      metalness: 0.25,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(42, 42), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.02;
    scene.add(floor);

    const gridMinimal = new THREE.GridHelper(24, 24, 0xa1a1aa, 0xe4e4e7);
    gridMinimal.position.y = 0.002;
    scene.add(gridMinimal);

    const gridPop = new THREE.GridHelper(24, 24, 0x111111, 0x9ec5e8);
    gridPop.position.y = 0.003;
    gridPop.visible = false;
    scene.add(gridPop);

    // Dynamic layers
    const nodesGroup = new THREE.Group();
    const linksGroup = new THREE.Group();
    const packetsGroup = new THREE.Group();
    scene.add(nodesGroup, linksGroup, packetsGroup);

    // Selection highlight ring
    const selectRing = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 1.38, 40),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
    );
    selectRing.rotation.x = -Math.PI / 2;
    selectRing.position.y = 0.04;
    selectRing.visible = false;
    scene.add(selectRing);

    // Traceroute glowing burst orb
    const traceOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 18, 18),
      new THREE.MeshStandardMaterial({
        color: 0xffe600,
        emissive: 0xff2e88,
        emissiveIntensity: 2.2,
      }),
    );
    traceOrb.visible = false;
    scene.add(traceOrb);

    const timer = new THREE.Timer();
    timer.connect(document);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hitPoint = new THREE.Vector3();

    const engine = {
      renderer,
      scene,
      camera,
      controls,
      floorMat,
      gridMinimal,
      gridPop,
      hemi,
      key,
      rim,
      nodesGroup,
      linksGroup,
      packetsGroup,
      selectRing,
      traceOrb,
      hitProxies: [],
      nodeMeshes: new Map(),
      linkCurves: [],
      ambientPackets: [],
      traceAnim: null,
      camLerp: null,
      draggingNodeId: null,
      pointerDownPos: null,
    };
    engineRef.current = engine;

    const cancelLerp = () => {
      engine.camLerp = null;
    };
    controls.addEventListener('start', cancelLerp);

    const setPointerFromEvent = (ev) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1,
      );
    };

    const pickNodeId = (ev) => {
      setPointerFromEvent(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(engine.hitProxies, false);
      if (hits.length > 0) {
        return hits[0].object.userData.nodeId || null;
      }
      return null;
    };

    const onPointerDown = (ev) => {
      if (ev.button !== 0) return;
      engine.pointerDownPos = { x: ev.clientX, y: ev.clientY };
      const hitId = pickNodeId(ev);
      if (!hitId) return;

      const { interactionMode: mode } = stateRef.current;
      if (mode === 'move') {
        engine.draggingNodeId = hitId;
        controls.enabled = false;
        stateRef.current.onSelectNode(hitId);
      }
    };

    const onPointerMove = (ev) => {
      if (engine.draggingNodeId) {
        setPointerFromEvent(ev);
        raycaster.setFromCamera(pointer, camera);
        if (raycaster.ray.intersectPlane(groundPlane, hitPoint) !== null) {
          const snappedX = Math.max(-9.5, Math.min(9.5, Math.round(hitPoint.x * 2) / 2));
          const snappedZ = Math.max(-7.5, Math.min(7.5, Math.round(hitPoint.z * 2) / 2));
          const mesh = engine.nodeMeshes.get(engine.draggingNodeId);
          if (mesh) {
            mesh.position.set(snappedX, 0, snappedZ);
            engine.selectRing.position.set(snappedX, 0.04, snappedZ);
          }
          stateRef.current.onMoveNode(engine.draggingNodeId, snappedX, snappedZ);
        }
        return;
      }

      const hoverId = pickNodeId(ev);
      const mode = stateRef.current.interactionMode;
      renderer.domElement.style.cursor = hoverId
        ? mode === 'move'
          ? 'grab'
          : mode === 'link'
            ? 'crosshair'
            : 'pointer'
        : 'default';
    };

    const onPointerUp = (ev) => {
      if (engine.draggingNodeId) {
        engine.draggingNodeId = null;
        controls.enabled = true;
        return;
      }

      if (engine.pointerDownPos) {
        const dist = Math.hypot(ev.clientX - engine.pointerDownPos.x, ev.clientY - engine.pointerDownPos.y);
        engine.pointerDownPos = null;
        if (dist < 6) {
          const hitId = pickNodeId(ev);
          const { interactionMode: mode, linkSourceId: srcId, onSelectNode: sel, onLinkNodes: linkFn } = stateRef.current;
          if (mode === 'link' && hitId) {
            if (!srcId) {
              sel(hitId);
              linkFn(hitId, null);
            } else if (srcId !== hitId) {
              linkFn(srcId, hitId);
            }
          } else if (hitId) {
            sel(hitId);
          }
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const resizeToContainer = () => {
      const w = Math.max(120, container.clientWidth);
      const h = Math.max(120, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const ro = new ResizeObserver(resizeToContainer);
    ro.observe(container);

    // Main render & telemetry animation loop
    renderer.setAnimationLoop(() => {
      timer.update();
      const delta = Math.min(timer.getDelta(), 0.05);
      const elapsed = timer.getElapsed();

      // Smooth camera preset transition
      if (engine.camLerp) {
        camera.position.lerp(engine.camLerp.pos, 0.12);
        controls.target.lerp(engine.camLerp.target, 0.12);
        if (camera.position.distanceTo(engine.camLerp.pos) < 0.05) {
          camera.position.copy(engine.camLerp.pos);
          controls.target.copy(engine.camLerp.target);
          engine.camLerp = null;
        }
      }

      // Pulse selection ring
      if (engine.selectRing.visible) {
        const s = 1 + Math.sin(elapsed * 4.5) * 0.06;
        engine.selectRing.scale.set(s, s, 1);
      }

      // Animate hardware parts + subtle LED blinks
      engine.nodeMeshes.forEach((grp) => {
        const parts = grp.userData.animatedParts || [];
        parts.forEach((fn) => fn(elapsed));

        const leds = grp.userData.leds || [];
        leds.forEach((led) => {
          const blink = 0.75 + Math.sin(elapsed * 5.2 + led.phase) * 0.55;
          led.mesh.material.emissiveIntensity = Math.max(0.25, blink * 1.9);
        });
      });

      // Stream ambient 3D data packets along cables
      if (stateRef.current.animatePackets) {
        for (const pkt of engine.ambientPackets) {
          pkt.t = (pkt.t + delta * pkt.speed) % 1;
          const posT = pkt.reverse ? 1 - pkt.t : pkt.t;
          pkt.curve.getPointAt(posT, pkt.mesh.position);
        }
      }

      // Animate active Ping / Traceroute burst orb hop-by-hop
      if (engine.traceAnim && engine.traceAnim.curves.length > 0) {
        const anim = engine.traceAnim;
        anim.progress += delta * 1.15;
        const segIdx = Math.floor(anim.progress);
        if (segIdx >= anim.curves.length) {
          if (anim.loops > 0) {
            anim.loops -= 1;
            anim.progress = 0;
          } else {
            engine.traceAnim = null;
            engine.traceOrb.visible = false;
          }
        } else {
          const segT = anim.progress - segIdx;
          anim.curves[segIdx].getPointAt(segT, engine.traceOrb.position);
          engine.traceOrb.visible = true;
          const pulse = 1 + Math.sin(elapsed * 16) * 0.25;
          engine.traceOrb.scale.setScalar(pulse);
        }
      }

      controls.update(delta);
      renderer.render(scene, camera);
    });

    return () => {
      ro.disconnect();
      controls.removeEventListener('start', cancelLerp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.setAnimationLoop(null);
      timer.dispose();
      controls.dispose();
      disposeSubtree(nodesGroup);
      disposeSubtree(linksGroup);
      disposeSubtree(packetsGroup);
      floor.geometry.dispose();
      floorMat.dispose();
      selectRing.geometry.dispose();
      selectRing.material.dispose();
      traceOrb.geometry.dispose();
      traceOrb.material.dispose();
      envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
  }, []);

  // 2. Switch 3D Scene Atmosphere between Pop Art & Architectural Minimal
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (visualStyle === 'pop') {
      engine.scene.background = new THREE.Color(0xbfeaff);
      engine.scene.fog = new THREE.FogExp2(0xbfeaff, 0.015);
      engine.scene.environmentIntensity = 0.3;
      engine.floorMat.color.setHex(0xfffaf0);
      engine.floorMat.roughness = 0.95;
      engine.floorMat.metalness = 0.0;
      engine.gridMinimal.visible = false;
      engine.gridPop.visible = true;
      engine.hemi.color.setHex(0xffffff);
      engine.hemi.groundColor.setHex(0xffe699);
      engine.hemi.intensity = 1.25;
      engine.key.intensity = 2.3;
      engine.rim.color.setHex(0xff2e88);
      engine.rim.intensity = 0.85;
      engine.selectRing.material.color.setHex(0xff2e88);
    } else {
      // Architectural Minimal studio light scene
      engine.scene.background = new THREE.Color(0xf4f4f5);
      engine.scene.fog = new THREE.FogExp2(0xf4f4f5, 0.014);
      engine.scene.environmentIntensity = 0.55;
      engine.floorMat.color.setHex(0xffffff);
      engine.floorMat.roughness = 0.92;
      engine.floorMat.metalness = 0.02;
      engine.gridMinimal.visible = true;
      engine.gridPop.visible = false;
      engine.hemi.color.setHex(0xffffff);
      engine.hemi.groundColor.setHex(0xe4e4e7);
      engine.hemi.intensity = 1.15;
      engine.key.intensity = 1.85;
      engine.rim.color.setHex(0xcbd5e1);
      engine.rim.intensity = 0.7;
      engine.selectRing.material.color.setHex(0x18181b);
    }
  }, [visualStyle]);

  // 3. Rebuild 3D Hardware Nodes & Glowing Cables whenever topology or visual style changes
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const isPop = visualStyle === 'pop';
    const vlanMap = new Map(vlans.map((v) => [v.id, v]));
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const traceLinkSet = new Set(activeTrace?.linkIds || []);

    // Clear previous meshes cleanly
    disposeSubtree(engine.nodesGroup);
    engine.nodesGroup.clear();
    disposeSubtree(engine.linksGroup);
    engine.linksGroup.clear();
    disposeSubtree(engine.packetsGroup);
    engine.packetsGroup.clear();

    engine.hitProxies = [];
    engine.nodeMeshes.clear();
    engine.ambientPackets = [];

    // Spawn 3D hardware models
    for (const node of nodes) {
      const vlan = vlanMap.get(node.vlanId);
      const vlanColor = vlan?.color || '#38bdf8';
      const meshGroup = buildHardwareDevice(node, vlanColor, showVlanRings, visualStyle);
      meshGroup.position.set(node.x, 0, node.z);
      engine.nodesGroup.add(meshGroup);
      engine.nodeMeshes.set(node.id, meshGroup);
      if (meshGroup.userData.hitProxy) {
        engine.hitProxies.push(meshGroup.userData.hitProxy);
      }
    }

    // Spawn curved 3D fiber/Ethernet cables + ambient streaming packets
    const packetGeo = new THREE.SphereGeometry(isPop ? 0.115 : 0.075, 10, 10);
    const popLinkPalette = {
      wan: '#ff6b00',
      trunk: '#0077ff',
      lan: '#00b84c',
      wifi: '#ff2e88',
    };
    const minimalLinkPalette = {
      wan: '#d97706',
      trunk: '#27272a',
      lan: '#059669',
      wifi: '#7c3aed',
    };

    for (const link of links) {
      const a = nodeMap.get(link.from);
      const b = nodeMap.get(link.to);
      if (!a || !b) continue;

      const isDown = a.status === 'offline' || b.status === 'offline';
      const isTraced = traceLinkSet.has(link.id);
      const baseColor = isPop
        ? popLinkPalette[link.type] || '#00b84c'
        : minimalLinkPalette[link.type] || '#52525b';
      const color = isDown ? '#cbd5e1' : isTraced ? (isPop ? '#ffe600' : '#0284c7') : baseColor;

      const p1 = new THREE.Vector3(a.x, 0.25, a.z);
      const p2 = new THREE.Vector3(b.x, 0.25, b.z);
      const mid = p1.clone().lerp(p2, 0.5);
      const dist = p1.distanceTo(p2);
      mid.y = 0.28 + Math.min(1.15, dist * 0.14);

      const curve = new THREE.CatmullRomCurve3([p1, mid, p2]);
      const radius = isTraced
        ? 0.064
        : isPop
          ? 0.048
          : link.type === 'trunk' || link.type === 'wan'
            ? 0.032
            : 0.024;

      const tubeGeo = new THREE.TubeGeometry(curve, 24, radius, 8, false);
      const tubeMat = isPop
        ? new THREE.MeshToonMaterial({
            color,
            transparent: isDown,
            opacity: isDown ? 0.45 : 1,
          })
        : new THREE.MeshStandardMaterial({
            color,
            roughness: 0.45,
            metalness: 0.15,
            transparent: isDown,
            opacity: isDown ? 0.4 : 1,
          });

      const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
      engine.linksGroup.add(tubeMesh);

      // Ambient bidirectional packets for live links
      if (!isDown) {
        for (let dir = 0; dir < 2; dir++) {
          const pMat = isPop
            ? new THREE.MeshBasicMaterial({ color: dir === 0 ? 0xffe600 : 0x111111 })
            : new THREE.MeshBasicMaterial({ color: dir === 0 ? 0x18181b : color });
          const pkt = new THREE.Mesh(packetGeo.clone(), pMat);
          engine.packetsGroup.add(pkt);
          engine.ambientPackets.push({
            mesh: pkt,
            curve,
            t: Math.random(),
            speed: link.type === 'trunk' ? 0.42 : link.type === 'wan' ? 0.3 : 0.24,
            reverse: dir === 1,
          });
        }
      }
    }
    packetGeo.dispose();

    // Position selection highlight ring
    const selected = nodeMap.get(selectedNodeId);
    if (selected) {
      engine.selectRing.position.set(selected.x, 0.04, selected.z);
      engine.selectRing.visible = true;
    } else {
      engine.selectRing.visible = false;
    }
  }, [nodes, links, vlans, selectedNodeId, showVlanRings, activeTrace, visualStyle]);

  // 3. Trigger animated glowing traceroute burst whenever `activeTrace` updates
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (!activeTrace || !activeTrace.hops || activeTrace.hops.length < 2) {
      engine.traceAnim = null;
      engine.traceOrb.visible = false;
      return;
    }

    const curves = [];
    for (let i = 0; i < activeTrace.hops.length - 1; i++) {
      const a = activeTrace.hops[i];
      const b = activeTrace.hops[i + 1];
      const p1 = new THREE.Vector3(a.x, 0.45, a.z);
      const p2 = new THREE.Vector3(b.x, 0.45, b.z);
      const mid = p1.clone().lerp(p2, 0.5);
      mid.y = 0.52 + Math.min(1.15, p1.distanceTo(p2) * 0.14);
      curves.push(new THREE.CatmullRomCurve3([p1, mid, p2]));
    }

    engine.traceAnim = { curves, progress: 0, loops: 2 };
  }, [activeTrace]);

  return (
    <div className="viewport-stage">
      <div ref={containerRef} className="viewport-canvas-host" />
    </div>
  );
});

export default TopologyViewport3D;

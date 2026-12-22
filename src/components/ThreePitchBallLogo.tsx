import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { PitchBrandCrest } from './PitchIcons';

interface ThreePitchBallLogoProps {
  className?: string;
}

function createFootballTextures(maxAnisotropy: number): {
  albedo: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#f8fbff');
  grad.addColorStop(0.5, '#e8eff7');
  grad.addColorStop(1, '#cfd9e6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#525252';
  rCtx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#c8c8c8';
  bCtx.fillRect(0, 0, size, size);

  const drawPolygon = (
    targetCtx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radiusX: number,
    radiusY: number,
    sides: number,
    rotation: number
  ) => {
    targetCtx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rotation + (i / sides) * Math.PI * 2;
      const px = cx + Math.cos(a) * radiusX;
      const py = cy + Math.sin(a) * radiusY;
      if (i === 0) targetCtx.moveTo(px, py);
      else targetCtx.lineTo(px, py);
    }
    targetCtx.closePath();
  };

  // Sculpted flowing championship seams
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = 'rgba(29, 78, 216, 0.48)';
  bCtx.lineWidth = 6;
  bCtx.strokeStyle = '#303030';
  for (let i = 0; i < 6; i++) {
    const startX = (i / 6) * size;
    ctx.beginPath();
    ctx.moveTo(startX, 0);
    ctx.bezierCurveTo(startX + 52, size * 0.33, startX - 42, size * 0.66, startX + 14, size);
    ctx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(startX, 0);
    bCtx.bezierCurveTo(startX + 52, size * 0.33, startX - 42, size * 0.66, startX + 14, size);
    bCtx.stroke();
  }

  const rows = [
    { y: 0.14, count: 5, phase: 0, rx: 32, ry: 25 },
    { y: 0.36, count: 6, phase: 0.5, rx: 29, ry: 27 },
    { y: 0.64, count: 6, phase: 0, rx: 29, ry: 27 },
    { y: 0.86, count: 5, phase: 0.5, rx: 32, ry: 25 },
  ];

  for (const row of rows) {
    const cy = row.y * size;
    for (let c = 0; c < row.count; c++) {
      const cx = ((c + row.phase) / row.count) * size;
      for (const ox of [cx - size, cx, cx + size]) {
        if (ox < -64 || ox > size + 64) continue;

        // Outer hex seam relief
        drawPolygon(ctx, ox, cy, row.rx * 1.48, row.ry * 1.48, 6, Math.PI / 6);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2.6;
        ctx.stroke();

        drawPolygon(bCtx, ox, cy, row.rx * 1.48, row.ry * 1.48, 6, Math.PI / 6);
        bCtx.strokeStyle = '#3b3b3b';
        bCtx.lineWidth = 5;
        bCtx.stroke();

        // Deep slate-navy pentagon patch
        drawPolygon(ctx, ox, cy, row.rx, row.ry, 5, -Math.PI / 2);
        const pGrad = ctx.createRadialGradient(ox - 5, cy - 5, 2, ox, cy, row.rx);
        pGrad.addColorStop(0, '#1e3a8a');
        pGrad.addColorStop(0.55, '#0f172a');
        pGrad.addColorStop(1, '#020617');
        ctx.fillStyle = pGrad;
        ctx.fill();

        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 1.9;
        ctx.stroke();

        drawPolygon(rCtx, ox, cy, row.rx, row.ry, 5, -Math.PI / 2);
        rCtx.fillStyle = '#303030';
        rCtx.fill();

        drawPolygon(bCtx, ox, cy, row.rx, row.ry, 5, -Math.PI / 2);
        bCtx.fillStyle = '#f0f0f0';
        bCtx.fill();
        bCtx.strokeStyle = '#222222';
        bCtx.lineWidth = 4;
        bCtx.stroke();
      }
    }
  }

  for (const capY of [14, size - 14]) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, capY - 14, size, 28);
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, capY === 14 ? 28 : size - 28);
    ctx.lineTo(size, capY === 14 ? 28 : size - 28);
    ctx.stroke();
  }

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = maxAnisotropy;
  albedo.wrapS = THREE.RepeatWrapping;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.anisotropy = maxAnisotropy;
  roughness.wrapS = THREE.RepeatWrapping;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.anisotropy = maxAnisotropy;
  bump.wrapS = THREE.RepeatWrapping;

  return { albedo, roughness, bump };
}

function createSoftShadowTexture(): THREE.CanvasTexture {
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const sCtx = shadowCanvas.getContext('2d')!;
  const sGrad = sCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
  sGrad.addColorStop(0, 'rgba(9, 23, 47, 0.36)');
  sGrad.addColorStop(0.6, 'rgba(9, 23, 47, 0.14)');
  sGrad.addColorStop(1, 'rgba(9, 23, 47, 0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(shadowCanvas);
}

export const ThreePitchBallLogo: React.FC<ThreePitchBallLogoProps> = ({ className = '' }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setFallback(true);
      return;
    }

    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'default',
      });
    } catch {
      setFallback(true);
      return;
    }

    const rawGl = renderer.getContext();
    const isSoftwareGl = (() => {
      try {
        if (!rawGl) return true;
        const ext = rawGl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : rawGl.RENDERER;
        const gpu = String(rawGl.getParameter(param) || '');
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = false;

    const width = container.clientWidth || 62;
    const height = container.clientHeight || 44;
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 20);
    camera.position.set(0, 0.34, 3.05);
    camera.lookAt(0, -0.02, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    // Balanced studio rig for crisp separation on both light (Frost Sky) and dark (Midnight / Panther Black) headers
    const hemi = new THREE.HemisphereLight(0xe0ecff, 0x0f172a, 1.05);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 2.3);
    keyLight.position.set(3.2, 4.1, 3.6);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 1.05);
    fillLight.position.set(-2.8, 0.6, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.65);
    rimLight.position.set(-2.4, 2.6, -2.5);
    scene.add(rimLight);

    const maxAniso = isSoftwareGl ? 1 : Math.min(4, renderer.capabilities.getMaxAnisotropy?.() || 1);
    const textures = createFootballTextures(maxAniso);

    // Composite 8-part sculptural emblem group
    const emblemGroup = new THREE.Group();
    scene.add(emblemGroup);

    // Part 1: Championship panelled match ball with bump-mapped seam relief
    const ballGeo = new THREE.SphereGeometry(0.45, 36, 36);
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: textures.albedo,
      roughnessMap: textures.roughness,
      bumpMap: textures.bump,
      bumpScale: 0.028,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    const ballMesh = new THREE.Mesh(ballGeo, ballMat);
    emblemGroup.add(ballMesh);

    // Shared high-contrast brushed metallic materials
    const alloyGeo = new THREE.TorusGeometry(0.478, 0.022, 12, 64);
    const silverMetalMat = new THREE.MeshStandardMaterial({
      color: 0xdbe6f5,
      metalness: 0.88,
      roughness: 0.22,
    });
    const cobaltAlloyMat = new THREE.MeshPhysicalMaterial({
      color: 0x2563eb,
      metalness: 0.72,
      roughness: 0.24,
      clearcoat: 0.55,
      clearcoatRoughness: 0.2,
      emissive: 0x0c2461,
      emissiveIntensity: 0.35,
    });
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fbff,
      metalness: 0.75,
      roughness: 0.18,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.45,
    });

    // Part 2: Equatorial titanium collar around the match ball
    const equatorCollar = new THREE.Mesh(alloyGeo, silverMetalMat);
    equatorCollar.rotation.x = Math.PI / 2 - 0.18;
    emblemGroup.add(equatorCollar);

    // Part 3: Primary angled beveled cobalt orbital crest ring + 2 cardinal crown studs
    const primaryOrbitGroup = new THREE.Group();
    primaryOrbitGroup.rotation.set(0.95, 0.15, -0.38);
    emblemGroup.add(primaryOrbitGroup);

    const primaryRingGeo = new THREE.TorusGeometry(0.68, 0.038, 16, 72);
    const primaryRing = new THREE.Mesh(primaryRingGeo, cobaltAlloyMat);
    primaryOrbitGroup.add(primaryRing);

    const studGeo = new THREE.OctahedronGeometry(0.056, 0);
    const studLeft = new THREE.Mesh(studGeo, silverMetalMat);
    studLeft.position.set(-0.68, 0, 0);
    primaryOrbitGroup.add(studLeft);

    const studRight = new THREE.Mesh(studGeo, silverMetalMat);
    studRight.position.set(0.68, 0, 0);
    primaryOrbitGroup.add(studRight);

    // Part 4–7: Counter-angled brushed-silver orbital ring + 3 orbiting data nodes
    const secondaryOrbitGroup = new THREE.Group();
    secondaryOrbitGroup.rotation.set(-0.82, 0.44, 0.32);
    emblemGroup.add(secondaryOrbitGroup);

    const secondaryRingGeo = new THREE.TorusGeometry(0.76, 0.018, 12, 72);
    const secondaryRing = new THREE.Mesh(secondaryRingGeo, silverMetalMat);
    secondaryOrbitGroup.add(secondaryRing);

    const nodeGeo = new THREE.SphereGeometry(0.058, 16, 16);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2;
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      node.position.set(Math.cos(angle) * 0.76, Math.sin(angle) * 0.76, 0);
      secondaryOrbitGroup.add(node);
    }

    // Soft floating contact shadow underneath composite crest
    const shadowTex = createSoftShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(1.5, 0.42);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    const crestShadow = new THREE.Mesh(shadowGeo, shadowMat);
    crestShadow.rotation.x = -Math.PI / 2;
    crestShadow.position.set(0, -0.78, 0);
    scene.add(crestShadow);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(32, Math.round(entry.contentRect.width));
      const h = Math.max(24, Math.round(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let pollId = 0;
    let disposed = false;
    let lastTime = performance.now();
    const gl2 = rawGl as WebGL2RenderingContext;
    const canFence = isSoftwareGl && typeof gl2.fenceSync === 'function';

    const scheduleNext = (callback: FrameRequestCallback) => {
      if (disposed) return;
      if (!canFence) {
        frameId = requestAnimationFrame(callback);
        return;
      }
      const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = requestAnimationFrame(callback);
        return;
      }
      gl2.flush();
      const pollFence = () => {
        if (disposed) {
          gl2.deleteSync(sync);
          return;
        }
        const status = gl2.clientWaitSync(sync, 0, 0);
        if (status === gl2.TIMEOUT_EXPIRED) {
          pollId = window.setTimeout(pollFence, 16);
        } else {
          gl2.deleteSync(sync);
          frameId = requestAnimationFrame(callback);
        }
      };
      pollFence();
    };

    let isPaused = typeof document !== 'undefined' && document.visibilityState !== 'visible';

    const tick = (nowInput?: number) => {
      if (disposed || isPaused) return;
      const now = typeof nowInput === 'number' ? nowInput : performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const t = now * 0.001;
      ballMesh.rotation.y += dt * 1.1;
      ballMesh.rotation.x = Math.sin(t * 0.8) * 0.2;
      equatorCollar.rotation.z += dt * 0.65;
      primaryOrbitGroup.rotation.z -= dt * 0.72;
      secondaryOrbitGroup.rotation.z += dt * 0.92;
      emblemGroup.position.y = Math.sin(t * 1.7) * 0.045;
      emblemGroup.rotation.y = Math.sin(t * 0.55) * 0.22;

      const shadowScale = 1 - Math.sin(t * 1.7) * 0.09;
      crestShadow.scale.setScalar(shadowScale);

      renderer.render(scene, camera);
      scheduleNext(tick);
    };

    const onVisibilityChange = () => {
      if (disposed) return;
      if (document.visibilityState === 'visible') {
        if (isPaused) {
          isPaused = false;
          lastTime = performance.now();
          tick();
        }
      } else {
        isPaused = true;
        cancelAnimationFrame(frameId);
        clearTimeout(pollId);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    if (isPaused) {
      renderer.render(scene, camera);
    } else {
      tick();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(pollId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      ballGeo.dispose();
      ballMat.dispose();
      alloyGeo.dispose();
      primaryRingGeo.dispose();
      secondaryRingGeo.dispose();
      studGeo.dispose();
      nodeGeo.dispose();
      silverMetalMat.dispose();
      cobaltAlloyMat.dispose();
      nodeMat.dispose();
      textures.albedo.dispose();
      textures.roughness.dispose();
      textures.bump.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      shadowTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (fallback) {
    return <PitchBrandCrest className={`w-9 h-9 shrink-0 drop-shadow-xs ${className}`} />;
  }

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className={`relative shrink-0 overflow-visible pointer-events-none ${className}`}
    />
  );
};

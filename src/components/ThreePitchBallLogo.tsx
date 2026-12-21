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
} {
  const size = 512;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0, '#f8fafc');
  grad.addColorStop(0.5, '#eef2f6');
  grad.addColorStop(1, '#dce4ee');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#5a5a5a';
  rCtx.fillRect(0, 0, size, size);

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

  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(37, 99, 235, 0.34)';
  for (let i = 0; i < 6; i++) {
    const startX = (i / 6) * size;
    ctx.beginPath();
    ctx.moveTo(startX, 0);
    ctx.bezierCurveTo(startX + 55, size * 0.33, startX - 45, size * 0.66, startX + 15, size);
    ctx.stroke();
  }

  const rows = [
    { y: 0.14, count: 5, phase: 0, rx: 31, ry: 24 },
    { y: 0.36, count: 6, phase: 0.5, rx: 28, ry: 26 },
    { y: 0.64, count: 6, phase: 0, rx: 28, ry: 26 },
    { y: 0.86, count: 5, phase: 0.5, rx: 31, ry: 24 },
  ];

  for (const row of rows) {
    const cy = row.y * size;
    for (let c = 0; c < row.count; c++) {
      const cx = ((c + row.phase) / row.count) * size;
      for (const ox of [cx - size, cx, cx + size]) {
        if (ox < -60 || ox > size + 60) continue;

        drawPolygon(ctx, ox, cy, row.rx * 1.48, row.ry * 1.48, 6, Math.PI / 6);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        drawPolygon(ctx, ox, cy, row.rx, row.ry, 5, -Math.PI / 2);
        const pGrad = ctx.createRadialGradient(ox - 5, cy - 5, 2, ox, cy, row.rx);
        pGrad.addColorStop(0, '#1e293b');
        pGrad.addColorStop(0.75, '#0f172a');
        pGrad.addColorStop(1, '#020617');
        ctx.fillStyle = pGrad;
        ctx.fill();

        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        drawPolygon(rCtx, ox, cy, row.rx, row.ry, 5, -Math.PI / 2);
        rCtx.fillStyle = '#3c3c3c';
        rCtx.fill();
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

  return { albedo, roughness };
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

    const isSoftwareGl = (() => {
      try {
        const gl = renderer.getContext();
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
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
    camera.position.set(0, 0.25, 2.35);
    camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.1);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.1);
    keyLight.position.set(2.8, 3.8, 3.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 1.3);
    rimLight.position.set(-2.5, 2.0, -2.2);
    scene.add(rimLight);

    const maxAniso = isSoftwareGl ? 1 : Math.min(4, renderer.capabilities.getMaxAnisotropy?.() || 1);
    const textures = createFootballTextures(maxAniso);

    const ballGeo = new THREE.SphereGeometry(0.56, 32, 32);
    const ballMat = new THREE.MeshPhysicalMaterial({
      map: textures.albedo,
      roughnessMap: textures.roughness,
      roughness: 0.3,
      metalness: 0.06,
      clearcoat: 0.5,
      clearcoatRoughness: 0.22,
    });
    const ballMesh = new THREE.Mesh(ballGeo, ballMat);
    scene.add(ballMesh);

    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 64;
    shadowCanvas.height = 64;
    const sCtx = shadowCanvas.getContext('2d')!;
    const sGrad = sCtx.createRadialGradient(32, 32, 3, 32, 32, 30);
    sGrad.addColorStop(0, 'rgba(15,23,42,0.34)');
    sGrad.addColorStop(1, 'rgba(15,23,42,0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 64, 64);

    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    const shadowGeo = new THREE.PlaneGeometry(1.15, 0.36);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
    });
    const ballShadow = new THREE.Mesh(shadowGeo, shadowMat);
    ballShadow.rotation.x = -Math.PI / 2;
    ballShadow.position.set(0, -0.58, 0);
    scene.add(ballShadow);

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
    let disposed = false;
    let lastTime = performance.now();

    const tick = (nowInput?: number) => {
      if (disposed) return;
      const now = typeof nowInput === 'number' ? nowInput : performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const t = now * 0.001;
      ballMesh.rotation.y += dt * 1.15;
      ballMesh.rotation.x = Math.sin(t * 0.9) * 0.22;
      ballMesh.position.y = Math.sin(t * 1.8) * 0.04;
      const shadowScale = 1 - Math.sin(t * 1.8) * 0.08;
      ballShadow.scale.setScalar(shadowScale);

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        frameId = window.setTimeout(tick, 90);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      ballGeo.dispose();
      ballMat.dispose();
      textures.albedo.dispose();
      textures.roughness.dispose();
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

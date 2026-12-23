import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import {
  parseTrackedCompetitions,
  type CompetitionOrbitMeta,
} from '../data/competitionCatalog';

const _targetAccentColor = new THREE.Color();

function paintMedallionCanvas(
  ctx: CanvasRenderingContext2D,
  comp: CompetitionOrbitMeta,
  count: number,
  isDarkTheme: boolean,
  crestImg?: HTMLImageElement | null
): void {
  const cx = 256;
  const cy = 256;

  ctx.clearRect(0, 0, 512, 512);

  // Outer metallic stadium backdrop
  const bg = ctx.createRadialGradient(cx, cy - 48, 28, cx, cy, 256);
  if (isDarkTheme) {
    bg.addColorStop(0, '#1e3158');
    bg.addColorStop(0.7, '#0c162d');
    bg.addColorStop(1, '#060c1a');
  } else {
    bg.addColorStop(0, '#ffffff');
    bg.addColorStop(0.72, '#ebf3ff');
    bg.addColorStop(1, '#cadcf8');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Engraved league ring
  ctx.strokeStyle = comp.accentHex;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = isDarkTheme ? 'rgba(255,255,255,0.2)' : 'rgba(11,27,54,0.16)';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  ctx.arc(cx, cy, 198, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  if (crestImg && crestImg.naturalWidth > 0 && crestImg.naturalHeight > 0) {
    // High-clarity porcelain backing disc so every dark or colorful official crest stands out cleanly
    const discRadius = 128;
    const discGrad = ctx.createRadialGradient(cx, cy - 28, 12, cx, cy - 12, discRadius);
    discGrad.addColorStop(0, '#ffffff');
    discGrad.addColorStop(1, '#e8effc');
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(cx, cy - 14, discRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = comp.accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy - 14, discRadius, 0, Math.PI * 2);
    ctx.stroke();

    // Aspect-preserving fit inside emblem disc
    const maxDim = 186;
    const aspect = crestImg.naturalWidth / crestImg.naturalHeight;
    const drawW = aspect >= 1 ? maxDim : maxDim * aspect;
    const drawH = aspect >= 1 ? maxDim / aspect : maxDim;
    ctx.drawImage(crestImg, cx - drawW / 2, cy - 14 - drawH / 2, drawW, drawH);
  } else {
    ctx.fillStyle = isDarkTheme ? '#9bb4df' : '#4a648f';
    ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(comp.region.toUpperCase(), cx, 148);

    ctx.fillStyle = isDarkTheme ? '#f8fafc' : '#0b1b36';
    ctx.font = '800 104px "Outfit", system-ui, sans-serif';
    ctx.fillText(comp.code, cx, 248);
  }

  // Bottom fixture label on medallion
  const pillText = count > 0 ? `${count} TODAY` : comp.code;
  const pillBg =
    count > 0
      ? comp.accentHex
      : isDarkTheme
        ? 'rgba(15,23,42,0.88)'
        : 'rgba(11,27,54,0.86)';

  ctx.fillStyle = pillBg;
  const pw = 200;
  const ph = 42;
  const px = cx - pw / 2;
  const py = 392;
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 21);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 20px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, cx, py + ph / 2 + 1);
}

interface ThreeCompetitionOrbitHeroProps {
  supportedLeagues?: string[];
  matchCountByCode: Record<string, number>;
  selectedCompetitionCode: string | null;
  onSelectCompetition: (code: string | null) => void;
}

export const ThreeCompetitionOrbitHero: React.FC<ThreeCompetitionOrbitHeroProps> = ({
  supportedLeagues,
  matchCountByCode,
  selectedCompetitionCode,
  onSelectCompetition,
}) => {
  const competitions = useMemo(
    () => parseTrackedCompetitions(supportedLeagues).slice(0, 12),
    [supportedLeagues]
  );

  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [fallbackMode, setFallbackMode] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const spotlightRef = useRef(spotlightIndex);
  spotlightRef.current = spotlightIndex;

  const hoverRef = useRef(hoveredIndex);
  hoverRef.current = hoveredIndex;

  const selectedCodeRef = useRef(selectedCompetitionCode);
  selectedCodeRef.current = selectedCompetitionCode;

  const onSelectRef = useRef(onSelectCompetition);
  onSelectRef.current = onSelectCompetition;

  const competitionsRef = useRef(competitions);
  competitionsRef.current = competitions;

  const matchCountsRef = useRef(matchCountByCode);
  matchCountsRef.current = matchCountByCode;

  const sceneSyncRef = useRef<(() => void) | null>(null);
  const compKey = useMemo(() => competitions.map((c) => c.code).join(','), [competitions]);
  const countsKey = useMemo(
    () => competitions.map((c) => `${c.code}:${matchCountByCode[c.code] || 0}`).join(','),
    [competitions, matchCountByCode]
  );

  useEffect(() => {
    if (!selectedCompetitionCode) return;
    const found = competitions.findIndex((c) => c.code === selectedCompetitionCode);
    if (found >= 0) setSpotlightIndex(found);
  }, [selectedCompetitionCode, competitions]);

  // Smooth orbital cadence alternating across all 12 competitions unless hovered or pinned
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (hoverRef.current !== null || selectedCodeRef.current !== null) return;
      setSpotlightIndex((prev) => (prev + 1) % Math.max(1, competitionsRef.current.length));
    }, 3600);
    return () => window.clearInterval(timer);
  }, []);

  const [themeKey, setThemeKey] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setThemeKey((k) => k + 1);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-accent'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      setFallbackMode(true);
      return;
    }

    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setFallbackMode(true);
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

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setFallbackMode(true);
    };
    const onContextRestored = () => {
      setFallbackMode(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);

    const rect = container.getBoundingClientRect();
    const width = Math.max(280, rect.width || 620);
    const height = Math.max(220, rect.height || 388);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 60);
    const fitCameraToOrbit = (aspect: number) => {
      const safeAspect = Math.max(0.75, Math.min(2.4, aspect));
      // Keep the entire orbital ring (r≈4.2), bottom front medallion, and 3D pedestal identically framed on mobile and widescreen desktop
      const halfWidthRadius = 4.9;
      const halfHeightRadius = 3.25;
      const vFovRad = THREE.MathUtils.degToRad(camera.fov);
      const distForHeight = halfHeightRadius / Math.tan(vFovRad / 2);
      const hFovHalfTan = Math.tan(vFovRad / 2) * safeAspect;
      const distForWidth = halfWidthRadius / Math.max(0.25, hFovHalfTan);
      const targetDist = Math.max(9.2, Math.min(15.5, Math.max(distForHeight, distForWidth)));
      camera.aspect = safeAspect;
      camera.position.set(0, targetDist * 0.22, targetDist);
      camera.lookAt(0, -0.06, 0);
      camera.updateProjectionMatrix();
    };
    fitCameraToOrbit(width / height);

    const rootEl = document.documentElement;
    const activeTheme = rootEl.getAttribute('data-theme') || 'frost-sky';
    const isDarkTheme = activeTheme !== 'frost-sky';
    const computedAccent =
      getComputedStyle(rootEl).getPropertyValue('--accent').trim() || '#2563eb';
    const computedBright =
      getComputedStyle(rootEl).getPropertyValue('--accent-bright').trim() || '#60a5fa';

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(envScene, 0.04);
    scene.environment = envTarget.texture;
    envScene.dispose();
    pmremGenerator.dispose();

    // 3-Point Stadium Lighting
    const hemiLight = new THREE.HemisphereLight(
      isDarkTheme ? 0xdbeafe : 0xffffff,
      isDarkTheme ? 0x0f172a : 0xcbd5e1,
      isDarkTheme ? 0.75 : 1.0
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, isDarkTheme ? 1.85 : 1.55);
    keyLight.position.set(4.5, 6.5, 6);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(new THREE.Color(computedBright), isDarkTheme ? 16 : 9, 20);
    rimLight.position.set(-4.5, 3.0, 3.0);
    scene.add(rimLight);

    const frontSpot = new THREE.PointLight(new THREE.Color(computedAccent), isDarkTheme ? 12 : 7, 14);
    frontSpot.position.set(0, 1.6, 5.4);
    scene.add(frontSpot);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];
    const disposableTextures: THREE.Texture[] = [];

    // Outer Architectural Stadium Rings
    const stadiumGroup = new THREE.Group();
    stadiumGroup.position.set(0, -0.22, 0);
    stadiumGroup.rotation.x = 0.2;
    scene.add(stadiumGroup);

    const metalColor =
      activeTheme === 'panther-black' ? 0x71717a : isDarkTheme ? 0x64748b : 0x94a3b8;

    const outerRingGeo = new THREE.TorusGeometry(4.1, 0.05, 20, 120);
    outerRingGeo.rotateX(Math.PI / 2);
    const outerRingMat = new THREE.MeshStandardMaterial({
      color: metalColor,
      metalness: 0.88,
      roughness: 0.22,
    });
    const outerRingMesh = new THREE.Mesh(outerRingGeo, outerRingMat);
    stadiumGroup.add(outerRingMesh);
    disposableGeometries.push(outerRingGeo);
    disposableMaterials.push(outerRingMat);

    const innerRingGeo = new THREE.TorusGeometry(2.45, 0.03, 16, 96);
    innerRingGeo.rotateX(Math.PI / 2);
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(computedAccent),
      emissive: new THREE.Color(computedAccent),
      emissiveIntensity: 0,
      metalness: 0.72,
      roughness: 0.34,
    });
    const innerRingMesh = new THREE.Mesh(innerRingGeo, innerRingMat);
    stadiumGroup.add(innerRingMesh);
    disposableGeometries.push(innerRingGeo);
    disposableMaterials.push(innerRingMat);

    // Instanced Perimeter Floodlight Pillars (36 radial ticks)
    const tickGeo = new THREE.BoxGeometry(0.038, 0.14, 0.12);
    const tickMat = new THREE.MeshStandardMaterial({
      color: activeTheme === 'panther-black' ? 0xd4d4d8 : 0xcbd5e1,
      metalness: 0.9,
      roughness: 0.2,
    });
    const tickCount = 36;
    const tickInstanced = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tickCount; i++) {
      const a = (i / tickCount) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 4.1, 0.08, Math.sin(a) * 4.1);
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      tickInstanced.setMatrixAt(i, dummy.matrix);
    }
    tickInstanced.instanceMatrix.needsUpdate = true;
    tickInstanced.computeBoundingSphere();
    stadiumGroup.add(tickInstanced);
    disposableGeometries.push(tickGeo);
    disposableMaterials.push(tickMat);

    // Central Composite 3D Player Showcase Pedestal (Multi-part THREE.Group)
    const playerStage = new THREE.Group();
    playerStage.position.set(0, 0.32, 0);
    scene.add(playerStage);

    const plinthGeo = new THREE.CylinderGeometry(1.18, 1.28, 0.18, 48);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x0f172a : 0x1e293b,
      metalness: 0.78,
      roughness: 0.28,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.position.y = -1.04;
    playerStage.add(plinthMesh);

    const stageRimGeo = new THREE.TorusGeometry(1.21, 0.032, 14, 64);
    stageRimGeo.rotateX(Math.PI / 2);
    const stageRimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(competitionsRef.current[0]?.accentHex || computedAccent),
      emissive: new THREE.Color(competitionsRef.current[0]?.accentHex || computedAccent),
      emissiveIntensity: 0,
      metalness: 0.86,
      roughness: 0.24,
    });
    const stageRimMesh = new THREE.Mesh(stageRimGeo, stageRimMat);
    stageRimMesh.position.y = -0.94;
    playerStage.add(stageRimMesh);

    // Vertical metallic frame pillars flanking the 3D player render
    const pillarGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.22, 12);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: metalColor,
      metalness: 0.9,
      roughness: 0.18,
    });
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-0.9, 0.16, -0.04);
    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(0.9, 0.16, -0.04);
    playerStage.add(leftPillar, rightPillar);

    // Preload 3D Player Textures cleanly via TextureLoader
    const mountCompetitions = competitionsRef.current;
    const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const texLoader = new THREE.TextureLoader();
    const playerTextureByUrl = new Map<string, THREE.Texture>();
    const loadedPlayerUrls = new Set<string>();
    const uniquePlayerUrls = Array.from(new Set(mountCompetitions.map((c) => c.playerVisualUrl)));
    uniquePlayerUrls.forEach((url) => {
      const tex = texLoader.load(url, (loaded) => {
        if (isDisposed) return;
        loadedPlayerUrls.add(url);
        loaded.needsUpdate = true;
        const activeMeta = competitionsRef.current[spotlightRef.current];
        if (
          !playerCardMat.map ||
          (activeMeta && activeMeta.playerVisualUrl === url)
        ) {
          playerCardMat.map = loaded;
          playerCardMat.color.setHex(0xffffff);
          playerCardMat.needsUpdate = true;
        }
      });
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      playerTextureByUrl.set(url, tex);
      disposableTextures.push(tex);
    });

    const playerCardGeo = new THREE.PlaneGeometry(1.66, 2.2);
    const playerCardMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x1e293b : 0xe2e8f0,
      roughness: 0.34,
      metalness: 0.1,
    });
    const playerCardFront = new THREE.Mesh(playerCardGeo, playerCardMat);
    playerCardFront.position.set(0, 0.18, 0.02);
    const playerCardBack = new THREE.Mesh(playerCardGeo, playerCardMat);
    playerCardBack.position.set(0, 0.18, -0.02);
    playerCardBack.rotation.y = Math.PI;
    playerStage.add(playerCardFront, playerCardBack);

    // Floating Featured Competition Crest Badge beside the 3D player render
    const stageCrestGeo = new THREE.CircleGeometry(0.36, 40);
    const stageCrestRimGeo = new THREE.TorusGeometry(0.37, 0.032, 12, 44);
    const stageCrestBackGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.05, 36);
    stageCrestBackGeo.rotateX(Math.PI / 2);

    disposableGeometries.push(
      plinthGeo,
      stageRimGeo,
      pillarGeo,
      playerCardGeo,
      stageCrestGeo,
      stageCrestRimGeo,
      stageCrestBackGeo
    );
    disposableMaterials.push(plinthMat, stageRimMat, pillarMat, playerCardMat);

    // 12 Orbital Medallions with Real Official League Crests
    const count = mountCompetitions.length;
    const discGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.08, 40);
    discGeo.rotateX(Math.PI / 2);
    const rimGeo = new THREE.TorusGeometry(0.57, 0.042, 14, 48);
    const faceGeo = new THREE.CircleGeometry(0.525, 40);
    disposableGeometries.push(discGeo, rimGeo, faceGeo);

    const discBaseMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x0f172a : 0xe2e8f0,
      metalness: 0.85,
      roughness: 0.22,
    });
    disposableMaterials.push(discBaseMat);

    interface MedallionNode {
      index: number;
      comp: CompetitionOrbitMeta;
      group: THREE.Group;
      rimMat: THREE.MeshStandardMaterial;
      texCtx: CanvasRenderingContext2D;
      faceTexture: THREE.CanvasTexture;
      crestImg: HTMLImageElement | null;
      baseAngle: number;
    }

    const medallions: MedallionNode[] = [];
    const hitTargets: THREE.Object3D[] = [];
    let isDisposed = false;

    const stageCrestMat = new THREE.MeshStandardMaterial({
      roughness: 0.26,
      metalness: 0.14,
    });
    disposableMaterials.push(stageCrestMat);

    const stageCrestGroup = new THREE.Group();
    stageCrestGroup.position.set(0.76, 1.06, 0.12);
    const stageCrestBacking = new THREE.Mesh(stageCrestBackGeo, discBaseMat);
    const stageCrestFace = new THREE.Mesh(stageCrestGeo, stageCrestMat);
    stageCrestFace.position.z = 0.03;
    const stageCrestRim = new THREE.Mesh(stageCrestRimGeo, stageRimMat);
    stageCrestGroup.add(stageCrestBacking, stageCrestFace, stageCrestRim);
    playerStage.add(stageCrestGroup);

    mountCompetitions.forEach((comp, idx) => {
      const group = new THREE.Group();
      const rimColor = new THREE.Color(comp.accentHex);
      const rimMat = new THREE.MeshStandardMaterial({
        color: rimColor,
        emissive: rimColor,
        emissiveIntensity: 0,
        metalness: 0.86,
        roughness: 0.26,
      });
      disposableMaterials.push(rimMat);

      const disc = new THREE.Mesh(discGeo, discBaseMat);
      const rim = new THREE.Mesh(rimGeo, rimMat);

      const texCanvas = document.createElement('canvas');
      texCanvas.width = 512;
      texCanvas.height = 512;
      const texCtx = texCanvas.getContext('2d')!;
      paintMedallionCanvas(texCtx, comp, matchCountsRef.current[comp.code] || 0, isDarkTheme);

      const tex = new THREE.CanvasTexture(texCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = maxAniso;
      tex.needsUpdate = true;
      disposableTextures.push(tex);

      const faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.32,
        metalness: 0.14,
      });
      disposableMaterials.push(faceMat);

      const frontFace = new THREE.Mesh(faceGeo, faceMat);
      frontFace.position.z = 0.045;
      frontFace.userData = { compIndex: idx, compCode: comp.code };

      const backFace = new THREE.Mesh(faceGeo, faceMat);
      backFace.position.z = -0.045;
      backFace.rotation.y = Math.PI;
      backFace.userData = { compIndex: idx, compCode: comp.code };

      group.add(disc, rim, frontFace, backFace);
      stadiumGroup.add(group);
      hitTargets.push(frontFace, disc);

      if (idx === 0) {
        stageCrestMat.map = tex;
        stageCrestMat.needsUpdate = true;
      }

      const node: MedallionNode = {
        index: idx,
        comp,
        group,
        rimMat,
        texCtx,
        faceTexture: tex,
        crestImg: null,
        baseAngle: (idx / count) * Math.PI * 2,
      };
      medallions.push(node);

      // Async load real official competition emblem onto medallion canvas
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (isDisposed) return;
        node.crestImg = img;
        const darkNow = (document.documentElement.getAttribute('data-theme') || 'frost-sky') !== 'frost-sky';
        paintMedallionCanvas(
          texCtx,
          node.comp,
          matchCountsRef.current[node.comp.code] || 0,
          darkNow,
          img
        );
        tex.needsUpdate = true;
      };
      img.src = comp.crestUrl;
    });

    // In-place sync for polling count updates and theme/accent switches (never tears down WebGL)
    sceneSyncRef.current = () => {
      if (isDisposed) return;
      const curTheme = document.documentElement.getAttribute('data-theme') || 'frost-sky';
      const darkNow = curTheme !== 'frost-sky';
      const styles = getComputedStyle(document.documentElement);
      const nextAccent = styles.getPropertyValue('--accent').trim() || '#2563eb';
      const nextBright = styles.getPropertyValue('--accent-bright').trim() || '#60a5fa';

      hemiLight.color.setHex(darkNow ? 0xdbeafe : 0xffffff);
      hemiLight.groundColor.setHex(darkNow ? 0x0f172a : 0xcbd5e1);
      hemiLight.intensity = darkNow ? 0.75 : 1.0;
      keyLight.intensity = darkNow ? 1.85 : 1.55;
      rimLight.color.set(nextBright);
      rimLight.intensity = darkNow ? 16 : 9;
      frontSpot.color.set(nextAccent);
      frontSpot.intensity = darkNow ? 12 : 7;

      const nextMetal = curTheme === 'panther-black' ? 0x71717a : darkNow ? 0x64748b : 0x94a3b8;
      outerRingMat.color.setHex(nextMetal);
      pillarMat.color.setHex(nextMetal);
      tickMat.color.setHex(curTheme === 'panther-black' ? 0xd4d4d8 : 0xcbd5e1);
      plinthMat.color.setHex(darkNow ? 0x0f172a : 0x1e293b);
      discBaseMat.color.setHex(darkNow ? 0x0f172a : 0xe2e8f0);
      innerRingMat.color.set(nextAccent);

      medallions.forEach((node) => {
        paintMedallionCanvas(
          node.texCtx,
          node.comp,
          matchCountsRef.current[node.comp.code] || 0,
          darkNow,
          node.crestImg
        );
        node.faceTexture.needsUpdate = true;
      });
    };

    // Raycasting & Pointer Parallax Interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerNormX = 0;

    const updatePointer = (ev: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      pointerNormX = pointer.x;
    };

    const handlePointerMove = (ev: PointerEvent) => {
      updatePointer(ev);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const idx =
          typeof hitObj.userData?.compIndex === 'number'
            ? hitObj.userData.compIndex
            : medallions.findIndex((m) => m.group.children.includes(hitObj));
        if (idx >= 0) {
          canvas.style.cursor = 'pointer';
          setHoveredIndex(idx);
          return;
        }
      }
      canvas.style.cursor = 'grab';
      setHoveredIndex(null);
    };

    const handlePointerLeave = () => {
      canvas.style.cursor = 'default';
      pointerNormX = 0;
      setHoveredIndex(null);
    };

    const handleClick = (ev: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const idx =
          typeof hitObj.userData?.compIndex === 'number'
            ? hitObj.userData.compIndex
            : medallions.findIndex((m) => m.group.children.includes(hitObj));
        if (idx >= 0) {
          const picked = competitionsRef.current[idx];
          setSpotlightIndex(idx);
          if (picked) {
            onSelectRef.current(
              selectedCodeRef.current === picked.code ? null : picked.code
            );
          }
        }
      }
    };

    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('click', handleClick);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(280, Math.round(entry.contentRect.width));
        const h = Math.max(220, Math.round(entry.contentRect.height));
        fitCameraToOrbit(w / h);
        renderer.setSize(w, h, false);
        renderer.render(scene, camera);
      }
    });
    resizeObserver.observe(container);

    let isVisible = true;
    let isIntersecting = true;

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isIntersecting = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(container);

    const handleVisibility = () => {
      isVisible = document.visibilityState === 'visible';
    };
    document.addEventListener('visibilitychange', handleVisibility);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let currentOrbitAngle = -((spotlightRef.current / count) * Math.PI * 2);
    let lastRenderedSpotlight = -1;
    let stageFlipPulse = 0;
    let animId = 0;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        animId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          animId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          animId = window.setTimeout(cb, 80);
        }
      };
      animId = window.setTimeout(poll, 5);
    }

    const tick = (nowInput?: number) => {
      if (isDisposed) return;
      const now = typeof nowInput === 'number' ? nowInput : performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      if (isVisible && isIntersecting) {
        const targetIndex = spotlightRef.current;

        // Trigger smooth 3D player stage transition whenever spotlight alternates
        if (targetIndex !== lastRenderedSpotlight) {
          lastRenderedSpotlight = targetIndex;
          const activeMeta = competitionsRef.current[targetIndex];
          const activeNode = medallions[targetIndex];
          if (activeMeta) {
            const pTex = playerTextureByUrl.get(activeMeta.playerVisualUrl) ?? null;
            if (pTex && loadedPlayerUrls.has(activeMeta.playerVisualUrl)) {
              playerCardMat.map = pTex;
              playerCardMat.color.setHex(0xffffff);
              playerCardMat.needsUpdate = true;
            }
            _targetAccentColor.set(activeMeta.accentHex);
            stageRimMat.color.copy(_targetAccentColor);
            stageRimMat.emissive.copy(_targetAccentColor);
          }
          if (activeNode) {
            stageCrestMat.map = activeNode.faceTexture;
            stageCrestMat.needsUpdate = true;
          }
          stageFlipPulse = 0.28;
        }

        const desiredOrbitAngle = -((targetIndex / count) * Math.PI * 2);
        let deltaAngle = desiredOrbitAngle - currentOrbitAngle;
        while (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
        while (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
        currentOrbitAngle += deltaAngle * (1 - Math.exp(-5.4 * dt));

        // Animate 3D Player Stage gentle front-facing sway, floating, & pointer parallax
        stageFlipPulse = THREE.MathUtils.damp(stageFlipPulse, 0, 7.2, dt);
        const t = now * 0.001;
        playerStage.rotation.y =
          Math.sin(t * 0.85) * 0.14 + stageFlipPulse + pointerNormX * 0.22;
        playerStage.position.y = 0.34 + Math.sin(t * 1.6) * 0.045;
        const stageScaleTarget = stageFlipPulse > 0.06 ? 0.94 : 1.0;
        const nextStageScale = THREE.MathUtils.damp(playerStage.scale.x, stageScaleTarget, 8, dt);
        playerStage.scale.setScalar(nextStageScale);

        stageCrestGroup.rotation.y = Math.sin(t * 1.3) * 0.22;
        outerRingMesh.rotation.y -= dt * 0.04;
        tickInstanced.rotation.y -= dt * 0.04;

        const orbitRadiusX = 3.55;
        const orbitRadiusZ = 3.25;

        medallions.forEach((node) => {
          const theta = node.baseAngle + currentOrbitAngle;
          const x = Math.sin(theta) * orbitRadiusX;
          const z = Math.cos(theta) * orbitRadiusZ;
          const frontFactor = Math.max(0, (z / orbitRadiusZ + 1) * 0.5);
          const isSpotlight = node.index === targetIndex;
          const isHovered = node.index === hoverRef.current;

          const targetScale = isSpotlight ? 1.24 : isHovered ? 1.1 : 0.72 + frontFactor * 0.2;
          const targetY =
            (isSpotlight ? -0.35 : -0.45 + (frontFactor - 0.5) * 0.18) +
            Math.sin(t * 1.4 + node.index * 0.6) * 0.035;

          node.group.position.x = THREE.MathUtils.damp(node.group.position.x, x, 9, dt);
          node.group.position.z = THREE.MathUtils.damp(node.group.position.z, z, 9, dt);
          node.group.position.y = THREE.MathUtils.damp(node.group.position.y, targetY, 8, dt);

          const nextScale = THREE.MathUtils.damp(node.group.scale.x, targetScale, 8, dt);
          node.group.scale.setScalar(nextScale);
          node.group.lookAt(camera.position.x, node.group.position.y + 0.35, camera.position.z);

          node.rimMat.emissiveIntensity = 0;
        });

        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(() => tick());
      } else {
        animId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      tick(performance.now());
    } else {
      animId = requestAnimationFrame(tick);
    }

    return () => {
      isDisposed = true;
      sceneSyncRef.current = null;
      cancelAnimationFrame(animId);
      clearTimeout(animId);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('click', handleClick);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      document.removeEventListener('visibilitychange', handleVisibility);
      resizeObserver.disconnect();
      intersectionObserver.disconnect();

      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      disposableTextures.forEach((t) => t.dispose());
      envTarget.dispose();
      renderer.dispose();
    };
  }, [compKey]);

  useEffect(() => {
    sceneSyncRef.current?.();
  }, [countsKey, themeKey]);

  const activeComp = competitions[spotlightIndex] || competitions[0];
  const activeCount = activeComp ? matchCountByCode[activeComp.code] || 0 : 0;

  const stepSpotlight = (dir: -1 | 1) => {
    setSpotlightIndex((prev) => (prev + dir + competitions.length) % competitions.length);
  };

  return (
    <div
      className="rounded-3xl overflow-hidden shadow-md"
      style={{ background: 'var(--surface-inset)' }}
    >
      {/* Clean Top Readout Bar (Borderless, zero "3D Competition Orbit · 12 Leagues" text) */}
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
        style={{ background: 'var(--surface-subtle)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {activeComp && (
            <img
              src={activeComp.crestUrl}
              alt={`${activeComp.shortName} crest`}
              referrerPolicy="no-referrer"
              className="w-6 h-6 object-contain rounded bg-white/95 p-0.5 shrink-0"
            />
          )}
          <div className="min-w-0 flex items-center gap-2">
            <span className="font-display font-bold text-xs sm:text-sm text-[var(--text-primary)] truncate">
              {activeComp?.shortName}
            </span>
            <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline truncate">
              {activeComp?.popularClub}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {selectedCompetitionCode && (
            <button
              type="button"
              onClick={() => onSelectCompetition(null)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-[var(--accent)] hover:opacity-85 cursor-pointer"
              style={{ background: 'var(--accent-soft)' }}
            >
              Show All Leagues
            </button>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous competition"
              onClick={() => stepSpotlight(-1)}
              className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:opacity-80 cursor-pointer"
              style={{ background: 'var(--card-bg)' }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next competition"
              onClick={() => stepSpotlight(1)}
              className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:opacity-80 cursor-pointer"
              style={{ background: 'var(--card-bg)' }}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Three.js Stadium Orbit + Animated 3D Player Stage (Locked aspect ratio for identical mobile/desktop framing) */}
      <div
        ref={containerRef}
        className="relative w-full aspect-[4/3] sm:aspect-[16/10] max-h-[500px] flex items-center justify-center overflow-hidden"
      >
        {fallbackMode ? (
          <div className="p-4 flex items-center justify-center gap-5">
            {activeComp && (
              <img
                src={activeComp.playerVisualUrl}
                alt={`${activeComp.popularClub} 3D player showcase`}
                referrerPolicy="no-referrer"
                className="h-44 w-32 object-cover rounded-2xl shadow-md"
              />
            )}
            <div className="space-y-2">
              {activeComp && (
                <img
                  src={activeComp.crestUrl}
                  alt={`${activeComp.shortName} crest`}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 object-contain rounded-xl bg-white p-1"
                />
              )}
              <div className="font-display font-bold text-base text-[var(--text-primary)]">
                {activeComp?.shortName}
              </div>
              <div className="text-xs text-[var(--text-muted)]">
                {activeComp?.popularClub} · {activeCount} active today
              </div>
            </div>
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            className="w-full h-full block"
            aria-label="Interactive 3D orbital competition crests and player showcase"
          />
        )}
      </div>

      {/* Interactive Spotlight Readout & 12 Real League Crest Selector Rail (Borderless) */}
      <div
        className="px-4 py-3 space-y-2.5"
        style={{ background: 'var(--surface-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="font-mono-num text-xs font-extrabold shrink-0"
              style={{ color: activeComp?.accentHex || 'var(--accent)' }}
            >
              {activeComp?.code}
            </span>
            <span className="font-display font-bold text-sm text-[var(--text-primary)] truncate">
              {activeComp?.shortName}
            </span>
            <span className="text-[11px] font-medium text-[var(--text-muted)] hidden sm:inline truncate">
              {activeComp?.popularClub}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!activeComp) return;
              onSelectCompetition(
                selectedCompetitionCode === activeComp.code ? null : activeComp.code
              );
            }}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[var(--accent)] hover:underline cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            {selectedCompetitionCode === activeComp?.code
              ? 'Filtering Today Slate'
              : activeCount > 0
                ? `Filter ${activeCount} ${activeCount === 1 ? 'fixture' : 'fixtures'}`
                : 'Filter Competition'}
          </button>
        </div>

        {/* All 12 Competition Selector Buttons with Real Emblems (Borderless) */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          {competitions.map((comp, idx) => {
            const isSpotlight = idx === spotlightIndex;
            const isFiltered = selectedCompetitionCode === comp.code;
            const liveCount = matchCountByCode[comp.code] || 0;
            return (
              <button
                key={comp.code}
                type="button"
                onClick={() => {
                  setSpotlightIndex(idx);
                  onSelectCompetition(
                    selectedCompetitionCode === comp.code ? null : comp.code
                  );
                }}
                title={`${comp.shortName} · ${comp.popularClub}`}
                className={`px-2 py-1.5 rounded-lg text-left transition-all cursor-pointer flex items-center gap-1.5 min-w-0 ${
                  isFiltered || isSpotlight ? 'shadow-xs' : 'opacity-90 hover:opacity-100'
                }`}
                style={{
                  background: isFiltered
                    ? 'var(--accent-soft)'
                    : isSpotlight
                      ? 'var(--card-bg)'
                      : 'var(--surface-inset)',
                }}
              >
                <img
                  src={comp.crestUrl}
                  alt={comp.shortName}
                  referrerPolicy="no-referrer"
                  className="w-5 h-5 object-contain rounded-sm bg-white p-0.5 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-mono-num text-[10.5px] font-extrabold text-[var(--text-primary)] leading-tight truncate">
                    {comp.code}
                  </div>
                  <div className="text-[9.5px] text-[var(--text-muted)] truncate leading-tight">
                    {liveCount > 0
                      ? `${liveCount} scheduled`
                      : comp.shortName.replace('UEFA ', '').replace('FIFA ', '')}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { quadtree } from 'd3-quadtree';
import {
  ArrowLeft,
  Crosshair,
  Layers,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildBilateralButterfly,
  buildContextualBranches,
  computeClusterBreathingOffsets,
  type ButterflyEndpoint,
  type ContextualBranchItem,
  type ForensicNetwork,
  type SceneNode,
  type VisibleNetworkScene,
} from '../engine/networkModel';
import type {
  ContextualBranchCategory,
  GraphInteractionMode,
  NodeRole,
  RoleVisibilityFilter,
  WorkspaceLayoutMode,
} from '../types/forensics';
import { formatRawAmount, truncateHex } from '../utils/formatters';

interface ForensicsNetworkCanvasProps {
  caseId: string | null;
  network: ForensicNetwork | null;
  scene: VisibleNetworkScene | null;
  roleFilter: RoleVisibilityFilter;
  highlightedAddresses: Set<string>;
  interactionMode: GraphInteractionMode;
  layoutMode: WorkspaceLayoutMode;
  selectedAddress: string | null;
  focusedCategory: ContextualBranchCategory | null;
  selectedEdgeId: string | null;
  expandedWings: { left: boolean; right: boolean };
  isPresenting: boolean;
  onSelectWallet: (address: string) => void;
  onClearSelection: () => void;
  onExpandCluster: (clusterId: string) => void;
  onCollapseAllClusters: () => void;
  onSelectBranchCategory: (category: ContextualBranchCategory) => void;
  onSelectButterflyEndpoint: (ep: ButterflyEndpoint) => void;
  onToggleExpandWing: (wing: 'left' | 'right') => void;
  onOpenAnalyticsForWallet: () => void;
  onExitPresentation: () => void;
}

const ROLE_COLORS: Record<NodeRole, string> = {
  origin: '#A4EDF5',
  intermediate: '#579D91',
  boundary: '#D9A62D',
  exit: '#C16D7B',
};

const CANVAS_BG = '#151A24';
const COLOR_ACCENT = '#009DFF';
const COLOR_EDGE = '#657185';
const COLOR_BORDER = '#303949';

/**
 * Exact solver for CSS cubic-bezier(0.22, 1, 0.36, 1) used for major graph transitions.
 */
function easeGraphBezier(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Solve x(u) = t for P1=(0.22, 1), P2=(0.36, 1)
  const cx = 3 * 0.22;
  const bx = 3 * (0.36 - 0.22) - cx;
  const ax = 1 - cx - bx;

  let u = t;
  for (let i = 0; i < 5; i++) {
    const xu = ((ax * u + bx) * u + cx) * u - t;
    const dxu = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(dxu) < 1e-5) break;
    u -= xu / dxu;
    if (u < 0) u = 0;
    else if (u > 1) u = 1;
  }
  const cy = 3 * 1.0;
  const by = 3 * (1.0 - 1.0) - cy;
  const ay = 1 - cy - by;
  return ((ay * u + by) * u + cy) * u;
}

function easeOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) * (1 - c);
}

interface AnimNodeState {
  x: number;
  y: number;
  r: number;
  opacity: number;
  startX: number;
  startY: number;
  startR: number;
  startOpacity: number;
  targetX: number;
  targetY: number;
  targetR: number;
  targetOpacity: number;
  startTime: number;
  duration: number;
}

interface CameraState {
  panX: number;
  panY: number;
  zoom: number;
  startPanX: number;
  startPanY: number;
  startZoom: number;
  targetPanX: number;
  targetPanY: number;
  targetZoom: number;
  startTime: number;
  duration: number;
  animating: boolean;
}

export function ForensicsNetworkCanvas({
  caseId,
  network,
  scene,
  roleFilter,
  highlightedAddresses,
  interactionMode,
  layoutMode,
  selectedAddress,
  focusedCategory,
  selectedEdgeId,
  expandedWings,
  isPresenting,
  onSelectWallet,
  onClearSelection,
  onExpandCluster,
  onCollapseAllClusters,
  onSelectBranchCategory,
  onSelectButterflyEndpoint,
  onToggleExpandWing,
  onOpenAnalyticsForWallet,
  onExitPresentation,
}: ForensicsNetworkCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const contextualLayerRef = useRef<HTMLDivElement | null>(null);
  const butterflyLayerRef = useRef<HTMLDivElement | null>(null);

  const [size, setSize] = useState({ width: 1200, height: 760 });
  const [hoveredNode, setHoveredNode] = useState<{
    node: SceneNode;
    sx: number;
    sy: number;
  } | null>(null);
  const [hoveredBranch, setHoveredBranch] = useState<ContextualBranchCategory | null>(null);
  const [hoveredEndpointId, setHoveredEndpointId] = useState<string | null>(null);

  // Playback state for hop progression
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [displayHop, setDisplayHop] = useState(0);
  const [branchesRevealed, setBranchesRevealed] = useState(false);
  const [butterflyProgress, setButterflyProgress] = useState(1);

  const animNodesRef = useRef<Map<string, AnimNodeState>>(new Map());
  const camRef = useRef<CameraState>({
    panX: 0,
    panY: 0,
    zoom: 1,
    startPanX: 0,
    startPanY: 0,
    startZoom: 1,
    targetPanX: 0,
    targetPanY: 0,
    targetZoom: 1,
    startTime: 0,
    duration: 0,
    animating: false,
  });

  // Butterfly screen origin interpolation (from contextual node screen coords -> viewport center)
  const butterflyOriginAnimRef = useRef<{
    active: boolean;
    startDx: number;
    startDy: number;
    startTime: number;
    duration: number;
  }>({ active: false, startDx: 0, startDy: 0, startTime: 0, duration: 950 });

  const hoverIdRef = useRef<string | null>(null);
  const hoverAnimRef = useRef<Map<string, number>>(new Map()); // nodeId -> 0..1 hover factor
  const pointerRef = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  }>({ dragging: false, moved: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 });

  const playbackHopRef = useRef<number>(999);
  const isPlayingRef = useRef(false);
  const speedRef = useRef(1);
  const requestDrawRef = useRef<() => void>(() => {});
  const lastCaseIdRef = useRef<string | null>(null);

  isPlayingRef.current = isPlaying;
  speedRef.current = speed;

  // Derived contextual branches for selected wallet
  const contextualBranches = useMemo<ContextualBranchItem[]>(() => {
    if (!network || !selectedAddress || interactionMode !== 'contextual') return [];
    return buildContextualBranches(network, selectedAddress);
  }, [network, selectedAddress, interactionMode]);

  // Derived bilateral butterfly layout for focused relationship exploration
  const butterfly = useMemo(() => {
    if (!network || !selectedAddress || interactionMode !== 'focused' || !focusedCategory) {
      return null;
    }
    return buildBilateralButterfly(
      network,
      selectedAddress,
      focusedCategory,
      expandedWings,
      (raw) => formatRawAmount(raw, network.result.decimals, network.result.asset)
    );
  }, [network, selectedAddress, interactionMode, focusedCategory, expandedWings]);

  // Keep latest props in refs for RAF render loop without tearing down canvas
  const sceneRef = useRef(scene);
  const networkRef = useRef(network);
  const roleFilterRef = useRef(roleFilter);
  const highlightedRef = useRef(highlightedAddresses);
  const interactionModeRef = useRef(interactionMode);
  const selectedAddressRef = useRef(selectedAddress);
  const sizeRef = useRef(size);

  sceneRef.current = scene;
  networkRef.current = network;
  roleFilterRef.current = roleFilter;
  highlightedRef.current = highlightedAddresses;
  interactionModeRef.current = interactionMode;
  selectedAddressRef.current = selectedAddress;
  sizeRef.current = size;

  // Compute spatial quadtree from current settled scene coordinates for O(log N) hit testing
  const sceneQuadtree = useMemo(() => {
    if (!scene) return null;
    return quadtree<SceneNode>()
      .x((d) => d.x)
      .y((d) => d.y)
      .addAll(scene.nodes);
  }, [scene]);

  // Helper to smoothly animate camera to target pan/zoom
  const animateCameraTo = (targetPanX: number, targetPanY: number, targetZoom: number, duration = 320) => {
    const cam = camRef.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    cam.startPanX = cam.panX;
    cam.startPanY = cam.panY;
    cam.startZoom = cam.zoom;
    cam.targetPanX = targetPanX;
    cam.targetPanY = targetPanY;
    cam.targetZoom = Math.max(0.28, Math.min(4.2, targetZoom));
    cam.startTime = performance.now();
    cam.duration = reduced ? 1 : duration;
    cam.animating = true;
    requestDrawRef.current();
  };

  const fitOverviewCamera = (immediate = false) => {
    if (!scene || scene.nodes.length === 0) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of scene.nodes) {
      if (n.x - n.radius < minX) minX = n.x - n.radius;
      if (n.x + n.radius > maxX) maxX = n.x + n.radius;
      if (n.y - n.radius < minY) minY = n.y - n.radius;
      if (n.y + n.radius > maxY) maxY = n.y + n.radius;
    }
    const spanW = Math.max(200, maxX - minX + 120);
    const spanH = Math.max(160, maxY - minY + 120);
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const { width, height } = sizeRef.current;
    const targetZoom = Math.min(1.45, Math.max(0.45, Math.min((width - 80) / spanW, (height - 96) / spanH)));
    const targetPanX = -cx * targetZoom;
    const targetPanY = -cy * targetZoom;

    if (immediate) {
      const cam = camRef.current;
      cam.panX = targetPanX;
      cam.panY = targetPanY;
      cam.zoom = targetZoom;
      cam.targetPanX = targetPanX;
      cam.targetPanY = targetPanY;
      cam.targetZoom = targetZoom;
      cam.animating = false;
      requestDrawRef.current();
    } else {
      animateCameraTo(targetPanX, targetPanY, targetZoom, 320);
    }
  };

  // Continuous ResizeObserver so workspace splits (100% -> 62/38 -> 40/60) never jump or reset graph
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        const h = Math.max(240, Math.floor(entry.contentRect.height));
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
        requestDrawRef.current();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset camera & playback cleanly only when caseId changes
  useEffect(() => {
    if (!scene || !caseId) return;
    if (lastCaseIdRef.current !== caseId) {
      lastCaseIdRef.current = caseId;
      animNodesRef.current.clear();
      playbackHopRef.current = scene.maxHop;
      setDisplayHop(scene.maxHop);
      setIsPlaying(false);
      fitOverviewCamera(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId, scene]);

  // Synchronize node animation targets whenever scene, interactionMode, selection, or filters change
  useEffect(() => {
    if (!scene) return;
    const now = performance.now();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const map = animNodesRef.current;
    const selectedSceneId = selectedAddress
      ? scene.walletToSceneNodeId.get(selectedAddress.toLowerCase()) || null
      : null;

    const breathingOffsets =
      interactionMode === 'contextual' && selectedSceneId
        ? computeClusterBreathingOffsets(scene, selectedSceneId)
        : new Map<string, { dx: number; dy: number }>();

    // Determine 1-hop connected neighbor scene IDs when a node is selected
    const neighborIds = new Set<string>();
    if (selectedSceneId) {
      neighborIds.add(selectedSceneId);
      for (const e of scene.edges) {
        if (e.sourceId === selectedSceneId) neighborIds.add(e.targetId);
        if (e.targetId === selectedSceneId) neighborIds.add(e.sourceId);
      }
    }

    const modeDuration = reduced
      ? 1
      : interactionMode === 'focused'
      ? 920
      : interactionMode === 'contextual'
      ? 620
      : 580;

    for (const node of scene.nodes) {
      const roleVisible = roleFilter[node.role];
      const hopVisible = node.hop <= Math.floor(playbackHopRef.current + 0.01);
      const isSelected = node.id === selectedSceneId;
      const isNeighbor = neighborIds.has(node.id);
      const hasHighlightFilter = highlightedAddresses.size > 0;
      const isHighlighted =
        node.address !== null && highlightedAddresses.has(node.address.toLowerCase());

      const offset = breathingOffsets.get(node.id) ?? { dx: 0, dy: 0 };
      const tx = node.x + offset.dx;
      const ty = node.y + offset.dy;

      let tr = node.radius;
      if (isSelected && interactionMode !== 'overview') {
        tr = 22; // 44px focused entity diameter
      } else if (isHighlighted) {
        tr = Math.max(node.radius * 1.25, 10);
      }

      let tOpacity = 1;
      if (!hopVisible || !roleVisible) {
        tOpacity = 0.05;
      } else if (interactionMode === 'focused') {
        tOpacity = 0.05;
      } else if (interactionMode === 'contextual' && selectedSceneId) {
        if (isSelected) tOpacity = 1;
        else if (isNeighbor) tOpacity = 0.82;
        else tOpacity = 0.2;
      } else if (hasHighlightFilter) {
        tOpacity = isHighlighted ? 1 : 0.24;
      }

      const existing = map.get(node.id);
      if (existing) {
        existing.startX = existing.x;
        existing.startY = existing.y;
        existing.startR = existing.r;
        existing.startOpacity = existing.opacity;
        existing.targetX = tx;
        existing.targetY = ty;
        existing.targetR = tr;
        existing.targetOpacity = tOpacity;
        existing.startTime = now;
        existing.duration = modeDuration;
      } else {
        // If spawned by expanding a parent cluster, start from parent anchor coordinates
        const parentAnim = node.parentSceneId ? map.get(node.parentSceneId) : undefined;
        const clusterAnim = map.get(node.clusterId);
        const seedX = parentAnim?.x ?? clusterAnim?.x ?? tx;
        const seedY = parentAnim?.y ?? clusterAnim?.y ?? ty;
        const isInitialPopulation = map.size < 4;

        map.set(node.id, {
          x: isInitialPopulation ? tx : seedX,
          y: isInitialPopulation ? ty : seedY,
          r: isInitialPopulation ? tr : 2,
          opacity: isInitialPopulation ? tOpacity : 0,
          startX: isInitialPopulation ? tx : seedX,
          startY: isInitialPopulation ? ty : seedY,
          startR: isInitialPopulation ? tr : 2,
          startOpacity: isInitialPopulation ? tOpacity : 0,
          targetX: tx,
          targetY: ty,
          targetR: tr,
          targetOpacity: tOpacity,
          startTime: now,
          duration: isInitialPopulation ? 1 : 620,
        });
      }
    }

    // Remove nodes no longer in scene (e.g. collapsed cluster members)
    const activeIds = new Set(scene.nodes.map((n) => n.id));
    for (const k of Array.from(map.keys())) {
      if (!activeIds.has(k)) map.delete(k);
    }

    // Gentle camera nudge in contextual mode so branches have comfortable room
    if (interactionMode === 'contextual' && selectedSceneId) {
      const selNode = scene.nodeById.get(selectedSceneId);
      if (selNode) {
        const cam = camRef.current;
        const { width, height } = sizeRef.current;
        const sx = width * 0.5 + cam.panX + selNode.x * cam.zoom;
        const sy = height * 0.5 + cam.panY + selNode.y * cam.zoom;
        let nextPanX = cam.panX;
        let nextPanY = cam.panY;
        if (sx > width - 270) nextPanX -= sx - (width - 270);
        if (sx < 90) nextPanX += 90 - sx;
        if (sy < 120) nextPanY += 120 - sy;
        if (sy > height - 150) nextPanY -= sy - (height - 150);
        if (nextPanX !== cam.panX || nextPanY !== cam.panY) {
          animateCameraTo(nextPanX, nextPanY, cam.zoom, 420);
        }
      }
    }

    requestDrawRef.current();
  }, [scene, interactionMode, selectedAddress, roleFilter, highlightedAddresses]);

  // Trigger staggered contextual branch entrance when entering contextual mode
  useEffect(() => {
    if (interactionMode !== 'contextual' || !selectedAddress) {
      setBranchesRevealed(false);
      return;
    }
    setBranchesRevealed(false);
    const raf = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setBranchesRevealed(true));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [interactionMode, selectedAddress]);

  // Smoothly glide selected wallet to viewport center & grow butterfly arcs when entering focused mode
  useEffect(() => {
    if (interactionMode !== 'focused' || !selectedAddress || !scene) {
      butterflyOriginAnimRef.current.active = false;
      setButterflyProgress(0);
      return;
    }

    const { width, height } = sizeRef.current;
    const cam = camRef.current;
    const selectedSceneId = scene.walletToSceneNodeId.get(selectedAddress.toLowerCase());
    const anim = selectedSceneId ? animNodesRef.current.get(selectedSceneId) : undefined;
    const curSx = anim ? width * 0.5 + cam.panX + anim.x * cam.zoom : width * 0.5;
    const curSy = anim ? height * 0.5 + cam.panY + anim.y * cam.zoom : height * 0.5;

    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    butterflyOriginAnimRef.current = {
      active: !reduced,
      startDx: curSx - width * 0.5,
      startDy: curSy - height * 0.5,
      startTime: performance.now(),
      duration: reduced ? 1 : 950,
    };

    // Animate butterfly curve growth progress (0 -> 1) over ~780ms
    setButterflyProgress(reduced ? 1 : 0);
    if (!reduced) {
      const start = performance.now();
      let rafId = 0;
      const step = (now: number) => {
        const elapsed = now - start;
        const p = Math.min(1, Math.max(0, (elapsed - 160) / 740));
        setButterflyProgress(easeGraphBezier(p));
        if (p < 1) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [interactionMode, selectedAddress, focusedCategory, scene]);

  // Smoothly refit butterfly when layoutMode changes (100% <-> 62/38 <-> 40/60)
  const butterflyScale = useMemo(() => {
    const availW = Math.max(240, size.width - 56);
    const availH = Math.max(200, size.height - 116);
    const maxItems = Math.max(
      butterfly?.leftEndpoints.length ?? 0,
      butterfly?.rightEndpoints.length ?? 0,
      1
    );
    const neededW = 1040;
    const neededH = Math.max(260, maxItems * 48 + 80);
    return Math.min(1.02, Math.max(0.45, Math.min(availW / neededW, availH / neededH)));
  }, [size.width, size.height, butterfly]);

  // Main High-DPI Canvas render + motion loop (runs ONLY while animations/playback are active)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let scheduled = false;
    let lastTickMs = performance.now();

    const drawFrame = (now: number) => {
      scheduled = false;
      const dt = Math.min(0.08, (now - lastTickMs) / 1000);
      lastTickMs = now;

      const curScene = sceneRef.current;
      const { width, height } = sizeRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== Math.floor(width * dpr) || canvas.height !== Math.floor(height * dpr)) {
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = CANVAS_BG;
      ctx.fillRect(0, 0, width, height);

      if (!curScene) return;

      let stillAnimating = false;

      // Advance hop playback if playing
      if (isPlayingRef.current) {
        const nextHop = playbackHopRef.current + dt * speedRef.current * 1.15;
        if (nextHop >= curScene.maxHop) {
          playbackHopRef.current = curScene.maxHop;
          setDisplayHop(curScene.maxHop);
          setIsPlaying(false);
        } else {
          playbackHopRef.current = nextHop;
          const rounded = Math.floor(nextHop);
          setDisplayHop((prev) => (prev !== rounded ? rounded : prev));
          stillAnimating = true;
        }
      }

      // Advance camera animation
      const cam = camRef.current;
      if (cam.animating) {
        const rawT = Math.min(1, (now - cam.startTime) / Math.max(1, cam.duration));
        const eased = easeGraphBezier(rawT);
        cam.panX = cam.startPanX + (cam.targetPanX - cam.startPanX) * eased;
        cam.panY = cam.startPanY + (cam.targetPanY - cam.startPanY) * eased;
        cam.zoom = cam.startZoom + (cam.targetZoom - cam.startZoom) * eased;
        if (rawT < 1) {
          stillAnimating = true;
        } else {
          cam.animating = false;
        }
      }

      // Advance node animations
      const animMap = animNodesRef.current;
      for (const anim of animMap.values()) {
        const rawT = Math.min(1, (now - anim.startTime) / Math.max(1, anim.duration));
        const eased = easeGraphBezier(rawT);
        anim.x = anim.startX + (anim.targetX - anim.startX) * eased;
        anim.y = anim.startY + (anim.targetY - anim.startY) * eased;
        anim.r = anim.startR + (anim.targetR - anim.startR) * eased;
        anim.opacity = anim.startOpacity + (anim.targetOpacity - anim.startOpacity) * eased;
        if (rawT < 1) stillAnimating = true;
      }

      // Advance hover interpolation smoothly (140ms)
      const activeHoverId = hoverIdRef.current;
      for (const node of curScene.nodes) {
        const curH = hoverAnimRef.current.get(node.id) ?? 0;
        const targetH = node.id === activeHoverId ? 1 : 0;
        if (Math.abs(targetH - curH) > 0.01) {
          const step = dt / 0.14;
          const nextH =
            targetH > curH ? Math.min(1, curH + step) : Math.max(0, curH - step);
          hoverAnimRef.current.set(node.id, nextH);
          stillAnimating = true;
        } else if (curH !== targetH) {
          hoverAnimRef.current.set(node.id, targetH);
        }
      }

      const halfW = width * 0.5;
      const halfH = height * 0.5;
      const toScreenX = (wx: number) => halfW + cam.panX + wx * cam.zoom;
      const toScreenY = (wy: number) => halfH + cam.panY + wy * cam.zoom;

      const curMode = interactionModeRef.current;
      const selAddr = selectedAddressRef.current;
      const selSceneId = selAddr ? curScene.walletToSceneNodeId.get(selAddr.toLowerCase()) || null : null;
      const curHopLimit = Math.floor(playbackHopRef.current + 0.01);

      // Update SVG Contextual layer transform in lockstep at 60fps
      if (contextualLayerRef.current && curMode === 'contextual' && selSceneId) {
        const selAnim = animMap.get(selSceneId);
        if (selAnim) {
          const sx = toScreenX(selAnim.x);
          const sy = toScreenY(selAnim.y);
          contextualLayerRef.current.style.transform = `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0)`;
        }
      }

      // Update SVG Bilateral Butterfly layer transform in lockstep during 950ms glide & resize
      if (butterflyLayerRef.current && curMode === 'focused') {
        const bAnim = butterflyOriginAnimRef.current;
        let cx = halfW;
        let cy = halfH;
        if (bAnim.active) {
          const rawT = Math.min(1, (now - bAnim.startTime) / Math.max(1, bAnim.duration));
          const eased = easeGraphBezier(rawT);
          cx = halfW + bAnim.startDx * (1 - eased);
          cy = halfH + bAnim.startDy * (1 - eased);
          if (rawT < 1) {
            stillAnimating = true;
          } else {
            bAnim.active = false;
          }
        }
        butterflyLayerRef.current.style.transform = `translate3d(${cx.toFixed(2)}px, ${cy.toFixed(2)}px, 0)`;
      }

      // 1. Draw Edges (gentle curved organic quadratic arcs, muted low-opacity)
      ctx.lineCap = 'round';
      for (const edge of curScene.edges) {
        if (edge.hop > curHopLimit) continue;
        const sa = animMap.get(edge.sourceId);
        const ta = animMap.get(edge.targetId);
        if (!sa || !ta) continue;

        const minOp = Math.min(sa.opacity, ta.opacity);
        if (minOp <= 0.02) continue;

        const sx = toScreenX(sa.x);
        const sy = toScreenY(sa.y);
        const tx = toScreenX(ta.x);
        const ty = toScreenY(ta.y);

        // Viewport culling
        if (
          (sx < -80 && tx < -80) ||
          (sx > width + 80 && tx > width + 80) ||
          (sy < -80 && ty < -80) ||
          (sy > height + 80 && ty > height + 80)
        ) {
          continue;
        }

        const isHoverConnected =
          activeHoverId !== null &&
          (edge.sourceId === activeHoverId || edge.targetId === activeHoverId);
        const isSelectedConnected =
          selSceneId !== null &&
          (edge.sourceId === selSceneId || edge.targetId === selSceneId);

        let strokeColor = COLOR_EDGE;
        let alpha = minOp * (curMode === 'focused' ? 0.14 : 0.34);
        let lineWidth = Math.min(2.2, 0.9 + Math.log10(edge.edgeCount + 1) * 0.65);

        if (isHoverConnected && curMode !== 'focused') {
          strokeColor = COLOR_ACCENT;
          alpha = 0.78;
          lineWidth = Math.max(lineWidth, 1.5);
        } else if (isSelectedConnected && curMode === 'contextual') {
          strokeColor = '#929DAF';
          alpha = 0.56;
        }

        const dx = tx - sx;
        const dy = ty - sy;
        // Subtle organic curvature perpendicular to edge vector
        const len = Math.hypot(dx, dy) || 1;
        const curveOffset = Math.min(26, len * 0.11);
        const mx = (sx + tx) * 0.5 - (dy / len) * curveOffset;
        const my = (sy + ty) * 0.5 + (dx / len) * curveOffset;

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, tx, ty);
        ctx.stroke();
      }

      // 2. Draw Nodes (Clusters, Primary Hubs, Standard & Supporting Wallets)
      const labelCandidates: Array<{
        text: string;
        subtext?: string;
        sx: number;
        sy: number;
        r: number;
        priority: number;
        opacity: number;
        isMono: boolean;
      }> = [];
      const nodeCircles: Array<{ sx: number; sy: number; r: number }> = [];

      // Sort by size ascending so major/focused entities paint cleanly on top
      const sortedNodes = [...curScene.nodes].sort((a, b) => a.radius - b.radius);

      for (const node of sortedNodes) {
        if (node.hop > curHopLimit) continue;
        const anim = animMap.get(node.id);
        if (!anim || anim.opacity <= 0.01) continue;

        const sx = toScreenX(anim.x);
        const sy = toScreenY(anim.y);
        const hoverFactor = easeOutQuad(hoverAnimRef.current.get(node.id) ?? 0);
        const zoomScale = Math.min(1.45, Math.max(0.75, Math.sqrt(cam.zoom)));
        const r = anim.r * zoomScale + hoverFactor * 2.2;

        if (sx < -60 || sx > width + 60 || sy < -60 || sy > height + 60) continue;
        nodeCircles.push({ sx, sy, r: node.isCluster ? r + 4 : r });

        const isSelected = node.id === selSceneId;
        const isHighlighted =
          node.address !== null && highlightedRef.current.has(node.address.toLowerCase());
        const baseColor = ROLE_COLORS[node.role];

        ctx.globalAlpha = anim.opacity;

        if (node.isCluster) {
          // Aggregated cluster node: subtle outer dashed contour + crisp inner circle
          ctx.beginPath();
          ctx.arc(sx, sy, r + 3.5, 0, Math.PI * 2);
          ctx.strokeStyle = hoverFactor > 0.1 ? COLOR_ACCENT : '#303949';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fillStyle = '#202735';
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = baseColor;
          ctx.stroke();

          // Cluster wallet count cleanly centered inside
          ctx.fillStyle = '#E1E6EF';
          ctx.font = '600 10.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(node.walletCount), sx, sy + 0.5);

          labelCandidates.push({
            text: node.label,
            subtext: node.sublabel,
            sx,
            sy,
            r: r + 4,
            priority: hoverFactor > 0.2 ? 95 : 70,
            opacity: anim.opacity,
            isMono: false,
          });
        } else {
          // Crisp dark knockout separator ring so overlapping circles stay legible
          ctx.beginPath();
          ctx.arc(sx, sy, r + 1.5, 0, Math.PI * 2);
          ctx.fillStyle = CANVAS_BG;
          ctx.fill();

          // Primary circle fill
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fillStyle = isSelected && curMode !== 'overview' ? COLOR_ACCENT : baseColor;
          ctx.fill();

          // Restrained selection or finding highlight ring (no glow)
          if (isSelected && curMode !== 'overview') {
            ctx.beginPath();
            ctx.arc(sx, sy, r + 4.5, 0, Math.PI * 2);
            ctx.strokeStyle = COLOR_ACCENT;
            ctx.lineWidth = 1.5;
            ctx.stroke();
          } else if (isHighlighted || hoverFactor > 0.15) {
            ctx.beginPath();
            ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
            ctx.strokeStyle = COLOR_ACCENT;
            ctx.lineWidth = 1.3;
            ctx.stroke();
          }

          // Decide selective label priority (skip dimmed nodes in contextual mode so branches stay crisp)
          const showInContextual = curMode !== 'contextual' || anim.opacity >= 0.45;
          const showByLOD =
            showInContextual &&
            (isSelected ||
              hoverFactor > 0.2 ||
              isHighlighted ||
              node.role === 'origin' ||
              node.role === 'exit' ||
              node.role === 'boundary' ||
              node.tier === 'major' ||
              (node.tier === 'significant' && cam.zoom >= 0.85) ||
              (node.tier === 'standard' && cam.zoom >= 1.45) ||
              (node.tier === 'supporting' && cam.zoom >= 2.2));

          if (showByLOD && curMode !== 'focused') {
            const priority = isSelected
              ? 100
              : hoverFactor > 0.2
              ? 98
              : node.role === 'origin'
              ? 92
              : isHighlighted
              ? 88
              : node.role === 'exit' || node.role === 'boundary'
              ? 78
              : node.tier === 'major'
              ? 68
              : 45;

            labelCandidates.push({
              text: node.label,
              sx,
              sy,
              r,
              priority,
              opacity: anim.opacity,
              isMono: !node.label.includes(' '),
            });
          }
        }
      }

      // 3. Collision-filtered selective labels (10.5px, checks both prior labels AND node circles)
      if (curMode !== 'focused') {
        labelCandidates.sort((a, b) => b.priority - a.priority);
        const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        for (const lbl of labelCandidates) {
          if (curMode === 'contextual' && lbl.opacity < 0.45) continue;
          ctx.font = lbl.isMono
            ? '500 10.5px "JetBrains Mono", monospace'
            : '500 10.5px "Plus Jakarta Sans", sans-serif';
          const tw = ctx.measureText(lbl.text).width;
          const x1 = lbl.sx - tw * 0.5 - 8;
          const x2 = lbl.sx + tw * 0.5 + 8;
          const y1 = lbl.sy + lbl.r + 5;
          const y2 = y1 + (lbl.subtext ? 28 : 17);

          let collides = false;
          if (lbl.priority < 95) {
            for (const b of placedBoxes) {
              if (x1 < b.x2 && x2 > b.x1 && y1 < b.y2 && y2 > b.y1) {
                collides = true;
                break;
              }
            }
            if (!collides) {
              for (const nc of nodeCircles) {
                if (
                  Math.abs(nc.sx - lbl.sx) < 2 &&
                  Math.abs(nc.sy - lbl.sy) < 2
                ) {
                  continue; // own node
                }
                if (
                  x1 < nc.sx + nc.r + 4 &&
                  x2 > nc.sx - nc.r - 4 &&
                  y1 < nc.sy + nc.r + 4 &&
                  y2 > nc.sy - nc.r - 4
                ) {
                  collides = true;
                  break;
                }
              }
            }
          }
          if (collides) continue;
          placedBoxes.push({ x1, y1, x2, y2 });

          ctx.globalAlpha = Math.min(1, lbl.opacity * 0.92);
          ctx.fillStyle = '#E1E6EF';
          ctx.fillText(lbl.text, lbl.sx, y1);
          if (lbl.subtext) {
            ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
            ctx.fillStyle = '#929DAF';
            ctx.fillText(lbl.subtext, lbl.sx, y1 + 13);
          }
        }
      }

      ctx.globalAlpha = 1;

      if (stillAnimating) {
        scheduled = true;
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const requestDraw = () => {
      if (!scheduled) {
        scheduled = true;
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    requestDrawRef.current = requestDraw;
    requestDraw();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [size, isPlaying, interactionMode, butterflyProgress]);

  // Trigger canvas redraw when hover state changes
  useEffect(() => {
    requestDrawRef.current();
  }, [hoveredNode, selectedEdgeId]);

  // Hit-testing helper in world space
  const hitTestSceneNode = (sx: number, sy: number): SceneNode | null => {
    if (!sceneQuadtree || !scene || interactionMode === 'focused') return null;
    const cam = camRef.current;
    const { width, height } = sizeRef.current;
    const wx = (sx - width * 0.5 - cam.panX) / cam.zoom;
    const wy = (sy - height * 0.5 - cam.panY) / cam.zoom;

    // Check animated node offsets first so breathing positions match hit detection cleanly
    let best: SceneNode | null = null;
    let bestDist = Infinity;
    for (const node of scene.nodes) {
      const anim = animNodesRef.current.get(node.id);
      const nx = anim ? anim.x : node.x;
      const ny = anim ? anim.y : node.y;
      const nr = (anim ? anim.r : node.radius) + 7 / cam.zoom;
      const d = Math.hypot(wx - nx, wy - ny);
      if (d <= nr && d < bestDist) {
        bestDist = d;
        best = node;
      }
    }
    return best;
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    pointerRef.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: camRef.current.panX,
      startPanY: camRef.current.panY,
    };
    camRef.current.animating = false;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (pointerRef.current.dragging) {
      const dx = e.clientX - pointerRef.current.startX;
      const dy = e.clientY - pointerRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        pointerRef.current.moved = true;
      }
      if (pointerRef.current.moved && interactionMode !== 'focused') {
        camRef.current.panX = pointerRef.current.startPanX + dx;
        camRef.current.panY = pointerRef.current.startPanY + dy;
        setHoveredNode(null);
        requestDrawRef.current();
      }
      return;
    }

    const hit = hitTestSceneNode(sx, sy);
    const nextHoverId = hit?.id ?? null;
    if (hoverIdRef.current !== nextHoverId) {
      hoverIdRef.current = nextHoverId;
      requestDrawRef.current();
    }
    if (hit) {
      const anim = animNodesRef.current.get(hit.id);
      const cam = camRef.current;
      const nodeSx = size.width * 0.5 + cam.panX + (anim ? anim.x : hit.x) * cam.zoom;
      const nodeSy = size.height * 0.5 + cam.panY + (anim ? anim.y : hit.y) * cam.zoom;
      setHoveredNode({ node: hit, sx: nodeSx, sy: nodeSy });
    } else {
      setHoveredNode(null);
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const wasMoved = pointerRef.current.moved;
    pointerRef.current.dragging = false;
    pointerRef.current.moved = false;
    if (wasMoved) return;

    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const hit = hitTestSceneNode(sx, sy);

    if (hit) {
      hoverIdRef.current = null;
      setHoveredNode(null);
      if (hit.isCluster) {
        onExpandCluster(hit.id);
      } else if (hit.address) {
        onSelectWallet(hit.address);
      }
    } else if (interactionMode === 'contextual') {
      setHoveredNode(null);
      onClearSelection();
    }
  };

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    if (interactionMode === 'focused') return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    const cam = camRef.current;
    cam.animating = false;
    const factor = e.deltaY < 0 ? 1.11 : 0.9;
    const nextZoom = Math.min(4.2, Math.max(0.28, cam.zoom * factor));
    const ratio = nextZoom / cam.zoom;

    const dx = sx - size.width * 0.5 - cam.panX;
    const dy = sy - size.height * 0.5 - cam.panY;
    cam.panX = sx - size.width * 0.5 - dx * ratio;
    cam.panY = sy - size.height * 0.5 - dy * ratio;
    cam.zoom = nextZoom;

    // Semantic zoom auto-expansion when zooming deep over a cluster
    if (nextZoom > 1.75 && scene) {
      const hit = hitTestSceneNode(sx, sy);
      if (hit?.isCluster) {
        onExpandCluster(hit.id);
      }
    }

    requestDrawRef.current();
  };

  const handlePlayToggle = () => {
    if (!scene) return;
    if (isPlaying) {
      setIsPlaying(false);
    } else {
      if (playbackHopRef.current >= scene.maxHop) {
        playbackHopRef.current = 0;
        setDisplayHop(0);
      }
      setIsPlaying(true);
      requestDrawRef.current();
    }
  };

  const handleReplay = () => {
    if (!scene) return;
    playbackHopRef.current = 0;
    setDisplayHop(0);
    setIsPlaying(true);
    requestDrawRef.current();
  };

  // Update node hop opacities immediately during playback ticks
  useEffect(() => {
    if (!scene) return;
    const now = performance.now();
    for (const node of scene.nodes) {
      const anim = animNodesRef.current.get(node.id);
      if (!anim) continue;
      const visible = node.hop <= displayHop;
      if (visible && anim.targetOpacity < 0.5 && roleFilter[node.role]) {
        anim.startOpacity = anim.opacity;
        anim.targetOpacity = 1;
        anim.startTime = now;
        anim.duration = 280;
      } else if (!visible && anim.targetOpacity > 0.1) {
        anim.startOpacity = anim.opacity;
        anim.targetOpacity = 0.04;
        anim.startTime = now;
        anim.duration = 160;
      }
    }
    requestDrawRef.current();
  }, [displayHop, scene, roleFilter]);

  // Compute directional side and initial screen coords for contextual branches
  const contextualAnchor = useMemo(() => {
    if (!scene || !selectedAddress || interactionMode !== 'contextual') {
      return { dir: 1 as 1 | -1, sx: size.width * 0.5, sy: size.height * 0.5 };
    }
    const sid = scene.walletToSceneNodeId.get(selectedAddress.toLowerCase());
    const sn = sid ? scene.nodeById.get(sid) : undefined;
    if (!sn) return { dir: 1 as 1 | -1, sx: size.width * 0.5, sy: size.height * 0.5 };
    const anim = animNodesRef.current.get(sid!);
    const wx = anim ? anim.x : sn.x;
    const wy = anim ? anim.y : sn.y;
    const sx = size.width * 0.5 + camRef.current.panX + wx * camRef.current.zoom;
    const sy = size.height * 0.5 + camRef.current.panY + wy * camRef.current.zoom;
    return {
      dir: (sx > size.width - 280 ? -1 : 1) as 1 | -1,
      sx,
      sy,
    };
  }, [scene, selectedAddress, interactionMode, size.width, size.height]);
  const branchDirection = contextualAnchor.dir;

  // All available categories for focused mode top bar switcher
  const allFocusedCategories = useMemo(() => {
    if (!network || !selectedAddress || interactionMode !== 'focused') return [];
    return buildContextualBranches(network, selectedAddress);
  }, [network, selectedAddress, interactionMode]);

  const wrapperClass = isPresenting
    ? 'fixed inset-0 z-40 w-screen h-screen bg-[#151A24] overflow-hidden select-none'
    : 'relative w-full h-full bg-[#151A24] overflow-hidden select-none';

  return (
    <div
      ref={containerRef}
      className={wrapperClass}
      data-testid="graph-stage"
      data-interaction-mode={interactionMode}
      data-layout-mode={layoutMode}
    >
      {/* High-DPI 2D Network Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          pointerRef.current.dragging = false;
          hoverIdRef.current = null;
          setHoveredNode(null);
          requestDrawRef.current();
        }}
        onWheel={handleWheel}
        onDoubleClick={() => {
          if (interactionMode === 'overview') fitOverviewCamera();
        }}
        className={`block w-full h-full ${
          hoveredNode ? 'cursor-pointer' : interactionMode === 'focused' ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
        }`}
      />

      {/* Empty state if no case result */}
      {!scene && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <p className="text-[13px] text-[#929DAF]">
            Select an existing case or start a new investigation trace.
          </p>
        </div>
      )}

      {/* FIRST INTERACTION: Contextual Wallet Selection & Dotted Bézier Branches */}
      {interactionMode === 'contextual' && selectedAddress && contextualBranches.length > 0 && (
        <div
          ref={contextualLayerRef}
          className="absolute left-0 top-0 pointer-events-none z-10"
          style={{
            willChange: 'transform',
            transform: `translate3d(${contextualAnchor.sx.toFixed(2)}px, ${contextualAnchor.sy.toFixed(2)}px, 0)`,
          }}
        >
          {/* Dotted cubic Bézier curves radiating cleanly to vertical endpoints */}
          <svg
            className="overflow-visible pointer-events-none"
            width={1}
            height={1}
            aria-hidden="true"
          >
            <circle
              cx={0}
              cy={0}
              r={26}
              fill="none"
              stroke={COLOR_ACCENT}
              strokeWidth={1.4}
              strokeOpacity={0.85}
            />
            {contextualBranches.map((branch, idx) => {
              const count = contextualBranches.length;
              const spacing = count > 6 ? 34 : 38;
              const ey = (idx - (count - 1) * 0.5) * spacing;
              const ex = branchDirection * 158;
              const startX = branchDirection * 26;
              const c1x = startX + branchDirection * 58;
              const c2x = ex - branchDirection * 52;
              const d = `M ${startX} 0 C ${c1x} 0, ${c2x} ${ey}, ${ex} ${ey}`;
              const isHover = hoveredBranch === branch.category;

              return (
                <path
                  key={branch.category}
                  d={d}
                  fill="none"
                  stroke={isHover ? COLOR_ACCENT : '#657185'}
                  strokeWidth={isHover ? 1.6 : 1.25}
                  strokeDasharray="3 3.5"
                  style={{
                    opacity: branchesRevealed ? (isHover ? 1 : 0.85) : 0,
                    transitionProperty: 'opacity, stroke, stroke-width',
                    transitionDuration: '520ms',
                    transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    transitionDelay: `${idx * 25}ms`,
                  }}
                />
              );
            })}
          </svg>

          {/* Interactive Branch Endpoints (accessible native buttons aligned to curve tips) */}
          {contextualBranches.map((branch, idx) => {
            const count = contextualBranches.length;
            const spacing = count > 6 ? 34 : 38;
            const ey = (idx - (count - 1) * 0.5) * spacing;
            const ex = branchDirection * 158;
            const isHover = hoveredBranch === branch.category;

            return (
              <button
                key={branch.category}
                type="button"
                onClick={(ev) => {
                  ev.stopPropagation();
                  onSelectBranchCategory(branch.category);
                }}
                onMouseEnter={() => setHoveredBranch(branch.category)}
                onMouseLeave={() => setHoveredBranch(null)}
                style={{
                  left: `${ex}px`,
                  top: `${ey}px`,
                  transform:
                    branchDirection === 1
                      ? `translate(-4px, -50%) scale(${branchesRevealed ? 1 : 0.92})`
                      : `translate(calc(-100% + 4px), -50%) scale(${branchesRevealed ? 1 : 0.92})`,
                  opacity: branchesRevealed ? 1 : 0,
                  transitionProperty: 'opacity, transform',
                  transitionDuration: '520ms',
                  transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
                  transitionDelay: `${idx * 25 + 60}ms`,
                }}
                className={`pointer-events-auto absolute inline-flex items-center gap-2 px-2 py-1 rounded-[4px] whitespace-nowrap cursor-pointer ${
                  branchDirection === -1 ? 'flex-row-reverse text-right' : 'text-left'
                } ${isHover ? 'bg-[#242D3B] text-[#E1E6EF]' : 'bg-[#151A24]/90 text-[#E1E6EF] hover:bg-[#242D3B]'}`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-[#151A24]"
                  style={{
                    backgroundColor: isHover ? COLOR_ACCENT : branch.accentColor,
                  }}
                  aria-hidden="true"
                />
                <span className="text-[11.5px] font-medium">{branch.label}</span>
                <span className="text-[11px] font-mono-tabular text-[#929DAF]">
                  {branch.count.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* SECOND INTERACTION: Centered Bilateral Butterfly Relationship Visualization */}
      {interactionMode === 'focused' && butterfly && (
        <>
          {/* Category Switcher Strip at Top of Focused Graph */}
          {!isPresenting && allFocusedCategories.length > 0 && (
            <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
              <div className="pointer-events-auto flex flex-nowrap items-center gap-1 overflow-x-auto max-w-full bg-[#191F2B] border border-[#303949] rounded-[6px] p-1">
                {allFocusedCategories.map((cat) => {
                  const active = cat.category === focusedCategory;
                  return (
                    <button
                      key={cat.category}
                      type="button"
                      onClick={() => onSelectBranchCategory(cat.category)}
                      aria-pressed={active}
                      className={`h-7 px-2.5 shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-[4px] text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#293343] text-[#009DFF]'
                          : 'text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#242D3B]'
                      }`}
                    >
                      <span>{cat.label}</span>
                      <span className="font-mono-tabular text-[10.5px] opacity-80">
                        {cat.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {layoutMode === 'global' && (
                <button
                  type="button"
                  onClick={onOpenAnalyticsForWallet}
                  className="pointer-events-auto shrink-0 whitespace-nowrap h-8 px-3 inline-flex items-center gap-1.5 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[11.5px] font-medium text-[#E1E6EF] cursor-pointer"
                >
                  <SlidersHorizontal size={13} strokeWidth={1.6} aria-hidden="true" />
                  <span>Open analytics</span>
                </button>
              )}
            </div>
          )}

          {/* Centered Butterfly Graph Layer */}
          <div
            ref={butterflyLayerRef}
            className="absolute left-0 top-0 pointer-events-none z-10"
            style={{
              willChange: 'transform',
              transform: `translate3d(${(size.width * 0.5).toFixed(2)}px, ${(size.height * 0.5).toFixed(2)}px, 0)`,
            }}
          >
            <div
              style={{
                transform: `scale(${butterflyScale})`,
                transformOrigin: '0 0',
                transition: 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {/* Smooth Tangent Cubic Bézier Relationship Curves */}
              <svg className="overflow-visible" width={1} height={1}>
                {[...butterfly.leftEndpoints, ...butterfly.rightEndpoints].map((ep, idx) => {
                  const isSelected =
                    (ep.edgeId && ep.edgeId === selectedEdgeId) ||
                    (ep.address &&
                      ep.kind !== 'edge' &&
                      selectedEdgeId === null &&
                      hoveredEndpointId === ep.id);
                  const isHovered = hoveredEndpointId === ep.id;
                  const pathD = `M ${ep.anchorX} ${ep.anchorY} C ${ep.c1x} ${ep.c1y}, ${ep.c2x} ${ep.c2y}, ${ep.x} ${ep.y}`;
                  const stroke = isSelected || isHovered ? COLOR_ACCENT : '#657185';
                  const strokeWidth = isSelected ? 2.1 : isHovered ? 1.8 : 1.25;
                  const opacity = isSelected ? 0.98 : isHovered ? 0.9 : 0.45;

                  return (
                    <g key={ep.id}>
                      {/* Invisible wider hit area for clicking curves directly */}
                      <path
                        d={pathD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        className="pointer-events-auto cursor-pointer"
                        onMouseEnter={() => setHoveredEndpointId(ep.id)}
                        onMouseLeave={() => setHoveredEndpointId(null)}
                        onClick={() => {
                          if (ep.kind === 'group') {
                            onToggleExpandWing(ep.wing);
                          } else {
                            onSelectButterflyEndpoint(ep);
                          }
                        }}
                      />
                      <path
                        d={pathD}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={strokeWidth}
                        strokeOpacity={opacity * butterflyProgress}
                        pathLength={100}
                        strokeDasharray="100"
                        strokeDashoffset={100 * (1 - butterflyProgress)}
                        style={{
                          transitionProperty: 'stroke, stroke-width, stroke-opacity',
                          transitionDuration: '180ms',
                          transitionDelay: `${idx * 12}ms`,
                        }}
                      />
                    </g>
                  );
                })}

                {/* Central Focused Entity Anchor (~44px diameter) */}
                <circle
                  cx={0}
                  cy={0}
                  r={butterfly.centerRadius + 5}
                  fill="none"
                  stroke={COLOR_ACCENT}
                  strokeWidth={1.5}
                  strokeOpacity={0.9}
                />
                <circle
                  cx={0}
                  cy={0}
                  r={butterfly.centerRadius}
                  fill={ROLE_COLORS[butterfly.centerRole]}
                  stroke={CANVAS_BG}
                  strokeWidth={2}
                />
              </svg>

              {/* Central Wallet Label */}
              <div
                className="absolute left-0 top-[30px] -translate-x-1/2 text-center whitespace-nowrap pointer-events-none"
              >
                <div className="text-[11.5px] font-semibold font-mono-tabular text-[#E1E6EF]">
                  {butterfly.centerLabel}
                </div>
                <div className="text-[10px] text-[#929DAF]">
                  {butterfly.totalLeftCount} in · {butterfly.totalRightCount} out/linked
                </div>
              </div>

              {/* Wing Endpoints & Sequential Labels */}
              {[...butterfly.leftEndpoints, ...butterfly.rightEndpoints].map((ep, idx) => {
                const isSelected = Boolean(ep.edgeId && ep.edgeId === selectedEdgeId);
                const isHovered = hoveredEndpointId === ep.id;
                const isLeft = ep.wing === 'left';
                const revealOpacity = Math.max(0, Math.min(1, (butterflyProgress - 0.35) / 0.65));

                return (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => {
                      if (ep.kind === 'group') {
                        onToggleExpandWing(ep.wing);
                      } else {
                        onSelectButterflyEndpoint(ep);
                      }
                    }}
                    onMouseEnter={() => setHoveredEndpointId(ep.id)}
                    onMouseLeave={() => setHoveredEndpointId(null)}
                    style={{
                      left: `${ep.x}px`,
                      top: `${ep.y}px`,
                      transform: isLeft
                        ? 'translate(calc(-100% + 9px), -50%)'
                        : 'translate(-9px, -50%)',
                      opacity: revealOpacity,
                      transitionDelay: `${idx * 18}ms`,
                    }}
                    className={`pointer-events-auto absolute inline-flex items-center gap-2.5 py-0.5 px-1.5 rounded-[4px] whitespace-nowrap cursor-pointer transition-colors ${
                      isLeft ? 'flex-row-reverse text-right' : 'text-left'
                    } ${isSelected || isHovered ? 'bg-[#242D3B]' : 'hover:bg-[#202735]/85'}`}
                  >
                    <span
                      className="rounded-full shrink-0 border border-[#151A24] transition-transform duration-150"
                      style={{
                        width: `${ep.radius * 2}px`,
                        height: `${ep.radius * 2}px`,
                        backgroundColor:
                          isSelected || isHovered
                            ? COLOR_ACCENT
                            : ep.kind === 'group'
                            ? '#242D3B'
                            : ROLE_COLORS[ep.role],
                        borderColor: ep.kind === 'group' ? '#929DAF' : '#151A24',
                        transform: isHovered ? 'scale(1.16)' : 'scale(1)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="leading-tight">
                      <span
                        className={`block text-[11px] font-medium ${
                          ep.kind === 'group'
                            ? 'text-[#009DFF]'
                            : ep.label.startsWith('0x') || ep.label.startsWith('T')
                            ? 'font-mono-tabular text-[#E1E6EF]'
                            : 'text-[#E1E6EF]'
                        }`}
                      >
                        {ep.label}
                      </span>
                      <span className="block text-[10px] font-mono-tabular text-[#929DAF]">
                        {ep.sublabel}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* Subtle Hover Tooltip (120ms appearance, overview/contextual only) */}
      {hoveredNode && interactionMode !== 'focused' && (
        <div
          role="status"
          style={{
            left: Math.min(size.width - 230, Math.max(12, hoveredNode.sx + 16)),
            top: Math.max(12, Math.min(size.height - 92, hoveredNode.sy - 16)),
            transition: 'opacity 120ms ease-out',
          }}
          className="pointer-events-none absolute z-20 bg-[#202735] border border-[#303949] rounded-[4px] px-2.5 py-1.5 text-[11px]"
        >
          <div className="font-mono-tabular font-medium text-[#E1E6EF]">
            {hoveredNode.node.isCluster
              ? hoveredNode.node.label
              : hoveredNode.node.address
              ? truncateHex(hoveredNode.node.address, 8, 6)
              : hoveredNode.node.label}
          </div>
          <div className="text-[#929DAF] text-[10.5px]">
            {hoveredNode.node.isCluster
              ? `${hoveredNode.node.sublabel || 'Cluster'} · Click to expand`
              : `${hoveredNode.node.role} · Hop ${hoveredNode.node.hop}`}
          </div>
        </div>
      )}

      {/* Compact Bottom-Center Control Bar */}
      {scene && (
        <div
          role="toolbar"
          aria-label="Graph navigation controls"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 bg-[#242D3B] border border-[#303949] rounded-[6px] px-2 py-1"
        >
          {isPresenting ? (
            <>
              <button
                type="button"
                onClick={handlePlayToggle}
                aria-label={isPlaying ? 'Pause growth' : 'Play growth'}
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] text-[12px] font-medium text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay hop growth"
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] text-[12px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Replay</span>
              </button>

              <span className="h-4 w-px bg-[#303949] mx-0.5" aria-hidden="true" />

              <span className="px-2 text-[11px] font-mono-tabular text-[#E1E6EF]">
                Hop {displayHop} / {scene.maxHop}
              </span>

              <div className="flex items-center gap-0.5 bg-[#191F2B] rounded-[4px] p-0.5 border border-[#303949]">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    className={`h-6 px-2 rounded-[3px] text-[11px] font-mono-tabular cursor-pointer ${
                      speed === s
                        ? 'bg-[#009DFF] text-[#151A24] font-semibold'
                        : 'text-[#929DAF] hover:text-[#E1E6EF]'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <span className="h-4 w-px bg-[#303949] mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={onExitPresentation}
                aria-label="Exit presentation mode"
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] text-[12px] text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <Minimize2 size={13} />
                <span>Exit</span>
              </button>
            </>
          ) : interactionMode !== 'overview' ? (
            <>
              <button
                type="button"
                onClick={onClearSelection}
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] text-[12px] font-medium text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <ArrowLeft size={13} />
                <span>Return to network</span>
              </button>
              {interactionMode === 'contextual' && (
                <>
                  <span className="h-4 w-px bg-[#303949] mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={onOpenAnalyticsForWallet}
                    className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] text-[12px] text-[#009DFF] hover:bg-[#293343] cursor-pointer"
                  >
                    <SlidersHorizontal size={13} />
                    <span>Analyze wallet</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handlePlayToggle}
                aria-label={isPlaying ? 'Pause growth' : 'Play growth'}
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] text-[12px] font-medium text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay trace hops"
                className="h-7 px-2 inline-flex items-center gap-1 rounded-[4px] text-[12px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Replay</span>
              </button>

              <span className="h-4 w-px bg-[#303949] mx-0.5" aria-hidden="true" />

              <span className="px-1.5 text-[11px] font-mono-tabular text-[#929DAF]">
                Hop {displayHop}/{scene.maxHop}
              </span>

              <div className="flex items-center gap-0.5 bg-[#191F2B] rounded-[4px] p-0.5 border border-[#303949]">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    className={`h-6 px-1.5 rounded-[3px] text-[11px] font-mono-tabular cursor-pointer ${
                      speed === s
                        ? 'bg-[#009DFF] text-[#151A24] font-semibold'
                        : 'text-[#929DAF] hover:text-[#E1E6EF]'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <span className="h-4 w-px bg-[#303949] mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={() =>
                  animateCameraTo(camRef.current.panX, camRef.current.panY, camRef.current.zoom * 1.25, 240)
                }
                aria-label="Zoom in"
                className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <ZoomIn size={13} />
              </button>

              <button
                type="button"
                onClick={() =>
                  animateCameraTo(camRef.current.panX, camRef.current.panY, camRef.current.zoom * 0.8, 240)
                }
                aria-label="Zoom out"
                className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <ZoomOut size={13} />
              </button>

              <button
                type="button"
                onClick={() => fitOverviewCamera(false)}
                aria-label="Fit network to view"
                className="h-7 px-2 inline-flex items-center gap-1 rounded-[4px] text-[12px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <Crosshair size={13} />
                <span>Fit</span>
              </button>

              {scene.expandedClusters > 0 && (
                <>
                  <span className="h-4 w-px bg-[#303949] mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={onCollapseAllClusters}
                    className="h-7 px-2 inline-flex items-center gap-1 rounded-[4px] text-[11.5px] text-[#009DFF] hover:bg-[#293343] cursor-pointer"
                  >
                    <Layers size={13} />
                    <span>Collapse clusters ({scene.expandedClusters})</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

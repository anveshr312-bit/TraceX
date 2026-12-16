import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { quadtree } from 'd3-quadtree';
import {
  ArrowLeft,
  Box,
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
import {
  computeNodePlaneElevation,
  projectWorldPoint,
  type Camera3DPose,
} from '../engine/projection3d';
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
  roleCounts: Record<NodeRole, number>;
  highlightedAddresses: Set<string>;
  interactionMode: GraphInteractionMode;
  layoutMode: WorkspaceLayoutMode;
  selectedAddress: string | null;
  focusedCategory: ContextualBranchCategory | null;
  selectedEdgeId: string | null;
  expandedWings: { left: boolean; right: boolean };
  forceShowAll: boolean;
  isPresenting: boolean;
  onToggleRole: (role: NodeRole) => void;
  onToggleForceShowAll: () => void;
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
  origin: '#F6F2FF',
  intermediate: '#8C66E3',
  boundary: '#C8B4F5',
  exit: '#E3BE66',
};

const CANVAS_BG = '#0E0A17';
const CANVAS_SURFACE = '#181229';
const COLOR_PRIMARY = '#8C66E3';
const COLOR_ACCENT = '#E3BE66';
const COLOR_EDGE = '#5E4B8E';
const COLOR_EDGE_ACTIVE = '#B89CF0';
const COLOR_BORDER = '#2A2044';
const COLOR_GRID = '#201836';
const COLOR_GRID_AXIS = '#3B2C61';
const COLOR_TEXT_LIGHT = '#F6F2FF';
const COLOR_TEXT_MUTED = '#B5A7D9';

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
  pitch: number;
  yaw: number;
  startPanX: number;
  startPanY: number;
  startZoom: number;
  startPitch: number;
  startYaw: number;
  targetPanX: number;
  targetPanY: number;
  targetZoom: number;
  targetPitch: number;
  targetYaw: number;
  startTime: number;
  duration: number;
  animating: boolean;
}

const DEFAULT_3D_PITCH = 0.68;
const DEFAULT_3D_YAW = -0.20;

export function ForensicsNetworkCanvas({
  caseId,
  network,
  scene,
  roleFilter,
  roleCounts,
  highlightedAddresses,
  interactionMode,
  layoutMode,
  selectedAddress,
  focusedCategory,
  selectedEdgeId,
  expandedWings,
  forceShowAll,
  isPresenting,
  onToggleRole,
  onToggleForceShowAll,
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
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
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
    pitch: 0,
    yaw: 0,
    startPanX: 0,
    startPanY: 0,
    startZoom: 1,
    startPitch: 0,
    startYaw: 0,
    targetPanX: 0,
    targetPanY: 0,
    targetZoom: 1,
    targetPitch: 0,
    targetYaw: 0,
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
  const projectedPosRef = useRef<Map<string, { sx: number; sy: number; r: number; depth: number }>>(
    new Map()
  );
  const pointerRef = useRef<{
    dragging: boolean;
    moved: boolean;
    orbiting: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startPitch: number;
    startYaw: number;
  }>({
    dragging: false,
    moved: false,
    orbiting: false,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startPitch: 0,
    startYaw: 0,
  });

  const playbackHopRef = useRef<number>(999);
  const lastDisplayHopRef = useRef<number>(0);
  const lastDisplayHopTimeRef = useRef<number>(0);
  const replayCamActiveRef = useRef<boolean>(false);
  const isPlayingRef = useRef(false);
  const butterflyProgressRef = useRef(1);
  const speedRef = useRef(1);
  const viewModeRef = useRef<'2d' | '3d'>('2d');
  const requestDrawRef = useRef<() => void>(() => {});
  const lastCaseIdRef = useRef<string | null>(null);
  const projectedNodesPoolRef = useRef<
    Map<
      string,
      {
        sx: number;
        sy: number;
        gx: number;
        gy: number;
        depth: number;
        persp: number;
        wz: number;
      }
    >
  >(new Map());
  const hoverRafRef = useRef<number | null>(null);
  const pendingHoverPosRef = useRef<{ sx: number; sy: number } | null>(null);

  isPlayingRef.current = isPlaying;
  butterflyProgressRef.current = butterflyProgress;
  speedRef.current = speed;
  viewModeRef.current = viewMode;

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

  // Helper to smoothly animate camera to target pan/zoom/pitch/yaw
  const animateCameraTo = (
    targetPanX: number,
    targetPanY: number,
    targetZoom: number,
    duration = 320,
    targetPitch?: number,
    targetYaw?: number
  ) => {
    const cam = camRef.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    cam.startPanX = cam.panX;
    cam.startPanY = cam.panY;
    cam.startZoom = cam.zoom;
    cam.startPitch = cam.pitch;
    cam.startYaw = cam.yaw;
    cam.targetPanX = targetPanX;
    cam.targetPanY = targetPanY;
    cam.targetZoom = Math.max(0.28, Math.min(4.2, targetZoom));
    cam.targetPitch = targetPitch !== undefined ? targetPitch : cam.pitch;
    cam.targetYaw = targetYaw !== undefined ? targetYaw : cam.yaw;
    cam.startTime = performance.now();
    cam.duration = reduced ? 1 : duration;
    cam.animating = true;
    requestDrawRef.current();
  };

  const handleSwitchViewMode = (nextMode: '2d' | '3d') => {
    if (nextMode === viewMode) return;
    setViewMode(nextMode);
    const cam = camRef.current;
    if (nextMode === '3d') {
      animateCameraTo(cam.panX, cam.panY + 18, Math.min(cam.zoom, 1.05), 580, DEFAULT_3D_PITCH, DEFAULT_3D_YAW);
    } else {
      animateCameraTo(cam.panX, cam.panY - 18, cam.zoom, 520, 0, 0);
    }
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
    const targetZoom = Math.min(1.45, Math.max(0.28, Math.min((width - 80) / spanW, (height - 96) / spanH)));
    const targetPanX = -cx * targetZoom;
    const targetPanY = -cy * targetZoom + (viewModeRef.current === '3d' ? 22 : 0);
    const targetPitch = viewModeRef.current === '3d' ? DEFAULT_3D_PITCH : 0;
    const targetYaw = viewModeRef.current === '3d' ? DEFAULT_3D_YAW : 0;

    if (immediate) {
      const cam = camRef.current;
      cam.panX = targetPanX;
      cam.panY = targetPanY;
      cam.zoom = targetZoom;
      cam.pitch = targetPitch;
      cam.yaw = targetYaw;
      cam.targetPanX = targetPanX;
      cam.targetPanY = targetPanY;
      cam.targetZoom = targetZoom;
      cam.targetPitch = targetPitch;
      cam.targetYaw = targetYaw;
      cam.animating = false;
      requestDrawRef.current();
    } else {
      animateCameraTo(targetPanX, targetPanY, targetZoom, 460, targetPitch, targetYaw);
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

  const lastForceShowAllRef = useRef(forceShowAll);
  const lastExpandedCountRef = useRef(0);

  // Reset camera & playback cleanly when caseId changes; smoothly refit when toggling Expand All or opening clusters
  useEffect(() => {
    if (!scene || !caseId) return;
    if (lastCaseIdRef.current !== caseId) {
      lastCaseIdRef.current = caseId;
      lastForceShowAllRef.current = forceShowAll;
      lastExpandedCountRef.current = scene.expandedClusters;
      animNodesRef.current.clear();
      playbackHopRef.current = scene.maxHop;
      replayCamActiveRef.current = false;
      setDisplayHop(scene.maxHop);
      setIsPlaying(false);
      fitOverviewCamera(true);
    } else if (
      lastForceShowAllRef.current !== forceShowAll ||
      lastExpandedCountRef.current !== scene.expandedClusters
    ) {
      lastForceShowAllRef.current = forceShowAll;
      lastExpandedCountRef.current = scene.expandedClusters;
      fitOverviewCamera(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId, scene, forceShowAll]);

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
      if (!roleVisible) {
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

      // Advance continuous cinematic hop playback & camera carry
      const cam = camRef.current;
      if (isPlayingRef.current) {
        const nextHop = playbackHopRef.current + dt * speedRef.current * 0.9;
        if (nextHop >= curScene.maxHop) {
          playbackHopRef.current = curScene.maxHop;
          isPlayingRef.current = false;
          lastDisplayHopRef.current = curScene.maxHop;
          lastDisplayHopTimeRef.current = now;
          setDisplayHop(curScene.maxHop);
          setIsPlaying(false);
          stillAnimating = true; // Render one final settled frame with full labels
          if (replayCamActiveRef.current) {
            replayCamActiveRef.current = false;
            fitOverviewCamera(false);
          }
        } else {
          playbackHopRef.current = nextHop;
          const rounded = Math.min(curScene.maxHop, Math.floor(nextHop + 0.35));
          if (rounded !== lastDisplayHopRef.current && now - lastDisplayHopTimeRef.current >= 150) {
            lastDisplayHopRef.current = rounded;
            lastDisplayHopTimeRef.current = now;
            setDisplayHop(rounded);
          }
          stillAnimating = true;

          // Smooth cinematic camera dolly & angle carry tracking the advancing hop wavefront
          if (replayCamActiveRef.current && interactionModeRef.current !== 'focused') {
            const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
            if (!reduced) {
              // Compute full bounds to derive settled fitZoom
              let minX = Infinity;
              let maxX = -Infinity;
              let minY = Infinity;
              let maxY = -Infinity;
              let wSum = 0;
              let fxSum = 0;
              let fySum = 0;

              for (const n of curScene.nodes) {
                if (n.x - n.radius < minX) minX = n.x - n.radius;
                if (n.x + n.radius > maxX) maxX = n.x + n.radius;
                if (n.y - n.radius < minY) minY = n.y - n.radius;
                if (n.y + n.radius > maxY) maxY = n.y + n.radius;

                // Focus weight peaks gently near the active wavefront (nextHop) while keeping earlier hops anchored
                if (n.hop <= nextHop + 0.35) {
                  const distFromWave = Math.abs(n.hop - nextHop);
                  const w =
                    n.hop === 0
                      ? Math.max(0.25, 1.4 - nextHop * 0.35)
                      : Math.exp(-distFromWave * 0.95) * (n.isCluster ? 1.5 : 1);
                  fxSum += n.x * w;
                  fySum += n.y * w;
                  wSum += w;
                }
              }

              const spanW = Math.max(200, maxX - minX + 120);
              const spanH = Math.max(160, maxY - minY + 120);
              const fitZoom = Math.min(
                1.35,
                Math.max(0.28, Math.min((width - 80) / spanW, (height - 96) / spanH))
              );

              const progressRatio = Math.min(1, Math.max(0, nextHop / Math.max(1, curScene.maxHop)));
              const easedProg = easeGraphBezier(progressRatio);
              const startZoom = Math.min(1.58, fitZoom * 1.48);
              const targetZoom = startZoom + (fitZoom - startZoom) * easedProg;

              const focusX = wSum > 0 ? fxSum / wSum : 0;
              const focusY = wSum > 0 ? fySum / wSum : 0;

              let desiredPitch = cam.pitch;
              let desiredYaw = cam.yaw;
              if (viewModeRef.current === '3d') {
                desiredYaw =
                  -0.42 + Math.sin(progressRatio * Math.PI) * 0.28 + progressRatio * (DEFAULT_3D_YAW + 0.42);
                desiredPitch = 0.84 - progressRatio * (0.84 - DEFAULT_3D_PITCH);
              }

              const poseTarget: Camera3DPose = {
                pitch: desiredPitch,
                yaw: desiredYaw,
                focalLength: 1150,
              };
              const focusZ =
                viewModeRef.current === '3d'
                  ? computeNodePlaneElevation(nextHop, curScene.maxHop, 'intermediate', false)
                  : 0;
              const projFocus = projectWorldPoint(
                focusX,
                focusY,
                focusZ,
                poseTarget,
                0,
                0,
                0,
                0,
                targetZoom
              );
              const targetPanX = -projFocus.sx;
              const targetPanY = -projFocus.sy + (viewModeRef.current === '3d' ? 14 : 0);

              const damp = 1 - Math.exp(-dt * 3.8);
              cam.animating = false;
              cam.panX += (targetPanX - cam.panX) * damp;
              cam.panY += (targetPanY - cam.panY) * damp;
              cam.zoom += (targetZoom - cam.zoom) * damp;
              cam.pitch += (desiredPitch - cam.pitch) * damp;
              cam.yaw += (desiredYaw - cam.yaw) * damp;
            }
          }
        }
      }

      // Advance camera animation (2D pan/zoom + 3D plane pitch/yaw)
      if (cam.animating) {
        const rawT = Math.min(1, (now - cam.startTime) / Math.max(1, cam.duration));
        const eased = easeGraphBezier(rawT);
        cam.panX = cam.startPanX + (cam.targetPanX - cam.startPanX) * eased;
        cam.panY = cam.startPanY + (cam.targetPanY - cam.startPanY) * eased;
        cam.zoom = cam.startZoom + (cam.targetZoom - cam.startZoom) * eased;
        cam.pitch = cam.startPitch + (cam.targetPitch - cam.startPitch) * eased;
        cam.yaw = cam.startYaw + (cam.targetYaw - cam.startYaw) * eased;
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
      const pose: Camera3DPose = {
        pitch: cam.pitch,
        yaw: cam.yaw,
        focalLength: 1150,
      };
      const is3DActive = Math.abs(cam.pitch) > 0.01;
      const projectPt = (wx: number, wy: number, wz: number) =>
        projectWorldPoint(wx, wy, wz, pose, halfW, halfH, cam.panX, cam.panY, cam.zoom);

      const curMode = interactionModeRef.current;
      const selAddr = selectedAddressRef.current;
      const selSceneId = selAddr ? curScene.walletToSceneNodeId.get(selAddr.toLowerCase()) || null : null;
      const playHop = playbackHopRef.current;
      const playbackActive = isPlayingRef.current || playHop < curScene.maxHop - 0.01;

      const nodeRevealCache = new Map<number, number>();
      const getNodeReveal = (hop: number): number => {
        if (!playbackActive || hop <= 0) return 1;
        let cached = nodeRevealCache.get(hop);
        if (cached !== undefined) return cached;
        const raw = Math.min(1, Math.max(0, (playHop - (hop - 0.45)) / 0.45));
        cached = easeGraphBezier(raw);
        nodeRevealCache.set(hop, cached);
        return cached;
      };
      const edgeRevealCache = new Map<number, number>();
      const getEdgeReveal = (hop: number): number => {
        if (!playbackActive || hop <= 0) return 1;
        let cached = edgeRevealCache.get(hop);
        if (cached !== undefined) return cached;
        const raw = Math.min(1, Math.max(0, (playHop - (hop - 1)) / 0.78));
        cached = easeGraphBezier(raw);
        edgeRevealCache.set(hop, cached);
        return cached;
      };

      // Compute projected 3D coordinates for every active node (reuse pre-allocated Maps)
      const projectedNodes = projectedNodesPoolRef.current;
      projectedNodes.clear();
      const nextHitMap = projectedPosRef.current;
      nextHitMap.clear();

      for (const node of curScene.nodes) {
        const anim = animMap.get(node.id);
        if (!anim) continue;
        const wz = is3DActive
          ? computeNodePlaneElevation(node.hop, curScene.maxHop, node.role, node.isCluster)
          : 0;
        const pt = projectPt(anim.x, anim.y, wz);
        const ground = is3DActive ? projectPt(anim.x, anim.y, 0) : pt;
        projectedNodes.set(node.id, {
          sx: pt.sx,
          sy: pt.sy,
          gx: ground.sx,
          gy: ground.sy,
          depth: pt.depth,
          persp: pt.scale,
          wz,
        });
        const zoomScale = Math.min(1.45, Math.max(0.7, Math.sqrt(cam.zoom))) * pt.scale;
        nextHitMap.set(node.id, {
          sx: pt.sx,
          sy: pt.sy,
          r: anim.r * zoomScale,
          depth: pt.depth,
        });
      }
      projectedPosRef.current = nextHitMap;

      // Update SVG Contextual layer transform in lockstep at 60fps
      if (contextualLayerRef.current && curMode === 'contextual' && selSceneId) {
        const selProj = projectedNodes.get(selSceneId);
        if (selProj) {
          contextualLayerRef.current.style.transform = `translate3d(${selProj.sx.toFixed(2)}px, ${selProj.sy.toFixed(2)}px, 0)`;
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

      // 0. Draw Architectural 3D Reference Plane Grid (z = 0) when 3D Plane is active
      if (is3DActive && curMode !== 'focused') {
        const gridExtent = curScene.nodes.length > 400 ? 1160 : 740;
        const step = curScene.nodes.length > 400 ? 190 : 148;
        const pitchAlpha = Math.min(1, cam.pitch / 0.45);
        ctx.save();
        ctx.lineWidth = 1;
        for (let g = -gridExtent; g <= gridExtent; g += step) {
          const isAxis = g === 0;
          ctx.strokeStyle = isAxis ? COLOR_GRID_AXIS : COLOR_GRID;
          ctx.globalAlpha = (isAxis ? 0.72 : 0.45) * pitchAlpha;

          const p1 = projectPt(g, -gridExtent, 0);
          const p2 = projectPt(g, gridExtent, 0);
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();

          const q1 = projectPt(-gridExtent, g, 0);
          const q2 = projectPt(gridExtent, g, 0);
          ctx.beginPath();
          ctx.moveTo(q1.sx, q1.sy);
          ctx.lineTo(q2.sx, q2.sy);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 1. Draw Edges (batched settled paths when dense > 400 or fast-playing > 250 + smooth animated flow lines)
      ctx.lineCap = 'round';
      const denseScene = curScene.nodes.length > 400;
      const fastPlayback = isPlayingRef.current && curScene.nodes.length > 250;
      const tracerTips: Array<{ x: number; y: number; alpha: number }> = [];

      if ((denseScene || fastPlayback) && curMode === 'overview') {
        // Batch already-settled hops for 60fps
        ctx.globalAlpha = 0.2;
        ctx.strokeStyle = COLOR_EDGE;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        const activeEdges: typeof curScene.edges = [];
        for (const edge of curScene.edges) {
          const rev = getEdgeReveal(edge.hop);
          if (rev <= 0.01) continue;
          if (rev < 0.995) {
            activeEdges.push(edge);
            continue;
          }
          const sa = animMap.get(edge.sourceId);
          const ta = animMap.get(edge.targetId);
          const sp = projectedNodes.get(edge.sourceId);
          const tp = projectedNodes.get(edge.targetId);
          if (!sa || !ta || !sp || !tp) continue;
          if (Math.min(sa.opacity, ta.opacity) <= 0.04) continue;
          const sx = sp.sx;
          const sy = sp.sy;
          const tx = tp.sx;
          const ty = tp.sy;
          if (
            (sx < -80 && tx < -80) ||
            (sx > width + 80 && tx > width + 80) ||
            (sy < -80 && ty < -80) ||
            (sy > height + 80 && ty > height + 80)
          ) {
            continue;
          }
          ctx.moveTo(sx, sy);
          ctx.lineTo(tx, ty);
        }
        ctx.stroke();

        // Draw active traveling frontier edges with luminous tip
        for (const edge of activeEdges) {
          const rev = getEdgeReveal(edge.hop);
          const sp = projectedNodes.get(edge.sourceId);
          const tp = projectedNodes.get(edge.targetId);
          if (!sp || !tp) continue;
          const sx = sp.sx;
          const sy = sp.sy;
          const tx = tp.sx;
          const ty = tp.sy;
          const tipX = sx + (tx - sx) * rev;
          const tipY = sy + (ty - sy) * rev;
          ctx.globalAlpha = 0.72;
          ctx.strokeStyle = COLOR_ACCENT;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(tipX, tipY);
          ctx.stroke();
          tracerTips.push({ x: tipX, y: tipY, alpha: 0.9 });
        }
      } else {
        for (const edge of curScene.edges) {
          const edgeRev = getEdgeReveal(edge.hop);
          if (edgeRev <= 0.01) continue;
          const sa = animMap.get(edge.sourceId);
          const ta = animMap.get(edge.targetId);
          const sp = projectedNodes.get(edge.sourceId);
          const tp = projectedNodes.get(edge.targetId);
          if (!sa || !ta || !sp || !tp) continue;

          const minOp = Math.min(sa.opacity, ta.opacity);
          if (minOp <= 0.02) continue;

          const sx = sp.sx;
          const sy = sp.sy;
          const tx = tp.sx;
          const ty = tp.sy;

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
          const isActivelyFlowing = edgeRev < 0.995;

          let strokeColor = isActivelyFlowing ? COLOR_ACCENT : COLOR_EDGE;
          let alpha =
            minOp *
            (isActivelyFlowing
              ? 0.85
              : curMode === 'focused'
              ? 0.14
              : denseScene
              ? 0.2
              : 0.34);
          let lineWidth = isActivelyFlowing
            ? 1.9
            : Math.min(2.2, 0.85 + Math.log10(edge.edgeCount + 1) * 0.65);

          if (isHoverConnected && curMode !== 'focused') {
            strokeColor = COLOR_ACCENT;
            alpha = 0.84;
            lineWidth = Math.max(lineWidth, 1.6);
          } else if (isSelectedConnected && curMode === 'contextual') {
            strokeColor = COLOR_EDGE_ACTIVE;
            alpha = 0.58;
          }

          const dx = tx - sx;
          const dy = ty - sy;
          const len = Math.hypot(dx, dy) || 1;
          const curveOffset = Math.min(26, len * 0.11);
          const mx = (sx + tx) * 0.5 - (dy / len) * curveOffset;
          const my = (sy + ty) * 0.5 + (dx / len) * curveOffset;

          ctx.globalAlpha = alpha;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = lineWidth;
          ctx.beginPath();
          ctx.moveTo(sx, sy);

          if (isActivelyFlowing) {
            // Exact de Casteljau quadratic Bézier subdivision for continuous flowing stroke
            const q0x = sx + (mx - sx) * edgeRev;
            const q0y = sy + (my - sy) * edgeRev;
            const q1x = mx + (tx - mx) * edgeRev;
            const q1y = my + (ty - my) * edgeRev;
            const tipX = q0x + (q1x - q0x) * edgeRev;
            const tipY = q0y + (q1y - q0y) * edgeRev;
            ctx.quadraticCurveTo(q0x, q0y, tipX, tipY);
            ctx.stroke();
            tracerTips.push({ x: tipX, y: tipY, alpha: 0.95 });
          } else {
            ctx.quadraticCurveTo(mx, my, tx, ty);
            ctx.stroke();
          }
        }
      }

      // Draw crisp glowing leading tracer tips on flowing edges during playback
      if (tracerTips.length > 0) {
        for (const tip of tracerTips) {
          ctx.globalAlpha = tip.alpha * 0.35;
          ctx.fillStyle = COLOR_ACCENT;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 5.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = tip.alpha;
          ctx.fillStyle = COLOR_TEXT_LIGHT;
          ctx.beginPath();
          ctx.arc(tip.x, tip.y, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 1b. Draw 3D Elevation Stems & Ground Anchor Shadows onto z=0 plane (skip during fast playback on large scenes)
      if (is3DActive && curMode !== 'focused' && !fastPlayback) {
        const denseAll = curScene.nodes.length > 300;
        for (const node of curScene.nodes) {
          const nodeRev = getNodeReveal(node.hop);
          if (nodeRev <= 0.05) continue;
          const anim = animMap.get(node.id);
          const proj = projectedNodes.get(node.id);
          if (!anim || !proj || anim.opacity <= 0.15) continue;

          const isSelected = node.id === selSceneId;
          const isImportant =
            isSelected ||
            node.id === activeHoverId ||
            node.isCluster ||
            node.role === 'origin' ||
            node.role === 'exit' ||
            node.role === 'boundary' ||
            node.tier === 'major';
          if (denseAll && !isImportant) continue;

          ctx.save();
          ctx.globalAlpha = anim.opacity * nodeRev * (isSelected ? 0.68 : 0.28);
          ctx.strokeStyle = isSelected ? COLOR_ACCENT : COLOR_EDGE;
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 3]);
          ctx.beginPath();
          ctx.moveTo(proj.sx, proj.sy);
          ctx.lineTo(proj.gx, proj.gy);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.beginPath();
          ctx.ellipse(
            proj.gx,
            proj.gy,
            Math.max(2.2, anim.r * 0.45 * proj.persp * nodeRev),
            Math.max(1.2, anim.r * 0.22 * proj.persp * nodeRev),
            0,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = isSelected ? COLOR_ACCENT : COLOR_BORDER;
          ctx.fill();
          ctx.restore();
        }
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
      }> = [];
      const nodeCircles: Array<{ sx: number; sy: number; r: number }> = [];

      // Fast batched path for dense intermediate nodes when > 400 nodes
      const heroAndSelectedNodes: typeof curScene.nodes = [];
      if (denseScene) {
        ctx.globalAlpha = 0.78;
        ctx.fillStyle = ROLE_COLORS.intermediate;
        ctx.beginPath();
        for (const node of curScene.nodes) {
          const nodeRev = getNodeReveal(node.hop);
          if (nodeRev <= 0.01) continue;
          const anim = animMap.get(node.id);
          const proj = projectedNodes.get(node.id);
          if (!anim || !proj || anim.opacity <= 0.01) continue;
          const isSelected = node.id === selSceneId;
          const hoverFactor = hoverAnimRef.current.get(node.id) ?? 0;
          const isHighlighted =
            node.address !== null && highlightedRef.current.has(node.address.toLowerCase());
          if (node.isCluster || node.role !== 'intermediate' || isSelected || isHighlighted || hoverFactor > 0.05) {
            heroAndSelectedNodes.push(node);
            continue;
          }
          const sx = proj.sx;
          const sy = proj.sy;
          if (sx < -60 || sx > width + 60 || sy < -60 || sy > height + 60) continue;
          const zoomScale = Math.min(1.45, Math.max(0.55, Math.sqrt(cam.zoom))) * proj.persp * 0.54;
          const bloomScale = 0.28 + 0.72 * nodeRev;
          const r = Math.max(1.6, anim.r * zoomScale * bloomScale);
          nodeCircles.push({ sx, sy, r });
          ctx.moveTo(sx + r, sy);
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // In 3D mode sort back-to-front by projected depth; in 2D sort by radius ascending
      const sortedNodes = [...(denseScene ? heroAndSelectedNodes : curScene.nodes)].sort((a, b) => {
        if (is3DActive) {
          const da = projectedNodes.get(a.id)?.depth ?? 0;
          const db = projectedNodes.get(b.id)?.depth ?? 0;
          return da - db;
        }
        return a.radius - b.radius;
      });

      for (const node of sortedNodes) {
        const nodeRev = getNodeReveal(node.hop);
        if (nodeRev <= 0.01) continue;
        const anim = animMap.get(node.id);
        const proj = projectedNodes.get(node.id);
        if (!anim || !proj || anim.opacity <= 0.01) continue;

        const sx = proj.sx;
        const sy = proj.sy;
        const hoverFactor = easeOutQuad(hoverAnimRef.current.get(node.id) ?? 0);
        const denseAttenuation =
          curScene.nodes.length > 400 && node.role === 'intermediate' && !node.isCluster ? 0.54 : 1;
        const zoomScale =
          Math.min(1.45, Math.max(0.55, Math.sqrt(cam.zoom))) * proj.persp * denseAttenuation;
        const bloomScale = 0.28 + 0.72 * nodeRev;
        const r = Math.max(1.6, (anim.r * zoomScale + hoverFactor * 2.2) * bloomScale);

        if (sx < -60 || sx > width + 60 || sy < -60 || sy > height + 60) continue;
        nodeCircles.push({ sx, sy, r: node.isCluster ? r + 4 : r });

        const isSelected = node.id === selSceneId;
        const isHighlighted =
          node.address !== null && highlightedRef.current.has(node.address.toLowerCase());
        const baseColor = ROLE_COLORS[node.role];

        const denseRoleAlpha =
          denseScene && node.role === 'intermediate' && !node.isCluster && !isSelected && hoverFactor < 0.1
            ? 0.78
            : 1;
        ctx.globalAlpha = anim.opacity * nodeRev * denseRoleAlpha;

        if (node.isCluster) {
          // Aggregated cluster node: subtle outer dashed contour + crisp inner circle
          ctx.beginPath();
          ctx.arc(sx, sy, r + 3.5, 0, Math.PI * 2);
          ctx.strokeStyle = hoverFactor > 0.1 ? COLOR_ACCENT : COLOR_BORDER;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 3]);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fillStyle = CANVAS_SURFACE;
          ctx.fill();
          ctx.lineWidth = 1.6;
          ctx.strokeStyle = baseColor;
          ctx.stroke();

          // Cluster wallet count cleanly centered inside (non-mono Plus Jakarta Sans)
          if (nodeRev > 0.45) {
            ctx.fillStyle = COLOR_TEXT_LIGHT;
            ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(node.walletCount), sx, sy + 0.5);
          }

          labelCandidates.push({
            text: node.label,
            subtext: node.sublabel,
            sx,
            sy,
            r: r + 4,
            priority: hoverFactor > 0.2 ? 95 : 70,
            opacity: anim.opacity * nodeRev,
          });
        } else {
          if (!denseScene || node.role !== 'intermediate' || isSelected || hoverFactor > 0.1) {
            // Crisp dark knockout separator ring so overlapping circles stay legible
            ctx.beginPath();
            ctx.arc(sx, sy, r + 1.4, 0, Math.PI * 2);
            ctx.fillStyle = CANVAS_BG;
            ctx.fill();
          }

          // Primary circle fill
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fillStyle = baseColor;
          ctx.fill();

          // Restrained selection or finding highlight ring (no glow)
          if (isSelected && curMode !== 'overview') {
            ctx.beginPath();
            ctx.arc(sx, sy, r + 4.5, 0, Math.PI * 2);
            ctx.strokeStyle = node.role === 'exit' ? COLOR_PRIMARY : COLOR_ACCENT;
            ctx.lineWidth = 1.8;
            ctx.stroke();
          } else if (isHighlighted || hoverFactor > 0.15) {
            ctx.beginPath();
            ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
            ctx.strokeStyle = node.role === 'exit' ? COLOR_TEXT_LIGHT : COLOR_ACCENT;
            ctx.lineWidth = 1.4;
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
              (node.tier === 'major' && curScene.nodes.length < 400) ||
              (node.tier === 'significant' && cam.zoom >= 0.95 && curScene.nodes.length < 300) ||
              (node.tier === 'standard' && cam.zoom >= 1.55) ||
              (node.tier === 'supporting' && cam.zoom >= 2.3));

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
              opacity: anim.opacity * nodeRev,
            });
          }
        }
      }

      // 3. Collision-filtered selective labels (skip collision-checked labels during fast playback on large scenes)
      if (curMode !== 'focused') {
        if (fastPlayback) {
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.font = '500 10.5px "Plus Jakarta Sans", sans-serif';
          let drawn = 0;
          for (const lbl of labelCandidates) {
            if (lbl.priority < 78) continue;
            if (drawn >= 12 && lbl.priority < 95) continue;
            drawn += 1;
            const y1 = lbl.sy + lbl.r + 5;
            ctx.globalAlpha = Math.min(1, lbl.opacity * 0.94);
            ctx.fillStyle = COLOR_TEXT_LIGHT;
            ctx.fillText(lbl.text, lbl.sx, y1);
          }
        } else {
        labelCandidates.sort((a, b) => b.priority - a.priority);
        const labelsToCheck = denseScene ? labelCandidates.slice(0, 28) : labelCandidates;
        const maxLabels = denseScene ? 7 : 36;
        const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';

        for (const lbl of labelsToCheck) {
          if (curMode === 'contextual' && lbl.opacity < 0.45) continue;
          if (lbl.priority < 95 && placedBoxes.length >= maxLabels) continue;
          ctx.font = '500 10.5px "Plus Jakarta Sans", sans-serif';
          const tw = ctx.measureText(lbl.text).width;
          const padX = denseScene ? 18 : 10;
          const padY = denseScene ? 12 : 6;
          const boxH = lbl.subtext ? 26 : 14;
          const x1 = lbl.sx - tw * 0.5 - padX;
          const x2 = lbl.sx + tw * 0.5 + padX;
          const y1 = lbl.sy + lbl.r + 5;
          const y2 = y1 + boxH + padY;

          let collides = false;
          if (lbl.priority < 95) {
            for (const b of placedBoxes) {
              if (x1 < b.x2 && x2 > b.x1 && y1 - padY * 0.5 < b.y2 && y2 > b.y1 - padY * 0.5) {
                collides = true;
                break;
              }
            }
            if (!collides) {
              const checkLimit = denseScene ? 80 : nodeCircles.length;
              for (let i = 0; i < checkLimit; i++) {
                const nc = nodeCircles[i];
                if (
                  Math.abs(nc.sx - lbl.sx) < 2 &&
                  Math.abs(nc.sy - lbl.sy) < 2
                ) {
                  continue;
                }
                if (
                  x1 + padX * 0.5 < nc.sx + nc.r + 4 &&
                  x2 - padX * 0.5 > nc.sx - nc.r - 4 &&
                  y1 < nc.sy + nc.r + 4 &&
                  y1 + boxH > nc.sy - nc.r - 4
                ) {
                  collides = true;
                  break;
                }
              }
            }
          }
          if (collides) continue;
          placedBoxes.push({ x1, y1, x2, y2 });

          // Subtle canvas-bg backing keeps labels crisp over edges/dense nodes
          const pillW = tw + 10;
          const pillH = lbl.subtext ? 26 : 14;
          ctx.globalAlpha = Math.min(0.84, lbl.opacity * 0.84);
          ctx.fillStyle = CANVAS_BG;
          ctx.beginPath();
          ctx.roundRect(lbl.sx - pillW * 0.5, y1 - 2, pillW, pillH + 2, 4);
          ctx.fill();

          ctx.globalAlpha = Math.min(1, lbl.opacity * 0.94);
          ctx.fillStyle = COLOR_TEXT_LIGHT;
          ctx.fillText(lbl.text, lbl.sx, y1);
          if (lbl.subtext) {
            ctx.font = '400 10px "Plus Jakarta Sans", sans-serif';
            ctx.fillStyle = COLOR_TEXT_MUTED;
            ctx.fillText(lbl.subtext, lbl.sx, y1 + 13);
          }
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
      if (hoverRafRef.current) {
        window.cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
    };
  }, [size, interactionMode]);

  // Trigger canvas redraw when hover state changes
  useEffect(() => {
    requestDrawRef.current();
  }, [hoveredNode, selectedEdgeId]);

  // Hit-testing helper using 2D/3D projected screen coordinates (depth-sorted so front-most node wins)
  const hitTestSceneNode = (sx: number, sy: number): SceneNode | null => {
    if (!scene || interactionMode === 'focused') return null;
    const projMap = projectedPosRef.current;

    if (projMap.size > 0) {
      let best: SceneNode | null = null;
      let bestDepth = -Infinity;
      let bestDist = Infinity;
      for (const node of scene.nodes) {
        const p = projMap.get(node.id);
        if (!p) continue;
        const anim = animNodesRef.current.get(node.id);
        if (anim && anim.opacity <= 0.06) continue;
        const hitR = p.r + 7;
        const d = Math.hypot(sx - p.sx, sy - p.sy);
        if (d <= hitR) {
          if (p.depth > bestDepth + 2 || (Math.abs(p.depth - bestDepth) <= 2 && d < bestDist)) {
            best = node;
            bestDepth = p.depth;
            bestDist = d;
          }
        }
      }
      return best;
    }

    if (!sceneQuadtree) return null;
    const cam = camRef.current;
    const { width, height } = sizeRef.current;
    const wx = (sx - width * 0.5 - cam.panX) / cam.zoom;
    const wy = (sy - height * 0.5 - cam.panY) / cam.zoom;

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
    replayCamActiveRef.current = false;
    const shouldOrbit = viewModeRef.current === '3d' && !e.shiftKey;
    pointerRef.current = {
      dragging: true,
      moved: false,
      orbiting: shouldOrbit,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: camRef.current.panX,
      startPanY: camRef.current.panY,
      startPitch: camRef.current.pitch,
      startYaw: camRef.current.yaw,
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
        if (pointerRef.current.orbiting) {
          camRef.current.yaw = pointerRef.current.startYaw + dx * 0.0065;
          camRef.current.pitch = Math.max(
            0.08,
            Math.min(1.38, pointerRef.current.startPitch + dy * 0.0055)
          );
        } else {
          camRef.current.panX = pointerRef.current.startPanX + dx;
          camRef.current.panY = pointerRef.current.startPanY + dy;
        }
        if (hoverIdRef.current !== null) {
          hoverIdRef.current = null;
          setHoveredNode(null);
        }
        requestDrawRef.current();
      }
      return;
    }

    pendingHoverPosRef.current = { sx, sy };
    if (hoverRafRef.current !== null) return;
    hoverRafRef.current = window.requestAnimationFrame(() => {
      hoverRafRef.current = null;
      const pos = pendingHoverPosRef.current;
      if (!pos || pointerRef.current.dragging) return;
      const hit = hitTestSceneNode(pos.sx, pos.sy);
      const nextHoverId = hit?.id ?? null;
      if (hoverIdRef.current === nextHoverId) return;
      hoverIdRef.current = nextHoverId;
      requestDrawRef.current();
      if (hit) {
        const proj = projectedPosRef.current.get(hit.id);
        const anim = animNodesRef.current.get(hit.id);
        const cam = camRef.current;
        const { width, height } = sizeRef.current;
        const nodeSx = proj ? proj.sx : width * 0.5 + cam.panX + (anim ? anim.x : hit.x) * cam.zoom;
        const nodeSy = proj ? proj.sy : height * 0.5 + cam.panY + (anim ? anim.y : hit.y) * cam.zoom;
        setHoveredNode({ node: hit, sx: nodeSx, sy: nodeSy });
      } else {
        setHoveredNode(null);
      }
    });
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
    replayCamActiveRef.current = false;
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
      replayCamActiveRef.current = false;
      isPlayingRef.current = false;
      setIsPlaying(false);
      requestDrawRef.current();
    } else {
      if (playbackHopRef.current >= scene.maxHop - 0.05) {
        playbackHopRef.current = 0.02;
        lastDisplayHopRef.current = 0;
        lastDisplayHopTimeRef.current = performance.now();
        setDisplayHop(0);
      }
      replayCamActiveRef.current = true;
      isPlayingRef.current = true;
      setIsPlaying(true);
      requestDrawRef.current();
    }
  };

  const handleReplay = () => {
    if (!scene) return;
    playbackHopRef.current = 0.02;
    lastDisplayHopRef.current = 0;
    lastDisplayHopTimeRef.current = performance.now();
    replayCamActiveRef.current = true;
    isPlayingRef.current = true;
    setDisplayHop(0);
    setIsPlaying(true);
    requestDrawRef.current();
  };

  // Compute directional side and initial screen coords for contextual branches (2D & 3D aware)
  const contextualAnchor = useMemo(() => {
    if (!scene || !selectedAddress || interactionMode !== 'contextual') {
      return { dir: 1 as 1 | -1, sx: size.width * 0.5, sy: size.height * 0.5 };
    }
    const sid = scene.walletToSceneNodeId.get(selectedAddress.toLowerCase());
    const sn = sid ? scene.nodeById.get(sid) : undefined;
    if (!sn) return { dir: 1 as 1 | -1, sx: size.width * 0.5, sy: size.height * 0.5 };

    const proj = projectedPosRef.current.get(sid!);
    if (proj) {
      return {
        dir: (proj.sx > size.width - 280 ? -1 : 1) as 1 | -1,
        sx: proj.sx,
        sy: proj.sy,
      };
    }

    const anim = animNodesRef.current.get(sid!);
    const wx = anim ? anim.x : sn.x;
    const wy = anim ? anim.y : sn.y;
    const wz =
      Math.abs(camRef.current.pitch) > 0.01
        ? computeNodePlaneElevation(sn.hop, scene.maxHop, sn.role, sn.isCluster)
        : 0;
    const pt = projectWorldPoint(
      wx,
      wy,
      wz,
      { pitch: camRef.current.pitch, yaw: camRef.current.yaw, focalLength: 1150 },
      size.width * 0.5,
      size.height * 0.5,
      camRef.current.panX,
      camRef.current.panY,
      camRef.current.zoom
    );
    return {
      dir: (pt.sx > size.width - 280 ? -1 : 1) as 1 | -1,
      sx: pt.sx,
      sy: pt.sy,
    };
  }, [scene, selectedAddress, interactionMode, size.width, size.height, viewMode]);
  const branchDirection = contextualAnchor.dir;

  // All available categories for focused mode top bar switcher
  const allFocusedCategories = useMemo(() => {
    if (!network || !selectedAddress || interactionMode !== 'focused') return [];
    return buildContextualBranches(network, selectedAddress);
  }, [network, selectedAddress, interactionMode]);

  const wrapperClass = isPresenting
    ? 'fixed inset-0 z-40 w-screen h-screen bg-[var(--graph-bg)] overflow-hidden select-none'
    : 'relative w-full h-full bg-[var(--graph-bg)] overflow-hidden select-none';

  return (
    <div
      ref={containerRef}
      className={wrapperClass}
      data-testid="graph-stage"
      data-interaction-mode={interactionMode}
      data-layout-mode={layoutMode}
      data-view-mode={viewMode}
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
          <p className="text-[13px] text-[var(--graph-muted)]">
            Select an existing case or start a new investigation trace.
          </p>
        </div>
      )}

      {/* Top-Left Role Visibility Bar (inside graph viewport, overview & contextual modes) */}
      {scene && !isPresenting && interactionMode !== 'focused' && (
        <div
          className="absolute top-3 left-3 z-20 hidden sm:flex items-center gap-1 bg-[var(--graph-surface)] border border-[var(--graph-border)] rounded-[10px] px-1.5 py-1"
          role="group"
          aria-label="Filter node roles"
        >
          {(
            [
              { role: 'origin', label: 'Origin', color: ROLE_COLORS.origin },
              { role: 'intermediate', label: 'Intermediate', color: ROLE_COLORS.intermediate },
              { role: 'boundary', label: 'Boundary', color: ROLE_COLORS.boundary },
              { role: 'exit', label: 'Exit', color: ROLE_COLORS.exit },
            ] as const
          ).map(({ role, label, color }) => {
            const active = roleFilter[role];
            const count = roleCounts[role] || 0;
            return (
              <button
                key={role}
                type="button"
                onClick={() => onToggleRole(role)}
                aria-pressed={active}
                className={`h-6 px-2 inline-flex items-center gap-1.5 rounded-[6px] text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[var(--graph-surface-elevated)] text-[var(--background)] hover:brightness-110'
                    : 'bg-transparent text-[var(--graph-muted)] opacity-55 hover:opacity-85'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? color : COLOR_BORDER }}
                  aria-hidden="true"
                />
                <span>{label}</span>
                <span className="tabular-nums text-[var(--graph-muted)]">{count.toLocaleString()}</span>
              </button>
            );
          })}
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
                  stroke={isHover ? COLOR_ACCENT : COLOR_EDGE}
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
                className={`pointer-events-auto absolute inline-flex items-center gap-2 px-2.5 py-1 rounded-[7px] whitespace-nowrap cursor-pointer ${
                  branchDirection === -1 ? 'flex-row-reverse text-right' : 'text-left'
                } ${isHover ? 'bg-[var(--graph-surface-elevated)] text-[var(--background)]' : 'bg-[var(--graph-surface)] text-[var(--background)] hover:bg-[var(--graph-surface-elevated)]'}`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-[var(--text)]"
                  style={{
                    backgroundColor: isHover ? COLOR_ACCENT : branch.accentColor,
                  }}
                  aria-hidden="true"
                />
                <span className="text-[11.5px] font-medium">{branch.label}</span>
                <span className="text-[11px] tabular-nums text-[var(--graph-muted)]">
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
              <div className="pointer-events-auto flex flex-nowrap items-center gap-1 overflow-x-auto max-w-full bg-[var(--graph-surface)] border border-[var(--graph-border)] rounded-[10px] p-1">
                {allFocusedCategories.map((cat) => {
                  const active = cat.category === focusedCategory;
                  return (
                    <button
                      key={cat.category}
                      type="button"
                      onClick={() => onSelectBranchCategory(cat.category)}
                      aria-pressed={active}
                      className={`h-7 px-2.5 shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-[7px] text-[11px] font-medium transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--primary)] text-[var(--text)] font-semibold'
                          : 'text-[var(--graph-muted)] hover:text-[var(--background)] hover:bg-[var(--graph-surface-elevated)]'
                      }`}
                    >
                      <span>{cat.label}</span>
                      <span className="tabular-nums text-[10.5px] opacity-80">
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
                  className="pointer-events-auto shrink-0 whitespace-nowrap h-8 px-3 inline-flex items-center gap-1.5 rounded-[8px] bg-[var(--graph-surface)] hover:bg-[var(--graph-surface-elevated)] border border-[var(--graph-border)] text-[11.5px] font-medium text-[var(--background)] cursor-pointer"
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
                  const stroke = isSelected || isHovered ? COLOR_ACCENT : COLOR_EDGE;
                  const strokeWidth = isSelected ? 2.1 : isHovered ? 1.8 : 1.25;
                  const opacity = isSelected ? 0.98 : isHovered ? 0.9 : 0.52;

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
                  stroke={butterfly.centerRole === 'exit' ? COLOR_PRIMARY : COLOR_ACCENT}
                  strokeWidth={1.6}
                  strokeOpacity={0.92}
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
                <div className="text-[11.5px] font-semibold tabular-nums text-[var(--background)]">
                  {butterfly.centerLabel}
                </div>
                <div className="text-[10px] text-[var(--graph-muted)]">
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
                    className={`pointer-events-auto absolute inline-flex items-center gap-2.5 py-0.5 px-1.5 rounded-[6px] whitespace-nowrap cursor-pointer transition-colors ${
                      isLeft ? 'flex-row-reverse text-right' : 'text-left'
                    } ${isSelected || isHovered ? 'bg-[var(--graph-surface-elevated)]' : 'hover:bg-[var(--graph-surface)]'}`}
                  >
                    <span
                      className="rounded-full shrink-0 border transition-transform duration-150"
                      style={{
                        width: `${ep.radius * 2}px`,
                        height: `${ep.radius * 2}px`,
                        backgroundColor:
                          isSelected || isHovered
                            ? COLOR_ACCENT
                            : ep.kind === 'group'
                            ? CANVAS_SURFACE
                            : ROLE_COLORS[ep.role],
                        borderColor: ep.kind === 'group' ? COLOR_TEXT_MUTED : CANVAS_BG,
                        transform: isHovered ? 'scale(1.16)' : 'scale(1)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="leading-tight">
                      <span
                        className={`block text-[11px] font-medium ${
                          ep.kind === 'group'
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--background)]'
                        }`}
                      >
                        {ep.label}
                      </span>
                      <span className="block text-[10px] tabular-nums text-[var(--graph-muted)]">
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
          className="pointer-events-none absolute z-20 bg-[var(--graph-surface)] border border-[var(--graph-border)] rounded-[8px] px-2.5 py-1.5 text-[11px]"
        >
          <div className="tabular-nums font-medium text-[var(--background)]">
            {hoveredNode.node.isCluster
              ? hoveredNode.node.label
              : hoveredNode.node.address
              ? truncateHex(hoveredNode.node.address, 8, 6)
              : hoveredNode.node.label}
          </div>
          <div className="text-[var(--graph-muted)] text-[10.5px]">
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
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap sm:flex-nowrap items-center justify-center gap-1 max-w-[calc(100%-24px)] bg-[var(--graph-surface)] border border-[var(--graph-border)] rounded-[12px] px-2 py-1"
        >
          {isPresenting ? (
            <>
              <button
                type="button"
                onClick={handlePlayToggle}
                aria-label={isPlaying ? 'Pause growth' : 'Play growth'}
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[7px] text-[12px] font-medium text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
              >
                {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay hop growth"
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[7px] text-[12px] text-[var(--graph-muted)] hover:text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw size={13} />
                <span>Replay</span>
              </button>

              <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />

              <span className="px-2 text-[11px] tabular-nums text-[var(--background)] whitespace-nowrap">
                Hop {displayHop} / {scene.maxHop}
              </span>

              <div className="flex items-center gap-0.5 bg-[var(--graph-bg)] rounded-[7px] p-0.5 border border-[var(--graph-border)]">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    className={`h-6 px-2 rounded-[5px] text-[11px] tabular-nums cursor-pointer ${
                      speed === s
                        ? 'bg-[var(--primary)] text-[var(--text)] font-semibold'
                        : 'text-[var(--graph-muted)] hover:text-[var(--background)]'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />

              <div className="flex items-center gap-0.5 bg-[var(--graph-bg)] rounded-[7px] p-0.5 border border-[var(--graph-border)]" role="group" aria-label="Graph dimension mode">
                {(['2d', '3d'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleSwitchViewMode(m)}
                    aria-pressed={viewMode === m}
                    className={`h-6 px-2 rounded-[5px] text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                      viewMode === m
                        ? 'bg-[var(--primary)] text-[var(--text)] font-semibold'
                        : 'text-[var(--graph-muted)] hover:text-[var(--background)]'
                    }`}
                  >
                    {m === '2d' ? '2D' : '3D Plane'}
                  </button>
                ))}
              </div>

              <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={onExitPresentation}
                aria-label="Exit presentation mode"
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[7px] text-[12px] text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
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
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[7px] text-[12px] font-medium text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft size={13} />
                <span>Return to network</span>
              </button>
              {interactionMode === 'contextual' && (
                <>
                  <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />
                  <div className="flex items-center gap-0.5 bg-[var(--graph-bg)] rounded-[7px] p-0.5 border border-[var(--graph-border)]" role="group" aria-label="Graph dimension mode">
                    {(['2d', '3d'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleSwitchViewMode(m)}
                        aria-pressed={viewMode === m}
                        className={`h-6 px-2 rounded-[5px] text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                          viewMode === m
                            ? 'bg-[var(--primary)] text-[var(--text)] font-semibold'
                            : 'text-[var(--graph-muted)] hover:text-[var(--background)]'
                        }`}
                      >
                        {m === '2d' ? '2D' : '3D Plane'}
                      </button>
                    ))}
                  </div>
                  <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={onOpenAnalyticsForWallet}
                    className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[7px] text-[12px] font-medium text-[var(--accent)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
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
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[7px] text-[12px] font-medium text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
              >
                {isPlaying ? <Pause size={13} /> : <Play size={13} />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay trace hops"
                className="h-7 px-2 inline-flex items-center gap-1 rounded-[7px] text-[12px] text-[var(--graph-muted)] hover:text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw size={13} />
                <span className="hidden md:inline">Replay</span>
              </button>

              <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />

              <span className="px-1.5 text-[11px] tabular-nums text-[var(--graph-muted)] whitespace-nowrap">
                Hop {displayHop}/{scene.maxHop}
              </span>

              <div className="hidden sm:flex items-center gap-0.5 bg-[var(--graph-bg)] rounded-[7px] p-0.5 border border-[var(--graph-border)]">
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    aria-pressed={speed === s}
                    className={`h-6 px-1.5 rounded-[5px] text-[11px] tabular-nums cursor-pointer ${
                      speed === s
                        ? 'bg-[var(--primary)] text-[var(--text)] font-semibold'
                        : 'text-[var(--graph-muted)] hover:text-[var(--background)]'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />

              {/* 2D vs 3D Plane Switcher */}
              <div
                className="flex items-center gap-0.5 bg-[var(--graph-bg)] rounded-[7px] p-0.5 border border-[var(--graph-border)]"
                role="group"
                aria-label="Graph dimension mode"
              >
                <button
                  type="button"
                  onClick={() => handleSwitchViewMode('2d')}
                  aria-pressed={viewMode === '2d'}
                  className={`h-6 px-2 rounded-[5px] text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    viewMode === '2d'
                      ? 'bg-[var(--primary)] text-[var(--text)] font-semibold'
                      : 'text-[var(--graph-muted)] hover:text-[var(--background)]'
                  }`}
                >
                  2D
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchViewMode('3d')}
                  aria-pressed={viewMode === '3d'}
                  className={`h-6 px-2 inline-flex items-center gap-1 rounded-[5px] text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    viewMode === '3d'
                      ? 'bg-[var(--primary)] text-[var(--text)] font-semibold'
                      : 'text-[var(--graph-muted)] hover:text-[var(--background)]'
                  }`}
                >
                  <Box size={11.5} aria-hidden="true" />
                  <span>3D Plane</span>
                </button>
              </div>

              {/* Uncollapse / Expand All wallets vs Clustered toggle */}
              {(scene.totalClusters > 0 || forceShowAll || (network && network.wallets.length > 48)) && (
                <button
                  type="button"
                  onClick={onToggleForceShowAll}
                  aria-pressed={forceShowAll}
                  title={
                    forceShowAll
                      ? 'Collapse supporting wallets back into numbered groups'
                      : 'Expand all wallet groups across the plane'
                  }
                  className={`h-7 px-2.5 inline-flex items-center gap-1 rounded-[7px] text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                    forceShowAll
                      ? 'bg-[var(--accent)] text-[var(--text)] font-semibold'
                      : 'text-[var(--graph-muted)] hover:text-[var(--background)] hover:bg-[var(--graph-surface-elevated)]'
                  }`}
                >
                  <Layers size={12} aria-hidden="true" />
                  <span>{forceShowAll ? 'Collapse All' : 'Expand All'}</span>
                </button>
              )}

              <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />

              <button
                type="button"
                onClick={() =>
                  animateCameraTo(camRef.current.panX, camRef.current.panY, camRef.current.zoom * 1.25, 240)
                }
                aria-label="Zoom in"
                className="w-7 h-7 inline-flex items-center justify-center rounded-[7px] text-[var(--graph-muted)] hover:text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer"
              >
                <ZoomIn size={13} />
              </button>

              <button
                type="button"
                onClick={() =>
                  animateCameraTo(camRef.current.panX, camRef.current.panY, camRef.current.zoom * 0.8, 240)
                }
                aria-label="Zoom out"
                className="w-7 h-7 inline-flex items-center justify-center rounded-[7px] text-[var(--graph-muted)] hover:text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer"
              >
                <ZoomOut size={13} />
              </button>

              <button
                type="button"
                onClick={() => fitOverviewCamera(false)}
                aria-label="Fit network to view"
                className="h-7 px-2 inline-flex items-center gap-1 rounded-[7px] text-[12px] text-[var(--graph-muted)] hover:text-[var(--background)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
              >
                <Crosshair size={13} />
                <span className="hidden sm:inline">Fit</span>
              </button>

              {!forceShowAll && scene.expandedClusters > 0 && (
                <>
                  <span className="h-4 w-px bg-[var(--graph-border)] mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={onCollapseAllClusters}
                    className="h-7 px-2 inline-flex items-center gap-1 rounded-[7px] text-[11.5px] font-medium text-[var(--accent)] hover:bg-[var(--graph-surface-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <Layers size={13} />
                    <span>Collapse ({scene.expandedClusters})</span>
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

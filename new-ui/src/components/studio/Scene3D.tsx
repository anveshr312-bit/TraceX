import React, {useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {ThreeEvent, useFrame, useThree} from '@react-three/fiber';
import {Html, OrbitControls} from '@react-three/drei';
import type {OrbitControls as OrbitControlsImpl} from 'three-stdlib';
import {GraphEdgeData, GraphNodeData, NodeType} from '../../utils/mapTraceToGraph';

interface Scene3DProps {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  hiddenNodeTypes: Set<NodeType>;
  focusedNodeIds: Set<string> | null;
  visibleHop: number;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (node: GraphNodeData) => void;
  onSelectEdge: (edge: GraphEdgeData) => void;
  resetViewTrigger: number;
  isPlaying: boolean;
  playbackSpeed: 0.5 | 1 | 2 | 4;
  replayTrigger: number;
  autoCamera: boolean;
  onUserCameraControl?: () => void;
  onPlaybackComplete?: () => void;
  onHopProgress?: (hop: number) => void;
}

const short = (s: string) => (s.length > 18 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s);

export const NODE_COLORS: Record<NodeType, string> = {
  FRAUD_ORIGIN: '#e5484d',
  EXCHANGE_EXIT: '#4cc38a',
  MIXER: '#d1b782',
  PEEL_CHAIN: '#60a5fa',
  INTERMEDIATE: '#79a6bf',
};

const NODE_TYPES: NodeType[] = ['FRAUD_ORIGIN', 'EXCHANGE_EXIT', 'MIXER', 'PEEL_CHAIN', 'INTERMEDIATE'];

interface PositionedNode {
  node: GraphNodeData;
  position: [number, number, number];
  baseRadius: number;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

export const Scene3D: React.FC<Scene3DProps> = ({
  nodes,
  edges,
  hiddenNodeTypes,
  focusedNodeIds,
  visibleHop,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  resetViewTrigger,
  isPlaying,
  playbackSpeed,
  replayTrigger,
  autoCamera,
  onUserCameraControl,
  onPlaybackComplete,
  onHopProgress,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const {camera} = useThree();
  const [hoveredNode, setHoveredNode] = useState<GraphNodeData | null>(null);

  const meshRefs = useRef<Record<NodeType, THREE.InstancedMesh | null>>({
    FRAUD_ORIGIN: null,
    EXCHANGE_EXIT: null,
    MIXER: null,
    PEEL_CHAIN: null,
    INTERMEDIATE: null,
  });
  const edgeGeomRef = useRef<THREE.BufferGeometry | null>(null);

  const maxHop = useMemo(
    () => (edges.length > 0 ? Math.max(...edges.map(e => e.hop_number)) : 0),
    [edges],
  );

  // Growth progress: 0 = only Origin, maxHop + 1 = full tree complete
  const growthRef = useRef<number>(maxHop + 1);
  const completedNotifiedRef = useRef<boolean>(false);
  const lastReportedHopRef = useRef<number>(maxHop);

  // Reset growth to Hop 0 when Replay is triggered
  useEffect(() => {
    if (replayTrigger > 0) {
      growthRef.current = 0.05;
      completedNotifiedRef.current = false;
      lastReportedHopRef.current = 0;
      onHopProgress?.(0);
    }
  }, [replayTrigger, onHopProgress]);

  // Reset growth to Hop 0 when Replay is triggered
  useEffect(() => {
    if (replayTrigger > 0) {
      growthRef.current = 0.05;
      completedNotifiedRef.current = false;
    }
  }, [replayTrigger]);

  // Snap growth to manual visibleHop when paused
  useEffect(() => {
    if (!isPlaying && replayTrigger === 0) {
      growthRef.current = maxHop + 1;
    }
  }, [visibleHop, isPlaying, maxHop, replayTrigger]);

  // Organic hierarchical radial-branching tree layout
  const {groupedByType, visibleEdges, posMap, labelNodes, treeCenterX, treeSpan} = useMemo(() => {
    const filteredEdges = edges.filter(e => e.hop_number <= visibleHop);
    const activeAddrs = new Set<string>();
    for (const e of filteredEdges) {
      activeAddrs.add(e.from.toLowerCase());
      activeAddrs.add(e.to.toLowerCase());
    }

    const visibleNodes = nodes.filter(n => {
      if (hiddenNodeTypes.has(n.type)) return false;
      if (edges.length === 0) return true;
      return n.hop_number <= visibleHop + 1 && (activeAddrs.size === 0 || activeAddrs.has(n.address.toLowerCase()));
    });

    // Build parent -> children adjacency from earliest hop edge
    const nodeByAddr = new Map<string, GraphNodeData>();
    for (const n of visibleNodes) nodeByAddr.set(n.address.toLowerCase(), n);

    const parentOf = new Map<string, string>();
    const childrenOf = new Map<string, string[]>();
    for (const e of filteredEdges) {
      const f = e.from.toLowerCase();
      const t = e.to.toLowerCase();
      if (f === t || !nodeByAddr.has(f) || !nodeByAddr.has(t)) continue;
      if (!parentOf.has(t)) {
        parentOf.set(t, f);
        const list = childrenOf.get(f) || [];
        list.push(t);
        childrenOf.set(f, list);
      }
    }

    const byHop = new Map<number, GraphNodeData[]>();
    let maxH = 0;
    for (const n of visibleNodes) {
      if (n.hop_number > maxH) maxH = n.hop_number;
      const list = byHop.get(n.hop_number) || [];
      list.push(n);
      byHop.set(n.hop_number, list);
    }

    const pos = new Map<string, [number, number, number]>();
    const angleMap = new Map<string, {theta: number; radius: number}>();
    const hopSpacing = maxH > 5 ? 9.0 : 8.0;

    // Place Hop 0 at origin [0, 0, 0]
    for (const root of byHop.get(0) || []) {
      const l = root.address.toLowerCase();
      pos.set(l, [0, 0, 0]);
      angleMap.set(l, {theta: 0, radius: 0});
    }

    // Place Hop 1..maxH fanning outward from parent angle
    for (let h = 1; h <= maxH; h++) {
      const group = byHop.get(h) || [];
      const x = h * hopSpacing;
      const total = group.length;
      const baseR = total > 200 ? 6 + Math.sqrt(total) * 0.75 : 3.2 + Math.sqrt(total) * 1.1;

      // Group by parent so siblings stay together on the branch
      const siblingsByParent = new Map<string, GraphNodeData[]>();
      for (const n of group) {
        const p = parentOf.get(n.address.toLowerCase()) || '';
        const list = siblingsByParent.get(p) || [];
        list.push(n);
        siblingsByParent.set(p, list);
      }

      let globalIdx = 0;
      for (const [pAddr, sibs] of siblingsByParent.entries()) {
        const pInfo = angleMap.get(pAddr);
        const baseTheta = pInfo ? pInfo.theta : (globalIdx / Math.max(1, total)) * Math.PI * 2;
        const sector = sibs.length > 40 ? Math.PI * 1.4 : Math.min(Math.PI * 0.75, sibs.length * 0.14);

        sibs.forEach((node, sIdx) => {
          const offset = sibs.length === 1 ? 0 : ((sIdx / (sibs.length - 1)) - 0.5) * sector;
          const theta = baseTheta + offset + (globalIdx % 3) * 0.03;
          const ringTier = total > 200 ? 0.55 + ((globalIdx % 7) / 7) * 0.65 : 0.85 + ((sIdx % 3) * 0.15);
          const r = baseR * ringTier;
          const y = Math.sin(theta) * r;
          const z = Math.cos(theta) * r;
          const lower = node.address.toLowerCase();
          pos.set(lower, [x, y, z]);
          angleMap.set(lower, {theta, radius: r});
          globalIdx++;
        });
      }
    }

    const grouped: Record<NodeType, PositionedNode[]> = {
      FRAUD_ORIGIN: [],
      EXCHANGE_EXIT: [],
      MIXER: [],
      PEEL_CHAIN: [],
      INTERMEDIATE: [],
    };
    const labels: PositionedNode[] = [];
    for (const node of visibleNodes) {
      const p = pos.get(node.address.toLowerCase());
      if (!p) continue;
      const baseRadius =
        node.type === 'FRAUD_ORIGIN' || node.type === 'EXCHANGE_EXIT'
          ? 0.72
          : node.type === 'MIXER'
          ? 0.54
          : visibleNodes.length > 300
          ? 0.26
          : 0.42;
      const item = {node, position: p, baseRadius};
      grouped[node.type].push(item);
      if (node.type === 'FRAUD_ORIGIN' || node.type === 'EXCHANGE_EXIT') {
        labels.push(item);
      }
    }

    const keptEdges = filteredEdges.filter(
      e => pos.has(e.from.toLowerCase()) && pos.has(e.to.toLowerCase()),
    );

    const centerX = (maxH * hopSpacing) / 2;
    const span = Math.max(30, maxH * hopSpacing + 28);
    return {
      groupedByType: grouped,
      visibleEdges: keptEdges,
      posMap: pos,
      labelNodes: labels,
      treeCenterX: centerX,
      treeSpan: span,
    };
  }, [nodes, edges, hiddenNodeTypes, visibleHop]);

  // Reset camera cleanly on Recenter
  useEffect(() => {
    camera.position.set(treeCenterX, 14, treeSpan * 0.95);
    if (controlsRef.current) {
      controlsRef.current.target.set(treeCenterX, 0, 0);
      controlsRef.current.update();
    }
  }, [resetViewTrigger, camera, treeCenterX, treeSpan]);

  // Pre-allocate edge BufferGeometry
  const edgeGeometry = useMemo(() => {
    const geom = new THREE.BufferGeometry();
    const count = visibleEdges.length;
    if (count === 0) {
      geom.setAttribute('position', new THREE.Float32BufferAttribute([], 3));
      geom.setAttribute('color', new THREE.Float32BufferAttribute([], 3));
      return geom;
    }
    const positions = new Float32Array(count * 6);
    const colors = new Float32Array(count * 6);
    const cStart = new THREE.Color('#d1b782');
    const cMid = new THREE.Color('#648da3');
    const cEnd = new THREE.Color('#4cc38a');
    const cSel = new THREE.Color('#ede8de');
    const denom = Math.max(1, maxHop);

    visibleEdges.forEach((edge, i) => {
      const a = posMap.get(edge.from.toLowerCase())!;
      const b = posMap.get(edge.to.toLowerCase())!;
      const off = i * 6;
      positions[off] = a[0];
      positions[off + 1] = a[1];
      positions[off + 2] = a[2];
      positions[off + 3] = b[0];
      positions[off + 4] = b[1];
      positions[off + 5] = b[2];

      const isSel = selectedEdgeId === edge.id;
      const t = Math.min(1, Math.max(0, edge.hop_number / denom));
      const col = isSel
        ? cSel
        : t < 0.5
        ? cStart.clone().lerp(cMid, t * 2)
        : cMid.clone().lerp(cEnd, (t - 0.5) * 2);

      colors[off] = col.r;
      colors[off + 1] = col.g;
      colors[off + 2] = col.b;
      colors[off + 3] = col.r;
      colors[off + 4] = col.g;
      colors[off + 5] = col.b;
    });

    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geom.computeBoundingSphere();
    return geom;
  }, [visibleEdges, posMap, maxHop, selectedEdgeId]);

  useEffect(() => {
    edgeGeomRef.current = edgeGeometry;
  }, [edgeGeometry]);

  // Update InstancedMesh colors when selection/focus changes
  useEffect(() => {
    const dimColor = new THREE.Color('#2a2d36');
    const selectedColor = new THREE.Color('#ede8de');
    for (const type of NODE_TYPES) {
      const mesh = meshRefs.current[type];
      const items = groupedByType[type];
      if (!mesh || items.length === 0) continue;
      const baseColor = new THREE.Color(NODE_COLORS[type]);
      items.forEach(({node}, idx) => {
        const lower = node.address.toLowerCase();
        const isSelected = selectedNodeId?.toLowerCase() === lower;
        const isFocused = focusedNodeIds === null || focusedNodeIds.has(lower);
        mesh.setColorAt(idx, isSelected ? selectedColor : isFocused ? baseColor : dimColor);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, [groupedByType, focusedNodeIds, selectedNodeId]);

  // 60 FPS GPU animation loop: progressive edges, pop-in nodes, and Auto-Camera choreography
  const dummyObj = useMemo(() => new THREE.Object3D(), []);
  const targetCamPos = useMemo(() => new THREE.Vector3(), []);
  const targetLookAt = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.1);
    if (isPlaying) {
      growthRef.current = Math.min(maxHop + 1.2, growthRef.current + dt * playbackSpeed * 0.85);
      const floored = Math.min(maxHop, Math.max(0, Math.floor(growthRef.current)));
      if (floored !== lastReportedHopRef.current) {
        lastReportedHopRef.current = floored;
        onHopProgress?.(floored);
      }
      if (growthRef.current >= maxHop + 1.15 && !completedNotifiedRef.current) {
        completedNotifiedRef.current = true;
        onHopProgress?.(maxHop);
        onPlaybackComplete?.();
      }
    }

    const p = growthRef.current;
    const pulse = isPlaying ? 1 + 0.1 * Math.sin(state.clock.elapsedTime * 4) : 1;

    // Animate nodes
    for (const type of NODE_TYPES) {
      const mesh = meshRefs.current[type];
      const items = groupedByType[type];
      if (!mesh || items.length === 0) continue;
      for (let idx = 0; idx < items.length; idx++) {
        const {node, position, baseRadius} = items[idx];
        const lower = node.address.toLowerCase();
        const isSelected = selectedNodeId?.toLowerCase() === lower;
        let scale = 0;
        if (node.hop_number === 0) {
          scale = baseRadius * pulse;
        } else {
          const t = (p - (node.hop_number - 0.35)) / 0.45;
          scale = t <= 0 ? 0.0001 : baseRadius * easeOutCubic(t);
        }
        if (isSelected && scale > 0.01) scale *= 1.35;
        dummyObj.position.set(position[0], position[1], position[2]);
        dummyObj.scale.setScalar(scale);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(idx, dummyObj.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Animate edges extending smoothly from parent -> child
    const geom = edgeGeomRef.current;
    if (geom && visibleEdges.length > 0) {
      const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < visibleEdges.length; i++) {
        const edge = visibleEdges[i];
        const a = posMap.get(edge.from.toLowerCase())!;
        const b = posMap.get(edge.to.toLowerCase())!;
        const edgeT = easeOutCubic((p - edge.hop_number) / 0.55);
        const off = i * 6;
        arr[off] = a[0];
        arr[off + 1] = a[1];
        arr[off + 2] = a[2];
        arr[off + 3] = a[0] + (b[0] - a[0]) * edgeT;
        arr[off + 4] = a[1] + (b[1] - a[1]) * edgeT;
        arr[off + 5] = a[2] + (b[2] - a[2]) * edgeT;
      }
      posAttr.needsUpdate = true;
    }

    // 3-Stage Damped Camera Choreography (frame-rate-independent THREE.MathUtils.damp)
    if (autoCamera && isPlaying && controlsRef.current) {
      const hopSpacing = maxHop > 5 ? 9.0 : 8.0;
      const stage3Start = Math.max(2.2, maxHop - 1.2);
      if (p < 1.5) {
        // Stage 1 (Hop 0 -> Hop 1): Angled 3/4 Origin close-up
        targetLookAt.set(Math.min(1, p) * 3.0, 0, 0);
        targetCamPos.set(-5, 5, 16);
      } else if (p < stage3Start) {
        // Stage 2 (Middle Hops): Elevated overhead "Upper View" over the expanding tree
        const lookX = Math.min(maxHop, p) * hopSpacing * 0.55;
        const elevY = Math.max(26, treeSpan * 0.62);
        const elevZ = Math.max(18, treeSpan * 0.34);
        targetLookAt.set(lookX, 0, 0);
        targetCamPos.set(lookX - 4, elevY, elevZ);
      } else {
        // Stage 3 (Final Hops -> Completion): Wide panoramic pull-back framing the full tree
        targetLookAt.set(treeCenterX, 0, 0);
        targetCamPos.set(treeCenterX, Math.max(18, treeSpan * 0.36), Math.max(36, treeSpan * 0.96));
      }
      const lambda = 2.6;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, lambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, lambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, lambda, dt);
      controlsRef.current.target.x = THREE.MathUtils.damp(controlsRef.current.target.x, targetLookAt.x, lambda, dt);
      controlsRef.current.target.y = THREE.MathUtils.damp(controlsRef.current.target.y, targetLookAt.y, lambda, dt);
      controlsRef.current.target.z = THREE.MathUtils.damp(controlsRef.current.target.z, targetLookAt.z, lambda, dt);
      controlsRef.current.update();
    }
  });

  const activeHighlight = useMemo(() => {
    const out: PositionedNode[] = [...labelNodes];
    const seen = new Set(out.map(x => x.node.address.toLowerCase()));
    if (hoveredNode) {
      const p = posMap.get(hoveredNode.address.toLowerCase());
      if (p && !seen.has(hoveredNode.address.toLowerCase())) {
        out.push({node: hoveredNode, position: p, baseRadius: 0.5});
        seen.add(hoveredNode.address.toLowerCase());
      }
    }
    if (selectedNodeId) {
      const p = posMap.get(selectedNodeId.toLowerCase());
      const found = nodes.find(n => n.address.toLowerCase() === selectedNodeId.toLowerCase());
      if (p && found && !seen.has(selectedNodeId.toLowerCase())) {
        out.push({node: found, position: p, baseRadius: 0.5});
      }
    }
    return out;
  }, [labelNodes, hoveredNode, selectedNodeId, posMap, nodes]);

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        enableDamping
        dampingFactor={0.08}
        minDistance={6}
        maxDistance={220}
        onStart={() => onUserCameraControl?.()}
      />

      {visibleEdges.length > 0 && (
        <lineSegments
          geometry={edgeGeometry}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            if (e.index !== undefined) {
              const edgeIdx = Math.floor(e.index / 2);
              if (visibleEdges[edgeIdx]) onSelectEdge(visibleEdges[edgeIdx]);
            }
          }}
        >
          <lineBasicMaterial
            vertexColors
            transparent
            opacity={focusedNodeIds ? 0.3 : nodes.length > 400 ? 0.38 : 0.76}
          />
        </lineSegments>
      )}

      {NODE_TYPES.map(type => {
        const items = groupedByType[type];
        if (items.length === 0) return null;
        return (
          <instancedMesh
            key={type}
            ref={el => {
              meshRefs.current[type] = el;
            }}
            args={[undefined, undefined, items.length]}
            onClick={(e: ThreeEvent<MouseEvent>) => {
              e.stopPropagation();
              if (e.instanceId !== undefined && items[e.instanceId]) {
                onSelectNode(items[e.instanceId].node);
              }
            }}
            onPointerMove={(e: ThreeEvent<PointerEvent>) => {
              e.stopPropagation();
              if (e.instanceId !== undefined && items[e.instanceId]) {
                setHoveredNode(items[e.instanceId].node);
                document.body.style.cursor = 'pointer';
              }
            }}
            onPointerOut={() => {
              setHoveredNode(null);
              document.body.style.cursor = 'auto';
            }}
          >
            <sphereGeometry args={[1, 14, 14]} />
            <meshStandardMaterial roughness={0.35} metalness={0.15} />
          </instancedMesh>
        );
      })}

      {activeHighlight.slice(0, 24).map(({node, position}) => {
        const isSelected = selectedNodeId?.toLowerCase() === node.address.toLowerCase();
        return (
          <group key={node.id} position={position}>
            {isSelected && (
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <ringGeometry args={[0.9, 1.15, 32]} />
                <meshBasicMaterial color="#d1b782" side={THREE.DoubleSide} />
              </mesh>
            )}
            <Html position={[0, 1.0, 0]} center distanceFactor={28} style={{pointerEvents: 'none'}}>
              <div
                style={{
                  background: 'rgba(17, 19, 24, 0.94)',
                  border: `1px solid ${isSelected ? '#d1b782' : 'rgba(237,232,222,0.2)'}`,
                  borderRadius: '4px',
                  padding: '2px 6px',
                  color: '#ede8de',
                  fontSize: '11px',
                  fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                  whiteSpace: 'nowrap',
                }}
              >
                {node.exit ? `${node.exit.name} · ` : node.boundary ? `${node.boundary.kind} · ` : ''}
                {short(node.address)}
              </div>
            </Html>
          </group>
        );
      })}
    </>
  );
};

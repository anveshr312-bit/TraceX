import React, {useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {ThreeEvent, useThree} from '@react-three/fiber';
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
const GOLDEN_ANGLE = 2.399963229728653;

interface PositionedNode {
  node: GraphNodeData;
  position: [number, number, number];
}

function InstancedNodeGroup({
  items,
  colorHex,
  focusedNodeIds,
  selectedNodeId,
  onSelectNode,
  onHoverNode,
}: {
  items: PositionedNode[];
  colorHex: string;
  focusedNodeIds: Set<string> | null;
  selectedNodeId: string | null;
  onSelectNode: (node: GraphNodeData) => void;
  onHoverNode: (node: GraphNodeData | null) => void;
}) {
  const meshRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh || items.length === 0) return;
    const dummy = new THREE.Object3D();
    const baseColor = new THREE.Color(colorHex);
    const dimColor = new THREE.Color('#2a2d36');
    const selectedColor = new THREE.Color('#ede8de');

    items.forEach(({node, position}, idx) => {
      const lower = node.address.toLowerCase();
      const isSelected = selectedNodeId?.toLowerCase() === lower;
      const isFocused = focusedNodeIds === null || focusedNodeIds.has(lower);
      const radius =
        node.type === 'FRAUD_ORIGIN' || node.type === 'EXCHANGE_EXIT'
          ? 0.72
          : node.type === 'MIXER'
          ? 0.56
          : items.length > 200
          ? 0.28
          : 0.44;
      dummy.position.set(position[0], position[1], position[2]);
      dummy.scale.setScalar(isSelected ? radius * 1.35 : radius);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      mesh.setColorAt(idx, isSelected ? selectedColor : isFocused ? baseColor : dimColor);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [items, colorHex, focusedNodeIds, selectedNodeId]);

  if (items.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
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
          onHoverNode(items[e.instanceId].node);
          document.body.style.cursor = 'pointer';
        }
      }}
      onPointerOut={() => {
        onHoverNode(null);
        document.body.style.cursor = 'auto';
      }}
    >
      <sphereGeometry args={[1, 14, 14]} />
      <meshStandardMaterial roughness={0.35} metalness={0.15} />
    </instancedMesh>
  );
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
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const {camera} = useThree();
  const [hoveredNode, setHoveredNode] = useState<GraphNodeData | null>(null);

  useEffect(() => {
    const camZ = nodes.length > 400 ? 68 : 34;
    camera.position.set(0, 12, camZ);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  }, [resetViewTrigger, camera, nodes.length]);

  const {groupedByType, visibleEdges, posMap, labelNodes} = useMemo(() => {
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

    const byHop = new Map<number, GraphNodeData[]>();
    let maxH = 0;
    for (const n of visibleNodes) {
      if (n.hop_number > maxH) maxH = n.hop_number;
      const list = byHop.get(n.hop_number) || [];
      list.push(n);
      byHop.set(n.hop_number, list);
    }

    const pos = new Map<string, [number, number, number]>();
    const grouped: Record<NodeType, PositionedNode[]> = {
      FRAUD_ORIGIN: [],
      EXCHANGE_EXIT: [],
      MIXER: [],
      PEEL_CHAIN: [],
      INTERMEDIATE: [],
    };
    const labels: PositionedNode[] = [];
    const hopSpacing = maxH > 5 ? 9.5 : 8.5;

    for (const [h, group] of byHop.entries()) {
      const x = (h - maxH / 2) * hopSpacing;
      const count = group.length;
      const spreadScale = count > 200 ? 0.85 : 1.35;
      group.forEach((node, idx) => {
        const r = count <= 1 ? 0 : (1.8 + Math.sqrt(idx + 1) * spreadScale);
        const theta = idx * GOLDEN_ANGLE;
        const y = count <= 1 ? 0 : Math.sin(theta) * r;
        const z = count <= 1 ? 0 : Math.cos(theta) * r;
        const p: [number, number, number] = [x, y, z];
        pos.set(node.address.toLowerCase(), p);
        const item = {node, position: p};
        grouped[node.type].push(item);
        if (node.type === 'FRAUD_ORIGIN' || node.type === 'EXCHANGE_EXIT') {
          labels.push(item);
        }
      });
    }

    const keptEdges = filteredEdges.filter(
      e => pos.has(e.from.toLowerCase()) && pos.has(e.to.toLowerCase()),
    );

    return {groupedByType: grouped, visibleEdges: keptEdges, posMap: pos, labelNodes: labels};
  }, [nodes, edges, hiddenNodeTypes, visibleHop]);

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
    const maxHop = Math.max(1, visibleHop);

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
      const t = Math.min(1, Math.max(0, edge.hop_number / maxHop));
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
  }, [visibleEdges, posMap, visibleHop, selectedEdgeId]);

  const activeHighlight = useMemo(() => {
    const out: PositionedNode[] = [...labelNodes];
    const seen = new Set(out.map(x => x.node.address.toLowerCase()));
    if (hoveredNode) {
      const p = posMap.get(hoveredNode.address.toLowerCase());
      if (p && !seen.has(hoveredNode.address.toLowerCase())) {
        out.push({node: hoveredNode, position: p});
        seen.add(hoveredNode.address.toLowerCase());
      }
    }
    if (selectedNodeId) {
      const p = posMap.get(selectedNodeId.toLowerCase());
      const found = nodes.find(n => n.address.toLowerCase() === selectedNodeId.toLowerCase());
      if (p && found && !seen.has(selectedNodeId.toLowerCase())) {
        out.push({node: found, position: p});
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
        maxDistance={180}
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
            opacity={focusedNodeIds ? 0.3 : nodes.length > 400 ? 0.35 : 0.72}
          />
        </lineSegments>
      )}

      {NODE_TYPES.map(type => (
        <InstancedNodeGroup
          key={type}
          items={groupedByType[type]}
          colorHex={NODE_COLORS[type]}
          focusedNodeIds={focusedNodeIds}
          selectedNodeId={selectedNodeId}
          onSelectNode={onSelectNode}
          onHoverNode={setHoveredNode}
        />
      ))}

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

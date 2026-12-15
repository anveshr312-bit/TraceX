import React, {useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {useThree} from '@react-three/fiber';
import {Html, Line, OrbitControls} from '@react-three/drei';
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
  const [hoveredNode, setHoveredNode] = useState<string | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);

  useEffect(() => {
    camera.position.set(0, 10, 34);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  }, [resetViewTrigger, camera]);

  const {positionedNodes, visibleEdges, posMap} = useMemo(() => {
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
    for (const n of visibleNodes.slice(0, 140)) {
      if (n.hop_number > maxH) maxH = n.hop_number;
      const list = byHop.get(n.hop_number) || [];
      list.push(n);
      byHop.set(n.hop_number, list);
    }

    const pos = new Map<string, [number, number, number]>();
    const positioned: Array<{node: GraphNodeData; position: [number, number, number]}> = [];

    for (const [h, group] of byHop.entries()) {
      const x = (h - maxH / 2) * 8.5;
      const count = group.length;
      group.forEach((node, idx) => {
        const angle = (idx / Math.max(count, 1)) * Math.PI * 2;
        const radius = count <= 1 ? 0 : Math.min(9, 2.5 + count * 0.45);
        const y = count <= 1 ? 0 : Math.sin(angle) * radius;
        const z = count <= 1 ? 0 : Math.cos(angle) * radius;
        const p: [number, number, number] = [x, y, z];
        pos.set(node.address.toLowerCase(), p);
        positioned.push({node, position: p});
      });
    }

    return {
      positionedNodes: positioned,
      visibleEdges: filteredEdges.filter(
        e => pos.has(e.from.toLowerCase()) && pos.has(e.to.toLowerCase()),
      ),
      posMap: pos,
    };
  }, [nodes, edges, hiddenNodeTypes, visibleHop]);

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        enableDamping
        dampingFactor={0.08}
        minDistance={8}
        maxDistance={95}
      />

      {visibleEdges.map((edge, idx) => {
        const a = posMap.get(edge.from.toLowerCase());
        const b = posMap.get(edge.to.toLowerCase());
        if (!a || !b) return null;
        const p0 = new THREE.Vector3(...a);
        const p2 = new THREE.Vector3(...b);
        const mid = p0.clone().add(p2).multiplyScalar(0.5);
        mid.y += 1.2 + (idx % 3) * 0.5;
        const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
        const points = curve.getPoints(18).map(v => [v.x, v.y, v.z] as [number, number, number]);
        const isSelected = selectedEdgeId === edge.id;
        const isHovered = hoveredEdge === edge.id;
        const dimmed =
          focusedNodeIds !== null &&
          !focusedNodeIds.has(edge.from.toLowerCase()) &&
          !focusedNodeIds.has(edge.to.toLowerCase());

        return (
          <group key={edge.id}>
            <Line
              points={points}
              color={isSelected ? '#d1b782' : isHovered ? '#ede8de' : '#648da3'}
              lineWidth={isSelected || isHovered ? 2.5 : 1.25}
              transparent
              opacity={dimmed ? 0.18 : isSelected || isHovered ? 1 : 0.72}
            />
            <mesh
              position={[mid.x, mid.y, mid.z]}
              onClick={e => {
                e.stopPropagation();
                onSelectEdge(edge);
              }}
              onPointerOver={e => {
                e.stopPropagation();
                setHoveredEdge(edge.id);
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                setHoveredEdge(null);
                document.body.style.cursor = 'auto';
              }}
            >
              <sphereGeometry args={[0.35, 10, 10]} />
              <meshBasicMaterial
                color={isSelected ? '#d1b782' : '#79a6bf'}
                transparent
                opacity={dimmed ? 0.1 : isSelected || isHovered ? 0.95 : 0.35}
              />
            </mesh>
          </group>
        );
      })}

      {positionedNodes.map(({node, position}) => {
        const lower = node.address.toLowerCase();
        const isSelected = selectedNodeId?.toLowerCase() === lower;
        const isHovered = hoveredNode === lower;
        const isFocused = focusedNodeIds?.has(lower) ?? false;
        const dimmed = focusedNodeIds !== null && !isFocused && !isSelected;
        const color = NODE_COLORS[node.type];
        const radius = node.type === 'FRAUD_ORIGIN' || node.type === 'EXCHANGE_EXIT' ? 0.72 : 0.52;
        const showLabel =
          isSelected ||
          isHovered ||
          isFocused ||
          node.type === 'FRAUD_ORIGIN' ||
          node.type === 'EXCHANGE_EXIT';

        return (
          <group key={node.id} position={position}>
            <mesh
              onClick={e => {
                e.stopPropagation();
                onSelectNode(node);
              }}
              onPointerOver={e => {
                e.stopPropagation();
                setHoveredNode(lower);
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                setHoveredNode(null);
                document.body.style.cursor = 'auto';
              }}
            >
              <sphereGeometry args={[radius, 24, 24]} />
              <meshStandardMaterial
                color={isSelected ? '#ede8de' : color}
                roughness={0.35}
                metalness={0.15}
                transparent={dimmed}
                opacity={dimmed ? 0.25 : 1}
              />
            </mesh>

            {(isSelected || isHovered || isFocused) && (
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <ringGeometry args={[radius + 0.16, radius + 0.28, 32]} />
                <meshBasicMaterial color={isFocused ? '#ede8de' : '#d1b782'} side={THREE.DoubleSide} />
              </mesh>
            )}

            {showLabel && (
              <Html
                position={[0, radius + 0.55, 0]}
                center
                distanceFactor={24}
                style={{pointerEvents: 'none'}}
              >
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
            )}
          </group>
        );
      })}
    </>
  );
};

import React, {useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {useThree} from '@react-three/fiber';
import {Html, Line, OrbitControls} from '@react-three/drei';
import type {OrbitControls as OrbitControlsImpl} from 'three-stdlib';

export interface CaseEdge {
  id: string;
  from: string;
  to: string;
  amount: string;
  raw_amount: string;
  attributed_raw: string;
  decimals: number;
  asset: string;
  tx_hash: string;
  hop_number: number;
  evidence_id: string;
  timestamp: number;
  mode: string;
}

export interface SceneNode {
  address: string;
  hop: number;
  role: 'origin' | 'exit' | 'boundary' | 'intermediate';
  label?: string;
  position: [number, number, number];
}

interface Scene3DProps {
  nodes: string[];
  edges: CaseEdge[];
  exits: any[];
  boundaries: any[];
  visibleHop: number;
  selectedAddress: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (address: string) => void;
  onSelectEdge: (edge: CaseEdge) => void;
  resetViewTrigger: number;
}

const short = (s: string) => (s.length > 18 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s);

const ROLE_COLOR: Record<SceneNode['role'], string> = {
  origin: '#e5484d',
  exit: '#4cc38a',
  boundary: '#d1b782',
  intermediate: '#79a6bf',
};

export const Scene3D: React.FC<Scene3DProps> = ({
  nodes,
  edges,
  exits,
  boundaries,
  visibleHop,
  selectedAddress,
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
    camera.position.set(0, 10, 32);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.update();
    }
  }, [resetViewTrigger, camera]);

  const {sceneNodes, visibleEdges} = useMemo(() => {
    const exitMap = new Map<string, string>();
    for (const ex of exits || []) {
      if (ex?.address) exitMap.set(String(ex.address).toLowerCase(), ex.name || 'VASP Exit');
    }
    const boundarySet = new Set<string>();
    for (const b of boundaries || []) {
      if (b?.address) boundarySet.add(String(b.address).toLowerCase());
    }

    const filteredEdges = edges.filter(e => e.hop_number <= visibleHop);
    const hopByAddr = new Map<string, number>();
    const activeAddrs = new Set<string>();

    if (edges.length > 0) {
      hopByAddr.set(edges[0].from, 0);
      activeAddrs.add(edges[0].from);
    } else if (nodes.length > 0) {
      hopByAddr.set(nodes[0], 0);
      activeAddrs.add(nodes[0]);
    }

    for (const e of filteredEdges) {
      activeAddrs.add(e.from);
      activeAddrs.add(e.to);
      if (!hopByAddr.has(e.from)) hopByAddr.set(e.from, e.hop_number);
      const targetHop = e.hop_number + 1;
      const prev = hopByAddr.get(e.to);
      if (prev === undefined || targetHop < prev) {
        hopByAddr.set(e.to, targetHop);
      }
    }

    const byHop = new Map<number, string[]>();
    let maxH = 0;
    for (const addr of Array.from(activeAddrs).slice(0, 120)) {
      const h = hopByAddr.get(addr) ?? 0;
      if (h > maxH) maxH = h;
      const list = byHop.get(h) || [];
      list.push(addr);
      byHop.set(h, list);
    }

    const computed: SceneNode[] = [];
    for (const [h, addrs] of byHop.entries()) {
      const x = (h - maxH / 2) * 8;
      const count = addrs.length;
      addrs.forEach((addr, idx) => {
        const angle = (idx / Math.max(count, 1)) * Math.PI * 2;
        const ringRadius = count <= 1 ? 0 : Math.min(8, 2.4 + count * 0.45);
        const y = count <= 1 ? 0 : Math.sin(angle) * ringRadius;
        const z = count <= 1 ? 0 : Math.cos(angle) * ringRadius;
        const lower = addr.toLowerCase();
        const role: SceneNode['role'] =
          h === 0
            ? 'origin'
            : exitMap.has(lower)
            ? 'exit'
            : boundarySet.has(lower)
            ? 'boundary'
            : 'intermediate';
        computed.push({
          address: addr,
          hop: h,
          role,
          label: exitMap.get(lower),
          position: [x, y, z],
        });
      });
    }

    return {sceneNodes: computed, visibleEdges: filteredEdges};
  }, [nodes, edges, exits, boundaries, visibleHop]);

  const posMap = useMemo(() => {
    const m = new Map<string, [number, number, number]>();
    for (const n of sceneNodes) m.set(n.address, n.position);
    return m;
  }, [sceneNodes]);

  return (
    <>
      <OrbitControls
        ref={controlsRef}
        enableDamping
        dampingFactor={0.08}
        minDistance={8}
        maxDistance={90}
      />

      {visibleEdges.map((edge, idx) => {
        const a = posMap.get(edge.from);
        const b = posMap.get(edge.to);
        if (!a || !b) return null;
        const p0 = new THREE.Vector3(...a);
        const p2 = new THREE.Vector3(...b);
        const mid = p0.clone().add(p2).multiplyScalar(0.5);
        mid.y += 1.2 + (idx % 3) * 0.5;
        const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
        const points = curve.getPoints(18).map(v => [v.x, v.y, v.z] as [number, number, number]);
        const isSelected = selectedEdgeId === edge.id;
        const isHovered = hoveredEdge === edge.id;
        return (
          <group key={edge.id}>
            <Line
              points={points}
              color={isSelected ? '#d1b782' : isHovered ? '#ede8de' : '#648da3'}
              lineWidth={isSelected || isHovered ? 2.5 : 1.25}
              transparent
              opacity={isSelected || isHovered ? 1 : 0.72}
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
                opacity={isSelected || isHovered ? 0.9 : 0.35}
              />
            </mesh>
          </group>
        );
      })}

      {sceneNodes.map(node => {
        const isSelected = selectedAddress === node.address;
        const isHovered = hoveredNode === node.address;
        const color = ROLE_COLOR[node.role];
        const radius = node.role === 'origin' || node.role === 'exit' ? 0.72 : 0.52;
        const showLabel = isSelected || isHovered || node.role === 'origin' || node.role === 'exit';

        return (
          <group key={node.address} position={node.position}>
            <mesh
              onClick={e => {
                e.stopPropagation();
                onSelectNode(node.address);
              }}
              onPointerOver={e => {
                e.stopPropagation();
                setHoveredNode(node.address);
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
              />
            </mesh>

            {(isSelected || isHovered) && (
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <ringGeometry args={[radius + 0.16, radius + 0.28, 32]} />
                <meshBasicMaterial color="#d1b782" side={THREE.DoubleSide} />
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
                    background: 'rgba(17, 17, 19, 0.92)',
                    border: `1px solid ${isSelected ? '#d1b782' : 'rgba(237,232,222,0.18)'}`,
                    borderRadius: '4px',
                    padding: '2px 6px',
                    color: '#ede8de',
                    fontSize: '11px',
                    fontFamily: 'JetBrains Mono, ui-monospace, monospace',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {node.label ? `${node.label} · ` : ''}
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

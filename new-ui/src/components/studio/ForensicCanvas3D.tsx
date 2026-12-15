import React, {Suspense} from 'react';
import {Canvas} from '@react-three/fiber';
import * as THREE from 'three';
import {CaseEdge, Scene3D} from './Scene3D';

interface ForensicCanvas3DProps {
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
  onDeselect?: () => void;
}

export const ForensicCanvas3D: React.FC<ForensicCanvas3DProps> = ({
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
  onDeselect,
}) => {
  return (
    <div className="canvas-3d-frame">
      <Canvas
        camera={{position: [0, 10, 32], fov: 46}}
        onPointerMissed={() => onDeselect?.()}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
          powerPreference: 'high-performance',
        }}
        dpr={[1, 2]}
      >
        <color attach="background" args={['#141418']} />
        <ambientLight intensity={0.65} />
        <directionalLight position={[12, 20, 16]} intensity={0.75} />

        <Suspense fallback={null}>
          <Scene3D
            nodes={nodes}
            edges={edges}
            exits={exits}
            boundaries={boundaries}
            visibleHop={visibleHop}
            selectedAddress={selectedAddress}
            selectedEdgeId={selectedEdgeId}
            onSelectNode={onSelectNode}
            onSelectEdge={onSelectEdge}
            resetViewTrigger={resetViewTrigger}
          />
        </Suspense>
      </Canvas>
    </div>
  );
};

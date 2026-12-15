import React, {Suspense} from 'react';
import {Canvas} from '@react-three/fiber';
import * as THREE from 'three';
import {Scene3D} from './Scene3D';
import {GraphEdgeData, GraphNodeData, NodeType} from '../../utils/mapTraceToGraph';

interface ForensicCanvas3DProps {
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
  onDeselect?: () => void;
  isPlaying: boolean;
  playbackSpeed: 0.5 | 1 | 2 | 4;
  replayTrigger: number;
  autoCamera: boolean;
  onUserCameraControl?: () => void;
  onPlaybackComplete?: () => void;
  onHopProgress?: (hop: number) => void;
  presentationMode?: boolean;
}

export const ForensicCanvas3D: React.FC<ForensicCanvas3DProps> = ({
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
  onDeselect,
  isPlaying,
  playbackSpeed,
  replayTrigger,
  autoCamera,
  onUserCameraControl,
  onPlaybackComplete,
  onHopProgress,
  presentationMode,
}) => {
  return (
    <div className={'canvas-3d-frame ' + (presentationMode ? 'presentation' : '')}>
      <Canvas
        camera={{position: [0, 12, 34], fov: 46}}
        onPointerMissed={() => onDeselect?.()}
        gl={{
          antialias: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.0,
          powerPreference: 'high-performance',
        }}
        dpr={[1, 2]}
      >
        <color attach="background" args={['#111318']} />
        <ambientLight intensity={0.65} />
        <directionalLight position={[12, 20, 16]} intensity={0.75} />

        <Suspense fallback={null}>
          <Scene3D
            nodes={nodes}
            edges={edges}
            hiddenNodeTypes={hiddenNodeTypes}
            focusedNodeIds={focusedNodeIds}
            visibleHop={visibleHop}
            selectedNodeId={selectedNodeId}
            selectedEdgeId={selectedEdgeId}
            onSelectNode={onSelectNode}
            onSelectEdge={onSelectEdge}
            resetViewTrigger={resetViewTrigger}
            isPlaying={isPlaying}
            playbackSpeed={playbackSpeed}
            replayTrigger={replayTrigger}
            autoCamera={autoCamera}
            onUserCameraControl={onUserCameraControl}
            onPlaybackComplete={onPlaybackComplete}
            onHopProgress={onHopProgress}
          />
        </Suspense>
      </Canvas>
    </div>
  );
};

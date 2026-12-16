import type { NodeRole } from '../types/forensics';

export interface Camera3DPose {
  pitch: number; // Radians: 0 = flat 2D top-down, ~0.95 = tilted 3D plane
  yaw: number;   // Radians: horizontal rotation around plane vertical axis
  focalLength: number; // Perspective focal distance in world units
}

export interface ProjectedPoint {
  sx: number;
  sy: number;
  depth: number;
  scale: number;
  rx: number;
  ry: number;
  rz: number;
}

/**
 * Computes meaningful 3D vertical elevation above the reference plane (z = 0)
 * so large multi-hop blockchain graphs separate cleanly across spatial strata
 * rather than collapsing into a flat 2D pancake.
 */
export function computeNodePlaneElevation(
  hop: number,
  maxHop: number,
  role: NodeRole,
  isCluster: boolean
): number {
  const safeMax = Math.max(1, maxHop);
  const normalizedInverseHop = Math.max(0, (safeMax - hop) / safeMax);
  const hopElevation = 24 + normalizedInverseHop * 196;
  const roleLift =
    role === 'origin'
      ? 36
      : role === 'exit' || role === 'boundary'
      ? 28
      : isCluster
      ? 14
      : 0;
  return hopElevation + roleLift;
}

/**
 * Projects a 3D world point (wx, wy, wz) through camera yaw + pitch + perspective,
 * then maps into screen space centered at (halfW + panX, halfH + panY) with zoom.
 *
 * When pitch === 0 and yaw === 0 and wz === 0 (2D flat mode),
 * this reduces identically to standard 2D ortho:
 *   sx = halfW + panX + wx * zoom
 *   sy = halfH + panY + wy * zoom
 *   scale = 1
 */
export function projectWorldPoint(
  wx: number,
  wy: number,
  wz: number,
  pose: Camera3DPose,
  halfW: number,
  halfH: number,
  panX: number,
  panY: number,
  zoom: number
): ProjectedPoint {
  const cosY = Math.cos(pose.yaw);
  const sinY = Math.sin(pose.yaw);
  const cosP = Math.cos(pose.pitch);
  const sinP = Math.sin(pose.pitch);

  // Rotate around Z (plane yaw)
  const rx = wx * cosY - wy * sinY;
  const ry0 = wx * sinY + wy * cosY;

  // Tilt around X (pitch = 0 -> top-down; pitch = PI/2 -> edge-on horizon)
  // Camera looks from +depth toward origin; positive wz lifts node "up" in screen -Y
  const ry = ry0 * cosP - wz * sinP;
  const depth = ry0 * sinP + wz * cosP;

  // Perspective foreshortening only active when pitch > 0.001
  const focal = Math.max(400, pose.focalLength);
  const persp =
    Math.abs(pose.pitch) < 0.001
      ? 1
      : focal / Math.max(180, focal - depth);

  const sx = halfW + panX + rx * persp * zoom;
  const sy = halfH + panY + ry * persp * zoom;

  return {
    sx,
    sy,
    depth,
    scale: persp,
    rx,
    ry,
    rz: depth,
  };
}

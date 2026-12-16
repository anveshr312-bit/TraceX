import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';
import type {
  CaseBoundary,
  CaseEdge,
  CaseExit,
  CaseFinding,
  CaseResult,
  ContextualBranchCategory,
  NodeRole,
} from '../types/forensics';

export type ForensicTier = 'major' | 'significant' | 'standard' | 'supporting';

export interface ForensicWalletNode {
  index: number;
  address: string;
  lowerAddress: string;
  role: NodeRole;
  tier: ForensicTier;
  hop: number;
  parentIndex: number;
  childrenIndices: number[];
  communityId: string;
  radius: number; // Screen px radius at 1x zoom (diameter 5..40)
  attributedInRaw: bigint;
  attributedOutRaw: bigint;
  incomingEdgeIds: string[];
  outgoingEdgeIds: string[];
  exitInfo: CaseExit | null;
  boundaryInfo: CaseBoundary | null;
  findingIndices: number[];
  evidenceIds: string[];
  downstreamExitAddresses: string[];
  downstreamBoundaryAddresses: string[];
  label: string;
}

export interface ForensicEdge {
  index: number;
  edge: CaseEdge;
  fromIndex: number;
  toIndex: number;
  hop: number;
  attributedBig: bigint;
}

export interface ForensicNetwork {
  result: CaseResult;
  wallets: ForensicWalletNode[];
  edges: ForensicEdge[];
  walletIndexByLower: Map<string, number>;
  edgeIndexById: Map<string, number>;
  originIndex: number;
  maxHop: number;
  roleCounts: Record<NodeRole, number>;
}

export interface SceneNode {
  id: string;
  isCluster: boolean;
  address: string | null;
  walletIndex: number | null;
  clusterId: string;
  communityId: string;
  label: string;
  sublabel?: string;
  role: NodeRole;
  tier: ForensicTier;
  hop: number;
  minHop: number;
  maxHop: number;
  walletCount: number;
  memberAddresses: string[];
  exitCount: number;
  boundaryCount: number;
  findingCount: number;
  totalFlowRaw: bigint;
  radius: number; // Base screen px radius at 1x zoom
  x: number;
  y: number;
  parentSceneId: string | null;
}

export interface SceneEdge {
  id: string;
  sourceId: string;
  targetId: string;
  hop: number;
  weightRaw: bigint;
  edgeCount: number;
  primaryEdgeId: string | null;
}

export interface VisibleNetworkScene {
  nodes: SceneNode[];
  edges: SceneEdge[];
  nodeById: Map<string, SceneNode>;
  walletToSceneNodeId: Map<string, string>; // lowerAddress -> sceneNode.id
  totalClusters: number;
  expandedClusters: number;
  maxHop: number;
}

export interface ContextualBranchItem {
  category: ContextualBranchCategory;
  label: string;
  count: number;
  accentColor: string;
}

export interface ButterflyEndpoint {
  id: string;
  wing: 'left' | 'right';
  kind: 'wallet' | 'edge' | 'exit' | 'boundary' | 'finding' | 'evidence' | 'group';
  address?: string;
  edgeId?: string;
  findingIndex?: number;
  label: string;
  sublabel: string;
  role: NodeRole;
  amountRaw: bigint;
  radius: number;
  x: number;
  y: number;
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  anchorX: number;
  anchorY: number;
  hiddenCount?: number;
}

export interface BilateralButterflyLayout {
  centerAddress: string;
  centerLabel: string;
  centerRole: NodeRole;
  centerRadius: number;
  activeCategory: ContextualBranchCategory;
  leftEndpoints: ButterflyEndpoint[];
  rightEndpoints: ButterflyEndpoint[];
  totalLeftCount: number;
  totalRightCount: number;
}

export interface ActivityBucket {
  label: string;
  timestampStart: number;
  timestampEnd: number;
  inflowNum: number;
  outflowNum: number;
  txCount: number;
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededUnit(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  return x / 4294967296;
}

function parseBigIntSafe(raw: string | undefined): bigint {
  if (!raw) return 0n;
  try {
    return BigInt(raw);
  } catch {
    return 0n;
  }
}

function shortAddr(addr: string): string {
  if (!addr) return '';
  if (addr.length <= 13) return addr;
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function buildForensicNetwork(result: CaseResult): ForensicNetwork {
  const exitByLower = new Map<string, CaseExit>();
  for (const ex of result.exits) {
    exitByLower.set(ex.address.toLowerCase(), ex);
  }

  const boundaryByLower = new Map<string, CaseBoundary>();
  for (const bd of result.boundaries) {
    boundaryByLower.set(bd.address.toLowerCase(), bd);
  }

  const addresses: string[] = [];
  const walletIndexByLower = new Map<string, number>();

  const registerAddress = (addr: string) => {
    if (!addr) return;
    const lower = addr.toLowerCase();
    if (!walletIndexByLower.has(lower)) {
      walletIndexByLower.set(lower, addresses.length);
      addresses.push(addr);
    }
  };

  if (result.incident?.from) registerAddress(result.incident.from);
  if (result.incident?.to) registerAddress(result.incident.to);
  for (const n of result.nodes) registerAddress(n);
  for (const e of result.edges) {
    registerAddress(e.from);
    registerAddress(e.to);
  }

  const originLower = (result.incident?.from || result.nodes[0] || '').toLowerCase();
  const originIndex = walletIndexByLower.get(originLower) ?? 0;

  const hopByIdx = new Int32Array(addresses.length).fill(-1);
  const parentByIdx = new Int32Array(addresses.length).fill(-1);
  const bestWeightByIdx = new Array<bigint>(addresses.length).fill(-1n);

  if (addresses.length > 0) {
    hopByIdx[originIndex] = 0;
  }

  const sortedEdges = [...result.edges].sort((a, b) => {
    if (a.hop_number !== b.hop_number) return a.hop_number - b.hop_number;
    return a.id.localeCompare(b.id);
  });

  if (result.incident?.from && result.incident?.to) {
    const fi = walletIndexByLower.get(result.incident.from.toLowerCase());
    const ti = walletIndexByLower.get(result.incident.to.toLowerCase());
    if (fi !== undefined && ti !== undefined && fi !== ti) {
      const h = Math.max(1, result.incident.hop_number || 1);
      hopByIdx[ti] = h;
      parentByIdx[ti] = fi;
      bestWeightByIdx[ti] = parseBigIntSafe(result.incident.attributed_raw);
    }
  }

  for (const edge of sortedEdges) {
    const fi = walletIndexByLower.get(edge.from.toLowerCase());
    const ti = walletIndexByLower.get(edge.to.toLowerCase());
    if (fi === undefined || ti === undefined || fi === ti) continue;

    if (hopByIdx[fi] === -1) {
      hopByIdx[fi] = Math.max(0, edge.hop_number - 1);
    }
    const candidateHop = Math.max(hopByIdx[fi] + 1, edge.hop_number);
    const weight = parseBigIntSafe(edge.attributed_raw);

    if (hopByIdx[ti] === -1 || candidateHop < hopByIdx[ti]) {
      hopByIdx[ti] = candidateHop;
      parentByIdx[ti] = fi;
      bestWeightByIdx[ti] = weight;
    } else if (
      candidateHop === hopByIdx[ti] &&
      parentByIdx[ti] !== fi &&
      weight > bestWeightByIdx[ti]
    ) {
      parentByIdx[ti] = fi;
      bestWeightByIdx[ti] = weight;
    }
  }

  let maxHop = 0;
  for (let i = 0; i < addresses.length; i++) {
    if (hopByIdx[i] < 0) hopByIdx[i] = 1;
    if (hopByIdx[i] > maxHop) maxHop = hopByIdx[i];
  }

  const childrenByIdx: number[][] = Array.from({ length: addresses.length }, () => []);
  for (let i = 0; i < addresses.length; i++) {
    const p = parentByIdx[i];
    if (p >= 0 && p !== i) {
      childrenByIdx[p].push(i);
    }
  }

  const incomingIdsByIdx: string[][] = Array.from({ length: addresses.length }, () => []);
  const outgoingIdsByIdx: string[][] = Array.from({ length: addresses.length }, () => []);
  const attrInByIdx = new Array<bigint>(addresses.length).fill(0n);
  const attrOutByIdx = new Array<bigint>(addresses.length).fill(0n);
  const evidenceSets: Set<string>[] = Array.from({ length: addresses.length }, () => new Set());
  const findingIndicesByIdx: number[][] = Array.from({ length: addresses.length }, () => []);

  if (result.incident) {
    const incF = walletIndexByLower.get(result.incident.from.toLowerCase());
    const incT = walletIndexByLower.get(result.incident.to.toLowerCase());
    if (incF !== undefined && result.incident.evidence_id) {
      evidenceSets[incF].add(result.incident.evidence_id);
    }
    if (incT !== undefined && result.incident.evidence_id) {
      evidenceSets[incT].add(result.incident.evidence_id);
    }
  }

  const edges: ForensicEdge[] = [];
  const edgeIndexById = new Map<string, number>();

  for (const edge of sortedEdges) {
    const fi = walletIndexByLower.get(edge.from.toLowerCase());
    const ti = walletIndexByLower.get(edge.to.toLowerCase());
    if (fi === undefined || ti === undefined) continue;

    const attr = parseBigIntSafe(edge.attributed_raw);
    outgoingIdsByIdx[fi].push(edge.id);
    incomingIdsByIdx[ti].push(edge.id);
    attrOutByIdx[fi] += attr;
    attrInByIdx[ti] += attr;
    if (edge.evidence_id) {
      evidenceSets[fi].add(edge.evidence_id);
      evidenceSets[ti].add(edge.evidence_id);
    }

    const idx = edges.length;
    edgeIndexById.set(edge.id, idx);
    edges.push({
      index: idx,
      edge,
      fromIndex: fi,
      toIndex: ti,
      hop: Math.max(hopByIdx[ti], edge.hop_number),
      attributedBig: attr,
    });
  }

  result.findings.forEach((f: CaseFinding, fIdx: number) => {
    const mainIdx = walletIndexByLower.get(f.address.toLowerCase());
    if (mainIdx !== undefined) {
      findingIndicesByIdx[mainIdx].push(fIdx);
      f.evidence_ids.forEach((eid) => evidenceSets[mainIdx].add(eid));
    }
    f.related_addresses?.forEach((rel) => {
      const ri = walletIndexByLower.get(rel.toLowerCase());
      if (ri !== undefined && ri !== mainIdx) {
        findingIndicesByIdx[ri].push(fIdx);
        f.evidence_ids.forEach((eid) => evidenceSets[ri].add(eid));
      }
    });
  });

  // Determine community assignment by tracing each node up to its Hop 2 branch anchor
  // (or Hop 1 if Hop <= 1) — genuine ancestry communities grounded in transaction flow
  const communityByIdx = new Array<string>(addresses.length).fill('comm-root');
  for (let i = 0; i < addresses.length; i++) {
    let curr = i;
    let guard = 0;
    while (curr >= 0 && hopByIdx[curr] > 2 && parentByIdx[curr] >= 0 && guard < 20) {
      curr = parentByIdx[curr];
      guard++;
    }
    if (hopByIdx[curr] === 0) {
      communityByIdx[i] = `comm-${addresses[originIndex].toLowerCase()}`;
    } else {
      communityByIdx[i] = `comm-${addresses[curr].toLowerCase()}`;
    }
  }

  // Compute downstream exits and boundaries reachable from each wallet iteratively (bottom-up DAG)
  const downstreamExitsByIdx: Set<string>[] = Array.from({ length: addresses.length }, () => new Set());
  const downstreamBoundariesByIdx: Set<string>[] = Array.from({ length: addresses.length }, () => new Set());

  const orderByHopDesc = Array.from({ length: addresses.length }, (_, i) => i).sort(
    (a, b) => hopByIdx[b] - hopByIdx[a]
  );

  for (const idx of orderByHopDesc) {
    const lower = addresses[idx].toLowerCase();
    if (exitByLower.has(lower)) {
      downstreamExitsByIdx[idx].add(addresses[idx]);
    }
    if (boundaryByLower.has(lower)) {
      downstreamBoundariesByIdx[idx].add(addresses[idx]);
    }
    for (const childIdx of childrenByIdx[idx]) {
      downstreamExitsByIdx[childIdx].forEach((addr) => downstreamExitsByIdx[idx].add(addr));
      downstreamBoundariesByIdx[childIdx].forEach((addr) => downstreamBoundariesByIdx[idx].add(addr));
    }
  }

  const principalBig = parseBigIntSafe(result.principal_raw) || 1n;
  const roleCounts: Record<NodeRole, number> = {
    origin: 0,
    intermediate: 0,
    boundary: 0,
    exit: 0,
  };

  const wallets: ForensicWalletNode[] = addresses.map((address, i) => {
    const lower = address.toLowerCase();
    const exitInfo = exitByLower.get(lower) ?? null;
    const boundaryInfo = boundaryByLower.get(lower) ?? null;

    let role: NodeRole = 'intermediate';
    if (i === originIndex || hopByIdx[i] === 0) {
      role = 'origin';
    } else if (exitInfo) {
      role = 'exit';
    } else if (boundaryInfo) {
      role = 'boundary';
    }
    roleCounts[role] += 1;

    const totalFlow = attrInByIdx[i] > attrOutByIdx[i] ? attrInByIdx[i] : attrOutByIdx[i];
    const flowPct = Number((totalFlow * 1000n) / principalBig) / 1000;
    const degree = incomingIdsByIdx[i].length + outgoingIdsByIdx[i].length;

    // Assign forensic tier & diameter per Section 5:
    // Supporting: 5-8px (r=2.8..4), Standard: 10-16px (r=5..8), Significant: 18-28px (r=9..14), Major: 28-40px (r=14..20)
    let tier: ForensicTier = 'supporting';
    let radius = 3.5;

    if (role === 'origin') {
      tier = 'major';
      radius = 16; // 32px diameter
    } else if (role === 'exit') {
      tier = 'significant';
      radius = Math.min(13.5, 9.5 + Math.min(4, flowPct * 12)); // 19-27px diameter
    } else if (role === 'boundary') {
      tier = 'significant';
      radius = Math.min(12.5, 9 + Math.min(3.5, flowPct * 10)); // 18-25px diameter
    } else if (hopByIdx[i] === 1 || degree >= 5 || findingIndicesByIdx[i].length > 0 || flowPct >= 0.14) {
      tier = hopByIdx[i] === 1 && childrenByIdx[i].length >= 4 ? 'major' : 'significant';
      radius = tier === 'major' ? 14.5 : Math.min(12.5, 9 + Math.sqrt(degree) * 1.1);
    } else if (childrenByIdx[i].length > 0 || degree >= 2 || flowPct >= 0.02) {
      tier = 'standard';
      radius = Math.min(8, 5.2 + Math.sqrt(degree) * 0.85);
    } else {
      tier = 'supporting';
      radius = 3.4;
    }

    const label = exitInfo
      ? exitInfo.name
      : boundaryInfo
      ? `${boundaryInfo.kind === 'MIXER' ? 'Mixer' : 'Bridge'} · ${shortAddr(address)}`
      : shortAddr(address);

    return {
      index: i,
      address,
      lowerAddress: lower,
      role,
      tier,
      hop: hopByIdx[i],
      parentIndex: parentByIdx[i],
      childrenIndices: childrenByIdx[i],
      communityId: communityByIdx[i],
      radius,
      attributedInRaw: attrInByIdx[i],
      attributedOutRaw: attrOutByIdx[i],
      incomingEdgeIds: incomingIdsByIdx[i],
      outgoingEdgeIds: outgoingIdsByIdx[i],
      exitInfo,
      boundaryInfo,
      findingIndices: findingIndicesByIdx[i],
      evidenceIds: Array.from(evidenceSets[i]),
      downstreamExitAddresses: Array.from(downstreamExitsByIdx[i]),
      downstreamBoundaryAddresses: Array.from(downstreamBoundariesByIdx[i]),
      label,
    };
  });

  return {
    result,
    wallets,
    edges,
    walletIndexByLower,
    edgeIndexById,
    originIndex,
    maxHop,
    roleCounts,
  };
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  communityId: string;
  hop: number;
  radius: number;
  targetX: number;
  targetY: number;
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  source: string | SimNode;
  target: string | SimNode;
  distance: number;
  strength: number;
}

/**
 * Builds the deterministic overview scene with progressive disclosure & semantic clustering.
 * - For investigations <= 130 wallets: displays all individual wallets in organic clustered communities.
 * - For large investigations (> 130 wallets): aggregates dense downstream subtrees into cluster nodes
 *   displaying constituent wallet counts, expandable smoothly on click or semantic zoom.
 */
const sceneLayoutCache = new WeakMap<ForensicNetwork, Map<string, VisibleNetworkScene>>();

export function buildVisibleNetworkScene(
  network: ForensicNetwork,
  expandedClusterIds: Set<string>,
  forceShowAll = false
): VisibleNetworkScene {
  const cacheKey = `${forceShowAll ? 'all' : 'cluster'}:${Array.from(expandedClusterIds).sort().join('|')}`;
  let perNetworkCache = sceneLayoutCache.get(network);
  const cachedScene = perNetworkCache?.get(cacheKey);
  if (cachedScene) {
    return cachedScene;
  }
  const { wallets, edges, originIndex, maxHop } = network;
  const isLargeGraph = wallets.length > 130 && !forceShowAll;

  const sceneNodes: SceneNode[] = [];
  const walletToSceneNodeId = new Map<string, string>();
  const clusterGroups = new Map<string, number[]>();

  if (!isLargeGraph) {
    // Individual organic community mode
    for (const w of wallets) {
      const id = `w:${w.lowerAddress}`;
      walletToSceneNodeId.set(w.lowerAddress, id);
      sceneNodes.push({
        id,
        isCluster: false,
        address: w.address,
        walletIndex: w.index,
        clusterId: w.communityId,
        communityId: w.communityId,
        label: w.label,
        role: w.role,
        tier: w.tier,
        hop: w.hop,
        minHop: w.hop,
        maxHop: w.hop,
        walletCount: 1,
        memberAddresses: [w.address],
        exitCount: w.role === 'exit' ? 1 : 0,
        boundaryCount: w.role === 'boundary' ? 1 : 0,
        findingCount: w.findingIndices.length,
        totalFlowRaw: w.attributedInRaw > w.attributedOutRaw ? w.attributedInRaw : w.attributedOutRaw,
        radius: w.radius,
        x: 0,
        y: 0,
        parentSceneId: w.parentIndex >= 0 ? `w:${wallets[w.parentIndex].lowerAddress}` : null,
      });
    }
  } else {
    // Progressive disclosure: keep Origin, Hop 1 hubs, major Hop 2 anchors, and any Finding/Exit/Boundary
    // anchors whose community cluster is expanded, OR aggregate each Hop 2/Hop 3 community into a clear cluster node.
    const primaryWalletIndices = new Set<number>();
    primaryWalletIndices.add(originIndex);

    for (const w of wallets) {
      if (w.hop <= 1) {
        primaryWalletIndices.add(w.index);
      } else if (w.hop === 2 && w.childrenIndices.length >= 2) {
        primaryWalletIndices.add(w.index);
      }
    }

    // Compute subtree sizes so oversized Hop-2 clusters naturally split at Hop-3
    const subtreeSize = new Int32Array(wallets.length);
    const byHopDesc = Array.from({ length: wallets.length }, (_, i) => i).sort(
      (a, b) => wallets[b].hop - wallets[a].hop
    );
    for (const idx of byHopDesc) {
      let s = 1;
      for (const c of wallets[idx].childrenIndices) s += subtreeSize[c];
      subtreeSize[idx] = s;
    }

    // Group non-primary wallets by their nearest primary ancestor (or Hop-3 sub-hub for large subtrees)
    for (const w of wallets) {
      if (primaryWalletIndices.has(w.index)) continue;

      let anchor = w.parentIndex;
      let guard = 0;
      while (anchor >= 0 && !primaryWalletIndices.has(anchor) && guard < 12) {
        anchor = wallets[anchor].parentIndex;
        guard++;
      }
      if (anchor < 0) anchor = originIndex;

      let clusterAnchor = anchor;
      if (wallets[anchor].hop <= 1 && w.hop >= 2) {
        let step = w.index;
        let g = 0;
        while (step >= 0 && wallets[step].hop > 2 && wallets[step].parentIndex >= 0 && g < 12) {
          step = wallets[step].parentIndex;
          g++;
        }
        clusterAnchor = step;
      }

      // If a Hop-2 cluster has > 210 wallets and this node is Hop >= 3, split at Hop-3 sub-hub
      if (wallets[clusterAnchor].hop === 2 && subtreeSize[clusterAnchor] > 210 && w.hop >= 3) {
        let step3 = w.index;
        let g3 = 0;
        while (step3 >= 0 && wallets[step3].hop > 3 && wallets[step3].parentIndex >= 0 && g3 < 12) {
          step3 = wallets[step3].parentIndex;
          g3++;
        }
        if (wallets[step3].hop === 3 && subtreeSize[step3] >= 12) {
          clusterAnchor = step3;
        }
      }

      const cid = `cluster:${wallets[clusterAnchor].lowerAddress}`;
      let arr = clusterGroups.get(cid);
      if (!arr) {
        arr = [];
        clusterGroups.set(cid, arr);
      }
      arr.push(w.index);
    }

    // Add primary individual nodes
    for (const idx of primaryWalletIndices) {
      const w = wallets[idx];
      const id = `w:${w.lowerAddress}`;
      walletToSceneNodeId.set(w.lowerAddress, id);
      sceneNodes.push({
        id,
        isCluster: false,
        address: w.address,
        walletIndex: w.index,
        clusterId: w.communityId,
        communityId: w.communityId,
        label: w.label,
        role: w.role,
        tier: w.tier,
        hop: w.hop,
        minHop: w.hop,
        maxHop: w.hop,
        walletCount: 1,
        memberAddresses: [w.address],
        exitCount: w.role === 'exit' ? 1 : 0,
        boundaryCount: w.role === 'boundary' ? 1 : 0,
        findingCount: w.findingIndices.length,
        totalFlowRaw: w.attributedInRaw > w.attributedOutRaw ? w.attributedInRaw : w.attributedOutRaw,
        radius: w.radius,
        x: 0,
        y: 0,
        parentSceneId:
          w.parentIndex >= 0 && primaryWalletIndices.has(w.parentIndex)
            ? `w:${wallets[w.parentIndex].lowerAddress}`
            : null,
      });
    }

    // Add cluster aggregate nodes OR expanded constituent nodes
    for (const [cid, memberIdxs] of clusterGroups.entries()) {
      const isExpanded = expandedClusterIds.has(cid);
      if (isExpanded || memberIdxs.length <= 2) {
        // Expand constituent wallets cleanly
        for (const mIdx of memberIdxs) {
          const w = wallets[mIdx];
          const id = `w:${w.lowerAddress}`;
          walletToSceneNodeId.set(w.lowerAddress, id);
          sceneNodes.push({
            id,
            isCluster: false,
            address: w.address,
            walletIndex: w.index,
            clusterId: cid,
            communityId: w.communityId,
            label: w.label,
            role: w.role,
            tier: w.tier,
            hop: w.hop,
            minHop: w.hop,
            maxHop: w.hop,
            walletCount: 1,
            memberAddresses: [w.address],
            exitCount: w.role === 'exit' ? 1 : 0,
            boundaryCount: w.role === 'boundary' ? 1 : 0,
            findingCount: w.findingIndices.length,
            totalFlowRaw:
              w.attributedInRaw > w.attributedOutRaw ? w.attributedInRaw : w.attributedOutRaw,
            radius: w.radius,
            x: 0,
            y: 0,
            parentSceneId: null,
          });
        }
      } else {
        // Aggregate into a cluster node (28-40px diameter => radius 14-20px)
        let exitCount = 0;
        let boundaryCount = 0;
        let findingCount = 0;
        let minHop = 999;
        let cMaxHop = 0;
        let totalFlowRaw = 0n;
        const memberAddresses: string[] = [];

        // Representative anchor wallet (parent of cluster members)
        const firstW = wallets[memberIdxs[0]];
        const anchorWallet =
          firstW.parentIndex >= 0 && primaryWalletIndices.has(firstW.parentIndex)
            ? wallets[firstW.parentIndex]
            : firstW;

        for (const mIdx of memberIdxs) {
          const w = wallets[mIdx];
          memberAddresses.push(w.address);
          walletToSceneNodeId.set(w.lowerAddress, cid);
          if (w.role === 'exit') exitCount += 1;
          if (w.role === 'boundary') boundaryCount += 1;
          findingCount += w.findingIndices.length;
          if (w.hop < minHop) minHop = w.hop;
          if (w.hop > cMaxHop) cMaxHop = w.hop;
          if (w.hop === minHop) {
            totalFlowRaw += w.attributedInRaw;
          }
        }

        let dominantRole: NodeRole = 'intermediate';
        if (exitCount > 0 && exitCount >= boundaryCount) dominantRole = 'exit';
        else if (boundaryCount > 0) dominantRole = 'boundary';

        const radius = Math.min(20, Math.max(14, 13.5 + Math.log10(memberIdxs.length + 1) * 2.9));

        const subParts: string[] = [];
        if (exitCount > 0) subParts.push(`${exitCount} exit${exitCount > 1 ? 's' : ''}`);
        if (boundaryCount > 0) subParts.push(`${boundaryCount} boundary`);

        sceneNodes.push({
          id: cid,
          isCluster: true,
          address: null,
          walletIndex: null,
          clusterId: cid,
          communityId: anchorWallet.communityId,
          label: `${memberIdxs.length.toLocaleString()} wallets`,
          sublabel: subParts.length > 0 ? subParts.join(' · ') : `Hops ${minHop}–${cMaxHop}`,
          role: dominantRole,
          tier: 'major',
          hop: minHop,
          minHop,
          maxHop: cMaxHop,
          walletCount: memberIdxs.length,
          memberAddresses,
          exitCount,
          boundaryCount,
          findingCount,
          totalFlowRaw,
          radius,
          x: 0,
          y: 0,
          parentSceneId: `w:${anchorWallet.lowerAddress}`,
        });
      }
    }
  }

  const nodeById = new Map<string, SceneNode>();
  sceneNodes.forEach((n) => nodeById.set(n.id, n));

  // Deduplicate & aggregate visible scene edges
  const sceneEdgeMap = new Map<string, SceneEdge>();
  for (const e of edges) {
    const srcId = walletToSceneNodeId.get(e.edge.from.toLowerCase());
    const dstId = walletToSceneNodeId.get(e.edge.to.toLowerCase());
    if (!srcId || !dstId || srcId === dstId) continue;
    const pairKey = `${srcId}->${dstId}`;
    const existing = sceneEdgeMap.get(pairKey);
    if (existing) {
      existing.weightRaw += e.attributedBig;
      existing.edgeCount += 1;
    } else {
      sceneEdgeMap.set(pairKey, {
        id: pairKey,
        sourceId: srcId,
        targetId: dstId,
        hop: e.hop,
        weightRaw: e.attributedBig,
        edgeCount: 1,
        primaryEdgeId: e.edge.id,
      });
    }
  }
  const sceneEdges = Array.from(sceneEdgeMap.values());

  const isDenseFullScene = sceneNodes.length > 400;
  const hasClusters = clusterGroups.size > 0;
  const hasPartiallyExpanded = hasClusters && expandedClusterIds.size > 0;
  const communities = Array.from(new Set(sceneNodes.map((n) => n.communityId))).sort();
  const communityAnchor = new Map<string, { x: number; y: number }>();
  communities.forEach((cid, idx) => {
    const u1 = seededUnit(hashString(cid));
    const u2 = seededUnit(hashString(cid) ^ 0x517cc1b7);
    // Distribute communities organically across wide landscape bands with intentional negative space
    const bandSpanY = isDenseFullScene ? 1120 : hasPartiallyExpanded ? 820 : hasClusters ? 640 : 480;
    const bandY = communities.length <= 1 ? 0 : ((idx / (communities.length - 1)) - 0.5) * bandSpanY;
    const jitterY = (u1 - 0.5) * (isDenseFullScene ? 110 : 72);
    const bandX = (isDenseFullScene ? -240 : -140) + (idx % 3) * (isDenseFullScene ? 260 : 180) + (u2 - 0.5) * 80;
    communityAnchor.set(cid, { x: bandX, y: bandY + jitterY });
  });

  const simNodes: SimNode[] = sceneNodes.map((n) => {
    const h = hashString(n.id);
    const u1 = seededUnit(h);
    const u2 = seededUnit(h ^ 0x9e3779b1);
    const anchor = communityAnchor.get(n.communityId) || { x: 0, y: 0 };

    // Strong hop-column X stratification keeps hops legible from left to right in both 2D & 3D tilted views
    const hopSpan = Math.max(1, maxHop);
    const hopStart = isDenseFullScene ? -860 : hasPartiallyExpanded ? -640 : hasClusters ? -520 : -400;
    const hopFlowStart = isDenseFullScene ? -640 : hasPartiallyExpanded ? -440 : hasClusters ? -340 : -260;
    const hopFlowWidth = isDenseFullScene ? 1480 : hasPartiallyExpanded ? 1120 : hasClusters ? 880 : 680;
    const hopX = n.hop === 0 ? hopStart : hopFlowStart + (n.hop / hopSpan) * hopFlowWidth;
    const targetX = n.hop === 0 ? hopStart : hopX * 0.88 + anchor.x * 0.12;
    const targetY = n.hop === 0 ? 0 : anchor.y + (u2 - 0.5) * (n.isCluster ? 64 : isDenseFullScene ? 185 : 105);

    return {
      id: n.id,
      communityId: n.communityId,
      hop: n.hop,
      radius: isDenseFullScene && !n.isCluster && n.role === 'intermediate' ? Math.min(n.radius, 4.8) : n.radius,
      targetX,
      targetY,
      x: targetX + (u1 - 0.5) * 44,
      y: targetY + (u2 - 0.5) * 44,
    };
  });

  const simNodeById = new Map<string, SimNode>();
  simNodes.forEach((sn) => simNodeById.set(sn.id, sn));

  const simLinks: SimLink[] = sceneEdges
    .filter((se) => simNodeById.has(se.sourceId) && simNodeById.has(se.targetId))
    .map((se) => {
      const s = simNodeById.get(se.sourceId)!;
      const t = simNodeById.get(se.targetId)!;
      const clusterBonus = s.id.startsWith('cluster:') || t.id.startsWith('cluster:') ? 44 : 0;
      const baseDist = isDenseFullScene ? 92 : hasClusters ? 76 : 64;
      const dist = baseDist + s.radius + t.radius + clusterBonus + (t.hop === 1 ? 42 : 0);
      return {
        source: se.sourceId,
        target: se.targetId,
        distance: dist,
        strength: s.communityId === t.communityId ? 0.44 : 0.18,
      };
    });

  const chargeStrength = hasClusters ? -490 : isDenseFullScene ? -170 : sceneNodes.length > 80 ? -230 : -260;
  const sim = forceSimulation<SimNode>(simNodes)
    .force(
      'link',
      forceLink<SimNode, SimLink>(simLinks)
        .id((d) => d.id)
        .distance((d) => d.distance)
        .strength((d) => d.strength)
    )
    .force(
      'charge',
      forceManyBody<SimNode>()
        .strength(chargeStrength)
        .distanceMax(isDenseFullScene ? 540 : 480)
        .theta(isDenseFullScene ? 0.98 : 0.9)
    )
    .force(
      'collide',
      forceCollide<SimNode>((d) =>
        d.radius + (isDenseFullScene ? 7.5 : d.radius >= 14 ? 26 : 13)
      ).iterations(sceneNodes.length > 250 ? 1 : 3)
    )
    .force(
      'x',
      forceX<SimNode>((d) => d.targetX).strength((d) =>
        d.hop === 0 ? 0.72 : hasClusters ? 0.42 : isDenseFullScene ? 0.34 : 0.24
      )
    )
    .force(
      'y',
      forceY<SimNode>((d) => d.targetY).strength((d) =>
        d.hop === 0 ? 0.72 : isDenseFullScene ? 0.24 : 0.18
      )
    )
    .stop();

  const ticks = sceneNodes.length > 250 ? 35 : sceneNodes.length > 100 ? 140 : 180;
  for (let i = 0; i < ticks; i++) {
    sim.tick();
  }

  // Center and gently normalize scene bounds so composition balances cleanly inside landscape viewport
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const sn of simNodes) {
    const x = sn.x ?? 0;
    const y = sn.y ?? 0;
    if (x - sn.radius < minX) minX = x - sn.radius;
    if (x + sn.radius > maxX) maxX = x + sn.radius;
    if (y - sn.radius < minY) minY = y - sn.radius;
    if (y + sn.radius > maxY) maxY = y + sn.radius;
  }

  const spanX = Math.max(120, maxX - minX);
  const spanY = Math.max(120, maxY - minY);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const targetMaxW = isDenseFullScene ? 2160 : hasPartiallyExpanded ? 1560 : hasClusters ? 1240 : 940;
  const targetMaxH = isDenseFullScene ? 1380 : hasPartiallyExpanded ? 940 : hasClusters ? 720 : 540;
  const scaleFit = Math.min(targetMaxW / spanX, targetMaxH / spanY, 1.15);

  simNodes.forEach((sn, idx) => {
    sceneNodes[idx].x = ((sn.x ?? 0) - cx) * scaleFit;
    sceneNodes[idx].y = ((sn.y ?? 0) - cy) * scaleFit;
    if (isDenseFullScene) {
      sceneNodes[idx].radius = sn.radius;
    }
  });

  const resultScene: VisibleNetworkScene = {
    nodes: sceneNodes,
    edges: sceneEdges,
    nodeById,
    walletToSceneNodeId,
    totalClusters: clusterGroups.size,
    expandedClusters: Array.from(clusterGroups.keys()).filter((cid) =>
      expandedClusterIds.has(cid)
    ).length,
    maxHop,
  };
  if (!perNetworkCache) {
    perNetworkCache = new Map();
    sceneLayoutCache.set(network, perNetworkCache);
  }
  if (perNetworkCache.size >= 12) {
    const firstKey = perNetworkCache.keys().next().value;
    if (firstKey !== undefined) perNetworkCache.delete(firstKey);
  }
  perNetworkCache.set(cacheKey, resultScene);
  return resultScene;
}

/**
 * Computes smooth spatial displacement offsets around a selected wallet in contextual mode
 * so neighboring nodes step aside cleanly to create room for contextual branches.
 */
export function computeClusterBreathingOffsets(
  scene: VisibleNetworkScene,
  selectedNodeId: string | null
): Map<string, { dx: number; dy: number }> {
  const offsets = new Map<string, { dx: number; dy: number }>();
  if (!selectedNodeId) return offsets;
  const sel = scene.nodeById.get(selectedNodeId);
  if (!sel) return offsets;

  const clearanceRadius = 210;
  for (const node of scene.nodes) {
    if (node.id === selectedNodeId) {
      offsets.set(node.id, { dx: 0, dy: 0 });
      continue;
    }

    const vx = node.x - sel.x;
    const vy = node.y - sel.y;
    const dist = Math.hypot(vx, vy);

    // Push nodes sitting inside the right-hand branch corridor or within close radial range
    const inRightCorridor = vx > -20 && vx < 270 && Math.abs(vy) < 165;
    if (dist < clearanceRadius || inRightCorridor) {
      const safeDist = Math.max(24, dist);
      const ux = vx / safeDist;
      const uy = vy / safeDist;
      const radialPush = dist < clearanceRadius ? (1 - dist / clearanceRadius) * 85 : 0;
      const corridorPushX = inRightCorridor ? 75 * (1 - Math.abs(vy) / 165) : 0;
      offsets.set(node.id, {
        dx: ux * radialPush + corridorPushX,
        dy: uy * radialPush + (inRightCorridor ? (vy >= 0 ? 22 : -22) : 0),
      });
    }
  }
  return offsets;
}

/**
 * Builds contextual branch categories directly supported by real forensic data for a wallet.
 * Zero-count categories are omitted completely.
 */
export function buildContextualBranches(
  network: ForensicNetwork,
  address: string
): ContextualBranchItem[] {
  const idx = network.walletIndexByLower.get(address.toLowerCase());
  if (idx === undefined) return [];
  const w = network.wallets[idx];

  const upstreamSet = new Set<string>();
  for (const eid of w.incomingEdgeIds) {
    const eIdx = network.edgeIndexById.get(eid);
    if (eIdx !== undefined) {
      upstreamSet.add(network.edges[eIdx].edge.from.toLowerCase());
    }
  }

  const downstreamSet = new Set<string>();
  for (const eid of w.outgoingEdgeIds) {
    const eIdx = network.edgeIndexById.get(eid);
    if (eIdx !== undefined) {
      downstreamSet.add(network.edges[eIdx].edge.to.toLowerCase());
    }
  }

  const candidates: ContextualBranchItem[] = [
    {
      category: 'incoming',
      label: 'Incoming transfers',
      count: w.incomingEdgeIds.length,
      accentColor: '#8C66E3',
    },
    {
      category: 'outgoing',
      label: 'Outgoing transfers',
      count: w.outgoingEdgeIds.length,
      accentColor: '#E3BE66',
    },
    {
      category: 'upstream',
      label: 'Upstream wallets',
      count: upstreamSet.size,
      accentColor: '#F6F2FF',
    },
    {
      category: 'downstream',
      label: 'Downstream wallets',
      count: downstreamSet.size,
      accentColor: '#B59BF0',
    },
    {
      category: 'exits',
      label: 'Exchange exits',
      count: w.downstreamExitAddresses.length,
      accentColor: '#E3BE66',
    },
    {
      category: 'boundaries',
      label: 'Bridge boundaries',
      count: w.downstreamBoundaryAddresses.length,
      accentColor: '#C8B4F5',
    },
    {
      category: 'findings',
      label: 'Linked findings',
      count: w.findingIndices.length,
      accentColor: '#E3BE66',
    },
    {
      category: 'evidence',
      label: 'Related evidence',
      count: w.evidenceIds.length,
      accentColor: '#B5A7D9',
    },
  ];

  return candidates.filter((c) => c.count > 0);
}

interface RawWingItem {
  id: string;
  kind: ButterflyEndpoint['kind'];
  address?: string;
  edgeId?: string;
  findingIndex?: number;
  label: string;
  sublabel: string;
  role: NodeRole;
  amountRaw: bigint;
}

function layoutWingArc(
  items: RawWingItem[],
  wing: 'left' | 'right',
  expanded: boolean,
  centerRadius: number,
  groupLabel: string
): { endpoints: ButterflyEndpoint[]; totalCount: number } {
  const MAX_COLLAPSED = 8;
  const totalCount = items.length;
  let visibleItems = items;

  if (!expanded && items.length > MAX_COLLAPSED) {
    const shown = items.slice(0, MAX_COLLAPSED - 1);
    const hidden = items.slice(MAX_COLLAPSED - 1);
    const hiddenSum = hidden.reduce((acc, it) => acc + it.amountRaw, 0n);
    visibleItems = [
      ...shown,
      {
        id: `group:${wing}`,
        kind: 'group',
        label: `+ ${hidden.length} more ${groupLabel}`,
        sublabel: 'Click to expand all',
        role: hidden[0]?.role ?? 'intermediate',
        amountRaw: hiddenSum,
      },
    ];
  }

  const count = visibleItems.length;
  if (count === 0) return { endpoints: [], totalCount: 0 };

  const dir = wing === 'left' ? -1 : 1;
  const baseSpanX = count > 10 ? 275 : 245;
  const verticalSpacing = count > 12 ? 36 : count > 7 ? 44 : 54;
  const totalHeight = Math.max(0, (count - 1) * verticalSpacing);

  const endpoints: ButterflyEndpoint[] = visibleItems.map((it, i) => {
    const t = count === 1 ? 0 : (i / (count - 1)) * 2 - 1; // -1 .. +1
    const y = t * (totalHeight * 0.5);
    // Outward-bulging arc profile (parabolic / cosine bulge)
    const bulge = Math.cos(t * Math.PI * 0.44) * 52;
    const x = dir * (baseSpanX + bulge);

    const anchorX = dir * (centerRadius + 4);
    const anchorY = 0;

    // Smooth horizontal tangent cubic Bézier from central anchor to endpoint
    const span = Math.abs(x - anchorX);
    const c1x = anchorX + dir * (span * 0.48);
    const c1y = anchorY;
    const c2x = x - dir * (span * 0.46);
    const c2y = y;

    const radius =
      it.kind === 'group'
        ? 11
        : it.role === 'exit' || it.role === 'boundary'
        ? 10
        : it.role === 'origin'
        ? 11
        : 7.5;

    return {
      id: it.id,
      wing,
      kind: it.kind,
      address: it.address,
      edgeId: it.edgeId,
      findingIndex: it.findingIndex,
      label: it.label,
      sublabel: it.sublabel,
      role: it.role,
      amountRaw: it.amountRaw,
      radius,
      x,
      y,
      c1x,
      c1y,
      c2x,
      c2y,
      anchorX,
      anchorY,
      hiddenCount: it.kind === 'group' ? totalCount - (MAX_COLLAPSED - 1) : undefined,
    };
  });

  return { endpoints, totalCount };
}

/**
 * Builds the centered bilateral butterfly visualization for Second Interaction.
 * Incoming/upstream relationships sit on the left arc; outgoing or selected category items sit on the right arc.
 */
export function buildBilateralButterfly(
  network: ForensicNetwork,
  centerAddress: string,
  activeCategory: ContextualBranchCategory,
  expandedWings: { left: boolean; right: boolean },
  formatAmountFn: (raw: bigint) => string
): BilateralButterflyLayout | null {
  const idx = network.walletIndexByLower.get(centerAddress.toLowerCase());
  if (idx === undefined) return null;
  const center = network.wallets[idx];
  const centerRadius = 22; // ~44px diameter focused entity

  // Build Left Wing (Incoming transfers or Upstream wallets)
  const leftItems: RawWingItem[] = [];
  if (activeCategory === 'upstream') {
    const bySource = new Map<string, bigint>();
    for (const eid of center.incomingEdgeIds) {
      const eIdx = network.edgeIndexById.get(eid);
      if (eIdx === undefined) continue;
      const edge = network.edges[eIdx];
      bySource.set(edge.edge.from, (bySource.get(edge.edge.from) || 0n) + edge.attributedBig);
    }
    Array.from(bySource.entries())
      .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
      .forEach(([addr, sum]) => {
        const wi = network.walletIndexByLower.get(addr.toLowerCase());
        const w = wi !== undefined ? network.wallets[wi] : null;
        leftItems.push({
          id: `up:${addr.toLowerCase()}`,
          kind: 'wallet',
          address: addr,
          label: w?.label || shortAddr(addr),
          sublabel: formatAmountFn(sum),
          role: w?.role || 'intermediate',
          amountRaw: sum,
        });
      });
  } else {
    // Incoming transfers sorted by attributed_raw desc
    center.incomingEdgeIds
      .map((eid) => network.edges[network.edgeIndexById.get(eid) ?? -1])
      .filter(Boolean)
      .sort((a, b) => (b.attributedBig > a.attributedBig ? 1 : b.attributedBig < a.attributedBig ? -1 : 0))
      .forEach((fe) => {
        const fi = network.walletIndexByLower.get(fe.edge.from.toLowerCase());
        const fromW = fi !== undefined ? network.wallets[fi] : null;
        leftItems.push({
          id: `in:${fe.edge.id}`,
          kind: 'edge',
          address: fe.edge.from,
          edgeId: fe.edge.id,
          label: fromW?.label || shortAddr(fe.edge.from),
          sublabel: formatAmountFn(fe.attributedBig),
          role: fromW?.role || 'intermediate',
          amountRaw: fe.attributedBig,
        });
      });
  }

  // Build Right Wing depending on activeCategory
  const rightItems: RawWingItem[] = [];
  if (activeCategory === 'downstream') {
    const byTarget = new Map<string, bigint>();
    for (const eid of center.outgoingEdgeIds) {
      const eIdx = network.edgeIndexById.get(eid);
      if (eIdx === undefined) continue;
      const edge = network.edges[eIdx];
      byTarget.set(edge.edge.to, (byTarget.get(edge.edge.to) || 0n) + edge.attributedBig);
    }
    Array.from(byTarget.entries())
      .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0))
      .forEach(([addr, sum]) => {
        const wi = network.walletIndexByLower.get(addr.toLowerCase());
        const w = wi !== undefined ? network.wallets[wi] : null;
        rightItems.push({
          id: `down:${addr.toLowerCase()}`,
          kind: 'wallet',
          address: addr,
          label: w?.label || shortAddr(addr),
          sublabel: formatAmountFn(sum),
          role: w?.role || 'intermediate',
          amountRaw: sum,
        });
      });
  } else if (activeCategory === 'exits') {
    center.downstreamExitAddresses.forEach((addr) => {
      const wi = network.walletIndexByLower.get(addr.toLowerCase());
      const w = wi !== undefined ? network.wallets[wi] : null;
      const amt = w?.attributedInRaw ?? 0n;
      rightItems.push({
        id: `exit:${addr.toLowerCase()}`,
        kind: 'exit',
        address: addr,
        label: w?.exitInfo?.name || shortAddr(addr),
        sublabel: `${shortAddr(addr)} · ${formatAmountFn(amt)}`,
        role: 'exit',
        amountRaw: amt,
      });
    });
    rightItems.sort((a, b) => (b.amountRaw > a.amountRaw ? 1 : b.amountRaw < a.amountRaw ? -1 : 0));
  } else if (activeCategory === 'boundaries') {
    center.downstreamBoundaryAddresses.forEach((addr) => {
      const wi = network.walletIndexByLower.get(addr.toLowerCase());
      const w = wi !== undefined ? network.wallets[wi] : null;
      const amt = w?.attributedInRaw ?? 0n;
      rightItems.push({
        id: `bnd:${addr.toLowerCase()}`,
        kind: 'boundary',
        address: addr,
        label: w?.boundaryInfo ? `${w.boundaryInfo.kind} · ${shortAddr(addr)}` : shortAddr(addr),
        sublabel: formatAmountFn(amt),
        role: 'boundary',
        amountRaw: amt,
      });
    });
    rightItems.sort((a, b) => (b.amountRaw > a.amountRaw ? 1 : b.amountRaw < a.amountRaw ? -1 : 0));
  } else if (activeCategory === 'findings') {
    center.findingIndices.forEach((fIdx) => {
      const f = network.result.findings[fIdx];
      if (!f) return;
      rightItems.push({
        id: `find:${fIdx}`,
        kind: 'finding',
        address: f.address,
        findingIndex: fIdx,
        label: f.rule,
        sublabel: f.classification,
        role: center.role,
        amountRaw: 1n,
      });
    });
  } else if (activeCategory === 'evidence') {
    center.evidenceIds.forEach((eid) => {
      const matchingEdge = network.edges.find((e) => e.edge.evidence_id === eid);
      rightItems.push({
        id: `ev:${eid}`,
        kind: 'evidence',
        address: center.address,
        edgeId: matchingEdge?.edge.id,
        label: eid,
        sublabel: matchingEdge ? `Hop ${matchingEdge.hop} transfer` : 'Case evidence',
        role: center.role,
        amountRaw: matchingEdge?.attributedBig ?? 1n,
      });
    });
  } else {
    // Outgoing transfers (also shown on right wing when 'outgoing' or 'incoming'/'upstream' focused)
    center.outgoingEdgeIds
      .map((eid) => network.edges[network.edgeIndexById.get(eid) ?? -1])
      .filter(Boolean)
      .sort((a, b) => (b.attributedBig > a.attributedBig ? 1 : b.attributedBig < a.attributedBig ? -1 : 0))
      .forEach((fe) => {
        const ti = network.walletIndexByLower.get(fe.edge.to.toLowerCase());
        const toW = ti !== undefined ? network.wallets[ti] : null;
        rightItems.push({
          id: `out:${fe.edge.id}`,
          kind: 'edge',
          address: fe.edge.to,
          edgeId: fe.edge.id,
          label: toW?.label || shortAddr(fe.edge.to),
          sublabel: formatAmountFn(fe.attributedBig),
          role: toW?.role || 'intermediate',
          amountRaw: fe.attributedBig,
        });
      });
  }

  const left = layoutWingArc(
    leftItems,
    'left',
    expandedWings.left,
    centerRadius,
    activeCategory === 'upstream' ? 'wallets' : 'transfers'
  );
  const right = layoutWingArc(
    rightItems,
    'right',
    expandedWings.right,
    centerRadius,
    activeCategory === 'exits'
      ? 'exits'
      : activeCategory === 'boundaries'
      ? 'boundaries'
      : activeCategory === 'findings'
      ? 'findings'
      : activeCategory === 'evidence'
      ? 'records'
      : activeCategory === 'downstream'
      ? 'wallets'
      : 'transfers'
  );

  return {
    centerAddress: center.address,
    centerLabel: center.label,
    centerRole: center.role,
    centerRadius,
    activeCategory,
    leftEndpoints: left.endpoints,
    rightEndpoints: right.endpoints,
    totalLeftCount: left.totalCount,
    totalRightCount: right.totalCount,
  };
}

/**
 * Computes real chronological inflow/outflow activity buckets for a wallet strictly from observed edges.
 * Returns [] if fewer than 2 transfers exist (never invents decorative charts).
 */
export function buildWalletActivitySeries(
  network: ForensicNetwork,
  address: string,
  maxBuckets = 8
): ActivityBucket[] {
  const idx = network.walletIndexByLower.get(address.toLowerCase());
  if (idx === undefined) return [];
  const w = network.wallets[idx];

  const allEvents: Array<{ ts: number; inflow: number; outflow: number }> = [];
  const scale = 10 ** Math.min(18, Math.max(0, network.result.decimals));

  for (const eid of w.incomingEdgeIds) {
    const fe = network.edges[network.edgeIndexById.get(eid) ?? -1];
    if (!fe || !fe.edge.timestamp) continue;
    allEvents.push({
      ts: fe.edge.timestamp,
      inflow: Number(fe.attributedBig) / scale,
      outflow: 0,
    });
  }

  for (const eid of w.outgoingEdgeIds) {
    const fe = network.edges[network.edgeIndexById.get(eid) ?? -1];
    if (!fe || !fe.edge.timestamp) continue;
    allEvents.push({
      ts: fe.edge.timestamp,
      inflow: 0,
      outflow: Number(fe.attributedBig) / scale,
    });
  }

  if (allEvents.length < 2) return [];
  allEvents.sort((a, b) => a.ts - b.ts);

  const minTs = allEvents[0].ts;
  const maxTs = allEvents[allEvents.length - 1].ts;
  if (minTs === maxTs) return [];

  const bucketCount = Math.min(maxBuckets, Math.max(2, allEvents.length));
  const span = Math.max(1, maxTs - minTs + 1);
  const step = span / bucketCount;

  const buckets: ActivityBucket[] = Array.from({ length: bucketCount }, (_, i) => {
    const start = Math.floor(minTs + i * step);
    const end = Math.floor(minTs + (i + 1) * step);
    const d = new Date((start > 1e12 ? start : start * 1000));
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return {
      label: `${hh}:${mm}`,
      timestampStart: start,
      timestampEnd: end,
      inflowNum: 0,
      outflowNum: 0,
      txCount: 0,
    };
  });

  for (const ev of allEvents) {
    const bIdx = Math.min(bucketCount - 1, Math.floor((ev.ts - minTs) / step));
    buckets[bIdx].inflowNum += ev.inflow;
    buckets[bIdx].outflowNum += ev.outflow;
    buckets[bIdx].txCount += 1;
  }

  return buckets;
}

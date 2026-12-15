export type NodeType = 'FRAUD_ORIGIN' | 'EXCHANGE_EXIT' | 'MIXER' | 'PEEL_CHAIN' | 'INTERMEDIATE';

export interface TraceEvent {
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

export interface TraceFinding {
  classification: string;
  rule: string;
  explanation: string;
  evidence_ids: string[];
}

export interface TraceExit {
  id: string;
  name: string;
  address: string;
  kind: string;
  source: string;
  verified_at: string;
  customer_identity?: string;
}

export interface TraceBoundary {
  address: string;
  kind: string;
  source: string;
  status: string;
}

export interface TraceResult {
  nodes: string[];
  edges: TraceEvent[];
  findings: TraceFinding[];
  exits: TraceExit[];
  boundaries: TraceBoundary[];
  limitations: string[];
  attribution_explanation: string;
  stopped_branches?: any[];
  label_snapshot?: any[];
  principal_raw?: string;
  decimals?: number;
  asset?: string;
  incident?: {from?: string; to?: string; asset?: string; decimals?: number};
  execution_request?: {end_timestamp?: number};
}

export interface GraphNodeData {
  id: string;
  address: string;
  type: NodeType;
  hop_number: number;
  attributed_raw: string;
  amount: string;
  decimals: number;
  asset: string;
  evidence_ids: string[];
  findings: TraceFinding[];
  exit?: TraceExit;
  boundary?: TraceBoundary;
  inboundCount: number;
  outboundCount: number;
}

export interface GraphEdgeData extends TraceEvent {
  findings: TraceFinding[];
}

export interface MappedTraceGraph {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
  minHop: number;
  maxHop: number;
}

export function formatUnits(raw: string | undefined, decimals = 18): string {
  if (!raw) return '0';
  const clean = raw.replace(/^0+/, '') || '0';
  if (decimals <= 0) return clean;
  const padded = clean.padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const frac = padded.slice(-decimals).replace(/0+$/, '');
  return frac ? `${whole}.${frac.slice(0, 6)}` : whole;
}

export function mapTraceToGraph(result?: TraceResult | null): MappedTraceGraph {
  if (!result || (!result.nodes?.length && !result.edges?.length)) {
    return {nodes: [], edges: [], minHop: 0, maxHop: 0};
  }

  const edges = result.edges || [];
  const findings = result.findings || [];
  const decimals = result.decimals ?? edges[0]?.decimals ?? 18;
  const asset = result.asset ?? edges[0]?.asset ?? 'native';

  const originAddr = (result.incident?.from || edges[0]?.from || result.nodes[0] || '').toLowerCase();
  const exitByAddr = new Map<string, TraceExit>();
  for (const ex of result.exits || []) {
    if (ex?.address) exitByAddr.set(ex.address.toLowerCase(), ex);
  }
  const boundaryByAddr = new Map<string, TraceBoundary>();
  for (const b of result.boundaries || []) {
    if (b?.address) boundaryByAddr.set(b.address.toLowerCase(), b);
  }

  const hopByAddr = new Map<string, number>();
  const attrByAddr = new Map<string, bigint>();
  const inboundCount = new Map<string, number>();
  const outboundCount = new Map<string, number>();
  const evidenceByAddr = new Map<string, Set<string>>();

  if (originAddr) {
    hopByAddr.set(originAddr, 0);
  }

  for (const e of edges) {
    const fromL = e.from.toLowerCase();
    const toL = e.to.toLowerCase();

    if (!hopByAddr.has(fromL)) hopByAddr.set(fromL, e.hop_number);
    const nextHop = e.hop_number + 1;
    const prevToHop = hopByAddr.get(toL);
    if (prevToHop === undefined || nextHop < prevToHop) {
      hopByAddr.set(toL, nextHop);
    }

    inboundCount.set(toL, (inboundCount.get(toL) || 0) + 1);
    outboundCount.set(fromL, (outboundCount.get(fromL) || 0) + 1);

    const attr = BigInt(e.attributed_raw || '0');
    attrByAddr.set(toL, (attrByAddr.get(toL) || 0n) + attr);
    if (fromL === originAddr && !attrByAddr.has(originAddr)) {
      attrByAddr.set(originAddr, BigInt(result.principal_raw || e.attributed_raw || '0'));
    }

    if (!evidenceByAddr.has(fromL)) evidenceByAddr.set(fromL, new Set());
    if (!evidenceByAddr.has(toL)) evidenceByAddr.set(toL, new Set());
    if (e.evidence_id) {
      evidenceByAddr.get(fromL)!.add(e.evidence_id);
      evidenceByAddr.get(toL)!.add(e.evidence_id);
    }
  }

  const allAddrs = new Set<string>();
  for (const n of result.nodes || []) allAddrs.add(n);
  for (const e of edges) {
    allAddrs.add(e.from);
    allAddrs.add(e.to);
  }

  const mappedEdges: GraphEdgeData[] = edges.map(e => ({
    ...e,
    findings: findings.filter(f => f.evidence_ids?.includes(e.evidence_id)),
  }));

  const mappedNodes: GraphNodeData[] = Array.from(allAddrs).map(addr => {
    const lower = addr.toLowerCase();
    const hop = hopByAddr.get(lower) ?? 0;
    const exit = exitByAddr.get(lower);
    const boundary = boundaryByAddr.get(lower);
    const evSet = evidenceByAddr.get(lower) || new Set<string>();
    const evIds = Array.from(evSet);
    const nodeFindings = findings.filter(f => f.evidence_ids?.some(id => evSet.has(id)));
    const hasPeel = nodeFindings.some(f => f.rule.toLowerCase().includes('peel'));

    let type: NodeType = 'INTERMEDIATE';
    if (lower === originAddr) type = 'FRAUD_ORIGIN';
    else if (exit) type = 'EXCHANGE_EXIT';
    else if (boundary) type = 'MIXER';
    else if (hop === 1 || hasPeel) type = 'PEEL_CHAIN';

    const attrRaw = (attrByAddr.get(lower) || 0n).toString();
    return {
      id: addr,
      address: addr,
      type,
      hop_number: hop,
      attributed_raw: attrRaw,
      amount: formatUnits(attrRaw, decimals),
      decimals,
      asset,
      evidence_ids: evIds,
      findings: nodeFindings,
      exit,
      boundary,
      inboundCount: inboundCount.get(lower) || 0,
      outboundCount: outboundCount.get(lower) || 0,
    };
  });

  const hopNumbers = edges.map(e => e.hop_number);
  const minHop = hopNumbers.length ? Math.min(...hopNumbers) : 0;
  const maxHop = hopNumbers.length ? Math.max(...hopNumbers) : 0;

  return {nodes: mappedNodes, edges: mappedEdges, minHop, maxHop};
}

import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import {
  buildWalletActivitySeries,
  type ForensicNetwork,
} from '../engine/networkModel';
import type {
  CaseResult,
  NodeRole,
  WorkspaceLayoutMode,
} from '../types/forensics';
import {
  formatRawAmount,
  formatUtcTimestamp,
  truncateHex,
} from '../utils/formatters';

interface AnalyticsPanelProps {
  layoutMode: WorkspaceLayoutMode;
  network: ForensicNetwork | null;
  result: CaseResult | null;
  selectedAddress: string | null;
  selectedEdgeId: string | null;
  onSelectAddress: (address: string) => void;
  onSelectEdge: (edgeId: string | null) => void;
  onToggleExpand: () => void;
  onClose: () => void;
  onExportEvidenceJson: () => void;
}

const ROLE_TITLES: Record<NodeRole, string> = {
  origin: 'Origin wallet',
  intermediate: 'Intermediate wallet',
  boundary: 'Bridge / mixer boundary',
  exit: 'Exchange exit',
};

/**
 * Generates a smooth Catmull-Rom cubic Bézier path through points for the editorial spline chart.
 */
function buildSmoothSplinePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export function AnalyticsPanel({
  layoutMode,
  network,
  result,
  selectedAddress,
  selectedEdgeId,
  onSelectAddress,
  onSelectEdge,
  onToggleExpand,
  onClose,
  onExportEvidenceJson,
}: AnalyticsPanelProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [txFilter, setTxFilter] = useState<'all' | 'in' | 'out'>('all');

  const isOpen = layoutMode !== 'global' && Boolean(network && result && selectedAddress);

  const wallet = useMemo(() => {
    if (!network || !selectedAddress) return null;
    const idx = network.walletIndexByLower.get(selectedAddress.toLowerCase());
    return idx !== undefined ? network.wallets[idx] : null;
  }, [network, selectedAddress]);

  const activeEdge = useMemo(() => {
    if (!network || !selectedEdgeId) return null;
    const idx = network.edgeIndexById.get(selectedEdgeId);
    return idx !== undefined ? network.edges[idx].edge : null;
  }, [network, selectedEdgeId]);

  const activityBuckets = useMemo(() => {
    if (!network || !wallet) return [];
    return buildWalletActivitySeries(network, wallet.address, layoutMode === 'expanded' ? 12 : 8);
  }, [network, wallet, layoutMode]);

  const transfers = useMemo(() => {
    if (!network || !wallet) return [];
    const list: Array<{
      id: string;
      dir: 'in' | 'out';
      counterparty: string;
      txHash: string;
      attributedRaw: string;
      rawAmount: string;
      decimals: number;
      timestamp: number;
      hop: number;
    }> = [];

    for (const eid of wallet.incomingEdgeIds) {
      const fe = network.edges[network.edgeIndexById.get(eid) ?? -1];
      if (!fe) continue;
      list.push({
        id: fe.edge.id,
        dir: 'in',
        counterparty: fe.edge.from,
        txHash: fe.edge.tx_hash,
        attributedRaw: fe.edge.attributed_raw,
        rawAmount: fe.edge.raw_amount,
        decimals: fe.edge.decimals,
        timestamp: fe.edge.timestamp,
        hop: fe.edge.hop_number,
      });
    }

    for (const eid of wallet.outgoingEdgeIds) {
      const fe = network.edges[network.edgeIndexById.get(eid) ?? -1];
      if (!fe) continue;
      list.push({
        id: fe.edge.id,
        dir: 'out',
        counterparty: fe.edge.to,
        txHash: fe.edge.tx_hash,
        attributedRaw: fe.edge.attributed_raw,
        rawAmount: fe.edge.raw_amount,
        decimals: fe.edge.decimals,
        timestamp: fe.edge.timestamp,
        hop: fe.edge.hop_number,
      });
    }

    list.sort((a, b) => b.timestamp - a.timestamp);
    return list;
  }, [network, wallet]);

  const filteredTransfers = useMemo(() => {
    if (txFilter === 'all') return transfers;
    return transfers.filter((t) => t.dir === txFilter);
  }, [transfers, txFilter]);

  const copyText = (key: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1400);
  };

  // Continuous width transition across Global (0%), Focused (38%), Expanded (60%)
  const widthClass =
    layoutMode === 'expanded'
      ? 'w-full lg:w-[60%]'
      : layoutMode === 'focused'
      ? 'w-full lg:w-[38%]'
      : 'w-0 hidden';

  const splineData = useMemo(() => {
    if (activityBuckets.length < 2) return null;
    const chartW = 420;
    const topY = 26;
    const baseY = 98;
    const plotH = baseY - topY;
    let maxVal = 0;
    let peakInIdx = 0;
    let peakOutIdx = 0;

    activityBuckets.forEach((b, i) => {
      if (b.inflowNum > maxVal) maxVal = b.inflowNum;
      if (b.outflowNum > maxVal) maxVal = b.outflowNum;
      if (b.inflowNum > activityBuckets[peakInIdx].inflowNum) peakInIdx = i;
      if (b.outflowNum > activityBuckets[peakOutIdx].outflowNum) peakOutIdx = i;
    });
    const safeMax = maxVal || 1;
    const stepX = (chartW - 36) / Math.max(1, activityBuckets.length - 1);

    const inPts = activityBuckets.map((b, i) => ({
      x: 18 + i * stepX,
      y: baseY - (b.inflowNum / safeMax) * plotH,
    }));
    const outPts = activityBuckets.map((b, i) => ({
      x: 18 + i * stepX,
      y: baseY - (b.outflowNum / safeMax) * plotH,
    }));

    return {
      chartW,
      baseY,
      inPts,
      outPts,
      inPath: buildSmoothSplinePath(inPts),
      outPath: buildSmoothSplinePath(outPts),
      peakInIdx,
      peakOutIdx,
      peakInVal: activityBuckets[peakInIdx].inflowNum,
      peakOutVal: activityBuckets[peakOutIdx].outflowNum,
    };
  }, [activityBuckets]);

  const inflowNum = wallet ? Number(wallet.attributedInRaw) : 0;
  const outflowNum = wallet ? Number(wallet.attributedOutRaw) : 0;
  const totalFlowNum = inflowNum + outflowNum;
  const inflowPct = totalFlowNum > 0 ? Math.round((inflowNum / totalFlowNum) * 100) : 0;

  return (
    <aside
      aria-label="Entity and transaction analysis"
      aria-hidden={!isOpen}
      style={{
        transitionProperty: 'width, opacity',
        transitionDuration: '650ms',
        transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }}
      className={`${widthClass} shrink-0 h-full bg-[var(--surface-card)] border border-[var(--border-subtle)] rounded-[18px] flex flex-col min-h-0 overflow-hidden ${
        isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none border-0'
      }`}
    >
      {isOpen && wallet && result && (
        <>
          {/* Panel Header */}
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0 bg-[var(--background)]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-3 h-3 rounded-full shrink-0 ${
                  wallet.role === 'origin' || wallet.role === 'boundary'
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--primary)]'
                }`}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h2 className="font-display text-[16px] font-bold text-[var(--text)] truncate">
                  {wallet.exitInfo ? wallet.exitInfo.name : ROLE_TITLES[wallet.role]}
                </h2>
                <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)] font-numeric">
                  <span>{truncateHex(wallet.address, 8, 6)}</span>
                  <button
                    type="button"
                    onClick={() => copyText('addr', wallet.address)}
                    aria-label="Copy wallet address"
                    className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                  >
                    {copiedKey === 'addr' ? <Check size={12.5} /> : <Copy size={12.5} />}
                  </button>
                  <span aria-hidden="true">·</span>
                  <span>Hop {wallet.hop}</span>
                  <span aria-hidden="true">·</span>
                  <span>{result.chain}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onToggleExpand}
                aria-label={
                  layoutMode === 'expanded'
                    ? 'Restore focused split'
                    : 'Expand analysis workspace'
                }
                className="h-8 px-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] border border-[var(--border-subtle)] text-[11.5px] font-semibold text-[var(--text)] transition-colors cursor-pointer whitespace-nowrap"
              >
                {layoutMode === 'expanded' ? (
                  <>
                    <Minimize2 size={12} strokeWidth={1.8} />
                    <span>62 / 38</span>
                  </>
                ) : (
                  <>
                    <Maximize2 size={12} strokeWidth={1.8} />
                    <span>Expand</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close analytics panel"
                className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
              >
                <X size={15} strokeWidth={1.8} />
              </button>
            </div>
          </div>

          {/* Scrollable Analytical Cards */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Selected Transfer Detail (when a relationship edge is clicked) */}
            {activeEdge && (
              <section className="rounded-[15px] bg-[var(--surface-accent)] border border-[var(--accent)] p-4">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="font-display text-[14px] font-bold text-[var(--text)]">
                    Selected relationship · Hop {activeEdge.hop_number}
                  </h3>
                  <button
                    type="button"
                    onClick={() => onSelectEdge(null)}
                    className="text-[11.5px] font-semibold text-[var(--primary-deep)] hover:underline cursor-pointer"
                  >
                    Clear edge
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-[12px]">
                  <div className="sm:col-span-2 flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Transaction hash</span>
                    <span className="font-numeric font-medium text-[var(--text)] flex items-center gap-1.5">
                      <span>{truncateHex(activeEdge.tx_hash, 12, 8)}</span>
                      <button
                        type="button"
                        onClick={() => copyText('tx', activeEdge.tx_hash)}
                        aria-label="Copy transaction hash"
                        className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                      >
                        {copiedKey === 'tx' ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Source</span>
                    <button
                      type="button"
                      onClick={() => onSelectAddress(activeEdge.from)}
                      className="font-numeric font-semibold text-[var(--primary-deep)] hover:underline cursor-pointer"
                    >
                      {truncateHex(activeEdge.from, 7, 5)}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Destination</span>
                    <button
                      type="button"
                      onClick={() => onSelectAddress(activeEdge.to)}
                      className="font-numeric font-semibold text-[var(--primary-deep)] hover:underline cursor-pointer"
                    >
                      {truncateHex(activeEdge.to, 7, 5)}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Attributed amount</span>
                    <span className="font-numeric font-bold text-[var(--text)]">
                      {formatRawAmount(activeEdge.attributed_raw, activeEdge.decimals, result.asset)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-muted)]">Timestamp</span>
                    <span className="font-numeric text-[var(--text)]">
                      {formatUtcTimestamp(activeEdge.timestamp)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Full Identity & Attributed Flow Metrics */}
            <section className="rounded-[15px] bg-[var(--background)] border border-[var(--border-subtle)] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                  Full address
                </span>
                <span className="font-numeric text-[11.5px] font-medium text-[var(--text)] break-all text-right">
                  {wallet.address}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 pt-3 border-t border-[var(--border-subtle)]">
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-muted)]">Attributed inflow</div>
                  <div
                    title={result.asset}
                    className="font-display font-numeric text-[14px] font-bold text-[var(--text)] mt-0.5 break-words"
                  >
                    {formatRawAmount(wallet.attributedInRaw, result.decimals, result.asset)}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-muted)]">Attributed outflow</div>
                  <div
                    title={result.asset}
                    className="font-display font-numeric text-[14px] font-bold text-[var(--text)] mt-0.5 break-words"
                  >
                    {formatRawAmount(wallet.attributedOutRaw, result.decimals, result.asset)}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-muted)]">Observed transfers</div>
                  <div className="font-display font-numeric text-[14px] font-bold text-[var(--text)] mt-0.5 break-words">
                    {wallet.incomingEdgeIds.length} in · {wallet.outgoingEdgeIds.length} out
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--text-muted)]">Downstream reach</div>
                  <div className="font-display font-numeric text-[14px] font-bold text-[var(--text)] mt-0.5 break-words">
                    {wallet.downstreamExitAddresses.length} exits · {wallet.downstreamBoundaryAddresses.length} bnd
                  </div>
                </div>
              </div>

              {totalFlowNum > 0 && (
                <div className="pt-1">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[var(--text-muted)] mb-1.5">
                    <span>Inflow share ({inflowPct}%)</span>
                    <span>Outflow share ({100 - inflowPct}%)</span>
                  </div>
                  <div className="h-2 w-full bg-[var(--surface-card)] rounded-full overflow-hidden flex">
                    <div
                      className="h-full bg-[var(--primary)]"
                      style={{
                        width: `${inflowPct}%`,
                        transition: 'width 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                    <div
                      className="h-full bg-[var(--accent)]"
                      style={{
                        width: `${100 - inflowPct}%`,
                        transition: 'width 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                </div>
              )}

              {(wallet.exitInfo || wallet.boundaryInfo) && (
                <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="text-[var(--text-muted)]">Attribution</span>
                  <div className="text-right">
                    <span className="text-[var(--text)] font-semibold">
                      {wallet.exitInfo
                        ? `${wallet.exitInfo.name} (${wallet.exitInfo.kind})`
                        : `${wallet.boundaryInfo!.kind} (${wallet.boundaryInfo!.status})`}
                    </span>
                    <span className="text-[var(--text-muted)] ml-2 text-[11px]">
                      {wallet.exitInfo?.source || wallet.boundaryInfo?.source}
                    </span>
                    {wallet.exitInfo?.compliance_contact && (
                      <div className="text-[11px] font-numeric text-[var(--primary-deep)]">
                        {wallet.exitInfo.compliance_contact}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Editorial Dark-Ink Spline Activity Chart (mirrors reference dual-curve chart with peak badges) */}
            {splineData && (
              <section className="rounded-[16px] bg-[var(--text)] text-[var(--background)] p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-[14px] font-bold text-[var(--background)]">
                    Observed transfer activity
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] text-[color-mix(in_srgb,var(--background)_75%,transparent)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[var(--primary)]" aria-hidden="true" />
                      <span>Inflow</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[var(--accent)]" aria-hidden="true" />
                      <span>Outflow</span>
                    </span>
                  </div>
                </div>

                <svg
                  viewBox={`0 0 ${splineData.chartW} 120`}
                  className="w-full h-[120px] overflow-visible"
                  role="img"
                  aria-label="Chronological inflow and outflow volume chart"
                >
                  <line
                    x1={12}
                    y1={splineData.baseY}
                    x2={splineData.chartW - 12}
                    y2={splineData.baseY}
                    stroke="currentColor"
                    strokeOpacity={0.14}
                    strokeWidth={1}
                  />

                  {/* Subtle vertical highlight column at peak inflow */}
                  {splineData.peakInVal > 0 && (
                    <rect
                      x={splineData.inPts[splineData.peakInIdx].x - 10}
                      y={splineData.inPts[splineData.peakInIdx].y}
                      width={20}
                      height={Math.max(
                        0,
                        splineData.baseY - splineData.inPts[splineData.peakInIdx].y
                      )}
                      rx={4}
                      fill="currentColor"
                      fillOpacity={0.07}
                    />
                  )}

                  {/* Outflow curve in Fibonacci Accent Gold */}
                  <path
                    d={splineData.outPath}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={2}
                    strokeLinecap="round"
                  />

                  {/* Inflow curve in Fibonacci Primary Violet */}
                  <path
                    d={splineData.inPath}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                  />

                  {/* Peak node markers & floating badges */}
                  {splineData.peakInVal > 0 && (
                    <g>
                      <circle
                        cx={splineData.inPts[splineData.peakInIdx].x}
                        cy={splineData.inPts[splineData.peakInIdx].y}
                        r={4}
                        fill="var(--background)"
                        stroke="var(--primary)"
                        strokeWidth={2}
                      />
                      <rect
                        x={splineData.inPts[splineData.peakInIdx].x - 22}
                        y={splineData.inPts[splineData.peakInIdx].y - 24}
                        width={44}
                        height={17}
                        rx={8.5}
                        fill="var(--primary)"
                      />
                      <text
                        x={splineData.inPts[splineData.peakInIdx].x}
                        y={splineData.inPts[splineData.peakInIdx].y - 12.5}
                        textAnchor="middle"
                        fill="var(--text)"
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        In peak
                      </text>
                    </g>
                  )}

                  {splineData.peakOutVal > 0 && splineData.peakOutIdx !== splineData.peakInIdx && (
                    <g>
                      <circle
                        cx={splineData.outPts[splineData.peakOutIdx].x}
                        cy={splineData.outPts[splineData.peakOutIdx].y}
                        r={4}
                        fill="var(--background)"
                        stroke="var(--accent)"
                        strokeWidth={2}
                      />
                      <rect
                        x={splineData.outPts[splineData.peakOutIdx].x - 24}
                        y={splineData.outPts[splineData.peakOutIdx].y - 24}
                        width={48}
                        height={17}
                        rx={8.5}
                        fill="var(--accent)"
                      />
                      <text
                        x={splineData.outPts[splineData.peakOutIdx].x}
                        y={splineData.outPts[splineData.peakOutIdx].y - 12.5}
                        textAnchor="middle"
                        fill="var(--text)"
                        fontSize="9.5"
                        fontWeight="700"
                        fontFamily="Plus Jakarta Sans, sans-serif"
                      >
                        Out peak
                      </text>
                    </g>
                  )}

                  {activityBuckets.map((b, i) => (
                    <text
                      key={`${b.label}-${i}`}
                      x={splineData.inPts[i].x}
                      y={114}
                      textAnchor="middle"
                      fill="currentColor"
                      fillOpacity={0.58}
                      fontSize="9.5"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {b.label}
                    </text>
                  ))}
                </svg>
              </section>
            )}

            {/* Linked Findings */}
            <section className="rounded-[15px] bg-[var(--background)] border border-[var(--border-subtle)] p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-display text-[14px] font-bold text-[var(--text)]">
                  Linked findings
                </h3>
                <span className="text-[12px] font-numeric font-semibold text-[var(--primary-deep)]">
                  {wallet.findingIndices.length}
                </span>
              </div>

              {wallet.findingIndices.length === 0 ? (
                <p className="text-[12px] text-[var(--text-muted)]">
                  No automated forensic findings attached directly to this wallet.
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {wallet.findingIndices.map((fi) => {
                    const f = result.findings[fi];
                    if (!f) return null;
                    return (
                      <div key={`${f.rule}-${fi}`} className="py-2.5 first:pt-1 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-semibold text-[var(--text)]">
                            {f.rule}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[var(--surface-accent)] text-[10.5px] font-semibold text-[var(--accent-deep)]">
                            {f.classification}
                          </span>
                        </div>
                        <p className="text-[12px] text-[var(--text-muted)] mt-1 leading-snug">
                          {f.explanation}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Transaction History Table */}
            <section className="rounded-[15px] bg-[var(--background)] border border-[var(--border-subtle)] p-4">
              <div className="flex items-center justify-between gap-3 mb-2.5">
                <h3 className="font-display text-[14px] font-bold text-[var(--text)]">
                  Transaction history
                </h3>
                <div
                  className="flex items-center gap-1 bg-[var(--surface-card)] p-0.5 rounded-full"
                  role="group"
                  aria-label="Filter transfer direction"
                >
                  {(['all', 'in', 'out'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTxFilter(mode)}
                      className={`h-6 px-2.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                        txFilter === mode
                          ? 'bg-[var(--text)] text-[var(--background)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {mode === 'all' ? `All (${transfers.length})` : mode === 'in' ? 'In' : 'Out'}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTransfers.length === 0 ? (
                <p className="text-[12px] text-[var(--text-muted)]">No matching transfers.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11.5px]">
                    <thead>
                      <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                        <th className="py-1.5 pr-2 font-semibold">Dir</th>
                        <th className="py-1.5 pr-2 font-semibold">Counterparty</th>
                        <th className="py-1.5 pr-2 font-semibold text-right">Attributed</th>
                        <th className="py-1.5 font-semibold text-right">Time UTC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {filteredTransfers.slice(0, 40).map((t) => {
                        const isSelected = t.id === selectedEdgeId;
                        return (
                          <tr
                            key={t.id}
                            onClick={() => onSelectEdge(isSelected ? null : t.id)}
                            className={`h-[34px] cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[var(--surface-hover)]'
                                : 'hover:bg-[var(--surface-card)]'
                            }`}
                          >
                            <td className="py-1.5 pr-2 whitespace-nowrap font-semibold">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  t.dir === 'in'
                                    ? 'text-[var(--primary-deep)]'
                                    : 'text-[var(--accent-deep)]'
                                }`}
                              >
                                {t.dir === 'in' ? (
                                  <ArrowDownLeft size={12} aria-hidden="true" />
                                ) : (
                                  <ArrowUpRight size={12} aria-hidden="true" />
                                )}
                                <span>{t.dir === 'in' ? 'In' : 'Out'}</span>
                              </span>
                            </td>
                            <td className="py-1.5 pr-2 font-numeric text-[var(--text)] whitespace-nowrap">
                              {truncateHex(t.counterparty, 6, 4)}
                            </td>
                            <td className="py-1.5 pr-2 font-numeric font-semibold text-right text-[var(--text)] whitespace-nowrap">
                              {formatRawAmount(t.attributedRaw, t.decimals, result.asset)}
                            </td>
                            <td className="py-1.5 font-numeric text-right text-[var(--text-muted)] whitespace-nowrap">
                              {formatUtcTimestamp(t.timestamp).slice(11, 19)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Evidence References */}
            <section className="rounded-[15px] bg-[var(--background)] border border-[var(--border-subtle)] p-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="font-display text-[14px] font-bold text-[var(--text)]">
                  Evidence references ({wallet.evidenceIds.length})
                </h3>
                <button
                  type="button"
                  onClick={onExportEvidenceJson}
                  className="text-[12px] font-semibold text-[var(--primary-deep)] hover:underline cursor-pointer"
                >
                  Export JSON
                </button>
              </div>
              {wallet.evidenceIds.length === 0 ? (
                <p className="text-[12px] text-[var(--text-muted)]">
                  No evidence records attached.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 font-numeric text-[11px] text-[var(--text-muted)]">
                  {wallet.evidenceIds.map((eid) => (
                    <span
                      key={eid}
                      className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-card)] border border-[var(--border-subtle)]"
                    >
                      {eid}
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </aside>
  );
}

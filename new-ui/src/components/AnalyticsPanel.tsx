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

const ROLE_COLORS: Record<NodeRole, string> = {
  origin: '#A4EDF5',
  intermediate: '#579D91',
  boundary: '#D9A62D',
  exit: '#C16D7B',
};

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
      : 'w-0';

  const maxBucketVal = useMemo(() => {
    let m = 0;
    for (const b of activityBuckets) {
      const total = b.inflowNum + b.outflowNum;
      if (total > m) m = total;
    }
    return m || 1;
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
      className={`${widthClass} shrink-0 h-full bg-[#202735] border-l border-[#303949] flex flex-col min-h-0 overflow-hidden ${
        isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none border-l-0'
      }`}
    >
      {isOpen && wallet && result && (
        <>
          {/* Panel Header */}
          <div className="px-5 py-3 border-b border-[#303949] flex items-center justify-between gap-3 shrink-0 bg-[#191F2B]">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: ROLE_COLORS[wallet.role] }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h2 className="text-[14px] font-semibold text-[#E1E6EF] truncate">
                  {wallet.exitInfo ? wallet.exitInfo.name : ROLE_TITLES[wallet.role]}
                </h2>
                <div className="flex items-center gap-2 text-[11px] text-[#929DAF] font-mono-tabular">
                  <span>{truncateHex(wallet.address, 8, 6)}</span>
                  <button
                    type="button"
                    onClick={() => copyText('addr', wallet.address)}
                    aria-label="Copy wallet address"
                    className="text-[#929DAF] hover:text-[#E1E6EF] cursor-pointer"
                  >
                    {copiedKey === 'addr' ? <Check size={12} /> : <Copy size={12} />}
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
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[11px] font-medium text-[#E1E6EF] transition-colors cursor-pointer whitespace-nowrap"
              >
                {layoutMode === 'expanded' ? (
                  <>
                    <Minimize2 size={12} strokeWidth={1.6} />
                    <span>62 / 38</span>
                  </>
                ) : (
                  <>
                    <Maximize2 size={12} strokeWidth={1.6} />
                    <span>Expand</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close analytics panel"
                className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
              >
                <X size={15} strokeWidth={1.6} />
              </button>
            </div>
          </div>

          {/* Scrollable Flat Analytical Sections */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#303949]">
            {/* Section: Selected Transfer Detail (when a relationship edge is clicked) */}
            {activeEdge && (
              <section className="px-5 py-4 bg-[#191F2B]/55">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-[13px] font-semibold text-[#009DFF]">
                    Selected relationship · Hop {activeEdge.hop_number}
                  </h3>
                  <button
                    type="button"
                    onClick={() => onSelectEdge(null)}
                    className="text-[11px] text-[#929DAF] hover:text-[#E1E6EF] cursor-pointer"
                  >
                    Clear edge
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-[12px]">
                  <div className="sm:col-span-2 flex items-center justify-between gap-2">
                    <span className="text-[#929DAF]">Transaction hash</span>
                    <span className="font-mono-tabular text-[11px] text-[#E1E6EF] flex items-center gap-1.5">
                      <span>{truncateHex(activeEdge.tx_hash, 12, 8)}</span>
                      <button
                        type="button"
                        onClick={() => copyText('tx', activeEdge.tx_hash)}
                        aria-label="Copy transaction hash"
                        className="text-[#929DAF] hover:text-[#E1E6EF] cursor-pointer"
                      >
                        {copiedKey === 'tx' ? <Check size={12} /> : <Copy size={12} />}
                      </button>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#929DAF]">Source</span>
                    <button
                      type="button"
                      onClick={() => onSelectAddress(activeEdge.from)}
                      className="font-mono-tabular text-[11px] text-[#009DFF] hover:underline cursor-pointer"
                    >
                      {truncateHex(activeEdge.from, 7, 5)}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#929DAF]">Destination</span>
                    <button
                      type="button"
                      onClick={() => onSelectAddress(activeEdge.to)}
                      className="font-mono-tabular text-[11px] text-[#009DFF] hover:underline cursor-pointer"
                    >
                      {truncateHex(activeEdge.to, 7, 5)}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#929DAF]">Attributed amount</span>
                    <span className="font-mono-tabular font-semibold text-[#E1E6EF]">
                      {formatRawAmount(activeEdge.attributed_raw, activeEdge.decimals, result.asset)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#929DAF]">Timestamp</span>
                    <span className="font-mono-tabular text-[11px] text-[#E1E6EF]">
                      {formatUtcTimestamp(activeEdge.timestamp)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* Section: Full Identity & Attributed Flow Metrics */}
            <section className="px-5 py-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#929DAF]">Full address</span>
                <span className="font-mono-tabular text-[11px] text-[#E1E6EF] break-all text-right">
                  {wallet.address}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2 border-t border-[#303949]/70">
                <div>
                  <div className="text-[11px] text-[#929DAF]">Attributed inflow</div>
                  <div className="text-[14px] font-semibold font-mono-tabular text-[#E1E6EF] mt-0.5">
                    {formatRawAmount(wallet.attributedInRaw, result.decimals, result.asset)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#929DAF]">Attributed outflow</div>
                  <div className="text-[14px] font-semibold font-mono-tabular text-[#E1E6EF] mt-0.5">
                    {formatRawAmount(wallet.attributedOutRaw, result.decimals, result.asset)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#929DAF]">Observed transfers</div>
                  <div className="text-[14px] font-semibold font-mono-tabular text-[#E1E6EF] mt-0.5">
                    {wallet.incomingEdgeIds.length} in · {wallet.outgoingEdgeIds.length} out
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#929DAF]">Downstream reach</div>
                  <div className="text-[14px] font-semibold font-mono-tabular text-[#E1E6EF] mt-0.5">
                    {wallet.downstreamExitAddresses.length} exits · {wallet.downstreamBoundaryAddresses.length} bnd
                  </div>
                </div>
              </div>

              {/* Proportional Inflow / Outflow Bar (only when flow > 0) */}
              {totalFlowNum > 0 && (
                <div className="pt-1">
                  <div className="flex items-center justify-between text-[11px] text-[#929DAF] mb-1">
                    <span>Inflow share ({inflowPct}%)</span>
                    <span>Outflow share ({100 - inflowPct}%)</span>
                  </div>
                  <div className="h-1.5 w-full bg-[#151A24] rounded-[2px] overflow-hidden flex">
                    <div
                      className="h-full bg-[#249BA3]"
                      style={{
                        width: `${inflowPct}%`,
                        transition: 'width 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                    <div
                      className="h-full bg-[#579D91]"
                      style={{
                        width: `${100 - inflowPct}%`,
                        transition: 'width 600ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  </div>
                </div>
              )}

              {/* VASP or Boundary attribution */}
              {(wallet.exitInfo || wallet.boundaryInfo) && (
                <div className="pt-2.5 border-t border-[#303949]/70 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="text-[#929DAF]">Attribution</span>
                  <div className="text-right">
                    <span className="text-[#E1E6EF] font-medium">
                      {wallet.exitInfo
                        ? `${wallet.exitInfo.name} (${wallet.exitInfo.kind})`
                        : `${wallet.boundaryInfo!.kind} (${wallet.boundaryInfo!.status})`}
                    </span>
                    <span className="text-[#929DAF] ml-2 text-[11px]">
                      {wallet.exitInfo?.source || wallet.boundaryInfo?.source}
                    </span>
                    {wallet.exitInfo?.compliance_contact && (
                      <div className="text-[11px] font-mono-tabular text-[#009DFF]">
                        {wallet.exitInfo.compliance_contact}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Section: Real Historical Transaction Activity Chart (only when >= 2 timestamped buckets exist) */}
            {activityBuckets.length >= 2 && (
              <section className="px-5 py-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[13px] font-semibold text-[#E1E6EF]">
                    Observed transfer activity
                  </h3>
                  <div className="flex items-center gap-3 text-[11px] text-[#929DAF]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-[1px] bg-[#249BA3]" aria-hidden="true" />
                      <span>Inflow</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-[1px] bg-[#579D91]" aria-hidden="true" />
                      <span>Outflow</span>
                    </span>
                  </div>
                </div>

                <svg
                  viewBox="0 0 420 92"
                  className="w-full h-[92px] overflow-visible"
                  role="img"
                  aria-label="Chronological inflow and outflow volume chart"
                >
                  <line x1={0} y1={72} x2={420} y2={72} stroke="#303949" strokeWidth={1} />
                  {activityBuckets.map((b, i) => {
                    const slotW = 420 / activityBuckets.length;
                    const barW = Math.min(24, Math.max(8, slotW * 0.45));
                    const x = i * slotW + (slotW - barW) * 0.5;
                    const total = b.inflowNum + b.outflowNum;
                    const totalH = Math.max(2, (total / maxBucketVal) * 64);
                    const inH = total > 0 ? (b.inflowNum / total) * totalH : 0;
                    const outH = totalH - inH;

                    return (
                      <g key={`${b.label}-${i}`}>
                        {outH > 0 && (
                          <rect
                            x={x}
                            y={72 - totalH}
                            width={barW}
                            height={outH}
                            rx={1.5}
                            fill="#579D91"
                          />
                        )}
                        {inH > 0 && (
                          <rect
                            x={x}
                            y={72 - inH}
                            width={barW}
                            height={inH}
                            rx={1.5}
                            fill="#249BA3"
                          />
                        )}
                        <text
                          x={x + barW * 0.5}
                          y={86}
                          textAnchor="middle"
                          fill="#8995A7"
                          fontSize="9.5"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {b.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </section>
            )}

            {/* Section: Linked Findings */}
            <section className="px-5 py-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[13px] font-semibold text-[#E1E6EF]">
                  Linked findings
                </h3>
                <span className="text-[11px] font-mono-tabular text-[#929DAF]">
                  {wallet.findingIndices.length}
                </span>
              </div>

              {wallet.findingIndices.length === 0 ? (
                <p className="text-[12px] text-[#8995A7]">
                  No automated forensic findings attached directly to this wallet.
                </p>
              ) : (
                <div className="divide-y divide-[#303949]">
                  {wallet.findingIndices.map((fi) => {
                    const f = result.findings[fi];
                    if (!f) return null;
                    return (
                      <div key={`${f.rule}-${fi}`} className="py-2.5 first:pt-1 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-semibold text-[#E1E6EF]">
                            {f.rule}
                          </span>
                          <span className="text-[11px] text-[#929DAF]">
                            {f.classification}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#929DAF] mt-1 leading-snug">
                          {f.explanation}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section: Compact Transaction History Table */}
            <section className="px-5 py-4">
              <div className="flex items-center justify-between gap-3 mb-2.5">
                <h3 className="text-[13px] font-semibold text-[#E1E6EF]">
                  Transaction history
                </h3>
                <div className="flex items-center gap-1" role="group" aria-label="Filter transfer direction">
                  {(['all', 'in', 'out'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTxFilter(mode)}
                      className={`h-6 px-2 rounded-[3px] text-[11px] cursor-pointer transition-colors ${
                        txFilter === mode
                          ? 'bg-[#293343] text-[#E1E6EF]'
                          : 'text-[#929DAF] hover:text-[#E1E6EF]'
                      }`}
                    >
                      {mode === 'all' ? `All (${transfers.length})` : mode === 'in' ? 'In' : 'Out'}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTransfers.length === 0 ? (
                <p className="text-[12px] text-[#8995A7]">No matching transfers.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-[#303949] text-[#929DAF]">
                        <th className="py-1.5 pr-2 font-medium">Dir</th>
                        <th className="py-1.5 pr-2 font-medium">Counterparty</th>
                        <th className="py-1.5 pr-2 font-medium text-right">Attributed</th>
                        <th className="py-1.5 font-medium text-right">Time UTC</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#303949]/60">
                      {filteredTransfers.slice(0, 40).map((t) => {
                        const isSelected = t.id === selectedEdgeId;
                        return (
                          <tr
                            key={t.id}
                            onClick={() => onSelectEdge(isSelected ? null : t.id)}
                            className={`h-[34px] cursor-pointer transition-colors ${
                              isSelected ? 'bg-[#009DFF]/15' : 'hover:bg-[#242D3B]'
                            }`}
                          >
                            <td className="py-1.5 pr-2 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  t.dir === 'in' ? 'text-[#249BA3]' : 'text-[#579D91]'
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
                            <td className="py-1.5 pr-2 font-mono-tabular text-[#E1E6EF] whitespace-nowrap">
                              {truncateHex(t.counterparty, 6, 4)}
                            </td>
                            <td className="py-1.5 pr-2 font-mono-tabular text-right text-[#E1E6EF] whitespace-nowrap">
                              {formatRawAmount(t.attributedRaw, t.decimals, result.asset)}
                            </td>
                            <td className="py-1.5 font-mono-tabular text-right text-[#929DAF] whitespace-nowrap">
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

            {/* Section: Evidence References */}
            <section className="px-5 py-4">
              <div className="flex items-center justify-between gap-2 mb-2">
                <h3 className="text-[13px] font-semibold text-[#E1E6EF]">
                  Evidence references ({wallet.evidenceIds.length})
                </h3>
                <button
                  type="button"
                  onClick={onExportEvidenceJson}
                  className="text-[11px] text-[#009DFF] hover:underline cursor-pointer"
                >
                  Export JSON
                </button>
              </div>
              {wallet.evidenceIds.length === 0 ? (
                <p className="text-[12px] text-[#8995A7]">No evidence records attached.</p>
              ) : (
                <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono-tabular text-[11px] text-[#929DAF]">
                  {wallet.evidenceIds.map((eid) => (
                    <span key={eid}>{eid}</span>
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

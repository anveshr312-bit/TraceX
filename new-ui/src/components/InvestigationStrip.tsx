import { Flag } from 'lucide-react';
import type { CaseRecord, NodeRole, RoleVisibilityFilter } from '../types/forensics';
import { deriveCaseKpis } from '../utils/formatters';

interface InvestigationStripProps {
  activeCase: CaseRecord | null;
  clusterCount: number;
  roleFilter: RoleVisibilityFilter;
  roleCounts: Record<NodeRole, number>;
  findingsCount: number;
  findingsOpen: boolean;
  onToggleRole: (role: NodeRole) => void;
  onToggleFindings: () => void;
}

const ROLE_META: Array<{ role: NodeRole; label: string; color: string }> = [
  { role: 'origin', label: 'Origin', color: '#A4EDF5' },
  { role: 'intermediate', label: 'Intermediate', color: '#579D91' },
  { role: 'boundary', label: 'Boundary', color: '#D9A62D' },
  { role: 'exit', label: 'Exit', color: '#C16D7B' },
];

export function InvestigationStrip({
  activeCase,
  clusterCount,
  roleFilter,
  roleCounts,
  findingsCount,
  findingsOpen,
  onToggleRole,
  onToggleFindings,
}: InvestigationStripProps) {
  const kpis = deriveCaseKpis(activeCase?.result);
  const hasResult = Boolean(activeCase?.result);

  return (
    <div
      aria-label="Investigation summary"
      className="h-[42px] shrink-0 bg-[#191F2B] border-b border-[#303949] px-4 flex items-center justify-between gap-3"
    >
      {/* Flat horizontal metrics strip with subtle vertical separators */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-baseline gap-1.5 pr-3 border-r border-[#303949] whitespace-nowrap">
          <span className="text-[11px] text-[#929DAF]">Principal</span>
          <span
            className="text-[12.5px] font-semibold text-[#E1E6EF] font-mono-tabular"
            data-testid="kpi-principal"
          >
            {kpis.tracedPrincipal}
          </span>
        </div>

        <div className="flex items-baseline gap-1.5 pr-3 border-r border-[#303949] whitespace-nowrap">
          <span className="text-[11px] text-[#929DAF]">Wallets</span>
          <span
            className="text-[12.5px] font-semibold text-[#E1E6EF] font-mono-tabular"
            data-testid="kpi-wallets"
          >
            {hasResult ? kpis.walletsExamined.toLocaleString() : '—'}
          </span>
          {hasResult && clusterCount > 0 && (
            <span className="text-[11px] text-[#8995A7] tabular-nums">
              · {clusterCount} clusters
            </span>
          )}
        </div>

        <div className="flex items-baseline gap-1.5 pr-3 border-r border-[#303949] whitespace-nowrap">
          <span className="text-[11px] text-[#929DAF]">Transfers</span>
          <span
            className="text-[12.5px] font-semibold text-[#E1E6EF] font-mono-tabular"
            data-testid="kpi-transfers"
          >
            {hasResult ? kpis.observedTransfers.toLocaleString() : '—'}
          </span>
        </div>

        <div className="flex items-baseline gap-1.5 pr-3 xl:border-r border-[#303949] whitespace-nowrap">
          <span className="text-[11px] text-[#929DAF]">Exits & boundaries</span>
          <span
            className="text-[12.5px] font-semibold text-[#E1E6EF] font-mono-tabular"
            data-testid="kpi-exits"
          >
            {hasResult
              ? `${kpis.exitsCount} exits · ${kpis.boundariesCount} bnd`
              : '—'}
          </span>
        </div>

        {hasResult && (
          <div className="hidden 2xl:flex items-baseline gap-1.5 whitespace-nowrap">
            <span className="text-[11px] text-[#929DAF]">Scope</span>
            <span className="text-[12px] text-[#E1E6EF]">{kpis.coverageText}</span>
          </div>
        )}
      </div>

      {/* Inline Role Filters + Collapsible Findings Drawer Trigger */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div
          className="hidden lg:flex items-center gap-1 pr-2 border-r border-[#303949]"
          role="group"
          aria-label="Filter node roles"
        >
          {ROLE_META.map(({ role, label, color }) => {
            const active = roleFilter[role];
            const count = roleCounts[role] || 0;
            return (
              <button
                key={role}
                type="button"
                onClick={() => onToggleRole(role)}
                aria-pressed={active}
                className={`h-7 px-2 inline-flex items-center gap-1.5 rounded-[4px] text-[11px] transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#242D3B] text-[#E1E6EF] hover:bg-[#293343]'
                    : 'bg-transparent text-[#8995A7] opacity-60 hover:opacity-90'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? color : '#303949' }}
                  aria-hidden="true"
                />
                <span>{label}</span>
                <span className="font-mono-tabular text-[#929DAF]">{count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleFindings}
          aria-expanded={findingsOpen}
          className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] border text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
            findingsOpen
              ? 'bg-[#293343] border-[#009DFF] text-[#E1E6EF]'
              : 'bg-[#202735] border-[#303949] text-[#E1E6EF] hover:bg-[#242D3B]'
          }`}
        >
          <Flag size={12} strokeWidth={1.6} className="text-[#249BA3]" aria-hidden="true" />
          <span>Findings</span>
          <span className="font-mono-tabular text-[#929DAF]">{findingsCount}</span>
        </button>
      </div>
    </div>
  );
}

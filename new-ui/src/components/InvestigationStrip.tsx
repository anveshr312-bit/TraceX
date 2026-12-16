import { ArrowUpRight } from 'lucide-react';
import type { CaseRecord } from '../types/forensics';
import { deriveCaseKpis } from '../utils/formatters';

interface InvestigationStripProps {
  activeCase: CaseRecord | null;
  clusterCount: number;
  findingsCount: number;
  findingsOpen: boolean;
  onToggleFindings: () => void;
}

export function InvestigationStrip({
  activeCase,
  clusterCount,
  findingsCount,
  findingsOpen,
  onToggleFindings,
}: InvestigationStripProps) {
  const kpis = deriveCaseKpis(activeCase?.result);
  const hasResult = Boolean(activeCase?.result);

  return (
    <section
      aria-label="Investigation summary"
      className="shrink-0 px-3.5 sm:px-5 pb-3 grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3"
    >
      {/* Tile 1: Traced Principal (Fibonacci Accent Gold card matching reference left card) */}
      <div className="rounded-[15px] bg-[var(--accent)] text-[var(--text)] px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="text-[11px] sm:text-[11.5px] font-semibold opacity-80 truncate">
            Traced Principal
          </div>
          <div
            className="font-display font-numeric text-[16px] sm:text-[19px] font-bold leading-tight mt-0.5 truncate"
            data-testid="kpi-principal"
          >
            {kpis.tracedPrincipal}
          </div>
        </div>
        <span
          className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[var(--text)] text-[var(--background)] flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <ArrowUpRight size={13} strokeWidth={2} />
        </span>
      </div>

      {/* Tile 2: Wallets Examined (Fibonacci Primary Violet card matching reference center card) */}
      <div className="rounded-[15px] bg-[var(--primary)] text-[var(--text)] px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="text-[11px] sm:text-[11.5px] font-semibold opacity-85 truncate">
            Wallets Examined
          </div>
          <div className="flex items-baseline gap-1.5 mt-0.5 min-w-0">
            <span
              className="font-display font-numeric text-[16px] sm:text-[19px] font-bold leading-tight shrink-0"
              data-testid="kpi-wallets"
            >
              {hasResult ? kpis.walletsExamined.toLocaleString() : '—'}
            </span>
            {hasResult && clusterCount > 0 && (
              <span className="text-[10.5px] sm:text-[11px] font-medium opacity-80 truncate hidden sm:inline">
                · {clusterCount} clusters
              </span>
            )}
          </div>
        </div>
        <span
          className="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-[var(--text)] text-[var(--background)] flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <ArrowUpRight size={13} strokeWidth={2} />
        </span>
      </div>

      {/* Tile 3: Observed Transfers (Tonal Surface Card) */}
      <div className="rounded-[15px] bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[var(--text)] px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 min-w-0">
        <div className="min-w-0">
          <div className="text-[11px] sm:text-[11.5px] font-semibold text-[var(--text-muted)] truncate">
            Observed Transfers
          </div>
          <div className="flex items-baseline gap-1.5 mt-0.5">
            <span
              className="font-display font-numeric text-[16px] sm:text-[19px] font-bold leading-tight"
              data-testid="kpi-transfers"
            >
              {hasResult ? kpis.observedTransfers.toLocaleString() : '—'}
            </span>
            {hasResult && (
              <span className="text-[11px] text-[var(--text-muted)] truncate hidden sm:inline">
                · {kpis.coverageText}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Tile 4: Exits & Boundaries + Quick Findings Trigger */}
      <button
        type="button"
        onClick={onToggleFindings}
        aria-expanded={findingsOpen}
        className={`rounded-[15px] border px-3 sm:px-4 py-2.5 flex items-center justify-between gap-1.5 sm:gap-2 min-w-0 text-left transition-colors cursor-pointer ${
          findingsOpen
            ? 'bg-[var(--text)] text-[var(--background)] border-[var(--text)]'
            : 'bg-[var(--surface-accent)] hover:brightness-95 border-[var(--border-subtle)] text-[var(--text)]'
        }`}
      >
        <div className="min-w-0">
          <div
            className={`text-[11px] sm:text-[11.5px] font-semibold truncate ${
              findingsOpen ? 'opacity-80' : 'text-[var(--text-muted)]'
            }`}
          >
            Exits &amp; Boundaries
          </div>
          <div
            className="font-display font-numeric text-[14px] sm:text-[17px] font-bold leading-tight mt-0.5 truncate"
            data-testid="kpi-exits"
          >
            {hasResult
              ? `${kpis.exitsCount} exits · ${kpis.boundariesCount} bnd`
              : '—'}
          </div>
        </div>
        <span
          className={`shrink-0 px-1.5 sm:px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-semibold font-numeric ${
            findingsOpen
              ? 'bg-[var(--accent)] text-[var(--text)]'
              : 'bg-[var(--text)] text-[var(--background)]'
          }`}
        >
          {findingsCount} flags
        </span>
      </button>
    </section>
  );
}

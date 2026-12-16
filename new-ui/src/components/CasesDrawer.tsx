import { useMemo, useState } from 'react';
import { ArrowUpRight, Plus, Search, X } from 'lucide-react';
import type { CaseRecord } from '../types/forensics';
import { formatStatusLabel } from '../utils/formatters';

interface CasesDrawerProps {
  open: boolean;
  cases: CaseRecord[];
  activeCaseId: string | null;
  onSelectCase: (caseId: string) => void;
  onOpenNewCase: () => void;
  onClose: () => void;
}

export function CasesDrawer({
  open,
  cases,
  activeCaseId,
  onSelectCase,
  onOpenNewCase,
  onClose,
}: CasesDrawerProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cases;
    return cases.filter(
      (c) =>
        c.reference.toLowerCase().includes(q) ||
        c.mode.toLowerCase().includes(q) ||
        c.status.toLowerCase().includes(q)
    );
  }, [cases, query]);

  if (!open) return null;

  return (
    <aside
      aria-label="Case navigation"
      className="w-full lg:w-[340px] shrink-0 h-full bg-[var(--surface-card)] border border-[var(--border-subtle)] rounded-[18px] flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-baseline gap-2">
          <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
            Investigations
          </h2>
          <span className="text-[12px] font-numeric font-semibold text-[var(--primary-deep)]">
            {cases.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenNewCase();
            }}
            aria-label="Create new case"
            className="w-8 h-8 inline-flex items-center justify-center rounded-full bg-[var(--primary)] text-[var(--text)] hover:brightness-95 cursor-pointer"
          >
            <Plus size={15} strokeWidth={2.1} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cases drawer"
            className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {cases.length > 2 && (
        <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] shrink-0">
          <div className="relative">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-subtle)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter cases…"
              aria-label="Filter cases"
              className="w-full h-9 pl-9 pr-3 rounded-[10px] bg-[var(--background)] border border-[var(--border-subtle)] text-[12.5px] text-[var(--text)] placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {filtered.length === 0 ? (
          <p className="p-3 text-[12.5px] text-[var(--text-muted)]">
            {cases.length === 0
              ? 'No cases recorded yet. Start a new forensic trace.'
              : 'No matching cases.'}
          </p>
        ) : (
          filtered.map((c) => {
            const isActive = c.id === activeCaseId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  onSelectCase(c.id);
                  onClose();
                }}
                className={`w-full text-left p-3.5 rounded-[14px] border transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[var(--text)] text-[var(--background)] border-[var(--text)]'
                    : 'bg-[var(--background)] hover:bg-[var(--surface-hover)] text-[var(--text)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-numeric text-[14px] font-bold truncate">
                    {c.reference}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                      isActive
                        ? 'bg-[var(--accent)] text-[var(--text)]'
                        : 'bg-[var(--surface-card)] text-[var(--primary-deep)]'
                    }`}
                  >
                    {formatStatusLabel(c.status)}
                  </span>
                </div>
                <div
                  className={`text-[12px] mt-1.5 flex items-center justify-between gap-2 ${
                    isActive ? 'opacity-80' : 'text-[var(--text-muted)]'
                  }`}
                >
                  <span className="truncate">
                    {c.mode === 'DEMONSTRATION' ? 'Demonstration' : 'Investigation'}
                    {c.result
                      ? ` · ${c.result.nodes.length.toLocaleString()} wallets · ${c.result.chain}`
                      : ''}
                  </span>
                  <ArrowUpRight size={14} className="shrink-0 opacity-75" aria-hidden="true" />
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}

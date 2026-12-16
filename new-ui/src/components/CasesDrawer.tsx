import { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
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
      className="absolute top-0 left-0 bottom-0 z-30 w-[290px] bg-[#202735] border-r border-[#303949] flex flex-col shadow-2xl"
    >
      <div className="px-3.5 py-2.5 border-b border-[#303949] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-semibold text-[#E1E6EF]">Investigations</h2>
          <span className="text-[11px] font-mono-tabular text-[#929DAF]">{cases.length}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenNewCase();
            }}
            aria-label="Create new case"
            className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#009DFF] hover:bg-[#293343] cursor-pointer"
          >
            <Plus size={15} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cases drawer"
            className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
          >
            <X size={15} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      {cases.length > 2 && (
        <div className="px-3 py-2 border-b border-[#303949] shrink-0">
          <div className="relative">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8995A7]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter cases…"
              aria-label="Filter cases"
              className="w-full h-8 pl-8 pr-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] text-[12px] text-[#E1E6EF] placeholder-[#8995A7] focus:outline-none focus:border-[#009DFF]"
            />
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto divide-y divide-[#303949]">
        {filtered.length === 0 ? (
          <p className="p-4 text-[12px] text-[#8995A7]">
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
                className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer ${
                  isActive ? 'bg-[#293343]' : 'hover:bg-[#242D3B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[12px] font-medium font-mono-tabular truncate ${
                      isActive ? 'text-[#009DFF]' : 'text-[#E1E6EF]'
                    }`}
                  >
                    {c.reference}
                  </span>
                  <span className="text-[11px] text-[#929DAF] shrink-0">
                    {formatStatusLabel(c.status)}
                  </span>
                </div>
                <div className="text-[11px] text-[#929DAF] mt-0.5 flex items-center gap-1.5">
                  <span>{c.mode === 'DEMONSTRATION' ? 'Demonstration' : 'Investigation'}</span>
                  {c.result && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {c.result.nodes.length.toLocaleString()} wallets
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{c.result.chain}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}

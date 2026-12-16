import { ArrowUpRight, X } from 'lucide-react';
import type { CaseFinding } from '../types/forensics';
import { truncateHex } from '../utils/formatters';

interface FindingsDrawerProps {
  open: boolean;
  findings: CaseFinding[];
  selectedFindingIndex: number | null;
  onSelectFinding: (index: number | null) => void;
  onClose: () => void;
}

export function FindingsDrawer({
  open,
  findings,
  selectedFindingIndex,
  onSelectFinding,
  onClose,
}: FindingsDrawerProps) {
  if (!open) return null;

  return (
    <aside
      aria-label="Forensic findings"
      className="w-full lg:w-[340px] shrink-0 h-full bg-[var(--surface-card)] border border-[var(--border-subtle)] rounded-[18px] flex flex-col overflow-hidden"
    >
      <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-baseline gap-2">
          <h2 className="font-display text-[16px] font-bold text-[var(--text)]">
            Forensic Findings
          </h2>
          <span className="text-[12px] font-numeric font-semibold text-[var(--primary-deep)]">
            {findings.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {selectedFindingIndex !== null && (
            <button
              type="button"
              onClick={() => onSelectFinding(null)}
              className="text-[12px] font-semibold text-[var(--primary-deep)] hover:underline cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close findings drawer"
            className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X size={15} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {findings.length === 0 ? (
          <p className="p-3 text-[12.5px] text-[var(--text-muted)]">
            No automated findings recorded for this investigation.
          </p>
        ) : (
          findings.map((f, idx) => {
            const isSelected = selectedFindingIndex === idx;
            return (
              <button
                key={`${f.rule}-${f.address}-${idx}`}
                type="button"
                onClick={() => {
                  onSelectFinding(isSelected ? null : idx);
                  onClose();
                }}
                aria-pressed={isSelected}
                className={`w-full text-left p-3.5 rounded-[14px] border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--text)] text-[var(--background)] border-[var(--text)]'
                    : 'bg-[var(--background)] hover:bg-[var(--surface-hover)] text-[var(--text)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-[13.5px] font-bold truncate">
                    {f.rule}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0 ${
                      isSelected
                        ? 'bg-[var(--accent)] text-[var(--text)]'
                        : 'bg-[var(--surface-accent)] text-[var(--accent-deep)]'
                    }`}
                  >
                    {f.classification}
                  </span>
                </div>
                <div
                  className={`flex items-center justify-between gap-2 text-[12px] font-numeric font-medium mt-1 ${
                    isSelected ? 'text-[var(--primary)]' : 'text-[var(--primary-deep)]'
                  }`}
                >
                  <span>{truncateHex(f.address, 8, 6)}</span>
                  <ArrowUpRight size={13} aria-hidden="true" />
                </div>
                <p
                  className={`text-[12px] mt-1.5 leading-snug ${
                    isSelected ? 'opacity-80' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {f.explanation}
                </p>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}

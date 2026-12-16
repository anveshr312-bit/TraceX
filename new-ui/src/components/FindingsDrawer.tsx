import { X } from 'lucide-react';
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
      className="absolute top-0 left-0 bottom-0 z-30 w-[310px] bg-[#202735] border-r border-[#303949] flex flex-col shadow-2xl"
    >
      <div className="px-3.5 py-2.5 border-b border-[#303949] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-semibold text-[#E1E6EF]">Forensic Findings</h2>
          <span className="text-[11px] font-mono-tabular text-[#929DAF]">
            {findings.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {selectedFindingIndex !== null && (
            <button
              type="button"
              onClick={() => onSelectFinding(null)}
              className="text-[11px] text-[#009DFF] hover:underline cursor-pointer"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close findings drawer"
            className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
          >
            <X size={15} strokeWidth={1.6} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#303949]">
        {findings.length === 0 ? (
          <p className="p-4 text-[12px] text-[#8995A7]">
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
                className={`w-full text-left px-3.5 py-3 transition-colors cursor-pointer ${
                  isSelected ? 'bg-[#293343]' : 'hover:bg-[#242D3B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[12px] font-semibold truncate ${
                      isSelected ? 'text-[#009DFF]' : 'text-[#E1E6EF]'
                    }`}
                  >
                    {f.rule}
                  </span>
                  <span className="text-[11px] text-[#929DAF] shrink-0">
                    {f.classification}
                  </span>
                </div>
                <div className="text-[11px] font-mono-tabular text-[#249BA3] mt-0.5">
                  {truncateHex(f.address, 8, 6)}
                </div>
                <p className="text-[12px] text-[#929DAF] mt-1 leading-snug">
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

import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  FileCheck2,
  FileCode2,
  FileDown,
  FileText,
  FolderOpen,
  LogOut,
  Maximize2,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AuthUser,
  CaseRecord,
  CaseStatus,
  ContextualBranchCategory,
  GraphInteractionMode,
} from '../types/forensics';
import { formatStatusLabel, truncateHex } from '../utils/formatters';

interface TopNavBarProps {
  user: AuthUser;
  activeCase: CaseRecord | null;
  casesCount: number;
  casesDrawerOpen: boolean;
  interactionMode: GraphInteractionMode;
  selectedAddress: string | null;
  focusedCategory: ContextualBranchCategory | null;
  onToggleCasesDrawer: () => void;
  onReturnToOverview: () => void;
  onOpenNewCase: () => void;
  onOpenAdminTools: () => void;
  onEnterPresent: () => void;
  onViewHtmlReport: () => void;
  onDownloadPdfReport: () => void;
  onExportEvidenceJson: () => void;
  onOpenVerifyEvidence: () => void;
  onSignOut: () => void;
}

function statusTextColor(status: CaseStatus): string {
  switch (status) {
    case 'completed':
      return 'text-[#A0C65B]';
    case 'failed':
    case 'cancelled':
      return 'text-[#D47777]';
    case 'running':
    case 'queued':
      return 'text-[#009DFF]';
    case 'partial':
      return 'text-[#D9A62D]';
    default:
      return 'text-[#929DAF]';
  }
}

const CATEGORY_LABELS: Record<ContextualBranchCategory, string> = {
  incoming: 'Incoming transfers',
  outgoing: 'Outgoing transfers',
  upstream: 'Upstream wallets',
  downstream: 'Downstream wallets',
  exits: 'Exchange exits',
  boundaries: 'Bridge boundaries',
  findings: 'Linked findings',
  evidence: 'Related evidence',
};

export function TopNavBar({
  user,
  activeCase,
  casesCount,
  casesDrawerOpen,
  interactionMode,
  selectedAddress,
  focusedCategory,
  onToggleCasesDrawer,
  onReturnToOverview,
  onOpenNewCase,
  onOpenAdminTools,
  onEnterPresent,
  onViewHtmlReport,
  onDownloadPdfReport,
  onExportEvidenceJson,
  onOpenVerifyEvidence,
  onSignOut,
}: TopNavBarProps) {
  const [reportMenuOpen, setReportMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!reportMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setReportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [reportMenuOpen]);

  return (
    <header className="h-[52px] shrink-0 bg-[#191F2B] border-b border-[#303949] px-4 flex items-center justify-between gap-4 z-30">
      {/* Left zone: TraceX identity + Collapsible Cases switcher + Contextual breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <span className="text-[15px] font-semibold tracking-tight text-[#E1E6EF] whitespace-nowrap shrink-0">
          TraceX
        </span>

        <span className="h-4 w-px bg-[#303949] shrink-0" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleCasesDrawer}
          aria-expanded={casesDrawerOpen}
          aria-label="Toggle cases drawer"
          className={`h-8 px-2.5 inline-flex items-center gap-2 rounded-[4px] border text-[12px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            casesDrawerOpen
              ? 'bg-[#293343] border-[#009DFF] text-[#E1E6EF]'
              : 'bg-[#202735] border-[#303949] hover:bg-[#242D3B] text-[#E1E6EF]'
          }`}
        >
          <FolderOpen size={13} strokeWidth={1.6} className="text-[#929DAF]" aria-hidden="true" />
          <span className="font-mono-tabular font-medium">
            {activeCase ? activeCase.reference : `Cases (${casesCount})`}
          </span>
          <ChevronDown size={13} strokeWidth={1.6} className="text-[#929DAF]" aria-hidden="true" />
        </button>

        {activeCase && (
          <div className="hidden md:flex items-center gap-2 text-[12px] text-[#929DAF] whitespace-nowrap shrink-0">
            <span>{activeCase.mode === 'DEMONSTRATION' ? 'Demonstration' : 'Investigation'}</span>
            <span className="text-[#303949]" aria-hidden="true">
              ·
            </span>
            <span className={`font-medium ${statusTextColor(activeCase.status)}`}>
              {formatStatusLabel(activeCase.status)}
            </span>
            {activeCase.result && (
              <>
                <span className="text-[#303949]" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono-tabular text-[#929DAF]">{activeCase.result.chain}</span>
              </>
            )}
          </div>
        )}

        {interactionMode !== 'overview' && selectedAddress && (
          <div className="hidden lg:flex items-center gap-2 pl-2 border-l border-[#303949] min-w-0">
            <button
              type="button"
              onClick={onReturnToOverview}
              className="h-7 px-2 inline-flex items-center gap-1 rounded-[4px] text-[12px] text-[#009DFF] hover:bg-[#242D3B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft size={13} strokeWidth={1.7} aria-hidden="true" />
              <span>Network</span>
            </button>
            <span className="text-[#303949]" aria-hidden="true">
              /
            </span>
            <span className="text-[12px] font-mono-tabular text-[#E1E6EF] whitespace-nowrap shrink-0">
              {truncateHex(selectedAddress, 6, 4)}
            </span>
            {interactionMode === 'focused' && focusedCategory && (
              <>
                <span className="text-[#303949]" aria-hidden="true">
                  /
                </span>
                <span className="text-[12px] text-[#929DAF] truncate max-w-[160px]">
                  {CATEGORY_LABELS[focusedCategory]}
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Right zone: Case actions, reporting, presentation, sign out */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenNewCase}
          className="h-8 px-3 inline-flex items-center gap-1.5 rounded-[4px] bg-[#009DFF] hover:bg-[#19a8ff] text-[#151A24] text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
          <span>New Case</span>
        </button>

        {/* Export & Report Menu */}
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            disabled={!activeCase}
            onClick={() => setReportMenuOpen((o) => !o)}
            aria-expanded={reportMenuOpen}
            aria-haspopup="menu"
            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] disabled:opacity-45 border border-[#303949] text-[12px] font-medium text-[#E1E6EF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Report & Evidence</span>
            <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
          </button>

          {reportMenuOpen && activeCase && (
            <div
              role="menu"
              className="absolute right-0 mt-1.5 w-52 z-50 rounded-[6px] border border-[#303949] bg-[#202735] py-1 shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onViewHtmlReport();
                }}
                className="w-full px-3 py-2 text-left text-[12px] text-[#E1E6EF] hover:bg-[#293343] flex items-center gap-2 cursor-pointer"
              >
                <FileText size={14} strokeWidth={1.5} className="text-[#929DAF]" />
                <span>View HTML Report</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onDownloadPdfReport();
                }}
                className="w-full px-3 py-2 text-left text-[12px] text-[#E1E6EF] hover:bg-[#293343] flex items-center gap-2 cursor-pointer"
              >
                <FileDown size={14} strokeWidth={1.5} className="text-[#929DAF]" />
                <span>Download PDF Report</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onExportEvidenceJson();
                }}
                className="w-full px-3 py-2 text-left text-[12px] text-[#E1E6EF] hover:bg-[#293343] flex items-center gap-2 cursor-pointer"
              >
                <FileCode2 size={14} strokeWidth={1.5} className="text-[#929DAF]" />
                <span>Export Evidence JSON</span>
              </button>
              <div className="my-1 border-t border-[#303949]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onOpenVerifyEvidence();
                }}
                className="w-full px-3 py-2 text-left text-[12px] text-[#E1E6EF] hover:bg-[#293343] flex items-center gap-2 cursor-pointer"
              >
                <FileCheck2 size={14} strokeWidth={1.5} className="text-[#009DFF]" />
                <span>Verify Evidence File</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenAdminTools}
          aria-label="Open admin and case tools"
          className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[12px] font-medium text-[#E1E6EF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <SlidersHorizontal size={13} strokeWidth={1.6} aria-hidden="true" />
          <span className="hidden lg:inline">Tools</span>
        </button>

        <button
          type="button"
          onClick={onEnterPresent}
          disabled={!activeCase?.result}
          aria-label="Enter full-screen presentation mode"
          className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] disabled:opacity-45 border border-[#303949] text-[12px] font-medium text-[#E1E6EF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Maximize2 size={13} strokeWidth={1.6} aria-hidden="true" />
          <span className="hidden sm:inline">Present</span>
        </button>

        <span className="hidden xl:inline text-[12px] text-[#929DAF] pl-1 whitespace-nowrap">
          {user.username}
        </span>

        <button
          type="button"
          onClick={onSignOut}
          aria-label="Sign out"
          className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-[4px] bg-transparent hover:bg-[#242D3B] border border-[#303949] text-[12px] text-[#929DAF] hover:text-[#E1E6EF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LogOut size={13} strokeWidth={1.6} aria-hidden="true" />
          <span className="hidden md:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
}

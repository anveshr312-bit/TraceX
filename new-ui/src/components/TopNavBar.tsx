import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  FileCheck2,
  FileCode2,
  FileDown,
  FileText,
  Maximize2,
  Menu,
  Plus,
} from 'lucide-react';
import type {
  CaseRecord,
  ContextualBranchCategory,
  GraphInteractionMode,
} from '../types/forensics';
import { formatStatusLabel, truncateHex } from '../utils/formatters';

interface TopNavBarProps {
  activeCase: CaseRecord | null;
  interactionMode: GraphInteractionMode;
  selectedAddress: string | null;
  focusedCategory: ContextualBranchCategory | null;
  onOpenMobileMenu: () => void;
  onReturnToOverview: () => void;
  onOpenNewCase: () => void;
  onEnterPresent: () => void;
  onViewHtmlReport: () => void;
  onDownloadPdfReport: () => void;
  onExportEvidenceJson: () => void;
  onOpenVerifyEvidence: () => void;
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
  activeCase,
  interactionMode,
  selectedAddress,
  focusedCategory,
  onOpenMobileMenu,
  onReturnToOverview,
  onOpenNewCase,
  onEnterPresent,
  onViewHtmlReport,
  onDownloadPdfReport,
  onExportEvidenceJson,
  onOpenVerifyEvidence,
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
    <header className="shrink-0 px-3.5 sm:px-5 pt-3 sm:pt-3.5 pb-2.5 flex items-center justify-between gap-2.5 sm:gap-3 z-30 bg-[var(--background)]">
      {/* Left zone: Mobile drawer toggle + Editorial active case title & subtitle + Contextual breadcrumb */}
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 overflow-hidden">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden w-9 h-9 rounded-full bg-[var(--surface-card)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text)] shrink-0 cursor-pointer"
        >
          <Menu size={16} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2.5 min-w-0">
            <h1 className="font-display text-[17px] sm:text-[22px] font-bold tracking-tight text-[var(--primary-deep)] truncate leading-tight">
              {activeCase ? activeCase.reference : 'Forensic Workspace'}
            </h1>
            {activeCase && (
              <span className="text-[11px] sm:text-[12px] font-medium text-[var(--text-muted)] truncate">
                {activeCase.mode === 'DEMONSTRATION' ? 'Demo' : 'Investigation'} ·{' '}
                <span className="font-semibold text-[var(--text)]">
                  {formatStatusLabel(activeCase.status)}
                </span>
                {activeCase.result ? ` · ${activeCase.result.chain}` : ''}
              </span>
            )}
          </div>

          {interactionMode !== 'overview' && selectedAddress && (
            <div className="flex items-center gap-1.5 sm:gap-2 mt-0.5 text-[11.5px] sm:text-[12px] min-w-0 overflow-hidden">
              <button
                type="button"
                onClick={onReturnToOverview}
                className="inline-flex items-center gap-1 font-semibold text-[var(--primary-deep)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft size={12.5} strokeWidth={2} aria-hidden="true" />
                <span>Network</span>
              </button>
              <span className="text-[var(--text-subtle)]" aria-hidden="true">
                /
              </span>
              <span className="font-numeric font-medium text-[var(--text)] whitespace-nowrap shrink-0">
                {truncateHex(selectedAddress, 6, 4)}
              </span>
              {interactionMode === 'focused' && focusedCategory && (
                <>
                  <span className="text-[var(--text-subtle)]" aria-hidden="true">
                    /
                  </span>
                  <span className="text-[var(--text-muted)] truncate">
                    {CATEGORY_LABELS[focusedCategory]}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right zone: Clean Report & Evidence dropdown, Present, New Case */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            disabled={!activeCase}
            onClick={() => setReportMenuOpen((o) => !o)}
            aria-expanded={reportMenuOpen}
            aria-haspopup="menu"
            className="h-9 px-2.5 sm:px-3.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] disabled:opacity-45 border border-[var(--border-subtle)] text-[12px] sm:text-[12.5px] font-medium text-[var(--text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="sm:hidden">Reports</span>
            <span className="hidden sm:inline">Report &amp; Evidence</span>
            <ChevronDown size={13} strokeWidth={1.8} aria-hidden="true" />
          </button>

          {reportMenuOpen && activeCase && (
            <div
              role="menu"
              className="absolute right-0 mt-1.5 w-56 z-50 rounded-[14px] border border-[var(--border-strong)] bg-[var(--background)] py-1.5 shadow-xl"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onViewHtmlReport();
                }}
                className="w-full px-3.5 py-2 text-left text-[12.5px] text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
              >
                <FileText size={14} strokeWidth={1.7} className="text-[var(--primary-deep)]" />
                <span>View HTML Report</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onDownloadPdfReport();
                }}
                className="w-full px-3.5 py-2 text-left text-[12.5px] text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
              >
                <FileDown size={14} strokeWidth={1.7} className="text-[var(--primary-deep)]" />
                <span>Download PDF Report</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onExportEvidenceJson();
                }}
                className="w-full px-3.5 py-2 text-left text-[12.5px] text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
              >
                <FileCode2 size={14} strokeWidth={1.7} className="text-[var(--primary-deep)]" />
                <span>Export Evidence JSON</span>
              </button>
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setReportMenuOpen(false);
                  onOpenVerifyEvidence();
                }}
                className="w-full px-3.5 py-2 text-left text-[12.5px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] flex items-center gap-2.5 cursor-pointer"
              >
                <FileCheck2 size={14} strokeWidth={1.8} className="text-[var(--accent-deep)]" />
                <span>Verify Evidence File</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onEnterPresent}
          disabled={!activeCase?.result}
          aria-label="Enter full-screen presentation mode"
          className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] disabled:opacity-45 border border-[var(--border-subtle)] text-[12.5px] font-medium text-[var(--text)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Maximize2 size={13.5} strokeWidth={1.7} aria-hidden="true" />
          <span className="hidden sm:inline">Present</span>
        </button>

        <button
          type="button"
          onClick={onOpenNewCase}
          className="h-9 px-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--primary)] hover:brightness-95 text-[var(--text)] text-[12.5px] font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus size={14} strokeWidth={2.1} aria-hidden="true" />
          <span className="hidden sm:inline">New Case</span>
        </button>
      </div>
    </header>
  );
}

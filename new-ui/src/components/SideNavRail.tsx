import {
  FileText,
  Flag,
  FolderOpen,
  LogOut,
  Network,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { AuthUser } from '../types/forensics';

export type WorkspaceRightPanel = 'none' | 'cases' | 'findings' | 'analytics';

interface SideNavRailProps {
  user: AuthUser;
  casesCount: number;
  findingsCount: number;
  activeRightPanel: WorkspaceRightPanel;
  mobileOpen: boolean;
  hasActiveCase: boolean;
  onCloseMobile: () => void;
  onSelectNetwork: () => void;
  onToggleCases: () => void;
  onToggleFindings: () => void;
  onOpenTools: () => void;
  onOpenReport: () => void;
  onOpenNewCase: () => void;
  onSignOut: () => void;
}

export function SideNavRail({
  user,
  casesCount,
  findingsCount,
  activeRightPanel,
  mobileOpen,
  hasActiveCase,
  onCloseMobile,
  onSelectNetwork,
  onToggleCases,
  onToggleFindings,
  onOpenTools,
  onOpenReport,
  onOpenNewCase,
  onSignOut,
}: SideNavRailProps) {
  const navContent = (
    <div className="h-full w-[212px] bg-[var(--text)] text-[var(--background)] flex flex-col justify-between p-4 select-none">
      <div>
        {/* Brand Mark */}
        <div className="flex items-center justify-between gap-2 px-1.5 pb-6">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-7 rounded-[9px] bg-[var(--primary)] text-[var(--text)] flex items-center justify-center shrink-0">
              <Network size={15} strokeWidth={2.1} aria-hidden="true" />
            </span>
            <span className="font-display text-[19px] font-bold tracking-tight text-[var(--background)]">
              TraceX
            </span>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="lg:hidden w-7 h-7 rounded-[8px] flex items-center justify-center text-[var(--background)]/75 hover:text-[var(--background)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Navigation Items */}
        <nav aria-label="Workspace navigation" className="space-y-1">
          <button
            type="button"
            onClick={() => {
              onSelectNetwork();
              onCloseMobile();
            }}
            className={`w-full h-10 px-3 rounded-[11px] flex items-center justify-between gap-2 text-[13px] font-medium transition-colors cursor-pointer ${
              activeRightPanel === 'none' || activeRightPanel === 'analytics'
                ? 'bg-[color-mix(in_srgb,var(--background)_10%,transparent)] text-[var(--accent)]'
                : 'text-[color-mix(in_srgb,var(--background)_72%,transparent)] hover:text-[var(--background)] hover:bg-[color-mix(in_srgb,var(--background)_6%,transparent)]'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Network size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Network</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleCases();
              onCloseMobile();
            }}
            aria-pressed={activeRightPanel === 'cases'}
            className={`w-full h-10 px-3 rounded-[11px] flex items-center justify-between gap-2 text-[13px] font-medium transition-colors cursor-pointer ${
              activeRightPanel === 'cases'
                ? 'bg-[color-mix(in_srgb,var(--background)_10%,transparent)] text-[var(--accent)]'
                : 'text-[color-mix(in_srgb,var(--background)_72%,transparent)] hover:text-[var(--background)] hover:bg-[color-mix(in_srgb,var(--background)_6%,transparent)]'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Cases</span>
            </span>
            <span className="font-numeric text-[11.5px] opacity-75">{casesCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onToggleFindings();
              onCloseMobile();
            }}
            aria-pressed={activeRightPanel === 'findings'}
            className={`w-full h-10 px-3 rounded-[11px] flex items-center justify-between gap-2 text-[13px] font-medium transition-colors cursor-pointer ${
              activeRightPanel === 'findings'
                ? 'bg-[color-mix(in_srgb,var(--background)_10%,transparent)] text-[var(--accent)]'
                : 'text-[color-mix(in_srgb,var(--background)_72%,transparent)] hover:text-[var(--background)] hover:bg-[color-mix(in_srgb,var(--background)_6%,transparent)]'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Flag size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>Findings</span>
            </span>
            <span className="font-numeric text-[11.5px] opacity-75">{findingsCount}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenTools();
              onCloseMobile();
            }}
            className="w-full h-10 px-3 rounded-[11px] flex items-center gap-2.5 text-[13px] font-medium text-[color-mix(in_srgb,var(--background)_72%,transparent)] hover:text-[var(--background)] hover:bg-[color-mix(in_srgb,var(--background)_6%,transparent)] transition-colors cursor-pointer"
          >
            <SlidersHorizontal size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>Admin & Tools</span>
          </button>

          <button
            type="button"
            disabled={!hasActiveCase}
            onClick={() => {
              onOpenReport();
              onCloseMobile();
            }}
            className="w-full h-10 px-3 rounded-[11px] flex items-center gap-2.5 text-[13px] font-medium text-[color-mix(in_srgb,var(--background)_72%,transparent)] hover:text-[var(--background)] hover:bg-[color-mix(in_srgb,var(--background)_6%,transparent)] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <FileText size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>HTML Report</span>
          </button>
        </nav>
      </div>

      {/* Bottom Primary Investigation Card & Sign Out */}
      <div className="space-y-4">
        <div className="rounded-[16px] bg-[var(--primary)] text-[var(--text)] p-3.5">
          <div className="font-display text-[14px] font-bold leading-snug">
            Launch a fresh trace
          </div>
          <p className="text-[11.5px] opacity-85 mt-1 leading-snug">
            Trace a wallet, tx hash, or inspect the 2,000+ wallet demo plane.
          </p>
          <button
            type="button"
            onClick={() => {
              onOpenNewCase();
              onCloseMobile();
            }}
            className="mt-3 w-full h-8 rounded-[9px] bg-[var(--text)] text-[var(--background)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus size={14} strokeWidth={2.1} aria-hidden="true" />
            <span>New Case</span>
          </button>
        </div>

        <div className="pt-2 border-t border-[color-mix(in_srgb,var(--background)_12%,transparent)] space-y-1">
          <div className="px-2 py-1 flex items-center justify-between text-[12px] text-[color-mix(in_srgb,var(--background)_68%,transparent)]">
            <span className="truncate font-medium">{user.username}</span>
            <span className="text-[10.5px] uppercase tracking-wider opacity-75">{user.role}</span>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign out"
            className="w-full h-9 px-2.5 rounded-[10px] flex items-center gap-2.5 text-[12.5px] font-medium text-[color-mix(in_srgb,var(--background)_76%,transparent)] hover:text-[var(--background)] hover:bg-[color-mix(in_srgb,var(--background)_8%,transparent)] transition-colors cursor-pointer"
          >
            <LogOut size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Permanent Left Rail */}
      <aside
        aria-label="Primary sidebar"
        className="hidden lg:block shrink-0 h-full overflow-hidden"
      >
        {navContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[var(--text)]/45 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full shadow-2xl">{navContent}</aside>
        </div>
      )}
    </>
  );
}

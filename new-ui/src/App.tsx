import { Component, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, apiClient } from './api/client';
import { AdminToolsModal } from './components/AdminToolsModal';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { AuthScreen } from './components/AuthScreen';
import { CasesDrawer } from './components/CasesDrawer';
import { FindingsDrawer } from './components/FindingsDrawer';
import { ForensicsNetworkCanvas } from './components/ForensicsNetworkCanvas';
import { InvestigationStrip } from './components/InvestigationStrip';
import { NewCaseModal } from './components/NewCaseModal';
import { HtmlReportModal, VerifyEvidenceModal } from './components/ReportAndVerifyModals';
import { SideNavRail, type WorkspaceRightPanel } from './components/SideNavRail';
import { TopNavBar } from './components/TopNavBar';
import {
  buildForensicNetwork,
  buildVisibleNetworkScene,
  type ButterflyEndpoint,
} from './engine/networkModel';
import type {
  AuthMeResponse,
  AuthUser,
  CaseRecord,
  ContextualBranchCategory,
  GraphInteractionMode,
  NodeRole,
  RoleVisibilityFilter,
  WorkspaceLayoutMode,
} from './types/forensics';

const DEFAULT_ROLE_FILTER: RoleVisibilityFilter = {
  origin: true,
  intermediate: true,
  boundary: true,
  exit: true,
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLocalSandbox, setIsLocalSandbox] = useState(false);

  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [activeCaseDetail, setActiveCaseDetail] = useState<CaseRecord | null>(null);

  // Adaptive workspace & graph interaction states
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [casesDrawerOpen, setCasesDrawerOpen] = useState(false);
  const [findingsDrawerOpen, setFindingsDrawerOpen] = useState(false);
  const [roleFilter, setRoleFilter] = useState<RoleVisibilityFilter>(DEFAULT_ROLE_FILTER);
  const [selectedFindingIndex, setSelectedFindingIndex] = useState<number | null>(null);
  const [forceShowAll, setForceShowAll] = useState(false);

  const [interactionMode, setInteractionMode] = useState<GraphInteractionMode>('overview');
  const [layoutMode, setLayoutMode] = useState<WorkspaceLayoutMode>('global');
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [focusedCategory, setFocusedCategory] = useState<ContextualBranchCategory | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [expandedClusterIds, setExpandedClusterIds] = useState<Set<string>>(() => new Set());
  const [expandedWings, setExpandedWings] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const [isPresenting, setIsPresenting] = useState(false);
  const [newCaseOpen, setNewCaseOpen] = useState(false);
  const [adminToolsOpen, setAdminToolsOpen] = useState(false);
  const [reportHtml, setReportHtml] = useState<string | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const resetGraphExploration = useCallback(() => {
    setInteractionMode('overview');
    setLayoutMode('global');
    setSelectedAddress(null);
    setFocusedCategory(null);
    setSelectedEdgeId(null);
    setSelectedFindingIndex(null);
    setExpandedClusterIds(new Set());
    setExpandedWings({ left: false, right: false });
    setForceShowAll(false);
  }, []);

  const loadCases = useCallback(
    async (preferredCaseId?: string) => {
      try {
        const list = await apiClient.listCases();
        setCases(list);
        const targetId =
          preferredCaseId ||
          (list.some((c) => c.id === activeCaseId) ? activeCaseId : list[0]?.id ?? null);
        setActiveCaseId(targetId);
        if (targetId) {
          const detail = await apiClient.getCase(targetId);
          setActiveCaseDetail(detail);
        } else {
          setActiveCaseDetail(null);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setUser(null);
          return;
        }
        setGlobalError(err instanceof ApiError ? err.detail : 'Failed to load cases.');
      }
    },
    [activeCaseId]
  );

  // Initial auth probe on boot
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await apiClient.getMe();
        if (cancelled) return;
        setUser({ username: res.user.username, role: res.user.role });
        setIsLocalSandbox(res.isLocalSandbox);
      } catch (err) {
        if (cancelled) return;
        if (
          err instanceof ApiError &&
          (err as ApiError & { isLocalSandbox?: boolean }).isLocalSandbox
        ) {
          setIsLocalSandbox(true);
        }
        setUser(null);
      } finally {
        if (!cancelled) setAuthChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load cases once authenticated
  useEffect(() => {
    if (!user) return;
    loadCases();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Poll active case while queued or running
  const activeStatus = activeCaseDetail?.status;
  useEffect(() => {
    if (!user || !activeCaseId || (activeStatus !== 'queued' && activeStatus !== 'running')) {
      return;
    }

    const timer = window.setInterval(async () => {
      try {
        const updated = await apiClient.getCase(activeCaseId);
        setActiveCaseDetail(updated);
        setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      } catch {
        // Ignore transient poll errors
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [user, activeCaseId, activeStatus]);

  // Escape exits presentation mode or closes transient drawers cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isPresenting) {
        setIsPresenting(false);
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        }
        return;
      }
      if (casesDrawerOpen) setCasesDrawerOpen(false);
      if (findingsDrawerOpen) setFindingsDrawerOpen(false);
      if (mobileMenuOpen) setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPresenting, casesDrawerOpen, findingsDrawerOpen, mobileMenuOpen]);

  const forensicNetwork = useMemo(() => {
    if (!activeCaseDetail?.result) return null;
    return buildForensicNetwork(activeCaseDetail.result);
  }, [activeCaseDetail?.result]);

  const visibleScene = useMemo(() => {
    if (!forensicNetwork) return null;
    return buildVisibleNetworkScene(forensicNetwork, expandedClusterIds, forceShowAll);
  }, [forensicNetwork, expandedClusterIds, forceShowAll]);

  const ensureWalletVisibleInScene = useCallback(
    (address: string) => {
      if (!visibleScene) return;
      const mappedId = visibleScene.walletToSceneNodeId.get(address.toLowerCase());
      if (mappedId && mappedId.startsWith('cluster:')) {
        setExpandedClusterIds((prev) => {
          const next = new Set(prev);
          next.add(mappedId);
          return next;
        });
      }
    },
    [visibleScene]
  );

  const handleAuthSuccess = (authRes: AuthMeResponse) => {
    setUser({ username: authRes.username, role: authRes.role });
    setGlobalError(null);
  };

  const handleSignOut = async () => {
    await apiClient.logout();
    setUser(null);
    setCases([]);
    setActiveCaseId(null);
    setActiveCaseDetail(null);
    resetGraphExploration();
    setIsPresenting(false);
  };

  const handleSelectCase = async (caseId: string) => {
    setActiveCaseId(caseId);
    setRoleFilter(DEFAULT_ROLE_FILTER);
    resetGraphExploration();
    setGlobalError(null);
    try {
      const detail = await apiClient.getCase(caseId);
      setActiveCaseDetail(detail);
    } catch (err) {
      setGlobalError(err instanceof ApiError ? err.detail : 'Failed to load case details.');
    }
  };

  const handleCaseCreated = (created: CaseRecord) => {
    setCasesDrawerOpen(false);
    setFindingsDrawerOpen(false);
    setCases((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
    setActiveCaseId(created.id);
    setActiveCaseDetail(created);
    setRoleFilter(DEFAULT_ROLE_FILTER);
    resetGraphExploration();
  };

  const handleCaseUpdated = (updated: CaseRecord) => {
    setCases((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    if (updated.id === activeCaseId) {
      setActiveCaseDetail(updated);
    }
  };

  const handleEnterPresent = () => {
    setCasesDrawerOpen(false);
    setFindingsDrawerOpen(false);
    setLayoutMode('global');
    setIsPresenting(true);
    try {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } catch {
      // Embedded iframes may reject browser fullscreen; 100vw x 100vh overlay still applies
    }
  };

  const handleExitPresent = () => {
    setIsPresenting(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleToggleRole = (role: NodeRole) => {
    setRoleFilter((prev) => ({ ...prev, [role]: !prev[role] }));
  };

  const handleSelectWallet = useCallback(
    (address: string) => {
      ensureWalletVisibleInScene(address);
      setSelectedAddress(address);
      setSelectedEdgeId(null);
      setInteractionMode('contextual');
      setFocusedCategory(null);
    },
    [ensureWalletVisibleInScene]
  );

  const handleClearSelectionOrBack = useCallback(() => {
    if (interactionMode === 'focused') {
      setInteractionMode('contextual');
      setFocusedCategory(null);
      setSelectedEdgeId(null);
      setLayoutMode('global');
      setExpandedWings({ left: false, right: false });
    } else if (interactionMode === 'contextual') {
      setInteractionMode('overview');
      setSelectedAddress(null);
      setSelectedEdgeId(null);
      setLayoutMode('global');
    }
  }, [interactionMode]);

  const handleReturnToOverview = useCallback(() => {
    setInteractionMode('overview');
    setSelectedAddress(null);
    setFocusedCategory(null);
    setSelectedEdgeId(null);
    setLayoutMode('global');
    setExpandedWings({ left: false, right: false });
  }, []);

  const handleSelectBranchCategory = useCallback((category: ContextualBranchCategory) => {
    setFocusedCategory(category);
    setInteractionMode('focused');
    setSelectedEdgeId(null);
    setExpandedWings({ left: false, right: false });
  }, []);

  const handleSelectButterflyEndpoint = useCallback((ep: ButterflyEndpoint) => {
    setCasesDrawerOpen(false);
    setFindingsDrawerOpen(false);
    if (ep.edgeId) {
      setSelectedEdgeId(ep.edgeId);
    } else {
      setSelectedEdgeId(null);
    }
    setLayoutMode((prev) => (prev === 'expanded' ? 'expanded' : 'focused'));
  }, []);

  const handleOpenAnalyticsForWallet = useCallback(() => {
    if (!selectedAddress) return;
    setCasesDrawerOpen(false);
    setFindingsDrawerOpen(false);
    setLayoutMode((prev) => (prev === 'global' ? 'focused' : prev));
  }, [selectedAddress]);

  const handleSelectFinding = useCallback(
    (index: number | null) => {
      setSelectedFindingIndex(index);
      if (index !== null && activeCaseDetail?.result?.findings[index]) {
        const f = activeCaseDetail.result.findings[index];
        if (f.address) {
          ensureWalletVisibleInScene(f.address);
          setSelectedAddress(f.address);
          setSelectedEdgeId(null);
          setInteractionMode('contextual');
          setFocusedCategory(null);
          setCasesDrawerOpen(false);
          setFindingsDrawerOpen(false);
          setLayoutMode('focused');
        }
      }
    },
    [activeCaseDetail?.result, ensureWalletVisibleInScene]
  );

  const handleExpandCluster = useCallback((clusterId: string) => {
    setExpandedClusterIds((prev) => {
      if (prev.has(clusterId)) return prev;
      const next = new Set(prev);
      next.add(clusterId);
      return next;
    });
  }, []);

  const handleCollapseAllClusters = useCallback(() => {
    setExpandedClusterIds(new Set());
  }, []);

  const handleToggleExpandWing = useCallback((wing: 'left' | 'right') => {
    setExpandedWings((prev) => ({ ...prev, [wing]: !prev[wing] }));
  }, []);

  const handleNavigateAddressFromAnalytics = useCallback(
    (address: string) => {
      ensureWalletVisibleInScene(address);
      setSelectedAddress(address);
      setSelectedEdgeId(null);
      setExpandedWings({ left: false, right: false });
    },
    [ensureWalletVisibleInScene]
  );

  const handleViewHtmlReport = async () => {
    if (!activeCaseDetail) return;
    setGlobalError(null);
    try {
      const html = await apiClient.getReportHtml(activeCaseDetail.id);
      setReportHtml(html);
    } catch (err) {
      setGlobalError(err instanceof ApiError ? err.detail : 'Unable to load HTML report.');
    }
  };

  const handleDownloadPdfReport = async () => {
    if (!activeCaseDetail) return;
    setGlobalError(null);
    try {
      const blob = await apiClient.downloadReportPdf(activeCaseDetail.id);
      triggerBlobDownload(blob, `tracex-report-${activeCaseDetail.reference}.pdf`);
    } catch (err) {
      setGlobalError(err instanceof ApiError ? err.detail : 'Unable to download PDF report.');
    }
  };

  const handleExportEvidenceJson = async () => {
    if (!activeCaseDetail) return;
    setGlobalError(null);
    try {
      const { blob, filename } = await apiClient.exportEvidence(activeCaseDetail.id);
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setGlobalError(err instanceof ApiError ? err.detail : 'Unable to export evidence JSON.');
    }
  };

  const highlightedAddresses = useMemo(() => {
    const set = new Set<string>();
    if (
      selectedFindingIndex !== null &&
      activeCaseDetail?.result?.findings[selectedFindingIndex]
    ) {
      const f = activeCaseDetail.result.findings[selectedFindingIndex];
      if (f.address) set.add(f.address.toLowerCase());
      f.related_addresses?.forEach((a) => set.add(a.toLowerCase()));
    }
    return set;
  }, [selectedFindingIndex, activeCaseDetail?.result]);

  if (authChecking) {
    return (
      <div className="h-screen w-screen bg-[var(--background)] flex items-center justify-center text-[13.5px] font-medium text-[var(--text-muted)]">
        Loading TraceX workspace…
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onSuccess={handleAuthSuccess} isLocalSandbox={isLocalSandbox} />;
  }

  const emptyRoleCounts: Record<NodeRole, number> = {
    origin: 0,
    intermediate: 0,
    boundary: 0,
    exit: 0,
  };

  const analyticsActive =
    layoutMode !== 'global' && Boolean(forensicNetwork && activeCaseDetail?.result && selectedAddress);

  const activeRightPanel: WorkspaceRightPanel = casesDrawerOpen
    ? 'cases'
    : findingsDrawerOpen
    ? 'findings'
    : analyticsActive
    ? 'analytics'
    : 'none';

  // Graph container shrinks smoothly alongside unified right column — zero overlapping drawers
  const graphWidthClass =
    layoutMode === 'expanded'
      ? 'hidden lg:block lg:w-[40%]'
      : layoutMode === 'focused'
      ? 'hidden lg:block lg:w-[62%]'
      : casesDrawerOpen || findingsDrawerOpen
      ? 'hidden lg:block lg:flex-1'
      : 'w-full';

  return (
    <div className="h-screen w-screen flex bg-[var(--background)] text-[var(--text)] overflow-hidden">
      {/* Left Vertical Navigation Rail */}
      {!isPresenting && (
        <SideNavRail
          user={user}
          casesCount={cases.length}
          findingsCount={activeCaseDetail?.result?.findings.length ?? 0}
          activeRightPanel={activeRightPanel}
          mobileOpen={mobileMenuOpen}
          hasActiveCase={Boolean(activeCaseDetail)}
          onCloseMobile={() => setMobileMenuOpen(false)}
          onSelectNetwork={() => {
            setCasesDrawerOpen(false);
            setFindingsDrawerOpen(false);
            handleReturnToOverview();
          }}
          onToggleCases={() => {
            setFindingsDrawerOpen(false);
            setLayoutMode('global');
            setCasesDrawerOpen((o) => !o);
          }}
          onToggleFindings={() => {
            setCasesDrawerOpen(false);
            setLayoutMode('global');
            setFindingsDrawerOpen((o) => !o);
          }}
          onOpenTools={() => setAdminToolsOpen(true)}
          onOpenReport={handleViewHtmlReport}
          onOpenNewCase={() => setNewCaseOpen(true)}
          onSignOut={handleSignOut}
        />
      )}

      {/* Right Main Editorial Shell */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-[var(--background)]">
        {!isPresenting && (
          <TopNavBar
            activeCase={activeCaseDetail}
            interactionMode={interactionMode}
            selectedAddress={selectedAddress}
            focusedCategory={focusedCategory}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onReturnToOverview={handleReturnToOverview}
            onOpenNewCase={() => setNewCaseOpen(true)}
            onEnterPresent={handleEnterPresent}
            onViewHtmlReport={handleViewHtmlReport}
            onDownloadPdfReport={handleDownloadPdfReport}
            onExportEvidenceJson={handleExportEvidenceJson}
            onOpenVerifyEvidence={() => setVerifyOpen(true)}
          />
        )}

        {!isPresenting && (
          <InvestigationStrip
            activeCase={activeCaseDetail}
            clusterCount={visibleScene?.totalClusters ?? 0}
            findingsCount={activeCaseDetail?.result?.findings.length ?? 0}
            findingsOpen={findingsDrawerOpen}
            onToggleFindings={() => {
              setCasesDrawerOpen(false);
              setLayoutMode('global');
              setFindingsDrawerOpen((o) => !o);
            }}
          />
        )}

        {globalError && !isPresenting && (
          <div
            role="alert"
            className="mx-4 sm:mx-5 mb-2.5 px-4 py-2 rounded-[12px] bg-[var(--surface-accent)] border border-[var(--accent-deep)] text-[12.5px] font-medium text-[var(--text)] flex items-center justify-between gap-4 shrink-0"
          >
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => setGlobalError(null)}
              className="text-[12px] font-semibold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {!isPresenting &&
          activeCaseDetail &&
          (activeCaseDetail.error ||
            activeCaseDetail.status === 'running' ||
            activeCaseDetail.status === 'queued') && (
            <div className="mx-4 sm:mx-5 mb-2.5 px-4 py-1.5 rounded-[12px] bg-[var(--surface-card)] border border-[var(--border-subtle)] text-[12px] text-[var(--text-muted)] flex items-center justify-between gap-4 shrink-0">
              <span>
                {activeCaseDetail.error
                  ? `Trace notice: ${activeCaseDetail.error}`
                  : `Trace ${activeCaseDetail.status}: ${activeCaseDetail.progress?.phase || 'processing'} (${activeCaseDetail.progress?.slices ?? 0} slices)`}
              </span>
            </div>
          )}

        {/* Adaptive Graph-First Main Stage (100% <-> 62/38 <-> 40/60, zero overlapping drawers) */}
        <main className="relative flex-1 flex gap-3.5 px-4 sm:px-5 pb-4 min-w-0 min-h-0 overflow-hidden">
          {/* Graph Canvas Container (stays continuously mounted across all modes) */}
          <div
            style={{
              transitionProperty: 'width',
              transitionDuration: '650ms',
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className={
              isPresenting
                ? 'fixed inset-0 z-40 w-screen h-screen'
                : `${graphWidthClass} h-full min-w-0 min-h-0 rounded-[18px] overflow-hidden border border-[var(--border-strong)] shadow-sm`
            }
          >
            <ForensicsNetworkCanvas
              caseId={activeCaseId}
              network={forensicNetwork}
              scene={visibleScene}
              roleFilter={roleFilter}
              roleCounts={forensicNetwork?.roleCounts ?? emptyRoleCounts}
              highlightedAddresses={highlightedAddresses}
              interactionMode={interactionMode}
              layoutMode={layoutMode}
              selectedAddress={selectedAddress}
              focusedCategory={focusedCategory}
              selectedEdgeId={selectedEdgeId}
              expandedWings={expandedWings}
              forceShowAll={forceShowAll}
              isPresenting={isPresenting}
              onToggleRole={handleToggleRole}
              onToggleForceShowAll={() => setForceShowAll((v) => !v)}
              onSelectWallet={handleSelectWallet}
              onClearSelection={handleClearSelectionOrBack}
              onExpandCluster={handleExpandCluster}
              onCollapseAllClusters={handleCollapseAllClusters}
              onSelectBranchCategory={handleSelectBranchCategory}
              onSelectButterflyEndpoint={handleSelectButterflyEndpoint}
              onToggleExpandWing={handleToggleExpandWing}
              onOpenAnalyticsForWallet={handleOpenAnalyticsForWallet}
              onExitPresentation={handleExitPresent}
            />
          </div>

          {/* Unified Right Column (Cases, Findings, or AnalyticsPanel — never overlaps graph) */}
          {!isPresenting && casesDrawerOpen && (
            <CasesDrawer
              open={casesDrawerOpen}
              cases={cases}
              activeCaseId={activeCaseId}
              onSelectCase={handleSelectCase}
              onOpenNewCase={() => setNewCaseOpen(true)}
              onClose={() => setCasesDrawerOpen(false)}
            />
          )}

          {!isPresenting && findingsDrawerOpen && (
            <FindingsDrawer
              open={findingsDrawerOpen}
              findings={activeCaseDetail?.result?.findings ?? []}
              selectedFindingIndex={selectedFindingIndex}
              onSelectFinding={handleSelectFinding}
              onClose={() => setFindingsDrawerOpen(false)}
            />
          )}

          {!isPresenting && !casesDrawerOpen && !findingsDrawerOpen && (
            <AnalyticsPanel
              layoutMode={layoutMode}
              network={forensicNetwork}
              result={activeCaseDetail?.result ?? null}
              selectedAddress={selectedAddress}
              selectedEdgeId={selectedEdgeId}
              onSelectAddress={handleNavigateAddressFromAnalytics}
              onSelectEdge={setSelectedEdgeId}
              onToggleExpand={() =>
                setLayoutMode((m) => (m === 'expanded' ? 'focused' : 'expanded'))
              }
              onClose={() => setLayoutMode('global')}
              onExportEvidenceJson={handleExportEvidenceJson}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <ModalErrorBoundary onDismiss={() => setNewCaseOpen(false)}>
        <NewCaseModal
          open={newCaseOpen}
          onClose={() => setNewCaseOpen(false)}
          onCaseCreated={handleCaseCreated}
        />
      </ModalErrorBoundary>

      <ModalErrorBoundary onDismiss={() => setAdminToolsOpen(false)}>
        <AdminToolsModal
          open={adminToolsOpen}
          user={user}
          activeCase={activeCaseDetail}
          onClose={() => setAdminToolsOpen(false)}
          onCaseUpdated={handleCaseUpdated}
        />
      </ModalErrorBoundary>

      <ModalErrorBoundary onDismiss={() => setReportHtml(null)}>
        <HtmlReportModal
          open={reportHtml !== null}
          html={reportHtml ?? ''}
          caseReference={activeCaseDetail?.reference ?? ''}
          onClose={() => setReportHtml(null)}
        />
      </ModalErrorBoundary>

      <ModalErrorBoundary onDismiss={() => setVerifyOpen(false)}>
        <VerifyEvidenceModal
          open={verifyOpen}
          caseId={activeCaseId}
          caseReference={activeCaseDetail?.reference ?? ''}
          onClose={() => setVerifyOpen(false)}
        />
      </ModalErrorBoundary>
    </div>
  );
}

class ModalErrorBoundary extends Component<
  { children: ReactNode; onDismiss: () => void },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode; onDismiss: () => void }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected render error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-[var(--danger)]/40 bg-[var(--surface)] p-5 shadow-xl">
            <div className="text-[14px] font-semibold text-[var(--danger)]">
              Dialog Render Error
            </div>
            <p className="mt-1.5 text-[12px] text-[var(--text-muted)] break-words">
              {this.state.message}
            </p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  this.props.onDismiss();
                }}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[var(--text)] hover:bg-[var(--surface-hover)]"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

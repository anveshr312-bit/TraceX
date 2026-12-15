import {useEffect, useMemo, useRef, useState} from 'react';
import {
  Download,
  FileText,
  History,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import './investigation.css';
import {ComplaintIntake, RegistryPanel, CaseWorkflow} from './WorkflowPanels';
import {ForensicCanvas3D} from './components/studio/ForensicCanvas3D';
import {NODE_COLORS} from './components/studio/Scene3D';
import {
  formatUnits,
  GraphEdgeData,
  GraphNodeData,
  mapTraceToGraph,
  NodeType,
  TraceEvent,
  TraceResult,
} from './utils/mapTraceToGraph';

type Case = {
  id: string;
  reference: string;
  mode: string;
  status: string;
  error?: string;
  request: any;
  progress?: {
    phase: string;
    slices: number;
    saved_responses: number;
    updated: number;
    paused_for_budget?: boolean;
    retry_at?: number;
  };
  result?: TraceResult;
};

const NODE_TYPE_LABELS: Record<NodeType, string> = {
  FRAUD_ORIGIN: 'Origin',
  EXCHANGE_EXIT: 'VASP Exit',
  MIXER: 'Boundary / Mixer',
  PEEL_CHAIN: 'Hop 1 / Peel',
  INTERMEDIATE: 'Intermediate',
};

const ALL_NODE_TYPES: NodeType[] = ['FRAUD_ORIGIN', 'EXCHANGE_EXIT', 'MIXER', 'PEEL_CHAIN', 'INTERMEDIATE'];

const endpoint = import.meta.env.VITE_API_URL || '';
const short = (s: string) => (s.length > 22 ? `${s.slice(0, 10)}…${s.slice(-8)}` : s);
const exact = (raw: string, decimals: number) => {
  const s = raw.padStart(decimals + 1, '0');
  return decimals ? `${s.slice(0, -decimals)}.${s.slice(-decimals)}` : s;
};

function errorMessage(detail: any) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map(issue => {
        const field = (issue.loc || []).filter((p: string) => p !== 'body').join(' → ');
        return (field ? field + ': ' : '') + String(issue.msg || 'Invalid value').replace(/^Value error, /, '');
      })
      .join('; ');
  }
  return 'Request failed. Please check the form.';
}

export default function InvestigationApp() {
  const [user, setUser] = useState<any>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [cases, setCases] = useState<Case[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [active, setActive] = useState<Case | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('INVESTIGATION');
  const [pollVersion, setPollVersion] = useState(0);
  const [showNewCase, setShowNewCase] = useState(false);
  const [showAdminTools, setShowAdminTools] = useState(false);

  const [hiddenNodeTypes, setHiddenNodeTypes] = useState<Set<NodeType>>(new Set());
  const [focusedFindingIdx, setFocusedFindingIdx] = useState<number | null>(null);
  const [selectedNode, setSelectedNode] = useState<GraphNodeData | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<GraphEdgeData | null>(null);
  const [viewMode, setViewMode] = useState<'3D' | '2D'>('3D');
  const [resetViewTrigger, setResetViewTrigger] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<0.5 | 1 | 2 | 4>(1);
  const [replayTrigger, setReplayTrigger] = useState(0);
  const [autoCamera, setAutoCamera] = useState(true);
  const [presentationMode, setPresentationMode] = useState(false);
  const [playbackHop, setPlaybackHop] = useState(0);
  const [playbackDone, setPlaybackDone] = useState(false);

  const csrf = useRef('');
  const selection = useRef<string | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);

  async function call(path: string, body?: unknown, signal?: AbortSignal) {
    const response = await fetch(endpoint + '/api/v1' + path, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'include',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf.current,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = {detail: text || `HTTP ${response.status}`};
    }
    if (!response.ok) {
      if (response.status === 401) setUser(null);
      throw new Error(errorMessage(data.detail));
    }
    return data;
  }

  async function refresh() {
    setCases(await call('/cases'));
  }

  useEffect(() => {
    call('/auth/me')
      .then(u => {
        csrf.current = u.csrf;
        setUser(u);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (user) refresh().catch(e => setError(e.message));
  }, [user]);

  useEffect(() => {
    selection.current = selected;
    setActive(null);
    setDetail(null);
    setError('');
    setSelectedNode(null);
    setSelectedEdge(null);
    setFocusedFindingIdx(null);
    setIsPlaying(false);
    setReplayTrigger(0);
    setPlaybackHop(0);
    setPlaybackDone(false);
    if (!selected) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const value = await call(`/cases/${selected}`, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setActive(value);
        setCases(previous => previous.map(c => (c.id === value.id ? value : c)));
        if (['queued', 'running'].includes(value.status)) {
          timer = setTimeout(poll, 2000);
        }
      } catch (e: any) {
        if (!controller.signal.aborted) setError(e.message);
      }
    }
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [selected, pollVersion]);

  useEffect(() => {
    if (detail && detailRef.current) {
      detailRef.current.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }
  }, [detail]);

  const result = active?.result;
  const mappedGraph = useMemo(() => mapTraceToGraph(result), [result]);
  const [visibleHop, setVisibleHop] = useState<number>(0);

  useEffect(() => {
    setVisibleHop(mappedGraph.maxHop);
    setPlaybackHop(mappedGraph.maxHop);
  }, [mappedGraph.maxHop, active?.id]);

  const enterPresentation = () => {
    setPresentationMode(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  };

  const exitPresentation = () => {
    setPresentationMode(false);
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  useEffect(() => {
    if (!presentationMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitPresentation();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentationMode]);

  const focusedNodeIds = useMemo(() => {
    if (focusedFindingIdx === null || !result?.findings?.[focusedFindingIdx]) return null;
    const targetFinding = result.findings[focusedFindingIdx];
    const evSet = new Set(targetFinding.evidence_ids || []);
    const matched = new Set<string>();
    for (const edge of mappedGraph.edges) {
      if (evSet.has(edge.evidence_id)) {
        matched.add(edge.from.toLowerCase());
        matched.add(edge.to.toLowerCase());
      }
    }
    return matched.size > 0 ? matched : null;
  }, [focusedFindingIdx, result, mappedGraph.edges]);

  async function action(path: string, body?: unknown, download?: string) {
    const id = selected;
    setBusy(true);
    setError('');
    try {
      const value = await call(path, body);
      if (download) {
        const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}));
        const link = document.createElement('a');
        link.href = url;
        link.download = download;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      if (selection.current === id) setDetail(value);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const created = (id: string) => {
    setShowNewCase(false);
    setSelected(id);
    refresh().catch(e => setError(e.message));
  };

  if (!ready) {
    return (
      <main className="ix">
        <p>Checking session…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="ix login">
        <p className="eyebrow">TraceX / Investigation workspace</p>
        <h1>Sign in to your workspace</h1>
        <p>Private case access. No shared or demonstration credentials.</p>
        <form
          onSubmit={async e => {
            e.preventDefault();
            setError('');
            const f = new FormData(e.currentTarget);
            try {
              const u = await call('/auth/login', {
                username: f.get('username'),
                password: f.get('password'),
              });
              csrf.current = u.csrf;
              setUser(u);
            } catch (e: any) {
              setError(e.message);
            }
          }}
        >
          <label>
            Username
            <input name="username" autoComplete="username" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button className="primary">Sign in</button>
        </form>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </main>
    );
  }

  const isRunning = active ? ['queued', 'running'].includes(active.status) : false;
  const hasInspector = Boolean(selectedNode || selectedEdge);

  return (
    <div className="ix">
      {presentationMode && result && (
        <div className="presentation-overlay" role="region" aria-label="Full-screen 3D presentation">
          <ForensicCanvas3D
            nodes={mappedGraph.nodes}
            edges={mappedGraph.edges}
            hiddenNodeTypes={hiddenNodeTypes}
            focusedNodeIds={focusedNodeIds}
            visibleHop={visibleHop}
            selectedNodeId={selectedNode?.id || null}
            selectedEdgeId={selectedEdge?.id || null}
            onSelectNode={node => {
              setSelectedEdge(null);
              setSelectedNode(node);
            }}
            onSelectEdge={edge => {
              setSelectedNode(null);
              setSelectedEdge(edge);
            }}
            resetViewTrigger={resetViewTrigger}
            onDeselect={() => {
              setSelectedNode(null);
              setSelectedEdge(null);
            }}
            isPlaying={isPlaying}
            playbackSpeed={playbackSpeed}
            replayTrigger={replayTrigger}
            autoCamera={autoCamera}
            onUserCameraControl={() => setAutoCamera(false)}
            onPlaybackComplete={() => {
              setIsPlaying(false);
              setPlaybackDone(true);
            }}
            onHopProgress={setPlaybackHop}
            presentationMode
          />

          {(selectedNode || selectedEdge) && (
            <div className="presentation-tooltip">
              {selectedNode ? (
                <span>
                  <strong className="address">{short(selectedNode.address)}</strong> · Hop {selectedNode.hop_number} ·{' '}
                  {selectedNode.amount} {selectedNode.asset}
                  {selectedNode.exit ? ` · ${selectedNode.exit.name}` : ''}
                </span>
              ) : selectedEdge ? (
                <span>
                  <strong className="address">
                    {short(selectedEdge.from)} → {short(selectedEdge.to)}
                  </strong>{' '}
                  · Hop {selectedEdge.hop_number} · {selectedEdge.amount} {selectedEdge.asset}
                </span>
              ) : null}
              <button
                onClick={() => {
                  setSelectedNode(null);
                  setSelectedEdge(null);
                }}
              >
                <X size={14} strokeWidth={1.5} />
              </button>
            </div>
          )}

          <div className="presentation-notch">
            {playbackDone && !isPlaying ? (
              <button
                className="primary"
                onClick={() => {
                  setVisibleHop(mappedGraph.maxHop);
                  setPlaybackDone(false);
                  setAutoCamera(true);
                  setReplayTrigger(t => t + 1);
                  setIsPlaying(true);
                }}
              >
                <RotateCcw size={16} strokeWidth={1.5} />
                Replay
              </button>
            ) : (
              <button
                className="primary"
                onClick={() => {
                  if (!isPlaying && replayTrigger === 0) {
                    setVisibleHop(mappedGraph.maxHop);
                    setPlaybackDone(false);
                    setAutoCamera(true);
                    setReplayTrigger(t => t + 1);
                    setIsPlaying(true);
                  } else {
                    setIsPlaying(p => !p);
                  }
                }}
              >
                {isPlaying ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
            )}
            <span className="hop-pill">
              Hop {playbackHop} / {mappedGraph.maxHop}
            </span>
            <button
              onClick={() => {
                const order: Array<1 | 2 | 4> = [1, 2, 4];
                const idx = order.indexOf(playbackSpeed as 1 | 2 | 4);
                setPlaybackSpeed(order[(idx + 1) % order.length]);
              }}
              title="Cycle playback speed"
            >
              {playbackSpeed}x
            </button>
            <button className={autoCamera ? 'primary' : ''} onClick={() => setAutoCamera(a => !a)}>
              Cam: {autoCamera ? 'Auto' : 'Manual'}
            </button>
            <button onClick={exitPresentation} title="Exit presentation (Esc)">
              <Minimize2 size={16} strokeWidth={1.5} />
              Exit
            </button>
          </div>
        </div>
      )}

      <header>
        <div>
          <p className="eyebrow">TraceX / Forensic investigation dashboard</p>
          <h1>{active ? active.reference : 'Investigation workspace'}</h1>
        </div>
        <div className="header-meta">
          {active && (
            <span className={'mode ' + (active.mode === 'DEMONSTRATION' ? 'demo' : '')}>
              <span className="status-dot" />
              {active.mode} · {active.status.toUpperCase()}
            </span>
          )}
          <button className="primary" onClick={() => setShowNewCase(true)}>
            <Plus size={16} strokeWidth={1.5} />
            New Case
          </button>
          <button onClick={() => setShowAdminTools(v => !v)}>
            <SlidersHorizontal size={16} strokeWidth={1.5} />
            Registry &amp; Metrics
          </button>
          <span>
            {user.username} · {user.role}
          </span>
          {user.development_mode ? (
            <span className="muted">Local development</span>
          ) : (
            <button
              onClick={async () => {
                try {
                  await call('/auth/logout', {});
                  setUser(null);
                  setActive(null);
                  setCases([]);
                  setSelected(null);
                  csrf.current = '';
                } catch (e: any) {
                  setError(e.message);
                }
              }}
            >
              Sign out
            </button>
          )}
        </div>
      </header>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {showAdminTools && (
        <div className="toolbar-row">
          <details open>
            <summary>Operational measurements and integrations</summary>
            <div className="btn-row">
              <button onClick={() => action('/metrics')}>Measured run statistics</button>
              <button onClick={() => action('/integrations/status')}>Integration availability</button>
            </div>
          </details>
          <RegistryPanel api={call} onError={setError} role={user.role} />
        </div>
      )}

      {showNewCase && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Open new case">
          <div className="modal-card">
            <div className="inspection-head">
              <h2>New investigation case</h2>
              <button onClick={() => setShowNewCase(false)}>
                <X size={16} strokeWidth={1.5} />
                Close
              </button>
            </div>
            <div className="btn-row">
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError('');
                  try {
                    const c = await call('/cases', {
                      reference: 'DEMO-TOP-TIER-SCAM-2000',
                      mode: 'DEMONSTRATION',
                      chain: 'ETH',
                      tx_hash: '0x' + 'a'.repeat(64),
                      event_index: 0,
                      max_hops: 8,
                      max_nodes: 1000,
                      max_pages: 5,
                      demo_preset: 'top_tier_scam',
                    });
                    await refresh();
                    created(c.id);
                  } catch (e: any) {
                    setError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Load Top-Tier Scam Simulation (2,000+ Wallets)
              </button>
            </div>
            <ComplaintIntake api={call} onError={setError} onCreated={created} />
            <details>
              <summary>Advanced transaction input / demonstration</summary>
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  setBusy(true);
                  setError('');
                  const f = new FormData(e.currentTarget);
                  try {
                    const c = await call('/cases', {
                      reference: f.get('reference'),
                      mode,
                      chain: f.get('chain'),
                      tx_hash: mode === 'DEMONSTRATION' ? '0x' + '0'.repeat(64) : f.get('tx_hash'),
                      event_index: Number(f.get('event_index')),
                      max_hops: Number(f.get('max_hops')),
                      max_nodes: Number(f.get('max_nodes')),
                      max_pages: 5,
                      include_internal: f.get('include_internal') === 'on',
                      end_timestamp: f.get('end_time')
                        ? Math.floor(new Date(String(f.get('end_time'))).getTime() / 1000)
                        : null,
                    });
                    await refresh();
                    created(c.id);
                  } catch (e: any) {
                    setError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Reference
                  <input name="reference" required maxLength={160} />
                </label>
                <label>
                  Mode
                  <select value={mode} onChange={e => setMode(e.target.value)}>
                    <option>INVESTIGATION</option>
                    <option>DEMONSTRATION</option>
                  </select>
                </label>
                <label>
                  Chain
                  <select name="chain" key={mode}>
                    {(mode === 'DEMONSTRATION' ? ['ETH'] : ['ETH', 'POLYGON', 'BSC', 'TRON']).map(c => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                {mode === 'INVESTIGATION' ? (
                  <label>
                    Incident transaction hash
                    <input name="tx_hash" required pattern="(0x)?[a-fA-F0-9]{64}" />
                  </label>
                ) : (
                  <p className="warning">Explicit synthetic fixture. No real-world attribution.</p>
                )}
                <label>
                  Transfer event index (-1 for native transfer)
                  <input name="event_index" type="number" defaultValue={-1} min={-1} required />
                </label>
                <label>
                  Maximum downstream hops
                  <input name="max_hops" type="number" min={1} max={15} defaultValue={5} required />
                </label>
                <label>
                  Maximum addresses
                  <input name="max_nodes" type="number" min={2} max={1000} defaultValue={100} required />
                </label>
                <label>
                  End time (local; optional)
                  <input name="end_time" type="datetime-local" />
                </label>
                <label className="checkbox">
                  <input type="checkbox" name="include_internal" />
                  <span>Include supported EVM internal native transfers (requires callTracer)</span>
                </label>
                <div className="btn-row">
                  <button className="primary" disabled={busy}>
                    Queue investigation
                  </button>
                </div>
              </form>
            </details>
          </div>
        </div>
      )}

      <div className={'workspace ' + (presentationMode ? 'presentation' : '')}>
        {!presentationMode && (
          <aside>
          <div className="section-head">
            <h2>Cases</h2>
            <button onClick={() => refresh().catch(e => setError(e.message))} title="Refresh case list">
              <RefreshCw size={16} strokeWidth={1.5} />
              Refresh
            </button>
          </div>
          <div className="case-list">
            {cases.length === 0 && <p className="muted">No cases recorded yet. Click New Case to begin.</p>}
            {cases.map(c => (
              <button
                className={'case ' + (selected === c.id ? 'chosen' : '')}
                key={c.id}
                onClick={() => setSelected(c.id)}
              >
                <strong>{c.reference}</strong>
                <small>
                  {c.mode} · {c.status}
                </small>
              </button>
            ))}
          </div>

          {result && (
            <>
              <h3>Node filters</h3>
              <div className="filter-chips">
                {ALL_NODE_TYPES.map(t => {
                  const visible = !hiddenNodeTypes.has(t);
                  return (
                    <button
                      key={t}
                      className={'filter-chip ' + (visible ? 'active' : '')}
                      onClick={() =>
                        setHiddenNodeTypes(prev => {
                          const next = new Set(prev);
                          if (next.has(t)) next.delete(t);
                          else next.add(t);
                          return next;
                        })
                      }
                    >
                      <span className="legend-swatch" style={{background: NODE_COLORS[t]}} />
                      {NODE_TYPE_LABELS[t]}
                    </button>
                  );
                })}
              </div>

              <h3>Findings ({result.findings.length})</h3>
              {result.findings.length === 0 ? (
                <p className="muted">No rule findings for preserved events.</p>
              ) : (
                <div className="case-list">
                  {result.findings.map((f, idx) => (
                    <button
                      key={idx}
                      className={'case ' + (focusedFindingIdx === idx ? 'chosen' : '')}
                      onClick={() => setFocusedFindingIdx(prev => (prev === idx ? null : idx))}
                    >
                      <strong>{f.rule}</strong>
                      <small>{f.classification}</small>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </aside>
        )}

        <main>
          {detail && (
            <section ref={detailRef} className="inspection-panel" aria-live="polite">
              <div className="inspection-head">
                <h3>Inspection result</h3>
                <button onClick={() => setDetail(null)}>
                  <X size={16} strokeWidth={1.5} />
                  Close
                </button>
              </div>
              <EvidenceInspection detail={detail} />
            </section>
          )}

          {!active ? (
            <div className="empty">
              <h2>Select or open an investigation</h2>
              <p>Results appear only from a persisted case. Missing evidence stays unavailable.</p>
              <div className="btn-row">
                <button className="primary" onClick={() => setShowNewCase(true)}>
                  <Plus size={16} strokeWidth={1.5} />
                  New Case
                </button>
              </div>
            </div>
          ) : (
            <>
              {active.error && <p className="error">{active.error}</p>}

              {isRunning && (
                <section className="case-outcome" aria-live="polite">
                  <h3>Investigation running in background</h3>
                  <p>
                    {active.progress?.phase || 'Waiting for a worker'} · {active.progress?.saved_responses || 0} provider responses · {result?.edges.length || 0} transfers · slice {active.progress?.slices || 0}
                  </p>
                  {active.progress?.retry_at && (
                    <p>Next retry: {new Date(active.progress.retry_at * 1000).toLocaleTimeString()}</p>
                  )}
                  <button
                    onClick={async () => {
                      await action(`/cases/${active.id}/cancel`, {});
                      setSelected(null);
                      await refresh();
                    }}
                  >
                    Cancel investigation
                  </button>
                </section>
              )}

              {result ? (
                <>
                  {!presentationMode && (
                    <section className="kpi-grid" aria-label="Case summary metrics">
                      <div className="kpi-card">
                        <p className="kpi-label">Traced amount</p>
                        <p className="kpi-value">
                          {formatUnits(result.principal_raw, result.decimals ?? 18)}
                        </p>
                        <p className="kpi-sub">
                          {result.asset || 'native'} ({result.decimals ?? 18} decimals)
                        </p>
                      </div>
                      <div className="kpi-card">
                        <p className="kpi-label">Addresses examined</p>
                        <p className="kpi-value">{result.nodes.length}</p>
                        <p className="kpi-sub">Observed in scope</p>
                      </div>
                      <div className="kpi-card">
                        <p className="kpi-label">Observed transfers</p>
                        <p className="kpi-value">{result.edges.length}</p>
                        <p className="kpi-sub">
                          Hops {mappedGraph.minHop}–{mappedGraph.maxHop}
                        </p>
                      </div>
                      <div className="kpi-card">
                        <p className="kpi-label">Exits / Boundaries</p>
                        <p className="kpi-value">
                          {result.exits.length} / {result.boundaries.length}
                        </p>
                        <p className="kpi-sub">
                          {result.exits.length > 0 ? 'VASP reached' : 'Unresolved'}
                        </p>
                      </div>
                    </section>
                  )}

                  <div className={'graph-split ' + (hasInspector ? 'with-inspector' : '')}>
                    <div className="graph-panel">
                      <div className="graph-toolbar">
                        <div className="btn-row" style={{margin: 0}}>
                          <button
                            className={viewMode === '3D' ? 'primary' : ''}
                            onClick={() => setViewMode(v => (v === '3D' ? '2D' : '3D'))}
                          >
                            {viewMode === '3D' ? '2D View' : '3D View'}
                          </button>
                          {viewMode === '3D' && (
                            <button onClick={() => setResetViewTrigger(t => t + 1)}>
                              <RotateCcw size={16} strokeWidth={1.5} />
                              Recenter
                            </button>
                          )}
                          <button
                            disabled={busy || isRunning}
                            onClick={() =>
                              action(`/cases/${active.id}/evidence/export`, {}, `${active.mode}_${active.id}_evidence.json`)
                            }
                          >
                            <Download size={16} strokeWidth={1.5} />
                            Export
                          </button>
                          <a
                            target="_blank"
                            rel="noreferrer"
                            href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${active.id}/report.pdf`}
                          >
                            PDF Report
                          </a>
                          <a
                            target="_blank"
                            rel="noreferrer"
                            href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${active.id}/report`}
                          >
                            HTML Report
                          </a>
                        </div>
                      </div>

                      {mappedGraph.nodes.length === 0 ? (
                        <div className="empty">
                          <p>No transfers recorded for this case yet.</p>
                        </div>
                      ) : viewMode === '3D' ? (
                        <ForensicCanvas3D
                          nodes={mappedGraph.nodes}
                          edges={mappedGraph.edges}
                          hiddenNodeTypes={hiddenNodeTypes}
                          focusedNodeIds={focusedNodeIds}
                          visibleHop={visibleHop}
                          selectedNodeId={selectedNode?.id || null}
                          selectedEdgeId={selectedEdge?.id || null}
                          onSelectNode={node => {
                            setSelectedEdge(null);
                            setSelectedNode(node);
                          }}
                          onSelectEdge={edge => {
                            setSelectedNode(null);
                            setSelectedEdge(edge);
                          }}
                          resetViewTrigger={resetViewTrigger}
                          onDeselect={() => {
                            setSelectedNode(null);
                            setSelectedEdge(null);
                          }}
                          isPlaying={isPlaying}
                          playbackSpeed={playbackSpeed}
                          replayTrigger={replayTrigger}
                          autoCamera={autoCamera}
                          onUserCameraControl={() => setAutoCamera(false)}
                          onPlaybackComplete={() => {
                            setIsPlaying(false);
                            setPlaybackDone(true);
                          }}
                          onHopProgress={setPlaybackHop}
                          presentationMode={false}
                        />
                      ) : (
                        <TransferGraph
                          nodes={result.nodes}
                          edges={result.edges.filter(e => e.hop_number <= visibleHop)}
                        />
                      )}

                      {viewMode === '3D' && mappedGraph.nodes.length > 0 && (
                        <div className="replay-bar" aria-label="3D tree replay controls">
                          <button
                            className="primary"
                            onClick={() => {
                              if (!isPlaying && (replayTrigger === 0 || playbackDone)) {
                                setVisibleHop(mappedGraph.maxHop);
                                setPlaybackDone(false);
                                setAutoCamera(true);
                                setReplayTrigger(t => t + 1);
                                setIsPlaying(true);
                              } else {
                                setIsPlaying(p => !p);
                              }
                            }}
                          >
                            {isPlaying ? <Pause size={16} strokeWidth={1.5} /> : <Play size={16} strokeWidth={1.5} />}
                            {isPlaying ? 'Pause' : playbackDone ? 'Replay' : 'Play'}
                          </button>
                          <button
                            onClick={() => {
                              setVisibleHop(mappedGraph.maxHop);
                              setPlaybackDone(false);
                              setAutoCamera(true);
                              setReplayTrigger(t => t + 1);
                              setIsPlaying(true);
                            }}
                          >
                            <RotateCcw size={16} strokeWidth={1.5} />
                            Replay
                          </button>
                          <select
                            aria-label="Playback speed"
                            value={playbackSpeed}
                            onChange={e => setPlaybackSpeed(Number(e.target.value) as 0.5 | 1 | 2 | 4)}
                          >
                            <option value={0.5}>0.5x</option>
                            <option value={1}>1x</option>
                            <option value={2}>2x</option>
                            <option value={4}>4x</option>
                          </select>
                          <button
                            className={autoCamera ? 'primary' : ''}
                            onClick={() => setAutoCamera(a => !a)}
                          >
                            Auto-Camera: {autoCamera ? 'On' : 'Off'}
                          </button>
                          <button onClick={enterPresentation}>
                            <Maximize2 size={16} strokeWidth={1.5} />
                            Present
                          </button>
                        </div>
                      )}

                      {mappedGraph.maxHop > mappedGraph.minHop && (
                        <div className="hop-bar">
                          <span>
                            Hops {mappedGraph.minHop} → {visibleHop} (max {mappedGraph.maxHop})
                          </span>
                          <input
                            type="range"
                            min={mappedGraph.minHop}
                            max={mappedGraph.maxHop}
                            step={1}
                            value={visibleHop}
                            onChange={e => setVisibleHop(Number(e.target.value))}
                            aria-label="Filter visible hops"
                          />
                          <button
                            onClick={() => setVisibleHop(v => Math.max(mappedGraph.minHop, v - 1))}
                            disabled={visibleHop <= mappedGraph.minHop}
                          >
                            -1
                          </button>
                          <button
                            onClick={() => setVisibleHop(v => Math.min(mappedGraph.maxHop, v + 1))}
                            disabled={visibleHop >= mappedGraph.maxHop}
                          >
                            +1
                          </button>
                          <button
                            onClick={() => setVisibleHop(mappedGraph.maxHop)}
                            disabled={visibleHop === mappedGraph.maxHop}
                          >
                            All
                          </button>
                        </div>
                      )}
                    </div>

                    {hasInspector && (
                      <aside className="inspector-drawer" aria-label="Selected item inspector">
                        {selectedNode && (
                          <>
                            <div className="inspection-head">
                              <h4>Selected address</h4>
                              <button onClick={() => setSelectedNode(null)}>
                                <X size={16} strokeWidth={1.5} />
                              </button>
                            </div>
                            <dl>
                              <dt>Address</dt>
                              <dd className="address">{selectedNode.address}</dd>
                              <dt>Classification</dt>
                              <dd>{NODE_TYPE_LABELS[selectedNode.type]}</dd>
                              <dt>Observed hop</dt>
                              <dd>{selectedNode.hop_number}</dd>
                              <dt>Attributed inflow</dt>
                              <dd>
                                {selectedNode.amount} {selectedNode.asset} ({selectedNode.attributed_raw} raw)
                              </dd>
                              <dt>Transfers</dt>
                              <dd>
                                {selectedNode.inboundCount} in · {selectedNode.outboundCount} out
                              </dd>
                              <dt>Attribution / boundary</dt>
                              <dd>
                                {selectedNode.exit
                                  ? `${selectedNode.exit.name} (${selectedNode.exit.kind})`
                                  : selectedNode.boundary
                                  ? `${selectedNode.boundary.kind} (${selectedNode.boundary.status})`
                                  : 'Unattributed'}
                              </dd>
                            </dl>
                            {selectedNode.findings.length > 0 && (
                              <>
                                <h4>Linked findings</h4>
                                {selectedNode.findings.map((f, i) => (
                                  <p key={i} className="muted">
                                    <strong>{f.rule}:</strong> {f.explanation}
                                  </p>
                                ))}
                              </>
                            )}
                            {selectedNode.evidence_ids.length > 0 && (
                              <div className="btn-row">
                                {selectedNode.evidence_ids.map(eid => (
                                  <button key={eid} onClick={() => action(`/cases/${active.id}/evidence/${eid}`)}>
                                    Inspect {short(eid)}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )}

                        {selectedEdge && (
                          <>
                            <div className="inspection-head">
                              <h4>Selected transfer</h4>
                              <button onClick={() => setSelectedEdge(null)}>
                                <X size={16} strokeWidth={1.5} />
                              </button>
                            </div>
                            <dl>
                              <dt>From → To</dt>
                              <dd className="address">
                                {selectedEdge.from} → {selectedEdge.to}
                              </dd>
                              <dt>Hop number</dt>
                              <dd>{selectedEdge.hop_number}</dd>
                              <dt>Observed amount</dt>
                              <dd>
                                {selectedEdge.amount} ({selectedEdge.asset})
                              </dd>
                              <dt>Attributed upper bound</dt>
                              <dd>{exact(selectedEdge.attributed_raw, selectedEdge.decimals)}</dd>
                              <dt>Transaction hash</dt>
                              <dd className="address">{selectedEdge.tx_hash}</dd>
                              <dt>Timestamp</dt>
                              <dd>{new Date(selectedEdge.timestamp * 1000).toISOString()}</dd>
                            </dl>
                            <div className="btn-row">
                              <button onClick={() => action(`/cases/${active.id}/evidence/${selectedEdge.evidence_id}`)}>
                                Inspect evidence {short(selectedEdge.evidence_id)}
                              </button>
                            </div>
                          </>
                        )}
                      </aside>
                    )}
                  </div>
                </>
              ) : (
                !isRunning && (
                  <div className="empty">
                    <p>No trace result persisted yet for this case.</p>
                  </div>
                )
              )}

              <nav className="action-bar" aria-label="Case actions">
                {!isRunning && (
                  <button
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const next = await call(`/cases/${active.id}/rerun`, {});
                        created(next.id);
                      } catch (e: any) {
                        setError(e.message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <RotateCcw size={16} strokeWidth={1.5} />
                    Rerun fresh
                  </button>
                )}
                {active.progress?.paused_for_budget && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await call(`/cases/${active.id}/resume`, {});
                        setPollVersion(v => v + 1);
                      } catch (e: any) {
                        setError(e.message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    <Play size={16} strokeWidth={1.5} />
                    Resume
                  </button>
                )}
                <button onClick={() => action(`/cases/${active.id}/audit`)}>
                  <History size={16} strokeWidth={1.5} />
                  Audit history
                </button>
                <button onClick={() => action(`/cases/${active.id}/copilot/chat`, {message: 'Summarize preserved findings'})}>
                  <FileText size={16} strokeWidth={1.5} />
                  Evidence summary
                </button>
                <button
                  disabled={active.mode !== 'INVESTIGATION' || !result || isRunning}
                  onClick={() => action(`/cases/${active.id}/replay`, {})}
                >
                  <RotateCcw size={16} strokeWidth={1.5} />
                  Replay
                </button>
                <label className="file-btn">
                  <Upload size={16} strokeWidth={1.5} />
                  <span>Verify export</span>
                  <input
                    className="sr-only"
                    type="file"
                    accept="application/json"
                    onChange={async e => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      try {
                        if (f.size > 20_000_000) throw new Error('File exceeds 20 MB');
                        const bundle = JSON.parse(await f.text());
                        await action(`/cases/${active.id}/evidence/verify`, {
                          export_id: bundle.manifest.export_id,
                          manifest: bundle.manifest,
                          files: bundle.files,
                        });
                      } catch (e: any) {
                        setError(e.message);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
              </nav>

              {result && (
                <>
                  <p className="muted">{result.attribution_explanation}</p>
                  {result.limitations.length > 0 && (
                    <section className="warning">
                      <h3>Coverage and limitations</h3>
                      <ul>
                        {result.limitations.map(s => (
                          <li key={s}>{s}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {Boolean(result.stopped_branches?.length) && (
                    <details>
                      <summary>Where tracing stopped ({result.stopped_branches?.length})</summary>
                      {result.stopped_branches?.map((b: any, i: number) => (
                        <article key={i}>
                          <strong>{b.code.replaceAll('_', ' ')}</strong>
                          <p className="address">{b.address}</p>
                          <p>{b.explanation}</p>
                          {b.event_id && <small className="address">Transfer: {b.event_id}</small>}
                        </article>
                      ))}
                    </details>
                  )}

                  <details open>
                    <summary>Observed transfer ledger ({result.edges.length})</summary>
                    <div className="table">
                      <table>
                        <thead>
                          <tr>
                            <th>Hop</th>
                            <th>From → To</th>
                            <th>Observed amount / asset</th>
                            <th>Attributed upper bound</th>
                            <th>Evidence</th>
                          </tr>
                        </thead>
                        <tbody>
                          {result.edges.map(e => (
                            <tr key={e.id}>
                              <td>{e.hop_number}</td>
                              <td title={e.from + ' → ' + e.to}>
                                <span className="address">
                                  {short(e.from)} → {short(e.to)}
                                </span>
                                <small className="address" title={e.id}>
                                  Event: {e.id}
                                </small>
                                <small className="address">
                                  {short(e.tx_hash)} · {new Date(e.timestamp * 1000).toISOString()}
                                </small>
                              </td>
                              <td>
                                {e.amount}
                                <small>{e.asset}</small>
                              </td>
                              <td>{exact(e.attributed_raw, e.decimals)}</td>
                              <td>
                                <button onClick={() => action(`/cases/${active.id}/evidence/${e.evidence_id}`)}>
                                  Inspect
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>

                  <h3>Sourced off-ramps</h3>
                  {result.exits.length ? (
                    result.exits.map(x => (
                      <article key={x.id}>
                        <strong>{x.name}</strong>
                        <p className="address">{x.address}</p>
                        <p>
                          <a href={x.source} target="_blank" rel="noreferrer">
                            Attribution source
                          </a>
                        </p>
                        <p>
                          Customer identity: {x.customer_identity}. Verified {x.verified_at}.
                        </p>
                        <button
                          onClick={() =>
                            action(`/cases/${active.id}/notice-draft`, {label_id: x.id}, `${active.id}_unsigned_draft.json`)
                          }
                        >
                          Prepare unsigned request draft
                        </button>
                      </article>
                    ))
                  ) : (
                    <p className="muted">No sourced exchange endpoint established. KYC/customer identity is unavailable.</p>
                  )}
                </>
              )}

              <CaseWorkflow
                key={active.id}
                api={call}
                onError={setError}
                caseId={active.id}
                status={active.status}
                mode={active.mode}
                role={user.role}
                onCreated={created}
              />

              <details>
                <summary>Investigator annotation, evidence attachment &amp; CCTP v1 compare</summary>
                <h3>Investigator annotation</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    await action(`/cases/${active.id}/annotations`, {
                      text: f.get('text'),
                      classification: f.get('classification'),
                      evidence_ids: String(f.get('evidence_ids') || '')
                        .split(',')
                        .map(s => s.trim())
                        .filter(Boolean),
                    });
                  }}
                >
                  <label>
                    Classification
                    <select name="classification">
                      <option>observation</option>
                      <option>inference</option>
                      <option>exchange_confirmed_identity</option>
                    </select>
                  </label>
                  <label>
                    Evidence IDs (comma separated)
                    <input name="evidence_ids" />
                  </label>
                  <label>
                    Note
                    <textarea name="text" required maxLength={4000} />
                  </label>
                  <div className="btn-row">
                    <button disabled={busy}>Record annotation</button>
                  </div>
                </form>

                <h3>Attach external evidence (UTF-8 text)</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    const file = f.get('file') as File;
                    if (file.size > 5_000_000) {
                      setError('Attachment exceeds 5 MB');
                      return;
                    }
                    await action(`/cases/${active.id}/evidence/attach`, {
                      filename: file.name,
                      content: await file.text(),
                      kind: f.get('kind'),
                      source_description: f.get('source'),
                    });
                  }}
                >
                  <label>
                    Source and acquisition details
                    <textarea name="source" minLength={10} required />
                  </label>
                  <label>
                    Kind
                    <select name="kind">
                      <option>external_document</option>
                      <option>exchange_response</option>
                    </select>
                  </label>
                  <label>
                    File (UTF-8 text or JSON)
                    <input name="file" type="file" accept="text/plain,application/json" required />
                  </label>
                  <div className="btn-row">
                    <button disabled={busy}>Preserve submission</button>
                  </div>
                </form>

                <h3>Compare preserved CCTP v1 crossing</h3>
                <form
                  onSubmit={async e => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    await action(`/cases/${active.id}/bridge-links`, {
                      destination_case_id: f.get('destination_case_id'),
                      source_evidence_id: f.get('source_evidence_id'),
                      destination_evidence_id: f.get('destination_evidence_id'),
                    });
                  }}
                >
                  {['destination_case_id', 'source_evidence_id', 'destination_evidence_id'].map(n => (
                    <label key={n}>
                      {n.replaceAll('_', ' ')}
                      <input name={n} required />
                    </label>
                  ))}
                  <div className="btn-row">
                    <button disabled={busy}>Compare preserved protocol messages</button>
                  </div>
                </form>
              </details>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function TransferGraph({nodes, edges}: {nodes: string[]; edges: TraceEvent[]}) {
  const visible = nodes.slice(0, 60);
  const cols = 5;
  const colW = 200;
  const rowH = 132;
  const marginX = 110;
  const marginY = 64;
  const positions = new Map(
    visible.map((n, i) => [n, {x: marginX + (i % cols) * colW, y: marginY + Math.floor(i / cols) * rowH}]),
  );
  const svgW = marginX * 2 + (cols - 1) * colW;
  const svgH = Math.max(200, marginY + Math.ceil(Math.max(visible.length, 1) / cols) * rowH);

  return (
    <div className="graph">
      <svg
        role="img"
        aria-label="Observed transfers between case addresses"
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{minHeight: Math.min(svgH, 480)}}
      >
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="14" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#79a6bf" />
          </marker>
        </defs>
        {edges.map(e => {
          const a = positions.get(e.from);
          const b = positions.get(e.to);
          if (!a || !b) return null;
          const sameRow = Math.abs(a.y - b.y) < 1;
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          const curveLift = sameRow && dist > colW + 10 ? -48 : -24;
          const mx = (a.x + b.x) / 2;
          const my = Math.min(a.y, b.y) + curveLift;
          return (
            <path
              key={e.id}
              d={`M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`}
              stroke="#79a6bf"
              strokeWidth={1.5}
              strokeOpacity={0.75}
              fill="none"
              markerEnd="url(#arrow)"
            >
              <title>
                {e.id}: {e.amount} {e.asset}
              </title>
            </path>
          );
        })}
        {visible.map(n => {
          const p = positions.get(n)!;
          return (
            <g key={n}>
              <circle cx={p.x} cy={p.y} r={7} fill="#d1b782" stroke="#18181b" strokeWidth={2} />
              <rect x={p.x - 68} y={p.y + 14} width={136} height={20} rx={4} fill="#111113" fillOpacity={0.9} />
              <text
                x={p.x}
                y={p.y + 28}
                textAnchor="middle"
                fill="#ede8de"
                fontSize={10}
                fontFamily="JetBrains Mono, ui-monospace, monospace"
              >
                {short(n)}
              </text>
              <title>{n}</title>
            </g>
          );
        })}
      </svg>
      {nodes.length > 60 && (
        <p className="muted">Graph preview shows 60 addresses; the complete event ledger is below.</p>
      )}
    </div>
  );
}

function EvidenceInspection({detail}: {detail: any}) {
  const content = detail?.content;
  if (!content) return <pre>{JSON.stringify(detail, null, 2)}</pre>;
  const query = content.query || {};
  const receipt = content.response?.result;
  return (
    <article>
      <h4>Preserved evidence record</h4>
      <p className="address">Evidence ID: {detail.id}</p>
      <dl>
        <dt>Source</dt>
        <dd>{query.provider || content.source_description || 'Submitted or demonstration record'}</dd>
        <dt>Retrieved / submitted</dt>
        <dd>
          {content.retrieved_at || content.submitted_at
            ? new Date((content.retrieved_at || content.submitted_at) * 1000).toLocaleString()
            : 'Not recorded in this record'}
        </dd>
        <dt>Request</dt>
        <dd>{query.payload?.method || query.parameters?.action || query.public_path || content.kind || 'See original record'}</dd>
        <dt>HTTP response</dt>
        <dd>{content.status ?? 'Not applicable'} — this describes delivery, not whether a blockchain transaction succeeded.</dd>
        {receipt?.transactionHash && (
          <>
            <dt>Transaction</dt>
            <dd className="address">{receipt.transactionHash}</dd>
            <dt>On-chain execution</dt>
            <dd>{receipt.status === '0x1' ? 'Succeeded' : receipt.status === '0x0' ? 'Failed' : 'Not established by this field'}</dd>
            <dt>Block</dt>
            <dd>{receipt.blockNumber ? String(parseInt(receipt.blockNumber, 16)) : 'Unavailable'}</dd>
            <dt>Recorded event logs</dt>
            <dd>{receipt.logs?.length ?? 0}</dd>
          </>
        )}
        {content.authenticity && (
          <>
            <dt>Submission authenticity</dt>
            <dd>{content.authenticity}</dd>
          </>
        )}
      </dl>
      <p className="muted">
        This is a preserved provider response or submission. Integrity checks detect changed bytes; they do not establish ownership or prove the source is truthful.
      </p>
      <details>
        <summary>Inspect original technical record</summary>
        <pre>{JSON.stringify(detail, null, 2)}</pre>
      </details>
    </article>
  );
}

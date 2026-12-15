import {useEffect, useRef, useState} from 'react';
import {Download, FileText, History, Play, RefreshCw, RotateCcw, Upload, X} from 'lucide-react';
import './investigation.css';
import {ComplaintIntake, RegistryPanel, CaseWorkflow} from './WorkflowPanels';
import {ForensicCanvas3D} from './components/studio/ForensicCanvas3D';

type Event = {
  id: string;
  from: string;
  to: string;
  amount: string;
  raw_amount: string;
  attributed_raw: string;
  decimals: number;
  asset: string;
  tx_hash: string;
  hop_number: number;
  evidence_id: string;
  timestamp: number;
  mode: string;
};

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
  result?: {
    nodes: string[];
    edges: Event[];
    findings: any[];
    exits: any[];
    limitations: string[];
    attribution_explanation: string;
    boundaries: any[];
    stopped_branches?: any[];
    label_snapshot?: any[];
    principal_raw?: string;
    decimals?: number;
    asset?: string;
    execution_request?: {end_timestamp?: number};
  };
};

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

  const result = active?.result;
  const isRunning = active ? ['queued', 'running'].includes(active.status) : false;

  return (
    <div className="ix">
      <header>
        <div>
          <p className="eyebrow">TraceX</p>
          <h1>Investigation workspace</h1>
        </div>
        <div className="header-meta">
          <span>
            {user.username} · {user.role}
          </span>
          {user.development_mode ? (
            <span className="muted">Local development — login bypassed</span>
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

      <div className="toolbar-row">
        <details>
          <summary>Operational measurements and integrations</summary>
          <div className="btn-row">
            <button onClick={() => action('/metrics')}>Measured run statistics</button>
            <button onClick={() => action('/integrations/status')}>Integration availability</button>
          </div>
        </details>
        <RegistryPanel api={call} onError={setError} role={user.role} />
      </div>

      <div className="workspace">
        <aside>
          <div className="section-head">
            <h2>Investigations</h2>
            <button onClick={() => refresh().catch(e => setError(e.message))} title="Refresh case list">
              <RefreshCw size={16} strokeWidth={1.5} />
              Refresh
            </button>
          </div>
          <div className="case-list">
            {cases.length === 0 && <p className="muted">No cases recorded yet.</p>}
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

          <ComplaintIntake api={call} onError={setError} onCreated={created} />

          <details>
            <summary>Advanced transaction input / demonstration</summary>
            <h2>Open a case</h2>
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
                  setSelected(c.id);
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
            <p className="muted">
              Configured RPC nodes and Etherscan receive EVM queries. TronGrid receives TRON queries. Provider responses are preserved. No LLM receives case data.
            </p>
          </details>
        </aside>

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
            </div>
          ) : (
            <>
              <div className={'mode ' + (active.mode === 'DEMONSTRATION' ? 'demo' : '')}>
                <span className="status-dot" />
                <span>
                  {active.mode} · {active.status.toUpperCase()}
                </span>
              </div>
              <h2>{active.reference}</h2>
              <p className="muted mono">{active.id}</p>
              {active.error && <p className="error">{active.error}</p>}

              <div className="btn-row">
                {!isRunning && (
                  <button
                    disabled={busy}
                    title="Creates a separate run with current evidence and reviewed labels; preserves this case unchanged"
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
                    Run a fresh investigation with these details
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
                    Continue saved investigation
                  </button>
                )}
              </div>

              {isRunning && (
                <section className="case-outcome" aria-live="polite">
                  <h3>Investigation continues in the background</h3>
                  <p>
                    You can leave this page and return. Saved evidence is reused automatically when a work slice ends. Displayed paths are provisional until the run finishes.
                  </p>
                  <p>
                    {active.progress?.phase || 'Waiting for a worker'} · {active.progress?.saved_responses || 0} provider responses preserved · {result?.edges.length || 0} transfers displayed · work slice {active.progress?.slices || 0}
                  </p>
                  {active.progress?.retry_at && (
                    <p>Next provider retry: {new Date(active.progress.retry_at * 1000).toLocaleTimeString()}. No action is needed.</p>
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

              {result && (
                <section className="case-outcome">
                  <h3>
                    {isRunning
                      ? 'Following the reported funds'
                      : result.exits.length
                      ? 'Reviewed service endpoints reached'
                      : 'Exchange identification remains unresolved'}
                  </h3>
                  <p>
                    {result.edges.length} observed transfers connect {result.nodes.length} addresses in the examined scope. An address identifies a destination on the network; it does not identify a person.
                  </p>
                  {result.exits.length > 0 ? (
                    <p>
                      Reached: {result.exits.map(x => x.name).join(', ')}. Review the source evidence and paths below before taking action.
                    </p>
                  ) : (
                    <p>No reviewed exchange endpoint has been established. This does not mean the funds never reached an exchange.</p>
                  )}
                  {result.label_snapshot &&
                    result.label_snapshot.filter(x => x.chain === active.request.chain && x.kind === 'EXCHANGE').length === 0 && (
                      <p className="warning">
                        Attribution coverage is missing: this run has no reviewed exchange addresses for {active.request.chain}. An administrator needs to connect or maintain a sourced attribution registry. Tracing alone cannot supply exchange names.
                      </p>
                    )}
                  <p>
                    <strong>Next step: </strong>
                    {isRunning
                      ? 'Let the worker continue; you can return later.'
                      : active.progress?.paused_for_budget
                      ? 'Continue the saved investigation using the button above.'
                      : result.exits.length
                      ? 'Review the reached service, supporting transfers, and verified contact in the case findings.'
                      : 'Review the coverage limitations below. Missing provider access and attribution sources need administrator attention.'}
                  </p>
                </section>
              )}

              <nav className="action-bar" aria-label="Case actions">
                <button
                  disabled={busy || isRunning}
                  onClick={() => action(`/cases/${active.id}/evidence/export`, {}, `${active.mode}_${active.id}_evidence.json`)}
                >
                  <Download size={16} strokeWidth={1.5} />
                  Export evidence
                </button>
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
                  Replay preserved evidence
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
                  {result.execution_request?.end_timestamp && (
                    <p className="muted">
                      This run examines transfers up to {new Date(result.execution_request.end_timestamp * 1000).toLocaleString()}. Monitoring creates a new evidence snapshot for later activity.
                    </p>
                  )}
                  <p>{result.attribution_explanation}</p>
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
                    <details open>
                      <summary>Where tracing stopped</summary>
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

                  <h3>Observed transfer graph</h3>
                  <TraceGraphPanel
                    nodes={result.nodes}
                    edges={result.edges}
                    exits={result.exits}
                    boundaries={result.boundaries}
                    onInspectEvidence={(eid: string) => action(`/cases/${active.id}/evidence/${eid}`)}
                  />
                  <p className="muted">
                    Edges are transfers, not proof of common ownership. Amounts below are exact; no fiat conversion or account balance is inferred.
                  </p>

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
                              <button onClick={() => action(`/cases/${active.id}/evidence/${e.evidence_id}`)}>Inspect</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <h3>Observations and inferences</h3>
                  {result.findings.length ? (
                    result.findings.map((f, i) => (
                      <article key={i}>
                        <strong>
                          {f.classification} · {f.rule}
                        </strong>
                        <p>{f.explanation}</p>
                        <div className="btn-row">
                          {f.evidence_ids.map((id: string) => (
                            <button key={id} onClick={() => action(`/cases/${active.id}/evidence/${id}`)}>
                              {short(id)}
                            </button>
                          ))}
                        </div>
                      </article>
                    ))
                  ) : (
                    <p>No rule findings for the preserved events.</p>
                  )}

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
                    <p>No sourced exchange endpoint established. KYC/customer identity is unavailable.</p>
                  )}

                  {result.boundaries.length > 0 && (
                    <details>
                      <summary>Execution boundaries ({result.boundaries.length})</summary>
                      <pre>{JSON.stringify(result.boundaries, null, 2)}</pre>
                    </details>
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

              <details>
                <summary>Attach external evidence (UTF-8 text)</summary>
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
                <p className="muted">
                  Submitted evidence is not automatically authenticated. Exchange identity annotations require supervisor review.
                </p>
              </details>

              <details>
                <summary>Compare preserved CCTP v1 crossing</summary>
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
                <p className="muted">
                  Requires an operator-reviewed transmitter registry. Unsupported crossings remain unresolved; no automatic token attribution is claimed.
                </p>
              </details>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function TraceGraphPanel({
  nodes,
  edges,
  exits,
  boundaries,
  onInspectEvidence,
}: {
  nodes: string[];
  edges: Event[];
  exits: any[];
  boundaries: any[];
  onInspectEvidence: (id: string) => void;
}) {
  const maxHop = edges.length > 0 ? Math.max(...edges.map(e => e.hop_number)) : 0;
  const [viewMode, setViewMode] = useState<'3D' | '2D'>('3D');
  const [visibleHop, setVisibleHop] = useState<number>(maxHop);
  const [resetViewTrigger, setResetViewTrigger] = useState(0);
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<Event | null>(null);

  useEffect(() => {
    setVisibleHop(maxHop);
    setSelectedAddress(null);
    setSelectedEdge(null);
  }, [maxHop, nodes.length, edges.length]);

  const selectedNodeInfo = selectedAddress
    ? (() => {
        const lower = selectedAddress.toLowerCase();
        const incoming = edges.filter(e => e.to.toLowerCase() === lower);
        const outgoing = edges.filter(e => e.from.toLowerCase() === lower);
        const exitMatch = (exits || []).find(x => String(x.address || '').toLowerCase() === lower);
        const boundaryMatch = (boundaries || []).find(b => String(b.address || '').toLowerCase() === lower);
        const minHop =
          edges.length > 0 && edges[0].from.toLowerCase() === lower
            ? 0
            : incoming.length > 0
            ? Math.min(...incoming.map(e => e.hop_number + 1))
            : outgoing.length > 0
            ? Math.min(...outgoing.map(e => e.hop_number))
            : 0;
        const evidenceIds = Array.from(new Set([...incoming, ...outgoing].map(e => e.evidence_id)));
        return {incoming, outgoing, exitMatch, boundaryMatch, minHop, evidenceIds};
      })()
    : null;

  return (
    <div className="graph-panel">
      <div className="graph-toolbar">
        <div className="graph-legend">
          <span className="legend-item">
            <span className="legend-swatch" style={{background: '#e5484d'}} />
            Origin
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{background: '#79a6bf'}} />
            Observed
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{background: '#d1b782'}} />
            Boundary
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{background: '#4cc38a'}} />
            VASP Exit
          </span>
          <span className="muted">
            {nodes.length} addresses · {edges.length} transfers
          </span>
        </div>
        <div className="btn-row" style={{margin: 0}}>
          <button
            className={viewMode === '3D' ? 'primary' : ''}
            onClick={() => setViewMode(v => (v === '3D' ? '2D' : '3D'))}
          >
            {viewMode === '3D' ? 'Switch to 2D' : 'Switch to 3D'}
          </button>
          {viewMode === '3D' && (
            <button onClick={() => setResetViewTrigger(t => t + 1)}>
              <RotateCcw size={16} strokeWidth={1.5} />
              Reset camera
            </button>
          )}
        </div>
      </div>

      {viewMode === '3D' ? (
        <ForensicCanvas3D
          nodes={nodes}
          edges={edges}
          exits={exits}
          boundaries={boundaries}
          visibleHop={visibleHop}
          selectedAddress={selectedAddress}
          selectedEdgeId={selectedEdge?.id || null}
          onSelectNode={addr => {
            setSelectedEdge(null);
            setSelectedAddress(addr);
          }}
          onSelectEdge={edge => {
            setSelectedAddress(null);
            setSelectedEdge(edge);
          }}
          resetViewTrigger={resetViewTrigger}
          onDeselect={() => {
            setSelectedAddress(null);
            setSelectedEdge(null);
          }}
        />
      ) : (
        <TransferGraph nodes={nodes} edges={edges.filter(e => e.hop_number <= visibleHop)} />
      )}

      {maxHop > 0 && (
        <div className="hop-bar">
          <span>
            Hop filter: 0 → {visibleHop} (of {maxHop})
          </span>
          <input
            type="range"
            min={0}
            max={maxHop}
            step={1}
            value={visibleHop}
            onChange={e => setVisibleHop(Number(e.target.value))}
            aria-label="Filter visible hops"
          />
          <button onClick={() => setVisibleHop(maxHop)} disabled={visibleHop === maxHop}>
            Show all
          </button>
        </div>
      )}

      {selectedAddress && selectedNodeInfo && (
        <div className="graph-inspector">
          <div className="inspection-head">
            <h4>Selected address</h4>
            <button onClick={() => setSelectedAddress(null)}>
              <X size={16} strokeWidth={1.5} />
              Close
            </button>
          </div>
          <dl>
            <dt>Address</dt>
            <dd className="address">{selectedAddress}</dd>
            <dt>Observed hop</dt>
            <dd>{selectedNodeInfo.minHop}</dd>
            <dt>Observed transfers</dt>
            <dd>
              {selectedNodeInfo.incoming.length} inbound · {selectedNodeInfo.outgoing.length} outbound
            </dd>
            <dt>Attribution / status</dt>
            <dd>
              {selectedNodeInfo.exitMatch
                ? `Reviewed VASP: ${selectedNodeInfo.exitMatch.name} (${selectedNodeInfo.exitMatch.kind})`
                : selectedNodeInfo.boundaryMatch
                ? `Protocol boundary: ${selectedNodeInfo.boundaryMatch.kind}`
                : 'Unattributed address'}
            </dd>
          </dl>
          {selectedNodeInfo.evidenceIds.length > 0 && (
            <div className="btn-row">
              {selectedNodeInfo.evidenceIds.map(eid => (
                <button key={eid} onClick={() => onInspectEvidence(eid)}>
                  Inspect evidence {short(eid)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {selectedEdge && (
        <div className="graph-inspector">
          <div className="inspection-head">
            <h4>Selected transfer</h4>
            <button onClick={() => setSelectedEdge(null)}>
              <X size={16} strokeWidth={1.5} />
              Close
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
            <button onClick={() => onInspectEvidence(selectedEdge.evidence_id)}>
              Inspect evidence {short(selectedEdge.evidence_id)}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function TransferGraph({nodes, edges}: {nodes: string[]; edges: Event[]}){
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
          const label = short(n);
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
                {label}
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

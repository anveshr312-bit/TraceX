import {useEffect, useState} from 'react';

type Api = (path: string, body?: unknown) => Promise<any>;
type Props = {api: Api; onError: (s: string) => void};
const chains = ['ETH', 'POLYGON', 'BSC', 'TRON'];
const trimmed = (f: FormData, key: string) => String(f.get(key) || '').trim();
const stamp = (v: FormDataEntryValue | null) => Math.floor(new Date(String(v)).getTime() / 1000);

export function ComplaintIntake({
  api,
  onError,
  onCreated,
}: {
  api: Api;
  onError: (s: string) => void;
  onCreated: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState<any>(null);
  const [saved, setSaved] = useState<any[]>([]);
  const [hasTransaction, setHasTransaction] = useState(false);
  const [assetMode, setAssetMode] = useState('any');

  return (
    <section>
      <h2>Start from a complaint</h2>
      <p>Find transfers involving the reported wallet, then confirm the correct payment. No event index needed.</p>
      <div className="btn-row">
        <button
          className={!hasTransaction ? 'primary' : ''}
          disabled={busy}
          aria-pressed={!hasTransaction}
          onClick={() => {
            setHasTransaction(false);
            setSearch(null);
          }}
        >
          Wallet address
        </button>
        <button
          className={hasTransaction ? 'primary' : ''}
          disabled={busy}
          aria-pressed={hasTransaction}
          onClick={() => {
            setHasTransaction(true);
            setSearch(null);
          }}
        >
          Transaction hash
        </button>
      </div>

      {hasTransaction ? (
        <form
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setSearch(null);
            const f = new FormData(e.currentTarget);
            try {
              setSearch(
                await api('/complaints/from-transaction', {
                  reference: trimmed(f, 'reference'),
                  chain: f.get('chain'),
                  tx_hash: trimmed(f, 'tx'),
                }),
              );
            } catch (e: any) {
              onError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="muted">
            Paste the transaction hash. TraceX reads the recorded transfers, amounts, token contracts, and time for you.
          </p>
          <label>
            Complaint reference
            <input name="reference" required maxLength={160} />
          </label>
          <label>
            Blockchain
            <select name="chain">
              {chains.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Transaction hash
            <input name="tx" required />
          </label>
          <div className="btn-row">
            <button className="primary" disabled={busy}>
              {busy ? 'Reading transaction evidence…' : 'Find transfers in this transaction'}
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            setSearch(null);
            const f = new FormData(e.currentTarget);
            try {
              setSearch(
                await api('/complaints', {
                  reference: trimmed(f, 'reference'),
                  wallet: trimmed(f, 'wallet'),
                  chain: f.get('chain'),
                  incident_timestamp: stamp(f.get('time')),
                  window_hours: Number(f.get('window')),
                  asset: assetMode === 'contract' ? trimmed(f, 'asset') : assetMode,
                  amount: trimmed(f, 'amount') || null,
                  tx_hash: trimmed(f, 'tx') || null,
                  direction: f.get('direction'),
                }),
              );
            } catch (e: any) {
              onError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Complaint reference
            <input name="reference" maxLength={160} required />
          </label>
          <label>
            Blockchain
            <select name="chain">
              {chains.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Reported wallet address
            <input name="wallet" required />
          </label>
          <label>
            Approximate incident time (local)
            <input name="time" type="datetime-local" required />
          </label>
          <label>
            Search hours before and after
            <input name="window" type="number" min={1} max={168} defaultValue={24} required />
          </label>
          <label>
            Asset information
            <select value={assetMode} onChange={e => setAssetMode(e.target.value)}>
              <option value="any">Discover supported assets from transfers</option>
              <option value="native">Native coin only (ETH / BNB / POL / TRX)</option>
              <option value="contract">I know the token contract</option>
            </select>
          </label>
          {assetMode === 'contract' && (
            <label>
              Token contract
              <input name="asset" required />
            </label>
          )}
          <small>
            Discovery examines supported native and token transfers within provider limits. Candidates are ordered by amount agreement and closeness to the reported time; this is not a fraud score.
          </small>
          <label>
            Reported amount (optional)
            <input name="amount" inputMode="decimal" pattern="[0-9]+(\.[0-9]+)?" />
          </label>
          <label>
            Transaction reference (optional)
            <input name="tx" />
          </label>
          <label>
            Wallet&apos;s role
            <select name="direction">
              <option value="received">Received the reported payment</option>
              <option value="sent">Sent the reported payment</option>
              <option value="either">Either direction</option>
            </select>
          </label>
          <div className="btn-row">
            <button className="primary" disabled={busy}>
              {busy ? 'Looking up preserved transfer records…' : 'Find candidate transfers'}
            </button>
          </div>
        </form>
      )}

      <div className="btn-row">
        <button
          onClick={async () => {
            try {
              setSaved(await api('/complaints'));
            } catch (e: any) {
              onError(e.message);
            }
          }}
        >
          Load saved complaint searches
        </button>
        {saved.map(c => (
          <button key={c.id} onClick={() => setSearch(c)}>
            {c.payload.reference} · {c.status}
          </button>
        ))}
      </div>

      {search && (
        <section>
          <h3>Choose the incident transfer</h3>
          <p>
            {search.status} · {search.candidates.length} candidates. Amount mismatches remain visible for review.
          </p>
          {search.limitations.map((x: string) => (
            <p className="warning" key={x}>
              {x}
            </p>
          ))}
          {search.candidates.map((c: any) => (
            <article key={c.id}>
              <strong>
                {c.amount} · {c.asset}
              </strong>
              <p>{new Date(c.timestamp * 1000).toLocaleString()}</p>
              {c.seconds_from_reported_time !== undefined && (
                <small>{c.seconds_from_reported_time} seconds from reported time</small>
              )}
              <p className="address">
                {c.from} → {c.to}
              </p>
              <small>
                Reported amount: {c.reported_amount_matches === null ? 'not specified' : c.reported_amount_matches ? 'exact match' : 'different'}
              </small>
              <div className="btn-row">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const result = await api(`/complaints/${search.id}/confirm`, {
                        candidate_id: c.id,
                        max_hops: 5,
                        max_nodes: 100,
                      });
                      onCreated(result.id);
                    } catch (e: any) {
                      onError(e.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Confirm this transfer and trace
                </button>
              </div>
            </article>
          ))}
        </section>
      )}
    </section>
  );
}

export function RegistryPanel({api, onError, role}: Props & {role: string}) {
  const [rows, setRows] = useState<any[]>([]);
  const [history, setHistory] = useState<any>(null);
  const [editing, setEditing] = useState<any>(null);
  const [preview, setPreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setRows(await api('/registry'));
  }

  return (
    <details className="registry-panel">
      <summary>Reviewed VASP / address registry</summary>
      <p className="muted">
        Only sourced, human-reviewed attribution is used. Historical versions remain available; registry inclusion does not identify customers.
      </p>
      <div className="btn-row">
        <button onClick={() => refresh().catch(e => onError(e.message))}>Load registry</button>
        {role === 'ADMIN' && <button onClick={() => setEditing({})}>Add reviewed address</button>}
        {role === 'ADMIN' && (
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api('/registry/seed-starter', {});
                await refresh();
              } catch (e: any) {
                onError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Seed starter reviewed registry
          </button>
        )}
      </div>

      {rows.map(r => (
        <article key={r.id}>
          <strong>
            {r.name} · {r.chain} · {r.eligibility || r.details.status || 'legacy'}
          </strong>
          <p className="address">{r.address}</p>
          <p>
            <a href={r.source} target="_blank" rel="noreferrer">
              Attribution source
            </a>
          </p>
          <p>
            Verified: {r.verified_at} · review due: {r.details.review_due_at || 'not set'} · contact: {r.contact_review_status} · {r.details.jurisdiction}
          </p>
          <div className="btn-row">
            <button
              onClick={async () => {
                try {
                  setHistory(await api('/registry/history?label_id=' + encodeURIComponent(r.id)));
                } catch (e: any) {
                  onError(e.message);
                }
              }}
            >
              Version history
            </button>
            {role === 'ADMIN' && <button onClick={() => setEditing({...r, ...r.details})}>Edit / revoke</button>}
          </div>
        </article>
      ))}

      {role === 'ADMIN' && editing && (
        <form
          key={editing.id || 'new'}
          onSubmit={async e => {
            e.preventDefault();
            setBusy(true);
            try {
              await api('/labels', Object.fromEntries(new FormData(e.currentTarget)));
              setEditing(null);
              await refresh();
            } catch (e: any) {
              onError(e.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Chain
            <select name="chain" defaultValue={editing.chain || 'ETH'}>
              {chains.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Kind
            <select name="kind" defaultValue={editing.kind || 'EXCHANGE'}>
              <option>EXCHANGE</option>
              <option>BRIDGE</option>
              <option>MIXER</option>
            </select>
          </label>
          {['address', 'name', 'source', 'jurisdiction', 'compliance_contact', 'contact_source'].map(n => (
            <label key={n}>
              {n.replaceAll('_', ' ')}
              <input name={n} defaultValue={editing[n] || ''} required type={n.includes('source') ? 'url' : 'text'} />
            </label>
          ))}
          {['verified_at', 'contact_verified_at', 'review_due_at'].map(n => (
            <label key={n}>
              {n.replaceAll('_', ' ')}
              <input name={n} type="date" defaultValue={editing[n] || ''} required />
            </label>
          ))}
          <label>
            Confidence basis
            <textarea name="confidence_basis" defaultValue={editing.confidence_basis || ''} minLength={10} required />
          </label>
          <label>
            Supporting evidence / source excerpt and acquisition details
            <textarea name="supporting_evidence" minLength={20} defaultValue={editing.supporting_evidence || ''} required />
          </label>
          <label>
            Registry status
            <select name="status" defaultValue={editing.status || 'active'}>
              <option value="active">Active — reviewed</option>
              <option value="revoked">Revoked — exclude from new traces</option>
            </select>
          </label>
          <div className="btn-row">
            <button className="primary" disabled={busy}>
              Save reviewed version
            </button>
            <button type="button" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {role === 'ADMIN' && (
        <details>
          <summary>Import reviewed attribution records</summary>
          <p className="muted">
            Upload a JSON array using the same fields as the editor. A preview changes no labels. Review every source and contact before approving; TraceX does not authenticate uploaded claims.
          </p>
          <form
            onSubmit={async e => {
              e.preventDefault();
              setBusy(true);
              setPreview(null);
              try {
                const f = new FormData(e.currentTarget);
                const file = f.get('file') as File;
                if (file.size > 2_000_000) throw new Error('Import exceeds 2 MB');
                const records = JSON.parse(await file.text());
                setPreview(await api('/registry/imports', {records, source_description: f.get('source')}));
              } catch (e: any) {
                onError(e.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              JSON records
              <input name="file" type="file" accept="application/json" required />
            </label>
            <label>
              Source and acquisition details
              <textarea name="source" minLength={20} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Preview import</button>
            </div>
          </form>
          {preview && (
            <article>
              <p>{preview.warning}</p>
              <p>
                {preview.records.length} records; {preview.updates_existing.length} existing addresses will receive a new reviewed version.
              </p>
              <details>
                <summary>Inspect every proposed record</summary>
                <pre>{JSON.stringify(preview.records, null, 2)}</pre>
              </details>
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  setBusy(true);
                  try {
                    const f = new FormData(e.currentTarget);
                    await api(`/registry/imports/${preview.id}/approve`, {review_note: f.get('note')});
                    setPreview(null);
                    await refresh();
                  } catch (e: any) {
                    onError(e.message);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <label>
                  Review findings and verification performed
                  <textarea name="note" minLength={20} required />
                </label>
                <div className="btn-row">
                  <button className="primary" disabled={busy}>
                    Approve reviewed import
                  </button>
                </div>
              </form>
            </article>
          )}
        </details>
      )}
      {history && <pre>{JSON.stringify(history, null, 2)}</pre>}
    </details>
  );
}

export function CaseWorkflow({
  api,
  onError,
  caseId,
  status,
  mode,
  role,
  onCreated,
}: Props & {caseId: string; status: string; mode: string; role: string; onCreated: (id: string) => void}) {
  const [protocols, setProtocols] = useState<any>(null);
  const [discovery, setDiscovery] = useState<any>(null);
  const [workflow, setWorkflow] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [purgePreview, setPurgePreview] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const [w, a] = await Promise.all([api(`/cases/${caseId}/workflow`), api(`/cases/${caseId}/alerts`)]);
        if (alive) {
          setWorkflow(w);
          setAlerts(a);
        }
      } catch (e: any) {
        if (alive) onError(e.message);
      }
    }
    load();
    const timer = setInterval(load, 10000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [caseId]);

  useEffect(() => {
    let alive = true;
    setDiscovery(null);
    if (['partial', 'completed'].includes(status)) {
      api(`/cases/${caseId}/discovery`)
        .then(d => {
          if (alive) setDiscovery(d);
        })
        .catch(e => {
          if (alive) onError(e.message);
        });
    }
    return () => {
      alive = false;
    };
  }, [caseId, status]);

  useEffect(() => {
    let alive = true;
    setProtocols(null);
    if (mode === 'INVESTIGATION' && ['partial', 'completed'].includes(status)) {
      api(`/cases/${caseId}/protocol-candidates`)
        .then(value => {
          if (alive) setProtocols(value);
        })
        .catch(e => {
          if (alive) onError(e.message);
        });
    }
    return () => {
      alive = false;
    };
  }, [caseId, status, mode]);

  async function act(path: string, payload: unknown) {
    setBusy(true);
    try {
      const value = await api(`/cases/${caseId}` + path, payload);
      setWorkflow(await api(`/cases/${caseId}/workflow`));
      return value;
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="case-workflow">
      <h3>VASP discovery and next steps</h3>
      {discovery ? (
        <>
          <p>{discovery.definition}</p>
          <p className="warning">{discovery.warning}</p>
          {discovery.endpoints.length === 0 && <p>No reviewed VASP endpoint established in this scope.</p>}
          {discovery.endpoints.map((x: any) => (
            <article key={x.id}>
              <strong>
                {x.name} · {x.amount} {x.asset}
              </strong>
              <p>
                Nearest reached path: {x.minimum_hops} downstream steps. Attribution version: {x.details.version_id || 'legacy snapshot'}.
              </p>
              {x.paths.map((p: any, i: number) => (
                <p className="address" key={i}>
                  {p.addresses.join(' → ')}
                  <br />
                  {p.amount} · evidence: {p.evidence_ids.join(', ')}
                </p>
              ))}
            </article>
          ))}
          <ul>
            {discovery.recommendations.map((r: any, i: number) => (
              <li key={i}>{r.text}</li>
            ))}
          </ul>
          <div className="btn-row">
            <a target="_blank" rel="noreferrer" href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${caseId}/report`}>
              Open printable investigation report
            </a>
            <a target="_blank" rel="noreferrer" href={(import.meta.env.VITE_API_URL || '') + `/api/v1/cases/${caseId}/report.pdf`}>
              Download static PDF report (pending legal review)
            </a>
          </div>
        </>
      ) : (
        <p className="muted">Discovery results appear when tracing finishes.</p>
      )}

      {mode === 'INVESTIGATION' && (
        <>
          <h3>Monitor this incident</h3>
          <p>
            Confirmed-data polling preserves each follow-up as a separate case. Notifications appear here; no external messages are sent. Existing hop/page limits still apply.
          </p>
          <p className="muted">{workflow?.watch?.enabled ? 'Monitoring enabled' : 'Monitoring paused / not enabled'}</p>
          <form
            onSubmit={async e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              await act('/watch', {enabled: true, interval: Number(f.get('interval'))});
            }}
          >
            <label>
              Check interval (seconds)
              <input name="interval" type="number" min={60} max={86400} defaultValue={300} />
            </label>
            <div className="btn-row">
              <button disabled={busy || !discovery}>Enable monitoring</button>
              <button
                type="button"
                disabled={busy || !workflow?.watch}
                onClick={() => act('/watch', {enabled: false, interval: workflow?.watch?.interval || 300})}
              >
                Pause monitoring
              </button>
              {workflow?.watch?.last_case_id && (
                <button type="button" onClick={() => onCreated(workflow.watch.last_case_id)}>
                  Open latest monitoring run
                </button>
              )}
            </div>
          </form>

          {alerts.map(a => (
            <article key={a.id}>
              <strong>{a.kind.replaceAll('_', ' ')}</strong>
              <p>{new Date(a.created * 1000).toLocaleString()}</p>
              <pre>{JSON.stringify(a.payload, null, 2)}</pre>
              {a.acknowledged_by ? (
                <small>Acknowledged by {a.acknowledged_by}</small>
              ) : (
                <button
                  onClick={async () => {
                    await act(`/alerts/${a.id}/acknowledge`, {});
                    setAlerts(await api(`/cases/${caseId}/alerts`));
                  }}
                >
                  Acknowledge
                </button>
              )}
            </article>
          ))}

          {protocols && (
            <section>
              <h3>Detected supported protocol continuations</h3>
              <p>{protocols.scope}</p>
              {protocols.candidates.length === 0 && (
                <p>No supported crossing established from the available evidence and protocol registry.</p>
              )}
              {protocols.candidates.map((p: any, i: number) => (
                <article key={i}>
                  <strong>{p.proof.protocol}</strong>
                  <p>Output asset: {p.proof.asset}</p>
                  <p>Attributed output cap (base units): {p.proof.root_attributed_raw}</p>
                  <p>{p.proof.method}</p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={async () => {
                      const next = await act(
                        p.kind === 'swap' ? '/continue-swap' : '/continue-bridge',
                        p.kind === 'swap'
                          ? {event_id: p.event_id}
                          : {
                              destination_case_id: p.destination_case_id,
                              source_evidence_id: p.source_evidence_id,
                              destination_evidence_id: p.destination_evidence_id,
                            },
                      );
                      if (next) onCreated(next.id);
                    }}
                  >
                    Continue with verified protocol evidence
                  </button>
                </article>
              ))}
              {protocols.unresolved.map((p: any, i: number) => (
                <p className="warning" key={i}>
                  {p.reason} · {p.event_id}
                </p>
              ))}
              {protocols.limitations.map((p: string) => (
                <p key={p}>{p}</p>
              ))}
              <p className="muted">{protocols.warning}</p>
            </section>
          )}

          <details>
            <summary>Advanced protocol proof references (continue case)</summary>
            <p className="muted">
              Requires preserved evidence and an operator-reviewed protocol registry. Ambiguous or unsupported movements are rejected. Continuations retain separate asset accounting.
            </p>
            <form
              onSubmit={async e => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                const value = await act('/continue-swap', {event_id: f.get('event_id')});
                if (value) onCreated(value.id);
              }}
            >
              <label>
                Input transfer event ID from evidence ledger
                <input name="event_id" required />
              </label>
              <div className="btn-row">
                <button disabled={busy}>Verify direct v2 swap and continue</button>
              </div>
            </form>
            <form
              onSubmit={async e => {
                e.preventDefault();
                const value = await act('/continue-bridge', Object.fromEntries(new FormData(e.currentTarget)));
                if (value) onCreated(value.id);
              }}
            >
              {['destination_case_id', 'source_evidence_id', 'destination_evidence_id'].map(n => (
                <label key={n}>
                  {n.replaceAll('_', ' ')}
                  <input name={n} required />
                </label>
              ))}
              <div className="btn-row">
                <button disabled={busy}>Verify CCTP v1 burn/mint and continue</button>
              </div>
            </form>
          </details>
        </>
      )}

      {['ADMIN', 'SUPERVISOR'].includes(role) && (
        <details>
          <summary>Supervisor review and assignment</summary>
          <form
            onSubmit={async e => {
              e.preventDefault();
              await act('/assign', Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <label>
              Assign to provisioned username
              <input name="username" required />
            </label>
            <label>
              Reason
              <textarea name="reason" minLength={10} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Assign case</button>
            </div>
          </form>
          <form
            onSubmit={async e => {
              e.preventDefault();
              await act('/review', Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <label>
              Decision
              <select name="decision">
                <option value="approved_for_followup">Approved for follow-up</option>
                <option value="changes_requested">Changes requested</option>
                <option value="inconclusive">Inconclusive</option>
              </select>
            </label>
            <label>
              Review note
              <textarea name="note" minLength={10} required />
            </label>
            <div className="btn-row">
              <button disabled={busy || !discovery}>Record review of this result</button>
            </div>
          </form>
          {workflow?.reviews.map((r: any, i: number) => (
            <p key={i}>
              {r.actor}: {r.decision} — {r.note}
            </p>
          ))}
        </details>
      )}

      {role === 'ADMIN' && (
        <details>
          <summary>Admin retention and purge controls</summary>
          <p className="muted">
            Cases are held by default. Release retention hold before previewing or purging a completed case.
          </p>
          <form
            onSubmit={async e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              await act('/retention', {hold: f.get('hold') === 'true', reason: f.get('reason')});
            }}
          >
            <label>
              Retention hold
              <select name="hold" defaultValue="true">
                <option value="true">Hold — prevent purge</option>
                <option value="false">Release — eligible for purge</option>
              </select>
            </label>
            <label>
              Retention decision reason
              <textarea name="reason" minLength={15} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Update retention hold</button>
            </div>
          </form>
          <form
            onSubmit={async e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const res = await act('/purge', {
                confirm_case_id: f.get('confirm_case_id'),
                reason: f.get('reason'),
                dry_run: f.get('dry_run') === 'true',
              });
              if (res) setPurgePreview(res);
            }}
          >
            <label>
              Confirm case ID ({caseId})
              <input name="confirm_case_id" required />
            </label>
            <label>
              Purge mode
              <select name="dry_run" defaultValue="true">
                <option value="true">Dry run preview (safe)</option>
                <option value="false">Permanent delete</option>
              </select>
            </label>
            <label>
              Purge reason
              <textarea name="reason" minLength={15} required />
            </label>
            <div className="btn-row">
              <button disabled={busy}>Run purge check</button>
            </div>
          </form>
          {purgePreview && <pre>{JSON.stringify(purgePreview, null, 2)}</pre>}
        </details>
      )}
    </section>
  );
}

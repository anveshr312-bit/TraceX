import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ApiError, apiClient } from '../api/client';
import type {
  AuditEntry,
  AuthUser,
  CaseRecord,
  RegistryLabel,
} from '../types/forensics';
import { truncateHex } from '../utils/formatters';

function formatAuditTimestamp(ts: unknown): string {
  if (ts === null || ts === undefined || ts === '') return '—';
  try {
    if (typeof ts === 'number') {
      if (!Number.isFinite(ts)) return '—';
      const ms = ts > 1e12 ? ts : ts * 1000;
      const d = new Date(ms);
      if (Number.isNaN(d.getTime())) return '—';
      return d.toISOString().slice(0, 19).replace('T', ' ');
    }
    const str = String(ts).trim();
    if (!str) return '—';
    const num = Number(str);
    if (Number.isFinite(num) && /^\d+(\.\d+)?$/.test(str)) {
      const ms = num > 1e12 ? num : num * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 19).replace('T', ' ');
      }
    }
    return str.slice(0, 19).replace('T', ' ') || '—';
  } catch {
    return '—';
  }
}

interface AdminToolsModalProps {
  open: boolean;
  user: AuthUser;
  activeCase: CaseRecord | null;
  onClose: () => void;
  onCaseUpdated: (updated: CaseRecord) => void;
}

export function AdminToolsModal({
  open,
  user,
  activeCase,
  onClose,
  onCaseUpdated,
}: AdminToolsModalProps) {
  const [tab, setTab] = useState<'case' | 'registry'>('case');
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [registryLabels, setRegistryLabels] = useState<RegistryLabel[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [regAddress, setRegAddress] = useState('');
  const [regName, setRegName] = useState('');
  const [regKind, setRegKind] = useState<'EXCHANGE' | 'BRIDGE' | 'MIXER'>('EXCHANGE');
  const [regSource, setRegSource] = useState('Operator Reviewed');

  const [selectedBoundary, setSelectedBoundary] = useState('');

  useEffect(() => {
    if (!open) return;
    setFeedback(null);
    setError(null);
    if (activeCase?.result?.boundaries?.[0]) {
      setSelectedBoundary(activeCase.result.boundaries[0].address);
    } else {
      setSelectedBoundary('');
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeCase?.id]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [labels, audit] = await Promise.all([
        apiClient.listRegistry().catch(() => []),
        activeCase ? apiClient.getCaseAudit(activeCase.id).catch(() => []) : Promise.resolve([]),
      ]);
      setRegistryLabels(Array.isArray(labels) ? labels : []);
      setAuditEntries(Array.isArray(audit) ? audit : []);
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  const isAdmin = (user?.role || '').toUpperCase() === 'ADMIN';

  const runCaseAction = async (label: string, fn: () => Promise<CaseRecord>) => {
    setError(null);
    setFeedback(null);
    setLoading(true);
    try {
      const updated = await fn();
      onCaseUpdated(updated);
      if (activeCase) {
        const audit = await apiClient.getCaseAudit(activeCase.id).catch(() => []);
        setAuditEntries(Array.isArray(audit) ? audit : []);
      }
      setFeedback(`${label} completed.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : `${label} failed.`);
    } finally {
      setLoading(false);
    }
  };

  const handleSeedStarter = async () => {
    setError(null);
    setFeedback(null);
    setLoading(true);
    try {
      const res = await apiClient.seedStarterRegistry();
      setRegistryLabels(Array.isArray(res?.labels) ? res.labels : []);
      setFeedback(`Seeded ${res?.seeded ?? 0} starter reviewed registry entries.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Failed to seed starter registry.');
    } finally {
      setLoading(false);
    }
  };

  const handleAddLabel = async (e: FormEvent) => {
    e.preventDefault();
    if (!regAddress.trim() || !regName.trim()) {
      setError('Address and label name are required.');
      return;
    }
    setError(null);
    setFeedback(null);
    setLoading(true);
    try {
      const created = await apiClient.addRegistryLabel({
        address: regAddress.trim(),
        name: regName.trim(),
        kind: regKind,
        source: regSource.trim() || 'Operator Reviewed',
      });
      setRegistryLabels((prev) => [created, ...prev]);
      setRegAddress('');
      setRegName('');
      setFeedback('Registry label added.');
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Failed to add registry label.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--text)]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-tools-title"
    >
      <div className="w-full max-w-[700px] max-h-[85vh] bg-[var(--background)] border border-[var(--border-strong)] rounded-[20px] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-4 flex-wrap">
            <h2 id="admin-tools-title" className="font-display text-[17px] font-bold text-[var(--text)]">
              Admin & Tools
            </h2>
            <div className="flex items-center gap-1 bg-[var(--background)] p-1 rounded-full border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setTab('case')}
                className={`px-3 py-1 text-[12px] font-semibold rounded-full cursor-pointer transition-colors ${
                  tab === 'case'
                    ? 'bg-[var(--text)] text-[var(--background)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                Case Operations & Audit
              </button>
              <button
                type="button"
                onClick={() => setTab('registry')}
                className={`px-3 py-1 text-[12px] font-semibold rounded-full cursor-pointer transition-colors ${
                  tab === 'registry'
                    ? 'bg-[var(--text)] text-[var(--background)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                Reviewed Registry
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin tools"
            className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[12.5px]">
          {feedback && (
            <div className="px-3.5 py-2.5 rounded-[12px] bg-[var(--surface-hover)] border border-[var(--primary)] text-[var(--text)] font-medium">
              {feedback}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-[12px] bg-[var(--surface-accent)] border border-[var(--accent-deep)] text-[var(--text)] font-medium"
            >
              {error}
            </div>
          )}

          {tab === 'case' ? (
            <>
              {!activeCase ? (
                <p className="text-[var(--text-muted)]">Select an active case to run operations.</p>
              ) : (
                <>
                  <div className="bg-[var(--surface-card)] border border-[var(--border-subtle)] rounded-[14px] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--text)]">
                        Active Case: <span className="font-numeric">{activeCase.reference}</span>
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--accent)] text-[var(--text)] text-[11px] font-semibold">
                        {activeCase.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          runCaseAction('Replay Evidence', () =>
                            apiClient.replayCase(activeCase.id)
                          )
                        }
                        className="h-8 px-3.5 rounded-[9px] bg-[var(--background)] hover:bg-[var(--surface-hover)] border border-[var(--border-strong)] text-[var(--text)] font-semibold cursor-pointer"
                      >
                        Replay Evidence
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          runCaseAction('Resume Case', () =>
                            apiClient.resumeCase(activeCase.id)
                          )
                        }
                        className="h-8 px-3.5 rounded-[9px] bg-[var(--background)] hover:bg-[var(--surface-hover)] border border-[var(--border-strong)] text-[var(--text)] font-semibold cursor-pointer"
                      >
                        Resume Trace
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          runCaseAction('Cancel Case', () =>
                            apiClient.cancelCase(activeCase.id)
                          )
                        }
                        className="h-8 px-3.5 rounded-[9px] bg-[var(--surface-accent)] hover:brightness-95 border border-[var(--accent-deep)] text-[var(--text)] font-semibold cursor-pointer"
                      >
                        Cancel Trace
                      </button>
                    </div>

                    <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Boundary address for continuation"
                        value={selectedBoundary}
                        onChange={(e) => setSelectedBoundary(e.target.value)}
                        className="flex-1 min-w-[200px] h-9 px-3 rounded-[9px] bg-[var(--background)] border border-[var(--border-strong)] font-numeric text-[12px] text-[var(--text)]"
                      >
                        {activeCase.result?.boundaries?.length ? (
                          activeCase.result.boundaries.map((b) => (
                            <option key={b.address} value={b.address}>
                              {b.kind}: {truncateHex(b.address, 10, 6)}
                            </option>
                          ))
                        ) : (
                          <option value="">No unresolved boundaries</option>
                        )}
                      </select>
                      <button
                        type="button"
                        disabled={loading || !activeCase.result?.boundaries?.length}
                        onClick={() =>
                          runCaseAction('Bridge/Swap Continuation', () =>
                            apiClient.continueCase(activeCase.id, {
                              boundary_address: selectedBoundary || undefined,
                            })
                          )
                        }
                        className="h-9 px-3.5 rounded-[9px] bg-[var(--primary)] hover:brightness-95 disabled:opacity-45 text-[var(--text)] font-semibold cursor-pointer"
                      >
                        Bridge / Swap Continuation
                      </button>
                    </div>
                  </div>

                  <div>
                    <h3 className="font-display text-[14px] font-bold text-[var(--text)] mb-2">
                      Audit History ({auditEntries.length})
                    </h3>
                    {auditEntries.length === 0 ? (
                      <p className="text-[var(--text-muted)]">No audit entries returned for this case.</p>
                    ) : (
                      <div className="border border-[var(--border-subtle)] rounded-[14px] overflow-hidden">
                        <table className="w-full text-left border-collapse">
                          <thead className="bg-[var(--surface-card)] text-[var(--text-muted)] text-[11.5px]">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Timestamp</th>
                              <th className="px-3 py-2 font-semibold">Actor</th>
                              <th className="px-3 py-2 font-semibold">Action</th>
                              <th className="px-3 py-2 font-semibold">Details</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--background)]">
                            {(Array.isArray(auditEntries) ? auditEntries : []).map((entry, idx) => (
                              <tr key={entry?.id || idx} className="text-[11.5px]">
                                <td className="px-3 py-2 font-numeric text-[var(--text-muted)] whitespace-nowrap">
                                  {formatAuditTimestamp(entry?.timestamp)}
                                </td>
                                <td className="px-3 py-2 text-[var(--text)] font-medium">{String(entry?.actor || '—')}</td>
                                <td className="px-3 py-2 font-numeric font-semibold text-[var(--primary-deep)]">
                                  {String(entry?.action || '—')}
                                </td>
                                <td className="px-3 py-2 text-[var(--text-muted)] break-all max-w-[260px]">
                                  {typeof entry?.details === 'string'
                                    ? entry.details
                                    : entry?.details
                                    ? JSON.stringify(entry.details)
                                    : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              {isAdmin && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--primary)] text-[var(--text)] rounded-[14px] p-4">
                  <div>
                    <div className="font-display font-bold text-[14px]">Starter Reviewed Registry</div>
                    <div className="text-[12px] opacity-85">
                      Populate baseline reviewed exchange and bridge attributions.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleSeedStarter}
                    className="h-9 px-3.5 rounded-[9px] bg-[var(--text)] text-[var(--background)] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Seed Starter Reviewed Registry
                  </button>
                </div>
              )}

              <form
                onSubmit={handleAddLabel}
                className="bg-[var(--surface-card)] border border-[var(--border-subtle)] rounded-[14px] p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-2"
              >
                <input
                  type="text"
                  value={regAddress}
                  onChange={(e) => setRegAddress(e.target.value)}
                  placeholder="Address (0x...)"
                  aria-label="Registry address"
                  className="sm:col-span-2 h-9 px-3 rounded-[9px] bg-[var(--background)] border border-[var(--border-strong)] font-numeric text-[12px] text-[var(--text)] placeholder-[var(--text-subtle)]"
                />
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Entity name"
                  aria-label="Entity name"
                  className="h-9 px-3 rounded-[9px] bg-[var(--background)] border border-[var(--border-strong)] text-[12px] text-[var(--text)] placeholder-[var(--text-subtle)]"
                />
                <div className="flex gap-1.5">
                  <select
                    aria-label="Entity kind"
                    value={regKind}
                    onChange={(e) =>
                      setRegKind(e.target.value as 'EXCHANGE' | 'BRIDGE' | 'MIXER')
                    }
                    className="flex-1 h-9 px-2 rounded-[9px] bg-[var(--background)] border border-[var(--border-strong)] text-[11.5px] text-[var(--text)]"
                  >
                    <option value="EXCHANGE">EXCHANGE</option>
                    <option value="BRIDGE">BRIDGE</option>
                    <option value="MIXER">MIXER</option>
                  </select>
                  <button
                    type="submit"
                    disabled={loading}
                    className="h-9 px-3.5 rounded-[9px] bg-[var(--accent)] hover:brightness-95 text-[var(--text)] font-semibold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
                <input
                  type="text"
                  value={regSource}
                  onChange={(e) => setRegSource(e.target.value)}
                  placeholder="Attribution source"
                  aria-label="Attribution source"
                  className="sm:col-span-4 h-9 px-3 rounded-[9px] bg-[var(--background)] border border-[var(--border-strong)] text-[12px] text-[var(--text)] placeholder-[var(--text-subtle)]"
                />
              </form>

              <div className="border border-[var(--border-subtle)] rounded-[14px] overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[var(--surface-card)] text-[var(--text-muted)] text-[11.5px]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Address</th>
                      <th className="px-3 py-2 font-semibold">Entity</th>
                      <th className="px-3 py-2 font-semibold">Kind</th>
                      <th className="px-3 py-2 font-semibold">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] bg-[var(--background)]">
                    {!Array.isArray(registryLabels) || registryLabels.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-[var(--text-muted)]">
                          No reviewed registry labels loaded.
                        </td>
                      </tr>
                    ) : (
                      registryLabels.map((item, idx) => (
                        <tr key={item?.id || `${item?.address || 'addr'}-${idx}`} className="text-[11.5px]">
                          <td className="px-3 py-2 font-numeric text-[var(--text)]">
                            {truncateHex(item?.address || '', 10, 6)}
                          </td>
                          <td className="px-3 py-2 text-[var(--text)] font-medium">{item?.name || '—'}</td>
                          <td className="px-3 py-2 text-[var(--primary-deep)] font-semibold">{item?.kind || '—'}</td>
                          <td className="px-3 py-2 text-[var(--text-muted)]">{item?.source || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

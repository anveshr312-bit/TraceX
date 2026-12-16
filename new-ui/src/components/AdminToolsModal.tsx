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

  // Add registry label form
  const [regAddress, setRegAddress] = useState('');
  const [regName, setRegName] = useState('');
  const [regKind, setRegKind] = useState<'EXCHANGE' | 'BRIDGE' | 'MIXER'>('EXCHANGE');
  const [regSource, setRegSource] = useState('Operator Reviewed');

  // Bridge continuation boundary selector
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
      setRegistryLabels(labels);
      setAuditEntries(audit);
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  const isAdmin = user.role.toUpperCase() === 'ADMIN';

  const runCaseAction = async (
    label: string,
    fn: () => Promise<CaseRecord>
  ) => {
    setError(null);
    setFeedback(null);
    setLoading(true);
    try {
      const updated = await fn();
      onCaseUpdated(updated);
      if (activeCase) {
        const audit = await apiClient.getCaseAudit(activeCase.id).catch(() => []);
        setAuditEntries(audit);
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
      setRegistryLabels(res.labels);
      setFeedback(`Seeded ${res.seeded} starter reviewed registry entries.`);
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
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-tools-title"
    >
      <div className="w-full max-w-[680px] max-h-[85vh] bg-[#202735] border border-[#303949] rounded-[6px] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#303949] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4">
            <h2 id="admin-tools-title" className="text-[14px] font-semibold text-[#E1E6EF]">
              Admin & Tools
            </h2>
            <div className="flex items-center gap-1 bg-[#191F2B] p-0.5 rounded-[4px] border border-[#303949]">
              <button
                type="button"
                onClick={() => setTab('case')}
                className={`px-3 py-1 text-[12px] font-medium rounded-[3px] cursor-pointer ${
                  tab === 'case'
                    ? 'bg-[#293343] text-[#E1E6EF]'
                    : 'text-[#929DAF] hover:text-[#E1E6EF]'
                }`}
              >
                Case Operations & Audit
              </button>
              <button
                type="button"
                onClick={() => setTab('registry')}
                className={`px-3 py-1 text-[12px] font-medium rounded-[3px] cursor-pointer ${
                  tab === 'registry'
                    ? 'bg-[#293343] text-[#E1E6EF]'
                    : 'text-[#929DAF] hover:text-[#E1E6EF]'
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
            className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[12px]">
          {feedback && (
            <div className="px-3 py-2 rounded-[4px] bg-[#A0C65B]/15 border border-[#A0C65B]/35 text-[#A0C65B]">
              {feedback}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="px-3 py-2 rounded-[4px] bg-[#D47777]/15 border border-[#D47777]/35 text-[#D47777]"
            >
              {error}
            </div>
          )}

          {tab === 'case' ? (
            <>
              {!activeCase ? (
                <p className="text-[#929DAF]">Select an active case to run operations.</p>
              ) : (
                <>
                  <div className="bg-[#191F2B] border border-[#303949] rounded-[4px] p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#E1E6EF]">
                        Active Case: <span className="font-mono-tabular">{activeCase.reference}</span>
                      </span>
                      <span className="text-[#929DAF]">{activeCase.status}</span>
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
                        className="h-8 px-3 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[#E1E6EF] font-medium cursor-pointer"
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
                        className="h-8 px-3 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[#E1E6EF] font-medium cursor-pointer"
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
                        className="h-8 px-3 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[#D47777] font-medium cursor-pointer"
                      >
                        Cancel Trace
                      </button>
                    </div>

                    {/* Bridge / Swap Continuation */}
                    <div className="pt-3 border-t border-[#303949] flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Boundary address for continuation"
                        value={selectedBoundary}
                        onChange={(e) => setSelectedBoundary(e.target.value)}
                        className="flex-1 min-w-[200px] h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] font-mono-tabular text-[11px] text-[#E1E6EF]"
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
                        className="h-8 px-3 rounded-[4px] bg-[#009DFF] hover:bg-[#19a8ff] disabled:opacity-45 text-[#151A24] font-semibold cursor-pointer"
                      >
                        Bridge / Swap Continuation
                      </button>
                    </div>
                  </div>

                  {/* Audit History */}
                  <div>
                    <h3 className="text-[12px] font-semibold text-[#E1E6EF] mb-2">
                      Audit History ({auditEntries.length})
                    </h3>
                    {auditEntries.length === 0 ? (
                      <p className="text-[#8995A7]">No audit entries returned for this case.</p>
                    ) : (
                      <div className="border border-[#303949] rounded-[4px] overflow-hidden">
                        <table className="w-full text-left border-collapse">
                          <thead className="bg-[#191F2B] text-[#929DAF] text-[11px]">
                            <tr>
                              <th className="px-3 py-2 font-medium">Timestamp</th>
                              <th className="px-3 py-2 font-medium">Actor</th>
                              <th className="px-3 py-2 font-medium">Action</th>
                              <th className="px-3 py-2 font-medium">Details</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#303949] bg-[#151A24]">
                            {auditEntries.map((entry) => (
                              <tr key={entry.id} className="text-[11px]">
                                <td className="px-3 py-2 font-mono-tabular text-[#929DAF] whitespace-nowrap">
                                  {String(entry.timestamp).slice(0, 19).replace('T', ' ')}
                                </td>
                                <td className="px-3 py-2 text-[#E1E6EF]">{entry.actor}</td>
                                <td className="px-3 py-2 font-mono-tabular text-[#009DFF]">
                                  {entry.action}
                                </td>
                                <td className="px-3 py-2 text-[#929DAF]">{entry.details}</td>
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
                <div className="flex items-center justify-between bg-[#191F2B] border border-[#303949] rounded-[4px] p-3">
                  <div>
                    <div className="font-semibold text-[#E1E6EF]">Starter Reviewed Registry</div>
                    <div className="text-[11px] text-[#929DAF]">
                      Populate baseline reviewed exchange and bridge attributions.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleSeedStarter}
                    className="h-8 px-3 rounded-[4px] bg-[#009DFF] hover:bg-[#19a8ff] text-[#151A24] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Seed Starter Reviewed Registry
                  </button>
                </div>
              )}

              <form
                onSubmit={handleAddLabel}
                className="bg-[#191F2B] border border-[#303949] rounded-[4px] p-3 grid grid-cols-1 sm:grid-cols-4 gap-2"
              >
                <input
                  type="text"
                  value={regAddress}
                  onChange={(e) => setRegAddress(e.target.value)}
                  placeholder="Address (0x...)"
                  aria-label="Registry address"
                  className="sm:col-span-2 h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] font-mono-tabular text-[11px] text-[#E1E6EF] placeholder-[#8995A7]"
                />
                <input
                  type="text"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Entity name"
                  aria-label="Entity name"
                  className="h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] text-[12px] text-[#E1E6EF] placeholder-[#8995A7]"
                />
                <div className="flex gap-1.5">
                  <select
                    aria-label="Entity kind"
                    value={regKind}
                    onChange={(e) =>
                      setRegKind(e.target.value as 'EXCHANGE' | 'BRIDGE' | 'MIXER')
                    }
                    className="flex-1 h-8 px-2 rounded-[4px] bg-[#151A24] border border-[#303949] text-[11px] text-[#E1E6EF]"
                  >
                    <option value="EXCHANGE">EXCHANGE</option>
                    <option value="BRIDGE">BRIDGE</option>
                    <option value="MIXER">MIXER</option>
                  </select>
                  <button
                    type="submit"
                    disabled={loading}
                    className="h-8 px-3 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[#E1E6EF] font-medium cursor-pointer"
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
                  className="sm:col-span-4 h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] text-[11px] text-[#E1E6EF] placeholder-[#8995A7]"
                />
              </form>

              <div className="border border-[#303949] rounded-[4px] overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#191F2B] text-[#929DAF] text-[11px]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Address</th>
                      <th className="px-3 py-2 font-medium">Entity</th>
                      <th className="px-3 py-2 font-medium">Kind</th>
                      <th className="px-3 py-2 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#303949] bg-[#151A24]">
                    {registryLabels.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-[#8995A7]">
                          No reviewed registry labels loaded.
                        </td>
                      </tr>
                    ) : (
                      registryLabels.map((item, idx) => (
                        <tr key={item.id || `${item.address}-${idx}`} className="text-[11px]">
                          <td className="px-3 py-2 font-mono-tabular text-[#E1E6EF]">
                            {truncateHex(item.address, 10, 6)}
                          </td>
                          <td className="px-3 py-2 text-[#E1E6EF]">{item.name}</td>
                          <td className="px-3 py-2 text-[#929DAF]">{item.kind}</td>
                          <td className="px-3 py-2 text-[#929DAF]">{item.source}</td>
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

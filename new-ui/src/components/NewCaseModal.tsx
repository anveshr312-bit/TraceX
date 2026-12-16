import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { ApiError, apiClient } from '../api/client';
import type { CaseRecord, SupportedChain } from '../types/forensics';
import { isTransactionHash } from '../utils/formatters';

interface NewCaseModalProps {
  open: boolean;
  onClose: () => void;
  onCaseCreated: (created: CaseRecord) => void;
}

const CHAINS: SupportedChain[] = ['ETH', 'POLYGON', 'BSC', 'TRON'];

export function NewCaseModal({ open, onClose, onCaseCreated }: NewCaseModalProps) {
  const [chain, setChain] = useState<SupportedChain>('ETH');
  const [targetInput, setTargetInput] = useState('');
  const [reference, setReference] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [eventIndex, setEventIndex] = useState('0');
  const [maxHops, setMaxHops] = useState('4');
  const [maxNodes, setMaxNodes] = useState('250');
  const [endTimestamp, setEndTimestamp] = useState('');
  const [includeInternal, setIncludeInternal] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const parseAdvancedOptions = () => {
    const parsedEventIndex = Number.parseInt(eventIndex, 10);
    const parsedMaxHops = Number.parseInt(maxHops, 10);
    const parsedMaxNodes = Number.parseInt(maxNodes, 10);
    let parsedEndTs: number | undefined;

    if (endTimestamp.trim()) {
      const numeric = Number(endTimestamp.trim());
      if (Number.isFinite(numeric) && numeric > 0) {
        parsedEndTs = Math.floor(numeric);
      } else {
        const ms = Date.parse(endTimestamp.trim());
        if (!Number.isNaN(ms)) parsedEndTs = Math.floor(ms / 1000);
      }
    }

    return {
      event_index: Number.isFinite(parsedEventIndex) ? parsedEventIndex : undefined,
      max_hops: Number.isFinite(parsedMaxHops) ? parsedMaxHops : undefined,
      max_nodes: Number.isFinite(parsedMaxNodes) ? parsedMaxNodes : undefined,
      end_timestamp: parsedEndTs,
      include_internal: includeInternal,
    };
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedTarget = targetInput.trim();
    const cleanedRef = reference.trim();

    if (!cleanedTarget) {
      setError('Enter a transaction hash or wallet address.');
      return;
    }
    if (!cleanedRef) {
      setError('Enter a case reference.');
      return;
    }

    setError(null);
    setSubmitting(true);
    const adv = parseAdvancedOptions();

    try {
      let created: CaseRecord;
      if (isTransactionHash(cleanedTarget)) {
        const complaint = await apiClient.fromTransaction({
          chain,
          tx_hash: cleanedTarget,
          event_index: adv.event_index,
          reference: cleanedRef,
        });
        created = await apiClient.confirmComplaint({
          complaint_id: complaint.complaint_id || complaint.id,
          candidate_id: complaint.candidates?.[0]?.id,
          chain,
          tx_hash: cleanedTarget,
          reference: cleanedRef,
          event_index: adv.event_index,
          max_hops: adv.max_hops,
          max_nodes: adv.max_nodes,
          end_timestamp: adv.end_timestamp,
          include_internal: adv.include_internal,
        });
      } else {
        created = await apiClient.createCase({
          chain,
          address: cleanedTarget,
          reference: cleanedRef,
          mode: 'INVESTIGATION',
          ...adv,
        });
      }

      onCaseCreated(created);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail || 'Failed to create case.');
      } else {
        setError('Unable to submit new case.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoadDemo = async () => {
    setError(null);
    setLoadingDemo(true);
    try {
      const demoRef =
        reference.trim() || `DEMO-SCAM-${String(Math.floor(Date.now() / 1000) % 10000)}`;
      const created = await apiClient.createCase({
        chain,
        reference: demoRef,
        mode: 'DEMONSTRATION',
        tx_hash: '0x' + 'a'.repeat(64),
        event_index: 0,
        max_hops: 8,
        max_nodes: 1000,
        demo_preset: 'top_tier_scam',
      });
      onCaseCreated(created);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail || 'Failed to create demonstration case.');
      } else {
        setError('Unable to create demonstration case.');
      }
    } finally {
      setLoadingDemo(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--text)]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-case-title"
    >
      <div className="w-full max-w-[470px] bg-[var(--background)] border border-[var(--border-strong)] rounded-[20px] overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between bg-[var(--surface-card)]">
          <h2 id="new-case-title" className="font-display text-[17px] font-bold text-[var(--text)]">
            New Forensic Case
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new case dialog"
            className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4" noValidate>
          <div>
            <label
              htmlFor="case-chain"
              className="block text-[12px] font-semibold text-[var(--text)] mb-1.5"
            >
              Chain
            </label>
            <select
              id="case-chain"
              value={chain}
              onChange={(e) => setChain(e.target.value as SupportedChain)}
              className="w-full h-10 px-3 rounded-[10px] bg-[var(--surface-card)] border border-[var(--border-strong)] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--primary)]"
            >
              {CHAINS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="case-target"
              className="block text-[12px] font-semibold text-[var(--text)] mb-1.5"
            >
              Transaction Hash or Wallet Address
            </label>
            <input
              id="case-target"
              type="text"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder="0x... transaction hash or wallet address"
              className="w-full h-10 px-3 rounded-[10px] bg-[var(--surface-card)] border border-[var(--border-strong)] text-[12.5px] font-numeric text-[var(--text)] placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          <div>
            <label
              htmlFor="case-reference"
              className="block text-[12px] font-semibold text-[var(--text)] mb-1.5"
            >
              Case Reference
            </label>
            <input
              id="case-reference"
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="CASE-2026-041"
              className="w-full h-10 px-3 rounded-[10px] bg-[var(--surface-card)] border border-[var(--border-strong)] text-[13px] font-numeric text-[var(--text)] placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          {/* Collapsed Advanced Options */}
          <div className="border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span>Advanced Options</span>
            </button>

            {showAdvanced && (
              <div className="mt-3 grid grid-cols-2 gap-3 bg-[var(--surface-card)] border border-[var(--border-subtle)] rounded-[12px] p-3.5">
                <div>
                  <label htmlFor="adv-event-index" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                    event_index
                  </label>
                  <input
                    id="adv-event-index"
                    type="number"
                    min={0}
                    value={eventIndex}
                    onChange={(e) => setEventIndex(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[8px] bg-[var(--background)] border border-[var(--border-strong)] text-[12px] font-numeric text-[var(--text)]"
                  />
                </div>
                <div>
                  <label htmlFor="adv-max-hops" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                    max_hops
                  </label>
                  <input
                    id="adv-max-hops"
                    type="number"
                    min={1}
                    max={12}
                    value={maxHops}
                    onChange={(e) => setMaxHops(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[8px] bg-[var(--background)] border border-[var(--border-strong)] text-[12px] font-numeric text-[var(--text)]"
                  />
                </div>
                <div>
                  <label htmlFor="adv-max-nodes" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                    max_nodes
                  </label>
                  <input
                    id="adv-max-nodes"
                    type="number"
                    min={10}
                    max={5000}
                    value={maxNodes}
                    onChange={(e) => setMaxNodes(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[8px] bg-[var(--background)] border border-[var(--border-strong)] text-[12px] font-numeric text-[var(--text)]"
                  />
                </div>
                <div>
                  <label htmlFor="adv-end-ts" className="block text-[11px] font-medium text-[var(--text-muted)] mb-1">
                    end_timestamp
                  </label>
                  <input
                    id="adv-end-ts"
                    type="text"
                    value={endTimestamp}
                    onChange={(e) => setEndTimestamp(e.target.value)}
                    placeholder="Unix or ISO"
                    className="w-full h-8 px-2.5 rounded-[8px] bg-[var(--background)] border border-[var(--border-strong)] text-[12px] font-numeric text-[var(--text)] placeholder-[var(--text-subtle)]"
                  />
                </div>
                <label className="col-span-2 flex items-center gap-2 text-[12px] text-[var(--text)] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={includeInternal}
                    onChange={(e) => setIncludeInternal(e.target.checked)}
                    className="rounded border-[var(--border-strong)]"
                  />
                  <span>include_internal</span>
                </label>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="text-[12px] text-[var(--text)] bg-[var(--surface-accent)] border border-[var(--accent-deep)] rounded-[10px] px-3 py-2"
            >
              {error}
            </div>
          )}

          <div className="pt-1 flex flex-col gap-2">
            <button
              type="submit"
              disabled={submitting || loadingDemo}
              className="w-full h-10 rounded-[10px] bg-[var(--primary)] hover:brightness-95 disabled:opacity-60 text-[var(--text)] text-[13px] font-semibold transition-all cursor-pointer"
            >
              {submitting ? 'Creating Case…' : 'Start Investigation Trace'}
            </button>

            <button
              type="button"
              disabled={submitting || loadingDemo}
              onClick={handleLoadDemo}
              className="w-full h-10 rounded-[10px] bg-[var(--accent)] hover:brightness-95 disabled:opacity-60 text-[var(--text)] text-[12.5px] font-semibold transition-all cursor-pointer"
            >
              {loadingDemo
                ? 'Generating 2,000+ Wallet Demo…'
                : 'Load 2,000+ Wallet Scam Demo'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

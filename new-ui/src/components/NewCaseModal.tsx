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
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-case-title"
    >
      <div className="w-full max-w-[460px] bg-[#202735] border border-[#303949] rounded-[6px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#303949] flex items-center justify-between">
          <h2 id="new-case-title" className="text-[14px] font-semibold text-[#E1E6EF]">
            New Forensic Case
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new case dialog"
            className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4" noValidate>
          <div>
            <label
              htmlFor="case-chain"
              className="block text-[12px] font-medium text-[#E1E6EF] mb-1.5"
            >
              Chain
            </label>
            <select
              id="case-chain"
              value={chain}
              onChange={(e) => setChain(e.target.value as SupportedChain)}
              className="w-full h-9 px-3 rounded-[4px] bg-[#151A24] border border-[#303949] text-[13px] text-[#E1E6EF] focus:outline-none focus:border-[#009DFF]"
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
              className="block text-[12px] font-medium text-[#E1E6EF] mb-1.5"
            >
              Transaction Hash or Wallet Address
            </label>
            <input
              id="case-target"
              type="text"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              placeholder="0x... transaction hash or wallet address"
              className="w-full h-9 px-3 rounded-[4px] bg-[#151A24] border border-[#303949] text-[12px] font-mono-tabular text-[#E1E6EF] placeholder-[#8995A7] focus:outline-none focus:border-[#009DFF]"
            />
          </div>

          <div>
            <label
              htmlFor="case-reference"
              className="block text-[12px] font-medium text-[#E1E6EF] mb-1.5"
            >
              Case Reference
            </label>
            <input
              id="case-reference"
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="CASE-2026-041"
              className="w-full h-9 px-3 rounded-[4px] bg-[#151A24] border border-[#303949] text-[13px] font-mono-tabular text-[#E1E6EF] placeholder-[#8995A7] focus:outline-none focus:border-[#009DFF]"
            />
          </div>

          {/* Collapsed Advanced Options */}
          <div className="border-t border-[#303949] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#929DAF] hover:text-[#E1E6EF] cursor-pointer"
            >
              {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              <span>Advanced Options</span>
            </button>

            {showAdvanced && (
              <div className="mt-3 grid grid-cols-2 gap-3 bg-[#191F2B] border border-[#303949] rounded-[4px] p-3">
                <div>
                  <label htmlFor="adv-event-index" className="block text-[11px] text-[#929DAF] mb-1">
                    event_index
                  </label>
                  <input
                    id="adv-event-index"
                    type="number"
                    min={0}
                    value={eventIndex}
                    onChange={(e) => setEventIndex(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] text-[12px] font-mono-tabular text-[#E1E6EF]"
                  />
                </div>
                <div>
                  <label htmlFor="adv-max-hops" className="block text-[11px] text-[#929DAF] mb-1">
                    max_hops
                  </label>
                  <input
                    id="adv-max-hops"
                    type="number"
                    min={1}
                    max={12}
                    value={maxHops}
                    onChange={(e) => setMaxHops(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] text-[12px] font-mono-tabular text-[#E1E6EF]"
                  />
                </div>
                <div>
                  <label htmlFor="adv-max-nodes" className="block text-[11px] text-[#929DAF] mb-1">
                    max_nodes
                  </label>
                  <input
                    id="adv-max-nodes"
                    type="number"
                    min={10}
                    max={5000}
                    value={maxNodes}
                    onChange={(e) => setMaxNodes(e.target.value)}
                    className="w-full h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] text-[12px] font-mono-tabular text-[#E1E6EF]"
                  />
                </div>
                <div>
                  <label htmlFor="adv-end-ts" className="block text-[11px] text-[#929DAF] mb-1">
                    end_timestamp
                  </label>
                  <input
                    id="adv-end-ts"
                    type="text"
                    value={endTimestamp}
                    onChange={(e) => setEndTimestamp(e.target.value)}
                    placeholder="Unix or ISO"
                    className="w-full h-8 px-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] text-[12px] font-mono-tabular text-[#E1E6EF] placeholder-[#8995A7]"
                  />
                </div>
                <label className="col-span-2 flex items-center gap-2 text-[12px] text-[#E1E6EF] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={includeInternal}
                    onChange={(e) => setIncludeInternal(e.target.checked)}
                    className="rounded border-[#303949] bg-[#151A24]"
                  />
                  <span>include_internal</span>
                </label>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="text-[12px] text-[#D47777] bg-[#D47777]/10 border border-[#D47777]/30 rounded-[4px] px-3 py-2"
            >
              {error}
            </div>
          )}

          <div className="pt-2 flex flex-col gap-2">
            <button
              type="submit"
              disabled={submitting || loadingDemo}
              className="w-full h-9 rounded-[4px] bg-[#009DFF] hover:bg-[#19a8ff] disabled:opacity-60 text-[#151A24] text-[13px] font-semibold transition-colors cursor-pointer"
            >
              {submitting ? 'Creating Case…' : 'Start Investigation Trace'}
            </button>

            <button
              type="button"
              disabled={submitting || loadingDemo}
              onClick={handleLoadDemo}
              className="w-full h-9 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] disabled:opacity-60 border border-[#303949] text-[#E1E6EF] text-[12px] font-medium transition-colors cursor-pointer"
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

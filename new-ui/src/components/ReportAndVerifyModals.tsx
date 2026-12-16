import { useState, type ChangeEvent, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { ApiError, apiClient } from '../api/client';
import type { EvidenceVerifyResponse } from '../types/forensics';

interface HtmlReportModalProps {
  open: boolean;
  html: string;
  caseReference: string;
  onClose: () => void;
}

export function HtmlReportModal({
  open,
  html,
  caseReference,
  onClose,
}: HtmlReportModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--text)]/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="html-report-title"
    >
      <div className="w-full max-w-[900px] h-[82vh] bg-[var(--background)] border border-[var(--border-strong)] rounded-[20px] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] flex items-center justify-between shrink-0">
          <h2 id="html-report-title" className="font-display text-[17px] font-bold text-[var(--text)]">
            Forensic Report — <span className="font-numeric">{caseReference}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report viewer"
            className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        <iframe
          title={`Forensic report for ${caseReference}`}
          srcDoc={html}
          sandbox=""
          className="flex-1 w-full bg-[var(--background)] border-0"
        />
      </div>
    </div>
  );
}

interface VerifyEvidenceModalProps {
  open: boolean;
  caseId: string | null;
  caseReference: string;
  onClose: () => void;
}

export function VerifyEvidenceModal({
  open,
  caseId,
  caseReference,
  onClose,
}: VerifyEvidenceModalProps) {
  const [rawJson, setRawJson] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<EvidenceVerifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open || !caseId) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawJson(text);
    setResult(null);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rawJson.trim()) {
      setError('Select an exported evidence JSON file or paste its contents.');
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      setError('Input is not valid JSON.');
      return;
    }

    setError(null);
    setVerifying(true);
    try {
      const res = await apiClient.verifyEvidence(caseId, parsed);
      setResult(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.detail : 'Verification request failed.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--text)]/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-evidence-title"
    >
      <div className="w-full max-w-[520px] bg-[var(--background)] border border-[var(--border-strong)] rounded-[20px] overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--surface-card)] flex items-center justify-between">
          <h2 id="verify-evidence-title" className="font-display text-[17px] font-bold text-[var(--text)]">
            Verify Evidence File — <span className="font-numeric">{caseReference}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verify evidence dialog"
            className="w-8 h-8 inline-flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer"
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-[12.5px]">
          <div>
            <label
              htmlFor="evidence-file-input"
              className="block text-[12px] font-semibold text-[var(--text)] mb-1.5"
            >
              Evidence JSON File
            </label>
            <input
              id="evidence-file-input"
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="block w-full text-[12px] text-[var(--text-muted)] file:mr-3 file:py-1.5 file:px-3.5 file:rounded-[9px] file:border file:border-[var(--border-strong)] file:bg-[var(--surface-card)] file:text-[var(--text)] file:font-semibold file:text-[12px] file:cursor-pointer"
            />
          </div>

          <div>
            <label
              htmlFor="evidence-json-text"
              className="block text-[12px] font-semibold text-[var(--text)] mb-1.5"
            >
              Or Paste Evidence JSON
            </label>
            <textarea
              id="evidence-json-text"
              rows={6}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder='{"case_id": "...", "sha256": "..."}'
              className="w-full p-3 rounded-[10px] bg-[var(--surface-card)] border border-[var(--border-strong)] font-numeric text-[12px] text-[var(--text)] placeholder-[var(--text-subtle)] focus:outline-none focus:border-[var(--primary)]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-[10px] bg-[var(--surface-accent)] border border-[var(--accent-deep)] text-[var(--text)] font-medium"
            >
              {error}
            </div>
          )}

          {result && (
            <div
              className={`p-3.5 rounded-[12px] border ${
                result.valid
                  ? 'bg-[var(--surface-hover)] border-[var(--primary)] text-[var(--text)]'
                  : 'bg-[var(--surface-accent)] border-[var(--accent-deep)] text-[var(--text)]'
              }`}
            >
              <div className="font-display font-bold text-[14px]">
                {result.valid ? 'Evidence Verified' : 'Verification Failed'}
              </div>
              {result.message && <div className="mt-1">{result.message}</div>}
              {result.digest && (
                <div className="mt-1 font-numeric text-[11px] text-[var(--text-muted)] break-all">
                  Digest: {result.digest}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-[9px] bg-[var(--surface-card)] hover:bg-[var(--surface-hover)] border border-[var(--border-strong)] text-[var(--text)] font-semibold cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={verifying}
              className="h-9 px-4 rounded-[9px] bg-[var(--primary)] hover:brightness-95 disabled:opacity-60 text-[var(--text)] font-semibold cursor-pointer"
            >
              {verifying ? 'Verifying…' : 'Verify Evidence'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

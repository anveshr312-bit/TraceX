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
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="html-report-title"
    >
      <div className="w-full max-w-[900px] h-[82vh] bg-[#202735] border border-[#303949] rounded-[6px] flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-[#303949] flex items-center justify-between shrink-0">
          <h2 id="html-report-title" className="text-[14px] font-semibold text-[#E1E6EF]">
            Forensic Report — <span className="font-mono-tabular">{caseReference}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report viewer"
            className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>
        <iframe
          title={`Forensic report for ${caseReference}`}
          srcDoc={html}
          sandbox=""
          className="flex-1 w-full bg-[#151A24] border-0"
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
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-evidence-title"
    >
      <div className="w-full max-w-[520px] bg-[#202735] border border-[#303949] rounded-[6px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#303949] flex items-center justify-between">
          <h2 id="verify-evidence-title" className="text-[14px] font-semibold text-[#E1E6EF]">
            Verify Evidence File — <span className="font-mono-tabular">{caseReference}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close verify evidence dialog"
            className="w-7 h-7 inline-flex items-center justify-center rounded-[4px] text-[#929DAF] hover:text-[#E1E6EF] hover:bg-[#293343] cursor-pointer"
          >
            <X size={16} strokeWidth={1.6} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-[12px]">
          <div>
            <label
              htmlFor="evidence-file-input"
              className="block text-[12px] font-medium text-[#E1E6EF] mb-1.5"
            >
              Evidence JSON File
            </label>
            <input
              id="evidence-file-input"
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="block w-full text-[12px] text-[#929DAF] file:mr-3 file:py-1.5 file:px-3 file:rounded-[4px] file:border file:border-[#303949] file:bg-[#242D3B] file:text-[#E1E6EF] file:text-[12px] file:cursor-pointer"
            />
          </div>

          <div>
            <label
              htmlFor="evidence-json-text"
              className="block text-[12px] font-medium text-[#E1E6EF] mb-1.5"
            >
              Or Paste Evidence JSON
            </label>
            <textarea
              id="evidence-json-text"
              rows={6}
              value={rawJson}
              onChange={(e) => setRawJson(e.target.value)}
              placeholder='{"case_id": "...", "sha256": "..."}'
              className="w-full p-2.5 rounded-[4px] bg-[#151A24] border border-[#303949] font-mono-tabular text-[11px] text-[#E1E6EF] placeholder-[#8995A7] focus:outline-none focus:border-[#009DFF]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="px-3 py-2 rounded-[4px] bg-[#D47777]/15 border border-[#D47777]/35 text-[#D47777]"
            >
              {error}
            </div>
          )}

          {result && (
            <div
              className={`p-3 rounded-[4px] border ${
                result.valid
                  ? 'bg-[#A0C65B]/15 border-[#A0C65B]/35 text-[#A0C65B]'
                  : 'bg-[#D47777]/15 border-[#D47777]/35 text-[#D47777]'
              }`}
            >
              <div className="font-semibold">
                {result.valid ? 'Evidence Verified' : 'Verification Failed'}
              </div>
              {result.message && <div className="mt-1 text-[#E1E6EF]">{result.message}</div>}
              {result.digest && (
                <div className="mt-1 font-mono-tabular text-[11px] text-[#929DAF] break-all">
                  Digest: {result.digest}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded-[4px] bg-[#242D3B] hover:bg-[#293343] border border-[#303949] text-[#E1E6EF] cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={verifying}
              className="h-8 px-4 rounded-[4px] bg-[#009DFF] hover:bg-[#19a8ff] disabled:opacity-60 text-[#151A24] font-semibold cursor-pointer"
            >
              {verifying ? 'Verifying…' : 'Verify Evidence'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

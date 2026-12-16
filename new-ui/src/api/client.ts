import type {
  AuditEntry,
  AuthMeResponse,
  CaseRecord,
  ComplaintFromTxResponse,
  CreateCasePayload,
  EvidenceVerifyResponse,
  RegistryLabel,
} from '../types/forensics';

const API_BASE = '/api/v1';

// Stored strictly in memory (never localStorage/sessionStorage)
let inMemoryCsrfToken: string | null = null;
let inMemorySandboxSession: string | null = null;

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

function withSandboxSessionHeader(headers: Headers): Headers {
  if (inMemorySandboxSession) {
    headers.set('X-TraceX-Session', inMemorySandboxSession);
  }
  return headers;
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.detail = message;
  }
}

async function parseErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  if (!text) return `Request failed (${res.status})`;
  try {
    const parsed = JSON.parse(text) as { detail?: string; error?: string; message?: string };
    return parsed.detail || parsed.error || parsed.message || `Request failed (${res.status})`;
  } catch {
    return text.slice(0, 200);
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {}
): Promise<{ data: T; headers: Headers }> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  withSandboxSessionHeader(headers);

  if (method !== 'GET' && method !== 'HEAD' && inMemoryCsrfToken) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    const msg = await parseErrorMessage(res);
    throw new ApiError(res.status, msg);
  }

  const data = (await res.json()) as T;
  return { data, headers: res.headers };
}

export const apiClient = {
  async getMe(): Promise<{ user: AuthMeResponse; isLocalSandbox: boolean }> {
    const headers = withSandboxSessionHeader(new Headers());
    const res = await fetch(`${API_BASE}/auth/me`, {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    const isLocalSandbox = res.headers.get('X-TraceX-Local-Sandbox') === 'true';
    if (!res.ok) {
      const msg = await parseErrorMessage(res);
      const err = new ApiError(res.status, msg);
      (err as ApiError & { isLocalSandbox?: boolean }).isLocalSandbox = isLocalSandbox;
      throw err;
    }
    const data = (await res.json()) as AuthMeResponse;
    const token = data.csrf || data.csrf_token || data.csrfToken || null;
    if (token) {
      setCsrfToken(token);
    }
    if (data.sandbox_session) {
      inMemorySandboxSession = data.sandbox_session;
    }
    return { user: data, isLocalSandbox: isLocalSandbox || Boolean(data.development_mode || data.local_sandbox) };
  },

  async login(username: string, password: string): Promise<AuthMeResponse> {
    const { data } = await requestJson<AuthMeResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    const token = data.csrf || data.csrf_token || data.csrfToken || null;
    setCsrfToken(token);
    inMemorySandboxSession = data.sandbox_session || null;
    return data;
  },

  async logout(): Promise<void> {
    try {
      await requestJson('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } finally {
      setCsrfToken(null);
      inMemorySandboxSession = null;
    }
  },

  async listCases(): Promise<CaseRecord[]> {
    const { data } = await requestJson<CaseRecord[] | { cases: CaseRecord[] }>('/cases');
    if (Array.isArray(data)) return data;
    return data.cases ?? [];
  },

  async getCase(caseId: string): Promise<CaseRecord> {
    const { data } = await requestJson<CaseRecord>(`/cases/${encodeURIComponent(caseId)}`);
    return data;
  },

  async createCase(payload: CreateCasePayload): Promise<CaseRecord> {
    const body = {
      reference: payload.reference,
      mode: payload.mode || 'INVESTIGATION',
      chain: payload.chain,
      tx_hash: payload.tx_hash || (payload.mode === 'DEMONSTRATION' ? '0x' + '0'.repeat(64) : ''),
      event_index: payload.event_index ?? -1,
      max_hops: payload.max_hops ?? 5,
      max_nodes: payload.max_nodes ?? 100,
      max_pages: 5,
      end_timestamp: payload.end_timestamp ?? null,
      include_internal: payload.include_internal ?? false,
      ...(payload.demo_preset ? { demo_preset: payload.demo_preset } : {}),
    };
    const { data } = await requestJson<CaseRecord>('/cases', {
      method: 'POST',
      body: JSON.stringify(body),
    });
    return data;
  },

  async fromTransaction(payload: {
    chain: string;
    tx_hash: string;
    event_index?: number;
    reference?: string;
  }): Promise<ComplaintFromTxResponse> {
    const { data } = await requestJson<ComplaintFromTxResponse>('/complaints/from-transaction', {
      method: 'POST',
      body: JSON.stringify({
        reference: payload.reference || `TX-${payload.tx_hash.slice(0, 10)}`,
        chain: payload.chain,
        tx_hash: payload.tx_hash,
      }),
    });
    return data;
  },

  async confirmComplaint(payload: {
    complaint_id?: string;
    candidate_id?: string;
    chain: string;
    tx_hash: string;
    reference: string;
    event_index?: number;
    max_hops?: number;
    max_nodes?: number;
    end_timestamp?: number;
    include_internal?: boolean;
  }): Promise<CaseRecord> {
    const cid = payload.complaint_id;
    if (!cid || !payload.candidate_id) {
      throw new ApiError(422, 'Complaint search returned no matching transfer candidate to confirm.');
    }
    const { data } = await requestJson<CaseRecord>(
      `/complaints/${encodeURIComponent(cid)}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify({
          candidate_id: payload.candidate_id,
          max_hops: payload.max_hops ?? 5,
          max_nodes: payload.max_nodes ?? 100,
        }),
      }
    );
    return data;
  },

  async replayCase(caseId: string): Promise<CaseRecord> {
    await requestJson(`/cases/${encodeURIComponent(caseId)}/replay`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return this.getCase(caseId);
  },

  async getCaseAudit(caseId: string): Promise<AuditEntry[]> {
    const { data } = await requestJson<AuditEntry[] | { entries: AuditEntry[] }>(
      `/cases/${encodeURIComponent(caseId)}/audit`
    );
    if (Array.isArray(data)) return data;
    return data.entries ?? [];
  },

  async resumeCase(caseId: string): Promise<CaseRecord> {
    const { data } = await requestJson<CaseRecord>(`/cases/${encodeURIComponent(caseId)}/resume`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return data;
  },

  async cancelCase(caseId: string): Promise<CaseRecord> {
    await requestJson(`/cases/${encodeURIComponent(caseId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return this.getCase(caseId);
  },

  async continueCase(
    caseId: string,
    _payload: { boundary_address?: string }
  ): Promise<CaseRecord> {
    const { data } = await requestJson<CaseRecord>(
      `/cases/${encodeURIComponent(caseId)}/rerun`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
    return data;
  },

  async seedStarterRegistry(): Promise<{ seeded: number; labels: RegistryLabel[] }> {
    const { data } = await requestJson<{ count?: number; seeded?: string[] }>(
      '/registry/seed-starter',
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
    const labels = await this.listRegistry();
    return { seeded: data.count ?? data.seeded?.length ?? 0, labels };
  },

  async listRegistry(): Promise<RegistryLabel[]> {
    const { data } = await requestJson<RegistryLabel[] | { labels: RegistryLabel[] }>('/registry');
    if (Array.isArray(data)) return data;
    return data.labels ?? [];
  },

  async addRegistryLabel(label: RegistryLabel): Promise<RegistryLabel> {
    const today = new Date().toISOString().slice(0, 10);
    const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
    const sourceUrl = label.source.startsWith('https://')
      ? label.source
      : 'https://etherscan.io/address/' + label.address;
    const { data } = await requestJson<RegistryLabel>('/labels', {
      method: 'POST',
      body: JSON.stringify({
        chain: 'ETH',
        address: label.address,
        name: label.name,
        kind: label.kind,
        source: sourceUrl,
        verified_at: today,
        jurisdiction: 'Operator Reviewed',
        compliance_contact: label.compliance_contact || 'Pending review',
        contact_source: sourceUrl,
        contact_verified_at: today,
        review_due_at: nextYear,
        confidence_basis: `Operator-reviewed ${label.kind} attribution added via TraceX workstation.`,
        supporting_evidence: `Operator-reviewed ${label.kind} label for ${label.address} (${label.name}) sourced from ${sourceUrl}.`,
        status: 'active',
      }),
    });
    return data;
  },

  async getReportHtml(caseId: string): Promise<string> {
    const headers = withSandboxSessionHeader(new Headers());
    const res = await fetch(`${API_BASE}/cases/${encodeURIComponent(caseId)}/report`, {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      throw new ApiError(res.status, await parseErrorMessage(res));
    }
    return res.text();
  },

  async downloadReportPdf(caseId: string): Promise<Blob> {
    const headers = withSandboxSessionHeader(new Headers());
    const res = await fetch(`${API_BASE}/cases/${encodeURIComponent(caseId)}/report.pdf`, {
      method: 'GET',
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      throw new ApiError(res.status, await parseErrorMessage(res));
    }
    return res.blob();
  },

  async exportEvidence(caseId: string): Promise<{ blob: Blob; filename: string }> {
    const headers = withSandboxSessionHeader(new Headers({ 'Content-Type': 'application/json' }));
    if (inMemoryCsrfToken) headers.set('X-CSRF-Token', inMemoryCsrfToken);
    const res = await fetch(`${API_BASE}/cases/${encodeURIComponent(caseId)}/evidence/export`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      throw new ApiError(res.status, await parseErrorMessage(res));
    }
    const text = await res.text();
    return {
      blob: new Blob([text], { type: 'application/json' }),
      filename: `tracex-evidence-${caseId}.json`,
    };
  },

  async verifyEvidence(caseId: string, evidenceJson: unknown): Promise<EvidenceVerifyResponse> {
    const { data } = await requestJson<EvidenceVerifyResponse>(
      `/cases/${encodeURIComponent(caseId)}/evidence/verify`,
      {
        method: 'POST',
        body: JSON.stringify(evidenceJson),
      }
    );
    return data;
  },
};

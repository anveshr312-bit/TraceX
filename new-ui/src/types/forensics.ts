export type CaseMode = 'INVESTIGATION' | 'DEMONSTRATION';

export type CaseStatus =
  | 'queued'
  | 'running'
  | 'partial'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type SupportedChain = 'ETH' | 'POLYGON' | 'BSC' | 'TRON';

export type NodeRole = 'origin' | 'intermediate' | 'boundary' | 'exit';

export interface CaseProgress {
  phase?: string;
  slices?: number;
  saved_responses?: number;
  paused_for_budget?: boolean;
  retry_at?: number;
}

export interface CaseIncident {
  id: string;
  tx_hash: string;
  from: string;
  to: string;
  amount: string;
  attributed_raw: string;
  hop_number: number;
  evidence_id: string;
}

export interface CaseEdge {
  id: string;
  tx_hash: string;
  from: string;
  to: string;
  raw_amount: string;
  attributed_raw: string;
  amount: string;
  decimals: number;
  hop_number: number;
  timestamp: number;
  evidence_id: string;
}

export interface CaseExit {
  address: string;
  name: string;
  kind: 'EXCHANGE';
  source: string;
  compliance_contact?: string;
}

export interface CaseBoundary {
  address: string;
  kind: 'BRIDGE' | 'MIXER';
  source: string;
  status: 'unresolved';
}

export interface CaseFinding {
  rule: string;
  classification: 'observation' | 'inference';
  address: string;
  explanation: string;
  related_addresses?: string[];
  evidence_ids: string[];
}

export interface CaseResult {
  version: string;
  chain: string;
  asset: string;
  principal_raw: string;
  decimals: number;
  coverage: 'partial' | 'complete_within_scope';
  limitations: string[];
  incident: CaseIncident;
  nodes: string[];
  edges: CaseEdge[];
  exits: CaseExit[];
  boundaries: CaseBoundary[];
  findings: CaseFinding[];
}

export interface CaseRecord {
  id: string;
  owner: string;
  reference: string;
  mode: CaseMode;
  status: CaseStatus;
  error: string | null;
  progress: CaseProgress | null;
  result: CaseResult | null;
}

export interface AuthUser {
  username: string;
  role: string;
}

export interface AuthMeResponse {
  username: string;
  role: string;
  csrf?: string;
  csrf_token?: string;
  csrfToken?: string;
  development_mode?: boolean;
  local_sandbox?: boolean;
  sandbox_session?: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string | number;
  actor: string;
  action: string;
  details?: string;
}

export interface RegistryLabel {
  id?: string;
  address: string;
  name: string;
  kind: 'EXCHANGE' | 'BRIDGE' | 'MIXER';
  source: string;
  compliance_contact?: string;
}

export interface ComplaintFromTxResponse {
  complaint_id?: string;
  id?: string;
  chain: string;
  tx_hash: string;
  event_index?: number;
  from?: string;
  to?: string;
  asset?: string;
  amount?: string;
  incident?: CaseIncident;
  candidates?: Array<{ id: string; [key: string]: unknown }>;
}

export interface EvidenceVerifyResponse {
  valid: boolean;
  case_id?: string;
  digest?: string;
  message?: string;
  checked_records?: number;
}

export interface CreateCasePayload {
  chain: SupportedChain;
  reference: string;
  address?: string;
  tx_hash?: string;
  mode?: CaseMode;
  event_index?: number;
  max_hops?: number;
  max_nodes?: number;
  end_timestamp?: number;
  include_internal?: boolean;
  demo_preset?: 'basic' | 'top_tier_scam';
}

export type RoleVisibilityFilter = Record<NodeRole, boolean>;

export type WorkspaceLayoutMode = 'global' | 'focused' | 'expanded';

export type GraphInteractionMode = 'overview' | 'contextual' | 'focused';

export type ContextualBranchCategory =
  | 'incoming'
  | 'outgoing'
  | 'upstream'
  | 'downstream'
  | 'exits'
  | 'boundaries'
  | 'findings'
  | 'evidence';

export type InspectorTarget =
  | { kind: 'node'; address: string }
  | { kind: 'edge'; edgeId: string }
  | null;

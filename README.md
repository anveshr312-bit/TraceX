# TraceX

An evidence-linked crypto investigation prototype, intended to support investigator-controlled evaluation. It is not certified, independently validated, or approved for real cases.

## Active implementation

The public entrypoints are `backend/main.py` → `backend/investigation/application.py` and `new-ui/src/App.tsx` → `InvestigationApp.tsx`. They use a single persisted case, authenticated server sessions, per-case permissions, a durable worker queue, captured provider evidence, and server-retained export manifests. The assistant is a deterministic evidence summary: **no LLM is used by this active application**.

The former prototype routers, browser login, sample dashboard, 3D workstation, seeded attribution database and mock copilot remain historical source, but are not mounted by these entrypoints. The production backend image includes only the new service. Do not run legacy seeding scripts or old service launchers. Old documentation and tests may describe retired behavior; see [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) for current scope.

## Local development (PowerShell, Python 3.11, Node 22)

Keep an existing private `.env`; copy `.env.example` only when creating a new configuration. Set `COOKIE_SECURE=false` only for loopback HTTP development. Never use shared default credentials.

```powershell
python -m venv .venv-investigation
.venv-investigation/Scripts/python.exe -m pip install --require-hashes -r backend/requirements-test.txt
.venv-investigation/Scripts/python.exe scripts/manage_users.py investigator --role ADMIN
.venv-investigation/Scripts/python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In a second terminal, from the repository root:

```powershell
.venv-investigation/Scripts/python.exe -m backend.investigation.worker
```

In a third terminal:

```powershell
cd new-ui
npm ci
npm run dev
```

Visit http://127.0.0.1:3000. The Vite proxy keeps API calls and cookies on the same origin. Login using the provisioned account. Explicit DEMONSTRATION mode uses a labeled ETH fixture without provider credentials. INVESTIGATION mode fails or reports partial coverage when providers are unavailable; it never substitutes demo data.

## Providers and tracing

- ETH, Polygon and BSC: configure the corresponding `ETH_RPC_URL`, `POLYGON_RPC_URL`, or `BSC_RPC_URL`, plus `ETHERSCAN_API_KEY`. Historical discovery uses Etherscan V2; transfers are decoded from receipts and token decimals are queried at the event block. Provider plan coverage and archive access may be necessary.
- TRON: TronGrid confirmed transaction endpoints, with optional `TRONGRID_API_KEY`, decode TRX and TRC-20 transfers separately. Same-block downstream ordering is conservatively excluded.
- Start with a reported wallet and approximate incident details, or choose **I have a transaction reference** and supply only the reference, chain and transaction hash. Confirm a decoded payment. The event index is selected automatically; manual indices remain an advanced option. Each investigation follows one selected asset.
- Amounts use integer base units and decimal formatting, not floating-point currency totals. Downstream allocation is explicitly a tracked-funds-first upper-bound hypothesis. It does not establish ownership or criminality. Gas, rebases and arbitrary token behavior remain outside the accounting model. Optional internal EVM transfers and narrowly supported swap/bridge continuations are described below.
- Hop, node, page and event limits are enforced. Provider time limits yield to another background work slice, reusing preserved responses. Missing discovery, unsupported movements and exhausted overall resource limits remain explicit partial coverage. An exchange label is not proof of a customer's KYC identity or account balance.
- CCTP **v1 only**: configure operator-reviewed `CCTP_V1_TRANSMITTERS` JSON mapping each supported EVM chain to `{"address":"0x…","domain":0}` using independently checked protocol deployments. The bridge-link endpoint/UI compares preserved source and destination receipt events by exact protocol message fields. The separate continuation route additionally requires reviewed messenger/token configuration and matching burn/mint evidence, as described below. Destination discovery and universal cross-chain tracing are not implemented. Missing proof remains unresolved.

All provider queries disclose requested addresses/transaction hashes, filters, and your server IP to the configured RPC operator, Etherscan, or TronGrid. No external LLM receives case data. The UI loads no external fonts. Use an appropriate network and provider agreement for sensitive data.

## Evidence, attribution and administration

Original HTTP entity bytes (after transport decompression), parsed responses, retrieval times, chain/block details, provider host and query inputs are retained. Credential-bearing RPC paths and API keys are excluded. UTF-8 external documents can be attached; submissions are marked unverified until reviewed. Binary document ingestion is not implemented.

Exports contain actual serialized investigation, evidence and audit files, hashes and a manifest retained in the database. Verification rejects missing, extra or altered files and a changed manifest. Offline replay reconstructs supported investigations from retained provider records and the label snapshot without network requests. A hash verifies byte integrity, not truth. Database administrators can still alter the trust store: use restricted access, encrypted backups and an independently protected/WORM manifest archive for stronger custody guarantees.

The API schema is at `/docs`. Mutations require the login cookie and `X-CSRF-Token` returned by login or `/api/v1/auth/me`. Roles are INVESTIGATOR (own cases), SUPERVISOR (all cases and reviewed identity annotations), ADMIN (all cases, labels, retention). Account creation is a local operator command; no public registration exists.

- `POST /api/v1/labels`: ADMIN-reviewed address, source URL, verification date, jurisdiction, compliance contact and confidence basis. No labels are automatically populated. URLs are provenance references, not automatic source validation.
- Case `/annotations`: distinguish observation, inference and supervisor-reviewed exchange-confirmed identity with attached exchange-response evidence.
- Case `/notice-draft`: unsigned structured draft naming only the selected sourced exchange. Legal authority and BSA certificate preparation fields remain incomplete until reviewed by qualified people. No agency endorsement, freeze authority or admissibility guarantee is generated.
- Case `/retention`: ADMIN may explicitly set/release a hold with a reason; every case is held by default.
- Case `/purge`: ADMIN, released hold, terminal case, exact `confirm_case_id`, reason; `dry_run` defaults true. Explicit false deletes active case records, evidence and trusted exports, retaining a system audit tombstone. Backups and previous downloaded exports require separate authorized retention procedures. Cross-case bridge references can become unavailable after deletion.

Audit records include operator, inputs, filters, software version, label snapshot, annotations and exports. They are hashed records, not signed append-only custody proofs. Current retention is operator-driven, not an automatic statutory retention policy.

## Private Docker deployment

Use Docker Compose v2 with include support. Set `POSTGRES_PASSWORD` (URL-safe generated password), explicit `ALLOWED_ORIGINS`, provider variables and `COOKIE_SECURE=true` for production TLS. The frontend binds loopback port 3000; backend/database have no host-published ports. Put a TLS reverse proxy in front of the frontend for production; for loopback-only HTTP testing set secure cookies false.

```powershell
docker compose up --build -d
docker compose exec backend python scripts/manage_users.py investigator --role ADMIN
```

`/api/health` checks database connectivity; `/api/readiness` additionally checks a recent worker heartbeat. Monitor both: an API health check alone does not imply tracing is operational. PostgreSQL stores queued/running jobs; abandoned leases are reclaimed with at most three attempts. Configure protected database backups and monitor disk growth. There is no automatic encryption-at-rest configuration or multi-worker load-test certification.

## Verification

```powershell
.venv-investigation/Scripts/python.exe -m pytest -q
cd new-ui
npm run build
npm audit
```

The default pytest suite covers the active investigation service. Retired prototype tests are not silently asserted to pass. Controlled fixtures test accounting, causal scope, boundaries, chain decoding, protocol matching, offline replay, authorization, evidence alteration, recovery and retention. Live chain-provider acceptance tests, independently verified case studies and external legal/security review are still required before sensitive case use.

## Skip login during local development

Set `TRACEX_DEV_AUTH_BYPASS=true` in your private `.env`, restart the backend, and open http://127.0.0.1:3000. The workspace opens automatically as `local-developer` (ADMIN), without cookies or a password. A development indicator replaces Sign out. Existing cases are visible to this local administrator; new cases and audit entries identify `local-developer`.

This requires both a loopback peer and a loopback request hostname; remote origins cannot activate it. CSRF tokens remain required for mutations. Run uvicorn bound to `127.0.0.1` without an externally exposed reverse proxy. Docker Compose does not forward this development switch. Set it back to `false` and restart to restore ordinary login. This flag does not change demonstration/investigation data modes.

## Complaint-to-VASP workflow (2026-11-18 update)

The default intake now accepts a reported wallet, chain, approximate local incident time, window (1–168 hours either side), native asset or exact token contract, optional reported amount and optional transaction hash. Candidate transfers are decoded from preserved provider responses. Amount differences remain visible. The officer explicitly confirms a candidate; the case stores its selection and evidence, and tracing rejects a changed root transfer. The old event-index form is retained under Advanced transaction input / demonstration.

The authenticated `/api/v1/complaints` endpoint also accepts `source_system=authorized_import` and `external_reference`. This is a generic authorised intake contract, **not an approved or connected NCRP/SAHYOG integration**. No external complaint-system data is accessed or sent. Their actual integration requires approved access, schemas, credentials and acceptance tests.

### Reviewed registry and VASP results

The registry editor requires provenance text, source URL, service identity, chain/address, jurisdiction, compliance contact, contact source, verification dates and confidence basis. Each save appends a hashed historical version; revocation excludes the entry from new traces without rewriting old results. Reviewers remain responsible for verifying the source and contact. No fabricated registry is bundled.

VASP discovery lists all reached reviewed endpoints, their attributed amounts, evidence and causal allocation paths. Nearest means the fewest supported downstream transfers within the examined scope. Paths are carried through attributed lots rather than reconstructed from an unrelated shortest path. Legacy results without allocation paths need a new run. VASP discovery does not identify customers, guarantee the currently held balance, or measure recovery.

### Supported movement expansion

- **Internal EVM native transfers:** opt in through Advanced transaction input. Requires `debug_traceTransaction` with Geth-compatible `callTracer` and Etherscan internal-history access. Successful CALL/CREATE/CREATE2/SELFDESTRUCT value movements are decoded; reverted subtrees and DELEGATECALL values are excluded. The provider may not support these methods. TRON internal transfers remain unsupported.
- **Direct Uniswap v2 swaps:** configure `V2_POOL_REGISTRY` as a JSON object keyed by chain and lower-case pool address. Each entry requires `token0`, `token1`, `source` and `verified_at`. Operators must verify deployments/tokens; no guessed pools are installed. The supported route has one registered pool swap and exact input/output transfer evidence returning to the same wallet. Routed, multi-pool, flash, fee-on-transfer and ambiguous cases are rejected. A separate continuation is capped using a proportional output upper bound, rounded up by at most one base unit. This model is an inference, not ownership proof.
- **CCTP v1 continuation:** extend each reviewed `CCTP_V1_TRANSMITTERS` entry with `messenger` and `token` as well as `address` and `domain`. Exact transmitter message correspondence, reviewed token messengers, a unique attributed token burn and an exact destination mint are required. The continuation carries only the attributed burn amount and verifies the destination decimals. The officer supplies a destination case and both receipt evidence IDs; destination discovery is not automatic. CCTP v2, other bridges, non-EVM destinations and ambiguous crossings remain unsupported.

Continuation cases preserve supporting records and parent references. Never sum parent and continuation principals as separate losses. Separate branches may overlap; child cases are investigative continuations, not an automatically deduplicated cross-case loss ledger.

### Monitoring, workflow and reporting

Enable periodic monitoring on a completed investigation without an end-time cutoff. The existing worker schedules separate follow-up cases, preserving prior results. Checks default to 300 seconds (minimum 60), use confirmed provider data and retain original tracing limits. Alerts are in-app only: newly observed transfer, reached sourced VASP, unavailable provider, changed coverage and limited monitoring scope. They are not risk scores. Duplicate transfer/VASP notifications are suppressed. Monitoring is not instant streaming, a complete chain index, or a reorganisation-proof surveillance feed. Pause it explicitly when no longer needed; provider quotas and data volume apply.

Supervisors can assign cases to provisioned users and record reviews against a result hash. Printable HTML reports include scope, transfer ledger, sourced endpoints, recommendations and supervisor reviews; they are unsigned and not certified legal documents. The browser can print/save a report. The evidence bundle remains the preservation artifact. Live operational metrics report run counts, partial/unresolved results, worker durations and replay checks, not unmeasured accuracy or recovery.

### Evaluation

Run `python scripts/evaluate_investigations.py dataset.json --output measurements.json`. The input is a list with `expected_vasp_ids`, `predicted_vasp_ids`, optional measured `seconds_to_first_vasp`, `manual_baseline_seconds`, `replay_matches`, `validation_kind`, `ground_truth_source` and `reviewer`. The evaluator reports endpoint precision/recall, false attributions, missed endpoints, unresolved cases, available timings and replay agreement. Controlled fixtures do not establish real-world performance. Fraud-risk detection requires a separate labelled evaluation; no fraud score has been deployed.


## Background continuation and simpler intake (2026-11-19)

Tracing version **3.1** adds durable provider-response checkpoints. A normal 180-second provider work slice requeues automatically and reuses hash-checked responses. The chronological ledger is reconstructed from those responses on each slice; it is not yet a persisted in-memory frontier. The run fixes its end timestamp, confirmation policy and reviewed attribution snapshot. Later monitoring runs obtain new evidence snapshots. Original case records are never overwritten by a fresh rerun.

- Repeated chain-ID, head-block, block and historical metadata calls are reused within a run. Historical queries apply the run cutoff, and unrelated token metadata is skipped after the incident asset is selected.
- Verified transfers are yielded incrementally from history scans. A later provider failure no longer discards all earlier decoded transfers from that scan. Displayed progress remains explicitly provisional while the worker is active.
- Temporary HTTP 429/502/503/504, request failures and recognized historical-index rate limits receive bounded retries with a wait. Crash/transient attempts share a three-attempt allowance; ordinary time slices do not consume it. New jobs can run between slices.
- `TRACEX_MAX_WORK_SLICES` defaults to 20, range 1–100. After this resource allowance, **Continue saved investigation** authorizes another batch without re-entering details. Existing hop/node/page/event caps are unchanged. **Run a fresh investigation with these details** creates a separate case, useful for older results or new provider/registry information.
- The UI shows saved-response count, work slice, transfer count, retry time, and a plain-language result summary. It explicitly warns when the run has no reviewed exchange addresses for its chain.
- `POST /api/v1/complaints/from-transaction` accepts `reference`, `chain`, and `tx_hash`, preserves provider records and presents decoded transfers for confirmation. No manually supplied token contract, amount, incident time or event index is required for this path. Wallet-only intake remains available.
- Replay uses all evidence slices belonging to the run. Cached response identity includes public TRON account paths, preventing different accounts from sharing a response accidentally. Reports, notices, monitoring baselines and supervisor approvals require a finished result.

Restart the API, worker and frontend after updating. The new checkpoint table is created on startup without resetting existing data. Older v3.0 results are preserved but exact replay requires their original software; use a fresh run for v3.1 analysis. These changes have controlled regression coverage; they do not establish live-case attribution accuracy or measured speed improvements. See [CONTINUE_HERE.md](CONTINUE_HERE.md) for remaining work and acceptance steps.

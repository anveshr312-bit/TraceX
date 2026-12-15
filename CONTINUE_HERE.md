# Continue TraceX here — 2026-11-19

## Objective and current state

Make TraceX reduce an investigator's work: accept complaint information, follow supported fund movements automatically, identify sourced exchange/VASP endpoints when evidence permits, and present the result with evidence and unresolved coverage. Do not require an officer to manage provider timeouts, enter event indices, or invent exchange labels.

Workspace: `A:\Trace X`. Branch: `codex/forensic-integrity`. The working tree intentionally contains substantial uncommitted work from earlier passes, including the entire `backend/investigation` service. Nothing has been committed or pushed. Preserve it. The active entrypoints are `backend/main.py` and `new-ui/src/App.tsx`; retained legacy prototype modules are not the active implementation.

## Completed in the latest pass

1. **Background continuation:** a normal 180-second provider slice requeues automatically. `TraceWork` stores run identity, immutable execution request, label snapshot, response count, slice allowance and progress. Evidence is committed as it arrives. Ordinary yields do not consume the worker's crash-recovery allowance.
2. **Reuse instead of refetch:** hash-check all restored evidence; cache successful HTTP/RPC responses for the run. Repeated chain/head/block/historical-decimal queries are reused. Cache keys distinguish public TRON account paths and omit credential-bearing RPC paths/API keys.
3. **Stable scope:** freeze the run cutoff and confirmation policy; cap EVM history to a resolved end block and TRON history to a timestamp. Pin labels for the run. A fresh investigation uses current sources and leaves the previous case unchanged.
4. **Transient recovery:** recognized rate limits, HTTP 429/502/503/504 and request failures schedule bounded retries with 30/60-second waits. Three crash/transient attempts are allowed. Temporary failure responses remain evidence but do not poison successful-response caches. A yielded job gives other eligible jobs a turn.
5. **Preserved partial work:** providers yield decoded transfers incrementally. A later scan failure does not discard all previously decoded transfers. Progress results are explicitly provisional. Cancelled/superseded workers cannot publish evidence or overwrite the case.
6. **Resume and rerun:** the overall slice allowance defaults to 20 (`TRACEX_MAX_WORK_SLICES`, range 1–100). At this cap, one button extends the allowance. A separate fresh-run button copies trusted case details without asking the officer to re-enter them. Permissions and active-case limits apply.
7. **Simple transaction intake:** `POST /api/v1/complaints/from-transaction` requires only reference, chain and transaction hash. It preserves and displays decoded transfers, amounts, time and token contracts. The officer confirms the relevant payment; event-index selection is automatic. Wallet-based intake is retained.
8. **Plain-language outcome:** above the graph, show the status of exchange identification, scope and next action. Explicitly disclose when the run has no reviewed exchange addresses for its chain. Show response count, transfer count, slice and retry time.
9. **Replay/finalization:** replay uses evidence across all slices of the run and the fixed confirmation policy. In-progress results cannot be exported/replayed, turned into finalized reports/notices, approved, or used as monitoring baselines. Operational result metrics exclude active provisional results.

Tracing/application version: **3.1**. Old v3.0 cases remain preserved; exact replay of those requires their original software. Use the fresh-run button for current analysis. Do not silently relabel or overwrite historical results.

## Architecture detail that matters

This checkpoint is **response-based**: each slice reconstructs the chronological heap and tracked-fund lots from saved responses, then fetches missing responses. It is not yet a serialized traversal frontier. This is deliberately conservative: consuming later events while an earlier address scan is unfinished can corrupt attribution. A future frontier implementation must preserve scan cursors, pending events, lot depths/paths, consumed identities, labels, policy and evidence bindings atomically.

The engine still follows one asset and uses tracked-funds-first upper bounds. Hop/node/page/event caps still apply. Neither a graph edge nor an exchange-address label identifies a person, proves guilt, or establishes a current balance. No LLM is used in the active application.

## Important files

- `backend/investigation/providers.py`: HTTP evidence, memoization, transient errors, incremental event yields, cutoff filters.
- `backend/investigation/worker.py`: leases, response restoration, fixed execution scope, progress, automatic scheduling/retries.
- `backend/investigation/store.py`: additive `investigation_trace_work` table. Startup creates it; no existing cases are reset.
- `backend/investigation/engine.py`: chronological allocation, provisional snapshots, exception propagation.
- `backend/investigation/replay.py`: offline reconstruction using all run slices; successful retry response selection.
- `backend/investigation/api.py`: progress projection, resume/rerun permissions, replay and notice guards.
- `backend/investigation/workflow.py`: transaction lookup, confirmation, reports, workflow guards and metrics.
- `new-ui/src/InvestigationApp.tsx`, `WorkflowPanels.tsx`: progress, simple intake, outcome and continuation buttons.
- `backend/investigation/tests/test_checkpoints.py`: scheduling, interruption, tampering, replay, retry, cancellation, fresh-run permissions and fairness tests.
- `README.md`, `IMPLEMENTATION_STATUS.md`: current behavior and earlier scope.

## Verification

**Final verification: 44 tests passed; TypeScript/Vite production build passed; Python compilation passed; tracked-file `git diff --check` passed.** One upstream Starlette/httpx deprecation warning remains. The test run completed in 26.24 seconds on this host; that duration is not a live tracing performance measurement. Tests use temporary isolated SQLite databases and controlled provider fixtures. No live-case speed or exchange-attribution accuracy improvement has been measured in this pass. No original local case was overwritten or automatically rerun. No Docker runtime or new visual browser acceptance test was performed.

Commands from the workspace root:

```powershell
.audit/implementation-venv/Scripts/python.exe -m pytest -q
```

From `A:\Trace X\new-ui`:

```powershell
npm run build
```

The clean audit environment is Python 3.11. Windows TestClient/socket tests may require approved unsandboxed execution; they use isolated databases. One existing Starlette/httpx deprecation warning is expected. Never print private `.env` values.

## Next acceptance check after restarting the services

Restart the API, worker and frontend to load the changes. Existing startup commands remain valid. The additive checkpoint table is initialized at startup.

1. Open the existing `COMPLAINT-TEST-002` case and choose **Run a fresh investigation with these details**, or use the new transaction intake with `0x847b8403e8a4816a4de1e63db321705cdb6f998fb01ab58f653b863fda988647`.
2. Confirm the relevant **15,000 cmETH** payment. The known screenshot used contract `0xe6829d9a7ee3040e1276fa75293bde931859e8fa`; do not infer a symbol/contract match without receipt evidence.
3. Check that progress updates, completed provider responses are retained, time-slice boundaries requeue, and provider errors are differentiated from resource caps.
4. Compare the known initial path: `0x1db92e2eebc8e0c075a02bea49a2935bcd2dfcf4` → `0x47666fab8bd0ac7003bce3f5c3585383f09486e2` → `0x1542368a03ad1f03d96d51b414f4738961cf4443` → `0x12be34be067ebd201f6eaf78a861d90b2a66b113`. The prior screenshot showed 15,000, then 1 and 14,999 units. This is a comparison target, not a newly verified complete case or established VASP endpoint.
5. Export and replay the new finished run. Confirm exact replay, no invented exchange names, and preservation of the old case.
6. Record elapsed time, provider-call counts, unresolved branches and operator actions against the prior baseline. Do not equate fewer requests in controlled tests with demonstrated investigator time savings.

## Remaining work, in priority order

### P0 — dependable investigative answer

- **Real attribution source:** obtain/curate independently reviewed chain-specific exchange/VASP address evidence, jurisdiction and verified contacts. Build a reviewed import/update path, expiry/revocation controls and conflict handling. The registry infrastructure exists, but a dependable comprehensive dataset does not. Do not promote legacy fabricated labels, infer an exchange from wallet activity, or claim KYC from public chain data.
- **Live acceptance and benchmarks:** run the above test and independently established positive/negative VASP cases. Measure precision, false attributions, unresolved coverage, reproducibility, provider requests and officer time. Keep controlled fixtures distinct from independently verified cases.
- **True traversal checkpoints/indexing:** persist scan/page/receipt cursors and the causal frontier instead of rebuilding the entire ledger. Add scalable indexing and shared immutable chain data with strict case/mode/source provenance. Test interruptions at every scan boundary and converging branches before deploying.
- **Provider resilience:** add provider-specific RPC error classification, Retry-After support, supported failover, quota/backpressure observability and explicit plan/coverage diagnosis. Current retries are bounded and use fixed waits. A missing key/archive plan is not solved by waiting longer.
- **Live progress usability:** browser acceptance of the new forms, mobile/long-address layouts, progress and resume buttons. Put precise stopped-branch locations and concrete admin actions beside unresolved outcomes.

### P1 — reduce remaining manual tracing work

- **Supported protocol discovery:** automatically detect registered swaps/bridges, fetch matching destination proof where supported, and offer evidence-backed continuation without requiring receipt IDs. Current direct v2 swap/CCTP v1 proof routes exist, but discovery is manual and coverage deliberately narrow.
- **Cross-chain accounting:** a deduplicated parent/child asset ledger with conversion provenance, fees and overlap controls. Never sum parent and child principals as separate losses.
- **Incremental monitoring:** resume from validated chain cursors and handle reorganizations/changed receipts. Current monitoring creates separate evidence snapshots by re-running the trace; it is not a chain-index subscription.
- **Wallet-only intake:** chain-aware token selection and better candidate ranking using evidence and complaint fields; keep confirmation for ambiguity. Known-transaction intake is now simpler, but wallet-only users still need asset information.
- **Investigator workflow:** readable evidence details instead of raw JSON, concise supervisor brief, evidence-linked follow-up packages, contact verification state, assignment/review usability and alert prioritization without unsupported fraud scores.

### P2 — external dependencies and production readiness

- Approved NCRP/SAHYOG integration schemas, credentials and access; the generic intake API is not an integration.
- Legally reviewed report/certificate templates, independently protected/signed manifests, stronger custody controls and binary attachments.
- Production auth/SSO/MFA, role/access validation, TLS, backup/restore drills, retention, load/penetration testing and actual Docker runtime verification. Development bypass must remain loopback-only and explicitly disabled for deployment.
- Broader BSC/TRON/DeFi acceptance and adversarial-token tests; current adapters are not a claim of complete ecosystem coverage.
- Fraud/risk models only after independently labelled evaluation; keep transfer observations separate from criminality inferences.

## Resume instructions for the next coding pass

Read this file and any applicable AGENTS.md, inspect the working tree without resetting it, and keep all existing case/evidence data. Start with the highest-priority independent work above. Do not claim external data, legal review or approvals have been obtained. Do not commit/push without a request. Keep the user informed of verified changes and remaining limits.

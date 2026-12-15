# TraceX audit — 17 November 2026

## Verdict and scope

**Neither reviewed revision is ready for dependable forensic investigations or evidentiary use.** The principal blockers are fabricated evidence entering live results, missing server authorization, incorrect attribution/accounting, and disconnected application paths. Visual polish and successful bundling do not validate forensic correctness.

- Local checkout: `9de72c3`, initially clean; origin is `https://github.com/apoorvgarewal07/TraceX.git`.
- Requested repository: `https://github.com/anveshr312-bit/TraceX`, branch `integration/phase-0-baseline`, HEAD `11b84f3e5bae4c14e89a73b9016a4584bbea63be`. Downloaded independently to `.audit/github`; the local branch and remote configuration were not changed.
- Reviewed backend tracing/RPC, database, graph storage, ML, API/WebSocket/tasks, crawler, notice generation, both local frontends, the GitHub workstation/intelligence/copilot/stubs, deployment files, tests, dependency lockfiles, and documentation.
- No application fixes were made. Audit harnesses, logs, downloaded source, dependency installations, and build outputs are review artifacts.
- This is a source and targeted execution audit, not a guarantee that every defect has been found. No production penetration testing, real credential use, live chain correctness certification, browser interaction/accessibility review, full historical secret scan, or legal opinion was performed. Docker is unavailable on this host. Ignored local `.env`, database contents, and the ZIP were not treated as canonical source.

## Verification

The audit harness `.audit/run_backend_checks.py` uses an isolated SQLite database, mocks HTTP/Redis/Neo4j, and runs the existing tests without changing them. Unmodified test attempts hung in Windows asyncio's socketpair under sandbox restrictions; a stack trace identified that environment limitation. The isolated harness was then run outside the sandbox. These are mocked-service results, not live integration certification.

| Check | Result |
|---|---|
| Local modern UI TypeScript / Vite build | Both passed |
| Local legacy Next.js frontend build | Failed: invalid `shadow-blur` Cytoscape style property in `components/CytoscapeGraph.tsx:121` |
| GitHub modern UI TypeScript | Failed: five diagnostics in `App.tsx` and `studio/CopilotDrawer.tsx` |
| GitHub modern UI Vite build | Passed despite type errors; JS bundle approximately 1.74 MB uncompressed / 495 KB gzip |
| Local backend suite under isolated harness | 14 passed, 1 failed: configured 5-hop limit emits hop 6 |
| GitHub backend suite | Full run crashed with a native Windows access violation during scikit-learn scoring in `test_trace_basic`; rerun excluding `test_tracer.py`: 45 passed in 2.85s. Tracer boundary defects independently reproduced by probes. |
| Local modern UI npm audit | 6 advisories: 1 critical, 4 high, 1 moderate |
| GitHub modern UI npm audit | 6 advisories: 1 critical, 4 high, 1 moderate |
| Legacy frontend npm audit | 5 advisories: 1 critical, 3 high, 1 moderate |

Advisory counts are package-level reports from npm on the audit date, not six/five demonstrated remotely exploitable application vulnerabilities. Raw reports include affected versions, advisory URLs, and fix availability: `.audit/audit-local-npm.json`, `.audit/audit-github-npm.json`, `.audit/audit-legacy-npm.json`. Modern UI reports include `proxy-addr` (critical), `body-parser`, `follow-redirects`, `source-map-js`, `vite` (high), and `qs` (moderate); legacy reports include `next` (critical). Some dependencies may be unused or build-only; assess reachability before assigning application exploit severity. Backend requirements are unbounded minimum versions without a lockfile; a Python vulnerability audit was not completed, and the provided virtualenv has no pip module.

### Reproduced invariants

Results are saved in `.audit/local-probes.txt`, `.audit/github-probes.txt`, and `.audit/frontend-probes.txt`.

| Input / condition | Observed result |
|---|---|
| Provider returns no transfers | Backend invents 2 transfers |
| GitHub synthetic result fetched twice | `SIMULATION` becomes `CACHED` |
| `max_hops=1` | Edge at hop 2 |
| `max_nodes=1` | Graph has 2 nodes |
| Completed trace with no transfers | API reports `processing` |
| GitHub source taint 1, two outgoing transfers of 1 | Total outgoing taint 2 |
| Nonexistent case queried through copilot tool | Returns 9 fixture edges with `data_mode=LIVE` |
| Persisted real trace containing `hops` and `graph` | Intelligence extractor returns 0 edges |
| Two same-pair edges of 1 ETH and 2 ETH | Adapter displays aggregate 2 ETH, not 3 |
| No exchange identified / risk score zero | Adapter displays Binance / risk 50 |
| Evidence manifest lists a file but `files=[]` | Verifier returns `valid=true`, checked count 0 |
| Mock live address with provider balance zero | Workstation reports 10 ETH and adds invented Binance edge, still `LIVE_BLOCKCHAIN` |

## Critical integrity and access findings

### F01 — GitHub live renderer fabricates exchange exits (GitHub; reproduced)

`new-ui/src/services/liveBlockchainService.ts:374` inserts VASP nodes absent from provider results, invents their balances, and adds arbitrary feeder edges with invented amounts/block numbers. The address path similarly injects Binance at approximately lines 640–672. Both return `isLive: true`. A minimal mocked chain yielded an invented Binance self-loop and 6.5 ETH taint. Remove all synthetic augmentation from live paths; use a separate explicit demo mode and retain transaction-level provenance.

### F02 — Empty/error RPC responses become invented transactions (both; reproduced)

Local `backend/blockchain/rpc_client.py:230`, GitHub `:272`: empty successful responses, provider failures, missing keys, and selected valid hexadecimal address prefixes fall through to deterministic synthetic transfers. `get_transaction` and `get_balance` also synthesize results. An empty wallet can therefore acquire a nonexistent fraud trail. GitHub adds mode fields, but does not stop this behavior; cache reads at `:164` overwrite original provenance with `CACHED`. Preserve LIVE/SIMULATION provenance independently of cache status; return empty/unavailable accurately and forbid simulation in investigation requests.

### F03 — No server-side authentication or case authorization (both; source verified)

`backend/api/routes.py`, `backend/main.py`, and GitHub's intelligence/copilot routes expose trace listing, trace content, execution, PDF generation, and WebSocket streams without a principal/ownership check. Global notification subscribers receive every trace's events. GitHub `new-ui/src/api/client.ts:48` enables `USE_AUTH_STUB`; `authStub.ts:65` stores the username in a writable browser cookie. Changing that cookie to `admin` selects the admin user without server verification. Implement authenticated server sessions, role/ownership checks on every API and stream, and remove production stub toggles. CORS does not provide authorization.

### F04 — Copilot grounds arbitrary cases in unrelated fixture evidence (GitHub; reproduced)

`backend/copilot/tools.py:48` falls back to `SAMPLE_TRACE_EDGES` even for nonexistent cases. Real tracer output uses `hops`, while this reader expects top-level `edges`, so ordinary persisted traces also miss the real data path. `list_findings` explicitly passes `data_mode="LIVE"` and sample exits. Citation validation then accepts IDs obtained from those fixtures. A valid citation identifier does not make the underlying evidence real or case-specific. Require a case record, normalize real trace edges, and return unavailable when evidence is absent.

### F05 — Taint can be created after the stolen amount is exhausted (GitHub; reproduced)

`backend/blockchain/tracer.py:189` uses the full transfer value when remaining taint is zero. Starting with 1 ETH, two 1 ETH outflows receive 2 ETH total taint. It also mixes assets in one wallet float balance and traverses without a transaction-order FIFO ledger. Use per-chain/per-asset ordered lots with conservation tests, correct zero behavior, precise units, and incident-time boundaries.

### F06 — Local exchange database contains 528 invented attributed addresses (local; source verified)

`backend/scraper/exchange_crawler.py:117` generates 12 × 44 addresses by hashing exchange names, assigns confidence 0.90, and records source `SerpAPI_Crawler`. These are not discovered exchange wallets. GitHub removes the generation loop but **does not delete already persisted generated rows**; its comment claiming they were purged is not a migration. Quarantine/remove known generated rows, separate demo fixtures, and require source evidence for labels.

## High-priority correctness and integration findings

### F07 — “Live” values and balances are modified or invented (both/GitHub; reproduced in UI)

Both RPC clients replace a zero-value Blockscout transaction with `0.05` native units (local `rpc_client.py:213`, GitHub `:254`), round amounts to four decimals, and do not filter failed transaction status. GitHub live service uses invented nonzero defaults and leaves a real zero balance at its default 10 ETH (`:501–511`). Token transfers use 18 decimals irrespective of contract decimals (`:221`), corrupting e.g. six-decimal token amounts. Preserve exact raw integers, decimals, token contracts, receipts, and legitimate zeros; do not equate every transaction with a successful asset transfer.

### F08 — Trace bounds are not enforced (both; reproduced and existing test failure)

Local `tracer.py:111`, GitHub `:140` expands a wallet at depth `max_hops`, then emits depth `max_hops+1`. The node cap counts visited/queued wallets but every recipient is added to output before admission checks. A cap of one still returns two nodes. Enforce limits before emitting edges/nodes, deduplicate pending work, and return explicit truncation metadata.

### F09 — Requested time windows and chronological causality are missing (both; source verified)

RPC `start_time`/`end_time` are accepted but unused and absent from cache keys. Blockscout fallback also ignores requested block bounds. BFS requests each wallet's history without requiring downstream transfers to occur after its inbound incident funds. Local `tx_hashes` are stored but never used to anchor tracing. GitHub resolves a fraud transaction but still does not anchor subsequent history to its time/block. Historical unrelated transactions can be presented as the stolen trail. Enforce filters consistently and carry causal transaction order.

### F10 — Transfers are silently truncated; coverage differs by provider (both)

The tracer asks for at most 50 transfers per wallet; Alchemy `pageKey` and Blockscout pagination are ignored. Blockscout fallback reads `/transactions`, not ERC-20 transfer events. Missing pages/token movements are not reported as incomplete. Implement bounded pagination and explicit coverage/truncation indicators; do not claim complete tracing across a provider change.

### F11 — Terminal status is inferred from edge count (both; reproduced)

Local `api/routes.py:218,239` and corresponding GitHub code classify zero-hop results as processing forever. Failed background jobs only change process memory; retrieval prefers the pre-created database record and hides failure state. Progress callbacks append memory-only hops, while ordinary GETs return database hops only after completion. Persist status/error/progress separately, including completed-empty, failed, cancelled, and partial states.

### F12 — Frontend case, intelligence, and evidence workflows remain stubs (GitHub)

All four `USE_*_STUB` flags are true in `new-ui/src/api/client.ts`. Cases exist only in a module-level array and disappear on reload; sample/new cases are marked LIVE. Backend `api/routes.py:357` onward returns fixed Binance exits, gas sponsors, and cross-complaint records for any case ID, including nonexistent IDs. Disabling flags is insufficient: expected auth/case/evidence routes do not exist, and client `/cross-complaint-matches` differs from server `/cross-complaints`. Implement contracts and persistence before exposing these functions as working integrations.

### F13 — Evidence verification accepts missing files (GitHub; reproduced)

`new-ui/src/api/evidenceStub.ts` verifies only files supplied by the caller. It does not ensure manifest-listed files exist, validate file counts/root, or authenticate the expected manifest. Removing every file returns valid. Export is a fixed sample ledger/findings/log with a substituted case ID, rather than the actual trace. Compare complete manifest membership and trusted roots; distinguish integrity checking from authenticity and export actual case evidence.

### F14 — Active workstation has disconnected evidence and 2D state (GitHub)

`ForensicWorkstation.tsx:358` updates only title/rootAnchor after a new live trace, retaining prior `PRIMARY_CASE` categories, terminals, findings, and dossier metadata. `studio/EvidencePanel.tsx:4` always reads `EVIDENCE_RECORDS` fixtures, not current trace records. The active workstation performs its own browser Blockscout fetches instead of using backend tracing/evidence. A new root can be shown with a previous case's findings and evidence. Use one canonical case/trace model for 2D, 3D, dossier, and export.

### F15 — Intelligence endpoints cannot consume normal trace output (GitHub; reproduced)

`backend/api/routes_intelligence.py:23` accepts top-level `edges` or a list, whereas persistence contains `hops` and `graph`. A real UUID case returns no findings; IDs beginning `trace-` instead receive sample fixtures. Recompute marks results LIVE merely because a DB row exists. Introduce an explicit adapter and require provenance; test real create→trace→findings, not just fixtures.

### F16 — Adapter loses transactions, invents exchange identity, and inflates totals (local active UI; also retained in GitHub)

`new-ui/src/utils/graphAdapter.ts:332` matches only sender/recipient, so multiple transfers reuse the first transfer's amount/hash. Grouping also ignores token identity. A 1 ETH + 2 ETH pair displays 2 ETH. Lines 423–432 default missing/unrecognized exchange names to Binance. Lines 434 onward sum every hop as stolen/recoverable volume, double-counting money moved repeatedly and mixing tokens; fixed ETH/other-asset INR rates are used without provenance. Zero risk becomes 50 at line 371. Keep immutable transaction/event IDs, aggregate by asset, derive incident principal separately, and show unknown values as unknown.

### F17 — ML risk and clustering lack the claimed evidentiary basis (both)

`backend/ml/risk_scorer.py` trains on synthetic distributions every initialization and uses an arbitrary score mapping, without recorded evaluation/calibration. `tracer.py:313–314` supplies the same invented balance 2.5 and age 14 to every unlabelled wallet. `api/routes.py:98,281` passes only addresses to clustering, producing identical default feature vectors. The tracer labels ordinary unknown nodes attacker/mixer/mule from thresholds. Gather measured features, preserve unknowns, evaluate against independent data, and separate anomalies from identity/criminal attribution.

### F18 — Frontend type/build errors and broken copilot calculations (both; build checked)

`App.tsx:603` passes props to a parameterless `CaseListPage`. `studio/CopilotDrawer.tsx:33,82,83` reads nonexistent edge `value`, `to`, and `toAddress` instead of `taintAmount`/`target`, so totals/inflows become zero. It multiplies 0–100 risk scores by 100, allowing e.g. 98 to display as 9800%. The drawer is a local keyword responder, not the backend citation-validated copilot. Fix the contracts and require typechecking in the build/CI; Vite bundling alone does not catch these errors.

The local legacy Next.js frontend also fails its production build at `frontend/components/CytoscapeGraph.tsx:121`: `shadow-blur` is not allowed by the installed Cytoscape style types. Build log: `.audit/legacy-build.txt`. Correct the styles/API compatibility rather than suppressing typechecking. The local modern UI passes its build/typecheck.

### F19 — Deployment is broken in different ways in the two revisions (both; static verification)

Local root and nested Compose reference `frontend/Dockerfile`, which does not exist; the provided file is `docker/Dockerfile.frontend` and expects root-relative COPY inputs. GitHub fixes the file location, but publishes `5173:5173` while package `dev` runs Vite on port 3000. GitHub nested Compose still references removed legacy frontend paths. Align context, Dockerfile, process port, and published port; verify both documented launch paths.

### F20 — PDF claims are not supported by the implementation (both)

`backend/legal/notice_generator.py` prints `SHA256:` followed by a trace-ID fragment, not a computed evidence digest, and claims evidence is archived in NCRP with no such integration. Its wallet table includes only the first eight hops, may omit the terminal exchange, and labels every recognized exchange address with the user-supplied exchange name, irrespective of actual ownership. It derives attribution confidence from anomaly risk. GitHub improves the header with a draft disclaimer, but retains these false evidence statements. Generate from verified destination-specific evidence, compute real hashes, preserve the actual artifact, and remove unsupported certification/agency claims. This is an implementation finding, not legal validation of the cited provisions.

### F21 — Publicly exposed development services and credentials (both)

Compose binds PostgreSQL, Redis, Neo4j browser/Bolt, and backend ports to all interfaces with default database credentials and unauthenticated Redis. Backend uses `--reload`, frontend runs a dev server, and the README calls this production-recommended. Restrict internal services to the private Docker network or loopback, supply managed credentials, and provide a real production deployment profile.

## Reliability, maintainability, and documentation findings

### F22 — Health checks can report success with unavailable storage (both)

`database/db.py` catches engine construction errors, but SQLAlchemy connects lazily; an unavailable PostgreSQL server generally fails later, so the promised SQLite fallback does not work for that outage. `init_db` returns false, startup continues, and `/api/health` always returns OK. Neo4j Compose health uses `|| exit 0`, masking failure. Implement separate liveness/readiness and fail startup/readiness on mandatory dependency errors.

### F23 — Neo4j initialization skips indexes and graph identity is incomplete (both)

`neo4j/client.py` calls `_create_indexes()` while `_connected` is false, so it returns immediately; then sets `_connected=True` without verifying connectivity. The intended relationship index syntax also uses node-form `FOR (t:TRANSFERS_TO)` rather than a relationship pattern. Wallet MERGE keys omit chain; relationship keys omit token/log index and trace context. Multiple token events in one transaction can collapse. Memory edges duplicate indefinitely across repeated traces. Verify connection, use correct indexes and canonical chain/event identity, and bound/deduplicate memory state.

### F24 — Tasks and state are not durable or multi-worker safe (both)

`BackgroundTasks` executes traces inside the API process despite a deployed Celery worker. Progress, WebSocket connection lists, RPC fallback caches, VASP cache, and GitHub findings caches are process-local and unbounded. Restart loses task/progress; different workers cannot share subscriptions. Scoring, clustering, DB queries, and synchronous cache operations run in async request/task paths and can block the event loop. Use durable jobs and state, distributed events, cancellation/time budgets, and bounded caches.

### F25 — WebSocket subscription and reconnection defects (both)

`main.py` global subscribe calls `manager.connect` on an already accepted socket, causing a second `accept`; the exception is silently swallowed. Disconnect removes only the global subscription, not the selected trace. Failed sends are not pruned, and slow clients are awaited serially. Frontend hooks lack reconnect/replay and do not reset state when changing between two nonempty trace IDs. Separate accepting from subscribing, track current subscriptions, remove dead connections, and replay persisted progress.

### F26 — Input budgets and entity classification are insufficient (both)

Wallet validation checks prefix and length but not hexadecimal digits. Hop/node limits have no min/max validation, chain is a free string (non-ETH RPC values route to Polygon), time/block ranges are unchecked, and pagination limits are unbounded. Every wallet label is treated as a VASP boundary, including ATTACKER/DEX/CONTRACT, and zero confidence is replaced with 0.95. Enforce typed bounded request fields and explicit eligible terminal entity classes.

### F27 — Frontend polling and case changes can leave stale results (local; retained legacy path on GitHub)

`new-ui/src/App.tsx:480` creates an interval not cancelled when switching cases, unmounting, or receiving completion over WebSocket. It stops after roughly 31.5 seconds while backend tracing permits 120 seconds plus scoring/persistence. An old request can overwrite a newly selected case; failures are mostly hidden. Use abortable per-trace effects, explicit failed/partial state, and a server-defined deadline. Local API failures also silently replace the requested investigation with an invented fraud case (`:511`). GitHub labels that older fallback simulation, but the active workstation is a separate implementation.

### F28 — Exchange discovery is not the advertised verified OSINT pipeline (both)

`fetch_exchange_addresses` imports `serpapi.GoogleSearch`, but requirements do not include its package. Startup seeding never calls this method. Address format matching does not establish ownership or checksum validation; curated records lack auditable source URLs, dates, and chain IDs. Local USDT contract is incorrectly named WazirX; GitHub corrects that label but retains other unverified records and synthetic-looking curated entries. Audit ownership independently, retain source records, and avoid claimed precision without measurement.

### F29 — Setup instructions, tests, and performance claims overstate coverage (both)

README uses a placeholder clone URL and tells users to run `uvicorn backend.main:app` after changing into `backend`, where the package root is not on the normal import path. `.env` is not loaded by backend code, despite environment-copy instructions. Docs still describe Next.js even when GitHub removed it. `scripts/benchmark.py` checks elapsed time only, not whether target depth was reached; timeout/partial traces can be counted as successful and script failure does not set a failing exit code. Existing tests largely check result shape and synthetic happy paths; GitHub's case-intelligence test explicitly accepts hardcoded results for nonexistent cases. No tracked CI workflow was found. Add reproducible installation, a dependency lock, invariant/integration tests, and measured benchmark artifacts.

### F30 — Evidence identifiers do not uniquely bind actual transfer content (GitHub)

`tracer.py:207–209` constructs edge IDs from short hash/address prefixes without token/log index and hashes only transaction hash plus rounded taint amount. Different transfer events or altered sender/recipient/asset/time can share the same evidence ID. The intelligence rules also use `taint_amount or value`, so a legitimate zero taint becomes full transaction value. Define canonical full event records, hash their serialized content, retain raw provider evidence, and distinguish zero from missing.

## Repair order

1. Disable fabricated live data, fixed case findings/exits, and unsupported evidence certification; make unknown/empty/provider-failure explicit.
2. Establish a canonical persisted case/trace/event schema with chain, token decimals, log index, timestamp, provenance, and terminal status. Connect every view/tool/export to it.
3. Implement backend authentication/authorization and remove production stubs; isolate infrastructure.
4. Correct incident anchoring, ordered per-asset taint accounting, limits, pagination, event deduplication, and failure handling; add invariant tests using known small transaction graphs.
5. Repair UI contracts, evidence verification/export, notice generation, deployment, dependency findings, CI, and benchmark assertions.
6. Validate the repaired system against independently verified cases before making attribution precision, speed, recovery, or evidentiary claims.

Useful artifacts: `.audit/run_backend_checks.py`, `.audit/frontend-probes.ts`, probe/test logs, npm audit JSONs, and the pinned GitHub checkout. The local application source and original Git remotes were left unchanged.

# Implementation status — 2026-11-17

## Baseline and scope

Fetched and fast-forwarded the checkout from `9de72c3` to the requested GitHub branch `integration/phase-0-baseline` at `11b84f3e5bae4c14e89a73b9016a4584bbea63be`. Work is uncommitted on `codex/forensic-integrity`; nothing was pushed. The audit is in `AUDIT_REPORT.md`.

This is a replacement of the active prototype execution path, not a claim that every retained legacy module is repaired. The active UI is now a simpler authenticated investigation workspace with an SVG graph; the former 3D workstation is no longer mounted.

## Request coverage

| Requested work | Implemented | Remaining limit or validation |
|---|---|---|
| Remove fabricated live data | New service never falls back to simulation; no invented balances, KYC or fraud score | Retained historical source must not be used as an alternate service |
| Demo/investigation separation | Explicit persisted mode, evidence, graph, summary and exports; separate cases, no shared live/demo cache | Only one explicit ETH fixture |
| Accounting and incident anchor | Integer quantities, exact event IDs, zero values, single-asset causal trace, conserved tracked lots | Upper-bound attribution, not complete clean-fund FIFO, gas/internal/swap accounting |
| Bounds and completeness | Hop/node/page/event/time limits, receipt success, confirmation checks, partial reasons | Provider availability and coverage need live acceptance testing; TRON same-block movements excluded |
| Exchange labels | Empty reviewed registry with source, jurisdiction, contact, date and review basis; legacy quarantine script and actual DB cleanup | No independently verified comprehensive off-ramp registry; no automatic KYC identity |
| Authentication and permissions | Password hashing, expiring server sessions, CSRF/origins, API and WebSocket permissions, login throttling | External penetration/load testing and organizational SSO/MFA not implemented |
| Unified case data | Persisted results drive graph, findings, summary, notices and evidence | Historical workstation replaced, not integrated |
| Operational blockers | TypeScript build fixed; pinned/audited dependencies; separate durable worker; heartbeat readiness; static frontend Docker build | Docker runtime unavailable on this host; actual container build/start remains unverified |
| Original evidence | Provider response bytes/JSON, query provenance, receipt/block details, capture time; external UTF-8 attachments | Not binary file ingestion; provider trust is not independently established |
| Investigative steps | Operator/input/filter/version/label/annotation/export audit records | Hashes are not signatures or an immutable custody ledger |
| Integrity | Actual file bytes hashed; server-retained manifest, changed/missing files rejected; stored evidence checked before export/replay/bridge proof | Trust depends on database protection; independent signed/WORM anchoring not implemented |
| Reproducibility | Offline replay from preserved attempt records and label snapshot | New live data is not substituted for missing records; replay may correctly report insufficient evidence |
| Observations/inference | Transfer observations, pattern inferences, distinct reviewed exchange identity annotations | Human review cannot itself establish authenticity of a forged submission |
| Reports/notices | Evidence JSON bundle and unsigned exchange-specific draft; no fake stamps/hashes | No legally reviewed PDF/certificate template; qualified BSA Section 63 review remains outstanding |
| BSC/TRON | Dedicated adapters and controlled decoding/pagination tests | Live mainnet acceptance and adversarial token behavior need external validation |
| Bridge tracing | Exact preserved CCTP v1 message comparison and unresolved boundaries | Not full cross-chain tracing: no destination discovery, automatic continuation, v2 or other protocols |
| Address relationships | Fan-in/out, incident-scoped shared funding, repeated counterparties and temporal proximity with evidence and uncertainty | Broader historical gas-funder clustering and cross-case graph analysis not implemented |
| Private operation | Self-host deployment, cookie auth, audit records, default holds, previewed admin purge, provider disclosure | TLS infrastructure, backup retention/encryption and provider agreements are operator responsibilities |
| Controlled validation | Regression fixtures for accounting, providers, protocol proof, authorization and evidence | No independently verified real transaction dataset or anonymized investigator cases supplied; no real-case readiness claim |

## Actual local database cleanup

`cryptofraud.db` was backed up using SQLite backup to `cryptofraud.db.20261117T145509575979Z.backup`. All legacy labels were archived in `legacy_label_quarantine`; 530 generated/fabricated entries were removed and the remaining 19 marked unverified. No historical label was promoted into the new reviewed registry. The backup remains local and ignored by Git. The canonical new tables preserve old case records separately rather than silently interpreting old demo results as evidence.

## Verification evidence

- Fresh Python 3.11 environment installed solely from the hashed test lock: 18 tests passed. One upstream Starlette/httpx deprecation warning remains.
- Frontend `npm run build` (TypeScript plus Vite): passed.
- Python locked-runtime advisory check: no known vulnerabilities reported, including the explicit Keccak backend.
- Frontend dependency audit: no known vulnerabilities reported during dependency remediation.
- Tests use controlled synthetic fixtures, not sensitive real case records. Docker execution and visual browser acceptance are not claimed.

## External review references

- [Official BSA text](https://www.indiacode.nic.in/indiacode/bitstream/123456789/20063/1/aa202347.pdf): qualified counsel must review Section 63 and the certificate schedule for the actual electronic records and workflow. No software label establishes admissibility.
- [Etherscan V2 token transfer API](https://docs.etherscan.io/api-reference/endpoint/tokentx)
- [TRON confirmed token-history API](https://developers.tron.network/reference/get-trc20-transaction-info-by-account-address)
- [Circle CCTP deployments](https://developers.circle.com/cctp/references/contract-addresses) and [v1 MessageTransmitter source](https://github.com/circlefin/evm-cctp-contracts/blob/master/src/MessageTransmitter.sol)



## 2026-11-18 implementation update

Added complaint wallet/time/asset/amount intake with preserved candidate selection, reviewed label version history and revocation, VASP amounts/causal paths/recommendations, durable periodic in-app monitoring, case assignment and supervisor review, printable HTML reports, operational metrics and a ground-truth evaluation CLI.

Movement support now includes opt-in Geth callTracer internal EVM native transfers, strict registered direct Uniswap v2 swap continuations and CCTP v1 burn/mint-proven continuations. These are deliberately restricted adapters, not general DeFi/bridge coverage. The registry must be independently reviewed by an operator. Destination case selection remains manual; token transformations and separate continuation cases do not form a universal cross-chain loss ledger.

NCRP/SAHYOG remain unconnected: only a generic authorised intake API is implemented. Approval, credentials and schemas were not supplied. No independently verified live-case benchmark dataset was supplied, so accuracy, time savings and recovery improvements remain unproven. The evaluation tooling measures supplied results and explicitly distinguishes controlled fixtures from declared independent data.

The earlier feature table describes the prior baseline; the README update above supersedes it for the newly added scope. Existing data is retained: new tables are created on backend/worker startup; no existing case or evidence is reset. Older results require a new run to gain causal paths.

Verification for the 2026-11-18 update: 32 automated tests passed (one upstream Starlette/httpx deprecation warning); TypeScript/Vite production build passed; a separate preview database and loopback servers were used to confirm automatic development access and render the complaint intake workspace in the browser. Preview servers were stopped afterward. This was a UI smoke check, not a live-chain or approved-integration acceptance test. Original case data was not replaced.

The tracing version is now `tracex-investigation-3.0`. Historical v2 results are retained; exact offline replay requires the original tracing version. New v3 cases can be replayed with v3. Run new cases to obtain allocation paths and the new result structure.


## 2026-11-19 continuation update — tracing v3.1

Implemented background response checkpoints, fixed run cutoff/confirmation policy/label snapshot, automatic time-slice continuation, bounded transient-provider retries, fairer worker scheduling, preserved provisional results and progress, single-click resume and fresh reruns, transaction-hash-only intake, and an answer-first result summary with an explicit empty-registry warning. Offline replay spans all slices and distinguishes TRON account paths. Finalization guards prevent in-progress results being used for reports, notices, monitoring baselines or approvals.

The checkpoint preserves provider responses and rebuilds the chronological ledger, rather than serializing the complete heap/lot/page frontier. This avoids refetching successful requests but still incurs CPU/database work when rebuilding long traces. Incremental chain indexing, automatic protocol discovery, incremental monitoring and a comprehensive sourced VASP registry remain open. No original local case was replaced or automatically re-investigated in this pass.

See CONTINUE_HERE.md for final verification, implementation notes, current limitations and the next acceptance scenario. No commit or push was performed.

Final verification for this continuation: **44 tests passed**, TypeScript/Vite production build passed, Python compilation passed, and tracked-file whitespace checks passed. One upstream Starlette/httpx deprecation warning remains. Tests include interrupted continuation, hash tampering, cross-slice offline replay, confirmation-policy stability, bounded provider retry, cancellation, permissioned fresh reruns and fair scheduling. No new live-chain or browser-visual acceptance result is claimed.

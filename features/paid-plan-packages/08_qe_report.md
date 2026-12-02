# QE report

QE-VERDICT: A-

Production deployment is verified on 2026-12-02; see `10_release.md`.
Web and worker use the same tested application image and migration 018 is applied.

## Independent review

Native review used the installed producer and three witnessed cycles. The third
cycle independently verified only release completion wording and closed with no
unresolved conditions. An available gpt-6.2-astra reviewer independently rechecked
release evidence for the primary role; its receipt explicitly records replacement
of the earlier unavailable primary agent. Primary: gpt-6.2-astra, A-;
ESTIMATED precision: gpt-6.1-sol, A-/92; test review: gpt-6.2-sol, 9/10. All actual families
are codex. This is cross-model verification within OpenAI, not a Claude run.
Each reviewer wrote its own receipt. Project hooks were registered but native
trust/execution was not established; project gates ran explicitly.

## Verification

| Check | Observed result |
| --- | --- |
| Final isolated PostgreSQL/Redis Docker suite | MEASURED (`npm test`): 80 files, 1,313 tests passed, zero skips; container exit 0, no OOM |
| New/extended billing and credit scenarios | MEASURED (targeted `npm test`): 40 targeted integration tests passed |
| Corrected schema/source/container guards | MEASURED (targeted `npm test`): 67 targeted tests passed |
| TypeScript | Full workspace and test checks passed |
| Lint, whitespace and project guard | Passed; project guard reports no violations |
| Docker Chromium | 263 distinct cases passed across five suites; initial 262/263 plus passing 18/18 focused rerun after fixing screenshot output path |
| Mutation experiments | Four controls passed; all four corresponding mutants failed through assertions |
| Production build | Exit 0; image built from commit 4757f6d |
| Process | K1, K2, OpenSpec strict, code-target admission, amendment resolution and native review closure passed |

Browser cases cover 320px reflow, light/dark layouts, accessibility/zoom,
checkout acceptance/reload, owner refresh and paid/legacy/unavailable balances.
They use fixture pages and dedicated Docker Chromium. No cross-browser claim.

The final Docker run uses the internal db/redis aliases so its compose-DNS SSRF
case executes. An earlier foreground run was interrupted by SIGTERM near an
outer two-minute deadline; it was not counted as a complete run. The first
completed Docker run exposed four stale guard expectations, then the final
complete run above verified their corrections. No application exception was
hidden by these fixture/guard corrections.

Mutation experiments ran in a separate source copy. Disabling the credit
increment, the outer rollback, the new commercial-version guard or the selected
bot-slot guard caused the corresponding real-PG test to fail. Workspace source
was not mutated. This is targeted discrimination evidence, not exhaustive
mutation or line/branch coverage.

## Acceptance and ADR fitness

FR-1/ADR-001: new prices and immutable question terms are tested with stale
browser versions, unchanged existing retries and selected slot boundaries.
FR-2/ADR-001: duplicate fulfillment, failed grant/outbox transactions, live
renewal carry, lapse and upgrade are verified without resetting usage.
FR-3/FR-4/ADR-001: twenty actual owner/widget handler requests share one final
credit; one embedding and completion occur. Each hard cap rolls back all debits.
FR-5/ADR-002: migrated paid/operator/pre-006 monthly counters retain usage;
the last available question succeeds and the next refuses without a credit grant.
FR-6: witnessed account-lock queues exercise transfer, operator assignment,
erasure, first-delivery payment reconciliation and no model calls after refusal.
FR-7: authoritative balances and compatible visitor messages have server and
browser coverage. MEASURED (`npm test`, build, types and production checks): FR-8 is complete;
backup, migration, matching healthy web/worker images, public routes and off-mode
payments are verified in the release record.

## Findings ledger

| Finding | Severity | Status | Round | Author | Title |
|---------|----------|--------|-------|--------|-------|
| PPP-QET-1 | HIGH | fixed | 1 | codex | Missing v2 operator/payment and erasure/payment/question race evidence |
| PPP-QET-2 | HIGH | fixed | 1 | codex | Migrated legacy/operator rights needed runtime monthly read and admission checks |
| L1 | MEDIUM | named-limit | 1 | codex | Existing PDF/worker paid ingestion limits can depend on expiry housekeeping |
| L2 | MEDIUM | named-limit | 1 | codex | Existing widget badge/Origin pre-admission timing is outside purchased-credit accounting |

The first two findings were independently verified against the corrected tests.
The named limits predate this change; ingestion and widget authorization were
not represented as fully redesigned. Real merchant settlement, live email
delivery and production contention are not established by fake-provider tests.

## Evidence locations

Private local evidence: `.secrets/paid-plan-packages/full-tests-verified.log`,
`browser-tests.log`, `full-typecheck.log`, `qe-r1-targeted-tests.log`,
`qe-r1-static.log`, `regression-guard-fixes.log`, `mutation-results.json`,
`production-build.log`, `project-guard.json` and native QE round records.
No credentials or raw customer content are published with this report.

## QE ledger receipt

Fresh manual QE ledger write (no auto experiment claim):

```json
{"ok":true,"kind":"ledger","stage":"qe","verdict":"written","exit":0,"reason":"appended and verified by re-reading the tail","blocking":false,"target":"/home/rag-sales-chatbase/.dz/feature-adr/run-cost-ledger.jsonl"}
```

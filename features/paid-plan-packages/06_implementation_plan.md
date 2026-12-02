# Implementation plan

Inputs read: 01_requirements.md, 02_research.md, 03_adr/001-grant-purchased-answer-credits.md, 03_adr/002-preserve-legacy-entitlements.md, 04_domain_model.md, 05_architecture.md, existing payment/quota/erasure code and UI consumer audit.

## Goal state

New checkout sells 1,990 RUB / 3,000 questions or 9,990 RUB / 15,000 shared
questions and thirty access days. Verified payment grants exactly once; every
paid question atomically consumes current-owner credits and hard limits before
model calls. Old terms remain exclusive and unchanged. Owners see authoritative
balance, expiry and renewal rules. Payments stay test/off. Search is a later
audit and plan only; support and Resend follow in separate sequential tasks.

## Tasks and dependency order

### TASK-1 — Immutable purchase terms and schema (FR-1, FR-5; ADR-001, ADR-002)

Add migration 018, plan constants, payment-intent terms and constrained credit
grants. Preserve existing legacy defaults and immutable old intents. New helpers
and exports follow the architecture interfaces; validate new names with K1.
Precondition: design review, OpenSpec strict validation and K2 pass.
Effect: schema and contract available for all following backend/UI tasks.

### TASK-2 — Payment fulfillment and lifecycle (FR-2, FR-5, FR-6; ADR-001, ADR-002)

Depends TASK-1. Insert grants in the verified payment transaction; carry only live
credits on renewal, add exactly the purchased quantity on upgrade, never reset
usage. Block legacy/new mixing at checkout and fulfillment. Operator replacement
revokes grants; erasure deletes them. Preserve payment/event/outbox/commission
idempotency and reconciliation. Test in tests/billing.integration.test.ts and
tests/paid-answer-credits.integration.test.ts.

### TASK-3 — Atomic answer admission (FR-3, FR-4, FR-6; ADR-001)

Depends TASK-1. Resolve current owner under account-before-bot locks and fresh
database time; retry changed widget ownership in a fresh transaction. Savepoint
wraps grant debit and existing hard caps, with complete rollback on refusal.
Keep Free/legacy monthly rules. Catch unavailable ownership as existing not-found
at cabinet/widget boundaries. Preview unchanged. Verify real PostgreSQL locking,
expiry and transfer in tests/paid-answer-credits.integration.test.ts, retaining
tests/quota.concurrency.test.ts and visitor/cabinet integration regressions.

### TASK-4 — Authoritative reads and refusal semantics (FR-5, FR-7; ADR-001, ADR-002)

Depends TASK-1 and TASK-3. Implement readAnswerAllowance including account-only
zero-bot paid reads and bot ownership verification. Free/legacy account reads
must not aggregate bot-month limits. Refusals distinguish paid package from
calendar-month and day limits without disclosing owner balances to visitors.
Preserve cached-widget HTTP response shape and contact handoff.

### TASK-5 — Pricing, checkout and cabinet interface (FR-1, FR-7; ADR-001, ADR-002)

Depends frozen TASK-1 interfaces; final integration after TASK-4. Update canonical
prices/quantities on three pricing cards, comparison, FAQ and upgrade page.
Add AnswerAllowancePanel to dashboard, bot and Studio views; show shared scope,
remaining, total and expiry; refresh server state after owner questions.
Describe early renewal carry and lapse accurately. Legacy clients get actionable
checkout conflict copy. Preserve tokens, themes, Onest and existing interaction.
No legal-document regeneration or new marketing claims.

### TASK-6 — Integration, concurrency and compatibility checks (FR-1, FR-2, FR-3, FR-4, FR-5, FR-6, FR-7; ADR-001, ADR-002)

Tests may be authored alongside TASK-2/3/5 using the frozen interfaces. Run once
backend/UI integrated. New tests/paid-answer-credits.integration.test.ts covers
all ADR-001/002 confirmations assigned there; tests/billing.integration.test.ts
covers payment/legacy confirmations. Include 20 simultaneous owner/visitor
questions across bots with one credit: one admitted, nineteen denied, one
embedding and one completion. Denied hard cap must leave no credit/counter debit.
Exercise early renewal, lapse, upgrade, calendar crossing, post-lock expiry,
operator replacement, transfer/erasure and no-bot reads. Meaningful failure
injection proves concurrency and rollback tests detect regression.
Update old caller fixtures to authenticated owner accountId and revised prices.
Run typecheck, lint, local DB tests and selected browser tests for changed screens.
Browser Chromium runs only in dedicated Docker at 320/390/1440, light/dark, axe
and zoom/reflow. Existing regression suites include customer-trust billing/auth,
account-erasure, visitor-ask, bot-cabinet, partners, theme and widget API.

### TASK-7 — Independent QE and deployment (FR-8, FR-7; ADR-001, ADR-002)

Depends all other tasks. Separate reviewers assess requirements, security and
test strength; resolve actual findings and close measured review convergence.
Run stage 7/8/9 gates and local production build. Commit and push reviewable
chunks without GitHub CI. Back up schema/data privately, apply additive migration,
deploy web/worker artifacts consistently and check public routes, owner SSR and
runtime payment mode. Keep previous images and record rollback limitations:
old code cannot safely spend new credits after v2 purchases; switch payments
off and roll forward or use a compatible patch, not blind old-image rollback.
Do not delete grants or production volumes to roll back. Remove only task-owned
temporary build/browser cache after evidence is saved.

## Parallel groups and checkpoints

Group A: TASK-1 then backend TASK-2/3/4 by one owner; independent integration
tests can be authored against contracts. Group B: TASK-5 UI after K2, separate
files. Join for TASK-6, then independent TASK-7. Root coordinates integration,
process gates, tests, commits and release. Four native agent slots; cross-model
review uses available OpenAI models, all truthfully family codex. No Claude run
is claimed. Stage 6 must pass before application code, stage 8/9 before release.

## Risks and amendments

Principal risks: duplicate money grants, partial quota debit, stale owner/expiry,
reviving expired credits, or misleading account totals. Database constraints,
lock ordering, immutable terms and independent concurrency tests address them.
Existing native hook trust/execution is not established; invoke project gates
explicitly and preserve actual receipts. Review corrections below are structural and independently verified before code.

## Amendments

- AM-1 (QC-1, PPP-R1): Require rendered purchase_terms_version for new intent keys; stale/missing refuses before provider; old retries remain immutable. UI reloads the full page before re-acceptance. Confirmation: prevents stale-page pricing → test `stale commercial terms refuse new checkout but preserve original retries` in `tests/billing.integration.test.ts` (fails if reverted).
- AM-2 (QC-2): Check existing associated-bot slot count under account lock at new checkout and fulfillment. Refuse excess without deleting bots; late excess records reconciliation. Assert exactly one/ten nondeleted associated bots is accepted, and one above is refused; stale commercial tests assert zero new intents/provider calls and unchanged old-key snapshot/binding. Confirmation: prevents a one-bot purchase funding retained Studio bots → test `package slots are checked at checkout and fulfillment without deleting bots` in `tests/billing.integration.test.ts` (fails if reverted).

EXPECTED_CODE_TARGETS:
- packages/db/migrations/018_paid_answer_credits.sql
- packages/db/src/answer-entitlements.ts
- packages/db/src/index.ts
- packages/db/src/payments.ts
- packages/db/src/tariffs.ts
- packages/db/src/erasure.ts
- packages/db/src/answers.ts
- packages/db/src/quota.ts
- packages/db/src/ceilings.ts
- packages/rag/src/constants.ts
- packages/rag/src/answer.ts
- apps/web/src/server/cabinet-deps.ts
- apps/web/src/server/cabinet-handler.ts
- apps/web/src/server/widget-ask-deps.ts
- apps/web/src/app/pricing/Pricing.tsx
- apps/web/src/app/pricing/page.tsx
- apps/web/src/app/upgrade/UpgradeScreen.tsx
- apps/web/src/app/upgrade/page.tsx
- apps/web/src/app/dashboard/page.tsx
- apps/web/src/app/dashboard/BotListScreen.tsx
- apps/web/src/app/dashboard/CabinetViews.tsx
- apps/web/src/app/dashboard/AnswerAllowancePanel.tsx
- apps/web/src/app/dashboard/bots/[botId]/page.tsx
- apps/web/src/app/dashboard/bots/[botId]/BotScreen.tsx
- apps/web/src/app/dashboard/bots/[botId]/BotExtrasViews.tsx
- apps/web/src/app/dashboard/studio/page.tsx
- apps/web/src/app/dashboard/studio/StudioScreen.tsx
- apps/widget/src/api.ts
- tests/paid-answer-credits.integration.test.ts
- tests/billing.integration.test.ts
- tests/theme.test.ts
- tests/browser/design-shell.test.ts
- tests/browser/billing.test.ts
- tests/browser/bot-cabinet.test.ts
- tests/browser/partners.test.ts
- tests/customer-trust-ssr.unit.test.ts
- tests/browser/verify-audit.test.ts
- apps/web/src/server/billing-handler.ts
- apps/web/src/server/billing-deps.ts
- packages/db/src/bots.ts
- packages/db/src/widget.ts
- packages/db/src/public-page.ts
- packages/db/src/studio.ts
- tests/quota.concurrency.test.ts
- tests/visitor-ask.integration.test.ts
- tests/bot-cabinet.integration.test.ts
- tests/partners.integration.test.ts
- tests/customer-trust-billing.integration.test.ts
- tests/customer-trust-auth.integration.test.ts
- README.md
- docs/canon.md
- tests/account-erasure.integration.test.ts
- tests/bot-isolation.test.ts
- tests/browser/next-navigation-shim.ts
- tests/billing-provider.integration.test.ts
- tests/fixtures/billing-harness.ts
- vitest.browser.config.ts
- tests/database.integration.test.ts
- tests/billing.unit.test.ts
- tests/customer-trust-boundaries.unit.test.ts
- tests/compose.test.ts
- tests/enums.test.ts
- tests/widget-ask.unit.test.ts
- tests/fixtures/postgres-lock-barrier.ts

# Code changes

## Implementation

Migration018 adds immutable purchase terms and constrained per-payment grants.
Payment fulfillment grants questions with access/outbox/commission atomically;
renewal carries live balances, operator replacement revokes grants and erasure
removes private rows. Answer admission resolves current ownership and expiry
under locks, then debits credits and hard caps together before model calls.

New checkout binds the rendered commercial version, preserves old retries and
checks associated bot slots again at fulfillment. Pricing/checkout show package
quantity and renewal rules. Dashboard, bot and Studio consume authoritative
balances; owner questions refresh the server view. Cached widget refusal shape
stays compatible. Old paid/manual monthly semantics remain explicit.

## Verification at implementation handoff

RAG/database builds and web/test TypeScript checks passed. Targeted real-PG
billing/credit/erasure/auth tests passed. Docker Chromium passed263 unique tests
across five changed UI suites; initial artifact-path/environment access failures
were fixed and the affected suite rerun passed. Full regression, independent
QE and production release remain pending until their separate reports.

No new runtime dependency or GitHub CI. Browser configuration disables reading
private production .env; explicit fixture environment is used instead.

## Changed code and tests

- `README.md`
- `apps/web/src/app/dashboard/AnswerAllowancePanel.tsx`
- `apps/web/src/app/dashboard/BotListScreen.tsx`
- `apps/web/src/app/dashboard/CabinetViews.tsx`
- `apps/web/src/app/dashboard/bots/[botId]/BotScreen.tsx`
- `apps/web/src/app/dashboard/bots/[botId]/page.tsx`
- `apps/web/src/app/dashboard/page.tsx`
- `apps/web/src/app/dashboard/studio/StudioScreen.tsx`
- `apps/web/src/app/dashboard/studio/page.tsx`
- `apps/web/src/app/pricing/Pricing.tsx`
- `apps/web/src/app/pricing/page.tsx`
- `apps/web/src/app/upgrade/UpgradeScreen.tsx`
- `apps/web/src/app/upgrade/page.tsx`
- `apps/web/src/server/billing-handler.ts`
- `apps/web/src/server/cabinet-deps.ts`
- `apps/web/src/server/cabinet-handler.ts`
- `apps/web/src/server/widget-ask-deps.ts`
- `apps/widget/src/api.ts`
- `docs/canon.md`
- `packages/db/migrations/018_paid_answer_credits.sql`
- `packages/db/src/answer-entitlements.ts`
- `packages/db/src/answers.ts`
- `packages/db/src/bots.ts`
- `packages/db/src/ceilings.ts`
- `packages/db/src/erasure.ts`
- `packages/db/src/index.ts`
- `packages/db/src/payments.ts`
- `packages/db/src/public-page.ts`
- `packages/db/src/studio.ts`
- `packages/db/src/tariffs.ts`
- `packages/db/src/widget.ts`
- `packages/rag/src/answer.ts`
- `packages/rag/src/constants.ts`
- `tests/account-erasure.integration.test.ts`
- `tests/billing-provider.integration.test.ts`
- `tests/billing.integration.test.ts`
- `tests/billing.unit.test.ts`
- `tests/bot-isolation.test.ts`
- `tests/browser/billing.test.ts`
- `tests/browser/bot-cabinet.test.ts`
- `tests/browser/design-shell.test.ts`
- `tests/browser/next-navigation-shim.ts`
- `tests/browser/partners.test.ts`
- `tests/browser/verify-audit.test.ts`
- `tests/customer-trust-auth.integration.test.ts`
- `tests/customer-trust-billing.integration.test.ts`
- `tests/customer-trust-boundaries.unit.test.ts`
- `tests/customer-trust-ssr.unit.test.ts`
- `tests/fixtures/billing-harness.ts`
- `tests/paid-answer-credits.integration.test.ts`
- `tests/theme.test.ts`
- `vitest.browser.config.ts`

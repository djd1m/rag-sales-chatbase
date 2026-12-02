# Architecture: paid plan packages

## C4 Context

Owners buy and inspect packages; visitors and owners consume questions through
existing handlers. Provider verification stays outside the database transaction.
Only trusted verified payments enter fulfillment. Browser plans, counts and
expiry dates never authorize a grant or answer.
[Context diagram](diagrams/architecture-context.mermaid).

## C4 Container

Next.js web and PostgreSQL retain the synchronous accounting boundary. Existing
Redis limits remain at the request door. The worker's paid-plan expiry pass is
housekeeping, not an authorization prerequisite. No new service, queue or job is
introduced. YooKassa remains off or on the existing test merchant throughout
this task. [Container diagram](diagrams/architecture-containers.mermaid).

## C4 Component

The new `packages/db/src/answer-entitlements.ts` module connects verified payment
fulfillment to atomic metering and the owner read model. It imports `pg` types,
catalog constants and low-level database helpers; it does not import payment or
web handlers. `payments.ts`, `answers.ts`, `tariffs.ts` and `erasure.ts` call it.
`quota.ts` remains the proven hard-counter implementation.
[Component diagram](diagrams/architecture-c4.mermaid).

## Sequence flows

1. **New checkout:** authenticate and validate as today; lock the account, reject
   active legacy/manual paid rights, freeze price/plan/answer terms/duration with
   existing fiscal/legal snapshot, commit, then contact the payment provider.
   An existing intent is retried using its immutable snapshot.
2. **Verified fulfillment:** claim event and lock payment/intent in existing order;
   lock account; recheck current status, plan and mode; capture database time;
   record money, extend access/live credits, insert one grant, update successful
   intent, purchase mail and commission; commit together. Provider unavailability
   before verification creates none of these writes.
3. **Answer:** discover candidate current owner, lock that account `FOR NO KEY
   UPDATE`, lock bot `FOR SHARE`, recheck current ownership/status and owner-chat
   session account, then capture database time. A changed widget owner restarts
   discovery in a new transaction, at most three attempts; no second account is
   locked out of order. An absent/inactive/unauthorized owner or bot stops before
   quota or model calls with the existing not-found result.
4. **Admission:** open `SAVEPOINT answer_quota`; in paid_credits mode increment one
   oldest live grant with `used < granted`. Call existing `chargeQuota` for the
   relevant visitor/IP/bot-day/global scopes. In Free/legacy mode retain the
   bot-month scope. Roll back the outer savepoint on any denial; commit on full
   admission, then perform embedding/search/generation. Do not call
   `consumeQuota` on a separate connection.
5. **Compatibility:** active legacy blocks new v2 checkout. An incompatible late
   old payment on active v2, or a v2 payment arriving after operator assignment,
   records `entitlement_conflict` for review without changing access or grants.
6. **Lifecycle:** transfer never moves/restores grants; explicit operator
   replacement revokes them; erasure deletes them before final tombstoning.

See [payment sequence](diagrams/sequence-payment.mermaid),
[answer/refusal sequence](diagrams/sequence-answer.mermaid) and
[legacy sequence](diagrams/sequence-legacy.mermaid).

## Data and storage

Add only `packages/db/migrations/018_paid_answer_credits.sql`; applied migrations
001–017 are immutable. The existing migration runner discovers the new SQL.

| Storage | New fields / constraints |
| --- | --- |
| account | `answer_entitlement_mode text NOT NULL DEFAULT 'legacy_month'`, allowed values `legacy_month`, `paid_credits` |
| payment_intent | `answer_terms_version text NOT NULL`, `answer_questions integer NULL`, `paid_days integer NOT NULL`; version/quantity checks described below |
| payment | Extend existing `review_reason` CHECK with `entitlement_conflict`; retain all current reasons |
| paid_answer_grant | `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `account_id uuid NOT NULL REFERENCES account ON DELETE CASCADE`, `intent_id uuid NOT NULL UNIQUE REFERENCES payment_intent ON DELETE CASCADE`, `payment_id uuid NOT NULL UNIQUE REFERENCES payment`, `purchased_plan text NOT NULL`, `terms_version text NOT NULL`, `granted integer NOT NULL`, `used integer NOT NULL DEFAULT 0`, `available_at timestamptz NOT NULL`, `expires_at timestamptz NOT NULL`, `revoked_at timestamptz NULL`, `created_at timestamptz NOT NULL DEFAULT now()` |

Grant constraints: paid purchased plan, `terms_version = purchase-credits-v1`,
`granted = 3000` for Nobadge or `15000` for Studio under this version,
`0 <= used <= granted`, `expires_at > available_at`. Add partial lookup index
`paid_answer_grant_live_account` on `(account_id, expires_at, created_at, id)`
where `revoked_at IS NULL`. Time-dependent liveness is evaluated by queries,
not an index predicate using the current clock.

Backfill all existing intents as `legacy-calendar-v1`, `answer_questions = NULL`,
`paid_days = 30`, preserving price and every fiscal/legal/binding field. New
verified checkout explicitly supplies `purchase-credits-v1`, 3000/15000 and 30.
Retain a legacy-compatible default for old direct creation paths; do not make
omitted terms silently buy new rights. The exported `createPaymentIntent` path
remains explicit about its legacy terms. Version checks allow NULL questions
only for legacy and require the version/plan-specific quantity for v2.

On renewal, extend only this account's nonrevoked grants with
`expires_at > decision_time` and `available_at <= decision_time`, including
exhausted live grants so total/used history remains coherent. New grant expiry
equals the new account paid expiry. Never reset `used` or extend expired rows.
Only an active purchased-credit episode may carry credits; a fresh purchase
after expiry starts a new episode. No reset worker is added.

`quota_counter` scope/period constraints and `QUOTA_BOT_MONTH_PAID` stay intact.
The latter remains the legacy commercial monthly ceiling. New paid packages
use constants for purchased volume and retain configured technical day caps.
`paid_answer_credits` is an answer refusal code, not a stored quota_counter scope.

Erasure already deletes payment intents under its intent-before-account lock
protocol; the grant intent FK can cascade, but `eraseAccountRowsTx` must also
explicitly delete grants by account. Account tombstones prevent relying solely
on `ON DELETE CASCADE`. Existing payment/commission retention stays unchanged.

## API design

New catalog exports in `packages/rag/src/constants.ts`:

```ts
PLAN_PRICE_MINOR = { nobadge: 199_000, studio: 999_000 };
PAID_ANSWER_QUESTIONS = { nobadge: 3_000, studio: 15_000 };
ANSWER_TERMS_VERSION = 'purchase-credits-v1';
```

Keep `BOTS_BY_PLAN` (1/1/10) and `PAID_PLAN_DAYS` (30). New module exports from
`packages/db/src/answer-entitlements.ts`, re-exported by `packages/db/src/index.ts`:

```ts
type AnswerTermsVersion = 'legacy-calendar-v1' | 'purchase-credits-v1';
interface PurchasedAnswerTerms {
  version: 'purchase-credits-v1';
  questions: number;
  paidDays: 30;
}
interface PaidCreditBalance {
  granted: number;
  used: number;
  remaining: number;
  expiresAt: string | null;
}
interface AnswerAllowanceView {
  kind: 'free_month' | 'legacy_month' | 'paid_credits';
  scope: 'bot' | 'account';
  plan: 'free' | 'nobadge' | 'studio';
  planSource: 'none' | 'payment' | 'operator';
  paid: PaidCreditBalance | null;
  monthly: {
    limit: number;
    used: number;
    remaining: number;
    resetsAt: string;
    entitlementEndsAt: string | null;
  } | null;
}
class AnswerEntitlementUnavailableError extends Error {}
function grantPaidAnswerCreditsTx(tx: PoolClient, input: {
  accountId: string; intentId: string; paymentId: string;
  purchasedPlan: 'nobadge' | 'studio'; terms: PurchasedAnswerTerms;
  now: Date; newPaidUntil: Date;
}): Promise<void>;
function revokePaidAnswerCreditsTx(
  tx: PoolClient, accountId: string, now: Date
): Promise<void>;
function readAnswerAllowance(pool: Pool, ceilings: Ceilings, input: {
  accountId: string; botId?: string;
}): Promise<AnswerAllowanceView | null>;
```

The grant/revoke `Tx` helpers require the caller's existing account lock. The grant
helper is called only after verified fulfillment has resolved compatibility and
the previous account episode; it must never accept client-authored terms. Revoke
marks all nonrevoked account grants, including expired ones, without deleting
their usage. Helper validation rejects malformed quantities, dates and versions.

Change existing `AnswerQuotaInput` in `packages/db/src/answers.ts` to:

```ts
type AnswerQuotaInput =
  | { mode: 'widget'; botId: string; visitorSession: string; ipPrefix: string }
  | { mode: 'owner'; botId: string; accountId: string }
  | { mode: 'preview'; browserSession: string };
```

`chargeAnswerQuota` keeps `Promise<ChargeDecision>`. It privately resolves and
locks the current entitlement and debits a grant in the same transaction. An
ownership/status failure throws `AnswerEntitlementUnavailableError`, caught by
widget/cabinet wiring to return existing `{ status: 'not_found' }`; no new widget
HTTP result is introduced. Database failure remains service unavailable and must
not be disguised as an exhausted package. A paid exhaustion returns scope
`paid_answer_credits`; cabinet wording names the account package.

Payment entrypoints keep their existing routes and immutable idempotency behavior.
Extend checkout's result union and handler with HTTP 409
`legacy_entitlement_active`. Extend `ApplyPaymentOutcome` and payment review CHECK
with `entitlement_conflict`; status becomes reconciliation-required only when it
cannot invalidate an already successful intent. No grant is created in this path.
Recheck modes during fulfillment to cover operator/late-payment races after checkout.

### Read model and UI contract

`readAnswerAllowance` authorizes an active account and optionally its current
active owned bot. Missing/foreign/inactive input returns null. A single consistent
database read projects current effective plan, mode, database time and grants.
No cache or client-provided balance participates in admission.

For `paid_credits`, `scope = account`, `monthly = null`; sum live grants for that
account even when it owns zero bots. All current owned bots show the same balance.
Totals are `SUM(granted)`, `SUM(used)`, `SUM(granted-used)`, parsed as safe integers.
Expiry is the active paid access boundary; live grant expiry must match it. Missing
grants produce zero available credits with the access expiry, never a free budget.

For `free_month` and `legacy_month`, `scope = bot`, `paid = null`. Account-only
reads return `monthly = null`; never sum unrelated per-bot monthly limits.
When a bot is supplied, use its existing `bot_month_answers` counter, the correct
Free/legacy ceiling, Moscow's next calendar-month start, and the legacy paid
expiry when finite. Indefinite operator/pre-006 rights have no entitlement end.

Dashboard, Studio and bot screens consume this projection. Replace MonthBanner
for paid mode, show remaining/shared/expiry information, and refresh after owner
questions so usage is not left stale. Pricing and checkout explain immediate
credits, thirty additional access days, early-renewal carry and no carry after a
lapse. Legacy UI names its monthly/manual policy and why new checkout is blocked.

## Observability

Logging: retain current warning/error logs for failed billing or answer handling.
Do not log request text, email, serialized checkout bodies, provider credentials
or raw payment payloads. Normal credit exhaustion is an expected refusal, not an
exception log. Entitlement incompatibility is visible through the existing
payment `needs_review` and `review_reason` fields.

Counts: release/operator checks compare successful v2 intents with grant counts
and count `entitlement_conflict` payments awaiting review. Existing visitor
`question_log` refusal counts remain useful but do not distinguish every scope;
owner-chat questions continue not to write question text/history into that log.
No new metrics platform or claim of per-scope telemetry is introduced.

Outside symptoms: incorrect overcharging appears as too few remaining questions;
missing grants appear as immediate paid exhaustion; conflict appears as checkout
409 or reconciliation-required status. Owners notice in cabinet/checkout, and
the operator notices through the existing payment review query and release
aggregate checks. Integration tests assert quantity conservation before release.

## Proposed file ownership and verification

| Area | Files |
| --- | --- |
| New storage/domain | `packages/db/migrations/018_paid_answer_credits.sql`, `packages/db/src/answer-entitlements.ts` |
| Billing/catalog | `packages/db/src/payments.ts`, `packages/db/src/tariffs.ts`, `packages/db/src/index.ts`, `packages/rag/src/constants.ts` |
| Atomic admission | `packages/db/src/answers.ts`, `packages/db/src/ceilings.ts`, `apps/web/src/server/widget-ask-deps.ts`, `apps/web/src/server/cabinet-deps.ts`, `apps/web/src/server/cabinet-handler.ts` |
| Lifecycle/current plan | `packages/db/src/erasure.ts`, `packages/db/src/bots.ts`, `packages/db/src/widget.ts`, `packages/db/src/public-page.ts`, `packages/db/src/studio.ts` where effective-plan or read projection changes are needed |
| Billing response | `apps/web/src/server/billing-handler.ts`, `apps/web/src/app/upgrade/UpgradeScreen.tsx`, `apps/web/src/app/upgrade/page.tsx` |
| Pricing/cabinet/Studio | `apps/web/src/app/pricing/page.tsx`, `apps/web/src/app/pricing/Pricing.tsx`, `apps/web/src/app/dashboard/page.tsx`, `apps/web/src/app/dashboard/studio/page.tsx`, their existing view components, `apps/web/src/app/dashboard/bots/[botId]/page.tsx`, `BotScreen.tsx`, `BotExtrasViews.tsx` |
| Focused accounting tests | New `tests/paid-answer-credits.integration.test.ts`; existing `tests/quota-keys.test.ts`, `tests/quota.concurrency.test.ts`, `tests/billing.integration.test.ts`, `tests/customer-trust-billing.integration.test.ts` |
| Caller/lifecycle/browser regressions | Existing visitor/cabinet/widget/partner/erasure integration suites and billing/cabinet/partner browser suites |

All ordinary paid entrypoints reach `chargeAnswerQuota`: widget and public-page
questions through widget wiring, authenticated owner tests through cabinet
wiring. Preview keeps its own unchanged quotas. Preserve the existing Free and
legacy builders/tests while adding paid hard-cap composition; never remove a
daily/global cap to make a nominal package fit a test.

Required failure/race tests include shared last credit, each hard-cap rollback,
renewal versus debit, transfer versus debit, operator replacement versus payment,
erasure versus payment/charge, month boundary, exact expiry without watchdog,
late old intent, duplicate payment and zero-bot account reads. ADR Confirmation
names are the implementation/QE contract; they are proposed, not already run.

## Deployment and rollback boundary

Build/typecheck and meaningful local PostgreSQL/browser checks precede deployment;
root owns their execution plan and evidence. Apply the additive migration using
the existing runner, with verified backup/recovery steps from the deployment
plan. Do not run mixed old/new web writers: old code applies monthly charging and
does not understand credit-mode accounts. Coordinate web/worker version rollout.

Before any v2 grant, old-code rollback may leave additive schema in place, subject
to the migration/fixture verification. After v2 grants exist, rolling back to code
that ignores them is unsafe; use a compatible fix or keep service unavailable
while restoring a verified consistent version. Never drop payment/grant history
or reset used balances as a rollback shortcut. No migration or deployment is
performed by this design artifact. K1, K2, independent review and test evidence
are recorded by their respective owners; this author does not certify them.

## Review corrections: commercial assent and retained bot slots

A new UpgradeScreen receives purchaseTermsVersion from its server-rendered page,
using ANSWER_TERMS_VERSION alongside price and question volume. The POST body adds
purchase_terms_version. openVerifiedPaymentIntent accepts purchaseTermsVersion?:
string and checks it against ANSWER_TERMS_VERSION ONLY after its existing-intent
lookup/retry branch. New requests with missing/stale versions return
purchase_terms_changed (HTTP 409) before writing an intent or contacting the
provider. Existing idempotency keys continue using their immutable snapshots even
when their page version is old or absent. On this conflict UI must offer a full
page reload/review with acceptance cleared; do not silently replace the version
while leaving an old price in the rendered page. The version identifies the
whole commercial package, including price; future catalog changes bump it.
The current imported public offer refers to the pricing page; no legal-document
rewrite is necessary. Its unreachable historical fallback is not the live offer.

While holding account FOR NO KEY UPDATE, new package checkout counts bots with
(account_id = account OR studio_account_id = account) AND status <> 'deleted',
the existing lockAccountBots slot policy. Refuse above BOTS_BY_PLAN[selected]
with bot_limit_conflict (HTTP 409): choose a suitable package or remove extra
bots. Never silently delete or suspend them. Verified v2 fulfillment repeats
the count under the same lock, because ownership/slots can change after checkout;
excess slots record entitlement_conflict for reconciliation without grants or
access changes. Historical intents retain historical semantics. New creation
and transfer already serialize with this account lock; test the late conflict.

The existing pre-admission widget badge/Origin checks remain. Their broader
pre-existing change-between-check-and-use race is not claimed fixed by this
accounting feature and does not authorize weakening any existing check.

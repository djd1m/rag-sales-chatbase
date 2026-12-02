# ADR-001: Grant purchased answer credits

## Status

proposed — reversible before the first purchase using these terms; revisit when a new allowance product is approved.

## Context

Paid access lasts thirty days while existing commercial answer counters reset by
calendar month and per bot. The approved offer is 1,990 RUB / 3,000 questions for
Nobadge and 9,990 RUB / 15,000 shared questions for Studio. Early renewal and
upgrade must preserve purchased rights, and concurrent questions must not exceed
the available pool. Existing visitor/IP/bot-day/global limits remain mandatory.

## Decision Drivers

1. D1, high: each accepted payment buys its allowance exactly once (FR-1, FR-2).
2. D2, high: all current owned bots and owner testing share atomic admission (FR-3, FR-4, FR-6).
3. D3, high: expiry and calendar boundaries cannot create unpaid questions (FR-2, FR-4).
4. D4, medium: reuse the existing database and payment transaction; expose explainable balances (FR-7, NFR).

## Considered Options

### A. Purchased-credit grant ledger

Pros: ties each quantity to an immutable purchase; preserves used counts; supports
immediate renewal and one shared account balance. Cons: adds a table and an
aggregate read; renewal must extend only still-live grants.

### B. Queued thirty-day allowance windows

Pros: gives every purchase an isolated start/end and simple periodic usage.
Cons: early renewal does not immediately supply questions; Studio upgrade can
enable features while its new allowance waits for the old prepaid time to end.

### C. One account counter reset whenever paid expiry changes

Pros: few columns and a simple dashboard read. Cons: loses purchase attribution,
reset semantics discard usage or remaining rights, and upgrade/renewal can create
unpaid allowance. A separate immutable grant record would still be needed to audit it.

## Decision Matrix

| Driver | Weight | A. Grant ledger | B. Queued windows | C. Reset counter |
| --- | --- | --- | --- | --- |
| D1 | High | One grant per payment and intent | One window per purchase | Needs additional attribution |
| D2 | High | Account lock and guarded debit | Account/window locks | Account lock possible |
| D3 | High | Live-grant expiry, no reset | Exact windows | Renewal changes usage semantics |
| D4 | Medium | Existing stack; explicit balance | Extra window-selection UI | Simplest read; ambiguous history |

## Decision

Implement `packages/db/src/answer-entitlements.ts` and additive migration
`018_paid_answer_credits.sql`. Add `paid_answer_grant` with account, unique intent
and payment identities, purchased plan/terms, granted/used counts, availability,
expiry and revocation timestamps. Add immutable `answer_terms_version`,
`answer_questions`, `paid_days` to `payment_intent`.

Each applied `purchase-credits-v1` payment inserts exactly 3,000 or 15,000 credits,
available immediately, within the existing verified-payment transaction. Access
ends at `max(previous paid_until, database time) + 30 days`. Extend expiry of only
still-live, nonrevoked prior grants to that boundary; keep every prior `used`
count. Upgrade adds 15,000 and Studio capabilities without repricing previous
days. Expired and revoked grants never revive.

Charge under account `FOR NO KEY UPDATE`, then bot `FOR SHARE` with ownership
recheck. Use an outer `answer_quota` savepoint for one guarded credit increment
and existing `chargeQuota` hard counters. Any denial rolls back all debits. Commit
before embedding or generation. Resolve expiry after lock acquisition using
database time; never use a caller-supplied plan to choose the allowance.

`readAnswerAllowance` sums live account grants and returns `paid_credits`, account
scope, total/used/remaining and expiry. It supports account-only reads with zero
bots. If a bot is supplied, ownership is verified. Missing grants mean exhausted
paid credits, not Free or unlimited service. [Full interfaces](../05_architecture.md#api-design).

## Rationale

- D1: intent terms and unique grant identities preserve idempotency across catalog changes.
- D2: all charge and renewal paths already serialize on the account; the existing counter function retains its tested guard.
- D3: expiry filters and monotonic usage avoid both calendar refills and expired-credit revival.
- D4: no dependency or asynchronous balance repair is required; grant sums explain the UI.
- B is rejected because the owner selected immediate purchased questions; C is rejected because its simpler read does not preserve the approved accounting semantics.

## Consequences

### Positive

Purchased questions remain bounded independently of calendar boundaries and bot
count. Early renewal carries unused live credits, while every additional credit
is attributable to an accepted purchase. Global and daily safeguards remain intact.

### Negative / Accepted Downsides

Account requests serialize during a short database transaction. Mitigation:
network calls occur after commit and transactions acquire no unrelated account.
Renewal updates multiple live grants. Mitigation: indexed account lookup, guarded
expiry selection and integration tests for expired rows. Read-side sums require
safe conversion of PostgreSQL aggregate numbers.

### Follow-up ADRs

[ADR-002](002-preserve-legacy-entitlements.md) defines exclusive historical modes.
No additional feature or infrastructure ADR is required now.

### After-action Review

Owner: product owner and billing maintainer. Schedule: 2027-01-02 or one month
after deployment if later. Review whether account lock waits and grant counts
justify a read optimization while preserving a single authoritative balance.

## Checkout assent

New purchase terms include a rendered commercial version (price, volume, days).
Reject missing/stale versions for new intent keys before provider access; existing
keys retain immutable snapshots. A stale UI explicitly reloads before re-acceptance.

## Confirmation

- Required automated check: `tests/billing.integration.test.ts` — `stale commercial terms refuse new checkout but preserve original retries`.
- Method: isolated real PostgreSQL integration tests with concurrent requests and controlled expiry fixtures; browser verification of the account balance.
- Monitoring: existing payment-reconciliation/refused-limit outcomes plus aggregate grant/payment reconciliation during release checks.
- Success metric: one grant per accepted payment/intent; one admission from one remaining credit; zero partial debits on any denied cap; zero renewal or calendar-created credits.
- Owner: billing implementation owner; independent QE confirms named checks exist and pass.
- Load-bearing property: the purchased credit and every hard counter commit together exactly once, with bounded rights through renewal and expiry.
- Required automated check: `tests/paid-answer-credits.integration.test.ts` — `shared studio credit admits one concurrent owner and visitor question`.
- Required automated check: `tests/paid-answer-credits.integration.test.ts` — `global refusal rolls back purchased credit and narrower counters`.
- Required automated check: `tests/paid-answer-credits.integration.test.ts` — `early renewal carries live credits without reviving expired grants`.
- Required automated check: `tests/paid-answer-credits.integration.test.ts` — `studio upgrade adds fifteen thousand credits without resetting usage`.
- Required automated check: `tests/paid-answer-credits.integration.test.ts` — `calendar crossing preserves paid balance and resets only free monthly usage`.
- Required automated check: `tests/billing.integration.test.ts` — `duplicate payment fulfillment grants purchased questions once`.

These are planned check names, not claims of execution. Given two owned bots and
one remaining credit, when concurrent valid ordinary questions arrive, exactly
one reaches embedding and all committed counters increase by one. A database
error rolls back the transaction; a later model failure keeps the admitted charge,
matching existing attempt semantics. Database/model failures are testable with
the existing isolated database and fake gateway fixtures; no live provider is needed.

## Links

- [Requirements](../01_requirements.md): FR-1 through FR-4, FR-6, FR-7 and NFR concurrency/dependency constraints.
- [Research](../02_research.md), [domain model](../04_domain_model.md), [architecture](../05_architecture.md).

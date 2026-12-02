# ADR-002: Preserve legacy entitlements

## Status

proposed — reversible before rollout; revisit when a separately approved migration of active legacy contracts is required.

## Context

Existing monthly, operator and pre-006 paid rights cannot be inferred as a
purchased-credit balance. Historical intents may settle after rollout. Operator
grants can be indefinite, and a past Nobadge purchase did not promise a shared
ten-bot allowance. The root's read-only production aggregate contains no paid
accounts or payments, but migrated installations and delayed events still need
explicit compatibility behavior.

## Decision Drivers

1. D1, high: retain already promised terms and pending-order identity (FR-1, FR-5).
2. D2, high: never silently convert old counters or multiply historical rights after upgrade (FR-2, FR-5).
3. D3, high: every incompatible real payment remains available for reconciliation (FR-5, existing billing invariant).
4. D4, medium: keep the runtime and UI to three exclusive allowance kinds (FR-7, scope constraint).

## Considered Options

### A. Exclusive legacy and purchased-credit modes

Pros: preserves old rules without inventing credits; clear checkout and late-event
handling; no mixed allowance calculation. Cons: active legacy/manual users cannot
buy a new package until expiry or an explicit operator transition.

### B. Overlapping legacy monthly and purchased-credit pools

Pros: permits immediate new checkout while preserving old allowance.
Cons: requires spend ordering and historical bot-slot rules; a one-bot upgrade can
accidentally grant old monthly rights to ten bots; adds UI and migration cases.

### C. Convert every account to new credits at rollout

Pros: one paid runtime path and fewer compatibility branches.
Cons: historical monthly usage cannot establish a true purchased remainder;
existing Studio or indefinite operator rights may be reduced without agreement.

## Decision Matrix

| Driver | Weight | A. Exclusive modes | B. Overlap | C. Convert |
| --- | --- | --- | --- | --- |
| D1 | High | Original monthly rights remain | Can preserve with extra rules | Cannot derive promised remainder |
| D2 | High | No conversion or mixed rights | Requires bot-slot conversion logic | Requires invented conversion policy |
| D3 | High | Incompatible payments reconciled | More states can accept payments | Old intent terms risk reinterpretation |
| D4 | Medium | Three read kinds | Hybrid read model | Simplest runtime, incompatible migration |

## Decision

Add `account.answer_entitlement_mode` with `legacy_month` and `paid_credits`;
default/backfill existing accounts to `legacy_month`. Free is derived from the
effective plan and paid expiry, not a third stored mode. No historical credit
grant is synthesized. The original plan, source and expiry stay unchanged.

Existing intents receive `answer_terms_version = legacy-calendar-v1`, nullable
`answer_questions`, and `paid_days = 30`. New checkout explicitly records
`purchase-credits-v1` with the approved quantity. A retry preserves the original
price, terms, provider binding, receipt and idempotency key.

New v2 checkout refuses active legacy/manual paid rights with
`legacy_entitlement_active`. The UI explains waiting for paid expiry or contacting
the operator; it does not pretend an indefinite manual grant has a reset date.
Existing-intent retries retain their original compatibility handling.

At fulfillment, recheck under the account lock. An old intent may settle using
legacy rules only when no active v2 entitlement exists. A v2 intent cannot grant
over active legacy rights introduced since checkout. Incompatible payments are
recorded with `needs_review` and `review_reason = entitlement_conflict`; access,
credits and successful prior intents are unchanged. No ledger/monthly hybrid is
created. An expired v2 mode does not block a legitimate old intent; its expired
credits remain unusable. Lower-plan and existing payment-binding checks still apply.

`setPlanByOperator` is an explicit entitlement replacement with its required
operator and reason. Paid assignment revokes prior credits, switches to
`legacy_month`, and uses existing indefinite operator semantics. Free assignment
revokes credits, clears paid expiry and returns to legacy/default mode. Neither
action can leave credits available for a later silent resume. No new operator
command is introduced.

`readAnswerAllowance` returns only `free_month`, `legacy_month` or `paid_credits`.
Account-only Free/legacy reads have `monthly: null`, because monthly allowance is
per bot. A supplied bot must currently belong to the authenticated account and
returns its actual calendar usage. Legacy UI names the manual or old monthly plan.

## Rationale

- D1: immutable old intent terms and unchanged account source/expiry preserve promised conditions.
- D2: exclusive modes remove the need to assign historical credits or grandfather bot slots.
- D3: real incompatible money remains recorded, with the same manual-review mechanism already used for billing conflicts.
- D4: no active production paid customer is blocked by rollout; a deliberate transition is preferable to a new hybrid product.
- B is rejected despite checkout continuity because its overlap rules are outside scope; C is rejected despite simplicity because it rewrites purchased rights.

## Consequences

### Positive

Historical rights remain explicit without hybrid allowance or bot-slot conversion.
The new ledger never receives credits merely because an old plan exists.

### Negative / Accepted Downsides

Active legacy/manual customers need expiry or operator action before new checkout.
Mitigation: an explicit checkout code and explanation, including indefinite grants.
Late incompatible payments need manual reconciliation. Mitigation: preserve money,
snapshot and binding in the established review path; never issue a false success.

### Follow-up ADRs

None required now. A future automatic legacy conversion would need a separate
product decision and ADR rather than weakening this boundary.

### After-action Review

Owner: product owner and billing maintainer. Schedule: 2027-01-02 or one month
after deployment if later. Review whether any real legacy transition or late
payment requires a separately approved migration path.

## Retained bot slots

A lapsed Studio may retain bots. New package checkout and fulfillment apply the
existing associated-bot count (current ownership OR studio relationship, excluding
deleted) under the account lock against selected BOTS_BY_PLAN. Excess slots refuse
new checkout; a later excess during fulfillment is entitlement_conflict. Existing
bots and historical rights are not silently removed.

## Confirmation

- Required automated check: `tests/billing.integration.test.ts` — `package slots are checked at checkout and fulfillment without deleting bots`.
- Method: isolated migration fixtures, verified-payment integration tests and checkout/browser checks.
- Monitoring: existing `payment.needs_review` aggregates and checkout conflict codes; manual/operator assignments retain their existing audit record.
- Success metric: old terms and monthly counters are unchanged; no grant exists for an old payment; incompatible late fulfillment changes no entitlement; all operator replacements revoke previous credits.
- Owner: billing implementation owner; independent QE validates the automated checks.
- Load-bearing property: historical and purchased-credit contracts never combine or silently reinterpret each other under concurrency or delayed events.
- Required automated check: `tests/paid-answer-credits.integration.test.ts` — `migration preserves legacy monthly and indefinite operator rights`.
- Required automated check: `tests/billing.integration.test.ts` — `active legacy rights block new package checkout`.
- Required automated check: `tests/billing.integration.test.ts` — `late old payment keeps legacy terms or requires entitlement reconciliation`.
- Required automated check: `tests/billing.integration.test.ts` — `operator replacement revokes credits and cannot resume them`.
- Required automated check: `tests/paid-answer-credits.integration.test.ts` — `account allowance reads work without bots and do not aggregate free monthly limits`.

These are planned check names, not executed results. Given a v2 payment applied
after an old intent was opened, when that old intent later settles, the payment
is retained for reconciliation and the v2 balance and expiry remain unchanged.
Provider unavailability before verified fulfillment writes no new state; a
database failure rolls back the financial record and grant together. Tests use
local providers, historical schema fixtures and controlled transaction barriers.

## Links

- [Requirements](../01_requirements.md): FR-1, FR-2, FR-5, FR-6, FR-7.
- [ADR-001](001-grant-purchased-answer-credits.md), [research](../02_research.md), [architecture](../05_architecture.md).

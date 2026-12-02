# Domain model: paid plan packages

## Bounded context map

The feature extends existing contexts rather than introducing a separate billing
service. Billing supplies immutable purchased rights to answer metering;
ownership supplies the current paying account. The frontend consumes a read
model, not a balance it can authoritatively decrement.

| Context | Responsibility | Relationship |
| --- | --- | --- |
| Billing (`payments.ts`) | Verified money, intent identity, terms, access expiry and one grant per payment | Customer/supplier to answer entitlements |
| Answer metering (`answers.ts`, `answer-entitlements.ts`, `quota.ts`) | Atomic admission before paid calls | Shared kernel: plan/terms constants; consumes billing rights |
| Ownership (`bots.ts`, `studio.ts`) | Active current owner and transfer | Supplier of authorization boundary; shared account lock protocol |
| Account lifecycle (`tariffs.ts`, `erasure.ts`) | Explicit operator replacement, expiry, deletion | Coordinates through account lock; revokes or removes grants |
| Cabinet and pricing | Explain current allowance, price, sharing and expiry | Read-only consumer of allowance projection |

[Domain diagram](diagrams/domain-model.mermaid) describes these relationships and
[the architecture](05_architecture.md) fixes their transaction boundaries.

## Ubiquitous language

| Term | Definition | Distinction |
| --- | --- | --- |
| Purchased credit | One admitted ordinary question attempt | Not one successful generation; existing failed-attempt charging remains |
| Grant | Credits created by one successfully applied v2 payment | Not a recurring monthly allocation |
| Live grant | Nonrevoked, available, and unexpired grant | An exhausted live grant still belongs to the current purchase episode |
| Paid pool | Sum of all live account grants | Never partitioned by bot or former studio association |
| Effective plan | Stored plan adjusted for payment-source expiry and account status | Not the stale plan previously loaded by a request |
| Entitlement mode | Stored `legacy_month` or `paid_credits` policy | Free is derived from effective plan, not a hybrid third paid policy |
| Legacy monthly rights | Original per-bot calendar quota under payment/operator/pre-006 rules | No synthetic credits are assigned to it |
| Purchase terms | Version, purchased plan, questions and duration frozen on intent | Current catalog changes do not change existing orders |
| Early renewal | Payment while paid access is unexpired | Adds credits and time; does not reset usage |
| Lapse | Paid access/grants expired before the next accepted purchase | Prior unused grants cannot be carried |
| Operator replacement | Explicit audited command replacing entitlement policy | Not a payment and not a hidden credit grant |
| Entitlement conflict | Verified money incompatible with current contract mode | Needs reconciliation; not successful access fulfillment |

## Aggregates, entities and value objects

The account row is the serialization point for paid grants, charges, transfers
and erasure. This is a database consistency boundary, not a new in-memory object
graph or service. Payment fulfillment continues its established intent-before-
account ordering; answer admission never locks an intent.

| Entity or value object | Identity / fields | Invariants |
| --- | --- | --- |
| Account entitlement root | Existing account id, plan, plan_source, plan_paid_until; new answer_entitlement_mode | Only active owners consume; payment expiry is authoritative; modes are exclusive |
| Payment intent | Existing id/price/plan/binding; answer_terms_version, answer_questions, paid_days | Frozen terms on retry; old intent is never reinterpreted using current catalog |
| Paid answer grant | id, account_id, unique intent_id/payment_id, purchased_plan, terms_version, granted, used, available_at, expires_at, revoked_at | `0 <= used <= granted`; exactly one grant per intent/payment; expiry after availability |
| PurchasedAnswerTerms | purchase-credits-v1, questions, paidDays=30 | Nobadge=3000, Studio=15000 for this version |
| PaidCreditBalance | granted, used, remaining, expiresAt | Live grants only; `remaining = granted - used`; safe integer projection |
| AnswerAllowanceView | kind, scope, paid, monthly, plan/source | One of free_month, legacy_month, paid_credits; no hybrid kind |

Logical events are `PurchaseApplied`, `QuestionAdmitted`, `EntitlementReplaced`
and `AccountErased`. They describe existing transaction outcomes; this feature
does not add an event bus, outbox, broker message or new notification workflow.

State transitions:

- Free + accepted v2 purchase → paid_credits; one new grant and thirty access days.
- Active paid_credits + same-plan purchase → add its quantity, extend live grant expiry and access, retain usage.
- Active Nobadge paid_credits + Studio purchase → add 15,000 and enable Studio immediately; retain old usage.
- Expired paid_credits + v2 purchase → new live grant; expired rows stay expired.
- Active legacy paid + v2 checkout → explicit legacy_entitlement_active refusal.
- Old intent + no active v2 entitlement → original legacy application; no credit grant.
- Old intent + active v2, or v2 intent + active legacy at fulfillment → entitlement_conflict reconciliation.
- Any mode + operator paid assignment → revoke credits, legacy_month with existing indefinite operator semantics.
- Any mode + operator Free → revoke credits, clear paid expiry, no resumable balance.
- Erasing/deleted account → no admission or new grants; private grant rows are removed by erasure.

An expired payment plan is Free before watchdog cleanup. Its stored mode may
remain paid_credits without authorizing any credits. New payment and explicit
operator paths deliberately choose the next mode.

## Relationships

Each payment intent belongs to one account and may produce at most one grant.
Each account owns zero or more grants and bots. A bot points to its current owner;
its previous studio association never authorizes payment from that studio's pool.
Grants stay with their purchasing account when a bot transfers or is deleted.

Charge ordering is account → bot → grant/counters. Transfer locks both accounts
in UUID order before the bot. If answer discovery selected an obsolete owner,
the answer transaction releases locks and restarts discovery; it never acquires
a second account lock out of order. An owner-chat request also matches the
authenticated account, so transfer cannot leave the former owner's test chat
authorized to spend the recipient's pool.

No new external service or asynchronous allowance writer is introduced. Grant
creation, expiry extension and debit occur on the same connection/transaction as
their corresponding account operation. Network calls follow commit.

## Codebase mapping

`packages/rag/src/constants.ts` supplies catalog numbers. New
`packages/db/src/answer-entitlements.ts` owns grant SQL and the allowance read
projection. `payments.ts` owns verified fulfillment and mode compatibility;
`answers.ts` owns authoritative charge orchestration. `ceilings.ts` builds hard
counter charges from the authoritative policy; `quota.ts` retains guarded counter
updates. `tariffs.ts` explicitly replaces policy; `erasure.ts` removes grant rows.
No reverse import from the entitlement module to `payments.ts` is permitted.

Exact schemas, exports, read shapes and caller changes are in
[architecture API design](05_architecture.md#api-design). New names must pass K1
and the implementation plan must pass K2; this document does not assert either
gate or implementation tests have run. The two ADR Confirmation sections name
the required accounting and compatibility checks for the QE handoff.

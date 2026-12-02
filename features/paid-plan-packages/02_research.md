# Research: paid plan packages

## Codebase patterns

The audit covers baseline `1dc334e`, the owner's 2026-12-02 package approval and
[the supplied economics research](../../docs/research/pricing-economics-20261125/README.md).
The supplied research already establishes the commercial proposal; this document
does not repeat competitor research or claim new market validation.

| Existing pattern | Evidence | Reuse or correction |
| --- | --- | --- |
| All-or-nothing counter charging, guarded UPDATE, savepoint rollback | `packages/db/src/quota.ts:41` | Retain `chargeQuota` and add an outer answer savepoint around the credit debit. |
| Widget has visitor/IP/bot-day/bot-month/global scopes; owner shares the bot scopes | `packages/db/src/ceilings.ts:39` | Keep hard caps; use bot-month only for Free or legacy contracts. |
| Quota input trusts an earlier plan read | `packages/db/src/answers.ts:21` | Resolve current owner, status, plan, expiry and entitlement mode under account-before-bot locks. |
| Successful payment atomically writes money, access, email delivery and commission | `packages/db/src/payments.ts:147` | Insert a grant inside that transaction, after all compatibility checks. |
| Renewal adds thirty days; upgrade enables the higher plan immediately | `packages/db/src/payments.ts:199` | Preserve access behavior; add bought questions without resetting previous usage. |
| Immutable existing price, checkout serialization and legal receipt | `packages/db/src/payments.ts:44` | Extend the intent snapshot with answer terms; retries keep the original snapshot. |
| Transfer locks both accounts in UUID order, then invitation and bot | `packages/db/src/studio.ts:96` | Charge only `bot.account_id`; retry discovery if ownership changed before its lock. |
| Operator/pre-006 plans do not expire; explicit Free removes paid access | `packages/db/src/tariffs.ts:32`, `packages/db/migrations/006_tariffs_payments.sql:5` | Preserve monthly legacy mode; operator replacement revokes old credit grants explicitly. |
| Account deletion keeps an account tombstone and financial records | `packages/db/src/erasure.ts:176` | Explicitly delete grants; an account foreign-key cascade alone is insufficient. |
| Ordinary questions charge before embedding; small talk bypasses paid calls | `packages/rag/src/answer.ts:121` | Keep attempt semantics and model-call ordering. |
| Dashboard reads per-bot calendar use and promises a reset on the first | `packages/db/src/bots.ts:96`, `apps/web/src/app/dashboard/bots/[botId]/BotExtrasViews.tsx:76` | Replace the paid display with shared remaining credits and expiry. |
| Live offer comes from imported legal documents | `apps/web/src/lib/trust-legal-catalog.ts:94` | Old prices in the unused offer fallback are not evidence of live legal content. |

The root's read-only production aggregate found one active Free account, no paid
accounts and no payments. No customer content, credentials or account identifiers
are needed in the design. This aggregate makes legacy compatibility a precaution
for migrated installations and delayed events, not a reason to discard it.

## External patterns

PostgreSQL 16 Read Committed updates wait for conflicting updates and reevaluate
their predicate against the updated row. A guarded increment is suitable for the
last remaining credit; a separate unlocked balance read is not an admission
decision. [PostgreSQL transaction isolation](https://www.postgresql.org/docs/16/transaction-iso.html).

Row locks last to transaction end, savepoint rollback releases locks acquired
after that savepoint, and consistent lock order prevents common deadlocks.
Account-before-bot locking matches the existing application protocol; model
network calls remain outside the transaction.
[PostgreSQL explicit locking](https://www.postgresql.org/docs/16/explicit-locking.html).

Unique keys protect one grant per payment and intent; row checks protect
`0 <= used <= granted`. Cross-row ownership and renewal invariants are implemented
by the account-serialized transaction rather than a cross-row CHECK.
[PostgreSQL constraints](https://www.postgresql.org/docs/16/ddl-constraints.html).

## Library evaluation

The existing TypeScript, `pg`, PostgreSQL transactions, Vitest integration helpers
and payment adapter are sufficient. No ledger service, queue, ORM or date library
is added. A separate account balance plus grant table would speed one aggregate
read, but adds a second balance to keep consistent; the expected grant volume
does not justify it. Sum active grants for reads and serialize debits by account.

## Anti-patterns

- Deriving allowance from `plan_paid_until`: a renewal changes time, not prior usage.
- Resetting credits on upgrade or calendar change: creates unpaid questions.
- Extending all historical grants: revives credits from expired purchases.
- Keeping the paid per-bot monthly cap on new Studio: prevents the advertised shared pool.
- Charging before refreshing ownership: a transferred bot can debit the old owner.
- Calling `consumeQuota` on another connection after a grant debit: breaks atomicity.
- Treating missing paid grants as Free or unlimited: conceals broken fulfillment.
- Inferring historical terms from current price constants: rewrites old orders.
- Combining legacy monthly and new credits: creates overlap and bot-slot conversion
  rules that were not approved. The selected design expressly excludes this.

## Recommended approach

Use one account-owned grant per successful new purchase, with immutable purchase
terms and guarded usage. Early renewal extends only live, nonrevoked credits and
adds exactly the purchased volume. Upgrade adds 15,000 and Studio capabilities;
expired balances never carry. Preserve daily/global caps and Free calendar usage.

Keep `legacy_month` and `paid_credits` exclusive. Active legacy/manual paid rights
block a new v2 checkout with a clear reason. A late old intent keeps its terms when
no active v2 contract exists; otherwise record the money for reconciliation.
This avoids automatic conversion and mixed quota math. See [ADR-001](03_adr/001-grant-purchased-answer-credits.md)
and [ADR-002](03_adr/002-preserve-legacy-entitlements.md).

Queued future thirty-day allowances were considered: they preserve period
boundaries but delay newly purchased questions, especially on upgrade. The owner
selected immediate purchased-credit addition and carry through early renewal.

## Context

See features/paid-plan-packages/01_requirements.md and the ADRs in 03_adr.
Current billing extends access; existing paid commercial quotas reset monthly
per bot. The approved policy requires purchase credit accounting.

## Goals / Non-Goals

Implement exact approved quantity/price and atomic shared usage. Preserve
historical purchases, Free, hard limits, data deletion and widget compatibility.
Hybrid retrieval and external provider activation are subsequent tasks.

## Decisions

ADR-001 uses immutable intent terms plus payment-bound grants. Early renewal
adds questions immediately and extends only still-valid remaining credit expiry.
ADR-002 keeps legacy monthly contracts separate: new checkout refuses an active
legacy contract; incompatible late fulfillment is reconciled, never reinterpreted.
Account-before-bot locking matches transfer and erasure. API reads return actual
balances/expiry rather than dates inferred by the browser.

## Risks / Trade-offs

Account locking serializes that account's debits; HTTP model calls occur after
commit. Nested savepoints undo credit and hard-cap charges together. No free
conversion of legacy quota is attempted; a legacy transition may need an operator.

## Migration Plan

Backfill historical terms, add grant storage and account mode without rewriting
old payments. Deploy compatible schema before code; preserve rollback image and
database backup. Validate on isolated PostgreSQL before production.

## Open Questions

None requiring additional owner input. Exact file/role/test mapping is recorded
in features/paid-plan-packages/06_implementation_plan.md before implementation.

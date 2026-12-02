## Why

The owner approved new prepaid plans on 2026-12-02. Current per-bot calendar
limits cannot provide the approved shared Studio pool or a bounded paid package.

## What Changes

- Sell 3,000 questions/one bot for 1,990 RUB and 15,000 shared questions/up to ten
  bots for 9,990 RUB. Each purchase adds thirty access days.
- Store immutable terms and create a payment-bound credit grant exactly once.
- Debit credits atomically across owner/widget use, retaining hard ceilings.
- Show actual balances, expiry, sharing and early-renewal carryover.
- Preserve Free and historical contracts; reject incompatible transitions.

## Capabilities

### New Capabilities

- `paid-answer-packages`: Purchase-bound shared answer credits and their UI.

### Modified Capabilities

None. Existing billing, auth, widget payloads and free quotas retain their contracts.

## Impact

Database additive migration, payment fulfillment, answer admission, owner views,
pricing/checkout copy and local integration/browser tests. No new dependencies,
model changes, live merchant activation, support or mail activation in this task.

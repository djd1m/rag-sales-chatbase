# Requirements

## Stakeholders

Owner approved the two researched packages. Customers buy bounded prepaid
questions; studio owners share the pool across bots they currently own.

## Functional requirements

- FR-1: New orders price nobadge at 199000 kopeks and studio at 999000 kopeks,
  with immutable terms recording 3000/15000 questions and thirty access days.
  Given an old intent, retry/reconciliation must retain its old price and terms.
  A new intent requires the commercial version rendered with its price; stale
  or missing version refuses before provider or intent creation. New package
  checkout and fulfillment enforce existing associated-bot slot limits (1/10);
  over-limit accounts keep their existing bots and receive an actionable conflict.
- FR-2: Every newly applied payment adds its question allowance exactly once.
  Given early renewal, remaining questions are carried and purchased questions
  added; thirty days extend the existing unexpired access. Upgrade adds studio
  allowance and capabilities, without recalculating previous usage or granting
  questions merely because remaining time changed. Expired balances do not carry.
- FR-3: Owner testing, widget and public-page questions consume the same
  account allowance before any paid embedding or completion call. Given two bots
  and one remaining question, concurrent requests admit exactly one answer.
- FR-4: Retain atomic visitor/IP/bot-day/global ceilings. Any denied limit rolls
  back all debits. Calendar change alone never replenishes a new paid package.
- FR-5: Free retains its existing bot/calendar-month quota. Existing operator,
  legacy and purchased terms are preserved explicitly; a missing allowance must
  never mean unlimited usage or silently turn old orders into new contracts.
- FR-6: Charges use the current active owner and entitlement under the same lock
  order as transfer/erasure. Transferred bots debit the recipient's pool; earlier
  usage remains with the former owner. Account deletion removes private allowance
  data while preserving the existing financial retention rules.
- FR-7: Pricing, checkout, owner cabinet and Studio show authoritative total,
  remaining questions, sharing scope and expiry. Paid exhaustion must not promise
  a calendar-month or next-day reset. Existing widget HTTP contracts stay valid.
- FR-8: YooKassa production payments remain off/test only. Migration, local
  verification, rollback instructions and deployment precede completion.

## Non-functional requirements

No new third-party dependencies. Atomic concurrency under real PostgreSQL;
no model calls after refusal. Preserve existing themes, keyboard behavior and
mobile reflow. Never expose credentials or customer content in artifacts.

## Constraints and scope

Approved price/volume changes only. Search, support inbox and mail activation
are subsequent independent tasks. Existing signing, payment idempotency,
provider identity, 30-day extension, daily/system limits and legal snapshots stay.
No GitHub CI; use local meaningful tests and Docker Chromium for browser work.

## Open questions

No additional owner approval is required for implementation. Legacy active paid
or manual accounts retain their old monthly rights and cannot silently switch
to the new contract: new checkout asks them to wait for expiry or contact the
operator. An incompatible late historical payment is recorded for reconciliation.
New and historical quota regimes are not combined. Production has no paid accounts.

## Process readiness

Installed Codex hooks are executable and registered. Current host reports
trusted=false and executionVerified=false; automatic invocation is not claimed.
The project stage/K1/K2/convergence checks are executed explicitly. Direct AQE
fleet initialization/recall completed; zero matching patterns. Durable dz recall
also returned zero patterns. Referenced explore skill is absent in installed
locations; explicit requirements and the owner's answers supply the needed inputs.

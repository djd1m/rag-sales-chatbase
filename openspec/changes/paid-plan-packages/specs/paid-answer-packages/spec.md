## ADDED Requirements

### Requirement: Immutable approved packages
The service MUST record new purchases as 199000 kopeks/3000 questions/one bot
or 999000 kopeks/15000 shared questions/up to ten bots, adding thirty access days.

#### Scenario: An old intent is retried
- **WHEN** a historical intent is retried or reconciled after the new catalog
- **THEN** its original price and answer entitlement terms remain unchanged.

### Requirement: Exactly once purchased credits
The service MUST create one credit grant for each successfully applied purchase
and MUST NOT reset usage when expiry is extended.

#### Scenario: Early renewal or upgrade
- **WHEN** a customer purchases another package before expiry
- **THEN** the purchased question quantity is added once, remaining live credits
  carry to the extended access expiry, and expired credits remain expired.

### Requirement: Atomic shared admission
All answer channels MUST debit the current owner's allowance before paid model
requests and MUST roll back all counters if any applicable limit rejects.

#### Scenario: Two bots compete for the last question
- **WHEN** concurrent requests target different bots of one Studio account
- **THEN** only one request can consume its last credit and reach model providers.

### Requirement: Compatible historical rights
The service MUST retain Free monthly limits and historical monthly contracts
without silently reinterpreting their payments as new packages.

#### Scenario: A legacy customer requests a new package
- **WHEN** a legacy paid/manual entitlement is still active
- **THEN** checkout refuses with an actionable explanation; old rights remain.

### Requirement: Honest allowance presentation
Owner views MUST show authoritative remaining questions, sharing scope and expiry;
visitor refusal messages MUST NOT promise a false daily or monthly reset.

#### Scenario: A paid package is exhausted
- **WHEN** its owner opens a bot or asks another question
- **THEN** the same shared balance is displayed and no model call is made.

### Requirement: New checkout binds displayed commercial terms and supported slots
The system MUST require the rendered commercial version for new checkout keys and MUST verify existing associated-bot slot limits under the account lock at checkout and fulfillment.

#### Scenario: An old opened page submits a new key
- **WHEN** commercial terms are missing or stale
- **THEN** checkout refuses before provider or intent creation and the owner reloads the full page before accepting again

#### Scenario: A previously created intent is retried
- **WHEN** its original key is reused with old displayed terms
- **THEN** the original immutable payment snapshot is retained

#### Scenario: Retained bots exceed the selected package
- **WHEN** existing associated nondeleted bots exceed the selected package at checkout
- **THEN** a clear conflict is returned without deleting any bot

#### Scenario: Slot count grows before fulfillment
- **WHEN** verified new payment arrives with more associated bots than its package permits
- **THEN** the payment enters entitlement reconciliation without applying credits or access

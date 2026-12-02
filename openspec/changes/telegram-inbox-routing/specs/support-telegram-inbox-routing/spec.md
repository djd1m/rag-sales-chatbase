## ADDED Requirements

### Requirement: Resolve and isolate one destination per delivery

Router SHALL verify raw-body HMAC and resolve the signed conversation UUID
exactly once per authenticated public incoming contact message delivery admitted
for processing, through a fixed-origin read-only API.
It SHALL validate matching data.uuid and positive safe-integer data.inbox_id,
then choose at most one allowlisted product bot/chat. Raw inbox hints SHALL NOT
control routing. Trace: FR-1/2, ADR-001, TASK-3/4.

#### Scenario: Sufler event on the shared subscription
- **WHEN** a signed public contact delivery resolves to inbox 2
- **THEN** only the Sufler bot/chat is attempted, with one lookup and no Clipmkr send

#### Scenario: Clipmkr and unknown inbox
- **WHEN** lookup resolves to inbox 1 or an unconfigured positive ID
- **THEN** only Clipmkr sends for ID 1 and no bot sends for the unconfigured ID

#### Scenario: Membership could change during one delivery
- **WHEN** fake API could return 1 then 2, or 2 then 1
- **THEN** only one lookup occurs and only its single result determines the destination

#### Scenario: Same conversation on successive deliveries
- **WHEN** two different message deliveries for the same UUID resolve first to 1 then 2, or 2 then 1
- **THEN** both deliveries make a fresh lookup and the second routes only to its newly resolved product
- **AND** no cached inbox is reused between deliveries

### Requirement: Fail closed and preserve privacy

Router SHALL reject failed resolution, invalid UUID/ID, timeout, oversized API
response or redirect without Telegram. It SHALL ignore private/outgoing/agent
events before lookup. Logs and notifications SHALL omit message/PII/credentials.
Trace: FR-3/4/5/6, NFR-1/2/3, ADR-001, TASK-3/4.

#### Scenario: Resolution fails or is spoofed
- **WHEN** API fails or returns mismatched UUID, string inbox ID or missing inbox
- **THEN** router returns 503, records a safe reason and makes zero Telegram attempts
- **AND** it does not fall back to raw inbox hints or the Clipmkr bot

#### Scenario: Event is not a public customer message
- **WHEN** authenticated event is webhook.test, a private note or an outgoing agent message
- **THEN** zero lookup and Telegram calls occur

#### Scenario: Concurrent load
- **WHEN** four eligible requests are processing and another arrives
- **THEN** additional processing is refused with 503 without an unbounded queue
- **AND** every completed or failed request releases its admission slot

### Requirement: Distinct bot credentials and safe shared rollout

Router SHALL use distinct per-product bot credentials and a least-privilege
service API pair, not the administrator password. There SHALL be one active
Telegram subscription and no concurrent unfiltered relay. Rollout SHALL preserve
a filtered Clipmkr path before enabling Sufler. Trace: FR-2/5/7/8, ADR-001, TASK-1/2/5/6.

#### Scenario: Sufler deployment or rollback
- **WHEN** Sufler route is enabled or a release is rolled back
- **THEN** the one active routing path retains inbox isolation
- **AND** no unfiltered old revision or duplicate Telegram subscription is activated

#### Scenario: Delivery evidence is unavailable
- **WHEN** no authorized real delivery was observed
- **THEN** release record states delivery pending
- **AND** it makes no guaranteed-delivery, event-time or exactly-once claim

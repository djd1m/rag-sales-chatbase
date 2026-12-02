## ADDED Requirements

### Requirement: Durable authenticated ingestion

Router SHALL verify HMAC and public incoming contact eligibility before storing
minimal message UUID/conversation UUID. It SHALL COMMIT a unique event before
204 and SHALL NOT create duplicate work for the same key. Conflicting identity
SHALL return 409. Invalid/private/agent events SHALL NOT create fallback work.
Trace: FR-1/3/10, NFR-1/3, ADR-001/002, TASK-2/3/5.

#### Scenario: Accepted event survives a restart
- **WHEN** relay commits the event and returns 204, then restarts
- **THEN** pending work remains and processing resumes from durable state

#### Scenario: Write fails or event repeats
- **WHEN** SQLite commit fails or the unique event already exists
- **THEN** failed commit does not return 204 and creates a visible failure
- **AND** a valid duplicate returns 204 without new targets, retries or routing

### Requirement: Retry resolution then freeze normal or dual fallback

Worker SHALL resolve inbox through the fixed-origin least-privilege read-only API, require the signed
conversation UUID to match data.uuid and data.inbox_id to be a positive safe integer,
and atomically freeze either one normal target or two marked fallback targets.
There SHALL be at most one lookup per attempt and no replacement of a frozen decision.
Trace: FR-2/4/5/6/7, ADR-001/002, TASK-3/5.

#### Scenario: Scheduled resolution budget
- **WHEN** an eligible event is pending resolution
- **THEN** attempts follow0/1/5/15minutes from first receipt with one lookup per attempt
- **AND** known product freezes one target while final unresolved freezes both fallback targets

#### Scenario: Early failure recovers
- **WHEN** initial lookup fails but a later scheduled lookup determines Sufler
- **THEN** only Sufler gets a normal target and no fallback target is created

#### Scenario: Resolution remains unavailable
- **WHEN** final scheduled lookup still fails or cannot identify the product
- **THEN** both bot/chat targets are created in one transaction
- **AND** notifications contain only the unknown-product label, stable reference and canonical link

#### Scenario: Long downtime
- **WHEN** worker resumes after the resolution deadline
- **THEN** it coalesces overdue resolution attempts into one final check before freezing the decision

#### Scenario: Same conversation and repeated event
- **WHEN** two different messages of one conversation resolve to1 then2
- **THEN** each message resolves independently and selects the corresponding normal product
- **AND** a repeated delivery of either message does not resolve or create new targets again

### Requirement: Independent durable destination retry

Worker SHALL persist per-target states, pre-send consumed ordinal, deadline and
retry floor; lease expiry SHALL NOT refund attempts. Accepted siblings SHALL NOT
repeat. Manual retry and unconfirmed closure SHALL retain audit/dedup/history.
Tokens/message bodies SHALL NOT be stored.
Trace: FR-4/7/8/9/12, NFR-2/3/4, ADR-002, TASK-4/5/7.

#### Scenario: Automatic delivery retry budget
- **WHEN** a destination attempt fails transiently
- **THEN** nominal retries follow0/1/5/15min/1h/6h with max6 attempts and24h
- **AND** retry_after is a lower bound, with pre-send ordinal/first-attempt/deadline/min-next-due persisted
- **AND** permanent errors remain blocked for manual reconciliation

#### Scenario: One fallback target succeeds
- **WHEN** Clipmkr target is accepted and Sufler target fails
- **THEN** only Sufler is retried, including after process restart

#### Scenario: External result is ambiguous
- **WHEN** timeout or crash happens after Telegram might have accepted a send
- **THEN** work remains recoverable and possible duplicates are disclosed
- **AND** local dedup is not described as an exactly-once guarantee

#### Scenario: Retry is blocked or deadline expires
- **WHEN** permanent error, configuration mismatch, exhausted attempts or24h window prevents retry
- **THEN** target remains blocked and visible until explicit operator action
- **AND** manual retry preserves already accepted sibling targets

#### Scenario: Crash on final automatic attempt
- **WHEN** ordinal6 is durably debited and process dies after a possibly accepted send
- **THEN** restart does not grant a seventh automatic attempt or reset its deadline
- **AND** ambiguous target remains blocked for audited operator action

#### Scenario: Restart after several overdue retry slots
- **WHEN** first attempt failed at0 and worker resumes at7h
- **THEN** one due attempt is allowed and the next respects its new future ordinal interval and provider floor
- **AND** all historical slots are not dispatched back-to-back

#### Scenario: Operator recovery or unconfirmed closure
- **WHEN** operator retries a blocked target after automatic expiry or explicitly closes it unconfirmed
- **THEN** a retry allows one audited send after cooldown per unique manual request ID
- **AND** automatic history and accepted sibling states are preserved
- **AND** closure releases active capacity without claiming Telegram acceptance

### Requirement: Queue-safe operations and monitoring

Relay SHALL use a protected persistent SQLite volume with verified WAL/FULL,
bounded capacity and independent hub monitoring. Pending/blocked SHALL NOT TTL-expire.
Code rollback SHALL preserve the live volume; snapshot restore SHALL start paused
pending gap and ambiguous-send reconciliation. One subscription SHALL remain.
Trace: FR-9/10/11/12, NFR-1/2/3/4, ADR-002, TASK-1/2/5/6/7.

#### Scenario: Terminal retention
- **WHEN** all targets are accepted or explicitly closed_unconfirmed
- **THEN** dedup tombstones remain30days and closure never claims Telegram acceptance
- **AND** pending or blocked work is not automatically closed or expired

#### Scenario: Queue pressure or storage failure
- **WHEN** enqueue is impossible or backlog crosses warning/critical thresholds
- **THEN** ingress failures are visible through independent hub monitoring
- **AND** no false204 or deletion of active work hides the failure

#### Scenario: Code rollback preserves accepted queue work
- **WHEN** operator rolls back queue-compatible code
- **THEN** live pending work and the persistent volume are retained

#### Scenario: Restore misses a post snapshot acknowledgement
- **WHEN** snapshot includes pending A but later accepted A and ACKed B are absent from restored state
- **THEN** restored worker remains paused while live DB/cutoff/cutover and authorized metadata are reconciled
- **AND** missing B and possible repeat A are reported explicitly
- **AND** absent source metadata leaves a documented RPO/gap and explicit operator decision, not a claim that all ACKs survived

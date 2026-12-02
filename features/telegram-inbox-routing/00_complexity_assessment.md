# Complexity

Tier: L
Task kind: research
OpenSpec change: telegram-inbox-routing

Scope expanded by owner: durable queue, retry worker, escalation to both bots,
per-destination deduplication/recovery, backup and queue-safe rollback. Stateful
transport subsystem: ingestion, routing, delivery and operations; about 12 files
in Clipmkr, no customer database/billing/UI change in Sufler.
Planning steps: 0,1,2,3,3.5,4,5,6. Future implementation: 7,8,9.
Mode: direct (--full-qe); explicitly invoked project gates.

This continuation updates the previously requested plan. Runtime implementation
and live sends do not occur in this turn. Preserve existing review lineage.

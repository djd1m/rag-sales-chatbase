# Paid plan packages

Tier: L
Task kind: feature
OpenSpec change: paid-plan-packages

Owner approved the researched 1,990 RUB / 3,000 questions / one bot and
9,990 RUB / 15,000 shared questions / up to ten bots on 2026-12-02.
Each purchase adds thirty days of access. Free stays unchanged.

Scope: billing and immutable purchase terms, atomic account quota accounting,
owner usage and pricing UI, compatible migration and tests. At least eleven
files and three domains, a data model and concurrency-sensitive accounting.
Active steps: 0, 1, 2, 3, 3.5, 4, 5, 6, 7, 8, 9. Mode: direct, installed QE.
Actual native hook execution is checked separately, never inferred from config.

Baseline: main 1dc334e. Read-only production aggregate: one active Free account,
no payment records or active paid accounts. Still preserve historical contracts
for migrated installations and delayed payment events.

Work order from owner: packages first; then search audit and plan only; then
YooKassa test configuration; separate Libredesk inbox; Resend. No live merchant
activation or implementation of hybrid retrieval is authorized in this phase.

Discovery swarm: pricing_domain (data/billing), pricing_ui (consumer contract),
pricing_qe (independent risks). Each reports actual evidence; no code before K2.

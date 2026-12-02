## 1. Runtime and release inputs (TASK-1, ADR-001/002)
- [ ] 1.1 Verify backend/message IDs/API contract, one subscription and bot/inbox identities.
- [ ] 1.2 Prepare two bot/chat profiles, service API pair, secure handoff and independent hub alerts.
- [ ] 1.3 Verify pinned Node SQLite capability, volume permissions/resources and backup/restore.

## 2. Store and ingress (TASK-2/3, ADR-001/002)
- [ ] 2.1 Bind full12target plan to Clipmkr checkout and pass actual K1/K2 before code.
- [ ] 2.2 Implement versioned SQLite event/target schema, uniqueness, atomic decisions and leases.
- [ ] 2.3 ACK only after durable commit; validate HMAC/eligibility and conflicts before work.

## 3. Routing and delivery (TASK-3/4, ADR-001/002)
- [ ] 3.1 Implement0/1/5/15min resolution and atomic normal or marked dual fallback.
- [ ] 3.2 Freeze decisions/target identities and deduplicate repeated message events.
- [ ] 3.3 Implement independent Telegram retries/retry_after/blocked/manual recovery.

## 4. Verification (TASK-5, ADR-001/002)
- [ ] 4.1 Prove normal/fallback matrix, privacy and fake-clock schedules.
- [ ] 4.2 Prove real-file SQLite restart/crash/commit failure/conflict/dedup/lease recovery.
- [ ] 4.3 Prove success-A/failure-B, retention/pressure and paused backup restore.
- [ ] 4.4 Prove sixth ambiguous crash has no seventh auto and restart has no catch-up burst.
- [ ] 4.5 Prove manual idempotent cooldown retry and audited unconfirmed closure preserve siblings/dedup.
- [ ] 4.6 Prove snapshot missing ACKed B reports RPO/gap before unpause; kill burst/attempt-refund mutants.
- [ ] 4.7 Kill ACK/unique/retry-successful/early-fallback/cache/TTL mutants; independent QE/fleet.

## 5. Queue-aware rollout (TASK-6/7, ADR-001/002)
- [ ] 5.1 Deploy durable ingress with both targets configured and worker paused on existing endpoint.
- [ ] 5.2 Verify COMMIT/restart/readback/alerts, then unpause and confirm backlog drain.
- [ ] 5.3 Record queue-safe rollback/restore and separate runtime/delivery status in both repos.

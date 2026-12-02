## 1. Runtime and configuration (TASK-1/2, ADR-001)
- [ ] 1.1 Verify backend/relay revisions, one subscription and inbox ID/UUID on helpdesk VPS.
- [ ] 1.2 Provision minimal service API pair and separate Sufler bot/chat; secure handoff.
- [ ] 1.3 Bind plan to Clipmkr checkout and pass local K1/K2 before runtime code.

## 2. Router implementation (TASK-3, ADR-001)
- [ ] 2.1 Add one bounded conversation lookup per admitted webhook delivery.
- [ ] 2.2 Enforce strict UUID/inbox match, exclusive destination, no fallback/cache and safe logs.
- [ ] 2.3 Configure shared router with separate bot credentials and bounded resources.

## 3. Verification (TASK-4, ADR-001)
- [ ] 3.1 Prove 1/2/unknown routes and one lookup/send limit with fake API/Telegram.
- [ ] 3.2 Prove fresh resolution for same UUID across deliveries, including caching mutation.
- [ ] 3.3 Cover invalid resolver, privacy markers, ignored events, bounded load and failures.
- [ ] 3.4 Demonstrate inbox-guard/fallback mutation failures and independent implementation QE.

## 4. Release (TASK-5/6, ADR-001)
- [ ] 4.1 Deploy and verify filtered Clipmkr-only profile with existing endpoint/secret/subscription.
- [ ] 4.2 Atomically enable Sufler profile in same router; readback/health/safe rollback.
- [ ] 4.3 Record runtime release and delivery separately, update both repositories.

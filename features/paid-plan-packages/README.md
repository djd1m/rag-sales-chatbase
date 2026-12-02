# Paid plan packages

Status: requirements and design; implementation has not started.
Owner approval: 2026-12-02. Baseline: 1dc334e.

1. Implement approved packages with atomic shared allowance and tests.
2. Audit current retrieval and prepare a hybrid-search plan; do not implement it.
3. Keep YooKassa on a test merchant; never enable real payments in this sequence.
4. Create and connect a separate Sufler inbox in the existing support service.
5. Connect Resend after private credentials/domain checks.

Each task has a separate swarm, implementation/review evidence and Git commits.
Actual state, missing external inputs and completed validations are recorded as
work proceeds, not inferred from checklists.

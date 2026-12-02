# Paid plan packages

Status: deployed and verified on https://sufler.site/pricing on 2026-12-02.
Owner approval: 2026-12-02. Baseline: 1dc334e. Application commit: 4757f6d.

Approved packages: 1,990 RUB / 3,000 purchased questions / one bot and
9,990 RUB / 15,000 shared questions / up to ten bots. Each purchase adds 30 days.
Existing legacy/manual rights remain compatible; atomic grants prevent overspending.

Verification: 1,313 tests, zero skips; 263 distinct Docker Chromium cases;
four assertion-killed targeted mutants; production build and explicit process gates.
See [QE report](08_qe_report.md), [fleet assessment](09_fleet_qe_assessment.md)
and [production release](10_release.md) for evidence and remaining limits.

## Remaining sequential tasks

2. Audit current retrieval and prepare a hybrid-search plan; do not implement it.
3. Keep YooKassa test/off; never enable real payments in this sequence.
4. Create and connect a separate Sufler inbox in the existing support service.
5. Connect Resend after private credentials/domain checks.

These are separate tasks. This pricing release does not claim their completion.

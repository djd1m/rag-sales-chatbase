# Fleet assessment

Four actual independent roles assessed the closed implementation at 4757f6d.
The release preparation assessment was followed by the verified backup, migration
and production release recorded in `10_release.md`.

| Role | Actual agent | Assessment |
| --- | --- | --- |
| Requirements validation | packages_qe_precision, gpt-6.1-sol | FR-1–FR-7 trace to implementation and meaningful checks; FR-8 was pending at fleet review; subsequently verified in release record |
| Risk-based testing and coverage | packages_qe_tests, gpt-6.2-sol | 9/10; critical accounting risks have direct PG evidence; no invented coverage percentage |
| Enterprise integration | packages_qe_primary, gpt-6.2-astra | Checkout/provider/financial grant/outbox/commission boundaries and lifecycle races covered |
| Regression testing | packages_fleet_regression, inherited model | Independently inspected change-based selection and final 1,313-test log; no new high-risk regression found |

The roles used the installed agentic-QE requirement, risk, integration,
regression and coverage references. Their evidence is actual review and local
tests; no external model family or production provider round-trip is implied.

## Risk matrix

Scores are qualitative pre-verification likelihood × impact, each 1–5.

| Risk | Score | Evidence / remaining boundary |
| --- | --- | --- |
| Stale displayed commercial terms | 4×5=20 | New-key guard, immutable retry, explicit reload/acceptance; discriminating mutant |
| Retained bots exceeding package | 4×4=16 | Existing slot predicate at checkout/fulfillment, exact 1/10 boundaries and late reconciliation |
| Last-credit overspend or partial cap debit | 4×5=20 | Twenty real handler calls, one model path; four cap refusals; two assertion-killed mutants |
| Duplicate/reordered payment or expired revival | 4×5=20 | Unique grants, duplicate burst, transaction failure/retry, renewal/lapse/upgrade |
| Ownership, expiry, erasure or legacy misclassification | 4×5=20 | Real lock waiters, migrated counters, last monthly unit and next refusal |
| Inaccurate customer balance | 3×4=12 | Authoritative reads, owner refresh, Chromium fixture matrix |
| Mixed deployed writers | 3×5=15 | Additive migration and coordinated web/worker release required; no old-image rollback after v2 purchases |

Final local suite: 80 files / 1,313 tests, exit 0 and zero skips. Browser evidence:
263 distinct passing Chromium cases across initial run and focused rerun. Four
targeted mutation controls passed and all mutants failed via assertions. Full
build, types, lint, project guard and native convergence passed.

Preview, embedding, authentication and source implementations were not changed;
their neighboring contracts remain in the full regression run. Provider fakes
do not establish real merchant settlement or mail delivery. Existing ingestion
expiry and widget pre-admission timing limits are retained in the QE report.

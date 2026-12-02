# Production release — 2026-12-02

Application source: `4757f6df63837a146ff7f6765a4c8e825e2afb23`.
Image: `sha256:18c882651cfa5b6c5335295c884bad3597f2aafbf1c1d8f2d361f65fb544313a`.
This operational record is not an opt-in Step 10 delivery-gate assessment.

## Observed result

- Private PostgreSQL custom-format backup completed (3,083,664 bytes).
- Additive migration applied; production journal ends with `018_paid_answer_credits.sql`,
  and `paid_answer_grant` exists.
- Both production web and worker-index run the image above and report healthy.
- `/`, `/pricing`, `/support`, `/legal/offer`, `/legal/privacy` and both published
  December 2 DOCX downloads return HTTP 200.
- Production pricing HTML contains both approved prices and question quantities.
- An anonymous production GET to `/dashboard` returned HTTP 307 with
  `Location: /login`. Local Docker Chromium covered server-rendered owner balance
  fixtures for paid, exhausted, legacy and unavailable balances.
- Web payments remain `off`; receipts `disabled`. No live merchant enabled.
- Mail and support remain disabled pending the separate connection tasks.
- Local maintenance wrapper now points to the pinned published pricing override.

Private evidence: `.secrets/paid-plan-packages/production-verification.json`,
`production-deploy.log`, `production-migration.log`, `production-build.log` and
`pre-release.dump`. No customer data or credentials are published here.

## Operational boundary

Previous web and worker images are retained. Before any v2 purchase, the saved
image rollback is available. After a v2 purchase, keep payments off and use a
compatible roll-forward: do not discard grant history or restore old accounting.
No database or production volume was deleted.

The production dashboard check covered the login redirect. Authenticated owner
rendering and checkout were exercised locally. A logged-in production dashboard
or purchase, real provider settlement and real email delivery remain unverified.

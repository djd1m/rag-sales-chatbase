# Complexity

Tier: M
Task kind: research
OpenSpec change: telegram-inbox-routing

Scope: small shared-router admission/routing change, configuration and deploy across
Clipmkr/helpdesk and Sufler handoff. No application database, billing or UI change.
Expected implementation: 4–10 relay/test/config/operations files, two integration
boundaries. Moderate risk: cross-product routing and retention of Clipmkr alerts.
Active planning steps: 0, 1, 3, 3.5, 5, 6. Steps 7/8 are future implementation/QE.
Mode: direct (--full-qe); project gates invoked explicitly.

Current request authorizes a plan only. No live webhook, relay or role changes.
Cross-model independent design review uses actual available OpenAI models.

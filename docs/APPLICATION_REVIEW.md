# BizFlow application review — 19 December 2026

## Decision

Production readiness remains unverified. This review covered source code, local dependency metadata, a disposable PostgreSQL cluster and local browser builds. No deployment, external email, real accounts or business records were used.

## Original findings before remediation

1. **Member removal and outstanding invitations.** In backend/src/business.ts, removal deletes membership and writes an audit record. It does not expire a separate pending invitation for the same business and email. backend/src/auth.ts accepts an unexpired matching invitation independently. This creates a risk of unintended re-entry. Approved change to expire pending invitations in the same removal transaction and test removal with an outstanding invitation. Existing tests confirm a removed member immediately loses normal report access.
2. **Logout revocation.** In backend/src/auth.ts, logout clears cookies but server revocation depends on finding the current refresh digest. A missing or outdated refresh cookie can leave the session active. A valid access JWT requires a live session and has a ten-minute lifetime. Approved change to use a verified access session as a fallback and test both absent and outdated refresh cookies alongside normal logout. See the remediation update below.
3. **Dependency maintenance.** npm audit returned zero frontend findings and four high-severity backend package entries, also present with --omit=dev. npm ls traces prisma 6.19.3 through @prisma/config 6.19.3 to deepmerge-ts 7.1.5 and effect 3.21.0. Counts include parent packages and do not establish runtime exposure. npm suggests Prisma 7.10.1, a major migration. The initial review deferred the major upgrade. Validate client generation, migrations, query semantics, restore and the full suite in a separate upgrade review. Recheck the built deployment artifact.
4. **Scale and deployment.** Analytics reads entire matching line sets, historical purchases and current forecasts. The local load exercise has a short transaction history. No sustained load, production TLS, mail delivery, proxy configuration, distributed rate limiting, backup retention or disaster recovery SLA was assessed. Process-local throttling needs review before multi-instance deployment.
5. **Presentation.** Chrome and Edge share Chromium. Other engines, real mobile keyboards, screen readers and translated layouts remain untested. Invoice PDFs use a Latin font subset. Check non-Latin customer and product names before relying on those exports.

## Changes and regression evidence

- Analytics now requires a decimal margin in the 0–100 range. Empty, whitespace, repeated, hexadecimal and exponent forms return 400. Omitting the parameter preserves the 15% default. Zero and fractional thresholds remain valid. Invalid UI values suspend the request and show an accessible message.
- Failed financial refreshes now suppress stale ranking, score and recommendation sections. The regression test starts with valid cached results and forces a failed refresh.
- Chart tooltip values use the original decimal strings and INR formatter, preserving paise for large numbers. Geometry and compact axis ticks still use approximate JavaScript numbers. Billing formulas were unchanged.
- Authentication checks now race two refreshes, require a single successful rotation and verify malformed and oversized JSON responses. Existing tests cover password-reset revocation, origin enforcement, HTTPS cookie flags and role transitions.
- Tenant tests now exercise a user who owns both businesses. Ledger and invoice reads stay scoped, a purchase of a foreign product fails without creating a sale, and employees cannot access customer ledgers. Membership is checked before business routes. These tests cover selected paths and do not prove every possible combination.
- Billing tests check rollback of stock, movements, payments, sales and audit records after invalid checkouts. Cancellation verifies exact reversal amounts and reconciles remaining tax-exclusive revenue, discount, historical line costs, gross profit and credit. Reviewed invoice sequencing, ordered product updates, payment locks, receipt guards and expense transactions. No accounting policy change was made.

## Reproduction

Run npm run lint, npm run typecheck, npm test and npm run build in each application. In backend run npm run test:phase7 with the prerequisites in TESTING.md. Run npm audit in each project and npm audit --omit=dev in backend. Registry results change over time. Test-only artifacts remain in the local temporary directory.

## 19 December 2026 — Approved security remediation
The three high-priority findings were addressed in code. Pending invitations for a removed member expire and their token digests change in the removal transaction. Logout uses a verified access identity as well as a refresh digest. Regression tests cover removal with a pending invitation, missing and stale refresh cookies, normal revocation, refresh races and unrelated sessions. No account-wide revocation is inferred when both credentials are unusable.

The Prisma CLI, client and PostgreSQL adapter are now at 7.10.1. npm still flagged the bundled Effect version immediately after upgrading. A scoped override pins Effect 3.22.6 under @prisma/config. Full npm audits for both projects and backend npm audit --omit=dev reported zero known findings. Generation, schema validation, nine migrations, seed and restore passed locally.

The combined browser and history run initially returned HTTP 429. The test now waits for the normal rate window to reset. Four managers made 64 successful annual report requests over 61 seconds against 5,000 invoices and 1,000 products. Reported p50 was 512 ms, p95 618 ms and maximum 714 ms. All results matched ₹1,00,000 net sales and ₹65,000 gross profit. The 20 and 120 per-minute local limits have separate regression coverage.

Chrome and Edge passed. Playwright Firefox and WebKit installed but their launch checks failed on Windows. WSL was unavailable. Physical device checks remain open. HTTPS health, HSTS, two SMTPS message types and a 20-table restore passed on loopback. No live HTTPS origin or SMTP configuration was available. Deployed TLS, actual inbox delivery, shared rate limiting, backup retention and operational recovery remain unverified. No production readiness claim.

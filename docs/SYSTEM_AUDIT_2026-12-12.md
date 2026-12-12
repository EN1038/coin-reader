# Stock Comic system audit — 12 December 2026

Scope: current production deployment plus an isolated checkout of `main` at `ec0965b`. Checks were read-only in the production browser. Database workflow fixtures ran inside transactions ending in `ROLLBACK`. No real payment or bank transfer was executed.

## Confirmed defects and corrections

| Defect | Correction and evidence |
| --- | --- |
| Admin Dashboard displayed zero defaults and SYS-002 | Monthly aggregation sorted by a missing `s.month_key`. Corrected to `s.month`; RPC now returns 12 months and actual counts. Verified Dashboard in production browser. |
| Admin free-coin, slip and ledger reports referenced `profiles.email` | Five report functions now join `auth.users` for email behind their existing admin checks. All five RPC calls succeeded; free-coin and ledger screens were rechecked. |
| Account moderation API missing | Restored existing `admin_set_profile_status` implementation from migration 0048. Transactional tests passed for suspend, restore, self-protection and non-admin denial. |
| Top-up maintenance only blocked the current UI | Shared maintenance flag also blocks `omise-create-charge` before any provider/database call. Added regression test; webhook/reconciliation routes remain available. |
| Internal collection helpers callable directly by clients | Revoked public/anonymous/authenticated execution on four internal helpers after confirming no frontend callers. Trusted function and service-role use is retained. |
| Existing test commands could not finish on Windows | Added a TypeScript runner and explicit API module mode, normalized SQL fixture line endings, and moved seven validation toasts to the error catalog. Full test command now passes. |
| Vulnerable development test dependencies | Updated Vitest and tsx with a committed lockfile; `npm audit` reports zero vulnerabilities. |

## Verification completed

- `web`: `npm test` passes: 51 named Node tests, 43 numbered checks, 11 Vitest tests, plus SEO assertions and error-usage checks.
- `backend/tests`: `npm test` passes all 122 numbered checks across core accounting/RLS, top-up cycle, and takedown workflows. These use isolated PGlite fixtures, not the entire production schema.
- Additional collection mock suite: 9 checks pass.
- Production-schema workflow: create/edit work, deny reader approval, admin approve, deny unpaid reading, unlock and debit once, retry without double debit, pause publication, resubmit for review. Fixtures and wallet adjustments rolled back. Reusable SQL: `backend/tests/live_system_audit.sql`.
- Production account moderation and internal-helper access checks passed. All mutations in moderation tests rolled back.
- Production UI: homepage, search/category filter, profile, wallet, maintenance notice and major admin sections opened. The audit found and corrected the Dashboard/report failures above. Other admin list screens were checked for load errors, not every destructive action or every form field.
- Local browser: demo login/logout succeeds. Advertised writer demo login did not succeed; Creator production UI actions were therefore not exercised through a writer browser session. Creator database contracts were exercised by the rollback workflow.
- Production email scheduler had already sent the queued approval emails and a later approval automatically; no new verification emails were sent during this audit.
- Vercel reported no runtime error clusters in the 24-hour query at audit start. This does not cover all browser or database errors, as demonstrated by the Dashboard issue.
- `npm run build` passes; lint exits successfully with existing React hook warnings. Bundle-size and ineffective dynamic-import warnings remain.

## Limits and remaining follow-up

- Real signup confirmation, password-recovery mailbox completion, Google/LINE OAuth callbacks, real gateway payment/Payso and bank payouts were not exercised end to end. Top-up is intentionally closed.
- Production currently has no published works, so real browser chapter reading/unlocking could not be exercised against published customer content. Current database contracts and isolated accounting tests cover these paths instead.
- Supabase still reports an intentionally public `author_public` view, public RPC exposure warnings, mutable search paths, disabled leaked-password protection and RLS performance recommendations. The public author view exposes only id/display name/bio; this audit does not certify every exposed function or all security settings.
- The writer demo fixture/login needs a separate repair before it can support full Creator browser regression tests.
- Passing these checks establishes the tested behaviors; it is not a guarantee that every feature and edge case is defect-free.

## Separate authorized support action

At the owner's request, reversed the mistaken 30-Gold admin grant for the account shown in the chat. Used a balanced compensating ledger transaction with the original grant reference, preserving history. Verified the resulting balance is 0 Gold. This was not test data.

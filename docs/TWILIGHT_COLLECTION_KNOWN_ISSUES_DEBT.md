# Twilight Collection — Known Issues / Technical Debt

**Status:** Documented only. **Not fixed** in Phase 2.  
**Rule:** Do not report these as resolved until fixed and re-tested.

| ID | Issue | Observed cause (investigation only) | Scope |
|----|-------|-------------------------------------|-------|
| TD-FIN-001 | `soft_mock_topup_pack`: column reference `"progress"` is ambiguous | Pre-existing top-up cycle SQL path joins tables that both expose `progress`; invoked under mock top-up. Finance/unlock regression in Phase 1 used `admin_adjust_wallet` fallback instead. | Finance — **do not patch in Phase 2** |
| TD-AUTH-001 | Session drop on hard navigation / refresh | **Fixed.** Guards redirected on the pre-hydration `user === null`, and `getUser()` errors were treated as logout. Device revocation still signs out. | Auth — applied in `web/` (`authSession.ts`, `AppContext`, route guards) |
| TD-AUTH-002 | Synthetic Reader GoTrue sign-in error (`Database error querying schema`) | Root cause: null token columns vs empty strings expected by GoTrue. **Mitigated in test harness** by aligning `confirmation_token`/`recovery_token`/etc. to `''`. Keep monitoring for new users created outside harness. | Auth / GoTrue schema |
| TD-STOR-001 | Storage API denial test not completed via HTTP API | Blocked by TD-AUTH-002; SQL-level denial covered. | Storage test debt |
| TD-STOR-002 | Server-side image validation incomplete | Collection asset upload relies on client prepare + path checks; full MIME/dimension server validation not complete. | Storage / assets |

## Privacy policy note (Phase 2)

`web/src/lib/legalPrivacy.ts` (`privacy-v2`) covers general usage analytics but does **not** explicitly describe:

- Qualified Reading / reading statistics retention
- Category affinity / interest analysis
- Achievement grant history
- Optional public stats toggles

**Recommended legal update (not applied in Phase 2 code without product/legal sign-off):** add a subsection under data collected + purposes for reading statistics, affinity, achievements, and privacy defaults.

## Phase 2 intentional non-fixes

- No changes to Gold, Diamond, unlock, ranking, top-up cycle, writer tier, payout
- `achievements_auto_grant` remains **false** by default after migration `0089` (enable only after ops confirm)

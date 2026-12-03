# Twilight Collection — Authentication Separate Fix Plan (TD-AUTH-001)

**Status:** Applied in the web app (TD-AUTH-001)  
**Date:** 2026-11-30  
**Constraint:** Do not disable Device Enforcement or weaken session security to make tests pass

## Verification note (applied)

Checked against `@supabase/auth-js` 2.119 (the version `web/` installs). `getSession()` / `getUser()` already await client `initialize()`, so the first read does not run before localStorage hydration. The drop on hard navigation came from three confirmed behaviors:

1. Route guards (`/library`, `/wallet`, `/wallet/topup`, reader gates, writer/admin shells) treated the initial `user === null` as logged-out before `loading` flipped, and some called `navigate('/auth/login')`.
2. `mapUser()` ignored `getUser()` errors, so a transient auth failure rendered as signed-out even when the stored session was still valid. `INITIAL_SESSION` can also arrive with a null session on a retryable refresh while storage is kept.
3. `getSession()` awaited `touch_user_device` before revealing the user. Revoked devices still sign out, but that check no longer blocks restore. There is still no raise of the device limit and no skip of `register_user_device` on login.

---

## 1. Observed Symptom

Session appears lost on hard navigation / full page refresh for some users (reported as TD-AUTH-001).

---

## 2. Relevant Source Paths

| File | Behavior |
|------|----------|
| `web/src/lib/supabase.ts` | `createClient` with `persistSession: true`, `autoRefreshToken: true` |
| `web/src/context/AppContext.tsx` | On mount: `refresh()` → `api.getSession()` once; **no `onAuthStateChange` listener** |
| `web/src/lib/real/api.ts` `getSession` | `mapUser()` via `auth.getUser()` then `touch_user_device`; on `DEVICE_REVOKED` → `signOut` + null |
| `web/src/lib/real/api.ts` `mapUser` | Loads profile; blocked status → `signOut` + throw |
| `web/src/lib/device.ts` | Device key in `localStorage` |

---

## 3. Likely Root Causes (ordered)

### A. Missing auth state subscription (HIGH)

`AppProvider` only calls `getSession` once in `useEffect`. It does not subscribe to `supabase.auth.onAuthStateChange`. On hard reload, if the first `getUser()` races before local session hydration completes, UI may render logged-out even though tokens exist — or never re-sync after TOKEN_REFRESHED.

### B. Device touch on every session read (MEDIUM–HIGH)

Every `getSession` calls `touchCurrentDevice()`. If `touch_user_device` returns `DEVICE_REVOKED`, session is signed out intentionally (security). Hard refresh with a revoked/mismatched device key would look like “session drop.”

### C. Profile status hard-fail (MEDIUM)

`mapUser` signs out on suspended/banned. Correct security — not a bug if account is blocked.

### D. Storage / multi-tab (LOW–MEDIUM)

Device key and Supabase session both use localStorage. Multiple tabs + device limit picker flows can leave inconsistent UI state without auth listeners.

---

## 4. What Was Ruled Out

- Collection RLS/RPCs do not clear GoTrue sessions  
- Phase 1–5 migrations do not alter auth.users session tables for this symptom  
- `persistSession: true` is already configured (not the missing switch)

---

## 5. Proposed Fix Directions (await approval)

1. **Add `onAuthStateChange` in AppProvider** to set user on `INITIAL_SESSION` / `SIGNED_IN` / `TOKEN_REFRESHED` / `SIGNED_OUT`  
2. **Separate “session restore” from “device touch”:** restore user first; touch device asynchronously; only sign out on confirmed `DEVICE_REVOKED`  
3. **Loading gate:** keep `loading=true` until INITIAL_SESSION resolves to avoid flash-logout  
4. **Do not** raise `MAX_USER_DEVICES` or skip `register_user_device` / `touch_user_device` for convenience  
5. Add regression: hard refresh while logged in; multi-tab; revoked device still signs out

---

## 6. Test Plan (after approval)

| Case | Expect |
|------|--------|
| Login → hard refresh | Still logged in |
| Login → open /me/collection direct URL | Session present |
| Two tabs refresh | Both consistent |
| Device revoked | Signed out + clear message |
| DEVICE_LIMIT picker | Session kept until user chooses |
| Suspended account | Signed out |

---

## 7. Approval Gate

- [ ] Approve auth listener + touch sequencing change  
- [ ] Apply on Test only  
- [ ] Run table above  
- [ ] Production only after sign-off

**Collection Phase 6 does not patch Authentication.**

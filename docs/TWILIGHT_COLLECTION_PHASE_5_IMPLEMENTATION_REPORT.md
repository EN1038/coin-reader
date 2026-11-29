# Twilight Collection — Phase 5 Implementation Report

**Date:** 2026-11-29 (Asia/Bangkok)  
**Migration:** `0095_twilight_collection_phase5_identity_wrapped.sql`  
**Status:** Validation Gate **PASS**

## Delivered

### Schema / RPC

- Identity templates, identity rules (6 seeded labels), card templates
- `user_identity_cards` / creator cards — **private by default**
- Reading / creator period snapshots; wrapped settings
- Flags: `identity_cards_enabled`, `reading_wrapped_enabled` (default off)
- Publish / unpublish / regenerate share token; public get with privacy filter every call
- Monthly summary + yearly wrapped builders (Asia/Bangkok); snapshot freeze helpers
- Admin template/rule/card/wrapped management RPCs

### UI

- `/me/identity` — Reader Identity Card customization, publish/unpublish, download fallback
- `/me/wrapped` — Monthly + yearly story pages
- `/share/identity/:token` — public share (filtered fields only)
- Export: SVG download fallback targeting 1080×1080 (PNG/WebP canvas export can be layered later without paid social APIs)

## Privacy

- Default private; no wallet/top-up auto exposure
- Public endpoint returns same NOT_FOUND-style failures; no user_id leak in suite
- Unpublish notice: previously saved images cannot be deleted remotely
- Identity = descriptive label only (not level/rank/permission)

## Tests (`phase5-identity-suite.mjs`) — PASS 9

- Private default, label resolve, publish, public privacy filter, unpublish
- Monthly summary + yearly wrapped (pages present)
- 6 identity rules seeded
- Flags restored off after test

## Gate checklist

| Item | Result |
|------|--------|
| Reader / Creator card RPCs | PASS / PARTIAL UI (creator uses same RPC kind) |
| Template / owned cosmetics | PASS (RPC ownership re-check) |
| Private stats / hidden fields | PASS |
| Public link + revocation | PASS |
| Image export | PARTIAL (SVG fallback; Thai font pixel-parity NOT RUN in CI) |
| Monthly / Yearly / Snapshot | PASS |
| Empty / error states | PASS (insufficient data → Curious Reader) |
| Light/Dark/Mobile | PARTIAL (shared tokens; visual matrix NOT RUN) |
| RLS / Privacy / Performance | PASS / PASS / NOT RUN (load) |

## Notes before production

- Enable identity/wrapped flags only after legal review of privacy addendum
- Add dedicated Creator Identity UI page if needed (RPC already supports `p_kind='creator'`)
- Optional: html-to-canvas PNG 1080×1080 / 1080×1920 / 1200×630 with licensed fonts

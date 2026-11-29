# PROJECT_STATUS_AUDIT — Twilight Blue / Stock Manga (coin-reader)

**วันที่ตรวจ:** 17 พ.ย. 2569 (Asia/Bangkok)  
**ขอบเขต:** รีโป `c:\Users\USER\Projects\coin-master\coin-reader` ทั้งโฟลเดอร์ `web/`, `backend/`, `design/`  
**วิธีตรวจ:** อ่าน Source Code, migration, Edge Function stubs, API layer, หน้า UI — **ไม่แก้โค้ด ไม่รัน migration ไม่แตะข้อมูลจริง**  
**หมายเหตุสถานะทดสอบ:** ไม่ได้รันแอปหรือ smoke ใหม่ในรอบนี้ — สถานะ `ยืนยันว่าทำงานได้` อ้างอิงเฉพาะหลักฐานในโค้ด + ผล PGlite ที่เก็บไว้ใน `backend/tests/test-results.txt` (52 checks)  
**Git ณ เวลาตรวจ:** branch `n` @ `d0fcc34` — *Add CMS-managed hero banners and default site assets.* (มี uncommitted changes จำนวนมากบน `web/` และ migration `0012`/`0013` ที่ยังไม่ commit)

---

## 1. Executive Summary

โปรเจกต์นี้เป็นเว็บอ่าน **นิยาย + มังงะ** ชื่อผลิตภัณฑ์ **Twilight Blue** (package ฝั่งเว็บชื่อ `stock-manga-web`, โฟลเดอร์ประวัติ `coin-reader`) โมเดลธุรกิจหลักคือ **เติมเหรียญ (Gold) → ปลดล็อกตอน → แบ่งรายได้ให้นักเขียน/นักแปล (Diamond)** ไม่ใช่การซื้อตอนด้วยเงินสดตรงต่อตอนบน UI ผู้อ่าน

**สถานะโดยรวม:**

| ชั้น | สรุป |
|---|---|
| Reader (mock) | ครบพอเดโม: auth อีเมล, ค้นหา, อ่าน, เติม/ปลดล็อก, ชั้นหนังสือ, คอมเมนต์, เช็คอิน, referral, tier ผู้อ่าน |
| Writer (mock) | มี UI + logic ใน `mockDb`: สมัคร, CRUD เรื่อง/ตอน, ZIP อัปโหลดภาพ, publish/hide, dashboard/ถอน (ตัวเลขตัวอย่าง) |
| Writer (real Supabase path) | มีโค้ดใน `web/src/lib/real/api.ts` + migration `0012`/`0013` (ยัง uncommitted) สำหรับสมัครนักเขียน, อนุมัติแอดมิน, CRUD เรื่อง/ตอน — **ยังไม่ยืนยันว่า deploy/ทดสอบบน cloud แล้ว** |
| Admin | หลายหน้ายังผูก `mockDb` โดยตรง; อนุมัตินักเขียน/แบนเนอร์/assets เชื่อม API ได้บางส่วน; mock เปิด `/admin` ให้ผู้ล็อกอินทุกคน |
| Payment gateway จริง | **ไม่มี** — เติมเงินเป็น `mockTopup` เท่านั้น |
| Commission ตามระดับสมาชิกนักแปล | มีใน **mock เท่านั้น** (`web/src/lib/economy/achievements.ts` + `mockDb.creditWriterSale`) — DB RPC `unlock_chapter` ใช้ `platform_settings.writer_share_bps` คงที่ (seed 70/30) **ไม่รู้ tier** |
| Translation Team / Super-admin UI แยก / Finance console แยก | **ไม่พบ** เป็น role แยกบน frontend; DB มี `moderator` / `finance` / `superadmin` ใน `app_admins` |

**ข้อสรุปสำหรับวางแผนต่อ:** ระบบพร้อมใช้เป็น **MVP mock + โครงสัญญา Supabase** ยังไม่พร้อมเปิดเชิงพาณิชย์ ช่องว่างหลักคือ (1) จ่ายเงินจริง + webhook (2) sync กฎ commission/tier ให้ตรงระหว่าง mock กับ DB (3) ปิดช่อง RLS/สิทธิ์ admin บน CMS tables (4) ทำ admin/finance/report/payout ให้พ้น mock store (5) อัปเดต `can_read_chapter` ให้รองรับ `free_episode_count` / `follow_to_read`

รายงานนี้เขียนเพื่อส่งต่อให้ AI/ทีมวิเคราะห์ต่อได้ทันที โดยแยกชัดระหว่าง **มีโค้ดรองรับ** / **ยืนยันจากโค้ด+ผลทดสอบเก็บไว้** / **ยังไม่ได้ทดสอบจริงในรอบนี้**

---

## 2. Technology Stack

| ชั้น | เทคโนโลยี (จากไฟล์จริง) |
|---|---|
| Frontend | React 19, React Router 7, TypeScript, Vite 8 (`web/package.json`) |
| Backend target | Supabase: Postgres + Auth + Storage + Edge Functions (`backend/README.md`) |
| DB schema | SQL migrations `backend/migrations/0001`–`0013` (+ `schema.sql` = snapshot เก่ากว่า 0010+) |
| API สัญญา | `backend/openapi.yaml`, `backend/api-spec.md` |
| Client API | Interface `CoinReaderApi` ใน `web/src/lib/api.ts` → สลับ `mockApi` / `realApi` ตาม `VITE_USE_MOCK` (`web/src/lib/supabase.ts`) |
| เงิน | Mock top-up + double-entry ledger ใน Postgres; ฝั่ง mock ใช้ Gold/Diamond ใน `localStorage` store |
| Upload | Supabase Storage buckets (`covers`, `manga-pages`, avatar); client ZIP unpack ด้วย `fflate` (`web/src/lib/chapterUpload.ts`) |
| ทดสอบ backend | PGlite smoke `backend/tests/smoke.mjs` — ผลเก็บไว้ 52 PASS; Deno unit สำหรับ edge helpers |
| Deploy เอกสาร | README ระบุ backend **ยังไม่ได้ deploy**; มี `.vercel` ในรูท/`web` — **สถานะ production live ยังไม่สามารถยืนยันได้จากโค้ดอย่างเดียว** |

---

## 3. Project Architecture

### 3.1 Folder structure

```
coin-reader/
  README.md, plan.md, pitch-gap.md
  web/                 # React SPA (หลักที่รันได้)
    src/pages/         # reader + writer + admin
    src/lib/mock/      # mock store + seed (localStorage)
    src/lib/real/      # Supabase adapter
    src/lib/economy/   # reader/writer tiers (mock rules)
  backend/
    migrations/        # 0001–0013
    edge-functions/    # unlock, mock-topup, payout, admin-*, takedown, manga URL
    tests/             # PGlite + deno helper tests
    openapi.yaml, api-spec.md, schema.sql
  design/              # tokens, mockups, wireframes, legal copy
```

### 3.2 Runtime modes

```
Browser
  └─ web (Vite)
       ├─ VITE_USE_MOCK=true (default) → mockApi → mockDb (localStorage)
       └─ VITE_USE_MOCK=false + URL/anon → realApi → Supabase REST/RPC/Edge
Backend (ออกแบบ/ยังไม่ยืนยัน deploy)
  └─ Postgres RPC (unlock, topup, payout, admin_review_author, publish_chapter, …)
  └─ Edge stubs (JWT + rpc wrapper)
```

### 3.3 Modules ที่พบจริง

- **Reader catalog & reading** — Home, Search, Ranking, Series, Read novel/manga  
- **Auth & profile** — login/signup/forgot (mock), settings, avatar, public profile `/u/:slug`  
- **Wallet economy** — Gold top-up mock, unlock, ledger, Diamond (writer)  
- **Engagement** — bookshelf, history, comments, ratings, tip, check-in, tickets, referral  
- **Writer center** — register, works, chapters (incl. ZIP pages), payout UI  
- **Admin CMS** — authors queue, works (mock), categories, banners, site assets, ledger/payouts/reports (ส่วนใหญ่ mock)  
- **Legal/Help** — TOS, privacy, coins policy, takedown form, help/report  

### 3.4 การเชื่อมต่อสำคัญ

| จาก | ไป | หลักฐาน |
|---|---|---|
| `UnlockSheet` / Series | `api.unlockChapter` | mock: `mock/api.ts`; real: edge `unlock-chapter` → RPC |
| TopupPage | `api.mockTopup` | mock store / edge `mock-topup` |
| WriterChapterForm | `api.saveWriterChapter` + `chapterUpload.ts` | mock store หรือ real Storage + RPC `writer_set_chapter_pages` |
| AdminAuthorsPage | `api.reviewAuthor` | real: `admin_review_author`; mock: `mockDb` |
| AdminPayouts / WriterPayout | `mockDb.*` โดยตรง | **ไม่ผ่าน** `CoinReaderApi` บนหลายหน้า |

---

## 4. User Roles & Permissions

### 4.1 Roles ที่พบในโค้ด

| Role | มีจริง? | สิทธิ์ที่ตรวจพบ | Frontend guard | Backend guard |
|---|---|---|---|---|
| **Guest (anon)** | ใช่ | อ่านงานที่ `work_visible` / ตอนฟรีตาม RLS | ไม่บังคับ login หลายหน้า | RLS + `can_read_chapter` (ยังไม่ครบกฎฟรีตามจำนวนตอน — ดู §8) |
| **Reader** | ใช่ (`profiles`) | เติมเหรียญ, ปลดล็อก, ชั้นหนังสือ, คอมเมนต์ (mock), ตั้งค่าโปรไฟล์ | session จาก Auth/mock | JWT + wallet RPC |
| **Creator / Writer / Translator** | ใช่ (`authors.status`) | สมัคร → pending → approved แล้ว CRUD ผลงาน; payout เมื่อ approved | `WriterLayout` + `requireApprovedAuthor` | `owns_work`, author status checks ใน RPC |
| **Translation Team** | **ไม่พบ** | — | — | — |
| **Admin (รวม)** | บางส่วน | UI `/admin/*` | mock: **ล็อกอินแล้วเข้าได้ทุกคน** (`AdminLayout` ตั้ง `adminOk=true`); real: `api.isAdmin()` → RPC `is_admin` | `app_admins.role` |
| **moderator** | DB เท่านั้น | อนุมัตินักเขียน (`admin_review_author` ต้อง `is_admin('moderator')`) | ไม่แยก UI ตาม role | มี |
| **finance** | DB เท่านั้น | ปรับ wallet, รีวิว/จ่าย payout | ไม่แยก UI | มีใน RPC |
| **superadmin** | DB เท่านั้น | ผ่านทุก `is_admin(role)` เพราะเทียบเท่าทุก role | seed `demo@example.com` ใน `0012` | มี |

### 4.2 ช่องโหว่สิทธิ์ที่พบจากโค้ด (ไม่ใช่ผลเจาะระบบ)

1. **Mock admin ไม่ใช่ RBAC** — `web/src/pages/admin/AdminLayout.tsx` เมื่อ `isMock` ตั้ง `adminOk = true` ให้ผู้ใช้ที่ล็อกอินทุกคน  
2. **`hero_banners` / `site_assets` RLS** — policy อนุญาต `authenticated` ทุกคน write (`0010_hero_banners.sql`, `0011_site_assets.sql`) ไม่เช็ค `is_admin()`  
3. **categories** — grant insert ให้ `service_role` เป็นหลัก; real API `upsertCategory` โยน 501 — admin หมวดบนโหมดจริงยังไม่ครบ  
4. **Client ไม่เชื่อ `user_metadata` role** — ดี: ใช้ตาราง `app_admins` + `is_admin()` (`0001_init.sql`)  
5. **OAuth Google/LINE** — ปุ่ม stub `alert` ใน `LoginPage.tsx` ยังไม่เชื่อม  

---

## 5. Feature Status Matrix

คำอธิบายสถานะ:  
`COMPLETE` = มีโค้ดครบในโหมดที่ระบุและมีหลักฐาน logic จบ flow (ยังอาจเป็น mock)  
`PARTIAL` = มีบางส่วน  
`UI ONLY` = มีหน้า/ปุ่ม แต่ logic ไม่ครบหรือ mock เปล่า  
`BACKEND ONLY` = มี SQL/Edge แต่ไม่มี UI ที่เรียกใช้จริง  
`NOT IMPLEMENTED` = ตรวจแล้วไม่พบ  
`BROKEN` = ขัดกัน/ล้มเหลวจากโค้ดชัดเจน  
`UNVERIFIED` = มีโค้ดแต่ยังไม่ได้พิสูจน์ runtime ในรอบนี้  

**คอลัมน์ Frontend/Backend/Database:** `Y` = มี, `P` = บางส่วน, `N` = ไม่มี, `M` = mock-only

### A. Reader Website

| Module | Feature | Status | FE | BE | DB | Evidence / File Path | Missing Parts | Priority |
|---|---|---|---|---|---|---|---|---|
| Reader | สมัคร / Login อีเมล | COMPLETE (mock) / UNVERIFIED (real) | Y | P | Y | `LoginPage.tsx`, `SignupPage.tsx`, `mock/api.ts`, `real/api.ts` signup+profiles | OAuth; real ต้องมี Supabase Auth | P0 |
| Reader | ลืมรหัสผ่าน | UI ONLY (mock จำลองส่ง) | Y | N | N | `ForgotPasswordPage.tsx` → `mockDb.requestPasswordReset` | อีเมลจริง / Supabase reset | P1 |
| Reader | ค้นหา / หมวด / จัดอันดับ | COMPLETE (mock) / PARTIAL (real) | Y | P | Y | `SearchPage.tsx`, `RankingPage.tsx`, `listWorks` | Real ขึ้นกับข้อมูลใน DB | P1 |
| Reader | หน้าเรื่อง + สารบัญ | COMPLETE (mock) | Y | P | Y | `SeriesPage.tsx`, `access.ts` | Real visibility vs free_episode_count mismatch | P0 |
| Reader | อ่านนิยาย / มังงะ | COMPLETE (mock) / PARTIAL (real) | Y | P | Y | `ReadNovelPage.tsx`, `ReadMangaPage.tsx`, edge `get-manga-page-url` | Paid manga watermark fail-closed 501 ใน backend docs | P0 |
| Reader | ซื้อ/ปลดล็อกตอน (เหรียญ) | COMPLETE (mock) / UNVERIFIED (real RPC) | Y | Y | Y | `unlockChapter`, RPC `unlock_chapter`, PGlite PASS | Gateway จริงไม่มี; expected_price race จัดการแล้วใน RPC | P0 |
| Reader | ประวัติการซื้อ / ledger | COMPLETE (mock) | Y | P | Y | `WalletPage.tsx`, `listLedger`, `coin_ledger` | Real ledger mapping Gold/Diamond | P1 |
| Reader | ติดตามเรื่อง (bookshelf) | COMPLETE (mock/real code) | Y | Y | Y | `toggleBookshelf`, table `bookshelf` | — | P1 |
| Reader | คอมเมนต์ / ไลค์ | COMPLETE (mock) / BACKEND ONLY tables | Y | N* | Y | `CommentThread.tsx`, mock; real 501; tables ใน `0004` | RPC/API คอมเมนต์บน real | P2 |
| Reader | ให้คะแนน / ทิป | COMPLETE (mock) / NOT on real API | Y | N* | Y | `SeriesPage.tsx`, `rateWork`/`tipWriter`; real 501 | Real tip ใช้ share เดียวกับ unlock ใน spec | P2 |
| Reader | รายงานปัญหา | COMPLETE (mock only) | Y | N | N | `ReportPage.tsx` → `helpReports` ใน mock | Persist + admin real | P2 |
| Reader | แจ้งเตือน | COMPLETE (mock only) | Y | N | N | `ReaderHeader.tsx` + `mockDb.notifications` | ตาราง/push จริง | P2 |
| Reader | เช็คอิน / ตั๋ว / referral | COMPLETE (mock) / 501 real | Y | N* | Y | `CheckInPage.tsx`, `ReferralPage.tsx`, `0004_reader_economy.sql` | RPC ลงบัญชียังไม่มีตาม README | P2 |
| Reader | เติมเหรียญจริง | NOT IMPLEMENTED | Y | N | N | มีแค่ `mockTopup` / `mock_payments` | Gateway + webhook | P0 |

\*BE = มีตารางแต่ไม่มี RPC/Edge ที่ frontend real เรียกสำเร็จ

### B. Creator Center

| Module | Feature | Status | FE | BE | DB | Evidence | Missing | Priority |
|---|---|---|---|---|---|---|---|---|
| Writer | สมัครนักแปล | COMPLETE (mock) / UNVERIFIED (real) | Y | Y | Y | `WriterRegisterPage.tsx`, `applyAuthor`, `authors` + `0012` re-apply | KYC เอกสารจริง | P0 |
| Writer | จัดการโปรไฟล์สาธารณะ | PARTIAL | Y | P | Y | `/authors/:id`, `/u/:slug`, settings avatar | โปรไฟล์นักเขียนแยกครบตามแผน | P2 |
| Writer | สร้าง/แก้เรื่อง | COMPLETE (mock) / UNVERIFIED (real) | Y | Y | Y | `WriterWorkForm.tsx`, `saveWriterWork`, cols ใน `0012` | เผยแพร่ work บน real ยังจำกัด (UI บอก draft) | P0 |
| Writer | สร้าง/แก้ตอน | COMPLETE (mock) / UNVERIFIED (real) | Y | Y | Y | `WriterChapterForm.tsx`, `0013` RPCs | ทดสอบ cloud | P0 |
| Writer | อัปโหลดภาพหลายไฟล์ / ZIP | COMPLETE (client) / UNVERIFIED (storage) | Y | P | Y | `chapterUpload.ts`, dropzone ใน form | Malware scan, watermark | P0 |
| Writer | จัดเรียงภาพ | PARTIAL | Y | P | P | natural sort ตามชื่อไฟล์; preview list | Drag-reorder UI เต็มรูปแบบยังไม่ยืนยันครบ | P1 |
| Writer | กำหนดราคาตอน / follow-free | COMPLETE (UI+mock) / PARTIAL (DB read rules) | Y | P | Y | form `coin_price`, `follow_free` → `follow_to_read` | `can_read_chapter` ยังไม่รองรับ follow/free count | P0 |
| Writer | Draft / Preview / Publish | PARTIAL–COMPLETE | Y | Y | Y | `publishChapter`/`hideChapter` RPC+mock | Preview reader แยกยังบาง | P1 |
| Writer | Dashboard รายได้ | COMPLETE (mock metrics) / UI ONLY (real) | Y | N | P | `WriterDashboard.tsx` — real ใส่เลข 0 | Aggregation RPC จริง | P0 |
| Writer | ประวัติยอดขาย | PARTIAL (mock earnings) | Y | N | P | `writerEarnings` ใน store | Report จริง | P1 |
| Writer | กระเป๋า / ถอนเงิน | COMPLETE (mock) / BACKEND RPC มี | Y | Y | Y | `WriterPayoutPage.tsx` ใช้ `mockDb` เท่านั้น; RPC `request_payout` | เชื่อม UI → API; bank KYC | P0 |
| Writer | ข่าวสาร/ประกาศถึงนักเขียน | PARTIAL (mock notify) | P | N | N | `notifyWriterChapterIssue` จาก admin detail | CMS ข่าวสาร | P3 |

### C. Commission & Level System

| Module | Feature | Status | FE | BE | DB | Evidence | Missing | Priority |
|---|---|---|---|---|---|---|---|---|
| Level | ระดับนักแปล Base/Plus/Pro/Elite | COMPLETE **mock only** | Y | N | N | `achievements.ts` `WRITER_TIERS` | ตาราง tier ใน DB | P0 |
| Level | อัตราค่าธรรมเนียมต่อระดับ | COMPLETE **mock only** | Y | N | N | feeBps 1000/800/600/500 | Sync กับ `writer_share_bps` | P0 |
| Level | คำนวณค่าธรรมเนียมตอนขาย | BROKEN vs product intent บน real | M | Y* | Y* | mock: `creditWriterSale`; DB: fixed `writer_share_bps` (7000 seed = writer 70%) | โมเดลคนละชุด: mock หัก fee จาก tier, DB ใช้ share คงที่ | P0 |
| Level | เลื่อนระดับตามยอดขายสะสม | COMPLETE mock | M | N | N | `writerTierForSales` + lifetime_sales | Cron/DB | P1 |
| Level | รักษาระดับ (≥25% ของ minSales/เดือน) | COMPLETE mock | M | N | N | `evaluateWriterTierDrop` เมื่อเปลี่ยน `month_key` | Job รายเดือนจริง; mid-month policy | P1 |
| Level | ลดระดับอัตโนมัติ | PARTIAL mock | M | N | N | drop หนึ่งขั้นเมื่อยอดเดือนไม่ถึง | ไม่มี schedule แยก — ทำตอนเข้าถึง economy | P1 |
| Level | Admin ปรับระดับมือ | NOT IMPLEMENTED | N | N | N | ไม่พบ UI/RPC | — | P2 |
| Level | ประวัติเปลี่ยนระดับ | NOT IMPLEMENTED | N | N | N | ไม่พบ | — | P2 |
| Level | ระดับผู้อ่าน + โบนัสเติม | COMPLETE mock | Y | N | N | `READER_TIERS`, `applyGoldTopup` | Real | P2 |
| Level | Scheduled Jobs / Cron | NOT IMPLEMENTED | N | N | N | ไม่พบ pg_cron/edge schedule | — | P1 |

\*DB มีการหักส่วนแบ่ง แต่**ไม่ใช่**ระบบ level ตาม `achievements.ts`

**พฤติกรรม mid-month (mock):** อัปเกรดทันทีเมื่อ `lifetime_sales` ข้ามเกณฑ์; การลดขั้นเกิดเมื่อ `month_key` (Asia/Bangkok) เปลี่ยนแล้วเดือนที่แล้วไม่ถึงเกณฑ์รักษา — **ไม่มีการปิดงวดบัญชีกลางเดือนแบบแยก fee เก่า/ใหม่ใน ledger ต่อรายการย้อนหลัง**

### D. Sales & Finance

| Module | Feature | Status | FE | BE | DB | Evidence | Missing | Priority |
|---|---|---|---|---|---|---|---|---|
| Finance | Orders (ซื้อตอน) | COMPLETE เป็น unlock+ledger | P | Y | Y | `unlocks`, `work_purchases` | ไม่มีตาราง orders แยก | P1 |
| Finance | Payments / Webhooks จริง | NOT IMPLEMENTED | N | N | N | มีแค่ `mock_payments` | Gateway | P0 |
| Finance | ปลดล็อกหลังชำระ | COMPLETE (เหรียญ) | Y | Y | Y | unlock RPC idempotent UNIQUE | — | P0 |
| Finance | Revenue + commission | PARTIAL ขัดกัน mock/DB | M/Y | Y | Y | ดู §C | รวมโมเดล | P0 |
| Finance | Idempotency topup/payout/unlock | COMPLETE ใน SQL (+ mock keys) | P | Y | Y | UNIQUE client_request_id; PGlite PASS 34–38 | Client retry UX | P0 |
| Finance | Writer wallet pending/available | COMPLETE SQL hold_days; mock ง่ายกว่า | M | Y | Y | `writer_available`, hold จาก settings | UI real | P0 |
| Finance | Withdrawals | PARTIAL | M | Y | Y | `request_payout`, admin mock pay | UI real + โอนจริง | P0 |
| Finance | กันถอนเกินยอด | COMPLETE ใน RPC | — | Y | Y | `payout > writer_available` → error; reservation pending/approved | — | P0 |
| Finance | Refunds เหรียญผู้อ่าน | NOT IMPLEMENTED (นโยบายห้าม) | UI stub | N | N | `AdminRefundsPage.tsx`, legal coins | Gateway misfire refund แยก | P2 |
| Finance | Financial / audit logs | PARTIAL | M | Y | Y | `audit_log`, admin activity mock | Admin real audit UI | P1 |

### E. Admin Management

| Module | Feature | Status | FE | BE | DB | Evidence | Missing | Priority |
|---|---|---|---|---|---|---|---|---|
| Admin | Dashboard | UI ONLY / mock metrics | Y | N | N | `AdminDashboard.tsx` ← `mockDb.adminSummary` | Real aggregates | P1 |
| Admin | จัดการผู้ใช้ทั่วไป | NOT IMPLEMENTED | N | P | Y | มี `profiles.status` แต่ไม่มีหน้า users | Ban UI | P1 |
| Admin | คิวนักแปล | COMPLETE (mock) / UNVERIFIED (real) | Y | Y | Y | `AdminAuthorsPage.tsx` + `reviewAuthor` | — | P0 |
| Admin | Creator CRM ละเอียด | PARTIAL mock | Y | N | N | `AdminAuthorDetailPage.tsx` mock only | Real | P2 |
| Admin | จัดการผลงาน / ระงับ | PARTIAL mock | Y | P | Y | `AdminWorksPage.tsx` mockDb | Real status RPC | P0 |
| Admin | หมวดหมู่ | COMPLETE mock / 501 real write | Y | P | Y | `AdminCategoriesPage.tsx` | Admin RLS + real upsert | P1 |
| Admin | แบนเนอร์ / site assets | COMPLETE code / UNVERIFIED + RLS อ่อน | Y | Y | Y | `AdminBannersPage`, `AdminAssetsPage`, `0010`/`0011` | จำกัดสิทธิ์ admin | P0 |
| Admin | Level & commission config | NOT IMPLEMENTED | N | N | P | มีแค่ `platform_settings` ค่าคงที่ | Tier admin | P0 |
| Admin | Ledger / Payouts | COMPLETE mock UI | Y | Y | Y | pages ใช้ mockDb; RPC มี | เชื่อม real | P0 |
| Admin | Reports / Takedowns | PARTIAL mock; Edge stubs มี | Y | P | Y | mock pages; `admin-reports-list`, `create-takedown` | Wire UI→Edge | P1 |
| Admin | System settings / RBAC UI | NOT IMPLEMENTED | N | P | Y | roles ใน DB เท่านั้น | UI จัดการ admin | P1 |
| Admin | Audit logs UI | PARTIAL mock activity | Y | Y | Y | `AdminActivityPage` mock; table `audit_log` | Real feed | P2 |

---

## 6. Database & API Audit

### 6.1 ตารางหลักที่มีใน migrations

**จาก `0001_init.sql`:**  
`profiles`, `app_admins`, `platform_settings`, `authors`, `author_documents`, `works`, `chapters`, `chapter_contents`, `chapter_pages`, `coin_packs`, `ledger_transactions`, `coin_ledger`, `mock_payments`, `work_purchases`, `unlocks`, `bookshelf`, `reading_progress`, `reports`, `takedown_requests`, `payout_requests`, `audit_log`

**จาก `0004`:**  
`check_ins`, `ticket_ledger`, `referral_codes`, `referral_rewards`, `comments`, `comment_likes`, `work_ratings` (+ คอลัมน์ `free_episode_count`, `follow_to_read`, …)

**อื่นๆ:**  
`categories` (`0005`), currency annotation (`0006`), catalog demo cols (`0007`), avatar (`0008`/`0009`), `hero_banners` (`0010`), `site_assets` (`0011`), writer form cols (`0012`), `chapter_edit_log` + chapter writer cols (`0013`)

### 6.2 ความสัมพันธ์สำคัญ

```
auth.users → profiles
profiles → authors (1:1 แนวทางสมัคร)
authors → works → chapters → chapter_contents | chapter_pages
profiles → unlocks / bookshelf / reading_progress / coin_ledger(wallet)
authors → coin_ledger(writer_payable) → payout_requests
app_admins(user_id) → roles
platform_settings (singleton) → share/hold/min payout/mock flag
```

### 6.3 API / RPC สำคัญ

| กลุ่ม | รายการ | Frontend เรียก? |
|---|---|---|
| Edge | `mock-topup`, `unlock-chapter`, `get-manga-page-url`, `request-payout`, `admin-author-review`, `admin-reports-list`, `create-takedown` | realApi เรียกบางตัว (topup/unlock/manga); payout/reports ส่วนใหญ่ยังไม่ผ่านหน้า writer/admin จริง |
| RPC บัญชี | `mock_topup`, `unlock_chapter`, `unlock_work`, `request_payout`, `admin_mock_pay_payout`, `admin_review_payout`, `admin_adjust_wallet` | ผ่าน Edge/client บางส่วน |
| RPC writer | `publish_chapter`, `hide_chapter`, `writer_update_chapter`, `writer_set_chapter_pages`, `writer_set_chapter_content`, `log_chapter_edit`, `record_chapter_view`, `admin_review_author` | `real/api.ts` (UNVERIFIED runtime) |
| Client mock contracts | writer dashboard metrics, help reports, notifications, tiers | ใช้ใน mock เท่านั้น |

### 6.4 Hardcode / Mock / ซ้ำซ้อน

- ส่วนแบ่ง: mock `WRITER_POLICY.writer_share_bps: 9000` + tier fees **คนละชุด** กับ seed DB `7000`  
- ขั้นต่ำถอน mock `500` vs seed DB `100`  
- Admin หลายหน้า import `mockDb` ตรง ๆ แม้มี `CoinReaderApi`  
- `StubPages.tsx` ยังอยู่ในรีโปแต่ `App.tsx` ไม่ใช้แล้ว (หน้ารริงแทน)  
- `schema.sql` ไม่รวม 0010–0013 ครบ — ความเสี่ยง schema drift  
- Categories/seed fallback ใน `real/api.ts` เมื่อ query ว่าง  

### 6.5 จุด Data Inconsistency / Security / Performance

| ประเด็น | รายละเอียด | หลักฐาน |
|---|---|---|
| อ่านตอน follow/free count | UI/`access.ts` อนุญาต แต่ `can_read_chapter` ดูแค่ free pricing + unlocks | `0001_init.sql`, `api-spec.md` ยอมรับช่องว่าง |
| CMS write โดย user ทั่วไป | banners/assets authenticated ALL | `0010`, `0011` |
| Commission model drift | mock tier vs DB fixed share | `achievements.ts` vs `unlock_chapter` |
| Performance | อ่าน ledger ด้วย SUM ทุกครั้ง; ไม่มี materialized balance | ตามออกแบบ MVP — ต้อง monitor |
| Concurrent unlock | มี row lock profile + UNIQUE unlocks; PGlite ไม่พิสูจน์ multi-connection | `backend/README.md` |
| Watermark | paid manga fail closed | `get-manga-page-url`, storage.md |

---

## 7. End-to-End Workflow

| # | Step | มีอยู่? | ไฟล์/Service | ขาดอะไร | ความเสี่ยง | ทดสอบจริงรอบนี้? |
|---|---|---|---|---|---|---|
| 1 | นักแปลสมัครบัญชี | ใช่ (reader signup) | `SignupPage`, Auth/mock | OAuth | — | ไม่ (โค้ดมี) |
| 2 | ได้สิทธิ์ลงผลงาน | ใช่ | `applyAuthor` → admin `reviewAuthor` / RPC | KYC เอกสาร | mock admin เปิดกว้าง | ไม่ |
| 3 | สร้างเรื่อง | ใช่ | `WriterWorkForm`, `saveWriterWork` | อนุมัติเนื้อหาก่อน publish (policy) | — | ไม่ |
| 4 | อัปโหลด/เผยแพร่ตอน | ใช่ (mock+real code) | `WriterChapterForm`, `0013` RPCs, Storage | watermark, virus scan | path ownership RLS | มี smoke scripts uncommitted — **ยังไม่รันในรอบนี้** |
| 5 | กำหนดราคา | ใช่ | chapter `coin_price` / `pricing` | — | follow_free vs RLS | ไม่ |
| 6 | ผู้อ่านชำระเงิน | **mock เท่านั้น** | `mockTopup` | gateway/webhook | ห้ามใช้ยอด mock จ่ายจริง | mock logic มี idempotency |
| 7 | ปลดล็อกตอน | ใช่ | `unlock_chapter` / mock unlock | — | PRICE_CHANGED | PGlite เคยผ่าน |
| 8 | บันทึกยอดขาย | ใช่ | ledger + unlocks; mock `creditWriterSale` | — | โมเดลส่วนแบ่งไม่ตรงกัน | PGlite บัญชีสมดุล |
| 9 | หักค่าธรรมเนียมตาม Level | **mock เท่านั้น** | `feeBpsForWriterTier` | DB ไม่มี tier | เปิด real แล้วได้ส่วนแบ่งคนละสูตร | ไม่ |
| 10 | รายได้เข้าบัญชีนักแปล | ใช่ (ledger writer_payable / mock Diamond) | RPC / `setDiamond` | hold UI | — | PGlite hold tests |
| 11 | ขอถอนเงิน | SQL ใช่; UI mock | `request_payout`, `WriterPayoutPage`→mockDb | เชื่อม real UI | BANK_NOT_VERIFIED | PGlite idempotency |
| 12 | Admin อนุมัติ | SQL ใช่; UI mock | `admin_review_payout`, `AdminPayoutsPage` | real UI | สิทธิ์ finance | ไม่ |
| 13 | บันทึกการจ่าย | mock pay RPC | `admin_mock_pay_payout` | โอนเงินจริง/e-withholding | — | PGlite settlement |
| 14 | ประเมิน/ปรับระดับนักแปล | mock economy เท่านั้น | `ensureWriterEconomy` | cron, admin override, DB | mid-month ไม่มีงวด fee แยก | ไม่ |

---

## 8. Bugs & Technical Debt

แยก **พบจากโค้ดชัดเจน** vs **ความเสี่ยงที่ควรตรวจเพิ่ม**

### 8.1 Critical / Business (พบจากโค้ด)

| ID | ประเด็น | ผลกระทบ | Path |
|---|---|---|---|
| C1 | Commission/tier มีแค่ mock — DB ใช้ share คงที่ | เปิด real แล้วรายได้ผิดจากที่ UI โชว์ | `achievements.ts`, `unlock_chapter`, `0002_seed` |
| C2 | `can_read_chapter` ไม่รองรับ `free_episode_count` / `follow_to_read` / tickets | ผู้อ่านอาจโดนบล็อกเนื้อหาที่ UI บอกว่าอ่านได้ (หรือกลับกันถ้าพึ่ง client) | `0001_init.sql`, `access.ts`, `api-spec.md` |
| C3 | RLS banners/assets ให้ authenticated ทุกคนเขียนได้ | ผู้ใช้ทั่วไปแก้ CMS ได้ถ้าต่อ real | `0010`, `0011` |
| C4 | Mock `/admin` ไม่เช็ค role | สาธิตผิดภาพ RBAC; อันตรายถ้าลืมปิด mock | `AdminLayout.tsx` |
| C5 | ไม่มี payment gateway/webhook | เปิดบริการจริงไม่ได้ | ทั้งรีโป |

### 8.2 Security Risks (ควรตรวจเพิ่มบน environment จริง)

- Edge functions ยังไม่ยืนยัน deploy + JWT gateway config  
- Storage signed URL TTL / paid page bypass flags ใน docs  
- ไม่พบการสแกนไฟล์อัปโหลด  
- Secrets: `.env.example` ว่าง — **ไม่พบ secret จริงในรายงานนี้** (ไม่ได้เปิดเผยค่า)  

### 8.3 Database / Maintainability

- `schema.sql` ล้าหลัง migrations ล่าสุด  
- `0012`/`0013` และสคริปต์ smoke ยัง uncommitted บน branch `n`  
- Admin ผูก mockDb ตรง → ยากสลับ real  
- `StubPages.tsx` ค้างเป็นเอกสารโกหกสถานะถ้าอ่านโดยไม่ดู `App.tsx`  
- ชื่อแบรนด์ปนกัน: Twilight Blue / Stock Manga / coin-reader  

### 8.4 Missing validations / error handling / tests

- Real API หลายเมธอดโยน 501 แบบรวม — UI บางหน้ายังไม่ handle ครบ  
- ไม่พบ test อัตโนมัติ frontend  
- Backend: มี PGlite 52 checks (เก็บผลแล้ว) แต่ไม่ใช่ integration Supabase จริง / concurrency  
- Uncommitted `smoke-chapter-flow.mjs` — ยังไม่รันยืนยันในรอบ audit  

---

## 9. Missing Features

เปรียบเทียบความต้องการ Manga Marketplace เชิงพาณิชย์ + แผนใน `plan.md` กับของที่มี

### Must Have Before Launch

1. Payment gateway จริง + webhook idempotent + แยก env จาก mock credits  
2. รวมสูตรส่วนแบ่ง/ระดับสมาชิกนักแปลให้ **แหล่งความจริงเดียว** (แนะนำ DB) แล้วให้ UI อ่านค่าเดียวกัน  
3. แก้ `can_read_chapter` (+ free episodes / follow / ticket) ให้ตรง UI  
4. ล็อก RLS CMS และบังคับ `is_admin` บนทุก admin write  
5. เชื่อม Writer payout + Admin payout/ledger ออกจาก `mockDb`  
6. Deploy/verify Supabase (Auth, Storage, Edge, migrations รวม 0012/0013)  
7. Watermark หรือมาตรการกันก๊อปขั้นต่ำสำหรับตอนเสียเงิน  
8. นโยบายลิขสิทธิ์/KYC นักแปลที่บังคับอัปโหลดหลักฐาน (ตอนนี้สมัครแค่ชื่อ+bio)  

### Should Have

- Admin จัดการผู้ใช้/แบน, content moderation queue จริง  
- คอมเมนต์/เรตติ้ง/ทิปบน real API  
- Cron ประเมิน tier + ประวัติการเปลี่ยนระดับ  
- แจ้งเตือน persistent  
- OAuth Google/LINE  
- Responsive writer/admin (ตอนนี้ไม่เน้นตาม README)  
- Audit log UI จากตารางจริง  

### Nice to Have

- VIP, wait-for-free (แผนเฟส 2)  
- Translation Team / multi-member per work  
- โอนอัตโนมัติ + e-withholding  
- Ranking จากยอดจริงไม่ใช่ seed  
- CMS ข่าวสารนักเขียน  

**ห้ามสร้างใหม่ทับของที่ใช้งานได้แล้วใน mock:** reader unlock flow, double-entry ledger แนวคิด, writer chapter upload client, author review RPC — ให้ **ต่อยอด/เชื่อม** ไม่ rewrite ทั้งก้อน

---

## 10. Development Priorities

### งานที่ต้องแก้ก่อน (P0)

1. **ตัดสินใจโมเดลส่วนแบ่ง** (fixed 70/30 vs tier fee 10→5%) แล้ว implement ฝั่ง DB ให้ตรง UI  
2. ** Harden RLS** banners/assets (+ categories admin policies)  
3. **อัปเดต `can_read_chapter`**  
4. **Commit/review `0012`/`0013`** และรันทดสอบบน Supabase แยกจาก production  
5. **Gateway mock→real adapter** โดยคง ledger RPC  

### งานที่ควรพัฒนาต่อ (P1)

6. เชื่อม `WriterPayoutPage` / `AdminPayoutsPage` / ledger กับ RPC + Edge  
7. ย้าย admin pages ออกจาก `mockDb` ตรง ๆ ไปที่ `CoinReaderApi`  
8. Tier cron + admin override + history table  
9. Real comments/ratings หรือซ่อนปุ่มบนโหมดจริง  
10. User ban + work suspend บน real  

### Dependencies

```
Business decision (fee model) → DB unlock RPC → mock store align → Writer dashboard numbers
RLS fix → เปิด real CMS banners/assets ปลอดภัย
can_read_chapter → follow-free / free episodes บน production
Auth deploy → writer real path → payout KYC documents
Gateway → topup real → ไม่แตะ mock credits
```

### ควรหลีกเลี่ยงการเขียนใหม่ / Reuse ได้

| Reuse | เหตุผล |
|---|---|
| `CoinReaderApi` interface | สลับ mock/real อยู่แล้ว |
| Ledger append-only + unlock/payout RPCs | ผ่าน PGlite หลายเคส |
| `chapterUpload.ts` + optimize image | ZIP/natural sort พร้อม |
| `achievements.ts` เป็นสเปก tier | ย้ายกฎลง DB ไม่ทิ้งตัวเลข |
| Edge `_shared/http.ts` | JWT/error mapping |
| Reader pages ส่วนใหญ่ | UX พร้อม — เติม real adapter |

### Test Cases ที่จำเป็นก่อน launch

1. Unlock ซ้ำ / ราคาเปลี่ยน / เหรียญไม่พอ  
2. Topup idempotency + webhook replay  
3. Payout over-balance, hold_days, reject/pay once  
4. Author apply → reject → re-apply → approve  
5. Publish manga without pages fails; novel without body fails  
6. follow_to_read + bookshelf กับ RLS content  
7. Non-admin ห้ามแก้ banners/assets/categories  
8. Tier upgrade mid-month และ drop ต้นเดือนถัดไป  
9. Concurrent unlock same chapter (สอง session)  
10. Takedown ตัดการอ่านเนื้อหาที่ซื้อแล้วตามนโยบาย  

---

## 11. Recommendations

1. **ถือ mock เป็น product prototype ที่สมบูรณ์กว่า backend production path** — แผนงานจริงต้องปิดช่องว่าง real adapter เป็นหลัก ไม่ใช่เพิ่มหน้า mock ใหม่  
2. **ทำให้ `platform_settings` หรือตาราง `writer_tiers` เป็น single source of truth** แล้วให้ทั้ง RPC และ frontend อ่านค่าเดียวกัน  
3. **แยก environment** ชัด: local mock / staging Supabase / prod — ห้าม migrate เหรียญจำลองเป็นเงินจริง (มีข้อความเตือนใน README อยู่แล้ว)  
4. **Admin RBAC:** แม้ mock จะเปิดกว้างเพื่อเดโม ต้องมีแบนเนอร์ชัด (มีบางส่วน) และบน real ห้าม fallback “login = admin”  
5. **อัปเดตเอกสาร** `README.md` / `pitch-gap.md` — ปัจจุบันบางย่อหน้ายังบอกว่า writer/admin เป็น stub ทั้งที่ `App.tsx` มีหน้าจริงแล้ว (ข้อมูลเก่าทำให้วางแผนผิด)  
6. **อย่าเริ่ม VIP / wait-for-free** จนกว่าเหรียญ+ส่วนแบ่ง+ถอนเงินนิ่ง  
7. สำหรับเป้าหมาย “Manga Marketplace นักแปลหักค่าธรรมเนียมตามระดับสมาชิก” — **ฟีเจอร์แกนมีใน mock แล้ว แต่ยังไม่ใช่ระบบหลังบ้านจริง**; งานถัดไปคือ port กฎใน `achievements.ts` ลง Postgres + job ประจำเดือน  

---

## 12. Questions Requiring Business Decisions

1. สูตรส่วนแบ่งสุดท้ายคือ **writer share คงที่ (เช่น 70%)** หรือ **platform fee ตาม tier (10%/8%/6%/5%)** แบบใน `WRITER_TIERS`?  
2. ขั้นต่ำถอนและ hold: ใช้ค่า DB (100 / 14 วัน) หรือค่า mock (500 / 14 วัน)?  
3. ตอน `follow_to_read` นับเป็นยอดขาย/คอมมิชชันหรือไม่?  
4. เมื่อลด tier กลางเดือน — รายการขายเก่าคิด fee เก่าหรือปรับย้อนหลัง?  
5. นักแปลต้องมี KYC/บัตร+บัญชีก่อนลงงาน หรือหลังมีรายได้ก่อนถอน?  
6. เปิดรับ **ทีมแปล (หลาย user ต่อเรื่อง)** ในเฟสนี้หรือไม่?  
7. นโยบายเมื่อ takedown: ผู้อ่านที่ซื้อแล้วยังอ่านได้หรือตัดทันที? (RPC/tests มีแนวตัด access)  
8. สกุลเงินแสดงผล: ยังใช้สมมติ 1 Gold ≈ 1 บาท หรือไม่?  
9. แบรนด์ทางการ: Twilight Blue หรือ Stock Manga?  
10. เป้าหมาย launch: mock pitch อย่างเดียว หรือ staging จริงที่มีเงินทดสอบ?

---

## ภาคผนวก A — Git / ขอบเขตตรวจ

| รายการ | ค่า |
|---|---|
| Branch | `n` (tracking `origin/n`) |
| HEAD | `d0fcc34` Add CMS-managed hero banners and default site assets. |
| Uncommitted (ตัวอย่าง) | แก้ `web/src/lib/*api*`, writer/admin pages, `Read*Page`; untracked `0012`/`0013`, `chapterUpload.ts`, smoke scripts |
| ไม่ได้ตรวจ | Production Supabase project จริง, Vercel live URL behavior, เงินจริง, เนื้อหาลิขสิทธิ์จริง |
| เอกสารอ้างอิงเก่าที่อาจคลาดเคลื่อน | `pitch-gap.md` (6 พ.ย.) ยังบอก writer/admin เป็น stub — **สถานะปัจจุบันใน `App.tsx` ก้าวหน้ากว่า** |

## ภาคผนวก B — สรุปสั้นสำหรับส่งต่อ AI

```
Product: Twilight Blue / Stock Manga coin-unlock reader+writer marketplace
FE: React+Vite TS dual mock/real API (default mock)
BE: Supabase SQL ledger + edge stubs; deploy unverified
Writer tiers/fees: MOCK ONLY (achievements.ts); DB unlock uses fixed writer_share_bps
P0: fee model sync, can_read_chapter, CMS RLS, gateway, wire payout UIs, verify 0012/0013
Do not rewrite ledger/unlock; extend them.
No code was modified in this audit.
```

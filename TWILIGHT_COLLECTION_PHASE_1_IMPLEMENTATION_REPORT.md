# Twilight Collection Phase 1 — Implementation Report

วันที่: 2026-11-29  
สาขา: `feature/twilight-collection-phase-1`  
สถานะ: **หยุดรอตรวจก่อน Phase 2**  
ยังไม่ Commit และยังไม่ Push

## สรุปผล

Phase 1A–1E ถูกพัฒนาในซอร์สโค้ดและไฟล์ migration แล้ว แต่ **ยังไม่ Apply migration ใด ๆ** เพราะฐานข้อมูลที่เชื่อมอยู่จัดประเภทได้เพียง `unknown` (host เป็น Supabase, ไม่มี token ของ development/test ที่ชัดเจน)

ดังนั้นฟังก์ชันที่ขึ้นกับ Postgres RPC / RLS / Storage bucket **ยังไม่ผ่านการทดสอบบนฐานจริง** รายงานนี้แยกผลที่รันจริงออกจากงานที่เขียนไว้แต่ยังไม่ได้ execute บน DB

## Preflight ที่ทำก่อนและระหว่างพัฒนา

### Branch และ Working Tree

- อยู่บน `feature/twilight-collection-phase-1`
- งานเดิมใน working tree ถูกเก็บไว้ (Legal CMS, writer blocks, devices, cosmetics admin, banner UI ฯลฯ)
- ไม่ได้ revert, reset, clean, restore ทับไฟล์, หรือ force-push

### Checkpoint / Backup

Checkpoint: `twilight-phase1-preflight-20261129-204724`

รันจริง: `node backend/scripts/verify-twilight-checkpoint.mjs`

| รายการ | ผล |
| --- | --- |
| Tracked backups | 26 ไฟล์, ไม่มี backup หาย |
| Untracked backups (ณ เวลา checkpoint) | 15 ไฟล์, ไม่มี backup หาย |
| SHA match กับต้นฉบับปัจจุบัน | 32 |
| SHA diff กับต้นฉบับปัจจุบัน | 9 (tracked ที่แก้ต่อหลัง checkpoint เช่น `api.ts`, `ProfilePage.tsx`, `app.css`) |
| Restore drill ไป temp dir | 12/12 สำเนาได้, hash ตรงกับไฟล์สำรอง |
| `tracked-working-tree.patch` | มี, 325002 bytes |
| `staged.patch` | มี, 0 bytes |

กู้คืน tracked เดิมได้จากโฟลเดอร์ `tracked/` และ patch 325002 bytes  
ไฟล์ที่ SHA_DIFF คือไฟล์ที่ Phase 1 แก้ต่อหลังจาก checkpoint ไม่ใช่ไฟล์สำรองเสีย

### Secret scan (เนื้อหาไฟล์ ไม่ใช่แค่ชื่อ)

รันจริง: `node backend/scripts/scan-secrets-content.mjs`

- สแกน migrations, scripts, tests, `web/src`, `web/scripts`, เอกสาร TWILIGHT_*
- ไม่พบ PEM private key, JWT, `service_role` key, AWS key
- คำว่า `service_role` ใน SQL เป็น GRANT/REVOKE เท่านั้น

### Database classification

รันจริง: `node backend/scripts/classify-database.mjs`  
ไม่พิมพ์ URL / credential

| ข้อเท็จจริง | ค่า |
| --- | --- |
| class | **unknown** |
| host_kind | supabase |
| reachable | true |
| `profiles.comment_frame` | true |
| `profiles.profile_frame` | **false** |
| `supabase_migrations.schema_migrations` | **false** |
| tables ที่พบ | `writer_blocks` เท่านั้นจากชุดที่เช็ค (ไม่มี `collection_items`, ไม่มี `reader_qualified_reads`) |
| functions ที่พบ | `admin_upsert_legal_page`, `writer_block_user` (ไม่มี `admin_set_profile_cosmetics`, ไม่มี `collection_grant_item`) |

ตีความ migration ที่เกี่ยวกับ Phase 1:

- 0080 Legal CMS และ 0081 Writer Blocks **น่าจะถูก apply แล้ว** (มี function/table)
- 0082 profile cosmetics **ยังไม่ apply** (`profile_frame` ไม่มี)
- 0083–0085 Twilight Collection **ยังไม่ apply**
- **ห้าม apply** จนกว่าจะยืนยันว่าเป็น development/test ที่ได้รับอนุญาต

Classifier รุ่นแรกเคย false-positive เป็น staging เพราะ substring `stg` ในคำว่า `postgres` — แก้แล้วให้ใช้ word boundary และจัดประเภทใหม่เป็น `unknown`

## ฟังก์ชันที่พัฒนาแล้ว (ซอร์ส)

### Phase 1A — Backend Foundation

ไฟล์หลัก: `backend/migrations/0083_twilight_collection_foundation.sql`

- Collection catalog: `collection_items` (type, rarity, limited, visibility, review, distribution, asset status)
- Ownership: `collection_ownership` + grant count
- Grant history: `collection_grant_events` + `collection_grant_revocations`
- Equipment: `collection_equipment` + RPC equip/unequip
- Feature flags ใน `collection_settings` ค่าเริ่มต้น **ปิด** (`collection_enabled`, picker, qualified reads)
- Storage bucket `collection-assets` + RLS บน `storage.objects`
- RPC: list/upsert/grant/revoke/settings/flags/public equipment
- Grant ใช้ `ON CONFLICT (idempotency_key) DO NOTHING` แล้วคืน `replayed: true` โดยไม่เพิ่ม ownership ซ้ำ

ยังไม่ execute บนฐานที่เชื่อมอยู่

### Phase 1B — Qualified Reading

ไฟล์หลัก: `backend/migrations/0084_twilight_collection_qualified_reads.sql`  
Client: `web/src/hooks/useQualifiedReadReporter.ts` ผูกใน `ReadMangaPage.tsx` / `ReadNovelPage.tsx`

- Schema: sessions, unique qualified reads, monthly periods
- Snapshot: category, tags, origin (original/translation)
- `qualification_rule_version`
- Reporter ส่ง open / threshold / hide โดยไม่ยิง RPC ทุก scroll tick
- ไม่แก้ `saveProgress`, `record_chapter_view`, ledger, unlock, ranking

ยังไม่ execute RPC บนฐานจริง

### Phase 1C — Admin

- หน้า `/admin/collection` (`AdminCollectionPage.tsx`)
- สร้าง/แก้ไขของสะสม, อัปโหลด preview/asset, limited, rarity
- Manual grant / revoke grant / revoke ownership
- Reward history, settings (flags + thresholds)
- Nav ใน `AdminLayout.tsx`

UI เรนเดอร์ได้บน localhost (ดู screenshot) แต่ settings/list ว่างเพราะ RPC ยังไม่มีในฐาน

### Phase 1D — Reader

- `/me/collection` My Collection: ค้นหา, กรอง, equip/unequip
- `/me/settings/collection` Profile Collection Picker + preview
- Settings links
- Profile แสดงกรอบ/พื้นหลังสาธารณะผ่าน `collectionGetPublicEquipment` (author banner ยังชนะถ้ามี)
- CSS รองรับ dark/light และ grid บนจอแคบ

ตรวจบน dark mode จริงแล้ว หน้า My Collection และ Admin  
ไม่ได้สลับ light mode สำเร็จในรอบ browser นี้  
ไม่ได้ทดสอบ viewport มือถือแยกด้วย device emulation

### Phase 1E — Legacy, mock, tests

- `0085_twilight_collection_legacy_bridge.sql`: template `legacy-frame-{bronze,silver,gold,platinum}`, idempotent grant, ข้าม `profile_frame` ถ้าคอลัมน์ยังไม่มี, ไม่รวม comment/profile แบบมั่วถ้าค่าต่างกัน
- Mock: `web/src/lib/mock/collection.ts` + ต่อใน `web/src/lib/mock/api.ts`
- Apply scripts `apply-0083.mjs` / `0084` / `0085` **ยังไม่ถูกเรียกกับ DATABASE_URL**

ยังไม่ทำ Achievement Engine, Creator Fan Rewards, Event Rewards, Identity Card, Reading Wrapped

## ไฟล์ที่เพิ่ม

### Migration / schema

- `backend/migrations/0083_twilight_collection_foundation.sql`
- `backend/migrations/0084_twilight_collection_qualified_reads.sql`
- `backend/migrations/0085_twilight_collection_legacy_bridge.sql`

(0080–0082 เป็นงานเดิมใน working tree ไม่ใช่ของ Twilight ใหม่)

### API / types / UI

- `web/src/lib/types.ts` — collection + qualified read types
- `web/src/lib/api.ts` — contract
- `web/src/lib/real/api.ts` — RPC mapping + signed URLs
- `web/src/lib/mock/api.ts`, `web/src/lib/mock/collection.ts`
- `web/src/lib/collectionAssets.ts`
- `web/src/hooks/useQualifiedReadReporter.ts`
- `web/src/pages/collection/MyCollectionPage.tsx`
- `web/src/pages/collection/ProfileCollectionPickerPage.tsx`
- `web/src/pages/admin/AdminCollectionPage.tsx`
- `web/src/App.tsx`, `AdminLayout.tsx`, `SettingsPage.tsx`, `ProfilePage.tsx`, `ReadMangaPage.tsx`, `ReadNovelPage.tsx`, `app.css`

### Scripts / tests / docs

- `backend/scripts/apply-0083.mjs`, `apply-0084.mjs`, `apply-0085.mjs`
- `backend/scripts/classify-database.mjs`
- `backend/scripts/verify-twilight-checkpoint.mjs`
- `backend/scripts/scan-secrets-content.mjs`
- `backend/tests/twilight_collection_phase1.mjs`
- `web/scripts/twilight-collection-phase1.test.ts`
- `docs/twilight-phase1-screenshots/`

## ไฟล์ที่แก้ไขซึ่งมีงานเดิมปนอยู่

ไฟล์เหล่านี้มีทั้งงานเดิมก่อน Phase 1 และจุดที่ Phase 1 ต่อเติม ไม่ได้ revert งานเดิม:

- `web/src/lib/real/api.ts`, `web/src/lib/mock/api.ts`, `web/src/lib/api.ts`, `web/src/lib/types.ts`
- `web/src/pages/ProfilePage.tsx`, `web/src/pages/SettingsPage.tsx`, `web/src/pages/admin/AdminLayout.tsx`
- `web/src/styles/app.css`

ไม่ได้แก้ migration ของ Gold Ledger, Diamond Ledger, Top-up Bonus, Reader Top-up Cycle, Writer Tier, Revenue Share, Payout, unlock ตอน, หรือ ranking

## ผลการทดสอบที่รันจริง

### ผ่าน

1. `node backend/tests/twilight_collection_phase1.mjs` — 23 PASS  
   ตรวจข้อความ SQL: ไม่แตะ ledger/unlock/ranking, grant idempotent, catalog/RLS/bucket, qualified periods/snapshots/origin, legacy private + missing `profile_frame`, เลข migration ล่าสุดคือ **0085**
2. `node --experimental-strip-types web/scripts/twilight-collection-phase1.test.ts` — 9 PASS  
   grant replay ไม่เพิ่ม ownership, unique chapter ≠ affinity 1/N, legacy bridge idempotent, comment/profile คนละ rank มอบคนละชิ้น
3. `cd web; npm run build` (`tsc -b && vite build`) — สำเร็จ
4. Secret content scan — ไม่พบ credential
5. Checkpoint restore drill — สำเร็จ
6. Browser บน `http://localhost:5173` (โหมดจริง `VITE_USE_MOCK=false`, session แอดมิน):
   - `/me/collection` แสดง empty state
   - `/me/settings/collection` แสดง picker (ไม่มีของสะสม)
   - `/admin/collection` แสดงฟอร์มสร้างของสะสม + แท็บ User/History/Settings

### ไม่ได้รัน หรือยังไม่ผ่านในความหมาย “ทดสอบจริงบน DB”

| รายการ | สถานะ |
| --- | --- |
| Apply 0083–0085 | **ไม่ได้ทำ** (DB class unknown) |
| RLS live testing | **ไม่ได้ทำ** |
| Security testing บน Postgres roles | **ไม่ได้ทำ** (มีแค่ policy ในไฟล์ SQL) |
| PGlite smoke เดิมของ ledger (`backend/tests/smoke.mjs`) | **ไม่ได้รันในรอบนี้** |
| Equip/Unequip กับของจริงใน DB | **ไม่ได้ทำ** (catalog ว่าง) |
| Manual grant/revoke บน DB | **ไม่ได้ทำ** |
| Qualified read บน chapter จริงจน qualified | **ไม่ได้ทำ** |
| Storage upload ไป bucket `collection-assets` | **ไม่ได้ทำ** (bucket ยังไม่ถูกสร้าง) |
| Light mode ของหน้า collection | **ไม่ได้ยืนยันด้วย screenshot** |
| Mobile viewport | **ไม่ได้ทำ device emulation** |
| Rollback บน DB | **ไม่มีอะไรให้ rollback** เพราะยังไม่ apply |
| Production deploy / push remote | **ไม่ได้ทำ** |

หน้า Admin Settings ว่างเมื่อ RPC `collection_get_settings` ไม่มีในฐาน — เป็นผลตรงกับ blocker ไม่ใช่หลักฐานว่า settings ทำงาน

## Screenshots

เก็บไว้ที่ `docs/twilight-phase1-screenshots/`

1. `01-my-collection-empty-dark.png` — My Collection, dark, ยังไม่มีของสะสม
2. `02-collection-picker-dark.png` — Picker, default frame/background
3. `03-admin-collection-management-dark.png` — Admin catalog form
4. `04-admin-collection-settings-empty-dark.png` — แท็บ Settings ว่างเพราะยังไม่มี row จาก RPC

## Blocker

1. **Database environment = unknown**  
   เชื่อมได้ แต่จัดไม่ได้ว่าเป็น development/test ที่อนุญาตให้ apply  
   มี `writer_blocks` และ legal RPC แล้ว แต่ไม่มี `profile_frame` และไม่มี collection tables  
   **ห้าม apply 0083–0085 กับ connection นี้จนกว่าจะยืนยัน**
2. **0082 ยังไม่ apply**  
   Twilight 0085 ทนคอลัมน์ `profile_frame` ที่ยังไม่มีได้ แต่จะ bridge ได้แค่ `comment_frame` จนกว่า 0082 จะถูก apply บน **dev** ตามลำดับ 0082 → 0083 → 0084 → 0085  
   ห้ามแก้ 0080–0082 ที่อาจถูก apply บางส่วนแล้ว
3. Live RPC/RLS/storage ยังทดสอบไม่ได้จนกว่าจะมี development database ที่ได้รับอนุญาต

## Known issues

- Feature flags ใน SQL เริ่มต้นปิด เมื่อ apply แล้ว UI ยังต้องเปิดจาก Admin Settings
- Public equipment บน Profile ใช้ signed URL จาก storage ซึ่งยังไม่มีไฟล์
- Mock collection เก็บใน `localStorage` ใช้ได้เมื่อ `VITE_USE_MOCK=true` เท่านั้น (dev server ปัจจุบันเป็น false)
- Admin Settings tab ไม่มีฟอร์มถ้าโหลด settings ไม่สำเร็จ (มี empty note แล้ว)
- `collection_bridge_legacy_frames` รันตอน apply 0085; ต้องเป็น superadmin เมื่อเรียกภายหลัง
- งานเดิมใน working tree ยังไม่ถูก commit รวมกับ Phase 1

## Rollback instructions

เพราะ **ยังไม่ apply Twilight migrations**:

1. ไม่ต้อง rollback ฐานข้อมูล
2. ถ้าต้องการเอาเฉพาะไฟล์ Twilight ออกจาก working tree ให้เหลืองานเดิม: ลบ 0083–0085, apply-0083/84/85, หน้า collection, hook, mock/collection.ts แล้ว revert เฉพาะ hunk ของ collection ใน `api.ts` / `App.tsx` / `AdminLayout` / `ProfilePage` / `Read*Page` — **อย่า** `git reset --hard` หรือ restore ทับทั้ง tree
3. กู้ไฟล์จาก checkpoint ได้ด้วยการ copy จาก `.../twilight-phase1-preflight-20261129-204724/tracked` และ `untracked` ไป temp ก่อน แล้วค่อยเลือกทับทีละไฟล์
4. ถ้าอนาคต apply บน **dev** แล้วต้อง rollback SQL: อย่าแก้ไฟล์ 0083–0085 ที่ apply แล้ว ให้เขียน migration ถัดไป (0086+) ที่ DROP RPC/policy/table ของ collection ตามลำดับย้อนกลับ และไม่แตะ ledger

## สิ่งที่ยังไม่ทำ (จงใจ)

- Phase 2+ (Achievement Engine, Creator Fan Rewards, Event Rewards, Identity Card, Reading Wrapped)
- Commit / push
- Production deploy
- Apply migration ไปยังฐานที่ยังไม่ยืนยันว่าเป็น development

รอการตรวจสอบ Phase 1 ก่อนเริ่ม Phase 2

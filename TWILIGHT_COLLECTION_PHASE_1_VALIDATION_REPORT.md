# Twilight Collection Phase 1 — Validation Report

วันที่: 2026-11-29  
สาขา: `feature/twilight-collection-phase-1`  
สถานะ: **หยุดรออนุมัติก่อน Phase 2**  
ยังไม่ Commit / ไม่ Push / ไม่ Deploy Production

## สรุปผล

เจ้าของโปรเจกต์ยืนยันว่า Supabase ที่ `DATABASE_URL` ชี้ไปเป็น **Test Environment**  
Project ref จาก pooler user และ `VITE_SUPABASE_URL` ตรงกัน: `shimkosdlzrbcodmdrur`

Apply migration 0082–0086 สำเร็จบนฐานจริง  
รัน integration suite บน Postgres จริง **46 PASS**  
แก้บั๊ก Phase 1 ที่พบระหว่างทดสอบ 2 จุด (GET DIAGNOSTICS ใน 0082, table GRANTs 0086, และ frontend `p_user: null`)

| หมวด | PASS | FAIL | NOT RUN | BLOCKED |
| --- | ---: | ---: | ---: | ---: |
| Migration apply | 5 | 0 | 0 | 0 |
| Schema probes | 5 | 0 | 0 | 0 |
| RPC / ownership / grant / equipment | หลายรายการใน suite | 0 | 0 | 0 |
| Qualified reading | 8 | 0 | 0 | 0 |
| RLS / security | 3 | 0 | 0 | 0 |
| Storage | 2 | 0 | 1* | 0 |
| Legacy bridge | 2 | 0 | 0 | 0 |
| Financial regression smoke | 10 | 0 | 0 | 0 |
| UI real data | หลายหน้า | 0 | tablet แยก | session flaky |
| Rollback soft | 1 | 0 | full SQL reverse | 0 |

\* Signed URL ของไฟล์จริง: metadata insert ผ่าน แต่ยังไม่มี binary asset ที่อัปโหลดผ่าน Storage API ในรอบนี้ จึงเห็น broken image ใน UI

## Environment confirmation

| รายการ | ผล |
| --- | --- |
| Owner confirmed test env | **ใช่** |
| Host kind | Supabase pooler |
| Project ref (DATABASE_URL user) | `shimkosdlzrbcodmdrur` |
| Project ref (VITE_SUPABASE_URL) | `shimkosdlzrbcodmdrur` |
| refs_match | **true** |
| Pre-apply backup | `backend/backups/pre-twilight-apply-2026-11-29T14-50-34-381Z/` |
| Reset / drop schema | **ไม่ได้ทำ** |

## ผลการ Apply Migration

สถานะก่อน apply:

| Migration | สถานะก่อน | การกระทำ |
| --- | --- | --- |
| 0080 Legal CMS | applied แล้ว | skip |
| 0081 Writer blocks | applied แล้ว | skip |
| 0082 Profile cosmetics | missing | **applied** |
| 0083 Collection foundation | missing | **applied** |
| 0084 Qualified reads | missing | **applied** |
| 0085 Legacy bridge | missing | **applied** |
| 0086 Table grants (bugfix) | n/a | **applied** |

หมายเหตุ 0082: ไฟล์เดิมมี syntax error `GET DIAGNOSTICS ... = row_count > 0` จึงแก้ก่อน apply (ยังไม่เคย apply สำเร็จมาก่อน)  
หมายเหตุ 0086: เพิ่ม `GRANT SELECT` ให้ตาราง collection / qualified reads เพราะ 0083/0084 มี RLS แต่ลืม table privilege

คำสั่ง: `node backend/scripts/apply-missing-twilight-phase1.mjs` และ `node backend/scripts/apply-0086.mjs`

หลัง apply: `profile_frame` มีแล้ว, `collection_*` มีแล้ว, `reader_qualified_*` มีแล้ว, bucket `collection-assets` มีแล้ว, legacy templates 4 ชิ้น

## ผลการตรวจสอบ Database Schema

| ตรวจ | สถานะ |
| --- | --- |
| `profiles.profile_frame` | PASS |
| `collection_items` / ownership / grants / equipment / settings | PASS |
| `reader_qualified_reads` / sessions / periods | PASS |
| storage bucket `collection-assets` | PASS |
| legacy-frame templates ≥ 4 | PASS |

## ผลการทดสอบ RPC (ฐานจริง)

รัน: `node backend/scripts/phase1-validation-suite.mjs` → **46 PASS**  
หลักฐาน: `backend/backups/phase1-validation-1795964322089.json`

| หัวข้อ | สถานะ | หมายเหตุ |
| --- | --- | --- |
| Collection Catalog upsert + discoverable | PASS | |
| Ownership list | PASS | |
| Manual grant | PASS | |
| Idempotent grant replay | PASS | ไม่เพิ่ม `active_grant_count` |
| Distinct grant keys stack | PASS | 1,2,3 |
| Admin grant history | PASS | |
| Equip / unequip / public equipment | PASS | |
| Admin revoke grant | PASS | |
| Admin revoke ownership | PASS | |
| Feature flags enable | PASS | collection + picker + qualified = true |
| Error: non-owner equip | PASS | |

## ผลการทดสอบ RLS และ Security

| หัวข้อ | สถานะ | หมายเหตุ |
| --- | --- | --- |
| Other user ไม่เห็น ownership ของคนอื่น | PASS | `n=0` หลัง GRANT + RLS |
| Owner อ่าน ownership ของตัวเองได้ | PASS | |
| Non-admin ใส่ object ใน `collection-assets` ไม่ได้ | PASS | |
| Admin insert object metadata ได้ | PASS | |

## ผลการทดสอบ Storage

| หัวข้อ | สถานะ | หมายเหตุ |
| --- | --- | --- |
| Bucket มีอยู่ | PASS | |
| Admin insert metadata row | PASS | |
| Non-admin insert denied | PASS | |
| อัปโหลด binary จริงผ่าน Storage JS + signed URL แสดงรูป | NOT RUN / Known Issue | ใส่เฉพาะ path ใน catalog; ไม่มีไฟล์จริง จึง UI แสดง broken image |

## ผลการทดสอบ Qualified Reading

| หัวข้อ | สถานะ | หมายเหตุ |
| --- | --- | --- |
| Manga qualifies | PASS | free fixture + progress aligned |
| Novel qualifies | PASS | |
| Category / tag / origin snapshot | PASS | cats=`romance`, tags include `phase1`,`slow burn`, origin=`original` |
| Period row (รายเดือน) | PASS | |
| Unique chapter (ไม่ซ้ำเมื่อ report ซ้ำ) | PASS | `n=1` |
| ไม่แตะ chapter views / ไม่แก้ ledger | PASS | ดู finance |

## ผลการทดสอบ Legacy Migration

| หัวข้อ | สถานะ | หมายเหตุ |
| --- | --- | --- |
| Bridge callable | PASS | `profile_frame_column=true` |
| Second run mostly skip | PASS | `granted=0`, `skipped=7` |
| Private legacy templates | PASS | |

## ผลการทดสอบ UI/UX (ข้อมูลจริงจาก Supabase)

| หัวข้อ | สถานะ | หลักฐาน |
| --- | --- | --- |
| My Collection dark desktop + รายการจริง | PASS | `docs/twilight-phase1-screenshots/val-my-collection-dark-desktop.png` |
| My Collection light desktop | PASS | `val-my-collection-light-desktop.png` |
| Collection Picker light + เลือก frame/bg จริง | PASS | `val-collection-picker-light.png` |
| Admin catalog มีรายการ Phase1 Test | PASS | `val-admin-collection-light.png` |
| Admin settings flags/thresholds จาก DB | PASS | switches checked, thresholds 0.7/0.8 |
| Empty / guest state | PASS | หน้า login gate |
| Loading state (picker) | PASS | เห็น “กำลังโหลด collection picker...” |
| Success state (equip markers) | PASS | “กำลังใช้เป็นกรอบ/พื้นหลัง” |
| Error state (toast UNAUTHORIZED ก่อนแก้บั๊ก) | PASS → fixed | ดู Bugs |
| Tablet viewport แยก | NOT RUN | ทำ desktop + mobile emulation |
| Mobile responsive | PARTIAL | ใช้ device metrics; screenshot หลัง clear อาจกลับ desktop |
| Preview รูป asset จริง | FAIL/Known | broken image เพราะไม่มี binary ใน bucket |

## ผลการทดสอบ Financial Regression

รัน: `node backend/scripts/phase1-finance-smoke.mjs` → **10 PASS**

| หัวข้อ | สถานะ |
| --- | --- |
| `unlock_chapter` ยังอยู่ | PASS |
| `mock_topup` ยังอยู่ | PASS |
| `wallet_balance` callable | PASS (`4949.00`) |
| `request_payout` ยังอยู่ | PASS |
| `record_chapter_view` ยังอยู่ | PASS |
| coin_ledger balanced | PASS (`unbalanced=0`) |
| ranking artifacts | PASS |
| reader_topup_cycle | PASS |
| writer tier artifacts | PASS |
| ledger row count ก่อน/หลัง collection suite | PASS (`19→19`) |
| wallet sum ก่อน/หลัง | PASS (`13749.00→13749.00`) |

ไม่ได้แก้ logic การเงินใด ๆ เพื่อให้เทสผ่าน

## ผลการทดสอบ Rollback

| หัวข้อ | สถานะ | หมายเหตุ |
| --- | --- | --- |
| Soft rollback: revoke ownership เคลียร์ equipment | PASS | |
| Full reverse migration (DROP tables 0083–0086) | NOT RUN | ไม่จำเป็นและเสี่ยง; ยังไม่มี 0087 down migration |
| Pre-apply schema backup กู้คืนได้ | PASS | โฟลเดอร์ backup มี relations/columns/functions/policies/counts |

## Bugs ที่แก้ไขระหว่าง Validation

1. **0082 syntax** — `GET DIAGNOSTICS has_author = row_count > 0` ไม่ถูกต้อง → ใช้ตัวแปร `author_rows integer`
2. **ขาด table GRANT** — RLS มีแต่ authenticated เลือกตารางไม่ได้ → เพิ่ม `0086_twilight_collection_table_grants.sql`
3. **Frontend `collectionListOwned` / `collectionGetEquipment`** — ส่ง `p_user: null` ทำให้ทับ `DEFAULT auth.uid()` แล้วได้ `UNAUTHORIZED` → ส่ง `{}` เมื่อไม่ระบุ userId

## Known Issues

1. Preview/asset ใน UI เป็น broken image เพราะ catalog ชี้ path ที่ยังไม่มีไฟล์จริงใน Storage
2. Session/device enforcement ทำให้ hard navigation บางครั้งเด้งออกจากล็อกอินระหว่าง UI test (ไม่ใช่บั๊ก collection โดยตรง)
3. Tablet viewport แยกยังไม่ได้จับ screenshot โดยเฉพาะ
4. Concurrent grant แบบ multi-connection พร้อมกันยังไม่ได้รัน (ทดสอบ stacking แบบ sequential keys แทน)
5. งานเดิมใน working tree ยังไม่ถูก commit รวมกับ Phase 1

## Remaining Blockers

ไม่มี blocker ที่กันการปิด Phase 1 validation บน Test Environment  
ยัง **ห้าม** push remote / deploy production จนกว่าจะได้รับอนุมัติ

## Phase 2 Readiness

พร้อมเริ่ม Phase 2 หลังได้รับการอนุมัติ โดยมีเงื่อนไข:

- ใช้ Test Environment เดิมนี้ต่อได้
- อย่าแตะ Gold/Diamond/unlock/ranking/payout
- ยังไม่ทำ Achievement Engine / Creator Fan Rewards / Event Rewards / Identity Card / Reading Wrapped จนกว่า Phase 2 scope จะเปิด
- แนะนำอัปโหลด asset จริงผ่าน Admin UI ก่อนโชว์ demo ภายนอก

## คำสั่งหลักที่ใช้จริง

```text
node backend/scripts/resolve-project-ref.mjs
node backend/scripts/backup-pre-twilight-apply.mjs
node backend/scripts/apply-missing-twilight-phase1.mjs
node backend/scripts/apply-0086.mjs
node backend/scripts/phase1-validation-suite.mjs
node backend/scripts/phase1-finance-smoke.mjs
node backend/tests/twilight_collection_phase1.mjs
node --experimental-strip-types web/scripts/twilight-collection-phase1.test.ts
cd web && npm run build
```

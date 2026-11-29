# Privacy Policy Draft Addendum — Twilight Collection / Stats / Creator Rewards / Events / Identity

**Status:** Draft for project owner and legal review — **not published** into `legalPrivacy.ts` / live Privacy Policy.  
**Effective proposal:** Asia/Bangkok, after legal sign-off.  
**Do not publish** as the production Privacy Policy without approval.

---

## 1. ผู้ควบคุมข้อมูล (Data Controller)

- เสนอให้ระบุชื่อนิติบุคคล/ผู้ให้บริการแพลตฟอร์มตาม Privacy Policy หลักของเว็บไซต์  
- Addendum นี้เป็นส่วนเสริมเฉพาะ Twilight Collection และระบบที่เกี่ยวข้อง

## 2. ฐานการประมวลผลข้อมูล (Proposed legal bases — for counsel)

| กิจกรรม | ฐานที่เสนอให้ฝ่ายกฎหมายพิจารณา |
|---------|--------------------------------|
| ให้บริการสถิติ/ของสะสม/ความสำเร็จตามสัญญาการใช้บริการ | สัญญา / ความจำเป็นในการให้บริการ |
| Opt-in Event participation | ความยินยอม / สัญญา |
| Identity Card public share | ความยินยอมชัดเจน (Publish) |
| ป้องกันการละเมิด/ความปลอดภัยของไฟล์ | ผลประโยชน์โดยชอบด้วยกฎหมาย / ความปลอดภัย |
| Creator aggregate analytics | สัญญาผู้สร้าง |

*(ฝ่ายกฎหมายต้องยืนยันฐานที่ใช้จริงก่อนเผยแพร่)*

## 3. ข้อมูลที่จัดเก็บ

- บัญชี: user id, display name, avatar  
- Qualified Reading Signals (ตอน/เรื่องที่ผ่านเกณฑ์ — ไม่ใช่ยอด View ดิบ)  
- Period aggregates (เดือน/ปี), reread metrics, Manga/Novel, Translation/Canvas  
- Category / Tag Affinity จาก Qualified Reading  
- Achievement grants, Collection ownership / equipment  
- Creator Fan Rewards definitions, rights attestation metadata, grant history  
- Event participation (opt-in timestamps), event progress within windows  
- Identity card field visibility, share tokens when published  
- Creator Reward Analytics แบบรวมตามสิทธิ์  

## 4. Sensitive reading interests

- Affinity และประวัติการอ่านถือเป็นข้อมูลความสนใจที่อ่อนไหวสัมพัทธ์  
- ค่าเริ่มต้น Private  
- ไม่เปิดเผยอัตโนมัติ  
- Identity labels เป็นคำอธิบายหมวดหมู่เท่านั้น ไม่ใช่ Level/Rank/Permission  

## 5. Event participation & Identity sharing

- Events เป็นกิจกรรมสมัครใจ ไม่มี Daily Mission / Battle Pass / Leaderboard  
- Public Identity Link ต้อง Publish ชัดเจน; Unpublish/Revoke ได้  
- การยกเลิกลิงก์**ไม่ลบ**ภาพที่ผู้อื่นบันทึกไว้แล้ว  

## 6. Retention

- Ownership/grants: คงตามอายุบัญชีหรือจนกว่าจะเพิกถอนตามนโยบายความปลอดภัย/ลิขสิทธิ์  
- Period snapshots: คงเพื่อความคงที่ของ Wrapped  
- Asset validation records: คงเพื่อ audit; หมดอายุเมื่อ object ถูกแทนที่  
- Share tokens: จน Unpublish / Regenerate  

## 7. Account deletion — พฤติกรรมระบบจริง (ตรวจสอบจากโค้ด)

บัญชีผู้ใช้ปิดผ่าน RPC `close_my_account` (UI: ลบบัญชี / ปิดบัญชี):

1. ผู้ใช้ยืนยันรหัสผ่าน  
2. ระบบตั้งสถานะโปรไฟล์เป็นปิด/ไม่ใช้งานตามฟังก์ชัน `close_my_account` ใน migration `0040` (**soft close** — ไม่ใช่ hard delete แถว `profiles` ทันทีในขั้นตอนนี้)  
3. เซสชันถูก sign-out  

**ผลต่อข้อมูล Collection เมื่อ hard-delete profile ในอนาคต:**  
ตารางที่อ้าง `profiles(id) ON DELETE CASCADE` (เช่น ownership, identity cards, event participation, achievement grants ที่ผูก user) จะถูกลบตาม FK หากมีการลบแถว `profiles` จริง  

**สถานะปัจจุบันที่ต้องสื่อสารให้ผู้ใช้ชัดเจนในนโยบาย:**

| ข้อมูล | พฤติกรรมปัจจุบัน |
|--------|------------------|
| ปิดบัญชีผ่าน `close_my_account` | Soft close / status — ข้อมูล Collection ยังอยู่ในฐานจนกว่าจะมีขั้นตอนลบโปรไฟล์เพิ่ม |
| Hard delete `profiles` | CASCADE ลบแถวที่อ้าง user ในตาราง Collection ที่กำหนด cascade |
| Public share images ที่ผู้อื่นบันทึก | ไม่สามารถลบจากเครื่องผู้อื่นได้ |
| Ledger / Gold / Diamond | อยู่นอก Collection; ปฏิบัติตามนโยบายการเงินหลัก |

ห้ามใช้ถ้อยคำคลุมเครือว่า “ลบตาม cascade/policy” โดยไม่อธิบาย soft close ข้างต้น

## 8. Third-party processors

- Supabase (Postgres, Auth, Storage) ในสภาพแวดล้อมที่ได้รับอนุญาต  
- ไม่เชื่อม Social Media API ที่มีค่าใช้จ่ายเพิ่มใน MVP  

## 9. User rights & contact

- เข้าถึง/แก้ไข privacy settings, identity field visibility, publish/unpublish  
- ร้องขอตามช่องทาง Help / Support ของแพลตฟอร์มตาม Privacy Policy หลัก  
- ติดต่อ: ใช้ช่องทางเดียวกับนโยบายหลัก (ให้เจ้าของโปรเจกต์ระบุอีเมล/ที่อยู่จริงก่อนเผยแพร่)

## 10. สิ่งที่ระบบไม่ทำ

- ไม่มี Battle Pass, XP, Reader Level, Daily/Weekly Mission, Competitive Achievement Leaderboard  
- ไม่เปิดเผย Wallet / ยอดเติมเงิน / ธุรกรรมนักอ่านต่อสาธารณะโดยอัตโนมัติ  
- ไม่เปิดเผย Diamond / รายได้ / Payout บน Public Share Card  
- ไม่ใช้ Collection เพื่อหัก Gold หรือเพิ่ม Diamond  

## 11. Cross-check

- ตรวจร่วมกับ `/legal/privacy` และเนื้อหา Privacy หลักก่อนเผยแพร่  
- Addendum นี้ยังเป็น Draft จนกว่าจะได้รับอนุมัติจากเจ้าของโปรเจกต์และผู้รับผิดชอบด้านกฎหมาย  

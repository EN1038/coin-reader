## สรุปการเปลี่ยนแปลง

<!-- อธิบายสั้น ๆ ว่าทำอะไร และทำไม -->

## Checklist

- [ ] ข้อความ error ที่ผู้ใช้เห็นใช้ `notifyError(err, { scope })` หรือ `notifyCode('CODE')` (ห้าม `toast.error(err.message)` หรือข้อความไทยดิบใน catch)
- [ ] ถ้า **เพิ่มรหัส error ใหม่** (`web/src/lib/errors/codes.ts`):
  - [ ] เพิ่มใน `ERRORS` พร้อมข้อความไทยสุภาพ + `audience`
  - [ ] เพิ่ม/อัปเดตแม็ป token หรือ HTTP ที่เกี่ยวข้อง (`RPC_TOKEN_TO_CODE` / `SCOPE_OVERRIDES` ฯลฯ)
  - [ ] มี unit test หนึ่งข้อใน `web/scripts/error-translate.test.ts`
- [ ] RPC / migration ใหม่: `raise exception` ใช้ **token ตัวพิมพ์ใหญ่ล้วน** (`^[A-Z][A-Z0-9_]+$`) และส่งตัวแปรผ่าน `DETAIL` เป็น JSON ตื้น (ห้ามต่อข้อความอิสระหรือข้อมูลผู้ใช้ใน message)
- [ ] `npm run test` ผ่านใน `web/` (รวม `test:error-parity` และ `check:errors`)
- [ ] ไม่มีข้อมูลลับ (secret, connection string, password) ใน diff

# Twilight Blue

เว็บอ่านนิยายและมังงะ ปลดล็อกตอนด้วยเหรียญ พร้อมธีมสว่าง/มืด  
A novel and manga reader: unlock chapters with coins, and switch between light and dark.

ชื่อผลิตภัณฑ์คือ **Twilight Blue** (โฟลเดอร์โปรเจกต์เคยชื่อ `coin-reader`)  
Product name: **Twilight Blue** (this folder was historically called `coin-reader`).

## สถานะ MVP / MVP status

- Soft-launch: **เงินเข้าเฉพาะ superadmin เติม Gold** (`admin_grant_gold`) — ไม่มี PromptPay/gateway สาธารณะ  
  Soft-launch: Gold enters only via superadmin credit — no public payment gateway.
- การเงินในระบบครบ: ปลดล็อก → ค่าธรรมเนียม 5 ระดับ → Diamond → ขอถอน → แอดมินอนุมัติ/บันทึกจ่ายแล้ว (ยังไม่โอนธนาคารจริง)
- **ไม่มี VIP** ใน MVP (ไว้เฟสถัดไป) · **เหรียญคืนไม่ได้**
- `backend/migrations` รันบนโปรเจกต์ Supabase ของคุณ · อย่า commit anon/service key หรือรหัสผ่านจริง

## Soft-launch (production ภายใน)

โปรเจกต์ Supabase ที่ผูกแล้วรัน migrate/seed แล้ว — สถานะพร้อมใช้โฟลว์เงินภายใน

1. รัน migrations ตามลำดับจนถึง `0017` (สคริปต์: `node backend/scripts/apply-soft-launch.mjs`)
2. ใน `web/.env` ตั้ง `VITE_USE_MOCK=false` + `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`
3. `SUPERADMIN_EMAIL=... node backend/scripts/apply-soft-launch.mjs` หรือ `backend/scripts/seed_superadmin.sql`
4. (ถ้ายังไม่มีตอนเสียเงิน) `node backend/scripts/seed-soft-launch-catalog.mjs`
5. ตรวจ: `node backend/scripts/verify-soft-launch.mjs`
6. ล็อกอิน `admin@admin.com` / `admin123` → `/admin/users` เติม Gold → เปิดเรื่อง `soft-launch-demo` ปลดล็อกตอนเสียเงิน → นักแปลขอถอนที่ `/writer/payout` → แอดมินที่ `/admin/payouts`

### Checklist ก่อนถือว่าพร้อมเปิด

1. ผู้ใช้ทั่วไปเติมเองไม่ได้ (หน้า topup ปิดฟอร์มเมื่อไม่ใช่ mock)
2. เฉพาะ superadmin เติม Gold สำเร็จ + เห็นใน ledger/audit
3. ปลดล็อกหัก Gold และเข้า writer_payable ตาม fee ของระดับ (t1–t5)
4. เลื่อนระดับเมื่อยอดเดือนถึงเกณฑ์; ขึ้นเดือนแล้วลดได้สูงสุด 1 (grace ข้ามได้)
5. ขอถอน → แอดมินยืนยันบัญชี → อนุมัติ → mark paid แล้ว available ไม่ติดลบ/ไม่ถอนซ้ำ
6. non-admin เข้า `/admin/*` ไม่ได้

## รันเว็บ / Run the web app

```bash
cd web && npm install && npm run dev
```

ถ้ายังไม่มีไฟล์ env ให้คัดลอกเทมเพลต (โหมด mock ไม่ต้องใส่ Supabase key):  
If you do not have a local env file yet, copy the template (mock mode needs no Supabase key):

```bash
cp .env.example .env
```

รันคำสั่งนั้นจากในโฟลเดอร์ `web/` แล้วเปิด URL ที่ Vite แสดง (ปกติ `http://localhost:5173`)  
Run that copy from inside `web/`, then open the URL Vite prints (usually `http://localhost:5173`).

## บัญชีเดโม / Demo accounts

ใช้ได้เมื่อ `VITE_USE_MOCK=true` (ค่าใน `.env.example`)  
Works while `VITE_USE_MOCK=true` (the value in `.env.example`).

| บทบาท / Role | อีเมล / Email | รหัส / Password |
|---|---|---|
| ผู้อ่าน / Reader | `demo@example.com` | `demo1234` |
| นักเขียน / Writer | `writer@example.com` | `demo1234` |
| เพื่อนที่ถูกชวน / Referred friend | `friend@example.com` | `demo1234` |
| แอดมิน / Admin (real soft-launch) | `admin@admin.com` | `admin123` |
| แอดมิน mock | ล็อกอิน mock บัญชีใดก็ได้ / any mock login | `demo1234` |

แอดมินเป็นแดชบอร์ด mock: แบนเนอร์บอกว่าไม่ใช่ RBAC จริง บัญชีที่ล็อกอินแล้วเปิด `/admin` ได้  
Admin is a mock dashboard. The banner says this is not real RBAC; any signed-in mock account can open `/admin`.

นักเขียนและแอดมินคลิกได้ แต่ยังไม่ทำ responsive  
Writer and admin screens are clickable mocks and are not responsive.

## โครงรีโป / Layout

| Path | คืออะไร / What it is |
|---|---|
| `plan.md` | แผนผลิตภัณฑ์ / product plan |
| `pitch-gap.md` | ช่องว่างก่อนพรีเซนต์ / pitch gap notes |
| `design/` | โทเคน, ม็อกอัป, ไวร์เฟรม / tokens, mockups, wireframes |
| `backend/` | schema, OpenAPI, edge stubs (ยังไม่ deploy) / schema, OpenAPI, edge stubs (not deployed) |
| `web/` | แอป React + Vite + TypeScript (mock) / app |

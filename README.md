# Twilight Blue

เว็บอ่านนิยายและมังงะ ปลดล็อกตอนด้วยเหรียญ พร้อมธีมสว่าง/มืด  
A novel and manga reader: unlock chapters with coins, and switch between light and dark.

ชื่อผลิตภัณฑ์คือ **Twilight Blue** (โฟลเดอร์โปรเจกต์เคยชื่อ `coin-reader`)  
Product name: **Twilight Blue** (this folder was historically called `coin-reader`).

## สถานะ MVP / MVP status

- **เติม Gold จริงผ่าน Omise PromptPay** (`/wallet/topup`) — ไม่ใช้ mock gateway ใน production  
  Real Omise PromptPay top-up — no mock payment path in production.
- แอดมินยังเติม Gold ได้ (`admin_grant_gold`) สำหรับซัพพอร์ต/ทดสอบภายใน
- การเงินในระบบครบ: ปลดล็อก → ค่าธรรมเนียม 5 ระดับ → Diamond → ขอถอน → แอดมินอนุมัติ/บันทึกจ่ายแล้ว (ยังไม่โอนธนาคารจริง)
- **ไม่มี VIP** ใน MVP (ไว้เฟสถัดไป) · **เหรียญคืนไม่ได้**
- `backend/migrations` รันบนโปรเจกต์ Supabase ของคุณ · อย่า commit anon/service key หรือรหัสผ่าน Omise จริง

## Omise PromptPay (production)

เติม Gold ใช้ Omise (Opn) PromptPay QR ผ่าน Vercel Edge routes ใน `api/`.

### Env (Vercel + local)

| ตัวแปร | ความหมาย |
|---|---|
| `OMISE_PUBLIC_KEY` / `OMISE_SECRET_KEY` | คีย์จาก Omise Dashboard (ใช้ `pkey_test_` / `skey_test_` ก่อนขึ้น live) |
| `OMISE_WEBHOOK_SECRET` | Base64 secret หลัง Roll secret ใน Omise → Webhooks |
| `OMISE_ENABLED` | ว่าง/`1` = เปิดเมื่อมีคีย์; `0`/`false` = ปิด |
| `SUPABASE_URL` | `https://xxxx.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service role — ใช้เฉพาะฝั่ง `api/` (webhook / sync / complete) |
| `SUPABASE_ANON_KEY` หรือ `VITE_SUPABASE_ANON_KEY` | publishable สำหรับ user JWT |

ฝั่งเว็บ (`web/.env`): `VITE_USE_MOCK=false` + `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`

### Migrations ที่เกี่ยวกับ Omise / อุปกรณ์ / โปรไฟล์

รันตามลำดับใน `backend/migrations` โดยเฉพาะ:

- `0105`–`0110` — gateway_payments, complete/sync RPCs, revoke client-callable complete
- `0111_ensure_profile_birth_date.sql` — `profiles.birth_date`
- `0112_replace_user_device_slot.sql` — สลับอุปกรณ์แบบ atomic
- `0113_my_wallet_ledger.sql` — ประวัติกระเป๋าพร้อมชนิดรายการ + charge ref

สคริปต์ช่วย: `node backend/scripts/apply-0111-0113.mjs` (ต้องมี `DATABASE_URL`)

### Webhook

1. Omise Dashboard → Webhooks → endpoint: `https://<your-domain>/api/omise-webhook`
2. Events: `charge.complete` (และ charge failed/expire ตามที่ต้องการ)
3. หลังสร้าง endpoint ให้ Roll secret แล้วใส่ค่าใน `OMISE_WEBHOOK_SECRET`
4. การเข้า Gold ทำเฉพาะหลังดึง charge จาก Omise API แล้ว `status === 'successful' && paid === true` และยอดตรงกับ `gateway_payments` (service_role เท่านั้น)
5. ถ้า webhook พลาด หน้า topup จะ poll `/api/omise-sync-payment` (มี backoff เมื่อเน็ตหลุด)

### ทดสอบ

- Test mode: สร้าง QR → Omise Dashboard → Charges → **Mark as successful**
- อย่าสแกน QR ทดสอบด้วยแอปธนาคารจริง (ไม่ตัดเงิน / ไม่เข้า webhook แบบ live)
- ชุดทดสอบความปลอดภัย: `cd web && npm run test:omise-security`

### Soft-launch เดิม (admin grant + catalog)

ยังใช้ได้สำหรับ seed/แอดมิน:

1. Migrations + `VITE_USE_MOCK=false` + Supabase keys
2. `SUPERADMIN_EMAIL=... node backend/scripts/apply-soft-launch.mjs` หรือ `backend/scripts/seed_superadmin.sql`
3. (ถ้าต้องการแคตตาล็อกเดโม) `node backend/scripts/seed-soft-launch-catalog.mjs`
4. ตรวจ: `node backend/scripts/verify-soft-launch.mjs`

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

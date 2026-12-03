-- เหรียญฟรี (แจกจากโค้ด): เพิ่มค่า enum ใหม่ (ต้องแยกไฟล์ เพราะ Postgres ใช้ค่า enum ที่เพิ่งเพิ่มใน transaction เดียวกันไม่ได้)
-- ไฟล์ถัดไป 20261203150100_free_coins.sql จะใช้ค่าเหล่านี้
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

alter type public.account_kind add value if not exists 'free_wallet';
alter type public.transaction_kind add value if not exists 'free_grant';
alter type public.transaction_kind add value if not exists 'free_expire';

-- คิวถอน (แอดมิน): เห็นข้อมูลที่ต้องใช้โอนจริงในตาราง
--  • snapshot ช่องทางรับเงิน/เลขบัญชี/ที่อยู่ USDT ลง payout_requests ตอนแจ้งถอน
--    (กันกรณี Creator แก้ข้อมูลหลังแจ้งถอนแล้วยอดโอนไปผิดบัญชี)
--  • admin_list_payouts คืนเลขบัญชี "แบบปิดบาง" (4 ตัวท้าย) + มีสำเนาสมุดบัญชีหรือไม่
--  • admin_reveal_payout_account คืนเลขเต็ม + ที่อยู่ USDT + path สมุดบัญชี และบันทึก audit_log ทุกครั้ง
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

alter table public.payout_requests
  add column if not exists payout_method text check (payout_method in ('bank', 'crypto')),
  add column if not exists bank_name text,
  add column if not exists account_name text,
  add column if not exists bank_account_number text,
  add column if not exists crypto_network text,
  add column if not exists crypto_address text,
  add column if not exists bank_book_paths text[] not null default '{}';

-- คำขอเก่า: เติมจากข้อมูลปัจจุบันของ Creator (ดีที่สุดที่ทำได้ — คำขอเก่าไม่ได้เก็บ snapshot ไว้)
update public.payout_requests r
set payout_method = pp.method,
    bank_name = pp.bank_name,
    account_name = pp.bank_account_name,
    bank_account_number = pp.bank_account_number,
    crypto_network = pp.crypto_network,
    crypto_address = pp.crypto_address,
    bank_book_paths = coalesce(pp.bank_book_paths, '{}')
from public.author_payout_profiles pp
where pp.author_id = r.author_id
  and r.payout_method is null;

create or replace function public.tg_payout_snapshot_details()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  pp public.author_payout_profiles;
begin
  if new.payout_method is null then
    select * into pp from public.author_payout_profiles where author_id = new.author_id;
    if found then
      new.payout_method := pp.method;
      new.bank_name := pp.bank_name;
      new.account_name := pp.bank_account_name;
      new.bank_account_number := pp.bank_account_number;
      new.crypto_network := pp.crypto_network;
      new.crypto_address := pp.crypto_address;
      new.bank_book_paths := coalesce(pp.bank_book_paths, '{}');
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.tg_payout_snapshot_details() from public, anon, authenticated, service_role;

drop trigger if exists payout_snapshot_details on public.payout_requests;
create trigger payout_snapshot_details
  before insert on public.payout_requests
  for each row execute function public.tg_payout_snapshot_details();

-- ── คิวถอน: ไม่ส่งเลขเต็มออกมาในรายการ ──────────────────────────────────
drop function if exists public.admin_list_payouts(text);

create or replace function public.admin_list_payouts(p_status text default null)
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  amount numeric,
  fee_amount numeric,
  baht_rate numeric,
  status text,
  bank_document_id uuid,
  bank_verified boolean,
  created_at timestamptz,
  paid_at timestamptz,
  admin_notes text,
  payout_method text,
  bank_name text,
  account_name text,
  account_last4 text,
  crypto_network text,
  has_bank_book boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  return query
  select
    r.id,
    r.author_id,
    a.display_name,
    r.amount,
    r.fee_amount,
    r.baht_rate,
    r.status::text,
    r.bank_document_id,
    (d.verified_at is not null),
    r.created_at,
    r.paid_at,
    r.admin_notes,
    r.payout_method,
    r.bank_name,
    r.account_name,
    case when r.bank_account_number is null then null else right(r.bank_account_number, 4) end,
    r.crypto_network,
    cardinality(r.bank_book_paths) > 0
  from public.payout_requests r
  join public.authors a on a.id = r.author_id
  left join public.author_documents d on d.id = r.bank_document_id
  where p_status is null or p_status = 'all' or r.status::text = p_status
  order by r.created_at desc
  limit 200;
end;
$$;

revoke all on function public.admin_list_payouts(text) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_payouts(text) to authenticated;

-- ── เปิดดูเลขบัญชีเต็มเพื่อโอน (บันทึก audit ทุกครั้ง) ──────────────────────
create or replace function public.admin_reveal_payout_account(p_payout uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.payout_requests;
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  select * into r from public.payout_requests where id = p_payout;
  if not found then raise exception 'NOT_FOUND'; end if;

  insert into public.audit_log (actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_REVEAL_PAYOUT_ACCOUNT',
    'payout_requests',
    p_payout::text,
    jsonb_build_object('payout_method', r.payout_method, 'amount', r.amount)
  );

  return jsonb_build_object(
    'payout_method', r.payout_method,
    'bank_name', r.bank_name,
    'account_name', r.account_name,
    'bank_account_number', r.bank_account_number,
    'crypto_network', r.crypto_network,
    'crypto_address', r.crypto_address,
    'bank_book_paths', to_jsonb(r.bank_book_paths)
  );
end;
$$;

revoke all on function public.admin_reveal_payout_account(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_reveal_payout_account(uuid) to authenticated;

notify pgrst, 'reload schema';

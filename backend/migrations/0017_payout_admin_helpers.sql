-- Soft-launch payout helpers: bank verify + list payouts + writer bank upsert
begin;

-- Writer adds/updates own bank document (unverified until admin confirms)
create or replace function public.writer_upsert_bank_document(p_storage_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  doc_id uuid;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;
  if p_storage_path is null or length(trim(p_storage_path)) < 3 or p_storage_path ~ '\.\.' then
    raise exception 'INVALID_PATH';
  end if;

  select id into doc_id
  from public.author_documents
  where author_id = a.id and kind = 'bank'
  order by created_at desc
  limit 1;

  if doc_id is null then
    insert into public.author_documents(author_id, kind, storage_path)
    values (a.id, 'bank', trim(p_storage_path))
    returning id into doc_id;
  else
    update public.author_documents
    set storage_path = trim(p_storage_path),
        verified_at = null
    where id = doc_id;
  end if;

  return doc_id;
end;
$$;

revoke all on function public.writer_upsert_bank_document(text) from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_bank_document(text) to authenticated;

create or replace function public.admin_verify_author_bank(p_document uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.author_documents;
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  if p_note is null or length(trim(p_note)) not between 5 and 1000 then raise exception 'NOTE_REQUIRED'; end if;
  select * into d from public.author_documents where id = p_document and kind = 'bank' for update;
  if not found then raise exception 'NOT_FOUND'; end if;

  update public.author_documents
  set verified_at = coalesce(verified_at, now())
  where id = p_document
  returning * into d;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(), 'ADMIN_VERIFY_BANK', 'author_documents', d.id::text,
    jsonb_build_object('author_id', d.author_id, 'note', trim(p_note))
  );

  return jsonb_build_object(
    'document_id', d.id,
    'author_id', d.author_id,
    'verified_at', d.verified_at
  );
end;
$$;

revoke all on function public.admin_verify_author_bank(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_verify_author_bank(uuid, text) to authenticated;

create or replace function public.admin_list_payouts(p_status text default null)
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  amount numeric,
  status text,
  bank_document_id uuid,
  bank_verified boolean,
  created_at timestamptz,
  paid_at timestamptz,
  admin_notes text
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
    r.status::text,
    r.bank_document_id,
    (d.verified_at is not null),
    r.created_at,
    r.paid_at,
    r.admin_notes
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

create or replace function public.my_writer_finance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  avail numeric;
  diamond_bal numeric;
  ach jsonb;
  bank uuid;
  bank_ok boolean := false;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid();
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  avail := public.writer_available(a.id);
  select coalesce(sum(amount), 0) into diamond_bal
  from public.coin_ledger
  where account = 'writer_payable' and author_id = a.id;
  begin
    ach := public.writer_achievement(a.id);
  exception when others then
    ach := '{}'::jsonb;
  end;
  select id, verified_at is not null into bank, bank_ok
  from public.author_documents
  where author_id = a.id and kind = 'bank'
  order by created_at desc
  limit 1;
  return jsonb_build_object(
    'author_id', a.id,
    'available', avail,
    'diamond_balance', diamond_bal,
    'achievement', ach,
    'bank_document_id', bank,
    'bank_verified', coalesce(bank_ok, false)
  );
end;
$$;

revoke all on function public.my_writer_finance() from public, anon, authenticated, service_role;
grant execute on function public.my_writer_finance() to authenticated;

-- Allow authors to insert their own bank docs via table policy if missing
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'author_documents' and policyname = 'documents_owner_insert'
  ) then
    execute $p$
      create policy documents_owner_insert on public.author_documents
        for insert to authenticated
        with check (
          exists (
            select 1 from public.authors a
            where a.id = author_id and a.user_id = auth.uid() and a.status = 'approved'
          )
        )
    $p$;
  end if;
end $$;

grant insert on public.author_documents to authenticated;
grant update on public.author_documents to authenticated;

drop policy if exists documents_owner_update on public.author_documents;
create policy documents_owner_update on public.author_documents
  for update to authenticated
  using (
    exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid()
    )
    or public.is_admin('finance')
  )
  with check (
    exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid()
    )
    or public.is_admin('finance')
  );

commit;

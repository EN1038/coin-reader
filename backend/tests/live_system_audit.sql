-- Run with a privileged database test connection. All fixture/data changes roll back.
-- Exercises current production function contracts without provider calls or real payments.
begin;
do $$
declare
 a public.authors;
 w public.works;
 reader_id uuid;
 admin_id uuid;
 ch uuid := gen_random_uuid();
 r jsonb;
 b numeric;
begin
 select * into a from public.authors where status='approved' order by created_at limit 1;
 select user_id into admin_id from public.app_admins where role='superadmin' limit 1;
 select p.id into reader_id from public.profiles p where p.status='active' and p.id<>a.user_id and p.id<>admin_id and not exists(select 1 from public.authors au where au.user_id=p.id) limit 1;
 if a.id is null or reader_id is null or admin_id is null then raise exception 'MISSING_TEST_ROLES'; end if;
 perform set_config('request.jwt.claim.sub',a.user_id::text,true);
 select * into w from public.writer_upsert_work(jsonb_build_object(
 'title','AUDIT ROLLBACK ONLY','original_title','AUDIT','slug','audit-'||gen_random_uuid()::text,
 'kind','manga','synopsis','transaction-only test','origin','original','rights_attested',true,
 'age_rating','all','language','th','series_status','ongoing','category_ids','[]'::jsonb));
 if w.status<>'pending_review' then raise exception 'WORK_CREATE_STATUS'; end if;
 select * into w from public.writer_upsert_work(jsonb_build_object(
 'id',w.id,'title','AUDIT EDIT','original_title','AUDIT','slug',w.slug,'kind','manga',
 'origin','original','rights_attested',true,'age_rating','all'));
 if w.title<>'AUDIT EDIT' then raise exception 'WORK_EDIT_FAILED'; end if;
 insert into public.chapters(id,work_id,number,title,pricing,coin_price,status,content_type)
 values(ch,w.id,1,'AUDIT CHAPTER','coin',10,'pending_review','manga');
 perform set_config('request.jwt.claim.sub',reader_id::text,true);
 begin
 perform public.admin_approve_work(w.id);
 raise exception 'NON_ADMIN_APPROVED';
 exception when others then if sqlerrm<>'FORBIDDEN' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',admin_id::text,true);
 r := public.admin_approve_work(w.id);
 if r->>'status'<>'published' then raise exception 'APPROVAL_FAILED'; end if;
 perform public.admin_adjust_wallet(reader_id,20,'Transaction-only audit funding, rollback');
 perform set_config('request.jwt.claim.sub',reader_id::text,true);
 if public.can_read_chapter(ch) then raise exception 'UNPURCHASED_CONTENT_LEAK'; end if;
 b := public.wallet_balance(reader_id);
 r := public.unlock_chapter(ch,10);
 if public.wallet_balance(reader_id)<>b-10 then raise exception 'UNLOCK_DEBIT_FAILED'; end if;
 if not public.can_read_chapter(ch) then raise exception 'UNLOCK_ACCESS_FAILED'; end if;
 r := public.unlock_chapter(ch,10);
 if public.wallet_balance(reader_id)<>b-10 then raise exception 'DOUBLE_DEBIT'; end if;
 perform set_config('request.jwt.claim.sub',a.user_id::text,true);
 select * into w from public.writer_set_work_publication(w.id,'draft');
 perform set_config('request.jwt.claim.sub',reader_id::text,true);
 if public.work_visible(w.id) then raise exception 'PAUSED_WORK_VISIBLE'; end if;
 perform set_config('request.jwt.claim.sub',a.user_id::text,true);
 select * into w from public.writer_set_work_publication(w.id,'pending_review');
 if w.status<>'pending_review' then raise exception 'REVIEW_RESUBMISSION_FAILED'; end if;
end $$;
rollback;

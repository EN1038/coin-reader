begin;

-- Allow achievement / collection notification kinds
alter table public.user_notifications drop constraint if exists user_notifications_kind_check;
alter table public.user_notifications add constraint user_notifications_kind_check
  check (kind in ('admin_chapter', 'system', 'payout', 'author', 'achievement', 'collection', 'creator_reward'));

-- Fix ambiguous author_id in achievement metric (variable vs column)
create or replace function public.collection_achievement_metric(
  p_user uuid,
  p_def public.achievement_defs
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v numeric := 0;
  v_author_id uuid;
  cutoff timestamptz;
begin
  cutoff := case
    when p_def.count_historical then null
    else coalesce(p_def.starts_counting_at, p_def.effective_from, p_def.created_at)
  end;

  if p_def.audience in ('creator', 'both') and p_def.rule_kind like 'creator_%' then
    select id into v_author_id from public.authors where user_id = p_user order by created_at limit 1;
  end if;

  case p_def.rule_kind
    when 'first_qualified_read' then
      select least(1, count(*))::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_chapters_count' then
      select count(*)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_works_count' then
      select count(distinct work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_completed_works' then
      v := public.collection_reader_completed_work_count(p_user);
    when 'qualified_manga_chapters' then
      select count(*)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.content_type = 'manga'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_novel_chapters' then
      select count(*)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.content_type = 'novel'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_category_chapters' then
      select count(distinct r.chapter_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and p_def.target_category_slug = any (r.category_slugs)
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_canvas_works' then
      select count(distinct work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.work_origin = 'original'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_translation_works' then
      select count(distinct work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.work_origin = 'translation'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'followed_works_count' then
      select count(*)::numeric into v from public.bookshelf b where b.user_id = p_user;
    when 'collection_items_owned' then
      select count(*)::numeric into v
      from public.collection_ownership o
      where o.user_id = p_user and o.ownership_status = 'active' and o.active_grant_count > 0;
    when 'membership_days' then
      select greatest(0, extract(epoch from (now() - p.created_at)) / 86400)::numeric into v
      from public.profiles p where p.id = p_user;
    when 'membership_founders' then
      select case
        when p.created_at <= coalesce((p_def.rule_params->>'cutoff_at')::timestamptz, p_def.effective_from, '2026-12-31'::timestamptz)
        then 1 else 0
      end into v
      from public.profiles p where p.id = p_user;
    when 'creator_first_published_work' then
      if v_author_id is null then v := 0;
      else
        select least(1, count(*))::numeric into v
        from public.works w where w.author_id = v_author_id and w.status = 'published';
      end if;
    when 'creator_published_works' then
      if v_author_id is null then v := 0;
      else
        select count(*)::numeric into v from public.works w where w.author_id = v_author_id and w.status = 'published';
      end if;
    when 'creator_published_chapters' then
      if v_author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.chapters c join public.works w on w.id = c.work_id
        where w.author_id = v_author_id and c.status = 'published';
      end if;
    when 'creator_completed_works' then
      if v_author_id is null then v := 0;
      else
        select count(*)::numeric into v from public.works w where w.author_id = v_author_id and w.completed is true and w.status = 'published';
      end if;
    when 'creator_published_category_works' then
      if v_author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.works w
        where w.author_id = v_author_id and w.status = 'published'
          and (
            lower(coalesce(w.category, '')) = lower(coalesce(p_def.target_category_slug, ''))
            or exists (
              select 1 from unnest(coalesce(w.category_ids, '{}'::uuid[])) cid
              join public.categories cat on cat.id = cid
              where cat.slug = p_def.target_category_slug
            )
          );
      end if;
    when 'creator_translation_works' then
      if v_author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.works w where w.author_id = v_author_id and w.status = 'published'
          and coalesce(w.origin, 'original') = 'translation';
      end if;
    when 'creator_canvas_works' then
      if v_author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.works w where w.author_id = v_author_id and w.status = 'published'
          and coalesce(w.origin, 'original') = 'original';
      end if;
    when 'creator_unique_readers' then
      if v_author_id is null then v := 0;
      else
        select count(distinct user_id)::numeric into v
        from public.reader_qualified_reads r
        where r.author_id = v_author_id and r.qualification_status = 'qualified';
      end if;
    when 'creator_followers_count' then
      if v_author_id is null then v := 0;
      else
        select count(*)::numeric into v from public.author_follows af where af.author_id = v_author_id;
      end if;
    when 'creator_supporters_count' then
      if v_author_id is null then v := 0;
      else
        select count(distinct x.user_id)::numeric into v from (
          select u.user_id from public.unlocks u
          join public.chapters c on c.id = u.chapter_id
          join public.works w on w.id = c.work_id
          where w.author_id = v_author_id and u.transaction_id is not null
          union
          select wp.user_id from public.work_purchases wp
          join public.works w on w.id = wp.work_id
          where w.author_id = v_author_id and wp.transaction_id is not null and wp.coins > 0
        ) x;
      end if;
    else
      v := 0;
  end case;

  return coalesce(v, 0);
end;
$$;

-- Reconcile pending notify jobs after kind fix
update public.collection_job_outbox
set status = 'pending', next_run_at = now(), last_error = null, updated_at = now()
where kind = 'notify_achievement' and status in ('pending', 'failed');

commit;

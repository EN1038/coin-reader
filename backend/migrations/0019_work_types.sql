-- Admin-managed work types for writer apply; relax authors.content_types constraint
begin;

create table if not exists public.work_types (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(trim(name)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  maps_to_kind text check (maps_to_kind is null or maps_to_kind in ('novel', 'manga')),
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists work_types_active_sort_idx
  on public.work_types (active, sort_order, name);

alter table public.work_types enable row level security;

drop policy if exists work_types_public_read on public.work_types;
create policy work_types_public_read on public.work_types
  for select to anon, authenticated
  using (active = true or public.is_admin());

drop policy if exists work_types_admin_write on public.work_types;
create policy work_types_admin_write on public.work_types
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.work_types to anon, authenticated;
grant insert, update, delete on public.work_types to authenticated;

insert into public.work_types (name, slug, maps_to_kind, sort_order, active) values
  ('นิยาย', 'novel', 'novel', 1, true),
  ('มังงะ / การ์ตูน', 'manga', 'manga', 2, true)
on conflict (slug) do nothing;

-- Ensure category taxonomy exists for writer apply genres
insert into public.categories (name, slug, icon_key, sort_order, active) values
  ('โรแมนติก', 'romance', 'heart', 1, true),
  ('แฟนตาซี', 'fantasy', 'sparkles', 2, true),
  ('สยองขวัญ', 'horror', 'ghost', 3, true),
  ('ดราม่า', 'drama', 'masks', 4, true),
  ('แอ็กชัน', 'action', 'zap', 5, true),
  ('ไซไฟ', 'sci-fi', 'rocket', 6, true),
  ('ลึกลับ', 'mystery', 'search', 7, true)
on conflict (slug) do nothing;

alter table public.authors drop constraint if exists authors_content_types_check;

-- Allow preferred genres / content type slugs of reasonable length
alter table public.authors
  drop constraint if exists authors_content_types_len_check;
alter table public.authors
  add constraint authors_content_types_len_check
  check (cardinality(content_types) between 0 and 20);

alter table public.authors
  drop constraint if exists authors_preferred_genres_len_check;
alter table public.authors
  add constraint authors_preferred_genres_len_check
  check (cardinality(preferred_genres) between 0 and 30);

commit;

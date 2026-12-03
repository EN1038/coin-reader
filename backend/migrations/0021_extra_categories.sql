-- Extra catalog categories (incl. more 18+)
begin;

insert into public.categories (name, slug, icon_key, sort_order, active, requires_adult) values
  ('Mature เร่าร้อน', 'mature', 'ghost', 91, true, true),
  ('Harem ฮาเร็ม', 'harem', 'heart', 92, true, true),
  ('Adventure ผจญภัย', 'adventure', 'zap', 16, true, false)
on conflict (slug) do update
  set
    name = excluded.name,
    icon_key = excluded.icon_key,
    sort_order = excluded.sort_order,
    active = true,
    requires_adult = excluded.requires_adult,
    updated_at = now();

commit;

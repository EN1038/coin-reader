import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnv(path.join(root, 'web/.env'));
loadEnv(path.join(root, 'backend/.env'));

const sql = `
create or replace function public.collection_list_work_rewards(p_work uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(
      to_jsonb(d) || jsonb_build_object(
        'preview_object_path', coalesce(d.preview_object_path, i.preview_object_path),
        'thumbnail_object_path', coalesce(d.thumbnail_object_path, i.thumbnail_object_path),
        'asset_object_path', coalesce(d.asset_object_path, i.asset_object_path),
        'item_name', coalesce(i.name, d.title),
        'rarity', coalesce(d.approved_rarity, i.rarity, d.proposed_rarity)
      )
      order by d.updated_at desc
    )
    from public.creator_reward_defs d
    left join public.collection_items i on i.id = d.collection_item_id
    where d.work_id = p_work
      and d.review_status='approved'
      and d.distribution_status in ('distributing','stopped','ended')
  ), '[]'::jsonb);
end;
$$;

create or replace function public.collection_list_creator_public_rewards(p_author uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(
      to_jsonb(d) || jsonb_build_object(
        'preview_object_path', coalesce(d.preview_object_path, i.preview_object_path),
        'thumbnail_object_path', coalesce(d.thumbnail_object_path, i.thumbnail_object_path),
        'asset_object_path', coalesce(d.asset_object_path, i.asset_object_path),
        'item_name', coalesce(i.name, d.title),
        'rarity', coalesce(d.approved_rarity, i.rarity, d.proposed_rarity)
      )
      order by d.updated_at desc
    )
    from public.creator_reward_defs d
    left join public.collection_items i on i.id = d.collection_item_id
    where d.author_id = p_author
      and d.review_status='approved'
      and d.distribution_status in ('distributing','stopped','ended')
  ), '[]'::jsonb);
end;
$$;
`;

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
await c.query(sql);
console.log('patched list reward rpcs');
await c.end();

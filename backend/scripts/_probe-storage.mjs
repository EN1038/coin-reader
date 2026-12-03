import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(`select name, metadata, created_at from storage.objects where bucket_id='collection-assets' order by created_at`);
console.log(JSON.stringify(r.rows, null, 2));
const items = await c.query(`
  select slug, item_type, preview_object_path, thumbnail_object_path, asset_object_path, asset_status, distribution_status
  from public.collection_items
  order by created_at desc
  limit 10
`);
console.log('items', JSON.stringify(items.rows, null, 2));
await c.end();

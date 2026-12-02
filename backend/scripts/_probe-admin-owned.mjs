import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query('reset role');
const admin = (await client.query(`select user_id from public.app_admins where role='superadmin' limit 1`)).rows[0];
console.log('admin', admin?.user_id);
const owned = await client.query(`
  select o.ownership_status, i.slug, i.name, o.active_grant_count
  from public.collection_ownership o
  join public.collection_items i on i.id=o.item_id
  where o.user_id=$1
  order by o.last_granted_at desc
`, [admin.user_id]);
console.log(owned.rows);
const eq = await client.query(`select * from public.collection_equipment where user_id=$1`, [admin.user_id]);
console.log('equipment', eq.rows[0] || null);
await client.end();

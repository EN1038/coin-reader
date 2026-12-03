import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(`select unnest(enum_range(NULL::public.pricing_kind))::text v`);
console.log(r.rows.map((x) => x.v));
await c.end();

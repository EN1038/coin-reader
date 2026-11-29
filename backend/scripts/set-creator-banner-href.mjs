/** Point creator hero banner at /writer/register (guest redirect handled in UI). */
import pg from "pg";

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL missing");
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});

await client.connect();
try {
  const r = await client.query(
    `update public.hero_banners
     set href = '/writer/register',
         title = 'สมัครเป็น Creator',
         alt = 'สมัครเป็น Creator — สร้างผลงานการ์ตูน มังงะ และนิยาย เผยแพร่สู่ผู้อ่านทั่วประเทศ'
     where image_url like '%hero-creator%'
        or href in ('/auth/signup', '/writer/register')
     returning id, title, href, image_url, active`,
  );
  console.log("ok", r.rows);
} catch (err) {
  console.error("FAIL", err.message);
  await client.end();
  process.exit(1);
}
await client.end();

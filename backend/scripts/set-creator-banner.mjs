/**
 * Upsert homepage hero banner: creator promo → /auth/signup
 */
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
  await client.query("update public.hero_banners set active = false where active = true");
  const r = await client.query(
    `insert into public.hero_banners (title, alt, image_url, href, sort_order, active)
     values ($1, $2, $3, $4, 1, true)
     returning id, title, href, image_url, active`,
    [
      "สมัครเป็น Creator",
      "สมัครเป็น Creator — สร้างผลงานการ์ตูน มังงะ และนิยาย เผยแพร่สู่ผู้อ่านทั่วประเทศ",
      "/brand/hero-creator.webp",
      "/auth/signup",
    ],
  );
  console.log("ok", r.rows[0]);
} catch (err) {
  console.error("FAIL", err.message);
  await client.end();
  process.exit(1);
}
await client.end();

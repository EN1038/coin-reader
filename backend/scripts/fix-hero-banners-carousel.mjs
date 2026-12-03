/**
 * Keep original reading hero + creator signup as 2 carousel slides.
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
  const existing = await client.query(
    "select id, title, image_url, href, sort_order, active from public.hero_banners order by created_at",
  );
  console.log("before", existing.rows);

  // Ensure first reading banner exists and is active (sort 1)
  const reading = existing.rows.find(
    (r) =>
      String(r.image_url || "").includes("hero-banner") ||
      String(r.href || "") === "/discover" ||
      String(r.title || "").includes("Stock Comic") ||
      String(r.title || "").includes("อ่าน"),
  );
  const creator = existing.rows.find(
    (r) =>
      String(r.image_url || "").includes("hero-creator") ||
      String(r.href || "") === "/auth/signup",
  );

  if (reading) {
    await client.query(
      `update public.hero_banners
       set active = true, sort_order = 1,
           title = coalesce(nullif(title, ''), 'Stock Comic'),
           alt = coalesce(nullif(alt, ''), 'อ่านคอมิกออนไลน์ อัปเดตตอนใหม่ทุกวัน'),
           image_url = case when image_url like '%hero-creator%' then '/brand/hero-banner.webp' else image_url end,
           href = case when href = '/auth/signup' then '/discover' else href end
       where id = $1`,
      [reading.id],
    );
  } else {
    await client.query(
      `insert into public.hero_banners (title, alt, image_url, href, sort_order, active)
       values ($1, $2, $3, $4, 1, true)`,
      [
        "Stock Comic",
        "อ่านคอมิกออนไลน์ อัปเดตตอนใหม่ทุกวัน",
        "/brand/hero-banner.webp",
        "/discover",
      ],
    );
  }

  if (creator && (!reading || creator.id !== reading.id)) {
    await client.query(
      `update public.hero_banners
       set active = true, sort_order = 2,
           title = 'สมัครเป็น Creator',
           alt = 'สมัครเป็น Creator — สร้างผลงานการ์ตูน มังงะ และนิยาย เผยแพร่สู่ผู้อ่านทั่วประเทศ',
           image_url = '/brand/hero-creator.webp',
           href = '/auth/signup'
       where id = $1`,
      [creator.id],
    );
  } else if (!creator) {
    await client.query(
      `insert into public.hero_banners (title, alt, image_url, href, sort_order, active)
       values ($1, $2, $3, $4, 2, true)`,
      [
        "สมัครเป็น Creator",
        "สมัครเป็น Creator — สร้างผลงานการ์ตูน มังงะ และนิยาย เผยแพร่สู่ผู้อ่านทั่วประเทศ",
        "/brand/hero-creator.webp",
        "/auth/signup",
      ],
    );
  }

  // Deactivate anything else that isn't these two slides
  await client.query(
    `update public.hero_banners set active = false
     where active = true
       and image_url not in ('/brand/hero-banner.webp', '/brand/hero-creator.webp')
       and href not in ('/discover', '/auth/signup')`,
  );

  // Prefer keep only the two brand slides active; reactivate by image path
  await client.query(
    `update public.hero_banners set active = true, sort_order = 1
     where image_url = '/brand/hero-banner.webp' or (href = '/discover' and image_url not like '%hero-creator%')`,
  );
  await client.query(
    `update public.hero_banners set active = true, sort_order = 2
     where image_url = '/brand/hero-creator.webp' or href = '/auth/signup'`,
  );

  const after = await client.query(
    `select id, title, image_url, href, sort_order, active
     from public.hero_banners
     where active = true
     order by sort_order, created_at`,
  );
  console.log("after", after.rows);
} catch (err) {
  console.error("FAIL", err.message);
  await client.end();
  process.exit(1);
}
await client.end();

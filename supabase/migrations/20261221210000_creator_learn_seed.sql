-- Sample learning articles for the Creator learn page. Safe to re-run.

insert into public.creator_learn_posts (
  id, title, excerpt, category, cover_url, body_html, is_published, published_at
)
values
  (
    '6f1c2a10-4b8e-4d21-9c3a-1a7e5b90c001',
    'เริ่มลงผลงานบน Stock Comic',
    'ขั้นตอนแรกสำหรับ Creator ที่เพิ่งได้รับอนุมัติ ตั้งแต่สร้างเรื่องจนเผยแพร่ตอนแรก',
    'start',
    'https://stockcomic.com/brand/hero-creator.webp',
    '<h2>เริ่มจากสร้างเรื่อง</h2><p>เข้าเมนูเนื้อหา แล้วสร้างเรื่องใหม่ กรอกชื่อเรื่อง ประเภท และคำโปรยให้ครบ ก่อนอัปโหลดตอนแรก</p><ul><li>ตั้งชื่อเรื่องและคำโปรยให้นักอ่านรู้ทันทีว่าเรื่องเกี่ยวกับอะไร</li><li>เลือกประเภทให้ตรงกับเนื้อหา</li><li>อัปโหลดตอนแรกแล้วส่งตรวจ ทีมงานจะเปิดให้นักอ่านเห็นหลังผ่านการตรวจ</li></ul><h2>ภาพปกและตัวอย่างหน้า</h2><img class="learn-img learn-img-left" src="/brand/cover-default.webp" alt="ภาพปกตัวอย่าง"><p>ภาพปกที่ชัดช่วยให้นักอ่านหยุดดูเรื่องของคุณ ใช้ภาพแนวตั้ง และอย่าใส่ตัวหนังสือเล็กจนอ่านไม่ออกเมื่อย่อ</p><p>เมื่อพร้อมแล้ว อัปโหลดตอนแรกและส่งตรวจจากหน้าเนื้อหา</p><figure class="learn-img learn-img-pair"><img class="learn-img" src="/brand/mascot.webp" alt="มาสคอต"><img class="learn-img" src="/brand/cover-default.webp" alt="ตัวอย่างปก"></figure>',
    true,
    '2026-12-21T12:00:00Z'
  ),
  (
    '6f1c2a10-4b8e-4d21-9c3a-1a7e5b90c002',
    'รายได้ ส่วนแบ่ง และการถอนเงิน',
    'อ่านว่าส่วนแบ่งถูกคิดอย่างไร และถอน Diamond ออกเป็นเงินได้อย่างไร',
    'money',
    'https://stockcomic.com/brand/hero-banner.webp',
    '<h2>ส่วนแบ่งรายได้</h2><p>ยอดขายตอนจะถูกแบ่งตามระดับ Creator ของคุณ ดูอัตราปัจจุบันได้ที่เมนูอัตราส่วนแบ่ง ตัวเลขบนแดชบอร์ดเป็นยอดที่ระบบคำนวณให้แล้ว</p><h2>การถอน</h2><img class="learn-img learn-img-right" src="/brand/currency-diamond.png" alt="Diamond"><p>เมื่อยอด Diamond พร้อมถอน ให้ไปที่เมนูถอนเงิน ตั้งค่าข้อมูลรับเงิน และรอแอดมินอนุมัติการยืนยันตัวตนก่อนส่งคำขอ</p><p>กรอกชื่อบัญชีและเลขบัญชีให้ตรงกับข้อมูลที่ยืนยันไว้ เพื่อไม่ให้รายการถูกตีกลับ</p>',
    true,
    '2026-12-21T11:00:00Z'
  )
on conflict (id) do nothing;

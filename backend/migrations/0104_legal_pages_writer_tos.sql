-- Extend legal_pages CMS with Creator terms (id = writer).

begin;

alter table public.legal_pages drop constraint if exists legal_pages_id_check;
alter table public.legal_pages
  add constraint legal_pages_id_check
  check (id in ('tos', 'privacy', 'coins', 'writer'));

insert into public.legal_pages (id, title, version, effective_label, body_html)
values (
  'writer',
  'ข้อกำหนด Creator',
  'writer-tos-v3',
  '',
  $html$
<h2>1. ห้ามกระทำพฤติกรรมใดๆ ที่ส่งผลเสียต่อแพลตฟอร์มและ Creator ท่านอื่น ได้แก่</h2>
<h3>1. การดันผลงานขึ้นฟีดแบบผิดกฎและจงใจ</h3>
<p>เช่น การลบตอน เพื่อแก้ไขเล็กน้อยเพื่อให้ผลงานขึ้นฟีดโดยไม่ใช่ตอนล่าสุด (ทางเรามีระบบแก้ไขภาพในแต่ละตอนอยู่แล้วจึงไม่จำเป็นต้องลบเพื่อแก้ไข)</p>
<h3>2. การลงเนื้อหาที่ไม่ได้เกี่ยวข้องกับคอมิก</h3>
<p>เช่น สร้างเนื้อหาตอน ที่ไม่ได้เกี่ยวข้องกับเนื้อเรื่องหลักหรือใดๆ ก็ตามแต่ (จะต้องลงแต่เนื้อหาคอมิกเพียงอย่างเดียว โดยอ้างอิงตามต้นฉบับ Official เท่านั้น และหากเป็นการแนะนำต่างๆ ไม่ว่าจะเป็นผลงานของตนหรือผลงานอื่นๆ ในช่อง ให้แปะเอาไว้ส่วนท้ายเสมอ)</p>
<h3>3. การคัดลอกผลงาน Creator ท่านอื่นมาลงโดยมิชอบ</h3>
<p>เช่น นาย A ไปขโมยผลงานจาก นาย B มาจากที่อื่นเพื่อมาลงเป็นของตัวเอง (โทษสูงสุดระงับบัญชีถาวรทั้งหมด!)</p>
<h3>4. การนำผลงาน Lc ที่ถูกแจ้งให้นำออกและได้ถูกลบออกแล้วกลับมาลงซ้ำ</h3>
<p>เช่น เมื่อมีการแทรกแซงจากทางเว็บไซต์ในการลบเรื่องต่างๆ ภายในเนื้อหาของท่านหรือถูกล็อก ถือว่าเรื่องดังกล่าวนั้นไม่อนุญาตให้ทำการลงผลงานเรื่องนั้นๆ และหากยังนำกลับมาลงซ้ำโดยไม่เหมาะสมจะถูกดำเนินการตามกฎทันที (โทษสูงสุดระงับบัญชีถาวร)</p>
<h3>5. การดันยอดวิว บุ๊คมาร์ค และยอดไลก์เพื่อผลประโยชน์แก่ตนเอง</h3>
<p>เช่น การเพิ่มยอดด้วยวิธีไม่เป็นธรรมจนผิดปกติ ถือเป็นการสร้างความเสียหายต่อแพลตฟอร์มและจะถูกดำเนินการตามนโยบายทันที หากพบเนื้อหาใดเข้าข่ายต้องสงสัย ทางแอดมินจะเข้าสู่กระบวนการตรวจสอบโดยทันทีโดยไม่แจ้งให้ทราบล่วงหน้า และอาจใช้เวลาตรวจสอบ 3–7 วัน หรือมีโทษสูงสุดไม่เกิน 60 วัน</p>
<h3>6. การลบเนื้อหา ที่ส่งผลเสียต่อนักอ่านและแพลตฟอร์ม</h3>
<p>เช่น ลูกค้านักอ่านได้ทำการซื้อตอนไปแล้ว และ Creator ทำการลบตอนไม่ว่าจะตั้งใจหรือไม่ก็ตาม ทำให้นักอ่านต้องซื้อใหม่ และหากมีนักอ่านเข้ามาร้องเรียนกับทางแพลตฟอร์ม เราจะส่งให้นักอ่านติดต่อไปทาง Creator โดยตรง โดย Creator จะต้องเป็นฝ่ายรับผิดชอบในกรณีนี้ (ยกเว้นกรณีที่เรื่องดังกล่าวติดลิขสิทธิ์ มีเหตุจำเป็นต้องลบเนื้อหาทั้งหมด)</p>
<h3>7. ข้อมูลโปรไฟล์ Creator และ การถอนเงิน</h3>
<p>หน้าโปรไฟล์ Creator ลิงก์โซเชียลหลัก "เพจเฟซบุ๊ก" จะต้องติดต่อได้เสมอ และในหน้า "เพจเฟซบุ๊ก" จะต้องมีการแปะลิงก์ของ "โปรไฟล์ Creator" เอาไว้อยู่เสมอ เพื่อใช้เป็นการยืนยันตัวตน Creator จากแพลตฟอร์มของเรา และใช้ในการยืนยันตัวตนในการถอนเงินอีกด้วย โดยนามปากกาที่ใช้เป็น Creator ใน Stock Comic จะต้องสอดคล้องกับชื่อเพจเฟซบุ๊ก (เพื่อป้องกันการแอบอ้าง) · รูปโปรไฟล์ในหน้า Creator (ห้ามใช้รูปโปรไฟล์หรือปกที่สร้างความขัดแย้งต่อผู้อื่น รวมทั้งห้ามใช้รูปที่เกี่ยวข้องกับ การเมือง ชาติ ศาสนา พระมหากษัตริย์ โดยเด็ดขาด!)</p>
<h3>8. การจัดการบัญชีเมื่อมีการร้องเรียนจากลูกค้า</h3>
<p>ในกรณีที่ลูกค้าไม่สามารถติดต่อ Creator ได้เป็นระยะเวลาเกิน 12–24 ชั่วโมง และมีการร้องเรียนมายังฝ่ายบริการ Stock Comic ทางระบบจะดำเนินการจำกัดการใช้งานบัญชีของท่านเป็นการชั่วคราว เพื่อขอความร่วมมือให้ท่านติดต่อกลับมายังฝ่ายบริการ Stock Comic เพื่อดำเนินการตรวจสอบและแก้ไขปัญหาต่อไป</p>
<h3>9. พฤติกรรมที่อาจส่งผลกระทบต่อแพลตฟอร์ม</h3>
<p>ผู้ใช้งานต้องไม่กระทำการใดๆ ที่อาจก่อให้เกิดความเสียหาย ไม่ว่าจะโดยตรงหรือโดยอ้อม ต่อแพลตฟอร์ม Stock Comic ระบบการให้บริการ ภาพลักษณ์ ความน่าเชื่อถือ หรือประสบการณ์การใช้งานของผู้ใช้งานรายอื่น การกระทำที่เข้าข่ายดังกล่าวไม่จำกัดเพียงรายการด้านล่าง</p>
<h3>9.1 การชักชวน โฆษณา หรือโปรโมทแพลตฟอร์มภายนอก</h3>
<p>ในกรณีที่ผู้ใช้งานนำผลงานไปเผยแพร่บนหลายแพลตฟอร์ม อนุญาตให้โปรโมทผลงานของตนเองได้ เฉพาะในส่วนท้ายของเนื้อหาตอนเท่านั้น และจำกัดไม่เกิน 1 จุดต่อ 1 ตอน การดำเนินการนอกเหนือจากที่กำหนดจะถือเป็นการฝ่าฝืนข้อกำหนด</p>
<h3>9.2 การส่งสแปม การหลอกลวง หรือการให้ข้อมูลอันเป็นเท็จ</h3>
<p>ห้ามส่งสแปม หลอกลวง หรือให้ข้อมูลอันเป็นเท็จ</p>
<h3>9.3 ผลงาน Creator 1 ผลงาน ไม่สามารถลงหลาย Account ได้</h3>
<p>หากพบเจอมีโทษสูงสุด (ระงับบัญชีถาวร)</p>
<h3>9.4 การลงเฉพาะตอนล่าสุดโดยไม่มีตอนก่อนหน้า</h3>
<p>หากไม่ได้ลงผลงานดังกล่าวตั้งแต่ต้น แต่ลงผลงานเฉพาะตอนล่าสุด ถือว่าเป็นการแปลปาด ซึ่งสามารถทำได้ แต่ท่านจะโดนปิดกั้นไม่ให้ขึ้นหน้าฟีดจนกว่าจะลงเนื้อหาทั้งหมดครบ</p>
<h3>9.5 การกระทำที่รบกวนระบบ ก่อความขัดแย้ง หรือผิดกฎหมาย</h3>
<p>การกระทำใดๆ ที่รบกวนการทำงานของระบบ และรวมถึงการกระทำที่ก่อให้เกิดการขัดแย้งต่อผู้ใช้ในแพลตฟอร์ม หรือฝ่าฝืนกฎหมายที่เกี่ยวข้อง เป็นต้น</p>
<p>หากตรวจพบการกระทำดังกล่าว หรือมีการร้องเรียนมายัง Stock Comic ทางแพลตฟอร์มขอสงวนสิทธิ์ในการดำเนินการตามความเหมาะสมโดยใช้ดุลยพินิจของแพลตฟอร์ม ซึ่งอาจรวมถึงการลบเนื้อหา การจำกัดการใช้งานบัญชีเป็นการชั่วคราว หรือการระงับบัญชีถาวร และรวมถึงการตัดสินโทษอื่นๆ ของทางแพลตฟอร์ม โดยไม่จำเป็นต้องแจ้งให้ทราบล่วงหน้า</p>
<p>ขอสงวนสิทธิ์ในการเปลี่ยนแปลง แก้ไข หรือเพิ่มเติมข้อกำหนดและเงื่อนไขนี้ได้ทุกเมื่อ โดยไม่จำเป็นต้องแจ้งให้ทราบล่วงหน้า และให้ถือว่าการแก้ไขดังกล่าวมีผลทันทีที่ประกาศ กฎที่แจ้งไปจะถูกนำมาใช้โดยทันที</p>
<p>โปรดปฏิบัติตามกฎอย่างเคร่งครัด หากมีข้อสงสัยใดๆ เกี่ยวกับกฎ สามารถสอบถามเพิ่มเติมได้ที่ช่องทาง Fanpage Facebook Stock Comic</p>
$html$
)
on conflict (id) do update
set title = excluded.title,
    version = excluded.version,
    body_html = excluded.body_html,
    updated_at = now();

create or replace function public.get_legal_page(p_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.legal_pages%rowtype;
begin
  if p_id is null or p_id not in ('tos', 'privacy', 'coins', 'writer') then
    raise exception 'INVALID_LEGAL_PAGE';
  end if;
  select * into row from public.legal_pages where id = p_id;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'id', row.id,
    'title', row.title,
    'version', row.version,
    'effective_label', row.effective_label,
    'body_html', row.body_html,
    'updated_at', row.updated_at
  );
end;
$$;

create or replace function public.admin_list_legal_pages()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  rows jsonb;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(row_to_json(r)::jsonb order by
    case r.id
      when 'tos' then 1
      when 'privacy' then 2
      when 'coins' then 3
      when 'writer' then 4
      else 9
    end
  ), '[]'::jsonb)
  into rows
  from (
    select id, title, version, effective_label, body_html, updated_at
    from public.legal_pages
  ) r;
  return rows;
end;
$$;

create or replace function public.admin_upsert_legal_page(
  p_id text,
  p_title text,
  p_version text,
  p_effective_label text,
  p_body_html text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.legal_pages%rowtype;
  body text;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  if p_id is null or p_id not in ('tos', 'privacy', 'coins', 'writer') then
    raise exception 'INVALID_LEGAL_PAGE';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'TITLE_REQUIRED'; end if;
  body := coalesce(p_body_html, '');
  if length(body) > 500000 then raise exception 'BODY_TOO_LARGE'; end if;

  insert into public.legal_pages as lp (id, title, version, effective_label, body_html, updated_at, updated_by)
  values (
    p_id,
    trim(p_title),
    coalesce(trim(p_version), ''),
    coalesce(trim(p_effective_label), ''),
    body,
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set title = excluded.title,
      version = excluded.version,
      effective_label = excluded.effective_label,
      body_html = excluded.body_html,
      updated_at = now(),
      updated_by = auth.uid()
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPSERT_LEGAL_PAGE',
    'legal_pages',
    p_id,
    jsonb_build_object(
      'title', row.title,
      'version', row.version,
      'effective_label', row.effective_label,
      'body_len', length(row.body_html)
    )
  );

  return jsonb_build_object(
    'id', row.id,
    'title', row.title,
    'version', row.version,
    'effective_label', row.effective_label,
    'body_html', row.body_html,
    'updated_at', row.updated_at
  );
end;
$$;

revoke all on function public.get_legal_page(text) from public, anon, authenticated, service_role;
grant execute on function public.get_legal_page(text) to anon, authenticated;

revoke all on function public.admin_list_legal_pages() from public, anon, authenticated, service_role;
grant execute on function public.admin_list_legal_pages() to authenticated;

revoke all on function public.admin_upsert_legal_page(text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_legal_page(text, text, text, text, text) to authenticated;

notify pgrst, 'reload schema';

commit;

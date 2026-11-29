-- Rebrand user-facing labels: มังงะ → คอมิก (Stock Comic)
begin;

update public.work_types
set name = replace(name, 'มังงะ', 'คอมิก')
where name like '%มังงะ%';

update public.categories
set name = replace(name, 'มังงะ', 'คอมิก')
where name like '%มังงะ%';

commit;

-- Allow deal_code as writer_tier_history.reason (used by admin_review_author on approve)
alter table public.writer_tier_history
  drop constraint if exists writer_tier_history_reason_check;

alter table public.writer_tier_history
  add constraint writer_tier_history_reason_check
  check (reason in ('promote', 'demote', 'admin_override', 'migrate', 'deal_code'));

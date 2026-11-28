-- Phase 5: delivery retry tracking and database extensions for scheduled Edge Functions.
alter table public.notification_logs
  add column if not exists attempt_count integer not null default 0 check (attempt_count >= 0),
  add column if not exists next_attempt_at timestamptz not null default now(),
  add column if not exists dedupe_key text;

create index if not exists notification_logs_retry_idx
  on public.notification_logs(next_attempt_at)
  where status in ('queued','failed');

create unique index if not exists notification_logs_event_deduplicate
  on public.notification_logs(notification_id,dedupe_key,channel)
  where notification_id is not null and dedupe_key is not null;

insert into public.notifications (name,days_offset,event)
select seed.name, seed.days_offset, seed.event
from (values
  ('Agreement expiry - 30 days',30,'agreement_expiry'),
  ('Agreement expiry - 14 days',14,'agreement_expiry'),
  ('Agreement expiry - 7 days',7,'agreement_expiry')
) as seed(name,days_offset,event)
where not exists (
  select 1 from public.notifications existing
  where existing.name = seed.name and existing.event = seed.event
);

-- Overdue offsets are positive day counts (days after the due date).
update public.notifications
set days_offset = abs(days_offset)
where event = 'overdue' and days_offset < 0;

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

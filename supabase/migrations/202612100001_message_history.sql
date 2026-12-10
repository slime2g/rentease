-- Extend delivery logs into a unified history for reminders and landlord-written emails.
alter table public.notification_logs
  add column if not exists source text not null default 'automatic',
  add column if not exists subject text,
  add column if not exists message text;

update public.notification_logs
set source = 'manual_reminder'
where notification_id is null and source = 'automatic';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'notification_logs_source_check'
      and conrelid = 'public.notification_logs'::regclass
  ) then
    alter table public.notification_logs
      add constraint notification_logs_source_check
      check (source in ('automatic', 'manual_reminder', 'manual_message'));
  end if;
end $$;

create index if not exists notification_logs_history_idx
  on public.notification_logs(created_at desc);

grant select on public.notification_logs to authenticated;

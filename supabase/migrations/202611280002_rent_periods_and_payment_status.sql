-- Phase 4: create yearly periods and keep their payment status synchronized.
alter table public.tenancies add column if not exists payment_due_date date;

create or replace function public.create_initial_rent_period()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.rent_periods (tenancy_id, period_start, period_end, due_date, amount_due)
  values (new.id, new.start_date, new.end_date, coalesce(new.payment_due_date, new.start_date), new.annual_rent)
  on conflict (tenancy_id, period_start) do nothing;
  return new;
end;
$$;
revoke all on function public.create_initial_rent_period() from public, anon, authenticated;
drop trigger if exists create_initial_rent_period on public.tenancies;
create trigger create_initial_rent_period after insert on public.tenancies
for each row execute function public.create_initial_rent_period();

-- Backfill tenancies registered before this migration without touching prior periods.
insert into public.rent_periods (tenancy_id, period_start, period_end, due_date, amount_due)
select t.id, t.start_date, t.end_date, coalesce(t.payment_due_date, t.start_date), t.annual_rent
from public.tenancies t
where not exists (select 1 from public.rent_periods rp where rp.tenancy_id = t.id and rp.period_start = t.start_date)
on conflict (tenancy_id, period_start) do nothing;

create or replace function public.recalculate_rent_period_status(target_period_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare due_amount numeric(12,2); paid_amount numeric(12,2); current_status text;
begin
  select amount_due, status into due_amount, current_status
  from public.rent_periods where id = target_period_id;
  if not found or current_status = 'waived' then return; end if;
  select coalesce(sum(amount),0) into paid_amount
  from public.payments where rent_period_id = target_period_id;
  update public.rent_periods
  set status = case when paid_amount >= due_amount then 'paid' when paid_amount > 0 then 'partially_paid' else 'unpaid' end
  where id = target_period_id;
end;
$$;

create or replace function public.refresh_rent_period_payment_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform public.recalculate_rent_period_status(old.rent_period_id);
    return old;
  end if;
  if tg_op = 'UPDATE' and old.rent_period_id is distinct from new.rent_period_id then
    perform public.recalculate_rent_period_status(old.rent_period_id);
  end if;
  perform public.recalculate_rent_period_status(new.rent_period_id);
  return new;
end;
$$;
revoke all on function public.recalculate_rent_period_status(uuid) from public, anon, authenticated;
revoke all on function public.refresh_rent_period_payment_status() from public, anon, authenticated;
drop trigger if exists refresh_rent_period_payment_status on public.payments;
create trigger refresh_rent_period_payment_status after insert or update or delete on public.payments
for each row execute function public.refresh_rent_period_payment_status();

create or replace function public.refresh_rent_period_after_amount_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.recalculate_rent_period_status(new.id);
  return new;
end;
$$;
revoke all on function public.refresh_rent_period_after_amount_change() from public, anon, authenticated;
drop trigger if exists refresh_rent_period_after_amount_change on public.rent_periods;
create trigger refresh_rent_period_after_amount_change after update of amount_due on public.rent_periods
for each row execute function public.refresh_rent_period_after_amount_change();

-- Reconcile statuses for payments already present in the database.
select public.recalculate_rent_period_status(id) from public.rent_periods;

-- Rate limits for tenant maintenance submissions and landlord portal invitations.
create table if not exists public.rate_limit_buckets (
  key text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  updated_at timestamptz not null default now()
);
alter table public.rate_limit_buckets enable row level security;
revoke all on table public.rate_limit_buckets from public, anon, authenticated;
grant select, insert, update, delete on table public.rate_limit_buckets to service_role;

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, retry_after_seconds integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_window_started timestamptz;
  v_request_count integer;
begin
  if p_key is null or length(p_key) = 0 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit configuration.' using errcode = '22023';
  end if;

  insert into public.rate_limit_buckets as buckets (key, window_started_at, request_count, updated_at)
  values (p_key, pg_catalog.now(), 1, pg_catalog.now())
  on conflict (key) do update
  set window_started_at = case
        when buckets.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= pg_catalog.now()
        then pg_catalog.now() else buckets.window_started_at end,
      request_count = case
        when buckets.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= pg_catalog.now()
        then 1 else buckets.request_count + 1 end,
      updated_at = pg_catalog.now()
  returning buckets.window_started_at, buckets.request_count
  into v_window_started, v_request_count;

  return query select
    v_request_count <= p_limit,
    greatest(0, pg_catalog.ceil(pg_catalog.date_part('epoch', (
      v_window_started + pg_catalog.make_interval(secs => p_window_seconds) - pg_catalog.now()
    )))::integer);
end;
$$;
revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- Tenant requests must use this transaction-safe RPC so concurrent submissions
-- cannot bypass the per-tenant sliding-window limit.
drop policy if exists "tenant submits own maintenance requests" on public.maintenance;
create index if not exists maintenance_tenant_created_idx
  on public.maintenance(tenant_id, created_at desc)
  where tenant_id is not null;

create or replace function public.submit_tenant_maintenance_request(
  p_tenancy_id uuid,
  p_issue_description text
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant_id uuid := public.current_tenant_id();
  v_room_id uuid;
  v_property_id uuid;
  v_description text := pg_catalog.btrim(coalesce(p_issue_description, ''));
  v_count integer;
  v_wait_minutes integer;
  v_request_id uuid;
begin
  if auth.uid() is null or v_tenant_id is null then
    raise exception 'Tenant portal access is required.' using errcode = '42501';
  end if;
  if pg_catalog.char_length(v_description) < 8 or pg_catalog.char_length(v_description) > 2000 then
    raise exception 'Describe the maintenance issue using 8 to 2000 characters.' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_tenant_id::text, 0));

  select pg_catalog.count(*) into v_count
  from public.maintenance m
  where m.tenant_id = v_tenant_id
    and m.created_at > pg_catalog.now() - interval '1 hour';

  if v_count >= 5 then
    select greatest(1, pg_catalog.ceil(pg_catalog.date_part('epoch', (
      (oldest.created_at + interval '1 hour') - pg_catalog.now()
    )) / 60)::integer)
    into v_wait_minutes
    from (
      select m.created_at from public.maintenance m
      where m.tenant_id = v_tenant_id
        and m.created_at > pg_catalog.now() - interval '1 hour'
      order by m.created_at asc
      limit 1
    ) oldest;
    raise exception 'You have reached the limit of 5 maintenance requests per hour. Try again in about % minute(s).', coalesce(v_wait_minutes, 1)
      using errcode = 'P0001';
  end if;

  select r.id, r.property_id into v_room_id, v_property_id
  from public.tenancies t
  join public.rooms r on r.id = t.room_id
  where t.id = p_tenancy_id and t.tenant_id = v_tenant_id and t.status = 'active';
  if v_room_id is null then
    raise exception 'Choose one of your active tenancies to submit a maintenance request.' using errcode = '22023';
  end if;

  insert into public.maintenance (
    tenant_id, property_id, room_id, issue_description, date_reported, repair_cost, status
  ) values (
    v_tenant_id, v_property_id, v_room_id, v_description,
    (pg_catalog.now() at time zone 'Africa/Accra')::date, 0, 'reported'
  ) returning id into v_request_id;

  return v_request_id;
end;
$$;
revoke all on function public.submit_tenant_maintenance_request(uuid, text) from public, anon;
grant execute on function public.submit_tenant_maintenance_request(uuid, text) to authenticated;

-- Tenant portal: link one Auth user to one tenant and expose only that tenant's data.
alter table public.profiles
  add column if not exists tenant_id uuid references public.tenants(id) on delete set null;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('admin', 'tenant'));

create unique index if not exists profiles_one_portal_user_per_tenant
  on public.profiles(tenant_id)
  where role = 'tenant' and tenant_id is not null;

create or replace function public.current_tenant_id()
returns uuid
language sql stable security definer set search_path = '' as $$
  select p.tenant_id
  from public.profiles p
  where p.id = (select auth.uid()) and p.role = 'tenant'
  limit 1;
$$;
revoke all on function public.current_tenant_id() from public;
grant execute on function public.current_tenant_id() to authenticated;

-- Users can read only their own profile; existing admin updates remain admin-only.
drop policy if exists "admin reads own profile" on public.profiles;
create policy "users read own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "tenant reads own tenant" on public.tenants for select to authenticated
  using (id = (select public.current_tenant_id()));

create policy "tenant reads own tenancies" on public.tenancies for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));

create policy "tenant reads own rooms" on public.rooms for select to authenticated
  using (exists (
    select 1 from public.tenancies t
    where t.room_id = rooms.id and t.tenant_id = (select public.current_tenant_id())
  ));

create policy "tenant reads own properties" on public.properties for select to authenticated
  using (exists (
    select 1 from public.rooms r
    join public.tenancies t on t.room_id = r.id
    where r.property_id = properties.id and t.tenant_id = (select public.current_tenant_id())
  ));

create policy "tenant reads own rent periods" on public.rent_periods for select to authenticated
  using (exists (
    select 1 from public.tenancies t
    where t.id = rent_periods.tenancy_id and t.tenant_id = (select public.current_tenant_id())
  ));

create policy "tenant reads own payments" on public.payments for select to authenticated
  using (exists (
    select 1 from public.rent_periods rp
    join public.tenancies t on t.id = rp.tenancy_id
    where rp.id = payments.rent_period_id and t.tenant_id = (select public.current_tenant_id())
  ));

-- Tenant-submitted repair requests reuse the existing admin maintenance workflow.
alter table public.maintenance
  add column if not exists tenant_id uuid references public.tenants(id) on delete set null;
create index if not exists maintenance_tenant_idx on public.maintenance(tenant_id, date_reported desc)
  where tenant_id is not null;

create policy "tenant reads own maintenance requests" on public.maintenance for select to authenticated
  using (tenant_id = (select public.current_tenant_id()));

create policy "tenant submits own maintenance requests" on public.maintenance for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and status = 'reported'
    and repair_cost = 0
    and assigned_technician is null
    and completion_date is null
    and exists (
      select 1 from public.tenancies t
      where t.tenant_id = (select public.current_tenant_id())
        and t.status = 'active'
        and t.room_id = maintenance.room_id
        and t.room_id is not null
    )
    and exists (
      select 1 from public.rooms r
      join public.tenancies t on t.room_id = r.id
      where r.id = maintenance.room_id
        and r.property_id = maintenance.property_id
        and t.tenant_id = (select public.current_tenant_id())
        and t.status = 'active'
    )
  );

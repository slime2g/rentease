-- RentEase initial relational schema. Currency amounts are GHS numeric values, never floats.
create extension if not exists pgcrypto with schema extensions;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  role text not null default 'admin' check (role in ('admin')),
  phone text,
  timezone text not null default 'Africa/Accra',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create table public.properties (
  id uuid primary key default gen_random_uuid(), name text not null, location text not null,
  region text, description text, property_type text not null default 'residential',
  floors integer check (floors is null or floors > 0), registered_on date not null default current_date,
  image_paths text[] not null default '{}', archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete restrict,
  room_number text not null,
  room_type text not null check (room_type in ('single_room','chamber_and_hall','self_contained','multi_bedroom','other')),
  bedrooms smallint not null default 1 check (bedrooms > 0), bathrooms numeric(3,1) not null default 1 check (bathrooms >= 0),
  annual_rent numeric(12,2) not null check (annual_rent >= 0), description text,
  status text not null default 'vacant' check (status in ('occupied','vacant','under_maintenance')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (property_id, room_number)
);
create table public.tenants (
  id uuid primary key default gen_random_uuid(), full_name text not null, phone text not null, email text,
  photo_path text, ghana_card_number text, emergency_contact_name text, emergency_contact_phone text,
  residential_address text, notes text, archived_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.tenancies (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  room_id uuid not null references public.rooms(id) on delete restrict,
  start_date date not null, end_date date not null, move_in_date date not null, move_out_date date,
  annual_rent numeric(12,2) not null check (annual_rent >= 0),
  security_deposit numeric(12,2) not null default 0 check (security_deposit >= 0),
  status text not null default 'active' check (status in ('active','ended','terminated')), notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (end_date >= start_date), check (move_out_date is null or move_out_date >= move_in_date)
);
create unique index tenancies_one_active_per_room on public.tenancies(room_id) where status = 'active';
create index tenancies_tenant_idx on public.tenancies(tenant_id);
create index tenancies_end_date_idx on public.tenancies(end_date) where status = 'active';

create table public.rent_periods (
  id uuid primary key default gen_random_uuid(),
  tenancy_id uuid not null references public.tenancies(id) on delete restrict,
  period_start date not null, period_end date not null, due_date date not null,
  amount_due numeric(12,2) not null check (amount_due >= 0),
  status text not null default 'unpaid' check (status in ('unpaid','partially_paid','paid','waived')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (tenancy_id, period_start), check (period_end >= period_start)
);
create index rent_periods_due_date_idx on public.rent_periods(due_date);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  rent_period_id uuid not null references public.rent_periods(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0), payment_date date not null default current_date,
  method text not null check (method in ('cash','mtn_momo','telecel_cash','airteltigo_money','bank_transfer')),
  transaction_reference text, description text,
  receipt_number text not null unique default ('RE-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
  recorded_by uuid references public.profiles(id) on delete set null,
  provider_verified boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index payments_date_idx on public.payments(payment_date desc);
create index payments_period_idx on public.payments(rent_period_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(), name text not null, days_offset integer not null,
  event text not null default 'rent_expiry' check (event in ('rent_expiry','rent_due','overdue','agreement_expiry')),
  channels text[] not null default array['email','sms']::text[], enabled boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid references public.notifications(id) on delete set null,
  rent_period_id uuid references public.rent_periods(id) on delete set null,
  tenancy_id uuid references public.tenancies(id) on delete set null,
  channel text not null check (channel in ('sms','email')), recipient text not null,
  status text not null default 'queued' check (status in ('queued','sent','failed')),
  provider_reference text, error_message text, sent_at timestamptz, created_at timestamptz not null default now()
);
create unique index notification_logs_deduplicate on public.notification_logs(notification_id,rent_period_id,channel)
  where notification_id is not null and rent_period_id is not null;
create table public.agreements (
  id uuid primary key default gen_random_uuid(),
  tenancy_id uuid not null references public.tenancies(id) on delete restrict,
  file_path text not null, title text not null, starts_on date, expires_on date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.maintenance (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete restrict,
  room_id uuid references public.rooms(id) on delete set null,
  issue_description text not null, date_reported date not null default current_date,
  repair_cost numeric(12,2) not null default 0 check (repair_cost >= 0), assigned_technician text,
  completion_date date, status text not null default 'reported' check (status in ('reported','in_progress','completed')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete restrict,
  category text not null check (category in ('electricity','water','plumbing','painting','security','repairs','other')),
  amount numeric(12,2) not null check (amount > 0), expense_date date not null default current_date,
  description text, receipt_path text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index expenses_date_idx on public.expenses(expense_date desc);
create table public.activity_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid references public.profiles(id) on delete set null,
  action text not null, entity_type text not null, entity_id uuid, details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Keep update timestamps consistent.
do $$
declare t text;
begin
  foreach t in array array['profiles','properties','rooms','tenants','tenancies','rent_periods','payments','notifications','agreements','maintenance','expenses'] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

-- Single administrator authorization helper used by RLS policies.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

alter table public.profiles enable row level security;
alter table public.properties enable row level security;
alter table public.rooms enable row level security;
alter table public.tenants enable row level security;
alter table public.tenancies enable row level security;
alter table public.rent_periods enable row level security;
alter table public.payments enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_logs enable row level security;
alter table public.agreements enable row level security;
alter table public.maintenance enable row level security;
alter table public.expenses enable row level security;
alter table public.activity_logs enable row level security;

create policy "admin reads own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()) and public.is_admin());
create policy "admin updates own profile" on public.profiles for update to authenticated
  using (id = (select auth.uid()) and public.is_admin()) with check (id = (select auth.uid()) and public.is_admin());
do $$
declare t text;
begin
  foreach t in array array['properties','rooms','tenants','tenancies','rent_periods','payments','notifications','notification_logs','agreements','maintenance','expenses','activity_logs'] loop
    execute format('create policy "admin full access" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public) values
  ('property-images','property-images',false), ('tenant-files','tenant-files',false),
  ('agreements','agreements',false), ('expense-receipts','expense-receipts',false)
on conflict (id) do nothing;
create policy "admins manage rentease files" on storage.objects for all to authenticated
  using (bucket_id in ('property-images','tenant-files','agreements','expense-receipts') and public.is_admin())
  with check (bucket_id in ('property-images','tenant-files','agreements','expense-receipts') and public.is_admin());

insert into public.notifications (name, days_offset, event) values
  ('30 days before expiry',30,'rent_expiry'), ('14 days before expiry',14,'rent_expiry'),
  ('7 days before expiry',7,'rent_expiry'), ('Due date',0,'rent_due'),
  ('3 days overdue',-3,'overdue'), ('7 days overdue',-7,'overdue');

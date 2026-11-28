-- Keep restorable row snapshots when deleting a property, room or tenant.
create table public.deleted_records (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in ('property','room','tenant')),
  record_name text not null,
  snapshot jsonb not null,
  files jsonb not null default '{}'::jsonb,
  related_counts jsonb not null default '{}'::jsonb,
  status text not null default 'deleted' check (status in ('deleted','restored')),
  deleted_by uuid references public.profiles(id) on delete set null,
  deleted_at timestamptz not null default now(),
  restored_at timestamptz
);
create index deleted_records_recent_idx on public.deleted_records(deleted_at desc) where status = 'deleted';
alter table public.deleted_records enable row level security;
grant select on public.deleted_records to authenticated;
create policy "admin manages deleted records" on public.deleted_records for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.archive_rentease_record(p_entity_type text,p_entity_id uuid,p_archive boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_record_name text;
  v_room_ids uuid[] := array[]::uuid[];
  v_tenant_ids uuid[] := array[]::uuid[];
  v_orphan_tenant_ids uuid[] := array[]::uuid[];
  v_tenancy_ids uuid[] := array[]::uuid[];
  v_period_ids uuid[] := array[]::uuid[];
  v_image_paths text[] := array[]::text[];
  v_tenant_paths text[] := array[]::text[];
  v_agreement_paths text[] := array[]::text[];
  v_receipt_paths text[] := array[]::text[];
  v_counts jsonb;
  v_files jsonb;
  v_snapshot jsonb;
  v_trash_id uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;
  if p_entity_type is null or p_entity_type not in ('property','room','tenant') then
    raise exception 'Unsupported record type.' using errcode = '22023';
  end if;
  if p_entity_type = 'property' then
    select p.name,coalesce(p.image_paths,array[]::text[]) into v_record_name,v_image_paths
      from public.properties p where p.id=p_entity_id for update;
    if not found then raise exception 'Property not found.' using errcode = 'P0002'; end if;
    perform r.id from public.rooms r where r.property_id=p_entity_id for update;
    select coalesce(array_agg(r.id),array[]::uuid[]) into v_room_ids from public.rooms r where r.property_id=p_entity_id;
  elsif p_entity_type = 'room' then
    select r.room_number into v_record_name from public.rooms r where r.id=p_entity_id for update;
    if not found then raise exception 'Room not found.' using errcode = 'P0002'; end if;
    v_record_name := 'Room ' || v_record_name;
    v_room_ids := array[p_entity_id];
  else
    select t.full_name into v_record_name from public.tenants t where t.id=p_entity_id for update;
    if not found then raise exception 'Tenant not found.' using errcode = 'P0002'; end if;
    select coalesce(array_agg(t.photo_path) filter (where t.photo_path is not null),array[]::text[])
      into v_tenant_paths from public.tenants t where t.id=p_entity_id;
  end if;
  if p_entity_type = 'tenant' then
    select coalesce(array_agg(t.id),array[]::uuid[]) into v_tenancy_ids from public.tenancies t where t.tenant_id=p_entity_id;
    select coalesce(array_agg(distinct t.room_id),array[]::uuid[]) into v_room_ids from public.tenancies t where t.id=any(v_tenancy_ids);
    v_tenant_ids := array[p_entity_id];
    v_orphan_tenant_ids := array[p_entity_id];
  else
    select coalesce(array_agg(t.id),array[]::uuid[]) into v_tenancy_ids from public.tenancies t where t.room_id=any(v_room_ids);
    select coalesce(array_agg(distinct t.tenant_id),array[]::uuid[]) into v_tenant_ids from public.tenancies t where t.id=any(v_tenancy_ids);
    select coalesce(array_agg(target_tenant.id),array[]::uuid[]) into v_orphan_tenant_ids
      from public.tenants target_tenant where target_tenant.id=any(v_tenant_ids)
      and not exists (select 1 from public.tenancies other_lease where other_lease.tenant_id=target_tenant.id and not (other_lease.id=any(v_tenancy_ids)));
    select coalesce(array_agg(t.photo_path) filter (where t.photo_path is not null),array[]::text[])
      into v_tenant_paths from public.tenants t where t.id=any(v_orphan_tenant_ids);
  end if;
  perform t.id from public.tenancies t where t.id=any(v_tenancy_ids) for update;
  select coalesce(array_agg(rp.id),array[]::uuid[]) into v_period_ids from public.rent_periods rp where rp.tenancy_id=any(v_tenancy_ids);
  perform rp.id from public.rent_periods rp where rp.id=any(v_period_ids) for update;
  select coalesce(array_agg(a.file_path),array[]::text[]) into v_agreement_paths from public.agreements a where a.tenancy_id=any(v_tenancy_ids);
  if p_entity_type='property' then
    select coalesce(array_agg(e.receipt_path) filter (where e.receipt_path is not null),array[]::text[])
      into v_receipt_paths from public.expenses e where e.property_id=p_entity_id;
  end if;
  select jsonb_build_object(
    'properties',case when p_entity_type='property' then 1 else 0 end,
    'rooms',cardinality(v_room_ids),
    'tenants',case when p_entity_type='tenant' then 1 else cardinality(v_orphan_tenant_ids) end,
    'tenancies',cardinality(v_tenancy_ids),'rent_periods',cardinality(v_period_ids),
    'payments',(select count(*) from public.payments x where x.rent_period_id=any(v_period_ids)),
    'payment_total',(select coalesce(sum(x.amount),0) from public.payments x where x.rent_period_id=any(v_period_ids)),
    'rent_due_total',(select coalesce(sum(x.amount_due),0) from public.rent_periods x where x.id=any(v_period_ids)),
    'agreements',(select count(*) from public.agreements x where x.tenancy_id=any(v_tenancy_ids)),
    'maintenance',(select count(*) from public.maintenance x where (p_entity_type='property' and x.property_id=p_entity_id) or (p_entity_type='room' and x.room_id=p_entity_id)),
    'maintenance_cost_total',(select coalesce(sum(x.repair_cost),0) from public.maintenance x where (p_entity_type='property' and x.property_id=p_entity_id) or (p_entity_type='room' and x.room_id=p_entity_id)),
    'expenses',(select count(*) from public.expenses x where p_entity_type='property' and x.property_id=p_entity_id),
    'expense_total',(select coalesce(sum(x.amount),0) from public.expenses x where p_entity_type='property' and x.property_id=p_entity_id),
    'notification_logs',(select count(*) from public.notification_logs x where x.tenancy_id=any(v_tenancy_ids) or x.rent_period_id=any(v_period_ids)),
    'activity_logs',(select count(*) from public.activity_logs x where (x.entity_type=p_entity_type and x.entity_id=p_entity_id) or (x.entity_type='tenant' and x.entity_id=any(v_orphan_tenant_ids)) or (x.entity_type='tenancy' and x.entity_id=any(v_tenancy_ids)) or (x.entity_type='rent_period' and x.entity_id=any(v_period_ids)))
  ) into v_counts;
  v_files := jsonb_build_object('property_images',to_jsonb(v_image_paths),'tenant_files',to_jsonb(v_tenant_paths),'agreements',to_jsonb(v_agreement_paths),'expense_receipts',to_jsonb(v_receipt_paths));
  if not p_archive then return jsonb_build_object('counts',v_counts,'files',v_files,'record_name',v_record_name); end if;

  v_snapshot := jsonb_build_object(
    'properties',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.properties x where x.id=p_entity_id),
    'rooms',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.rooms x where p_entity_type<>'tenant' and x.id=any(v_room_ids)),
    'room_statuses',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'status',x.status)),'[]'::jsonb) from public.rooms x where x.id=any(v_room_ids)),
    'tenants',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.tenants x where x.id=any(v_orphan_tenant_ids)),
    'tenancies',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.tenancies x where x.id=any(v_tenancy_ids)),
    'rent_periods',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.rent_periods x where x.id=any(v_period_ids)),
    'payments',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.payments x where x.rent_period_id=any(v_period_ids)),
    'agreements',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.agreements x where x.tenancy_id=any(v_tenancy_ids)),
    'maintenance',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.maintenance x where (p_entity_type='property' and x.property_id=p_entity_id) or (p_entity_type='room' and x.room_id=p_entity_id)),
    'expenses',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.expenses x where p_entity_type='property' and x.property_id=p_entity_id),
    'notification_logs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.notification_logs x where x.tenancy_id=any(v_tenancy_ids) or x.rent_period_id=any(v_period_ids)),
    'activity_logs',(select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from public.activity_logs x where (x.entity_type=p_entity_type and x.entity_id=p_entity_id) or (x.entity_type='tenant' and x.entity_id=any(v_orphan_tenant_ids)) or (x.entity_type='tenancy' and x.entity_id=any(v_tenancy_ids)) or (x.entity_type='rent_period' and x.entity_id=any(v_period_ids)))
  );
  insert into public.deleted_records(entity_type,record_name,snapshot,files,related_counts,deleted_by)
    values(p_entity_type,v_record_name,v_snapshot,v_files,v_counts,auth.uid()) returning id into v_trash_id;
  delete from public.payments where rent_period_id=any(v_period_ids);
  delete from public.notification_logs where tenancy_id=any(v_tenancy_ids) or rent_period_id=any(v_period_ids);
  delete from public.agreements where tenancy_id=any(v_tenancy_ids);
  delete from public.rent_periods where id=any(v_period_ids);
  delete from public.tenancies where id=any(v_tenancy_ids);
  if p_entity_type='property' then
    delete from public.maintenance where property_id=p_entity_id;
    delete from public.expenses where property_id=p_entity_id;
    delete from public.rooms where id=any(v_room_ids);
    delete from public.properties where id=p_entity_id;
  elsif p_entity_type='room' then
    delete from public.maintenance where room_id=p_entity_id;
    delete from public.rooms where id=p_entity_id;
  else
    update public.rooms r set status='vacant' where r.id=any(v_room_ids)
      and not exists (select 1 from public.tenancies t where t.room_id=r.id and t.status='active');
    delete from public.tenants where id=p_entity_id;
  end if;
  if p_entity_type<>'tenant' then delete from public.tenants where id=any(v_orphan_tenant_ids); end if;
  delete from public.activity_logs x where (x.entity_type=p_entity_type and x.entity_id=p_entity_id) or (x.entity_type='tenant' and x.entity_id=any(v_orphan_tenant_ids)) or (x.entity_type='tenancy' and x.entity_id=any(v_tenancy_ids)) or (x.entity_type='rent_period' and x.entity_id=any(v_period_ids));
  return jsonb_build_object('id',v_trash_id,'record_name',v_record_name,'entity_type',p_entity_type,'counts',v_counts,'files',v_files);
end;
$$;

create or replace function public.restore_deleted_record(p_record_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_record public.deleted_records%rowtype;
  v_period public.rent_periods%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;
  select * into v_record from public.deleted_records where id=p_record_id and status='deleted' for update;
  if not found then raise exception 'Trash record not found or already restored.' using errcode = 'P0002'; end if;

  insert into public.properties select (jsonb_populate_record(null::public.properties,a.item)).* from jsonb_array_elements(v_record.snapshot->'properties') as a(item);
  insert into public.tenants select (jsonb_populate_record(null::public.tenants,a.item)).* from jsonb_array_elements(v_record.snapshot->'tenants') as a(item);
  insert into public.rooms select (jsonb_populate_record(null::public.rooms,a.item)).* from jsonb_array_elements(v_record.snapshot->'rooms') as a(item);
  insert into public.tenancies select (jsonb_populate_record(null::public.tenancies,a.item)).* from jsonb_array_elements(v_record.snapshot->'tenancies') as a(item);
  update public.rooms r set status=a.item->>'status'
    from jsonb_array_elements(v_record.snapshot->'room_statuses') as a(item)
    where r.id=(a.item->>'id')::uuid;
  for v_period in
    select (jsonb_populate_record(null::public.rent_periods,a.item)).*
    from jsonb_array_elements(v_record.snapshot->'rent_periods') as a(item)
  loop
    update public.rent_periods set id=v_period.id,period_end=v_period.period_end,due_date=v_period.due_date,
      amount_due=v_period.amount_due,status=v_period.status,created_at=v_period.created_at
      where tenancy_id=v_period.tenancy_id and period_start=v_period.period_start;
    if not found then
      insert into public.rent_periods select v_period.*;
    end if;
  end loop;
  insert into public.payments select (jsonb_populate_record(null::public.payments,a.item)).* from jsonb_array_elements(v_record.snapshot->'payments') as a(item);
  insert into public.agreements select (jsonb_populate_record(null::public.agreements,a.item)).* from jsonb_array_elements(v_record.snapshot->'agreements') as a(item);
  insert into public.maintenance select (jsonb_populate_record(null::public.maintenance,a.item)).* from jsonb_array_elements(v_record.snapshot->'maintenance') as a(item);
  insert into public.expenses select (jsonb_populate_record(null::public.expenses,a.item)).* from jsonb_array_elements(v_record.snapshot->'expenses') as a(item);
  insert into public.notification_logs select (jsonb_populate_record(null::public.notification_logs,a.item)).* from jsonb_array_elements(v_record.snapshot->'notification_logs') as a(item);
  insert into public.activity_logs select (jsonb_populate_record(null::public.activity_logs,a.item)).* from jsonb_array_elements(v_record.snapshot->'activity_logs') as a(item);

  delete from public.deleted_records where id=p_record_id;
  return jsonb_build_object('id',p_record_id,'entity_type',v_record.entity_type,'record_name',v_record.record_name);
end;
$$;

create or replace function public.purge_deleted_record(p_record_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_files jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Administrator access is required.' using errcode = '42501';
  end if;
  select files into v_files from public.deleted_records where id=p_record_id and status='deleted' for update;
  if not found then raise exception 'Trash record not found or already restored.' using errcode = 'P0002'; end if;
  delete from public.deleted_records where id=p_record_id;
  return coalesce(v_files,'{}'::jsonb);
end;
$$;

revoke all on function public.delete_rentease_record(text,uuid,boolean) from public,anon,authenticated;
revoke all on function public.archive_rentease_record(text,uuid,boolean) from public,anon;
revoke all on function public.restore_deleted_record(uuid) from public,anon;
revoke all on function public.purge_deleted_record(uuid) from public,anon;
grant execute on function public.archive_rentease_record(text,uuid,boolean) to authenticated;
grant execute on function public.restore_deleted_record(uuid) to authenticated;
grant execute on function public.purge_deleted_record(uuid) to authenticated;

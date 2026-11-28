-- Admin-only, transactional hard deletes for properties, rooms, and tenants.
-- Preview mode returns the exact related row counts and storage paths so the UI
-- can show what will be removed before asking for confirmation.
create or replace function public.delete_rentease_record(
  p_entity_type text,
  p_entity_id uuid,
  p_delete boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_property_id uuid;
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
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an authenticated RentEase administrator can delete records.' using errcode = '42501';
  end if;
  if p_entity_type is null or p_entity_type not in ('property','room','tenant') then
    raise exception 'Unsupported record type.' using errcode = '22023';
  end if;

  if p_entity_type = 'property' then
    select p.id, coalesce(p.image_paths, array[]::text[])
      into v_property_id, v_image_paths
      from public.properties p where p.id = p_entity_id for update;
    if not found then raise exception 'Property not found.' using errcode = 'P0002'; end if;
    perform r.id from public.rooms r where r.property_id = p_entity_id for update;
    select coalesce(array_agg(r.id), array[]::uuid[]) into v_room_ids
      from public.rooms r where r.property_id = p_entity_id;
  elsif p_entity_type = 'room' then
    select r.property_id into v_property_id from public.rooms r where r.id = p_entity_id for update;
    if not found then raise exception 'Room not found.' using errcode = 'P0002'; end if;
    v_room_ids := array[p_entity_id];
  else
    select t.id into v_property_id from public.tenants t where t.id = p_entity_id for update;
    if not found then raise exception 'Tenant not found.' using errcode = 'P0002'; end if;
    v_tenant_ids := array[p_entity_id];
    v_orphan_tenant_ids := array[p_entity_id];
    select coalesce(array_agg(t.photo_path) filter (where t.photo_path is not null), array[]::text[])
      into v_tenant_paths from public.tenants t where t.id = p_entity_id;
  end if;

  if p_entity_type = 'tenant' then
    select coalesce(array_agg(t.id), array[]::uuid[]) into v_tenancy_ids
      from public.tenancies t where t.tenant_id = p_entity_id;
    select coalesce(array_agg(distinct t.room_id), array[]::uuid[]) into v_room_ids
      from public.tenancies t where t.id = any(v_tenancy_ids);
  else
    select coalesce(array_agg(t.id), array[]::uuid[]) into v_tenancy_ids
      from public.tenancies t where t.room_id = any(v_room_ids);
    select coalesce(array_agg(distinct t.tenant_id), array[]::uuid[]) into v_tenant_ids
      from public.tenancies t where t.id = any(v_tenancy_ids);
    select coalesce(array_agg(target_tenant.id), array[]::uuid[]) into v_orphan_tenant_ids
      from public.tenants target_tenant
      where target_tenant.id = any(v_tenant_ids)
        and not exists (select 1 from public.tenancies other_lease
          where other_lease.tenant_id = target_tenant.id and not (other_lease.id = any(v_tenancy_ids)));
    select coalesce(array_agg(t.photo_path) filter (where t.photo_path is not null), array[]::text[])
      into v_tenant_paths from public.tenants t where t.id = any(v_orphan_tenant_ids);
  end if;

  perform t.id from public.tenancies t where t.id = any(v_tenancy_ids) for update;
  select coalesce(array_agg(rp.id), array[]::uuid[]) into v_period_ids
    from public.rent_periods rp where rp.tenancy_id = any(v_tenancy_ids);
  perform rp.id from public.rent_periods rp where rp.id = any(v_period_ids) for update;

  select coalesce(array_agg(a.file_path), array[]::text[]) into v_agreement_paths
    from public.agreements a where a.tenancy_id = any(v_tenancy_ids);
  if p_entity_type = 'property' then
    select coalesce(array_agg(e.receipt_path) filter (where e.receipt_path is not null), array[]::text[])
      into v_receipt_paths from public.expenses e where e.property_id = p_entity_id;
  end if;

  select jsonb_build_object(
    'properties', case when p_entity_type = 'property' then 1 else 0 end,
    'rooms', cardinality(v_room_ids),
    'tenants', case when p_entity_type = 'tenant' then 1 else cardinality(v_orphan_tenant_ids) end,
    'tenancies', cardinality(v_tenancy_ids),
    'rent_periods', cardinality(v_period_ids),
    'payments', (select count(*) from public.payments x where x.rent_period_id = any(v_period_ids)),
    'payment_total', (select coalesce(sum(x.amount), 0) from public.payments x where x.rent_period_id = any(v_period_ids)),
    'rent_due_total', (select coalesce(sum(x.amount_due), 0) from public.rent_periods x where x.id = any(v_period_ids)),
    'agreements', (select count(*) from public.agreements x where x.tenancy_id = any(v_tenancy_ids)),
    'maintenance', (select count(*) from public.maintenance x where
      (p_entity_type = 'property' and x.property_id = p_entity_id) or
      (p_entity_type = 'room' and x.room_id = p_entity_id)),
    'maintenance_cost_total', (select coalesce(sum(x.repair_cost), 0) from public.maintenance x where
      (p_entity_type = 'property' and x.property_id = p_entity_id) or
      (p_entity_type = 'room' and x.room_id = p_entity_id)),
    'expenses', (select count(*) from public.expenses x where p_entity_type = 'property' and x.property_id = p_entity_id),
    'expense_total', (select coalesce(sum(x.amount), 0) from public.expenses x where p_entity_type = 'property' and x.property_id = p_entity_id),
    'notification_logs', (select count(*) from public.notification_logs x where
      x.tenancy_id = any(v_tenancy_ids) or x.rent_period_id = any(v_period_ids)),
    'activity_logs', (select count(*) from public.activity_logs x where
      (x.entity_type = p_entity_type and x.entity_id = p_entity_id) or
      (x.entity_type = 'tenant' and x.entity_id = any(v_orphan_tenant_ids)) or
      (x.entity_type = 'tenancy' and x.entity_id = any(v_tenancy_ids)) or
      (x.entity_type = 'rent_period' and x.entity_id = any(v_period_ids)))
  ) into v_counts;

  v_files := jsonb_build_object(
    'property_images', to_jsonb(v_image_paths),
    'tenant_files', to_jsonb(v_tenant_paths),
    'agreements', to_jsonb(v_agreement_paths),
    'expense_receipts', to_jsonb(v_receipt_paths)
  );
  if not p_delete then
    return jsonb_build_object('counts', v_counts, 'files', v_files);
  end if;

  -- Remove dependent accounting and history rows before their parent rows.
  delete from public.payments where rent_period_id = any(v_period_ids);
  delete from public.notification_logs where tenancy_id = any(v_tenancy_ids) or rent_period_id = any(v_period_ids);
  delete from public.agreements where tenancy_id = any(v_tenancy_ids);
  delete from public.rent_periods where id = any(v_period_ids);
  delete from public.tenancies where id = any(v_tenancy_ids);

  if p_entity_type = 'property' then
    delete from public.maintenance where property_id = p_entity_id;
    delete from public.expenses where property_id = p_entity_id;
    delete from public.rooms where id = any(v_room_ids);
    delete from public.properties where id = p_entity_id;
  elsif p_entity_type = 'room' then
    delete from public.maintenance where room_id = p_entity_id;
    delete from public.rooms where id = p_entity_id;
  else
    update public.rooms r set status = 'vacant'
      where r.id in (select unnest(v_room_ids))
        and not exists (select 1 from public.tenancies t where t.room_id = r.id and t.status = 'active');
    delete from public.tenants where id = p_entity_id;
  end if;

  if p_entity_type <> 'tenant' then
    delete from public.tenants where id = any(v_orphan_tenant_ids);
  end if;

  delete from public.activity_logs x where
    (x.entity_type = p_entity_type and x.entity_id = p_entity_id) or
    (x.entity_type = 'tenant' and x.entity_id = any(v_orphan_tenant_ids)) or
    (x.entity_type = 'tenancy' and x.entity_id = any(v_tenancy_ids)) or
    (x.entity_type = 'rent_period' and x.entity_id = any(v_period_ids));

  return jsonb_build_object('counts', v_counts, 'files', v_files);
end;
$$;

revoke all on function public.delete_rentease_record(text, uuid, boolean) from public, anon;
grant execute on function public.delete_rentease_record(text, uuid, boolean) to authenticated;
